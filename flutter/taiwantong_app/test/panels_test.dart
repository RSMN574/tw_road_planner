// 面板與畫面：用假的伺服器回應檢查狀態切換、錯誤與重試、競態、導航的重新規劃
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:taiwantong_app/core/geo.dart';
import 'package:taiwantong_app/core/gps_filter.dart';
import 'package:taiwantong_app/core/nav_route.dart';
import 'package:taiwantong_app/core/navigation_engine.dart';
import 'package:taiwantong_app/data/models.dart';
import 'package:taiwantong_app/data/settings.dart';
import 'package:taiwantong_app/services/voice_service.dart';
import 'package:taiwantong_app/state/app_model.dart';
import 'package:taiwantong_app/state/panels.dart';
import 'package:taiwantong_app/theme/app_theme.dart';
import 'package:taiwantong_app/ui/home_page.dart';
import 'package:taiwantong_app/ui/panels/bus_panels.dart';
import 'package:taiwantong_app/ui/panels/nav_panel.dart';
import 'package:taiwantong_app/ui/panels/place_panel.dart';
import 'package:taiwantong_app/ui/panels/plan_panel.dart';
import 'package:taiwantong_app/ui/settings_page.dart';

const here = Place(name: '起點', at: LatLon(24.0, 120.6)), there = Place(name: '終點', at: LatLon(24.02, 120.6), kind: '餐廳');

/// 往北 2 公里、中間右轉一次的路線。
Map<String, dynamic> routeJson({String key = 'fastest', double lon = 120.6, int seconds = 200}) => {
      'key': key, 'label': key == 'fastest' ? '最快' : '最短距離', 'ok': true, 'distanceM': 2212, 'durationS': seconds, 'estimate': '',
      'geometry': [for (var i = 0; i <= 20; i++) [lon, 24.0 + i * 0.001]], 'roads': ['測試路'], 'ways': [{'name': '測試路', 'ref': '', 'highway': 'primary', 'm': 2212}],
      'steps': [{'index': 0, 'type': 'start', 'dir': '', 'road': '測試路', 'distanceFromPrev': 0}, {'index': 10, 'type': 'turn', 'dir': 'right', 'road': '右轉路', 'distanceFromPrev': 1106}, {'index': 20, 'type': 'arrive', 'dir': '', 'road': '', 'distanceFromPrev': 1106}],
      'timing': {'segS': List.filled(20, 10), 'segCls': List.filled(20, 0), 'segKnown': List.filled(20, 1), 'segWay': List.filled(20, 0), 'delays': <Object>[]},
      'speedLimits': {'table': [{'kmh': 50, 'source': 'osm'}], 'seg': List.filled(20, 0)}, 'signals': 3, 'events': <Object>[],
    };
http.Response ok(Object data) => http.Response.bytes(utf8.encode(jsonEncode({'ok': true, 'data': data})), 200);
http.Response err(int status, String code, String msg) => http.Response.bytes(utf8.encode(jsonEncode({'ok': false, 'error': {'code': code, 'message': msg}})), status);
http.Response file(String n) => http.Response.bytes(File('test/fixtures/$n.json').readAsBytesSync(), 200);

Future<AppModel> model(FutureOr<http.Response> Function(http.Request r) f, [Map<String, Object> prefs = const {}]) async {
  SharedPreferences.setMockInitialValues({'server': 'https://x.test/', 'voice': false, ...prefs});
  return AppModel(await AppSettings.load(), client: MockClient((r) async => f(r)));
}

Widget host(AppModel app, PanelModel p, Widget Function() child, {bool dark = false, double textScale = 1}) => MaterialApp(
      theme: AppTheme.light(), darkTheme: AppTheme.dark(), themeMode: dark ? ThemeMode.dark : ThemeMode.light,
      home: MediaQuery(
        data: MediaQueryData(size: const Size(392, 850), padding: const EdgeInsets.only(top: 30, bottom: 16), textScaler: TextScaler.linear(textScale)),
        child: AppScope(model: app, child: Scaffold(body: ListenableBuilder(listenable: p, builder: (_, _) => child()))),
      ),
    );

