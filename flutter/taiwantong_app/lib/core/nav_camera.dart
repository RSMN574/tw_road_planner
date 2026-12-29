// 導航相機（移植自 js/camera.js）：方向、依車速縮放、路口放大、傾斜。純計算
import 'dart:math' as math;

import 'geo.dart';
import 'navigation_engine.dart';

typedef CameraFrame = ({double bearing, double widthM, double anchorY, double tilt});

class NavCamera {
  NavCamera({required String mode, this.headingUp = true, this.tiltOn = true}) : _p = _params[mode] ?? _params['car']!;

  /// 低於 lock（m/s）時 GPS 方向不可靠，鎖住最後的方向。
  static const _params = <String, ({double lock, double near, double far, double junction})>{
    'car': (lock: 2.5, near: 250, far: 1600, junction: 120), 'heavy': (lock: 2.5, near: 250, far: 1600, junction: 120),
    'moto': (lock: 2.5, near: 200, far: 1200, junction: 100), 'bike': (lock: 1.5, near: 120, far: 500, junction: 70), 'walk': (lock: 0.7, near: 80, far: 260, junction: 45),
  };
  static const _maxTilt = 45.0;
  final ({double lock, double near, double far, double junction}) _p;
  bool headingUp, tiltOn;
  double _rot = 0, _t = 0, _tilt = 0, _anchorY = 0.62, _lastZoomT = -1e9;
  double? _hdg, _widthM, _targetW, _slowSince;
  bool _tiltWant = false, _wasJunction = false, _seeded = false;
  ({int idx, double? passedAt})? _jn;
  final Set<int> _done = {};

  CameraFrame step(double dt, {required double speed, double? heading, double? routeBearing, required double accuracy, required NavState state, required double aspect}) {
    _t += dt;
    if (accuracy <= 30 && speed >= _p.lock && heading != null) _hdg = _hdg == null ? heading : lerpAngle(_hdg!, heading, 1 - math.exp(-dt / 0.6));
    // 還沒移動過（沒有可信的方向）：先用路線的方向，第一次直接轉到位
    if (_hdg == null && !_seeded && headingUp && routeBearing != null) {
      _seeded = true;
      _rot = routeBearing;
    }
    final want = headingUp ? _hdg ?? routeBearing ?? 0 : 0.0, d = ((want - _rot + 540) % 360) - 180, maxStep = 60 * dt;
    _rot = (_rot + (d * math.min(1, dt * 4)).clamp(-maxStep, maxStep) + 360) % 360;
    // 路口放大：通過後 2.5 秒才恢復，同一個路口只放大一次
    final next = state.next, after = state.after, jn = _jn;
    if (jn != null && (next == null || next.step.index != jn.idx)) {
      _jn = (idx: jn.idx, passedAt: jn.passedAt ?? _t);
      if (_t - _jn!.passedAt! > 2.5) {
        _done.add(jn.idx);
        _jn = null;
      }
    }
    final turn = next != null && !const {'straight', 'arrive', 'start', 'waypoint'}.contains(next.step.type);
    if (_jn == null && turn && state.distToNext <= math.max(150, speed * 12) && !_done.contains(next.step.index)) _jn = (idx: next.step.index, passedAt: null);
    final anchor = headingUp ? 0.62 + math.min(0.1, speed / 250) : 0.5;
    var ahead = (speed * 25).clamp(_p.near, _p.far);
    if (_jn != null && _jn!.passedAt == null) {
      final complex = next != null && after != null && after.s - next.s < 120;
      ahead = math.max(_p.junction, math.min(ahead, state.distToNext * 1.6 + 60)) * (complex ? 0.8 : 1);
    }
    ahead = math.max(ahead, accuracy * 4);
    final w = ahead / (anchor * math.max(0.6, aspect)), isJn = _jn != null;
    if (_targetW == null || isJn != _wasJunction || (math.log(w / _targetW!).abs() > math.log(1.15) && _t - _lastZoomT >= 2)) {
      _targetW = w;
      _lastZoomT = _t;
    }
    _wasJunction = isJn;
    _widthM = _widthM == null ? _targetW : math.exp(math.log(_widthM!) + (math.log(_targetW!) - math.log(_widthM!)) * (1 - math.exp(-dt)));
    _anchorY += (anchor - _anchorY) * (1 - math.exp(-dt / 0.8));
    // 傾斜有遲滯：紅燈起停不會一直來回
    if (speed >= 4) {
      _slowSince = null;
      _tiltWant = true;
    } else if (speed < 1.5) {
      _slowSince ??= _t;
      if (_t - _slowSince! >= 3) _tiltWant = false;
    }
    final tt = tiltOn && headingUp && _tiltWant ? _maxTilt : 0.0;
    _tilt += (tt - _tilt) * (1 - math.exp(-dt));
    if ((_tilt - tt).abs() < 0.2) _tilt = tt;
    return (bearing: _rot, widthM: _widthM!, anchorY: _anchorY, tilt: _tilt);
  }
}
