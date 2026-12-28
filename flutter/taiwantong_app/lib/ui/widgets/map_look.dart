// 設定頁：選地圖樣式與標記外形（小圖直接用真正的配色與畫法）
import 'package:flutter/material.dart';

import '../../data/settings.dart';
import '../../map/map_icons.dart';
import '../../map/map_palettes.g.dart';
import '../../map/map_style.dart';
import '../../map/vehicles.g.dart';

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

/// 導航中代表自己的圖標；種類多，橫向捲動。
class VehiclePicker extends StatelessWidget {
  const VehiclePicker({super.key, required this.settings});
  final AppSettings settings;
  @override
  Widget build(BuildContext context) {
    final now = vehicleArt.containsKey(settings.navVehicle) ? settings.navVehicle : 'auto';
    Widget item(String k, String label, Widget child) => Padding(padding: const EdgeInsets.only(right: 8), child: SizedBox(width: 92, child: _Option(label: label, selected: now == k, onTap: () => settings.setNavVehicle(k), child: Center(child: child))));
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal, padding: const EdgeInsets.fromLTRB(20, 0, 12, 8),
      child: Row(children: [
        item('auto', '依交通方式', const Icon(Icons.swap_horiz_rounded, size: 32)),
        for (final MapEntry(key: k, value: v) in vehicleArt.entries) item(k, v.label, CustomPaint(size: const Size(46, 46), painter: _Vehicle(k))),
      ]),
    );
  }
}

class _Vehicle extends CustomPainter {
  const _Vehicle(this.kind);
  final String kind;
  @override
  void paint(Canvas c, Size s) => MapIcons.drawVehicle(c, s, kind);
  @override
  bool shouldRepaint(_Vehicle old) => old.kind != kind;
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
