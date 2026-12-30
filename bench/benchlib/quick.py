"""Quick mode (methodology v7-quick), the default run: about three minutes per
scenario, one container per variant. Design:
docs/superpowers/specs/2026-12-12-adaptive-quick-mode-design.md

Per scenario:
  1. warm-up: closed loop (WARMUP_S, longer for the first scenario)
  2. peak: two closed loops, PROBE_WORKERS each for PROBE_S; peak = the most
     successful replies per second of the two (some backends do better with
     fewer requests in flight)
  3. search: fixed-rate steps of SEARCH_STEP_S, starting at SEARCH_START of
     the peak and growing by SEARCH_GROW while they pass the SLO; after the
     first miss, halving the gap between the best rate that passed and the
     lowest that failed, until they are within SEARCH_PRECISION of the peak
     or SEARCH_MAX_STEPS ran. A passing step raises the peak (a JVM still
     warming up answers fewer in the closed loops than it can later). If the
     lowest rate that missed was tried before any rate held, it is tried once
     more, and if it passes, every miss from before then is dropped and the
     search resumes above it: early steps can cost more per request than later ones
     (FOAM3 on 2026-12-13: about 290 us of processor per request in its first
     steps, 200 us later), so an early miss may only mean "not warm yet".
     A step that can no longer pass ends early (loadpump -give-up-over): more
     than 1% of all the requests it would send were already slow or failed,
     so its verdict is the one the full step would give. Failed steps were a
     third of the running time (309 scenarios of v6-quick). Steps that pass
     always run in full: replayed at 8 s, one in seven verdicts changed.
     A step under SEARCH_AGAIN_UNDER of the peak that missed runs once more,
     as does any under the peak that ended within SEARCH_START_S. The backend
     has just answered more than that, so one pause of the machine or its disk
     is the likelier cause, and a miss rules out every rate above it (Actix,
     no_db, 2026-12-29: 285,000 missed by one 0.15 s pause and 213,750 became
     the result; on its own it held 285,000 with every reply within 14 ms).
  4. confirm: after COOLDOWN_S idle (a miss before it has already waited),
     CONFIRM_S at the best search rate. A rate is out only when it misses
     CONFIRM_TRIES times: one short pause of the machine can end a hold. One
     hold per rate that ended within SEARCH_START_S is not counted: it says
     more about the miss before it than about the rate. The next is CONFIRM_STEP lower (as a share of that rate), or just under what
     the miss answered if that is lower and the miss did not collapse (answer
     under CONFIRM_COLLAPSE of its rate), until one holds or the rate
     falls under CONFIRM_FLOOR of it. The confirmed hold is the headline; a
     15 s step can pass at a rate the app cannot keep up for 30 s (Express,
     Everyday use, 2026-12-12: 12,400 held for 15 s, then about 10,500 was
     all it answered in every 30 s hold, with the app idle between them).
  5. burst: fixed rate at BURST_FACTOR x peak for BURST_S, then recovery:
     seconds until the health path answers fast again. A burst that got its
     whole rate through means the peak was low, so one more confirm runs at
     SUSTAIN_SHARE of what it got through.

no_db leaves Postgres idle, so its phases give the load tool the database
cores too. The fastest result possible on the machine, measured once per run
(calibrate.py), marks results the tool, not the backend, limited.
"""
import shutil
import time

from . import power, recovery, slo
from .stack import (OPEN_MAX_CONNS, PROJECT, health_probe, log, needs_seed, read_summary, start, usage_fields,
                    wait_healthy, write_csv, write_timeseries)
from .stats import Sampler

