// 各面板的狀態與它們在地圖上的內容
import 'dart:async';

import 'package:flutter/material.dart';

import '../core/geo.dart';
import '../core/nav_camera.dart';
import '../core/nav_route.dart';
import '../core/navigation_engine.dart';
import '../data/api.dart';
import '../data/models.dart';
import '../map/map_handle.dart';
import '../map/map_icons.dart';
import '../map/map_style.dart';
import '../services/nav_session.dart';
import 'app_model.dart';

/// 定時更新：只在面板顯示中而且 App 在前景時才向伺服器要資料。
mixin _Polling on PanelModel {
  Timer? _timer;
  void startPolling(Duration every, Future<void> Function() f) {
    _timer?.cancel();
    _timer = Timer.periodic(every, (_) {
      if (WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) return;
      unawaited(f());
    });
  }

  void stopPolling() => _timer?.cancel();

  @override
  void dispose() {
    stopPolling();
    super.dispose();
  }
}

// ---------- 地點 ----------
class PlacePanel extends PanelModel {
  PlacePanel(super.app, this.place);
  Place place;

  @override
  bool get showsStops => true;
  @override
  void show() {
    app.map.setData(MapSources.pins, [pointFeature(place.at, {'icon': placeMarker(place.icon), 'order': 1})]);
    unawaited(_detail());
  }

  @override
  void frame() => unawaited(app.map.moveTo(place.at, zoom: app.map.zoom < 14 ? 16 : null));

  Future<void> _detail() async {
    final id = place.id;
    try {
      if (id != null && place.hours == null) {
        final d = await app.api.placeDetail(id);
        place = Place(id: d.id, name: place.name, at: place.at, kind: d.kind, icon: d.icon, address: d.address, open: d.open, openText: d.openText, hours: d.hours, phone: d.phone, website: d.website, nearRoad: d.nearRoad ?? place.nearRoad);
      } else if (id == null && place.nearRoad == null && place.kind != '道路') {
        final road = await app.api.roadNameNear(place.at);
        if (road != null) place = Place(name: place.name, at: place.at, kind: place.kind, icon: place.icon, nearRoad: road);
      }
      changed();
    } on ApiException catch (e) {
      debugPrint('地點詳細資料載入失敗：$e'); // 名稱、座標與路線仍可使用
    }
  }
}

// ---------- 附近類別 ----------
class ResultsPanel extends PanelModel {
  ResultsPanel(super.app, {required this.code, required this.label, required this.near}) {
    unawaited(load());
  }
  final String code, label;
  LatLon near;
  Load<List<Place>> results = const Load.loading();

  Future<void> load() async {
    results = const Load.loading();
    changed();
    final r = await attempt(() => app.api.category(code, near));
    if (disposed) return;
    results = r;
    changed();
    if (visible) {
      show();
      frame();
    }
  }

  @override
  void show() => app.map.setData(MapSources.pins, [for (final (i, p) in (results.value ?? const <Place>[]).indexed) pointFeature(p.at, {'icon': placeMarker(p.icon, small: true), 'order': 100 - i, 'i': i})]);
  @override
  void frame() {
    final v = results.value;
    if (v != null && v.isNotEmpty) unawaited(app.map.fit([for (final p in v.take(12)) p.at]));
  }
}

// ---------- 公車站牌 ----------
class StopPanel extends PanelModel with _Polling {
  StopPanel(super.app, {required this.uid, required this.name, required this.at}) {
    unawaited(load());
  }
  final String uid, name;
  final LatLon at;
  Load<StopBoard> board = const Load.loading();

  /// 更新失敗但還有上一次的資料。
  String? refreshError;

  Future<void> load() async {
    if (board.error != null) board = const Load.loading();
    changed();
    final r = await attempt(() => app.api.stopBoard(uid));
    if (disposed) return;
    refreshError = r.error?.message;
    if (r.error == null || board.value == null) board = r;
    changed();
  }

  @override
  bool get showsStops => true;
  @override
  void show() {
    app.selectedStop = uid;
    startPolling(const Duration(seconds: 20), load);
  }

  @override
  void hide() {
    app.selectedStop = null;
    stopPolling();
  }

  @override
  void frame() => unawaited(app.map.moveTo(at, zoom: app.map.zoom < 15 ? 16 : null));
}

// ---------- 一條公車路線的即時車輛 ----------
class BusRoutePanel extends PanelModel with _Polling {
  BusRoutePanel(super.app, {required this.pattern, required this.name, required this.destination, this.fromStopUid}) {
    unawaited(load());
  }
  final String pattern, name, destination;

