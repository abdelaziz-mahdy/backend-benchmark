import json

from benchlib import foam_rpc

# Replies captured from the FOAM3 server (see backends/java/foam3/README.md).
RETURN_NOTE = ('{"class":"foam.box.Envelope","message":{"class":"foam.box.RPCReturnMessage","executionTime":1,'
               '"data":{"class":"bench.notes.Note","id":1,"title":"t","content":"c"}}}')
RETURN_NULL = '{"class":"foam.box.Envelope","message":{"class":"foam.box.RPCReturnMessage","executionTime":0}}'
ERROR = ('{"class":"foam.box.Envelope","message":{"class":"foam.box.RPCErrorMessage","data":{"class":'
         '"foam.box.RemoteException","id":"java.lang.IllegalArgumentException","message":"note required"}}}')


def test_request_bodies_match_foam_session_client():
    # FOAM's SessionClientBox wraps every call in a SessionedMessage; without
    # it the server journals a new anonymous session on each request.
    _, body = foam_rpc.request("list", {"limit": 1, "offset": 1})
    assert json.dumps(body, separators=(",", ":")) == (
        '{"class":"foam.box.Envelope","message":{"class":"foam.box.SessionedMessage",'
        '"sessionId":"bench-smoke","message":{"class":"foam.box.RPCMessage","name":"getNotes",'
        '"args":[null,1,1]}},"replyBox":{"class":"foam.box.HTTPReplyBox"}}')
    rpc = lambda op, arg=None: foam_rpc.request(op, arg)[1]["message"]["message"]
    assert rpc("create", {"title": "t", "content": "c"})["args"] == [
        None, {"class": "bench.notes.Note", "title": "t", "content": "c"}]
    assert rpc("get", 7)["args"] == [None, 7]
    assert rpc("no_db") == {"class": "foam.box.RPCMessage", "name": "noDb", "args": [None]}


def test_unwrap_return_and_null():
    status, data = foam_rpc.unwrap(200, RETURN_NOTE)
    assert status == 200 and json.loads(data)["id"] == 1
    assert foam_rpc.unwrap(200, RETURN_NULL) == (200, "null")


def test_unwrap_error_reply_is_a_failure():
    assert foam_rpc.unwrap(200, ERROR)[0] == 0
    assert foam_rpc.unwrap(200, "not json")[0] == 0
    assert foam_rpc.unwrap(400, "Expected instance of foam.box.Envelope") == (400, "Expected instance of foam.box.Envelope")


def test_app_request_bodies():
    method, body = foam_rpc.app_request("create", {"title": "t", "body": "b"})
    assert method == "createPost"
    assert body["message"]["message"]["args"] == [None, {"class": "bench.app.Post", "title": "t", "body": "b"}]
    assert foam_rpc.app_request("feed", 20)[1]["message"]["message"] == {
        "class": "foam.box.RPCMessage", "name": "feed", "args": [None, 20]}
    assert foam_rpc.app_request("get", 7)[0] == "getPost"


def test_unwrap_app_maps_foam_replies_to_statuses():
    status, data = foam_rpc.unwrap_app(200, RETURN_NOTE, ok=201)
    assert status == 201 and json.loads(data)["id"] == 1
    assert foam_rpc.unwrap_app(200, RETURN_NULL) == (404, "null")
    bad = ('{"class":"foam.box.Envelope","message":{"class":"foam.box.RPCErrorMessage","data":{"class":'
           '"foam.box.RemoteException","id":"foam.lang.ValidationException","message":"limit must be 1-50"}}}')
    assert foam_rpc.unwrap_app(200, bad)[0] == 400
    # Any other error reply is a failure, not a bad request.
    assert foam_rpc.unwrap_app(200, ERROR)[0] == 0
    assert foam_rpc.unwrap_app(401, "") == (401, "")
