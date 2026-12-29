// 液態玻璃：半透明＋模糊背後的地圖＋邊緣高光。設定關閉或系統要求高對比時改成不透明
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../state/app_model.dart';
import '../../theme/app_theme.dart';
import 'tw_icon.dart';

class Glass extends StatelessWidget {
  const Glass({super.key, required this.child, this.radius = 28, this.borderRadius, this.color, this.solid, this.sheet = false, this.blur = true, this.padding = EdgeInsets.zero});
  final Widget child;
  final double radius;

  /// 四個角不一樣時用（底部面板只有上面是圓角）。
  final BorderRadius? borderRadius;
  final EdgeInsetsGeometry padding;

  /// 內容多的面板：底色濃一點。
  final bool sheet;

  /// 疊在另一片玻璃上時不用再模糊一次（省效能），改用較濃的底色。
  final bool blur;

  /// 半透明底色，與不能用玻璃時的不透明底色。
  final Color? color, solid;

  static bool enabled(BuildContext c) => AppScope.of(c).settings.glass && !MediaQuery.highContrastOf(c);

  @override
  Widget build(BuildContext context) {
    final c = AppColors.of(context), r = borderRadius ?? BorderRadius.circular(radius), glass = enabled(context), dark = Theme.of(context).brightness == Brightness.dark;
    // 用透明的 Material 包住內容：裡面的按鈕才有水波紋
    final body = Material(type: MaterialType.transparency, child: Padding(padding: padding, child: color == null ? GlassTheme(child: child) : child));
    final shadow = [BoxShadow(color: Color(dark ? 0x80000000 : 0x3d0f172a), blurRadius: glass ? 28 : 8, offset: Offset(0, glass ? 10 : 2))];
    if (!glass) {
      return DecoratedBox(decoration: BoxDecoration(color: solid ?? c.solid, borderRadius: r, boxShadow: shadow), child: ClipRRect(borderRadius: r, child: body));
    }
    return CustomPaint(
      painter: _OuterShadow(r, shadow.first), // 陰影只畫在外側：畫在底下會透過玻璃變髒
      foregroundPainter: _Edge(r, dark),
      child: ClipRRect(
        borderRadius: r,
        child: BackdropFilter.grouped(
          filter: _filter, enabled: blur,
          child: DecoratedBox(
            decoration: BoxDecoration(color: color ?? (!blur ? c.solid.withValues(alpha: 0.9) : sheet ? c.glassSheet : c.glass)),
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

final _filter = ImageFilter.compose(outer: const ColorFilter.matrix(_saturate), inner: ImageFilter.blur(sigmaX: 16, sigmaY: 16, tileMode: TileMode.mirror));

/// 飽和度 1.6：模糊後地圖的顏色不會變灰。
const _saturate = <double>[
  1.4724, -0.4292, -0.0433, 0, 0, //
  -0.1276, 1.1708, -0.0433, 0, 0, //
  -0.1276, -0.4292, 1.5567, 0, 0, //
  0, 0, 0, 1, 0,
];

class _OuterShadow extends CustomPainter {
  const _OuterShadow(this.radius, this.shadow);
  final BorderRadius radius;
  final BoxShadow shadow;
  @override
  void paint(Canvas c, Size s) {
    final r = radius.toRRect(Offset.zero & s);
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
  final BorderRadius radius;
  final bool dark;
  @override
  void paint(Canvas c, Size s) {
    if (s.isEmpty) return;
    final r = radius.toRRect(Offset.zero & s).deflate(0.6), a = dark ? 0.42 : 0.85;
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
  final String icon;
  final String label;
  final VoidCallback onPressed;
  final bool active;
  @override
  Widget build(BuildContext context) {
    final c = AppColors.of(context), s = Theme.of(context).colorScheme;
    return Glass(
      radius: 25,
      child: IconButton(tooltip: label, constraints: const BoxConstraints.tightFor(width: 50, height: 50), onPressed: onPressed, icon: TwIcon(icon, color: active ? s.primary : c.onGlass)),
    );
  }
}

/// 把裡面的元件換成玻璃配色；玻璃關閉時不改。
class GlassTheme extends StatelessWidget {
  const GlassTheme({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => Glass.enabled(context) ? Theme(data: AppTheme.onGlass(Theme.of(context)), child: child) : child;
}

/// 整頁（搜尋、設定…）：蓋在地圖上的一整片玻璃。
class GlassPage extends StatelessWidget {
  const GlassPage({super.key, required this.title, required this.body, this.titleSpacing, this.actions});
  final Widget title, body;
  final double? titleSpacing;
  final List<Widget>? actions;

  /// 路由不標成不透明，底下的地圖才會畫出來（玻璃可以在設定頁當場開關）；用滑入，不用淡入（淡入時模糊會失效）。
  static Route<T> route<T>(BuildContext context, Widget page) {
    final app = AppScope.read(context);
    Widget wrap(BuildContext _) => AppScope(model: app, child: page);
    return PageRouteBuilder(
      opaque: false, transitionDuration: const Duration(milliseconds: 280), reverseTransitionDuration: const Duration(milliseconds: 220),
      pageBuilder: (c, _, _) => wrap(c),
      transitionsBuilder: (c, a, _, child) => MediaQuery.disableAnimationsOf(c)
          ? child
          : SlideTransition(position: Tween(begin: const Offset(1, 0), end: Offset.zero).animate(CurvedAnimation(parent: a, curve: Curves.easeOutCubic, reverseCurve: Curves.easeInCubic)), child: child),
    );
  }

  @override
  Widget build(BuildContext context) {
    final glass = Glass.enabled(context), dark = Theme.of(context).brightness == Brightness.dark;
    final page = Scaffold(
      backgroundColor: glass ? Colors.transparent : null,
      appBar: AppBar(
        title: title, titleSpacing: titleSpacing, actions: actions, scrolledUnderElevation: 0, backgroundColor: glass ? Colors.transparent : null,
        systemOverlayStyle: (dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(statusBarColor: Colors.transparent, systemNavigationBarColor: Colors.transparent),
      ),
      body: body,
    );
    if (!glass) return page;
    return ClipRect(child: BackdropFilter(filter: _filter, child: ColoredBox(color: AppColors.of(context).glassSheet, child: GlassTheme(child: page))));
  }
}

/// 頁面裡的一組項目：圓角的淺色玻璃底。
class GlassGroup extends StatelessWidget {
  const GlassGroup({super.key, required this.children, this.padding = EdgeInsets.zero});
  final List<Widget> children;
  final EdgeInsetsGeometry padding;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 4, 12, 8),
      child: Material(
        color: s.surface, clipBehavior: Clip.antiAlias, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22), side: BorderSide(color: s.outlineVariant)),
        child: Padding(padding: padding, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children)),
      ),
    );
  }
}

/// 由下往上的玻璃面板。
Future<T?> showGlassSheet<T>(BuildContext context, WidgetBuilder builder) {
  final app = AppScope.read(context);
  return showModalBottomSheet<T>(
    context: context, isScrollControlled: true, useSafeArea: true, backgroundColor: Colors.transparent, elevation: 0,
    builder: (_) => AppScope(
      model: app,
      child: Glass(
        sheet: true, borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
        child: Builder(
          builder: (c) => ConstrainedBox(
            constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(c).height * 0.7),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Container(width: 36, height: 4, decoration: BoxDecoration(color: Theme.of(c).colorScheme.onSurfaceVariant.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(2)))),
              Flexible(child: builder(c)),
            ]),
          ),
        ),
      ),
    ),
  );
}

Future<T?> showGlassDialog<T>(BuildContext context, WidgetBuilder builder) {
  final app = AppScope.read(context);
  return showDialog<T>(context: context, builder: (_) => AppScope(model: app, child: Builder(builder: builder)));
}

class GlassDialog extends StatelessWidget {
  const GlassDialog({super.key, required this.title, this.content, required this.actions});
  final String title;
  final Widget? content;
  final List<Widget> actions;
  @override
  Widget build(BuildContext context) => Dialog(
        backgroundColor: Colors.transparent, elevation: 0,
        child: Glass(
          sheet: true, padding: const EdgeInsets.fromLTRB(24, 24, 16, 16),
          child: Builder(
            builder: (c) => SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Semantics(header: true, child: Text(title, style: Theme.of(c).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700, color: Theme.of(c).colorScheme.onSurface))),
                if (content != null) Padding(padding: const EdgeInsets.only(top: 14, right: 8), child: content),
                const SizedBox(height: 18),
                Wrap(alignment: WrapAlignment.end, spacing: 8, runSpacing: 4, children: actions),
              ]),
            ),
          ),
        ),
      );
}

/// 離開導航前的確認。
Future<bool> confirmEndNavigation(BuildContext context) async =>
    await showGlassDialog<bool>(context, (c) => GlassDialog(title: '結束導航？', actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('繼續導航')), FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('結束'))])) ?? false;
