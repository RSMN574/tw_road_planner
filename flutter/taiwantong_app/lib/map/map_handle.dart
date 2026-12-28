// 地圖的操作介面：頁面只呼叫這裡，不直接碰 MapLibre 的控制器
import 'dart:async';
import 'dart:io' show Platform;
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:maplibre_gl/maplibre_gl.dart';

import '../core/geo.dart';
import 'map_icons.dart';
import 'map_style.dart';

typedef MapFeature = Map<String, dynamic>;

MapFeature pointFeature(LatLon p, [Map<String, Object> props = const {}]) => {'type': 'Feature', 'properties': props, 'geometry': {'type': 'Point', 'coordinates': [p.lon, p.lat]}};
MapFeature lineFeature(List<LatLon> pts, [Map<String, Object> props = const {}]) => {'type': 'Feature', 'properties': props, 'geometry': {'type': 'LineString', 'coordinates': [for (final p in pts) [p.lon, p.lat]]}};

/// 點到地圖上的東西：站牌、即時公車、地名或地標；都沒有就是空白處。
typedef MapHit = ({String kind, Map<String, dynamic> props, LatLon at});

class MapHandle extends ChangeNotifier {
  static const taiwanCenter = LatLng(23.7, 120.95), taiwanZoom = 6.8;

  MapLibreMapController? _c;
  final Map<String, List<MapFeature>> _data = {};
  bool _styleReady = false;
  double _dpr = 1;
  EdgeInsets _insets = EdgeInsets.zero;

  bool get ready => _c != null && _styleReady;

  /// 地圖目前的方位角（指北針用）。
  final ValueNotifier<double> bearing = ValueNotifier(0);
  CameraPosition? get camera => _c?.cameraPosition;
  double get zoom => camera?.zoom ?? taiwanZoom;
  LatLon? get center => camera == null ? null : LatLon(camera!.target.latitude, camera!.target.longitude);

  void attach(MapLibreMapController c, double dpr) {
    _c = c;
    _dpr = dpr;
  }

  void detach() {
    _c = null;
    _styleReady = false;
  }

  void styleReloading() => _styleReady = false;

  Future<void> onStyleLoaded(MarkerShape shape) async {
    final c = _c;
    if (c == null) return;
    final icons = await MapIcons.load(_dpr, shape);
    if (_c != c) return;
    for (final e in icons.entries) {
      await c.addImage(e.key, e.value);
    }
    Future<void> symbols(String source, String id, SymbolLayerProperties p, {String? below, String? sourceLayer, double? min, Object? filter}) =>
        c.addSymbolLayer(source, id, p, belowLayerId: below, sourceLayer: sourceLayer, minzoom: min, filter: filter, enableInteraction: false);
    await symbols('osm', 'oneway', const SymbolLayerProperties(iconImage: 'oneway', symbolPlacement: 'line', symbolSpacing: 140, iconRotate: ['match', ['get', 'oneway'], 2, 180, 0], iconRotationAlignment: 'map', iconPadding: 8),
        below: 'road-label', sourceLayer: 'road', min: 15.5, filter: ['has', 'oneway']);
    await symbols('osm', 'place-station-dot', const SymbolLayerProperties(iconImage: ['case', ['<', ['get', 'sub'], 3], 'st-train', 'st-metro'], iconPadding: 1), sourceLayer: 'place', min: 11, filter: ['==', ['get', 'kind'], 'station'], below: 'stop');
    await symbols(MapSources.buses, 'bus', const SymbolLayerProperties(iconImage: ['get', 'icon'], iconAllowOverlap: true, iconSize: 1));
    await symbols(MapSources.me, 'me-heading', const SymbolLayerProperties(iconImage: 'me-heading', iconRotate: ['get', 'heading'], iconRotationAlignment: 'map', iconAllowOverlap: true, iconIgnorePlacement: true),
        filter: ['all', ['has', 'heading'], ['==', ['get', 'icon'], 'me']]);
    await symbols(MapSources.me, 'me', const SymbolLayerProperties(iconImage: ['get', 'icon'], iconRotate: ['coalesce', ['get', 'heading'], 0], iconRotationAlignment: 'map', iconAllowOverlap: true, iconIgnorePlacement: true));
    await symbols(MapSources.pins, 'pin', const SymbolLayerProperties(iconImage: ['get', 'icon'], iconAnchor: 'bottom', iconAllowOverlap: true, symbolSortKey: ['get', 'order']));
    if (_c != c) return;
    _styleReady = true;
    for (final e in _data.entries) {
      await _push(e.key, e.value);
    }
    await c.updateContentInsets(_insets);
    notifyListeners();
  }

