import 'package:flutter/material.dart';

import '../../core/nav_route.dart';
import '../../data/models.dart';
import '../../state/app_model.dart';
import '../../state/panels.dart';
import '../../theme/app_theme.dart';
import '../format.dart';
import '../search_page.dart';
import '../widgets/common.dart';
import '../widgets/maneuver.dart';
import 'bus_panels.dart';

const travelModes = [('car', '開車', Icons.directions_car), ('moto', '機車', Icons.two_wheeler), ('heavy', '重機', Icons.sports_motorsports), ('transit', '大眾運輸', Icons.directions_transit), ('bike', '單車', Icons.pedal_bike), ('walk', '步行', Icons.directions_walk)];

IconData legIcon(String type) => switch (type) {
      'BUS_RIDE' => Icons.directions_bus, 'METRO_RIDE' => Icons.subway, 'LIGHT_RAIL_RIDE' => Icons.tram, 'TRAIN_RIDE' => Icons.train, 'THSR_RIDE' => Icons.directions_railway, 'BIKE_RIDE' => Icons.pedal_bike, 'WAIT' => Icons.hourglass_empty, 'TRANSFER' => Icons.transfer_within_a_station, _ => Icons.directions_walk,
    };
Color legColor(String type) => Color(int.parse((legColors[type] ?? '#64748b').substring(1), radix: 16) | 0xff000000);
const _tags = {'recommended': '建議', 'fastest': '最快', 'fewestTransfers': '最少轉乘', 'leastWalking': '最少步行', 'cheapest': '最便宜', 'bike': '含 YouBike', 'later': '下一班'};

/// 「現在可借 5 輛、可還 12 位」；沒有即時資料是 null。
String? bikeLiveText(BikeLive? v) => v == null ? null : '現在可借 ${v.bikes} 輛${v.docks == null ? '' : '、可還 ${v.docks} 位'}';

class PlanView extends StatelessWidget {
  const PlanView(this.panel, {super.key});
  final PlanPanel panel;

