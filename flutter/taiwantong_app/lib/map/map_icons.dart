// 地圖上的圖示：啟動時用 Canvas 畫成點陣圖（不用外部素材）
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import 'map_palettes.g.dart';
import 'vector_path.dart';
import 'vehicles.g.dart';

/// 標記外形（與網頁版 js/map-look.js 的 LOOK_SHAPES 相同）。尖端都在圖的正下方。
enum MarkerShape {
  pin('水滴'),
  bubble('圓角方塊'),
  pushpin('圖釘');

  const MarkerShape(this.label);
  final String label;
}

/// 標記類別 → 圖案。類別與顏色在 js/map-markers.js（markerColors）；test 會檢查兩邊的類別一致。
const markerGlyphs = <String, IconData?>{
  'pin': Icons.circle, 'from': Icons.trip_origin_rounded, 'to': Icons.flag_rounded, 'via': Icons.more_horiz_rounded, 'home': Icons.home_rounded, 'work': Icons.work_rounded, 'star': Icons.star_rounded, 'food': Icons.restaurant_rounded,
  'cafe': Icons.local_cafe_rounded, 'store': Icons.storefront_rounded, 'cart': Icons.shopping_cart_rounded, 'fuel': Icons.local_gas_station_rounded, 'charge': Icons.bolt_rounded, 'parking': Icons.local_parking_rounded, 'bank': Icons.account_balance_rounded,
  'health': Icons.local_hospital_rounded, 'pill': Icons.medication_rounded, 'bed': Icons.hotel_rounded, 'camera': Icons.photo_camera_rounded, 'park': Icons.park_rounded, 'school': Icons.school_rounded, 'temple': Icons.temple_buddhist_rounded, 'toilet': Icons.wc_rounded,
  'bus': Icons.directions_bus_rounded, 'metro': Icons.directions_subway_rounded, 'train': Icons.train_rounded, 'transit': Icons.directions_transit_rounded, 'bike': Icons.pedal_bike_rounded, 'car': Icons.directions_car_rounded, 'moto': Icons.two_wheeler_rounded,
  'heavy': Icons.sports_motorsports_rounded, 'warn': Icons.warning_rounded,
  'taxi': Icons.local_taxi_rounded, 'truck': Icons.local_shipping_rounded, 'coach': Icons.airport_shuttle_rounded, 'tram': Icons.tram_rounded, 'hsr': null, 'ferry': Icons.directions_boat_rounded, 'plane': Icons.flight_rounded,
  'gondola': null, 'scooter': Icons.electric_scooter_rounded, 'walk': Icons.directions_walk_rounded, 'wheelchair': Icons.accessible_rounded, 'police': Icons.local_police_rounded, 'ambulance': Icons.emergency_rounded, 'firetruck': Icons.fire_truck_rounded,
  'port': Icons.anchor_rounded,
};

/// 地點類別 → 地圖上的圖片名稱（大：選取的地點；小：搜尋結果）。
/// Material 沒有的圖案（24×24，白色填滿）；markerGlyphs 對應的值是 null。
const _glyphPaths = <String, String>{
  'hsr': 'M 1.5 7.5 L 12 7.5 C 17.5 7.5 22.5 12 22.5 14.6 Q 22.5 16.5 19.5 16.5 L 1.5 16.5 Z M 3.5 9.7 L 3.5 12.3 L 6.7 12.3 L 6.7 9.7 Z M 8.7 9.7 L 8.7 12.3 L 11.9 12.3 L 11.9 9.7 Z M 13.9 9.8 L 13.9 12.3 L 18.4 12.3 Q 16.4 10.4 13.9 9.8 Z M 1.5 18 L 22.5 18 L 22.5 19.6 L 1.5 19.6 Z',
  'gondola': 'M 3 5 L 21 2 L 21 4 L 13 5.4 L 13 9 L 18 9 L 18 16 Q 18 20 14 20 L 10 20 Q 6 20 6 16 L 6 9 L 11 9 L 11 5.7 L 3 7 Z M 8 11 L 8 14.5 L 11 14.5 L 11 11 Z M 13 11 L 13 14.5 L 16 14.5 L 16 11 Z'};

String placeMarker(String kind, {bool small = false}) => '${small ? 'poi' : 'pin'}-${markerGlyphs.containsKey(kind) ? kind : 'pin'}';
Color markerColor(String kind) => Color(markerColors[kind] ?? markerColors['pin']!);

