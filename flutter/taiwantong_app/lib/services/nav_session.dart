// 一次導航：定位 → 濾波 → 導航引擎 → 畫面與語音；偏航時向伺服器重新規劃
import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import '../core/geo.dart';
import '../core/gps_filter.dart';
import '../core/nav_route.dart';
import '../core/navigation_engine.dart';
import '../core/speed_meter.dart';
import '../core/voice.dart';
import '../data/api.dart';
import '../data/models.dart';
import 'location_service.dart';
import 'voice_service.dart';

class NavSession extends ChangeNotifier {
  NavSession({required this.api, required this.location, required this.voice, required this.destination, required this.mode, required NavRoute route}) {
    _announcer = Announcer((a) => voice.say(a), mode: mode);
    engine
      ..addListener(_onEvent)
      ..start(route);
  }

  bool _disposed = false;
  static const _lostAfter = Duration(seconds: 7);

  final Api api;
  final LocationService location;
  final VoiceService voice;
  final Place destination;

  /// car、moto、heavy、bike、walk。
  final String mode;
  final NavigationEngine engine = NavigationEngine();
  final GpsFilter _filter = GpsFilter();
  final SpeedMeter meter = SpeedMeter();
  late final Announcer _announcer;
  StreamSubscription<RawFix>? _sub;
  Timer? _watch;
  DateTime _lastFix = DateTime.now();
  bool gpsLost = false, _ended = false, overSpeed = false;
  String? rerouteError;

  /// 每次換路線就加一（地圖要重畫整條線）。
  int routeVersion = 0;

  NavState get state => engine.state;
  NavRoute get route => engine.route;

  Future<void> begin() async {
    _sub = location.rawFixes.listen(_onFix);
    _watch = Timer.periodic(const Duration(seconds: 1), (_) => _checkGps());
    unawaited(_keepScreenOn(true));
    if (!_simulated) await location.start(navigation: true);
  }

  /// 螢幕常亮是輔助功能：失敗時不影響導航。
  static Future<void> _keepScreenOn(bool on) async {
    try {
      await WakelockPlus.toggle(enable: on);
    } on PlatformException catch (e) {
      debugPrint('無法設定螢幕常亮：$e');
    }
  }

  void _onFix(RawFix r) {
    if (_ended) return;
    final f = _filter.process(r).fix;
    if (f == null) return;
    _lastFix = DateTime.now();
    if (gpsLost) {
      gpsLost = false;
      _announcer.onGpsLost(false);
    }
    meter.update(f);
    engine.update(f);
    final t = f.timestamp;
    overSpeed = meter.isOver(route.limitAt(state.seg)?.kmh, t);
    notifyListeners();
  }

  void _checkGps() {
    if (_ended || gpsLost || state.status == NavStatus.arrived || DateTime.now().difference(_lastFix) < _lostAfter) return;
    gpsLost = true;
    engine.markGpsLost();
    _announcer.onGpsLost(true);
    notifyListeners();
  }

  void _onEvent(NavEvent e, NavState s, StepProgress? passed) {
    _announcer.onNav(e, s, passed);
    switch (e) {
      case NavEvent.rerouteRequest:
        unawaited(_reroute());
      case NavEvent.arrived:
        unawaited(_finish());
      case _:
        break;
    }
  }

  Future<void> _reroute() async {
    final f = state.fix;
    if (f == null) return engine.rerouteFailed();
    try {
      final r = await api.route(LatLon(f.lat, f.lon), destination.at, mode, heading: (f.speed ?? 0) >= 2 ? f.heading : null, alternatives: false);
      if (_ended || state.status == NavStatus.navigating) return; // 等待時已經回到原路線
      if (r.routes.isEmpty) throw const ApiException('找不到新的路線');
      rerouteError = null;
      routeVersion++;
      engine.applyNewRoute(r.routes.firstWhere((x) => x.key == route.key, orElse: () => r.routes.first));
    } on Exception catch (e) {
      if (_ended) return;
      rerouteError = e is ApiException ? e.message : '重新規劃失敗';
      engine.rerouteFailed(); // 引擎冷卻 15 秒後，仍偏航會再要求一次
    }
    notifyListeners();
  }

  int? get speedKmh => gpsLost ? null : meter.kmh(state.fix?.timestamp ?? 0);

  /// 抵達後停止定位服務與螢幕常亮，畫面留著讓使用者看到結果。
  Future<void> _finish() async {
    _sim?.cancel();
    await _sub?.cancel();
    _watch?.cancel();
    unawaited(_keepScreenOn(false));
    if (!_simulated) await location.start();
    if (!_disposed) notifyListeners();
  }

  Future<void> end() async {
    if (_ended) return;
    _ended = true;
    engine.stop();
    await voice.stop();
    await _finish();
  }

  @override
  void dispose() {
    _ended = _disposed = true;
    _sim?.cancel();
    _watch?.cancel();
    unawaited(_sub?.cancel());
    super.dispose();
  }

  // ---- 開發用：沿路線模擬行駛（只有偵錯版能用），讓室內也能檢查導航畫面 ----
  Timer? _sim;
  bool _simulated = false;
  void simulate({double speed = 14}) {
    assert(kDebugMode, '模擬行駛只能在偵錯版使用');
    _simulated = true;
    var s = 0.0;
    _sim = Timer.periodic(const Duration(seconds: 1), (_) {
      final t = engine.track, a = t.segAt(s), p = route.coords[a], q = route.coords[a + 1], len = t.cum[a + 1] - t.cum[a], k = len > 0 ? (s - t.cum[a]) / len : 0.0;
      final h = bearingOf((q.lon - p.lon) * metersPerLonAtEquator * 0.91, (q.lat - p.lat) * metersPerLat);
      location.add(RawFix(lat: p.lat + (q.lat - p.lat) * k, lon: p.lon + (q.lon - p.lon) * k, accuracy: 6, speed: speed, heading: h, timestamp: DateTime.now().millisecondsSinceEpoch.toDouble()));
      s = (s + speed).clamp(0, t.total);
    });
  }
}
