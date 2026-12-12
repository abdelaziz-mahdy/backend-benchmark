import 'dart:io';

import 'package:benchmark_server/src/generated/protocol.dart';
import 'package:serverpod/serverpod.dart';

/// app_mix as Serverpod RPC methods (POST /app/feed, /app/getPost and
/// /app/createPost), for a logged-in user: requireLogin makes Serverpod run
/// the authentication handler (see server.dart) and answer 401 without a
/// valid token. The replies need statuses other than 200 (201 on create, 404
/// and 400), which Serverpod's typed replies cannot carry, so the endpoint
/// sends raw Responses, as Serverpod's own cloud storage endpoint does; their
/// bodies are still the generated models' JSON.
class AppEndpoint extends Endpoint {
  @override
  bool get requireLogin => true;

  @override
  bool get sendAsRaw => true;

  Future<dynamic> feed(Session session, int limit) async {
    if (limit < 1 || limit > 50) {
      return _detail(HttpStatus.badRequest, 'limit must be from 1 to 50');
    }
    final userId = _userId(session);
    final user = await AppUser.db.findById(session, userId);
    if (user == null) return _detail(HttpStatus.notFound, 'user not found');
    final posts = await Post.db.find(
      session,
      where: (t) => t.userId.equals(userId),
      orderByList: (t) => [t.createdAt.desc(), t.id.desc()],
      limit: limit,
    );
    return _json(
      HttpStatus.ok,
      Feed(
        user: user,
        posts: [for (final p in posts) _reply(p)],
        count: posts.length,
      ),
    );
  }

  Future<dynamic> getPost(Session session, int id) async {
    final post = await Post.db.findById(session, id);
    if (post == null) return _detail(HttpStatus.notFound, 'Not found');
    return _json(HttpStatus.ok, _reply(post));
  }

  Future<dynamic> createPost(Session session, NewPost post) async {
    final title = post.title.runes.length;
    final body = post.body.runes.length;
    if (title < 1 || title > 200 || body < 1 || body > 5000) {
      return _detail(
        HttpStatus.badRequest,
        'title (1-200 characters) and body (1-5000) are required',
      );
    }
    final created = await Post.db.insertRow(
      session,
      Post(userId: _userId(session), title: post.title, body: post.body),
    );
    return _json(HttpStatus.created, _reply(created));
  }
}

PostReply _reply(Post p) => PostReply(
  id: p.id!,
  userId: p.userId,
  title: p.title,
  body: p.body,
  createdAt: p.createdAt,
);

/// The user id the authentication handler put in the session.
int _userId(Session session) =>
    int.parse(session.authenticated!.userIdentifier);

Response _json(int status, Object value) => Response(
  status,
  body: Body.fromData(
    SerializationManager.encodeForProtocolToUtf8(value),
    mimeType: MimeType.json,
  ),
);

Response _detail(int status, String detail) =>
    _json(status, {'detail': detail});
