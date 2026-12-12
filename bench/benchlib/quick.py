"""Quick mode (methodology v4-quick), the default run: about two minutes per
scenario, one container per variant.

Per scenario:
  1. warm-up: closed loop (WARMUP_S, longer for the first scenario)
  2. probe: closed loop with PROBE_WORKERS for PROBE_S; peak = successful
     replies per second, the most the app answers
  3. sustained: fixed rate at SUSTAIN_SHARE of peak for SUSTAIN_S; pass = the
     SLO in slo.py. On a miss, FALLBACK_S tries at each FALLBACK_SHARES of
     peak, highest first, until one passes.
     The highest passing sustained rate is the headline, with the meaning the
     step search's "sustainable req/s" had.
  4. burst: fixed rate at BURST_FACTOR x peak for BURST_S
  5. recovery: seconds until the health path answers fast again (three
     fast answers in a row; the settle pause after them is not counted)

A closed loop measures capacity without stepping: workers send the next
request as soon as a reply arrives, so the rate settles at what the app can
answer (the method `hotpath ab` uses, noise about 2%). The fixed-rate phases
then check that rate holds under the SLO and what a burst above it does.
"""
import shutil
import time

from . import power, recovery, slo
from .stack import (PROJECT, health_probe, log, needs_seed, read_summary, start, usage_fields,
                    wait_healthy, write_csv, write_timeseries)
from .stats import Sampler

METHODOLOGY = "v4-quick"
# Writes last, so the read scenarios see exactly the seeded table.
ORDER = ["no_db", "db_read", "db_mixed", "db_write"]
FIRST_WARMUP_S = 20
WARMUP_S = 10
PROBE_S = 20
PROBE_WORKERS = 256
SUSTAIN_SHARE = 0.8
SUSTAIN_S = 60
FALLBACK_SHARES = (0.65, 0.5)
FALLBACK_S = 30
BURST_FACTOR = 2
BURST_S = 10
MIN_RATE = 50

PARAMS = {
    "first_warmup_seconds": FIRST_WARMUP_S,
    "warmup_seconds": WARMUP_S,
    "probe_seconds": PROBE_S,
    "probe_workers": PROBE_WORKERS,
    "sustain_share": SUSTAIN_SHARE,
    "sustain_seconds": SUSTAIN_S,
    "fallback_shares": list(FALLBACK_SHARES),
    "fallback_seconds": FALLBACK_S,
    "burst_factor": BURST_FACTOR,
    "burst_seconds": BURST_S,
    "order": ORDER,
}


def ordered(scenarios):
    return sorted(scenarios, key=lambda s: ORDER.index(s) if s in ORDER else len(ORDER))


def round_rate(rps):
    """A fixed rate from a measured one: nearest 50, at least MIN_RATE."""
    return max(MIN_RATE, int(round(rps / 50.0) * 50))


def phase_row(phase, rate, duration_s, summary, workers=0):
    """One phase as a step row (slo.step_from_vegeta keys) plus phase,
    workers and, for closed loops, rates over the measured span."""
    row = {"phase": phase, "workers": workers}
    row.update(slo.step_from_vegeta(rate, duration_s, summary))
    span = summary.get("span_s") or duration_s
    row["ok_rps"] = summary.get("success", 0) / span if span else 0.0
    if not rate:
        # A closed loop has no target: achieved is what it got over its span.
        row["achieved_rps"] = row["requests"] / span if span else 0.0
        row["dropped"] = 0
    return row


def kept_up(row):
    """True when a fixed-rate phase got its target through without errors,
    whatever its latency."""
    return (row["requests"] > 0 and row["error_rate"] < slo.SLO_ERROR_RATE
            and row["achieved_rps"] >= slo.SLO_ACHIEVED_RATIO * row["target_rps"])