  /// 從哪個站牌點進來的（清單上標示）。
  final String? fromStopUid;
  Load<LiveRoute> route = const Load.loading();
  String? refreshError;

  Future<void> load() async {
    final first = route.value == null;
    if (route.error != null) route = const Load.loading();
    changed();
    final r = await attempt(() => app.api.liveRoute(pattern));
    if (disposed) return;
    refreshError = r.error?.message;
    if (r.error == null || route.value == null) route = r;
    changed();
    if (visible) {
      _draw();
      if (first) frame();
    }
  }

  @override
  void show() {
    _draw();
    startPolling(const Duration(seconds: 15), load);
  }

  @override
  void hide() => stopPolling();

  void _draw() {
    final r = route.value;
    if (r == null) return;
    app.map
      ..setData(MapSources.legs, [if (r.coords.length > 1) lineFeature(r.coords, {'color': '#16803c', 'dash': 0})])
      ..setData(MapSources.points, [for (final s in r.stops) pointFeature(s.at, {'color': s.uid == fromStopUid ? '#d32f2f' : '#16803c', 'name': s.name})])
      ..setData(MapSources.buses, [for (final b in r.buses) pointFeature(b.at, {'icon': b.stale ? 'bus-old' : 'bus', 'plate': b.plate})]);
  }

  @override
  void frame() {
    final c = route.value?.coords;
    if (c != null) unawaited(app.map.fit(c));
  }
}

// ---------- 路線規劃 ----------
const legColors = {'WALK': '#64748b', 'TRANSFER': '#64748b', 'BUS_RIDE': '#16803c', 'METRO_RIDE': '#dc2626', 'LIGHT_RAIL_RIDE': '#0d9488', 'TRAIN_RIDE': '#1d4ed8', 'THSR_RIDE': '#ea580c', 'BIKE_RIDE': '#a16207'};
const transitModes = {'bus': '公車', 'metro': '捷運', 'lrt': '輕軌', 'tra': '台鐵', 'thsr': '高鐵', 'bike': 'YouBike'};

List<LatLon> drawItinerary(MapHandle map, Itinerary it) {
  final legs = [for (final l in it.legs) if (l.coords.length > 1) l];
  map
    ..setData(MapSources.legs, [for (final l in legs) lineFeature(l.coords, {'color': legColors[l.type] ?? '#64748b', 'dash': l.isRide ? 0 : 1})])
    ..setData(MapSources.points, [
      for (final l in legs)
        if (l.isRide) ...[for (final p in [l.from, l.to]) if (p.at != null) pointFeature(p.at!, {'color': legColors[l.type] ?? '#64748b', 'name': p.name})],
    ]);
  return [for (final l in legs) ...l.coords];
}

class PlanPanel extends PanelModel {
  /// from 為 null＝目前位置。
  PlanPanel(super.app, {this.from, required this.to}) : mode = app.settings.mode {
    unawaited(plan());
  }
  Place? from;
  Place? to;

  /// car、moto（一般機車）、heavy（大型重機）、transit、bike、walk。
  String mode;

  /// 大眾運輸的出發時間（台北時間）；null＝現在。
  DateTime? departAt;
  Set<String> modes = transitModes.keys.toSet();

  Load<RouteResult>? routes;
  Load<TransitResult>? transit;
  int selected = 0, _seq = 0;
  bool needsLocation = false;
  Timer? _retry;

  bool get isTransit => mode == 'transit';
  bool get fromHere => from == null;
  NavRoute? get route => isTransit ? null : routes?.value?.routes.elementAtOrNull(selected);

  Future<void> plan() async {
    final seq = ++_seq, target = to;
    _retry?.cancel();
    selected = 0;
    needsLocation = false;
    routes = transit = null;
    if (target == null) return changed();
    if (isTransit) {
      transit = const Load.loading();
    } else {
      routes = const Load.loading();
    }
    changed();
    _draw();
    var origin = from?.at ?? app.location.position;
    if (origin == null && await app.location.ensure()) {
      await app.location.start();
      origin = await _waitFix();
    }
    if (disposed || seq != _seq) return;
    if (origin == null) {
      needsLocation = true;
      routes = transit = null;
      return changed();
    }
    final start = origin;
    if (isTransit) {
      final r = await attempt(() => app.api.transitPlan(start, target.at, departTaipei: departAt, modes: modes));
      if (disposed || seq != _seq) return;
      transit = r;
      // 伺服器剛啟動時大眾運輸資料要載入 1～2 分鐘：自動再試
      if (r.error?.code == 'TRANSIT_LOADING') _retry = Timer(Duration(seconds: (r.error!.retryAfterS ?? 20).clamp(5, 60)), () => unawaited(plan()));
    } else {
      final r = await attempt(() => app.api.route(start, target.at, mode));
      if (disposed || seq != _seq) return;
      routes = r;
    }
    changed();
    if (visible) {
      _draw();
      frame();
    }
  }

