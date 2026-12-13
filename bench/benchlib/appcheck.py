"""Smoke checks for the app_mix contract (see the app_mix design spec).

checks(call, api_style) runs every check through call(method, path, body,
headers) -> (status, text), the helper bench.py's smoke() already has, and
returns (name, (status, text), wanted statuses) tuples in the shape smoke()
prints. A reply with the right status but the wrong content gets status 0, so
it fails like a wrong status would.
"""
import json
import re

from . import appdata, foam_rpc

USER = 7  # the smoke checks act as this user
MISSING_POST = 999_999
# What a seeded feed reply weighs at least; about 8 KB in practice.
MIN_FEED_BYTES = 6000
# ISO 8601 in UTC: Z or a zero offset, any fraction of a second.
UTC_TIME = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]00:?00)$")


def newest_seeded_ids(user, n):
    """Ids of a user's n newest seeded posts: post i belongs to user
    ((i - 1) % USERS) + 1 and later ids are newer (bench/sql/app_schema.sql)."""
    last = appdata.POSTS - appdata.USERS + user
    return [last - k * appdata.USERS for k in range(n)]


def _json(text):
    try:
        return json.loads(text)
    except ValueError:
        return None


def feed_problem(text, user=USER, limit=appdata.FEED_LIMIT):
    """What is wrong with a feed reply for a fresh database, or None."""
    data = _json(text)
    if not isinstance(data, dict):
        return "not a JSON object"
    u, posts = data.get("user"), data.get("posts")
    if not isinstance(u, dict) or u.get("id") != user or u.get("name") != f"User {user}" or "bio" not in u:
        return f"user is not {{id: {user}, name, bio}}"
    if not isinstance(posts, list) or data.get("count") != len(posts):
        return "posts is not a list or count does not match it"
    if [p.get("id") if isinstance(p, dict) else None for p in posts] != newest_seeded_ids(user, limit):
        return f"posts are not the user's {limit} newest, newest first"
    for p in posts:
        if not all(k in p for k in ("title", "body", "created_at")):
            return "a post lacks title, body or created_at"
        if not isinstance(p["created_at"], str) or not UTC_TIME.match(p["created_at"]):
            return f"created_at {p['created_at']!r} is not ISO 8601 in UTC"
    if len(text.encode()) <= MIN_FEED_BYTES:
        return f"reply is {len(text.encode())} bytes, want more than {MIN_FEED_BYTES}"
    return None


def post_problem(text, post_id=None, user_id=None, title=None):
    """What is wrong with a one-post reply, or None."""
    p = _json(text)
    if not isinstance(p, dict):
        return "not a JSON object"
    if not all(k in p for k in ("id", "user_id", "title", "body", "created_at")):
        return "lacks one of id, user_id, title, body, created_at"
    if post_id is not None and p["id"] != post_id:
        return f"id is {p['id']!r}, want {post_id}"
    if user_id is not None and p["user_id"] != user_id:
        return f"user_id is {p['user_id']!r}, want {user_id} (from the token)"
    if title is not None and p["title"] != title:
        return "title is not the one sent"
    if not isinstance(p["created_at"], str) or not UTC_TIME.match(p["created_at"]):
        return f"created_at {p['created_at']!r} is not ISO 8601 in UTC"
    return None


def _shaped(res, ok_status, problem):
    """res, or (0, reason) when it has ok_status but the wrong content."""
    status, text = res
    if status != ok_status:
        return res
    reason = problem(text)
    return (0, f"{reason}: {text[:200]}") if reason else res


def checks(call, api_style):
    rpc = api_style == "serverpod_rpc"
    foam = api_style == "foam_rpc"
    good = f"Bearer {appdata.token(USER)}"

    def send(op, arg, auth=good):
        """One app_mix operation: op is feed, get or create; arg is the limit
        (an int or a raw query string), the post id, or the post body."""
        headers = {"Content-Type": "application/json"}
        if auth is not None:
            headers["Authorization"] = auth
        if foam:
            headers = {**foam_rpc.HEADERS, **({"Authorization": auth} if auth is not None else {})}
            _, body = foam_rpc.app_request(op, arg)
            return foam_rpc.unwrap_app(*call("POST", foam_rpc.APP_PATH, body, headers),
                                       ok=201 if op == "create" else 200)
        if rpc:
            method, body = {
                "feed": ("feed", {"limit": arg}),
                "get": ("getPost", {"id": arg}),
                "create": ("createPost", {"post": arg}),
            }[op]
            return call("POST", f"/app/{method}", body, headers)
        if op == "feed":
            return call("GET", f"/feed/?limit={arg}", None, headers)
        if op == "get":
            return call("GET", f"/posts/{arg}", None, headers)
        return call("POST", "/posts/", arg, headers)

    limit = appdata.FEED_LIMIT
    feed = send("feed", limit)
    out = [
        ("app feed with a good token", feed, {200}),
        (f"app feed: user {USER}'s {limit} newest posts, > {MIN_FEED_BYTES} bytes",
         _shaped(feed, 200, feed_problem), {200}),
        ("app feed without a token -> 401", send("feed", limit, auth=None), {401}),
        ("app feed with 'Bearer' and no token -> 401", send("feed", limit, auth="Bearer"), {401}),
        ("app feed with a wrong-secret token -> 401",
         send("feed", limit, auth=f"Bearer {appdata.token(USER, secret='not-the-secret')}"), {401}),
        ("app feed with an expired token -> 401",
         send("feed", limit, auth=f"Bearer {appdata.token(USER, exp=1_000_000_000)}"), {401}),
    ]
    for bad in (0, 51, "abc"):
        out.append((f"app feed limit={bad} -> 400", send("feed", bad), {400}))
    out.append(("app post 1", _shaped(send("get", 1), 200, lambda t: post_problem(t, post_id=1, user_id=1)), {200}))
    out.append((f"app post {MISSING_POST} -> 404", send("get", MISSING_POST), {404}))
    post = {"title": appdata.POST_TITLE, "body": appdata.POST_BODY}
    created = send("create", post)
    out.append(("app create -> 201, user_id from the token",
                _shaped(created, 201, lambda t: post_problem(t, user_id=USER, title=appdata.POST_TITLE)), {201}))
    out.append(("app create with an empty title -> 400/422", send("create", {**post, "title": ""}), {400, 422}))
    out.append(("app create with a 5001-char body -> 400/422",
                send("create", {**post, "body": "x" * 5001}), {400, 422}))
    return out
