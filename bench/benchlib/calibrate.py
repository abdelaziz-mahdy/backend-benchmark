"""The fastest any backend can score on this machine.

Once per run, a do-nothing server (bench/calibrate) runs on the app's own
cores and the load tool hits it with closed loops, once from its usual cores
and once from the no_db layout (its cores plus the idle database cores). The
best rate of each is the ceiling for that layout: past it, the load tool and
Docker's network, not the backend, set the number. A third measurement, "app",
reads an 8 KB reply from the usual cores, about what an app_mix feed weighs,
so app_mix gets a ceiling of its own. Stored in run.json as params.loadgen;
quick mode marks results within CEILING_SHARE of it."""
from . import quick
from .manifest import Item, Variant
from .stack import BENCH, Stack, log, read_summary, wait_healthy

WARMUP_S = 5
MEASURE_S = 10
WORKERS = (128, 256, 512)


def calibration_item():
    return Item(key="calibrate", path="calibrate", app_dir=BENCH / "calibrate",
                manifest={"name": "load tool calibration"}, variant=Variant(id="none", db="none"),
                scenarios=["no_db"])


def _best(stack, out_dir, layout, cpuset, scenario="no_db"):
    warm = stack.load(scenario, 0, WARMUP_S, workers=WORKERS[0], cpuset=cpuset)
    if warm.returncode != 0:  # else the last run's files would be read as this one's
        raise SystemExit(f"the load tool does not run:\n{(warm.stdout + warm.stderr)[-2000:]}")
    best, best_workers = 0.0, None
    for w in WORKERS:
        name = f"calibrate-{layout}-{w}.json"
        stack.load(scenario, 0, MEASURE_S, out_name=name, workers=w, cpuset=cpuset)
        summary = read_summary(out_dir / name)
        span = summary.get("span_s") or MEASURE_S
        rps = summary.get("success", 0) / span if span else 0.0
        log(f"   {layout:<7} {w:>4} workers -> {rps:>9.0f} replies a second")
        if rps > best:
            best, best_workers = rps, w
    return {"rps": round(best, 1), "workers": best_workers} if best > 0 else None


def measure(cpus, out_dir):
    """{"default": {"rps", "workers"}, "no_db": {...}, "app": {...}}, or None
    when the calibration server would not start."""
    stack = Stack(calibration_item(), cpus, out_dir=out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    log("== fastest possible result on this machine (load tool calibration)")
    if stack.build().returncode != 0:
        log("   calibration server did not build; results won't be checked against the ceiling")
        return None
    stack.down()
    try:
        stack.up()
        if not wait_healthy(stack):
            log("   calibration server did not start")
            return None
        stack.write_targets("no_db")
        stack.write_targets("calibrate_app")
        out = {"default": _best(stack, out_dir, "default", None),
               "no_db": _best(stack, out_dir, "no_db", quick.loadgen_cores(cpus, "no_db")[0]),
               "app": _best(stack, out_dir, "app", None, scenario="calibrate_app")}
    finally:
        stack.down()
    for layout, r in out.items():
        if r:
            log(f"   ceiling ({layout}): {r['rps']:.0f} a second")
    return out if any(out.values()) else None


def ceiling(loadgen, scenario):
    """The ceiling for a scenario's layout, or None. app_mix uses the 8 KB
    reply's ceiling; runs from before it was measured fall back to "default"."""
    if not loadgen:
        return None
    if scenario == "app_mix":
        r = loadgen.get("app") or loadgen.get("default")
    else:
        r = loadgen.get("no_db" if scenario == "no_db" else "default")
    return r["rps"] if r else None
