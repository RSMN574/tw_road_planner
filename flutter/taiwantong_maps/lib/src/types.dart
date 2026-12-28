// 型別：名稱、建構子參數與 google_maps_flutter 相同（LatLng、LatLngBounds、CameraPosition、CameraUpdate、Marker、Polyline、Polygon、Circle…）
// 每個型別都有 toJson()，送給地圖頁（sdk/v1/embed.html）的格式。
import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' show Color, Offset;

import 'package:flutter/foundation.dart' show ValueChanged, VoidCallback, immutable, listEquals;

String _hex(Color c) => '#${(c.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0').toUpperCase()}';
double _alpha(Color c) => ((c.toARGB32() >> 24) & 0xFF) / 255.0;

/// 經緯度（WGS84）。
@immutable
class LatLng {
  const LatLng(double latitude, double longitude)
      : latitude = latitude < -90.0 ? -90.0 : (latitude > 90.0 ? 90.0 : latitude),
        longitude = longitude;
  final double latitude;
  final double longitude;
  Map<String, double> toJson() => {'lat': latitude, 'lng': longitude};
  static LatLng? fromJson(Object? j) {
    if (j is! Map) return null;
    final la = j['lat'], lo = j['lng'];
    if (la is! num || lo is! num) return null;
    return LatLng(la.toDouble(), lo.toDouble());
  }

  @override
  bool operator ==(Object other) => other is LatLng && other.latitude == latitude && other.longitude == longitude;
  @override
  int get hashCode => Object.hash(latitude, longitude);
  @override
  String toString() => 'LatLng($latitude, $longitude)';
}

/// 經緯度範圍（西南角、東北角）。
@immutable
class LatLngBounds {
  LatLngBounds({required this.southwest, required this.northeast}) : assert(southwest.latitude <= northeast.latitude);
  final LatLng southwest;
  final LatLng northeast;
  bool contains(LatLng p) => p.latitude >= southwest.latitude && p.latitude <= northeast.latitude && p.longitude >= southwest.longitude && p.longitude <= northeast.longitude;
  Map<String, Object> toJson() => {'southwest': southwest.toJson(), 'northeast': northeast.toJson()};
  static LatLngBounds? fromJson(Object? j) {
    if (j is! Map) return null;
    final sw = LatLng.fromJson(j['southwest']), ne = LatLng.fromJson(j['northeast']);
    return sw == null || ne == null ? null : LatLngBounds(southwest: sw, northeast: ne);
  }

  @override
  bool operator ==(Object other) => other is LatLngBounds && other.southwest == southwest && other.northeast == northeast;
  @override
  int get hashCode => Object.hash(southwest, northeast);
  @override
  String toString() => 'LatLngBounds($southwest, $northeast)';
}

/// 相機位置（台灣通地圖是 2D 北朝上：bearing、tilt 目前不使用，保留參數與 google_maps_flutter 相容）。
@immutable
class CameraPosition {
  const CameraPosition({required this.target, this.zoom = 0.0, this.bearing = 0.0, this.tilt = 0.0});
  final LatLng target;
  final double zoom;
  final double bearing;
  final double tilt;
  Map<String, Object> toJson() => {'target': target.toJson(), 'zoom': zoom};
  static CameraPosition? fromJson(Object? j) {
    if (j is! Map) return null;
    final t = LatLng.fromJson(j['target']), z = j['zoom'];
    return t == null ? null : CameraPosition(target: t, zoom: z is num ? z.toDouble() : 0.0);
  }

  @override
  bool operator ==(Object other) => other is CameraPosition && other.target == target && other.zoom == zoom;
  @override
  int get hashCode => Object.hash(target, zoom);
  @override
  String toString() => 'CameraPosition(target: $target, zoom: $zoom)';
}

/// 移動相機的指令（與 google_maps_flutter 的 CameraUpdate 相同的工廠方法）。
class CameraUpdate {
  CameraUpdate._(this._json);
  final Map<String, Object> _json;
  static CameraUpdate newCameraPosition(CameraPosition p) => CameraUpdate._({'target': p.target.toJson(), 'zoom': p.zoom});
  static CameraUpdate newLatLng(LatLng p) => CameraUpdate._({'target': p.toJson()});
  static CameraUpdate newLatLngZoom(LatLng p, double zoom) => CameraUpdate._({'target': p.toJson(), 'zoom': zoom});
  static CameraUpdate newLatLngBounds(LatLngBounds b, double padding) => CameraUpdate._({'bounds': b.toJson(), 'padding': padding});
  static CameraUpdate zoomIn() => CameraUpdate._({'zoomBy': 1});
  static CameraUpdate zoomOut() => CameraUpdate._({'zoomBy': -1});
  static CameraUpdate zoomBy(double amount, [Offset? focus]) => CameraUpdate._({'zoomBy': amount});
  static CameraUpdate zoomTo(double zoom) => CameraUpdate._({'zoom': zoom});
  Map<String, Object> toJson() => _json;
}