def headline(phases):
    """Summary of one scenario's phases (dicts with phase, pass, ...)."""
    by = {p["phase"]: p for p in phases}
    probe = by.get("probe")
    held = [p for p in phases if p["phase"] in ("sustained", "fallback") and p.get("pass")]
    best = max(held, key=lambda p: p["target_rps"]) if held else None
    burst = by.get("burst")
    # The peak is the most answered within the SLO or in the probe: a passing
    # fixed-rate phase can beat a probe that 256 workers held back.
    peak = max([probe["ok_rps"] if probe else 0.0]
               + [p["ok_rps"] for p in phases if p.get("pass") and p.get("ok_rps")])
    return {
        "peak_rps": peak,
        "probe_p99_ms": probe["p99_ms"] if probe else None,
        "sustained_rps": best["target_rps"] if best else 0,
        "sustained_share": (best["target_rps"] / peak) if best and peak else 0.0,
        "sustained_p99_ms": best["p99_ms"] if best else None,
        "burst_rps": burst["target_rps"] if burst else 0,
        "burst_achieved_rps": burst["achieved_rps"] if burst else 0.0,
        "burst_error_rate": burst["error_rate"] if burst else None,
        "burst_p99_ms": burst["p99_ms"] if burst else None,
        "recovery_s": burst.get("recovery_s") if burst else None,
        "restarted": any(p.get("restarted") for p in phases),
        "loadgen_bound": any(p.get("k6_bound") for p in phases if p["phase"] in ("probe", "sustained")),
    }


def run_variant(stack, item, scenarios, run_dir, digest, k6_cores, on_done=lambda scenario, result: None):
    """Every given scenario of one variant on one container. Calls
    on_done(scenario, result) as each finishes (result is the dict for that
    scenario's rep-1/meta.json) and returns {scenario: result}."""
    scenarios = ordered(scenarios)
    failed = start(stack, seed=needs_seed(scenarios))
    if failed:
        results = {s: dict(failed) for s in scenarios}
        for s, r in results.items():
            on_done(s, r)
        return results
    sampler = Sampler(PROJECT)
    sampler.start()
    watch = power.PowerWatch().start()
    results = {}
    try:
        for i, scenario in enumerate(scenarios):
            rep_dir = run_dir / item.key / scenario / "rep-1"
            results[scenario] = measured_on_ac(
                lambda: run_scenario(stack, scenario, rep_dir, digest, k6_cores, sampler,
                                     FIRST_WARMUP_S if i == 0 else WARMUP_S),
                watch, rep_dir, scenario)
            on_done(scenario, results[scenario])
    finally:
        watch.stop()
        sampler.stop()
        stack.down()
    return results


def measured_on_ac(measure, watch, rep_dir, what, wait=None):
    """Run measure() on mains power. If the charger was pulled at any moment
    while it ran, discard what it wrote and measure again once the charger
    is back. The result records how many tries were thrown away."""
    wait = wait or (lambda: power.wait_for_ac(log))
    thrown = 0
    while True:
        wait()
        watch.reset()
        result = measure()
        if not watch.lost:
            break
        thrown += 1
        log(f"    the charger was pulled during {what}; measuring it again")
        shutil.rmtree(rep_dir, ignore_errors=True)
    if thrown:
        result["power_retries"] = thrown
    return result


