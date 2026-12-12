import 'dart:io';

import 'package:dart_frog/dart_frog.dart';
import 'package:dart_frog_bench/app_mix.dart';
import 'package:dart_frog_bench/auth.dart';
import 'package:dart_frog_bench/db.dart';

/// app_mix: a new post by the logged-in user.
Future<Response> onRequest(RequestContext context) async {
  if (context.request.method != HttpMethod.post) {
    return Response(statusCode: HttpStatus.methodNotAllowed);
  }
  final Object? body;
  try {
    body = await context.request.json();
  } on FormatException catch (e) {
    return Response(statusCode: HttpStatus.badRequest, body: e.message);
  }
  final title = body is Map ? body['title'] : null;
  final text = body is Map ? body['body'] : null;
  if (title is! String ||
      text is! String ||
      title.runes.isEmpty ||
      title.runes.length > 200 ||
      text.runes.isEmpty ||
      text.runes.length > 5000) {
    return Response.json(
      statusCode: HttpStatus.badRequest,
      body: {
        'detail':
            'title (1-200 characters) and body (1-5000) are required strings',
      },
    );
  }
  final rows = await pool.execute(
    r'INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) '
    r'RETURNING id, user_id, title, body, created_at',
    parameters: [context.read<AuthUser>().id, title, text],
  );
  return Response.json(
    statusCode: HttpStatus.created,
    body: postJson(rows.first),
  );
}