  /// 上方起終點卡的高度（不含狀態列）。
  static const cardHeight = 176.0;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return Stack(children: [
      PanelSheet(panel: panel, initial: 0.44, top: cardHeight, footer: _footer(context, app), children: [
        if (panel.mode == 'moto' || panel.mode == 'heavy')
          Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text(panel.mode == 'heavy' ? '大型重機：可走快速公路，不走國道' : '一般機車：不走國道與快速公路；標示兩段式左轉', style: Theme.of(context).textTheme.bodyMedium?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant))),
        if (panel.isTransit) _TransitOptions(panel),
        ..._body(context, app),
      ]),
      Positioned(top: 0, left: 0, right: 0, child: _Ends(panel)),
    ]);
  }

  Widget? _footer(BuildContext context, AppModel app) {
    final r = panel.route;
    if (r == null || panel.to == null) return null;
    if (!panel.fromHere) {
      return FilledButton.icon(onPressed: () => panel.setEnds(fromHere: true), icon: const Icon(Icons.my_location), label: const Text('改從目前位置出發，才能導航'));
    }
    return FilledButton.icon(
      onPressed: () => startNavigation(context, app, r, panel.to!, panel.mode),
      onLongPress: _debugSimulate ? () => app.push(NavPanel(app, route: r, to: panel.to!, mode: panel.mode, simulate: true)) : null,
      icon: const Icon(Icons.navigation), label: const Text('開始導航'),
    );
  }

  static bool get _debugSimulate {
    var on = false;
    assert(on = true, '偵錯版：長按「開始導航」＝模擬行駛');
    return on;
  }

  List<Widget> _body(BuildContext context, AppModel app) {
    if (panel.to == null) return const [MessageView(icon: Icons.flag_outlined, text: '選一個目的地')];
    if (panel.needsLocation) {
      final p = app.location.problem;
      return [MessageView(icon: Icons.location_off, text: p?.message ?? '還沒有取得目前位置', detail: '也可以在上方改選起點', action: p?.action ?? '重試', onAction: () => p == null ? panel.plan() : app.location.resolveProblem().then((_) => panel.plan()))];
    }
    return panel.isTransit ? _transit(context, app) : _routes(context);
  }

  // ---- 開車、機車、單車、步行 ----
  List<Widget> _routes(BuildContext context) {
    final l = panel.routes, v = l?.value, t = Theme.of(context);
    if (l == null || l.isLoading) return const [LoadingView('正在規劃路線…')];
    if (l.error != null) return [MessageView.error(l.error!, onRetry: panel.plan)];
    if (v!.routes.isEmpty) return const [MessageView(icon: Icons.wrong_location_outlined, text: '找不到可以走的路線', detail: '起點或終點附近可能沒有這種交通方式能走的路')];
    final r = panel.route!;
    return [
      for (final (i, x) in v.routes.indexed) _RouteCard(x, mode: panel.mode, selected: i == panel.selected, onTap: () => panel.select(i)),
      if (v.notes.isNotEmpty) Padding(padding: const EdgeInsets.fromLTRB(20, 4, 20, 4), child: Text(v.notes.last, style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant))),
      ExpansionTile(shape: const Border(), title: Text('逐步指示（${r.steps.length}）'), children: [for (final s in r.steps) StepTile(s)]),
    ];
  }

  // ---- 大眾運輸 ----
  List<Widget> _transit(BuildContext context, AppModel app) {
    final l = panel.transit, v = l?.value, t = Theme.of(context);
    if (l == null || l.isLoading) return const [LoadingView('正在查詢班次…')];
    if (l.error?.code == 'TRANSIT_LOADING') return const [LoadingView('伺服器正在載入大眾運輸資料，約需 1～2 分鐘，完成後會自動顯示')];
    if (l.error != null) return [MessageView.error(l.error!, onRetry: panel.plan)];
    return [
      if (v!.itineraries.isEmpty) MessageView(icon: Icons.directions_transit, text: '找不到大眾運輸方案', detail: v.notes.isEmpty ? '這個時間之後可能沒有班次，或附近沒有車站' : v.notes.join('\n')),
      if (v.walkOnlyM != null && v.walkOnlyS != null) ListTile(leading: const Icon(Icons.directions_walk), title: Text('全程步行約 ${fmtDuration(v.walkOnlyS!)}'), subtitle: Text(fmtDist(v.walkOnlyM!)), onTap: () => panel.setMode('walk')),
      if (v.bikeOnly case final b?)
        ListTile(
          leading: const Icon(Icons.pedal_bike), title: Text('全程 YouBike 約 ${fmtDuration(b.durationS)}'),
          subtitle: Text(['${b.from.name} → ${b.to.name}', '騎 ${fmtDist(b.distanceM)}、走 ${fmtDist(b.walkM)}', ?bikeLiveText(b.live)].join('\n')),
        ),
      if (v.itineraries.isNotEmpty) for (final n in v.notes) Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text(n, style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant))),
      for (final (i, x) in v.itineraries.indexed)
        _ItineraryCard(x, onTap: () {
          panel.selected = i;
          app.push(ItineraryPanel(app, itinerary: x, fromName: panel.from?.name ?? '目前位置', to: panel.to!));
        }),
      Padding(padding: const EdgeInsets.fromLTRB(20, 8, 20, 0), child: Text(tdxCredit, style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant))),
    ];
  }
}

Future<void> startNavigation(BuildContext context, AppModel app, NavRoute r, Place to, String mode) async {
  if (!await app.location.ensure()) {
    if (context.mounted) showMessage(context, app.location.problem!.message, action: app.location.problem!.action, onAction: app.location.resolveProblem);
    return;
  }
  if (!await app.location.isPrecise()) {
    if (context.mounted) showMessage(context, '導航需要「精確位置」，請到系統設定開啟', action: '前往設定', onAction: () => app.location.openSettings());
    return;
  }
  app.push(NavPanel(app, route: r, to: to, mode: mode));
}