/// 導航中代表自己的圖標：使用者選的，或依交通方式。
String navVehicleFor(String pref, String mode) => vehicleArt.containsKey(pref) ? pref : const {'car', 'moto', 'heavy', 'bike', 'walk'}.contains(mode) ? mode : 'arrow';

abstract final class MapIcons {
  static Map<String, Uint8List>? _cache;
  static (double, MarkerShape)? _cacheKey;

  static Future<Map<String, Uint8List>> load(double dpr, MarkerShape shape) async {
    if (_cacheKey == (dpr, shape) && _cache != null) return _cache!;
    final m = await _drawAll(dpr, shape);
    _cacheKey = (dpr, shape);
    return _cache = m;
  }

  static const bigSize = Size(44, 56), smallSize = Size(34, 44);
  static Future<Map<String, Uint8List>> _drawAll(double dpr, MarkerShape shape) async => {
        for (final k in markerGlyphs.keys) ...{
          'pin-$k': await _png(bigSize.width, bigSize.height, dpr, (c, s) => drawMarker(c, s, k, shape)),
          'poi-$k': await _png(smallSize.width, smallSize.height, dpr, (c, s) => drawMarker(c, s, k, shape)),
        },
        'st-train': await _png(18, 18, dpr, (c, s) => _bus(c, s, markerColor('train'), Icons.train_rounded)),
        'st-metro': await _png(18, 18, dpr, (c, s) => _bus(c, s, markerColor('metro'), Icons.directions_subway_rounded)),
        'me': await _png(24, 24, dpr, (c, s) => _dot(c, s)),
        'me-heading': await _png(64, 64, dpr, (c, s) => _beam(c, s)),
        for (final k in vehicleArt.keys) 'veh-$k': await _png(56, 56, dpr, (c, s) => drawVehicle(c, s, k)),
        'bus': await _png(34, 34, dpr, (c, s) => _bus(c, s, markerColor('bus'), Icons.directions_bus_rounded)),
        'bus-old': await _png(34, 34, dpr, (c, s) => _bus(c, s, const Color(0xff6b7280), Icons.directions_bus_rounded)),
        'oneway': await _png(14, 14, dpr, (c, s) => _arrow(c, s)),
      };

  static Future<Uint8List> _png(double w, double h, double dpr, void Function(Canvas, Size) draw) async {
    final r = ui.PictureRecorder(), c = Canvas(r)..scale(dpr);
    draw(c, Size(w, h));
    final img = await r.endRecording().toImage((w * dpr).round(), (h * dpr).round()), d = await img.toByteData(format: ui.ImageByteFormat.png);
    img.dispose();
    return d!.buffer.asUint8List();
  }

  static void _icon(Canvas c, Offset center, double size, IconData i, Color color) {
    final t = TextPainter(textDirection: TextDirection.ltr, text: TextSpan(text: String.fromCharCode(i.codePoint), style: TextStyle(fontFamily: i.fontFamily, package: i.fontPackage, fontSize: size, color: color)))..layout();
    t.paint(c, center - Offset(t.width / 2, t.height / 2));
  }

