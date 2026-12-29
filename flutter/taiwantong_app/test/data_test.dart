// 資料層：用真實伺服器回應（2026-12-23 擷取，線形已縮短）檢查解析；錯誤訊息；設定
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:taiwantong_app/core/geo.dart';
import 'package:taiwantong_app/data/api.dart';
import 'package:taiwantong_app/data/models.dart';
import 'package:taiwantong_app/data/settings.dart';
import 'package:taiwantong_app/map/map_handle.dart';
import 'package:taiwantong_app/map/glyphs.g.dart';
import 'package:taiwantong_app/map/map_icons.dart';
import 'package:taiwantong_app/map/map_palettes.g.dart';
import 'package:taiwantong_app/map/map_style.dart';
import 'package:taiwantong_app/ui/format.dart';
import 'package:taiwantong_app/ui/search_page.dart';

Api fixture(String name) => Api('https://x.test/map/', client: MockClient((_) async => http.Response.bytes(File('test/fixtures/$name.json').readAsBytesSync(), 200)));
Api reply(int status, String body, [Map<String, String> headers = const {}]) => Api('https://x.test/', client: MockClient((_) async => http.Response.bytes(utf8.encode(body), status, headers: headers)));
Matcher apiError(String code, Object message) => throwsA(isA<ApiException>().having((e) => e.code, 'code', code).having((e) => e.message, 'message', message));
const a = LatLon(24.1369, 120.685), b = LatLon(24.1783, 120.646);

