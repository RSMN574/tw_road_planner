// 目前速度（移植自 js/speed-meter.js）：排除異常值與原地飄移、平滑、品質判斷、超速提醒
import 'dart:math' as math;

import 'gps_filter.dart';

enum SpeedQuality { good, fair, poor, lost }

class SpeedMeter {
  static const _maxMps = 55.6, _maxAccel = 7.0, _stillMps = 0.83, _lostMs = 6000.0, _overHoldMs = 3000.0;
  double? _v, _lastTs, _acc, _overSince;
  int _rejectRun = 0, _stillRun = 0;
  bool _device = false, _weak = false;

  void update(GpsFix fix) {
    final ts = fix.timestamp, dt = _lastTs != null ? (ts - _lastTs!) / 1000 : 0.0, acc = fix.rawAccuracy;
    var x = fix.speed;
    if (x != null && !fix.speedFromDevice && dt > 0 && x * dt < acc * 0.5) x = 0; // 位移小於精度的一半：當成原地飄移
    if (x != null) {
      final bad = x > _maxMps || (_v != null && dt > 0 && (x - _v!).abs() / dt > _maxAccel);
      if (bad && _rejectRun < 2) {
        _rejectRun++;
        _lastTs = ts;
        return;
      }
      _rejectRun = 0;
      if (x > _maxMps) x = null;
    }
    if (x != null) {
      final a = _v == null || dt <= 0 ? 1.0 : 1 - math.exp(-dt / (fix.speedFromDevice ? 2 : 4));
      _v = _v == null ? x : _v! + a * (x - _v!);
      _stillRun = x < _stillMps ? _stillRun + 1 : 0;
    }
    _lastTs = ts;
    _device = fix.speedFromDevice;
    _acc = acc;
    _weak = fix.weak;
  }

  SpeedQuality quality(double now) {
    if (_lastTs == null || now - _lastTs! > _lostMs) return SpeedQuality.lost;
    if (_v == null || _acc == null || _weak || _acc! > 30 || (!_device && _acc! > 15)) return SpeedQuality.poor;
    return _device && _acc! <= 10 ? SpeedQuality.good : SpeedQuality.fair;
  }

  int? kmh(double now) => _v == null || quality(now) == SpeedQuality.lost ? null : _stillRun >= 2 ? 0 : (_v! * 3.6).round();

  /// 持續 3 秒以上超過「速限＋max(3 km/h, 5%)」。速度不可靠或速限未知時不判斷。
  bool isOver(int? limitKmh, double now) {
    final k = kmh(now), q = quality(now);
    if (limitKmh == null || limitKmh <= 0 || k == null || q == SpeedQuality.poor || k <= limitKmh + math.max(3, limitKmh * 0.05)) {
      _overSince = null;
      return false;
    }
    _overSince ??= _lastTs;
    return _lastTs! - _overSince! >= _overHoldMs;
  }
}
