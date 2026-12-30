#!/usr/bin/env python3
"""Builds the dashboard data from raw results.

Reads results/runs/*/ (and results/legacy/summary_v1.json) and writes the
dashboard's data, split per run and backend, into site/public/data/ (see
write_site_data), with the Contributions page from docs/contributions.yaml.

These files are generated (CI does it before deploying) and are not committed,
so result PRs only ever add a new results/runs/<run_id>/ folder.

  python3 bench/report/report.py            # build
  python3 bench/report/report.py --check    # validate only, non-zero on problems
"""
import argparse
import csv
import datetime as dt
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "bench"))

from benchlib import manifest as bench_manifest, slo  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import contributions  # noqa: E402

RESULTS = ROOT / "results"
BACKENDS = ROOT / "backends"
# The static site's data, split per run and backend (write_site_data).
DEFAULT_SITE_OUT = ROOT / "site" / "public" / "data"
RELEASE = re.compile(r"\d+(\.\d+)+")
IMPLEMENTATION_KEYS = ["server", "concurrency", "db_access", "pool"]
STEP_FIELDS = [
    "target_rps",
    "achieved_rps",
    "error_rate",
    "p50_ms",
    "p90_ms",
    "p99_ms",
    "p999_ms",
    "app_cpu",
    "app_mem_mb",
    "db_cpu",
    "db_mem_mb",
    "k6_bound",
    "pass",
    "refine",
    "recovery_s",
    "restarted",
]
# Quick runs: each phase in time order (warmup, probe, holds, burst), so the
# dashboard can chart them and mark them on the time axis.
PHASE_FIELDS = [
    "phase",
    "workers",
    "target_rps",
    "achieved_rps",
    "error_rate",
    "p99_ms",
    "start_s",
    "end_s",
    "pass",
    "k6_bound",
    "recovery_s",
    "restarted",
]
REQUIRED_RUN_KEYS = ["id", "started_at", "machine", "methodology", "params", "items"]


class Problems(list):
    def add(self, where, msg):
        self.append(f"{where}: {msg}")


# ---------------------------------------------------------------- parsing


def _num(v):
    if v in (None, "", "None"):
        return None
    if v in ("True", "False"):
        return v == "True"
    try:
        return float(v)
    except ValueError:
        return v


def read_steps(path):
    with path.open() as f:
        rows = [{k: _num(v) for k, v in row.items()} for row in csv.DictReader(f)]
    for r in rows:
        r["requests"] = r.get("requests") or 0
        r["pass"] = bool(r.get("pass"))
        r["k6_bound"] = bool(r.get("k6_bound"))
        r["refine"] = bool(r.get("refine"))
        r["restarted"] = bool(r.get("restarted"))
    return rows


def read_timeseries(path):
    """Columns by role: {"t": [...], "app_cpu": [...], "app_mem_mb": [...], ...}."""
    if not path.exists():
        return {}
    by_t = {}
    with path.open() as f:
        for row in csv.DictReader(f):
            t = int(row["t"])
            slot = by_t.setdefault(t, {})
            slot[f"{row['role']}_cpu"] = float(row["cpu"])
            slot[f"{row['role']}_mem_mb"] = float(row["mem_mb"])
    keys = sorted({k for slot in by_t.values() for k in slot})
    times = sorted(by_t)
    out = {"t": times}
    for k in keys:
        out[k] = [round(by_t[t].get(k), 2) if by_t[t].get(k) is not None else None for t in times]
    return out


# ---------------------------------------------------------------- v2 runs


