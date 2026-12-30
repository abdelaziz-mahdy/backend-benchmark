"""Deep mode (methodology v7): the fixed-rate step search. Climbs doubling
rates until a step misses the SLO, then halves the gap. Hours per full run;
quick mode (quick.py) is the default. See bench/README.md."""
import time

from . import recovery, slo
from .stack import (PROJECT, health_probe, log, needs_seed, read_summary, start, usage_fields, wait_healthy,
                    write_csv, write_timeseries)
from .stats import Sampler

# What a rep's meta keeps of a step that was set aside and run again.
RETRY_KEYS = ("target_rps", "achieved_rps", "p50_ms", "p90_ms", "p99_ms", "error_rate", "app_cpu", "refine")


def run_rep(stack, item, scenario, steps, rep_dir, digest, k6_cores, best=0, best_from="rep 1"):
    rep_dir.mkdir(parents=True, exist_ok=True)
    stack.env["OUT_DIR"] = str(rep_dir)
    failed = start(stack, seed=needs_seed([scenario]))
    if failed:
        return failed

    stack.write_targets(scenario)
    sampler = Sampler(PROJECT)
    sampler.start()
    t0 = time.time()
    stack.load(scenario, steps[0], slo.WARMUP_SECONDS)

    rows = []

    stopped = [False]  # set when the app cannot be brought back

    def do_step(rate, refine=False):
        begin = time.time()
        res = stack.load(scenario, rate, slo.STEP_SECONDS, out_name=f"vg-{rate:05d}.json")
        end = time.time()
        row = slo.step_from_loadgen(rate, slo.STEP_SECONDS, read_summary(rep_dir / f"vg-{rate:05d}.json"))
        row.update(usage_fields(sampler, begin, end, k6_cores))
        row["refine"] = refine
        row["k6_exit"] = res.returncode
        row["start_s"] = round(begin - t0, 1)
        row["end_s"] = round(end - t0, 1)
        row["pass"] = slo.passes(row)
        row["recovery_s"] = 0.0
        row["restarted"] = False
        if not row["pass"]:
            # Let a backlog from the overload drain before the next probe.
            recovered, waited = recovery.wait_recovered(lambda: health_probe(stack))
            row["recovery_s"] = round(waited, 1)
            if not recovered:
                # The app is stuck (e.g. out of memory). Restart its container,
                # keeping its data, and re-warm, so later probes measure
                # capacity rather than a dead process. Recorded per step.
                log(f"    backend did not recover within {recovery.TIMEOUT_S:.0f} s; restarting it")
                row["restarted"] = True
                stack.run("restart", "benchmark")
                if wait_healthy(stack):
                    passing = [r["target_rps"] for r in rows if r["pass"]]
                    rates = recovery.rewarm_rates(steps[0], max(passing) if passing else steps[0])
                    for r in rates:
                        stack.load(scenario, r, round(recovery.REWARM_STEP_S))
                    rewarmed, waited = recovery.wait_recovered(lambda: health_probe(stack))
                    log(f"    rewarmed at {', '.join(map(str, rates))} rps, "
                        f"{'recovered' if rewarmed else 'still slow'} after {waited:.0f} s")
                else:
                    log("    backend did not come back after a restart")
                    stopped[0] = True
        rows.append(row)
        log(
            f"    {rate:>6} rps -> {row['achieved_rps']:>8.0f} achieved, p99 {row['p99_ms']:7.1f} ms, "
            f"err {row['error_rate']:.2%}, app cpu {row['app_cpu'] or 0:5.0f}% "
            f"{'PASS' if row['pass'] else 'FAIL'}"
        )
        return row["pass"]

    ladder = slo.start_steps(steps, best)
    retries = []
    if ladder != steps:
        log(f"    starting at {ladder[0]} rps ({best_from} sustained {best})")

    def near_miss():
        return "near miss" if rows and slo.near_miss(rows[-1]) else None

    def set_aside(reason):
        # Keep the failed try out of the steps (refine_rate needs one row per
        # rate) but record it in the rep's meta, and keep its summary file.
        r = rows.pop()
        rate = r["target_rps"]
        tried = rep_dir / f"vg-{rate:05d}.json"
        if tried.exists():
            tried.replace(rep_dir / f"vg-{rate:05d}-try1.json")
        retries.append({"reason": reason, **{k: r[k] for k in RETRY_KEYS}})
        why = ("missed p99 on a short pause" if reason == "near miss"
               else "failed right after warmup")
        log(f"    {rate} rps {why}, trying it once more")

    stop = lambda: stopped[0]  # noqa: E731
    climb(ladder, do_step, retry_first=ladder != steps, on_retry=set_aside, stopped=stop, near_miss=near_miss)
    if not any(r["pass"] for r in rows):
        # The shortened ladder started too high for this rep: walk back down.
        for rate in reversed([s for s in steps if s < ladder[0]]):
            if stopped[0] or try_twice(rate, do_step, near_miss, set_aside, stop):
                break
    for _ in range(slo.REFINE_STEPS):
        mid = None if stopped[0] else slo.refine_rate(rows)
        if not mid:
            break
        try_twice(mid, lambda r: do_step(r, refine=True), near_miss, set_aside, stop)
    sampler.stop()
    stack.down()

    rows.sort(key=lambda r: r["target_rps"])
    write_csv(rep_dir / "steps.csv", rows)
    write_timeseries(rep_dir / "timeseries.csv", sampler.samples, t0)
    result = {"status": "ok", "image_digest": digest}
    if retries:
        result["retried_steps"] = retries
    return result


def try_twice(rate, do_step, retry_reason, on_retry=None, stopped=lambda: False):
    """Run one step. When it fails, retry_reason() names why it deserves a
    second try (or None), and unless the app is stopped the step runs once
    more, after on_retry(reason). Returns whether the last try passed."""
    if do_step(rate):
        return True
    reason = retry_reason()
    if not reason or stopped():
        return False
    if on_retry:
        on_retry(reason)
    return do_step(rate)


def climb(ladder, do_step, retry_first=False, on_retry=None, stopped=lambda: False, near_miss=lambda: None):
    """Run the ladder's steps upward until one fails. A step that fails is
    run once more when near_miss() says it only missed p99 on a short pause,
    or, with retry_first, when it is the first step: a shortened ladder jumps
    from the warmup rate straight to a high step, and a cold app (connection
    pools still filling) can stall there though it keeps up a moment later.
    on_retry(reason) runs before the second try."""
    for i, rate in enumerate(ladder):
        first = i == 0 and retry_first

        def reason(first=first):
            return near_miss() or ("first step" if first else None)

        if not try_twice(rate, do_step, reason, on_retry, stopped):
            break
