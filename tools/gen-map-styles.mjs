// gen-map-styles.mjs — 由 js/map-styles.js、js/map-markers.js 產生 SDK 與 App 的樣式（顏色只在一個地方改）
// 用法：node tools/gen-map-styles.mjs          寫入檔案
//       node tools/gen-map-styles.mjs --check  只檢查有沒有同步（不同步時結束碼 1）
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { MAP_STYLES } from '../js/map-styles.js';
import { MARKER_PRESETS, markerGlyphName } from '../js/map-markers.js';
import { LANE_GLYPHS } from '../js/lanes.js';
import { VEHICLE_ICONS, VEHICLE_INK } from '../js/vehicle-icons.js';
import { ICON_NAMES, iconPath } from '../js/ui-icons.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), read = f => readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n?/g, '\n');
const A = '  /* @gen:map-styles（tools/gen-map-styles.mjs 產生，請改 js/map-styles.js、js/map-markers.js） */\n', Z = '  /* @end:map-styles */\n';
// ---- SDK：把兩個模組的內容（去掉 export 與整行註解）放進 maps.js 的標記之間
export function sdkSource(old) {
  const i = old.indexOf('  /* @gen:map-styles'), j = old.indexOf(Z); if (i < 0 || j < i) throw new Error('sdk/v1/maps.js 找不到 @gen:map-styles 標記');
  const body = ['js/map-styles.js', 'js/map-markers.js', 'js/vehicle-icons.js'].map(read).join('\n').split('\n').filter(l => l.trim() && !/^\s*\/\//.test(l)).map(l => '  ' + l.replace(/^export /, '')).join('\n');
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
// ---- App：俯視車輛、車道箭頭（路徑只有 M L Q C Z，由 lib/map/vector_path.dart 解析）
export function dartVehicles() {
  for (const d of [...Object.values(VEHICLE_ICONS).flatMap(v => v.shapes.map(s => s[0])), ...Object.values(LANE_GLYPHS)]) if (!/^[MLQCZ\d\s.-]+$/.test(d)) throw new Error('路徑只能用 M L Q C Z：' + d);
  const argb = h => '0x' + (h.length === 9 ? h.slice(7) + h.slice(1, 7) : 'ff' + h.slice(1)).toLowerCase();
  return `// 自動產生，請勿手改：改 js/vehicle-icons.js、js/lanes.js 後執行 node tools/gen-map-styles.mjs
// ignore_for_file: lines_longer_than_80_chars

/// 俯視的車輛圖標（48×48、車頭朝上）。形狀：(路徑, 顏色；null＝車身色, 是否屬於外輪廓)。
typedef VehicleShape = (String, int?, bool);

const vehicleArt = <String, ({String label, int color, List<VehicleShape> shapes})>{
${Object.entries(VEHICLE_ICONS).map(([k, v]) => `  ${D(k)}: (label: ${D(v.label)}, color: ${argb(v.color)}, shapes: [\n${v.shapes.map(([d, c, o]) => `    (${D(d)}, ${c === 'body' ? 'null' : argb(VEHICLE_INK[c])}, ${!!o}),`).join('\n')}\n  ]),`).join('\n')}
};

/// 車道箭頭（24×24，箭柱在 x=12）。
const laneGlyphs = <String, String>{
${Object.entries(LANE_GLYPHS).map(([k, d]) => `  ${D(k)}: ${D(d)},`).join('\n')}
};
`;
}
// ---- App：介面圖示（24×24 線條）。ui-icons.js 用了相對座標與圓弧，這裡換成絕對座標的 M L C Z，App 用同一個解析器
export function absPath(d) {
  const out = [], f = n => String(+n.toFixed(2)), put = (c, ...a) => out.push(c, ...a.map(f)); let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, c2 = null;
  const ws = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; }, num = () => { ws(); const m = /^[-+]?(?:\d+\.?\d*|\.\d+)/.exec(d.slice(i)); if (!m) throw new Error('路徑解析失敗：' + d + ' @' + i); i += m[0].length; return +m[0]; }, flag = () => { ws(); const c = d[i++]; if (c !== '0' && c !== '1') throw new Error('圓弧旗標錯誤：' + d); return +c; };
  for (ws(); i < d.length; ws()) {
    if (/[a-zA-Z]/.test(d[i])) cmd = d[i++]; else if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l';
    const C = cmd.toUpperCase(), r = cmd !== C, last = c2; c2 = null; const X = v => (r ? x + v : v), Y = v => (r ? y + v : v);
    if (C === 'Z') { out.push('Z'); x = sx; y = sy; } else if (C === 'M') { const a = X(num()), b = Y(num()); x = sx = a; y = sy = b; put('M', x, y); } else if (C === 'L') { const a = X(num()), b = Y(num()); x = a; y = b; put('L', x, y); } else if (C === 'H') { x = X(num()); put('L', x, y); } else if (C === 'V') { y = Y(num()); put('L', x, y); } else if (C === 'C') { const p = [X(num()), Y(num()), X(num()), Y(num()), X(num()), Y(num())]; put('C', ...p); c2 = [p[2], p[3]]; x = p[4]; y = p[5]; }
    else if (C === 'S') { const p = [last ? 2 * x - last[0] : x, last ? 2 * y - last[1] : y, X(num()), Y(num()), X(num()), Y(num())]; put('C', ...p); c2 = [p[2], p[3]]; x = p[4]; y = p[5]; }
    else if (C === 'A') { const rx = num(), ry = num(); num(); const la = flag(), sw = flag(), a = X(num()), b = Y(num()); for (const c of arcCurves(x, y, rx, ry, la, sw, a, b)) put('C', ...c); x = a; y = b; } else throw new Error('不支援的指令 ' + cmd + '：' + d);
  }
  return out.join(' ');
}
// 圓弧（不旋轉）→ 每 90° 一段三次曲線
function arcCurves(x1, y1, rx, ry, large, sweep, x2, y2) {
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return []; const hx = (x1 - x2) / 2, hy = (y1 - y2) / 2, L = (hx / rx) ** 2 + (hy / ry) ** 2; if (L > 1) { rx *= Math.sqrt(L); ry *= Math.sqrt(L); }
  const q = (hx / rx) ** 2 + (hy / ry) ** 2, k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / q - 1)), cx = k * rx * hy / ry + (x1 + x2) / 2, cy = -k * ry * hx / rx + (y1 + y2) / 2, a0 = Math.atan2((y1 - cy) / ry, (x1 - cx) / rx); let da = Math.atan2((y2 - cy) / ry, (x2 - cx) / rx) - a0;
  if (sweep && da < 0) da += 2 * Math.PI; if (!sweep && da > 0) da -= 2 * Math.PI; const n = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-6)), s = da / n, t = 4 / 3 * Math.tan(s / 4), P = (a, m) => [cx + rx * (Math.cos(a) - m * Math.sin(a)), cy + ry * (Math.sin(a) + m * Math.cos(a))];
  return Array.from({ length: n }, (_, j) => [...P(a0 + j * s, t), ...P(a0 + (j + 1) * s, -t), ...P(a0 + (j + 1) * s, 0)]);
}
export function dartGlyphs() {
  return `// 自動產生，請勿手改：改 js/ui-icons.js 後執行 node tools/gen-map-styles.mjs
// ignore_for_file: lines_longer_than_80_chars

/// 介面圖示（24×24、線寬 2、圓端點），與網頁版 js/ui-icons.js 同一組。
const uiGlyphs = <String, String>{
${ICON_NAMES.map(k => `  ${D(k)}: ${D(absPath(iconPath(k)))},`).join('\n')}
};

/// 標記類別 → 圖案名稱；null＝白色圓點。
const markerGlyphs = <String, String?>{
${Object.keys(MARKER_PRESETS).map(k => { const g = markerGlyphName(k); return `  ${D(k)}: ${g ? D(g) : 'null'},`; }).join('\n')}
};
`;
}
export const OUTPUTS = { 'flutter/taiwantong_app/lib/map/glyphs.g.dart': dartGlyphs, 'flutter/taiwantong_app/lib/map/vehicles.g.dart': dartVehicles, 'sdk/v1/maps.js': () => sdkSource(read('sdk/v1/maps.js')), 'flutter/taiwantong_app/lib/map/map_palettes.g.dart': dartSource };
export function outOfSync() { return Object.entries(OUTPUTS).filter(([f, make]) => !existsSync(path.join(ROOT, f)) || read(f) !== make()).map(([f]) => f); }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) { const bad = outOfSync(); if (bad.length) { console.error('✗ 沒有同步：' + bad.join('、') + '\n  請執行 node tools/gen-map-styles.mjs'); process.exit(1); } console.log('✓ 樣式已同步'); }
  else for (const [f, make] of Object.entries(OUTPUTS)) { writeFileSync(path.join(ROOT, f), make()); console.log('已產生 ' + f); }
}
