#!/usr/bin/env python3
"""Benchmark runner. Usage: see bench/README.md or `bench/run.sh --help`."""
import argparse
import csv
import datetime as dt
import json
import os
import secrets
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

from benchlib import appcheck, calibrate, deep, foam_rpc, machine, manifest, power, quick, recovery, slo
# Re-exported: tests and older scripts reach these through bench.
from benchlib.deep import climb, run_rep, try_twice  # noqa: F401
from benchlib.stack import BENCH, PORT, Stack, app_resources, log, vacuum_db, wait_healthy  # noqa: F401

ROOT = BENCH.parent
RESULTS = Path(os.environ.get("BENCH_RESULTS", ROOT / "results"))

# ---------------------------------------------------------------- run bookkeeping


def git_sha():
    return subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip() or "nogit"


def git_dirty():
    """True when backends/ or bench/ differ from the recorded commit."""
    out = subprocess.run(
        ["git", "status", "--porcelain", "--", "backends", "bench"], cwd=ROOT, capture_output=True, text=True
    ).stdout
    return bool(out.strip())


def docker_cpusets():
    try:
        return machine.cpusets(int(docker_info().get("cpus") or 0))
    except ValueError as e:
        sys.exit(str(e))


def docker_info():
    out = subprocess.run(
        ["docker", "info", "--format", "{{json .}}"], capture_output=True, text=True
    ).stdout
    try:
        info = json.loads(out)
    except json.JSONDecodeError:
        return {}
    return {"version": info.get("ServerVersion"), "cpus": info.get("NCPU"), "mem_gb": round(info.get("MemTotal", 0) / 2**30, 1)}


def infra_images():
    """Pinned infrastructure images from compose.yaml (db, pgbouncer, k6)."""
    import yaml

    services = yaml.safe_load((BENCH / "compose.yaml").read_text())["services"]
    return {name: svc["image"] for name, svc in services.items() if name != "benchmark"}


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2, sort_keys=True))
    tmp.replace(path)


def mode_params(mode, steps):
    """(methodology, params) that differ between quick and deep runs."""
    if mode == "quick":
        return quick.METHODOLOGY, {"mode": "quick", **quick.PARAMS}
    return slo.METHODOLOGY, {
        "mode": "deep",
        "steps": steps,
        "step_seconds": slo.STEP_SECONDS,
        "warmup_seconds": slo.WARMUP_SECONDS,
        "refine_steps": slo.REFINE_STEPS,
        "refine_tolerance": slo.REFINE_TOLERANCE,
        "near_miss_p90_ratio": slo.NEAR_MISS_P90_RATIO,
        "start_fraction": slo.START_FRACTION,
    }


def new_run(run_id, mode, steps, reps, cpus, contributor):
    m = machine.describe()
    # Random suffix: two contributors on the same day/machine/commit never collide.
    run_id = run_id or f"{dt.date.today():%Y-%m-%d}_{m['slug']}_{git_sha()}_{secrets.token_hex(2)}"
    run_dir = RESULTS / "runs" / run_id
    run_json = run_dir / "run.json"
    if run_json.exists():
        meta = json.loads(run_json.read_text())
        if meta["machine"]["slug"] != m["slug"]:
            sys.exit(f"run {run_id} was recorded on {meta['machine']['slug']}, this is {m['slug']}")
        if meta["params"].get("mode", "deep") != mode:
            sys.exit(f"run {run_id} is a {meta['params'].get('mode', 'deep')} run; pass --mode to match")
        log(f"resuming run {run_id}")
        return run_dir, meta
    methodology, params = mode_params(mode, steps)
    meta = {
        "id": run_id,
        "started_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "git_sha": git_sha(),
        "dirty": git_dirty(),
        "contributor": contributor,
        "machine": m,
        "docker": docker_info(),
        "methodology": methodology,
        "params": {
            **params,
            "recovery_timeout_s": recovery.TIMEOUT_S,
            "reps": reps,
            "seed_rows": slo.SEED_ROWS,
            "slo": {"p99_ms": slo.SLO_P99_MS, "error_rate": slo.SLO_ERROR_RATE, "achieved_ratio": slo.SLO_ACHIEVED_RATIO},
            "cpusets": cpus,
            "memory": {"app": "2g", "db": "2g"},
            "images": infra_images(),
        },
        "items": {},
    }
    write_json(run_json, meta)
    log(f"new run {run_id}")
    return run_dir, meta


def rep_done(rep_dir):
    meta = rep_dir / "meta.json"
    return meta.exists() and json.loads(meta.read_text()).get("status") == "ok"


