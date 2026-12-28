// lanes.js — 車道級導航的顯示（v1.27）：車道箭頭、什麼時候顯示。資料由伺服器給（server/osm/lanes.mjs）
// source 'osm'＝OSM 登錄的實際標線；'count'＝只有車道數，推估靠哪一側（畫面要標明推估，不能畫成標線）
// 24×24、箭柱都在 x=12，同一車道的多個方向可以疊在一起；只用 M L Q C（絕對座標），App 用同一份資料（tools/gen-map-styles.mjs）
export const LANE_GLYPHS = {
  through: 'M 12 21 L 12 4 M 8 8 L 12 4 L 16 8',
  left: 'M 12 21 L 12 14 Q 12 10 8 10 L 4 10 M 7 7 L 4 10 L 7 13', right: 'M 12 21 L 12 14 Q 12 10 16 10 L 20 10 M 17 7 L 20 10 L 17 13',
  slight_left: 'M 12 21 L 12 14 L 6 7 M 6 11.5 L 6 7 L 10.5 7', slight_right: 'M 12 21 L 12 14 L 18 7 M 13.5 7 L 18 7 L 18 11.5',
  sharp_left: 'M 12 21 L 12 8 L 5 15 M 5 10.5 L 5 15 L 9.5 15', sharp_right: 'M 12 21 L 12 8 L 19 15 M 14.5 15 L 19 15 L 19 10.5',
  reverse: 'M 12 21 L 12 9 Q 12 5 8.5 5 Q 5 5 5 9 L 5 14 M 2 11 L 5 14 L 8 11',
  unknown: 'M 12 19 L 12 15 M 12 9 L 12 5'
};
const laneGlyph = d => LANE_GLYPHS[d] || LANE_GLYPHS[{ merge_to_left: 'slight_left', merge_to_right: 'slight_right' }[d]] || LANE_GLYPHS.unknown;
// 距離夠近才顯示：市區 500 m、車速快時提前約 30 秒
export const lanesVisible = (st, distM, speed) => !!(st && st.lanes && st.lanes.lanes.length && distM <= Math.max(500, (speed || 0) * 30));
export const laneNote = L => (L.source === 'osm' ? L.text || '' : `${L.text}（推估，依現場標線）`);
export function laneLabel(L) { const k = L.lanes.flatMap((l, i) => (l.ok ? [i + 1] : [])); return `共 ${L.lanes.length} 個車道，${L.source === 'osm' ? '可走' : '建議'}左邊數來第 ${k.join('、')} 車道`; }
export function laneHtml(L) {
  const p = (d, on) => `<path d="${laneGlyph(d)}"${on ? '' : ' opacity=".38"'}/>`;
  return `<div class="ln-row" role="img" aria-label="${laneLabel(L)}">${L.lanes.map(l => `<span class="ln${l.ok ? ' ok' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(l.dirs.length ? l.dirs : [l.use || 'unknown']).filter(d => d !== l.use).map(d => p(d, !l.use)).join('')}${l.use ? p(l.use, true) : ''}</svg></span>`).join('')}</div>`;
}