def rep_bytes(rep_dir, steps):
    """Bytes a request at the rep's result step (the busiest that passed, or
    the first step when none did), from the load generator's own counters:
    replies in (status line, headers and body), requests out. Runs since v3
    keep the load tool's step summary as vg-*.json (named after vegeta),
    older runs k6's (k6-*.json)."""
    passing = [s for s in steps if s["pass"]]
    step = max(passing, key=lambda s: s["target_rps"]) if passing else min(steps, key=lambda s: s["target_rps"])
    rate = int(step["target_rps"])
    # v5 quick runs name fixed-rate files by rate and phase (a search step
    # and a confirm can share a rate); prefer the confirm.
    named = sorted(rep_dir.glob(f"vg-{rate:05d}-*.json"), key=lambda p: "confirm" not in p.name)
    vg = named[0] if named else rep_dir / f"vg-{rate:05d}.json"
    if vg.exists():
        try:
            m = json.loads(vg.read_text())
            n = m["requests"]
            return m["bytes_in"] / n, m["bytes_out"] / n
        except (json.JSONDecodeError, KeyError, TypeError, ZeroDivisionError):
            return None, None
    path = rep_dir / f"k6-{rate:05d}.json"
    if not path.exists():
        return None, None
    try:
        m = json.loads(path.read_text()).get("metrics", {})
        n = m["http_reqs"]["count"]
        return m["data_received"]["count"] / n, m["data_sent"]["count"] / n
    except (json.JSONDecodeError, KeyError, TypeError, ZeroDivisionError):
        return None, None


def scenario_summary(sdir, problems):
    reps, rep_steps, rep_dirs, quicks = [], [], [], []
    for rep_dir in sorted(sdir.glob("rep-*")):
        meta_path = rep_dir / "meta.json"
        if not meta_path.exists():
            continue
        meta = json.loads(meta_path.read_text())
        if meta.get("status") != "ok":
            continue
        steps_path = rep_dir / "steps.csv"
        if not steps_path.exists():
            problems.add(str(rep_dir), "status ok but steps.csv missing")
            continue
        steps = read_steps(steps_path)
        if not steps:
            problems.add(str(rep_dir), "steps.csv is empty")
            continue
        rep = slo.summarize_rep(steps)
        if meta.get("quick"):
            # Quick runs measure peak in the closed-loop probe, not in a step.
            rep["peak_rps"] = meta["quick"]["peak_rps"]
            # The result is the rate quick mode confirmed (a 30 s hold), not
            # the highest 15 s search step: a search step can pass where the
            # confirm then fails. The load-tool flag likewise includes quick
            # mode's check against the measured ceiling.
            if meta["quick"].get("sustained_rps") is not None:
                rep["sustainable_rps"] = meta["quick"]["sustained_rps"]
            if meta["quick"].get("loadgen_bound") is not None:
                rep["loadgen_bound"] = meta["quick"]["loadgen_bound"]
        rep["bytes_in"], rep["bytes_out"] = rep_bytes(rep_dir, steps)
        reps.append(rep)
        rep_steps.append(steps)
        rep_dirs.append(rep_dir)
        quicks.append(meta.get("quick"))
    if not reps:
        return None
    out = slo.aggregate(reps)
    # Times the app had to be restarted because it did not recover from an
    # overloaded step (all reps together).
    out["restarts"] = sum(1 for steps in rep_steps for s in steps if s.get("restarted"))
    mid = slo.median_rep_index(reps)
    out["steps"] = [{k: s.get(k) for k in STEP_FIELDS} for s in rep_steps[mid]]
    out["timeseries"] = read_timeseries(rep_dirs[mid] / "timeseries.csv")
    if quicks[mid]:
        # Quick runs (v4-quick, v5-quick): probe, hold or search, burst phases.
        out["quick"] = quicks[mid]
        phases_path = rep_dirs[mid] / "phases.csv"
        if phases_path.exists():
            out["phases"] = [{k: p.get(k) for k in PHASE_FIELDS} for p in read_steps(phases_path)]
    return out


# ---------------------------------------------------------------- manifests


def _load_yaml(path):
    """Current backend.yaml, or None when PyYAML is missing (CI installs it;
    without it the report still builds, just without the manifest fallback)."""
    try:
        import yaml  # noqa: PLC0415
    except ImportError:
        return None
    return yaml.safe_load(path.read_text()) or {}


_manifests = {}


def current_manifest(backends_dir, rel_path):
    """Manifest at backends/<rel_path>/backend.yaml, cached; {} if absent."""
    key = (str(backends_dir), rel_path)
    if key not in _manifests:
        path = backends_dir / rel_path / "backend.yaml"
        _manifests[key] = (_load_yaml(path) if path.is_file() else None) or {}
    return _manifests[key]