/// 起點、終點（各一行）與交通方式。
class _Ends extends StatelessWidget {
  const _Ends(this.panel);
  final PlanPanel panel;

  Future<void> _pick(BuildContext context, {required bool isFrom}) async {
    final app = AppScope.read(context);
    final r = await pickPlace(context, title: isFrom ? '選擇起點' : '選擇目的地', allowHere: isFrom);
    if (r == null || panel.disposed) return;
    if (isFrom) {
      r.isMyLocation ? panel.setEnds(fromHere: true) : panel.setEnds(from: r);
    } else {
      panel.setEnds(to: r);
    }
    app.settings.addRecent(r);
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context), s = Theme.of(context).colorScheme;
    Widget row(String label, String text, IconData icon, Color color, bool isFrom) => InkWell(
          borderRadius: BorderRadius.circular(10), onTap: () => _pick(context, isFrom: isFrom),
          child: Semantics(
            button: true, label: label,
            child: Container(
              height: 48, padding: const EdgeInsets.symmetric(horizontal: 10),
              child: Row(children: [Icon(icon, size: 18, color: color), const SizedBox(width: 10), Expanded(child: Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16)))]),
            ),
          ),
        );
    return Material(
      color: s.surface, elevation: 4,
      child: SafeArea(
        bottom: false,
        child: SizedBox(
          height: PlanView.cardHeight,
          child: Column(children: [
            Row(children: [
              IconButton(tooltip: '返回', onPressed: app.pop, icon: const Icon(Icons.arrow_back)),
              Expanded(
                child: Column(children: [
                  row('起點', panel.from?.name ?? '目前位置', panel.fromHere ? Icons.my_location : Icons.trip_origin, const Color(0xff16803c), true),
                  Divider(color: s.outlineVariant, indent: 38),
                  row('目的地', panel.to?.name ?? '選擇目的地', Icons.place, const Color(0xffd32f2f), false),
                ]),
              ),
              IconButton(
                tooltip: '對調起點與目的地',
                onPressed: panel.to == null ? null : () {
                  if (!panel.swap()) showMessage(context, '還沒有取得目前位置，無法對調');
                },
                icon: const Icon(Icons.swap_vert),
              ),
            ]),
            const Spacer(),
            SizedBox(
              height: 60,
              child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 12), children: [
                for (final (k, label, icon) in travelModes)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      avatar: Icon(icon, size: 18, color: panel.mode == k ? s.onPrimaryContainer : s.onSurfaceVariant), label: Text(label), selected: panel.mode == k, showCheckmark: false, selectedColor: s.primaryContainer,
                      materialTapTargetSize: MaterialTapTargetSize.padded, onSelected: (_) => panel.setMode(k),
                    ),
                  ),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}

class _RouteCard extends StatelessWidget {
  const _RouteCard(this.r, {required this.mode, required this.selected, required this.onTap});
  final String mode;
  final NavRoute r;
  final bool selected;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), s = t.colorScheme, c = AppColors.of(context), arrive = DateTime.now().toUtc().add(Duration(seconds: r.durationS.round()));
    double levelM(int lv) => r.flowRuns.where((f) => f.level == lv).fold(0.0, (a, f) => a + _len(f));
    final slow = levelM(2), jam = levelM(3), closed = levelM(4);
    return Semantics(
      selected: selected, button: true,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 2, 16, 8),
        child: Material(
          color: selected ? s.primaryContainer.withValues(alpha: 0.55) : s.surface,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: selected ? s.primary : s.outlineVariant, width: selected ? 2 : 1)),
          child: InkWell(
            borderRadius: BorderRadius.circular(14), onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Text(fmtDuration(r.durationS), style: t.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
                  const SizedBox(width: 10),
                  Expanded(child: Text('${fmtDist(r.distanceM)}・${fmtClock(arrive)} 抵達', maxLines: 1, overflow: TextOverflow.ellipsis)),
                  Tag(r.alsoShortest ? '最快、最短' : r.label, color: selected ? s.primary : null),
                ]),
                const SizedBox(height: 6),
                Text([
                  if (r.roads.isNotEmpty) '經 ${r.roads.take(3).join('、')}',
                  if (r.signals > 0) '${r.signals} 個紅綠燈',
                  if (r.motorwayM > 500) '國道 ${fmtDist(r.motorwayM)}',
                ].join('・'), maxLines: 2, overflow: TextOverflow.ellipsis, style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant)),
                const SizedBox(height: 8),
                Wrap(spacing: 6, runSpacing: 4, children: [
                  if (r.flowKnownM > 0) Tag('含即時路況', color: c.live, icon: Icons.sensors) else Tag(switch (mode) { 'car' || 'moto' || 'heavy' => '依速限推估，未含路況', 'bike' => '依騎乘速度推估', _ => '依步行速度推估' }, color: c.estimate),
                  if (closed > 0) Tag('封閉路段 ${fmtDist(closed)}', color: c.jam, icon: Icons.block),
                  if (jam > 100) Tag('壅塞 ${fmtDist(jam)}', color: c.jam, icon: Icons.traffic),
                  if (slow > 300) Tag('車多 ${fmtDist(slow)}', color: c.slow),
                  if (r.events.isNotEmpty) Tag('${r.events.length} 件道路事件', color: c.slow, icon: Icons.warning_amber),
                ]),
              ]),
            ),
          ),
        ),
      ),
    );
  }

  double _len(FlowRun f) {
    var m = 0.0;
    for (var i = f.from; i < f.to && i + 1 < r.coords.length; i++) {
      m += distanceOf(r, i);
    }
    return m;
  }
}

