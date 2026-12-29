# 台灣通地圖 SDK（取代 Google Maps）

台灣通伺服器提供兩種接口，**語法與 Google Maps 相同**，讓台灣通 App（或其他網頁）把 Google Maps 換成台灣通地圖：

| 接口 | 對應的 Google 產品 | 位置 |
|---|---|---|
| JavaScript SDK `taiwantong.maps` | Google Maps JavaScript API（`google.maps`） | `https://你的伺服器/sdk/v1/maps.js` |
| Flutter 套件 `taiwantong_maps` | `google_maps_flutter` | 本專案 `flutter/taiwantong_maps/` |

地圖資料全部來自台灣通伺服器：道路與底圖（OpenStreetMap，ODbL）、大眾運輸與即時路況（交通部 TDX）。**地圖右下角的「© OpenStreetMap contributors」請保留**（授權要求）。不需要 Google API 金鑰，也沒有使用 Google 的服務、圖示或樣式。

---

## 1. JavaScript SDK

### 1.1 載入與第一張地圖

```html
<div id="map" style="width:100%;height:400px"></div>
<script src="https://你的伺服器/sdk/v1/maps.js"></script>
<script>
  // 與 Google 相同的寫法：把 google.maps 換成 taiwantong.maps
  const map = new taiwantong.maps.Map(document.getElementById('map'), { center: { lat: 25.0478, lng: 121.517 }, zoom: 15 });
  const marker = new taiwantong.maps.Marker({ position: { lat: 25.0478, lng: 121.517 }, map, title: '台北車站' });
  const info = new taiwantong.maps.InfoWindow({ content: '<b>台北車站</b>' });
  marker.addListener('click', () => info.open({ anchor: marker, map }));
</script>
```

完整範例：`/sdk/v1/demo.html`（標記、資訊視窗、多邊形、圓、開車與大眾運輸路線、即時路況）。

已經用 Google Maps 的網頁，通常只要：① 把 `<script src="https://maps.googleapis.com/...">` 換成上面的網址；② 把 `google.maps` 換成 `taiwantong.maps`（或在載入後加一行 `window.google = { maps: taiwantong.maps };`）。

SDK 預設向「載入 maps.js 的同一個伺服器」要資料；要指定別的伺服器：`new taiwantong.maps.Map(el, { apiBase: 'https://...' })`。跨網域使用時，伺服器的 `.env` 要設 `CORS_ORIGINS=https://你的網站`。

### 1.2 支援的類別與方法