  Future<void> _push(String source, List<MapFeature> f) async => _c?.setGeoJsonSource(source, {'type': 'FeatureCollection', 'features': f});

  /// 換掉一個來源的全部內容；樣式還沒載入（或換深淺色）時先記著，載入後補上。
  void setData(String source, List<MapFeature> features) {
    if (features.isEmpty && (_data[source] ?? const []).isEmpty) return;
    _data[source] = features;
    if (ready) unawaited(_push(source, features));
  }

  /// 被面板遮住的範圍：之後的置中都會避開。
  Future<void> setInsets(EdgeInsets v) async {
    if (v == _insets) return;
    _insets = v;
    if (ready) await _c!.updateContentInsets(v);
  }

  Future<void> moveTo(LatLon p, {double? zoom, double? bearing, double? tilt, Duration duration = const Duration(milliseconds: 600), bool linear = false}) async {
    final c = _c, now = camera;
    if (c == null) return;
    await c.easeCamera(
      CameraUpdate.newCameraPosition(CameraPosition(target: LatLng(p.lat, p.lon), zoom: zoom ?? now?.zoom ?? 15, bearing: bearing ?? now?.bearing ?? 0, tilt: tilt ?? now?.tilt ?? 0)),
      duration: duration, interpolation: linear ? CameraAnimationInterpolation.linear : null,
    );
  }

  Future<void> zoomBy(double d) async => _c?.animateCamera(CameraUpdate.zoomBy(d), duration: const Duration(milliseconds: 200));
  Future<void> resetNorth() async {
    final p = camera;
    if (p != null) await moveTo(LatLon(p.target.latitude, p.target.longitude), bearing: 0, tilt: 0);
  }

  /// 把這些點全部放進畫面（避開面板）。
  Future<void> fit(Iterable<LatLon> pts, {double margin = 48}) async {
    final c = _c;
    if (c == null || pts.isEmpty) return;
    var s = 90.0, n = -90.0, w = 180.0, e = -180.0;
    for (final p in pts) {
      s = math.min(s, p.lat);
      n = math.max(n, p.lat);
      w = math.min(w, p.lon);
      e = math.max(e, p.lon);
    }
    if (n - s < 0.0004 && e - w < 0.0004) return moveTo(LatLon((s + n) / 2, (w + e) / 2), zoom: 15.5, bearing: 0, tilt: 0);
    await c.animateCamera(CameraUpdate.newLatLngBounds(LatLngBounds(southwest: LatLng(s, w), northeast: LatLng(n, e)), left: margin + _insets.left, right: margin + _insets.right, top: margin + _insets.top, bottom: margin + _insets.bottom), duration: const Duration(milliseconds: 700));
  }

  Future<({double w, double s, double e, double n})?> visibleBounds() async {
    if (!ready) return null;
    final b = await _c!.getVisibleRegion();
    return (w: b.southwest.longitude, s: b.southwest.latitude, e: b.northeast.longitude, n: b.northeast.latitude);
  }

  Future<MapHit?> hitTest(math.Point<double> p) async {
    if (!ready) return null;
    final r = 18 * (Platform.isAndroid ? _dpr : 1.0), rect = Rect.fromCenter(center: Offset(p.x, p.y), width: r * 2, height: r * 2);
    for (final (kind, layers) in const [('pin', ['pin']), ('bus', ['bus']), ('stop', ['stop']), ('place', ['place-station', 'place-station-dot', 'place-landmark'])]) {
      final f = await _c!.queryRenderedFeaturesInRect(rect, layers, null);
      if (f.isEmpty) continue;
      final j = (f.first as Map).cast<String, dynamic>(), g = j['geometry'] as Map;
      if (g['type'] != 'Point') continue;
      return (kind: kind, props: (j['properties'] as Map? ?? const {}).cast<String, dynamic>(), at: LatLon.fromLonLat(g['coordinates'] as List));
    }
    return null;
  }

  @override
  void dispose() {
    _c = null;
    bearing.dispose();
    super.dispose();
  }
}

/// 畫面寬 widthPx 要涵蓋 widthM 公尺時的縮放層級（MapLibre 以 512 像素圖磚為準）。
double zoomForWidth(double widthM, double widthPx, double lat) => (math.log(40075016.686 * math.cos(lat * math.pi / 180) * widthPx / 512 / widthM) / math.ln2).clamp(5.0, 19.0);
