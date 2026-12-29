// 導航引擎（移植自 js/navigation.js）：GPS → 路線吸附 → 進度、下一步、剩餘、ETA、偏航、抵達
// 不直接規劃路線：確認偏航後發出 rerouteRequest，由外層重新規劃，再呼叫 applyNewRoute()
import 'dart:math' as math;

import 'eta.dart';
import 'geo.dart';
import 'gps_filter.dart';
import 'highway.dart';
import 'nav_route.dart';
import 'route_track.dart';

enum NavStatus { navigating, offroute, rerouting, arrived, paused, stopped }

enum NavEvent { started, update, stepPassed, offroute, rerouteRequest, rerouted, rerouteFailed, backOnRoute, arrived, paused, resumed, stopped }

class StepProgress {
  StepProgress(this.step, this.s);
  final NavStep step;
  final double s;

  /// 沿路線的真實距離（公尺）。
  double dist = 0;
}

class NavState {
  const NavState({
    required this.status, required this.s, required this.seg, required this.totalM, required this.remainingM, required this.remainingS, required this.rawRemainingS,
    required this.etaMs, required this.eta, required this.etaUpdatedAt, required this.next, required this.distToNext, required this.after,
    required this.offsetM, required this.snapped, required this.bearing, required this.speed, required this.fix, required this.firstRoad, this.stale = false,
  });
  final NavStatus status;
  final double s, totalM, remainingM, remainingS, rawRemainingS, etaMs, distToNext;
  final int seg;
  final EtaEstimate eta;
  final double? etaUpdatedAt, offsetM, bearing, speed;
  final StepProgress? next, after;
  final LatLon? snapped;
  final GpsFix? fix;
  final String firstRoad;

  /// 定位失效：沿用最後可信的估算。
  final bool stale;

  NavState copyWith({NavStatus? status, bool? stale}) => NavState(
        status: status ?? this.status, s: s, seg: seg, totalM: totalM, remainingM: remainingM, remainingS: remainingS, rawRemainingS: rawRemainingS,
        etaMs: etaMs, eta: eta, etaUpdatedAt: etaUpdatedAt, next: next, distToNext: distToNext, after: after, offsetM: offsetM, snapped: snapped,
        bearing: bearing, speed: speed, fix: fix, firstRoad: firstRoad, stale: stale ?? this.stale,
      );
}

typedef NavListener = void Function(NavEvent event, NavState state, StepProgress? passed);

class NavigationEngine {
  NavigationEngine({double Function()? now}) : _now = now ?? (() => DateTime.now().millisecondsSinceEpoch.toDouble());

  static const _minOffsetM = 30.0, _accMult = 2.0, _confirmN = 3, _confirmMs = 6000.0, _minMoveM = 15.0, _cooldownMs = 15000.0, _maxAccuracyM = 50.0;
  static const _arriveM = 20.0, _passM = 3.0, _divergeDeg = 60.0, _divergeMinSpeed = 3.0, _divergeOffsetM = 20.0, _divergeConfirmN = 2, _divergeConfirmMs = 2500.0;
  static const _jumpConfirmN = 2, _backConfirmN = 3, _backTolM = 25.0, _stopMps = 0.8;

  final double Function() _now;
  final List<NavListener> _listeners = [];
  late NavRoute route;
  late RouteTrack track;
  late EtaModel _model;
  late HmmRouteMatcher _hmm;
  final EtaSmoother _smoother = EtaSmoother();
  late NavState state;
  List<StepProgress> steps = [];
  NavStatus _status = NavStatus.navigating;
  bool active = false, paused = false;

  bool _rerouting = false, _arrived = false, _good = false;
  double _s = 0, _vObs = 0, _lastReroute = double.negativeInfinity;
  double? _lastT, _stopSince, _smT;
  int _nextIdx = 0;

  /// 還沒走到的步驟（第一個＝下一步）。
  Iterable<StepProgress> get upcoming => steps.skip(_nextIdx);
  String _firstRoad = '';

  /// 前方的出口與服務區；不在國道或快速公路上、偏離路線時是空的。
  List<HighwayAhead> get highway => route.highway.isEmpty || _status != NavStatus.navigating || (state.offsetM ?? 0) > 25 ? const [] : highwayAhead(route.highway, (i) => _model.distAt(track.cum[math.min(i, track.n - 1)]), _model.distAt(_s));
  ({double t0, int n, double x, double y})? _off;
  ({int n, double s, double t})? _pendF;
  ({int n, double s})? _pendB;
  ({double t, double s})? _trip;

  void addListener(NavListener f) => _listeners.add(f);

  void _emit(NavEvent e, [StepProgress? passed]) {
    for (final f in List.of(_listeners)) {
      f(e, state, passed);
    }
  }

