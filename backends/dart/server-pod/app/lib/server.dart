import 'dart:io';

import 'package:dart_jsonwebtoken/dart_jsonwebtoken.dart';

import 'src/generated/serverpod.dart';

void run(List<String> args) async {
  final pod = Serverpod(args, authenticationHandler: _authenticate);
  pod.server.addMiddleware(_bearerOnly);
  await pod.start();
}

final _jwtSecret = SecretKey(Platform.environment['JWT_SECRET'] ?? '');

/// app_mix's login check, through Serverpod's authentication handler hook:
/// Serverpod passes the token from the `Authorization: Bearer` header, and
/// dart_jsonwebtoken verifies it (HS256 signature and exp) on every call.
/// Only the app endpoint requires a login, and Serverpod calls this only when
/// a request carries a token, so the note endpoint never runs it.
Future<AuthenticationInfo?> _authenticate(Session session, String token) async {
  try {
    final claims = JWT.verify(token, _jwtSecret).payload;
    if (claims is! Map || claims['exp'] is! int) return null;
    final sub = '${claims['sub']}';
    if (int.tryParse(sub) == null) return null;
    return AuthenticationInfo(sub, {}, authId: sub);
  } catch (_) {
    // Any failure is a bad token: dart_jsonwebtoken throws Errors, not
    // JWTExceptions, for some malformed ones (no alg, a non-HMAC alg).
    return null;
  }
}

/// Serverpod answers 400 to an Authorization header that is not a well-formed
/// scheme and value (such as a bare "Bearer"). For the app endpoint that is a
/// missing login, so it gets 401 like a missing token does.
final _bearer = RegExp(r'^Bearer [^ ]+$');

Handler _bearerOnly(Handler next) => (req) {
  final auth = req.headers['authorization']?.firstOrNull;
  if (auth != null &&
      req.url.path.startsWith('/app/') &&
      !_bearer.hasMatch(auth)) {
    return Response.unauthorized();
  }
  return next(req);
};