def current_keys(backends_dir):
    """Result keys of today's backends: one per variant listed in
    backends/*/*/backend.yaml, named as bench/benchlib/manifest.py names
    them, without the older releases under `history:`. None when the
    manifests can't be read (no PyYAML, or none found), so nothing is hidden."""
    keys = set()
    for manifest_path in sorted(backends_dir.glob("*/*/backend.yaml")):
        manifest = _load_yaml(manifest_path)
        if manifest is None:
            return None
        slug = manifest_path.parent.relative_to(backends_dir).as_posix().replace("/", "-")
        variants = manifest.get("variants") or [{"id": "postgres"}]
        for v in variants:
            plain = len(variants) == 1 or v.get("suffix") is False
            keys.add(slug if plain else f"{slug}-{v['id']}")
    return keys or None


_current_keys = {}


def _todays_keys(backends_dir):
    key = str(backends_dir)
    if key not in _current_keys:
        _current_keys[key] = current_keys(backends_dir)
    return _current_keys[key]


def display_name(backends_dir, key, item, path):
    """(name, label) for a backend. The name never carries the variant: the
    label ("relic native", "gzip") is shown beside it. A backend that still
    exists takes today's manifest name, so every run uses one spelling;
    one since removed keeps the name its run recorded. Older releases run
    for the version history add their version ("Serverpod 4.0.3").

    The label is the manifest's `label` for the variant (an empty one means
    none: the database label already tells them apart), else the variant
    id when the key carries it. Like notes, it reaches older runs too."""
    name = item.get("name", key)
    version = item.get("version") if item.get("history") else None
    base = key.removesuffix(f"-v{version}") if version else key
    manifest = current_manifest(backends_dir, path) if path else {}
    keys = _todays_keys(backends_dir)
    if keys is not None and base in keys and manifest.get("name"):
        name = manifest["name"]
    variant = item.get("variant")
    label = None
    for v in manifest.get("variants") or []:
        if v.get("id") == variant and "label" in v:
            label = v["label"] or None
            break
    else:
        if variant and base.endswith(f"-{variant}"):
            label = variant
    if version:
        name = f"{name} {version}"
    return name, label


def backend_path_for(backends_dir, key, item):
    """`backends/<lang>/<fw>` for a result key. v2 runs record `path`; older
    runs and legacy keys use the folder slug (`go-mux` -> `go/mux`, with an
    optional `-<variant>` suffix)."""
    path = item.get("path")
    if path:
        return path
    for manifest_path in sorted(backends_dir.glob("*/*/backend.yaml")):
        rel = manifest_path.parent.relative_to(backends_dir).as_posix()
        slug = rel.replace("/", "-")
        if key == slug or key.startswith(slug + "-"):
            return rel
    return None


def pick_implementation(block):
    if not isinstance(block, dict):
        return None
    out = {k: str(block[k]) for k in IMPLEMENTATION_KEYS if block.get(k)}
    return out or None


def implementation_for(backends_dir, key, item):
    """(implementation, source): the block recorded in the run, else the one
    in the current manifest ("manifest"), else (None, None)."""
    recorded = pick_implementation(item.get("implementation"))
    if recorded:
        return recorded, "run"
    path = backend_path_for(backends_dir, key, item)
    if path is None:
        return None, None
    current = pick_implementation(current_manifest(backends_dir, path).get("implementation"))
    if current:
        return current, "manifest"
    return None, None


def notes_for(backends_dir, item, path):
    """A backend's note describes it rather than measuring it, so today's
    manifest wins over the copy a run recorded: a plainer rewording reaches
    older runs too. A variant's own note beats the shared one."""
    if path:
        manifest = current_manifest(backends_dir, path)
        variant = item.get("variant")
        for v in manifest.get("variants") or []:
            if v.get("id") == variant and v.get("notes"):
                return v["notes"]
        if manifest.get("notes"):
            return manifest["notes"]
    return item.get("notes")


