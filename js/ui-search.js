// ui-search.js — 搜尋框：路名（伺服器 OSM）、店家地點（poi.js）、經緯度輸入（v1.18：舊路網的路名、節點代碼搜尋已移除）
import { Hooks, State } from './state.js';
import { showStatus } from './ui-panels.js';
import { osmHwLabel, osmNameFor, osmOn, osmPoint, osmRoad, osmSearch } from './osm.js';
import { esc, fmtDist } from './util.js';
import { icon } from './ui-icons.js';
import { fitBase, resetView, scheduleRender } from './render-core.js';

// 經緯度輸入：「緯度,經度」或「經度,緯度」（台灣本島、澎湖、金門、馬祖、蘭嶼的範圍），逗號、分號、空白都可以
export function parseCoordInput(v) {
  const m = String(v || '').match(/^\s*(-?\d+(?:\.\d+)?)\s*[,;，\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!m) return null;
  const a = parseFloat(m[1]), b = parseFloat(m[2]);
  if (a >= 20.5 && a <= 26.5 && b >= 116 && b <= 122.5) return { lat: a, lon: b, ll: true };
  if (b >= 20.5 && b <= 26.5 && a >= 116 && a <= 122.5) return { lat: b, lon: a, ll: true };
  return null;
}

export function setupSearch(inputId, resultId) {
  const input = document.getElementById(inputId);
  const result = document.getElementById(resultId);
  input.addEventListener('input', () => {
    clearTimeout(State.searchTimer);
    const q = input.value.trim();
    result.innerHTML = '';
    const c = parseCoordInput(q);                                  // 先判斷座標
    if (c) {
      const div = document.createElement('div');
      div.style.color = '#2563eb'; div.style.cursor = 'pointer';
      div.className = 'po-sug'; div.innerHTML = `<span class="po-ic">${icon('pin', 20)}</span><span class="po-t"><b>${c.lat}, ${c.lon}</b><small>座標，按 Enter 定位</small></span>`;
      div.onclick = () => { input.value = `${c.lat}, ${c.lon}`; result.innerHTML = ''; locateCoordinate(c, whichOf(inputId)); };
      result.appendChild(div);
      return;
    }
    if (q.length < 1 || !osmOn()) return;                          // 中文 1 字也能搜；伺服器還沒好就先不搜
    State.searchTimer = setTimeout(async () => {
      const my = (State.searchSeq = (State.searchSeq || 0) + 1);
      // 店家地點（poi.js）與道路同時查；地點放上面、道路放下面
      const pp = Hooks.poiSearch ? Hooks.poiSearch(q).catch(() => null) : Promise.resolve(null);
      let hits; try { hits = await osmSearch(q); } catch (e) { hits = null; if (!Hooks.poiSearch && my === State.searchSeq) { result.innerHTML = `<div style="color:var(--c-jam, #dc2626)">搜尋失敗：${esc(e.message)}</div>`; return; } }
      const pd = await pp;
      if (my !== State.searchSeq || input.value.trim() !== q) return;
      result.innerHTML = '';
      const gotPoi = Hooks.poiSuggest ? Hooks.poiSuggest(result, pd, whichOf(inputId), q) : false;
      if (!hits) { if (!gotPoi) result.innerHTML = `<div style="color:var(--c-jam, #dc2626)">搜尋失敗</div>`; return; }
      if (!hits.length && !gotPoi) { result.innerHTML = `<div style="color:var(--c-text-3, #94a3b8)">沒有符合「${esc(q)}」的地點、路名或門牌</div>`; return; }
      const box = document.createElement('div'); box.className = 'rs-box'; result.appendChild(box); drawRoadHits(box, gotPoi && !preciseHit(hits) ? hits.slice(0, 6) : hits.slice(0, 12), input, result, hits.note);
      if (gotPoi && preciseHit(hits)) result.insertBefore(box, result.firstChild);                    // 打的是門牌或路口：放在店家上面
    }, 250);
  });
  // Enter 也觸發座標定位
  input.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const c = parseCoordInput(input.value.trim());
    if (c) { e.preventDefault(); result.innerHTML = ''; locateCoordinate(c, whichOf(inputId)); }
  });
}

