"""The docker compose stack for one backend variant, and the helpers both
run modes (quick and deep) share: health checks, seeding, CSV output."""
import csv
import datetime as dt
import json
import os
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

from . import manifest, slo, targets

BENCH = Path(__file__).resolve().parent.parent
PORT = int(os.environ.get("BENCH_PORT", "18000"))
# Overrides compose.yaml's "name: bench" so two stacks can coexist.
PROJECT = os.environ.get("COMPOSE_PROJECT_NAME", "bench")
HEALTH_TIMEOUT_S = 240
# A fixed-rate step opens at most this many connections, as a proxy in front
# of the app would. When all are busy, requests wait their turn and the wait
# counts as latency. With 10,000, a pause of a few ms opened thousands of
# connections at once and grew into a long one (Axum, no_db at 200,000 a
# second, 2026-12-28: p99 365 ms, against 36 ms with 1,000).
OPEN_MAX_CONNS = 1000


def log(msg):
    print(f"[{dt.datetime.now():%H:%M:%S}] {msg}", flush=True)


def cores_in(cpuset):
    first, _, last = cpuset.partition("-")
    return int(last or first) - int(first) + 1


def app_resources(cpus, embedded_store=False):
    """(cpuset, cores, memory) for the app. An app with its store inside
    gets the database's cores and memory too (2 GB each)."""
    if not embedded_store:
        return cpus["app"], cores_in(cpus["app"]), "2g"
    cpuset = f"{cpus['app'].split('-')[0]}-{cpus['db'].split('-')[-1]}"
    return cpuset, cores_in(cpuset), "4g"


class Stack:
    """docker compose wrapper for one item."""

    def __init__(self, item, cpus, out_dir=None):
        self.item = item
        self.env = dict(os.environ)
        app_cpus, app_cores, app_mem = app_resources(cpus, item.variant.embedded_store)
        self.env.update(
            APP_CPUSET=app_cpus,
            APP_CORES=str(app_cores),
            APP_MEM=app_mem,
            DB_CPUSET=cpus["db"],
            K6_CPUSET=cpus["k6"],
            APP_DIR=str(item.app_dir),
            BACKEND_SLUG=item.key,
            FRAMEWORK_VERSION=item.history_version,
            DATABASE_HOST=item.database_host,
            BENCH_VARIANT=item.variant.id,
            BENCH_PORT=str(PORT),
            OUT_DIR=str(out_dir or BENCH / ".tmp"),
            TARGETS_DIR=str(BENCH / ".tmp" / "targets" / item.key),
        )

    def _cmd(self, *args, load=False):
        cmd = ["docker", "compose", "-f", str(BENCH / "compose.yaml"), "--project-directory", str(BENCH)]
        for p in self.item.profiles + (["load"] if load else []):
            cmd += ["--profile", p]
        return cmd + list(args)

    def run(self, *args, load=False, check=False, capture=True, timeout=None, env=None):
        return subprocess.run(
            self._cmd(*args, load=load),
            env={**self.env, **(env or {})},
            capture_output=capture,
            text=True,
            check=check,
            timeout=timeout,
        )

    def build(self):
        return self.run("build", "benchmark")

    def image_digest(self):
        out = subprocess.run(
            ["docker", "image", "inspect", f"bench-app-{self.item.key}", "--format", "{{.Id}}"],
            capture_output=True,
            text=True,
        )
        return out.stdout.strip()

    def up(self):
        return self.run("up", "-d", "--wait-timeout", "120", "benchmark")

    def down(self):
        self.run("down", "-v", "--remove-orphans", load=True)

    def k6(self, script, out_name=None, **env):
        args = ["run", "--rm", "--no-deps", "k6", "run", "--quiet", "--no-color"]
        if out_name:
            args += ["--summary-export", f"/out/{out_name}"]
        env.setdefault("API_STYLE", self.item.api_style)
        if self.item.variant.accept_gzip:
            env.setdefault("ACCEPT_GZIP", "1")
        for k, v in env.items():
            args += ["-e", f"{k}={v}"]
        args.append(f"/scenarios/{script}")
        return self.run(*args, load=True)

    def write_targets(self, scenario):
        """The scenario's request list for the load tool, in TARGETS_DIR."""
        out = Path(self.env["TARGETS_DIR"])
        out.mkdir(parents=True, exist_ok=True)
        targets.write(
            out / f"{scenario}.jsonl", scenario, self.item.api_style, "http://benchmark:8000",
            accept_gzip=self.item.variant.accept_gzip,
        )

    def load(self, scenario, rate, duration_s, out_name=None, workers=None, cpuset=None, give_up=False):
        """One load phase with loadpump. With a rate, a fixed-rate (open model)
        step on at most OPEN_MAX_CONNS connections, or workers if given; with
        rate 0 and workers, a closed loop: that many workers each
        send the next request as soon as the last reply arrives, which
        measures the most the app answers. With give_up, a fixed-rate step
        ends as soon as it is sure to miss the SLO: more than 1% of all the
        requests it would send were slow, or failed. The result, one JSON,
        goes to out_name in OUT_DIR."""
        cmd = (
            f"loadpump -json -targets /targets/{scenario}.jsonl -rate {rate} "
            f"-conns {workers or OPEN_MAX_CONNS} -duration {duration_s}s -timeout 60s"
        )
        if give_up:
            cmd += f" -give-up-over {slo.SLO_P99_MS:g}ms"
        if self.item.api_style == "foam_rpc":
            cmd += f" -body-must-contain '{targets.FOAM_OK.decode()}'"
        dest = f"/out/{out_name}" if out_name else "/dev/null"
        # cpuset: run the load tool on other cores than K6_CPUSET (quick mode
        # gives no_db the idle database cores as well).
        return self.run("run", "--rm", "--no-deps", "loadpump", f"{cmd} > {dest}",
                        load=True, env={"K6_CPUSET": cpuset} if cpuset else None)

    def logs(self):
        return self.run("logs", "--no-color", "--tail", "60", "benchmark").stdout


