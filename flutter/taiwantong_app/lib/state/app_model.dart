// App 的整體狀態：伺服器連線、地圖、面板堆疊（同一時間只顯示最上面那一個面板）
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../core/geo.dart';
import '../data/api.dart';
import '../data/models.dart';
import '../data/settings.dart';
import '../map/map_handle.dart';
import '../map/map_style.dart';
import '../services/location_service.dart';
import '../services/voice_service.dart';

/// 載入中、成功、失敗三種狀態。
class Load<T> {
  const Load.loading() : value = null, error = null;
  const Load.done(T this.value) : error = null;
  const Load.failed(ApiException this.error) : value = null;
  final T? value;
  final ApiException? error;
  bool get isLoading => value == null && error == null;
}

Future<Load<T>> attempt<T>(Future<T> Function() f) async {
  try {
    return Load.done(await f());
  } on ApiException catch (e) {
    return Load.failed(e);
  } on Exception catch (e) {
    debugPrint('資料處理失敗：$e');
    return const Load.failed(ApiException('資料處理失敗，請再試一次', code: 'CLIENT'));
  }
}

/// 一個底部面板的狀態。顯示時負責畫自己的地圖內容，離開時由 AppModel 清掉。
abstract class PanelModel extends ChangeNotifier {
  PanelModel(this.app);
  final AppModel app;
  bool disposed = false, visible = false;

  /// 面板變成最上層：畫地圖內容、開始更新。
  void show() {}

  /// 被蓋住或關閉：停止定時更新。
  void hide() {}

  /// 面板高度確定後，把地圖移到適合的範圍。
  void frame() {}

  /// 顯示這個面板時要不要畫公車站牌。
  bool get showsStops => false;

  void changed() {
    if (disposed) return;
    notifyListeners();
  }

  @override
  void dispose() {
    disposed = true;
    super.dispose();
  }
}

enum ServerState { checking, ok, offline, outdated }

class AppModel extends ChangeNotifier {
  /// client：測試用。
  AppModel(this.settings, {http.Client? client}) : _client = client, api = Api(settings.server, client: client) {
    settings.addListener(_onSettings);
    location.addListener(drawMe);
    voice.enabled = settings.voice;
  }

  final AppSettings settings;
  final http.Client? _client;
  final MapHandle map = MapHandle();
  final LocationService location = LocationService();
  final VoiceService voice = VoiceService();
  Api api;
  final List<PanelModel> _stack = [];
  PanelModel? get panel => _stack.lastOrNull;

  ServerState server = ServerState.checking;
  Map<String, dynamic>? health;
  String serverMessage = '';

  /// 連線恢復時加 1，讓地圖重新載入。
  int mapRevision = 0;
  bool _mapStale = false;
  bool _disposed = false;

  // ---- 伺服器 ----
  Future<void> checkServer() async {
    final a = api;
    server = ServerState.checking;
    notifyListeners();
    var s = ServerState.ok;
    try {
      health = await a.health();
      if (!await a.hasVectorTiles()) {
        s = ServerState.outdated;
        serverMessage = '伺服器需要更新：這個版本沒有 App 用的地圖資料';
      }
    } on Exception catch (e) {
      s = ServerState.offline;
      serverMessage = e is ApiException ? e.message : '連不上伺服器，請確認網路';
    }
    if (a != api || _disposed) return; // 檢查期間換了伺服器
    server = s;
    if (s != ServerState.ok) {
      _mapStale = true;
    } else if (_mapStale) {
      _mapStale = false;
      mapRevision++;
    }
    notifyListeners();
  }

  void _onSettings() {
    voice.enabled = settings.voice;
    if (settings.server != api.base) {
      closeAll();
      api.close();
      api = Api(settings.server, client: _client);
      health = null;
      unawaited(checkServer());
    }
    notifyListeners();
  }

  // ---- 面板堆疊 ----
  bool get canGoBack => _stack.length > 1;
  void push(PanelModel p) {
    _leaveTop();
    _stack.add(p);
    _enterTop();
  }

  /// 換掉最上層（例如點了另一個站牌），不增加返回層數。
  void replace(PanelModel p) {
    _leaveTop();
    if (_stack.isNotEmpty) _stack.removeLast().dispose();
    _stack.add(p);
    _enterTop();
  }

  bool pop() {
    if (_stack.isEmpty) return false;
    _leaveTop();
    _stack.removeLast().dispose();
    _enterTop();
    return true;
  }

  void closeAll() {
    if (_stack.isEmpty) return;
    _leaveTop();
    for (final p in _stack) {
      p.dispose();
    }
    _stack.clear();
    _enterTop();
  }

  void _leaveTop() {
    panel?.visible = false;
    panel?.hide();
    for (final s in MapSources.all) {
      if (s != MapSources.me && s != MapSources.stops) map.setData(s, const []);
    }
  }

