// 轉彎圖示與文字（路線規劃的逐步指示、導航畫面共用）
import 'package:flutter/material.dart';

import '../../core/geo.dart';
import '../../core/highway.dart';
import '../../core/nav_route.dart';
import '../../core/voice.dart';
import '../format.dart';
import 'tw_icon.dart';

double distanceOf(NavRoute r, int seg) => distanceM(r.coords[seg], r.coords[seg + 1]);

String maneuverIcon(NavStep s) {
  final left = s.dir == 'left';
  if (s.isExit) return left ? 't_exit_left' : 't_exit_right';
  if (s.merge) return 't_merge';
  return switch (s.type) {
    'start' => 'from', 'arrive' => 'flag', 'waypoint' => 'pin', 'ferry' => 't_ferry',
    'uturn' => s.dir == 'right' ? 't_uturn_right' : 't_uturn', 'sharp' => left ? 't_sharp_left' : 't_sharp_right',
    'slight' => left ? 't_slight_left' : 't_slight_right', 'turn' => left ? 't_left' : 't_right', _ => 't_straight',
  };
}

String maneuverText(NavStep s) => s.type == 'start' ? '出發' : VoiceText.action(s);

/// 步驟的主要文字；出口的路名寫在路標上，這裡不重複。
String maneuverTitle(NavStep s) => s.type != 'arrive' && (s.road.isEmpty || s.isExit) ? maneuverText(s) : [maneuverText(s), s.road].where((x) => x.isNotEmpty).join('　');

/// 路標：出口編號、名稱、路線編號、方向（綠底白字，對比 6:1 以上）。
class SignPlate extends StatelessWidget {
  const SignPlate(this.step, {super.key});
  final NavStep step;
  static const green = Color(0xff0b6b3a);
  @override
  Widget build(BuildContext context) {
    const w = TextStyle(color: Colors.white, fontSize: 15, height: 1.3, fontWeight: FontWeight.w600);
    Widget box(String t, {bool solid = false}) => Container(
          padding: const EdgeInsets.symmetric(horizontal: 7),
          decoration: BoxDecoration(color: solid ? Colors.white : null, border: solid ? null : Border.all(color: Colors.white, width: 1.5), borderRadius: BorderRadius.circular(6)),
          child: Text(t, style: w.copyWith(color: solid ? green : Colors.white)),
        );
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(color: green, borderRadius: BorderRadius.circular(10)),
      child: Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
        if (step.exitRef.isNotEmpty) box('出口 ${step.exitRef}', solid: true),
        if (step.exitName.isNotEmpty) Text(step.exitName, style: w),
        for (final r in step.refs) box(r),
        if (step.to.isNotEmpty) Text('往 ${step.to.join('・')}', style: w),
      ]),
    );
  }
}

/// 前方的一個出口或服務區。
class HighwayRow extends StatelessWidget {
  const HighwayRow(this.item, {super.key, required this.color, required this.color2});
  final HighwayAhead item;
  final Color color, color2;
  @override
  Widget build(BuildContext context) {
    final x = item.point, sub = x.take ? '從這裡下去' : x.to.isEmpty ? '' : '往 ${x.to.join('・')}', d = fmtDist(item.left);
    return Semantics(
      label: [x.isService || x.ref.isEmpty ? '' : '出口 ${x.ref}', x.name, sub, d].where((t) => t.isNotEmpty).join('，'), excludeSemantics: true,
      child: Container(
        constraints: const BoxConstraints(minHeight: 44), padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 3),
        decoration: BoxDecoration(color: x.take ? SignPlate.green.withValues(alpha: 0.22) : null, border: Border(top: BorderSide(color: color.withValues(alpha: 0.14)))),
        child: Row(children: [
          Container(
            constraints: const BoxConstraints(minWidth: 52), padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), alignment: Alignment.center,
            decoration: BoxDecoration(color: x.isService ? const Color(0xff1558c8) : SignPlate.green, borderRadius: BorderRadius.circular(7)),
            child: Text(x.badge, style: TextStyle(color: Colors.white, fontSize: x.isService ? 12 : 14, height: 1.4, fontWeight: FontWeight.w700)),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(x.name.isEmpty ? '出口' : x.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: color, fontSize: 15, height: 1.25, fontWeight: FontWeight.w600)),
              if (sub.isNotEmpty) Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: color2, fontSize: 12, height: 1.25)),
            ]),
          ),
          const SizedBox(width: 8),
          Text(d, style: TextStyle(color: color, fontSize: 15, fontWeight: FontWeight.w700)),
        ]),
      ),
    );
  }
}

class StepTile extends StatelessWidget {
  const StepTile(this.step, {super.key, this.distance, this.current = false});
  final NavStep step;

  /// 右邊顯示的距離；沒給＝與上一步的距離。
  final double? distance;
  final bool current;
  @override
  Widget build(BuildContext context) => ListTile(
        dense: true, selected: current, leading: TwIcon(maneuverIcon(step)), title: Text(maneuverTitle(step)),
        subtitle: step.hasSign
            ? Padding(padding: const EdgeInsets.only(top: 4), child: Align(alignment: Alignment.centerLeft, child: SignPlate(step)))
            : VoiceText.side(step).isEmpty ? null : Text(VoiceText.side(step)),
        trailing: (distance ?? step.distanceFromPrevM) > 0 ? Text(fmtDist(distance ?? step.distanceFromPrevM)) : null,
      );
}