| 類別 | 支援 | 說明 |
|---|---|---|
| `Map` | `getCenter` `setCenter` `getZoom` `setZoom` `panTo` `panBy` `fitBounds(bounds, padding)` `panToBounds` `getBounds` `getDiv` `setOptions` `addListener` | 選項：`center` `zoom` `minZoom`(5) `maxZoom`(21) `zoomControl` `disableDefaultUI` `gestureHandling`（`'none'` 關閉手勢）`scrollwheel` `disableDoubleClickZoom` `theme`（`'light'`／`'dark'`，台灣通專屬）`mapStyle`（8 種樣式或自訂配色，見 1.4）`traffic`（`true`＝顯示即時路況）`apiBase` |
| `LatLng` `LatLngBounds` `Point` `Size` | 與 Google 相同（`lat()` `lng()` `equals` `toJSON` `toUrlValue`；`extend` `contains` `union` `getCenter` `getNorthEast` `getSouthWest` `isEmpty` `toSpan`） | 也接受 `{ lat, lng }` 物件常數 |
| `Marker` | `setMap` `getPosition` `setPosition` `setIcon` `setLabel` `setPreset` `setShape` `setSelected` `setTitle` `setVisible` `setDraggable` `setZIndex` `setOpacity` `setOptions` | `icon`：圖片網址、`{ url, scaledSize, anchor }`、`{ path: SymbolPath.CIRCLE, scale, fillColor, strokeColor }`；**內建圖標**：`preset` `shape` `color` `glyph` `glyphColor` `selected` `scale`（見 1.5）；**車輛**：`vehicle` `vehicleSize` `rotation`、`setVehicle` `setRotation` `getRotation`；`label`：字串或 `{ text, color, fontSize }`；事件 `click` `dragstart` `drag` `dragend` |
| `InfoWindow` | `open({ anchor, map })`、`open(map, marker)` `close` `setContent`（字串或 DOM）`setPosition` `setOptions` | 事件 `closeclick` `domready` |
| `Polyline` | `setPath` `getPath`（`MVCArray`）`setOptions` `setVisible` | `strokeColor` `strokeOpacity` `strokeWeight` `zIndex` `clickable` `icons`（虛線：`[{ icon: { strokeOpacity: 1 }, repeat: '10px' }]`） |
| `Polygon` `Rectangle` `Circle` | 與 Google 相同的選項（`paths`（含洞）`bounds` `center` `radius`（公尺）`fillColor` `fillOpacity`…） | 事件 `click` |
| `OverlayView` | `onAdd` `draw` `onRemove` `getPanes` `getProjection`（`fromLatLngToDivPixel` 等） | 自訂覆蓋物 |
| `MVCObject` `MVCArray` | `set` `get` `addListener`；`push` `getAt` `setAt` `removeAt` `getArray` `forEach` | |
| `event` | `addListener` `addListenerOnce` `removeListener` `clearListeners` `clearInstanceListeners` `trigger` `addDomListener` | 地圖事件：`click` `dblclick` `rightclick`／`contextmenu`（長按）`mousemove` `dragstart` `drag` `dragend` `zoom_changed` `center_changed` `bounds_changed` `idle` `tilesloaded` `resize` |
| `DirectionsService` | `route(request[, callback])` 回傳 Promise | `travelMode`：`DRIVING` `WALKING` `BICYCLING` `TRANSIT` `TWO_WHEELER`（機車）`HEAVY_MOTORCYCLE`（大型重機，台灣通專屬）；`origin`／`destination` 可以是座標或文字（自動搜尋）；`waypoints`；`provideRouteAlternatives`；`drivingOptions.departureTime`；`transitOptions`：`departureTime`、`modes`（`BUS` `METRO` `LIGHT_RAIL` `TRAIN` `HIGH_SPEED_RAIL`）、`bike`（`false`＝不用 YouBike）、`maxWalkMeters`、`maxTransfers`；`arrivalTime` 不支援，會回 `INVALID_REQUEST`。結果是 Google 的 `DirectionsResult` 格式（`routes[].legs[].distance/duration/steps`、`overview_path`、`overview_polyline`、`bounds`），另附 `routes[].taiwantong`（速限、即時路況、原始資料） |
| `PlannerService`（台灣通專屬） | `plan(request)` 回傳 Promise | 一次比較多種交通方式，見 1.6 |
| `DirectionsRenderer` | `setMap` `setDirections` `setRouteIndex` `getRouteIndex` `setOptions` | `suppressMarkers` `preserveViewport` `polylineOptions` `markerOptions`（起終點圖標）`showAlternatives`（其他方案畫灰線，點一下切換；事件 `routeindex_changed`）。大眾運輸依路段上色，步行畫虛線 |
| `Geocoder` | `geocode({ address })`（店家、地標、路名、路口、門牌、「緯度,經度」；門牌與路口排最前面，`partial_match: true`＝只找到最接近的門牌）、`geocode({ location })`（反查最近道路） | 結果：`formatted_address` `geometry.location` `place_id` `types` |
| `TrafficLayer` | `setMap` | TDX 即時路況（紅黃綠） |
| `geometry.spherical` | `computeDistanceBetween` `computeLength` `computeHeading` `computeOffset` | |
| `geometry.encoding` | `encodePath` `decodePath` | 與 Google 的編碼折線相同 |

### 1.3 與 Google 不同的地方（誠實清單）

- **沒有**：衛星圖、街景、3D 建築、衛星與地形的 `MapTypeId`（`setMapTypeId` 只換配色樣式）、地圖旋轉與傾斜（`heading`／`tilt`）、Places API（自動完成、評論、照片）、Distance Matrix、Elevation、`Data` 圖層（GeoJSON）、`KmlLayer`、Advanced Markers（`AdvancedMarkerElement`）、Google 格式的樣式 JSON（`styles`；改用 `mapStyle`）。
- 路線：大眾運輸是台灣通自己的時刻表規劃（台鐵、高鐵、捷運、輕軌、公車）；路線時間是推估（介面標示），不是 Google 的交通預測。
- 地名搜尋的資料來自 OpenStreetMap 與 TDX：門牌地址的完整度不如 Google。
- 地圖畫面右下角的資料來源標示不能移除。

### 1.4 地圖樣式

