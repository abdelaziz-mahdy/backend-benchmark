import 'dart:io';

import 'package:dart_frog/dart_frog.dart';
import 'package:dart_frog_bench/app_mix.dart';
import 'package:dart_frog_bench/auth.dart';
import 'package:dart_frog_bench/db.dart';

/// app_mix: the logged-in user and their newest posts.
Future<Response> onRequest(RequestContext context) async {
  if (context.request.method != HttpMethod.get) {
    return Response(statusCode: HttpStatus.methodNotAllowed);
  }
  final raw = context.request.uri.queryParameters['limit'];
  final limit = raw == null ? 20 : int.tryParse(raw);
  if (limit == null || limit < 1 || limit > 50) {
    return Response.json(
      statusCode: HttpStatus.badRequest,
      body: {'detail': 'limit must be an integer from 1 to 50'},
    );
  }
  final userId = context.read<AuthUser>().id;
  final users = await pool.execute(
    r'SELECT id, name, bio FROM app_user WHERE id = $1',
    parameters: [userId],
  );
  if (users.isEmpty) {
    return Response.json(
      statusCode: HttpStatus.notFound,
      body: {'detail': 'user not found'},
    );
  }
  final user = users.first;
  final rows = await pool.execute(
    r'SELECT id, title, body, created_at FROM post WHERE user_id = $1 '
    r'ORDER BY created_at DESC, id DESC LIMIT $2',
    parameters: [userId, limit],
  );
  final posts = [
    for (final r in rows)
      {'id': r[0], 'title': r[1], 'body': r[2], 'created_at': isoTime(r[3])},
  ];
  return Response.json(
    body: {
      'user': {'id': user[0], 'name': user[1], 'bio': user[2]},
      'posts': posts,
      'count': posts.length,
    },
  );
}
