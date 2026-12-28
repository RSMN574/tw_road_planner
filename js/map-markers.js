// map-markers.js — 地圖標記的唯一來源（v1.26）：類別的顏色與圖案、外形。網頁版直接使用；SDK 由 tools/gen-map-styles.mjs 產生；App 用同一組顏色
// 只產生 SVG 字串，不碰 DOM。所有外形都以「座標點」為原點 (0,0)。圖案路徑由呼叫端給（網頁版：ui-icons.js）
// 打包會合併模組：頂層名稱用 mk 前綴
// 顏色都比白色圖案深（對比至少 3:1，test/map-styles.mjs 檢查）
// 類別 → [顏色, 名稱, 圖案名稱（省略＝與類別同名；null＝白色圓點）]
export const MARKER_PRESETS = {
  pin: ['#D93025', '地點', null], from: ['#16803C', '起點'], to: ['#D32F2F', '終點', 'flag'], via: ['#7B4FC9', '途經點', 'more'], home: ['#1558C8', '家'], work: ['#5B4BB7', '公司'], star: ['#B26A00', '收藏'],
  food: ['#D4570A', '餐飲'], cafe: ['#8A5A35', '咖啡'], store: ['#0F7F8C', '商店'], cart: ['#0B7A6B', '賣場'], fuel: ['#B4540A', '加油站'], charge: ['#1B8043', '充電站'], parking: ['#1967D2', '停車場'], bank: ['#4A5A70', '銀行'],
  health: ['#C5283D', '醫療'], pill: ['#B3337A', '藥局'], bed: ['#7A4BB5', '住宿'], camera: ['#A34700', '景點'], park: ['#2E7D32', '公園'], school: ['#6D4C41', '學校'], temple: ['#A63A1E', '廟宇'], toilet: ['#3F6C8A', '廁所'],
  bus: ['#16803C', '公車'], metro: ['#1A5FB4', '捷運'], train: ['#34495E', '火車'], transit: ['#1A5FB4', '車站'], bike: ['#8A6D00', '自行車'], car: ['#1967D2', '汽車'], moto: ['#0F7F8C', '機車'], heavy: ['#8A2BB0', '重機'], warn: ['#B26A00', '注意'],
  // v1.27 更多車輛與交通工具
  taxi: ['#9A6B00', '計程車'], truck: ['#0B7A6B', '貨車'], coach: ['#C2410C', '客運'], tram: ['#0E7490', '輕軌'], hsr: ['#C2410C', '高鐵'], ferry: ['#1E6091', '渡輪', 't_ferry'], plane: ['#4361EE', '機場'], gondola: ['#7C3AED', '纜車'],
  scooter: ['#00796B', '電動滑板車'], walk: ['#2E7D32', '步行'], wheelchair: ['#1558C8', '無障礙'], police: ['#1F4E9E', '警察'], ambulance: ['#C5283D', '急救'], firetruck: ['#B3261E', '消防'], port: ['#1E6091', '港口']
};
export const markerGlyphName = k => (MARKER_PRESETS[k] ? (MARKER_PRESETS[k][2] === undefined ? k : MARKER_PRESETS[k][2]) : null);
export const MARKER_SHAPES = { pin: '水滴', bubble: '圓角方塊', pushpin: '圖釘', circle: '圓形', square: '方形', flag: '旗子', dot: '圓點', pill: '文字膠囊' };
const mkEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mkTextW = s => [...String(s)].reduce((w, c) => w + (c.charCodeAt(0) > 0x2e7f ? 13 : 7.6), 0);
// 外形（未縮放）：d＝輪廓、c＝圖案中心、g＝圖案大小、box＝[左, 上, 右, 下]（含外框）
const MK_SHAPE = {
  pin: { d: 'M0 0C-3-6.5-15-15-15-27a15 15 0 1 1 30 0C15-15 3-6.5 0 0z', c: [0, -27], g: 17, box: [-17, -44, 17, 3], hi: 'M-11.5-29a11.5 11.5 0 0 1 9-9.4' },
  bubble: { d: 'M0 0l-5.5-7H-10a6 6 0 0 1-6-6v-19a6 6 0 0 1 6-6h20a6 6 0 0 1 6 6v19a6 6 0 0 1-6 6H5.5z', c: [0, -22.5], g: 19, box: [-18, -40, 18, 3], hi: 'M-12.5-29v-2.5a3.2 3.2 0 0 1 3.2-3.2H-4' },
  pushpin: { d: 'M14-30a14 14 0 1 1-28 0a14 14 0 1 1 28 0z', c: [0, -30], g: 16, box: [-16, -46, 16, 4], hi: 'M-10.5-31.5a10.6 10.6 0 0 1 8-8.8', stem: true },
  circle: { d: 'M14 0a14 14 0 1 1-28 0a14 14 0 1 1 28 0z', c: [0, 0], g: 16, box: [-16, -16, 16, 16], hi: 'M-10.5-1.5a10.6 10.6 0 0 1 8-8.8' },
  square: { d: 'M-8-14H8a6 6 0 0 1 6 6V8a6 6 0 0 1-6 6H-8a6 6 0 0 1-6-6V-8a6 6 0 0 1 6-6z', c: [0, 0], g: 17, box: [-16, -16, 16, 16], hi: 'M-10.6-5v-2.4a3.2 3.2 0 0 1 3.2-3.2H-3' },
  flag: { d: 'M0-42H27l-5 9.5 5 9.5H0z', c: [11.5, -32.5], g: 14, box: [-5, -45, 30, 4], pole: true },
  dot: { d: 'M7 0a7 7 0 1 1-14 0a7 7 0 1 1 14 0z', c: [0, 0], g: 0, box: [-10, -10, 10, 10] }
};
// o：shape、color（預設依 preset）、glyph（24×24 線條路徑）、label（文字，會取代圖案）、labelColor、glyphColor、selected（放大並加外圈）、scale
// 回傳 { svg（<g> 內容，原點＝座標點）, box, anchorTop（資訊視窗要高出多少） }
export function markerSvg(o = {}) {
  const preset = Object.prototype.hasOwnProperty.call(MARKER_PRESETS, o.preset) ? o.preset : 'pin', color = mkEsc(o.color || MARKER_PRESETS[preset][0]), ink = mkEsc(o.glyphColor || '#FFFFFF'), k = (+o.scale || 1) * (o.selected ? 1.22 : 1), label = o.label == null ? '' : String(o.label);
  let S, h = '';
  if (o.shape === 'pill') { const w = Math.max(30, mkTextW(label || MARKER_PRESETS[preset][1]) + (o.glyph ? 34 : 20)) / 2; S = { d: `M0 0l-5-6.5H${-w + 12}a12 12 0 0 1 0-24H${w - 12}a12 12 0 0 1 0 24H5z`, box: [-w - 2, -33, w + 2, 3], w }; }
  else S = MK_SHAPE[o.shape] || MK_SHAPE.pin;
  const flat = o.shape === 'circle' || o.shape === 'square' || o.shape === 'dot';
  if (!flat) h += '<ellipse cx="0" cy="0" rx="6.5" ry="2.4" fill="#000" fill-opacity=".22"/>';
  if (S.stem) h += `<path d="M0 0V-17" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M0 0V-17" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/>`;
  if (S.pole) h += '<path d="M0 0V-42" stroke="#fff" stroke-width="5.5" stroke-linecap="round"/><path d="M0 0V-42" stroke="#334155" stroke-width="3" stroke-linecap="round"/>';
  if (o.selected) h += `<path d="${S.d}" fill="none" stroke="${color}" stroke-opacity=".35" stroke-width="9" stroke-linejoin="round"/>`;
  h += `<path class="mk-body" d="${S.d}" fill="${color}" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" paint-order="stroke"/>`;
  if (S.hi) h += `<path d="${S.hi}" fill="none" stroke="#fff" stroke-opacity=".38" stroke-width="2" stroke-linecap="round"/>`;
  if (o.shape === 'pill') {
    const tx = o.glyph ? 8 : 0; h += `<text x="${tx}" y="-13.8" text-anchor="middle" font-size="13" font-weight="700" fill="${mkEsc(o.labelColor || ink)}">${mkEsc(label || MARKER_PRESETS[preset][1])}</text>`;
    if (o.glyph) h += mkGlyph(o.glyph, -S.w + 14, -18.5, 14, ink);
  } else if (label && S.g) h += `<text x="${S.c[0]}" y="${S.c[1] + (label.length > 2 ? 3.8 : 5)}" text-anchor="middle" font-size="${label.length > 2 ? 11 : 14}" font-weight="700" fill="${mkEsc(o.labelColor || ink)}">${mkEsc(label)}</text>`;
  else if (o.glyph && S.g) h += mkGlyph(o.glyph, S.c[0], S.c[1], S.g, ink);
  else if (S.g) h += `<circle cx="${S.c[0]}" cy="${S.c[1]}" r="5" fill="${ink}" fill-opacity=".92"/>`;
  return { svg: k === 1 ? h : `<g transform="scale(${k.toFixed(3)})">${h}</g>`, box: S.box.map(v => v * k), anchorTop: -S.box[1] * k };
}
function mkGlyph(d, cx, cy, size, ink) { const s = size / 24; return `<path d="${mkEsc(d)}" transform="translate(${(cx - size / 2).toFixed(2)} ${(cy - size / 2).toFixed(2)}) scale(${s.toFixed(3)})" fill="none" stroke="${ink}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`; }
// 完整的 <svg>（給 HTML 用）：回傳 { html, w, h, ax, ay }，(ax, ay) 是座標點在圖裡的位置
export function markerHtml(o) {
  const m = markerSvg(o), [l, t, r, b] = m.box, w = Math.ceil(r - l), h = Math.ceil(b - t);
  return { html: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${l} ${t} ${w} ${h}" font-family="system-ui,sans-serif">${m.svg}</svg>`, w, h, ax: -l, ay: -t, anchorTop: m.anchorTop };
}