def describe_backend(backends_dir, key, item):
    """Implementation fields shared by v2 and legacy summaries."""
    impl, source = implementation_for(backends_dir, key, item)
    path = backend_path_for(backends_dir, key, item)
    api_style = item.get("api_style")
    kind = item.get("kind")
    features = item.get("features")
    manifest = current_manifest(backends_dir, path) if path else {}
    api_style = api_style or manifest.get("api_style")
    # "web_server" or "framework" describes the framework, not the run, so
    # the current backend.yaml wins: a reclassification shows on old runs too.
    kind = manifest.get("kind") or kind
    # What the backend gives you (see benchlib/manifest.FEATURES). Like the
    # kind, the current backend.yaml wins, so a corrected claim shows on
    # past runs too; a backend that is gone keeps what its run recorded.
    features = bench_manifest.normalize_features(manifest.get("features")) or features or None
    return {
        "path": path,
        # The framework's official site or repository, from today's backend.yaml.
        "homepage": manifest.get("homepage"),
        "api_style": api_style or "rest",
        "kind": kind,
        "features": features,
        "implementation": impl,
        "implementation_from": source,
        "notes": notes_for(backends_dir, item, path),
    }


def build_run(run_dir, problems, backends_dir=None):
    backends_dir = backends_dir or BACKENDS
    meta = json.loads((run_dir / "run.json").read_text())
    for key in REQUIRED_RUN_KEYS:
        if key not in meta:
            problems.add(str(run_dir / "run.json"), f"missing {key}")
    if meta.get("id") != run_dir.name:
        problems.add(str(run_dir / "run.json"), f"id {meta.get('id')!r} does not match folder name")
    backends = []
    for key, item in sorted(meta.get("items", {}).items()):
        entry = {
            "key": key,
            "name": item.get("name", key),
            # Set below with today's name: "gzip", "relic native".
            "label": None,
            "language": item.get("language"),
            "framework": item.get("framework"),
            "version": item.get("version"),
            # An older release benchmarked for the version history.
            "history": item.get("history", False),
            "runtime": item.get("runtime"),
            "variant": item.get("variant"),
            "db": item.get("db"),
            "pgbouncer": item.get("pgbouncer", False),
            # Storage tab: an app with its store inside gets the database's
            # cores too; group "storage" keeps it out of the main ranking.
            "embedded_store": item.get("embedded_store", False),
            "app_cores": item.get("app_cores"),
            "group": item.get("group"),
            "durability": item.get("durability"),
            "notes": item.get("notes"),
            "status": item.get("status", "unknown"),
            **describe_backend(backends_dir, key, item),
            "scenarios": {},
        }
        entry["name"], entry["label"] = display_name(backends_dir, key, item, entry["path"])
        for scenario, sentry in sorted(item.get("scenarios", {}).items()):
            source = run_dir
            if sentry.get("status") == "cached":
                source = run_dir.parent / sentry.get("from", "")
                if not source.exists():
                    problems.add(f"{run_dir.name}/{key}/{scenario}", f"cached from missing run {sentry.get('from')}")
                    continue
            summary = scenario_summary(source / key / scenario, problems)
            if summary:
                if source != run_dir:
                    summary["from_run"] = source.name
                entry["scenarios"][scenario] = summary
        backends.append(entry)
    return {
        "id": meta.get("id"),
        "date": (meta.get("started_at") or "")[:10],
        "started_at": meta.get("started_at"),
        "finished_at": meta.get("finished_at"),
        "git_sha": meta.get("git_sha"),
        "dirty": meta.get("dirty", False),
        "contributor": meta.get("contributor"),
        "machine": meta.get("machine", {}),
        "docker": meta.get("docker", {}),
        "methodology": meta.get("methodology"),
        "params": meta.get("params", {}),
        "backends": backends,
    }


# ---------------------------------------------------------------- legacy v1