METHODOLOGY = "v7-quick"
# Writes last, so the read scenarios see exactly the seeded table. app_mix
# writes only to its own post table, so it can run before db_write.
ORDER = ["no_db", "db_read", "db_mixed", "app_mix", "db_write"]
FIRST_WARMUP_S = 20
WARMUP_S = 10
PROBE_S = 10
PROBE_WORKERS = (64, 256)
SEARCH_START = 0.8
SEARCH_GROW = 1.15  # until a step fails, each pass grows the rate by this: a fixed rate can beat a closed loop
SEARCH_DROP = 0.6  # before any pass, a miss drops to this share of the missed rate
SEARCH_STEP_S = 15
SEARCH_MAX_STEPS = 7
SEARCH_START_S = 2  # a step that ended this soon says nothing about the rate, only about the start
SEARCH_AGAIN_UNDER = 0.9  # a miss under this share of the peak is tried once more
SEARCH_PRECISION = 0.04  # stop when pass and fail are this close, as a share of peak
RETEST_EXTRA_STEPS = 4  # steps the early-miss retest may add: itself and the search above it
CONFIRM_S = 30
CONFIRM_TRIES = 2  # holds at one rate before it counts as missed
CONFIRM_STEP = 0.05  # after a missed hold, the next is this share of the best search rate lower...
CONFIRM_UNDER = 0.95  # ...or this share of what the miss answered, if that is lower...
CONFIRM_COLLAPSE = 0.75  # ...unless it answered under this share of its rate: then it collapsed
CONFIRM_FLOOR = 0.5  # no hold under this share of the best search rate
COOLDOWN_S = 5  # idle before a confirm, so a missed step's backlog can't spill into it
SUSTAIN_SHARE = 0.8  # of what a burst got through, for its recheck
BURST_FACTOR = 2
BURST_S = 10
BURST_CONNS = 10000  # a burst is many clients at once, so it may open this many connections
MIN_RATE = 50
CEILING_SHARE = 0.9  # within this share of the load tool's ceiling = tool-limited

PARAMS = {
    "first_warmup_seconds": FIRST_WARMUP_S,
    "warmup_seconds": WARMUP_S,
    "probe_seconds": PROBE_S,
    "probe_workers": list(PROBE_WORKERS),
    "search_start_share": SEARCH_START,
    "search_grow": SEARCH_GROW,
    "search_step_seconds": SEARCH_STEP_S,
    "search_max_steps": SEARCH_MAX_STEPS,
    "search_precision_share": SEARCH_PRECISION,
    "confirm_seconds": CONFIRM_S,
    "search_start_seconds": SEARCH_START_S,
    "search_again_under_share": SEARCH_AGAIN_UNDER,
    "confirm_tries": CONFIRM_TRIES,
    "confirm_step_share": CONFIRM_STEP,
    "confirm_under_share": CONFIRM_UNDER,
    "confirm_collapse_share": CONFIRM_COLLAPSE,
    "confirm_floor_share": CONFIRM_FLOOR,
    "retest_early_miss": True,
    "cooldown_seconds": COOLDOWN_S,
    "burst_factor": BURST_FACTOR,
    "burst_seconds": BURST_S,
    "burst_connections": BURST_CONNS,
    "fixed_rate_connections": OPEN_MAX_CONNS,
    "give_up_early": True,
    "ceiling_share": CEILING_SHARE,
    "order": ORDER,
}


def ordered(scenarios):
    return sorted(scenarios, key=lambda s: ORDER.index(s) if s in ORDER else len(ORDER))


def round_rate(rps):
    """A fixed rate from a measured one: nearest 50, at least MIN_RATE."""
    return max(MIN_RATE, int(round(rps / 50.0) * 50))


def phase_row(phase, rate, duration_s, summary, workers=0):
    """One phase as a step row (slo.step_from_loadgen keys) plus phase,
    workers and, for closed loops, rates over the measured span.

    A fixed-rate phase counts its answers over the seconds it sent load, like
    achieved_rps: its span also covers replies that came in late, and a few
    requests stuck until the 60 s timeout would double it (FOAM3, no_db,
    2026-12-14: 1,300 of 595,000 stuck, so 19,800 a second read as 9,600)."""
    stopped = summary.get("stopped_s") or 0.0  # gave up this far in
    duration_s = stopped or duration_s
    row = {"phase": phase, "workers": workers}
    row.update(slo.step_from_loadgen(rate, duration_s, summary))
    span = summary.get("span_s") or duration_s
    seconds = duration_s if rate else span
    row["stopped_s"] = round(stopped, 2)
    row["ok_rps"] = summary.get("success", 0) / seconds if seconds else 0.0
    if not rate:
        # A closed loop has no target: achieved is what it got over its span.
        row["achieved_rps"] = row["requests"] / span if span else 0.0
        row["dropped"] = 0
    return row


