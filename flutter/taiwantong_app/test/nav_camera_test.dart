import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:taiwantong_app/core/nav_camera.dart';
import 'package:taiwantong_app/core/nav_route.dart';
import 'package:taiwantong_app/core/navigation_engine.dart';

void main() {
  final golden = (jsonDecode(File('test/golden/nav.json').readAsStringSync()) as Map)['cases'] as List;
  final state = (NavigationEngine()..start(NavRoute.fromJson((golden.first as Map)['route'] as Map<String, dynamic>))).state;
  CameraFrame step(NavCamera c, {double speed = 0, double? heading, double? route = 270}) =>
      c.step(1, speed: speed, heading: heading, routeBearing: route, accuracy: 6, state: state, aspect: 2);

  test('還沒移動：地圖先朝路線方向，一次到位', () => expect(step(NavCamera(mode: 'car')).bearing, 270));

  test('開始移動後改用實際方向', () {
    final c = NavCamera(mode: 'car');
    step(c);
    late CameraFrame f;
    for (var i = 0; i < 20; i++) {
      f = step(c, speed: 10, heading: 200);
    }
    expect(f.bearing, closeTo(200, 1));
  });

  test('走過之後停下來：維持原方向，不轉回路線方向', () {
    final c = NavCamera(mode: 'car');
    for (var i = 0; i < 20; i++) {
      step(c, speed: 10, heading: 200);
    }
    expect(step(c).bearing, closeTo(200, 1));
  });

  test('北方朝上：不旋轉', () => expect(step(NavCamera(mode: 'car', headingUp: false)).bearing, 0));
}
