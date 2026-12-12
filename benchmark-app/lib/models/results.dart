// Data model for the files written by bench/report/report.py:
// assets/results/index.json and assets/results/runs/<id>.json.

import 'features.dart';
import 'tests.dart';

export 'features.dart';

double? _num(Object? v) => v is num ? v.toDouble() : null;

/// Median with the spread across repetitions.
class Stat {
  final double median;
  final double min;
  final double max;

  const Stat(this.median, this.min, this.max);

  static Stat? fromJson(Object? json) {
    if (json is! Map) return null;
    final median = _num(json['median']);
    if (median == null) return null;
    return Stat(
      median,
      _num(json['min']) ?? median,
      _num(json['max']) ?? median,
    );
  }
}

class Machine {
  final String slug;
  final String cpu;
  final int cores;
  final int ramGb;

  const Machine({
    required this.slug,
    required this.cpu,
    required this.cores,
    required this.ramGb,
  });

  factory Machine.fromJson(Map<String, dynamic>? json) => Machine(
    slug: json?['slug'] as String? ?? 'unknown',
    cpu: json?['cpu'] as String? ?? 'unknown CPU',
    cores: (json?['cores'] as num?)?.toInt() ?? 0,
    ramGb: (json?['ram_gb'] as num?)?.toInt() ?? 0,
  );

  String get label => '$cpu · $cores cores · $ramGb GB';
}

enum RunKind { latest, run, legacy }

RunKind _kind(String? s) => switch (s) {
  'latest' => RunKind.latest,
  'legacy' => RunKind.legacy,
  _ => RunKind.run,
};

/// One entry of index.json: enough to list runs and draw History.
class RunIndexEntry {
  final String id;
  final RunKind kind;
  final String? date;
  final Machine machine;
  final String methodology;
  final bool dirty;
  final String? contributor;
  final List<String> backends;
  final List<String> scenarios;
  final List<String> runs;
  final Map<String, String> names;

  /// backend key -> the release it was measured on ("4.1.2").
  final Map<String, String> versions;
  final String file;

  /// backend key -> scenario -> metric -> median.
  final Map<String, Map<String, Map<String, double>>> headline;

  const RunIndexEntry({
    required this.id,
    required this.kind,
    required this.date,
    required this.machine,
    required this.methodology,
    required this.dirty,
    required this.contributor,
    required this.backends,
    required this.scenarios,
    required this.runs,
    required this.names,
    this.versions = const {},
    required this.file,
    required this.headline,
  });

  factory RunIndexEntry.fromJson(Map<String, dynamic> json) {
    final headline = <String, Map<String, Map<String, double>>>{};
    final raw = json['headline'];
    if (raw is Map) {
      raw.forEach((backend, scenarios) {
        if (scenarios is! Map) return;
        final perScenario = <String, Map<String, double>>{};
        scenarios.forEach((scenario, metrics) {
          if (metrics is! Map) return;
          final values = <String, double>{};
          metrics.forEach((k, v) {
            final n = _num(v);
            if (n != null) values[k as String] = n;
          });
          perScenario[scenario as String] = values;
        });
        headline[backend as String] = perScenario;
      });
    }
    return RunIndexEntry(
      id: json['id'] as String,
      kind: _kind(json['kind'] as String?),
      date: json['date'] as String?,
      machine: Machine.fromJson(json['machine'] as Map<String, dynamic>?),
      methodology: json['methodology'] as String? ?? 'v2',
      dirty: json['dirty'] == true,
      contributor: json['contributor'] as String?,
      backends: [...?(json['backends'] as List?)?.cast<String>()],
      scenarios: [...?(json['scenarios'] as List?)?.cast<String>()],
      runs: [...?(json['runs'] as List?)?.cast<String>()],
      names: {...?(json['names'] as Map?)?.cast<String, String>()},
      versions: {...?(json['versions'] as Map?)?.cast<String, String>()},
      file: json['file'] as String,
      headline: headline,
    );
  }

  /// Runs are comparable only on the same machine with the same method.
  String get groupKey => '${machine.slug}|$methodology';

  bool get isLegacy => methodology == 'v1';

