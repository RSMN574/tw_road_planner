// 唯一的主畫面：地圖一直都在，上面疊搜尋列、按鈕與目前的面板
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/geo.dart';
import '../data/models.dart';
import '../map/map_handle.dart';
import '../map/map_view.dart';
import '../state/app_model.dart';
import '../state/panels.dart';
import 'panels/bus_panels.dart';
import 'panels/nav_panel.dart';
import 'panels/place_panel.dart';
import 'panels/plan_panel.dart';
import 'search_page.dart';
import 'settings_page.dart';
import 'widgets/common.dart';

const _categories = [('fuel', '加油站', Icons.local_gas_station), ('parking', '停車場', Icons.local_parking), ('convenience', '便利商店', Icons.storefront), ('restaurant', '餐廳', Icons.restaurant), ('cafe', '咖啡', Icons.local_cafe), ('charging', '充電站', Icons.ev_station), ('atm', 'ATM', Icons.atm), ('toilets', '廁所', Icons.wc), ('pharmacy', '藥局', Icons.medication), ('hospital', '醫院', Icons.local_hospital), ('hotel', '住宿', Icons.hotel)];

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
    final app = AppScope.of(context), top = app.panel, dark = Theme.of(context).brightness == Brightness.dark, pad = MediaQuery.paddingOf(context);
    return PopScope(
      canPop: top == null,
      onPopInvokedWithResult: (did, _) async {
        if (did) return;
        if (top is NavPanel) {
          final yes = await showDialog<bool>(context: context, builder: (c) => AlertDialog(title: const Text('結束導航？'), actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('繼續導航')), FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('結束'))]));
          if (yes != true || app.panel != top) return;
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
                key: ValueKey(app.api.base), handle: app.map, tiles: app.api.tileTemplate, dark: dark, initial: app.location.position,
                onTap: (h, at) => _onTap(app, h, at), onLongPress: (at) => _onLongPress(app, at), onIdle: app.onMapIdle,
                onGesture: () {
                  final p = app.panel;
                  if (p is NavPanel) p.onGesture();
                },
              ),
            ),
            if (top is! NavPanel) Positioned(left: 8, bottom: _attributionBottom(context, top, pad), child: const _Attribution()),
            if (top == null) const _HomeOverlay(),
            if (top != null) Positioned.fill(child: ListenableBuilder(key: ObjectKey(top), listenable: top, builder: (_, _) => _view(top))),
            if (top is NavPanel) Positioned(left: 8, bottom: pad.bottom + 100, child: const _Attribution()),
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

class _Attribution extends StatelessWidget {
  const _Attribution();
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
    final app = AppScope.of(context), s = Theme.of(context).colorScheme, pad = MediaQuery.paddingOf(context), problem = app.location.problem;
    Widget chip(String label, IconData icon, VoidCallback f) => Padding(
          padding: const EdgeInsets.only(right: 8),
          child: ActionChip(avatar: Icon(icon, size: 18, color: s.primary), label: Text(label), elevation: 2, materialTapTargetSize: MaterialTapTargetSize.padded, onPressed: f),
        );
    return Stack(children: [
      Positioned(
        top: pad.top + 8, left: 0, right: 0,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Material(
              color: s.surface, elevation: 4, borderRadius: BorderRadius.circular(28),
              child: InkWell(
                borderRadius: BorderRadius.circular(28), onTap: () => _search(context, app),
                child: SizedBox(
                  height: 54,
                  child: Row(children: [
                    const SizedBox(width: 18),
                    Icon(Icons.search, color: s.onSurfaceVariant),
                    const SizedBox(width: 12),
                    Expanded(child: Text('要去哪裡？', style: TextStyle(fontSize: 17, color: s.onSurfaceVariant))),
                    IconButton(tooltip: '設定', onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => AppScope(model: app, child: const SettingsPage()))), icon: const Icon(Icons.settings_outlined)),
                    const SizedBox(width: 4),
                  ]),
                ),
              ),
            ),
          ),
          SizedBox(
            height: 56,
            child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 12), children: [
              chip('回家', Icons.home, () => _go(context, app, app.settings.home, '家', app.settings.setHome)),
              chip('公司', Icons.work, () => _go(context, app, app.settings.work, '公司', app.settings.setWork)),
              for (final (code, label, icon) in _categories)
                chip(label, icon, () {
                  final c = app.searchCenter;
                  c == null || app.map.zoom < 9 ? showMessage(context, '請先放大地圖到想找的地方') : app.push(ResultsPanel(app, code: code, label: label, near: c));
                }),
            ]),
          ),
          if (app.server == ServerState.offline || app.server == ServerState.outdated) _Alert(icon: Icons.cloud_off, text: app.serverMessage, action: '重試', onTap: app.checkServer),
          if (problem != null) _Alert(icon: Icons.location_off, text: problem.message, action: problem.action, onTap: app.location.resolveProblem),
        ]),
      ),
      Positioned(
        right: 12, bottom: pad.bottom + 20,
        child: Column(children: [
          ValueListenableBuilder<double>(
            valueListenable: app.map.bearing,
            builder: (_, b, _) => angDiff(b, 0) < 1
                ? const SizedBox.shrink()
                : Padding(padding: const EdgeInsets.only(bottom: 10), child: MapButton(icon: Icons.explore, label: '北方朝上', onPressed: app.map.resetNorth, child: Transform.rotate(angle: -b * 3.14159 / 180, child: Icon(Icons.navigation, color: s.error)))),
          ),
          MapButton(icon: Icons.my_location, label: '目前位置', active: app.location.fix != null, onPressed: app.locate),
          const SizedBox(height: 12),
          FloatingActionButton(tooltip: '規劃路線', backgroundColor: s.primary, foregroundColor: s.onPrimary, onPressed: () async {
            final p = await pickPlace(context, title: '要去哪裡？');
            if (p != null) app.push(PlanPanel(app, to: p));
          }, child: const Icon(Icons.directions)),
        ]),
      ),
    ]);
  }
}

class _Alert extends StatelessWidget {
  const _Alert({required this.icon, required this.text, required this.action, required this.onTap});
  final IconData icon;
  final String text, action;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 4, 12, 4),
      child: Material(
        color: s.errorContainer, elevation: 2, borderRadius: BorderRadius.circular(14),
        child: Padding(
          padding: const EdgeInsets.only(left: 14, right: 4),
          child: Row(children: [
            Icon(icon, size: 20, color: s.onErrorContainer),
            const SizedBox(width: 10),
            Expanded(child: Padding(padding: const EdgeInsets.symmetric(vertical: 10), child: Text(text, style: TextStyle(color: s.onErrorContainer)))),
            TextButton(onPressed: onTap, style: TextButton.styleFrom(foregroundColor: s.onErrorContainer), child: Text(action)),
          ]),
        ),
      ),
    );
  }
}
