// map.dart — TaiwantongMap：參數與 google_maps_flutter 的 GoogleMap 相同（initialCameraPosition、markers、polylines、polygons、circles、onMapCreated、onTap…）
// 內部用 WebView 載入台灣通伺服器的 /sdk/v1/embed.html，以 JSON 訊息同步標記、線、面與相機
import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/widgets.dart';
import 'package:webview_flutter/webview_flutter.dart';

import 'bridge.dart';
import 'controller.dart';
import 'types.dart';

typedef MapCreatedCallback = void Function(TaiwantongMapController controller);

class TaiwantongMap extends StatefulWidget {
  const TaiwantongMap({
    super.key,
    required this.serverUrl,
    required this.initialCameraPosition,
    this.onMapCreated,
    this.gestureRecognizers = const <Factory<OneSequenceGestureRecognizer>>{},
    this.compassEnabled = true,
    this.mapToolbarEnabled = true,
    this.minMaxZoomPreference = MinMaxZoomPreference.unbounded,
    this.mapType = MapType.normal,
    this.rotateGesturesEnabled = true,
    this.scrollGesturesEnabled = true,
    this.zoomControlsEnabled = true,
    this.zoomGesturesEnabled = true,
    this.tiltGesturesEnabled = true,
    this.myLocationEnabled = false,
    this.myLocationButtonEnabled = true,
    this.trafficEnabled = false,
    this.darkMode = false,
    this.mapStyle = TaiwantongMapStyle.auto,
    this.markers = const <Marker>{},
    this.polylines = const <Polyline>{},
    this.polygons = const <Polygon>{},
    this.circles = const <Circle>{},
    this.onCameraMoveStarted,
    this.onCameraMove,
    this.onCameraIdle,
    this.onTap,
    this.onLongPress,
    this.onRouteSelected,
  });

  /// 台灣通伺服器網址，例如 https://maps.example.com 或掛在 server_2 底下的 https://example.com/bus-planner
  final String serverUrl;
  final CameraPosition initialCameraPosition;
  final MapCreatedCallback? onMapCreated;
  /// 放在可捲動的容器裡時，傳入 EagerGestureRecognizer 讓地圖拿到手勢（與 google_maps_flutter 相同）。
  final Set<Factory<OneSequenceGestureRecognizer>> gestureRecognizers;
  final bool compassEnabled, mapToolbarEnabled, rotateGesturesEnabled, scrollGesturesEnabled, zoomControlsEnabled, zoomGesturesEnabled, tiltGesturesEnabled;
  final MinMaxZoomPreference minMaxZoomPreference;
  final MapType mapType;
  /// 目前位置：台灣通地圖不在 WebView 裡要定位權限；請用 controller.setMyLocation 傳入 App 取得的位置。
  final bool myLocationEnabled, myLocationButtonEnabled;
  final bool trafficEnabled;
  final bool darkMode;

  /// 地圖樣式；auto 依 [darkMode] 用標準或深色。
  final TaiwantongMapStyle mapStyle;
  final Set<Marker> markers;
  final Set<Polyline> polylines;
  final Set<Polygon> polygons;
  final Set<Circle> circles;
  final VoidCallback? onCameraMoveStarted;
  final CameraPositionCallback? onCameraMove;
  final VoidCallback? onCameraIdle;
  final ArgumentCallback<LatLng>? onTap;
  final ArgumentCallback<LatLng>? onLongPress;

  /// controller.showRoute 畫出的方案換了（使用者點灰色的替代路線）；參數是方案索引。
  final ArgumentCallback<int>? onRouteSelected;

  @override
  State<TaiwantongMap> createState() => _TaiwantongMapState();
}

/// 把地圖頁的事件交給對應的回呼（純函式，方便測試）。
void dispatchMapEvent(TaiwantongMap w, String event, Map<String, Object?> d) {
  Marker? marker() { final id = d['markerId']; for (final m in w.markers) { if (m.markerId.value == id) return m; } return null; }
  switch (event) {
    case 'tap': final p = LatLng.fromJson(d['latLng']); if (p != null) w.onTap?.call(p);
    case 'longPress': final p = LatLng.fromJson(d['latLng']); if (p != null) w.onLongPress?.call(p);
    case 'cameraMoveStarted': w.onCameraMoveStarted?.call();
    case 'cameraMove': final c = CameraPosition.fromJson(d['position']); if (c != null) w.onCameraMove?.call(c);
    case 'cameraIdle': w.onCameraIdle?.call();
    case 'routeSelected': final i = d['index']; if (i is num) w.onRouteSelected?.call(i.toInt());
    case 'markerTap': marker()?.onTap?.call();
    case 'infoWindowTap': marker()?.infoWindow.onTap?.call();
    case 'markerDragEnd': final p = LatLng.fromJson(d['position']); final m = marker(); if (p != null && m != null) m.onDragEnd?.call(p);
    case 'polylineTap': for (final x in w.polylines) { if (x.polylineId.value == d['polylineId']) x.onTap?.call(); }
    case 'polygonTap': for (final x in w.polygons) { if (x.polygonId.value == d['polygonId']) x.onTap?.call(); }
    case 'circleTap': for (final x in w.circles) { if (x.circleId.value == d['circleId']) x.onTap?.call(); }
  }
}