/// 螢幕座標（地圖元件內的邏輯像素）。
@immutable
class ScreenCoordinate {
  const ScreenCoordinate({required this.x, required this.y});
  final int x;
  final int y;
  Map<String, int> toJson() => {'x': x, 'y': y};
  @override
  bool operator ==(Object other) => other is ScreenCoordinate && other.x == x && other.y == y;
  @override
  int get hashCode => Object.hash(x, y);
}

/// 縮放範圍。
@immutable
class MinMaxZoomPreference {
  const MinMaxZoomPreference(this.minZoom, this.maxZoom);
  final double? minZoom;
  final double? maxZoom;
  static const MinMaxZoomPreference unbounded = MinMaxZoomPreference(null, null);
}

/// 只支援一般地圖（保留列舉與 google_maps_flutter 相容）。
enum MapType { none, normal, satellite, terrain, hybrid }

typedef ArgumentCallback<T> = void Function(T argument);
typedef CameraPositionCallback = void Function(CameraPosition position);

// ---------- 標記 ----------
@immutable
class MarkerId {
  const MarkerId(this.value);
  final String value;
  @override
  bool operator ==(Object other) => other is MarkerId && other.value == value;
  @override
  int get hashCode => value.hashCode;
  @override
  String toString() => 'MarkerId($value)';
}

/// 內建圖標的類別（名稱與 JavaScript SDK 的 taiwantong.maps.markerPresets 相同）。
enum MarkerPreset { pin, from, to, via, home, work, star, food, cafe, store, cart, fuel, charge, parking, bank, health, pill, bed, camera, park, school, temple, toilet, bus, metro, train, transit, bike, car, moto, heavy, warn, taxi, truck, coach, tram, hsr, ferry, plane, gondola, scooter, walk, wheelchair, police, ambulance, firetruck, port }

/// 俯視的車輛與交通工具圖標（車頭朝上；用 [Marker.rotation] 轉方向）。名稱與 JavaScript SDK 的 taiwantong.maps.vehicleIcons 相同。
enum VehicleIcon { arrow, car, taxi, van, truck, moto, heavy, scooter, bike, walk, bus, coach, tram, metro, train, hsr, ferry, plane, police, ambulance, firetruck }

/// 內建圖標的外形。
enum MarkerShape { pin, bubble, pushpin, circle, square, flag, dot, pill }

/// 地圖樣式；auto 跟隨 darkMode。
enum TaiwantongMapStyle { auto, standard, clean, outdoor, vivid, retro, dark, midnight, contrast }

