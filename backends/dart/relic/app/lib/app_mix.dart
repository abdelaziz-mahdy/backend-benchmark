part of 'notes.dart';

// ---- app_mix: a logged-in user's feed, posts and new posts. The tables and
// data come from the benchmark's own init script (app_user, post). Relic ships
// no auth, so _authed wraps only these three handlers with a JWT check:
// dart_jsonwebtoken verifies the HS256 bearer token (signature and exp) on
// every request. The notes handlers are never wrapped.

final _jwtSecret = SecretKey(Platform.environment['JWT_SECRET'] ?? '');

Future<Response> Function(Request) _authed(
  Future<Response> Function(Request req, int userId) handler,
) {
  return (req) async {
    final header = req.headers['authorization']?.first ?? '';
    final token = header.startsWith('Bearer ') ? header.substring(7) : '';
    if (token.isEmpty) return _unauthorized();
    final int? userId;
    try {
      final claims = JWT.verify(token, _jwtSecret).payload;
      userId = claims is Map && claims['exp'] is int
          ? int.tryParse('${claims['sub']}')
          : null;
    } catch (_) {
      // Any failure is a bad token: dart_jsonwebtoken throws Errors, not
      // JWTExceptions, for some malformed ones (no alg, a non-HMAC alg).
      return _unauthorized();
    }
    if (userId == null) return _unauthorized();
    return handler(req, userId);
  };
}

Response _unauthorized() => _json({'detail': 'invalid or missing token'}, 401);

/// created_at as ISO 8601 in UTC.
String _isoTime(Object? value) =>
    (value! as DateTime).toUtc().toIso8601String();

Map<String, Object?> _post(ResultRow r) => {
  'id': r[0],
  'user_id': r[1],
  'title': r[2],
  'body': r[3],
  'created_at': _isoTime(r[4]),
};

Future<Response> _feed(Request req, int userId) async {
  final raw = req.url.queryParameters['limit'];
  final limit = raw == null ? 20 : int.tryParse(raw);
  if (limit == null || limit < 1 || limit > 50) {
    return _json({'detail': 'limit must be an integer from 1 to 50'}, 400);
  }
  final users = await _pool.execute(
    r'SELECT id, name, bio FROM app_user WHERE id = $1',
    parameters: [userId],
  );
  if (users.isEmpty) return _json({'detail': 'user not found'}, 404);
  final user = users.first;
  final rows = await _pool.execute(
    r'SELECT id, title, body, created_at FROM post WHERE user_id = $1 '
    r'ORDER BY created_at DESC, id DESC LIMIT $2',
    parameters: [userId, limit],
  );
  final posts = [
    for (final r in rows)
      {'id': r[0], 'title': r[1], 'body': r[2], 'created_at': _isoTime(r[3])},
  ];
  return _json({
    'user': {'id': user[0], 'name': user[1], 'bio': user[2]},
    'posts': posts,
    'count': posts.length,
  });
}

Future<Response> _getPost(Request req, int userId) async {
  final id = int.tryParse(req.rawPathParameters[#id] ?? '');
  if (id == null) return _json({'detail': 'Not found'}, 404);
  final rows = await _pool.execute(
    r'SELECT id, user_id, title, body, created_at FROM post WHERE id = $1',
    parameters: [id],
  );
  if (rows.isEmpty) return _json({'detail': 'Not found'}, 404);
  return _json(_post(rows.first));
}

Future<Response> _createPost(Request req, int userId) async {
  final Object? body;
  try {
    body = jsonDecode(await req.readAsString());
  } on FormatException catch (e) {
    return _text(e.message, 400);
  }
  final title = body is Map ? body['title'] : null;
  final text = body is Map ? body['body'] : null;
  if (title is! String ||
      text is! String ||
      title.runes.isEmpty ||
      title.runes.length > 200 ||
      text.runes.isEmpty ||
      text.runes.length > 5000) {
    return _json({
      'detail':
          'title (1-200 characters) and body (1-5000) are required strings',
    }, 400);
  }
  final rows = await _pool.execute(
    r'INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) '
    r'RETURNING id, user_id, title, body, created_at',
    parameters: [userId, title, text],
  );
  return _json(_post(rows.first), 201);
}
