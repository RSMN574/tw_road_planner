// 語音播報（移植自 js/voice.js）：文字、何時播、佇列（優先序與去重）
import 'dart:math' as math;

import 'nav_route.dart';
import 'navigation_engine.dart';

abstract final class VoiceText {
  static String _num(double v) => v == v.roundToDouble() ? '${v.round()}' : '$v';
  static String dist(double m) {
    if (m >= 950) return '${_num((m / 100).round() / 10)}公里';
    return '${m >= 100 ? (m / 50).round() * 50 : math.max(10, (m / 10).round() * 10)}公尺';
  }

  static String minutes(double s) {
    final m = math.max(1, (s / 60).round());
    return m >= 60 ? '${m ~/ 60}小時${m % 60 != 0 ? '${m % 60}分鐘' : ''}' : '$m分鐘';
  }

  static String action(NavStep st) {
    final d = st.dir == 'left' ? '左' : st.dir == 'right' ? '右' : '';
    if (st.isExit) return '靠${d.isEmpty ? '右' : d}走出口';
    if (st.merge) return '匯入主線';
    return switch (st.type) {
      'arrive' => '抵達目的地',
      'waypoint' => '抵達途經點${st.waypoint > 0 ? ' ${st.waypoint}' : ''}',
      'ferry' => '搭乘渡輪',
      'uturn' => '迴轉',
      'sharp' => '向${d.isEmpty ? '右' : d}後方轉彎',
      'slight' => '稍微向${d.isEmpty ? '右' : d}轉',
      'turn' => st.twoStage && d == '左' ? '兩段式左轉' : '${d.isEmpty ? '右' : d}轉',
      _ => '直行',
    };
  }

  /// 出口編號與名稱（沒有登錄就是空字串）。
  static String exitName(NavStep st) => [st.exitRef, st.exitName].where((x) => x.isNotEmpty).join(' ');
  static String side(NavStep? st) => switch (st?.side) { 'left' => '目的地在左側', 'right' => '目的地在右側', _ => '' };
  static String arrived(NavStep? st) => ['您已抵達目的地', side(st)].where((x) => x.isNotEmpty).join('，');
  static String _where(NavStep st) => exitName(st).isNotEmpty ? '，${exitName(st)}' : st.road.isNotEmpty ? '，進入${st.road}' : '';
  static String _into(NavStep st) => '${_where(st)}${st.to.isEmpty ? '' : '，往${st.to.take(2).join('、')}'}';
  static String _at(NavStep st) => st.road.isNotEmpty ? '，${st.road}' : '';
  static String _lane(NavStep st) => st.lanes != null && st.lanes!.fromOsm && st.lanes!.text.isNotEmpty ? '，${st.lanes!.text}' : ''; // 推估的車道只顯示、不念
  static String ahead(NavStep st, double d) => switch (st.type) {
        'waypoint' => '前方${dist(d)}，即將抵達途經點${_at(st)}',
        'arrive' => '前方${dist(d)}，即將抵達目的地',
        _ => '前方${dist(d)}，${action(st)}${_into(st)}${_lane(st)}',
      };
  static String now(NavStep st) => switch (st.type) {
        'waypoint' => '即將抵達途經點${_at(st)}',
        'arrive' => '即將抵達目的地',
        _ => '現在${action(st)}${st.isExit && exitName(st).isEmpty ? '' : _where(st)}',
      };
  static String start(double total, double remS, String road) => '開始導航，${road.isNotEmpty ? '沿$road行駛，' : ''}全程約${dist(total)}，預計${minutes(remS)}';
}

class Announcement {
  const Announcement(this.text, this.priority, this.key, {this.clearsQueue = false});
  final String text, key;

  /// 3＝一定要播（偏航、抵達）、2＝現在轉彎、1＝預告。
  final int priority;

  /// 排在前面還沒播的提示都不用播了（抵達後不該再說「即將抵達」）。
  final bool clearsQueue;
}

/// 提示距離（公尺）依交通方式。
const _profiles = <String, ({List<double> far, double now})>{
  'car': (far: [500, 200], now: 40), 'heavy': (far: [500, 200], now: 40), 'moto': (far: [400, 150], now: 35),
  'bike': (far: [200, 80], now: 25), 'walk': (far: [80, 30], now: 12),
};

class ManeuverDetector {
  final Set<String> _said = {};
  void reset() => _said.clear();