def ended_at_start(row):
    """True when a step gave up within SEARCH_START_S."""
    return 0 < (row["stopped_s"] or 0) < SEARCH_START_S


def try_again(row, peak):
    """Whether a search step that missed runs once more."""
    rate = row["target_rps"]
    return not row["pass"] and (rate < SEARCH_AGAIN_UNDER * peak or (rate < peak and ended_at_start(row)))


def kept_up(row):
    """True when a fixed-rate phase got its target through without errors,
    whatever its latency."""
    return (row["requests"] > 0 and row["error_rate"] < slo.SLO_ERROR_RATE
            and row["achieved_rps"] >= slo.SLO_ACHIEVED_RATIO * row["target_rps"])


def next_search_rate(peak, best_pass, lowest_fail, tested):
    """The next search step, or None to stop. best_pass / lowest_fail are the
    best rate that passed and the lowest that failed so far (None if none)."""
    if peak <= 0:
        return None
    if best_pass is None and lowest_fail is None:
        rate = round_rate(SEARCH_START * peak)
    elif best_pass is None:
        rate = round_rate(SEARCH_DROP * lowest_fail)
    elif lowest_fail is None:
        rate = round_rate(SEARCH_GROW * best_pass)
    else:
        if lowest_fail - best_pass <= SEARCH_PRECISION * peak:
            return None
        rate = round_rate((best_pass + lowest_fail) / 2)
    if rate in tested or (best_pass is None and lowest_fail is not None and rate >= lowest_fail):
        return None
    return rate


def next_confirm_rate(best_pass, missed):
    """The hold after a missed one (a phase row), or None below the floor.

    A miss that still answered most of its rate shows what the backend keeps
    up for 30 s, so the next hold goes just under that. One that answered
    under CONFIRM_COLLAPSE of its rate collapsed: a queue built up and slowed
    every reply, so what it answered says nothing about what it can hold
    (Phoenix, db_read, 2026-12-14: missed 20,700 answering 11,100, after
    confirming 21,000 in the two runs before), and the next hold is only
    CONFIRM_STEP lower. So is the one after a hold that gave up early: it was
    too short to show what the backend keeps up."""
    target = missed["target_rps"]
    ok = missed.get("ok_rps") or 0
    rate = target - CONFIRM_STEP * best_pass
    if ok >= CONFIRM_COLLAPSE * target and not missed.get("stopped_s"):
        rate = min(rate, CONFIRM_UNDER * ok)
    rate = round_rate(rate)
    return rate if rate >= CONFIRM_FLOOR * best_pass else None


