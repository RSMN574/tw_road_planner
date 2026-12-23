// 伺服器 /api/v1/osm/route 的一條路線（導航核心與畫面共用）
import 'geo.dart';

class NavStep {
  const NavStep({required this.index, required this.type, this.dir = '', this.road = '', this.waypoint = 0, this.twoStage = false, this.distanceFromPrevM = 0});
  final int index, waypoint;
  final double distanceFromPrevM;

  /// start、straight、slight、turn、sharp、uturn、ferry、waypoint、arrive。
  final String type;

  /// left、right 或空字串。
  final String dir;
  final String road;
  final bool twoStage;

  bool get isTurn => const {'slight', 'turn', 'sharp', 'uturn'}.contains(type);

  factory NavStep.fromJson(Map<String, dynamic> j) => NavStep(
        index: (j['index'] as num).toInt(),
        type: '${j['type']}',
        dir: '${j['dir'] ?? ''}',
        road: '${j['road'] ?? ''}',
        waypoint: (j['waypoint'] as num? ?? 0).toInt(),
        twoStage: j['twoStage'] == 'yes',
        distanceFromPrevM: (j['distanceFromPrev'] as num? ?? 0).toDouble(),
      );
}

class RouteWay {
  const RouteWay({required this.name, required this.ref, required this.highway, required this.meters});
  final String name, ref, highway;
  final double meters;
  String get label => name.isNotEmpty ? name : ref;
}

class SpeedLimit {
  const SpeedLimit({required this.kmh, required this.source});
  final int? kmh;
  final String? source;
}

/// 路況分級的一段：座標起訖序號與等級（1 順暢、2 車多、3 壅塞、4 封閉；其他＝沒有資料）。
typedef FlowRun = ({int from, int to, int level});

class NavRoute {
  NavRoute({
    required this.key, required this.label, required this.distanceM, required this.durationS, required this.coords, required this.steps,
    required this.segS, required this.segCls, required this.segKnown, required this.segWay, required this.delays, required this.ways,
    this.roads = const [], this.signals = 0, this.events = const [], this.limits = const [], this.limitSeg = const [], this.flowRuns = const [],
    this.flowKnownM = 0, this.alsoShortest = false, this.estimate = '',
  });

  final String key, label, estimate;
  final double distanceM, durationS, flowKnownM;
  final List<LatLon> coords;
  final List<NavStep> steps;
  final List<double> segS;
  final List<int> segCls, segWay, limitSeg;
  final List<bool> segKnown;

  /// 節點延遲：(座標序號, 秒)。
  final List<(int, double)> delays;
  final List<RouteWay> ways;
  final List<String> roads;
  final int signals;
  final List<Map<String, dynamic>> events;
  final List<SpeedLimit> limits;
  final List<FlowRun> flowRuns;
  final bool alsoShortest;

  double get motorwayM => ways.where((w) => w.highway == 'motorway').fold(0.0, (a, w) => a + w.meters);
  RouteWay? wayAt(int seg) => seg < segWay.length && segWay[seg] < ways.length ? ways[segWay[seg]] : null;
  SpeedLimit? limitAt(int seg) => seg < limitSeg.length && limitSeg[seg] >= 0 && limitSeg[seg] < limits.length ? limits[limitSeg[seg]] : null;

  factory NavRoute.fromJson(Map<String, dynamic> j) {
    final t = (j['timing'] as Map?)?.cast<String, dynamic>() ?? const {}, lim = j['speedLimits'] as Map?, flow = j['flow'] as Map?;
    List<T> list<T>(Object? v, T Function(dynamic) f) => [for (final x in (v as List? ?? const [])) f(x)];
    int toInt(dynamic x) => (x as num? ?? 0).toInt();
    double toDouble(dynamic x) => (x as num? ?? 0).toDouble();
    return NavRoute(
      key: '${j['key']}', label: '${j['label'] ?? ''}', estimate: '${j['estimate'] ?? ''}',
      distanceM: toDouble(j['distanceM']), durationS: toDouble(j['durationS']),
      coords: list(j['geometry'], (p) => LatLon.fromLonLat(p as List)),
      steps: list(j['steps'], (s) => NavStep.fromJson((s as Map).cast<String, dynamic>())),
      segS: list(t['segS'], toDouble), segCls: list(t['segCls'], toInt), segWay: list(t['segWay'], toInt),
      segKnown: list(t['segKnown'], (x) => x == true || x == 1),
      delays: list(t['delays'], (d) => (toInt((d as List)[0]), toDouble(d[1]))),
      ways: list(j['ways'], (w) => RouteWay(name: '${w['name'] ?? ''}', ref: '${w['ref'] ?? ''}', highway: '${w['highway'] ?? ''}', meters: toDouble(w['m']))),
      roads: list(j['roads'], (r) => '$r'), signals: toInt(j['signals']),
      events: list(j['events'], (e) => (e as Map).cast<String, dynamic>()),
      limits: list(lim?['table'], (l) => SpeedLimit(kmh: (l['kmh'] as num?)?.round(), source: l['source'] as String?)),
      limitSeg: list(lim?['seg'], toInt),
      flowRuns: list(flow?['runs'], (r) => (from: toInt((r as List)[0]), to: toInt(r[1]), level: toInt(r[2]))),
      flowKnownM: toDouble(flow?['knownM']), alsoShortest: j['alsoShortest'] == true,
    );
  }
}
