// 車道級導航、玻璃介面、車輛圖標
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:taiwantong_app/core/nav_route.dart';
import 'package:taiwantong_app/core/voice.dart';
import 'package:taiwantong_app/data/settings.dart';
import 'package:taiwantong_app/map/map_icons.dart';
import 'package:taiwantong_app/map/vector_path.dart';
import 'package:taiwantong_app/map/vehicles.g.dart';
import 'package:taiwantong_app/state/app_model.dart';
import 'package:taiwantong_app/theme/app_theme.dart';
import 'package:taiwantong_app/ui/widgets/glass.dart';
import 'package:taiwantong_app/ui/widgets/lanes.dart';
import 'package:taiwantong_app/ui/widgets/map_look.dart';

Map<String, dynamic> step(String source) => {
      'index': 1, 'type': 'turn', 'dir': 'right', 'road': '右轉路',
      'lanes': {'source': source, 'text': '走最右側車道', 'lanes': [{'dirs': source == 'osm' ? ['left'] : <String>[], 'ok': false}, {'dirs': source == 'osm' ? ['through', 'right'] : <String>[], 'ok': true, 'use': 'right'}]},
    };

double lum(Color c) => c.computeLuminance();
double contrast(Color a, Color b) {
  final x = lum(a), y = lum(b);
  return x > y ? (x + 0.05) / (y + 0.05) : (y + 0.05) / (x + 0.05);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  Future<AppModel> model([Map<String, Object> prefs = const {}]) async {
    SharedPreferences.setMockInitialValues({'server': 'https://x.test/', ...prefs});
    return AppModel(await AppSettings.load());
  }

  Widget host(AppModel app, Widget child, {bool contrast = false}) => MaterialApp(theme: AppTheme.light(), home: Builder(builder: (c) => MediaQuery(data: MediaQuery.of(c).copyWith(highContrast: contrast), child: AppScope(model: app, child: Scaffold(body: ListenableBuilder(listenable: app.settings, builder: (_, _) => child))))));

  test('車道資料：解析、沒有資料或格式不對就是 null', () {
    final l = NavStep.fromJson(step('osm')).lanes!;
    expect((l.fromOsm, l.lanes.length, l.lanes[1].use, l.lanes[0].ok), (true, 2, 'right', false));
    expect(l.lanes[1].dirs, ['through', 'right']);
    expect(l.label, '共 2 個車道，可走左邊數來第 2 車道');
    for (final bad in [null, 'x', <String, Object>{}, {'lanes': <Object>[]}]) {
      expect(NavStep.fromJson({...step('osm'), 'lanes': bad}).lanes, isNull);
    }
  });

  test('推估的車道有標明，而且語音不念', () {
    final real = NavStep.fromJson(step('osm')), guess = NavStep.fromJson(step('count'));
    expect(real.lanes!.note, '走最右側車道');
    expect(guess.lanes!.note, contains('推估'));
    expect(VoiceText.ahead(real, 300), contains('走最右側車道'));
    expect(VoiceText.ahead(guess, 300), isNot(contains('車道')));
  });

  test('圖標：每條路徑都解析得出來，而且在畫布範圍內', () {
    for (final MapEntry(key: k, value: v) in vehicleArt.entries) {
      for (final (d, _, _) in v.shapes) {
        final b = vectorPath(d).getBounds();
        expect(b.left >= -0.1 && b.top >= -0.1 && b.right <= 48.1 && b.bottom <= 48.1 && b.longestSide > 0, isTrue, reason: '$k $d $b');
      }
    }
    for (final d in laneGlyphs.values) {
      expect(vectorPath(d).getBounds().isEmpty && vectorPath(d).getBounds().height == 0, isFalse);
    }
    expect(() => vectorPath('M 1 1 A 2 2'), throwsFormatException);
    expect([navVehicleFor('auto', 'heavy'), navVehicleFor('taxi', 'car'), navVehicleFor('沒有', 'car'), navVehicleFor('auto', 'x')], ['heavy', 'taxi', 'car', 'arrow']);
  });

  test('玻璃底色：地圖是全白或全黑時，文字對比都有 4.5:1', () {
    for (final c in [AppColors.light, AppColors.dark]) {
      for (final (fg, bg) in [(c.onGlass, c.glass), (c.onGlass2, c.glass), (c.onNavBanner, c.glassBar), (Colors.white, c.glassAlert), (Colors.white, c.glassEnd)]) {
        for (final m in [Colors.white, Colors.black]) {
          expect(contrast(fg, Color.alphaBlend(bg, m)), greaterThanOrEqualTo(4.5), reason: '$fg on $bg over $m');
        }
      }
    }
  });

  testWidgets('玻璃：預設有模糊；設定關閉或系統高對比時是不透明的', (t) async {
    final app = await model();
    await t.pumpWidget(host(app, const Glass(child: Text('x'))));
    expect(find.byType(BackdropFilter), findsOneWidget);
    app.settings.setGlass(false);
    await t.pump();
    expect(find.byType(BackdropFilter), findsNothing);
    app.settings.setGlass(true);
    await t.pumpWidget(host(app, const Glass(child: Text('x')), contrast: true));
    expect(find.byType(BackdropFilter), findsNothing);
    app.dispose();
  });

  testWidgets('車道列：8 個車道在窄畫面也不會超出；讀屏念得到', (t) async {
    final app = await model(), h = t.ensureSemantics();
    await t.pumpWidget(host(app, SizedBox(width: 240, child: LaneRow(LaneGuide(fromOsm: true, text: '走左側', lanes: [for (var i = 0; i < 8; i++) Lane(dirs: const ['through'], ok: i < 2, use: i < 2 ? 'through' : null)]), color: Colors.white))));
    expect(t.takeException(), isNull);
    expect(find.bySemanticsLabel(RegExp('共 8 個車道，可走左邊數來第 1、2 車道')), findsOneWidget);
    h.dispose();
    app.dispose();
  });

  testWidgets('選車輛：點了會記住', (t) async {
    final app = await model();
    await t.pumpWidget(host(app, VehiclePicker(settings: app.settings)));
    await t.tap(find.text('計程車'));
    await t.pump();
    expect(app.settings.navVehicle, 'taxi');
    expect((await AppSettings.load()).navVehicle, 'taxi');
    app.dispose();
  });
}
