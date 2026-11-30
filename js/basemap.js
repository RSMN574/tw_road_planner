// basemap.js — 底圖資訊圖層（v1.22）：陸地／海、水域、河流、綠地、鐵路與捷運、行政區界、地名、車站、地標
// 資料：伺服器 api/v1/osm/base/{z}/{x}/{y}.json（tools/osm/osm-basemap.mjs 從 OSM 擷取；座標是圖磚內 0～4096 的整數）
// osm.js 的 drawOsmBase 在畫道路之前呼叫 phase 'under'（面與線），畫道路名稱時呼叫 phase 'labels' 取得標籤候選，和路名一起避讓
// 打包會合併模組：頂層名稱一律加 bm 前綴；不用 import 別名。
import { State } from './state.js';
import { esc } from './util.js';
import { lonLatToWorld } from './geo.js';
import { labelBBox, scheduleRender, worldToScreen } from './render-core.js';

const bmS = { tiles: new Map(), inflight: new Set(), fail: new Map(), on: true, avail: null };
const BM_EXT = 4096, BM_MAX = 400;
const bmKey = (z, x, y) => z + '/' + x + '/' + y;
// 配色：淺色、深色各一組（只用自繪色票，沒有使用其他地圖服務的樣式）
const BM_PAL = {
  light: { sea: '#AAD3DF', land: '#F2EFE9', water: '#AAD3DF', river: '#8CC4D6', green: { 1: '#CDEBB8', 2: '#ADD19E', 3: '#D5EDC4', 4: '#EEF0D5', 5: '#D1E0C3', 6: '#F5E9C6', 7: '#C9E1D6', 8: '#C3E6B1', 9: '#B9DBA6', 0: '#D5EDC4' },
    rail: '#8A8A8A', railDash: '#FFFFFF', subway: '#7B5BA6', admin4: '#9C7FB8', admin7: '#B9A6CC', place: ['#333', '#222', '#333', '#444', '#555', '#666', '#777'], station: '#1A5FB4', landmark: '#6B4E16', halo: '#FFFFFF' },
  dark: { sea: '#0F2B3A', land: '#1B1E24', water: '#123448', river: '#1D4A63', green: { 1: '#1E3322', 2: '#1A2E1F', 3: '#20321F', 4: '#252A1E', 5: '#212C22', 6: '#2E2A1E', 7: '#1C2E2A', 8: '#1F3420', 9: '#1A2F1E', 0: '#20321F' },
    rail: '#6C717A', railDash: '#2A2F38', subway: '#9C7CD0', admin4: '#7E6A99', admin7: '#5C5070', place: ['#E3E6EA', '#E8EAED', '#D6D9DE', '#C4C9D0', '#AEB4BC', '#9AA0A6', '#8A9097'], station: '#8AB4F8', landmark: '#D9B97A', halo: '#151922' }
};
const bmLon = (x, z, tx) => (x + tx / BM_EXT) / 2 ** z * 360 - 180;
const bmLat = (y, z, ty) => { const n = Math.PI - 2 * Math.PI * (y + ty / BM_EXT) / 2 ** z; return 180 / Math.PI * Math.atan(Math.sinh(n)); };
// 圖磚座標 → 世界座標（解碼一次，之後每次重畫只做 worldToScreen）
function bmDecode(z, x, y, flat) { const o = new Float64Array(flat.length); for (let i = 0; i < flat.length; i += 2) { const [wx, wy] = lonLatToWorld(bmLon(x, z, flat[i]), bmLat(y, z, flat[i + 1])); o[i] = wx; o[i + 1] = wy; } return o; }
function bmFetch(z, x, y, ver) {
  const k = bmKey(z, x, y); if (bmS.inflight.has(k) || bmS.inflight.size > 8) return; const f = bmS.fail.get(k); if (f && Date.now() - f < 30e3) return;
  bmS.inflight.add(k);
  fetch(`api/v1/osm/base/${k}.json?v=${encodeURIComponent(ver || '')}`).then(r => r.ok ? r.json() : r.json().then(j => { throw Object.assign(new Error('HTTP ' + r.status), { code: j && j.error && j.error.code }); }))
    .then(j => { const d = j.data || j; bmS.avail = true;
      const t = { z, x, y, land: d.land.map(r => bmDecode(z, x, y, r)), water: d.water.map(r => bmDecode(z, x, y, r)), green: d.green.map(([s, r]) => [s, bmDecode(z, x, y, r)]), river: d.river.map(([s, r]) => [s, bmDecode(z, x, y, r)]),
        rail: d.rail.map(([s, tun, col, r]) => [s, tun, col, bmDecode(z, x, y, r)]), admin: d.admin.map(([lv, r]) => [lv, bmDecode(z, x, y, r)]), coast: d.coast.map(r => bmDecode(z, x, y, r)),
        labels: d.labels.map(([tx, ty, name, kind, sub, rank]) => { const [wx, wy] = lonLatToWorld(bmLon(x, z, tx), bmLat(y, z, ty)); return { wx, wy, name, kind, sub, rank }; }) };
      bmS.tiles.set(k, t); if (bmS.tiles.size > BM_MAX) bmS.tiles.delete(bmS.tiles.keys().next().value); scheduleRender(); })
    .catch(e => { if (e.code === 'NO_BASEMAP') bmS.avail = false; bmS.fail.set(k, Date.now()); })
    .finally(() => bmS.inflight.delete(k));
}
const bmPathD = (a, close) => { let d = ''; for (let i = 0; i < a.length; i += 2) { const [sx, sy] = worldToScreen(a[i], a[i + 1]); d += (i ? 'L' : 'M') + sx.toFixed(1) + ',' + sy.toFixed(1); } return close ? d + 'Z' : d; };

