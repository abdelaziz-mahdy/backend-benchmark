import base64
import json
from collections import Counter
from types import SimpleNamespace

from benchlib import appdata, slo, stats, targets
from benchlib.stack import OPEN_MAX_CONNS, Stack


def load(tmp_path, scenario, style, gzip=False, count=4000):
    path = tmp_path / f"{scenario}.jsonl"
    targets.write(path, scenario, style, "http://benchmark:8000", accept_gzip=gzip, count=count)
    return [json.loads(line) for line in path.read_text().splitlines()]


def kind(t):
    if t["method"] == "GET":
        return "list" if "limit=" in t["url"] else ("no_db" if "no_db" in t["url"] else "get")
    body = base64.b64decode(t.get("body", "")).decode()
    for name, k in (("getNotes", "list"), ("getNote", "get"), ("createNote", "create"), ("noDb", "no_db")):
        if name in t["url"] or f'"{name}"' in body:
            return k
    return "create"


def test_rest_mixed_matches_the_k6_mix(tmp_path):
    ts = load(tmp_path, "db_mixed", "rest")
    share = {k: v / len(ts) for k, v in Counter(kind(t) for t in ts).items()}
    assert abs(share["list"] - 0.4) < 0.03
    assert abs(share["get"] - 0.4) < 0.03
    assert abs(share["create"] - 0.2) < 0.03


def test_ids_and_offsets_stay_in_range(tmp_path):
    for t in load(tmp_path, "db_read", "rest"):
        if "limit=" in t["url"]:
            offset = int(t["url"].rsplit("offset=", 1)[1])
            assert 0 <= offset < targets.PAGE_WINDOW
        else:
            assert 1 <= int(t["url"].rsplit("/", 1)[1]) <= slo.SEED_ROWS


def test_every_request_names_an_encoding(tmp_path):
    assert {t["header"]["Accept-Encoding"][0] for t in load(tmp_path, "no_db", "rest")} == {"identity"}
    assert {t["header"]["Accept-Encoding"][0] for t in load(tmp_path, "no_db", "foam_rpc", gzip=True)} == {"gzip"}


def test_rpc_bodies(tmp_path):
    t = load(tmp_path, "db_write", "serverpod_rpc", count=1)[0]
    assert t["url"] == "http://benchmark:8000/note/createNote"
    assert json.loads(base64.b64decode(t["body"])) == {"note": targets.NOTE}
    t = load(tmp_path, "no_db", "foam_rpc", count=1)[0]
    body = json.loads(base64.b64decode(t["body"]))
    assert t["url"] == "http://benchmark:8000/service/noteService"
    assert body["message"]["sessionId"] == targets.FOAM_SESSION
    assert body["message"]["message"] == {"class": "foam.box.RPCMessage", "name": "noDb", "args": [None]}


def test_same_seed_same_list(tmp_path):
    a = load(tmp_path, "db_mixed", "rest", count=200)
    b = load(tmp_path, "db_mixed", "rest", count=200)
    assert a == b


def test_step_from_loadgen():
    summary = {
        "requests": 2850, "success": 2840, "rpc_failed": 5,
        "latency_ms": {"p50": 1.0, "p90": 2.0, "p99": 3.0, "p999": 4.0, "mean": 1.2},
    }
    row = slo.step_from_loadgen(100, 30, summary)
    assert row["achieved_rps"] == 95
    assert row["dropped"] == 150
    assert row["error_rate"] == 15 / 2850
    assert (row["p99_ms"], row["p999_ms"], row["avg_ms"]) == (3.0, 4.0, 1.2)
    assert slo.passes(row)


def test_empty_summary_fails_the_step():
    row = slo.step_from_loadgen(100, 30, {})
    assert row["error_rate"] == 1.0 and not slo.passes(row)


def test_loadpump_container_counts_as_the_load_generator():
    assert stats.role_of("bench-loadpump-run-1a2b3c") == "k6"


def app_kind(t):
    if t["method"] == "GET":
        return "feed" if "/feed/" in t["url"] else "post"
    return "create"


