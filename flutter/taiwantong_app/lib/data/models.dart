// 伺服器回傳資料的型別（地點、大眾運輸方案、站牌到站、即時車輛）
import '../core/geo.dart';

double? _d(Object? v) => (v as num?)?.toDouble();
String? _s(Object? v) => v == null || '$v'.isEmpty ? null : '$v';
Map<String, dynamic> _m(Object? v) => (v as Map? ?? const {}).cast<String, dynamic>();
List<LatLon> _coords(Object? v) => [for (final p in v as List? ?? const []) LatLon.fromLonLat(p as List)];

class Place {
  const Place({required this.name, required this.at, this.id, this.kind, this.icon = 'pin', this.address, this.openText, this.open, this.hours, this.phone, this.website, this.nearRoad, this.isMyLocation = false, this.approx = false});
  final String name;
  final LatLon at;

  /// kind：類別名稱（停車場、道路…）；open：open、closed、unknown。
  final String? id, kind, address, openText, open, hours, phone, website, nearRoad;
  final String icon;
  final bool isMyLocation;

  /// 沒有這個門牌，回傳的是最接近的一個。
  final bool approx;

  /// 有行政區的道路：可以再選路口。
  bool get hasCrossings => icon == 'road' && address != null;
  bool get isPrecise => icon == 'door' || icon == 'crossing';

  factory Place.fromPoi(Map<String, dynamic> j) => Place(
        id: _s(j['id']), name: _s(j['name']) ?? _s(j['categoryLabel']) ?? '地點', at: LatLon(_d(j['lat'])!, _d(j['lon'])!), kind: _s(j['categoryLabel']), icon: _s(j['icon']) ?? 'pin',
        address: _s(j['address']), open: _s(j['open']), openText: _s(j['openText']), hours: _s(j['hours']), phone: _s(j['phone']), website: _s(j['website']), nearRoad: _s(j['nearRoad']),
      );

  /// osm/search 的一筆（道路、路口、門牌）。舊版伺服器沒有 kind、area。
  factory Place.fromRoad(Map<String, dynamic> j) {
    final kind = _s(j['kind']) ?? 'road', m = _d(j['lengthM']);
    return Place(
      name: _s(j['name']) ?? '道路', at: LatLon(_d(j['lat'])!, _d(j['lon'])!), address: _s(j['area']), approx: j['approx'] == true,
      kind: switch (kind) { 'address' => '門牌', 'crossing' => '路口', _ => m == null || m <= 0 ? '道路' : '道路（全長 ${m >= 1000 ? '${(m / 1000).toStringAsFixed(1)} 公里' : '${m.round()} 公尺'}）' },
      icon: switch (kind) { 'address' => 'door', 'crossing' => 'crossing', _ => 'road' },
    );
  }

  /// 存在手機裡的只有名稱、座標、類別與地點代碼。
  Map<String, dynamic> toStored() => {'name': name, 'lat': at.lat, 'lon': at.lon, 'id': ?id, 'kind': ?kind, 'icon': icon};
  factory Place.fromStored(Map<String, dynamic> j) => Place(name: '${j['name']}', at: LatLon(_d(j['lat'])!, _d(j['lon'])!), id: _s(j['id']), kind: _s(j['kind']), icon: _s(j['icon']) ?? 'pin');

  bool same(Place o) => id != null && id == o.id || distanceM(at, o.at) < 15 && name == o.name;
}

/// 台北時間（伺服器給 UTC）；不受手機時區影響。
DateTime taipei(DateTime t) => t.toUtc().add(const Duration(hours: 8));
DateTime _time(Object? iso) => DateTime.parse('$iso');

class TransitPoint {
  const TransitPoint({required this.name, this.uid, this.at, this.mode});
  final String name;
  final String? uid, mode;
  final LatLon? at;
  factory TransitPoint.fromJson(Object? v) {
    final j = _m(v), lat = _d(j['lat']), lon = _d(j['lon']);
    return TransitPoint(name: '${j['name'] ?? ''}', uid: _s(j['uid']), mode: _s(j['mode']), at: lat != null && lon != null ? LatLon(lat, lon) : null);
  }
}

/// YouBike 站現在的車輛數；沒有即時資料時是 null（不顯示，不假裝有車）。
typedef BikeLive = ({int bikes, int? docks});
BikeLive? _bikeLive(Object? v) {
  final j = _m(v), n = j['bikes'] as num?;
  return n == null ? null : (bikes: n.toInt(), docks: (j['docks'] as num?)?.toInt());
}

/// 起終點很近時，全程騎 YouBike。
class BikeOnly {
  const BikeOnly({required this.from, required this.to, required this.durationS, required this.distanceM, required this.walkM, this.live});
  final TransitPoint from, to;
  final double durationS, distanceM, walkM;
  final BikeLive? live;
  factory BikeOnly.fromJson(Map<String, dynamic> j) => BikeOnly(
        from: TransitPoint.fromJson(j['from']), to: TransitPoint.fromJson(j['to']), durationS: _d(j['durationS']) ?? 0, distanceM: _d(j['distanceM']) ?? 0, walkM: _d(j['walkM']) ?? 0, live: _bikeLive(j['live']),
      );
}