def build_legacy(path, backends_dir=None):
    """Convert the v1 dashboard data into the v2 summary shape."""
    backends_dir = backends_dir or BACKENDS
    raw = json.loads(path.read_text())
    backends = {}
    first_ts = None
    for name, blob in raw.items():
        label, scenario = name.rsplit(" ", 1)
        key = label.replace(" ", "-")
        lang, _, fw = label.partition(" ")
        s = blob.get("summary", {})
        data = blob.get("data", [])
        for row in data:
            ts = row.get("timestamp")
            if ts and (first_ts is None or ts < first_ts):
                first_ts = ts
        entry = backends.setdefault(
            key,
            {
                "key": key,
                "name": label,
                "language": lang,
                "framework": fw,
                "version": None,
                "runtime": None,
                "variant": "postgres",
                "db": "postgres",
                "status": "ok",
                **describe_backend(backends_dir, key, {}),
                "scenarios": {},
            },
        )

        def stat(v):
            return {"median": v, "min": v, "max": v} if v is not None else None

        entry["scenarios"][scenario] = {
            "reps": 1,
            "sustainable_rps": None,
            "peak_rps": None,
            "avg_rps": stat(s.get("Average Requests/s")),
            "p50_ms": stat(s.get("Average Response Time 50% (ms)")),
            "p90_ms": None,
            "p99_ms": stat(s.get("Average Response Time 99% (ms)")),
            "p999_ms": None,
            "error_rate": stat(
                (s.get("Average Failures/s") or 0) / s["Average Requests/s"] if s.get("Average Requests/s") else None
            ),
            "app_cpu": stat(s.get("Average Server CPU Usage")),
            "app_mem_mb": stat(s.get("Average Server Memory (MB)")),
            "db_cpu": stat(s.get("Average Database CPU Usage")),
            "db_mem_mb": stat(s.get("Average Database Memory (MB)")),
            "spread": 0.0,
            "unstable": False,
            "loadgen_bound": False,
            "steps": [],
            "timeseries": {
                "t": [r.get("Timestamp") for r in data],
                "rps": [r.get("Requests/s") for r in data],
                "p99_ms": [r.get("99%") for r in data],
                "users": [r.get("User Count") for r in data],
                "app_cpu": [r.get("benchmark_cpu_usage") for r in data],
                "app_mem_mb": [r.get("benchmark_mem_usage_mb") for r in data],
                "db_cpu": [r.get("db_cpu_usage") for r in data],
            },
        }
    date = dt.datetime.fromtimestamp(first_ts, dt.timezone.utc).date().isoformat() if first_ts else None
    return {
        "id": "legacy-v1",
        "kind": "legacy",
        "date": date,
        "started_at": None,
        "finished_at": None,
        "git_sha": None,
        "dirty": False,
        "contributor": None,
        "machine": {"slug": "m2pro-10c-32g", "cpu": "Apple M2 Pro", "cores": 10, "ram_gb": 32},
        "docker": {},
        "methodology": "v1",
        "params": {"tool": "locust", "users": 10000, "runtime_s": 120, "app_cpus": 1.0},
        "backends": sorted(backends.values(), key=lambda b: b["key"]),
    }


# ---------------------------------------------------------------- main


def clean(v):
    """NaN/inf -> None so the output is strict JSON."""
    if isinstance(v, float) and (v != v or v in (float("inf"), float("-inf"))):
        return None
    if isinstance(v, dict):
        return {k: clean(x) for k, x in v.items()}
    if isinstance(v, list):
        return [clean(x) for x in v]
    return v


HEADLINE_KEYS = [
    "sustainable_rps",
    "peak_rps",
    "avg_rps",
    "p50_ms",
    "p99_ms",
    "error_rate",
    "app_cpu",
    "app_mem_mb",
    "bytes_in",
    "bytes_out",
]
SCORE_SCENARIOS = ["no_db", "db_read", "db_write", "db_mixed"]


def add_overall_scores(summary):
    """One score a backend across the four tests: each result as a share of
    the best result in that test, then 100 x the geometric mean of the shares.
    Older releases (history) are scored like any other entry, since the
    dashboard shows them as their own bars ("relic 1.2.0" next to 2.0). A
    backend missing a test gets no score; a capped result ("+", the testing
    tool's limit) counts at its value and marks the score capped too."""
    current = summary["backends"]

    def result(b, scenario):
        # None when the test was not run; 0 when it ran and no step passed.
        return ((b["scenarios"].get(scenario) or {}).get("sustainable_rps") or {}).get("median")

    best = {sc: max((result(b, sc) or 0 for b in current), default=0) for sc in SCORE_SCENARIOS}
    for b in summary["backends"]:
        missing = [sc for sc in SCORE_SCENARIOS if result(b, sc) is None or not best[sc]]
        if missing:
            b["overall"] = {"score": None, "capped": False, "missing": missing}
            continue
        shares = [result(b, sc) / best[sc] for sc in SCORE_SCENARIOS]
        b["overall"] = {
            "score": 100 * math.prod(shares) ** (1 / len(shares)),
            "capped": any((b["scenarios"].get(sc) or {}).get("loadgen_bound") for sc in SCORE_SCENARIOS),
            "missing": [],
        }
    return summary


