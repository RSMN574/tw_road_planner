// 定位：權限、目前位置、導航用的連續定位（Android 用前景服務，鎖定螢幕仍會更新）
import 'dart:async';
import 'dart:io' show Platform;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';

import '../core/geo.dart';
import '../core/gps_filter.dart';

enum LocationProblem {
  serviceOff('手機的定位功能沒有開啟', '開啟定位'),
  denied('需要定位權限才能顯示目前位置', '允許定位'),
  deniedForever('定位權限已關閉，請到系統設定開啟', '前往設定');

  const LocationProblem(this.message, this.action);
  final String message, action;
}

class LocationService extends ChangeNotifier {
  final GpsFilter _filter = GpsFilter();
  StreamSubscription<Position>? _sub;
  bool _navigating = false;
  LocationProblem? problem;

  /// 最近一筆可用的定位；沒有就是 null（畫面上不顯示距離）。
  GpsFix? fix;
  LatLon? get position => fix == null ? null : LatLon(fix!.lat, fix!.lon);
  final StreamController<RawFix> _raw = StreamController.broadcast();

  /// 未經濾波的定位（導航流程自己有一套濾波器）。
  Stream<RawFix> get rawFixes => _raw.stream;

  /// 檢查並（需要時）要求權限；ask 為 false 時不跳出系統對話框。
  Future<bool> ensure({bool ask = true}) async {
    if (!await Geolocator.isLocationServiceEnabled()) return _fail(LocationProblem.serviceOff);
    var p = await Geolocator.checkPermission();
    if (p == LocationPermission.denied && ask) p = await Geolocator.requestPermission();
    if (p == LocationPermission.deniedForever) return _fail(LocationProblem.deniedForever);
    if (p == LocationPermission.denied || p == LocationPermission.unableToDetermine) return _fail(LocationProblem.denied);
    problem = null;
    return true;
  }

  bool _fail(LocationProblem p) {
    problem = p;
    notifyListeners();
    return false;
  }

  Future<bool> isPrecise() async => await Geolocator.getLocationAccuracy() != LocationAccuracyStatus.reduced;

  Future<void> openSettings() async => Geolocator.openAppSettings();

  Future<void> resolveProblem() async {
    switch (problem) {
      case LocationProblem.serviceOff:
        await Geolocator.openLocationSettings();
      case LocationProblem.deniedForever:
        await Geolocator.openAppSettings();
      case LocationProblem.denied || null:
        if (await ensure()) await start();
    }
  }

  /// 開始連續定位。navigation＝true 時用前景服務與較高的更新頻率。
  Future<void> start({bool navigation = false}) async {
    if (_sub != null && _navigating == navigation) return;
    await stop();
    _navigating = navigation;
    if (_sub == null && !navigation) {
      final last = await Geolocator.getLastKnownPosition();
      if (last != null && fix == null && DateTime.now().difference(last.timestamp) < const Duration(minutes: 2)) _on(last);
    }
    if (navigation) {
      try {
        await const MethodChannel('taiwantong/platform').invokeMethod<void>('requestNotifications');
      } on MissingPluginException {
        // iOS 沒有這個通道
      }
    }
    _sub = Geolocator.getPositionStream(locationSettings: _settings(navigation)).listen(_on, onError: (Object e) {
      _fail(e is LocationServiceDisabledException ? LocationProblem.serviceOff : LocationProblem.denied);
    });
  }

  Future<void> stop() async {
    final s = _sub;
    _sub = null;
    await s?.cancel();
  }

  LocationSettings _settings(bool nav) {
    if (Platform.isAndroid) {
      return AndroidSettings(
        accuracy: nav ? LocationAccuracy.bestForNavigation : LocationAccuracy.high, intervalDuration: Duration(milliseconds: nav ? 1000 : 2000),
        foregroundNotificationConfig: nav
            ? const ForegroundNotificationConfig(
                notificationTitle: '導航中', notificationText: '台灣通正在使用定位為你導航', notificationChannelName: '導航', enableWakeLock: true, setOngoing: true,
                notificationIcon: AndroidResource(name: 'ic_nav'), color: Color(0xff1558c8))
            : null,
      );
    }
    return AppleSettings(accuracy: nav ? LocationAccuracy.bestForNavigation : LocationAccuracy.best, activityType: ActivityType.automotiveNavigation, allowBackgroundLocationUpdates: nav, showBackgroundLocationIndicator: nav, pauseLocationUpdatesAutomatically: false);
  }

  void _on(Position p) => add(RawFix(
        lat: p.latitude, lon: p.longitude, accuracy: p.accuracy, speed: p.speedAccuracy > 0 || p.speed > 0 ? p.speed : null, heading: p.headingAccuracy > 0 || p.heading > 0 ? p.heading : null,
        timestamp: p.timestamp.millisecondsSinceEpoch.toDouble(),
      ));

  /// 一筆定位（系統定位或開發用的模擬行駛）。
  void add(RawFix r) {
    _raw.add(r);
    final f = _filter.process(r).fix;
    if (f == null) return;
    fix = f;
    problem = null;
    notifyListeners();
  }

  @override
  void dispose() {
    unawaited(_sub?.cancel());
    unawaited(_raw.close());
    super.dispose();
  }
}