  void _enterTop() {
    final p = panel;
    p?.visible = true;
    p?.show();
    if (p == null) unawaited(map.setInsets(EdgeInsets.zero));
    drawMe();
    drawStops();
    notifyListeners();
  }

  // ---- 地圖上的目前位置與公車站牌 ----
  /// 導航跟隨時改由畫面上的車輛圖示表示，地圖上不重複畫。
  bool hideMe = false;
  String meIcon = 'me';

  /// 導航中路線的方向：車子還沒動、沒有行進方向時，車頭先朝這裡。
  double? meBearing;
  void drawMe() {
    final f = location.fix, h = f?.heading ?? (meIcon != 'me' ? meBearing : null);
    map.setData(MapSources.me, f == null || hideMe ? const [] : [pointFeature(LatLon(f.lat, f.lon), {'icon': meIcon, if (h != null && ((f.speed ?? 0) > 0.7 || meIcon != 'me')) 'heading': h})]);
    notifyListeners();
  }

  List<BusStop> _stops = const [];
  String? selectedStop;
  ({double w, double s, double e, double n})? _stopBox;
  Timer? _stopTimer;

  void onMapIdle() {
    _stopTimer?.cancel();
    _stopTimer = Timer(const Duration(milliseconds: 350), () => unawaited(_loadStops()));
  }

  Future<void> _loadStops() async {
    if (server != ServerState.ok || map.zoom < 14.2 || !(panel?.showsStops ?? true)) return;
    final b = await map.visibleBounds();
    if (b == null) return;
    final k = _stopBox;
    if (k != null && b.w >= k.w && b.e <= k.e && b.s >= k.s && b.n <= k.n) return;
    // 多抓一圈，小幅移動不用重抓；伺服器限制 0.0016 平方度
    var dx = (b.e - b.w) * 0.25, dy = (b.n - b.s) * 0.25;
    if ((b.e - b.w + 2 * dx) * (b.n - b.s + 2 * dy) > 0.0016) dx = dy = 0;
    if ((b.e - b.w) * (b.n - b.s) > 0.0016) return;
    final box = (w: b.w - dx, s: b.s - dy, e: b.e + dx, n: b.n + dy);
    try {
      _stops = await api.stops(w: box.w, s: box.s, e: box.e, n: box.n);
      _stopBox = _stops.isEmpty ? null : box; // 空的可能是資料還在載入，下次再問
      drawStops();
    } on ApiException catch (e) {
      debugPrint('站牌載入失敗：$e'); // 站牌是輔助資訊，失敗時不打擾使用者；移動地圖會再試
    }
  }

  void drawStops() => map.setData(MapSources.stops, !(panel?.showsStops ?? true) ? const [] : [for (final s in _stops) pointFeature(s.at, {'uid': s.uid, 'name': s.name, 'sel': s.uid == selectedStop ? 1 : 0})]);

  // ---- 定位 ----
  /// 移到目前位置；沒有權限時回 false（畫面顯示原因與解決按鈕）。
  Future<bool> locate({bool ask = true, bool move = true}) async {
    if (!await location.ensure(ask: ask)) return false;
    await location.start();
    final p = location.position;
    if (p != null) {
      if (move) unawaited(map.moveTo(p, zoom: map.zoom < 13 ? 15 : null));
    } else if (move) {
      late VoidCallback once;
      once = () {
        final q = location.position;
        if (q == null) return;
        location.removeListener(once);
        if (!_disposed && panel == null) unawaited(map.moveTo(q, zoom: map.zoom < 13 ? 15 : null));
      };
      location.addListener(once);
    }
    return true;
  }

  double? distanceTo(LatLon p) => location.position == null ? null : distanceM(location.position!, p);

  /// 搜尋「附近」用的中心：地圖中心（使用者正在看的地方），太遠看不出範圍時用目前位置。
  LatLon? get searchCenter => map.zoom >= 11 ? map.center ?? location.position : location.position ?? map.center;

  @override
  void dispose() {
    _disposed = true;
    settings.removeListener(_onSettings);
    _stopTimer?.cancel();
    for (final p in _stack) {
      p.dispose();
    }
    api.close();
    location.dispose();
    voice.dispose();
    map.dispose();
    super.dispose();
  }
}

class AppScope extends InheritedNotifier<AppModel> {
  const AppScope({super.key, required AppModel model, required super.child}) : super(notifier: model);

  /// 會隨 AppModel 更新重畫。
  static AppModel of(BuildContext c) => c.dependOnInheritedWidgetOfExactType<AppScope>()!.notifier!;

  /// 只讀取，不訂閱（事件處理用）。
  static AppModel read(BuildContext c) => c.getInheritedWidgetOfExactType<AppScope>()!.notifier!;
}