/// 標記的圖示。
@immutable
class BitmapDescriptor {
  const BitmapDescriptor._(this._json);
  final Map<String, Object> _json;
  static const double hueRed = 0.0, hueOrange = 30.0, hueYellow = 60.0, hueGreen = 120.0, hueCyan = 180.0, hueAzure = 210.0, hueBlue = 240.0, hueViolet = 270.0, hueMagenta = 300.0, hueRose = 330.0;
  static const BitmapDescriptor defaultMarker = BitmapDescriptor._({});
  /// 指定色相的預設大頭針（0～360，與 google_maps_flutter 相同）。
  static BitmapDescriptor defaultMarkerWithHue(double hue) => BitmapDescriptor._({'color': _hsvHex(hue)});
  /// 網路圖片（PNG／SVG），width／height 是顯示大小（邏輯像素），錨點預設在底部中央。
  static BitmapDescriptor fromUrl(String url, {double? width, double? height, Offset? anchor}) => BitmapDescriptor._({'url': url, if (width != null) 'width': width, if (height != null) 'height': height, if (anchor != null) 'anchorX': anchor.dx, if (anchor != null) 'anchorY': anchor.dy});
  /// 圖片位元組（例如 rootBundle.load 讀出的資產），以 data URL 傳給地圖。
  static BitmapDescriptor bytes(Uint8List png, {double? width, double? height, String mimeType = 'image/png'}) => fromUrl('data:$mimeType;base64,${base64Encode(png)}', width: width, height: height);
  /// 圓點（例如公車、目前位置）。
  static BitmapDescriptor circle({double radius = 6, Color color = const Color(0xFF4285F4)}) => BitmapDescriptor._({'circle': {'radius': radius, 'color': _hex(color)}});
  /// 內建圖標：[preset] 決定顏色與圖案，[shape] 決定外形（顏色、大小可另外指定）。
  static BitmapDescriptor preset(MarkerPreset preset, {MarkerShape shape = MarkerShape.pin, Color? color, Color? glyphColor, String? label, bool selected = false, double scale = 1}) => BitmapDescriptor._({
        'preset': preset.name, 'shape': shape.name, if (color != null) 'color': _hex(color), if (glyphColor != null) 'glyphColor': _hex(glyphColor), if (label != null) 'label': label, if (selected) 'selected': true, if (scale != 1) 'scale': scale});
  /// 俯視的車輛圖標，中心對準座標；方向用 [Marker.rotation]（度，順時針，0＝朝北）。[size] 是顯示大小（邏輯像素）。
  static BitmapDescriptor vehicle(VehicleIcon vehicle, {Color? color, double size = 40, bool selected = false}) => BitmapDescriptor._({'vehicle': vehicle.name, 'vehicleSize': size, if (color != null) 'color': _hex(color), if (selected) 'selected': true});
  Map<String, Object> toJson() => _json;
  static String _hsvHex(double hue) {
    final h = (hue % 360) / 60, c = 0.85, x = c * (1 - ((h % 2) - 1).abs()), m = 0.92 - c;
    final rgb = h < 1 ? [c, x, 0.0] : h < 2 ? [x, c, 0.0] : h < 3 ? [0.0, c, x] : h < 4 ? [0.0, x, c] : h < 5 ? [x, 0.0, c] : [c, 0.0, x];
    return '#${rgb.map((v) => ((v + m) * 255).round().clamp(0, 255).toRadixString(16).padLeft(2, '0')).join().toUpperCase()}';
  }

  @override
  bool operator ==(Object other) => other is BitmapDescriptor && jsonEncode(other._json) == jsonEncode(_json);
  @override
  int get hashCode => jsonEncode(_json).hashCode;
}

/// 標記的資訊視窗。
@immutable
class InfoWindow {
  const InfoWindow({this.title, this.snippet, this.anchor = const Offset(0.5, 0.0), this.onTap});
  final String? title;
  final String? snippet;
  final Offset anchor;
  final VoidCallback? onTap;
  static const InfoWindow noText = InfoWindow();
  Map<String, Object> toJson() => {if (title != null) 'title': title!, if (snippet != null) 'snippet': snippet!};
  @override
  bool operator ==(Object other) => other is InfoWindow && other.title == title && other.snippet == snippet;
  @override
  int get hashCode => Object.hash(title, snippet);
}

