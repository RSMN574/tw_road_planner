// 液態玻璃：半透明＋模糊背後的地圖＋邊緣高光。設定關閉或系統要求高對比時改成不透明
import 'dart:ui';

import 'package:flutter/material.dart';

import '../../state/app_model.dart';
import '../../theme/app_theme.dart';

class Glass extends StatelessWidget {
  const Glass({super.key, required this.child, this.radius = 28, this.color, this.solid, this.padding = EdgeInsets.zero});
  final Widget child;
  final double radius;
  final EdgeInsetsGeometry padding;

  /// 半透明底色，與不能用玻璃時的不透明底色。
  final Color? color, solid;

  static bool enabled(BuildContext c) => AppScope.of(c).settings.glass && !MediaQuery.highContrastOf(c);

  @override
  Widget build(BuildContext context) {
    final c = AppColors.of(context), r = BorderRadius.circular(radius), glass = enabled(context), dark = Theme.of(context).brightness == Brightness.dark;
    // 用透明的 Material 包住內容：裡面的按鈕才有水波紋
    final body = Material(type: MaterialType.transparency, child: Padding(padding: padding, child: child));
    final shadow = [BoxShadow(color: Color(dark ? 0x80000000 : 0x3d0f172a), blurRadius: glass ? 28 : 8, offset: Offset(0, glass ? 10 : 2))];
    if (!glass) {
      return DecoratedBox(decoration: BoxDecoration(color: solid ?? Theme.of(context).colorScheme.surface, borderRadius: r, boxShadow: shadow), child: ClipRRect(borderRadius: r, child: body));
    }
    return CustomPaint(
      painter: _OuterShadow(radius, shadow.first), // 陰影只畫在外側：畫在底下會透過玻璃變髒
      foregroundPainter: _Edge(radius, dark),
      child: ClipRRect(
        borderRadius: r,
        child: BackdropFilter(
          filter: ImageFilter.compose(outer: const ColorFilter.matrix(_saturate), inner: ImageFilter.blur(sigmaX: 16, sigmaY: 16, tileMode: TileMode.mirror)),
          child: DecoratedBox(
            decoration: BoxDecoration(color: color ?? c.glass),
            child: DecoratedBox(
              decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topLeft, end: const Alignment(0.2, 0.6), colors: [Color(dark ? 0x14ffffff : 0x1fffffff), const Color(0x00ffffff)])),
              child: body,
            ),
          ),
        ),
      ),
    );
  }
}

/// 飽和度 1.6：模糊後地圖的顏色不會變灰。
const _saturate = <double>[
  1.4724, -0.4292, -0.0433, 0, 0, //
  -0.1276, 1.1708, -0.0433, 0, 0, //
  -0.1276, -0.4292, 1.5567, 0, 0, //
  0, 0, 0, 1, 0,
];

class _OuterShadow extends CustomPainter {
  const _OuterShadow(this.radius, this.shadow);
  final double radius;
  final BoxShadow shadow;
  @override
  void paint(Canvas c, Size s) {
    final r = RRect.fromRectAndRadius(Offset.zero & s, Radius.circular(radius));
    c
      ..save()
      ..clipPath(Path.combine(PathOperation.difference, Path()..addRect((Offset.zero & s).inflate(60)), Path()..addRRect(r)))
      ..drawRRect(r.shift(shadow.offset), shadow.toPaint())
      ..restore();
  }

  @override
  bool shouldRepaint(_OuterShadow old) => old.radius != radius || old.shadow != shadow;
}

/// 邊緣高光：上亮、下微亮。
class _Edge extends CustomPainter {
  const _Edge(this.radius, this.dark);
  final double radius;
  final bool dark;
  @override
  void paint(Canvas c, Size s) {
    if (s.isEmpty) return;
    final r = RRect.fromRectAndRadius((Offset.zero & s).deflate(0.6), Radius.circular(radius - 0.6)), a = dark ? 0.42 : 0.85;
    c.drawRRect(
      r,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.2
        ..shader = LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Colors.white.withValues(alpha: a), Colors.white.withValues(alpha: a * 0.22), Colors.white.withValues(alpha: a * 0.5)], stops: const [0, 0.5, 1]).createShader(Offset.zero & s),
    );
  }

  @override
  bool shouldRepaint(_Edge old) => old.radius != radius || old.dark != dark;
}

/// 玻璃圓鈕（導航畫面右側）。
class GlassButton extends StatelessWidget {
  const GlassButton({super.key, required this.icon, required this.label, required this.onPressed, this.active = false});
  final IconData icon;
  final String label;
  final VoidCallback onPressed;
  final bool active;
  @override
  Widget build(BuildContext context) {
    final c = AppColors.of(context), s = Theme.of(context).colorScheme;
    return Glass(
      radius: 25,
      child: IconButton(tooltip: label, constraints: const BoxConstraints.tightFor(width: 50, height: 50), onPressed: onPressed, icon: Icon(icon, color: active ? s.primary : c.onGlass)),
    );
  }
}