def cached_from(run_meta, item_key, scenario, digest, reps):
    """Newest earlier run on this machine/methodology with all reps for this image,
    measured against the same shared stack (database, pooler and load-tool images):
    a result taken on another Postgres or load tool is not the same measurement."""
    runs_dir = RESULTS / "runs"
    if not runs_dir.exists():
        return None
    for other in sorted(runs_dir.iterdir(), reverse=True):
        if other.name == run_meta["id"] or not (other / "run.json").exists():
            continue
        meta = json.loads((other / "run.json").read_text())
        if meta["machine"]["slug"] != run_meta["machine"]["slug"] or meta["methodology"] != run_meta["methodology"]:
            continue
        if meta.get("params", {}).get("images") != run_meta["params"]["images"]:
            continue
        entry = meta.get("items", {}).get(item_key, {}).get("scenarios", {}).get(scenario, {})
        if entry.get("status") == "cached":
            continue  # only point at runs that hold the data themselves
        sdir = other / item_key / scenario
        done = [d for d in sdir.glob("rep-*") if rep_done(d)]
        if len(done) >= reps and all(json.loads((d / "meta.json").read_text()).get("image_digest") == digest for d in done):
            return meta["id"]
    return None


# ---------------------------------------------------------------- one rep


def known_best(scenario_dir):
    """Sustainable rate of the first finished rep of this scenario, or 0."""
    path = scenario_dir / "rep-1" / "steps.csv"
    if not path.exists():
        return 0
    with path.open() as f:
        passing = [int(r["target_rps"]) for r in csv.DictReader(f) if r["pass"] == "True"]
    return max(passing, default=0)


def earlier_best(run_meta, item_key, scenario):
    """(rate, run id) of the newest earlier run on this machine that holds a
    first rep for this item and scenario, any methodology; (0, None) if none.
    A first rep starts its ladder near that rate instead of at the bottom:
    the steps far below it always pass and only cost time. If the result has
    dropped a lot since, the rep walks back down (see run_rep)."""
    runs_dir = RESULTS / "runs"
    if not runs_dir.exists():
        return 0, None
    for other in sorted(runs_dir.iterdir(), reverse=True):
        if other.name == run_meta["id"] or not (other / "run.json").exists():
            continue
        meta = json.loads((other / "run.json").read_text())
        if meta["machine"]["slug"] != run_meta["machine"]["slug"]:
            continue
        best = known_best(other / item_key / scenario)
        if best:
            return best, other.name
    return 0, None


# ---------------------------------------------------------------- smoke


def smoke(item, cpus):
    stack = Stack(item, cpus)
    log(f"smoke {item.key}: build")
    b = stack.build()
    if b.returncode != 0:
        print(b.stdout[-3000:], b.stderr[-3000:])
        return False
    stack.down()
    stack.up()
    ok = wait_healthy(stack)
    checks = []
    if ok:
        base = f"http://127.0.0.1:{PORT}"

        rpc = item.api_style in ("serverpod_rpc", "foam_rpc")

        def op(name, arg=None):
            """The four benchmark operations, in the backend's API style."""
            if item.api_style == "foam_rpc":
                _, body = foam_rpc.request(name, arg)
                return foam_rpc.unwrap(*call("POST", foam_rpc.PATH, body, foam_rpc.HEADERS))
            if rpc:
                body = {
                    "no_db": {},
                    "create": {"note": arg},
                    "list": arg,
                    "get": {"id": arg},
                }[name]
                method = {"no_db": "noDbEndpoint", "create": "createNote", "list": "getNotes", "get": "getNote"}[name]
                return call("POST", f"/note/{method}", body)
            if name == "no_db":
                return call("GET", "/no_db_endpoint/")
            if name == "create":
                return call("POST", "/notes/", arg)
            if name == "list":
                return call("GET", f"/notes/?limit={arg['limit']}&offset={arg['offset']}")
            return call("GET", f"/notes/{arg}")

        def call(method, path, body=None, headers=None):
            data = json.dumps(body).encode() if body is not None else None
            req = urllib.request.Request(base + path, data=data, method=method, headers=headers or {"Content-Type": "application/json"})
            try:
                with urllib.request.urlopen(req, timeout=5) as r:
                    return r.status, r.read().decode(errors="replace")
            except urllib.error.HTTPError as e:
                return e.code, e.read().decode(errors="replace")
            except OSError as e:
                return 0, str(e)

        checks.append(("no_db", op("no_db"), {200}))
        if item.scenarios != ["no_db"]:
            checks.append(("create", op("create", {"title": "t", "content": "c"}), {200, 201}))
            checks.append(("create", op("create", {"title": "t2", "content": "c2"}), {200, 201}))
            list_res = op("list", {"limit": 1, "offset": 1})
            checks.append(("list limit=1 offset=1", list_res, {200}))
            try:
                rows = json.loads(list_res[1])
                paged_ok = isinstance(rows, list) and len(rows) == 1 and rows[0].get("title") == "t2"
            except (ValueError, AttributeError, KeyError, IndexError):
                paged_ok = False
            checks.append(("paging returns 1 row, the 2nd note", (200 if paged_ok else 0, list_res[1][:200]), {200}))
            checks.append(("get id=1", op("get", 1), {200}))
            if not rpc:  # RPC returns null with 200 for a missing row
                checks.append(("get missing -> 404", op("get", 999999), {404}))
            elif item.api_style == "foam_rpc":
                status, body = op("get", 999999)
                checks.append(("get missing -> null", (status if body == "null" else 0, body), {200}))
        if "app_mix" in item.scenarios:
            checks += appcheck.checks(call, item.api_style)
    else:
        print(stack.logs())
    stack.down()
    all_ok = ok and all(res[0] in want for _, res, want in checks)
    for name, (status, body), want in checks:
        mark = "ok " if status in want else "BAD"
        log(f"  {mark} {name}: {status} {body[:120]!r}")
    log(f"smoke {item.key}: {'PASS' if all_ok else 'FAIL'}")
    return all_ok


