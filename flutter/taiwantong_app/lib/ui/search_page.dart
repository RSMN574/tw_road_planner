// 搜尋：地點、道路、座標；還沒輸入時顯示家、公司、收藏與最近
import 'dart:async';

import 'package:flutter/material.dart';

import '../core/geo.dart';
import '../data/models.dart';
import '../state/app_model.dart';
import 'panels/place_panel.dart';
import 'widgets/common.dart';

/// 開啟搜尋頁並回傳選到的地點。allowHere：可以選「目前位置」（選起點用）。
Future<Place?> pickPlace(BuildContext context, {String title = '搜尋地點、地址或道路', bool allowHere = false}) {
  final app = AppScope.read(context);
  return Navigator.of(context).push<Place>(MaterialPageRoute(builder: (_) => AppScope(model: app, child: SearchPage(hint: title, allowHere: allowHere))));
}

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
      return [...both[0], ...both[1]];
    });
    if (mounted && seq == _seq) setState(() => _results = r);
  }

  void _pick(Place p) {
    AppScope.read(context).settings.addRecent(p);
    Navigator.pop(context, p);
  }

  Future<void> _set(bool home) async {
    final app = AppScope.read(context);
    final p = await pickPlace(context, title: home ? '設定「家」的位置' : '設定「公司」的位置');
    if (p != null) home ? app.settings.setHome(p) : app.settings.setWork(p);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          titleSpacing: 0,
          title: TextField(
            controller: _text, autofocus: true, textInputAction: TextInputAction.search, onChanged: _changed,
            onSubmitted: (s) {
              if (s.trim().isEmpty) return;
              _debounce?.cancel();
              unawaited(_search(s.trim()));
            },
            decoration: InputDecoration(hintText: widget.hint, border: InputBorder.none),
          ),
          actions: [
            ValueListenableBuilder(valueListenable: _text, builder: (_, v, _) => v.text.isEmpty ? const SizedBox(width: 8) : IconButton(tooltip: '清除', onPressed: () { _text.clear(); _changed(''); }, icon: const Icon(Icons.close))),
          ],
          bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider()),
        ),
        body: SafeArea(top: false, child: _results == null ? _start(context) : _list(context, _results!)),
      );

  Widget _list(BuildContext context, Load<List<Place>> r) => ListView(keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag, children: [
        if (r.isLoading) const LoadingView('搜尋中…'),
        if (r.error != null) MessageView.error(r.error!, onRetry: () => _search(_text.text.trim())),
        if (r.value?.isEmpty ?? false) const MessageView(icon: Icons.search_off, text: '沒有找到符合的地點', detail: '可以試試較短的關鍵字、路名，或直接輸入座標'),
        for (final p in r.value ?? const <Place>[]) PlaceTile(p, onTap: () => _pick(p)),
      ]);

  Widget _start(BuildContext context) {
    final app = AppScope.of(context), s = app.settings, t = Theme.of(context);
    Widget head(String x, {Widget? action}) => Padding(padding: const EdgeInsets.fromLTRB(20, 16, 8, 4), child: Row(children: [Expanded(child: Semantics(header: true, child: Text(x, style: t.textTheme.titleSmall?.copyWith(color: t.colorScheme.onSurfaceVariant)))), ?action]));
    Widget saved(String name, Place? p, IconData icon, bool home) => ListTile(
          leading: CircleAvatar(backgroundColor: t.colorScheme.primaryContainer, foregroundColor: t.colorScheme.onPrimaryContainer, child: Icon(icon, size: 20)), title: Text(name), subtitle: Text(p?.name ?? '點一下設定'),
          onTap: () => p == null ? _set(home) : _pick(p), trailing: p == null ? null : IconButton(tooltip: '修改$name', onPressed: () => _set(home), icon: const Icon(Icons.edit_outlined)),
        );
    return ListView(keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag, children: [
      if (widget.allowHere) ListTile(leading: const CircleAvatar(child: Icon(Icons.my_location, size: 20)), title: const Text('目前位置'), onTap: () => Navigator.pop(context, const Place(name: '目前位置', at: LatLon(0, 0), isMyLocation: true))),
      saved('家', s.home, Icons.home, true),
      saved('公司', s.work, Icons.work, false),
      if (s.favorites.isNotEmpty) head('收藏'),
      for (final p in s.favorites) PlaceTile(p, icon: Icons.star, onTap: () => _pick(p), trailing: IconButton(tooltip: '取消收藏', onPressed: () => s.toggleFavorite(p), icon: const Icon(Icons.close))),
      if (s.recents.isNotEmpty) head('最近', action: TextButton(onPressed: s.clearRecents, child: const Text('全部清除'))),
      for (final p in s.recents) PlaceTile(p, icon: Icons.history, onTap: () => _pick(p)),
    ]);
  }
}