class _TransitOptions extends StatelessWidget {
  const _TransitOptions(this.panel);
  final PlanPanel panel;

  Future<void> _time(BuildContext context) async {
    final now = taipei(DateTime.now()), cur = panel.departAt ?? now;
    final d = await showDatePicker(context: context, initialDate: DateTime(cur.year, cur.month, cur.day), firstDate: DateTime(now.year, now.month, now.day), lastDate: DateTime(now.year, now.month, now.day + 14), helpText: '出發日期');
    if (d == null || !context.mounted) return;
    final t = await showTimePicker(context: context, initialTime: TimeOfDay(hour: cur.hour, minute: cur.minute), helpText: '出發時間');
    if (t == null || panel.disposed) return;
    panel.setDepart(DateTime(d.year, d.month, d.day, t.hour, t.minute));
  }

  @override
  Widget build(BuildContext context) {
    final d = panel.departAt, s = Theme.of(context).colorScheme;
    String two(int v) => v.toString().padLeft(2, '0');
    return SizedBox(
      height: 56,
      child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 16), children: [
        InputChip(
          avatar: const Icon(Icons.schedule, size: 18), label: Text(d == null ? '現在出發' : '${d.month}/${d.day} ${two(d.hour)}:${two(d.minute)} 出發'), onPressed: () => _time(context),
          onDeleted: d == null ? null : () => panel.setDepart(null), deleteButtonTooltipMessage: '改回現在出發', materialTapTargetSize: MaterialTapTargetSize.padded,
        ),
        for (final e in transitModes.entries)
          Padding(padding: const EdgeInsets.only(left: 8), child: FilterChip(label: Text(e.value), selected: panel.modes.contains(e.key), selectedColor: s.primaryContainer, materialTapTargetSize: MaterialTapTargetSize.padded, onSelected: (_) => panel.toggleTransitMode(e.key))),
      ]),
    );
  }
}