def headline(summary):
    """Median of the headline metrics per backend and scenario, for History."""
    out = {}
    for b in summary["backends"]:
        per = {}
        for scenario, sc in b["scenarios"].items():
            per[scenario] = {k: (sc.get(k) or {}).get("median") for k in HEADLINE_KEYS if sc.get(k)}
            # History marks a result that hit the testing tool's limit ("+").
            if sc.get("loadgen_bound"):
                per[scenario]["loadgen_bound"] = 1.0
        if per:
            out[b["key"]] = per
    return out


def latest_views(summaries, keep=None):
    """One combined view per (machine, methodology): the newest result of
    every backend and scenario across that machine's runs. Lets a run that
    only measured one new backend sit next to an earlier full run.

    With `keep` (see current_keys), only today's backends are listed: a
    variant since removed or an older release stays in its own run and in
    History, not in the ranking."""
    groups = {}
    for s in summaries:
        if s.get("kind") == "legacy":
            continue
        groups.setdefault((s["machine"].get("slug"), s["methodology"]), []).append(s)
    views = []
    for (slug, methodology), runs in sorted(groups.items()):
        runs = sorted(runs, key=lambda r: (r["date"] or "", r["id"]))
        backends = {}
        for run in runs:  # oldest first, newer runs overwrite
            for b in run["backends"]:
                if keep is not None and b["key"] not in keep:
                    continue
                entry = backends.setdefault(b["key"], {**b, "scenarios": {}})
                entry.update({k: v for k, v in b.items() if k != "scenarios"})
                for scenario, sc in b["scenarios"].items():
                    entry["scenarios"][scenario] = {**sc, "from_run": sc.get("from_run", run["id"])}
        newest = runs[-1]
        views.append(
            {
                **{k: newest.get(k) for k in ("date", "started_at", "finished_at", "docker", "params")},
                "id": f"latest_{slug}_{methodology}",
                "kind": "latest",
                "git_sha": None,
                "dirty": any(r.get("dirty") for r in runs),
                "contributor": None,
                "machine": newest["machine"],
                "methodology": methodology,
                "runs": [r["id"] for r in runs],
                "backends": sorted(backends.values(), key=lambda b: b["key"]),
            }
        )
    return views


def release_number(version):
    """"4.1.2" from "4.1.2", "10.0" from "10.0 (EF Core 10.0.12)"; None for a
    commit pin ("91f2eae"), which tells a reader nothing."""
    m = RELEASE.match(str(version or ""))
    return m.group(0) if m else None


def index_entry(summary, file):
    return {
        "id": summary["id"],
        "kind": summary.get("kind", "run"),
        "date": summary["date"],
        "machine": summary["machine"],
        "methodology": summary["methodology"],
        "dirty": summary["dirty"],
        "contributor": summary["contributor"],
        "backends": [b["key"] for b in summary["backends"]],
        "names": {b["key"]: b["name"] for b in summary["backends"]},
        # The release each backend was measured on, shown on History's points.
        "versions": {
            b["key"]: v for b in summary["backends"] if (v := release_number(b.get("version")))
        },
        "scenarios": sorted({s for b in summary["backends"] for s in b["scenarios"]}),
        "runs": summary.get("runs"),
        "headline": headline(summary),
        "file": file,
    }


# ---------------------------------------------------------------- site data

# Per-test fields only a framework's own page draws: moved out of a run's
# summary.json into <run>/<backend>.json, so the ranking loads little.
SITE_DETAIL_KEYS = ["steps", "timeseries", "phases"]
_SAFE_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.\-]*")


def site_file_name(key):
    """A backend key as a file name inside <run>/; refuses anything that
    could leave the folder or clash with summary.json."""
    if not _SAFE_NAME.fullmatch(key or "") or key == "summary" or ".." in key:
        raise ValueError(f"unsafe backend key for a file name: {key!r}")
    return key