  /// 類別標記，尖端在圖的正下方（留 2 像素給陰影）。
  static void drawMarker(Canvas c, Size s, String kind, MarkerShape shape) {
    final w = s.width, tip = Offset(w / 2, s.height - 3), color = markerColor(kind), r = w / 2 - 3, o = Offset(w / 2, r + 3), k = w / 44;
    c.drawOval(Rect.fromCenter(center: tip, width: w * 0.34, height: w * 0.12), Paint()..color = const Color(0x40000000)..maskFilter = MaskFilter.blur(BlurStyle.normal, 1.2 * k));
    final Path path;
    switch (shape) {
      case MarkerShape.pin:
        path = Path()
          ..moveTo(tip.dx, tip.dy)
          ..cubicTo(tip.dx - r * 0.2, tip.dy - r * 0.45, o.dx - r, o.dy + r * 0.85, o.dx - r, o.dy)
          ..arcToPoint(Offset(o.dx + r, o.dy), radius: Radius.circular(r))
          ..cubicTo(o.dx + r, o.dy + r * 0.85, tip.dx + r * 0.2, tip.dy - r * 0.45, tip.dx, tip.dy)
          ..close();
      case MarkerShape.bubble:
        final body = RRect.fromRectAndRadius(Rect.fromCircle(center: o, radius: r), Radius.circular(9 * k));
        path = Path.combine(PathOperation.union, Path()..addRRect(body), Path()..addPolygon([Offset(o.dx - 7 * k, o.dy + r - 1), tip, Offset(o.dx + 7 * k, o.dy + r - 1)], true));
      case MarkerShape.pushpin:
        path = Path()..addOval(Rect.fromCircle(center: o, radius: r));
        for (final (width, stem) in [(6.0 * k, Colors.white), (3.2 * k, color)]) {
          c.drawLine(o, tip, Paint()..color = stem..strokeWidth = width..strokeCap = StrokeCap.round);
        }
    }
    c
      ..drawPath(path, Paint()..color = Colors.white..style = PaintingStyle.stroke..strokeWidth = 4 * k..strokeJoin = StrokeJoin.round)
      ..drawPath(path, Paint()..shader = ui.Gradient.linear(Offset(0, o.dy - r), Offset(0, tip.dy), [Color.lerp(color, Colors.white, 0.12)!, color]));
    final glyph = markerGlyphs[kind], size = w * (kind == 'pin' ? 0.28 : 0.54);
    if (glyph != null) return _icon(c, o, size, glyph, Colors.white);
    c
      ..save()
      ..translate(o.dx - size / 2, o.dy - size / 2)
      ..scale(size / 24)
      ..drawPath(Path.from(vectorPath(_glyphPaths[kind]!))..fillType = PathFillType.evenOdd, Paint()..color = Colors.white)
      ..restore();
  }

  static void _dot(Canvas c, Size s) {
    final o = s.center(Offset.zero);
    c
      ..drawCircle(o, 11, Paint()..color = const Color(0x33000000))
      ..drawCircle(o, 10, Paint()..color = Colors.white)
      ..drawCircle(o, 7, Paint()..color = const Color(0xff1a6cf0));
  }

  static void _beam(Canvas c, Size s) {
    final o = s.center(Offset.zero);
    final p = Path()
      ..moveTo(o.dx, o.dy)
      ..lineTo(o.dx - 16, 4)
      ..quadraticBezierTo(o.dx, -2, o.dx + 16, 4)
      ..close();
    c.drawPath(p, Paint()..shader = ui.Gradient.linear(o, Offset(o.dx, 0), const [Color(0xaa1a6cf0), Color(0x001a6cf0)]));
  }

  /// 俯視的車輛（車頭朝上）；四周留白給白邊與陰影。
  static void drawVehicle(Canvas c, Size s, String kind) {
    final v = vehicleArt[kind] ?? vehicleArt['arrow']!, k = s.width / 56;
    final outline = Path();
    for (final (d, _, o) in v.shapes) {
      if (o) outline.addPath(vectorPath(d), Offset.zero);
    }
    c
      ..save()
      ..scale(k)
      ..translate(4, 4)
      ..drawPath(outline.shift(const Offset(0, 1.5)), Paint()..color = const Color(0x55000000)..maskFilter = const MaskFilter.blur(BlurStyle.normal, 2))
      ..drawPath(outline, Paint()..color = Colors.white..style = PaintingStyle.stroke..strokeWidth = 4..strokeJoin = StrokeJoin.round)
      ..drawPath(outline, Paint()..color = Colors.white);
    for (final (d, color, _) in v.shapes) {
      c.drawPath(vectorPath(d), Paint()..color = Color(color ?? v.color));
    }
    c.restore();
  }

  static void _bus(Canvas c, Size s, Color color, IconData icon) {
    final o = s.center(Offset.zero);
    c
      ..drawCircle(o, s.width / 2 - 1, Paint()..color = Colors.white)
      ..drawCircle(o, s.width / 2 - s.width * 0.08, Paint()..color = color);
    _icon(c, o, s.width * 0.6, icon, Colors.white);
  }

  static void _arrow(Canvas c, Size s) {
    final p = Path()
      ..moveTo(1, s.height / 2)
      ..lineTo(s.width - 2, s.height / 2)
      ..moveTo(s.width - 6, 3)
      ..lineTo(s.width - 2, s.height / 2)
      ..lineTo(s.width - 6, s.height - 3);
    c.drawPath(p, Paint()..color = const Color(0xff7b8797)..style = PaintingStyle.stroke..strokeWidth = 1.6..strokeCap = StrokeCap.round);
  }
}