  void start(NavRoute r) {
    _vObs = 0;
    _status = NavStatus.navigating;
    _load(r);
    active = true;
    paused = false;
    _lastReroute = double.negativeInfinity;
    _emit(NavEvent.started);
  }

  void applyNewRoute(NavRoute r) {
    _load(r);
    _setStatus(NavStatus.navigating);
    _emit(NavEvent.rerouted);
  }

  void _load(NavRoute r) {
    route = r;
    track = RouteTrack(r.coords);
    _hmm = HmmRouteMatcher(track);
    _model = EtaModel(r, track);
    _firstRoad = r.steps.where((m) => m.type == 'start').firstOrNull?.road ?? '';
    steps = [
      for (final m in r.steps)
        if (m.type != 'start') StepProgress(m, track.cum[math.min(m.index, track.n - 1)]),
    ];
    for (final st in steps) {
      st.dist = _model.distAt(st.s);
    }
    _s = 0;
    _nextIdx = 0;
    _rerouting = _arrived = _good = false;
    _off = null;
    _pendF = null;
    _pendB = null;
    _trip = null;
    _lastT = _stopSince = null;
    _smoother.reset();
    state = _snapshot(null, 0, null);
  }

  void _setStatus(NavStatus s) {
    _status = s;
    state = state.copyWith(status: s);
  }

  void pause() {
    paused = true;
    _setStatus(NavStatus.paused);
    _emit(NavEvent.paused);
  }

  void resume() {
    paused = false;
    _off = null;
    _setStatus(NavStatus.navigating);
    _emit(NavEvent.resumed);
  }

  void stop() {
    active = false;
    _setStatus(NavStatus.stopped);
    _emit(NavEvent.stopped);
  }

  /// 外層規劃失敗：回到偏航狀態，冷卻後再試。
  void rerouteFailed() {
    _rerouting = false;
    if (_status == NavStatus.rerouting) _setStatus(NavStatus.offroute);
    _emit(NavEvent.rerouteFailed);
  }

  void markGpsLost() {
    state = state.copyWith(stale: true);
    _emit(NavEvent.update);
  }

  NavState update(GpsFix fix) {
    if (!active || paused) return state;
    final now = fix.timestamp, speed = fix.speed ?? 0;
    final (mx, my) = track.toLocal(LatLon(fix.lat, fix.lon));
    final precise = !fix.weak && fix.accuracy <= _maxAccuracyM;
    var m = track.match(mx, my, hintS: _s, heading: fix.heading, speed: speed);
    if (!fix.weak && fix.accuracy <= _maxAccuracyM * 2) {
      m = _hmm.step(mx, my, accuracy: fix.accuracy, heading: fix.heading, speed: speed, t: now, hintS: _s) ?? m;
    }
    final diverging = fix.heading != null && speed >= _divergeMinSpeed && angDiff(fix.heading!, m.bearing) > _divergeDeg;
    final thr = diverging ? math.max(_divergeOffsetM, 1.5 * fix.accuracy) : math.max(_minOffsetM, _accMult * fix.accuracy);
    _good = precise;
    if (precise && m.offset <= thr * 1.5) {
      _progress(m.s, now, fix);
    } else {
      _pendF = null;
      _pendB = null;
    }
    while (_nextIdx < steps.length - 1 && steps[_nextIdx].s <= _s + _passM) {
      _nextIdx++;
      _emit(NavEvent.stepPassed, steps[_nextIdx - 1]);
    }
    // 偏航：精確定位才算；連續多筆＋持續時間＋有移動
    if (precise && m.offset > thr) {
      final o = _off ?? (t0: now, n: 0, x: mx, y: my), n = o.n + 1;
      _off = (t0: o.t0, n: n, x: o.x, y: o.y);
      if (n >= (diverging ? _divergeConfirmN : _confirmN) && now - o.t0 >= (diverging ? _divergeConfirmMs : _confirmMs) && hypot(mx - o.x, my - o.y) >= _minMoveM) {
        if (_status == NavStatus.navigating) {
          _status = NavStatus.offroute;
          state = _snapshot(fix, m.offset, m);
          _emit(NavEvent.offroute);
        }
        if (!_rerouting && now - _lastReroute >= _cooldownMs) {
          _lastReroute = now;
          _rerouting = true;
          _status = NavStatus.rerouting;
          state = _snapshot(fix, m.offset, m);
          _emit(NavEvent.rerouteRequest);
        }
      }
    } else if (m.offset <= thr * 0.6) {
      _off = null;
      if (_status == NavStatus.offroute || _status == NavStatus.rerouting) {
        _status = NavStatus.navigating;
        _rerouting = false;
        state = _snapshot(fix, m.offset, m);
        _emit(NavEvent.backOnRoute);
      }
    }
    state = _snapshot(fix, m.offset, m);
    if (!_arrived && precise && state.remainingM <= _arriveM && _nextIdx >= steps.length - 1) {
      _arrived = true;
      _setStatus(NavStatus.arrived);
      _emit(NavEvent.arrived);
    }
    _emit(NavEvent.update);
    return state;
  }