def split_run(summary):
    """(summary, {key: detail}) for the site: the summary keeps every
    number the ranking and Compare need, the details the time series."""
    backends, details = [], {}
    for b in summary["backends"]:
        detail = {"key": b["key"], "features": b.get("features"), "scenarios": {}}
        slim = {k: v for k, v in b.items() if k not in ("scenarios", "features")}
        if b.get("features"):
            # Status, plus scope when a feature runs only in some tests (the
            # real-app login check), so chips name only what each test runs.
            slim["features"] = {
                k: {"status": (f or {}).get("status"),
                    **({"scope": f["scope"]} if (f or {}).get("scope") else {})}
                for k, f in b["features"].items()
            }
        slim["scenarios"] = {}
        for scenario, sc in b["scenarios"].items():
            slim["scenarios"][scenario] = {k: v for k, v in sc.items() if k not in SITE_DETAIL_KEYS}
            detail["scenarios"][scenario] = {k: sc[k] for k in SITE_DETAIL_KEYS if k in sc}
        backends.append(slim)
        details[b["key"]] = detail
    return {**{k: v for k, v in summary.items() if k != "backends"}, "backends": backends}, details


def _write_json(path, data):
    path.write_text(json.dumps(clean(data), separators=(",", ":"), allow_nan=False, default=str))


def write_site_data(out_dir, summaries, index, contrib=None):
    """The static site's data (site/public/data):

      index.json               every run, without the History numbers
      history.json             run id -> backend -> test -> headline numbers
      <run>/summary.json       what the ranking and Compare need
      <run>/<backend>.json     that backend's steps, phases and time series
      contributions.json       the Contributions page
    """
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    for s in summaries:
        run_dir = out_dir / site_file_name(s["id"])
        run_dir.mkdir(exist_ok=True)
        slim, details = split_run(s)
        _write_json(run_dir / "summary.json", slim)
        for key, detail in details.items():
            _write_json(run_dir / f"{site_file_name(key)}.json", detail)
    runs = [
        {**{k: v for k, v in e.items() if k != "headline"}, "file": f"{e['id']}/summary.json"} for e in index
    ]
    (out_dir / "index.json").write_text(json.dumps({"runs": runs}, separators=(",", ":")))
    _write_json(out_dir / "history.json", {e["id"]: e.get("headline") or {} for e in index})
    if contrib is not None:
        contributions.write(out_dir, contrib)


def build_all(results_dir, problems, backends_dir=None):
    summaries = []
    legacy = results_dir / "legacy" / "summary_v1.json"
    if legacy.exists():
        summaries.append(build_legacy(legacy, backends_dir))
    runs_dir = results_dir / "runs"
    if runs_dir.exists():
        for run_dir in sorted(p for p in runs_dir.iterdir() if p.is_dir()):
            if not (run_dir / "run.json").exists():
                problems.add(str(run_dir), "run.json missing")
                continue
            try:
                summaries.append(build_run(run_dir, problems, backends_dir))
            except (json.JSONDecodeError, KeyError, ValueError) as e:
                problems.add(str(run_dir), f"unreadable: {e}")
    return summaries


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--site-out", type=Path, default=DEFAULT_SITE_OUT, help="static site data")
    ap.add_argument("--results", type=Path, default=RESULTS)
    ap.add_argument("--check", action="store_true", help="validate only")
    ap.add_argument("--backends", type=Path, default=BACKENDS, help="manifests used to describe old runs")
    args = ap.parse_args()

    problems = Problems()
    summaries = build_all(args.results, problems, args.backends)
    contrib = contributions.load()
    for p in contributions.problems(contrib):
        problems.append(f"docs/contributions.yaml: {p}")
    if args.check:
        for p in problems:
            print("problem:", p)
        print(f"{len(summaries)} runs, {len(problems)} problems")
        sys.exit(1 if problems else 0)

    index = []
    every = summaries + latest_views(summaries, current_keys(args.backends))
    for s in every:
        if s.get("kind") != "legacy":
            add_overall_scores(s)
        index.append(index_entry(s, f"runs/{s['id']}.json"))
    kind_order = {"latest": 0, "run": 1, "legacy": 2}
    index.sort(key=lambda e: (e["date"] or "", e["id"]), reverse=True)
    index.sort(key=lambda e: kind_order.get(e["kind"], 9))
    contrib_ok = not contributions.problems(contrib)
    write_site_data(args.site_out, every, index, contrib if contrib_ok else None)
    for p in problems:
        print("warning:", p)
    print(f"wrote {len(index)} runs to {args.site_out}")


if __name__ == "__main__":
    main()