# ---------------------------------------------------------------- main


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--only", help="comma-separated substrings of backend path/key, e.g. go/mux,python; end one in $ for a whole key")
    ap.add_argument("--scenario", help="comma-separated scenarios (default: all the backend supports)")
    ap.add_argument(
        "--mode", choices=["quick", "deep"], default="quick",
        help="quick: ~2 min per scenario, the published result (default); deep: the step search, hours",
    )
    ap.add_argument("--reps", type=int, help="deep mode only (default 3); quick runs one")
    ap.add_argument("--steps", help="override load steps, e.g. 250,500")
    ap.add_argument("--run-id", help="append to / resume this run id")
    ap.add_argument("--force", action="store_true", help="ignore the cross-run cache")
    ap.add_argument(
        "--from-bottom", action="store_true",
        help="first reps climb every step instead of starting near an earlier run's result",
    )
    ap.add_argument("--smoke", action="store_true", help="build, start and check every endpoint; no load")
    ap.add_argument("--list", action="store_true", help="list discovered backends")
    ap.add_argument("--contributor", help="optional name or handle stored in run.json")
    args = ap.parse_args()

    items = manifest.filter_items(manifest.load_items(ROOT), args.only)
    if not items:
        sys.exit("no backends matched")
    if args.list:
        for i in items:
            print(f"{i.key:32} {i.path:28} db={i.variant.db} scenarios={','.join(i.scenarios)}")
        return
    if args.smoke:
        cpus = docker_cpusets()
        results = {i.key: smoke(i, cpus) for i in items}
        failed = [k for k, ok in results.items() if not ok]
        print("\nsmoke:", "all passed" if not failed else "FAILED: " + ", ".join(failed))
        sys.exit(1 if failed else 0)

    steps = [int(s) for s in args.steps.split(",")] if args.steps else slo.STEPS
    wanted = set(args.scenario.split(",")) if args.scenario else None
    cpus = docker_cpusets()
    reps = 1 if args.mode == "quick" else (args.reps or 3)
    run_dir, run_meta = new_run(args.run_id, args.mode, steps, reps, cpus, args.contributor)
    cpus = run_meta["params"]["cpusets"]  # a resumed run keeps its original split
    run_json = run_dir / "run.json"
    # What this invocation will run; bench/status.py reads it to show progress.
    run_meta["plan"] = [
        {"key": i.key, "scenarios": [s for s in i.scenarios if not wanted or s in wanted]} for i in items
    ]
    write_json(run_json, run_meta)
    if args.mode == "quick" and "loadgen" not in run_meta["params"]:
        # Once per run: how fast the load tool itself is on this machine.
        power.wait_for_ac(log)
        run_meta["params"]["loadgen"] = calibrate.measure(cpus, BENCH / ".tmp" / "calibrate")
        write_json(run_json, run_meta)
    loadgen = run_meta["params"].get("loadgen")
    ceilings = {s: calibrate.ceiling(loadgen, s) for s in quick.ORDER}

    for item in items:
        entry = run_meta["items"].setdefault(item.key, {"scenarios": {}})
        entry.update(
            name=item.manifest.get("name", item.key),
            path=item.path,
            language=item.manifest.get("language"),
            framework=item.manifest.get("framework"),
            kind=item.manifest.get("kind"),
            features=manifest.normalize_features(item.manifest.get("features")) or None,
            version=item.version,
            # True for an older release benchmarked for the version history.
            history=bool(item.history_version),
            runtime=item.manifest.get("runtime"),
            variant=item.variant.id,
            db=item.variant.db,
            pgbouncer=item.variant.pgbouncer,
            embedded_store=item.variant.embedded_store,
            app_cores=app_resources(cpus, item.variant.embedded_store)[1],
            group=item.variant.group,
            durability=item.variant.durability,
            api_style=item.api_style,
            notes=item.variant.notes or item.manifest.get("notes"),
            # A variant's own lines (its store, its pool) over the backend's.
            implementation={**(item.manifest.get("implementation") or {}), **(item.variant.implementation or {})} or None,
        )
        stack = Stack(item, cpus)
        log(f"== {item.key}: build")
        b = stack.build()
        if b.returncode != 0:
            entry["status"] = "build_failed"
            entry["error"] = (b.stdout + b.stderr)[-3000:]
            write_json(run_json, run_meta)
            log(f"   build failed, skipping {item.key}")
            continue
        digest = stack.image_digest()
        entry["status"] = "ok"
        entry["image_digest"] = digest
        write_json(run_json, run_meta)  # visible to the report while running
        pending = []
        for scenario in item.scenarios:
            if wanted and scenario not in wanted:
                continue
            sentry = entry["scenarios"].setdefault(scenario, {})
            if not args.force:
                src = cached_from(run_meta, item.key, scenario, digest, reps)
                if src:
                    sentry.update(status="cached", **{"from": src})
                    write_json(run_json, run_meta)
                    log(f"   {scenario}: cached from {src}")
                    continue
            pending.append(scenario)

        def finish(rep_dir, result):
            result.update(
                finished_at=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                framework_version=item.version,
                runtime=item.manifest.get("runtime"),
            )
            write_json(rep_dir / "meta.json", result)

        def close(scenario):
            done = sum(rep_done(run_dir / item.key / scenario / f"rep-{r}") for r in range(1, reps + 1))
            entry["scenarios"][scenario].update(status="ok" if done == reps else "incomplete", reps=done)
            write_json(run_json, run_meta)

        if args.mode == "quick":
            todo = [s for s in pending if not rep_done(run_dir / item.key / s / "rep-1")]
            if todo:
                log(f"   quick: {', '.join(quick.ordered(todo))}")

                def done(scenario, result):
                    rep_dir = run_dir / item.key / scenario / "rep-1"
                    rep_dir.mkdir(parents=True, exist_ok=True)
                    finish(rep_dir, result)
                    close(scenario)
                    if result["status"] != "ok":
                        log(f"   {scenario}: {result['status']} {result.get('error', '')[:200]}")

                quick.run_variant(stack, item, todo, run_dir, digest, cpus, ceilings, on_done=done)
            for scenario in pending:
                close(scenario)
            continue

        for scenario in pending:
            for rep in range(1, reps + 1):
                rep_dir = run_dir / item.key / scenario / f"rep-{rep}"
                if rep_done(rep_dir):
                    log(f"   {scenario} rep {rep}: already done")
                    continue
                log(f"   {scenario} rep {rep}/{reps}")
                if rep > 1:
                    best, best_from = known_best(run_dir / item.key / scenario), "rep 1"
                elif args.from_bottom:
                    best, best_from = 0, None
                else:
                    best, best_from = earlier_best(run_meta, item.key, scenario)
                watch = power.PowerWatch().start()
                try:
                    result = quick.measured_on_ac(
                        lambda: deep.run_rep(stack, item, scenario, steps, rep_dir, digest, cpus["k6_cores"],
                                             best, best_from),
                        watch, rep_dir, f"{scenario} rep {rep}")
                finally:
                    watch.stop()
                result["ladder_from"] = {"rate": best, "source": best_from} if best else None
                finish(rep_dir, result)
                entry["scenarios"][scenario].update(status="running")
                write_json(run_json, run_meta)
                if result["status"] != "ok":
                    log(f"   {scenario} rep {rep}: {result['status']}")
            close(scenario)

    run_meta["finished_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    write_json(run_json, run_meta)
    log("report")
    subprocess.run([sys.executable, str(BENCH / "report" / "report.py")], check=False)


if __name__ == "__main__":
    main()
