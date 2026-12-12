// Screenshot tour of every view at desktop and phone widths. Not part of the
// normal test run (tagged "tour"); generate with:
//   flutter test test/tour --tags tour --run-skipped --update-goldens
// Uses the data in assets/results/ (run bench/report/report.py first).
// Shots land in screenshots/ (git-ignored).
@Tags(['tour'])
library;

import 'package:benchmark_app/main.dart';
import 'package:benchmark_app/models/results.dart';
import 'package:benchmark_app/services/results_service.dart';
import 'package:benchmark_app/state/dashboard_state.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../support.dart';

/// Which shots to take: all, or those whose name contains SHOTS.
const _only = String.fromEnvironment('SHOTS');

void main() {
  setUpAll(loadRealFonts);

  for (final size in const [Size(1440, 2600), Size(390, 3400)]) {
    final w = size.width.toInt();
    for (final dark in [false, true]) {
      testWidgets('tour at $w${dark ? ' dark' : ''}', (t) async {
        t.view.physicalSize = size;
        t.view.devicePixelRatio = 1;
        t.platformDispatcher.platformBrightnessTestValue = dark
            ? Brightness.dark
            : Brightness.light;
        addTearDown(t.view.reset);
        addTearDown(t.platformDispatcher.clearPlatformBrightnessTestValue);
        final bundle = DirectoryBundle('.');
        await t.runAsync(() async {
          await t.pumpWidget(BenchmarkApp(service: ResultsService(bundle)));
          for (var i = 0; i < 20; i++) {
            await Future<void>.delayed(const Duration(milliseconds: 50));
            await t.pump();
          }
        });
        final state = Provider.of<DashboardState>(
          t.element(find.byType(Scaffold).first),
          listen: false,
        );
        Future<void> shot(String name) async {
          if (_only.isNotEmpty && !name.contains(_only)) return;
          await t.pump(const Duration(milliseconds: 600));
          await t.pump(const Duration(milliseconds: 600));
          await t.pump(const Duration(milliseconds: 600));
          await expectLater(
            find.byType(MaterialApp),
            matchesGoldenFile('../../screenshots/$w-$name.png'),
          );
        }

        if (dark) {
          await shot('01-home-dark');
          state.selectFramework('rust-axum');
          await t.pump();
          await shot('03-framework-dark');
          return;
        }

        await shot('01-home');

        // Filtered: one language, two picked for Compare (the tray).
        state.setShownLanguage('python');
        state.toggleCompare('rust-axum');
        state.toggleCompare('go-gin');
        await t.pump();
        await shot('02-home-filtered');
        state.setShownLanguage(null);
        state.setQuery('zzz');
        await t.pump();
        await shot('02b-home-no-match');
        state.setQuery('');

        // A framework page, then its test details open.
        state.selectFramework('rust-axum');
        await t.pump();
        await shot('03-framework');
        final details = find.text('Test details');
        if (details.evaluate().isNotEmpty) {
          await t.ensureVisible(details);
          await t.tap(details);
          await t.pump();
          await t.ensureVisible(details);
          await shot('04-framework-details');
        }

        // Compare with four.
        for (final k in ['python-fast-api', 'php-laravel']) {
          if (!state.compareKeys.contains(k)) state.toggleCompare(k);
        }
        state.setView(HomeView.compare);
        await t.pump();
        await shot('05-compare');

        state.setView(HomeView.all);
        await t.pump();
        await shot('06-all-results');

        state.setPage(DashboardPage.history);
        await shot('07-history');
        state.setPage(DashboardPage.method);
        await shot('08-method');

        // A deep-mode (v3) run and the legacy run still render.
        final deep = state.index.firstWhere((e) => e.methodology == 'v3');
        await t.runAsync(() => state.selectRun(deep));
        state.goHome();
        await t.pump();
        await shot('09-deep-run');
        state.selectFramework('rust-actix-web');
        await t.pump();
        await shot('09b-deep-framework');
        final legacy = state.index.firstWhere((e) => e.isLegacy);
        await t.runAsync(() => state.selectRun(legacy));
        state.goHome();
        await t.pump();
        await shot('10-legacy-run');
        expect(state.run?.isLegacy, isTrue);
        expect(RunKind.legacy, isNotNull);
      });
    }
  }
}
