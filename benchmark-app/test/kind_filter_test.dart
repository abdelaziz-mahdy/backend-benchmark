import 'package:benchmark_app/models/results.dart';
import 'package:benchmark_app/screens/views/every_number.dart';
import 'package:flutter_test/flutter_test.dart';

import 'dashboard_test.dart' show backend, files, indexEntry, pumpApp, settle;
import 'support.dart';

Map<String, dynamic> kinded(String key, String? kind, num rps) =>
    backend(key, sustainable: rps)..['kind'] = kind;

MapBundle bundle(List<Map<String, dynamic>> backends) =>
    MapBundle(files([indexEntry('r1')], {'r1': backends}));

void main() {
  final mixed = [
    kinded('relic', 'web_server', 30000),
    kinded('go-mux', 'web_server', 20000),
    kinded('serverpod', 'framework', 10000),
    kinded('old-one', null, 5000),
  ];

  testWidgets('Show picks a kind for the bars and the table', (t) async {
    final s = await pumpApp(t, bundle(mixed));
    expect(s.runKinds, [BackendKind.webServer, BackendKind.framework]);
    expect(find.text('Web servers'), findsOneWidget);
    expect(find.text('serverpod'), findsWidgets);

    await t.tap(find.text('Web servers'));
    await settle(t);
    expect(s.shownKind, BackendKind.webServer);
    expect(find.text('serverpod'), findsNothing);
    expect(find.text('relic'), findsWidgets);

    await t.tap(find.text('Frameworks'));
    await settle(t);
    expect(find.text('relic'), findsNothing);
    expect(find.text('serverpod'), findsWidgets);
    expect(everyNumberRows(s).map((b) => b.key), ['serverpod']);

    // All brings back every backend, the one without a kind included.
    await t.tap(find.text('All'));
    await settle(t);
    expect(everyNumberRows(s).map((b) => b.key).toSet(), {
      'relic',
      'go-mux',
      'serverpod',
      'old-one',
    });
  });

  testWidgets('a run with one kind or none shows no Show switch', (t) async {
    final s = await pumpApp(
      t,
      bundle([kinded('a', 'web_server', 2), kinded('b', null, 1)]),
    );
    expect(s.runKinds, isEmpty);
    expect(find.text('Web servers'), findsNothing);
    // A kind picked earlier cannot hide anything here.
    s.setShownKind(BackendKind.framework);
    expect(s.shownRun!.backends.length, 2);
  });

  test('kind parses from results and survives a rename', () {
    final b = BackendResult.fromJson(kinded('x', 'framework', 1));
    expect(b.kind, BackendKind.framework);
    expect(b.renamed('y').kind, BackendKind.framework);
    expect(BackendResult.fromJson(kinded('x', 'other', 1)).kind, isNull);
  });
}
