// 國道與快速公路導航：前方的出口、系統交流道、服務區（與 js/highway.js 同一套規則）
import 'nav_route.dart';

typedef HighwayAhead = ({HighwayPoint point, double left});

const _passedM = 30.0;

/// 這一段快速道路上還沒經過的項目，到要下去的出口為止；不在快速道路上＝空的。
/// [distAt]＝座標序號 → 沿路線的公尺數；[pos]＝目前位置。
List<HighwayAhead> highwayAhead(List<HighwayPoint> list, double Function(int index) distAt, double pos) {
  final out = <HighwayAhead>[];
  int? run;
  for (final x in list) {
    final left = distAt(x.index) - pos;
    if (left < -_passedM || distAt(x.from) > pos) continue;
    run ??= x.from;
    if (x.from != run) break;
    if (left < 0) {
      if (x.take) break;
      continue;
    }
    out.add((point: x, left: left));
    if (x.take) break;
  }
  return out;
}

/// 只放得下 [max] 筆時：保留最近的，並讓下一個服務區一定看得到。
List<HighwayAhead> highwayPick(List<HighwayAhead> ahead, int max) {
  if (max <= 0) return const [];
  final top = ahead.take(max).toList();
  if (max < 2 || top.any((x) => x.point.isService)) return top;
  final s = ahead.where((x) => x.point.isService).firstOrNull;
  return s == null ? top : [...top.take(max - 1), s];
}

String highwayTitle(List<HighwayAhead> ahead) {
  if (ahead.isEmpty) return '';
  final p = ahead.first.point, t = [p.road, p.bound].where((x) => x.isNotEmpty).join(' ');
  return t.isEmpty ? '快速道路' : t;
}
