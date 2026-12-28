// 車道級導航：由左到右的車道，可走的亮起來。只有車道數時不知道標線方向，畫虛線並標明推估
import 'package:flutter/material.dart';

import '../../core/nav_route.dart';
import '../../map/vector_path.dart';
import '../../map/vehicles.g.dart';

class LaneRow extends StatelessWidget {
  const LaneRow(this.guide, {super.key, required this.color});
  final LaneGuide guide;
  final Color color;
  @override
  Widget build(BuildContext context) => Semantics(
        label: guide.label,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(color: const Color(0x3d000000), borderRadius: BorderRadius.circular(16)),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              for (final (i, l) in guide.lanes.indexed)
                Flexible(
                  child: Container(
                    constraints: const BoxConstraints(maxWidth: 38), height: 40, margin: EdgeInsets.only(left: i == 0 ? 0 : 4),
                    decoration: BoxDecoration(color: l.ok ? Colors.white : null, borderRadius: BorderRadius.circular(12)),
                    child: CustomPaint(size: const Size(38, 40), painter: _Lane(l, l.ok ? const Color(0xff0b2e66) : color.withValues(alpha: 0.62))),
                  ),
                ),
            ]),
          ),
          if (guide.note.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: ExcludeSemantics(child: Text(guide.note, style: TextStyle(color: color, fontSize: 14, fontWeight: FontWeight.w600)))),
        ]),
      );
}

class _Lane extends CustomPainter {
  const _Lane(this.lane, this.color);
  final Lane lane;
  final Color color;
  @override
  void paint(Canvas c, Size s) {
    final k = (s.width < 30 ? s.width : 30) / 24, dirs = lane.dirs.isEmpty ? [lane.use ?? 'unknown'] : lane.dirs;
    void draw(String d, double alpha) => c.drawPath(
          vectorPath(laneGlyphs[switch (d) { 'merge_to_left' => 'slight_left', 'merge_to_right' => 'slight_right', _ => d }] ?? laneGlyphs['unknown']!),
          Paint()
            ..color = color.withValues(alpha: color.a * alpha)
            ..style = PaintingStyle.stroke
            ..strokeWidth = 2.6
            ..strokeCap = StrokeCap.round
            ..strokeJoin = StrokeJoin.round,
        );
    c
      ..save()
      ..translate(s.width / 2 - 12 * k, s.height / 2 - 12 * k)
      ..scale(k);
    for (final d in dirs) {
      if (d != lane.use) draw(d, lane.use == null ? 1 : 0.38);
    }
    if (lane.use != null) draw(lane.use!, 1);
    c.restore();
  }

  @override
  bool shouldRepaint(_Lane old) => old.lane != lane || old.color != color;
}