def run_scenario(stack, scenario, rep_dir, digest, k6_cores, sampler, warmup_s):
    rep_dir.mkdir(parents=True, exist_ok=True)
    stack.env["OUT_DIR"] = str(rep_dir)
    stack.write_targets(scenario)
    t0 = time.time()
    phases = []

    def run(phase, rate, duration_s, workers=0):
        # Fixed-rate phases are named by rate, as deep steps are, so the
        # report finds the summary of the headline step (bytes per request).
        name = f"vg-{rate:05d}.json" if rate else f"vg-{phase}.json"
        begin = time.time()
        res = stack.load(scenario, rate, duration_s, out_name=name, workers=workers)
        end = time.time()
        row = phase_row(phase, rate, duration_s, read_summary(rep_dir / name), workers)
        row.update(usage_fields(sampler, begin, end, k6_cores))
        row.update(k6_exit=res.returncode, start_s=round(begin - t0, 1), end_s=round(end - t0, 1))
        # A closed loop has no target to meet; only fixed rates pass or fail.
        row.update(refine=False, recovery_s=0.0, restarted=False, **{"pass": slo.passes(row) if rate else None})
        phases.append(row)
        rate_s = f"{rate:>6} rps" if rate else f"{workers:>4} workers"
        log(f"    {phase:<9} {rate_s} -> {row['achieved_rps']:>8.0f} achieved, p99 {row['p99_ms']:7.1f} ms, "
            f"err {row['error_rate']:.2%}, app cpu {row['app_cpu'] or 0:5.0f}%"
            + ("" if row["pass"] is None else f" {'PASS' if row['pass'] else 'FAIL'}"))
        return row

    def settle(row):
        """Wait for a backlog to drain; restart a stuck app. Returns False
        when the app is gone for good."""
        recovered, waited = recovery.wait_recovered(lambda: health_probe(stack))
        row["recovery_s"] = round(max(0.0, waited - recovery.SETTLE_S) if recovered else waited, 1)
        if recovered:
            return True
        log(f"    backend did not recover within {recovery.TIMEOUT_S:.0f} s; restarting it")
        row["restarted"] = True
        stack.run("restart", "benchmark")
        if not wait_healthy(stack):
            log("    backend did not come back after a restart")
            return False
        stack.load(scenario, 0, WARMUP_S, workers=PROBE_WORKERS)
        return True

    run("warmup", 0, warmup_s, PROBE_WORKERS)
    probe = run("probe", 0, PROBE_S, PROBE_WORKERS)
    alive = True
    if probe["ok_rps"] > 0:
        held = run("sustained", round_rate(SUSTAIN_SHARE * probe["ok_rps"]), SUSTAIN_S)
        last = held
        for share in FALLBACK_SHARES:
            if last["pass"] or not alive:
                break
            alive = settle(last)
            if alive:
                last = run("fallback", round_rate(share * probe["ok_rps"]), FALLBACK_S)
        if alive and not last["pass"]:
            alive = settle(last)
        if alive:
            burst = run("burst", round_rate(BURST_FACTOR * probe["ok_rps"]), BURST_S)
            alive = settle(burst)
            log(f"    recovered in {burst['recovery_s']:.1f} s" if not burst["restarted"]
                else "    restarted after the burst")
            # A burst at twice the probe's rate that the backend kept up with
            # means the closed-loop probe understated it (some slow down with
            # 256 requests in flight but not at a fixed rate), so hold once
            # more at the usual share of what the burst got through. p99 is
            # not asked of a 10 s burst: its first seconds include a queue.
            if alive and kept_up(burst):
                log("    the burst kept up, so the probe was low; holding at its rate")
                recheck = run("sustained", round_rate(SUSTAIN_SHARE * burst["ok_rps"]), SUSTAIN_S)
                alive = settle(recheck)

    write_csv(rep_dir / "phases.csv", phases)
    # The fixed-rate phases that test the headline, as steps.csv rows, so
    # the report's step view keeps working (the burst is in phases.csv).
    steps = [p for p in phases if p["phase"] in ("sustained", "fallback")]
    write_csv(rep_dir / "steps.csv", sorted(steps, key=lambda r: r["target_rps"]))
    write_timeseries(rep_dir / "timeseries.csv", list(sampler.samples), t0)
    result = {"status": "ok", "image_digest": digest, "quick": headline(phases)}
    if probe["ok_rps"] <= 0:
        result = {"status": "error", "error": "no successful replies in the capacity probe", "image_digest": digest}
    elif not alive:
        result["status"] = "error"
        result["error"] = "backend did not come back after a restart"
    h = result.get("quick")
    if h:
        log(f"    {scenario}: peak {h['peak_rps']:.0f}, sustained {h['sustained_rps']}, "
            f"burst err {h['burst_error_rate'] or 0:.2%}")
    return result
