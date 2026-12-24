// MapLibre 樣式（淺色、深色）。底圖圖層對應 server/osm/mvt.mjs；配色與網頁版 js/basemap.js、js/osm.js 一致
import 'dart:convert';
import 'dart:io' show Platform;

import '../theme/app_theme.dart';

/// App 自己畫在地圖上的資料來源（一開始是空的，由 MapHandle.setData 更新）。
abstract final class MapSources {
  static const alternatives = 'app-alt', route = 'app-route', done = 'app-done', legs = 'app-legs', points = 'app-points', stops = 'app-stops', buses = 'app-buses', pins = 'app-pins', me = 'app-me';
  static const all = [alternatives, route, done, legs, points, stops, buses, pins, me];
}

String _hex(int argb) => '#${(argb & 0xffffff).toRadixString(16).padLeft(6, '0')}';

class _Pal {
  const _Pal({
    required this.sea, required this.land, required this.water, required this.river, required this.green, required this.rail, required this.railDash, required this.subway, required this.admin4, required this.admin7,
    required this.place, required this.station, required this.landmark, required this.halo, required this.casing, required this.arrow, required this.roadLabel, required this.building, required this.roads, required this.roadDefault,
  });
  final String sea, land, water, river, rail, railDash, subway, admin4, admin7, station, landmark, halo, casing, arrow, roadLabel, building, roadDefault;
  final List<String> green; // sub 0～9
  final List<String> place; // rank 0～6
  final Map<String, String> roads;
}