  /// Quick mode: one probe, holds and a burst per test.
  bool get isQuick => methodology.endsWith('-quick');
}

/// One load step: target rate and what the backend delivered.
class LoadStep {
  final double targetRps;
  final double achievedRps;
  final double errorRate;
  final double p50;
  final double p90;
  final double p99;
  final double p999;
  final double? appCpu;
  final double? appMemMb;
  final bool pass;
  final bool k6Bound;
  final bool refine;

  const LoadStep({
    required this.targetRps,
    required this.achievedRps,
    required this.errorRate,
    required this.p50,
    required this.p90,
    required this.p99,
    required this.p999,
    required this.appCpu,
    required this.appMemMb,
    required this.pass,
    required this.k6Bound,
    required this.refine,
  });

  factory LoadStep.fromJson(Map<String, dynamic> j) => LoadStep(
    targetRps: _num(j['target_rps']) ?? 0,
    achievedRps: _num(j['achieved_rps']) ?? 0,
    errorRate: _num(j['error_rate']) ?? 0,
    p50: _num(j['p50_ms']) ?? 0,
    p90: _num(j['p90_ms']) ?? 0,
    p99: _num(j['p99_ms']) ?? 0,
    p999: _num(j['p999_ms']) ?? 0,
    appCpu: _num(j['app_cpu']),
    appMemMb: _num(j['app_mem_mb']),
    pass: j['pass'] == true,
    k6Bound: j['k6_bound'] == true,
    refine: j['refine'] == true,
  );
}

/// Column-oriented time series ("t" plus one list per series).
class TimeSeries {
  final List<double> t;
  final Map<String, List<double?>> series;

  const TimeSeries(this.t, this.series);

  static const empty = TimeSeries([], {});

  factory TimeSeries.fromJson(Object? json) {
    if (json is! Map) return empty;
    final t = [...?(json['t'] as List?)?.map((v) => _num(v) ?? 0)];
    final series = <String, List<double?>>{};
    json.forEach((k, v) {
      if (k == 't' || v is! List) return;
      series[k as String] = v.map(_num).toList();
    });
    return TimeSeries(t, series);
  }

  bool get isEmpty => t.isEmpty;
}

/// What a quick run (v4-quick) measured in one test: the closed-loop
/// probe's peak, the highest hold that stayed within the limits, the 2x
/// burst and how long it took to recover. Null fields were not recorded.
class QuickResult {
  final double? peakRps;
  final double? probeP99Ms;
  final double? sustainedRps;

  /// The sustained rate as a share of the peak (0.8, 0.65 or 0.5).
  final double? sustainedShare;
  final double? sustainedP99Ms;

  /// What the burst asked for (twice the peak) and what got through.
  final double? burstRps;
  final double? burstAchievedRps;
  final double? burstErrorRate;
  final double? burstP99Ms;

  /// Seconds until it answered health checks again after the burst.
  final double? recoveryS;
  final bool restarted;
  final bool loadgenBound;

  /// v5: the result held for the whole confirm phase.
  final bool? confirmed;

  /// v5: how many search steps it took to find the limit.
  final int? searchSteps;

  /// v5: the result is within this share of the peak of the real limit.
  final double? precisionShare;

  /// v5: requests in flight in the better of the two peak tries.
  final int? probeWorkers;

  /// v5: the most the testing tool could send in this run.
  final double? loadgenCeilingRps;

  const QuickResult({
    this.peakRps,
    this.probeP99Ms,
    this.sustainedRps,
    this.sustainedShare,
    this.sustainedP99Ms,
    this.burstRps,
    this.burstAchievedRps,
    this.burstErrorRate,
    this.burstP99Ms,
    this.recoveryS,
    this.restarted = false,
    this.loadgenBound = false,
    this.confirmed,
    this.searchSteps,
    this.precisionShare,
    this.probeWorkers,
    this.loadgenCeilingRps,
  });

  /// Successful replies a second during the burst: what was sent through,
  /// less the share that failed.
  double? get burstOkRps {
    final achieved = burstAchievedRps;
    if (achieved == null) return null;
    return achieved * (1 - (burstErrorRate ?? 0));
  }

