// 導航核心和網頁版（js/）逐筆比對。資料由 tools/flutter-nav-golden.mjs 產生
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:taiwantong_app/core/gps_filter.dart';
import 'package:taiwantong_app/core/nav_camera.dart';
import 'package:taiwantong_app/core/nav_route.dart';
import 'package:taiwantong_app/core/navigation_engine.dart';
import 'package:taiwantong_app/core/speed_meter.dart';
import 'package:taiwantong_app/core/voice.dart';

const _events = {
  'step-passed': 'stepPassed', 'reroute-request': 'rerouteRequest', 'back-on-route': 'backOnRoute', 'reroute-failed': 'rerouteFailed',
};

void main() {
  final cases = (jsonDecode(File('test/golden/nav.json').readAsStringSync()) as Map)['cases'] as List;
  for (final c in cases.cast<Map<String, dynamic>>()) {
    test('和網頁版一致：${c['name']}', () {
      final mode = c['vk'] as String, route = NavRoute.fromJson(c['route'] as Map<String, dynamic>);
      final reroute = c['reroute'] == null ? null : NavRoute.fromJson(c['reroute'] as Map<String, dynamic>);
      final fixes = (c['fixes'] as List).cast<Map<String, dynamic>>(), out = (c['out'] as List).cast<Map<String, dynamic>>();
      final filter = GpsFilter(), meter = SpeedMeter(), camera = NavCamera(mode: mode);
      final engine = NavigationEngine(now: () => (fixes.first['timestamp'] as num).toDouble());
      final events = <List<Object>>[], spoken = <Announcement>[];
      final voice = Announcer(spoken.add, mode: mode);
      var i = 0, pending = false;
      engine.addListener((e, s, passed) {
        if (e != NavEvent.update) events.add([i, e.name]);
        if (e == NavEvent.rerouteRequest) pending = true;
        voice.onNav(e, s, passed);
      });
      engine.start(route);
      double? d(Object? v) => (v as num?)?.toDouble();
      for (; i < fixes.length; i++) {
        final f = fixes[i], want = out[i];
        final r = filter.process(RawFix(lat: d(f['lat'])!, lon: d(f['lon'])!, accuracy: d(f['accuracy']), speed: d(f['speed']), heading: d(f['heading']), timestamp: d(f['timestamp'])!));
        expect(r.reason, want['reject'], reason: '第 $i 筆是否採用');
        final x = r.fix;
        if (x == null) continue;
        final s = engine.update(x);
        meter.update(x);
        if (pending && reroute != null) {
          pending = false;
          engine.applyNewRoute(reroute);
        }
        void near(String k, double? got, double tol) => want[k] == null ? expect(got, isNull, reason: '第 $i 筆 $k') : expect(got, closeTo(d(want[k])!, tol), reason: '第 $i 筆 $k');
        near('lat', x.lat, 1e-7);
        near('lon', x.lon, 1e-7);
        near('acc', x.accuracy, 0.002);
        near('hdg', x.heading, 0.01);
        near('spd', x.speed, 0.002);
        near('s', s.s, 0.01);
        near('rem', s.remainingM, 0.01);
        near('remS', s.remainingS, 0.05);
        near('rawS', s.rawRemainingS, 0.05);
        near('low', s.eta.lowS, 0.05);
        near('dn', s.distToNext, 0.01);
        near('off', s.offsetM, 0.01);
        expect(s.status.name, want['st'], reason: '第 $i 筆狀態');
        expect(s.next?.step.index, want['next'], reason: '第 $i 筆下一步');
        expect(s.eta.confidence, want['conf']);
        expect(meter.kmh(x.timestamp), want['kmh'], reason: '第 $i 筆時速');
        expect(meter.quality(x.timestamp).name, want['q']);
        final cam = camera.step(1, speed: x.speed ?? 0, heading: x.heading ?? s.bearing, accuracy: x.accuracy, state: s, aspect: 2);
        near('rot', cam.bearing, 0.05);
        near('w', cam.widthM, 0.5);
      }
      expect(events, [for (final e in c['events'] as List) [e[0], _events[e[1]] ?? e[1]]]);
      // 播報：每個路口的每一級只播一次，而且「現在轉彎」一定有播
      final keys = [for (final a in spoken) if (a.priority < 3 && a.key != 'back') a.key];
      final jsNow = [for (final a in c['spoken'] as List) if (a[1] == 2) a[2]], dartNow = [for (final a in spoken) if (a.priority == 2) a.text];
      expect(dartNow, jsNow);
      if (reroute == null) expect(keys.toSet().length, keys.length);
      expect(spoken.first.text, (c['spoken'] as List).first[2]);
    });
  }
}
