// 搜尋：地點、道路、座標；還沒輸入時顯示家、公司、收藏與最近
import 'dart:async';

import 'package:flutter/material.dart';

import '../core/geo.dart';
import '../data/models.dart';
import '../state/app_model.dart';
import 'panels/place_panel.dart';
import 'widgets/common.dart';
import 'widgets/glass.dart';
import 'widgets/tw_icon.dart';

/// 開啟搜尋頁並回傳選到的地點。allowHere：可以選「目前位置」（選起點用）。
Future<Place?> pickPlace(BuildContext context, {String title = '搜尋地點、地址或道路', bool allowHere = false}) => Navigator.of(context).push(GlassPage.route<Place>(context, SearchPage(hint: title, allowHere: allowHere)));

/// 「24.15, 120.67」這種輸入 → 座標；超出台灣範圍回 null。
LatLon? parseLatLon(String s) {
  final m = RegExp(r'^\s*(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)\s*$').firstMatch(s);
  if (m == null) return null;
  final a = double.parse(m[1]!), b = double.parse(m[2]!);
  final (lat, lon) = a > 90 ? (b, a) : (a, b); // 也接受「經度, 緯度」
  return lat >= 21 && lat <= 27 && lon >= 117 && lon <= 123.5 ? LatLon(lat, lon) : null;
}

class SearchPage extends StatefulWidget {
  const SearchPage({super.key, required this.hint, this.allowHere = false});
  final String hint;
  final bool allowHere;
  @override
  State<SearchPage> createState() => _SearchPageState();
}

class _SearchPageState extends State<SearchPage> {
  final _text = TextEditingController();
  Timer? _debounce;
  int _seq = 0;
  Load<List<Place>>? _results;

  @override
  void dispose() {
    _debounce?.cancel();
    _text.dispose();
    super.dispose();
  }

  void _changed(String s) {
    _debounce?.cancel();
    final q = s.trim();
    _seq++;
    if (q.isEmpty) return setState(() => _results = null);
    setState(() => _results = const Load.loading());
    _debounce = Timer(const Duration(milliseconds: 350), () => unawaited(_search(q)));
  }

  Future<void> _search(String q) async {
    final seq = ++_seq, app = AppScope.read(context), at = parseLatLon(q);
    if (at != null) return setState(() => _results = Load.done([Place(name: '地圖上的位置', at: at)]));
    setState(() => _results = const Load.loading());
    final near = app.location.position ?? app.searchCenter;
    final r = await attempt(() async {
      final both = await Future.wait([app.api.searchPlaces(q, near: near), app.api.searchRoads(q, near: near).catchError((Object _) => const <Place>[])]);
      // 打的是門牌或路口：放在店家前面
      return both[1].isNotEmpty && both[1].first.isPrecise ? [...both[1], ...both[0]] : [...both[0], ...both[1]];
    });
    if (mounted && seq == _seq) setState(() => _results = r);
  }

  void _pick(Place p) {
    AppScope.read(context).settings.addRecent(p);
    Navigator.pop(context, p);
  }

  /// 選這條路上的一個路口。
  Future<void> _crossings(Place road) async {
    FocusScope.of(context).unfocus();
    final p = await showGlassSheet<Place>(context, (_) => _Crossings(road));
    if (p != null && mounted) _pick(p);
  }

  Future<void> _set(bool home) async {
    final app = AppScope.read(context);
    final p = await pickPlace(context, title: home ? '設定「家」的位置' : '設定「公司」的位置');
    if (p != null) home ? app.settings.setHome(p) : app.settings.setWork(p);
  }

  @override
  Widget build(BuildContext context) => GlassPage(
        titleSpacing: 0,
        title: Builder(
          builder: (context) => Material(
            color: Theme.of(context).colorScheme.surfaceContainerHighest, shape: StadiumBorder(side: BorderSide(color: Theme.of(context).colorScheme.outlineVariant)), clipBehavior: Clip.antiAlias,
            child: Row(children: [Expanded(child: _field()), _clear()]),
          ),
        ),
        actions: const [SizedBox(width: 12)],
        body: SafeArea(top: false, child: Builder(builder: (context) => _results == null ? _start(context) : _list(context, _results!))),
      );

  Widget _field() => TextField(
            controller: _text, autofocus: true, textInputAction: TextInputAction.search, onChanged: _changed,
            onSubmitted: (s) {
              if (s.trim().isEmpty) return;
              _debounce?.cancel();
              unawaited(_search(s.trim()));
            },
            decoration: InputDecoration(hintText: widget.hint, border: InputBorder.none, contentPadding: const EdgeInsets.only(left: 18, top: 12, bottom: 12), isDense: true),
          );

