// 伺服器 /api/v1/osm/route 的一條路線（導航核心與畫面共用）
import 'geo.dart';

/// 轉彎前的一個車道（由左到右）。
class Lane {
  const Lane({required this.dirs, required this.ok, this.use});

  /// OSM 登錄的箭頭方向；空的＝沒有標線資料。
  final List<String> dirs;
  final bool ok;

  /// 這次要走的方向。
  final String? use;
}

/// 車道建議。[fromOsm]＝實際登錄的標線；否則只是依車道數推估靠哪一側。
class LaneGuide {
  const LaneGuide({required this.fromOsm, required this.lanes, this.text = ''});
  final bool fromOsm;
  final List<Lane> lanes;
  final String text;
  String get note => fromOsm ? text : '$text（推估，依現場標線）';
  String get label => '共 ${lanes.length} 個車道，${fromOsm ? '可走' : '建議'}左邊數來第 ${[for (final (i, l) in lanes.indexed) if (l.ok) i + 1].join('、')} 車道';

  static LaneGuide? fromJson(Object? j) {
    if (j is! Map || j['lanes'] is! List || (j['lanes'] as List).isEmpty) return null;
    return LaneGuide(
      fromOsm: j['source'] == 'osm', text: '${j['text'] ?? ''}',
      lanes: [for (final l in j['lanes'] as List) Lane(dirs: [for (final d in (l as Map)['dirs'] as List? ?? const []) '$d'], ok: l['ok'] == true, use: l['use'] as String?)],
    );
  }
}

class NavStep {
  const NavStep({required this.index, required this.type, this.dir = '', this.road = '', this.waypoint = 0, this.twoStage = false, this.distanceFromPrevM = 0, this.lanes, this.exitRef = '', this.exitName = '', this.isExit = false, this.to = const [], this.refs = const [], this.merge = false, this.side = ''});
  final int index, waypoint;
  final double distanceFromPrevM;

  /// start、straight、slight、turn、sharp、uturn、ferry、waypoint、arrive。
  final String type;

  /// left、right 或空字串。
  final String dir;
  final String road;
  final bool twoStage;
  final LaneGuide? lanes;

  /// 出口（交流道）的編號與名稱；[to]＝路標上的方向；[refs]＝路標上的路線編號。都是 OSM 登錄的，沒有登錄就是空的。
  final bool isExit, merge;
  final String exitRef, exitName;
  final List<String> to, refs;

  /// 抵達時目的地在哪一側：left、right 或空字串（就在路上、無法判斷）。
  final String side;
  bool get hasSign => exitRef.isNotEmpty || exitName.isNotEmpty || to.isNotEmpty || refs.isNotEmpty;

  bool get isTurn => const {'slight', 'turn', 'sharp', 'uturn'}.contains(type);

  factory NavStep.fromJson(Map<String, dynamic> j) => NavStep(
        index: (j['index'] as num).toInt(),
        type: '${j['type']}',
        dir: '${j['dir'] ?? ''}',
        road: '${j['road'] ?? ''}',
        waypoint: (j['waypoint'] as num? ?? 0).toInt(),
        twoStage: j['twoStage'] == 'yes',
        lanes: LaneGuide.fromJson(j['lanes']),
        isExit: j['exit'] is Map, exitRef: '${(j['exit'] as Map?)?['ref'] ?? ''}', exitName: '${(j['exit'] as Map?)?['name'] ?? ''}',
        to: [for (final x in j['to'] as List? ?? const []) '$x'], refs: [for (final x in j['ref'] as List? ?? const []) '$x'],
        merge: j['merge'] == true, side: '${j['side'] ?? ''}',
        distanceFromPrevM: (j['distanceFromPrev'] as num? ?? 0).toDouble(),
      );
}

class RouteWay {
  const RouteWay({required this.name, required this.ref, required this.highway, required this.meters});
  final String name, ref, highway;
  final double meters;
  String get label => name.isNotEmpty ? name : ref;
}

/// 國道或快速公路沿途的一個出口、系統交流道或服務區（伺服器只回傳 OSM 有登錄的）。
class HighwayPoint {
  const HighwayPoint({required this.index, required this.from, required this.kind, this.ref = '', this.name = '', this.to = const [], this.road = '', this.bound = '', this.take = false});

  /// 路線座標序號；[from]＝這一段快速道路的起點。
  final int index, from;

  /// exit、system、service。
  final String kind;
  final String ref, name, road, bound;
  final List<String> to;

  /// 這條路線就從這裡下去。
  final bool take;
  bool get isService => kind == 'service';
  String get badge => isService ? '服務區' : ref.isEmpty ? '出口' : ref;

  factory HighwayPoint.fromJson(Map<String, dynamic> j) => HighwayPoint(
        index: (j['index'] as num).toInt(), from: (j['from'] as num? ?? 0).toInt(), kind: '${j['kind'] ?? 'exit'}', ref: '${j['ref'] ?? ''}', name: '${j['name'] ?? ''}',
        to: [for (final x in j['to'] as List? ?? const []) '$x'], road: '${j['road'] ?? ''}', bound: '${j['bound'] ?? ''}', take: j['take'] == true,
      );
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
    this.flowKnownM = 0, this.alsoShortest = false, this.estimate = '', this.highway = const [],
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
  final List<HighwayPoint> highway;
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
      highway: list(j['highway'], (x) => HighwayPoint.fromJson((x as Map).cast<String, dynamic>())),
    );
  }
}
