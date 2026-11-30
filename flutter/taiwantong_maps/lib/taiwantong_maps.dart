/// 台灣通地圖：用法與 google_maps_flutter 相同的 Flutter 地圖套件。
///
/// ```dart
/// TaiwantongMap(
///   serverUrl: 'https://maps.example.com',
///   initialCameraPosition: const CameraPosition(target: LatLng(25.0478, 121.517), zoom: 15),
///   markers: {const Marker(markerId: MarkerId('station'), position: LatLng(25.0478, 121.517), infoWindow: InfoWindow(title: '台北車站'))},
///   onMapCreated: (c) => controller = c,
/// )
/// ```
library;

export 'src/bridge.dart' show MapBridgeException;
export 'src/controller.dart';
export 'src/map.dart' show TaiwantongMap, MapCreatedCallback;
export 'src/types.dart';
