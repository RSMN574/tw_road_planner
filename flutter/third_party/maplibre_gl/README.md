# maplibre_gl 0.27.1（修改版）

來源：<https://pub.dev/packages/maplibre_gl/versions/0.27.1>，授權見 `LICENSE`（未收 example、test、screenshots）。

修改只有兩處：

- `android/src/main/java/org/maplibre/maplibregl/MapLibreMapBuilder.java`：中文改用手機字型繪製。原版在 Android 會去要中文字形檔，要不到時整塊圖磚不畫，地圖一片空白。
- `pubspec.yaml`：移除只在原專案內有效的 `resolution: workspace` 與截圖設定。

官方在 0.28.1 已修正，但需要 Dart 3.12。升級 Flutter 後，把 App 的 `maplibre_gl` 改成 `^0.28.1`，並移除 `dependency_overrides` 與這個資料夾。
