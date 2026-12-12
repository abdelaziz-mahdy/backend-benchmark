"""The fastest any backend can score on this machine.

Once per run, a do-nothing Go server (bench/calibrate) runs on the app's own
cores and the load tool hits it with closed loops, once from its usual cores
and once from the no_db layout (its cores plus the idle database cores). The
best rate of each is the ceiling for that layout: past it, the load tool and
Docker's network, not the backend, set the number. Stored in run.json as
params.loadgen; quick mode marks results within CEILING_SHARE of it."""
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


def _best(stack, out_dir, layout, cpuset):
    stack.load("no_db", 0, WARMUP_S, workers=WORKERS[0], cpuset=cpuset)
    best, best_workers = 0.0, None
    for w in WORKERS:
        name = f"calibrate-{layout}-{w}.json"
        stack.load("no_db", 0, MEASURE_S, out_name=name, workers=w, cpuset=cpuset)
        summary = read_summary(out_dir / name)
        span = summary.get("span_s") or MEASURE_S
        rps = summary.get("success", 0) / span if span else 0.0
        log(f"   {layout:<7} {w:>4} workers -> {rps:>9.0f} replies a second")
        if rps > best:
            best, best_workers = rps, w
    return {"rps": round(best, 1), "workers": best_workers} if best > 0 else None


def measure(cpus, out_dir):
    """{"default": {"rps", "workers"}, "no_db": {...}}, or None when the
    calibration server would not start."""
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
        out = {"default": _best(stack, out_dir, "default", None),
               "no_db": _best(stack, out_dir, "no_db", quick.loadgen_cores(cpus, "no_db")[0])}
    finally:
        stack.down()
    for layout, r in out.items():
        if r:
            log(f"   ceiling ({layout}): {r['rps']:.0f} a second")
    return out if any(out.values()) else None


def ceiling(loadgen, scenario):
    """The ceiling for a scenario's layout, or None."""
    if not loadgen:
        return None
    r = loadgen.get("no_db" if scenario == "no_db" else "default")
    return r["rps"] if r else None
