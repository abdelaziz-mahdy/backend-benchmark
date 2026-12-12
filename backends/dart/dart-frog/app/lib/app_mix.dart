import 'package:postgres/postgres.dart';

/// created_at as ISO 8601 in UTC.
String isoTime(Object? value) => (value! as DateTime).toUtc().toIso8601String();

/// A `post` row (id, user_id, title, body, created_at) as JSON.
Map<String, Object?> postJson(ResultRow r) => {
  'id': r[0],
  'user_id': r[1],
  'title': r[2],
  'body': r[3],
  'created_at': isoTime(r[4]),
};