@immutable
class Marker {
  const Marker({
    required this.markerId,
    this.alpha = 1.0,
    this.anchor = const Offset(0.5, 1.0),
    this.consumeTapEvents = false,
    this.draggable = false,
    this.flat = false,
    this.icon = BitmapDescriptor.defaultMarker,
    this.infoWindow = InfoWindow.noText,
    this.position = const LatLng(0.0, 0.0),
    this.rotation = 0.0,
    this.visible = true,
    this.zIndex = 0.0,
    this.onTap,
    this.onDrag,
    this.onDragStart,
    this.onDragEnd,
  });
  final MarkerId markerId;
  final double alpha;
  final Offset anchor;
  final bool consumeTapEvents;
  final bool draggable;
  final bool flat;
  final BitmapDescriptor icon;
  final InfoWindow infoWindow;
  final LatLng position;
  final double rotation;
  final bool visible;
  final double zIndex;
  final VoidCallback? onTap;
  final ValueChanged<LatLng>? onDrag;
  final ValueChanged<LatLng>? onDragStart;
  final ValueChanged<LatLng>? onDragEnd;
  MarkerId get mapsId => markerId;
  Marker copyWith({double? alphaParam, bool? draggableParam, BitmapDescriptor? iconParam, InfoWindow? infoWindowParam, LatLng? positionParam, bool? visibleParam, double? zIndexParam, double? rotationParam, VoidCallback? onTapParam, ValueChanged<LatLng>? onDragEndParam}) => Marker(
        markerId: markerId, alpha: alphaParam ?? alpha, anchor: anchor, consumeTapEvents: consumeTapEvents, draggable: draggableParam ?? draggable, flat: flat, icon: iconParam ?? icon,
        infoWindow: infoWindowParam ?? infoWindow, position: positionParam ?? position, rotation: rotationParam ?? rotation, visible: visibleParam ?? visible, zIndex: zIndexParam ?? zIndex,
        onTap: onTapParam ?? onTap, onDrag: onDrag, onDragStart: onDragStart, onDragEnd: onDragEndParam ?? onDragEnd);
  Map<String, Object> toJson() => {
        'id': markerId.value, 'position': position.toJson(), 'alpha': alpha, 'draggable': draggable, 'visible': visible, 'zIndex': zIndex, 'consumeTapEvents': true, if (rotation != 0) 'rotation': rotation,
        if (infoWindow.title != null || infoWindow.snippet != null) 'infoWindow': infoWindow.toJson(),
        for (final k in const ['color', 'preset', 'shape', 'glyphColor', 'label', 'selected', 'scale', 'vehicle', 'vehicleSize']) if (icon.toJson().containsKey(k)) k: icon.toJson()[k]!,
        if (icon.toJson().containsKey('url') || icon.toJson().containsKey('circle')) 'icon': icon.toJson(),
      };
  @override
  bool operator ==(Object other) => other is Marker && other.markerId == markerId && other.position == position && other.alpha == alpha && other.draggable == draggable && other.visible == visible && other.zIndex == zIndex && other.rotation == rotation && other.icon == icon && other.infoWindow == infoWindow;
  @override
  int get hashCode => Object.hash(markerId, position, alpha, draggable, visible, zIndex, rotation, icon, infoWindow);
}


// ---------- 線、面、圓 ----------
@immutable
class PolylineId {
  const PolylineId(this.value);
  final String value;
  @override
  bool operator ==(Object other) => other is PolylineId && other.value == value;
  @override
  int get hashCode => value.hashCode;
}

/// 線的樣式（虛線）。
@immutable
class PatternItem {
  const PatternItem._(this.kind, this.length);
  final String kind;
  final double length;
  static const PatternItem dot = PatternItem._('dot', 0);
  static PatternItem dash(double length) => PatternItem._('dash', length);
  static PatternItem gap(double length) => PatternItem._('gap', length);
}

@immutable
class Polyline {
  const Polyline({required this.polylineId, this.consumeTapEvents = false, this.color = const Color(0xFF1A73E8), this.geodesic = false, this.patterns = const <PatternItem>[], this.points = const <LatLng>[], this.visible = true, this.width = 10, this.zIndex = 0, this.onTap});
  final PolylineId polylineId;
  final bool consumeTapEvents;
  final Color color;
  final bool geodesic;
  final List<PatternItem> patterns;
  final List<LatLng> points;
  final bool visible;
  /// 線寬（像素；google_maps_flutter 的預設值 10 在這裡也是 10）。
  final int width;
  final int zIndex;
  final VoidCallback? onTap;
  PolylineId get mapsId => polylineId;
  Map<String, Object> toJson() => {'id': polylineId.value, 'points': points.map((p) => p.toJson()).toList(), 'color': _hex(color), 'opacity': _alpha(color), 'width': width, 'visible': visible, 'zIndex': zIndex, 'consumeTapEvents': consumeTapEvents, 'dashed': patterns.isNotEmpty};
  @override
  bool operator ==(Object other) => other is Polyline && other.polylineId == polylineId && listEquals(other.points, points) && other.color == color && other.width == width && other.visible == visible && other.zIndex == zIndex && other.patterns.length == patterns.length;
  @override
  int get hashCode => Object.hash(polylineId, Object.hashAll(points), color, width, visible, zIndex);
}

@immutable
class PolygonId {
  const PolygonId(this.value);
  final String value;
  @override
  bool operator ==(Object other) => other is PolygonId && other.value == value;
  @override
  int get hashCode => value.hashCode;
}

