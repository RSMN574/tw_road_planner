// 轉彎圖示與文字（路線規劃的逐步指示、導航畫面共用）
import 'package:flutter/material.dart';

import '../../core/geo.dart';
import '../../core/nav_route.dart';
import '../../core/voice.dart';
import '../format.dart';

double distanceOf(NavRoute r, int seg) => distanceM(r.coords[seg], r.coords[seg + 1]);

IconData maneuverIcon(NavStep s) {
  final left = s.dir == 'left';
  return switch (s.type) {
    'start' => Icons.trip_origin, 'arrive' => Icons.flag, 'waypoint' => Icons.place, 'ferry' => Icons.directions_boat,
    'uturn' => left ? Icons.u_turn_left : Icons.u_turn_right, 'sharp' => left ? Icons.turn_sharp_left : Icons.turn_sharp_right,
    'slight' => left ? Icons.turn_slight_left : Icons.turn_slight_right, 'turn' => left ? Icons.turn_left : Icons.turn_right, _ => Icons.straight,
  };
}

String maneuverText(NavStep s) => s.type == 'start' ? '出發' : VoiceText.action(s);

class StepTile extends StatelessWidget {
  const StepTile(this.step, {super.key});
  final NavStep step;
  @override
  Widget build(BuildContext context) => ListTile(
        dense: true, leading: Icon(maneuverIcon(step)), title: Text(step.road.isEmpty ? maneuverText(step) : '${maneuverText(step)}　${step.road}'),
        trailing: step.distanceFromPrevM > 0 ? Text(fmtDist(step.distanceFromPrevM)) : null,
      );
}
