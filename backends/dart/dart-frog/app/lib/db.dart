import 'dart:io';

import 'package:postgres/postgres.dart';

String _env(String key, String fallback) {
  final v = Platform.environment[key];
  return v == null || v.isEmpty ? fallback : v;
}

/// How many isolates serve requests: one per core given to the app.
int get isolates => int.tryParse(_env('BENCH_CPUS', '2')) ?? 2;

// Top-level fields are per isolate, so each serving isolate opens its own
// pool on first use. 20 connections are split across the isolates (10 per
// isolate, 20 in total), as in backends/dart/relic.
final Pool<void> pool = Pool.withEndpoints(
  [
    Endpoint(
      host: _env('DATABASE_HOST', 'db'),
      port: int.parse(_env('DATABASE_PORT', '5432')),
      database: _env('DATABASE_NAME', 'postgres'),
      username: _env('DATABASE_USER', 'postgres'),
      password: _env('DATABASE_PASSWORD', 'postgres'),
    ),
  ],
  settings: PoolSettings(
    maxConnectionCount: (20 / isolates).ceil(),
    sslMode: SslMode.disable,
  ),
);

const _migration = '''
CREATE TABLE IF NOT EXISTS note (
  id serial PRIMARY KEY,
  title text NOT NULL,
  content text NOT NULL
)''';

// Any fixed key: serializes the CREATE TABLE across isolates, which would
// otherwise race on the pg_type unique index when both run it at once.
const _migrationLock = 7402312;

bool _migrated = false;

/// Creates the table once per isolate; throws while the DB is unreachable.
Future<void> migrate() async {
  if (_migrated) return;
  await pool.runTx((tx) async {
    await tx.execute(
      r'SELECT pg_advisory_xact_lock($1)',
      parameters: [_migrationLock],
    );
    await tx.execute(_migration);
  });
  _migrated = true;
}

/// A `note` row as JSON.
Map<String, Object?> noteJson(ResultRow r) => {
  'id': r[0],
  'title': r[1],
  'content': r[2],
};