  /// 這次該播的提示（最多一則）。距離隨車速放大：遠提示至少提前約 30／12 秒、「現在」至少提前約 5 秒。
  Announcement? detect(NavState state, String mode, double scale) {
    final st = state.next, prof = _profiles[mode] ?? _profiles['car']!;
    if (st == null || state.status != NavStatus.navigating) return null;
    final v = (state.speed ?? 0).clamp(0.0, 45.0), id = st.step.index, d = state.distToNext;
    // 用級別（遠、近）記錄播過沒有：門檻會隨車速變動，用公尺數當鍵會重複播同一級
    final far = [math.max(prof.far[0] * scale, v * 30), math.max(prof.far[1] * scale, v * 12)];
    if (d <= math.max(prof.now * scale, v * 5)) {
      _said.addAll(['$id:0', '$id:1']);
      return _said.add('$id:now') ? Announcement(VoiceText.now(st.step), 2, '$id:now') : null;
    }
    final level = d <= far[1] ? 1 : d <= far[0] ? 0 : -1;
    if (level < 0 || _said.contains('$id:$level')) return null;
    for (var i = 0; i <= level; i++) {
      _said.add('$id:$i');
    }
    return Announcement(VoiceText.ahead(st.step, d), 1, '$id:$level');
  }
}

/// 導航事件 → 播報內容。
class Announcer {
  Announcer(this.speak, {required this.mode, this.scale = 1});
  final void Function(Announcement a) speak;
  String mode;
  double scale;
  final ManeuverDetector _detector = ManeuverDetector();
  bool _gpsLost = false;

  void onNav(NavEvent e, NavState s, StepProgress? passed) {
    void say(String text, int priority, String key) => speak(Announcement(text, priority, key));
    switch (e) {
      case NavEvent.started:
        _detector.reset();
        say(VoiceText.start(s.totalM, s.remainingS, s.firstRoad), 3, 'start');
      case NavEvent.offroute:
        say('您已偏離路線', 3, 'offroute');
      case NavEvent.rerouteRequest:
        say('正在重新規劃路線', 3, 'rerouting');
      case NavEvent.rerouted:
        _detector.reset();
        say('已重新規劃路線', 3, 'rerouted');
      case NavEvent.rerouteFailed:
        say('重新規劃失敗，請確認網路或手動調整', 3, 'rr-fail');
      case NavEvent.backOnRoute:
        say('已回到路線上', 2, 'back');
      case NavEvent.arrived:
        speak(Announcement(VoiceText.arrived(s.next?.step), 3, 'arrived', clearsQueue: true));
      case NavEvent.stepPassed:
        if (passed?.step.type == 'waypoint') say('已抵達途經點，繼續前往下一站', 3, 'wp-${passed!.step.waypoint}');
      case NavEvent.update:
        final a = _detector.detect(s, mode, scale);
        if (a != null) speak(a);
      case NavEvent.paused || NavEvent.resumed || NavEvent.stopped:
        break;
    }
  }

  void onGpsLost(bool lost) {
    if (lost == _gpsLost) return;
    _gpsLost = lost;
    speak(Announcement(lost ? 'GPS 訊號中斷' : 'GPS 訊號恢復', lost ? 2 : 1, lost ? 'gps-lost' : 'gps-back'));
  }
}

typedef _Item = ({Announcement a, double ts, double ttl});

/// 高優先在前；同樣的內容 8 秒內不重複；過期的提示（已經開過路口）直接丟掉。
class VoiceQueue {
  static const _dedupeMs = 8000.0, _max = 5;
  final List<_Item> _items = [];
  final Map<String, double> _recent = {};
  void clear() => _items.clear();

  bool push(Announcement a, double now, {bool force = false}) {
    _recent.removeWhere((_, t) => now - t > _dedupeMs * 4);
    bool dup(String k) => _recent[k] != null && now - _recent[k]! < _dedupeMs;
    if (!force && (dup(a.key) || dup('t:${a.text}'))) return false;
    _recent[a.key] = _recent['t:${a.text}'] = now;
    if (a.clearsQueue) _items.clear();
    final i = _items.indexWhere((x) => x.a.priority < a.priority);
    _items.insert(i < 0 ? _items.length : i, (a: a, ts: now, ttl: a.priority >= 3 ? 20000 : a.priority == 2 ? 12000 : 7000));
    if (_items.length > _max) _items.removeLast();
    return true;
  }

  Announcement? next(double now) {
    while (_items.isNotEmpty) {
      final it = _items.removeAt(0);
      if (now - it.ts <= it.ttl) return it.a;
    }
    return null;
  }
}
