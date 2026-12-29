// 顏色、字級與元件樣式。畫面只用這裡的顏色；狀態顏色一定搭配文字或圖示，不只靠顏色分辨
import 'package:flutter/material.dart';

/// Material 配色以外的語意顏色。
class AppColors extends ThemeExtension<AppColors> {
  const AppColors({
    required this.live, required this.estimate, required this.route, required this.routeCasing, required this.routeAlt, required this.routeDone,
    required this.jam, required this.slow, required this.navBanner, required this.onNavBanner, required this.home, required this.work,
    required this.glass, required this.glassBar, required this.glassAlert, required this.onGlass, required this.onGlass2, required this.glassEnd,
    required this.glassSheet, required this.solid,
  });

  /// 液態玻璃：卡片、轉向卡、警示卡的底色，卡片上的文字、次要文字，結束鈕。
  final Color glass, glassBar, glassAlert, onGlass, onGlass2, glassEnd;

  /// 內容多的面板與整頁用的玻璃底色（比卡片濃，字才清楚），與面板的不透明底色。
  final Color glassSheet, solid;

  /// 即時資料、推估資料。
  final Color live, estimate;
  final Color route, routeCasing, routeAlt, routeDone, jam, slow, navBanner, onNavBanner, home, work;

  static const light = AppColors(
    live: Color(0xff0b7a3b), estimate: Color(0xff9a5b00), route: Color(0xff1a6cf0), routeCasing: Color(0xff0c3f94), routeAlt: Color(0xff8fa3bd), routeDone: Color(0xffa9b4c2),
    jam: Color(0xffd32f2f), slow: Color(0xfff08c00), navBanner: Color(0xff103a7a), onNavBanner: Colors.white, home: Color(0xff1a6cf0), work: Color(0xff8a4b08),
    glass: Color(0xb8ffffff), glassBar: Color(0xcc103a7a), glassAlert: Color(0xd6961816), onGlass: Color(0xff14171c), onGlass2: Color(0xff3a424e), glassEnd: Color(0xe0be1816),
    glassSheet: Color(0xc7ffffff), solid: Colors.white,
  );
  static const dark = AppColors(
    live: Color(0xff6fdc9a), estimate: Color(0xffffbd66), route: Color(0xff5b9dff), routeCasing: Color(0xff12315f), routeAlt: Color(0xff64748b), routeDone: Color(0xff4b5563),
    jam: Color(0xffff6b6b), slow: Color(0xffffb13d), navBanner: Color(0xff0c224a), onNavBanner: Colors.white, home: Color(0xff8ab8ff), work: Color(0xffe8b27a),
    glass: Color(0xbd141820), glassBar: Color(0xc70c224a), glassAlert: Color(0xdb7a1412), onGlass: Color(0xfff3f5f8), onGlass2: Color(0xffd3d9e2), glassEnd: Color(0xe0b21c1a),
    glassSheet: Color(0xd1141820), solid: Color(0xff161b22),
  );

  /// 放在玻璃上時：狀態顏色加深（深色模式調亮），底下的地圖不管深淺都看得清楚。
  static final lightGlass = light._on(live: const Color(0xff06592a), estimate: const Color(0xff6f4100), jam: const Color(0xffa31515), slow: const Color(0xff7a4300));
  static final darkGlass = dark._on(live: const Color(0xff8ce8b0), estimate: const Color(0xffffc880), jam: const Color(0xffffb3b3), slow: const Color(0xffffc266));
  AppColors _on({required Color live, required Color estimate, required Color jam, required Color slow}) => AppColors(
        live: live, estimate: estimate, jam: jam, slow: slow, route: route, routeCasing: routeCasing, routeAlt: routeAlt, routeDone: routeDone, navBanner: navBanner, onNavBanner: onNavBanner, home: home, work: work,
        glass: glass, glassBar: glassBar, glassAlert: glassAlert, onGlass: onGlass, onGlass2: onGlass2, glassEnd: glassEnd, glassSheet: glassSheet, solid: solid,
      );

  static AppColors of(BuildContext c) => Theme.of(c).extension<AppColors>()!;

  @override
  AppColors copyWith() => this;
  @override
  AppColors lerp(AppColors? other, double t) => t < 0.5 || other == null ? this : other;
}

