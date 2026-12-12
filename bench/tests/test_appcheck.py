import json
from urllib.parse import parse_qs, urlparse

from benchlib import appcheck, appdata

GOOD = f"Bearer {appdata.token(appcheck.USER)}"


def post(i, user=None, title="Post"):
    user = user or ((i - 1) % appdata.USERS) + 1
    return {"id": i, "user_id": user, "title": title, "body": "b" * 300, "created_at": "2025-12-31T23:50:00Z"}


def feed_reply(user=appcheck.USER, n=appdata.FEED_LIMIT):
    posts = [post(i) for i in appcheck.newest_seeded_ids(user, n)]
    return {"user": {"id": user, "name": f"User {user}", "bio": "bio"}, "posts": posts, "count": n}


class FakeBackend:
    """Follows the contract, for the REST or the Serverpod style."""

    def __init__(self, rpc=False, feed=None):
        self.rpc = rpc
        self.feed = feed or feed_reply()
        self.calls = []

    def __call__(self, method, path, body=None, headers=None):
        self.calls.append((method, path, body, headers))
        if (headers or {}).get("Authorization") != GOOD:
            return 401, '{"error":"unauthorized"}'
        if self.rpc:
            op = path.rsplit("/", 1)[1]
            arg = body
        else:
            op = {"/feed/": "feed", "/posts/": "createPost"}.get(urlparse(path).path, "getPost")
            if op == "feed":
                arg = {"limit": parse_qs(urlparse(path).query).get("limit", ["20"])[0]}
            elif op == "getPost":
                arg = {"id": int(path.rsplit("/", 1)[1])}
            else:
                arg = {"post": body}
        if op == "feed":
            limit = arg["limit"]
            if not str(limit).isdigit() or not 1 <= int(limit) <= 50:
                return 400, "bad limit"
            return 200, json.dumps(self.feed)
        if op == "getPost":
            return (200, json.dumps(post(arg["id"]))) if arg["id"] <= appdata.POSTS else (404, "missing")
        p = arg["post"]
        if not 1 <= len(p["title"]) <= 200 or not 1 <= len(p["body"]) <= 5000:
            return 422, "invalid"
        return 201, json.dumps(post(50001, appcheck.USER, p["title"]))


def failures(results):
    return [name for name, (status, _), want in results if status not in want]


def test_contract_passes_rest_and_rpc():
    for rpc in (False, True):
        results = appcheck.checks(FakeBackend(rpc=rpc), "serverpod_rpc" if rpc else "rest")
        assert failures(results) == [], results
        assert len(results) == 14


def test_check_names():
    names = [n for n, _, _ in appcheck.checks(FakeBackend(), "rest")]
    assert len(set(names)) == len(names) == 14
    assert sum("-> 401" in n for n in names) == 4
    assert sum("-> 400" in n and "limit" in n for n in names) == 3


def test_server_errors_fail_every_check():
    results = appcheck.checks(lambda *a, **k: (500, "boom"), "rest")
    assert failures(results) == [n for n, _, _ in results]


def test_feed_shape_problems_fail():
    short = feed_reply(n=5)
    short_body = json.dumps(short)
    assert appcheck.feed_problem(short_body)
    wrong_user = feed_reply()
    wrong_user["user"]["id"] = 8
    assert "user" in appcheck.feed_problem(json.dumps(wrong_user))
    oldest_first = feed_reply()
    oldest_first["posts"].reverse()
    assert "newest" in appcheck.feed_problem(json.dumps(oldest_first))
    local_time = feed_reply()
    local_time["posts"][0]["created_at"] = "2025-12-31T18:50:00-05:00"
    assert "UTC" in appcheck.feed_problem(json.dumps(local_time))
    small = feed_reply()
    for p in small["posts"]:
        p["body"] = "b"
    assert "bytes" in appcheck.feed_problem(json.dumps(small))
    assert appcheck.feed_problem(json.dumps(feed_reply())) is None


def test_bad_shape_turns_a_200_into_a_failure():
    backend = FakeBackend(feed=feed_reply(n=19))
    results = dict((n, (s, w)) for n, (s, _), w in appcheck.checks(backend, "rest"))
    shape = [n for n in results if "newest posts" in n][0]
    assert results[shape][0] == 0
    assert results["app feed with a good token"][0] == 200


def test_utc_times():
    for ok in ("2025-12-31T23:50:00Z", "2025-12-31T23:50:00.123456Z", "2025-12-31T23:50:00+00:00",
               "2025-12-31T23:50:00.1+0000"):
        assert appcheck.UTC_TIME.match(ok), ok
    for bad in ("2025-12-31 23:50:00", "2025-12-31T23:50:00", "2025-12-31T23:50:00+01:00", "1767225600"):
        assert not appcheck.UTC_TIME.match(bad), bad


def test_auth_headers_sent():
    backend = FakeBackend()
    appcheck.checks(backend, "rest")
    auths = [(h or {}).get("Authorization") for _, _, _, h in backend.calls]
    assert None in auths and "Bearer" in auths
    bad_tokens = [a for a in auths if a and a not in (GOOD, "Bearer")]
    assert len(bad_tokens) == 2
    assert all(h["Content-Type"] == "application/json" for _, _, _, h in backend.calls)


def test_newest_seeded_ids():
    assert appcheck.newest_seeded_ids(7, 3) == [49007, 48007, 47007]
    assert appcheck.newest_seeded_ids(1000, 1) == [50000]
