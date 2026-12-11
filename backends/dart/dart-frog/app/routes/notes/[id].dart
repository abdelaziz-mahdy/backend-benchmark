import 'dart:io';

import 'package:dart_frog/dart_frog.dart';
import 'package:dart_frog_bench/db.dart';

Future<Response> onRequest(RequestContext context, String id) async {
  if (context.request.method != HttpMethod.get) {
    return Response(statusCode: HttpStatus.methodNotAllowed);
  }
  final noteId = int.tryParse(id);
  if (noteId == null) {
    return Response(statusCode: HttpStatus.notFound, body: 'not found');
  }
  final rows = await pool.execute(
    r'SELECT id, title, content FROM note WHERE id = $1',
    parameters: [noteId],
  );
  if (rows.isEmpty) {
    return Response(statusCode: HttpStatus.notFound, body: 'not found');
  }
  return Response.json(body: noteJson(rows.first));
}
