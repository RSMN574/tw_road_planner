// 語音播報：手機內建的文字轉語音（優先 zh-TW）；播報內容與順序由 core/voice.dart 決定
import 'dart:async';
import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';
import 'package:flutter_tts/flutter_tts.dart';

import '../core/voice.dart';

class VoiceService extends ChangeNotifier {
  final FlutterTts _tts = FlutterTts();
  final VoiceQueue _queue = VoiceQueue();
  bool _busy = false, enabled = true;
  Future<bool>? _init;

  /// 手機沒有中文語音時的說明；null＝可以播。
  String? unavailable;

  Future<bool> _setup() async {
    try {
      // 有些手機（例如小米內建引擎）只認 zh-CN：同樣是國語，也讀得出繁體字
      String? language;
      for (final l in const ['zh-TW', 'zh-CN', 'zh']) {
        final ok = await _tts.isLanguageAvailable(l);
        if (ok == true || ok == 1) {
          language = l;
          break;
        }
      }
      if (language == null) {
        unavailable = '手機沒有安裝中文語音，請到系統設定的「文字轉語音」下載';
        notifyListeners();
        return false;
      }
      await _tts.setLanguage(language);
      await _tts.awaitSpeakCompletion(true);
      if (Platform.isAndroid) {
        await _tts.setAudioAttributesForNavigation();
      } else {
        await _tts.setSharedInstance(true);
        await _tts.setIosAudioCategory(IosTextToSpeechAudioCategory.playback, [IosTextToSpeechAudioCategoryOptions.duckOthers, IosTextToSpeechAudioCategoryOptions.interruptSpokenAudioAndMixWithOthers], IosTextToSpeechAudioMode.voicePrompt);
      }
      unavailable = null;
      notifyListeners();
      return true;
    } on Exception catch (e) {
      debugPrint('TTS 無法使用：$e');
      unavailable = '手機的文字轉語音無法使用';
      notifyListeners();
      _init = null; // 下次再試
      return false;
    }
  }

  Future<bool> prepare() => _init ??= _setup();

  void say(Announcement a, {bool force = false}) {
    if (!enabled && !force) return;
    if (_queue.push(a, _now(), force: force)) unawaited(_drain());
  }

  static double _now() => DateTime.now().millisecondsSinceEpoch.toDouble();

  Future<void> _drain() async {
    if (_busy) return;
    _busy = true;
    try {
      if (!await prepare()) {
        _queue.clear();
        return;
      }
      for (var a = _queue.next(_now()); a != null; a = _queue.next(_now())) {
        // 有些引擎不回報播完：最多等 15 秒，不讓後面的提示卡住
        await _tts.speak(a.text, focus: true).timeout(const Duration(seconds: 15), onTimeout: () => null);
      }
    } on Exception catch (e) {
      debugPrint('播報失敗：$e');
    } finally {
      _busy = false;
    }
  }

  Future<void> stop() async {
    _queue.clear();
    await _tts.stop();
  }
}