  /// 進度：往前跳太遠要連續 2 筆一致、明顯倒退要連續 3 筆一致才接受。
  void _progress(double cand, double now, GpsFix fix) {
    final dt = _lastT != null ? math.max(0.2, (now - _lastT!) / 1000) : 1.0, v = [_vObs, fix.speed ?? 0.0, 5.0].reduce(math.max), adv = cand - _s;
    if (adv < 0) {
      _pendF = null;
      if (-adv > math.max(_backTolM, fix.accuracy)) {
        final p = _pendB, n = p != null && (cand - p.s).abs() < 40 ? p.n + 1 : 1;
        _pendB = (n: n, s: cand);
        if (n >= _backConfirmN) {
          _s = cand;
          _pendB = null;
          _lastT = now;
        }
      } else {
        _pendB = null;
      }
      _speed(0, dt, fix);
      _lastT = now;
      return;
    }
    _pendB = null;
    if (adv > 30 + v * dt * 1.8 + fix.accuracy && _lastT != null) {
      final p = _pendF;
      final same = p != null && cand >= p.s - 10 && cand - p.s <= 30 + v * math.max(0.2, (now - p.t) / 1000) * 1.8 + fix.accuracy;
      _pendF = (n: same ? p.n + 1 : 1, s: cand, t: now);
      if (_pendF!.n < _jumpConfirmN) return;
    }
    _pendF = null;
    _s = cand;
    _speed(adv, dt, fix);
    _lastT = now;
    if (_trip == null && (fix.speed ?? 0) >= 1) _trip = (t: now, s: _s);
  }

  /// 沿路線的實際速度（移動平均）與停等偵測。
  void _speed(double ds, double dt, GpsFix fix) {
    final inst = dt > 0 && dt <= 15 ? ds / dt : null, gps = fix.speed != null && fix.speed! >= 0 ? fix.speed : null;
    final v = inst != null ? (gps != null ? 0.5 * inst + 0.5 * gps : inst) : gps;
    if (v != null) _vObs = _vObs != 0 ? _vObs * 0.7 + v * 0.3 : v;
    if ((gps ?? _vObs) < _stopMps) {
      _stopSince ??= _lastT ?? 0;
    } else {
      _stopSince = null;
    }
  }

  NavState _snapshot(GpsFix? fix, double offset, TrackMatch? m) {
    final now = fix?.timestamp ?? _now();
    final next = steps.isEmpty ? null : steps[math.min(_nextIdx, steps.length - 1)], after = _nextIdx + 1 < steps.length ? steps[_nextIdx + 1] : null;
    // 本趟比例：走了 500 m 以上後，實際耗時 ÷ 模型在同一段的預估
    var ratio = 1.0, w = 0.0;
    final trip = _trip;
    if (trip != null && _s - trip.s >= 500) {
      final plan = _model.remaining(trip.s).remainingS - _model.remaining(_s).remainingS;
      if (plan > 30) {
        ratio = (now - trip.t) / 1000 / plan;
        w = math.min(0.5, (_s - trip.s) / 4000);
      }
    }
    final stoppedS = _stopSince != null && fix != null ? math.max(0.0, (now - _stopSince!) / 1000) : 0.0;
    final e = _model.remaining(_s, vObs: _vObs, tripRatio: ratio, tripW: w, stoppedS: stoppedS, stopNodeIdx: stoppedS > 0 ? _model.nextDelayNode(_s, 50) : -1);
    final ok = fix != null && _good && offset <= math.max(_minOffsetM, _accMult * fix.accuracy), raw = now + e.remainingS * 1000;
    var shown = _smoother.shown;
    if (fix != null && _smT != now) {
      _smT = now; // 每筆定位只更新平滑器一次
      shown = _smoother.update(raw, now, e.remainingS, ok || shown == null);
    }
    final etaMs = shown ?? raw;
    return NavState(
      status: _status, s: _s, seg: math.min(track.n - 2, track.segAt(_s)), totalM: _model.total, remainingM: _model.remainingM(_s), remainingS: math.max(0, (etaMs - now) / 1000),
      rawRemainingS: e.remainingS, etaMs: etaMs, eta: e, etaUpdatedAt: _smoother.updatedAt,
      next: next, distToNext: next != null ? math.max(0, next.dist - _model.distAt(_s)) : 0, after: after, offsetM: offset,
      snapped: m != null ? track.toLatLon(m.qx, m.qy) : null, bearing: m?.bearing, speed: fix?.speed, fix: fix, firstRoad: _firstRoad,
    );
  }
}
