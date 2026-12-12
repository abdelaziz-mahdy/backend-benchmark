import 'dart:convert';

import 'package:benchmark_app/app_router.dart';
import 'package:benchmark_app/main.dart';
import 'package:benchmark_app/models/plain.dart';
import 'package:benchmark_app/models/results.dart';
import 'package:benchmark_app/screens/views/ranking.dart';
import 'package:benchmark_app/services/results_service.dart';
import 'package:benchmark_app/state/dashboard_state.dart';
import 'package:benchmark_app/widgets/calm.dart'
    show InfoTip, LangBadge, LanguageLogo;
import 'package:flutter/services.dart' show ByteData;
import 'package:flutter_test/flutter_test.dart' hide closeTo;
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import 'support.dart';

Map<String, dynamic> stat(num v) => {'median': v, 'min': v, 'max': v};

Map<String, dynamic> scenarioJson({
  num? sustainable,
  num? p99,
  num? dbCpu,
  num cpu = 150,
  num mem = 100,
  bool loadgenBound = false,
  List<Map<String, dynamic>> steps = const [],
}) => {
  'reps': 3,
  'sustainable_rps': ?(sustainable == null ? null : stat(sustainable)),
  'peak_rps': stat((sustainable ?? 0) * 1.2),
  'p99_ms': ?(p99 == null ? null : stat(p99)),
  'app_cpu': stat(cpu),
  'app_mem_mb': stat(mem),
  'db_cpu': ?(dbCpu == null ? null : stat(dbCpu)),
  'loadgen_bound': loadgenBound,
  'steps': steps,
  'timeseries': {},
};

/// One recorded load step.
Map<String, dynamic> step(
  num target, {
  num? served,
  num p99 = 10,
  bool pass = true,
  bool k6 = false,
  bool refine = false,
}) => {
  'target_rps': target,
  'achieved_rps': served ?? target,
  'error_rate': 0,
  'p50_ms': p99 / 4,
  'p90_ms': p99 / 2,
  'p99_ms': p99,
  'p999_ms': p99 * 1.5,
  'app_cpu': 50,
  'app_mem_mb': 100,
  'pass': pass,
  'k6_bound': k6,
  'refine': refine,
};

/// A backend with recorded steps in one scenario.
Map<String, dynamic> steppedBackend(
  String key,
  num sustainable,
  List<Map<String, dynamic>> steps, {
  String scenario = 'db_mixed',
  bool loadgenBound = false,
}) => {
  'key': key,
  'name': key,
  'language': 'go',
  'status': 'ok',
  'scenarios': {
    scenario: scenarioJson(
      sustainable: sustainable,
      p99: 20,
      loadgenBound: loadgenBound,
      steps: steps,
    ),
  },
};

/// A backend with one scenario (the old shape most tests use).
Map<String, dynamic> backend(
  String key, {
  String language = 'go',
  num? sustainable,
  num? p99,
  num? dbCpu,
  String scenario = 'no_db',
  String? path,
  Map<String, String>? implementation,
  String? implementationFrom,
  String? notes,
}) => {
  'key': key,
  'name': key,
  'language': language,
  'status': 'ok',
  'path': ?path,
  'notes': ?notes,
  'implementation': ?implementation,
  'implementation_from': ?implementationFrom,
  'scenarios': {
    scenario: scenarioJson(sustainable: sustainable, p99: p99, dbCpu: dbCpu),
  },
};

/// A backend measured in all four scenarios.
Map<String, dynamic> fullBackend(
  String key, {
  required String language,
  required Map<String, num> sustainable,
  num p99 = 20,
  Set<String> loadgenBound = const {},
  String? path,
  Map<String, String>? implementation,
  String? notes,
}) => {
  'key': key,
  'name': key,
  'language': language,
  'status': 'ok',
  'path': ?path,
  'notes': ?notes,
  'implementation': ?implementation,
  'scenarios': {
    for (final e in sustainable.entries)
      e.key: scenarioJson(
        sustainable: e.value,
        p99: p99,
        loadgenBound: loadgenBound.contains(e.key),
      ),
  },
};

const kScenarios = ['no_db', 'db_read', 'db_write', 'db_mixed'];

Map<String, dynamic> indexEntry(
  String id, {
  String kind = 'run',
  String date = '2026-10-04',
  String machine = 'm2pro-10c-32g',
  String methodology = 'v2',
  Map<String, dynamic> headline = const {},
}) => {
  'id': id,
  'kind': kind,
  'date': date,
  'machine': {
    'slug': machine,
    'cpu': 'CPU $machine',
    'cores': 10,
    'ram_gb': 32,
  },
  'methodology': methodology,
  'backends': headline.keys.toList(),
  'scenarios': ['no_db'],
  'headline': headline,
  'file': 'runs/$id.json',
};

Map<String, String> files(
  List<Map<String, dynamic>> index,
  Map<String, List<Map<String, dynamic>>> runs,
) => {
  'assets/results/index.json': jsonEncode({'runs': index}),
  for (final e in runs.entries)
    'assets/results/runs/${e.key}.json': jsonEncode({
      'id': e.key,
      'kind': 'run',
      'date': '2026-10-04',
      'machine': {
        'slug': 'm2pro-10c-32g',
        'cpu': 'Apple M2 Pro',
        'cores': 10,
        'ram_gb': 32,
      },
      'methodology': 'v2',
      'git_sha': 'abc1234',
      'params': {
        'reps': 3,
        'steps': [250, 500, 1000],
        'cpusets': {'app': '0-1'},
      },
      'backends': e.value,
    }),
};

const goImpl = {
  'server': 'net/http with gorilla/mux',
  'concurrency': 'goroutine per request',
  'db_access': 'database/sql with lib/pq',
  'pool': '20 (SetMaxOpenConns)',
};

/// A realistic small run: one fast, one middling and one slow framework,
/// all measured in four scenarios, plus one measured in a single scenario.
MapBundle realisticBundle() => MapBundle(
  files(
    [indexEntry('r1')],
    {
      'r1': [
        fullBackend(
          'rust-actix',
          language: 'rust',
          sustainable: {
            'no_db': 48000,
            'db_read': 32000,
            'db_write': 16000,
            'db_mixed': 32000,
          },
          loadgenBound: {'no_db'},
          path: 'rust/actix-web',
        ),
        fullBackend(
          'go-mux',
          language: 'go',
          sustainable: {
            'no_db': 48000,
            'db_read': 24000,
            'db_write': 16000,
            'db_mixed': 16000,
          },
          loadgenBound: {'no_db'},
          path: 'go/mux',
          implementation: goImpl,
        ),
        fullBackend(
          'foam3',
          language: 'java',
          sustainable: {
            'no_db': 8000,
            'db_read': 8000,
            'db_write': 8000,
            'db_mixed': 8000,
          },
          notes: 'Uses its own box RPC.',
        ),
        fullBackend(
          'django-sync',
          language: 'python',
          sustainable: {
            'no_db': 12000,
            'db_read': 4000,
            'db_write': 4000,
            'db_mixed': 4000,
          },
        ),
        backend('db-only', sustainable: 500, scenario: 'db_mixed'),
      ],
    },
  ),
);

