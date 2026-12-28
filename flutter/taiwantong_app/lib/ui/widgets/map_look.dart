// 設定頁：選地圖樣式與標記外形（小圖直接用真正的配色與畫法）
import 'package:flutter/material.dart';

import '../../data/settings.dart';
import '../../map/map_icons.dart';
import '../../map/map_palettes.g.dart';
import '../../map/map_style.dart';

Color _c(String hex) => Color(int.parse(hex.substring(1), radix: 16) | 0xff000000);

class MapStylePicker extends StatelessWidget {
  const MapStylePicker({super.key, required this.settings});
  final AppSettings settings;
  @override
  Widget build(BuildContext context) {
    final auto = resolveMapStyle('auto', dark: Theme.of(context).brightness == Brightness.dark), now = mapPalettes.containsKey(settings.mapStyle) ? settings.mapStyle : 'auto';
    return _Grid(children: [
      _Option(label: '跟隨外觀', selected: now == 'auto', onTap: () => settings.setMapStyle('auto'), child: CustomPaint(painter: _Swatch(mapPalettes[auto]!))),
      for (final MapEntry(key: k, value: p) in mapPalettes.entries) _Option(label: p.label, selected: now == k, onTap: () => settings.setMapStyle(k), child: CustomPaint(painter: _Swatch(p))),
    ]);
  }
}

class MarkerShapePicker extends StatelessWidget {
  const MarkerShapePicker({super.key, required this.settings});
  final AppSettings settings;
  @override
  Widget build(BuildContext context) => _Grid(children: [
        for (final s in MarkerShape.values)
          _Option(label: s.label, selected: (MarkerShape.values.asNameMap()[settings.markerShape] ?? MarkerShape.pin) == s, onTap: () => settings.setMarkerShape(s.name), child: Center(child: CustomPaint(size: MapIcons.smallSize, painter: _Pin(s)))),
      ]);
}

class _Grid extends StatelessWidget {
  const _Grid({required this.children});
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: LayoutBuilder(builder: (_, box) {
          final n = (box.maxWidth / 130).floor().clamp(3, 6), w = (box.maxWidth - 8 * (n - 1)) / n;
          return Wrap(spacing: 8, runSpacing: 8, children: [for (final c in children) SizedBox(width: w, child: c)]);
        }),
      );
}

class _Option extends StatelessWidget {
  const _Option({required this.label, required this.selected, required this.onTap, required this.child});
  final String label;
  final bool selected;
  final VoidCallback onTap;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Semantics(
      button: true, selected: selected, inMutuallyExclusiveGroup: true,
      child: Material(
        color: cs.surfaceContainerHighest,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: selected ? cs.primary : Colors.transparent, width: 2)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(6),
            child: Column(children: [
              ClipRRect(borderRadius: BorderRadius.circular(7), child: SizedBox(height: 48, width: double.infinity, child: child)),
              const SizedBox(height: 6),
              Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, fontWeight: selected ? FontWeight.w700 : FontWeight.w500)),
            ]),
          ),
        ),
      ),
    );
  }
}

class _Pin extends CustomPainter {
  const _Pin(this.shape);
  final MarkerShape shape;
  @override
  void paint(Canvas c, Size s) => MapIcons.drawMarker(c, s, 'food', shape);
  @override
  bool shouldRepaint(_Pin old) => old.shape != shape;
}

class _Swatch extends CustomPainter {
  const _Swatch(this.p);
  final MapPalette p;
  @override
  void paint(Canvas c, Size s) {
    final w = s.width, h = s.height;
    void road(Offset a, Offset b, double width, String color) => c
      ..drawLine(a, b, Paint()..color = _c(p.casing)..strokeWidth = width + 2)
      ..drawLine(a, b, Paint()..color = _c(color)..strokeWidth = width);
    c
      ..drawRect(Offset.zero & s, Paint()..color = _c(p.land))
      ..drawPath(Path()..addPolygon([Offset.zero, Offset(w * 0.3, 0), Offset(w * 0.12, h), Offset(0, h)], true), Paint()..color = _c(p.water))
      ..drawPath(Path()..addPolygon([Offset(w * 0.7, 0), Offset(w, 0), Offset(w, h * 0.42), Offset(w * 0.64, h * 0.42)], true), Paint()..color = _c(p.green[1]));
    road(Offset(0, h * 0.72), Offset(w, h * 0.34), 3, p.roadDefault);
    road(Offset(w * 0.25, h), Offset(w * 0.9, 0), 6, p.roads['motorway']!);
  }

  @override
  bool shouldRepaint(_Swatch old) => old.p != p;
}