  static QuickResult? fromJson(Object? json) {
    if (json is! Map) return null;
    return QuickResult(
      peakRps: _num(json['peak_rps']),
      probeP99Ms: _num(json['probe_p99_ms']),
      sustainedRps: _num(json['sustained_rps']),
      sustainedShare: _num(json['sustained_share']),
      sustainedP99Ms: _num(json['sustained_p99_ms']),
      burstRps: _num(json['burst_rps']),
      burstAchievedRps: _num(json['burst_achieved_rps']),
      burstErrorRate: _num(json['burst_error_rate']),
      burstP99Ms: _num(json['burst_p99_ms']),
      recoveryS: _num(json['recovery_s']),
      restarted: json['restarted'] == true,
      loadgenBound: json['loadgen_bound'] == true,
      confirmed: json['confirmed'] is bool ? json['confirmed'] as bool : null,
      searchSteps: _num(json['search_steps'])?.round(),
      precisionShare: _num(json['precision_share']),
      probeWorkers: _num(json['probe_workers'])?.round(),
      loadgenCeilingRps: _num(json['loadgen_ceiling_rps']),
    );
  }
}

/// One phase of a quick run, in time order: warmup, probe, a hold at a
/// share of the peak ("sustained", then "fallback"), burst.
class Phase {
  /// v4: warmup, probe, sustained, fallback, burst. v5: warmup, probe-64,
  /// probe-256, search (several), confirm, burst, maybe confirm again.
  final String name;

  /// Requests kept in flight (the probes); 0 for fixed-rate phases.
  final int workers;
  final double targetRps;
  final double achievedRps;
  final double errorRate;
  final double p99Ms;
  final double startS;
  final double endS;

  /// Holds only: it stayed within the limits.
  final bool pass;
  final bool k6Bound;
  final double recoveryS;

  const Phase({
    required this.name,
    this.workers = 0,
    required this.targetRps,
    required this.achievedRps,
    required this.errorRate,
    required this.p99Ms,
    required this.startS,
    required this.endS,
    required this.pass,
    this.k6Bound = false,
    this.recoveryS = 0,
  });

  factory Phase.fromJson(Map<String, dynamic> j) => Phase(
    name: j['phase'] as String? ?? '',
    workers: _num(j['workers'])?.round() ?? 0,
    targetRps: _num(j['target_rps']) ?? 0,
    achievedRps: _num(j['achieved_rps']) ?? 0,
    errorRate: _num(j['error_rate']) ?? 0,
    p99Ms: _num(j['p99_ms']) ?? 0,
    startS: _num(j['start_s']) ?? 0,
    endS: _num(j['end_s']) ?? 0,
    pass: j['pass'] == true,
    k6Bound: j['k6_bound'] == true,
    recoveryS: _num(j['recovery_s']) ?? 0,
  );

  bool get isHold => name == 'sustained' || name == 'fallback';

  /// A closed-loop peak try: "probe" (v4), "probe-64" and "probe-256" (v5).
  bool get isProbe => name == 'probe' || name.startsWith('probe-');
}

class ScenarioResult {
  final int reps;
  final Map<String, Stat> stats;
  final double spread;
  final bool unstable;
  final bool loadgenBound;

  /// Times the app had to be restarted because it did not recover from an
  /// overloaded step (all repetitions together).
  final int restarts;
  final List<LoadStep> steps;
  final TimeSeries timeseries;
  final String? fromRun;

  /// Quick runs only: the probe, holds, burst and recovery.
  final QuickResult? quick;

  /// Quick runs only: every phase in time order, with its start and end.
  final List<Phase> phases;

  const ScenarioResult({
    required this.reps,
    required this.stats,
    required this.spread,
    required this.unstable,
    required this.loadgenBound,
    this.restarts = 0,
    required this.steps,
    required this.timeseries,
    required this.fromRun,
    this.quick,
    this.phases = const [],
  });

  static const statKeys = [
    'sustainable_rps',
    'peak_rps',
    'avg_rps',
    'p50_ms',
    'p90_ms',
    'p99_ms',
    'p999_ms',
    'error_rate',
    'app_cpu',
    'app_mem_mb',
    'db_cpu',
    'db_mem_mb',
    'bytes_in',
    'bytes_out',
  ];

