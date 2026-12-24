// 共用元件：底部面板、載入／空白／失敗狀態、小標籤、圖示對應
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/api.dart';
import '../../state/app_model.dart';

const _icons = <String, IconData>{
  'food': Icons.restaurant, 'cafe': Icons.local_cafe, 'store': Icons.storefront, 'cart': Icons.shopping_cart, 'fuel': Icons.local_gas_station, 'parking': Icons.local_parking, 'bike': Icons.pedal_bike, 'bank': Icons.account_balance,
  'health': Icons.local_hospital, 'pill': Icons.medication, 'bed': Icons.hotel, 'camera': Icons.photo_camera, 'park': Icons.park, 'school': Icons.school, 'temple': Icons.temple_buddhist, 'toilet': Icons.wc, 'transit': Icons.directions_transit, 'work': Icons.work, 'road': Icons.signpost, 'pin': Icons.place,
};
IconData placeIcon(String k) => _icons[k] ?? Icons.place;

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
    final s = Theme.of(context).colorScheme, footer = widget.footer, bottom = MediaQuery.paddingOf(context).bottom;
    return Stack(children: [
      DraggableScrollableSheet(
        initialChildSize: widget.initial, minChildSize: 0.2, maxChildSize: 0.92, snap: true, snapSizes: [widget.initial],
        builder: (context, scroll) => Material(
          color: s.surface, elevation: 8, clipBehavior: Clip.antiAlias, borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
          child: CustomScrollView(controller: scroll, slivers: [
            SliverPersistentHeader(pinned: true, delegate: _Grip(s.surface, s.outlineVariant)),
            if (widget.header != null) SliverToBoxAdapter(child: Padding(padding: const EdgeInsets.fromLTRB(20, 0, 8, 8), child: widget.header)),
            SliverList.list(children: widget.children),
            SliverToBoxAdapter(child: SizedBox(height: bottom + (footer == null ? 16 : 88))),
          ]),
        ),
      ),
      if (footer != null)
        Positioned(
          left: 0, right: 0, bottom: 0,
          child: DecoratedBox(
            decoration: BoxDecoration(color: s.surface, border: Border(top: BorderSide(color: s.outlineVariant))),
            child: Padding(padding: EdgeInsets.fromLTRB(16, 10, 16, bottom + 10), child: footer),
          ),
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
      ColoredBox(color: bg, child: Center(child: Container(width: 36, height: 4, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2)))));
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
    final button = IconButton(tooltip: back ? '返回' : '關閉', onPressed: onClose ?? AppScope.read(context).pop, icon: Icon(back ? Icons.arrow_back : Icons.close));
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
  const MessageView.error(ApiException e, {super.key, VoidCallback? onRetry}) : icon = Icons.cloud_off, text = '$e', detail = null, action = '重試', onAction = onRetry;
  final IconData icon;
  final String text;
  final String? detail, action;
  final VoidCallback? onAction;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 36, color: t.colorScheme.onSurfaceVariant),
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
  final IconData? icon;
  @override
  Widget build(BuildContext context) {
    final c = color ?? Theme.of(context).colorScheme.onSurfaceVariant;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
      decoration: BoxDecoration(border: Border.all(color: c.withValues(alpha: 0.6)), borderRadius: BorderRadius.circular(6)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (icon != null) Padding(padding: const EdgeInsets.only(right: 3), child: Icon(icon, size: 13, color: c)),
        Text(text, style: TextStyle(fontSize: 12, height: 1.3, fontWeight: FontWeight.w600, color: c)),
      ]),
    );
  }
}

/// 地圖上的圓形按鈕。
class MapButton extends StatelessWidget {
  const MapButton({super.key, required this.icon, required this.label, required this.onPressed, this.active = false, this.child});
  final IconData icon;
  final String label;
  final VoidCallback onPressed;
  final bool active;
  final Widget? child;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return Material(
      color: s.surface, elevation: 3, shape: const CircleBorder(),
      child: IconButton(tooltip: label, constraints: const BoxConstraints.tightFor(width: 48, height: 48), onPressed: onPressed, color: active ? s.primary : s.onSurface, icon: child ?? Icon(icon)),
    );
  }
}

void showMessage(BuildContext context, String text, {String? action, VoidCallback? onAction}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text), persist: false, action: action == null ? null : SnackBarAction(label: action, onPressed: onAction!)));
}

/// 地圖資料的版權說明：地圖看得到的時候一定要顯示。
class Attribution extends StatelessWidget {
  const Attribution({super.key});
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return Material(
      color: s.surface.withValues(alpha: 0.75), borderRadius: BorderRadius.circular(4),
      child: InkWell(
        onTap: () => launchUrl(Uri.parse('https://www.openstreetmap.org/copyright'), mode: LaunchMode.externalApplication),
        child: Padding(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), child: Text('© OpenStreetMap contributors', textScaler: TextScaler.noScaling, style: TextStyle(fontSize: 11, color: s.onSurface))),
      ),
    );
  }
}
