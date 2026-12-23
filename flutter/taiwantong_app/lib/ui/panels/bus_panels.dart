import 'package:flutter/material.dart';

import '../../data/models.dart';
import '../../state/app_model.dart';
import '../../state/panels.dart';
import '../../theme/app_theme.dart';
import '../format.dart';
import '../widgets/common.dart';

const tdxCredit = '資料來源：交通部 TDX 運輸資料流通服務';

class StopView extends StatelessWidget {
  const StopView(this.panel, {super.key});
  final StopPanel panel;
  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context), b = panel.board, v = b.value, now = DateTime.now().toUtc(), t = Theme.of(context);
    final routes = [...?v?.routes]..sort((x, y) => x.sortKey(now).compareTo(y.sortKey(now)));
    return PanelSheet(
      panel: panel, initial: 0.5,
      header: PanelTitle(title: panel.name, back: app.canGoBack, subtitle: Text(v == null ? '公車站牌' : '公車站牌・${routes.length} 條路線・${fmtClock(v.fetchedAt)} 更新')),
      footer: FilledButton.icon(onPressed: () => app.push(PlanPanel(app, to: Place(name: panel.name, at: panel.at, kind: '公車站牌', icon: 'transit'))), icon: const Icon(Icons.directions), label: const Text('規劃路線到這裡')),
      children: [
        if (panel.refreshError != null && v != null) _Notice('更新失敗：${panel.refreshError}。顯示的是 ${fmtClock(v.fetchedAt)} 的資料'),
        if (v != null && !v.realtime) const _Notice('目前沒有即時資料，只顯示時刻表'),
        if (b.isLoading) const LoadingView('正在取得到站時間…'),
        if (b.error != null) MessageView.error(b.error!, onRetry: panel.load),
        if (v != null && routes.isEmpty) const MessageView(icon: Icons.directions_bus, text: '這個站牌沒有路線資料'),
        for (final r in routes) _RouteTile(r, onTap: () => app.push(BusRoutePanel(app, pattern: r.pattern, name: r.name, destination: r.destination, fromStopUid: panel.uid))),
        if (v != null) Padding(padding: const EdgeInsets.fromLTRB(20, 12, 20, 0), child: Text(tdxCredit, style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant))),
      ],
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Icon(Icons.info_outline, size: 18, color: AppColors.of(context).estimate), const SizedBox(width: 8), Expanded(child: Text(text))]),
      );
}

class _RouteTile extends StatelessWidget {
  const _RouteTile(this.r, {required this.onTap});
  final StopRoute r;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), c = AppColors.of(context), muted = t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant), live = r.state == 'realtime' && r.arrivals.isNotEmpty, next = r.next.firstOrNull;
    final big = t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700);
    // 主要時間與它的來源
    final (String main, String src, Color color) = live
        ? (fmtArrival(r.arrivals.first.etaS), '即時', c.live)
        : r.nextBus != null
            ? ('${fmtClock(r.nextBus!)} 發車', '業者預告', c.estimate)
            : next != null
                ? (fmtClock(next.at), next.estimated ? '推估' : '時刻表', next.estimated ? c.estimate : t.colorScheme.onSurfaceVariant)
                : (r.label, '', t.colorScheme.onSurfaceVariant);
    final extra = [
      if (!live && (r.nextBus != null || next != null)) r.label,
      if (live && r.arrivals.length > 1) '下一班 ${fmtArrival(r.arrivals[1].etaS)}',
      if (live && r.arrivals.first.last) '末班車',
      if (r.freqMin != null) '班距 ${r.freqMin!.$1}～${r.freqMin!.$2} 分',
      if (r.last != null) '末班 ${fmtClock(r.last!.at)}${r.last!.estimated ? '（推估）' : ''}',
    ].join('・');
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 10, 16, 10),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(r.name, style: big, maxLines: 1, overflow: TextOverflow.ellipsis),
              if (r.destination.isNotEmpty) Text('往 ${r.destination}', maxLines: 1, overflow: TextOverflow.ellipsis),
              if (extra.isNotEmpty) Text(extra, style: muted),
            ]),
          ),
          const SizedBox(width: 12),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(main, style: big?.copyWith(color: color)),
            if (src.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 3), child: Tag(src, color: color, icon: live ? Icons.sensors : null)),
          ]),
        ]),
      ),
    );
  }
}

class BusRouteView extends StatelessWidget {
  const BusRouteView(this.panel, {super.key});
  final BusRoutePanel panel;
  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context), r = panel.route, v = r.value, t = Theme.of(context), c = AppColors.of(context);
    return PanelSheet(
      panel: panel,
      header: PanelTitle(title: '${panel.name} 路公車'.replaceAll(RegExp(r'(?<=[^\dA-Za-z]) 路公車$'), ''), back: app.canGoBack, subtitle: panel.destination.isEmpty ? null : Text('往 ${panel.destination}')),
      children: [
        if (panel.refreshError != null && v != null) _Notice('更新失敗：${panel.refreshError}'),
        if (r.isLoading) const LoadingView('正在取得公車位置…'),
        if (r.error != null) MessageView.error(r.error!, onRetry: panel.load),
        if (v != null) ...[
          if (v.note != null) _Notice(v.note!),
          if (v.buses.isEmpty) MessageView(icon: Icons.directions_bus, text: v.realtime ? '目前沒有行駛中的公車' : '目前沒有即時位置資料'),
          for (final b in v.buses)
            ListTile(
              leading: Icon(Icons.directions_bus, color: b.stale ? t.colorScheme.onSurfaceVariant : c.live), title: Text(b.plate),
              subtitle: Text([if (b.currentStop != null) '在 ${b.currentStop}', if (b.nextStop != null) '下一站 ${b.nextStop}${b.nextEtaS == null ? '' : '（${fmtArrival(b.nextEtaS!)}）'}'].join('・')),
              trailing: Tag(b.stale ? '${(b.ageS / 60).round()} 分前' : '${b.ageS} 秒前', color: b.stale ? c.estimate : c.live), onTap: () => app.map.moveTo(b.at, zoom: 16),
            ),
          if (v.stops.isNotEmpty)
            ExpansionTile(title: Text('全部站牌（${v.stops.length}）'), shape: const Border(), children: [
              for (final (i, s) in v.stops.indexed)
                ListTile(
                  dense: true, leading: SizedBox(width: 28, child: Text('${i + 1}', textAlign: TextAlign.end)), title: Text(s.name, style: s.uid == panel.fromStopUid ? const TextStyle(fontWeight: FontWeight.w700) : null),
                  trailing: s.uid == panel.fromStopUid ? const Tag('剛才的站牌') : null, onTap: () => app.push(StopPanel(app, uid: s.uid, name: s.name, at: s.at)),
                ),
            ]),
          Padding(padding: const EdgeInsets.fromLTRB(20, 12, 20, 0), child: Text(tdxCredit, style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant))),
        ],
      ],
    );
  }
}
