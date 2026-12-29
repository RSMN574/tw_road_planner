// 國道資訊：前方的出口與服務區（與 test/highway.mjs 相同的規則）
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:taiwantong_app/core/geo.dart';
import 'package:taiwantong_app/core/gps_filter.dart';
import 'package:taiwantong_app/core/highway.dart';
import 'package:taiwantong_app/core/nav_route.dart';
import 'package:taiwantong_app/data/models.dart';
import 'package:taiwantong_app/data/settings.dart';
import 'package:taiwantong_app/state/app_model.dart';
import 'package:taiwantong_app/state/panels.dart';
import 'package:taiwantong_app/theme/app_theme.dart';
import 'package:taiwantong_app/ui/panels/nav_panel.dart';

const points = [
  {'index': 3, 'from': 2, 'kind': 'exit', 'ref': '174', 'name': '大雅交流道', 'to': ['台中', '大雅'], 'road': '國道1號', 'bound': '北向'},
  {'index': 6, 'from': 2, 'kind': 'system', 'ref': '165', 'name': '台中系統交流道', 'road': '國道1號', 'bound': '北向'},
  {'index': 9, 'from': 2, 'kind': 'exit', 'ref': '160', 'name': '后里交流道', 'road': '國道1號', 'bound': '北向'},
  {'index': 12, 'from': 2, 'kind': 'service', 'name': '泰安服務區', 'road': '國道1號', 'bound': '北向'},
  {'index': 16, 'from': 2, 'kind': 'exit', 'ref': '150', 'name': '三義交流道', 'road': '國道1號', 'bound': '北向', 'take': true},
];
NavRoute route() => NavRoute.fromJson({
      'key': 'fastest', 'distanceM': 2212, 'durationS': 100, 'geometry': [for (var i = 0; i <= 20; i++) [120.6, 24.0 + i * 0.001]],
      'ways': [{'name': '中山高速公路', 'ref': '1', 'highway': 'motorway', 'm': 2212}],
      'steps': [{'index': 0, 'type': 'start'}, {'index': 16, 'type': 'straight', 'dir': 'right', 'distanceFromPrev': 1770, 'exit': {'ref': '150', 'name': '三義交流道'}}, {'index': 20, 'type': 'arrive', 'distanceFromPrev': 442}],
      'timing': {'segS': List.filled(20, 5), 'segCls': List.filled(20, 0), 'segKnown': List.filled(20, 1), 'segWay': List.filled(20, 0), 'delays': <Object>[]}, 'highway': points,
    });

void main() {
  double at(int i) => i * 1000;
  test('還沒上國道不顯示；經過的拿掉；到要下去的出口為止', () {
    final h = route().highway;
    String names(double s) => highwayAhead(h, at, s).map((x) => x.point.name).join(',');
    expect(names(1500), '');
    expect(names(6500), '后里交流道,泰安服務區,三義交流道');
    expect(names(16100), '');
    expect(highwayAhead(h, at, 2400).first.left, 600);
    expect(highwayPick(highwayAhead(h, at, 2000), 3).map((x) => x.point.name), ['大雅交流道', '台中系統交流道', '泰安服務區']);
    expect(highwayTitle(highwayAhead(h, at, 2000)), '國道1號 北向');
  });
  test('舊伺服器沒有這項資料也能用', () => expect(NavRoute.fromJson({'key': 'a', 'geometry': <Object>[]}).highway, isEmpty));

  for (final (name, scale, width) in [('一般手機', 1.0, 392.0), ('大字級、窄螢幕', 1.6, 340.0)]) {
    testWidgets('導航畫面：$name', (t) async {
      t.view
        ..physicalSize = Size(width * 2, 850 * 2)
        ..devicePixelRatio = 2;
      addTearDown(t.view.reset);
      SharedPreferences.setMockInitialValues({'server': 'https://x.test/', 'voice': false});
      final app = AppModel(await AppSettings.load(), client: MockClient((_) async => http.Response(jsonEncode({'ok': true, 'data': <String, Object>{}}), 200)));
      final p = NavPanel(app, route: route(), to: const Place(name: '終點', at: LatLon(24.02, 120.6)), mode: 'car');
      app.push(p);
      await t.pumpWidget(MaterialApp(
        theme: AppTheme.light(),
        home: MediaQuery(
          data: MediaQueryData(size: Size(width, 850), padding: const EdgeInsets.only(top: 30, bottom: 16), textScaler: TextScaler.linear(scale)),
          child: AppScope(model: app, child: Scaffold(body: ListenableBuilder(listenable: Listenable.merge([p, app.settings]), builder: (_, _) => NavView(p)))),
        ),
      ));
      expect(find.text('國道1號 北向'), findsNothing); // 還沒上國道
      for (var i = 0; i < 30; i++) {
        app.location.add(RawFix(lat: 24.0 + i * 0.0001, lon: 120.6, accuracy: 5, speed: 11, heading: 0, timestamp: 1e12 + i * 1000));
      }
      await t.pump();
      expect(find.text('國道1號 北向'), findsOneWidget);
      expect(find.text('大雅交流道'), findsOneWidget);
      expect(find.text('后里交流道'), findsNothing);
      expect(t.takeException(), isNull);
      if (scale == 1) {
        expect(find.text('往 台中・大雅'), findsOneWidget);
        expect(find.text('泰安服務區'), findsOneWidget);
        await t.tap(find.text('全部 5 個'));
        await t.pumpAndSettle();
        expect(find.text('后里交流道'), findsOneWidget);
        expect(find.text('從這裡下去'), findsOneWidget);
        await t.tapAt(const Offset(200, 20));
        await t.pumpAndSettle();
        app.settings.setHighway(false);
        await t.pump();
        expect(find.text('國道1號 北向'), findsNothing);
      }
      app.closeAll();
      await t.pump();
    });
  }
}
