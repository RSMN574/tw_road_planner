// 玻璃上的文字：底下是全白或全黑的地圖時，對比仍要夠（一般文字 4.5:1）
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:taiwantong_app/state/app_model.dart';
import 'package:taiwantong_app/state/panels.dart';
import 'package:taiwantong_app/theme/app_theme.dart';
import 'package:taiwantong_app/ui/panels/place_panel.dart';
import 'package:taiwantong_app/ui/widgets/common.dart';
import 'package:taiwantong_app/ui/widgets/glass.dart';

import 'panels_test.dart' as p;

double _contrast(Color a, Color b) {
  final x = a.computeLuminance() + 0.05, y = b.computeLuminance() + 0.05;
  return math.max(x, y) / math.min(x, y);
}

void main() {
  for (final (name, base, map) in [('淺色', AppTheme.light(), Colors.black), ('深色', AppTheme.dark(), Colors.white)]) {
    test('$name面板：最不利的地圖上文字仍清楚', () {
      final t = AppTheme.onGlass(base), s = t.colorScheme, c = t.extension<AppColors>()!;
      final sheet = Color.alphaBlend(c.glassSheet, map), card = Color.alphaBlend(s.surface, sheet);
      for (final (what, color) in [('文字', s.onSurface), ('次要文字', s.onSurfaceVariant), ('主色', s.primary), ('錯誤', s.error), ('即時', c.live), ('推估', c.estimate), ('壅塞', c.jam), ('車多', c.slow)]) {
        expect(_contrast(color, sheet), greaterThanOrEqualTo(4.5), reason: '$what／面板');
        expect(_contrast(color, card), greaterThanOrEqualTo(4.5), reason: '$what／卡片');
      }
    });
  }

  testWidgets('玻璃面板裡的地圖版權說明有不透明度足夠的底色', (t) async {
    final app = await p.model((_) => p.ok({}));
    await t.pumpWidget(MaterialApp(theme: AppTheme.dark(), home: AppScope(model: app, child: const GlassTheme(child: Attribution()))));
    final m = t.widget<Material>(find.descendant(of: find.byType(Attribution), matching: find.byType(Material)).first), text = t.widget<Text>(find.text('© OpenStreetMap contributors'));
    expect(_contrast(text.style!.color!, Color.alphaBlend(m.color!, const Color(0xff1b2028))), greaterThan(7));
  });

  for (final glass in [true, false]) {
    testWidgets('玻璃效果${glass ? '開啟：面板會模糊地圖' : '關閉：面板不透明'}', (t) async {
      p.phone(t);
      final app = await p.model((_) => p.ok({}), {'glass': glass}), panel = PlacePanel(app, p.there);
      app.push(panel);
      await t.pumpWidget(p.host(app, panel, () => PlaceView(panel)));
      await t.pump();
      expect(find.byType(BackdropFilter), glass ? findsWidgets : findsNothing);
      await t.tap(find.byTooltip('更多'));
      await t.pumpAndSettle();
      await t.tap(find.text('設為家'));
      await t.pumpAndSettle();
      expect(app.settings.home?.name, p.there.name);
      expect(find.text('已設為「家」'), findsOneWidget);
      expect(find.byType(Glass), findsWidgets);
      app.closeAll();
      await t.pump(const Duration(seconds: 5));
    });
  }
}
