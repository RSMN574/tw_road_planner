// 地圖上的圖示：啟動時用 Canvas 畫成點陣圖（不用外部素材）
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

abstract final class MapIcons {
  static Map<String, Uint8List>? _cache;

  static Future<Map<String, Uint8List>> load(double dpr) async => _cache ??= {
        'pin-to': await _png(40, 50, dpr, (c, s) => _pin(c, s, const Color(0xffd32f2f), Icons.flag_rounded)),
        'pin-from': await _png(40, 50, dpr, (c, s) => _pin(c, s, const Color(0xff16803c), Icons.trip_origin_rounded)),
        'pin': await _png(40, 50, dpr, (c, s) => _pin(c, s, const Color(0xffd32f2f), Icons.place_rounded)),
        'pin-poi': await _png(30, 38, dpr, (c, s) => _pin(c, s, const Color(0xff1558c8), Icons.circle, iconScale: 0.3)),
        'me': await _png(24, 24, dpr, (c, s) => _dot(c, s)),
        'me-heading': await _png(64, 64, dpr, (c, s) => _beam(c, s)),
        'car': await _png(48, 48, dpr, (c, s) => drawVehicle(c, s)),
        'bus': await _png(34, 34, dpr, (c, s) => _bus(c, s, const Color(0xff16803c))),
        'bus-old': await _png(34, 34, dpr, (c, s) => _bus(c, s, const Color(0xff6b7280))),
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

  /// 圓頭尖底的標記，尖端在圖的正下方。
  static void _pin(Canvas c, Size s, Color color, IconData i, {double iconScale = 0.5}) {
    final r = s.width / 2 - 2, o = Offset(s.width / 2, r + 2);
    final tip = Path()
      ..moveTo(o.dx - r * 0.72, o.dy + r * 0.66)
      ..lineTo(o.dx, s.height - 1)
      ..lineTo(o.dx + r * 0.72, o.dy + r * 0.66)
      ..close();
    final path = Path.combine(PathOperation.union, Path()..addOval(Rect.fromCircle(center: o, radius: r)), tip);
    c
      ..drawPath(path, Paint()..color = Colors.white..style = PaintingStyle.stroke..strokeWidth = 3)
      ..drawPath(path, Paint()..color = color);
    _icon(c, o, s.width * iconScale, i, Colors.white);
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

  /// 導航中的車輛箭頭（朝上）。
  static void drawVehicle(Canvas c, Size s) {
    final w = s.width, h = s.height;
    final p = Path()
      ..moveTo(w * 0.5, h * 0.08)
      ..lineTo(w * 0.86, h * 0.88)
      ..lineTo(w * 0.5, h * 0.7)
      ..lineTo(w * 0.14, h * 0.88)
      ..close();
    c
      ..drawPath(p, Paint()..color = Colors.white..style = PaintingStyle.stroke..strokeWidth = w * 0.12..strokeJoin = StrokeJoin.round)
      ..drawPath(p, Paint()..color = const Color(0xff1a6cf0));
  }

  static void _bus(Canvas c, Size s, Color color) {
    final o = s.center(Offset.zero);
    c
      ..drawCircle(o, s.width / 2 - 1, Paint()..color = Colors.white)
      ..drawCircle(o, s.width / 2 - 3, Paint()..color = color);
    _icon(c, o, s.width * 0.6, Icons.directions_bus_rounded, Colors.white);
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