class _ItineraryCard extends StatelessWidget {
  const _ItineraryCard(this.it, {required this.onTap});
  final Itinerary it;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), s = t.colorScheme, c = AppColors.of(context), rides = [for (final l in it.legs) if (l.isRide) l];
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 2, 16, 8),
      child: Material(
        color: s.surface, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: s.outlineVariant)),
        child: InkWell(
          borderRadius: BorderRadius.circular(14), onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(child: Text('${fmtClock(it.departAt)} → ${fmtClock(it.arriveAt)}', style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
                Text(fmtDuration(it.durationS), style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
              ]),
              const SizedBox(height: 8),
              Wrap(spacing: 4, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                for (final (i, l) in rides.indexed) ...[if (i > 0) Icon(Icons.chevron_right, size: 18, color: s.onSurfaceVariant), LineBadge(l)],
              ]),
              const SizedBox(height: 8),
              Text([
                it.transfers == 0 ? '不用轉乘' : '轉乘 ${it.transfers} 次', '步行 ${fmtDist(it.walkM)}', if (it.bikeM > 0) '騎車 ${fmtDist(it.bikeM)}', if (it.waitS >= 60) '候車 ${fmtDuration(it.waitS)}',
                if (it.fareTotal != null) it.fareComplete ? '${it.fareTotal} 元' : '票價不完整',
              ].join('・'), style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant)),
              if (it.tags.isNotEmpty || it.estimated)
                Padding(padding: const EdgeInsets.only(top: 8), child: Wrap(spacing: 6, runSpacing: 4, children: [for (final k in _tags.keys) if (it.tags.contains(k)) Tag(_tags[k]!, color: s.primary), if (it.estimated) Tag('含推估時間', color: c.estimate)])),
            ]),
          ),
        ),
      ),
    );
  }
}

/// 路線名稱標籤（公車 302、自強 123 次…）。
class LineBadge extends StatelessWidget {
  const LineBadge(this.l, {super.key});
  final Leg l;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4), decoration: BoxDecoration(color: legColor(l.type), borderRadius: BorderRadius.circular(8)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(legIcon(l.type), size: 16, color: Colors.white),
          const SizedBox(width: 5),
          ConstrainedBox(constraints: const BoxConstraints(maxWidth: 150), child: Text(shortLine(l), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600))),
        ]),
      );
}

/// 去掉車種後面的括號說明，例如「自強(3000)(EMU3000 型電車)」→「自強(3000)」。
String shortLine(Leg l) {
  final n = (l.routeName ?? '').replaceAll(RegExp(r'\([^()]*型[^()]*\)$'), '');
  return l.trainNo == null ? n : '$n ${l.trainNo} 次';
}

class ItineraryView extends StatelessWidget {
  const ItineraryView(this.panel, {super.key});
  final ItineraryPanel panel;
  @override
  Widget build(BuildContext context) {
    final it = panel.itinerary, t = Theme.of(context), s = t.colorScheme;
    return PanelSheet(
      panel: panel, initial: 0.55,
      header: PanelTitle(
        title: '${fmtClock(it.departAt)} → ${fmtClock(it.arriveAt)}', back: true,
        subtitle: Text([fmtDuration(it.durationS), it.transfers == 0 ? '不用轉乘' : '轉乘 ${it.transfers} 次', if (it.fareTotal != null && it.fareComplete) '${it.fareTotal} 元'].join('・')),
      ),
      children: [
        for (final (i, l) in it.legs.indexed) _LegTile(l, panel: panel, first: i == 0, last: i == it.legs.length - 1),
        for (final n in it.notes) Padding(padding: const EdgeInsets.fromLTRB(20, 8, 20, 0), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Icon(Icons.info_outline, size: 18, color: AppColors.of(context).estimate), const SizedBox(width: 8), Expanded(child: Text(n, style: t.textTheme.bodyMedium))])),
        Padding(padding: const EdgeInsets.fromLTRB(20, 12, 20, 0), child: Text(tdxCredit, style: t.textTheme.bodySmall?.copyWith(color: s.onSurfaceVariant))),
      ],
    );
  }
}

