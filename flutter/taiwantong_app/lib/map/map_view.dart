// 地圖元件：包住 MapLibreMap，把事件轉成 App 用的型別
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:maplibre_gl/maplibre_gl.dart';

import '../core/geo.dart';
import 'map_handle.dart';
import 'map_icons.dart';
import 'map_palettes.g.dart';
import 'map_style.dart';

class MapView extends StatelessWidget {
  const MapView({super.key, required this.handle, required this.tiles, required this.mapStyle, this.markerShape = MarkerShape.pin, this.revision = 0, this.initial, required this.onTap, required this.onLongPress, required this.onIdle, required this.onGesture});
  final MapHandle handle;
  final String tiles;

  /// 樣式名稱（見 mapPalettes）與標記外形。
  final String mapStyle;
  final MarkerShape markerShape;

  /// 數字改變就重新載入樣式與圖磚（失敗過的圖磚原生地圖不一定會再要）。
  final int revision;
  final LatLon? initial;
  final void Function(MapHit? hit, LatLon at) onTap;
  final void Function(LatLon at) onLongPress;
  final VoidCallback onIdle;

  /// 手指碰到地圖（拖曳或縮放開始）。
  final VoidCallback onGesture;

  @override
  Widget build(BuildContext context) {
    final p = initial;
    Offset? down;
    return Listener(
      onPointerDown: (e) => down = e.position,
      onPointerMove: (e) {
        if (down != null && (e.position - down!).distance > 12) {
          down = null;
          onGesture();
        }
      },
      child: MapLibreMap(
        styleString: buildMapStyle(tiles: tiles, style: mapStyle, revision: revision, tag: markerShape.name),
        initialCameraPosition: p == null ? const CameraPosition(target: MapHandle.taiwanCenter, zoom: MapHandle.taiwanZoom) : CameraPosition(target: LatLng(p.lat, p.lon), zoom: 14.5),
        minMaxZoomPreference: const MinMaxZoomPreference(5.2, 19.5),
        cameraTargetBounds: CameraTargetBounds(LatLngBounds(southwest: const LatLng(21.3, 117.9), northeast: const LatLng(26.5, 122.9))),
        trackCameraPosition: true, compassEnabled: false, myLocationEnabled: false, foregroundLoadColor: Color(int.parse(mapPalettes[mapStyle]!.land.substring(1), radix: 16) | 0xff000000),
        attributionButtonMargins: const math.Point(-200, -200), // 版權說明由 App 固定顯示在畫面上（見 home_page）
        annotationOrder: const [],
        onMapCreated: (c) => handle.attach(c, MediaQuery.devicePixelRatioOf(context)),
        onStyleLoadedCallback: () => handle.onStyleLoaded(markerShape),
        onMapClick: (pt, ll) async => onTap(await handle.hitTest(pt), LatLon(ll.latitude, ll.longitude)),
        onMapLongClick: (_, ll) => onLongPress(LatLon(ll.latitude, ll.longitude)),
        onCameraMove: (c) => handle.bearing.value = c.bearing,
        onCameraIdle: onIdle,
      ),
    );
  }
}
