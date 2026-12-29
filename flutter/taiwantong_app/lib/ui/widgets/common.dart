// 共用元件：底部面板、載入／空白／失敗狀態、小標籤、圖示對應
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/api.dart';
import '../../state/app_model.dart';
import '../../theme/app_theme.dart';
import 'glass.dart';
import 'tw_icon.dart';

const _icons = <String, String>{
  'food': 'food', 'cafe': 'cafe', 'store': 'store', 'cart': 'cart', 'fuel': 'fuel', 'parking': 'parking', 'bike': 'bike', 'bank': 'bank',
  'health': 'health', 'pill': 'pill', 'bed': 'bed', 'camera': 'camera', 'park': 'park', 'school': 'school', 'temple': 'temple', 'toilet': 'toilet', 'transit': 'transit', 'work': 'work', 'road': 'road', 'crossing': 'crossing', 'door': 'door', 'pin': 'pin',
};
String placeIcon(String k) => _icons[k] ?? 'pin';

/// 底部面板：可拖曳的內容＋固定在最下面的主要按鈕。
/// top：畫面上方被蓋住的高度（路線規劃的起終點卡）。
class PanelSheet extends StatefulWidget {
  const PanelSheet({super.key, required this.panel, required this.children, this.header, this.footer, this.initial = 0.42, this.top = 0});
  final PanelModel panel;
  final Widget? header, footer;
  final List<Widget> children;
  final double initial, top;
  @override
  State<PanelSheet> createState() => _PanelSheetState();
}

class _PanelSheetState extends State<PanelSheet> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _frame());
  }

  Future<void> _frame() async {
    if (!mounted) return;
    final h = MediaQuery.sizeOf(context).height, map = AppScope.read(context).map;
    await map.setInsets(EdgeInsets.only(top: widget.top + MediaQuery.paddingOf(context).top, bottom: h * widget.initial));
    if (mounted && !widget.panel.disposed) widget.panel.frame();
  }

  @override
  Widget build(BuildContext context) {
    final footer = widget.footer, bottom = MediaQuery.paddingOf(context).bottom;
    return Stack(children: [
      DraggableScrollableSheet(
        initialChildSize: widget.initial, minChildSize: 0.2, maxChildSize: 0.92, snap: true, snapSizes: [widget.initial],
        builder: (context, scroll) => Glass(
          sheet: true, borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
          child: CustomScrollView(controller: scroll, slivers: [
            SliverPersistentHeader(pinned: true, delegate: _Grip(AppColors.of(context).solid, Theme.of(context).colorScheme.onSurfaceVariant.withValues(alpha: 0.5))),
            if (widget.header != null) SliverToBoxAdapter(child: Padding(padding: const EdgeInsets.fromLTRB(20, 0, 8, 8), child: widget.header)),
            SliverList.list(children: widget.children),
            SliverToBoxAdapter(child: SizedBox(height: bottom + (footer == null ? 16 : 96))),
          ]),
        ),
      ),
      // 內容捲到按鈕底下時淡出，不會在按鈕下緣露出半截字
      if (footer != null)
        Positioned(
          left: 0, right: 0, bottom: 0, height: bottom + 76,
          child: IgnorePointer(child: Builder(builder: (c) {
            final x = AppColors.of(c).solid;
            return DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [x.withValues(alpha: 0), x.withValues(alpha: 0.92)], stops: const [0, 0.7])));
          })),
        ),
      if (footer != null)
        Positioned(
          left: 10, right: 10, bottom: bottom + 8,
          child: Glass(radius: 34, blur: false, padding: const EdgeInsets.all(8), child: footer),
        ),
    ]);
  }
}

class _Grip extends SliverPersistentHeaderDelegate {
  const _Grip(this.bg, this.color);
  final Color bg, color;
  @override
  double get minExtent => 24;
  @override
  double get maxExtent => 24;
  @override
  Widget build(BuildContext context, double shrink, bool overlaps) =>
      // 內容捲到底下時才加底色，免得字和拖曳條疊在一起
      ColoredBox(color: bg.withValues(alpha: 0.94 * (shrink / 24).clamp(0, 1)), child: Center(child: Container(width: 36, height: 4, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2)))));
  @override
  bool shouldRebuild(_Grip old) => old.bg != bg || old.color != color;
}

/// 面板標題列：主標題、副標題、關閉。
class PanelTitle extends StatelessWidget {
  const PanelTitle({super.key, required this.title, this.subtitle, this.onClose, this.back = false});
  final String title;
  final Widget? subtitle;
  final VoidCallback? onClose;

