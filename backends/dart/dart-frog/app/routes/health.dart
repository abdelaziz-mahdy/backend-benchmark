import 'dart:io';

import 'package:dart_frog/dart_frog.dart';
import 'package:dart_frog_bench/db.dart';

Future<Response> onRequest(RequestContext context) async {
  if (context.request.method != HttpMethod.get) {
    return Response(statusCode: HttpStatus.methodNotAllowed);
  }
  try {
    await migrate();
  } catch (e) {
    return Response(
      statusCode: HttpStatus.serviceUnavailable,
      body: 'not ready: $e',
    );
  }
  return Response(body: 'ok');
}