void phone(WidgetTester t) {
  t.view
    ..physicalSize = const Size(1080, 2340)
    ..devicePixelRatio = 2.75;
  addTearDown(t.view.reset);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    // 測試環境沒有手機外掛：回空值，不讓畫面測試卡在權限或語音
    for (final n in ['flutter_tts', 'flutter.baseflow.com/geolocator', 'taiwantong/platform']) {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(MethodChannel(n), (c) async => switch (c.method) { 'isLocationServiceEnabled' => true, 'checkPermission' => 2, _ => null });
    }
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockStreamHandler(const EventChannel('flutter.baseflow.com/geolocator_updates'), MockStreamHandler.inline(onListen: (_, _) {}));
  });

  test('連線恢復後地圖會重新載入；一直正常就不重載', () async {
    var up = false;
    final app = await model((r) => !up ? throw http.ClientException('x') : r.url.path.endsWith('.mvt') ? http.Response.bytes(const [], 200) : ok({'version': '1'}));
    await app.checkServer();
    expect((app.server, app.mapRevision), (ServerState.offline, 0));
    up = true;
    await app.checkServer();
    expect((app.server, app.mapRevision), (ServerState.ok, 1));
    await app.checkServer();
    expect(app.mapRevision, 1);
    app.dispose();
  });

  test('語音：引擎不認 zh-TW 時改用 zh-CN；都沒有才說不能播', () async {
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    Future<(String?, String?)> run(Set<String> supported) async {
      String? used;
      messenger.setMockMethodCallHandler(const MethodChannel('flutter_tts'), (c) async {
        if (c.method == 'setLanguage') used = c.arguments as String;
        return c.method == 'isLanguageAvailable' ? supported.contains(c.arguments) : 1;
      });
      final v = VoiceService();
      await v.prepare();
      return (used, v.unavailable);
    }

    expect(await run({'zh-TW', 'zh-CN'}), ('zh-TW', null));
    expect(await run({'zh-CN'}), ('zh-CN', null));
    final (used, why) = await run({'en-US'});
    expect(used, isNull);
    expect(why, contains('沒有安裝中文語音'));
  });

  test('每個字元範圍都有字形檔（少一個，原生地圖就有圖磚畫不出來）', () {
    for (var r = 0; r < 0x10000; r += 256) {
      expect(File('assets/glyphs/roboto/$r-${r + 255}.pbf').existsSync(), isTrue, reason: '$r');
    }
  });

  testWidgets('首頁：啟動、伺服器太舊的提示、開面板再返回', (t) async {
    phone(t);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform_views, (c) async => c.method == 'create' ? 1 : null);
    final app = await model((r) => r.url.path.endsWith('.mvt') ? http.Response('{}', 404) : ok({'version': '1'}));
    await t.pumpWidget(MaterialApp(theme: AppTheme.light(), home: AppScope(model: app, child: const HomePage())));
    await t.pump(const Duration(milliseconds: 100));
    await t.pump(const Duration(milliseconds: 100));
    expect(t.takeException(), isNull);
    expect(find.text('要去哪裡？'), findsOneWidget);
    expect(find.text('© OpenStreetMap contributors'), findsOneWidget);
    expect(find.textContaining('伺服器需要更新'), findsOneWidget);
    app.push(PlacePanel(app, there));
    await t.pump(const Duration(milliseconds: 100));
    expect(find.text('要去哪裡？'), findsNothing); // 同一時間只有一個面板
    expect(find.text('規劃路線'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pump(const Duration(milliseconds: 100));
    expect(app.panel, isNull);
    expect(t.takeException(), isNull);
  });

  group('路線規劃', () {
    test('快速切換交通方式：只採用最後一次的結果', () async {
      final gates = <String, Completer<http.Response>>{};
      final app = await model((r) => (gates[r.url.queryParameters['mode']!] = Completer()).future);
      final p = PlanPanel(app, from: here, to: there);
      await pumpEventQueue();
      p.setMode('bike');
      await pumpEventQueue();
      gates['bike']!.complete(ok({'routes': [routeJson(seconds: 500)]}));
      await pumpEventQueue();
      gates['car']!.complete(ok({'routes': [routeJson(seconds: 100)]})); // 較早的請求較晚回來
      await pumpEventQueue();
      expect(p.route!.durationS, 500);
      expect(app.settings.mode, 'bike');
    });

    testWidgets('交通方式列有重機，點了就用 heavy 規劃', (t) async {
      phone(t);
      final sent = <Uri>[];
      final app = await model((r) {
        sent.add(r.url);
        return ok({'routes': [routeJson()]});
      });
      final p = PlanPanel(app, from: here, to: there);
      app.push(p);
      await t.pumpWidget(host(app, p, () => PlanView(p)));
      await t.pumpAndSettle();
      await t.tap(find.text('重機'));
      await t.pumpAndSettle();
      expect(sent.last.queryParameters['mode'], 'heavy');
      expect(app.settings.mode, 'heavy');
      expect(find.textContaining('不走國道'), findsOneWidget);
    });

    test('舊版的重機開關（機車＋heavy）會轉成重機；對調起終點', () async {
      final sent = <Uri>[];
      final app = await model((r) {
        sent.add(r.url);
        return ok({'routes': [routeJson()]});
      }, {'mode': 'moto', 'heavy': true});
      final p = PlanPanel(app, from: here, to: there);
      await pumpEventQueue();
      expect(sent.single.queryParameters['mode'], 'heavy');
      expect(p.swap(), isTrue);
      await pumpEventQueue();
      expect((p.from!.name, p.to!.name), ('終點', '起點'));
      expect(sent.last.queryParameters['from'], there.at.query);
    });

    testWidgets('結果、選擇替代路線、起點不是目前位置時不能直接導航', (t) async {
      phone(t);
      final app = await model((_) => ok({'routes': [routeJson(), routeJson(key: 'shortest', seconds: 300)], 'notes': ['說明']}));
      final p = PlanPanel(app, from: here, to: there);
      app.push(p);
      await t.pumpWidget(host(app, p, () => PlanView(p)));
      await t.pumpAndSettle();
      expect(find.text('3 分'), findsOneWidget);
      expect(find.text('依速限推估，未含路況'), findsNWidgets(2));
      expect(find.text('改從目前位置出發，才能導航'), findsOneWidget);
      expect(find.text('開始導航'), findsNothing);
      await t.tap(find.text('5 分'));
      await t.pumpAndSettle();
      expect(p.route!.key, 'shortest');
    });

    testWidgets('失敗時顯示伺服器說明，按重試後成功', (t) async {
      phone(t);
      var n = 0;
      final app = await model((_) => n++ == 0 ? err(504, 'TIMEOUT', '計算逾時') : ok({'routes': [routeJson()]}));
      final p = PlanPanel(app, from: here, to: there);
      app.push(p);
      await t.pumpWidget(host(app, p, () => PlanView(p)));
      await t.pumpAndSettle();
      expect(find.text('計算逾時'), findsOneWidget);
      await t.tap(find.text('重試'));
      await t.pumpAndSettle();
      expect(find.text('3 分'), findsOneWidget);
    });

    testWidgets('大眾運輸資料載入中：說明並自動再試', (t) async {
      phone(t);
      var n = 0;
      final app = await model((_) => n++ == 0 ? err(503, 'TRANSIT_LOADING', '載入中') : file('transit_plan_bus'), {'mode': 'transit'});
      final p = PlanPanel(app, from: here, to: there);
      app.push(p);
      await t.pumpWidget(host(app, p, () => PlanView(p)));
      await t.pump();
      await t.pump();
      expect(find.textContaining('完成後會自動顯示'), findsOneWidget);
      await t.pump(const Duration(seconds: 21));
      await t.pumpAndSettle();
      expect(find.text('09:01 → 09:51'), findsOneWidget);
      expect(find.text('含推估時間'), findsWidgets);
    });

    testWidgets('沒有定位：說明原因，不會用假的起點規劃', (t) async {
      phone(t);
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('flutter.baseflow.com/geolocator'), (c) async => c.method == 'isLocationServiceEnabled' ? false : null);
      var calls = 0;
      final app = await model((_) {
        calls++;
        return ok({});
      });
      final p = PlanPanel(app, to: there);
      app.push(p);
      await t.pumpWidget(host(app, p, () => PlanView(p)));
      await t.pumpAndSettle();
      expect(find.text('手機的定位功能沒有開啟'), findsOneWidget);
      expect(calls, 0);
    });
  });

  testWidgets('方案詳情：各段、推估標示、候車', (t) async {
    phone(t);
    final app = await model((_) => file('transit_plan_bus'));
    final it = (await t.runAsync(() => app.api.transitPlan(here.at, there.at, modes: {'bus'})))!.itineraries.first;
    final p = ItineraryPanel(app, itinerary: it, fromName: '目前位置', to: there);
    app.push(p);
    await t.pumpWidget(host(app, p, () => ItineraryView(p)));
    await t.pumpAndSettle();
    expect(find.text('302'), findsOneWidget);
    expect(find.text('推估'), findsWidgets);
    await t.drag(find.byType(CustomScrollView), const Offset(0, -600));
    await t.pumpAndSettle();
    expect(find.textContaining('候車 1 分'), findsOneWidget);
  });

  testWidgets('YouBike：方案標籤、全程騎車、借還車站與即時車輛數', (t) async {
    phone(t);
    final app = await model((_) => file('transit_plan_bike'), {'mode': 'transit'});
    final plan = PlanPanel(app, from: here, to: there);
    app.push(plan);
    await t.pumpWidget(host(app, plan, () => PlanView(plan)));
    await t.pumpAndSettle();
    expect(find.textContaining('全程 YouBike'), findsOneWidget);
    await t.drag(find.byType(CustomScrollView), const Offset(0, -400));
    await t.pumpAndSettle();
    expect(find.text('含 YouBike'), findsOneWidget);
    final p = ItineraryPanel(app, itinerary: plan.transit!.value!.itineraries.first, fromName: '目前位置', to: there);
    app.push(p);
    await t.pumpWidget(host(app, p, () => ItineraryView(p)));
    await t.pumpAndSettle();
    expect(find.textContaining('借車'), findsOneWidget);
    expect(find.text('現在可借 7 輛、可還 18 位'), findsOneWidget);
  });

  testWidgets('站牌：載入失敗可重試；更新失敗時保留上一次的資料', (t) async {
    phone(t);
    var n = 0;
    final app = await model((_) => switch (n++) { 0 => err(503, 'X', '資料載入中'), 1 => file('transit_stop'), _ => err(502, 'Y', 'TDX 沒有回應') });
    final p = StopPanel(app, uid: 'TXG444', name: '逢甲大學(福星路)', at: there.at);
    app.push(p);
    await t.pumpWidget(host(app, p, () => StopView(p)));
    await t.pumpAndSettle();
    expect(find.text('資料載入中'), findsOneWidget);
    await t.tap(find.text('重試'));
    await t.pumpAndSettle();
    expect(find.textContaining('10 條路線'), findsOneWidget);
    await p.load();
    await t.pumpAndSettle();
    expect(find.textContaining('更新失敗：TDX 沒有回應'), findsOneWidget);
    expect(find.textContaining('10 條路線'), findsOneWidget);
    app.closeAll(); // 停止定時更新
  });

  testWidgets('地點：沒有定位時不顯示距離；面板返回順序', (t) async {
    phone(t);
    final app = await model((_) => ok({'name': '測試路'}));
    final p = PlacePanel(app, there);
    app.push(p);
    await t.pumpWidget(host(app, p, () => PlaceView(p)));
    await t.pumpAndSettle();
    expect(find.textContaining('直線'), findsNothing);
    expect(find.text('靠近測試路'), findsOneWidget);
    app.location.add(RawFix(lat: 24.0, lon: 120.6, accuracy: 5, timestamp: DateTime.now().millisecondsSinceEpoch.toDouble()));
    await t.pumpAndSettle();
    expect(find.text('直線 2.2 公里'), findsOneWidget);
    app.push(PlacePanel(app, here));
    expect(app.canGoBack, isTrue);
    app.pop();
    expect(app.panel, p);
    app.pop();
    expect(app.panel, isNull);
    expect(app.pop(), isFalse);
  });

  group('導航', () {
    RawFix fix(double lat, double lon, int sec) => RawFix(lat: lat, lon: lon, accuracy: 5, speed: 11, heading: 0, timestamp: 1e12 + sec * 1000);

    testWidgets('進度、偏航後重新規劃、抵達', (t) async {
      phone(t);
      final sent = <Uri>[];
      final app = await model((r) {
        sent.add(r.url);
        return ok({'routes': [routeJson(lon: 120.603)]});
      });
      final p = NavPanel(app, route: NavRoute.fromJson(routeJson()), to: there, mode: 'car');
      app.push(p);
      await t.pumpWidget(host(app, p, () => NavView(p)));
      var sec = 0;
      for (var i = 0; i < 30; i++) {
        app.location.add(fix(24.0 + i * 0.0001, 120.6, sec++));
      }
      await t.pump();
      expect(p.state.s, greaterThan(250));
      expect(find.textContaining('右轉　右轉路'), findsOneWidget);
      expect(find.text('50'), findsOneWidget); // 速限
      // 往東偏 300 公尺
      for (var i = 0; i < 25; i++) {
        app.location.add(fix(24.003 + i * 0.0001, 120.6 + (i * 0.0002).clamp(0, 0.003), sec++));
      }
      await t.pump();
      await t.pump();
      expect(sent, hasLength(1));
      expect(sent.single.queryParameters['to'], there.at.query);
      expect(p.session.routeVersion, 1);
      expect(p.state.status, NavStatus.navigating);
      for (var i = 0; i < 150; i++) {
        app.location.add(fix(24.0055 + i * 0.0001, 120.603, sec++));
      }
      await t.pump();
      expect(p.state.status, NavStatus.arrived);
      expect(find.text('已抵達目的地'), findsOneWidget);
      await t.tap(find.text('完成'));
      await t.pump();
      expect(app.panel, isNull);
    });

    testWidgets('重新規劃失敗：顯示原因，冷卻後再試', (t) async {
      phone(t);
      var n = 0;
      final app = await model((_) => n++ == 0 ? err(503, 'BUSY', '伺服器忙碌中') : ok({'routes': [routeJson(lon: 120.603)]}));
      final p = NavPanel(app, route: NavRoute.fromJson(routeJson()), to: there, mode: 'car');
      app.push(p);
      await t.pumpWidget(host(app, p, () => NavView(p)));
      var sec = 0;
      Future<void> drive(int count) async {
        for (var i = 0; i < count; i++, sec++) {
          app.location.add(fix(24.001 + sec * 0.0001, 120.603, sec));
          await t.pump();
        }
      }

      await drive(12);
      expect(find.text('伺服器忙碌中'), findsOneWidget);
      await drive(20);
      expect(n, 2);
      expect(p.state.status, NavStatus.navigating);
      app.closeAll();
      await t.pump();
    });

    testWidgets('一段時間沒有定位：顯示訊號中斷', (t) async {
      phone(t);
      final app = await model((_) => ok({}));
      final p = NavPanel(app, route: NavRoute.fromJson(routeJson()), to: there, mode: 'car');
      app.push(p);
      await t.pumpWidget(host(app, p, () => NavView(p)));
      app.location.add(fix(24.001, 120.6, 0));
      await t.pump();
      expect(find.textContaining('GPS 訊號中斷'), findsNothing);
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 7300)));
      await t.pump(const Duration(seconds: 2));
      expect(find.textContaining('GPS 訊號中斷'), findsOneWidget);
      app.closeAll();
      await t.pump();
    });
  });

  testWidgets('設定頁：選地圖樣式與標記外形會記住', (t) async {
    phone(t);
    final app = await model((r) => ok({}));
    await t.pumpWidget(MaterialApp(theme: AppTheme.light(), home: AppScope(model: app, child: const SettingsPage())));
    for (final label in ['復古', '圖釘']) {
      await t.scrollUntilVisible(find.text(label), 120, scrollable: find.byType(Scrollable).first);
      await t.pumpAndSettle();
      await t.tap(find.text(label));
      await t.pumpAndSettle();
    }
    final again = await AppSettings.load();
    expect([again.mapStyle, again.markerShape], ['retro', 'pushpin']);
  });

  testWidgets('字級放大 1.6 倍、深色：各面板不會溢出', (t) async {
    phone(t);
    final app = await model((r) => switch (r.url.path) { final x when x.contains('osm/route') => ok({'routes': [routeJson(), routeJson(key: 'shortest')]}), final x when x.contains('transit/stop') => file('transit_stop'), final x when x.contains('transit/plan') => file('transit_plan_rail'), _ => ok({}) });
    app.location.add(RawFix(lat: 24.0, lon: 120.6, accuracy: 5, timestamp: DateTime.now().millisecondsSinceEpoch.toDouble()));
    for (final (p, view) in <(PanelModel, Widget Function(PanelModel))>[
      (PlacePanel(app, there), (p) => PlaceView(p as PlacePanel)), (PlanPanel(app, to: there), (p) => PlanView(p as PlanPanel)), (PlanPanel(app, to: there)..setMode('transit'), (p) => PlanView(p as PlanPanel)),
      (StopPanel(app, uid: 'a', name: '很長很長很長很長很長很長的站牌名稱(專用道)', at: there.at), (p) => StopView(p as StopPanel)), (NavPanel(app, route: NavRoute.fromJson(routeJson()), to: there, mode: 'car'), (p) => NavView(p as NavPanel)),
    ]) {
      app.push(p);
      await t.pumpWidget(host(app, p, () => view(p), dark: true, textScale: 1.6));
      await t.pump(const Duration(seconds: 1));
      expect(t.takeException(), isNull, reason: '${p.runtimeType}');
      app.closeAll();
      await t.pumpWidget(const SizedBox());
      await t.pump(const Duration(seconds: 1));
    }
  });
}
