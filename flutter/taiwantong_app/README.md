# 台灣通 App（Flutter）

台灣通的手機 App：MapLibre 原生地圖、路線規劃、大眾運輸、公車即時到站與開車導航。設計說明見 [`docs/design/FLUTTER_APP_DESIGN.md`](../../docs/design/FLUTTER_APP_DESIGN.md)。

## 需求

- Flutter 3.38 以上、Android SDK、**JDK 21 以上**（`maplibre_gl` 的 Android 模組需要）。
- 伺服器要有向量圖磚 API `/api/v1/osm/mvt/{z}/{x}/{y}.mvt`；沒有的話 App 會顯示「伺服器需要更新」。

## 建置（Android）

預設連到 `https://rsmn574.com/map/`，可用 `--dart-define=SERVER=…` 換掉，也可以在 App 的「設定」修改。

```powershell
flutter build apk --debug --target-platform android-arm64 --dart-define=SERVER=http://localhost:8090/
```

用 USB 連電腦上的測試伺服器：

```powershell
adb reverse tcp:8090 tcp:8090
```

- Flutter 用的是較舊的 JDK 時，先設 `$env:GRADLE_OPTS="-Dorg.gradle.java.home=<JDK 21 以上的路徑>"`。
- 測試版的套件名稱是 `com.rsmn574.taiwantong.dev`，可以和正式版並存；只有測試版允許 http。
- 正式版目前用 debug 金鑰簽章，上架前要換成自己的金鑰。

## 測試

```powershell
flutter analyze
```

```powershell
flutter test
```

- `test/nav_golden_test.dart`：和網頁版導航核心比對同一批資料，由 `tools/flutter-nav-golden.mjs` 產生。
- 測試版長按「開始導航」會模擬行駛，方便在室內檢查。

## 目前沒有

離線規劃、語音輸入、途經點、帳號、行程紀錄下載。iOS 專案檔已產生，但沒有在 Mac 上建置或測試過。
