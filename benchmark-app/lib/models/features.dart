// What each framework does for you: the 15 features from backend.yaml
// `features:`, each used on the measured request path, built in but left
// off, or not included. No imports, so any model file can use it.

enum FeatureStatus {
  /// Runs on every measured request in this app.
  used('Used here'),

  /// The framework has it; this app leaves it off.
  builtIn('Built in'),

  /// Not part of the framework.
  none('Not included');

  final String label;

  const FeatureStatus(this.label);

  static FeatureStatus parse(Object? s) => switch (s) {
    'used' => used,
    'built_in' => builtIn,
    _ => none,
  };
}

class Feature {
  final FeatureStatus status;

  /// How this app or framework does it, in a few words.
  final String? note;

  /// The framework's docs for it.
  final String? source;

  /// The tests whose requests run it (the real-app test's login check);
  /// empty means every test.
  final List<String> scope;

  const Feature(this.status, {this.note, this.source, this.scope = const []});

  /// Whether it runs on the requests of [test] (null: of every test).
  bool runsIn(String? test) =>
      status == FeatureStatus.used &&
      (scope.isEmpty || (test != null && scope.contains(test)));

  /// Every known feature key with a status; unknown keys are ignored.
  static Map<String, Feature> mapFromJson(Object? json) {
    if (json is! Map) return const {};
    String? text(Object? v) =>
        v is String && v.trim().isNotEmpty ? v.trim() : null;
    return {
      for (final k in kFeatureOrder)
        if (json[k] is Map)
          k: Feature(
            FeatureStatus.parse((json[k] as Map)['status']),
            note: text((json[k] as Map)['note']),
            source: text((json[k] as Map)['source']),
            scope: [
              ...?((json[k] as Map)['scope'] as List?)?.whereType<String>(),
            ],
          ),
    };
  }
}

/// Display order: what every request needs first, then the extras.
const kFeatureOrder = [
  'routing',
  'serialization',
  'validation',
  'orm',
  'migrations',
  'dependency_injection',
  'authentication',
  'permissions',
  'sessions',
  'caching',
  'background_jobs',
  'realtime',
  'api_docs',
  'generated_client',
  'admin_ui',
];

/// Features that, when used, add work to every measured request beyond
/// routing and JSON. Migrations run once at start, and the rest (admin,
/// docs, jobs...) are off the request path, so they never count.
const kRequestPathExtras = [
  'validation',
  'orm',
  'dependency_injection',
  'authentication',
  'permissions',
  'sessions',
  'caching',
];

/// "Dependency injection".
String featureName(String key) => switch (key) {
  'routing' => 'Routing',
  'serialization' => 'JSON serialization',
  'validation' => 'Validation',
  'orm' => 'ORM',
  'migrations' => 'Migrations',
  'dependency_injection' => 'Dependency injection',
  'authentication' => 'Authentication',
  'permissions' => 'Permissions',
  'sessions' => 'Sessions',
  'caching' => 'Caching',
  'background_jobs' => 'Background jobs',
  'realtime' => 'Realtime (WebSockets)',
  'api_docs' => 'API docs',
  'generated_client' => 'Generated client',
  'admin_ui' => 'Admin UI',
  _ => key,
};

/// The name inside a sentence or a short list: "ORM", "validation".
/// Only the first letter drops, so ORM, JSON, API, UI and WebSockets keep
/// their capitals.
String featureWord(String key) {
  final n = featureName(key);
  if (n.length > 1 && n[1] == n[1].toUpperCase()) return n;
  return n[0].toLowerCase() + n.substring(1);
}