class Leg {
  const Leg({
    required this.type, required this.from, required this.to, required this.departAt, required this.arriveAt, required this.durationS, this.distanceM = 0, this.routeName, this.trainNo,
    this.trainType, this.headsign, this.stops = 0, this.stopList = const [], this.timingKind, this.headwayS, this.estimated = false, this.delayMin = 0, this.fare, this.coords = const [], this.straightLine = false, this.bikeLive,
  });
  final BikeLive? bikeLive;

  /// WALK、TRANSFER、WAIT、BUS_RIDE、METRO_RIDE、LIGHT_RAIL_RIDE、TRAIN_RIDE、THSR_RIDE、BIKE_RIDE（YouBike）。
  final String type;
  final TransitPoint from, to;
  final DateTime departAt, arriveAt;
  final double durationS, distanceM;
  final String? routeName, trainNo, trainType, headsign, timingKind;
  final int stops, delayMin;
  final List<TransitPoint> stopList;
  final (double, double)? headwayS;
  final bool estimated;
  final int? fare;
  final List<LatLon> coords;

  /// 沒有線形資料，地圖上只能畫站與站之間的直線。
  final bool straightLine;

  bool get isRide => type.endsWith('_RIDE');
  bool get isBike => type == 'BIKE_RIDE';
  bool get isBus => type == 'BUS_RIDE';

  factory Leg.fromJson(Map<String, dynamic> j) {
    final t = _m(j['timing']), hw = t['headwayS'] as List?, geo = _m(j['geometry']), at = j['at'];
    return Leg(
      type: '${j['type']}', from: TransitPoint.fromJson(j['from'] ?? at), to: TransitPoint.fromJson(j['to'] ?? at), departAt: _time(j['departAt']), arriveAt: _time(j['arriveAt'] ?? j['departAt']),
      durationS: _d(j['durationS']) ?? 0, distanceM: _d(j['distanceM']) ?? 0, routeName: _s(j['routeName']), trainNo: _s(j['trainNo']), trainType: _s(j['trainType']), headsign: _s(j['headsign']),
      stops: (j['stops'] as num? ?? 0).toInt(), stopList: [for (final s in j['stopList'] as List? ?? const []) TransitPoint.fromJson(s)],
      timingKind: _s(t['kind']), headwayS: hw != null && hw.length > 1 ? (_d(hw[0])!, _d(hw[1])!) : null, estimated: t['estimated'] == true || j['estimated'] == true, delayMin: (t['delayMin'] as num? ?? 0).toInt(),
      fare: (_m(j['fare'])['price'] as num?)?.toInt(), coords: _coords(geo['coords']), straightLine: '${geo['source'] ?? ''}'.contains('直線'),
      bikeLive: _bikeLive(j['live']),
    );
  }
}

class Itinerary {
  const Itinerary({required this.departAt, required this.arriveAt, required this.durationS, required this.waitS, required this.walkM, required this.transfers, required this.fareTotal, required this.fareComplete, required this.tags, required this.estimated, required this.notes, required this.legs, this.bikeM = 0});

  /// 騎 YouBike 的公尺數；沒有騎車是 0。
  final double bikeM;
  final DateTime departAt, arriveAt;
  final double durationS, waitS, walkM;
  final int transfers;
  final int? fareTotal;
  final bool fareComplete, estimated;
  final List<String> tags, notes;
  final List<Leg> legs;

  factory Itinerary.fromJson(Map<String, dynamic> j) {
    final f = _m(j['fare']);
    return Itinerary(
      departAt: _time(j['departAt']), arriveAt: _time(j['arriveAt']), durationS: _d(j['durationS']) ?? 0, waitS: _d(j['waitS']) ?? 0, walkM: _d(j['walkM']) ?? 0, transfers: (j['transfers'] as num? ?? 0).toInt(), bikeM: _d(j['bikeM']) ?? 0,
      fareTotal: (f['total'] as num?)?.toInt(), fareComplete: f['complete'] == true, estimated: j['estimated'] == true,
      tags: [for (final t in j['tags'] as List? ?? const []) '$t'], notes: [for (final n in j['notes'] as List? ?? const []) '$n'],
      legs: [for (final l in j['legs'] as List? ?? const []) Leg.fromJson((l as Map).cast<String, dynamic>())],
    );
  }
}

class BusStop {
  const BusStop({required this.uid, required this.name, required this.at, this.routes});
  final String uid, name;
  final LatLon at;
  final int? routes;
  factory BusStop.fromJson(Map<String, dynamic> j) => BusStop(uid: '${j['uid']}', name: '${j['name']}', at: LatLon(_d(j['lat'])!, _d(j['lon'])!), routes: (j['routes'] as num?)?.toInt());
}

typedef Arrival = ({double etaS, String? plate, bool last});
typedef ClockTime = ({DateTime at, bool estimated});

ClockTime? _clock(Object? v) {
  final j = _m(v), ms = j['ms'] as num?;
  return ms == null ? null : (at: DateTime.fromMillisecondsSinceEpoch(ms.toInt(), isUtc: true), estimated: j['est'] == true);
}

