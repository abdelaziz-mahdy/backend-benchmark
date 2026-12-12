"""How many requests a second the load tool can send on this machine.

Once per run, a do-nothing Go server (bench/calibrate) runs on the app and
database cores together, so it outpaces the load tool, and the load tool hits
it with closed loops from its usual cores. The best rate, per load-tool core,
is stored in run.json; quick mode scales it to the cores a phase runs on and
marks results within CEILING_SHARE of it as limited by the tool."""
from .manifest import Item, Variant
from .stack import BENCH, Stack, log, read_summary, wait_healthy

WARMUP_S = 5
MEASURE_S = 15
WORKERS = (512, 1024)


def server_cpuset(cpus):
    """App and database cores together: every core the load tool doesn't use."""
    first = int(cpus["app"].split("-")[0])
    last = int(cpus["db"].split("-")[-1])
    return f"{first}-{last}"


def calibration_item():
    return Item(key="calibrate", path="calibrate", app_dir=BENCH / "calibrate",
                manifest={"name": "load tool calibration"}, variant=Variant(id="none", db="none"),
                scenarios=["no_db"])


def measure(cpus, out_dir):
    """{"rps", "cores", "per_core", "workers"} for the load tool on its usual
    cores, or None when the calibration server would not start."""
    stack = Stack(calibration_item(), {**cpus, "app": server_cpuset(cpus)}, out_dir=out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    log("== load tool ceiling: build")
    if stack.build().returncode != 0:
        log("   calibration server did not build; results won't be checked against the tool's limit")
        return None
    stack.down()
    try:
        stack.up()
        if not wait_healthy(stack):
            log("   calibration server did not start")
            return None
        stack.write_targets("no_db")
        stack.load("no_db", 0, WARMUP_S, workers=WORKERS[0])
        best, best_workers = 0.0, None
        for w in WORKERS:
            name = f"calibrate-{w}.json"
            stack.load("no_db", 0, MEASURE_S, out_name=name, workers=w)
            summary = read_summary(out_dir / name)
            span = summary.get("span_s") or MEASURE_S
            rps = summary.get("success", 0) / span if span else 0.0
            log(f"   {w:>5} workers -> {rps:>9.0f} replies a second")
            if rps > best:
                best, best_workers = rps, w
    finally:
        stack.down()
    if best <= 0:
        return None
    cores = cpus["k6_cores"]
    log(f"   load tool ceiling: {best:.0f} a second on {cores} cores ({best / cores:.0f} per core)")
    return {"rps": round(best, 1), "cores": cores, "per_core": round(best / cores, 1), "workers": best_workers}
