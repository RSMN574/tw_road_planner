// 地圖上的圖示：啟動時用 Canvas 畫成點陣圖（不用外部素材）
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../ui/widgets/tw_icon.dart';
import 'glyphs.g.dart';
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

/// 地點類別 → 地圖上的圖片名稱（大：選取的地點；小：搜尋結果）。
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
        'st-train': await _png(18, 18, dpr, (c, s) => _bus(c, s, markerColor('train'), 'train')),
        'st-metro': await _png(18, 18, dpr, (c, s) => _bus(c, s, markerColor('metro'), 'metro')),
        'me': await _png(24, 24, dpr, (c, s) => _dot(c, s)),
        'me-heading': await _png(64, 64, dpr, (c, s) => _beam(c, s)),
        for (final k in vehicleArt.keys) 'veh-$k': await _png(56, 56, dpr, (c, s) => drawVehicle(c, s, k)),
        'bus': await _png(34, 34, dpr, (c, s) => _bus(c, s, markerColor('bus'), 'bus')),
        'bus-old': await _png(34, 34, dpr, (c, s) => _bus(c, s, const Color(0xff6b7280), 'bus')),
        'oneway': await _png(14, 14, dpr, (c, s) => _arrow(c, s)),
      };

  static Future<Uint8List> _png(double w, double h, double dpr, void Function(Canvas, Size) draw) async {
    final r = ui.PictureRecorder(), c = Canvas(r)..scale(dpr);
    draw(c, Size(w, h));
    final img = await r.endRecording().toImage((w * dpr).round(), (h * dpr).round()), d = await img.toByteData(format: ui.ImageByteFormat.png);
    img.dispose();
    return d!.buffer.asUint8List();
  }

  /// 類別標記，尖端在圖的正下方（留 3 像素給白框）。
  static void drawMarker(Canvas c, Size s, String kind, MarkerShape shape) {
    final w = s.width, tip = Offset(w / 2, s.height - 3), color = markerColor(kind), r = w / 2 - 3, o = Offset(w / 2, r + 3), k = w / 44;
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
      ..drawPath(path, Paint()..color = color);
    final glyph = markerGlyphs[kind];
    if (glyph == null) {
      c.drawCircle(o, w * 0.13, Paint()..color = Colors.white);
    } else {
      drawGlyph(c, o, w * 0.5, glyph, Colors.white, stroke: 2.3);
    }
  }

  static void _dot(Canvas c, Size s) {
    final o = s.center(Offset.zero);
    c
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
    c.drawPath(p, Paint()..color = const Color(0x4d1a6cf0));
  }

  /// 俯視的車輛（車頭朝上）；四周留白給白邊。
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
      ..drawPath(outline, Paint()..color = Colors.white..style = PaintingStyle.stroke..strokeWidth = 4..strokeJoin = StrokeJoin.round)
      ..drawPath(outline, Paint()..color = Colors.white);
    for (final (d, color, _) in v.shapes) {
      c.drawPath(vectorPath(d), Paint()..color = Color(color ?? v.color));
    }
    c.restore();
  }

  static void _bus(Canvas c, Size s, Color color, String icon) {
    final o = s.center(Offset.zero);
    c
      ..drawCircle(o, s.width / 2 - 1, Paint()..color = Colors.white)
      ..drawCircle(o, s.width / 2 - s.width * 0.08, Paint()..color = color);
    drawGlyph(c, o, s.width * 0.58, icon, Colors.white, stroke: 2.3);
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