| 名稱 | 樣式 | | 名稱 | 樣式 |
|---|---|---|---|---|
| `standard` | 標準 | | `retro` | 復古 |
| `clean` | 簡約（適合疊資料） | | `dark` | 深色 |
| `outdoor` | 戶外 | | `midnight` | 午夜藍 |
| `vivid` | 鮮明 | | `contrast` | 高對比 |

```js
const map = new taiwantong.maps.Map(el, { center, zoom: 14, mapStyle: 'retro' });   // 'auto'（預設）依 theme 用標準或深色
map.setMapStyle('midnight');
map.setMapStyle({ base: 'clean', water: '#A5D8FF', roads: { motorway: '#7048E8' } });   // 以現有樣式為底，只改幾個顏色
taiwantong.maps.mapStyles;   // [{ name, label, dark, swatch }]，用來做選單
```

### 1.5 內建圖標

```js
new taiwantong.maps.Marker({ map, position, preset: 'food', shape: 'bubble' });
new taiwantong.maps.Marker({ map, position, preset: 'metro', shape: 'pill', label: '台北車站', color: '#E3002C' });
marker.setSelected(true);   // 放大並加外圈
```

- 類別 `preset`（46 種加上預設的 `pin`）：`from` `to` `via` `home` `work` `star` `food` `cafe` `store` `cart` `fuel` `charge` `parking` `bank` `health` `pill` `bed` `camera` `park` `school` `temple` `toilet` `bus` `metro` `train` `transit` `bike` `car` `moto` `heavy` `warn` `taxi` `truck` `coach` `tram` `hsr` `ferry` `plane` `gondola` `scooter` `walk` `wheelchair` `police` `ambulance` `firetruck` `port`。清單：`maps.markerPresets`。
- 外形 `shape`：`pin` 水滴、`bubble` 圓角方塊、`pushpin` 圖釘、`circle` 圓形、`square` 方形、`flag` 旗子、`dot` 圓點、`pill` 文字膠囊。清單：`maps.markerShapes`。
- 車輛 `vehicle`（俯視、中心對準座標，用 `rotation` 轉方向；0＝朝北、順時針）：`arrow` `car` `taxi` `van` `truck` `moto` `heavy` `scooter` `bike` `walk` `bus` `coach` `tram` `metro` `train` `hsr` `ferry` `plane` `police` `ambulance` `firetruck`。清單：`maps.vehicleIcons`。

```js
const taxi = new taiwantong.maps.Marker({ map, position, vehicle: 'taxi', vehicleSize: 44, rotation: 90 });
taxi.setPosition(next); taxi.setRotation(120);   // 車子移動時更新
```

### 1.6 比較各種交通方式

```js
const { plans, fastest } = await new taiwantong.maps.PlannerService().plan({
  origin: '台北車站', destination: '淡江大學',
  modes: ['DRIVING', 'HEAVY_MOTORCYCLE', 'TRANSIT'],          // 省略＝開車、機車、大眾運輸、腳踏車、步行
  transitOptions: { bike: true, maxWalkMeters: 1000 },
});
for (const p of plans) console.log(p.name, p.best ? p.best.duration.text : p.message);
new taiwantong.maps.DirectionsRenderer({ map, showAlternatives: true, directions: fastest.result, routeIndex: fastest.best.routeIndex });
```

每種方式各自成功或失敗（`status`、`message`），一種失敗不影響其他種；全部失敗時 `fastest` 是 `null`。大眾運輸不支援 `waypoints`。大眾運輸步驟的 `travel_mode` 有 `WALKING` `TRANSIT` `BICYCLING`（YouBike）`WAITING`（等車）。

---

## 2. Flutter 套件 `taiwantong_maps`

### 2.1 安裝

`pubspec.yaml`：

```yaml
dependencies:
  taiwantong_maps:
    path: ../bus-planner/flutter/taiwantong_maps     # 或放到你自己的 git，用 git: 引用
```

需要 Flutter 3.27 以上。內部用 `webview_flutter` 載入伺服器的 `/sdk/v1/embed.html`。

- **Android**：`AndroidManifest.xml` 要有 `<uses-permission android:name="android.permission.INTERNET"/>`；開發時用 `http://`（非 HTTPS）伺服器，要在 `<application>` 加 `android:usesCleartextTraffic="true"`（正式環境請用 HTTPS）。minSdk 依 `webview_flutter` 的要求（目前 21 以上）。
- **iOS**：用 HTTPS 伺服器不需要設定；開發時用 `http://` 要在 `Info.plist` 加 `NSAppTransportSecurity` 例外。

### 2.2 用法（與 google_maps_flutter 相同）