  factory ScenarioResult.fromJson(Map<String, dynamic> j) {
    final stats = <String, Stat>{};
    for (final k in statKeys) {
      final s = Stat.fromJson(j[k]);
      if (s != null) stats[k] = s;
    }
    return ScenarioResult(
      reps: (j['reps'] as num?)?.toInt() ?? 0,
      stats: stats,
      spread: _num(j['spread']) ?? 0,
      unstable: j['unstable'] == true,
      loadgenBound: j['loadgen_bound'] == true,
      restarts: (j['restarts'] as num?)?.toInt() ?? 0,
      steps: [
        ...?(j['steps'] as List?)?.whereType<Map<String, dynamic>>().map(
          LoadStep.fromJson,
        ),
      ],
      timeseries: TimeSeries.fromJson(j['timeseries']),
      fromRun: j['from_run'] as String?,
      quick: QuickResult.fromJson(j['quick']),
      phases: [
        ...?(j['phases'] as List?)?.whereType<Map<String, dynamic>>().map(
          Phase.fromJson,
        ),
      ],
    );
  }
}

/// How a backend is run and talks to its database (backend.yaml
/// `implementation`). Four short free-text facts; any may be missing.
class Implementation {
  final String? server;
  final String? concurrency;
  final String? dbAccess;
  final String? pool;

  const Implementation({
    this.server,
    this.concurrency,
    this.dbAccess,
    this.pool,
  });

  static Implementation? fromJson(Object? json) {
    if (json is! Map) return null;
    String? s(String k) {
      final v = json[k];
      return v is String && v.trim().isNotEmpty ? v.trim() : null;
    }

    final impl = Implementation(
      server: s('server'),
      concurrency: s('concurrency'),
      dbAccess: s('db_access'),
      pool: s('pool'),
    );
    return impl.isEmpty ? null : impl;
  }

  bool get isEmpty =>
      server == null && concurrency == null && dbAccess == null && pool == null;
}

const kRepoUrl = 'https://github.com/abdelaziz-mahdy/backend-benchmark';

/// One score across the four tests (report.py `overall`): each result as a
/// share of the best in that test, then 100 x their geometric mean.
class OverallScore {
  /// Null when a test is missing ([missing] names it).
  final double? score;

  /// A result in at least one test hit the testing tool's limit.
  final bool capped;
  final List<String> missing;

  const OverallScore({
    required this.score,
    this.capped = false,
    this.missing = const [],
  });

  static OverallScore? fromJson(Object? json) {
    if (json is! Map) return null;
    final s = json['score'];
    return OverallScore(
      score: s is num ? s.toDouble() : null,
      capped: json['capped'] == true,
      missing: [...?(json['missing'] as List?)?.whereType<String>()],
    );
  }
}

/// What a backend is: a web server (routing and middleware, you pick the
/// database layer) or a framework (ships its own ORM and migrations). From
/// `kind` in backend.yaml; the rule is in Contribution.md.
enum BackendKind {
  webServer('web_server', 'Web servers'),
  framework('framework', 'Frameworks');

  final String id;
  final String plural;

  const BackendKind(this.id, this.plural);

  static BackendKind? parse(String? s) =>
      values.where((k) => k.id == s).firstOrNull;
}

/// Where a backend keeps its notes: PostgreSQL, or a store inside the
/// app itself (FOAM3's embedded variants). A field of its own, so the
/// database is a label beside the name and could later be a filter.
enum Database {
  postgres('Postgres'),
  embedded('Embedded');

  final String label;

  const Database(this.label);

  /// From the results' `db` ("postgres", "none"); null when unknown.
  static Database? parse(String? db) => switch (db) {
    'postgres' => postgres,
    'none' => embedded,
    _ => null,
  };
}

class BackendResult {
  final String key;

  /// The project's own name ("FOAM3", "axum"), without variant or
  /// database; see [name] for the one to show as plain text.
  final String baseName;

  /// The variant's own label, shown beside the name ("gzip",
  /// "relic native"); null for most backends.
  final String? label;