def headline(phases, ceiling_rps=None):
    """Summary of one scenario's phases (dicts with phase, pass, ...)."""
    probes = [p for p in phases if p["phase"].startswith("probe")]
    probe = max(probes, key=lambda p: p["ok_rps"]) if probes else None
    confirmed = [p for p in phases if p["phase"] == "confirm" and p.get("pass")]
    searched = [p for p in phases if p["phase"] == "search" and p.get("pass")]
    best = max(confirmed or searched, key=lambda p: p["target_rps"]) if (confirmed or searched) else None
    bursts = [p for p in phases if p["phase"] == "burst"]
    burst = bursts[-1] if bursts else None
    # The peak is the most answered in a probe or a passing fixed-rate phase:
    # a fixed rate can beat a closed loop that its workers held back.
    peak = max([probe["ok_rps"] if probe else 0.0]
               + [p["ok_rps"] for p in phases if p.get("pass") and p.get("ok_rps")])
    fails = [p["target_rps"] for p in phases if p["phase"] == "search" and p.get("pass") is False]
    above = [f for f in fails if best and f > best["target_rps"]]
    tool_limited = any(p.get("k6_bound") for p in phases if p["phase"] != "burst" and p["phase"] != "warmup")
    if ceiling_rps:
        tool_limited = tool_limited or peak >= CEILING_SHARE * ceiling_rps
    return {
        "peak_rps": peak,
        "probe_p99_ms": probe["p99_ms"] if probe else None,
        "probe_workers": probe.get("workers") if probe else None,
        "sustained_rps": best["target_rps"] if best else 0,
        "sustained_share": (best["target_rps"] / peak) if best and peak else 0.0,
        "sustained_p99_ms": best["p99_ms"] if best else None,
        "confirmed": bool(confirmed),
        "search_steps": sum(1 for p in phases if p["phase"] == "search"),
        # How far the lowest failed step sat above the headline, as a share
        # of peak: the headline is within this of the real limit.
        "precision_share": ((min(above) - best["target_rps"]) / peak) if above and peak else None,
        "burst_rps": burst["target_rps"] if burst else 0,
        "burst_achieved_rps": burst["achieved_rps"] if burst else 0.0,
        "burst_error_rate": burst["error_rate"] if burst else None,
        "burst_p99_ms": burst["p99_ms"] if burst else None,
        "recovery_s": burst.get("recovery_s") if burst else None,
        "restarted": any(p.get("restarted") for p in phases),
        "loadgen_ceiling_rps": ceiling_rps,
        "loadgen_bound": tool_limited,
    }


def loadgen_cores(cpus, scenario, embedded_store=False):
    """The load tool's cpuset and core count for a scenario: no_db adds the
    idle database cores to its own, unless the app runs on them."""
    if scenario != "no_db" or "db" not in cpus or embedded_store:
        return cpus["k6"], cpus["k6_cores"]
    first = int(cpus["db"].split("-")[0])
    last = int(cpus["k6"].split("-")[-1])
    return f"{first}-{last}", last - first + 1