/// 站牌上的一條路線（各方向、子路線分開）。
class StopRoute {
  const StopRoute({required this.pattern, required this.name, required this.destination, required this.state, required this.label, required this.arrivals, this.nextBus, this.next = const [], this.last, this.freqMin});
  final String pattern, name, destination;

  /// realtime、scheduled、stale、nodata、notDeparted、noStop、ended、suspended、terminal、error、status。
  final String state, label;
  final List<Arrival> arrivals;
  final DateTime? nextBus;
  final List<ClockTime> next;
  final ClockTime? last;

  /// 班距（分鐘，最短與最長）。
  final (int, int)? freqMin;

  factory StopRoute.fromJson(Map<String, dynamic> j) {
    final rt = _m(j['rt']), sch = _m(j['scheduled']), f = _m(sch['freq']), nb = rt['nextBusMs'] as num?, sub = _s(j['subName']);
    return StopRoute(
      pattern: '${j['pattern']}', name: sub != null && sub != j['name'] ? '${j['name']} $sub' : '${j['name']}', destination: '${j['destination'] ?? ''}', state: '${rt['state'] ?? 'nodata'}', label: '${rt['label'] ?? '無資料'}',
      arrivals: [for (final a in rt['arrivals'] as List? ?? const []) (etaS: _d(a['etaS']) ?? 0, plate: _s(a['plate']), last: a['last'] == true)],
      nextBus: nb == null ? null : DateTime.fromMillisecondsSinceEpoch(nb.toInt(), isUtc: true),
      next: [for (final n in sch['next'] as List? ?? const []) ?_clock(n)], last: _clock(sch['last']),
      freqMin: f['minS'] is num && f['maxS'] is num ? (((f['minS'] as num) / 60).round(), ((f['maxS'] as num) / 60).round()) : null,
    );
  }

  /// 排序用：最快到站的秒數；沒有班次的排最後。
  double sortKey(DateTime now) => state == 'realtime' && arrivals.isNotEmpty
      ? arrivals.first.etaS
      : (nextBus ?? next.firstOrNull?.at)?.difference(now).inSeconds.toDouble() ?? (freqMin != null ? 1e6 : 1e9);
}

class StopBoard {
  const StopBoard({required this.stop, required this.routes, required this.realtime, required this.fetchedAt, required this.errors});
  final BusStop stop;
  final List<StopRoute> routes;
  final bool realtime;
  final DateTime fetchedAt;
  final List<String> errors;
  factory StopBoard.fromJson(Map<String, dynamic> j) => StopBoard(
        stop: BusStop.fromJson(_m(j['stop'])), routes: [for (final r in j['routes'] as List? ?? const []) StopRoute.fromJson((r as Map).cast<String, dynamic>())], realtime: j['realtime'] == true,
        fetchedAt: DateTime.fromMillisecondsSinceEpoch((j['fetchedAt'] as num? ?? 0).toInt(), isUtc: true), errors: [for (final e in j['errors'] as List? ?? const []) e is Map ? '${e['message'] ?? e}' : '$e'],
      );
}

class LiveBus {
  const LiveBus({required this.plate, required this.at, required this.azimuth, required this.ageS, required this.stale, required this.nextStop, required this.nextEtaS, required this.currentStop});
  final String plate;
  final LatLon at;
  final double? azimuth, nextEtaS;
  final int ageS;
  final bool stale;
  final String? nextStop, currentStop;
  factory LiveBus.fromJson(Map<String, dynamic> j) => LiveBus(
        plate: '${j['plate'] ?? '車牌不明'}', at: LatLon.fromLonLat(j['pos'] as List), azimuth: _d(j['azimuth']), ageS: (j['ageS'] as num? ?? 0).toInt(), stale: j['stale'] == true,
        nextStop: _s(_m(j['next'])['name']), nextEtaS: _d(_m(j['next'])['etaS']), currentStop: _s(_m(j['current'])['name']),
      );
}

class LiveRoute {
  const LiveRoute({required this.pattern, required this.name, required this.destination, required this.coords, required this.stops, required this.buses, required this.realtime, this.note});
  final String pattern, name, destination;
  final List<LatLon> coords;
  final List<BusStop> stops;
  final List<LiveBus> buses;
  final bool realtime;
  final String? note;
  factory LiveRoute.fromJson(Map<String, dynamic> j) {
    final r = _m(j['route']), stops = [for (final s in j['stops'] as List? ?? const []) BusStop.fromJson((s as Map).cast<String, dynamic>())], c = _coords(_m(j['shape'])['coords']);
    return LiveRoute(
      pattern: '${r['pattern']}', name: '${r['name']}', destination: '${r['destination'] ?? ''}', coords: c.length > 1 ? c : [for (final s in stops) s.at], stops: stops,
      buses: [for (final v in j['vehicles'] as List? ?? const []) if ((v as Map)['pos'] is List) LiveBus.fromJson(v.cast<String, dynamic>())], realtime: j['realtime'] == true, note: _s(j['note']),
    );
  }
}
