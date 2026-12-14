import csv
import importlib.util
import json
from pathlib import Path

_spec = importlib.util.spec_from_file_location("report", Path(__file__).resolve().parent.parent / "report" / "report.py")
report = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(report)

STEP_HEADER = ["target_rps", "achieved_rps", "requests", "dropped", "error_rate", "p50_ms", "p90_ms", "p99_ms",
               "p999_ms", "avg_ms", "app_cpu", "app_mem_mb", "db_cpu", "db_mem_mb", "k6_cpu", "k6_bound", "refine",
               "k6_exit", "start_s", "end_s", "pass"]


def make_rep(rep_dir: Path, rates_pass):
    rep_dir.mkdir(parents=True)
    with (rep_dir / "steps.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(STEP_HEADER)
        for rate, ok in rates_pass:
            w.writerow([rate, rate, rate * 30, 0, 0.0, 1, 2, 5 if ok else 500, 9, 1, 50, 100, "", "", 10,
                        False, False, 0, 0, 30, ok])
    (rep_dir / "timeseries.csv").write_text("t,role,cpu,mem_mb\n0,app,10,100\n0,k6,5,20\n1,app,20,101\n")
    (rep_dir / "meta.json").write_text(json.dumps({"status": "ok", "image_digest": "sha256:x"}))


def make_run(results: Path, run_id, items, machine="m2pro-10c-32g"):
    run_dir = results / "runs" / run_id
    run_dir.mkdir(parents=True)
    (run_dir / "run.json").write_text(json.dumps({
        "id": run_id, "started_at": "2026-10-04T00:00:00+00:00", "machine": {"slug": machine},
        "methodology": "v2", "params": {}, "items": items,
    }))
    return run_dir


def test_run_summary_with_cached_scenario(tmp_path):
    old = make_run(tmp_path, "2026-10-01_m_a_0001", {"go-mux": {"name": "go mux", "scenarios": {"no_db": {"status": "ok"}}}})
    for r in (1, 2, 3):
        make_rep(old / "go-mux" / "no_db" / f"rep-{r}", [(1000, True), (2000, r != 3)])
    new = make_run(tmp_path, "2026-10-04_m_b_0002", {
        "go-mux": {"name": "go mux", "scenarios": {"no_db": {"status": "cached", "from": "2026-10-01_m_a_0001"},
                                                    "db_read": {"status": "ok"}}},
    })
    make_rep(new / "go-mux" / "db_read" / "rep-1", [(250, False)])
    problems = report.Problems()
    s = report.build_run(new, problems)
    assert problems == []
    sc = s["backends"][0]["scenarios"]
    assert sc["no_db"]["from_run"] == "2026-10-01_m_a_0001"
    assert sc["no_db"]["sustainable_rps"]["median"] == 2000
    assert sc["no_db"]["sustainable_rps"]["min"] == 1000
    assert sc["db_read"]["sustainable_rps"]["median"] == 0
    assert sc["db_read"]["p99_ms"] is None
    assert sc["no_db"]["timeseries"]["app_cpu"] == [10.0, 20.0]
    assert sc["no_db"]["timeseries"]["k6_cpu"] == [5.0, None]


def test_check_flags_bad_runs(tmp_path):
    bad = make_run(tmp_path, "folder-name", {})
    data = json.loads((bad / "run.json").read_text())
    data["id"] = "other"
    (bad / "run.json").write_text(json.dumps(data))
    (tmp_path / "runs" / "no-run-json").mkdir()
    empty = make_run(tmp_path, "empty-steps", {"x": {"scenarios": {"no_db": {"status": "ok"}}}})
    rep = empty / "x" / "no_db" / "rep-1"
    rep.mkdir(parents=True)
    (rep / "meta.json").write_text('{"status": "ok"}')
    (rep / "steps.csv").write_text("")
    problems = report.Problems()
    report.build_all(tmp_path, problems)
    text = "\n".join(problems)
    assert "does not match folder name" in text
    assert "run.json missing" in text
    assert "steps.csv is empty" in text


def test_quick_run_reports_its_phases_in_time_order(tmp_path):
    run = make_run(tmp_path, "2026-12-11_m_c_0003", {"go-mux": {"name": "go mux", "scenarios": {"no_db": {"status": "ok"}}}})
    rep = run / "go-mux" / "no_db" / "rep-1"
    make_rep(rep, [(800, True)])
    quick = {"peak_rps": 1000, "sustained_rps": 800, "burst_rps": 2000, "burst_achieved_rps": 900,
             "burst_error_rate": 0.0, "recovery_s": 2.0, "loadgen_bound": False}
    (rep / "meta.json").write_text(json.dumps({"status": "ok", "quick": quick}))
    header = ["phase", "workers", "target_rps", "achieved_rps", "error_rate", "p99_ms", "k6_bound", "start_s",
              "end_s", "recovery_s", "restarted", "pass"]
    with (rep / "phases.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerow(["probe", 256, 0, 1000, 0.0, 9, False, 10, 30, 0, False, ""])
        w.writerow(["sustained", 0, 800, 800, 0.0, 12, False, 30, 90, 0, False, True])
        w.writerow(["burst", 0, 2000, 900, 0.0, 900, False, 90, 100, 2.0, False, False])
    s = report.build_run(run, report.Problems())
    sc = s["backends"][0]["scenarios"]["no_db"]
    assert sc["quick"]["peak_rps"] == 1000
    assert [p["phase"] for p in sc["phases"]] == ["probe", "sustained", "burst"]
    assert sc["phases"][1]["pass"] is True
    assert sc["phases"][0]["workers"] == 256
    assert sc["phases"][0]["start_s"] == 10 and sc["phases"][2]["end_s"] == 100


def test_quick_run_headline_is_the_confirmed_rate_not_a_higher_search_step(tmp_path):
    # A 15 s search step passed at 20,650, its 30 s confirm there failed and
    # the confirm at 13,400 passed: the result is 13,400, as quick mode says.
    run = make_run(tmp_path, "2026-12-13_m_c_0004", {"go-mux": {"name": "go mux", "scenarios": {"app_mix": {"status": "ok"}}}})
    rep = run / "go-mux" / "app_mix" / "rep-1"
    make_rep(rep, [(13400, True), (20650, True), (21500, False)])
    quick = {"peak_rps": 43000, "sustained_rps": 13400, "loadgen_bound": True}
    (rep / "meta.json").write_text(json.dumps({"status": "ok", "quick": quick}))
    sc = report.build_run(run, report.Problems())["backends"][0]["scenarios"]["app_mix"]
    assert sc["sustainable_rps"]["median"] == 13400
    assert sc["loadgen_bound"] is True


def test_clean_nan():
    assert report.clean({"a": [float("nan"), 1.0], "b": float("inf")}) == {"a": [None, 1.0], "b": None}


def test_latest_view_takes_newest_result_per_backend(tmp_path):
    old = make_run(tmp_path, "2026-10-01_m_a_0001", {
        "go-mux": {"name": "go mux", "scenarios": {"no_db": {"status": "ok"}}},
        "rust-actix-web": {"name": "rust", "scenarios": {"no_db": {"status": "ok"}}},
    })
    make_rep(old / "go-mux" / "no_db" / "rep-1", [(1000, True)])
    make_rep(old / "rust-actix-web" / "no_db" / "rep-1", [(4000, True)])
    new = make_run(tmp_path, "2026-10-02_m_b_0002", {"go-mux": {"name": "go mux", "scenarios": {"no_db": {"status": "ok"}}}})
    make_rep(new / "go-mux" / "no_db" / "rep-1", [(2000, True)])
    other_machine = make_run(tmp_path, "2026-10-03_x_c_0003", {"go-mux": {"name": "go mux", "scenarios": {"no_db": {"status": "ok"}}}}, machine="x")
    make_rep(other_machine / "go-mux" / "no_db" / "rep-1", [(9000, True)])

    problems = report.Problems()
    summaries = report.build_all(tmp_path, problems)
    views = {v["id"]: v for v in report.latest_views(summaries)}
    assert set(views) == {"latest_m2pro-10c-32g_v2", "latest_x_v2"}
    view = views["latest_m2pro-10c-32g_v2"]
    backends = {b["key"]: b for b in view["backends"]}
    assert backends["go-mux"]["scenarios"]["no_db"]["sustainable_rps"]["median"] == 2000
    assert backends["go-mux"]["scenarios"]["no_db"]["from_run"] == "2026-10-02_m_b_0002"
    assert backends["rust-actix-web"]["scenarios"]["no_db"]["from_run"] == "2026-10-01_m_a_0001"
    assert view["runs"] == ["2026-10-01_m_a_0001", "2026-10-02_m_b_0002"]
    entry = report.index_entry(view, "x")
    assert entry["kind"] == "latest"
    assert entry["headline"]["go-mux"]["no_db"]["sustainable_rps"] == 2000


IMPL = {"server": "net/http", "concurrency": "goroutines", "db_access": "database/sql", "pool": "20"}


def write_manifest(backends: Path, rel, text):
    d = backends / rel
    d.mkdir(parents=True, exist_ok=True)
    (d / "backend.yaml").write_text(text)


def manifest_yaml(impl, extra=""):
    lines = ["name: x", extra, "implementation:"] + [f"  {k}: {v!r}" for k, v in impl.items()]
    return "\n".join(l for l in lines if l) + "\n"


def test_implementation_recorded_in_run_wins(tmp_path):
    backends = tmp_path / "backends"
    write_manifest(backends, "go/mux", manifest_yaml({**IMPL, "pool": "changed later"}))
    run = make_run(tmp_path, "2026-10-04_m_a_0001", {
        "go-mux": {"name": "go mux", "path": "go/mux", "implementation": IMPL, "scenarios": {"no_db": {"status": "ok"}}},
    })
    make_rep(run / "go-mux" / "no_db" / "rep-1", [(1000, True)])
    s = report.build_run(run, report.Problems(), backends)
    b = s["backends"][0]
    assert b["implementation"] == IMPL
    assert b["implementation_from"] == "run"
    assert b["path"] == "go/mux"
    assert b["api_style"] == "rest"


def test_old_run_falls_back_to_current_manifest(tmp_path):
    backends = tmp_path / "backends"
    write_manifest(backends, "go/mux", manifest_yaml(IMPL))
    write_manifest(backends, "java/foam3", manifest_yaml({"server": "jetty"}, "api_style: foam_rpc"))
    write_manifest(backends, "dart/relic", "name: no block\n")
    run = make_run(tmp_path, "2026-10-04_m_a_0001", {
        "go-mux": {"name": "go mux", "path": "go/mux", "scenarios": {"no_db": {"status": "ok"}}},
        "java-foam3-embedded": {"name": "foam3", "scenarios": {"no_db": {"status": "ok"}}},  # no path: slug match
        "dart-relic": {"name": "relic", "scenarios": {"no_db": {"status": "ok"}}},
        "gone-backend": {"name": "gone", "scenarios": {"no_db": {"status": "ok"}}},
    })
    for key in ("go-mux", "java-foam3-embedded", "dart-relic", "gone-backend"):
        make_rep(run / key / "no_db" / "rep-1", [(1000, True)])
    s = report.build_run(run, report.Problems(), backends)
    by = {b["key"]: b for b in s["backends"]}
    assert by["go-mux"]["implementation"] == IMPL
    assert by["go-mux"]["implementation_from"] == "manifest"
    assert by["java-foam3-embedded"]["path"] == "java/foam3"
    assert by["java-foam3-embedded"]["implementation"] == {"server": "jetty"}
    assert by["java-foam3-embedded"]["api_style"] == "foam_rpc"
    assert by["dart-relic"]["implementation"] is None
    assert by["dart-relic"]["implementation_from"] is None
    assert by["gone-backend"]["path"] is None
    assert by["gone-backend"]["implementation"] is None


def test_legacy_backends_get_current_manifest(tmp_path):
    backends = tmp_path / "backends"
    write_manifest(backends, "go/mux", manifest_yaml(IMPL))
    legacy = tmp_path / "summary_v1.json"
    legacy.write_text(json.dumps({
        "go mux no_db_test": {"summary": {"Average Requests/s": 10.0}, "data": []},
        "rust actix web no_db_test": {"summary": {"Average Requests/s": 20.0}, "data": []},
    }))
    s = report.build_legacy(legacy, backends)
    by = {b["key"]: b for b in s["backends"]}
    assert by["go-mux"]["path"] == "go/mux"
    assert by["go-mux"]["implementation_from"] == "manifest"
    assert by["rust-actix-web"]["implementation"] is None


def test_without_pyyaml_the_fallback_is_skipped(tmp_path, monkeypatch):
    backends = tmp_path / "backends"
    write_manifest(backends, "go/mux", manifest_yaml(IMPL))
    monkeypatch.setattr(report, "_load_yaml", lambda path: None)
    report._manifests.clear()
    assert report.describe_backend(backends, "go-mux", {}) == {
        "path": "go/mux", "homepage": None, "api_style": "rest", "kind": None, "features": None, "implementation": None, "implementation_from": None,
        "notes": None,
    }
    report._manifests.clear()


def test_todays_manifest_note_wins_and_a_variant_note_beats_the_shared_one(tmp_path):
    backends = tmp_path / "backends"
    write_manifest(
        backends,
        "java/foam3",
        'name: foam3\nnotes: "shared"\nvariants:\n  - id: embedded\n    notes: "own"\n  - id: postgres\n',
    )
    report._manifests.clear()
    own = report.describe_backend(backends, "java-foam3-embedded", {"variant": "embedded", "notes": "old"})
    shared = report.describe_backend(backends, "java-foam3-postgres", {"variant": "postgres", "notes": "old"})
    report._manifests.clear()
    assert own["notes"] == "own"
    assert shared["notes"] == "shared"


def test_kind_from_current_manifest_else_run(tmp_path):
    backends = tmp_path / "backends"
    write_manifest(backends, "go/mux", manifest_yaml(IMPL, "kind: web_server"))
    write_manifest(backends, "java/foam3", manifest_yaml(IMPL, "kind: framework"))
    report._manifests.clear()
    # The kind describes the framework, so today's manifest wins over the
    # run: a reclassification shows on old runs too.
    assert report.describe_backend(backends, "java-foam3", {"path": "java/foam3", "kind": "web_server"})["kind"] == "framework"
    # A backend that is gone keeps what its run recorded.
    assert report.describe_backend(backends, "gone", {"kind": "web_server"})["kind"] == "web_server"
    # Older run without the field: today's manifest.
    assert report.describe_backend(backends, "go-mux", {"path": "go/mux"})["kind"] == "web_server"
    assert report.describe_backend(backends, "gone", {})["kind"] is None
    report._manifests.clear()


def test_every_backend_declares_its_kind():
    import yaml
    for p in sorted(report.BACKENDS.glob("*/*/backend.yaml")):
        assert yaml.safe_load(p.read_text()).get("kind") in ("web_server", "framework"), p


def test_every_backend_lists_its_features():
    import yaml
    from benchlib import manifest
    bad = {}
    for p in sorted(report.BACKENDS.glob("*/*/backend.yaml")):
        problems = manifest.feature_problems(yaml.safe_load(p.read_text()).get("features"))
        if problems:
            bad[str(p.relative_to(report.BACKENDS))] = problems
    assert not bad, bad


def test_feature_entries_normalize():
    from benchlib import manifest
    raw = {"routing": "used", "orm": {"status": "none", "note": "hand-written SQL"}}
    assert manifest.normalize_features(raw) == {
        "routing": {"status": "used", "note": None, "source": None},
        "orm": {"status": "none", "note": "hand-written SQL", "source": None},
    }
    assert "orm: status 'maybe' is not one of used, built_in, none" in manifest.feature_problems(
        {**{f: "none" for f in manifest.FEATURES}, "orm": "maybe"})


def test_names_come_from_todays_manifest_with_the_variant_beside_them(tmp_path):
    backends = tmp_path / "backends"
    write_manifest(backends, "go/mux", "name: gorilla/mux\n")
    write_manifest(
        backends,
        "java/foam3",
        "name: FOAM3\nvariants:\n  - id: embedded\n    label: ''\n    db: none\n"
        "  - id: embedded-gzip\n    label: gzip\n    db: none\n",
    )
    report._manifests.clear()
    report._current_keys.clear()
    try:
        def name(key, item, path):
            return report.display_name(backends, key, item, path)

        # Today's spelling replaces the one an older run recorded.
        assert name("go-mux", {"name": "go mux", "variant": "postgres"}, "go/mux") == ("gorilla/mux", None)
        # The variant is a label, not part of the name; an empty label means none.
        assert name("java-foam3-embedded", {"name": "foam3", "variant": "embedded"}, "java/foam3") == ("FOAM3", None)
        assert name("java-foam3-embedded-gzip", {"name": "foam3", "variant": "embedded-gzip"}, "java/foam3") == (
            "FOAM3", "gzip")
        # Older releases keep their version.
        assert name("go-mux-v1.7.0", {"name": "go mux", "version": "1.7.0", "history": True}, "go/mux") == (
            "gorilla/mux 1.7.0", None)
        # A backend since removed keeps its own name; its variant id is the label.
        assert name("go-mux-gone", {"name": "go mux", "variant": "gone"}, "go/mux") == ("go mux", "gone")
    finally:
        report._manifests.clear()
        report._current_keys.clear()


def test_restarts_are_counted(tmp_path):
    run = make_run(tmp_path, "2026-10-05_m_r_0001", {"x": {"name": "x", "scenarios": {"db_write": {"status": "ok"}}}})
    rep = run / "x" / "db_write" / "rep-1"
    make_rep(rep, [(8000, True), (16000, False)])
    rows = (rep / "steps.csv").read_text().splitlines()
    rows[0] += ",restarted"
    rows[1] += ",False"
    rows[2] += ",True"
    (rep / "steps.csv").write_text("\n".join(rows) + "\n")
    problems = report.Problems()
    s = report.build_run(run, problems)
    assert problems == []
    assert s["backends"][0]["scenarios"]["db_write"]["restarts"] == 1


def test_bytes_a_request_come_from_the_result_step(tmp_path):
    run = make_run(tmp_path, "2026-10-05_m_b_0001", {"x": {"name": "x", "scenarios": {"no_db": {"status": "ok"}}}})
    rep = run / "x" / "no_db" / "rep-1"
    make_rep(rep, [(1000, True), (2000, False)])
    for rate, got, sent in [(1000, 140_000, 85_000), (2000, 999, 999)]:
        (rep / f"k6-{rate:05d}.json").write_text(json.dumps({"metrics": {
            "http_reqs": {"count": 1000}, "data_received": {"count": got}, "data_sent": {"count": sent}}}))
    sc = report.build_run(run, report.Problems())["backends"][0]["scenarios"]["no_db"]
    assert sc["bytes_in"]["median"] == 140
    assert sc["bytes_out"]["median"] == 85


def test_bytes_are_none_without_k6_files(tmp_path):
    run = make_run(tmp_path, "2026-10-05_m_b_0002", {"x": {"name": "x", "scenarios": {"no_db": {"status": "ok"}}}})
    make_rep(run / "x" / "no_db" / "rep-1", [(1000, True)])
    sc = report.build_run(run, report.Problems())["backends"][0]["scenarios"]["no_db"]
    assert sc["bytes_in"] is None


def _scored(backends):
    def entry(key, results, history=False, capped=()):
        return {"key": key, "history": history, "scenarios": {
            sc: {"sustainable_rps": {"median": v}, "loadgen_bound": sc in capped} for sc, v in results.items()}}
    return report.add_overall_scores({"backends": [entry(*b[:2], **b[2]) for b in backends]})


def test_overall_score_is_the_geometric_mean_of_shares_of_the_best():
    every = dict.fromkeys(report.SCORE_SCENARIOS, 1000)
    half = {**every, "no_db": 250}  # a quarter of the best in one test
    s = _scored([
        ("best", every, {}),
        ("quarter-in-one", half, {}),
        ("old", {sc: 500 for sc in report.SCORE_SCENARIOS}, {"history": True}),
        ("partial", {"no_db": 1000}, {}),
        ("zero", {**every, "db_write": 0}, {}),
        ("capped", every, {"capped": ("no_db",)}),
    ])
    by = {b["key"]: b.get("overall") for b in s["backends"]}
    assert by["best"]["score"] == 100
    assert round(by["quarter-in-one"]["score"], 3) == round(100 * 0.25 ** 0.25, 3)  # 70.711
    assert by["old"]["score"] == 50  # older releases are scored like the rest
    assert by["partial"] == {"score": None, "capped": False, "missing": ["db_read", "db_write", "db_mixed"]}
    assert by["zero"]["score"] == 0
    assert by["capped"]["capped"] is True and by["capped"]["score"] == 100


def test_current_keys_follow_todays_manifests(tmp_path):
    backends = tmp_path / "backends"
    write_manifest(backends, "go/mux", "name: go mux\nhistory:\n  - version: '1.7.0'\n")
    write_manifest(
        backends,
        "dart/server-pod",
        "name: serverpod\nvariants:\n  - id: postgres\n    suffix: false\n  - id: relic-native-2.0.1\n",
    )
    assert report.current_keys(backends) == {"go-mux", "dart-server-pod", "dart-server-pod-relic-native-2.0.1"}
    assert report.current_keys(tmp_path / "none") is None


def test_latest_view_lists_only_todays_backends(tmp_path):
    run = make_run(tmp_path, "2026-10-01_m_a_0001", {
        "go-mux": {"name": "go mux", "scenarios": {"no_db": {"status": "ok"}}},
        "go-mux-v1.7.0": {"name": "go mux", "version": "1.7.0", "history": True,
                          "scenarios": {"no_db": {"status": "ok"}}},
        "go-mux-gone": {"name": "go mux", "variant": "gone", "scenarios": {"no_db": {"status": "ok"}}},
    })
    for key in ["go-mux", "go-mux-v1.7.0", "go-mux-gone"]:
        make_rep(run / key / "no_db" / "rep-1", [(1000, True)])
    summaries = report.build_all(tmp_path, report.Problems())
    (view,) = report.latest_views(summaries, {"go-mux"})
    assert [b["key"] for b in view["backends"]] == ["go-mux"]
    # The run itself keeps everything it measured.
    assert len(summaries[0]["backends"]) == 3
    (unfiltered,) = report.latest_views(summaries)
    assert len(unfiltered["backends"]) == 3


def test_a_variant_label_replaces_its_id(tmp_path):
    backends = tmp_path / "backends"
    write_manifest(
        backends,
        "dart/server-pod",
        "name: serverpod\nvariants:\n  - id: postgres\n    suffix: false\n"
        "  - id: relic-native-2.0.1\n    label: relic native\n",
    )
    report._manifests.clear()
    report._current_keys.clear()
    run = make_run(tmp_path / "results", "2026-10-01_m_a_0001", {
        "dart-server-pod-relic-native-2.0.1": {
            "name": "serverpod", "path": "dart/server-pod", "variant": "relic-native-2.0.1",
            "scenarios": {"no_db": {"status": "ok"}},
        },
    })
    make_rep(run / "dart-server-pod-relic-native-2.0.1" / "no_db" / "rep-1", [(1000, True)])
    summary = report.build_run(run, report.Problems(), backends)
    report._manifests.clear()
    report._current_keys.clear()
    assert summary["backends"][0]["name"] == "serverpod"
    assert summary["backends"][0]["label"] == "relic native"


def test_history_versions_are_release_numbers_only():
    assert report.release_number("4.1.2") == "4.1.2"
    assert report.release_number("10.0 (EF Core 10.0.12)") == "10.0"
    assert report.release_number("91f2eae") is None


# ---------------------------------------------------------------- site data

SITE_RUN = "2026-12-12_m2pro-10c-32g_01b54459_5f70"


def _site_split(tmp_path):
    problems = report.Problems()
    summary = report.add_overall_scores(report.build_run(report.RESULTS / "runs" / SITE_RUN, problems))
    full = json.dumps(report.clean(summary), separators=(",", ":"), default=str)
    entry = report.index_entry(summary, f"runs/{summary['id']}.json")
    out = tmp_path / "data"
    report.write_site_data(out, [summary], [entry])
    return summary, full, out


def test_site_summary_has_every_headline_number_but_no_time_series(tmp_path):
    summary, full, out = _site_split(tmp_path)
    data = json.loads((out / SITE_RUN / "summary.json").read_text())
    assert data["id"] == SITE_RUN and data["methodology"] == "v5-quick"
    assert [b["key"] for b in data["backends"]] == [b["key"] for b in summary["backends"]]
    for b, src in zip(data["backends"], summary["backends"]):
        assert b["overall"] == report.clean(src["overall"])
        for sc, s in b["scenarios"].items():
            for heavy in report.SITE_DETAIL_KEYS:
                assert heavy not in s
            assert s["sustainable_rps"] == report.clean(src["scenarios"][sc]["sustainable_rps"])
            assert s["quick"] == report.clean(src["scenarios"][sc]["quick"])
        # Feature states stay for the ranking's chips; notes go to the detail.
        for f in (b.get("features") or {}).values():
            assert set(f) <= {"status", "scope"}  # notes and docs stay in the detail file
    size = len((out / SITE_RUN / "summary.json").read_bytes())
    assert size < len(full) / 5, (size, len(full))


def test_site_backend_file_holds_the_rest(tmp_path):
    summary, _, out = _site_split(tmp_path)
    for src in summary["backends"]:
        detail = json.loads((out / SITE_RUN / f"{src['key']}.json").read_text())
        assert detail["key"] == src["key"]
        assert detail["features"] == report.clean(src["features"])
        for sc, s in src["scenarios"].items():
            for heavy in report.SITE_DETAIL_KEYS:
                if heavy in s:
                    assert detail["scenarios"][sc][heavy] == report.clean(s[heavy])


def test_site_index_lists_runs_and_history_keeps_the_headlines(tmp_path):
    summary, _, out = _site_split(tmp_path)
    index = json.loads((out / "index.json").read_text())
    (entry,) = index["runs"]
    assert entry["id"] == SITE_RUN
    assert entry["file"] == f"{SITE_RUN}/summary.json"
    assert "headline" not in entry
    history = json.loads((out / "history.json").read_text())
    assert history[SITE_RUN] == report.clean(report.headline(summary))


def test_site_file_names_are_safe():
    assert report.site_file_name("dart-server-pod-relic-native-2.0.1") == "dart-server-pod-relic-native-2.0.1"
    for bad in ["../x", "a/b", ".hidden", "", "summary"]:
        try:
            report.site_file_name(bad)
        except ValueError:
            continue
        raise AssertionError(bad)
    assert report.release_number(None) is None
    summary = {
        "id": "r", "date": "2026-10-01", "machine": {}, "methodology": "v3", "dirty": False, "contributor": None,
        "backends": [
            {"key": "a", "name": "a", "version": "4.1.2", "scenarios": {}},
            {"key": "b", "name": "b", "version": "78059fc", "scenarios": {}},
        ],
    }
    assert report.index_entry(summary, "x")["versions"] == {"a": "4.1.2"}


def test_features_from_current_manifest_else_run(tmp_path):
    backends = tmp_path / "backends"
    write_manifest(backends, "go/mux", manifest_yaml(IMPL, "kind: web_server\nfeatures:\n  sessions: built_in"))
    report._manifests.clear()
    old = {"path": "go/mux", "features": {"sessions": {"status": "none", "note": None, "source": None}}}
    # A corrected claim in today's manifest shows on a past run.
    assert report.describe_backend(backends, "go-mux", old)["features"]["sessions"]["status"] == "built_in"
    # A backend that is gone keeps what its run recorded.
    gone = {"features": {"sessions": {"status": "none", "note": None, "source": None}}}
    assert report.describe_backend(backends, "gone", gone)["features"]["sessions"]["status"] == "none"
    report._manifests.clear()


def test_app_mix_stays_out_of_the_overall_score():
    # While app_mix rolls out backend by backend, a backend without it must
    # still get a score, and one with it must not be scored on it.
    def entry(key, rps, app=None):
        sc = {s: {"sustainable_rps": {"median": rps}} for s in report.SCORE_SCENARIOS}
        if app is not None:
            sc["app_mix"] = {"sustainable_rps": {"median": app}}
        return {"key": key, "scenarios": sc}
    summary = report.add_overall_scores({"backends": [entry("a", 100, app=10), entry("b", 50)]})
    a, b = summary["backends"]
    assert "app_mix" not in report.SCORE_SCENARIOS
    assert a["overall"]["score"] == 100 and b["overall"]["score"] == 50


def test_feature_scope_is_kept_and_checked():
    from benchlib import manifest as m
    raw = {f: "none" for f in m.FEATURES}
    raw["authentication"] = {"status": "used", "scope": ["app_mix"], "note": "JWT"}
    assert m.normalize_features(raw)["authentication"]["scope"] == ["app_mix"]
    assert "scope" not in m.normalize_features(raw)["orm"]
    assert m.feature_problems(raw) == []
    raw["authentication"]["scope"] = ["nope"]
    assert m.feature_problems(raw) == ["authentication: scope 'nope' is not a test"]
    raw["orm"] = {"status": "built_in", "scope": "app_mix"}
    raw["authentication"]["scope"] = "app_mix"
    assert m.feature_problems(raw) == ["orm: scope only makes sense with status used"]
