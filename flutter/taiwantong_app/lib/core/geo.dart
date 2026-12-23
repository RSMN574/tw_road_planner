// 地理計算（對應 js/geo.js、js/gps-filter.js 的共用函式）
import 'dart:math' as math;

class LatLon {
  const LatLon(this.lat, this.lon);
  final double lat, lon;

  /// 伺服器的座標順序是 [經度, 緯度]。
  factory LatLon.fromLonLat(List<dynamic> p) => LatLon((p[1] as num).toDouble(), (p[0] as num).toDouble());

  String get query => '${lat.toStringAsFixed(6)},${lon.toStringAsFixed(6)}';

  @override
  bool operator ==(Object other) => other is LatLon && other.lat == lat && other.lon == lon;
  @override
  int get hashCode => Object.hash(lat, lon);
}

const metersPerLat = 110574.0;
const metersPerLonAtEquator = 111320.0;
const _rad = math.pi / 180;

double norm360(double a) => ((a % 360) + 360) % 360;

double angDiff(double a, double b) {
  final d = (norm360(a) - norm360(b)).abs();
  return d > 180 ? 360 - d : d;
}

/// dx 東、dy 北（公尺）→ 方位角（0＝北，順時針）。
double bearingOf(double dx, double dy) => norm360(math.atan2(dx, dy) / _rad);

double hypot(double x, double y) => math.sqrt(x * x + y * y);

double lerpAngle(double a, double b, double k) {
  final d = ((b - a + 540) % 360) - 180;
  return (a + d * k + 360) % 360;
}

/// 兩點的大圓距離（公尺）。
double haversine(double lon1, double lat1, double lon2, double lat2) {
  final h = math.pow(math.sin((lat2 - lat1) * _rad / 2), 2) +
      math.cos(lat1 * _rad) * math.cos(lat2 * _rad) * math.pow(math.sin((lon2 - lon1) * _rad / 2), 2);
  return 12742000 * math.asin(math.min(1, math.sqrt(h)));
}

double distanceM(LatLon a, LatLon b) => haversine(a.lon, a.lat, b.lon, b.lat);
