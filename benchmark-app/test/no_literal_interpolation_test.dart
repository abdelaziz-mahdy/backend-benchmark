import 'dart:io';

import 'package:benchmark_app/models/metrics.dart';
import 'package:benchmark_app/models/plain.dart';
import 'package:benchmark_app/models/results.dart';
import 'package:flutter_test/flutter_test.dart';

/// A `${...}` that reaches the page as text (an escaped `\${`, or a raw
/// string) shows the code to the reader instead of the value.
void main() {
  test('no escaped interpolation in the app source', () {
    final hits = <String>[];
    for (final f in Directory('lib').listSync(recursive: true)) {
      if (f is! File || !f.path.endsWith('.dart')) continue;
      final lines = f.readAsLinesSync();
      for (final (i, line) in lines.indexed) {
        final code = line.trimLeft();
        if (code.startsWith('//')) continue;
        if (line.contains(r'\${') ||
            RegExp(r'''\br['"][^'"]*\$\{''').hasMatch(line)) {
          hits.add('${f.path}:${i + 1}: ${code.trim()}');
        }
      }
    }
    expect(hits, isEmpty);
  });

  test('number meanings fill in every value', () {
    for (final methodology in ['v1', 'v3', 'v4-quick', 'v5-quick']) {
      final run = RunSummary.fromJson({
        'id': 'r',
        'methodology': methodology,
        'backends': const <Object>[],
      });
      for (final m in Metrics.all) {
        final text = metricMeaning(m, run);
        expect(text, isNot(contains(r'${')), reason: '${m.id} $methodology');
        expect(text, isNot(contains('}')), reason: '${m.id} $methodology');
      }
    }
  });
}