/// Pumps the app with [bundle] at [size] and waits for the data to load.
Future<DashboardState> pumpApp(
  WidgetTester t,
  MapBundle bundle, {
  Size size = const Size(1400, 1200),
}) async {
  t.view.physicalSize = size;
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.runAsync(() async {
    await t.pumpWidget(BenchmarkApp(service: ResultsService(bundle)));
    for (var i = 0; i < 10; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 20));
      await t.pump();
    }
  });
  return Provider.of<DashboardState>(
    t.element(find.byType(Scaffold).first),
    listen: false,
  );
}

Future<void> settle(WidgetTester t) async {
  await t.pump();
  await t.pump(const Duration(milliseconds: 400));
  // An opened row scrolls into view after its first frame, and a scroll
  // animation ignores taps until the frame after it ends.
  await t.pump(const Duration(milliseconds: 400));
  await t.pump();
}

/// Two runs of the realistic data; the second lacks foam3.
MapBundle twoRunBundle() {
  final first =
      jsonDecode(realisticBundle().files['assets/results/runs/r1.json']!)
          as Map<String, dynamic>;
  final second = Map<String, dynamic>.of(first)
    ..['id'] = 'r0'
    ..['date'] = '2026-09-01'
    ..['backends'] = (first['backends'] as List)
        .where((b) => (b as Map)['key'] != 'foam3')
        .toList();
  return MapBundle({
    'assets/results/index.json': jsonEncode({
      'runs': [indexEntry('r1'), indexEntry('r0', date: '2026-09-01')],
    }),
    'assets/results/runs/r1.json': jsonEncode(first),
    'assets/results/runs/r0.json': jsonEncode(second),
  });
}

BackendResult fakeBackend(String key) => BackendResult.fromJson({
  'key': key,
  'name': key,
  'language': 'go',
  'status': 'ok',
  'scenarios': {'db_mixed': scenarioJson(sustainable: 1)},
});

Result res(
  String key,
  double v, {
  double? low,
  double? high,
  bool capped = false,
}) => Result(
  backend: fakeBackend(key),
  value: v,
  low: low ?? v,
  high: high ?? v,
  capped: capped,
);