@immutable
class Polygon {
  const Polygon({required this.polygonId, this.consumeTapEvents = false, this.fillColor = const Color(0x4D1A73E8), this.geodesic = false, this.points = const <LatLng>[], this.holes = const <List<LatLng>>[], this.visible = true, this.strokeColor = const Color(0xFF1A73E8), this.strokeWidth = 10, this.zIndex = 0, this.onTap});
  final PolygonId polygonId;
  final bool consumeTapEvents;
  final Color fillColor;
  final bool geodesic;
  final List<LatLng> points;
  final List<List<LatLng>> holes;
  final bool visible;
  final Color strokeColor;
  final int strokeWidth;
  final int zIndex;
  final VoidCallback? onTap;
  PolygonId get mapsId => polygonId;
  Map<String, Object> toJson() => {'id': polygonId.value, 'points': points.map((p) => p.toJson()).toList(), 'holes': holes.map((h) => h.map((p) => p.toJson()).toList()).toList(), 'fillColor': _hex(fillColor), 'fillOpacity': _alpha(fillColor), 'strokeColor': _hex(strokeColor), 'strokeWidth': strokeWidth, 'visible': visible, 'zIndex': zIndex};
  @override
  bool operator ==(Object other) => other is Polygon && other.polygonId == polygonId && listEquals(other.points, points) && other.fillColor == fillColor && other.strokeColor == strokeColor && other.strokeWidth == strokeWidth && other.visible == visible;
  @override
  int get hashCode => Object.hash(polygonId, Object.hashAll(points), fillColor, strokeColor, strokeWidth, visible);
}

@immutable
class CircleId {
  const CircleId(this.value);
  final String value;
  @override
  bool operator ==(Object other) => other is CircleId && other.value == value;
  @override
  int get hashCode => value.hashCode;
}

@immutable
class Circle {
  const Circle({required this.circleId, this.consumeTapEvents = false, this.fillColor = const Color(0x401A73E8), this.center = const LatLng(0.0, 0.0), this.radius = 0, this.strokeColor = const Color(0xFF1A73E8), this.strokeWidth = 10, this.visible = true, this.zIndex = 0, this.onTap});
  final CircleId circleId;
  final bool consumeTapEvents;
  final Color fillColor;
  final LatLng center;
  /// 半徑（公尺）。
  final double radius;
  final Color strokeColor;
  final int strokeWidth;
  final bool visible;
  final int zIndex;
  final VoidCallback? onTap;
  CircleId get mapsId => circleId;
  Map<String, Object> toJson() => {'id': circleId.value, 'center': center.toJson(), 'radius': radius, 'fillColor': _hex(fillColor), 'fillOpacity': _alpha(fillColor), 'strokeColor': _hex(strokeColor), 'strokeWidth': strokeWidth, 'visible': visible, 'zIndex': zIndex};
  @override
  bool operator ==(Object other) => other is Circle && other.circleId == circleId && other.center == center && other.radius == radius && other.fillColor == fillColor && other.strokeColor == strokeColor && other.visible == visible;
  @override
  int get hashCode => Object.hash(circleId, center, radius, fillColor, strokeColor, visible);
}

// ---------- 台灣通額外功能：路線、地點搜尋 ----------
/// 交通方式（與 Google Directions 的 travelMode 相同名稱）。
/// heavyMotorcycle（大型重機）與 waiting（等車，只出現在路線分段裡）是台灣通另外加的。
enum TravelMode { driving, walking, bicycling, transit, twoWheeler, heavyMotorcycle, waiting }

extension TravelModeJson on TravelMode {
  String get json => const {TravelMode.driving: 'DRIVING', TravelMode.walking: 'WALKING', TravelMode.bicycling: 'BICYCLING', TravelMode.transit: 'TRANSIT', TravelMode.twoWheeler: 'TWO_WHEELER', TravelMode.heavyMotorcycle: 'HEAVY_MOTORCYCLE', TravelMode.waiting: 'WAITING'}[this]!;
  static TravelMode? parse(Object? v) => TravelMode.values.where((m) => m.json == v).firstOrNull;
}

/// 大眾運輸可以限定的種類。
enum TransitMode { bus, metro, lightRail, train, highSpeedRail }

extension TransitModeJson on TransitMode {
  String get json => const {TransitMode.bus: 'BUS', TransitMode.metro: 'METRO', TransitMode.lightRail: 'LIGHT_RAIL', TransitMode.train: 'TRAIN', TransitMode.highSpeedRail: 'HIGH_SPEED_RAIL'}[this]!;
}

