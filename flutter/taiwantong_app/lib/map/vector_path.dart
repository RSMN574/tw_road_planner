// 自繪圖標的路徑（vehicles.g.dart）→ Path。只支援 M L Q C Z、絕對座標（產生器會檢查）
import 'dart:ui';

final Map<String, Path> _cache = {};

Path vectorPath(String d) => _cache[d] ??= _parse(d);

Path _parse(String d) {
  final t = d.split(' '), p = Path();
  var i = 0;
  double n() => double.parse(t[i++]);
  while (i < t.length) {
    switch (t[i++]) {
      case 'M':
        p.moveTo(n(), n());
      case 'L':
        p.lineTo(n(), n());
      case 'Q':
        p.quadraticBezierTo(n(), n(), n(), n());
      case 'C':
        p.cubicTo(n(), n(), n(), n(), n(), n());
      case 'Z':
        p.close();
      default:
        throw FormatException('不支援的路徑', d, i - 1);
    }
  }
  return p;
}