const _light = _Pal(
  sea: '#AAD3DF', land: '#F2EFE9', water: '#AAD3DF', river: '#8CC4D6', green: ['#D5EDC4', '#CDEBB8', '#ADD19E', '#D5EDC4', '#EEF0D5', '#D1E0C3', '#F5E9C6', '#C9E1D6', '#C3E6B1', '#B9DBA6'],
  rail: '#8A8A8A', railDash: '#FFFFFF', subway: '#7B5BA6', admin4: '#9C7FB8', admin7: '#B9A6CC', place: ['#333333', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777'],
  station: '#1A5FB4', landmark: '#6B4E16', halo: '#FFFFFF', casing: '#CBD5E1', arrow: '#64748B', roadLabel: '#475569', building: '#DAD2C5', roadDefault: '#FFFFFF',
  roads: {
    'motorway': '#F59E0B', 'trunk': '#FB923C', 'primary': '#FCD34D', 'secondary': '#FDE68A', 'motorway_link': '#F59E0B', 'trunk_link': '#FB923C', 'primary_link': '#FCD34D', 'secondary_link': '#FDE68A',
    'living_street': '#F1F5F9', 'busway': '#BFDBFE', 'track': '#D6B38A', 'pedestrian': '#E2E8F0', 'footway': '#FCA5A5', 'path': '#A8A29E', 'steps': '#F87171', 'cycleway': '#60A5FA', 'bridleway': '#A8A29E', 'corridor': '#CBD5E1', 'ferry': '#38BDF8', 'pier_link': '#94A3B8',
  },
);
const _dark = _Pal(
  sea: '#0F2B3A', land: '#1B1E24', water: '#123448', river: '#1D4A63', green: ['#20321F', '#1E3322', '#1A2E1F', '#20321F', '#252A1E', '#212C22', '#2E2A1E', '#1C2E2A', '#1F3420', '#1A2F1E'],
  rail: '#6C717A', railDash: '#2A2F38', subway: '#9C7CD0', admin4: '#7E6A99', admin7: '#5C5070', place: ['#E3E6EA', '#E8EAED', '#D6D9DE', '#C4C9D0', '#AEB4BC', '#9AA0A6', '#8A9097'],
  station: '#8AB4F8', landmark: '#D9B97A', halo: '#151922', casing: '#232833', arrow: '#9AA0A6', roadLabel: '#C4C9D0', building: '#2E343F', roadDefault: '#3D4452',
  roads: {
    'motorway': '#C98A2B', 'trunk': '#B9772F', 'primary': '#8F7A3A', 'secondary': '#6F6A48', 'tertiary': '#4A5263', 'motorway_link': '#A8752B', 'trunk_link': '#9A6630', 'primary_link': '#7A6A36', 'secondary_link': '#5F5C44', 'tertiary_link': '#434B5A',
    'unclassified': '#424A59', 'living_street': '#363C48', 'busway': '#2F4A6E', 'service': '#343A46', 'track': '#5B4A36', 'pedestrian': '#3A404C', 'footway': '#7A4A4A', 'path': '#5A5550', 'steps': '#8A4646', 'cycleway': '#3A5F8F', 'bridleway': '#5A5550', 'corridor': '#444A55', 'ferry': '#3B7FA3', 'pier_link': '#4A5260',
  },
);

/// 道路寬度：低縮放用像素（w）、高縮放用公尺（m）。
const _roadW = <String, (double w, double m)>{
  'motorway': (3.2, 11), 'trunk': (2.8, 10), 'primary': (2.4, 10), 'secondary': (2.0, 8), 'tertiary': (1.8, 7), 'motorway_link': (1.6, 5), 'trunk_link': (1.5, 5), 'primary_link': (1.4, 5), 'secondary_link': (1.3, 5), 'tertiary_link': (1.2, 4.5),
  'unclassified': (1.4, 6), 'residential': (1.3, 5), 'road': (1.2, 5), 'living_street': (1.2, 4), 'busway': (1.2, 4), 'service': (0.9, 3.5), 'escape': (0.9, 4), 'pedestrian': (1.1, 5),
};
const _minor = ['track', 'path', 'footway', 'steps', 'cycleway', 'bridleway', 'corridor', 'ferry', 'pier_link'];
const _order = ['service', 'escape', 'pedestrian', 'living_street', 'road', 'residential', 'unclassified', 'busway', 'tertiary_link', 'secondary_link', 'primary_link', 'trunk_link', 'motorway_link', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'];

List<Object> _match(String prop, Map<Object, Object> m, Object other) => ['match', ['get', prop], for (final e in m.entries) ...[e.key, e.value], other];

/// 緯度 24° 附近、512 像素圖磚：z18 時 1 公尺約 3.66 像素。
Object _width({double extra = 0}) => [
      'interpolate', ['exponential', 1.6], ['zoom'],
      5, _match('class', {for (final e in _roadW.entries) e.key: e.value.$1 * 0.35 + extra * 0.4}, 0.3),
      10, _match('class', {for (final e in _roadW.entries) e.key: e.value.$1 * 0.8 + extra * 0.7}, 0.6),
      14, _match('class', {for (final e in _roadW.entries) e.key: e.value.$1 * 1.7 + extra}, 1.4),
      18, _match('class', {for (final e in _roadW.entries) e.key: e.value.$2 * 3.4 + extra * 1.5}, 12),
      20, _match('class', {for (final e in _roadW.entries) e.key: e.value.$2 * 13 + extra * 2}, 48),
    ];

String get _assetRoot => Platform.isIOS ? 'asset://Frameworks/App.framework/flutter_assets' : 'asset://flutter_assets';

String buildMapStyle({required String tiles, required bool dark, bool buildings3d = true, int revision = 0}) {
  final p = dark ? _dark : _light, c = dark ? AppColors.dark : AppColors.light;
  const src = 'osm', font = ['roboto'];
  final route = _hex(c.route.toARGB32()), routeCase = _hex(c.routeCasing.toARGB32()), alt = _hex(c.routeAlt.toARGB32()), done = _hex(c.routeDone.toARGB32());
  const round = {'line-cap': 'round', 'line-join': 'round'};
  Map<String, Object> layer(String id, String type, String sl, {Object? filter, Map<String, Object> layout = const {}, Map<String, Object> paint = const {}, double? min, double? max}) =>
      {'id': id, 'type': type, 'source': src, 'source-layer': sl, 'filter': ?filter, 'layout': layout, 'paint': paint, 'minzoom': ?min, 'maxzoom': ?max};
  Map<String, Object> app(String id, String type, String source, {Object? filter, Map<String, Object> layout = const {}, Map<String, Object> paint = const {}, double? min}) =>
      {'id': id, 'type': type, 'source': source, 'filter': ?filter, 'layout': layout, 'paint': paint, 'minzoom': ?min};
  Object zoomW(double z1, double w1, double z2, double w2) => ['interpolate', ['linear'], ['zoom'], z1, w1, z2, w2];
  final flow = ['match', ['get', 'level'], 2, _hex(c.slow.toARGB32()), 3, _hex(c.jam.toARGB32()), 4, _hex(c.jam.toARGB32()), route];

  return jsonEncode({
    'version': 8, 'name': 'taiwantong-${dark ? 'dark' : 'light'}-$revision', 'glyphs': '$_assetRoot/assets/glyphs/{fontstack}/{range}.pbf',
    'sources': {
      src: {'type': 'vector', 'tiles': [tiles], 'minzoom': 5, 'maxzoom': 16, 'bounds': [117.5, 21.0, 123.5, 26.8], 'attribution': '© OpenStreetMap contributors'},
      for (final s in MapSources.all) s: {'type': 'geojson', 'data': {'type': 'FeatureCollection', 'features': <Object>[]}},
    },
    'layers': [
      {'id': 'sea', 'type': 'background', 'paint': {'background-color': p.sea}},
      layer('land', 'fill', 'land', paint: {'fill-color': p.land, 'fill-antialias': false}),
      layer('green', 'fill', 'green', paint: {'fill-color': _match('sub', {for (var i = 1; i < 10; i++) i: p.green[i]}, p.green[0]), 'fill-antialias': false}),
      layer('water', 'fill', 'water', paint: {'fill-color': p.water}),
      layer('river', 'line', 'river', layout: round, paint: {'line-color': p.river, 'line-width': zoomW(8, 0.8, 16, 3)}),
      layer('coast', 'line', 'coast', paint: {'line-color': p.river, 'line-width': 1}),
      layer('admin7', 'line', 'admin', filter: ['>', ['get', 'level'], 4], paint: {'line-color': p.admin7, 'line-width': 1, 'line-dasharray': [4, 3]}),
      layer('admin4', 'line', 'admin', filter: ['<=', ['get', 'level'], 4], paint: {'line-color': p.admin4, 'line-width': 1.8, 'line-dasharray': [5, 2, 1, 2]}),
      layer('road-minor', 'line', 'road', filter: ['in', ['get', 'class'], ['literal', _minor]], paint: {'line-color': _match('class', {for (final k in _minor) k: p.roads[k]!}, p.roadDefault), 'line-width': zoomW(12, 0.7, 18, 4), 'line-dasharray': [3, 2]}),
      layer('road-casing', 'line', 'road', min: 10, filter: ['!', ['in', ['get', 'class'], ['literal', _minor]]], layout: round, paint: {'line-color': p.casing, 'line-width': _width(extra: 1.6)}),
      layer('road', 'line', 'road', filter: ['!', ['in', ['get', 'class'], ['literal', _minor]]],
          layout: {...round, 'line-sort-key': _match('class', {for (var i = 0; i < _order.length; i++) _order[i]: i}, 0)},
          paint: {'line-color': _match('class', {for (final e in p.roads.entries) if (!_minor.contains(e.key)) e.key: e.value}, p.roadDefault), 'line-width': _width()}),
      layer('rail', 'line', 'rail', filter: ['all', ['<', ['get', 'sub'], 3], ['!', ['has', 'color']]], paint: {'line-color': p.rail, 'line-width': zoomW(8, 1.6, 16, 5)}),
      layer('rail-dash', 'line', 'rail', filter: ['all', ['<', ['get', 'sub'], 3], ['!', ['has', 'color']]], paint: {'line-color': p.railDash, 'line-width': zoomW(8, 0.6, 16, 3), 'line-dasharray': [3, 3]}),
      layer('metro', 'line', 'rail', filter: ['any', ['>=', ['get', 'sub'], 3], ['has', 'color']], layout: round, paint: {'line-color': ['to-color', ['get', 'color'], p.subway], 'line-width': zoomW(9, 1.6, 16, 4), 'line-opacity': ['match', ['get', 'tunnel'], 1, 0.7, 1]}),
      if (buildings3d)
        layer('building', 'fill-extrusion', 'building', min: 14.5, paint: {
          'fill-extrusion-color': p.building, 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-base': ['get', 'min_height'], 'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.3, 0.75],
        })
      else
        layer('building', 'fill', 'building', min: 14.5, paint: {'fill-color': p.building, 'fill-opacity': 0.8}),
      // ---- 路線 ----
      app('alt-casing', 'line', MapSources.alternatives, layout: round, paint: {'line-color': p.halo, 'line-width': zoomW(8, 6, 16, 11)}),
      app('alt-line', 'line', MapSources.alternatives, layout: round, paint: {'line-color': alt, 'line-width': zoomW(8, 3.5, 16, 7)}),
      app('route-casing', 'line', MapSources.route, layout: round, paint: {'line-color': routeCase, 'line-width': zoomW(8, 6.5, 17, 15)}),
      app('route-line', 'line', MapSources.route, layout: round, paint: {'line-color': flow, 'line-width': zoomW(8, 4.5, 17, 11)}),
      app('route-done', 'line', MapSources.done, layout: round, paint: {'line-color': done, 'line-width': zoomW(8, 6.5, 17, 15)}),
      app('legs-casing', 'line', MapSources.legs, filter: ['==', ['get', 'dash'], 0], layout: round, paint: {'line-color': p.halo, 'line-width': zoomW(8, 6, 16, 10)}),
      app('legs-ride', 'line', MapSources.legs, filter: ['==', ['get', 'dash'], 0], layout: round, paint: {'line-color': ['get', 'color'], 'line-width': zoomW(8, 4, 16, 7)}),
      app('legs-walk', 'line', MapSources.legs, filter: ['==', ['get', 'dash'], 1], layout: round, paint: {'line-color': ['get', 'color'], 'line-width': zoomW(8, 3, 16, 5), 'line-dasharray': [0.1, 1.8]}),
      // ---- 文字 ----
      layer('road-label', 'symbol', 'road', min: 12, filter: ['has', 'name'],
          layout: {
            'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': font, 'text-size': zoomW(12, 10, 17, 14), 'symbol-spacing': 320, 'text-max-angle': 35, 'text-padding': 6,
            'symbol-sort-key': _match('class', {for (var i = 0; i < _order.length; i++) _order[i]: _order.length - i}, 30),
          },
          paint: {'text-color': p.roadLabel, 'text-halo-color': p.halo, 'text-halo-width': 1.4}),
      app('point', 'circle', MapSources.points, paint: {'circle-radius': 4.5, 'circle-color': '#ffffff', 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 2.5}),
      app('point-label', 'symbol', MapSources.points, min: 11, filter: ['has', 'name'],
          layout: {'text-field': ['get', 'name'], 'text-font': font, 'text-size': 12, 'text-anchor': 'left', 'text-offset': [0.8, 0], 'text-max-width': 12}, paint: {'text-color': p.place[1], 'text-halo-color': p.halo, 'text-halo-width': 1.6}),
      layer('place-landmark', 'symbol', 'place', min: 14, filter: ['==', ['get', 'kind'], 'landmark'],
          layout: {'text-field': ['get', 'name'], 'text-font': font, 'text-size': 11.5, 'text-max-width': 8, 'text-padding': 8}, paint: {'text-color': p.landmark, 'text-halo-color': p.halo, 'text-halo-width': 1.4}),
      layer('place-village', 'symbol', 'place', min: 11, filter: ['all', ['==', ['get', 'kind'], 'place'], ['>', ['get', 'rank'], 3]],
          layout: {'text-field': ['get', 'name'], 'text-font': font, 'text-size': 11, 'symbol-sort-key': ['get', 'rank'], 'text-padding': 8}, paint: {'text-color': p.place[5], 'text-halo-color': p.halo, 'text-halo-width': 1.4}),
      layer('place-station-dot', 'circle', 'place', min: 11, filter: ['==', ['get', 'kind'], 'station'], paint: {'circle-radius': 3.5, 'circle-color': '#ffffff', 'circle-stroke-color': p.station, 'circle-stroke-width': 2}),
      layer('place-station', 'symbol', 'place', min: 11, filter: ['==', ['get', 'kind'], 'station'],
          layout: {'text-field': ['get', 'name'], 'text-font': font, 'text-size': 12, 'text-anchor': 'bottom', 'text-offset': [0, -0.6]}, paint: {'text-color': p.station, 'text-halo-color': p.halo, 'text-halo-width': 1.6}),
      layer('place-city', 'symbol', 'place', max: 15, filter: ['all', ['==', ['get', 'kind'], 'place'], ['<=', ['get', 'rank'], 3]],
          layout: {'text-field': ['get', 'name'], 'text-font': font, 'text-size': _match('rank', {1: 16, 2: 14.5}, 13), 'symbol-sort-key': ['get', 'rank']}, paint: {'text-color': p.place[1], 'text-halo-color': p.halo, 'text-halo-width': 1.8}),
      // ---- 站牌、車輛、標記、目前位置（圖示由 MapHandle 載入樣式後加入）----
      app('stop', 'circle', MapSources.stops, min: 14, paint: {'circle-radius': ['case', ['==', ['get', 'sel'], 1], 9, 6], 'circle-color': '#16803c', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2}),
      app('stop-label', 'symbol', MapSources.stops, min: 15.5, layout: {'text-field': ['get', 'name'], 'text-font': font, 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.8], 'text-max-width': 9}, paint: {'text-color': dark ? '#8fdcaa' : '#0f5f2c', 'text-halo-color': p.halo, 'text-halo-width': 1.5}),
    ],
  });
}