def run_variant(stack, item, scenarios, run_dir, digest, cpus, ceilings=None,
                on_done=lambda scenario, result: None):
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
            cpuset, cores = loadgen_cores(cpus, scenario, item.variant.embedded_store)
            ceiling = (ceilings or {}).get(scenario)
            results[scenario] = measured_on_ac(
                lambda: run_scenario(stack, scenario, rep_dir, digest, cores, sampler,
                                     FIRST_WARMUP_S if i == 0 else WARMUP_S,
                                     loadgen_cpuset=cpuset, ceiling_rps=ceiling),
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


def run_scenario(stack, scenario, rep_dir, digest, k6_cores, sampler, warmup_s,
                 loadgen_cpuset=None, ceiling_rps=None):
    rep_dir.mkdir(parents=True, exist_ok=True)
    stack.env["OUT_DIR"] = str(rep_dir)
    stack.write_targets(scenario)
    t0 = time.time()
    phases = []

    def run(phase, rate, duration_s, workers=0):
        # Fixed-rate phases are named by rate, as deep steps are, so the
        # report finds the summary of the headline step (bytes per request).
        name = f"vg-{rate:05d}-{phase}.json" if rate else f"vg-{phase}.json"
        begin = time.time()
        res = stack.load(scenario, rate, duration_s, out_name=name, workers=workers, cpuset=loadgen_cpuset,
                         give_up=phase in ("search", "confirm"))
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
            + ("" if row["pass"] is None else f" {'PASS' if row['pass'] else 'FAIL'}")
            + (f", gave up after {row['stopped_s']:.1f} s" if row["stopped_s"] else ""))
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
        stack.load(scenario, 0, WARMUP_S, workers=PROBE_WORKERS[-1], cpuset=loadgen_cpuset)
        return True

    def hold(phase, rate, duration_s):
        """A fixed-rate phase; settles after a miss. Returns (row, alive)."""
        row = run(phase, rate, duration_s)
        return row, (settle(row) if not row["pass"] else True)

    run("warmup", 0, warmup_s, PROBE_WORKERS[-1])
    probes = [run(f"probe-{w}", 0, PROBE_S, w) for w in PROBE_WORKERS]
    peak = max(p["ok_rps"] for p in probes)
    alive = True
    if peak > 0:
        best_pass, tested, fails = None, set(), {}  # fails: rate -> missed before anything passed
        retested = False
        steps = 0
        while alive and steps < SEARCH_MAX_STEPS + (RETEST_EXTRA_STEPS if retested else 0):
            lowest_fail = min(fails) if fails else None
            rate = next_search_rate(peak, best_pass, lowest_fail, tested)
            if rate is None:
                # A miss before anything passed may only mean "not warm
                # yet": try it once more, then resume above it.
                if retested or lowest_fail is None or not best_pass or not fails[lowest_fail]:
                    break
                retested = True
                rate = lowest_fail
                del fails[lowest_fail]
            tested.add(rate)
            steps += 1
            row, alive = hold("search", rate, SEARCH_STEP_S)
            # A backend that misses every step gets one repeat, not one each.
            if alive and (best_pass or steps == 1) and try_again(row, peak):
                row, alive = hold("search", rate, SEARCH_STEP_S)
            if row["pass"]:
                best_pass = max(best_pass or 0, rate)
                peak = max(peak, row["ok_rps"])
                if retested and rate == lowest_fail:
                    # Warm now: the other misses from before anything passed are suspect too.
                    tested -= {r for r, cold in fails.items() if cold}
                    fails = {r: cold for r, cold in fails.items() if not cold}
            else:
                fails[rate] = best_pass is None
        if alive and best_pass:
            rate, tries, spared = best_pass, 0, False
            while rate:
                if phases[-1]["pass"]:  # after a miss, settle() has waited
                    time.sleep(COOLDOWN_S)
                row, alive = hold("confirm", rate, CONFIRM_S)
                if row["pass"] or not alive:
                    break
                if ended_at_start(row) and not spared:
                    spared = True
                    continue
                tries += 1
                if tries == CONFIRM_TRIES:
                    rate, tries, spared = next_confirm_rate(best_pass, row), 0, False
        if alive:
            burst = run("burst", round_rate(BURST_FACTOR * peak), BURST_S, BURST_CONNS)
            alive = settle(burst)
            log(f"    recovered in {burst['recovery_s']:.1f} s" if not burst["restarted"]
                else "    restarted after the burst")
            # A burst at twice the peak that the backend kept up with means
            # the peak was low (it slows down with many requests in flight but
            # not at a fixed rate), so confirm once more at the usual share of
            # what the burst got through. p99 is not asked of a 10 s burst:
            # its first seconds include a queue.
            if alive and kept_up(burst):
                log("    the burst kept up, so the peak was low; confirming at its rate")
                time.sleep(COOLDOWN_S)
                _, alive = hold("confirm", round_rate(SUSTAIN_SHARE * burst["ok_rps"]), CONFIRM_S)

    write_csv(rep_dir / "phases.csv", phases)
    # The fixed-rate phases that test the headline, as steps.csv rows, so
    # the report's step view keeps working (the burst is in phases.csv).
    steps = [p for p in phases if p["phase"] in ("search", "confirm")]
    write_csv(rep_dir / "steps.csv", sorted(steps, key=lambda r: r["target_rps"]))
    write_timeseries(rep_dir / "timeseries.csv", list(sampler.samples), t0)
    result = {"status": "ok", "image_digest": digest, "quick": headline(phases, ceiling_rps)}
    if peak <= 0:
        result = {"status": "error", "error": "no successful replies in the capacity probe", "image_digest": digest}
    elif not alive:
        result["status"] = "error"
        result["error"] = "backend did not come back after a restart"
    h = result.get("quick")
    if h:
        log(f"    {scenario}: peak {h['peak_rps']:.0f}, sustained {h['sustained_rps']}"
            f"{'' if h['confirmed'] else ' (unconfirmed)'}, burst err {h['burst_error_rate'] or 0:.2%}"
            + (", at the load tool's limit" if h["loadgen_bound"] else ""))
    return result
