// 路線吸附：RouteTrack（移植自 js/mapmatch.js）、HmmRouteMatcher（js/hmm-match.js）
import 'dart:math' as math;

import 'geo.dart';

class TrackMatch {
  const TrackMatch({required this.s, required this.offset, required this.seg, required this.qx, required this.qy, required this.bearing});

  /// 沿路線的進度與離路線的距離（公尺）。
  final double s, offset, qx, qy, bearing;
  final int seg;
}

class RouteTrack {
  RouteTrack(List<LatLon> coords)
      : assert(coords.length >= 2),
        n = coords.length,
        _o = coords.first,
        kx = math.cos(coords.first.lat * math.pi / 180) * metersPerLonAtEquator {
    for (var i = 0; i < n; i++) {
      final (x, y) = toLocal(coords[i]);
      px.add(x);
      py.add(y);
      cum.add(i == 0 ? 0 : cum[i - 1] + hypot(x - px[i - 1], y - py[i - 1]));
    }
  }
  final int n;
  final LatLon _o;
  final double kx;
  final List<double> px = [], py = [], cum = [];

  double get total => cum.last;
  (double, double) toLocal(LatLon p) => ((p.lon - _o.lon) * kx, (p.lat - _o.lat) * metersPerLat);
  LatLon toLatLon(double x, double y) => LatLon(_o.lat + y / metersPerLat, _o.lon + x / kx);
  double segBearing(int i) => bearingOf(px[i + 1] - px[i], py[i + 1] - py[i]);

  int segAt(double s) {
    var lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      final mid = (lo + hi) >> 1;
      if (cum[mid] <= s) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return lo;
  }

  /// 點投影到第 i 段：(段內比例, 投影點 x, y, 距離)。
  (double, double, double, double) project(int i, double mx, double my) {
    final ax = px[i], ay = py[i], dx = px[i + 1] - ax, dy = py[i + 1] - ay, l2 = dx * dx + dy * dy;
    final t = l2 > 0 ? (((mx - ax) * dx + (my - ay) * dy) / l2).clamp(0.0, 1.0) : 0.0;
    final qx = ax + dx * t, qy = ay + dy * t;
    return (t, qx, qy, hypot(mx - qx, my - qy));
  }

  /// 在 [hintS-back, hintS+ahead] 內找最佳線段；視窗內都很遠才退回全線搜尋。
  TrackMatch match(double mx, double my, {double hintS = 0, double back = 40, double ahead = 300, double? heading, double speed = 0, double lostM = 80}) {
    TrackMatch best(double lo, double hi) {
      TrackMatch? b;
      var bScore = double.infinity;
      final i1 = math.min(n - 2, segAt(math.min(total, hi)));
      for (var i = math.min(segAt(math.max(0, lo)), i1); i <= i1; i++) {
        final (t, qx, qy, off) = project(i, mx, my);
        final len = cum[i + 1] - cum[i];
        var score = off;
        if (heading != null && speed >= 2 && len > 2) score += math.max(0, angDiff(heading, segBearing(i)) - 60) * 0.3;
        if (score < bScore) {
          bScore = score;
          b = TrackMatch(s: cum[i] + len * t, offset: off, seg: i, qx: qx, qy: qy, bearing: segBearing(i));
        }
      }
      return b!;
    }

    var m = best(hintS - back, hintS + ahead);
    if (m.offset > lostM) {
      final g = best(0, total);
      if (g.offset < m.offset - 20) m = g;
    }
    return m;
  }
}

class _State {
  _State({required this.off, this.s = 0, this.d = 0, this.seg = 0, this.qx = 0, this.qy = 0});
  final bool off;
  double s, d, qx, qy, lp = double.negativeInfinity;
  int seg;
}