DateTime? _time(Object? v) => v is String ? DateTime.tryParse(v) : null;
Color? _color(Object? v) => v is String && RegExp(r'^#[0-9A-Fa-f]{6}$').hasMatch(v) ? Color(int.parse(v.substring(1), radix: 16) | 0xFF000000) : null;
List<LatLng> _points(Object? v) => ((v as List?) ?? const []).map(LatLng.fromJson).whereType<LatLng>().toList();

/// 一種交通方式的規劃結果（TaiwantongMapController.plan）；失敗時 routes 是空的，原因在 [message]。
@immutable
class TaiwantongPlan {
  const TaiwantongPlan({required this.travelMode, required this.name, required this.ok, required this.message, required this.routes, this.bestIndex});
  final TravelMode travelMode;
  final String name, message;
  final bool ok;
  final List<TaiwantongRoute> routes;
  final int? bestIndex;
  TaiwantongRoute? get best => bestIndex == null || bestIndex! >= routes.length ? null : routes[bestIndex!];
  static TaiwantongPlan? fromJson(Object? j) {
    if (j is! Map) return null;
    final m = TravelModeJson.parse(j['travelMode']);
    return m == null
        ? null
        : TaiwantongPlan(travelMode: m, name: (j['name'] as String?) ?? '', ok: j['status'] == 'OK', message: (j['message'] as String?) ?? '', bestIndex: (j['best'] as num?)?.toInt(), routes: ((j['routes'] as List?) ?? const []).whereType<Map>().map(TaiwantongRoute.fromJson).toList());
  }
}

/// 規劃結果的一條路線。
@immutable
class TaiwantongRoute {
  const TaiwantongRoute({required this.points, required this.distanceMeters, required this.durationSeconds, required this.summary, required this.steps, this.departAt, this.arriveAt});
  final List<LatLng> points;
  final int distanceMeters;
  final int durationSeconds;
  final String summary;
  final List<TaiwantongRouteStep> steps;

  /// 大眾運輸的出發與抵達時間；其他交通方式是 null。
  final DateTime? departAt, arriveAt;
  static TaiwantongRoute fromJson(Map j) => TaiwantongRoute(
      points: ((j['points'] as List?) ?? const []).map(LatLng.fromJson).whereType<LatLng>().toList(),
      distanceMeters: (j['distanceM'] as num?)?.round() ?? 0, durationSeconds: (j['durationS'] as num?)?.round() ?? 0, summary: (j['summary'] as String?) ?? '', departAt: _time(j['departAt']), arriveAt: _time(j['arriveAt']),
      steps: ((j['steps'] as List?) ?? const []).whereType<Map>().map((s) => TaiwantongRouteStep(instructions: (s['instructions'] as String?) ?? '', distanceMeters: (s['distanceM'] as num?)?.round(), location: LatLng.fromJson(s['location']),
              durationSeconds: (s['durationS'] as num?)?.round(), travelMode: TravelModeJson.parse(s['travelMode']), line: s['line'] as String?, from: s['from'] as String?, to: s['to'] as String?, departAt: _time(s['departAt']), arriveAt: _time(s['arriveAt']), color: _color(s['color']), points: _points(s['points']))).toList());
}

@immutable
class TaiwantongRouteStep {
  const TaiwantongRouteStep({required this.instructions, this.distanceMeters, this.location, this.durationSeconds, this.travelMode, this.line, this.from, this.to, this.departAt, this.arriveAt, this.color, this.points = const []});
  final String instructions;
  final int? distanceMeters, durationSeconds;
  final LatLng? location;

  /// 以下是大眾運輸分段才有的：交通方式（步行、等車、搭車、YouBike）、路線名稱、上下車站、時間、建議顏色與線型。
  final TravelMode? travelMode;
  final String? line, from, to;
  final DateTime? departAt, arriveAt;
  final Color? color;
  final List<LatLng> points;
}

/// 地點搜尋結果。
@immutable
class TaiwantongPlace {
  const TaiwantongPlace({required this.name, required this.address, required this.location, this.placeId});
  final String name;
  final String address;
  final LatLng location;
  final String? placeId;
  static TaiwantongPlace? fromJson(Object? j) {
    if (j is! Map) return null;
    final l = LatLng.fromJson(j['location']);
    return l == null ? null : TaiwantongPlace(name: (j['name'] as String?) ?? '', address: (j['address'] as String?) ?? '', location: l, placeId: j['placeId'] as String?);
  }
}