  /// What sets it apart from others of the same name, in order: its
  /// database (when it is not Postgres, or when a same-named backend in
  /// the run uses another one), then [label]. Set by [RunSummary].
  final List<String> tags;
  final String language;
  final String? framework;
  final String? version;
  final String? runtime;
  final String? variant;
  final String? db;
  final bool pgbouncer;
  final String? notes;
  final String status;

  /// `backends/<lang>/<fw>` folder, when the backend still exists.
  final String? path;
  final String apiStyle;

  /// Null in results made before backend.yaml had `kind`, for backends
  /// that no longer exist.
  final BackendKind? kind;
  final Implementation? implementation;

  /// What the framework does for this app, by feature key
  /// ([kFeatureOrder]); empty when the run and manifest predate it.
  final Map<String, Feature> features;

  /// "run" when recorded with the run, "manifest" when report.py filled it
  /// from the current source because the run predates the field.
  final String? implementationFrom;
  final Map<String, ScenarioResult> scenarios;

  /// Its score across the four tests; null in runs made before it existed.
  final OverallScore? overall;

  /// The name this backend had in the run's own files, when the dashboard
  /// shows today's name instead (v1 results used slug-like names).
  final String? formerName;

  const BackendResult({
    required this.key,
    required String name,
    this.label,
    this.tags = const [],
    required this.language,
    required this.framework,
    required this.version,
    required this.runtime,
    required this.variant,
    required this.db,
    required this.pgbouncer,
    required this.notes,
    required this.status,
    required this.path,
    required this.apiStyle,
    required this.implementation,
    required this.implementationFrom,
    required this.scenarios,
    this.kind,
    this.overall,
    this.formerName,
    this.features = const {},
  }) : baseName = name;

  /// The name as plain text, with its [tags]: "FOAM3 · Embedded · gzip".
  /// Places with room show [baseName] and the tags as labels instead.
  String get name => tags.isEmpty ? baseName : [baseName, ...tags].join(' · ');

  /// Its database, when the results say.
  Database? get database => Database.parse(db);

  /// The same backend shown under [newName]; numbers are untouched.
  BackendResult renamed(String newName) =>
      newName == baseName ? this : _copy(name: newName, formerName: baseName);

  /// The same backend with [next] as its tags.
  BackendResult withTags(List<String> next) =>
      _sameList(next, tags) ? this : _copy(tags: next);

  static bool _sameList(List<String> a, List<String> b) =>
      a.length == b.length &&
      [for (var i = 0; i < a.length; i++) a[i] == b[i]].every((x) => x);

  BackendResult _copy({String? name, String? formerName, List<String>? tags}) =>
      BackendResult(
        key: key,
        name: name ?? baseName,
        label: label,
        tags: tags ?? this.tags,
        language: language,
        framework: framework,
        version: version,
        runtime: runtime,
        variant: variant,
        db: db,
        pgbouncer: pgbouncer,
        notes: notes,
        status: status,
        path: path,
        apiStyle: apiStyle,
        kind: kind,
        implementation: implementation,
        implementationFrom: implementationFrom,
        scenarios: scenarios,
        overall: overall,
        formerName: formerName ?? this.formerName,
        features: features,
      );

  /// [withFeatures] is false for old-method runs: the feature list comes
  /// from today's manifests and says nothing about the apps tested then.
  factory BackendResult.fromJson(
    Map<String, dynamic> j, {
    bool withFeatures = true,
  }) {
    final scenarios = <String, ScenarioResult>{};
    final raw = j['scenarios'];
    if (raw is Map) {
      raw.forEach((k, v) {
        if (v is Map<String, dynamic>) {
          scenarios[k as String] = ScenarioResult.fromJson(v);
        }
      });
    }
    return BackendResult(
      key: j['key'] as String,
      name: j['name'] as String? ?? j['key'] as String,
      label: j['label'] as String?,
      language: j['language'] as String? ?? 'other',
      framework: j['framework'] as String?,
      version: j['version'] as String?,
      runtime: j['runtime'] as String?,
      variant: j['variant'] as String?,
      db: j['db'] as String?,
      pgbouncer: j['pgbouncer'] == true,
      notes: j['notes'] as String?,
      status: j['status'] as String? ?? 'unknown',
      path: j['path'] as String?,
      apiStyle: j['api_style'] as String? ?? 'rest',
      kind: BackendKind.parse(j['kind'] as String?),
      implementation: Implementation.fromJson(j['implementation']),
      implementationFrom: j['implementation_from'] as String?,
      scenarios: scenarios,
      overall: OverallScore.fromJson(j['overall']),
      features: withFeatures ? Feature.mapFromJson(j['features']) : const {},
    );
  }

