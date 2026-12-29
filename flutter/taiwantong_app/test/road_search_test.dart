// 路名搜尋：道路、路口、門牌的顯示與選擇；路標與圖示
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:taiwantong_app/core/nav_route.dart';
import 'package:taiwantong_app/data/models.dart';
import 'package:taiwantong_app/data/settings.dart';
import 'package:taiwantong_app/map/glyphs.g.dart';
import 'package:taiwantong_app/map/vector_path.dart';
import 'package:taiwantong_app/state/app_model.dart';
import 'package:taiwantong_app/theme/app_theme.dart';
import 'package:taiwantong_app/ui/search_page.dart';
import 'package:taiwantong_app/ui/widgets/common.dart';
import 'package:taiwantong_app/ui/widgets/maneuver.dart';

http.Response ok(Object data) => http.Response.bytes(utf8.encode(jsonEncode({'ok': true, 'data': data})), 200);
const road = {'kind': 'road', 'name': '福星路', 'area': '臺中市西屯區', 'lat': 24.177, 'lon': 120.645, 'lengthM': 1951};
const door = {'kind': 'address', 'name': '福星路101號', 'area': '臺中市西屯區', 'lat': 24.178, 'lon': 120.646, 'approx': true};
const shop = {'id': 'n1', 'name': '福星商店', 'categoryLabel': '商店', 'icon': 'store', 'lat': 24.179, 'lon': 120.647};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<Place?> Function() open(WidgetTester t, AppModel app) {
    Place? got;
    return () async {
      await t.pumpWidget(MaterialApp(
        theme: AppTheme.light(),
        home: AppScope(model: app, child: Builder(builder: (c) => TextButton(onPressed: () async => got = await pickPlace(c), child: const Text('開')))),
      ));
      await t.tap(find.text('開'));
      await t.pumpAndSettle();
      return got;
    };
  }

  Future<AppModel> model(List<Object> roads, {List<Uri>? log}) async {
    SharedPreferences.setMockInitialValues({'server': 'https://x.test/', 'voice': false});
    return AppModel(await AppSettings.load(), client: MockClient((r) async {
      log?.add(r.url);
      if (r.url.path.endsWith('poi/search')) return ok({'results': [shop]});
      if (r.url.path.endsWith('osm/search')) return ok({'results': roads});
      if (r.url.path.endsWith('osm/road')) return ok({'crossings': [{'name': '逢甲路', 'lat': 24.18, 'lon': 120.644}]});
      return ok({});
    }));
  }

  testWidgets('道路顯示行政區與長度；可以選路口', (t) async {
    final log = <Uri>[], app = await model([road], log: log);
    await open(t, app)();
    await t.enterText(find.byType(TextField), '福星路');
    await t.pump(const Duration(milliseconds: 400));
    await t.pumpAndSettle();
    expect(find.textContaining('全長 2.0 公里'), findsOneWidget);
    expect(find.textContaining('臺中市西屯區'), findsOneWidget);
    expect(t.getTopLeft(find.text('福星商店')).dy, lessThan(t.getTopLeft(find.textContaining('全長')).dy));
    await t.tap(find.widgetWithText(TextButton, '路口'));
    await t.pumpAndSettle();
    expect(log.last.queryParameters, containsPair('area', '臺中市西屯區'));
    await t.tap(find.text('福星路與逢甲路路口'));
    await t.pumpAndSettle();
    expect(find.byType(SearchPage), findsNothing);
    expect(app.settings.recents.first.name, '福星路與逢甲路路口');
  });

  testWidgets('門牌排在店家前面；不是同一號會說明', (t) async {
    await open(t, await model([door]))();
    await t.enterText(find.byType(TextField), '福星路103號');
    await t.pump(const Duration(milliseconds: 400));
    await t.pumpAndSettle();
    expect(find.textContaining('沒有這個門牌，這是最接近的'), findsOneWidget);
    expect(t.getTopLeft(find.text('福星路101號')).dy, lessThan(t.getTopLeft(find.text('福星商店')).dy));
  });

  test('舊版伺服器（沒有 kind、area）照常顯示，沒有路口按鈕', () {
    final p = Place.fromRoad({'name': '中山路', 'lat': 24.1, 'lon': 120.6});
    expect((p.name, p.kind, p.icon, p.hasCrossings), ('中山路', '道路', 'road', false));
  });

  testWidgets('路標：出口編號、名稱、方向；字級放大也不會超出', (t) async {
    final s = NavStep.fromJson({'index': 1, 'type': 'straight', 'dir': 'right', 'road': '豐原交流道', 'exit': {'ref': '168', 'name': '豐原交流道'}, 'ref': ['台10線'], 'to': ['豐原', '神岡', '后里'], 'distanceFromPrev': 9544});
    await t.pumpWidget(MaterialApp(home: MediaQuery(data: const MediaQueryData(textScaler: TextScaler.linear(1.6)), child: Scaffold(body: Center(child: SizedBox(width: 320, child: StepTile(s)))))));
    expect(t.takeException(), isNull);
    expect(find.text('出口 168'), findsOneWidget);
    expect(find.text('往 豐原・神岡・后里'), findsOneWidget);
    expect(find.text('靠右走出口'), findsOneWidget);
    expect(maneuverIcon(s), 't_exit_right');
  });

  test('圖示：每個圖案都解析得出來；類別與轉彎用到的都存在', () {
    final box = const Rect.fromLTRB(0, 0, 24, 24);
    final out = [for (final e in uiGlyphs.entries) if (vectorPath(e.value).getBounds() case final b when b.isEmpty && b.longestSide == 0 || b.expandToInclude(box) != box) '${e.key} $b'];
    expect(out, isEmpty);
    for (final k in markerGlyphs.values.nonNulls) {
      expect(uiGlyphs.containsKey(k), isTrue, reason: k);
    }
    for (final k in ['food', 'road', 'crossing', 'door', 'transit', '沒有這類']) {
      expect(uiGlyphs.containsKey(placeIcon(k)), isTrue, reason: k);
    }
    for (final ty in ['start', 'arrive', 'waypoint', 'ferry', 'uturn', 'sharp', 'slight', 'turn', 'straight']) {
      for (final d in ['left', 'right', '']) {
        expect(uiGlyphs.containsKey(maneuverIcon(NavStep(index: 0, type: ty, dir: d))), isTrue, reason: '$ty $d');
      }
    }
  });

  test('App 裡寫死的圖示名稱都存在', () {
    // TwIcon 的名稱是字串，打錯字不會在編譯時發現
    const used = ['locate', 'live', 'clock', 'pin', 'bike', 'bus', 'close', 'work', 'north', 'info', 'pencil', 'walk', 'transit', 'route', 'offline', 'compass', 'next', 'back', 'nolocate', 'warn', 'volume', 'mute', 'swap', 'light', 'repeat', 'gear', 'external', 'server', 'block', 'list', 'hsr'];
    expect(used.where((k) => !uiGlyphs.containsKey(k)), isEmpty);
  });
}