// 這次畫面要用的底圖圖磚（缺的就抓；還沒到的用上一層代替）
function bmTiles(o) {
  const use = [], seen = new Set(); let missing = 0;
  for (let x = o.x0; x <= o.x1; x++) for (let y = o.y0; y <= o.y1; y++) {
    const t = bmS.tiles.get(bmKey(o.z, x, y)); if (t) { use.push(t); continue; }
    missing++; bmFetch(o.z, x, y, o.ver);
    for (let d = 1; d <= 4 && o.z - d >= 0; d++) { const pk = bmKey(o.z - d, x >> d, y >> d), p = bmS.tiles.get(pk); if (p) { if (!seen.has(pk)) { seen.add(pk); use.push(p); } break; } }
  }
  return { use, missing };
}
// phase 'under'：回傳 SVG 字串（海、陸地、綠地、水域、河流、行政區界、鐵路）；phase 'labels'：回傳標籤候選（給 placeLabels）
export function drawBasemap(o) {
  if (!bmS.on || bmS.avail === false) return o.phase === 'labels' ? [] : '';
  const P = o.dark ? BM_PAL.dark : BM_PAL.light, { use } = bmTiles(o);
  if (o.phase === 'labels') {
    const out = [], seen = new Set();
    for (const t of use) for (const l of t.labels) {
      if (seen.has(l.name + '|' + l.kind)) continue; seen.add(l.name + '|' + l.kind);
      const [x, y] = worldToScreen(l.wx, l.wy); if (x < -50 || y < -20 || x > o.W + 50 || y > o.H + 20) continue;
      const big = l.kind === 8 && l.rank <= 3, fs = l.kind === 8 ? [0, 16, 15, 13, 12, 11, 10][l.rank] || 10 : 11;
      // 優先順序（segLen 越大越先放）：縣市 ＞ 鄉鎮區 ＞ 鐵路車站 ＞ 村里 ＞ 地標 ＞ 路名（路名的 segLen 在 60～300 之間）
      const pri = l.kind === 8 ? [0, 6000, 5000, 4000, 2000, 900, 700][l.rank] : l.kind === 9 ? (l.sub === 3 || l.sub === 4 ? 2500 : 3000) : 1200;
      out.push({ x, y: y + (l.kind === 8 ? 4 : -6), text: l.name, segLen: pri, bbox: labelBBox(x, y, l.name), bm: { kind: l.kind, sub: l.sub, fs, bold: big, color: l.kind === 9 ? P.station : l.kind === 10 ? P.landmark : P.place[l.rank] || P.place[6], px: x, py: y } });
    }
    return out;
  }
  // 海：只有當這個畫面有陸地資料（或上一層）時才把底色畫成海，否則保持原本底色（資料還沒到時不會整片變藍）
  let h = '';
  const hasLand = use.some(t => t.land.length) || (use.length && bmS.avail);
  if (hasLand) h += `<rect x="${-o.W}" y="${-o.H}" width="${o.W * 3}" height="${o.H * 3}" fill="${P.sea}"/>`;
  const land = [], water = [], green = {}, river = [], admin4 = [], admin7 = [], coast = [];
  for (const t of use) {
    for (const r of t.land) land.push(bmPathD(r, true));
    for (const [s, r] of t.green) (green[s] = green[s] || []).push(bmPathD(r, true));
    for (const r of t.water) water.push(bmPathD(r, true));
    for (const [, r] of t.river) river.push(bmPathD(r));
    for (const [lv, r] of t.admin) (lv <= 4 ? admin4 : admin7).push(bmPathD(r));
    for (const r of t.coast) coast.push(bmPathD(r));
  }
  if (land.length) h += `<path d="${land.join('')}" fill="${P.land}" fill-rule="nonzero"/>`;
  for (const s of Object.keys(green)) h += `<path d="${green[s].join('')}" fill="${P.green[s] || P.green[0]}"/>`;
  if (water.length) h += `<path d="${water.join('')}" fill="${P.water}"/>`;
  const zk = Math.max(0.8, Math.min(3, (o.dz || 10) - 9));
  if (river.length) h += `<path d="${river.join('')}" fill="none" stroke="${P.river}" stroke-width="${(zk * 0.9).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (coast.length) h += `<path d="${coast.join('')}" fill="none" stroke="${P.river}" stroke-width="1"/>`;
  if (admin7.length) h += `<path d="${admin7.join('')}" fill="none" stroke="${P.admin7}" stroke-width="1" stroke-dasharray="4 3"/>`;
  if (admin4.length) h += `<path d="${admin4.join('')}" fill="none" stroke="${P.admin4}" stroke-width="1.8" stroke-dasharray="8 4 2 4"/>`;
  return h;
}
// 鐵路與捷運畫在道路之上（台灣的鐵路多半高架或地下，畫在上面才看得到路線）
export function drawRailOver(o) {
  if (!bmS.on || bmS.avail === false) return '';
  const P = o.dark ? BM_PAL.dark : BM_PAL.light, { use } = bmTiles(o), rail = [], lines = {};
  for (const t of use) for (const [s, tun, col, r] of t.rail) { const d = bmPathD(r); if (s === 3 || s === 4 || s === 5 || col) { const k = (col || P.subway) + '|' + (tun ? 1 : 0); (lines[k] = lines[k] || []).push(d); } else rail.push(d); }
  let h = ''; const w = Math.max(1.6, Math.min(4, ((o.dz || 10) - 8) * 0.5));
  if (rail.length) { const d = rail.join(''); h += `<path d="${d}" fill="none" stroke="${P.rail}" stroke-width="${(w + 1).toFixed(1)}"/><path d="${d}" fill="none" stroke="${P.railDash}" stroke-width="${(w - 0.6).toFixed(1)}" stroke-dasharray="6 6"/>`; }
  for (const k of Object.keys(lines)) { const [c, tun] = k.split('|'); h += `<path d="${lines[k].join('')}" fill="none" stroke="${esc(c)}" stroke-width="${w.toFixed(1)}" stroke-linecap="round"${tun === '1' ? ' stroke-dasharray="5 4" opacity=".75"' : ''}/>`; }
  return h;
}
// 標籤（placeLabels 放好之後）：地名、車站（小圓點）、地標（小方塊）
export function basemapLabelSvg(c, P) {
  const b = c.bm; let h = '';
  if (b.kind === 9) h += `<circle cx="${b.px.toFixed(1)}" cy="${b.py.toFixed(1)}" r="3.5" fill="#fff" stroke="${b.color}" stroke-width="2"/>`;
  else if (b.kind === 10) h += `<rect x="${(b.px - 3).toFixed(1)}" y="${(b.py - 3).toFixed(1)}" width="6" height="6" rx="1" fill="${b.color}"/>`;
  return h + `<text x="${c.x.toFixed(1)}" y="${c.y.toFixed(1)}" text-anchor="middle" font-size="${b.fs}"${b.bold ? ' font-weight="700"' : ''} fill="${b.color}" stroke="${P.halo}" stroke-width="3" paint-order="stroke">${esc(c.text)}</text>`;
}
export const basemapPalette = dark => (dark ? BM_PAL.dark : BM_PAL.light);
export function basemapOn(v) { bmS.on = !!v; try { localStorage.setItem('ui.basemap', JSON.stringify(bmS.on)); } catch {} const c = document.getElementById('bmChk'); if (c) c.checked = bmS.on; scheduleRender(); }
export const basemapDebug = () => ({ on: bmS.on, avail: bmS.avail, tiles: bmS.tiles.size, inflight: bmS.inflight.size });
export function init() {
  try { const v = localStorage.getItem('ui.basemap'); if (v != null) bmS.on = JSON.parse(v); } catch {}
  const lay = document.getElementById('dsLayers'); if (!lay || typeof document.createElement !== 'function' || typeof lay.querySelector !== 'function') return;
  const row = document.createElement('div'); row.className = 'tf-row';
  row.innerHTML = `<label class="ds-toggle"><input type="checkbox" id="bmChk" ${bmS.on ? 'checked' : ''}> 地形與地名（水系、綠地、鐵路、行政區界、地名）</label>`;
  const tfr = lay.querySelector('.tf-row'); if (tfr && tfr.parentNode) tfr.parentNode.insertBefore(row, tfr); else lay.appendChild(row);
  row.querySelector('#bmChk').addEventListener('change', e => basemapOn(e.target.checked));
}
