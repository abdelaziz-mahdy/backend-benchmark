// Screenshot tour of every view at desktop and phone widths. Not part of the
// normal test run (tagged "tour"); generate with:
//   flutter test test/tour --tags tour --run-skipped --update-goldens
// Uses the data in assets/results/ (run bench/report/report.py first).
// Shots land in screenshots/ (git-ignored).
@Tags(['tour'])
library;

import 'dart:convert';

import 'package:benchmark_app/main.dart';
import 'package:benchmark_app/models/results.dart';
import 'package:benchmark_app/services/results_service.dart';
import 'package:benchmark_app/state/dashboard_state.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../support.dart';
import '../v5_quick_test.dart' show v5Bundle;

/// Which shots to take: all, or those whose name contains SHOTS.
const _only = String.fromEnvironment('SHOTS');

/// The real assets, with the latest quick run grown to [rows] frameworks
/// (copies of the real ones with their numbers nudged), to check the
/// pages at the size the project expects to reach.
class _GrownBundle extends DirectoryBundle {
  final int rows;

  _GrownBundle(this.rows) : super('.');

  @override
  Future<String> loadString(String key, {bool cache = true}) async {
    final s = await super.loadString(key, cache: cache);
    if (!key.endsWith('v4-quick.json')) return s;
    final run = jsonDecode(s) as Map<String, dynamic>;
    final real = (run['backends'] as List).cast<Map<String, dynamic>>();
    final grown = [...real];
    for (var i = 0; grown.length < rows; i++) {
      final b = jsonDecode(jsonEncode(real[i % real.length])) as Map;
      final n = i ~/ real.length + 2;
      b['key'] = '${b['key']}-$n';
      b['name'] = '${b['name']} $n';
      final f = 1 - 0.07 * n;
      for (final sc in (b['scenarios'] as Map).values) {
        for (final k in ['sustainable_rps', 'peak_rps']) {
          final v = (sc as Map)[k];
          if (v is Map) {
            for (final x in ['median', 'min', 'max']) {
              if (v[x] is num) v[x] = (v[x] as num) * f;
            }
          }
        }
        final q = (sc as Map)['quick'];
        if (q is Map) {
          for (final k in ['sustained_rps', 'peak_rps', 'burst_achieved_rps']) {
            if (q[k] is num) q[k] = (q[k] as num) * f;
          }
        }
      }
      grown.add(b.cast<String, dynamic>());
    }
    run['backends'] = grown;
    return jsonEncode(run);
  }
}

void main() {
  setUpAll(loadRealFonts);

  for (final size in const [Size(1440, 2600), Size(390, 3400)]) {
    final w = size.width.toInt();
    testWidgets('tour at $w of a v5 quick run', (t) async {
      if (_only.isNotEmpty &&
          !'14-v5-framework 14b-v5-method'.contains(_only)) {
        return;
      }
      t.view.physicalSize = size;
      t.view.devicePixelRatio = 1;
      addTearDown(t.view.reset);
      await t.runAsync(() async {
        await t.pumpWidget(BenchmarkApp(service: ResultsService(v5Bundle())));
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
        await t.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 150)),
        );
        for (var i = 0; i < 3; i++) {
          await t.pump(const Duration(milliseconds: 600));
        }
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('../../screenshots/$w-$name.png'),
        );
      }

      state.selectFramework('go-gin');
      await t.pump();
      final details = find.text('Test details');
      await t.ensureVisible(details);
      await t.tap(details);
      await t.pump();
      await t.ensureVisible(details);
      await shot('14-v5-framework');
      state.setPage(DashboardPage.method);
      await shot('14b-v5-method');
    });

    testWidgets('tour at $w with 100 frameworks', (t) async {
      if (_only.isNotEmpty && !'11-hundred'.contains(_only)) return;
      t.view.physicalSize = size;
      t.view.devicePixelRatio = 1;
      addTearDown(t.view.reset);
      await t.runAsync(() async {
        await t.pumpWidget(
          BenchmarkApp(service: ResultsService(_GrownBundle(100))),
        );
        for (var i = 0; i < 20; i++) {
          await Future<void>.delayed(const Duration(milliseconds: 50));
          await t.pump();
        }
      });
      final state = Provider.of<DashboardState>(
        t.element(find.byType(Scaffold).first),
        listen: false,
      );
      expect(state.run!.backends.length, 100);
      await t.pump(const Duration(milliseconds: 600));
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('../../screenshots/$w-11-hundred.png'),
      );
      state.setShownLanguage('rust');
      await t.pump(const Duration(milliseconds: 600));
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('../../screenshots/$w-11b-hundred-rust.png'),
      );
    });
  }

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
          // Logos load from the asset bundle, outside fake time.
          await t.runAsync(
            () => Future<void>.delayed(const Duration(milliseconds: 150)),
          );
          await t.pump(const Duration(milliseconds: 600));
          await t.pump(const Duration(milliseconds: 600));
          await t.pump(const Duration(milliseconds: 600));
          await expectLater(
            find.byType(MaterialApp),
            matchesGoldenFile('../../screenshots/$w-$name.png'),
          );
        }

        // The language menu open: every language with its logo.
        Future<void> languageMenu(String name) async {
          if (_only.isNotEmpty && !name.contains(_only)) return;
          if (find.text('All languages').evaluate().isEmpty) {
            await t.tap(find.text('Filters'));
            await t.pump();
          }
          await t.tap(find.text('All languages').first);
          await t.pump();
          await shot(name);
          await t.tapAt(const Offset(5, 5));
          await t.pump(const Duration(milliseconds: 400));
          if (find.text('Filters').evaluate().isNotEmpty &&
              find.text('Language').evaluate().isNotEmpty) {
            await t.tap(find.text('Filters'));
            await t.pump();
          }
        }

        if (dark) {
          await shot('01-home-dark');
          await languageMenu('12-language-menu-dark');
          state.selectFramework('rust-axum');
          await t.pump();
          await shot('03-framework-dark');
          final darkDetails = find.text('Test details');
          await t.ensureVisible(darkDetails);
          await t.tap(darkDetails);
          await t.pump();
          await t.ensureVisible(darkDetails);
          await shot('04-framework-details-dark');
          state.setPage(DashboardPage.method);
          await t.pump();
          await shot('08-method-dark');
          return;
        }

        await shot('01-home');
        await languageMenu('12-language-menu');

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
        await t.tap(find.text('Compare with…'));
        await t.pump();
        await shot('03b-compare-with');
        await t.tap(find.text('Cancel'));
        await t.pump(const Duration(milliseconds: 400));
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
        final charts = find.text('Charts and all numbers');
        await t.ensureVisible(charts);
        await t.tap(charts);
        await t.pump();
        await t.ensureVisible(charts);
        await shot('05b-compare-charts');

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
