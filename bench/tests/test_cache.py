import json

import bench

PG18 = {"db": "postgres:18.6", "loadpump": "bench-loadpump:0.1.0"}
PG19 = {"db": "postgres:19.0", "loadpump": "bench-loadpump:0.5.0"}


def make_run(runs, run_id, images, digest="sha256:app"):
    d = runs / run_id
    rep = d / "go-mux" / "db_read" / "rep-1"
    rep.mkdir(parents=True)
    (d / "run.json").write_text(json.dumps({
        "id": run_id,
        "machine": {"slug": "m"},
        "methodology": "quick-v5",
        "params": {"images": images} if images is not None else {},
    }))
    (rep / "meta.json").write_text(json.dumps({"status": "ok", "image_digest": digest}))


def meta(images):
    return {"id": "2026-12-13_m_new", "machine": {"slug": "m"}, "methodology": "quick-v5",
            "params": {"images": images}}


def test_a_result_is_reused_when_the_shared_stack_is_the_same(tmp_path, monkeypatch):
    make_run(tmp_path / "runs", "2026-12-12_m_a", PG19)
    monkeypatch.setattr(bench, "RESULTS", tmp_path)
    assert bench.cached_from(meta(PG19), "go-mux", "db_read", "sha256:app", 1) == "2026-12-12_m_a"


def test_a_result_from_another_database_or_load_tool_is_measured_again(tmp_path, monkeypatch):
    # drogon and dart-frog app_mix, 2026-12-12: reused from Postgres 18 runs
    # in the first Postgres 19 run because only the app image was compared.
    make_run(tmp_path / "runs", "2026-12-11_m_a", PG18)
    monkeypatch.setattr(bench, "RESULTS", tmp_path)
    assert bench.cached_from(meta(PG19), "go-mux", "db_read", "sha256:app", 1) is None


def test_a_run_that_did_not_record_its_stack_is_not_reused(tmp_path, monkeypatch):
    make_run(tmp_path / "runs", "2026-11-01_m_a", None)
    monkeypatch.setattr(bench, "RESULTS", tmp_path)
    assert bench.cached_from(meta(PG19), "go-mux", "db_read", "sha256:app", 1) is None


def test_a_result_from_another_app_image_is_measured_again(tmp_path, monkeypatch):
    make_run(tmp_path / "runs", "2026-12-12_m_a", PG19, digest="sha256:old")
    monkeypatch.setattr(bench, "RESULTS", tmp_path)
    assert bench.cached_from(meta(PG19), "go-mux", "db_read", "sha256:app", 1) is None
