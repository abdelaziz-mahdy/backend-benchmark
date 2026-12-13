"""FOAM box RPC (api_style: foam_rpc), as sent by FOAM's own JS client.

A call is POST /service/<service> with a foam.box.Envelope holding a
foam.box.SessionedMessage (FOAM's SessionClientBox adds it to every call)
around a foam.box.RPCMessage. args[0] is the method's Context argument,
always null on the wire. Without a session id FOAM writes a new "anonymous"
session to its journal on every call, which is not what real clients do. The reply is an Envelope holding an RPCReturnMessage (result in
"data", absent for null) or an RPCErrorMessage, both with HTTP 200.
"""
import json

PATH = "/service/noteService"
HEADERS = {
    "Content-Type": "application/json; charset=utf-8",
    "Pragma": "no-cache",
    "Cache-Control": "no-cache, no-store",
}


def note(n):
    return {"class": "bench.notes.Note", **n}


SESSION_ID = "bench-smoke"


def envelope(method, *args, session_id=SESSION_ID):
    """Request body for NoteService.<method>(x, *args)."""
    return {
        "class": "foam.box.Envelope",
        "message": {
            "class": "foam.box.SessionedMessage",
            "sessionId": session_id,
            "message": {"class": "foam.box.RPCMessage", "name": method, "args": [None, *args]},
        },
        "replyBox": {"class": "foam.box.HTTPReplyBox"},
    }


def request(op, arg=None):
    """(method, body) for one of the four benchmark operations."""
    if op == "no_db":
        return "noDb", envelope("noDb")
    if op == "create":
        return "createNote", envelope("createNote", note(arg))
    if op == "list":
        return "getNotes", envelope("getNotes", arg["limit"], arg["offset"])
    return "getNote", envelope("getNote", arg)


def unwrap(status, body):
    """Map an HTTP reply to (status, JSON of the returned data).

    A FOAM error reply (RPCErrorMessage) or anything unparseable becomes
    status 0, so callers treat it as a failure even though HTTP said 200.
    """
    if status != 200:
        return status, body
    try:
        msg = json.loads(body)["message"]
    except (ValueError, KeyError, TypeError):
        return 0, body
    if not isinstance(msg, dict) or msg.get("class") != "foam.box.RPCReturnMessage":
        return 0, body
    return 200, json.dumps(msg.get("data"))


# ---- app_mix: AppService (backends/java/foam3/app/src/bench/app), served at
# APP_PATH behind a login-token check (HTTP 401 when it fails).
APP_PATH = "/service/appService"
APP_METHODS = {"feed": "feed", "get": "getPost", "create": "createPost"}
# RemoteException ids FOAM sends for bad input: the service's own
# ValidationException, and a wrong argument type (the skeleton casts each
# argument, e.g. a string limit to Number).
BAD_INPUT = {"foam.lang.ValidationException", "java.lang.ClassCastException"}


def app_post(post):
    return {"class": "bench.app.Post", **post}


def app_request(op, arg, session_id=SESSION_ID):
    """(method, body) for an app_mix operation: op is feed (arg: the limit),
    get (the post id) or create (the post's title and body)."""
    method = APP_METHODS[op]
    return method, envelope(method, app_post(arg) if op == "create" else arg, session_id=session_id)


def unwrap_app(status, body, ok=200):
    """Map an AppService reply to the REST statuses the app_mix checks want:
    a returned value is `ok`, a null return (no such post) 404, a bad-input
    error 400, any other error reply 0 (a failure)."""
    if status != 200:
        return status, body
    try:
        msg = json.loads(body)["message"]
    except (ValueError, KeyError, TypeError):
        return 0, body
    kind = msg.get("class") if isinstance(msg, dict) else None
    if kind == "foam.box.RPCReturnMessage":
        data = msg.get("data")
        return (404, "null") if data is None else (ok, json.dumps(data))
    if kind == "foam.box.RPCErrorMessage" and (msg.get("data") or {}).get("id") in BAD_INPUT:
        return 400, json.dumps(msg["data"])
    return 0, body
