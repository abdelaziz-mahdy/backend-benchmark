import 'package:benchmark_app/models/features.dart';
import 'package:benchmark_app/models/tests.dart';
import 'package:benchmark_app/widgets/calm.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('app_mix has a plain name and comes right after Read + save', () {
    final info = testInfo('app_mix');
    expect(info.short, 'Real app');
    expect(info.title, 'Real app: logged-in users');
    expect(kTestOrder.indexOf('app_mix'), kTestOrder.indexOf('db_mixed') + 1);
    expect(testIcon('app_mix'), Icons.dynamic_feed_outlined);
  });

  test('a feature scoped to app_mix runs only in app_mix', () {
    final f = Feature.mapFromJson({
      'authentication': {
        'status': 'used',
        'scope': ['app_mix'],
      },
      'orm': {'status': 'used'},
    });
    expect(f['authentication']!.runsIn('app_mix'), isTrue);
    expect(f['authentication']!.runsIn('db_read'), isFalse);
    expect(f['authentication']!.runsIn(null), isFalse);
    expect(f['orm']!.runsIn('db_read'), isTrue);
    expect(f['orm']!.runsIn(null), isTrue);
  });
}