```dart
import 'package:taiwantong_maps/taiwantong_maps.dart';

class MapPage extends StatefulWidget { const MapPage({super.key}); @override State<MapPage> createState() => _MapPageState(); }

class _MapPageState extends State<MapPage> {
  TaiwantongMapController? _c;
  final _markers = <Marker>{
    const Marker(markerId: MarkerId('station'), position: LatLng(25.0478, 121.517), infoWindow: InfoWindow(title: '台北車站', snippet: '台鐵、高鐵、捷運')),
  };

  @override
  Widget build(BuildContext context) => Scaffold(
        body: TaiwantongMap(
          serverUrl: 'https://maps.example.com',                     // ← 台灣通伺服器（Google 版沒有這個參數）
          initialCameraPosition: const CameraPosition(target: LatLng(25.0478, 121.517), zoom: 15),
          markers: _markers,
          polylines: {const Polyline(polylineId: PolylineId('r'), points: [LatLng(25.0478, 121.517), LatLng(25.0336, 121.5646)], width: 6)},
          circles: {const Circle(circleId: CircleId('c'), center: LatLng(25.0336, 121.5646), radius: 300)},
          onMapCreated: (c) => _c = c,
          onTap: (p) => setState(() => _markers.add(Marker(markerId: MarkerId('${p.latitude}'), position: p))),
          onCameraIdle: () {},
          trafficEnabled: true,
        ),
        floatingActionButton: FloatingActionButton(
          onPressed: () => _c?.animateCamera(CameraUpdate.newLatLngZoom(const LatLng(24.1372, 120.6869), 15)),
          child: const Icon(Icons.place),
        ),
      );
}
```

**從 google_maps_flutter 換過來**：把 `import 'package:google_maps_flutter/google_maps_flutter.dart';` 換成 `import 'package:taiwantong_maps/google_maps_compat.dart';`，`GoogleMap(...)`、`GoogleMapController` 都不用改名，只要在 `GoogleMap(...)` 加上 `serverUrl:`。

### 2.3 支援的 API

| google_maps_flutter | taiwantong_maps |
|---|---|
| `GoogleMap(...)` 參數 | `initialCameraPosition` `markers` `polylines` `polygons` `circles` `onMapCreated` `onTap` `onLongPress` `onCameraMoveStarted` `onCameraMove` `onCameraIdle` `zoomControlsEnabled` `scrollGesturesEnabled` `zoomGesturesEnabled` `minMaxZoomPreference` `trafficEnabled` `gestureRecognizers`；另有 `serverUrl`、`darkMode`、`mapStyle`（`TaiwantongMapStyle`，8 種＋`auto`）、`onRouteSelected`。`mapType`、`compassEnabled`、`rotateGesturesEnabled`、`tiltGesturesEnabled`、`myLocationEnabled` 可傳但沒有作用（見下） |
| `Marker` | `markerId` `position` `infoWindow`（`title` `snippet` `onTap`）`icon` `alpha` `draggable` `visible` `zIndex` `rotation` `onTap` `onDragEnd` `copyWith` |
| `BitmapDescriptor` | `defaultMarker` `defaultMarkerWithHue(hue)` 與色相常數；另有 `fromUrl(url, width:, height:)`、`bytes(png)`（例如 `rootBundle.load` 讀出的圖）、`circle(radius:, color:)`、`preset(MarkerPreset.food, shape: MarkerShape.bubble, color:, label:, selected:, scale:)`、`vehicle(VehicleIcon.taxi, size:, color:)` |
| `Polyline` `Polygon` `Circle` | 與 google_maps_flutter 相同的欄位（`points` `holes` `color` `width` `fillColor` `strokeColor` `strokeWidth` `radius` `patterns`（有就畫虛線）`onTap`） |
| `CameraUpdate` | `newCameraPosition` `newLatLng` `newLatLngZoom` `newLatLngBounds` `zoomIn` `zoomOut` `zoomBy` `zoomTo` |
| `GoogleMapController` | `animateCamera` `moveCamera` `getVisibleRegion` `getZoomLevel` `getScreenCoordinate` `getLatLng` `showMarkerInfoWindow` `hideMarkerInfoWindow` `isMarkerInfoWindowShown` `setMapStyle`（樣式名稱；不認得的＝`auto`） |
| 台灣通額外 | `route(origin:, destination:, waypoints:, travelMode:)` → `List<TaiwantongRoute>`（點、距離、時間、步驟；大眾運輸另有路線名、起訖站、時間、顏色）；`plan(origin:, destination:, modes:)` → `List<TaiwantongPlan>`（比較各種方式）；`showRoute(...)` 直接畫在地圖上、`clearRoute()`；`setStyle`；`geocode(address:)`／`geocode(location:)` → `List<TaiwantongPlace>`；`setMyLocation(latLng, accuracyMeters:)`；`setTrafficEnabled`；`setTheme` |

