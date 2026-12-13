#!/usr/bin/env python3
"""Writes site/test/fixtures/data: small v5, v4, deep and v1 runs in the
site's data layout, cut from real runs, for the site's unit tests.

Builds the runs from results/ with bench/report/report.py:

  python3 site/test/fixtures/make_fixtures.py
"""
import importlib.util
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
_spec = importlib.util.spec_from_file_location("report", ROOT / "bench" / "report" / "report.py")
report = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(report)

OUT = Path(__file__).resolve().parent / "data"

# (run id, backends kept, tests to drop per backend)
PICKS = [
    (
        "2026-12-12_m2pro-10c-32g_01b54459_5f70",
        ["go-gin", "java-foam3-embedded", "java-foam3-postgres", "dart-server-pod", "python-django-sync"],
        {},
    ),
    (
        "2026-12-11_m2pro-10c-32g_66386c96_65a9",
        ["go-gin", "rust-axum", "python-fast-api", "ruby-rails"],
        # A backend missing a test: its rows must say "not tested".
        {"ruby-rails": ["db_mixed"]},
    ),
    (
        "2026-11-30_m2pro-10c-32g_7e328bcb_cfda",
        ["dart-server-pod", "dart-server-pod-v4.1.1", "java-foam3-embedded", "zig-http-zig"],
        {},
    ),
    ("legacy-v1", ["go-mux", "rust-actix-web", "python-fast-api"], {}),
]


def thin(ts, every=12):
    """Every [every]th point of a time series, so the files stay small."""
    if not isinstance(ts, dict) or not ts.get("t"):
        return ts
    return {k: v[::every] if isinstance(v, list) else v for k, v in ts.items()}


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    summaries, index = [], []
    built = {s["id"]: s for s in report.build_all(report.RESULTS, report.Problems(), report.BACKENDS)}
    # A smoke run's summary, kept as it is.
    smoke = json.loads((Path(__file__).resolve().parent / "v5_quick_run.json").read_text())
    for run_id, keep, drop in PICKS:
        s = built[run_id]
        if s.get("kind") != "legacy":
            report.add_overall_scores(s)
        s["backends"] = [b for b in s["backends"] if b["key"] in keep]
        for b in s["backends"]:
            for t in drop.get(b["key"], []):
                b["scenarios"].pop(t, None)
            for sc in b["scenarios"].values():
                sc["timeseries"] = thin(sc.get("timeseries"))
        summaries.append(s)
    summaries.append(smoke)
    for s in summaries:
        index.append(report.index_entry(s, f"runs/{s['id']}.json"))
    report.write_site_data(OUT, summaries, index)
    print(f"wrote {len(summaries)} runs to {OUT}")


if __name__ == "__main__":
    main()