  Widget _clear() => ValueListenableBuilder(valueListenable: _text, builder: (_, v, _) => v.text.isEmpty ? const SizedBox(width: 8) : IconButton(tooltip: '清除', onPressed: () { _text.clear(); _changed(''); }, icon: const TwIcon('close')));

  Widget _list(BuildContext context, Load<List<Place>> r) => ListView(keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag, children: [
        if (r.isLoading) const LoadingView('搜尋中…'),
        if (r.error != null) MessageView.error(r.error!, onRetry: () => _search(_text.text.trim())),
        if (r.value?.isEmpty ?? false) const MessageView(icon: 'search', text: '沒有找到符合的地點', detail: '可以試試較短的關鍵字、路名，或直接輸入座標'),
        if (r.value?.isNotEmpty ?? false) GlassGroup(children: [for (final p in r.value!) PlaceTile(p, onTap: () => _pick(p), trailing: p.hasCrossings ? TextButton(onPressed: () => _crossings(p), child: Text('路口', semanticsLabel: '選擇${p.name}的路口')) : null)]),
      ]);

  Widget _start(BuildContext context) {
    final app = AppScope.of(context), s = app.settings, t = Theme.of(context);
    Widget head(String x, {Widget? action}) => Padding(padding: const EdgeInsets.fromLTRB(20, 16, 8, 4), child: Row(children: [Expanded(child: Semantics(header: true, child: Text(x, style: t.textTheme.titleSmall?.copyWith(color: t.colorScheme.onSurfaceVariant)))), ?action]));
    Widget saved(String name, Place? p, String icon, bool home) => ListTile(
          leading: CircleAvatar(backgroundColor: t.colorScheme.primaryContainer, foregroundColor: t.colorScheme.onPrimaryContainer, child: TwIcon(icon, size: 20)), title: Text(name), subtitle: Text(p?.name ?? '點一下設定'),
          onTap: () => p == null ? _set(home) : _pick(p), trailing: p == null ? null : IconButton(tooltip: '修改$name', onPressed: () => _set(home), icon: const TwIcon('pencil')),
        );
    return ListView(keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag, children: [
      GlassGroup(children: [
        if (widget.allowHere) ListTile(leading: const CircleAvatar(child: TwIcon('locate', size: 20)), title: const Text('目前位置'), onTap: () => Navigator.pop(context, const Place(name: '目前位置', at: LatLon(0, 0), isMyLocation: true))),
        saved('家', s.home, 'home', true),
        saved('公司', s.work, 'work', false),
      ]),
      if (s.favorites.isNotEmpty) head('收藏'),
      if (s.favorites.isNotEmpty) GlassGroup(children: [for (final p in s.favorites) PlaceTile(p, icon: 'star', onTap: () => _pick(p), trailing: IconButton(tooltip: '取消收藏', onPressed: () => s.toggleFavorite(p), icon: const TwIcon('close')))]),
      if (s.recents.isNotEmpty) head('最近', action: TextButton(onPressed: s.clearRecents, child: const Text('全部清除'))),
      if (s.recents.isNotEmpty) GlassGroup(children: [for (final p in s.recents) PlaceTile(p, icon: 'clock', onTap: () => _pick(p))]),
    ]);
  }
}

class _Crossings extends StatefulWidget {
  const _Crossings(this.road);
  final Place road;
  @override
  State<_Crossings> createState() => _CrossingsState();
}

class _CrossingsState extends State<_Crossings> {
  Load<List<Place>> _r = const Load.loading();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (!mounted) return;
    final api = AppScope.read(context).api;
    setState(() => _r = const Load.loading());
    final r = await attempt(() => api.crossings(widget.road));
    if (mounted) setState(() => _r = r);
  }

  @override
  Widget build(BuildContext context) => ListView(shrinkWrap: true, padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 12), children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Semantics(header: true, child: Text('${widget.road.name}的路口（${widget.road.address}）', style: Theme.of(context).textTheme.titleMedium))),
          if (_r.isLoading) const LoadingView('載入路口…'),
          if (_r.error != null) MessageView.error(_r.error!, onRetry: _load),
          if (_r.value?.isEmpty ?? false) const MessageView(icon: 'crossing', text: '這條路沒有和其他有名稱的道路相交'),
          for (final p in _r.value ?? const <Place>[]) PlaceTile(p, onTap: () => Navigator.pop(context, p)),
        ]);
}
