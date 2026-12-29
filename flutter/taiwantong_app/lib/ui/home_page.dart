// 唯一的主畫面：地圖一直都在，上面疊搜尋列、按鈕與目前的面板
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/geo.dart';
import '../data/models.dart';
import '../map/map_handle.dart';
import '../map/map_icons.dart';
import '../map/map_palettes.g.dart';
import '../map/map_style.dart';
import '../map/map_view.dart';
import '../state/app_model.dart';
import '../state/panels.dart';
import '../theme/app_theme.dart';
import 'panels/bus_panels.dart';
import 'panels/nav_panel.dart';
import 'panels/place_panel.dart';
import 'panels/plan_panel.dart';
import 'search_page.dart';
import 'settings_page.dart';
import 'widgets/common.dart';
import 'widgets/glass.dart';
import 'widgets/tw_icon.dart';

const _categories = [('fuel', '加油站', 'fuel'), ('parking', '停車場', 'parking'), ('convenience', '便利商店', 'store'), ('restaurant', '餐廳', 'food'), ('cafe', '咖啡', 'cafe'), ('charging', '充電站', 'charge'), ('atm', 'ATM', 'bank'), ('toilets', '廁所', 'toilet'), ('pharmacy', '藥局', 'pill'), ('hospital', '醫院', 'health'), ('hotel', '住宿', 'bed')];

class HomePage extends StatefulWidget {
  const HomePage({super.key});
  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> with WidgetsBindingObserver {
  bool _started = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    final app = AppScope.read(context);
    // 等第一個畫面建好再開始：建立期間不能通知重畫
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(app.checkServer());
      unawaited(app.locate());
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final app = AppScope.read(context);
    if (app.panel is NavPanel) return; // 導航中由前景服務繼續定位
    if (state == AppLifecycleState.paused) unawaited(app.location.stop());
    if (state == AppLifecycleState.resumed) unawaited(app.locate(ask: false, move: false));
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  void _open(AppModel app, PanelModel p) => app.panel is PlacePanel || app.panel is StopPanel ? app.replace(p) : app.push(p);

  void _onTap(AppModel app, MapHit? hit, LatLon at) {
    final top = app.panel;
    if (top is NavPanel) return;
    switch (hit?.kind) {
      case 'pin' when top is ResultsPanel && hit!.props['i'] is num:
        final p = top.results.value?.elementAtOrNull((hit.props['i'] as num).toInt());
        if (p != null) app.push(PlacePanel(app, p));
      case 'stop':
        _open(app, StopPanel(app, uid: '${hit!.props['uid']}', name: '${hit.props['name']}', at: hit.at));
      case 'place' when top == null || top is PlacePanel || top is StopPanel:
        _open(app, PlacePanel(app, Place(name: '${hit!.props['name']}', at: hit.at, kind: hit.props['kind'] == 'station' ? '車站' : '地標', icon: hit.props['kind'] == 'station' ? 'transit' : 'pin')));
      case null when top is PlacePanel || top is StopPanel:
        app.pop(); // 點空白處收起
      case _:
        break;
    }
  }

  void _onLongPress(AppModel app, LatLon at) {
    if (app.panel is NavPanel || app.panel is PlanPanel || app.panel is ItineraryPanel) return;
    HapticFeedback.selectionClick();
    _open(app, PlacePanel(app, Place(name: '地圖上的位置', at: at)));
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context), top = app.panel, style = resolveMapStyle(app.settings.mapStyle, dark: Theme.of(context).brightness == Brightness.dark), dark = mapPalettes[style]!.dark, pad = MediaQuery.paddingOf(context);
    return PopScope(
      canPop: top == null,
      onPopInvokedWithResult: (did, _) async {
        if (did) return;
        if (top is NavPanel) {
          if (!await confirmEndNavigation(context) || app.panel != top) return;
        }
        app.pop();
      },
      child: AnnotatedRegion<SystemUiOverlayStyle>(
        value: (dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(statusBarColor: Colors.transparent, systemNavigationBarColor: Colors.transparent),
        child: Scaffold(
          resizeToAvoidBottomInset: false,
          body: Stack(children: [
            Positioned.fill(
              child: MapView(
                key: ValueKey(app.api.base), handle: app.map, tiles: app.api.tileTemplate, mapStyle: style, markerShape: MarkerShape.values.asNameMap()[app.settings.markerShape] ?? MarkerShape.pin, revision: app.mapRevision, initial: app.location.position,
                onTap: (h, at) => _onTap(app, h, at), onLongPress: (at) => _onLongPress(app, at), onIdle: app.onMapIdle,
                onGesture: () {
                  final p = app.panel;
                  if (p is NavPanel) p.onGesture();
                },
              ),
            ),
            if (top is! NavPanel) Positioned(left: 8, bottom: _attributionBottom(context, top, pad), child: const Attribution()),
            if (top == null) BackdropGroup(child: const _HomeOverlay()),
            if (top != null) Positioned.fill(child: ListenableBuilder(key: ObjectKey(top), listenable: top, builder: (_, _) => BackdropGroup(child: GlassTheme(child: _view(top))))),
          ]),
        ),
      ),
    );
  }

  static double _attributionBottom(BuildContext c, PanelModel? top, EdgeInsets pad) {
    final h = MediaQuery.sizeOf(c).height;
    return switch (top) { null => pad.bottom + 6, PlacePanel() => h * 0.4 + 4, PlanPanel() => h * 0.44 + 4, StopPanel() => h * 0.5 + 4, ItineraryPanel() => h * 0.55 + 4, _ => h * 0.42 + 4 };
  }

  static Widget _view(PanelModel p) => switch (p) {
        PlacePanel() => PlaceView(p), ResultsPanel() => ResultsView(p), StopPanel() => StopView(p), BusRoutePanel() => BusRouteView(p), PlanPanel() => PlanView(p), ItineraryPanel() => ItineraryView(p), NavPanel() => NavView(p), _ => const SizedBox.shrink(),
      };
}

class _HomeOverlay extends StatelessWidget {
  const _HomeOverlay();