/// 隱藏式馬可夫模型：路線靠近自己時（去回同一條分隔道路、高架與平面）仍能判斷走到哪一段。
class HmmRouteMatcher {
  HmmRouteMatcher(this.track);
  final RouteTrack track;
  static const _winBack = 80.0, _winAhead = 400.0, _maxDistM = 60.0, _mergeM = 12.0, _betaMin = 8.0, _backPenaltyPerM = 0.05;
  static const _headMinMps = 3.0, _headSigmaDeg = 35.0, _offEmit = -0.5 * 2.5 * 2.5 - 0.5;
  static final _logStay = math.log(0.92), _logEnter = math.log(0.03), _logLeave = math.log(0.25);

  List<_State>? _states;
  ({double mx, double my, double t})? _last;

  List<_State> _candidates(double mx, double my, double s0, double s1, double maxD) {
    final out = <_State>[];
    final i1 = math.min(track.n - 2, track.segAt(math.min(track.total, s1)));
    for (var i = track.segAt(math.max(0, s0)); i <= i1; i++) {
      final (t, qx, qy, d) = track.project(i, mx, my);
      if (d > maxD) continue;
      final s = track.cum[i] + (track.cum[i + 1] - track.cum[i]) * t;
      if (out.isNotEmpty && (out.last.s - s).abs() < _mergeM) {
        if (d < out.last.d) {
          out.last
            ..s = s
            ..d = d
            ..seg = i
            ..qx = qx
            ..qy = qy;
        }
        continue;
      }
      out.add(_State(off: false, s: s, d: d, seg: i, qx: qx, qy: qy));
    }
    return out;
  }

  /// 回傳最可能的位置；判定為「偏離路線」時回傳 null。
  TrackMatch? step(double mx, double my, {required double accuracy, double? heading, double? speed, required double t, required double hintS}) {
    final sig = math.max(4.0, accuracy), maxD = math.max(_maxDistM, 3 * sig), prev = _states;
    var hi = hintS, lo = hintS;
    if (prev != null) {
      final on = prev.where((x) => !x.off).map((x) => x.s);
      hi = on.fold(hintS, math.max);
      lo = on.fold(hi, math.min);
    }
    var cands = _candidates(mx, my, lo - _winBack, hi + _winAhead + (speed ?? 0) * 3, maxD);
    if (cands.isEmpty && prev == null) cands = _candidates(mx, my, 0, track.total, maxD);
    final useHead = heading != null && (speed ?? 0) >= _headMinMps;
    double emit(_State c) {
      if (c.off) return _offEmit;
      var lp = -0.5 * math.pow(c.d / sig, 2);
      if (useHead) lp += -0.5 * math.pow(angDiff(heading, track.segBearing(math.min(c.seg, track.n - 2))) / _headSigmaDeg, 2);
      return lp;
    }

    final last = _last;
    final moved = last != null ? hypot(mx - last.mx, my - last.my) : 0.0;
    final dt = last != null ? math.max(0.2, (t - last.t) / 1000) : 1.0;
    final expect = speed != null && speed >= 0 ? speed * dt : moved;
    final beta = math.max(_betaMin, 0.5 * expect + 0.5 * sig);
    final next = [...cands, _State(off: true)];
    for (final x in next) {
      if (prev == null) {
        x.lp = emit(x) + (x.off ? _logEnter : 0);
        continue;
      }
      var best = double.negativeInfinity;
      for (final p in prev) {
        final double tr;
        if (p.off) {
          tr = x.off ? _logStay : _logLeave;
        } else if (x.off) {
          tr = _logEnter;
        } else {
          final ds = x.s - p.s;
          tr = -(ds - expect).abs() / beta - (ds < -sig ? (-ds - sig) * _backPenaltyPerM : 0);
        }
        best = math.max(best, p.lp + tr);
      }
      x.lp = best + emit(x);
    }
    final top = next.map((x) => x.lp).reduce(math.max);
    for (final x in next) {
      x.lp -= top;
    }
    final states = _states = next.where((x) => x.lp > -40).toList();
    _last = (mx: mx, my: my, t: t);
    final b = states.reduce((a, b) => b.lp > a.lp ? b : a);
    if (b.off) return null;
    return TrackMatch(s: b.s, offset: b.d, seg: b.seg, qx: b.qx, qy: b.qy, bearing: track.segBearing(math.min(b.seg, track.n - 2)));
  }
}