def health_probe(stack):
    """One health request: (ok, seconds)."""
    url = f"http://127.0.0.1:{PORT}{stack.item.health_path}"
    start = time.monotonic()
    try:
        with urllib.request.urlopen(url, timeout=5) as r:
            return r.status == 200, time.monotonic() - start
    except (urllib.error.URLError, ConnectionError, TimeoutError, OSError):
        return False, time.monotonic() - start


def wait_healthy(stack):
    deadline = time.time() + HEALTH_TIMEOUT_S
    url = f"http://127.0.0.1:{PORT}{stack.item.health_path}"
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    return True
        except (urllib.error.URLError, ConnectionError, TimeoutError, OSError):
            pass
        state = stack.run("ps", "-a", "benchmark", "--format", "{{.State}}").stdout.strip()
        if state in ("exited", "dead"):
            return False
        time.sleep(2)
    return False


def vacuum_db(stack):
    """VACUUM ANALYZE after seeding. Otherwise autovacuum and autoanalyze
    start on the fresh rows about a minute later, in the middle of a step,
    and add rare slow replies (p999 5 ms to 88 ms in Go db_read on
    2026-11-19). Returns None for a backend without Postgres."""
    if not stack.item.db_service:
        return None
    return stack.run("exec", "-T", stack.item.db_service, "psql", "-U", "postgres", "-c", "VACUUM ANALYZE")


def start(stack, seed):
    """Fresh stack: down, up, wait for health, settle, and (when seed) insert
    the seed rows through the API and VACUUM ANALYZE. Returns None when ready,
    else a result dict with status and error (the stack is down again)."""
    stack.down()
    up = stack.up()
    if up.returncode != 0 or not wait_healthy(stack):
        logs = stack.logs()
        stack.down()
        return {"status": "unhealthy", "error": (up.stderr or "")[-2000:] + logs[-2000:]}
    time.sleep(5)  # let start-up work (JIT, pools, build leftovers) settle
    if seed:
        res = stack.k6("seed.js", SEED_ROWS=slo.SEED_ROWS)
        if res.returncode != 0:
            logs = stack.logs()
            stack.down()
            return {"status": "error", "error": "seeding failed: " + (res.stdout + res.stderr)[-2000:] + logs[-1000:]}
        vac = vacuum_db(stack)
        if vac is not None and vac.returncode != 0:
            stack.down()
            return {"status": "error", "error": "VACUUM ANALYZE failed: " + (vac.stdout + vac.stderr)[-2000:]}
    return None


def needs_seed(scenarios):
    """Whether seed.js has to insert notes: app_mix's data comes from bench/sql."""
    return any(s in manifest.DB_SCENARIOS and s not in manifest.APP_SCENARIOS for s in scenarios)


def read_summary(path):
    try:
        return json.loads(path.read_text())
    except (OSError, json.JSONDecodeError):
        return {}


def usage_fields(sampler, start, end, k6_cores):
    """Resource averages of a phase, skipping its first 3 s (start-up)."""
    usage = sampler.window(start + 3, end)
    k6_cpu = usage.get("k6", {}).get("cpu", 0.0)
    return {
        "app_cpu": usage.get("app", {}).get("cpu"),
        "app_mem_mb": usage.get("app", {}).get("mem_mb"),
        "db_cpu": usage.get("db", {}).get("cpu"),
        "db_mem_mb": usage.get("db", {}).get("mem_mb"),
        "k6_cpu": k6_cpu,
        "k6_bound": slo.k6_bound(k6_cpu, k6_cores),
    }


def write_csv(path, rows):
    if not rows:
        return
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)


def write_timeseries(path, samples, t0):
    """One row per second per role: t, role, cpu, mem_mb."""
    buckets = {}
    for t, role, cpu, mem in samples:
        if t < t0:
            continue
        key = (int(t - t0), role)
        b = buckets.setdefault(key, [0.0, 0.0, 0])
        b[0] += cpu
        b[1] += mem
        b[2] += 1
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["t", "role", "cpu", "mem_mb"])
        for (sec, role), (cpu, mem, n) in sorted(buckets.items()):
            w.writerow([sec, role, round(cpu / n, 2), round(mem / n, 2)])
