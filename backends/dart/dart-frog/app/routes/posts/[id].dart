import 'dart:io';

import 'package:dart_frog/dart_frog.dart';
import 'package:dart_frog_bench/app_mix.dart';
import 'package:dart_frog_bench/db.dart';

/// app_mix: one post by id.
Future<Response> onRequest(RequestContext context, String id) async {
  if (context.request.method != HttpMethod.get) {
    return Response(statusCode: HttpStatus.methodNotAllowed);
  }
  final postId = int.tryParse(id);
  if (postId == null) {
    return Response.json(
      statusCode: HttpStatus.notFound,
      body: {'detail': 'Not found'},
    );
  }
  final rows = await pool.execute(
    r'SELECT id, user_id, title, body, created_at FROM post WHERE id = $1',
    parameters: [postId],
  );
  if (rows.isEmpty) {
    return Response.json(
      statusCode: HttpStatus.notFound,
      body: {'detail': 'Not found'},
    );
  }
  return Response.json(body: postJson(rows.first));
}
