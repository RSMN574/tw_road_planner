// 導航畫面：上方是下一個動作，下方是抵達時間；中間留給地圖
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../core/navigation_engine.dart';
import '../../core/voice.dart';
import '../../state/app_model.dart';
import '../../state/panels.dart';
import '../../theme/app_theme.dart';
import '../../map/map_icons.dart';
import '../format.dart';
import '../widgets/common.dart';
import '../widgets/glass.dart';
import '../widgets/lanes.dart';
import '../widgets/maneuver.dart';

class NavView extends StatefulWidget {
  const NavView(this.panel, {super.key});
  final NavPanel panel;
  @override
  State<NavView> createState() => _NavViewState();
}

class _NavViewState extends State<NavView> {
  NavPanel get p => widget.panel;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && !p.disposed) p.frame();
    });
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context), size = MediaQuery.sizeOf(context), pad = MediaQuery.paddingOf(context), st = p.state, arrived = st.status == NavStatus.arrived;
    p.viewport = size;
    return Stack(children: [
      if (p.following && !arrived)
        Positioned(
          left: size.width / 2 - 29, top: size.height * p.anchorY - 29,
          child: IgnorePointer(
            child: Transform(
              alignment: Alignment.center,
              transform: Matrix4.identity()..rotateX(p.tilt * 3.14159 / 180 * 0.8)..rotateZ(p.puckBearing * 3.14159 / 180),
              child: CustomPaint(size: const Size(58, 58), painter: _Puck(navVehicleFor(app.settings.navVehicle, p.session.mode))),
            ),
          ),
        ),
      Positioned(top: pad.top + 8, left: 10, right: 10, child: Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 560), child: _Banner(p)))),
      // 由下往上排：面板變高（例如多一行說明）時，上面的東西跟著往上移
      Positioned(
        left: 0, right: 0, bottom: 0,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          if (!arrived)
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 0, 12, 6),
              child: Row(crossAxisAlignment: CrossAxisAlignment.end, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                _Speed(p),
                Column(children: [
                  GlassButton(icon: app.settings.voice ? Icons.volume_up : Icons.volume_off, label: app.settings.voice ? '關閉語音' : '開啟語音', onPressed: () {
                    final on = !app.settings.voice;
                    app.settings.setVoice(on);
                    on ? app.voice.say(const Announcement('語音已開啟', 3, 'voice-on')) : app.voice.stop();
                  }),
                  const SizedBox(height: 10),
                  GlassButton(icon: app.settings.headingUp ? Icons.navigation : Icons.explore, label: app.settings.headingUp ? '改成北方朝上' : '改成車頭朝上', onPressed: () => p.setHeadingUp(!app.settings.headingUp)),
                  const SizedBox(height: 10),
                  if (p.following) GlassButton(icon: Icons.route, label: '看整條路線', onPressed: p.overview) else GlassButton(icon: Icons.my_location, label: '回到目前位置', active: true, onPressed: p.recenter),
                ]),
              ]),
            ),
          const Padding(padding: EdgeInsets.fromLTRB(8, 0, 8, 4), child: Attribution()),
          _Bottom(p),
        ]),
      ),
    ]);
  }
}

class _Puck extends CustomPainter {
  const _Puck(this.kind);
  final String kind;
  @override
  void paint(Canvas c, Size s) => MapIcons.drawVehicle(c, s, kind);
  @override
  bool shouldRepaint(_Puck old) => old.kind != kind;
}

class _Banner extends StatelessWidget {
  const _Banner(this.p);
  final NavPanel p;
  @override
  Widget build(BuildContext context) {
    final st = p.state, c = AppColors.of(context), next = st.next, after = st.after;
    final (Color bg, Color fg) = switch (st.status) {
      NavStatus.offroute || NavStatus.rerouting => (c.glassAlert, Colors.white),
      _ => (c.glassBar, c.onNavBanner),
    };
    Widget line(IconData icon, String title, [String? sub]) => Row(children: [
          Icon(icon, size: 40, color: fg),
          const SizedBox(width: 14),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: TextStyle(color: fg, fontSize: 21, fontWeight: FontWeight.w700)), if (sub != null) Text(sub, style: TextStyle(color: fg, fontSize: 15))])),
        ]);
    final Widget body = switch (st.status) {
      NavStatus.arrived => line(Icons.flag, '已抵達目的地', p.session.destination.name),
      NavStatus.rerouting => line(Icons.sync, '偏離路線，正在重新規劃…'),
      NavStatus.offroute => line(Icons.wrong_location, '已偏離路線', p.session.rerouteError ?? '稍後會自動重新規劃'),
      _ when next == null => line(Icons.straight, '沿路線行駛'),
      _ => Row(children: [
          Icon(maneuverIcon(next.step), size: 52, color: fg),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(fmtDist(st.distToNext), style: TextStyle(color: fg, fontSize: 28, height: 1.15, fontWeight: FontWeight.w800)),
              Text(next.step.road.isEmpty ? maneuverText(next.step) : '${maneuverText(next.step)}　${next.step.road}', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(color: fg, fontSize: 18, fontWeight: FontWeight.w600)),
            ]),
          ),
        ]),
    };
    // 兩個動作很近時先預告下一個
    final close = st.status == NavStatus.navigating && next != null && after != null && after.dist - next.dist < 250;
    return Semantics(
      liveRegion: true,
      child: Glass(
        color: bg, solid: bg.withValues(alpha: 1),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            body,
            if (st.status == NavStatus.navigating && next?.step.lanes != null && st.distToNext <= math.max(500, (st.speed ?? 0) * 30)) Padding(padding: const EdgeInsets.only(top: 10), child: LaneRow(next!.step.lanes!, color: fg)),
            if (close) Padding(padding: const EdgeInsets.only(top: 8), child: Row(children: [Text('接著 ', style: TextStyle(color: fg, fontSize: 15)), Icon(maneuverIcon(after.step), size: 22, color: fg), Text(' ${maneuverText(after.step)}', style: TextStyle(color: fg, fontSize: 15))])),
            if (p.session.gpsLost && st.status != NavStatus.arrived)
              Padding(padding: const EdgeInsets.only(top: 8), child: Row(children: [Icon(Icons.gps_off, size: 20, color: fg), const SizedBox(width: 8), Expanded(child: Text('GPS 訊號中斷，顯示的是最後的位置', style: TextStyle(color: fg, fontSize: 15)))])),
          ]),
        ),
      ),
    );
  }
}

