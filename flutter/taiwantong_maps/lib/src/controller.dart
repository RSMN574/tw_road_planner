// controller.dart — TaiwantongMapController：方法名稱與 google_maps_flutter 的 GoogleMapController 相同（animateCamera、moveCamera、getVisibleRegion…）
// 另外提供台灣通的功能：route（路線規劃）、geocode（地點搜尋／反查）、setMyLocation、setTrafficEnabled、setTheme
import 'bridge.dart';
import 'types.dart';

class TaiwantongMapController {
  TaiwantongMapController.internal(this._bridge, this.mapId);
  final MapBridge _bridge;
  final int mapId;

  Future<void> animateCamera(CameraUpdate update, {Duration? duration}) async {
    await _bridge.invoke('animateCamera', update.toJson());
  }

  Future<void> moveCamera(CameraUpdate update) async {
    await _bridge.invoke('moveCamera', update.toJson());
  }

  Future<LatLngBounds> getVisibleRegion() async {
    final r = LatLngBounds.fromJson(await _bridge.invoke('getVisibleRegion'));
    if (r == null) throw MapBridgeException('地圖沒有回傳可見範圍');
    return r;
  }

  Future<double> getZoomLevel() async => ((await _bridge.invoke('getZoomLevel')) as num).toDouble();

  /// 目前的相機位置（google_maps_flutter 沒有這個方法；請用 onCameraMove 或這個方法）。
  Future<CameraPosition> getCameraPosition() async => CameraPosition.fromJson(await _bridge.invoke('getCameraPosition'))!;

  Future<ScreenCoordinate> getScreenCoordinate(LatLng latLng) async {
    final r = (await _bridge.invoke('getScreenCoordinate', latLng.toJson())) as Map;
    return ScreenCoordinate(x: (r['x'] as num).round(), y: (r['y'] as num).round());
  }

  Future<LatLng> getLatLng(ScreenCoordinate c) async => LatLng.fromJson(await _bridge.invoke('getLatLng', c.toJson()))!;

  Future<void> showMarkerInfoWindow(MarkerId id) async => _bridge.invoke('showInfoWindow', {'markerId': id.value});
  Future<void> hideMarkerInfoWindow(MarkerId id) async => _bridge.invoke('hideInfoWindow', {'markerId': id.value});
  Future<bool> isMarkerInfoWindowShown(MarkerId id) async => (await _bridge.invoke('isInfoWindowShown', {'markerId': id.value})) == true;

  /// 介面深淺色：'light' 或 'dark'（樣式是 auto 時才有作用）。
  Future<void> setTheme(String theme) async => _bridge.invoke('setTheme', {'theme': theme});

  /// 換地圖樣式。
  Future<void> setStyle(TaiwantongMapStyle style) async => _bridge.invoke('setMapStyle', {'style': style.name});

  /// 相容 google_maps_flutter：傳入樣式名稱（例如 'outdoor'）；null 或不認得的內容（含 Google 的 JSON 樣式）用 auto。
  Future<void> setMapStyle(String? style) async => setStyle(TaiwantongMapStyle.values.asNameMap()[style] ?? TaiwantongMapStyle.auto);

  /// TDX 即時路況圖層。
  Future<void> setTrafficEnabled(bool enabled) async => _bridge.invoke('setTrafficEnabled', {'enabled': enabled});

  /// 目前位置（由 App 用原生定位取得後傳進來，例如 geolocator 套件；傳 null 移除）。地圖頁本身不要求定位權限。
  Future<void> setMyLocation(LatLng? position, {double? accuracyMeters}) async =>
      _bridge.invoke('setMyLocation', position == null ? <String, Object?>{} : {...position.toJson(), if (accuracyMeters != null) 'accuracy': accuracyMeters});

  static Map<String, Object?> _request(LatLng origin, LatLng destination, List<LatLng> waypoints, DateTime? departureTime, List<TransitMode> transitModes, bool bike, int? maxWalkMeters, [TravelMode? mode]) => {
        'origin': origin.toJson(), 'destination': destination.toJson(), 'waypoints': waypoints.map((w) => w.toJson()).toList(), if (mode != null) 'travelMode': mode.json, if (departureTime != null) 'departureTime': departureTime.toUtc().toIso8601String(),
        if (transitModes.isNotEmpty) 'transitModes': [for (final m in transitModes) m.json], if (!bike) 'bike': false, if (maxWalkMeters != null) 'maxWalkMeters': maxWalkMeters,
      };

  /// 一次比較多種交通方式；某一種失敗不影響其他種（看 [TaiwantongPlan.ok]）。
  Future<List<TaiwantongPlan>> plan({
    required LatLng origin, required LatLng destination, List<LatLng> waypoints = const [], DateTime? departureTime, List<TransitMode> transitModes = const [], bool bike = true, int? maxWalkMeters,
    List<TravelMode> modes = const [TravelMode.driving, TravelMode.twoWheeler, TravelMode.transit, TravelMode.bicycling, TravelMode.walking],
  }) async {
    final r = await _bridge.invoke('plan', {..._request(origin, destination, waypoints, departureTime, transitModes, bike, maxWalkMeters), 'modes': [for (final m in modes) m.json]});
    return ((r as List?) ?? const []).map(TaiwantongPlan.fromJson).whereType<TaiwantongPlan>().toList();
  }

  /// 規劃並直接畫在地圖上（起終點標記、大眾運輸分段顏色、其他方案灰線）；[index] 是要畫的方案。
  Future<List<TaiwantongRoute>> showRoute({
    required LatLng origin, required LatLng destination, List<LatLng> waypoints = const [], TravelMode travelMode = TravelMode.driving, DateTime? departureTime, List<TransitMode> transitModes = const [], bool bike = true, int? maxWalkMeters, int index = 0,
  }) async {
    final r = await _bridge.invoke('showRoute', {..._request(origin, destination, waypoints, departureTime, transitModes, bike, maxWalkMeters, travelMode), 'index': index});
    return ((r as List?) ?? const []).whereType<Map>().map(TaiwantongRoute.fromJson).toList();
  }

  Future<void> clearRoute() async => _bridge.invoke('clearRoute');

  /// 路線規劃（台灣通伺服器：汽車、機車、重機、腳踏車、步行用全台 OSM 道路圖；大眾運輸用 TDX 時刻表，可轉 YouBike）。
  Future<List<TaiwantongRoute>> route({
    required LatLng origin, required LatLng destination, List<LatLng> waypoints = const [], TravelMode travelMode = TravelMode.driving, DateTime? departureTime, List<TransitMode> transitModes = const [], bool bike = true, int? maxWalkMeters,
  }) async {
    final r = await _bridge.invoke('route', _request(origin, destination, waypoints, departureTime, transitModes, bike, maxWalkMeters, travelMode));
    return ((r as List?) ?? const []).whereType<Map>().map(TaiwantongRoute.fromJson).toList();
  }

  /// 地點搜尋（店家、地標、路名、經緯度）或反查（傳 location）。
  Future<List<TaiwantongPlace>> geocode({String? address, LatLng? location}) async {
    final r = await _bridge.invoke('geocode', location != null ? {'location': location.toJson()} : {'address': address ?? ''});
    return ((r as List?) ?? const []).map(TaiwantongPlace.fromJson).whereType<TaiwantongPlace>().toList();
  }

  void dispose() => _bridge.dispose();
}