/// 地圖頁的初始化參數（純函式，方便測試）。
Map<String, Object?> initArgs(TaiwantongMap w) => {
      'target': w.initialCameraPosition.target.toJson(), 'zoom': w.initialCameraPosition.zoom, 'theme': w.darkMode ? 'dark' : 'light', 'mapStyle': w.mapStyle.name,
      'zoomControls': w.zoomControlsEnabled, 'gestures': w.scrollGesturesEnabled || w.zoomGesturesEnabled, 'traffic': w.trafficEnabled,
      if (w.minMaxZoomPreference.minZoom != null) 'minZoom': w.minMaxZoomPreference.minZoom, if (w.minMaxZoomPreference.maxZoom != null) 'maxZoom': w.minMaxZoomPreference.maxZoom,
    };

int _nextMapId = 0;

class _TaiwantongMapState extends State<TaiwantongMap> {
  late final WebViewController _web;
  late final MapBridge _bridge;
  late final TaiwantongMapController _controller;

  @override
  void initState() {
    super.initState();
    _bridge = MapBridge(runJs: (js) => _web.runJavaScript(js), onEvent: _onEvent);
    _controller = TaiwantongMapController.internal(_bridge, _nextMapId++);
    final base = widget.serverUrl.replaceAll(RegExp(r'/+$'), '');
    _web = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(widget.darkMode ? const Color(0xFF1B1E24) : const Color(0xFFF2EFE9))
      ..addJavaScriptChannel('TaiwantongChannel', onMessageReceived: (m) => _bridge.handleMessage(m.message))
      ..setNavigationDelegate(NavigationDelegate(onPageStarted: (_) => _bridge.reset()))
      ..loadRequest(Uri.parse('$base/sdk/v1/embed.html'));
  }

  void _onEvent(String event, Map<String, Object?> d) {
    if (event == 'ready') {
      // 地圖頁準備好：先初始化，再送出目前的標記、線、面、圓（排在 init 之後）
      unawaited(_bridge.invoke('init', initArgs(widget)).then((_) {
        _pushAll();
        if (mounted) widget.onMapCreated?.call(_controller);
      }).catchError((Object e) { debugPrint('taiwantong_maps: 地圖初始化失敗：$e'); }));
      return;
    }
    dispatchMapEvent(widget, event, d);
  }

  void _pushAll({TaiwantongMap? old}) {
    final w = widget;
    if (old == null || !setEquals(old.markers, w.markers)) _bridge.notify('setMarkers', {'markers': w.markers.map((m) => m.toJson()).toList()});
    if (old == null || !setEquals(old.polylines, w.polylines)) _bridge.notify('setPolylines', {'polylines': w.polylines.map((p) => p.toJson()).toList()});
    if (old == null || !setEquals(old.polygons, w.polygons)) _bridge.notify('setPolygons', {'polygons': w.polygons.map((p) => p.toJson()).toList()});
    if (old == null || !setEquals(old.circles, w.circles)) _bridge.notify('setCircles', {'circles': w.circles.map((c) => c.toJson()).toList()});
    if (old != null && old.trafficEnabled != w.trafficEnabled) _bridge.notify('setTrafficEnabled', {'enabled': w.trafficEnabled});
    if (old != null && old.darkMode != w.darkMode) _bridge.notify('setTheme', {'theme': w.darkMode ? 'dark' : 'light'});
    if (old != null && old.mapStyle != w.mapStyle) _bridge.notify('setMapStyle', {'style': w.mapStyle.name});
  }

  @override
  void didUpdateWidget(TaiwantongMap old) {
    super.didUpdateWidget(old);
    if (_bridge.isReady) _pushAll(old: old);
  }

  @override
  void dispose() {
    _bridge.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => WebViewWidget(controller: _web, gestureRecognizers: widget.gestureRecognizers);
}