**目前位置**：google_maps_flutter 的 `myLocationEnabled` 會自己要定位權限；台灣通地圖在 WebView 裡不要權限，請用 App 自己的定位（例如 `geolocator` 套件）取得位置後呼叫 `controller.setMyLocation(LatLng(...), accuracyMeters: ...)`，地圖會畫藍點與精度圈。

### 2.4 原理與訊息格式

`TaiwantongMap` 用 WebView 載入 `{serverUrl}/sdk/v1/embed.html`（JavaScript SDK 全螢幕）。

- App → 地圖：`window.twBridge.handle('{"id":1,"method":"setMarkers","args":{...}}')`。方法：`init` `setMarkers` `setPolylines` `setPolygons` `setCircles`（依 id 增刪改）`moveCamera` `animateCamera` `getVisibleRegion` `getZoomLevel` `getCameraPosition` `getScreenCoordinate` `getLatLng` `showInfoWindow` `hideInfoWindow` `isInfoWindowShown` `setTheme` `setTrafficEnabled` `setMyLocation` `setMapStyle` `route` `plan` `showRoute` `clearRoute` `geocode`。有 `id` 的會回 `{ event: 'response', id, result | error }`。
- 地圖 → App：JavaScript 通道 `TaiwantongChannel` 送 JSON：`ready` `tap` `longPress` `cameraMoveStarted` `cameraMove`（每 100 毫秒最多一次）`cameraIdle` `markerTap` `infoWindowTap` `markerDragEnd` `polylineTap` `polygonTap` `circleTap` `routeSelected` `response`。
- 地圖頁 ready 之前的指令會排隊；頁面重新載入時重新排隊；請求 30 秒沒回應會逾時。

原生 Android（Kotlin）或 iOS（Swift）App 也可以用同樣的方式：WebView 載入 `embed.html`、註冊名為 `TaiwantongChannel` 的 JavaScript 介面、用 `evaluateJavascript` 呼叫 `window.twBridge.handle(...)`。

**升級注意**：`TravelMode` 多了 `heavyMotorcycle` 和 `waiting`；程式裡若有列舉所有值的 `switch`，要補上這兩個。

### 2.5 測試

`flutter/taiwantong_maps/test/`（`npm run test:flutter`，需要 Flutter）：JSON 格式、與 google_maps_flutter 相同的工廠方法、別名、訊息排隊與回應、逾時、事件分派到回呼。WebView 本身與實機畫面**沒有自動測試**（需要裝置或模擬器）；`embed.html` 的訊息處理在瀏覽器裡實測過（見 README v1.22）。

---

## 3. 地圖上的資訊（v1.22 新增的底圖）

| 圖層 | 內容 | 從哪個縮放層級開始 |
|---|---|---|
| 海與陸地 | OSM 海岸線組成的 707 個島嶼 | 全部 |
| 水域、河流 | 湖泊、水庫、河道、運河 | 水域 z8、河流 z9 |
| 綠地 | 公園、森林、草地、農地、墓地、海灘、濕地、高爾夫球場、自然保護區（依類別上色） | z10（太小的面依層級略過） |
| 鐵路與捷運 | 台鐵、高鐵（灰白虛線）、捷運與輕軌（OSM 路線的官方顏色；地下段畫虛線） | z7 |
| 行政區界 | 直轄市／縣（admin_level 4）、鄉鎮市區（7） | 縣界 z7、鄉鎮界 z10 |
| 地名 | 縣市、鄉鎮區、村里、聚落 | 縣市 z7、鄉鎮 z10、村里 z13、聚落 z16 |
| 車站 | 台鐵、高鐵、捷運、輕軌站 | 鐵路 z11、捷運 z13 |
| 地標 | 景點、博物館、大學、醫院、機場、體育場 | 機場 z9、其他 z13～14 |

資料：`npm run osm:basemap`（從 OSM PBF 擷取，全台 50 秒、28 MB）；圖磚 `GET /api/v1/osm/base/{z}/{x}/{y}.json`。
