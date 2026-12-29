// 轉彎圖示與文字（路線規劃的逐步指示、導航畫面共用）
import 'package:flutter/material.dart';

import '../../core/geo.dart';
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
