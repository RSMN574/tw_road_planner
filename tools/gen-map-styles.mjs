// gen-map-styles.mjs — 由 js/map-styles.js、js/map-markers.js 產生 SDK 與 App 的樣式（顏色只在一個地方改）
// 用法：node tools/gen-map-styles.mjs          寫入檔案
//       node tools/gen-map-styles.mjs --check  只檢查有沒有同步（不同步時結束碼 1）
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { MAP_STYLES } from '../js/map-styles.js';
import { MARKER_PRESETS, markerGlyphName } from '../js/map-markers.js';
import { iconPath } from '../js/ui-icons.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), read = f => readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n?/g, '\n');
const A = '  /* @gen:map-styles（tools/gen-map-styles.mjs 產生，請改 js/map-styles.js、js/map-markers.js） */\n', Z = '  /* @end:map-styles */\n';
// ---- SDK：把兩個模組的內容（去掉 export 與整行註解）放進 maps.js 的標記之間
export function sdkSource(old) {
  const i = old.indexOf('  /* @gen:map-styles'), j = old.indexOf(Z); if (i < 0 || j < i) throw new Error('sdk/v1/maps.js 找不到 @gen:map-styles 標記');
  const body = ['js/map-styles.js', 'js/map-markers.js'].map(read).join('\n').split('\n').filter(l => l.trim() && !/^\s*\/\//.test(l)).map(l => '  ' + l.replace(/^export /, '')).join('\n');
  const glyphs = [...new Set(Object.keys(MARKER_PRESETS).map(markerGlyphName).filter(Boolean))].map(k => { const d = iconPath(k); if (!d) throw new Error('ui-icons.js 沒有圖案：' + k); return `${k}: '${d}'`; });
  return old.slice(0, i) + A + body + `\n  const MARKER_GLYPHS = { ${glyphs.join(',\n    ')} };\n` + old.slice(j);
}
// ---- App：Dart 常數
const D = s => `'${s}'`, L = a => `[${a.map(D).join(', ')}]`;
export function dartSource() {
  const st = Object.entries(MAP_STYLES).map(([k, s]) => `  ${D(k)}: MapPalette(
    label: ${D(s.label)}, dark: ${s.dark}, sea: ${D(s.sea)}, land: ${D(s.land)}, water: ${D(s.water)}, river: ${D(s.river)}, rail: ${D(s.rail)}, railDash: ${D(s.railDash)}, subway: ${D(s.subway)}, admin4: ${D(s.admin4)}, admin7: ${D(s.admin7)},
    station: ${D(s.station)}, landmark: ${D(s.landmark)}, halo: ${D(s.halo)}, casing: ${D(s.casing)}, arrow: ${D(s.arrow)}, roadLabel: ${D(s.roadLabel)}, building: ${D(s.building)}, roadDefault: ${D(s.roads.default)},
    green: ${L(s.green)},
    place: ${L(s.place)},
    roads: {${Object.entries(s.roads).filter(([r]) => r !== 'default').map(([r, c]) => `${D(r)}: ${D(c)}`).join(', ')}},
  ),`).join('\n');
  return `// 自動產生，請勿手改：改 js/map-styles.js、js/map-markers.js 後執行 node tools/gen-map-styles.mjs
// ignore_for_file: lines_longer_than_80_chars

/// 一種地圖樣式的顏色（#RRGGBB）。
class MapPalette {
  const MapPalette({
    required this.label, required this.dark, required this.sea, required this.land, required this.water, required this.river, required this.green, required this.rail, required this.railDash, required this.subway, required this.admin4,
    required this.admin7, required this.place, required this.station, required this.landmark, required this.halo, required this.casing, required this.arrow, required this.roadLabel, required this.building, required this.roads, required this.roadDefault,
  });
  final String label, sea, land, water, river, rail, railDash, subway, admin4, admin7, station, landmark, halo, casing, arrow, roadLabel, building, roadDefault;
  final bool dark;
  final List<String> green; // 綠地子類別 0～9
  final List<String> place; // 地名等級 0～6
  final Map<String, String> roads;
}

const mapPalettes = <String, MapPalette>{
${st}
};

/// 標記類別 → 顏色（ARGB）。
const markerColors = <String, int>{
${Object.entries(MARKER_PRESETS).map(([k, [c]]) => `  ${D(k)}: 0xff${c.slice(1).toLowerCase()},`).join('\n')}
};
`;
}
export const OUTPUTS = { 'sdk/v1/maps.js': () => sdkSource(read('sdk/v1/maps.js')), 'flutter/taiwantong_app/lib/map/map_palettes.g.dart': dartSource };
export function outOfSync() { return Object.entries(OUTPUTS).filter(([f, make]) => !existsSync(path.join(ROOT, f)) || read(f) !== make()).map(([f]) => f); }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) { const bad = outOfSync(); if (bad.length) { console.error('✗ 沒有同步：' + bad.join('、') + '\n  請執行 node tools/gen-map-styles.mjs'); process.exit(1); } console.log('✓ 樣式已同步'); }
  else for (const [f, make] of Object.entries(OUTPUTS)) { writeFileSync(path.join(ROOT, f), make()); console.log('已產生 ' + f); }
}