void main() {
  group('plain-language helpers', () {
    test('whole numbers use thousands separators', () {
      expect(whole(40000), '40,000');
      expect(whole(450), '450');
      expect(whole(1234567.4), '1,234,567');
    });

    test('about the same only when each middle is in the other range', () {
      final all = [
        res('a', 5000, low: 4000, high: 6000),
        res('b', 4800, low: 4600, high: 5100),
        res('c', 3000, low: 2900, high: 3100),
      ];
      expect(closeTo(all, all[0]).map((r) => r.key), ['b']);
      expect(closeTo(all, all[2]), isEmpty);
      expect(closeSentence(all, all[0]), contains('b'));
      // One wide range is not enough: serverpod (1,900 to 5,750) is not
      // "about the same" as fastapi at 2,900 with tight tries.
      final wide = res('serverpod', 4250, low: 1900, high: 5750);
      final tight = res('fastapi', 2900, low: 2800, high: 3000);
      expect(wide.overlaps(tight), isFalse);
      expect(answerFor([wide, tight]), startsWith('Serverpod is the fastest'));
    });

    test('bands group by round numbers, highest first', () {
      final bands = bandsFor([
        res('fast', 32000),
        res('mid', 16000),
        res('slow', 8000),
        res('slower', 500),
      ]);
      expect(bands.map((b) => b.label), [
        '30,000 or more',
        '10,000 to 20,000',
        'Under 10,000',
      ]);
      expect(bands.last.members.map((r) => r.key), ['slow', 'slower']);
    });

    test('a capped band says the tool was the limit', () {
      final band = bandsFor([
        res('a', 48000, capped: true),
        res('b', 48000, capped: true),
      ]).single;
      expect(band.cappedNote, contains("our testing tool's limit"));
      expect(band.cappedNote, contains("can't tell which is fastest"));
    });

    test('the answer names the leader in words, without numbers', () {
      final answer = answerFor([res('zeta', 9000), res('alpha', 3000)]);
      expect(
        answer,
        'Zeta is the fastest. Next is alpha, about a third as fast.',
      );
      expect(answer, isNot(contains('9,000')));
      expect(answerFor([]), contains('No framework'));
    });

    test('how it is built drops setting names a reader cannot use', () {
      final b = BackendResult.fromJson({
        'key': 'x',
        'name': 'x',
        'language': 'go',
        'status': 'ok',
        'implementation': {
          'server': 'Express 5 on Bun (NODE_ENV=production)',
          'concurrency': 'uvicorn, one worker per core (2)',
          'pool':
              'one persistent connection per thread (CONN_MAX_AGE 60); '
              'PgBouncer transaction mode, 50 server connections',
        },
        'scenarios': {'db_mixed': scenarioJson(sustainable: 1)},
      });
      final facts = {for (final (k, v) in b.builtFacts) k: v};
      expect(facts['Web server'], 'Express 5 on Bun');
      expect(facts['How it handles many requests'], contains('(2)'));
      expect(
        facts['Database connections'],
        'one persistent connection per thread; PgBouncer transaction mode, '
        '50 server connections',
      );
    });

    test('Compare names the size and kind of a tie at the top', () {
      final verdict = compareVerdict({
        'db_mixed': [res('a', 900), res('b', 300), res('c', 100)],
        'no_db': [
          res('a', 48000, capped: true),
          res('b', 48000, capped: true),
          res('c', 47000, capped: true),
        ],
      });
      expect(
        verdict,
        contains("In one test, the top three tie at our testing tool's limit."),
      );
      expect(
        placeSentence([res('a', 9), res('b', 5), res('c', 1)], res('b', 5)),
        'One of the other 2 was faster.',
      );
    });

    test('a leader at the tool limit carries the caveat; ties are counted', () {
      expect(
        answerFor([res('a', 40000, capped: true), res('b', 30000)]),
        'A is the fastest. Next is b, about three-quarters as fast. '
        "A hit our testing tool's limit, so it may be faster.",
      );
      expect(
        placeSentence([
          res('a', 9),
          res('b', 5),
          res('c', 5),
          res('d', 1),
        ], res('b', 5)),
        'One of the other 3 was faster, and one was about the same.',
      );
    });

    test('one tie rule for the answer, a bar box and Compare', () {
      final rust = res('rust', 32000, low: 24000, high: 32000, capped: true);
      final bun = res('bun', 24000, low: 24000, high: 32000);
      final node = res('node', 24000, low: 16000, high: 24000);
      final all = [rust, bun, node];
      // The answer tells rust apart, so bun's box does not call them the
      // same; bun and node, on the same side, still are.
      expect(closeTo(all, bun).map((r) => r.key), ['node']);
      // Compare with only rust and bun picked follows the whole test.
      expect(
        compareTestSentence([rust, bun], all: all),
        startsWith('Rust is the fastest.'),
      );
    });

    test('a close call is never counted as faster', () {
      final all = [
        res('top', 40000),
        res('foam', 16000, low: 7750, high: 16000),
        res('spring', 15500, low: 15500, high: 22000),
      ];
      expect(
        placeSentence(all, all[2]),
        'One of the other 2 was faster, and one was about the same.',
      );
    });

    test('about-the-same followers share one speed word', () {
      expect(
        answerFor([
          res('rust', 29000),
          res('spring', 18000, low: 15500, high: 18000),
          res('asp', 17000, low: 17000, high: 19000),
        ]),
        'Rust is the fastest. Next are spring and asp, about two-thirds as fast.',
      );
    });

    test('the same speed word is said once; two tests are "both"', () {
      expect(
        compareTestSentence([
          res('a', 46000),
          res('b', 25000),
          res('c', 21000),
        ]),
        'A is the fastest. Next are b and c, about half as fast.',
      );
      expect(
        compareVerdict({
          'db_test': [res('a', 900), res('b', 300)],
          'no_db_test': [res('a', 900), res('b', 300)],
        }),
        startsWith('A was fastest in both tests.'),
      );
    });

    test("a bar's box never names one the sentence grouped elsewhere", () {
      final all = [
        res('bun', 24000),
        res('asp', 16000, low: 12000, high: 16000),
        res('go', 16000, low: 16000, high: 16000),
        res('node', 12000, low: 12000, high: 16000),
      ];
      // The sentence puts asp and go together and node after them, so
      // asp's box does not call node about the same.
      expect(closeTo(all, all[1]).map((r) => r.key), ['go']);
      expect(closeTo(all, all[3]), isEmpty);
      // Compare with a few picks keeps the same groups.
      expect(
        compareTestSentence([all[0], all[1], all[3]], all: all),
        contains('Then node'),
      );
    });

    test('a chain of close calls never stretches one speed word', () {
      final blocks = followerBlocks([
        res('bun', 24000),
        res('go', 16000, low: 16000, high: 16000),
        res('asp', 16000, low: 12000, high: 16000),
        res('node', 12000, low: 12000, high: 16000),
      ]);
      // node is about the same as asp but not go, so it starts its own.
      expect(blocks.map((b) => b.map((r) => r.key).toList()), [
        ['asp', 'go'],
        ['node'],
      ]);
    });

    test('every capped framework in a tie gets the limit caveat', () {
      final answer = answerFor([
        res('bun', 24000, low: 24000, high: 32000),
        res('rust', 32000, low: 24000, high: 32000, capped: true),
        res('go', 8000),
      ]);
      expect(answer, contains("Rust hit our testing tool's limit"));
    });

    test('frameworks with the same number are named together', () {
      expect(
        answerFor([res('a', 40000), res('b', 30000), res('c', 30000)]),
        'A is the fastest. Next are b and c, about three-quarters as fast.',
      );
    });

    test('equal numbers join the top together or not at all', () {
      // express (bun) overlaps the leader, express (node) has the same
      // number but does not: neither is called "about the same".
      final top = topGroup([
        res('rust', 32000, low: 24000, high: 32000, capped: true),
        res('bun', 24000, low: 24000, high: 32000),
        res('node', 24000, low: 16000, high: 24000),
      ]);
      expect(top.map((r) => r.key), ['rust']);
    });

    test('everyone at the tool limit ties, and a fifth is a fifth', () {
      final answer = answerFor([
        res('a', 48000, capped: true),
        res('b', 48000, capped: true),
        res('c', 46000, capped: true),
        res('d', 20000),
      ]);
      expect(answer, startsWith("A, b and c tie for fastest at our testing"));
      expect(answer, contains('Next is d,'));
      expect(asFast(0.19), 'about a fifth as fast');
      expect(asFast(0.25), 'about a quarter as fast');
    });

    test('runs that overlap at the top are about the same, as in Compare', () {
      final answer = answerFor([
        res('zeta', 9000, low: 8000, high: 9500),
        res('alpha', 8800, low: 8600, high: 9100),
        res('beta', 3000),
      ]);
      expect(
        answer,
        'Zeta and alpha are about the same, the fastest. '
        'Next is beta, about a third as fast.',
      );
      final compare = compareTestSentence([res('a', 900), res('b', 450)]);
      expect(compare, 'A is the fastest. Next is b, about half as fast.');
      expect(compare, isNot(contains('900')));
    });
  });

  group('home page', () {
    double rowTop(WidgetTester t, String key) =>
        t.getRect(find.byKey(ValueKey('rank-$key'))).top;

    List<String> shownOrder(WidgetTester t) {
      final rows = find.byWidgetPredicate(
        (w) =>
            w.key is ValueKey<String> &&
            (w.key! as ValueKey<String>).value.startsWith('rank-'),
      );
      final keys = [
        for (final e in rows.evaluate())
          (e.widget.key! as ValueKey<String>).value.substring('rank-'.length),
      ];
      return keys..sort((a, b) => rowTop(t, a).compareTo(rowTop(t, b)));
    }

    testWidgets('opens on who is fastest, ranked by the sustained rate', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      expect(state.view, HomeView.short);
      expect(
        find.text('How much traffic can each backend handle?'),
        findsOneWidget,
      );
      // One row per framework in the first test, best first.
      expect(state.scenario, 'db_mixed');
      expect(shownOrder(t), [
        'rust-actix',
        'go-mux',
        'foam3',
        'django-sync',
        'db-only',
      ]);
      expect(find.textContaining('32,000'), findsWidgets);
      // What a test does sits behind its (i), not on the page.
      expect(find.textContaining('8 in 10 requests'), findsNothing);
      expect(find.byType(InfoTip), findsWidgets);
      // No internal test names anywhere on the page.
      expect(find.textContaining('db_mixed'), findsNothing);
      expect(find.textContaining('DB mixed'), findsNothing);
    });

    testWidgets('the kind of work re-ranks, and each row stays reachable', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      await t.tap(find.text('No database').first);
      await settle(t);
      expect(state.scenario, 'no_db');
      expect(shownOrder(t).take(2).toSet(), {'rust-actix', 'go-mux'});
      // db-only has no result in this test, so it is named under the list.
      expect(find.byKey(const ValueKey('rank-db-only')), findsNothing);
      expect(find.textContaining('Not measured in this test'), findsOne);
    });

    testWidgets('a column head ranks by its measure; best first always', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      await t.tap(find.text('Peak'));
      await settle(t);
      expect(state.rankBy, Measure.peak);
      final run = state.run!;
      final rows = rankRows(run, 'db_mixed', Measure.peak);
      for (var i = 1; i < rows.length; i++) {
        expect(rows[i].value! <= rows[i - 1].value!, isTrue);
      }
      // A quick-only measure is refused on an older run.
      state.setRankBy(Measure.burst);
      expect(state.rankBy, Measure.peak);
    });

    testWidgets('search finds a framework and keeps its place', (t) async {
      final state = await pumpApp(t, realisticBundle());
      await t.enterText(find.byType(TextField).first, 'python');
      await settle(t);
      expect(state.query, 'python');
      expect(shownOrder(t), ['django-sync']);
      // Its rank is its place among all of them, not 1.
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('rank-django-sync')),
          matching: find.text('4'),
        ),
        findsOneWidget,
      );
      await t.enterText(find.byType(TextField).first, 'zzz');
      await settle(t);
      expect(find.textContaining('No framework here matches'), findsOneWidget);
      await t.tap(find.text('Clear the filters'));
      await settle(t);
      expect(state.query, '');
      expect(shownOrder(t).length, 5);
    });

    testWidgets('the language filter re-ranks within that language', (t) async {
      final state = await pumpApp(t, realisticBundle());
      expect(state.runLanguages.map((x) => x.$1), contains('java'));
      state.setShownLanguage('go');
      await settle(t);
      expect(shownOrder(t), ['go-mux', 'db-only']);
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('rank-go-mux')),
          matching: find.text('1'),
        ),
        findsOneWidget,
      );
    });

    testWidgets('a language the new run lacks is not kept on a run switch', (
      t,
    ) async {
      final state = await pumpApp(t, twoRunBundle());
      state.setShownLanguage('java');
      await settle(t);
      expect(shownOrder(t), ['foam3']);
      await t.runAsync(
        () => state.selectRun(state.index.firstWhere((e) => e.id == 'r0')),
      );
      await settle(t);
      expect(state.shownLanguage, isNull);
      expect(shownOrder(t).length, 4);
      // One it has stays.
      state.setShownLanguage('go');
      await t.runAsync(
        () => state.selectRun(state.index.firstWhere((e) => e.id == 'r1')),
      );
      await settle(t);
      expect(state.shownLanguage, 'go');
    });

    testWidgets('on a phone the filters fold under a labelled button', (
      t,
    ) async {
      final state = await pumpApp(
        t,
        realisticBundle(),
        size: const Size(390, 1600),
      );
      // Find stays in sight; the rest is one tap away.
      expect(find.text('Find'), findsOneWidget);
      expect(find.text('Language'), findsNothing);
      await t.tap(find.text('Filters'));
      await settle(t);
      expect(find.text('Language'), findsOneWidget);
      expect(find.text('Rank by'), findsOneWidget);
      state.setShownLanguage('go');
      await settle(t);
      await t.tap(find.text('Filters (1)'));
      await settle(t);
      // Shut, it says what is on and clears it.
      expect(find.text('Showing: Go'), findsOneWidget);
      await t.tap(find.text('Clear'));
      await settle(t);
      expect(state.shownLanguage, isNull);
      expect(find.text('Filters'), findsOneWidget);
    });

    testWidgets('a row opens the framework page', (t) async {
      final state = await pumpApp(t, realisticBundle());
      await t.tap(find.text('go-mux').first);
      await settle(t);
      expect(state.view, HomeView.one);
      expect(state.selectedKey, 'go-mux');
      // And back to the ranking.
      await t.tap(find.text("Who's fastest"));
      await settle(t);
      expect(state.view, HomeView.short);
    });

    testWidgets('picks for Compare collect in a tray that opens it', (t) async {
      final state = await pumpApp(t, realisticBundle());
      await t.tap(find.byTooltip('Compare go-mux with others'));
      await settle(t);
      expect(find.text('Go-mux picked. Pick one more to compare.'), findsOne);
      await t.tap(find.byTooltip('Compare foam3 with others'));
      await settle(t);
      expect(state.compareKeys, ['go-mux', 'foam3']);
      await t.tap(find.text('Compare (2)'));
      await settle(t);
      expect(state.view, HomeView.compare);
      // Clear offers Undo, which puts both back.
      state.setView(HomeView.short);
      await settle(t);
      await t.tap(find.text('Clear'));
      await settle(t);
      expect(state.compareKeys, isEmpty);
      await t.tap(find.text('Undo'));
      await settle(t);
      expect(state.compareKeys, ['go-mux', 'foam3']);
    });

    testWidgets('the More menu reaches every other page', (t) async {
      final state = await pumpApp(t, realisticBundle());
      Future<void> pick(String label) async {
        await t.tap(find.text('More'));
        await settle(t);
        await t.tap(find.text(label).last);
        await settle(t);
      }

      await pick('All results');
      expect(state.view, HomeView.all);
      await pick('History');
      expect(state.page, DashboardPage.history);
      await pick('Contributions');
      expect(state.page, DashboardPage.contributions);
      await t.tap(find.text('How we test').first);
      await settle(t);
      expect(state.page, DashboardPage.method);
    });

    testWidgets('the overall score ranks every framework, in All results', (
      t,
    ) async {
      final run =
          jsonDecode(realisticBundle().files['assets/results/runs/r1.json']!)
              as Map<String, dynamic>;
      const scores = {
        'rust-actix': {'score': 100.0, 'capped': true},
        'go-mux': {'score': 84.1, 'capped': true},
        'foam3': {'score': 31.0},
        'django-sync': {'score': 18.4},
        'db-only': {
          'score': null,
          'missing': ['no_db', 'db_read', 'db_write'],
        },
      };
      for (final b in run['backends'] as List) {
        (b as Map)['overall'] = scores[b['key']];
      }
      final state = await pumpApp(
        t,
        MapBundle({
          ...realisticBundle().files,
          'assets/results/runs/r1.json': jsonEncode(run),
        }),
      );
      // Not on the ranking: one step away, in All results.
      expect(find.text('Overall score (all four tests)'), findsNothing);
      state.setView(HomeView.all);
      await settle(t);
      final fold = find.text('Overall score (all four tests)');
      await t.ensureVisible(fold);
      await t.tap(fold);
      await settle(t);
      double top(String key) =>
          t.getRect(find.byKey(ValueKey('score-$key'))).top;
      final order = [...scores.keys]..sort((a, b) => top(a).compareTo(top(b)));
      expect(order, [
        'rust-actix',
        'go-mux',
        'foam3',
        'django-sync',
        'db-only',
      ]);
      expect(find.text('100+'), findsOneWidget);
      // A row leads to the framework's page.
      await t.ensureVisible(find.byKey(const ValueKey('score-foam3')));
      await t.tap(find.byKey(const ValueKey('score-foam3')));
      await settle(t);
      expect(state.selectedKey, 'foam3');
      expect(t.takeException(), isNull);
    });

    testWidgets('runs without scores show no overall block', (t) async {
      final state = await pumpApp(t, realisticBundle());
      state.setView(HomeView.all);
      await settle(t);
      expect(find.text('Overall score (all four tests)'), findsNothing);
    });

    testWidgets('the framework page shows its notes and place in each test', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      state.selectFramework('foam3');
      await settle(t);
      expect(find.text('Uses its own box RPC.'), findsWidgets);
      expect(find.text('How it ranks'), findsOneWidget);
      expect(find.text('3rd of 5'), findsOneWidget);
      expect(find.text('3rd of 4'), findsWidgets);
    });

    testWidgets('"Compare with…" picks a second framework and opens Compare', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      state.selectFramework('foam3');
      await settle(t);
      await t.tap(find.text('Compare with…'));
      await settle(t);
      expect(find.text('Compare foam3 with…'), findsOneWidget);
      await t.enterText(find.byType(TextField).last, 'rust');
      await settle(t);
      expect(
        find.descendant(of: find.byType(Dialog), matching: find.text('go-mux')),
        findsNothing,
      );
      await t.tap(
        find.descendant(
          of: find.byType(Dialog),
          matching: find.text('rust-actix'),
        ),
      );
      await settle(t);
      expect(state.view, HomeView.compare);
      expect(state.compareKeys, ['foam3', 'rust-actix']);
    });
  });

  group('quick mode', () {
    Map<String, dynamic> quickScenario(
      num sustained, {
      num burstFailed = 0,
      List<Map<String, dynamic>>? phases,
    }) => {
      ...scenarioJson(sustainable: sustained, p99: 20),
      'reps': 1,
      'quick': {
        'peak_rps': sustained * 1.25,
        'probe_p99_ms': 30,
        'sustained_rps': sustained,
        'sustained_share': 0.8,
        'sustained_p99_ms': 20,
        'burst_rps': sustained * 2.5,
        'burst_achieved_rps': sustained * 1.1,
        'burst_error_rate': burstFailed,
        'burst_p99_ms': 400,
        'recovery_s': 2,
      },
      'phases': ?phases,
    };

    Map<String, dynamic> feature(String status, [String? note]) => {
      'status': status,
      'note': ?note,
    };

    MapBundle quickBundle() {
      final run = {
        'id': 'q1',
        'kind': 'run',
        'date': '2026-12-11',
        'machine': {
          'slug': 'm2pro-10c-32g',
          'cpu': 'Apple M2 Pro',
          'cores': 10,
          'ram_gb': 32,
        },
        'methodology': 'v4-quick',
        'params': {
          'reps': 1,
          'sustain_share': 0.8,
          'sustain_seconds': 60,
          'fallback_shares': [0.65, 0.5],
          'fallback_seconds': 30,
          'burst_factor': 2,
          'cpusets': {'app': '0-1'},
        },
        'backends': [
          {
            'key': 'go-gin',
            'name': 'go gin',
            'language': 'go',
            'kind': 'web_server',
            'status': 'ok',
            'features': {
              'routing': feature('used'),
              'validation': feature('used', 'binding tags'),
              'sessions': feature('built_in'),
            },
            'scenarios': {
              'db_mixed': quickScenario(
                20000,
                phases: [
                  {
                    'phase': 'warmup',
                    'target_rps': 0,
                    'achieved_rps': 900,
                    'start_s': 0,
                    'end_s': 10,
                  },
                  {
                    'phase': 'probe',
                    'achieved_rps': 25000,
                    'p99_ms': 30,
                    'start_s': 10,
                    'end_s': 30,
                  },
                  {
                    'phase': 'sustained',
                    'target_rps': 20000,
                    'achieved_rps': 20000,
                    'p99_ms': 20,
                    'pass': true,
                    'start_s': 30,
                    'end_s': 90,
                  },
                  {
                    'phase': 'burst',
                    'target_rps': 50000,
                    'achieved_rps': 22000,
                    'error_rate': 0.2,
                    'p99_ms': 400,
                    'start_s': 90,
                    'end_s': 100,
                  },
                ],
              ),
            },
          },
          {
            'key': 'django',
            'name': 'django',
            'language': 'python',
            'kind': 'framework',
            'status': 'ok',
            'features': {
              'routing': feature('used'),
              'orm': feature('used', 'Django ORM'),
              'admin_ui': feature('built_in'),
            },
            'scenarios': {'db_mixed': quickScenario(3000, burstFailed: 0.17)},
          },
        ],
      };
      return MapBundle({
        'assets/results/index.json': jsonEncode({
          'runs': [
            indexEntry('q1', methodology: 'v4-quick', date: '2026-12-11'),
          ],
        }),
        'assets/results/runs/q1.json': jsonEncode(run),
      });
    }

    testWidgets('the ranking leads with sustained, then peak, burst and '
        'recovery', (t) async {
      final state = await pumpApp(t, quickBundle());
      expect(state.run!.isQuick, isTrue);
      for (final head in const ['Sustained', 'Peak', 'Burst', 'Recovery']) {
        expect(find.text(head), findsWidgets, reason: head);
      }
      expect(find.text('20,000'), findsWidgets);
      expect(find.text('24,000'), findsWidgets);
      expect(find.text('2 s'), findsWidgets);
      // A burst where many failed says so, in red words, not only colour.
      expect(find.text('17% failed'), findsOneWidget);
      expect(find.text('20% failed'), findsNothing); // gin: 0 in the summary
      // Features beyond routing and JSON show as chips, with no label.
      expect(find.text('ORM'), findsWidgets);
      expect(find.text('Validation'), findsWidgets);
      expect(find.textContaining('Does more'), findsNothing);
      final run = state.run!;
      expect(run.backend('django')!.requestExtras, ['orm']);
      expect(run.backend('go-gin')!.requestExtras, ['validation']);
    });

    test('the database and variant are labels beside the name', () {
      final run = RunSummary.fromJson({
        'id': 'x',
        'methodology': 'v4-quick',
        'backends': [
          for (final (key, db, label) in const [
            ('java-foam3-embedded', 'none', null),
            ('java-foam3-postgres', 'postgres', null),
            ('java-foam3-embedded-gzip', 'none', 'gzip'),
          ])
            {
              'key': key,
              'name': 'FOAM3',
              'language': 'java',
              'db': db,
              'label': label,
              'scenarios': <String, dynamic>{},
            },
          {
            'key': 'go-gin',
            'name': 'Gin',
            'language': 'go',
            'db': 'postgres',
            'scenarios': <String, dynamic>{},
          },
        ],
      });
      BackendResult b(String k) => run.backend(k)!;
      expect(b('java-foam3-embedded').database, Database.embedded);
      expect(b('java-foam3-embedded').tags, ['Embedded']);
      // Postgres is said only where a same-named one uses another store.
      expect(b('java-foam3-postgres').tags, ['Postgres']);
      expect(b('go-gin').tags, isEmpty);
      expect(b('java-foam3-embedded-gzip').tags, ['Embedded', 'gzip']);
      expect(b('java-foam3-embedded').baseName, 'FOAM3');
      expect(b('java-foam3-embedded-gzip').name, 'FOAM3 · Embedded · gzip');
      expect(b('go-gin').name, 'Gin');
    });

    testWidgets('a language with a logo shows it; others keep the letters', (
      t,
    ) async {
      await t.pumpWidget(
        MaterialApp(
          home: Row(
            children: [
              LangBadge.of('rust-axum', 'rust'),
              LangBadge.of('x', 'cobol'),
            ],
          ),
        ),
      );
      expect(find.byType(LanguageLogo), findsOneWidget);
      expect(find.text('Co'), findsOneWidget);
    });

    test('old-method runs drop the feature list', () {
      RunSummary parse(String methodology) => RunSummary.fromJson({
        'id': 'x',
        'methodology': methodology,
        'backends': [
          {
            'key': 'django',
            'name': 'django',
            'language': 'python',
            'scenarios': <String, dynamic>{},
            'features': {
              'orm': {'status': 'used'},
            },
          },
        ],
      });
      expect(parse('v4-quick').backend('django')!.requestExtras, ['orm']);
      expect(parse('v1').backend('django')!.features, isEmpty);
    });

    testWidgets('a quick framework page shows phases and features', (t) async {
      final state = await pumpApp(t, quickBundle());
      final r = state.run!.backend('go-gin')!.scenarios['db_mixed']!;
      expect(r.phases.map((p) => p.name), [
        'warmup',
        'probe',
        'sustained',
        'burst',
      ]);
      expect(r.phases[2].isHold, isTrue);
      expect(r.phases[3].startS, 90);

      state.selectFramework('go-gin');
      await settle(t);
      expect(find.text('What it does for you'), findsOneWidget);
      expect(find.text('Used on every request here'), findsOneWidget);
      expect(find.text('binding tags'), findsOneWidget);
      expect(find.text('Built in, left off in this app'), findsOneWidget);
      await t.ensureVisible(find.text('Test details'));
      await t.tap(find.text('Test details'));
      await settle(t);
      expect(find.text('What happened in each phase'), findsOneWidget);
      expect(find.text('Hold 80%'), findsOneWidget);
      expect(find.text('Burst 2×'), findsOneWidget);
      expect(find.text('held 60 s'), findsOneWidget);
      expect(find.text('20% failed'), findsOneWidget);
      expect(t.takeException(), isNull);
    });

    testWidgets('Compare shows features side by side', (t) async {
      final state = await pumpApp(t, quickBundle());
      state.toggleCompare('go-gin');
      state.toggleCompare('django');
      state.setView(HomeView.compare);
      await settle(t);
      expect(find.text('What each one does for you'), findsOneWidget);
      expect(find.text('ORM'), findsOneWidget);
      expect(find.text('Admin UI'), findsOneWidget);
      // A feature neither has is named once, not given a row.
      expect(find.textContaining('None of them includes'), findsOneWidget);
      expect(find.text('Watch the load climb'), findsNothing);
      expect(find.text('At a shared load'), findsNothing);
      expect(t.takeException(), isNull);
    });

    testWidgets('All results has no lowest-and-highest switch', (t) async {
      final state = await pumpApp(t, quickBundle());
      state.setView(HomeView.all);
      await settle(t);
      expect(find.text('Also show the lowest and highest try'), findsNothing);
    });
  });

  group('every number', () {
    testWidgets('sorting the same column twice flips it', (t) async {
      final state = await pumpApp(t, realisticBundle());
      state.setView(HomeView.all);
      await settle(t);
      state.sortBy('db_read');
      expect((state.sortTest, state.sortDesc), ('db_read', true));
      state.sortBy('db_read');
      expect(state.sortDesc, isFalse);
      state.sortBy(DashboardState.sortByName);
      expect(state.sortTest, DashboardState.sortByName);
    });

    testWidgets('lower-is-better measures sort best first', (t) async {
      final state = await pumpApp(t, realisticBundle());
      state.sortBy('db_read');
      state.setMeasure(Measure.typical);
      expect(state.sortDesc, isFalse);
      // A new column keeps best first too.
      state.sortBy('db_write');
      expect(state.sortDesc, isFalse);
      state.setMeasure(Measure.load);
      expect(state.sortDesc, isTrue);
    });

    testWidgets('the measure can switch away from requests a second', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      state.setView(HomeView.all);
      for (final m in Measure.values) {
        state.setMeasure(m);
        await settle(t);
        expect(state.measure, m);
        expect(t.takeException(), isNull);
      }
    });
  });

  group('compare', () {
    testWidgets('holds at most four and never drops a pick', (t) async {
      final state = await pumpApp(t, realisticBundle());
      for (final k in ['rust-actix', 'go-mux', 'foam3', 'django-sync']) {
        state.toggleCompare(k);
      }
      expect(state.compareKeys.length, DashboardState.maxCompare);
      expect(state.canAddCompare('db-only'), isFalse);
      state.toggleCompare('db-only');
      expect(state.compareKeys, isNot(contains('db-only')));
      state.setView(HomeView.compare);
      await settle(t);
      expect(t.takeException(), isNull);
      state.clearCompare();
      expect(state.compareKeys, isEmpty);
    });
  });

  group('runs', () {
    testWidgets('a framework the other run lacks is parked, then restored', (
      t,
    ) async {
      final state = await pumpApp(t, twoRunBundle());
      state.selectFramework('foam3');
      state.toggleCompare('foam3');
      await t.runAsync(() => state.selectRun(state.index[1]));
      await settle(t);
      expect(state.selectedKey, isNull);
      expect(state.missingKey, 'foam3');
      expect(state.compareKeys, isNot(contains('foam3')));
      expect(state.parkedCompare, contains('foam3'));
      await t.runAsync(() => state.selectRun(state.index[0]));
      await settle(t);
      expect(state.selectedKey, 'foam3');
      expect(state.compareKeys, contains('foam3'));
    });

    testWidgets('a run that fails to load says so and can be tried again', (
      t,
    ) async {
      final files = twoRunBundle().files;
      var fails = 1;
      final state = await pumpApp(
        t,
        _FlakyBundle(files, 'assets/results/runs/r0.json', () => fails-- > 0),
      );
      final shown = state.entry;
      await t.runAsync(() => state.selectRun(state.index[1], inPlace: true));
      await settle(t);
      // The run on screen stays, links name it, and the visitor is told
      // next to the run choice.
      expect(state.entry, shown);
      expect(state.failedRun, state.index[1]);
      expect(locationOf(state).queryParameters['run'], isNull);
      expect(find.textContaining('Could not load'), findsOneWidget);
      expect(find.byType(SnackBar), findsNothing);
      // Its Try again tries again.
      await t.tap(find.text('Try again'));
      await t.runAsync(() async {
        for (var i = 0; i < 10; i++) {
          await Future<void>.delayed(const Duration(milliseconds: 20));
          await t.pump();
        }
      });
      await settle(t);
      expect(state.entry, state.index[1]);
      expect(state.failedRun, isNull);
      expect(find.textContaining('Could not load'), findsNothing);
    });

    testWidgets('a run Back asked for that fails is said wherever you are', (
      t,
    ) async {
      final files = twoRunBundle().files;
      var fails = 1;
      final state = await pumpApp(
        t,
        _FlakyBundle(files, 'assets/results/runs/r0.json', () => fails-- > 0),
      );
      state.setPage(DashboardPage.method);
      await settle(t);
      await t.runAsync(() => state.selectRun(state.index[1], byRouter: true));
      await settle(t);
      expect(find.byType(SnackBar), findsOneWidget);
      // The note on the page stays after the message times out.
      expect(find.textContaining('Could not load'), findsNWidgets(2));
      await t.tap(
        find.descendant(
          of: find.byType(SnackBar),
          matching: find.text('Try again'),
        ),
      );
      await t.runAsync(() async {
        for (var i = 0; i < 10; i++) {
          await Future<void>.delayed(const Duration(milliseconds: 20));
          await t.pump();
        }
      });
      await settle(t);
      expect(state.entry, state.index[1]);
      expect(state.failedRun, isNull);
    });

    testWidgets('the could-not-load message goes away on its own', (t) async {
      final files = twoRunBundle().files;
      final state = await pumpApp(
        t,
        _FlakyBundle(files, 'assets/results/runs/r0.json', () => true),
      );
      await t.runAsync(() => state.selectRun(state.index[1], byRouter: true));
      await settle(t);
      expect(find.byType(SnackBar), findsOneWidget);
      for (var i = 0; i < 12; i++) {
        await t.pump(const Duration(seconds: 1));
      }
      expect(find.byType(SnackBar), findsNothing);
      expect(find.textContaining('Could not load'), findsOneWidget);
    });

    testWidgets('a test the loaded run lacks is never set', (t) async {
      final state = await pumpApp(t, realisticBundle());
      final before = state.scenario;
      state.setScenario('no_such_test');
      expect(state.scenario, before);
      // History keeps its own test, in its own URL.
      state.setPage(DashboardPage.history);
      state.setHistoryTest('db_write');
      expect(locationOf(state).queryParameters['s'], 'db_write');
      expect(state.scenario, before);
    });

    testWidgets('a freed Compare place brings back a set-aside pick', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      final keys = [for (final b in state.run!.backends) b.key];
      for (final k in keys.take(4)) {
        state.toggleCompare(k);
      }
      state.parkedCompare.add(keys[4]);
      // Elsewhere a remove only removes.
      state.toggleCompare(keys[0]);
      expect(state.compareKeys, isNot(contains(keys[4])));
      // Compare's own remove brings the set-aside pick back.
      state.toggleCompare(keys[0]);
      state.toggleCompare(keys[0], restore: true);
      expect(state.compareKeys, contains(keys[4]));
      expect(state.parkedCompare, isEmpty);
      // With room free, one tap brings set-aside picks back.
      state.toggleCompare(keys[1]);
      state.parkedCompare.add(keys[1]);
      state.restoreParked();
      expect(state.compareKeys, contains(keys[1]));
      expect(state.parkedCompare, isEmpty);
      // Clear all, then Undo, puts back picks and set-aside picks.
      final picks = [...state.compareKeys];
      state.parkedCompare.add('gone-framework');
      state.clearCompare();
      state.restoreCompare(picks, ['gone-framework'], {'gone-framework'});
      expect(state.awayForRun, {'gone-framework'});
      expect(state.compareKeys, picks);
      expect(state.parkedCompare, ['gone-framework']);
    });

    testWidgets('Back keeps set-aside picks and a missing framework', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      final keys = [for (final b in state.run!.backends) b.key];
      state.parkedCompare.add('gone-framework');
      state.missingKey = 'gone-framework';
      state.applyRoute(
        page: DashboardPage.home,
        view: HomeView.compare,
        compare: keys.take(2).toList(),
      );
      expect(state.parkedCompare, ['gone-framework']);
      state.applyRoute(page: DashboardPage.home, view: HomeView.one);
      expect(state.missingKey, 'gone-framework');
    });

    testWidgets('Back never gets stuck on a rewritten link or Compare', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      final router = DashRouterDelegate(state);
      final key = state.run!.backends.first.key;
      // An old-style link is reported as it was opened, so it adds no
      // new history entry for Back to land on.
      final old = Uri.parse('/f/$key');
      await router.setNewRoutePath(RouteInformation(uri: old));
      expect(router.currentConfiguration?.uri, old);
      // A change the visitor makes is reported as itself.
      state.setView(HomeView.all);
      expect(router.currentConfiguration?.uri, Uri(path: '/all'));
      // Back to plain /compare means no picks, so it can leave Compare.
      state.toggleCompare(key);
      await router.setNewRoutePath(
        RouteInformation(uri: Uri.parse('/compare')),
      );
      expect(state.compareKeys, isEmpty);
      router.dispose();
    });

    testWidgets('Back on one run keeps picks and brings back its note', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      final router = DashRouterDelegate(state);
      final keys = [for (final b in state.run!.backends) b.key];
      // An entry on the picker with "X was not part of this run".
      state.setView(HomeView.one);
      state.missingKey = 'gone-framework';
      final saved = router.currentConfiguration!;
      // The visitor picks frameworks for Compare and opens one.
      state.toggleCompare(keys[0]);
      state.toggleCompare(keys[1]);
      state.selectFramework(keys[2]);
      // Back: the note returns; the picks, a choice, stay as they are.
      await router.setNewRoutePath(saved);
      expect(state.missingKey, 'gone-framework');
      expect(state.compareKeys, [keys[0], keys[1]]);
      router.dispose();
    });

    testWidgets('Back restores the test but never undoes a pick on one run', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      final router = DashRouterDelegate(state);
      final keys = [for (final b in state.run!.backends) b.key];
      for (final k in keys.take(3)) {
        state.toggleCompare(k);
      }
      state.setView(HomeView.all);
      final saved = router.currentConfiguration!;
      // Elsewhere the picks change and a test is chosen...
      state.toggleCompare(keys.first);
      final test = state.scenario;
      state.setScenario(state.run!.scenarios.last);
      // ...and Back to the /all entry brings back its test, but on the same
      // run never undoes a Compare change made since.
      final now = [...state.compareKeys];
      await router.setNewRoutePath(saved);
      expect(state.compareKeys, now);
      expect(state.scenario, test);
      router.dispose();
    });

    testWidgets('Back across a run change brings back its picks', (t) async {
      final state = await pumpApp(t, twoRunBundle());
      final router = DashRouterDelegate(state);
      final keys = [for (final b in state.run!.backends) b.key];
      for (final k in keys.take(2)) {
        state.toggleCompare(k);
      }
      state.setView(HomeView.all);
      final saved = router.currentConfiguration!;
      await t.runAsync(() => state.selectRun(state.index[1]));
      await settle(t);
      state.compareKeys.clear();
      await t.runAsync(() async {
        await router.setNewRoutePath(saved);
        await Future<void>.delayed(Duration.zero);
      });
      await settle(t);
      expect(state.entry, state.index.first);
      expect(state.compareKeys, keys.take(2).toList());
      router.dispose();
    });

    testWidgets('after a reload, Back brings back an entry\'s picks', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      final router = DashRouterDelegate(state);
      final keys = [for (final b in state.run!.backends) b.key];
      // An entry saved before the reload, with two picks.
      final entry = RouteInformation(
        uri: Uri(path: '/compare/${keys[0]},${keys[1]}'),
        state: {
          'picks': [keys[0], keys[1]],
          'parked': <String>[],
          'away': <String>[],
          'missing': null,
          'test': state.scenario,
        },
      );
      // Fresh visit, nothing picked yet: Back restores them.
      await router.setNewRoutePath(entry);
      expect(state.compareKeys, [keys[0], keys[1]]);
      router.dispose();
    });

    testWidgets('a change the link does not show still updates the entry', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      final router = DashRouterDelegate(state);
      var reports = 0;
      router.addListener(() => reports++);
      state.setView(HomeView.compare);
      state.restoreCompare([], ['gone-framework']);
      final before = reports;
      state.clearCompare();
      // Same link (/compare), but the entry must be updated.
      expect(reports, greaterThan(before));
      expect((router.currentConfiguration!.state! as Map)['parked'], isEmpty);
      router.dispose();
    });

    testWidgets('an opened old link never comes back after moving on', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      final router = DashRouterDelegate(state);
      final key = state.run!.backends.first.key;
      await router.setNewRoutePath(RouteInformation(uri: Uri.parse('/f/$key')));
      final tidy = locationOf(state);
      final other = state.run!.scenarios.last;
      state.setScenario(other);
      state.setScenario(tidy.queryParameters['s']!);
      // Back at the same view, it shows its own tidy link, not the old one.
      expect(router.currentConfiguration?.uri, tidy);
      router.dispose();
    });

    testWidgets('a run change never swaps a pick for one set aside for room', (
      t,
    ) async {
      final state = await pumpApp(t, twoRunBundle());
      final keys = [for (final b in state.run!.backends) b.key];
      // foam3 is missing from the other run; the rest fit.
      state.toggleCompare('foam3');
      state.parkedCompare.add(keys.firstWhere((k) => k != 'foam3'));
      await t.runAsync(() => state.selectRun(state.index[1]));
      await settle(t);
      // The pick set aside for room did not fill foam3's place.
      expect(state.compareKeys, isEmpty);
      await t.runAsync(() => state.selectRun(state.index[0]));
      await settle(t);
      expect(state.compareKeys, ['foam3']);
    });

    testWidgets('History keeps the results view and its own test', (t) async {
      final state = await pumpApp(t, realisticBundle());
      final key = state.run!.backends.first.key;
      state.selectFramework(key);
      final main = state.scenario;
      final other = state.run!.scenarios.firstWhere((x) => x != main);
      applyLocation(state, Uri.parse('/history?s=$other'));
      expect(state.page, DashboardPage.history);
      expect(state.historyTest, other);
      // The main test and the view under History stay as they were.
      expect(state.scenario, main);
      expect(state.view, HomeView.one);
    });

    testWidgets('Back to History keeps the results test and its own', (
      t,
    ) async {
      final state = await pumpApp(t, realisticBundle());
      final router = DashRouterDelegate(state);
      state.setPage(DashboardPage.history);
      final saved = router.currentConfiguration!;
      // The visitor goes back to results and picks another test.
      state.setPage(DashboardPage.home);
      final other = state.run!.scenarios.last;
      state.setScenario(other);
      // Forward to History: the results test stays, and History, never
      // given a test of its own, still follows it.
      await router.setNewRoutePath(saved);
      expect(state.scenario, other);
      expect(state.historyTest, isNull);
      router.dispose();
    });

    testWidgets('a copied link keeps an older run', (t) async {
      final state = await pumpApp(t, twoRunBundle());
      expect(locationOf(state).queryParameters, isNot(contains('run')));
      await t.runAsync(() => state.selectRun(state.index[1]));
      await settle(t);
      expect(locationOf(state).queryParameters['run'], state.index[1].id);
    });

    testWidgets('opening a link with a run loads that run first', (t) async {
      final state = await pumpApp(t, twoRunBundle());
      final router = DashRouterDelegate(state);
      final old = state.index[1].id;
      await t.runAsync(
        () => router.setNewRoutePath(
          RouteInformation(uri: Uri.parse('/all?run=$old')),
        ),
      );
      await t.runAsync(() => Future<void>.delayed(Duration.zero));
      await settle(t);
      expect(state.entry?.id, old);
      expect(state.view, HomeView.all);
      router.dispose();
    });
  });
}

/// Fails loading [key] while [fail] says so.
class _FlakyBundle extends MapBundle {
  final String key;
  final bool Function() fail;

  _FlakyBundle(super.files, this.key, this.fail);

  @override
  Future<ByteData> load(String key) {
    if (key == this.key && fail()) throw StateError('network hiccup');
    return super.load(key);
  }
}
