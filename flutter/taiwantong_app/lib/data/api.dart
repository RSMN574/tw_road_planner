// 台灣通伺服器 API：統一處理逾時、錯誤訊息與回應外層 {ok, data} / {ok: false, error}
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import '../core/geo.dart';
import '../core/nav_route.dart';
import 'models.dart';

class ApiException implements Exception {
  const ApiException(this.message, {this.code = '', this.retryAfterS});

  /// 給使用者看的中文說明（優先用伺服器回的）。
  final String message;
  final String code;
  final int? retryAfterS;
  @override
  String toString() => message;
}

typedef RouteResult = ({List<NavRoute> routes, List<String> notes});
typedef TransitResult = ({List<Itinerary> itineraries, List<String> notes, double? walkOnlyM, double? walkOnlyS, BikeOnly? bikeOnly});

class Api {
  Api(this.base, {http.Client? client}) : _client = client ?? http.Client();

  /// 結尾一定有「/」，例如 https://rsmn574.com/map/。
  final String base;
  final http.Client _client;
  String get tileTemplate => '${base}api/v1/osm/mvt/{z}/{x}/{y}.mvt';

  void close() => _client.close();

  Future<Map<String, dynamic>> get(String path, [Map<String, String> query = const {}, Duration timeout = const Duration(seconds: 20)]) async {
    final uri = Uri.parse('${base}api/v1/$path').replace(queryParameters: query.isEmpty ? null : query);
    final http.Response res;
    try {
      res = await _client.get(uri, headers: const {'accept': 'application/json'}).timeout(timeout);
    } on TimeoutException {
      throw const ApiException('伺服器太久沒有回應，請再試一次', code: 'TIMEOUT');
    } on SocketException {
      throw const ApiException('連不上伺服器，請確認網路', code: 'OFFLINE');
    } on HandshakeException {
      throw const ApiException('伺服器的安全憑證有問題，無法連線', code: 'TLS');
    } on http.ClientException {
      throw const ApiException('連不上伺服器，請確認網路', code: 'OFFLINE');
    }
    Object? j;
    try {
      j = jsonDecode(utf8.decode(res.bodyBytes));
    } on FormatException {
      j = null; // Cloudflare 或反向代理的錯誤頁不是 JSON
    }
    if (j is Map<String, dynamic> && j['ok'] == true && j['data'] is Map) return (j['data'] as Map).cast<String, dynamic>();
    final e = j is Map ? j['error'] : null;
    if (e is Map) {
      throw ApiException('${e['message'] ?? '伺服器錯誤（${res.statusCode}）'}', code: '${e['code'] ?? ''}', retryAfterS: int.tryParse(res.headers['retry-after'] ?? '') ?? (e['retryAfter'] as num?)?.toInt());
    }
    throw ApiException(res.statusCode >= 500 ? '伺服器暫時無法使用（${res.statusCode}）' : '伺服器的回應無法辨識（${res.statusCode}）', code: 'HTTP_${res.statusCode}');
  }

  Future<Map<String, dynamic>> health() => get('health', const {}, const Duration(seconds: 10));

  /// 伺服器有沒有向量圖磚（舊版沒有這個 API，會回 404）。其他錯誤照常丟出。
  Future<bool> hasVectorTiles() async {
    final res = await _client.get(Uri.parse('${base}api/v1/osm/mvt/7/107/55.mvt')).timeout(const Duration(seconds: 30));
    return res.statusCode != 404;
  }

  Future<List<Place>> searchPlaces(String q, {LatLon? near, int limit = 20}) async {
    final d = await get('poi/search', {'q': q, 'limit': '$limit', if (near != null) 'near': near.query});
    return _places(d);
  }

  Future<List<Place>> searchRoads(String q, {LatLon? near}) async {
    final d = await get('osm/search', {'q': q, if (near != null) 'near': near.query});
    return [for (final r in (d['results'] as List? ?? const []).take(8)) Place.fromRoad((r as Map).cast<String, dynamic>())];
  }