void main() {
  group('大眾運輸', () {
    test('公車方案：時間、推估、候車、直線線形', () async {
      final r = await fixture('transit_plan_bus').transitPlan(a, b, modes: {'bus'});
      final i = r.itineraries.first;
      expect((fmtClock(i.departAt), fmtClock(i.arriveAt)), ('09:01', '09:51'));
      expect(i.estimated, isTrue);
      expect(i.fareTotal, isNull);
      expect(i.legs.map((l) => l.type), ['WALK', 'BUS_RIDE', 'WALK', 'WAIT', 'BUS_RIDE', 'WALK']);
      expect(i.legs[1].routeName, '302');
      expect(i.legs[1].straightLine, isTrue);
      expect(i.legs[3].from.name, '秋紅谷(專用道)');
      expect(i.legs[1].stopList, hasLength(16));
    });
    test('YouBike 接駁：借還車站、騎車距離、即時車輛數；全程騎車', () async {
      final r = await fixture('transit_plan_bike').transitPlan(a, b, modes: {'bus', 'bike'});
      final i = r.itineraries.first, l = i.legs.singleWhere((l) => l.isBike);
      expect((l.from.name, l.to.name), ('YouBike 文華路86巷文華路口', 'YouBike 新光/遠百'));
      expect(i.bikeM, l.distanceM);
      expect((l.bikeLive!.bikes, l.bikeLive!.docks), (7, 18));
      expect(l.coords.length, greaterThan(2));
      expect(r.bikeOnly!.live!.bikes, 12);
    });
    test('台鐵轉高鐵：車次、票價', () async {
      final r = await fixture('transit_plan_rail').transitPlan(a, b, modes: {'tra'});
      final i = r.itineraries.first, rides = i.legs.where((l) => l.isRide).toList();
      expect((i.fareTotal, i.fareComplete), (722, true));
      expect(rides.map((l) => l.trainNo), ['2131', '0112']);
      expect(rides.first.fare, 22);
      expect(rides.last.estimated, isFalse);
    });
    test('站牌到站：狀態與排序', () async {
      final v = await fixture('transit_stop').stopBoard('TXG444');
      expect(v.stop.name, '逢甲大學(福星路)');
      expect(v.routes, isNotEmpty);
      final r = v.routes.firstWhere((x) => x.name == '25');
      expect(r.state, 'notDeparted');
      expect(r.nextBus, isNotNull);
      expect(r.next.first.estimated, isTrue);
      expect(v.routes.firstWhere((x) => x.name == '5').freqMin, (45, 60));
    });
    test('即時車輛', () async {
      final v = await fixture('transit_vehicles').liveRoute('TXG5|1');
      expect(v.coords.length, greaterThan(1));
      expect(v.buses.first.nextStop, '中央健保署(惠中路)');
    });
    test('出發時間用台北時間送出', () async {
      late Uri sent;
      final api = Api('https://x.test/map/', client: MockClient((r) async {
        sent = r.url;
        return http.Response('{"ok":true,"data":{"itineraries":[]}}', 200);
      }));
      await api.transitPlan(a, b, departTaipei: DateTime(2026, 1, 2, 3, 4), modes: {'bus', 'tra'});
      expect(sent.path, '/map/api/v1/transit/plan');
      expect(sent.queryParameters, containsPair('depart', '2026-01-02T03:04'));
      expect(sent.queryParameters['from'], '24.136900,120.685000');
    });
  });

  group('錯誤', () {
    test('用伺服器的中文說明與代碼', () => expect(reply(503, '{"ok":false,"error":{"code":"TRANSIT_LOADING","message":"大眾運輸資料載入中"}}', {'retry-after': '30'}).get('x'), throwsA(isA<ApiException>().having((e) => (e.code, e.message, e.retryAfterS), '', ('TRANSIT_LOADING', '大眾運輸資料載入中', 30)))));
    test('反向代理的 HTML 錯誤頁', () => expect(reply(520, '<html>').get('x'), apiError('HTTP_520', contains('暫時無法使用'))));
    test('200 但不是 JSON', () => expect(reply(200, '<html>').get('x'), apiError('HTTP_200', contains('無法辨識'))));
    test('沒有網路', () => expect(Api('https://x.test/', client: MockClient((_) => throw const SocketException('x'))).get('x'), apiError('OFFLINE', contains('網路'))));
    test('舊版伺服器沒有向量圖磚', () async {
      expect(await reply(404, '{}').hasVectorTiles(), isFalse);
      expect(await reply(200, '').hasVectorTiles(), isTrue);
    });
  });

  group('設定', () {
    test('伺服器網址整理', () {
      expect(AppSettings.normalizeServer(' rsmn574.com/map '), 'https://rsmn574.com/map/');
      expect(AppSettings.normalizeServer('http://192.168.1.2:8080'), 'http://192.168.1.2:8080/');
      expect(AppSettings.normalizeServer('https://a.b/map/?x=1#y'), 'https://a.b/map/');
      for (final bad in ['', 'ftp://a.b', 'javascript:alert(1)', 'https://']) {
        expect(AppSettings.normalizeServer(bad), isNull, reason: bad);
      }
    });
    test('收藏、最近、家：存起來再讀回', () async {
      SharedPreferences.setMockInitialValues({});
      final s = await AppSettings.load(), p = const Place(name: '台中車站', at: a, id: 'n1');
      s
        ..setHome(p)
        ..toggleFavorite(p)
        ..addRecent(p)
        ..addRecent(const Place(name: '乙', at: b))
        ..addRecent(p);
      final r = await AppSettings.load();
      expect(r.home!.name, '台中車站');
      expect(r.isFavorite(p), isTrue);
      expect(r.recents.map((x) => x.name), ['台中車站', '乙']);
      r.toggleFavorite(p);
      expect(r.favorites, isEmpty);
    });
    test('內容壞掉時當成沒有', () async {
      SharedPreferences.setMockInitialValues({'recents': '{oops', 'home': '[{"name":"x"}]', 'theme': 'nope'});
      final s = await AppSettings.load();
      expect(s.recents, isEmpty);
      expect(s.home, isNull);
    });
  });

  test('座標輸入', () {
    expect(parseLatLon('24.15, 120.67'), const LatLon(24.15, 120.67));
    expect(parseLatLon('120.67 24.15'), const LatLon(24.15, 120.67));
    expect(parseLatLon('35.6,139.7'), isNull);
    expect(parseLatLon('五權路 57'), isNull);
  });

  test('距離與時間格式', () {
    expect([fmtDist(43), fmtDist(948), fmtDist(951), fmtDist(12340), fmtDist(163000)], ['45 公尺', '950 公尺', '1.0 公里', '12.3 公里', '163 公里']);
    expect([fmtDuration(20), fmtDuration(600), fmtDuration(3600), fmtDuration(5400)], ['不到 1 分', '10 分', '1 小時', '1 小時 30 分']);
    expect([fmtArrival(30), fmtArrival(200)], ['即將進站', '3 分']);
  });

  test('地圖樣式：每個圖層的來源都存在、id 不重複、有 App 的資料來源', () {
    expect(mapPalettes.length, greaterThanOrEqualTo(8));
    for (final style in mapPalettes.keys) {
      final j = jsonDecode(buildMapStyle(tiles: 'https://x.test/{z}/{x}/{y}.mvt', style: style)) as Map, src = (j['sources'] as Map).keys.toSet(), layers = (j['layers'] as List).cast<Map>();
      expect(src, containsAll(MapSources.all));
      expect(layers.map((l) => l['id']).toSet(), hasLength(layers.length));
      for (final l in layers.skip(1)) {
        expect(src, contains(l['source']), reason: '${l['id']}');
      }
    }
  });

  test('地圖樣式：自動依深淺色，名稱不認得時不會壞；換標記外形會重新載入', () {
    expect([resolveMapStyle('auto', dark: false), resolveMapStyle('auto', dark: true), resolveMapStyle('retro', dark: true), resolveMapStyle('沒有這個', dark: false)], ['standard', 'dark', 'retro', 'standard']);
    expect(buildMapStyle(tiles: 't', style: 'retro', tag: 'pin'), isNot(buildMapStyle(tiles: 't', style: 'retro', tag: 'bubble')));
  });

  testWidgets('標記：每個類別都有圖案，三種外形都畫得出來', (tester) async {
    expect(markerGlyphs.keys.toSet(), markerColors.keys.toSet());
    expect([placeMarker('food'), placeMarker('food', small: true), placeMarker('沒有這類')], ['pin-food', 'poi-food', 'pin-pin']);
    await tester.runAsync(() async {
      for (final shape in MarkerShape.values) {
        final icons = await MapIcons.load(1, shape);
        expect(icons.keys, containsAll(['pin-pin', 'pin-to', 'poi-food', 'st-train', 'st-metro']));
        expect(icons.values.every((b) => b.length > 100), isTrue);
      }
    });
  });

  test('縮放層級：512 像素圖磚，赤道 z0 的一張圖磚寬 40075 公里', () {
    expect(zoomForWidth(40075016.686 / 1024, 512, 0), closeTo(10, 1e-9));
  });
}
