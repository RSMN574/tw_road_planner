// GPS 品質控管（移植自 js/gps-filter.js）
// 流程：格式檢查 → 精度判斷 → 節流 → 跳點排除 → 卡爾曼平滑（局部公尺座標）→ 行進方向估算
import 'dart:math' as math;

import 'geo.dart';

class RawFix {
  const RawFix({required this.lat, required this.lon, this.accuracy, this.speed, this.heading, required this.timestamp});
  final double lat, lon;
  final double? accuracy, speed, heading;

  /// 毫秒。
  final double timestamp;
}

class GpsFix {
  const GpsFix({
    required this.lat, required this.lon, required this.accuracy, required this.rawAccuracy, required this.speed,
    required this.speedFromDevice, required this.heading, required this.timestamp, required this.weak, required this.relocated,
  });
  final double lat, lon, accuracy, rawAccuracy, timestamp;
  final double? speed, heading;
  final bool speedFromDevice, weak, relocated;
}

class FilterResult {
  const FilterResult.accepted(GpsFix this.fix) : reason = null;
  const FilterResult.rejected(String this.reason) : fix = null;
  final GpsFix? fix;
  final String? reason;
}

typedef _Jump = ({double x, double y, double ts});

class GpsFilter {
  GpsFilter({
    this.minIntervalMs = 800, this.maxAccuracyM = 50, this.hardAccuracyM = 150, this.maxSpeedMps = 60,
    this.relocateAfter = 3, this.headingMinMoveM = 8, this.headingMinSpeed = 1.0,
  });
  final double minIntervalMs, maxAccuracyM, hardAccuracyM, maxSpeedMps, headingMinMoveM, headingMinSpeed;
  final int relocateAfter;

  LatLon? _org;
  double _x = 0, _y = 0, _p = 0, _vEst = 0;
  ({double ts, double x, double y, double acc})? _last;
  List<_Jump> _jumps = [];
  ({double x, double y})? _hAnchor;
  double? _heading;

  void reset() {
    _org = null;
    _x = _y = _p = _vEst = 0;
    _last = null;
    _jumps = [];
    _hAnchor = null;
    _heading = null;
  }

  double get _kx => metersPerLonAtEquator * math.cos(_org!.lat * math.pi / 180);

  FilterResult process(RawFix raw) {
    if (!raw.lat.isFinite || !raw.lon.isFinite || raw.lat.abs() > 90 || raw.lon.abs() > 180 || (raw.lat == 0 && raw.lon == 0)) {
      return const FilterResult.rejected('invalid');
    }
    final ts = raw.timestamp, acc = raw.accuracy;
    if (acc == null || !acc.isFinite || acc <= 0 || acc > hardAccuracyM) return const FilterResult.rejected('poor-accuracy');
    final last = _last;
    if (last == null) {
      _org = LatLon(raw.lat, raw.lon);
      _p = acc * acc;
      _last = (ts: ts, x: 0, y: 0, acc: acc);
      return _emit(raw, ts, acc, 0);
    }
    final dt = (ts - last.ts) / 1000;
    if (dt <= 0) return const FilterResult.rejected('stale');
    if (dt * 1000 < minIntervalMs) return const FilterResult.rejected('throttled');
    final rx = (raw.lon - _org!.lon) * _kx, ry = (raw.lat - _org!.lat) * metersPerLat;
    if (hypot(rx - last.x, ry - last.y) > maxSpeedMps * dt + 2 * (acc + last.acc)) {
      _jumps.add((x: rx, y: ry, ts: ts));
      if (_jumps.length > relocateAfter) _jumps.removeAt(0);
      var consistent = _jumps.length >= relocateAfter;
      for (var i = 1; consistent && i < _jumps.length; i++) {
        final a = _jumps[i - 1], b = _jumps[i];
        consistent = hypot(b.x - a.x, b.y - a.y) <= maxSpeedMps * math.max(1, (b.ts - a.ts) / 1000) + 2 * acc;
      }
      if (!consistent) return const FilterResult.rejected('jump');
      // 連續多點彼此一致：判定為真的移動（例如隧道出口），重設濾波
      _x = rx;
      _y = ry;
      _p = acc * acc;
      _jumps = [];
      _hAnchor = null;
      _last = (ts: ts, x: rx, y: ry, acc: acc);
      return _emit(raw, ts, acc, dt, relocated: true);
    }
    _jumps = [];
    // 裝置沒給速度時，用「濾波後位移」的移動平均估速（不用原始量測，靜止時雜訊才不會被當成在移動）
    final v = _deviceSpeed(raw) ?? _vEst;
    _p += (v * dt) * (v * dt) + 0.5 * dt;
    final r = math.pow(math.max(acc, 3), 2).toDouble(), s = _p + r;
    final d2 = (rx - _x) * (rx - _x) + (ry - _y) * (ry - _y);
    if (d2 > 4 * s) _p += (d2 - s) * 0.5;
    final k = _p / (_p + r);
    _x += k * (rx - _x);
    _y += k * (ry - _y);
    _p *= 1 - k;
    final mx = _x - last.x, my = _y - last.y;
    _last = (ts: ts, x: _x, y: _y, acc: acc);
    _vEst = 0.7 * _vEst + 0.3 * hypot(mx, my) / dt;
    return _emit(raw, ts, acc, dt, move: hypot(mx, my));
  }

  double? _deviceSpeed(RawFix raw) => raw.speed != null && raw.speed!.isFinite && raw.speed! >= 0 ? raw.speed : null;

  FilterResult _emit(RawFix raw, double ts, double acc, double dt, {bool relocated = false, double? move}) {
    final dev = _deviceSpeed(raw);
    final speed = dev ?? (move != null && dt > 0 ? move / dt : null);
    double? h;
    if (raw.heading != null && raw.heading!.isFinite && speed != null && speed >= headingMinSpeed) {
      h = norm360(raw.heading!);
    } else {
      _hAnchor ??= (x: _x, y: _y);
      final dx = _x - _hAnchor!.x, dy = _y - _hAnchor!.y;
      if (hypot(dx, dy) >= headingMinMoveM) {
        h = bearingOf(dx, dy);
        _hAnchor = (x: _x, y: _y);
      }
    }
    if (h != null) {
      final a = (h - (_heading ?? h)) * math.pi / 180;
      _heading = _heading == null || relocated ? h : norm360(_heading! + math.atan2(math.sin(a), math.cos(a)) * 180 / math.pi * 0.6);
    }
    return FilterResult.accepted(GpsFix(
      lat: _org!.lat + _y / metersPerLat, lon: _org!.lon + _x / _kx,
      accuracy: math.max(math.min(acc, math.sqrt(_p)), 1), rawAccuracy: acc,
      speed: speed, speedFromDevice: dev != null, heading: _heading, timestamp: ts, weak: acc > maxAccuracyM, relocated: relocated,
    ));
  }
}