// ---------- 道路、路口、門牌（v1.28）----------
const RS_KIND = { address: ['door', '門牌'], crossing: ['crossing', '路口'], road: ['road', '道路'] };
const preciseHit = hits => !!hits[0] && (hits[0].kind === 'address' || hits[0].kind === 'crossing');
function pickRoad(h, input, result) {
  const label = h.area ? `${h.name}` : h.name; input.value = label; result.innerHTML = ''; const which = whichOf(input.id), p = osmPoint(h.lon, h.lat, label); setPoint(p, which);
  if (h.kind === 'road' || !h.kind) osmNameFor(p, which === 'from' ? 'fromInfo' : 'toInfo'); else { const e = document.getElementById(which === 'from' ? 'fromInfo' : 'toInfo'); if (e) e.textContent = `${label}${h.area ? `（${h.area}）` : ''}`; }
  if (!(State.fromPoint && State.toPoint)) { fitBase(p.lon - 0.004, p.lon + 0.004, p.lat - 0.009, p.lat + 0.004); resetView(); }   // 只有一個點時移到那裡（下半部留給面板）；兩點都有時由路線決定範圍
  scheduleRender();
}
function drawRoadHits(box, hits, input, result, note) {
  box.innerHTML = ''; if (!hits.length) return; const add = (cls, html) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; box.appendChild(d); return d; };
  add('po-sec', preciseHit(hits) ? RS_KIND[hits[0].kind][1] : '道路'); if (note && hits.some(h => h.approx)) add('po-sec rs-note', esc(note)); else if (note && /沒有這個門牌|找不到/.test(note)) add('po-sec rs-note', esc(note));
  for (const h of hits) {
    const [ic, kind] = RS_KIND[h.kind] || RS_KIND.road, sub = [h.area, h.km || h.km === 0 ? `${h.km} km` : '', h.kind === 'road' || !h.kind ? (h.highway ? osmHwLabel(h.highway) : '巷弄或聚落') : kind, h.lengthM ? `全長 ${fmtDist(h.lengthM)}` : ''].filter(Boolean).join('・');
    const div = add('po-sug', `<span class="po-ic">${icon(ic, 20)}</span><span class="po-t"><b>${esc(h.name)}${h.approx ? ' <span class="rs-approx">最接近</span>' : ''}</b><small>${esc(sub)}</small></span>${h.kind === 'road' && h.area ? `<button type="button" class="rs-x" aria-label="選擇${esc(h.name)}的路口">路口</button>` : ''}`);
    div.onclick = ev => { if (ev && ev.target && ev.target.closest && ev.target.closest('.rs-x')) { ev.stopPropagation(); showCrossings(h, input, result); return; } pickRoad(h, input, result); };
  }
}
// 這條路和哪些路相交 → 直接選一個路口
async function showCrossings(h, input, result) {
  const my = (State.searchSeq = (State.searchSeq || 0) + 1); result.innerHTML = '<div class="po-sec">載入路口…</div>';
  let d; try { d = await osmRoad(h.name, h.area, `${h.lat},${h.lon}`); } catch (e) { if (my === State.searchSeq) result.innerHTML = `<div class="po-sec">路口載入失敗：${esc(e.message)}</div>`; return; } if (my !== State.searchSeq) return;
  result.innerHTML = `<div class="po-sec">${esc(h.name)}（${esc(h.area)}）的路口${d.crossings.length ? `・${d.crossingsTotal} 個` : ''}</div>${d.crossings.length ? '' : '<div class="po-sec rs-note">這條路沒有和其他有名稱的道路相交</div>'}`;
  for (const c of d.crossings) { const div = document.createElement('div'); div.className = 'po-sug'; div.innerHTML = `<span class="po-ic">${icon('crossing', 20)}</span><span class="po-t"><b>${esc(c.name)}</b><small>與${esc(h.name)}路口</small></span>`; div.onclick = () => pickRoad({ kind: 'crossing', name: `${h.name}與${c.name}路口`, area: h.area, lat: c.lat, lon: c.lon }, input, result); result.appendChild(div); }
}

export function whichOf(inputId) { return inputId === 'from' ? 'from' : 'to'; }

// 經緯度 → 起點或終點（規劃時伺服器會吸附到最近的可用道路）
export function locateCoordinate(c, which) {
  const p = osmPoint(c.lon, c.lat, `座標 ${c.lat}, ${c.lon}`); setPoint(p, which); osmNameFor(p, which === 'from' ? 'fromInfo' : 'toInfo');
  showStatus(`📍 已設定${which === 'from' ? '起點' : '終點'}：${c.lat}, ${c.lon}`, 'success');
}

export function setPoint(p, which) {
  if (which === 'to' && State.viaPending && Hooks.addVia) { Hooks.addVia(p); return; }     // v1.14：「新增途經點」之後選到的點
  const lon = p.ll ? p.ll[0] : p.lon, lat = p.ll ? p.ll[1] : p.lat;
  if (which === 'from') { State.fromPoint = p; document.getElementById('fromInfo').textContent = `${p.id} (${lon.toFixed(5)}, ${lat.toFixed(5)})`; }
  else { State.toPoint = p; document.getElementById('toInfo').textContent = `${p.id} (${lon.toFixed(5)}, ${lat.toFixed(5)})`; }
  document.getElementById('go').disabled = !(State.fromPoint && State.toPoint);
}

// 載入時要執行的綁定，由 main.js 依序呼叫
export function init() {
  setupSearch('from', 'fromResult');
  setupSearch('to', 'toResult');
  document.getElementById('from').addEventListener('focus', () => State.mode = 'from');
  document.getElementById('to'  ).addEventListener('focus', () => State.mode = 'to'  );
}
