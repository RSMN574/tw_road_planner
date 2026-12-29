// 設定與關於
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/voice.dart';
import '../data/api.dart';
import '../data/settings.dart';
import '../state/app_model.dart';
import 'search_page.dart';
import 'widgets/map_look.dart';
import 'widgets/common.dart';
import 'widgets/glass.dart';
import 'widgets/tw_icon.dart';

const appVersion = '1.0.0';

class SettingsPage extends StatelessWidget {
  const SettingsPage({super.key});
  @override
  Widget build(BuildContext context) => GlassPage(title: const Text('設定'), body: Builder(builder: _body));

  Widget _body(BuildContext context) {
    final app = AppScope.of(context), s = app.settings, t = Theme.of(context);
    Widget head(String x) => Padding(padding: const EdgeInsets.fromLTRB(20, 20, 20, 6), child: Semantics(header: true, child: Text(x, style: t.textTheme.titleSmall?.copyWith(color: t.colorScheme.primary, fontWeight: FontWeight.w700))));
    Widget saved(bool home) {
      final p = home ? s.home : s.work, name = home ? '家' : '公司';
      return ListTile(
        leading: TwIcon(home ? 'home' : 'work'), title: Text(name), subtitle: Text(p?.name ?? '尚未設定'),
        trailing: p == null ? null : IconButton(tooltip: '清除$name', onPressed: () => home ? s.setHome(null) : s.setWork(null), icon: const TwIcon('close')),
        onTap: () async {
          final v = await pickPlace(context, title: '設定「$name」的位置');
          if (v != null) home ? s.setHome(v) : s.setWork(v);
        },
      );
    }

    const pad = EdgeInsets.all(12);
    return ListView(padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 24), children: [
        head('外觀'),
        GlassGroup(children: [
        Padding(
          padding: pad,
          child: SegmentedButton<ThemeMode>(
            segments: const [ButtonSegment(value: ThemeMode.system, label: Text('跟隨系統')), ButtonSegment(value: ThemeMode.light, label: Text('淺色')), ButtonSegment(value: ThemeMode.dark, label: Text('深色'))],
            selected: {s.themeMode}, showSelectedIcon: false, onSelectionChanged: (v) => s.setTheme(v.first),
          ),
        ),
        SwitchListTile(value: s.glass, onChanged: s.setGlass, title: const Text('玻璃效果'), subtitle: const Text('面板與頁面半透明；畫面不順或想省電時可關閉')),
        ]),
        head('地圖樣式'),
        GlassGroup(padding: pad, children: [MapStylePicker(settings: s)]),
        head('標記外形'),
        GlassGroup(padding: pad, children: [MarkerShapePicker(settings: s)]),
        head('導航'),
        GlassGroup(children: [
        VehiclePicker(settings: s),
        SwitchListTile(value: s.voice, onChanged: s.setVoice, title: const Text('語音播報'), subtitle: Text(app.voice.unavailable ?? '使用手機內建的中文語音')),
        ListTile(enabled: s.voice, title: const Text('試聽'), leading: const TwIcon('volume'), onTap: () => app.voice.say(const Announcement('前方200公尺，右轉，進入臺灣大道', 3, 'test'), force: true)),
        SwitchListTile(value: s.headingUp, onChanged: s.setHeadingUp, title: const Text('車頭朝上'), subtitle: const Text('關閉時固定北方朝上')),
        SwitchListTile(value: s.tilt, onChanged: s.headingUp ? s.setTilt : null, title: const Text('行駛時傾斜地圖')),
        SwitchListTile(value: s.highway, onChanged: s.setHighway, title: const Text('國道顯示前方出口與服務區')),
        ]),
        head('常用地點'),
        GlassGroup(children: [saved(true), saved(false)]),
        head('其他'),
        GlassGroup(children: [
        ListTile(leading: const TwIcon('server'), title: const Text('伺服器'), subtitle: Text(s.server), onTap: () => showGlassDialog<void>(context, (_) => _ServerDialog(s))),
        ListTile(leading: const TwIcon('info'), title: const Text('關於台灣通'), onTap: () => Navigator.of(context).push(GlassPage.route<void>(context, const AboutPage()))),
        ]),
      ]);
  }
}

class _ServerDialog extends StatefulWidget {
  const _ServerDialog(this.settings);
  final AppSettings settings;
  @override
  State<_ServerDialog> createState() => _ServerDialogState();
}

class _ServerDialogState extends State<_ServerDialog> {
  late final _text = TextEditingController(text: widget.settings.server);
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final url = AppSettings.normalizeServer(_text.text);
    if (url == null) return setState(() => _error = '網址格式不正確');
    setState(() {
      _busy = true;
      _error = null;
    });
    final api = Api(url), r = await attempt(api.health);
    api.close();
    if (!mounted) return;
    if (r.error != null) {
      return setState(() {
        _busy = false;
        _error = '${r.error}';
      });
    }
    widget.settings.setServer(url);
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) => GlassDialog(
        title: '伺服器網址',
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          TextField(controller: _text, keyboardType: TextInputType.url, autocorrect: false, enabled: !_busy, decoration: InputDecoration(errorText: _error, errorMaxLines: 3, hintText: defaultServer)),
          const SizedBox(height: 8),
          const Text('路線、搜尋與大眾運輸都由這台伺服器計算。儲存前會先試著連線。'),
        ]),
        actions: [
          TextButton(onPressed: _busy ? null : () => _text.text = defaultServer, child: const Text('預設值')),
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('取消')),
          FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? '連線中…' : '儲存')),
        ],
      );
}

class AboutPage extends StatelessWidget {
  const AboutPage({super.key});
  @override
  Widget build(BuildContext context) => GlassPage(title: const Text('關於台灣通'), body: Builder(builder: _body));

  Widget _body(BuildContext context) {
    final app = AppScope.of(context), h = app.health, osm = h?['osm'] as Map?;
    String day(Object? iso) => iso == null ? '不明' : '$iso'.split('T').first;
    return ListView(padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 24), children: [
        GlassGroup(children: [
        const ListTile(title: Text('App 版本'), trailing: Text(appVersion)),
        ListTile(title: const Text('伺服器版本'), trailing: Text(h == null ? '未連線' : '${h['version'] ?? '不明'}')),
        ListTile(title: const Text('地圖資料日期'), trailing: Text(h == null ? '未連線' : day(osm?['dataTimestamp']))),
        const Divider(),
        ListTile(title: const Text('地圖與地點'), subtitle: const Text('© OpenStreetMap contributors（ODbL）'), trailing: const TwIcon('external', size: 18), onTap: () => launchUrl(Uri.parse('https://www.openstreetmap.org/copyright'), mode: LaunchMode.externalApplication)),
        const ListTile(title: Text('大眾運輸與即時路況'), subtitle: Text('交通部 TDX 運輸資料流通服務')),
        ]),
        GlassGroup(children: [
        const ListTile(title: Text('你的資料'), subtitle: Text('常用地點、收藏與最近搜尋只存在這支手機。規劃路線與搜尋時，起終點、目前位置與關鍵字會傳到上面設定的伺服器。')),
        const ListTile(title: Text('提醒'), subtitle: Text('標示「推估」的時間與速限可能和現場不同，請以現場標誌與號誌為準。')),
        ListTile(title: const Text('開放原始碼授權'), trailing: const TwIcon('next'), onTap: () => showLicensePage(context: context, applicationName: '台灣通', applicationVersion: appVersion)),
        ]),
        if (app.server == ServerState.outdated) MessageView(icon: 'offline', text: app.serverMessage),
      ]);
  }
}
