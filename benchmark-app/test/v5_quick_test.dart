import 'dart:convert';
import 'dart:io';

import 'package:benchmark_app/models/results.dart';
import 'package:benchmark_app/state/dashboard_state.dart';
import 'package:benchmark_app/widgets/phase_chart.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'dashboard_test.dart' show indexEntry, pumpApp, settle;
import 'support.dart';

/// A v5-quick run made by report.py from a real smoke run (go-gin, no
/// database): two peak tries, five search steps, a confirm and a burst.
Map<String, dynamic> v5Run() =>
    jsonDecode(File('test/fixtures/v5_quick_run.json').readAsStringSync())
        as Map<String, dynamic>;

MapBundle v5Bundle() {
  final run = v5Run();
  final id = run['id'] as String;
  return MapBundle({
    'assets/results/index.json': jsonEncode({
      'runs': [indexEntry(id, methodology: 'v5-quick', date: '2026-12-12')],
    }),
    'assets/results/runs/$id.json': jsonEncode(run),
  });
}

void main() {
  test('v5 phases: one peak, each try, the confirm, the burst', () {
    final run = RunSummary.fromJson(v5Run());
    expect(run.isQuick, isTrue);
    expect(run.searchesLimit, isTrue);
    final r = run.backend('go-gin')!.scenarios['no_db']!;
    expect(r.quick!.confirmed, isTrue);
    expect(r.quick!.searchSteps, 5);
    expect(r.phases.first.workers, 256);
    final bars = phaseBars(run, r);
    expect(bars.map((b) => b.label), [
      'Peak',
      'Try 1',
      'Try 2',
      'Try 3',
      'Try 4',
      'Try 5',
      'Confirm',
      'Burst 2×',
    ]);
    // The peak is the better of the two tries (256 in flight).
    expect(bars.first.achieved, closeTo(100058.8, 0.1));
    expect(
      [for (final b in bars.where((b) => b.kind == PhaseKind.tryStep)) b.pass],
      [false, true, false, true, true],
    );
    expect(bars[6].pass, isTrue);
    expect(bars[6].outcome, 'held 30 s');
    expect(phaseMarks(r).map((m) => m.$2), [
      'Peak',
      'Search',
      'Confirm',
      'Burst',
    ]);
    // v4 runs are not v5.
    expect(
      RunSummary.fromJson({
        'id': 'x',
        'methodology': 'v4-quick',
        'backends': const <Object>[],
      }).searchesLimit,
      isFalse,
    );
  });

  testWidgets('a v5 framework page explains each phase', (t) async {
    final state = await pumpApp(t, v5Bundle(), size: const Size(1400, 3000));
    state.selectFramework('go-gin');
    await settle(t);
    await t.tap(find.text('Test details'));
    await settle(t);
    expect(find.text('Try 1'), findsOneWidget);
    expect(find.text('Confirm'), findsWidgets);
    expect(find.textContaining('searching for the highest'), findsOneWidget);
    expect(
      find.textContaining('the best rate found, held for 30 s'),
      findsOneWidget,
    );
  });

  testWidgets('the Method page explains v5, first section open', (t) async {
    final state = await pumpApp(t, v5Bundle(), size: const Size(1400, 3000));
    state.setPage(DashboardPage.method);
    await settle(t);
    expect(find.text('Search for the limit'), findsOneWidget);
    // Section 1 (how the traffic is sent) is open, the rest are closed.
    expect(find.textContaining('Narrow it down'), findsOneWidget);
    expect(find.textContaining('each next one is 15% higher'), findsOneWidget);
    expect(
      find.textContaining('again at 95%, 90% and 85% of it'),
      findsOneWidget,
    );
    expect(find.textContaining('in the confirm. The ranking'), findsNothing);
    await t.tap(find.text('2. What the numbers mean').first);
    await settle(t);
    expect(find.textContaining('in the confirm. The ranking'), findsOneWidget);
  });

  testWidgets('on a phone the search folds into one column', (t) async {
    final run = RunSummary.fromJson(v5Run());
    final bars = phaseBars(run, run.backend('go-gin')!.scenarios['no_db']!);
    t.view.physicalSize = const Size(390, 800);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(body: PhaseChart(bars: bars)),
      ),
    );
    expect(find.text('Search'), findsOneWidget);
    expect(find.text('5 tries'), findsOneWidget);
    expect(find.text('Try 1'), findsNothing);
  });
}
