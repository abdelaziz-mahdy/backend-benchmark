import 'dart:io';
import 'dart:isolate';

import 'package:dart_frog/dart_frog.dart';
import 'package:dart_frog_bench/db.dart';

/// Dart Frog's custom server entrypoint. The production server binds one
/// HttpServer; to use both cores, extra isolates bind the same port with
/// `shared: true` and serve the same handler (each with its own DB pool).
Future<HttpServer> run(Handler handler, InternetAddress ip, int port) async {
  for (var i = 1; i < isolates; i++) {
    await Isolate.spawn(_serveShared, (handler, ip, port));
  }
  final server = await serve(handler, ip, port, shared: true);
  stdout.writeln('Dart Frog serving on port $port ($isolates isolates)');
  return server;
}

Future<void> _serveShared((Handler, InternetAddress, int) args) async {
  final (handler, ip, port) = args;
  await serve(handler, ip, port, shared: true);
}