  /// 這條路和哪些路相交（依路名與行政區）。
  Future<List<Place>> crossings(Place road) async {
    final d = await get('osm/road', {'name': road.name, 'area': road.address ?? '', 'near': road.at.query});
    return [for (final c in d['crossings'] as List? ?? const []) Place(name: '${road.name}與${c['name']}路口', at: LatLon((c['lat'] as num).toDouble(), (c['lon'] as num).toDouble()), address: road.address, kind: '路口', icon: 'crossing')];
  }

  Future<List<Place>> category(String code, LatLon near, {int limit = 30}) async => _places(await get('poi/search', {'category': code, 'near': near.query, 'limit': '$limit'}));

  static List<Place> _places(Map<String, dynamic> d) => [for (final r in d['results'] as List? ?? const []) Place.fromPoi((r as Map).cast<String, dynamic>())];

  Future<Place> placeDetail(String id) async => Place.fromPoi(await get('poi/detail', {'id': id}));

  /// 這個座標附近的路名（給「地圖上的位置」一個看得懂的名稱）；找不到回 null。
  Future<String?> roadNameNear(LatLon p) async {
    final d = await get('osm/nearest', {'lat': '${p.lat}', 'lon': '${p.lon}'});
    final n = '${d['name'] ?? ''}';
    return n.isEmpty ? null : n;
  }

  Future<RouteResult> route(LatLon from, LatLon to, String mode, {double? heading, bool alternatives = true}) async {
    final d = await get('osm/route', {'from': from.query, 'to': to.query, 'mode': mode, 'alternatives': alternatives ? 'all' : '0', if (heading != null) 'heading': heading.round().toString()}, const Duration(seconds: 65));
    return (
      routes: [for (final r in d['routes'] as List? ?? const []) if ((r as Map)['ok'] != false && (r['geometry'] as List? ?? const []).length > 1) NavRoute.fromJson(r.cast<String, dynamic>())],
      notes: [for (final n in d['notes'] as List? ?? const []) '$n'],
    );
  }

  Future<TransitResult> transitPlan(LatLon from, LatLon to, {DateTime? departTaipei, required Set<String> modes}) async {
    final t = departTaipei;
    String two(int v) => v.toString().padLeft(2, '0');
    final d = await get('transit/plan', {
      'from': from.query, 'to': to.query, 'modes': modes.difference({'bike'}).join(','), 'bike': modes.contains('bike') ? '1' : '0',
      'depart': t == null ? 'now' : '${t.year}-${two(t.month)}-${two(t.day)}T${two(t.hour)}:${two(t.minute)}',
    }, const Duration(seconds: 65));
    final w = d['walkOnly'] as Map?, b = d['bikeOnly'] as Map?;
    return (
      itineraries: [for (final i in d['itineraries'] as List? ?? const []) Itinerary.fromJson((i as Map).cast<String, dynamic>())],
      notes: [for (final n in d['notes'] as List? ?? const []) '$n'],
      walkOnlyM: (w?['distanceM'] as num?)?.toDouble(), walkOnlyS: (w?['durationS'] as num?)?.toDouble(),
      bikeOnly: b == null ? null : BikeOnly.fromJson(b.cast<String, dynamic>()),
    );
  }

  Future<List<BusStop>> stops({required double w, required double s, required double e, required double n}) async {
    final d = await get('transit/stops', {'bbox': [w, s, e, n].map((v) => v.toStringAsFixed(5)).join(',')});
    return [for (final x in d['stops'] as List? ?? const []) BusStop.fromJson((x as Map).cast<String, dynamic>())];
  }

  Future<StopBoard> stopBoard(String uid) async => StopBoard.fromJson(await get('transit/stop', {'uid': uid}, const Duration(seconds: 30)));
  Future<LiveRoute> liveRoute(String pattern) async => LiveRoute.fromJson(await get('transit/vehicles', {'pattern': pattern}, const Duration(seconds: 30)));
}
