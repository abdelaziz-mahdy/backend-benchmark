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
}
