import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/painting.dart' show Color;
import 'package:flutter_test/flutter_test.dart';
import 'package:taiwantong_maps/google_maps_compat.dart';
import 'package:taiwantong_maps/src/bridge.dart';
import 'package:taiwantong_maps/src/map.dart' show dispatchMapEvent, initArgs;

/// 從 runJavaScript 的字串取出送給地圖頁的訊息
Map<String, dynamic> decodeJs(String js) {
  final m = RegExp(r'handle\((.*)\);$').firstMatch(js)!;
  return jsonDecode(jsonDecode(m.group(1)!) as String) as Map<String, dynamic>;
}

void main() {
  group('型別與 JSON（地圖頁的格式）', () {
    test('Marker：位置、資訊視窗、顏色、圓點圖示', () {
      final j = Marker(markerId: const MarkerId('a'), position: const LatLng(25.0478, 121.517), infoWindow: const InfoWindow(title: '台北車站', snippet: '台鐵'), icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueGreen), zIndex: 2).toJson();
      expect(j['id'], 'a');
      expect(j['position'], {'lat': 25.0478, 'lng': 121.517});
      expect(j['infoWindow'], {'title': '台北車站', 'snippet': '台鐵'});
      expect(j['color'], startsWith('#'));
      expect(Marker(markerId: const MarkerId('b'), icon: BitmapDescriptor.circle(radius: 8, color: const Color(0xFF34A853))).toJson()['icon'], {'circle': {'radius': 8.0, 'color': '#34A853'}});
      expect(const Marker(markerId: MarkerId('c')).toJson().containsKey('icon'), isFalse);
    });
    test('Polyline／Polygon／Circle：顏色拆成 #RRGGBB＋透明度', () {
      final p = const Polyline(polylineId: PolylineId('p'), points: [LatLng(24, 120), LatLng(25, 121)], color: Color(0x80FF0000), width: 5).toJson();
      expect(p['color'], '#FF0000');
      expect((p['opacity'] as double), closeTo(0.5, 0.01));
      expect((p['points'] as List).length, 2);
      final g = const Polygon(polygonId: PolygonId('g'), points: [LatLng(0, 0), LatLng(0, 1), LatLng(1, 1)], fillColor: Color(0x4000FF00)).toJson();
      expect(g['fillColor'], '#00FF00');
      expect(const Circle(circleId: CircleId('c'), center: LatLng(25, 121), radius: 300).toJson()['radius'], 300.0);
    });
    test('CameraUpdate 工廠方法與 google_maps_flutter 相同', () {
      expect(CameraUpdate.newLatLngZoom(const LatLng(25, 121), 15).toJson(), {'target': {'lat': 25.0, 'lng': 121.0}, 'zoom': 15.0});
      expect(CameraUpdate.zoomIn().toJson(), {'zoomBy': 1});
      expect(CameraUpdate.newLatLngBounds(LatLngBounds(southwest: const LatLng(24, 120), northeast: const LatLng(25, 121)), 40).toJson()['padding'], 40.0);
    });
    test('相同內容的物件相等（用來判斷要不要重送）', () {
      expect(const Marker(markerId: MarkerId('a'), position: LatLng(1, 2)), const Marker(markerId: MarkerId('a'), position: LatLng(1, 2)));
      expect(const Marker(markerId: MarkerId('a'), position: LatLng(1, 2)) == const Marker(markerId: MarkerId('a'), position: LatLng(1, 3)), isFalse);
    });
    test('google_maps_compat：GoogleMap、GoogleMapController 是別名', () {
      expect(GoogleMap, TaiwantongMap);
      expect(GoogleMapController, TaiwantongMapController);
    });
  });

  group('樣式、圖標與規劃', () {
    test('內建圖標：類別、外形、顏色；沒設定的欄位不送', () {
      expect(BitmapDescriptor.preset(MarkerPreset.food).toJson(), {'preset': 'food', 'shape': 'pin'});
      expect(BitmapDescriptor.preset(MarkerPreset.metro, shape: MarkerShape.bubble, color: const Color(0xFFE3002C), label: '紅', selected: true, scale: 1.5).toJson(),
          {'preset': 'metro', 'shape': 'bubble', 'color': '#E3002C', 'label': '紅', 'selected': true, 'scale': 1.5});
    });
    test('類別、外形、樣式的名稱和 JavaScript SDK 相同', () {
      final js = File('../../sdk/v1/maps.js').readAsStringSync();
      for (final n in [...MarkerPreset.values.map((e) => e.name), ...MarkerShape.values.map((e) => e.name), ...TaiwantongMapStyle.values.where((e) => e != TaiwantongMapStyle.auto).map((e) => e.name)]) {
        expect(js, matches(RegExp('\\b$n: ')), reason: n);
      }
    });
    test('車輛圖標：名稱和 JavaScript SDK 相同；方向改變時標記會更新', () {
      final js = File('../../sdk/v1/maps.js').readAsStringSync(), i = js.indexOf('const VEHICLE_ICONS'), block = js.substring(i, js.indexOf('\n  };', i) + 1);
      final names = RegExp(r'"?(\w+)"?: ?\{ ?"?label').allMatches(block).map((m) => m[1]).toSet();
      expect(VehicleIcon.values.map((e) => e.name).toSet(), names);
      expect(BitmapDescriptor.vehicle(VehicleIcon.taxi, size: 48).toJson(), {'vehicle': 'taxi', 'vehicleSize': 48.0});
      final m = Marker(markerId: const MarkerId('a'), position: const LatLng(25, 121), icon: BitmapDescriptor.vehicle(VehicleIcon.bus)), r = m.copyWith(rotationParam: 90);
      expect(m.toJson().containsKey('rotation'), isFalse);
      expect(r.toJson()['rotation'], 90.0);
      expect(r, isNot(m));
    });
    test('initArgs 帶樣式；重機有自己的代碼；點替代路線會通知', () {
      int? picked;
      final w = TaiwantongMap(serverUrl: 'http://x', initialCameraPosition: const CameraPosition(target: LatLng(25, 121)), mapStyle: TaiwantongMapStyle.retro, onRouteSelected: (i) => picked = i);
      expect(initArgs(w)['mapStyle'], 'retro');
      dispatchMapEvent(w, 'routeSelected', {'index': 2});
      expect(picked, 2);
      expect(TravelMode.heavyMotorcycle.json, 'HEAVY_MOTORCYCLE');
    });
    test('plan：送出的參數與解析（含失敗的方式、分段）', () async {
      late MapBridge b;
      Map<String, dynamic>? sent;
      b = MapBridge(runJs: (js) async {
        sent = decodeJs(js);
        scheduleMicrotask(() => b.handleMessage(jsonEncode({'event': 'response', 'id': sent!['id'], 'result': [
              {'travelMode': 'TRANSIT', 'name': '大眾運輸', 'status': 'OK', 'message': '', 'best': 0, 'routes': [{'points': [], 'distanceM': 20000, 'durationS': 3000, 'summary': '淡水信義線', 'departAt': '2026-12-28T10:00:00+08:00', 'steps': [{'instructions': '搭乘', 'travelMode': 'TRANSIT', 'line': '淡水信義線', 'color': '#E3002C'}]}]},
              {'travelMode': 'WALKING', 'name': '步行', 'status': 'ZERO_RESULTS', 'message': '找不到路線', 'best': null, 'routes': []},
            ]})));
      }, onEvent: (e, d) {});
      b.handleMessage('{"event":"ready"}');
      final r = await TaiwantongMapController.internal(b, 0).plan(origin: const LatLng(25.04, 121.51), destination: const LatLng(25.175, 121.45), modes: [TravelMode.transit, TravelMode.walking], bike: false);
      expect(sent!['method'], 'plan');
      expect(sent!['args']['modes'], ['TRANSIT', 'WALKING']);
      expect(r.first.best!.durationSeconds, 3000);
      expect(r.first.best!.departAt, DateTime.utc(2026, 12, 28, 2));
      expect(r.first.best!.steps.single.line, '淡水信義線');
      expect([r.last.ok, r.last.best, r.last.message], [false, null, '找不到路線']);
    });
  });

  group('MapBridge（App ↔ 地圖頁）', () {
    late List<String> sent;
    late List<String> events;
    late MapBridge b;
    setUp(() {
      sent = [];
      events = [];
      b = MapBridge(runJs: (js) async => sent.add(js), onEvent: (e, d) => events.add(e), timeout: const Duration(milliseconds: 200));
    });
    test('ready 之前的指令排隊，ready 之後依序送出', () {
      b.notify('setMarkers', {'markers': []});
      expect(sent, isEmpty);
      b.handleMessage('{"event":"ready","sdk":"1.0.0"}');
      expect(events, ['ready']);
      expect(sent.length, 1);
      expect(decodeJs(sent.single)['method'], 'setMarkers');
    });
    test('invoke：依 id 對應回應；錯誤變成例外', () async {
      b.handleMessage('{"event":"ready"}');
      final f = b.invoke('getZoomLevel');
      final id = decodeJs(sent.last)['id'];
      b.handleMessage(jsonEncode({'event': 'response', 'id': id, 'result': 14.5}));
      expect(await f, 14.5);
      final g = b.invoke('nope');
      b.handleMessage(jsonEncode({'event': 'response', 'id': decodeJs(sent.last)['id'], 'error': '不支援的方法：nope'}));
      await expectLater(g, throwsA(isA<MapBridgeException>()));
    });
    test('地圖頁沒有回應 → 逾時', () async {
      b.handleMessage('{"event":"ready"}');
      await expectLater(b.invoke('getVisibleRegion'), throwsA(isA<TimeoutException>()));
    });
    test('壞掉的訊息不會讓 App 出錯；dispose 後的請求失敗', () async {
      b.handleMessage('not json');
      b.handleMessage('[1,2]');
      b.dispose();
      await expectLater(b.invoke('getZoomLevel'), throwsA(isA<StateError>()));
    });
    test('頁面重新載入（reset）：之後的指令重新排隊', () {
      b.handleMessage('{"event":"ready"}');
      b.reset();
      b.notify('setCircles');
      expect(sent, isEmpty);
    });
  });

  group('Controller 與事件', () {
    test('controller 方法送出正確的指令並解析回應', () async {
      final sent = <String>[];
      late MapBridge b;
      b = MapBridge(runJs: (js) async {
        sent.add(js);
        final m = decodeJs(js);
        final r = m['method'] == 'getVisibleRegion' ? {'southwest': {'lat': 24.1, 'lng': 120.6}, 'northeast': {'lat': 24.2, 'lng': 120.7}} : m['method'] == 'route' ? [{'points': [{'lat': 24.1, 'lng': 120.6}, {'lat': 24.2, 'lng': 120.7}], 'distanceM': 8313, 'durationS': 1800, 'summary': '臺灣大道', 'steps': []}] : null;
        scheduleMicrotask(() => b.handleMessage(jsonEncode({'event': 'response', 'id': m['id'], 'result': r})));
      }, onEvent: (e, d) {});
      b.handleMessage('{"event":"ready"}');
      final c = TaiwantongMapController.internal(b, 0);
      final region = await c.getVisibleRegion();
      expect(region.northeast, const LatLng(24.2, 120.7));
      await c.animateCamera(CameraUpdate.newLatLngZoom(const LatLng(25, 121), 16));
      expect(decodeJs(sent[1])['method'], 'animateCamera');
      final routes = await c.route(origin: const LatLng(24.1, 120.6), destination: const LatLng(24.2, 120.7), travelMode: TravelMode.twoWheeler);
      expect(routes.single.distanceMeters, 8313);
      expect(decodeJs(sent.last)['args']['travelMode'], 'TWO_WHEELER');
    });
    test('事件交給對應的回呼（標記、資訊視窗、地圖點擊、相機）', () {
      final log = <String>[];
      final w = TaiwantongMap(
        serverUrl: 'http://x',
        initialCameraPosition: const CameraPosition(target: LatLng(25, 121), zoom: 15),
        markers: {Marker(markerId: const MarkerId('m'), onTap: () => log.add('marker'), infoWindow: InfoWindow(title: 't', onTap: () => log.add('info')), onDragEnd: (p) => log.add('drag ${p.latitude}'))},
        polylines: {Polyline(polylineId: const PolylineId('p'), onTap: () => log.add('line'))},
        onTap: (p) => log.add('tap ${p.latitude}'),
        onCameraMove: (c) => log.add('move ${c.zoom}'),
        onCameraIdle: () => log.add('idle'),
      );
      dispatchMapEvent(w, 'markerTap', {'markerId': 'm'});
      dispatchMapEvent(w, 'infoWindowTap', {'markerId': 'm'});
      dispatchMapEvent(w, 'markerDragEnd', {'markerId': 'm', 'position': {'lat': 24.5, 'lng': 121}});
      dispatchMapEvent(w, 'polylineTap', {'polylineId': 'p'});
      dispatchMapEvent(w, 'tap', {'latLng': {'lat': 25.1, 'lng': 121.2}});
      dispatchMapEvent(w, 'cameraMove', {'position': {'target': {'lat': 25, 'lng': 121}, 'zoom': 14}});
      dispatchMapEvent(w, 'cameraIdle', {});
      dispatchMapEvent(w, 'markerTap', {'markerId': 'unknown'});
      expect(log, ['marker', 'info', 'drag 24.5', 'line', 'tap 25.1', 'move 14.0', 'idle']);
      expect(initArgs(w), containsPair('zoom', 15.0));
      expect(initArgs(w).containsKey('minZoom'), isFalse);
    });
  });
}
