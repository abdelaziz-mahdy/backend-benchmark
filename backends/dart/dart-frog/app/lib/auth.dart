import 'dart:io';

import 'package:dart_frog/dart_frog.dart';
import 'package:dart_frog_auth/dart_frog_auth.dart';
import 'package:dart_jsonwebtoken/dart_jsonwebtoken.dart';

/// The user an app_mix request acts as, from its login token.
class AuthUser {
  const AuthUser(this.id);
  final int id;
}

final _secret = SecretKey(Platform.environment['JWT_SECRET'] ?? '');

/// The app_mix login check: dart_frog_auth's bearer middleware, with
/// dart_jsonwebtoken verifying the HS256 token (signature and exp) on every
/// request. Only the feed/ and posts/ route folders use it (their
/// _middleware.dart), so the notes routes never run it.
final Middleware requireUser = bearerAuthentication<AuthUser>(
  authenticator: (context, token) async {
    try {
      final jwt = JWT.verify(token, _secret);
      final claims = jwt.payload;
      if (claims is! Map || claims['exp'] is! int) return null;
      final id = int.tryParse('${claims['sub']}');
      return id == null ? null : AuthUser(id);
    } catch (_) {
      // Any failure is a bad token: dart_jsonwebtoken throws Errors, not
      // JWTExceptions, for some malformed ones (no alg, a non-HMAC alg).
      return null;
    }
  },
);
