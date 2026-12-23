import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import 'data/settings.dart';
import 'state/app_model.dart';
import 'theme/app_theme.dart';
import 'ui/home_page.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  LicenseRegistry.addLicense(() async* {
    yield LicenseEntryWithLineBreaks(const ['Roboto（地圖文字）'], await rootBundle.loadString('assets/licenses/roboto.txt'));
  });
  runApp(TaiwantongApp(settings: await AppSettings.load()));
}

class TaiwantongApp extends StatefulWidget {
  const TaiwantongApp({super.key, required this.settings});
  final AppSettings settings;
  @override
  State<TaiwantongApp> createState() => _TaiwantongAppState();
}

class _TaiwantongAppState extends State<TaiwantongApp> {
  late final AppModel _app = AppModel(widget.settings);

  @override
  void dispose() {
    _app.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.settings,
        builder: (_, _) => MaterialApp(
          title: '台灣通', debugShowCheckedModeBanner: false, theme: AppTheme.light(), darkTheme: AppTheme.dark(), themeMode: widget.settings.themeMode,
          locale: const Locale('zh', 'TW'), supportedLocales: const [Locale('zh', 'TW')], localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: AppScope(model: _app, child: const HomePage()),
        ),
      );
}