  /// 還有上一層面板時顯示「返回」，否則顯示「關閉」。
  final bool back;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final button = IconButton(tooltip: back ? '返回' : '關閉', onPressed: onClose ?? AppScope.read(context).pop, icon: TwIcon(back ? 'back' : 'close'));
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (back) Transform.translate(offset: const Offset(-12, 0), child: button),
      Expanded(
        child: Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Semantics(header: true, child: Text(title, style: t.titleLarge?.copyWith(fontWeight: FontWeight.w700), maxLines: 2, overflow: TextOverflow.ellipsis)),
            if (subtitle != null) Padding(padding: const EdgeInsets.only(top: 4), child: subtitle),
          ]),
        ),
      ),
      if (!back) button,
    ]);
  }
}

class LoadingView extends StatelessWidget {
  const LoadingView(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.all(28),
        child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [const SizedBox.square(dimension: 22, child: CircularProgressIndicator(strokeWidth: 2.6)), const SizedBox(width: 14), Flexible(child: Text(text))]),
      );
}

class MessageView extends StatelessWidget {
  const MessageView({super.key, required this.icon, required this.text, this.detail, this.action, this.onAction});
  const MessageView.error(ApiException e, {super.key, VoidCallback? onRetry}) : icon = 'offline', text = '$e', detail = null, action = '重試', onAction = onRetry;
  final String icon;
  final String text;
  final String? detail, action;
  final VoidCallback? onAction;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        TwIcon(icon, size: 36, color: t.colorScheme.onSurfaceVariant),
        const SizedBox(height: 10),
        Text(text, textAlign: TextAlign.center, style: t.textTheme.bodyLarge),
        if (detail != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(detail!, textAlign: TextAlign.center, style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant))),
        if (onAction != null) Padding(padding: const EdgeInsets.only(top: 12), child: FilledButton.tonal(onPressed: onAction, child: Text(action!))),
      ]),
    );
  }
}

/// 小標籤（即時、推估、最快…）。
class Tag extends StatelessWidget {
  const Tag(this.text, {super.key, this.color, this.icon});
  final String text;
  final Color? color;
  final String? icon;
  @override
  Widget build(BuildContext context) {
    final c = color ?? Theme.of(context).colorScheme.onSurfaceVariant;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
      decoration: BoxDecoration(border: Border.all(color: c.withValues(alpha: 0.6)), borderRadius: BorderRadius.circular(6)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (icon != null) Padding(padding: const EdgeInsets.only(right: 3), child: TwIcon(icon!, size: 13, color: c)),
        Text(text, style: TextStyle(fontSize: 12, height: 1.3, fontWeight: FontWeight.w600, color: c)),
      ]),
    );
  }
}

/// 地圖上的圓形按鈕。
class MapButton extends StatelessWidget {
  const MapButton({super.key, required this.icon, required this.label, required this.onPressed, this.active = false, this.child});
  final String icon;
  final String label;
  final VoidCallback onPressed;
  final bool active;
  final Widget? child;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return Glass(
      radius: 25,
      child: IconButton(tooltip: label, constraints: const BoxConstraints.tightFor(width: 50, height: 50), onPressed: onPressed, color: active ? s.primary : s.onSurface, icon: child ?? TwIcon(icon)),
    );
  }
}

void showMessage(BuildContext context, String text, {String? action, VoidCallback? onAction}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
      persist: false, backgroundColor: Colors.transparent, elevation: 0, padding: EdgeInsets.zero,
      content: Glass(
        sheet: true, radius: 24, padding: const EdgeInsets.fromLTRB(20, 4, 8, 4),
        child: Row(children: [
          Expanded(child: Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(text))),
          if (action != null)
            TextButton(
              onPressed: () {
                ScaffoldMessenger.of(context).hideCurrentSnackBar();
                onAction!();
              },
              child: Text(action),
            ),
        ]),
      ),
    ));
}

/// 地圖資料的版權說明：地圖看得到的時候一定要顯示。
class Attribution extends StatelessWidget {
  const Attribution({super.key});
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return Material(
      color: AppColors.of(context).solid.withValues(alpha: 0.78), borderRadius: BorderRadius.circular(10),
      child: InkWell(
        onTap: () => launchUrl(Uri.parse('https://www.openstreetmap.org/copyright'), mode: LaunchMode.externalApplication),
        child: Padding(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), child: Text('© OpenStreetMap contributors', textScaler: TextScaler.noScaling, style: TextStyle(fontSize: 11, color: s.onSurface))),
      ),
    );
  }
}