  Future<LatLon?> _waitFix() async {
    for (var i = 0; i < 40 && !disposed; i++) {
      if (app.location.position != null) return app.location.position;
      await Future<void>.delayed(const Duration(milliseconds: 250));
    }
    return null;
  }

  void setMode(String m) {
    if (m == mode) return;
    mode = m;
    app.settings.setMode(m);
    unawaited(plan());
  }

  void setDepart(DateTime? t) {
    departAt = t;
    unawaited(plan());
  }

  void toggleTransitMode(String k) {
    final n = modes.contains(k) ? modes.difference({k}) : modes.union({k});
    if (n.difference({'bike'}).isEmpty) return; // 至少留一種車（YouBike 只是接駁）
    modes = n;
    unawaited(plan());
  }

  void setEnds({Place? from, bool fromHere = false, Place? to}) {
    if (from != null || fromHere) this.from = from;
    if (to != null) this.to = to;
    unawaited(plan());
  }

  /// 起點是「目前位置」時，對調後目的地要用現在的座標。
  bool swap() {
    final here = app.location.position, f = from ?? (here == null ? null : Place(name: '我的位置', at: here));
    if (f == null) return false;
    from = to;
    to = f;
    unawaited(plan());
    return true;
  }

  void select(int i) {
    selected = i;
    _draw();
    changed();
  }

  @override
  void show() => _draw();

  void _draw() {
    if (!visible) return;
    final m = app.map, rs = isTransit ? const <NavRoute>[] : routes?.value?.routes ?? const <NavRoute>[], f = from, t = to;
    m
      ..setData(MapSources.pins, [if (f != null) pointFeature(f.at, {'icon': 'pin-from', 'order': 1}), if (t != null) pointFeature(t.at, {'icon': 'pin-to', 'order': 2})])
      ..setData(MapSources.alternatives, [for (final (i, r) in rs.indexed) if (i != selected) lineFeature(r.coords, {'i': i})])
      ..setData(MapSources.route, routeFeatures(route))
      ..setData(MapSources.legs, const [])
      ..setData(MapSources.points, const []);
    final it = isTransit ? transit?.value?.itineraries.elementAtOrNull(selected) : null;
    if (it != null) drawItinerary(m, it);
  }

  static List<MapFeature> routeFeatures(NavRoute? r) => r == null
      ? const []
      : [
          lineFeature(r.coords, {'level': 0}),
          for (final f in r.flowRuns)
            if (f.level >= 2 && f.level <= 4 && f.to > f.from && f.to < r.coords.length) lineFeature(r.coords.sublist(f.from, f.to + 1), {'level': f.level}),
        ];

  @override
  void frame() {
    final it = transit?.value?.itineraries.elementAtOrNull(selected), r = route;
    final pts = <LatLon>[
      if (r != null) ...r.coords,
      if (isTransit && it != null) for (final l in it.legs) ...l.coords,
      if (r == null) ...[?(from?.at ?? app.location.position), ?to?.at],
    ];
    unawaited(app.map.fit(pts));
  }

  @override
  void dispose() {
    _retry?.cancel();
    super.dispose();
  }
}

// ---------- 大眾運輸方案詳情 ----------
class ItineraryPanel extends PanelModel {
  ItineraryPanel(super.app, {required this.itinerary, required this.fromName, required this.to});
  final Itinerary itinerary;
  final String fromName;
  final Place to;
  List<LatLon> _pts = const [];

  @override
  void show() {
    _pts = drawItinerary(app.map, itinerary);
    app.map.setData(MapSources.pins, [pointFeature(to.at, {'icon': 'pin-to', 'order': 1})]);
  }

  @override
  void frame() => unawaited(app.map.fit(_pts));
  void focusLeg(Leg l) => unawaited(app.map.fit(l.coords.isNotEmpty ? l.coords : [?l.from.at]));
}

// ---------- 導航 ----------
class NavPanel extends PanelModel {
  NavPanel(super.app, {required NavRoute route, required Place to, required String mode, bool simulate = false})
      : session = NavSession(api: app.api, location: app.location, voice: app.voice, destination: to, mode: mode, route: route),
        _camera = NavCamera(mode: mode, headingUp: app.settings.headingUp, tiltOn: app.settings.tilt) {
    session.addListener(_onSession);
    if (simulate) session.simulate();
    unawaited(session.begin());
  }

  final NavSession session;
  NavCamera _camera;

