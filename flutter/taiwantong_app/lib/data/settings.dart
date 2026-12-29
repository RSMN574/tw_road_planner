// 使用者設定與常用地點：只存在手機裡（shared_preferences），不上傳
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'models.dart';

const defaultServer = String.fromEnvironment('SERVER', defaultValue: 'https://rsmn574.com/map/');

class AppSettings extends ChangeNotifier {
  AppSettings(this._p) {
    themeMode = ThemeMode.values.asNameMap()[_p.getString('theme')] ?? ThemeMode.system;
    mapStyle = _p.getString('mapStyle') ?? 'auto';
    markerShape = _p.getString('markerShape') ?? 'pin';
    navVehicle = _p.getString('navVehicle') ?? 'auto';
    glass = _p.getBool('glass') ?? true;
    voice = _p.getBool('voice') ?? true;
    headingUp = _p.getBool('headingUp') ?? true;
    tilt = _p.getBool('tilt') ?? true;
    highway = _p.getBool('highway') ?? true;
    server = _p.getString('server') ?? defaultServer;
    mode = _p.getString('mode') ?? 'car';
    if (mode == 'moto' && (_p.getBool('heavy') ?? false)) setMode('heavy'); // 舊版：重機是機車底下的開關
    _p.remove('heavy');
    home = _place('home');
    work = _place('work');
    favorites = _list('favorites');
    recents = _list('recents');
  }
  static Future<AppSettings> load() async => AppSettings(await SharedPreferences.getInstance());

  final SharedPreferences _p;
  late ThemeMode themeMode;
  late bool voice, headingUp, tilt, glass, highway;

  /// 導航中代表自己的圖標（vehicleArt 的名稱；auto 依交通方式）。
  late String navVehicle;

  /// 地圖樣式（mapPalettes 的名稱；auto 跟隨外觀）與標記外形（MarkerShape 的名稱）。
  late String mapStyle, markerShape;

  /// 上次用的交通方式：car、moto、heavy、transit、bike、walk。
  late String server, mode;
  Place? home, work;
  late List<Place> favorites, recents;

  Place? _place(String k) => _list(k).firstOrNull;
  List<Place> _list(String k) {
    try {
      return [for (final x in jsonDecode(_p.getString(k) ?? '[]') as List) Place.fromStored((x as Map).cast<String, dynamic>())];
    } on Object {
      return []; // 內容壞掉就當成沒有，不要讓 App 打不開
    }
  }

  void _saveList(String k, List<Place> v) => _p.setString(k, jsonEncode([for (final x in v) x.toStored()]));

  void setTheme(ThemeMode v) {
    themeMode = v;
    _p.setString('theme', v.name);
    notifyListeners();
  }

  void setMapStyle(String v) {
    mapStyle = v;
    _p.setString('mapStyle', v);
    notifyListeners();
  }

  void setMarkerShape(String v) {
    markerShape = v;
    _p.setString('markerShape', v);
    notifyListeners();
  }

  void setNavVehicle(String v) {
    navVehicle = v;
    _p.setString('navVehicle', v);
    notifyListeners();
  }

  void setGlass(bool v) {
    glass = v;
    _p.setBool('glass', v);
    notifyListeners();
  }

  void setVoice(bool v) {
    voice = v;
    _p.setBool('voice', v);
    notifyListeners();
  }

  void setHeadingUp(bool v) {
    headingUp = v;
    _p.setBool('headingUp', v);
    notifyListeners();
  }

  void setTilt(bool v) {
    tilt = v;
    _p.setBool('tilt', v);
    notifyListeners();
  }

  void setHighway(bool v) {
    highway = v;
    _p.setBool('highway', v);
    notifyListeners();
  }

  void setMode(String v) {
    mode = v;
    _p.setString('mode', v);
  }

  void setServer(String v) {
    server = v;
    _p.setString('server', v);
    notifyListeners();
  }

  void setHome(Place? v) {
    home = v;
    _saveList('home', [?v]);
    notifyListeners();
  }

  void setWork(Place? v) {
    work = v;
    _saveList('work', [?v]);
    notifyListeners();
  }

  bool isFavorite(Place p) => favorites.any(p.same);
  void toggleFavorite(Place p) {
    favorites = isFavorite(p) ? favorites.where((x) => !p.same(x)).toList() : [p, ...favorites];
    _saveList('favorites', favorites);
    notifyListeners();
  }

  void addRecent(Place p) {
    if (p.isMyLocation) return;
    recents = [p, ...recents.where((x) => !p.same(x))].take(20).toList();
    _saveList('recents', recents);
    notifyListeners();
  }

  void clearRecents() {
    recents = [];
    _saveList('recents', recents);
    notifyListeners();
  }

  /// 整理使用者輸入的伺服器網址；格式不對回 null。
  static String? normalizeServer(String input) {
    var s = input.trim();
    if (s.isEmpty) return null;
    if (!s.contains('://')) s = 'https://$s';
    final u = Uri.tryParse(s);
    if (u == null || !(u.isScheme('https') || u.isScheme('http')) || u.host.isEmpty) return null;
    final t = u.replace(query: '', fragment: '').toString().replaceAll(RegExp(r'[?#]+$'), '');
    return t.endsWith('/') ? t : '$t/';
  }
}
