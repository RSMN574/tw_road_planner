// bridge.dart — App 與地圖頁（sdk/v1/embed.html）之間的訊息（純 Dart，不依賴 WebView，方便測試）
// App → 地圖：runJs("window.twBridge.handle('<JSON>')")，JSON＝{ id?, method, args }
// 地圖 → App：JavaScript 通道 TaiwantongChannel 收到 JSON 字串（ready、tap、markerTap、cameraIdle、response…）
import 'dart:async';
import 'dart:convert';

/// 地圖頁送來的事件。
typedef MapEventHandler = void Function(String event, Map<String, Object?> data);

class MapBridge {
  MapBridge({required this.runJs, required this.onEvent, this.timeout = const Duration(seconds: 30)});

  /// 執行地圖頁裡的 JavaScript（WebViewController.runJavaScript）。
  final Future<void> Function(String js) runJs;
  final MapEventHandler onEvent;
  final Duration timeout;
  final Map<int, Completer<Object?>> _pending = {};
  final List<String> _queue = [];
  int _seq = 0;
  bool _ready = false;
  bool _disposed = false;

  bool get isReady => _ready;

  /// 地圖頁還沒準備好之前的指令先排隊，ready 之後依序送出。
  void _send(Map<String, Object?> msg) {
    final js = 'window.twBridge && window.twBridge.handle(${jsonEncode(jsonEncode(msg))});';
    if (!_ready) {
      _queue.add(js);
      return;
    }
    runJs(js);
  }

  /// 不需要回應的指令（例如 setMarkers）。
  void notify(String method, [Map<String, Object?> args = const {}]) {
    if (_disposed) return;
    _send({'method': method, 'args': args});
  }

  /// 需要回應的指令（例如 getVisibleRegion）。
  Future<Object?> invoke(String method, [Map<String, Object?> args = const {}]) {
    if (_disposed) return Future.error(StateError('地圖已經關閉'));
    final id = ++_seq, c = Completer<Object?>();
    _pending[id] = c;
    _send({'id': id, 'method': method, 'args': args});
    return c.future.timeout(timeout, onTimeout: () {
      _pending.remove(id);
      throw TimeoutException('地圖沒有回應：$method', timeout);
    });
  }

  /// 收到地圖頁的訊息（JavaScriptChannel 的 onMessageReceived）。
  void handleMessage(String raw) {
    if (_disposed) return;
    Object? decoded;
    try {
      decoded = jsonDecode(raw);
    } catch (_) {
      return;
    }
    if (decoded is! Map) return;
    final msg = decoded.cast<String, Object?>(), ev = msg['event'];
    if (ev == 'response') {
      final id = msg['id'];
      final c = id is int ? _pending.remove(id) : null;
      if (c == null) return;
      if (msg['error'] != null) {
        c.completeError(MapBridgeException(msg['error'].toString()));
      } else {
        c.complete(msg['result']);
      }
      return;
    }
    if (ev == 'ready' && !_ready) {
      _ready = true;
      onEvent('ready', msg);
      for (final js in _queue) {
        runJs(js);
      }
      _queue.clear();
      return;
    }
    if (ev is String) onEvent(ev, msg);
  }

  /// 地圖頁重新載入（例如 WebView 被系統回收後重建）：之後的指令重新排隊，直到下一次 ready。
  void reset() {
    _ready = false;
  }

  void dispose() {
    _disposed = true;
    for (final c in _pending.values) {
      if (!c.isCompleted) c.completeError(StateError('地圖已經關閉'));
    }
    _pending.clear();
    _queue.clear();
  }
}

class MapBridgeException implements Exception {
  MapBridgeException(this.message);
  final String message;
  @override
  String toString() => 'MapBridgeException: $message';
}