  /// 地圖跟著車輛移動；使用者拖曳地圖後暫停。
  bool following = true;
  int _drawnRoute = -1;
  double? _lastT;
  Size viewport = const Size(400, 800);

  /// 車輛在畫面上的高度（0＝上、1＝下）。
  double get anchorY => app.settings.headingUp ? 0.68 : 0.5;
  double puckBearing = 0, tilt = 0;

  NavState get state => session.state;

  @override
  void show() {
    app
      ..meIcon = 'veh-${navVehicleFor(app.settings.navVehicle, session.mode)}'
      ..hideMe = following;
    _drawRoute();
  }

  @override
  void hide() {
    app
      ..meIcon = 'me'
      ..meBearing = null
      ..hideMe = false;
    unawaited(session.end());
  }

  @override
  void frame() => _follow();

  void _drawRoute() {
    _drawnRoute = session.routeVersion;
    app.map
      ..setData(MapSources.route, PlanPanel.routeFeatures(session.route))
      ..setData(MapSources.pins, [pointFeature(session.destination.at, {'icon': 'pin-to', 'order': 1})]);
  }

  void _onSession() {
    if (disposed) return;
    if (_drawnRoute != session.routeVersion) _drawRoute();
    app.meBearing = state.bearing;
    _drawDone();
    if (following) _follow();
    changed();
  }

  /// 走過的路段變灰（只畫最近 3 公里，避免長途時資料太大）。
  void _drawDone() {
    final t = session.engine.track, s = state.s;
    if (s < 5) return app.map.setData(MapSources.done, const []);
    final a = t.segAt((s - 3000).clamp(0, t.total)), b = t.segAt(s), p = session.route.coords[b], q = session.route.coords[b + 1], len = t.cum[b + 1] - t.cum[b], k = len > 0 ? (s - t.cum[b]) / len : 0.0;
    app.map.setData(MapSources.done, [lineFeature([...session.route.coords.sublist(a, b + 1), LatLon(p.lat + (q.lat - p.lat) * k, p.lon + (q.lon - p.lon) * k)])]);
  }

  void _follow() {
    final f = state.fix, w = viewport.width, h = viewport.height;
    unawaited(app.map.setInsets(EdgeInsets.only(top: (2 * anchorY - 1) * h)));
    if (f == null) {
      final first = session.route.coords.first;
      unawaited(app.map.moveTo(app.location.position ?? first, zoom: 16.5));
      return;
    }
    final dt = _lastT == null ? 1.0 : ((f.timestamp - _lastT!) / 1000).clamp(0.2, 3.0);
    if (_lastT == f.timestamp) return;
    _lastT = f.timestamp;
    // 在路線上時用吸附後的位置與路段方向，箭頭才不會左右晃
    final on = state.status == NavStatus.navigating && state.snapped != null && (state.offsetM ?? 99) < 25, at = on ? state.snapped! : LatLon(f.lat, f.lon);
    final cam = _camera.step(dt, speed: f.speed ?? 0, heading: on && (f.speed ?? 0) > 1 ? state.bearing : f.heading, routeBearing: state.bearing, accuracy: f.accuracy, state: state, aspect: h / w);
    puckBearing = _camera.headingUp ? 0 : f.heading ?? state.bearing ?? 0;
    tilt = cam.tilt;
    // App 在背景或鎖定螢幕時不動地圖，省電
    if (WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) return;
    unawaited(app.map.moveTo(at, zoom: zoomForWidth(cam.widthM, w, at.lat), bearing: cam.bearing, tilt: cam.tilt, duration: Duration(milliseconds: (dt * 1000).round()), linear: true));
  }

  void onGesture() {
    if (!following) return;
    following = false;
    app
      ..hideMe = false
      ..drawMe();
    changed();
  }

  void recenter() {
    following = true;
    _lastT = null;
    app
      ..hideMe = true
      ..drawMe();
    _follow();
    changed();
  }

  /// 看整條路線。
  Future<void> overview() async {
    onGesture();
    await app.map.setInsets(const EdgeInsets.only(top: 150, bottom: 130));
    await app.map.moveTo(app.map.center ?? session.destination.at, bearing: 0, tilt: 0, duration: const Duration(milliseconds: 1));
    await app.map.fit(session.route.coords);
  }

  void setHeadingUp(bool v) {
    app.settings.setHeadingUp(v);
    _camera = NavCamera(mode: session.mode, headingUp: v, tiltOn: app.settings.tilt);
    recenter();
  }

  @override
  void dispose() {
    session
      ..removeListener(_onSession)
      ..dispose();
    super.dispose();
  }
}