class _LegTile extends StatelessWidget {
  const _LegTile(this.l, {required this.panel, required this.first, required this.last});
  final Leg l;
  final ItineraryPanel panel;
  final bool first, last;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.read(context), t = Theme.of(context), s = t.colorScheme, c = AppColors.of(context), color = legColor(l.type), muted = t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant);
    final from = first ? panel.fromName : l.from.name, to = last ? panel.to.name : l.to.name;
    final body = switch (l.type) {
      'WAIT' => [Text('在 ${l.from.name} 候車 ${fmtDuration(l.durationS)}', style: muted)],
      'WALK' || 'TRANSFER' => [
          Text('${l.type == 'TRANSFER' ? '轉乘步行' : '步行'} ${fmtDuration(l.durationS)}${l.distanceM > 0 ? '（${fmtDist(l.distanceM)}）' : ''}', style: t.textTheme.titleSmall),
          Text('$from → $to', style: muted),
        ],
      'BIKE_RIDE' => [
          LineBadge(l),
          const SizedBox(height: 6),
          Text('${fmtClock(l.departAt)}  ${l.from.name} 借車', style: t.textTheme.titleSmall),
          Text('${fmtClock(l.arriveAt)}  ${l.to.name} 還車', style: t.textTheme.titleSmall),
          const SizedBox(height: 4),
          Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text('${fmtDist(l.distanceM)}・${fmtDuration(l.durationS)}（含借還車）', style: muted),
            Tag('推估', color: c.estimate),
          ]),
          if (bikeLiveText(l.bikeLive) case final x?) Text(x, style: muted),
        ],
      _ => [
          Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [LineBadge(l), if (l.headsign != null) Text('往 ${l.headsign}')]),
          const SizedBox(height: 6),
          Text('${fmtClock(l.departAt)}  ${l.from.name} 上車', style: t.textTheme.titleSmall),
          Text('${fmtClock(l.arriveAt)}  ${l.to.name} 下車', style: t.textTheme.titleSmall),
          const SizedBox(height: 4),
          Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text('${l.stops} 站・${fmtDuration(l.durationS)}${l.fare != null ? '・${l.fare} 元' : ''}', style: muted),
            if (l.estimated) Tag('推估', color: c.estimate) else const Tag('時刻表'),
            if (l.delayMin > 0) Tag('誤點 ${l.delayMin} 分', color: c.jam, icon: Icons.sensors),
          ]),
          if (l.headwayS != null && l.timingKind == 'frequency') Text('約 ${(l.headwayS!.$1 / 60).round()}～${(l.headwayS!.$2 / 60).round()} 分一班', style: muted),
          if (l.straightLine) Text('地圖上以站與站之間的直線表示', style: muted),
          if (l.stopList.length > 2)
            Theme(
              data: t.copyWith(dividerColor: Colors.transparent),
              child: ExpansionTile(tilePadding: EdgeInsets.zero, dense: true, title: Text('經過 ${l.stopList.length - 2} 站', style: muted), childrenPadding: EdgeInsets.zero, expandedCrossAxisAlignment: CrossAxisAlignment.start, children: [
                for (final x in l.stopList.sublist(1, l.stopList.length - 1)) Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Text('・${x.name}')),
              ]),
            ),
          if (l.isBus && l.from.uid != null && l.from.at != null)
            TextButton.icon(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: () => app.push(StopPanel(app, uid: l.from.uid!, name: l.from.name, at: l.from.at!)), icon: const Icon(Icons.sensors, size: 18), label: const Text('看上車站的即時到站')),
        ],
    };
    return InkWell(
      onTap: () => panel.focusLeg(l),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: IntrinsicHeight(
          child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            SizedBox(
              width: 28,
              child: Column(children: [
                const SizedBox(height: 8),
                Icon(legIcon(l.type), size: 22, color: l.isRide ? color : s.onSurfaceVariant),
                const SizedBox(height: 4),
                if (!last) Expanded(child: Container(width: l.isRide ? 5 : 2, decoration: BoxDecoration(color: l.isRide ? color : s.outlineVariant, borderRadius: BorderRadius.circular(3)))),
              ]),
            ),
            const SizedBox(width: 14),
            Expanded(child: Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: body))),
          ]),
        ),
      ),
    );
  }
}
