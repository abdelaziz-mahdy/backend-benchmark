import 'dart:io';

import 'package:dart_frog/dart_frog.dart';
import 'package:dart_frog_bench/db.dart';

Future<Response> onRequest(RequestContext context) =>
    switch (context.request.method) {
      HttpMethod.get => _list(context.request),
      HttpMethod.post => _create(context.request),
      _ => Future.value(Response(statusCode: HttpStatus.methodNotAllowed)),
    };

int _queryInt(Request req, String key, int fallback) {
  final v = int.tryParse(req.uri.queryParameters[key] ?? '');
  return v != null && v >= 0 ? v : fallback;
}

Future<Response> _list(Request req) async {
  final rows = await pool.execute(
    r'SELECT id, title, content FROM note ORDER BY id LIMIT $1 OFFSET $2',
    parameters: [_queryInt(req, 'limit', 20), _queryInt(req, 'offset', 0)],
  );
  return Response.json(body: [for (final r in rows) noteJson(r)]);
}

Future<Response> _create(Request req) async {
  final Object? body;
  try {
    body = await req.json();
  } on FormatException catch (e) {
    return Response(statusCode: HttpStatus.badRequest, body: e.message);
  }
  if (body is! Map || body['title'] is! String || body['content'] is! String) {
    return Response(
      statusCode: HttpStatus.badRequest,
      body: 'title and content are required',
    );
  }
  final rows = await pool.execute(
    r'INSERT INTO note (title, content) VALUES ($1, $2) RETURNING id',
    parameters: [body['title'], body['content']],
  );
  return Response.json(
    statusCode: HttpStatus.created,
    body: {
      'id': rows.first[0],
      'title': body['title'],
      'content': body['content'],
    },
  );
}