def bearer_user(t, tokens):
    (auth,) = t["header"]["Authorization"]
    assert auth.startswith("Bearer ")
    return tokens[auth.removeprefix("Bearer ")]


def all_tokens():
    return {appdata.token(u): u for u in range(1, appdata.USERS + 1)}


def test_app_mix_shares(tmp_path):
    tokens = all_tokens()
    ts = load(tmp_path, "app_mix", "rest", count=20000)
    share = {k: v / len(ts) for k, v in Counter(app_kind(t) for t in ts).items()}
    assert abs(share["feed"] - 0.60) < 0.02
    assert abs(share["post"] - 0.25) < 0.02
    assert abs(share["create"] - 0.15) < 0.02
    users = Counter(bearer_user(t, tokens) for t in ts)
    assert users[1] > 10 * max(users[500], 1)
    for t in ts:
        if app_kind(t) == "feed":
            assert t["url"].endswith(f"/feed/?limit={appdata.FEED_LIMIT}")
        elif app_kind(t) == "post":
            assert 1 <= int(t["url"].rsplit("/", 1)[1]) <= appdata.POSTS
        else:
            assert t["url"].endswith("/posts/")
            assert t["header"]["Content-Type"] == ["application/json"]
            body = json.loads(base64.b64decode(t["body"]))
            assert body == {"title": appdata.POST_TITLE, "body": appdata.POST_BODY}


def test_app_mix_rpc_bodies(tmp_path):
    tokens = all_tokens()
    seen = set()
    for t in load(tmp_path, "app_mix", "serverpod_rpc", count=2000):
        assert t["method"] == "POST"
        bearer_user(t, tokens)
        method = t["url"].rsplit("/app/", 1)[1]
        body = json.loads(base64.b64decode(t["body"]))
        seen.add(method)
        if method == "feed":
            assert body == {"limit": appdata.FEED_LIMIT}
        elif method == "getPost":
            assert 1 <= body["id"] <= appdata.POSTS
        else:
            assert method == "createPost"
            assert body == {"post": {"title": appdata.POST_TITLE, "body": appdata.POST_BODY}}
    assert seen == {"feed", "getPost", "createPost"}


def test_app_mix_foam_bodies(tmp_path):
    seen = set()
    for t in load(tmp_path, "app_mix", "foam_rpc", count=2000):
        assert t["url"].endswith("/service/appService")
        assert t["header"]["Authorization"][0].startswith("Bearer ")
        body = json.loads(base64.b64decode(t["body"]))
        assert body["message"]["sessionId"] == targets.FOAM_SESSION
        rpc = body["message"]["message"]
        seen.add(rpc["name"])
        if rpc["name"] == "feed":
            assert rpc["args"] == [None, appdata.FEED_LIMIT]
        elif rpc["name"] == "getPost":
            assert 1 <= rpc["args"][1] <= appdata.POSTS
        else:
            assert rpc == {"class": "foam.box.RPCMessage", "name": "createPost", "args": [
                None, {"class": "bench.app.Post", "title": appdata.POST_TITLE, "body": appdata.POST_BODY}]}
    assert seen == {"feed", "getPost", "createPost"}


def load_command(monkeypatch, **kw):
    s = Stack.__new__(Stack)
    s.item = SimpleNamespace(api_style="rest")
    calls = []
    monkeypatch.setattr(s, "run", lambda *a, **k: calls.append(a[-1]), raising=False)
    s.load("db_read", **kw)
    return calls[0]


def test_load_caps_connections(monkeypatch):
    assert f"-rate 5000 -conns {OPEN_MAX_CONNS} " in load_command(monkeypatch, rate=5000, duration_s=10)
    # The burst brings its own number; quick mode passes 0 for "the usual".
    assert "-rate 5000 -conns 10000 " in load_command(monkeypatch, rate=5000, duration_s=10, workers=10000)
    assert f"-conns {OPEN_MAX_CONNS} " in load_command(monkeypatch, rate=5000, duration_s=10, workers=0)
    assert "-rate 0 -conns 64 " in load_command(monkeypatch, rate=0, duration_s=10, workers=64)