  /// Features beyond routing and JSON that run on every measured request
  /// of every test (an ORM, validation, sessions...), in [kFeatureOrder]:
  /// what makes its requests do more than a plain web server's. Shown as
  /// chips.
  List<String> get requestExtras => requestExtrasIn(null);

  /// [requestExtras] for [test], adding those that run only there (the
  /// real-app test's login check).
  List<String> requestExtrasIn(String? test) => [
    for (final k in kRequestPathExtras)
      if (features[k]?.runsIn(test) ?? false) k,
  ];

  /// Source folder on GitHub (main branch), when the backend still exists.
  String? get sourceUrl =>
      path == null ? null : '$kRepoUrl/tree/main/backends/$path';

  /// Same folder at the commit the run was made from.
  String? sourceUrlAt(String? sha) =>
      path == null || sha == null ? null : '$kRepoUrl/tree/$sha/backends/$path';

  /// How the test calls it, in plain words.
  String get apiLabel => switch (apiStyle) {
    'serverpod_rpc' => "serverpod's own calls (RPC)",
    'foam_rpc' => "foam3's own calls (RPC)",
    'rest' => 'Plain web requests (JSON)',
    _ => apiStyle,
  };

  /// Where it keeps its data, in plain words.
  String get storageLabel => switch (db) {
    'none' => 'Its own storage, no database',
    'postgres' =>
      pgbouncer
          ? 'PostgreSQL, through a connection sharer (PgBouncer)'
          : 'PostgreSQL',
    null => 'Not recorded',
    _ => db!,
  };

  /// "serverpod 4.0.3 on dart 3.13": the one way versions are written.
  String? get versionLine {
    if (version == null && runtime == null) return null;
    return [
      if (version != null) '${framework ?? name} $version',
      if (runtime != null) version == null ? runtime! : 'on $runtime',
    ].join(' ');
  }

  /// How it is built, with one set of labels for the profile card and
  /// Compare. Values may be null when not recorded.
  List<(String, String?)> get builtFacts => [
    ('Web server', _plain(implementation?.server)),
    ('How it handles many requests', _plain(implementation?.concurrency)),
    ('Database access', _plain(implementation?.dbAccess)),
    // A framework with no database has no connections, whatever its
    // manifest says for a sibling variant.
    (
      'Database connections',
      db == 'none'
          ? 'None (no database)'
          : _plain(implementation?.pool, allBrackets: true),
    ),
    ('How it is called', apiLabel),
    ('Storage', storageLabel),
    ('Versions', versionLine),
  ];

  /// Drops setting names a reader cannot use: brackets holding a setting
  /// ("(database.maxConnectionCount)", "(NODE_ENV=production)",
  /// "(CONN_MAX_AGE 60)"), or with [allBrackets] every bracket, since the
  /// connection counts carry library names there ("20 (HikariCP …)").
  static String? _plain(String? v, {bool allBrackets = false}) {
    if (v == null) return null;
    final setting = RegExp(
      r'[=.]|\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|\b[A-Z][a-z]+[A-Z]\w*\b',
    );
    return v
        .replaceAllMapped(RegExp(r'\s*\(([^()]*)\)'), (m) {
          final inside = m[1]!;
          return allBrackets || setting.hasMatch(inside) ? '' : m[0]!;
        })
        .replaceAllMapped(RegExp(r'\s+([,;])'), (m) => m[1]!)
        .trim();
  }

