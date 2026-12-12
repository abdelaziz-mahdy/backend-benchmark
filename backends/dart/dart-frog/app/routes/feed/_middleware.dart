import 'package:dart_frog/dart_frog.dart';
import 'package:dart_frog_bench/auth.dart';

Handler middleware(Handler handler) => handler.use(requireUser);
