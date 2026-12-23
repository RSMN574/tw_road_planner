import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/models.dart';
import '../../state/app_model.dart';
import '../../state/panels.dart';
import '../../theme/app_theme.dart';
import '../format.dart';
import '../widgets/common.dart';

class PlaceView extends StatelessWidget {
  const PlaceView(this.panel, {super.key});
  final PlacePanel panel;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context), p = panel.place, d = app.distanceTo(p.at), set = app.settings, colors = AppColors.of(context), where = p.address ?? (p.nearRoad == null ? null : '靠近${p.nearRoad}');
    return PanelSheet(
      panel: panel, initial: 0.4,
      header: PanelTitle(
        title: p.name, back: app.canGoBack, onClose: app.pop,
        subtitle: Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
          if (p.kind != null) Text(p.kind!),
          if (d != null) Text('直線 ${fmtDist(d)}'),
          if (p.open == 'open') Tag(p.openText ?? '營業中', color: colors.live, icon: Icons.schedule),
          if (p.open == 'closed') Tag(p.openText ?? '休息中', color: Theme.of(context).colorScheme.error, icon: Icons.schedule),
        ]),
      ),
      footer: Row(children: [
        Expanded(child: FilledButton.icon(onPressed: () => app.push(PlanPanel(app, to: p)), icon: const Icon(Icons.directions), label: const Text('規劃路線'))),
        const SizedBox(width: 8),
        IconButton.outlined(
          tooltip: set.isFavorite(p) ? '取消收藏' : '收藏', constraints: const BoxConstraints.tightFor(width: 48, height: 48), isSelected: set.isFavorite(p),
          onPressed: () => set.toggleFavorite(p), icon: const Icon(Icons.star_border), selectedIcon: Icon(Icons.star, color: colors.slow),
        ),
        const SizedBox(width: 8),
        PopupMenuButton<String>(
          tooltip: '更多',
          onSelected: (v) {
            switch (v) {
              case 'home':
                set.setHome(p);
                showMessage(context, '已設為「家」');
              case 'work':
                set.setWork(p);
                showMessage(context, '已設為「公司」');
              case 'from':
                app.push(PlanPanel(app, from: p, to: null));
            }
          },
          itemBuilder: (_) => const [PopupMenuItem(value: 'from', child: Text('從這裡出發')), PopupMenuItem(value: 'home', child: Text('設為家')), PopupMenuItem(value: 'work', child: Text('設為公司'))],
          child: const SizedBox.square(dimension: 48, child: Icon(Icons.more_vert)),
        ),
      ]),
      children: [
        if (where != null) ListTile(leading: const Icon(Icons.place_outlined), title: Text(where)),
        if (p.hours != null) ListTile(leading: const Icon(Icons.schedule), title: Text(p.hours == '24/7' ? '24 小時營業' : p.hours!), subtitle: const Text('營業時間來自 OpenStreetMap，可能過時')),
        if (p.phone != null) ListTile(leading: const Icon(Icons.phone_outlined), title: Text(p.phone!), onTap: () => _open(context, Uri(scheme: 'tel', path: p.phone!.replaceAll(RegExp(r'[^\d+]'), '')))),
        if (p.website != null && _web(p.website!) != null) ListTile(leading: const Icon(Icons.public), title: Text(_web(p.website!)!.host), onTap: () => _open(context, _web(p.website!)!)),
        ListTile(leading: const Icon(Icons.my_location), title: Text('${p.at.lat.toStringAsFixed(5)}, ${p.at.lon.toStringAsFixed(5)}')),
      ],
    );
  }

  /// 地點資料是外部資料：只開 http／https 網址。
  static Uri? _web(String s) {
    final u = Uri.tryParse(s.contains('://') ? s : 'https://$s');
    return u != null && (u.isScheme('https') || u.isScheme('http')) && u.host.isNotEmpty ? u : null;
  }

  static Future<void> _open(BuildContext context, Uri u) async {
    var ok = false;
    try {
      ok = await launchUrl(u, mode: LaunchMode.externalApplication);
    } on Exception {
      ok = false;
    }
    if (!ok && context.mounted) showMessage(context, '手機沒有可以開啟的 App');
  }
}

class ResultsView extends StatelessWidget {
  const ResultsView(this.panel, {super.key});
  final ResultsPanel panel;
  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context), r = panel.results, list = r.value ?? const <Place>[];
    return PanelSheet(
      panel: panel,
      header: PanelTitle(title: '附近的${panel.label}', back: app.canGoBack, subtitle: r.value == null ? null : Text(list.isEmpty ? '沒有結果' : '${list.length} 個結果，由近到遠')),
      children: [
        if (r.isLoading) LoadingView('正在找附近的${panel.label}…'),
        if (r.error != null) MessageView.error(r.error!, onRetry: panel.load),
        if (r.value != null && list.isEmpty) MessageView(icon: Icons.search_off, text: '這附近沒有找到${panel.label}', detail: '移動地圖後再按一次，可以找別的地方'),
        for (final p in list) PlaceTile(p, onTap: () => app.push(PlacePanel(app, p))),
      ],
    );
  }
}

class PlaceTile extends StatelessWidget {
  const PlaceTile(this.place, {super.key, required this.onTap, this.trailing, this.icon});
  final Place place;
  final VoidCallback onTap;
  final Widget? trailing;
  final IconData? icon;
  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context), d = app.distanceTo(place.at), s = Theme.of(context).colorScheme;
    final sub = [?place.kind, place.address ?? (place.nearRoad == null ? null : '靠近${place.nearRoad}')].whereType<String>().join('・');
    return ListTile(
      leading: CircleAvatar(backgroundColor: s.secondaryContainer, foregroundColor: s.onSecondaryContainer, child: Icon(icon ?? placeIcon(place.icon), size: 20)),
      title: Text(place.name, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: sub.isEmpty ? null : Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis),
      trailing: trailing ?? (d == null ? null : Text(fmtDist(d))), onTap: onTap,
    );
  }
}