  /// Text used by the finder: name, language, framework, runtime, key.
  bool matches(String query) {
    final q = query.trim().toLowerCase();
    if (q.isEmpty) return true;
    final hay = [
      name,
      language,
      ?framework,
      ?runtime,
      key,
      ?variant,
    ].join(' ').toLowerCase();
    return q.split(RegExp(r'\s+')).every(hay.contains);
  }
}

class RunSummary {
  final String id;
  final RunKind kind;
  final String? date;
  final Machine machine;
  final String methodology;
  final bool dirty;
  final String? gitSha;
  final String? contributor;
  final Map<String, dynamic> params;
  final Map<String, dynamic> docker;
  final List<BackendResult> backends;

  const RunSummary({
    required this.id,
    required this.kind,
    required this.date,
    required this.machine,
    required this.methodology,
    required this.dirty,
    required this.gitSha,
    required this.contributor,
    required this.params,
    required this.docker,
    required this.backends,
  });

  factory RunSummary.fromJson(Map<String, dynamic> j) {
    final methodology = j['methodology'] as String? ?? 'v2';
    return RunSummary(
      id: j['id'] as String,
      kind: _kind(j['kind'] as String?),
      date: j['date'] as String?,
      machine: Machine.fromJson(j['machine'] as Map<String, dynamic>?),
      methodology: methodology,
      dirty: j['dirty'] == true,
      gitSha: j['git_sha'] as String?,
      contributor: j['contributor'] as String?,
      params: (j['params'] as Map<String, dynamic>?) ?? const {},
      docker: (j['docker'] as Map<String, dynamic>?) ?? const {},
      backends: tagged([
        ...?(j['backends'] as List?)?.whereType<Map<String, dynamic>>().map(
          (b) => BackendResult.fromJson(b, withFeatures: methodology != 'v1'),
        ),
      ]),
    );
  }

  List<String> get scenarios {
    final all = {for (final b in backends) ...b.scenarios.keys};
    const order = kTestOrder;
    return [
      ...order.where(all.contains),
      ...all.where((s) => !order.contains(s)).toList()..sort(),
    ];
  }

  /// This run with its backends replaced (e.g. renamed for display).
  /// [backends] with their tags set: the database when it is not
  /// Postgres or when another of the same name uses a different one (FOAM3
  /// on Postgres beside FOAM3 embedded), then the variant label.
  static List<BackendResult> tagged(List<BackendResult> backends) => [
    for (final b in backends)
      b.withTags([
        if (b.database case final db?)
          if (db != Database.postgres ||
              backends.any(
                (o) =>
                    o.key != b.key &&
                    o.baseName == b.baseName &&
                    o.database != db,
              ))
            db.label,
        ?b.label,
      ]),
  ];

  RunSummary withBackends(List<BackendResult> next) => RunSummary(
    id: id,
    kind: kind,
    date: date,
    machine: machine,
    methodology: methodology,
    dirty: dirty,
    gitSha: gitSha,
    contributor: contributor,
    params: params,
    docker: docker,
    backends: tagged(next),
  );

  BackendResult? backend(String key) {
    for (final b in backends) {
      if (b.key == key) return b;
    }
    return null;
  }

  bool get isLegacy => methodology == 'v1';

  /// Quick mode (v4-quick and later): one probe, holds and a burst per
  /// test, one try.
  bool get isQuick => methodology.endsWith('-quick');

  /// Quick mode v5 and later: two peak tries, a search for the limit and a
  /// confirm, instead of fixed holds at 80%, 65% and 50%.
  bool get searchesLimit {
    if (!isQuick) return false;
    final v = int.tryParse(
      RegExp(r'^v(\d+)').firstMatch(methodology)?.group(1) ?? '',
    );
    return v != null && v >= 5;
  }

  /// Cores pinned to each app, from the "0-1" cpuset; "2" when unknown.
  String get appCores {
    final cpusets = params['cpusets'] as Map? ?? const {};
    final cpuset = cpusets['app'];
    if (cpuset is! String) return '2';
    final m = RegExp(r'^(\d+)-(\d+)$').firstMatch(cpuset);
    if (m == null) return cpuset;
    return '${int.parse(m[2]!) - int.parse(m[1]!) + 1}';
  }

  /// Repetitions per scenario.
  Object get reps => params['reps'] ?? 3;
}