  Future<void> _search(BuildContext context, AppModel app) async {
    final p = await pickPlace(context);
    if (p != null) app.push(PlacePanel(app, p));
  }

  void _go(BuildContext context, AppModel app, Place? p, String name, void Function(Place) save) async {
    if (p != null) return app.push(PlanPanel(app, to: p));
    final v = await pickPlace(context, title: '設定「$name」的位置');
    if (v == null) return;
    save(v);
    if (context.mounted) showMessage(context, '已設為「$name」');
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context), t = Theme.of(context), s = t.colorScheme, c = AppColors.of(context), pad = MediaQuery.paddingOf(context), problem = app.location.problem;
    Widget chip(String label, String icon, VoidCallback f) => Padding(
          padding: const EdgeInsets.only(right: 8),
          child: Center(
            child: Glass(
              radius: 20,
              child: InkWell(
                onTap: f,
                child: Semantics(
                  button: true,
                  child: Padding(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9), child: Row(mainAxisSize: MainAxisSize.min, children: [TwIcon(icon, size: 18, color: s.primary), const SizedBox(width: 7), Text(label, style: t.textTheme.labelLarge?.copyWith(color: c.onGlass))])),
                ),
              ),
            ),
          ),
        );
    return Stack(children: [
      Positioned(
        top: pad.top + 8, left: 0, right: 0,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Glass(
              child: InkWell(
                onTap: () => _search(context, app),
                child: SizedBox(
                  height: 54,
                  child: Row(children: [
                    const SizedBox(width: 18),
                    TwIcon('search', color: c.onGlass2),
                    const SizedBox(width: 12),
                    Expanded(child: Text('要去哪裡？', style: TextStyle(fontSize: 17, color: c.onGlass2))),
                    IconButton(tooltip: '設定', onPressed: () => Navigator.of(context).push(GlassPage.route<void>(context, const SettingsPage())), icon: const TwIcon('gear')),
                    const SizedBox(width: 4),
                  ]),
                ),
              ),
            ),
          ),
          SizedBox(
            height: 56,
            child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 12), children: [
              chip('回家', 'home', () => _go(context, app, app.settings.home, '家', app.settings.setHome)),
              chip('公司', 'work', () => _go(context, app, app.settings.work, '公司', app.settings.setWork)),
              for (final (code, label, icon) in _categories)
                chip(label, icon, () {
                  final c = app.searchCenter;
                  c == null || app.map.zoom < 9 ? showMessage(context, '請先放大地圖到想找的地方') : app.push(ResultsPanel(app, code: code, label: label, near: c));
                }),
            ]),
          ),
          if (app.server == ServerState.offline || app.server == ServerState.outdated) _Alert(icon: 'offline', text: app.serverMessage, action: '重試', onTap: app.checkServer),
          if (problem != null) _Alert(icon: 'nolocate', text: problem.message, action: problem.action, onTap: app.location.resolveProblem),
        ]),
      ),
      Positioned(
        right: 12, bottom: pad.bottom + 20,
        child: Column(children: [
          ValueListenableBuilder<double>(
            valueListenable: app.map.bearing,
            builder: (_, b, _) => angDiff(b, 0) < 1
                ? const SizedBox.shrink()
                : Padding(padding: const EdgeInsets.only(bottom: 10), child: MapButton(icon: 'north', label: '北方朝上', onPressed: app.map.resetNorth, child: Transform.rotate(angle: -b * 3.14159 / 180, child: TwIcon('north', color: s.error)))),
          ),
          MapButton(icon: 'locate', label: '目前位置', active: app.location.fix != null, onPressed: app.locate),
          const SizedBox(height: 12),
          Glass(
            radius: 22, color: s.primary.withValues(alpha: 0.84), solid: s.primary,
            child: IconButton(
              tooltip: '規劃路線', constraints: const BoxConstraints.tightFor(width: 58, height: 58), icon: TwIcon('route', color: s.onPrimary),
              onPressed: () async {
                final p = await pickPlace(context, title: '要去哪裡？');
                if (p != null) app.push(PlanPanel(app, to: p));
              },
            ),
          ),
        ]),
      ),
    ]);
  }
}

class _Alert extends StatelessWidget {
  const _Alert({required this.icon, required this.text, required this.action, required this.onTap});
  final String icon;
  final String text, action;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 4, 12, 4),
      child: Glass(
        radius: 22, color: s.errorContainer.withValues(alpha: 0.86), solid: s.errorContainer,
        child: Padding(
          padding: const EdgeInsets.only(left: 14, right: 4),
          child: Row(children: [
            TwIcon(icon, size: 20, color: s.onErrorContainer),
            const SizedBox(width: 10),
            Expanded(child: Padding(padding: const EdgeInsets.symmetric(vertical: 10), child: Text(text, style: TextStyle(color: s.onErrorContainer)))),
            TextButton(onPressed: onTap, style: TextButton.styleFrom(foregroundColor: s.onErrorContainer), child: Text(action)),
          ]),
        ),
      ),
    );
  }
}
