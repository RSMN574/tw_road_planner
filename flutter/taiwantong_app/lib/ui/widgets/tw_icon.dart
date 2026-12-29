// 全 App 唯一的圖示元件：扁平線條，與網頁版同一組圖案（lib/map/glyphs.g.dart，由 js/ui-icons.js 產生）
import 'package:flutter/material.dart';

import '../../map/glyphs.g.dart';
import '../../map/vector_path.dart';

/// 用法同 [Icon]：大小、顏色沒給時跟著 [IconTheme]。[filled] 用在「已選取」（例如收藏的星星）。
class TwIcon extends StatelessWidget {
  const TwIcon(this.name, {super.key, this.size, this.color, this.semanticLabel, this.filled = false});
  final String name;
  final double? size;
  final Color? color;
  final String? semanticLabel;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    final t = IconTheme.of(context), s = size ?? t.size ?? 24, base = color ?? t.color ?? const Color(0xff000000), o = t.opacity ?? 1;
    final w = SizedBox.square(dimension: s, child: CustomPaint(painter: _GlyphPainter(name, o == 1 ? base : base.withValues(alpha: base.a * o), filled)));
    return semanticLabel == null ? ExcludeSemantics(child: w) : Semantics(label: semanticLabel, image: true, child: w);
  }
}

class _GlyphPainter extends CustomPainter {
  const _GlyphPainter(this.name, this.color, this.filled);
  final String name;
  final Color color;
  final bool filled;

  @override
  void paint(Canvas c, Size s) => drawGlyph(c, s.center(Offset.zero), s.shortestSide, name, color, filled: filled);

  @override
  bool shouldRepaint(_GlyphPainter o) => o.name != name || o.color != color || o.filled != filled;
}

/// 畫一個 24×24 的線條圖案；地圖標記與 [TwIcon] 共用。
void drawGlyph(Canvas c, Offset center, double size, String name, Color color, {double stroke = 2, bool filled = false}) {
  final p = vectorPath(uiGlyphs[name] ?? uiGlyphs['more']!);
  c
    ..save()
    ..translate(center.dx - size / 2, center.dy - size / 2)
    ..scale(size / 24);
  if (filled) c.drawPath(p, Paint()..color = color);
  c
    ..drawPath(p, Paint()..color = color..style = PaintingStyle.stroke..strokeWidth = stroke..strokeCap = StrokeCap.round..strokeJoin = StrokeJoin.round)
    ..restore();
}