abstract final class AppTheme {
  static ThemeData light() => _build(
        const ColorScheme.light(
          primary: Color(0xff1558c8), onPrimary: Colors.white, primaryContainer: Color(0xffdbe7ff), onPrimaryContainer: Color(0xff062a66),
          secondary: Color(0xff44546a), secondaryContainer: Color(0xffe2e8f1), onSecondaryContainer: Color(0xff1b2735),
          error: Color(0xffb3261e), errorContainer: Color(0xfffde3e1), onErrorContainer: Color(0xff5c0f0a),
          surface: Colors.white, onSurface: Color(0xff17202b), onSurfaceVariant: Color(0xff526071), surfaceContainerHighest: Color(0xffe9edf3), surfaceContainer: Color(0xfff3f5f9),
          surfaceContainerHigh: Color(0xffeef1f6), surfaceContainerLow: Color(0xfff8f9fc), outline: Color(0xff8593a5), outlineVariant: Color(0xffd6dce5),
        ),
        AppColors.light,
      );
  static ThemeData dark() => _build(
        const ColorScheme.dark(
          primary: Color(0xff9cc2ff), onPrimary: Color(0xff042f6e), primaryContainer: Color(0xff1d3d70), onPrimaryContainer: Color(0xffdbe7ff),
          secondary: Color(0xffb8c4d4), secondaryContainer: Color(0xff2e3947), onSecondaryContainer: Color(0xffdde5f0),
          error: Color(0xffffb4ab), errorContainer: Color(0xff5c1a15), onErrorContainer: Color(0xffffdad6),
          surface: Color(0xff161b22), onSurface: Color(0xffe6eaf0), onSurfaceVariant: Color(0xffa9b4c2), surfaceContainerHighest: Color(0xff2d3540), surfaceContainer: Color(0xff1e242d),
          surfaceContainerHigh: Color(0xff252c36), surfaceContainerLow: Color(0xff1a2029), outline: Color(0xff7b8798), outlineVariant: Color(0xff36404d),
        ),
        AppColors.dark,
      );

  /// 玻璃裡面的主題：卡片、標籤、分隔線都是半透明，文字改用玻璃上的顏色。
  static ThemeData onGlass(ThemeData t) {
    final dark = t.brightness == Brightness.dark, c = dark ? AppColors.darkGlass : AppColors.lightGlass;
    if (identical(t.extension<AppColors>(), c)) return t;
    final s = t.colorScheme.copyWith(
      onSurface: c.onGlass, onSurfaceVariant: c.onGlass2, outlineVariant: Color(dark ? 0x33ffffff : 0x29142030), surface: Color(dark ? 0x14ffffff : 0x73ffffff),
      surfaceContainerHighest: Color(dark ? 0x24ffffff : 0x8cffffff), secondaryContainer: Color(dark ? 0xff2b4a7a : 0xffcfe0ff), onSecondaryContainer: Color(dark ? 0xffeaf1ff : 0xff062a66),
      primary: dark ? const Color(0xffc2d9ff) : const Color(0xff0f479f), error: dark ? const Color(0xffffc4bd) : const Color(0xff94160f),
    );
    const pill = StadiumBorder();
    return t.copyWith(
      colorScheme: s, extensions: [c], dividerColor: s.outlineVariant, dividerTheme: DividerThemeData(color: s.outlineVariant, space: 1, thickness: 1),
      chipTheme: ChipThemeData(side: BorderSide(color: s.outlineVariant), backgroundColor: s.surface, shape: pill),
      filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(48, 48), shape: pill, textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
      outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48), shape: pill)),
      textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(minimumSize: const Size(48, 48), shape: pill)),
    );
  }

  static ThemeData _build(ColorScheme s, AppColors c) {
    const r12 = RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(12)));
    return ThemeData(
      colorScheme: s, extensions: [c], scaffoldBackgroundColor: s.surface,
      appBarTheme: AppBarTheme(backgroundColor: s.surface, foregroundColor: s.onSurface, elevation: 0, scrolledUnderElevation: 1),
      filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(48, 48), shape: r12, textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
      outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48), shape: r12)),
      textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(minimumSize: const Size(48, 48), shape: r12)),
      snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
      dividerTheme: DividerThemeData(color: s.outlineVariant, space: 1, thickness: 1),
      chipTheme: ChipThemeData(side: BorderSide(color: s.outlineVariant), backgroundColor: s.surface, shape: const StadiumBorder()),
    );
  }
}