class _Speed extends StatelessWidget {
  const _Speed(this.p);
  final NavPanel p;
  @override
  Widget build(BuildContext context) {
    final c = AppColors.of(context), v = p.session.speedKmh, limit = p.session.route.limitAt(p.state.seg)?.kmh, over = p.session.overSpeed;
    final driving = const {'car', 'moto', 'heavy'}.contains(p.session.mode);
    return Column(children: [
      if (driving && limit != null)
        Semantics(
          label: '速限 $limit 公里',
          child: Container(
            width: 50, height: 50, margin: const EdgeInsets.only(bottom: 8), alignment: Alignment.center,
            decoration: BoxDecoration(color: Colors.white, shape: BoxShape.circle, border: Border.all(color: const Color(0xffd32f2f), width: 5)),
            child: ExcludeSemantics(child: Text('$limit', textScaler: TextScaler.noScaling, style: const TextStyle(color: Colors.black, fontSize: 18, fontWeight: FontWeight.w800))),
          ),
        ),
      Glass(
        color: over ? c.glassEnd : null, solid: over ? c.glassEnd.withValues(alpha: 1) : null, radius: 22,
        child: SizedBox(
          width: 68, height: 68,
          child: Semantics(
            label: v == null ? '目前沒有速度' : '時速 $v 公里${over ? '，超速' : ''}',
            child: ExcludeSemantics(
              child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                Text(v == null ? '--' : '$v', textScaler: TextScaler.noScaling, style: TextStyle(fontSize: 26, height: 1.1, fontWeight: FontWeight.w800, color: over ? Colors.white : c.onGlass)),
                Text(over ? '超速' : 'km/h', textScaler: TextScaler.noScaling, style: TextStyle(fontSize: 12, color: over ? Colors.white : c.onGlass2)),
              ]),
            ),
          ),
        ),
      ),
    ]);
  }
}

class _Bottom extends StatelessWidget {
  const _Bottom(this.p);
  final NavPanel p;

  Future<void> _end(BuildContext context) async {
    final app = AppScope.read(context);
    if (p.state.status != NavStatus.arrived) {
      final yes = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(title: const Text('結束導航？'), actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('繼續導航')), FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('結束'))]),
      );
      if (yes != true || p.disposed) return;
      app.pop();
    } else {
      app.closeAll();
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), c = AppColors.of(context), st = p.state, arrived = st.status == NavStatus.arrived, bottom = MediaQuery.paddingOf(context).bottom, app = AppScope.of(context);
    return Padding(
      padding: EdgeInsets.fromLTRB(10, 0, 10, bottom + 8),
      child: Glass(
        padding: const EdgeInsets.fromLTRB(20, 14, 14, 14),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          if (app.settings.voice && app.voice.unavailable != null && !arrived) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(app.voice.unavailable!, style: TextStyle(color: c.onGlass, fontWeight: FontWeight.w600))),
          Row(children: [
            Expanded(
              child: arrived
                  ? Text('導航已結束', style: t.textTheme.titleLarge?.copyWith(color: c.onGlass))
                  : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${fmtClock(DateTime.fromMillisecondsSinceEpoch(st.etaMs.round(), isUtc: true))} 抵達', style: t.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700, color: c.onGlass)),
                      Text('${fmtDuration(st.remainingS)}・${fmtDist(st.remainingM)}${st.stale ? '（訊號中斷前）' : ''}', style: t.textTheme.bodyLarge?.copyWith(color: c.onGlass2)),
                    ]),
            ),
            arrived ? FilledButton(onPressed: () => _end(context), child: const Text('完成')) : FilledButton(style: FilledButton.styleFrom(backgroundColor: c.glassEnd, foregroundColor: Colors.white, shape: const StadiumBorder(), padding: const EdgeInsets.symmetric(horizontal: 26)), onPressed: () => _end(context), child: const Text('結束')),
          ]),
        ]),
      ),
    );
  }
}
