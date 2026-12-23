// 導航 ETA（移植自 js/eta-engine.js）：分段旅行時間模型＋平滑器。參數與伺服器的路線時間一致；沒有即時路況時不假造延遲。
import 'dart:math' as math;

import 'geo.dart';
import 'nav_route.dart';
import 'route_track.dart';

class EtaEstimate {
  const EtaEstimate({required this.remainingS, required this.lowS, required this.highS, required this.confidence});
  final double remainingS, lowS, highS;

  /// high、medium、low。
  final String confidence;
}

class EtaModel {
  EtaModel(NavRoute route, this.track) : n = track.n {
    final dAt = List<double>.filled(n, 0);
    for (final (i, d) in route.delays) {
      dAt[math.min(n - 1, math.max(1, i))] += d;
    }
    var known = 0.0;
    for (var i = 0; i < n - 1; i++) {
      final a = route.coords[i], b = route.coords[i + 1], len = haversine(a.lon, a.lat, b.lon, b.lat);
      final cls = i < route.segCls.length ? route.segCls[i] : 0, t = i < route.segS.length ? route.segS[i] : len / 10;
      if (i < route.segKnown.length && route.segKnown[i]) known += len;
      final cv = cls >= 0 && cls < _cv.length ? _cv[cls] : 0.3, d = dAt[i + 1];
      _edgeT.add(t);
      realCum.add(realCum[i] + len);
      _cumT.add(_cumT[i] + t);
      _cumD.add(_cumD[i] + d);
      _cumSys.add(_cumSys[i] + 0.1 * t);
      _cumVar.add(_cumVar[i] + cv * t * cv * t + (d > 0 ? 0.36 * d * d : 0));
    }
    limitKnown = total > 0 ? known / total : 0;
  }

  /// 路段時間變異係數（依道路類別，js/eta-params.js 的 CV）。
  static const _cv = [0.3, 0.3, 0.28, 0.3, 0.35, 0.2, 0.15, 0.3, 0.15, 0.18];
  final RouteTrack track;
  final int n;
  final List<double> realCum = [0];
  final List<double> _cumT = [0], _cumD = [0], _cumVar = [0], _cumSys = [0], _edgeT = [];
  late final double limitKnown;

  double get total => realCum.last;

  (int, double) _seg(double s) {
    final i = math.min(n - 2, track.segAt(s.clamp(0, track.total))), len = track.cum[i + 1] - track.cum[i];
    return (i, len > 0 ? ((s - track.cum[i]) / len).clamp(0.0, 1.0) : 0);
  }

  double distAt(double s) {
    final (i, f) = _seg(s);
    return realCum[i] + (realCum[i + 1] - realCum[i]) * f;
  }

  double remainingM(double s) => math.max(0, total - distAt(s));

  EtaEstimate remaining(double s, {double vObs = 0, double tripRatio = 1, double tripW = 0, double stoppedS = 0, int stopNodeIdx = -1}) {
    final (i, f) = _seg(s);
    final last = n - 1, drive = _cumT[last] - (_cumT[i] + _edgeT[i] * f), passed = f >= 0.999 ? i + 1 : i, delays = _cumD[last] - _cumD[passed];
    // 近程：前方 150～600 m 依實際速度修正（權重 50%，限制在模型的 0.6～1.6 倍）
    var near = 0.0, nearM = 0.0, nearT = 0.0;
    if (vObs >= 3) {
      final target = (vObs * 30).clamp(150.0, 600.0), d0 = distAt(s);
      for (var j = i; j < last && nearM < target; j++) {
        final a = j == i ? d0 : realCum[j], use = math.min(realCum[j + 1] - a, target - nearM);
        if (use <= 0) continue;
        nearM += use;
        nearT += _edgeT[j] * use / math.max(1e-6, realCum[j + 1] - realCum[j]);
      }
      if (nearT > 0) near = 0.5 * ((nearM / vObs).clamp(0.6 * nearT, 1.6 * nearT) - nearT);
    }
    final trip = tripW > 0 ? math.max(0, drive - nearT) * tripW * (tripRatio.clamp(0.7, 1.8) - 1) : 0.0;
    // 停在路口前：已等待的時間抵掉該路口的預估延遲
    final waitUsed = stoppedS > 0 && stopNodeIdx > 0 && stopNodeIdx > passed - 1 ? math.min(stoppedS, _cumD[stopNodeIdx] - _cumD[stopNodeIdx - 1]) : 0.0;
    final rem = math.max(0.0, drive + near + trip + delays - waitUsed);
    final sd = math.sqrt(math.max(0, _cumVar[last] - (_cumVar[i] + (_cumVar[i + 1] - _cumVar[i]) * f))) + (_cumSys[last] - _cumSys[i] - 0.1 * _edgeT[i] * f);
    final rel = rem > 0 ? sd / rem : 0;
    return EtaEstimate(
      remainingS: rem, lowS: math.max(0, rem - 1.28 * sd), highS: rem + 1.28 * sd,
      confidence: rel < 0.15 && limitKnown >= 0.6 ? 'high' : rel < 0.3 ? 'medium' : 'low',
    );
  }

  /// 前方 maxM 內最近、有延遲的節點（沒有＝-1）。
  int nextDelayNode(double s, double maxM) {
    final d0 = distAt(s);
    for (var j = _seg(s).$1 + 1; j < n - 1 && realCum[j] - d0 <= maxM; j++) {
      if (_cumD[j] - _cumD[j - 1] > 0) return j;
    }
    return -1;
  }
}

/// 抵達時刻的平滑：小變動慢慢跟、持續同方向的大變動快速跟上、單筆異常不採用。
class EtaSmoother {
  double? shown, updatedAt;
  int _dir = 0, _n = 0;

  void reset() {
    shown = updatedAt = null;
    _dir = _n = 0;
  }

  double? update(double rawArrivalMs, double nowMs, double remS, bool ok) {
    if (!ok || !rawArrivalMs.isFinite) return shown;
    updatedAt = nowMs;
    final prev = shown;
    if (prev == null) return shown = rawArrivalMs;
    final d = rawArrivalMs - prev, band = math.max(20e3, remS * 30), big = math.max(120e3, remS * 200), sg = d.sign.toInt();
    if (d.abs() > band) {
      _n = sg == _dir ? _n + 1 : 1;
      _dir = sg;
    } else {
      _n = _dir = 0;
    }
    final a = d.abs() <= band ? 0.08 : (_n >= 3 || (d.abs() > big && _n >= 2)) ? 0.6 : 0.2;
    return shown = math.max(nowMs, prev + d * a);
  }
}
