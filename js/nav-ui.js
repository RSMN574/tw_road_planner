// nav-ui.js — 手機導航介面：開始／暫停／結束、頂部轉彎提示、底部剩餘資訊、GPS 箭頭、語音設定、偏航後重新規劃
import { State } from './state.js';
import { svg } from './dom.js';
import { isGeo, lonLatToWorld, worldDistM, worldToLonLat } from './geo.js';
import { esc, fmtClock, fmtDist } from './util.js';
import { generateManeuvers } from './analysis.js';
import { getMode, getVehicleKey, osmLimitAt } from './vehicle.js';
import { SpeedMeter } from './speed-meter.js';
import { GPS_TEXT, GpsService } from './gps.js';
import { NavigationEngine } from './navigation.js';
import { EtaModel, EtaSmoother } from './eta-engine.js';
import { EdgeHistory, TripLog } from './trip-log.js';
import { CameraController } from './camera.js';
import { Compass } from './compass.js';
import { AnnouncementManager, PROMPT_PROFILE, VoiceEngine, VoiceTemplates } from './voice.js';
import { render, renderView, resetView, scheduleRender, worldToScreen } from './render-core.js';
import { applyBrowseCamera, clampScale } from './map-view.js';
import { icon, paintIcons, turnIcon } from './ui-icons.js';
import { drawRoute } from './render-route.js';
import { showStatus } from './ui-panels.js';
import { setPoint } from './ui-search.js';
import { highwayAhead, highwayBadge, highwayPick, highwayTitle } from './highway.js';
import { laneHtml, laneNote, lanesVisible } from './lanes.js';
import { vehicleForMode, vehicleSvg } from './vehicle-icons.js';
import { navVehiclePref } from './map-look.js';
import { osmNameFor, osmOn, osmPoint, osmReroute } from './osm.js';

const gid = id => document.getElementById(id), rm = id => { const e = gid(id); if (e && e.remove) e.remove(); };
const navTxt = {}, setText = (id, v) => { if (navTxt[id] !== v) { navTxt[id] = v; const e = gid(id); if (e) e.textContent = v; } };    // 只在內容改變時才動 DOM
const navStore = { get(k, d) { try { const v = localStorage.getItem('nav.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('nav.' + k, JSON.stringify(v)); } catch {} } };
export const settings = { voiceOn: true, rate: 1, volume: 1, promptScale: 1, smooth: true, orient: 'heading', tilt: true, highway: true };
let voice = null, ann = null, wakeLock = null, bound = false, edgeHist = null;
const hist = () => edgeHist || (edgeHist = new EdgeHistory());                                    // 本機路段歷史速度（第一次導航時才讀取）

// ---------- 地圖上的 GPS 箭頭／精度圈／下一個導航點 ----------
const mPerWorld = (x, y) => isGeo() ? worldDistM(x, y, x + 1e-4, y) / 1e-4 : State.projUnit;
export function drawNav() {
  const b = gid('startNav'); if (b) b.disabled = !!State.nav || !(State.currentRoute && State.currentRoute._osm && getMode() !== 'transit');
  const n = State.nav; if (!n || !n.fix || !State.base) { rm('navMarker'); return; }
  const st = n.state, fix = n.fix, P = n.disp || markerTarget(n), wx = P.x, wy = P.y;          // n.disp：動畫中的位置（兩筆定位之間平滑移動）
  const [sx, sy] = worldToScreen(wx, wy), mpw = mPerWorld(wx, wy), [ax] = worldToScreen(wx + fix.accuracy / mpw, wy), r = Math.min(120, Math.max(12, Math.abs(ax - sx)));
  const hdg = P.h, nx = st && st.next ? (st.next.xy ? worldToScreen(st.next.xy[0], st.next.xy[1]) : null) : null;   // OSM 路線的導航點用座標（xy）
  // 箭頭元素只建立一次，之後每幀只改屬性（不重建 DOM：手機上每幀的成本小很多）
  const layer = gid('navOverlay') || svg;                                                      // 獨立的一層（見 css）；找不到就畫在地圖上
  let g = gid('navMarker');
  if (!g || g.parentNode !== layer) {
    if (g) g.remove();
    layer.insertAdjacentHTML('beforeend', '<g id="navMarker"><circle class="nm-acc" fill="#3b82f6" fill-opacity=".14" stroke="#3b82f6" stroke-opacity=".5"/><circle class="nm-next" r="9" fill="#fff" stroke="#f59e0b" stroke-width="4"/>'
      + '<circle class="nm-dot" r="8" fill="#2563eb" stroke="#fff" stroke-width="3"/><g class="nm-arrow"></g></g>');
    g = gid('navMarker'); if (!g || !g.querySelector) return;
  } else if (g !== layer.lastChild) layer.appendChild(g);                                     // 保持在最上層
  const q = c => g.querySelector('.' + c), set = (el, o) => { if (el) for (const k in o) el.setAttribute(k, o[k]); };
  const cam = State.cam; if (cam && cam.rot) g.setAttribute('transform', `rotate(${(-cam.rot).toFixed(2)} ${cam.cx.toFixed(1)} ${cam.cy.toFixed(1)})`); else g.removeAttribute && g.removeAttribute('transform');   // 與地圖同一個旋轉
  set(q('nm-acc'), { cx: sx.toFixed(1), cy: sy.toFixed(1), r: r.toFixed(1) });
  const ne = q('nm-next'); if (ne) { if (nx) { set(ne, { cx: nx[0].toFixed(1), cy: nx[1].toFixed(1) }); ne.removeAttribute('display'); } else ne.setAttribute('display', 'none'); }
  const dot = q('nm-dot'), arr = q('nm-arrow'), vp = navVehiclePref(), vk = vp === 'auto' ? vehicleForMode(n.vk) : vp;
  if (arr && arr.dataset && arr.dataset.v !== vk) { arr.dataset.v = vk; arr.innerHTML = vehicleSvg({ vehicle: vk, size: vk === 'arrow' ? 36 : 46 }); }   // 自己的圖標（設定可改）
  if (hdg == null) { set(dot, { cx: sx.toFixed(1), cy: sy.toFixed(1) }); dot && dot.removeAttribute('display'); arr && arr.setAttribute('display', 'none'); }
  else { set(arr, { transform: `translate(${sx.toFixed(1)} ${sy.toFixed(1)}) rotate(${hdg.toFixed(1)})` }); arr && arr.removeAttribute('display'); dot && dot.setAttribute('display', 'none'); }
}

// 箭頭該在的位置：在路線上就吸附到路線，否則用定位點；方向用 GPS 行進方向，沒有就用路線方向
function markerTarget(n) {
  const st = n.state, fix = n.fix, onRoute = st && st.snapped && st.offsetM <= Math.max(30, 2 * fix.accuracy), [x, y] = onRoute ? st.snapped : lonLatToWorld(fix.lon, fix.lat);
  return { x, y, h: fix.heading ?? (st && st.bearing) ?? null };
}
// ---------- 平滑移動：GPS 約每秒一筆，箭頭與地圖在兩筆之間補間移動，不再一跳一跳 ----------
const FRAME_MS = 66, SHIFT_MS = 1000, now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const lerpAng = (a, b, t) => { if (a == null) return b; if (b == null) return a; const d = ((b - a + 540) % 360) - 180; return (a + d * t + 360) % 360; };
function animateMarker() {
  const n = State.nav; if (!n || !n.fix) return;
  const to = markerTarget(n), from = n.disp || to, t = now(), gap = n.lastFixT ? t - n.lastFixT : 1000;
  n.lastFixT = t;
  // 跳太遠（例如重新定位、剛開始）就直接到位，不要畫出橫越地圖的動畫
  const far = Math.hypot((to.x - from.x) * mPerWorld(to.x, to.y), (to.y - from.y) * mPerWorld(to.x, to.y)) > 150;
  const still = Math.hypot((to.x - from.x) * mPerWorld(to.x, to.y), (to.y - from.y) * mPerWorld(to.x, to.y)) < 0.5 && Math.abs(((to.h ?? 0) - (from.h ?? 0) + 540) % 360 - 180) < 2;   // 停著不動：不必跑動畫
  n.anim = { from, to, t0: t, dur: far || still || !settings.smooth ? 0 : Math.min(1200, Math.max(250, gap * 0.95)) };
  kick();
}
function kick() {
  const n = State.nav; if (!n || n.raf) return;
  let sync = true;                                   // requestAnimationFrame 同步執行（測試環境）時直接跳到終點，避免遞迴
  n.raf = requestAnimationFrame(() => { n.raf = 0; frame(sync); }) || 0; sync = false;
}
function frame(sync) {
  const n = State.nav; if (!n || !n.disp && !n.anim) return;
  const A = n.anim || { from: n.disp, to: n.disp, t0: 0, dur: 0 }, T = now(), t = sync || !A.dur ? 1 : Math.min(1, (T - A.t0) / A.dur), e = t < 1 ? t * (2 - t) : 1;   // ease-out
  if (!sync && n.lastFrame && T - n.lastFrame < FRAME_MS) { kick(); return; }                  // 約 15 fps：夠平順，又不讓手機一直全速重繪（省電）
  n.lastFrame = T;
  n.disp = { x: A.from.x + (A.to.x - A.from.x) * e, y: A.from.y + (A.to.y - A.from.y) * e, h: lerpAng(A.from.h, A.to.h, e) };
  // 地圖每筆定位平移一次（只平移已畫好的畫面，不重畫）；箭頭在獨立的一層上連續移動——平移要重繪整張地圖，箭頭只重繪一小塊，手機上省很多電
  const camMoved = stepCamera(T, sync);
  if (n.follow && (t === 1 || camMoved || !n.lastShift || T - n.lastShift >= SHIFT_MS)) { n.lastShift = T; followToWorld(n.disp.x, n.disp.y); renderView(); } else drawNav();
  if (t < 1 || (n.cam && n.cam.busy && !sync)) kick(); else n.anim = null;
}

// ---------- 相機：方向、縮放、傾斜（每幀，約 15 fps）----------
// 回傳 true＝這一幀相機有明顯變化（需要更新地圖轉換）
function stepCamera(T, sync) {
  const n = State.nav; if (!n || !n.cam || !State.base) return false;
  const dt = sync || !n.camT ? 1 : Math.min(0.5, (T - n.camT) / 1000); n.camT = T;
  const st = n.state || {}, fix = n.fix || {}, w = svg.clientWidth || 1, h = svg.clientHeight || 1, next = st.next, after = st.after;
  const complex = !!(next && (after && after.s - next.s < 120));
  const spd = Number.isFinite(fix.speed) ? Math.max(0, fix.speed) : (st.eta && Number.isFinite(st.eta.vObs) ? st.eta.vObs : 0);   // 手機沒給速度時用引擎平滑後的實際速度
  const o = n.cam.step(dt, { speed: spd, heading: fix.heading ?? st.bearing ?? null, routeBearing: st.bearing ?? null, accuracy: fix.accuracy ?? 99,
    compass: n.compass ? n.compass.value : null, distToNext: st.distToNext ?? 1e9, next, complex, follow: n.follow, aspect: h / w });
  n.camOut = o;
  // 只在變化看得出來時才更新地圖（旋轉 ≥ 2°、錨點 ≥ 2 px、縮放 ≥ 1.5%；小變化累積 0.6 秒後再一次補上）：
  // 直線行駛時 GPS 方向的小抖動不會讓整個地圖每幀重新排版，轉彎時仍是每幀平順旋轉
  const prev = State.cam || { rot: 0, cx: 0, cy: 0 }, cx = w / 2, cyT = h * o.anchorY, late = sync || T - (n.camApplyT || 0) >= 600;
  const dRot = Math.abs(((o.rot - prev.rot + 540) % 360) - 180), dCy = Math.abs(cyT - prev.cy);
  const takeRot = dRot >= 2 || (late && dRot > 0.05), cy = dCy >= 2 || (late && dCy > 0.3) ? cyT : prev.cy;
  State.cam = { rot: takeRot ? o.rot : prev.rot, cx, cy, tilt: o.tilt };
  let moved = takeRot || cy !== prev.cy;
  if (n.follow) {                                                                                           // 自動縮放：只在跟隨時
    const tiltK = tiltScale(o.tilt, h * o.anchorY), [x, y] = n.disp ? [n.disp.x, n.disp.y] : lonLatToWorld(fix.lon, fix.lat), k = State.base.scale * State.base.kx / mPerWorld(x, y);
    const want = clampScale((w / (o.widthM * tiltK)) / k), dz = Math.abs(want / State.view.scale - 1);
    if (dz > 0.015 || (late && dz > 0.002)) { const sx = w / 2, sy = cy; State.view.tx = sx - (sx - State.view.tx) * (want / State.view.scale); State.view.ty = sy - (sy - State.view.ty) * (want / State.view.scale); State.view.scale = want; moved = true; }
    if (!n.cam.busy && n.zoomDirty) { n.zoomDirty = false; const d = State.drawnView; if (!d || Math.abs(Math.log(State.view.scale / d.scale)) > 0.3) State.renderFull = true; }   // 縮放停下來、且與上次完整重畫差超過 35%：重畫一次（線寬恢復正常）；小幅縮放只縮放場景
    if (moved) n.zoomDirty = true;
  }
  if (moved) n.camApplyT = T;
  applyTilt(o.tilt, cy / h);
  return moved;
}
// 傾斜：CSS 3D（perspective＋rotateX）套在地圖與箭頭兩層；放大 s 倍讓傾斜後的梯形蓋滿畫面，縮放時再除回去
const PERSP = 900;
// CSS 由右往左套用：先 scale(s)，再 rotateX，最後透視。畫面頂端（離轉軸 dTop）要蓋滿寬度與高度：
//   寬：s·P/(P + s·dTop·sin a) ≥ 1  →  s ≥ P/(P − dTop·sin a)；高：s·cos a·P/(P + s·dTop·sin a) ≥ 1  →  s ≥ P/(P·cos a − dTop·sin a)
function tiltScale(deg, dTop) { if (!deg) return 1; const a = deg * Math.PI / 180, sn = dTop * Math.sin(a), den = Math.max(PERSP * 0.25, Math.min(PERSP - sn, PERSP * Math.cos(a) - sn)); return Math.min(3, PERSP / den) * 1.01; }
function applyTilt(deg, anchorY) {
  // 只在角度變化 ≥ 2°（或到達 0／目標角）、錨點移動 ≥ 1% 時才改 CSS：每改一次都要重新排版整個地圖層
  const n = State.nav, v = deg > 0.3 ? Math.round(deg / 2) * 2 || 0 : 0, key = v * 1000 + Math.round(anchorY * 100); if (n && n.tiltApplied === key) return; if (n) n.tiltApplied = key;
  const s = v ? tiltScale(v, (svg.clientHeight || 0) * anchorY) : 1, css = v ? `perspective(${PERSP}px) rotateX(${v.toFixed(1)}deg) scale(${s.toFixed(3)})` : '';
  for (const el of [svg, gid('navOverlay')]) if (el && el.style) { el.style.transformOrigin = `50% ${(anchorY * 100).toFixed(1)}%`; el.style.transform = css; }
  State.pitchCss = v ? { deg: v, s, oy: (svg.clientHeight || 0) * anchorY } : null;            // 指標座標反投影、圖磚範圍用（map-view.js）
}
// 使用者動了地圖：傾斜立刻放平（觸控／滑鼠座標換算才正確）
export function camInteract() { const n = State.nav; if (n && n.cam && n.cam.tilt) { n.cam.interact(); if (State.cam) State.cam.tilt = 0; n.tiltApplied = null; applyTilt(0, n.camOut ? n.camOut.anchorY : 0.62); } }

// ---------- 畫面更新 ----------
const fmtLeft = s => { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)} 小時 ${m % 60} 分` : `${m} 分`; };
function refreshUI() {
  const n = State.nav; if (!n) return; const s = n.state, e = n.engine;
  if (!s) return;
  const msg = e.status === 'offroute' ? '已偏離路線' : e.status === 'rerouting' ? '正在重新規劃路線…' : e.status === 'arrived' ? ['已抵達目的地', VoiceTemplates.sideText(s.next)].filter(Boolean).join('，') : e.status === 'paused' ? '導航已暫停' : '';
  const gpsWait = !n.fix ? '等待 GPS 定位…' : '';
  // v1.12：自繪轉向圖示；距離轉彎很近時轉向卡放大（車 200 m、機車 150、自行車 80、步行 50）
  const ic = e.status === 'arrived' ? 't_arrive' : msg && e.status !== 'paused' ? 'warn' : turnIcon(s.next), ae = gid('navArrow');
  if (ae && ae.dataset && ae.dataset.ic !== ic) { ae.dataset.ic = ic; ae.innerHTML = icon(ic, 48); ae.setAttribute && ae.setAttribute('aria-label', s.next ? VoiceTemplates.action(s.next) : ''); }
  const near = { car: 200, heavy: 200, moto: 150, bike: 80, walk: 50 }[n.vk] || 200, nt = gid('navTop');
  if (nt && nt.classList) { nt.classList.toggle('imminent', !msg && !!s.next && s.distToNext <= near); nt.classList.toggle('alert', !!msg && e.status !== 'paused'); }
  setText('navDist', msg || gpsWait || (s.next ? (s.distToNext >= 1000 ? `${(s.distToNext / 1000).toFixed(1)} 公里` : `${Math.round(s.distToNext / 10) * 10 || 10} 公尺`) : '—'));
  setText('navRoad', msg || !s.next ? '' : s.next.turnType === 'arrive' ? (VoiceTemplates.sideText(s.next) || '目的地') : s.next.exit || s.next.merge ? [VoiceTemplates.action(s.next), s.next.exit ? (s.next.exit.ref ? '' : s.next.exit.name || '') : s.next.roadName].filter(Boolean).join('　') : s.next.turnType === 'waypoint' ? `途經點 ${s.next.wp || ''}${s.next.roadName ? '・' + s.next.roadName : ''}` : (s.next.roadName ? `進入 ${s.next.roadName}` : VoiceTemplates.action(s.next)));
  // v1.28 出口編號與方向路標、目前所在道路、接下來的步驟
  const sg = !msg && s.next && (s.next.exit || s.next.to) ? s.next : null, sk = sg ? VoiceTemplates.exitName(sg) + '|' + (sg.to || []).join() + (sg.ref || []).join() : '', se = gid('navSign');
  if (se && se.dataset && se.dataset.k !== sk) { se.dataset.k = sk; se.hidden = !sg; se.innerHTML = sg ? signHtml(sg) : ''; }
  const on = !msg && s.offsetM <= 25 ? roadNow(n) : '', nn = gid('navNow'); if (nn) { setText('navNow', on); nn.hidden = !on; }
  drawStepList(); placeChips(); drawHighway(!!msg);
  setText('navThen', !msg && s.after ? `接著：${VoiceTemplates.action(s.after)}${s.after.roadName ? '・' + s.after.roadName : ''}` : '');
  const ls = !msg && lanesVisible(s.next, s.distToNext, s.speed) ? s.next.lanes : null, lk = ls ? JSON.stringify(ls) : '', le = gid('navLanes');   // v1.27 車道
  if (le && le.dataset.k !== lk) { le.dataset.k = lk; le.hidden = !ls; le.innerHTML = ls ? laneHtml(ls) + (laneNote(ls) ? `<small>${esc(laneNote(ls))}</small>` : '') : ''; }
  setText('navRem', fmtDist(s.remainingM)); refreshTime();
  const pb = gid('navPause'), pk = e.paused ? 'play' : 'pause'; if (pb && pb.dataset && pb.dataset.k !== pk) { pb.dataset.k = pk; pb.innerHTML = icon(pk, 18) + (e.paused ? '繼續' : '暫停'); }
}
const signHtml = st => `${st.exit && st.exit.ref ? `<b class="ns-exit">出口 ${esc(st.exit.ref)}</b>` : ''}${st.exit && st.exit.ref && st.exit.name ? `<span>${esc(st.exit.name)}</span>` : ''}${(st.ref || []).map(r => `<i>${esc(r)}</i>`).join('')}${st.to ? `<span>往 ${esc(st.to.join('・'))}</span>` : ''}`;
function roadNow(n) { const o = State.currentRoute && State.currentRoute._osm, tr = n.engine.track, T = o && o.timing; if (!tr || !T || !T.segWay) return ''; const w = o.ways[T.segWay[tr._segAt(Math.max(0, Math.min(tr.total, n.state.s)))]]; return w ? w.name || w.ref || '' : ''; }
// 步驟清單：從下一步開始，距離＝從現在的位置算起；路線或下一步變了才重畫
function drawStepList(force) {
  const box = gid('navStepList'), n = State.nav; if (!box || box.hidden || !n || !n.state) return; const e = n.engine, from = e.nextIdx || 0, L = (e.steps || []).slice(from), d0 = n.state.distToNext, k = `${n.reroutes || 0}|${from}|${Math.round(d0 / 50)}`; if (!force && box.dataset.k === k) return; box.dataset.k = k;
  box.innerHTML = `<div class="nl-head"><b>接下來 ${L.length} 個步驟</b><button type="button" class="ds-icon-btn" data-close="1" aria-label="關閉步驟清單">${icon('close', 20)}</button></div><ol>` + L.map((st, i) => `<li${i ? '' : ' class="cur" aria-current="step"'}><span class="nl-ic">${icon(turnIcon(st), 26)}</span><span class="nl-t"><b>${esc(VoiceTemplates.action(st))}${st.roadName && !st.exit ? `　${esc(st.roadName)}` : ''}</b>${st.exit || st.to ? `<span class="nav-sign">${signHtml(st)}</span>` : ''}${st.side ? `<small>${VoiceTemplates.sideText(st)}</small>` : ''}</span><span class="nl-d">${fmtDist(Math.max(0, d0 + (st.dist != null && L[0].dist != null ? st.dist - L[0].dist : 0)))}</span></li>`).join('') + '</ol>';
}
// v1.29 國道與快速公路：前方的出口、系統交流道、服務區。點一下展開全部；放得下幾筆就先顯示幾筆
let hwOpen = false;
const HW_ROW = 46, HW_HEAD = 38;
function drawHighway(off) {
  const box = gid('navHighway'), n = State.nav; if (!box) return; const list = n && State.currentRoute && State.currentRoute._osm && State.currentRoute._osm.highway, busy = ['navStepList', 'navVoicePanel'].some(id => gid(id) && !gid(id).hidden);
  let A = [], L = []; if (list && settings.highway && !off && !busy && n.state && n.state.offsetM <= 25) {
    const e = n.engine, tr = e.track, md = e.model; A = highwayAhead(list, i => md.distAt(tr.cum[Math.min(i, tr.n - 1)]), md.distAt(n.state.s));
    const c = gid('navChips'), sp = gid('navSpeed'), top = c ? c.offsetTop + c.offsetHeight + 8 : 200, room = (sp ? sp.offsetTop : 400) - top - HW_HEAD - 12, fit = Math.max(0, Math.floor(room / HW_ROW)); box.style.top = top + 'px'; box.style.maxHeight = Math.max(0, room + HW_HEAD) + 'px';
    L = fit < 1 ? [] : hwOpen ? A : highwayPick(A, Math.min(3, fit));
  }
  box.hidden = !L.length; const k = L.map(x => x.index + ':' + fmtDist(x.left)).join('|') + (hwOpen ? '+' : '-') + A.length; if (box.dataset.k === k) return; box.dataset.k = k; if (!L.length) { hwOpen = false; return; }
  const row = x => `<li class="hw-${x.kind}${x.take ? ' hw-take' : ''}"><b class="hw-b">${esc(highwayBadge(x))}</b><span class="hw-t"><b>${esc(x.name || '出口')}</b>${x.take ? '<small>從這裡下去</small>' : x.to ? `<small>往 ${esc(x.to.join('・'))}</small>` : ''}</span><span class="hw-d">${fmtDist(x.left)}</span></li>`;
  const y = box.querySelector && box.querySelector('ol') ? box.querySelector('ol').scrollTop : 0;
  box.innerHTML = `<button type="button" class="hw-h" data-hw="1" aria-expanded="${hwOpen}" ${A.length > L.length || hwOpen ? '' : 'disabled'}><b>${esc(highwayTitle(A))}</b><span>${hwOpen ? '收合' : A.length > L.length ? `全部 ${A.length} 個` : ''}</span></button><ol>${L.map(row).join('')}</ol>`;
  if (hwOpen && y) box.querySelector('ol').scrollTop = y;
}
function toggleStepList(on) { const b = gid('navStepList'); if (!b) return; b.hidden = on === undefined ? !b.hidden : !on; const p = gid('navVoicePanel'); if (!b.hidden && p) p.hidden = true; drawStepList(true); refreshUI(); }
// 轉向卡高度會變（車道、接著）：下面的 GPS 狀態列跟著移動
let chipsTop = 0, topWatch = null;
function watchTop() { if (!topWatch && typeof ResizeObserver !== 'undefined' && gid('navTop')) { topWatch = new ResizeObserver(placeChips); topWatch.observe(gid('navTop')); if (gid('navBottom')) topWatch.observe(gid('navBottom')); } }
let bottomGap = 0;
function placeChips() { const t = gid('navTop'), c = gid('navChips'), m = gid('navMsg'); const bt = gid('navBottom'); if (bt && bt.offsetHeight && bt.offsetParent) { const g = bt.offsetParent.clientHeight - bt.offsetTop + 14; if (g !== bottomGap) { bottomGap = g; document.body.style.setProperty('--nav-b', g + 'px'); } } if (!t || !t.offsetHeight || !c) return; const y = t.offsetTop + t.offsetHeight + 8; if (y === chipsTop) return; chipsTop = y; c.style.top = y + 'px'; if (m) m.style.top = y + 40 + 'px'; }
// 每秒更新：剩餘時間（＝抵達時刻 − 現在）、不確定範圍、可信度、最後更新時間、定位異常
const CONF = { high: '高', medium: '中', low: '低' };
function refreshTime() {
  const n = State.nav; if (!n || !n.state) return; const s = n.state, e = s.eta || {}, now = Date.now(), left = Math.max(0, (s.etaMs - now) / 1000);
  setText('navEta', fmtClock(s.etaMs)); setText('navLeft', fmtLeft(left));
  const ago = e.updatedAt ? Math.max(0, Math.round((now - e.updatedAt) / 1000)) : null, gpsBad = e.stale || (n.gps && ['lost', 'unavailable'].includes(n.gps.status));
  const range = e.lowS != null && e.highS - e.lowS >= 60 ? `約 ${fmtLeft(e.lowS)}～${fmtLeft(e.highS)}` : '';
  setText('navNote', gpsBad ? `定位異常：顯示 ${ago != null ? ago + ' 秒前' : '先前'}的估算` :
    `${range ? range + '・' : ''}可信度${CONF[e.confidence] || '—'}${ago != null ? `・${ago < 3 ? '剛剛' : ago + ' 秒前'}更新` : ''}・依速限與路口推估，未含即時路況`);
  const nt = gid('navNote'); if (nt && nt.dataset) nt.dataset.bad = gpsBad ? '1' : '';
}
// ---------- v1.20 速度與速限面板 ----------
// 速限：目前所在的路線小段（RouteTrack 的進度 → 座標段落 → 伺服器的 speedLimits）；不在路線上（偏離 > 25 m、偏航、重新規劃中）就不套用路線的速限，避免平行道路、上下層道路、對向車道配錯
const NS_SRC = { tdx: '官方', 'osm-sign': 'OSM（依標誌）', osm: 'OSM', 'osm-cond': 'OSM 時段', 'osm-zone': '法定' };
function speedLimitNow(n) {
  const s = n.state, e = n.engine, r = State.currentRoute; if (!s || !r || !r._osm || !e.track) return { L: null, why: '' };
  if (['offroute', 'rerouting'].includes(e.status) || !(s.offsetM <= 25)) return { L: null, why: '不在路線上：速限未確認' };
  const i = e.track._segAt(Math.max(0, Math.min(e.track.total, s.s))); return { L: osmLimitAt(r._osm, i), i };
}
function refreshSpeed() {
  const n = State.nav; if (!n || !n.speed) return; const box = gid('navSpeed'); if (!box) return;
  const now = Date.now(), st = n.speed.state(now), walk = n.vk === 'walk', { L, why, i } = walk ? { L: null } : speedLimitNow(n);
  setText('nsKmh', st.kmh == null ? '—' : String(st.kmh));
  const lim = gid('nsLim'); if (lim) { const k = walk ? '' : L && L.kmh != null ? `<span class="ns-sign">${L.kmh}</span><small>${esc(NS_SRC[L.source] || '')}</small>` : `<span class="ns-unk">速限<br>未知</span>`; if (lim.dataset.k !== k) { lim.dataset.k = k; lim.innerHTML = k; } lim.hidden = walk; }
  const cmp = walk ? 'unknown' : n.speed.compare(L && L.kmh, now);
  if (box.classList) { box.classList.toggle('over', cmp === 'over'); box.dataset.q = st.quality; }
  const ways = State.currentRoute && State.currentRoute._osm ? State.currentRoute._osm : null, w = ways && i != null && ways.timing && ways.timing.segWay ? ways.ways[ways.timing.segWay[i]] : null;
  setText('nsRoad', w ? (w.name || w.ref || '') : '');
  setText('nsMeta', `${st.qualityText}${st.accuracyM != null ? `・精度 ±${st.accuracyM} m` : ''}${st.updatedAt ? `・${new Date(st.updatedAt + 8 * 3600e3).toISOString().slice(11, 19)}` : ''}${st.source === 'position' ? '・由位置變化估算' : ''}`);
  // 提醒：超速（持續 3 秒）／速限備註（可變、時段、與官方不一致）／前方道路事件／不在路線上
  const ev = ways && ways.events && n.state ? ways.events.find(x => x.m - n.state.s > -50 && x.m - n.state.s < 400) : null;
  const msg = cmp === 'over' ? `超過速限 ${L.kmh} km/h（請依道路狀況安全行駛）` : why || (ev ? '前方有道路事件（施工／管制），速限以現場標誌為準' : L && L.notes && L.notes.length ? L.notes[0] : '');
  const wn = gid('nsWarn'); if (wn) { wn.textContent = msg; wn.hidden = !msg; }
}
function onGpsStatus({ status, text, detail }) {
  if (status === 'lost' && State.nav) State.nav.engine.markGpsLost();
  const chip = gid('gpsChip'); if (chip) { setText('gpsChip', text); chip.dataset.s = status; chip.title = detail || ''; }
  if (ann) ann.onGps(status);
  if (['denied', 'insecure', 'unsupported'].includes(status)) { const d = detail ? `（${detail}）` : ''; endNavigation(); showStatus(`❌ ${esc(text)}${esc(d)}。導航需要裝置定位（HTTPS 或 localhost）。`, 'error'); }
  refreshUI();
}
function toast(msg, ms = 4000) { const t = gid('navMsg'); if (!t) return; t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms); }

// ---------- 跟隨與縮放 ----------
const ZOOM_M = { car: 700, heavy: 700, moto: 600, bike: 350, walk: 220 };
function setNavZoom() {
  const n = State.nav, fix = n.fix, route = State.currentRoute; if (!State.base || !route) return;
  const [x, y] = fix ? lonLatToWorld(fix.lon, fix.lat) : route.coords[0], w = svg.clientWidth, want = ZOOM_M[n.vk] || 600, k = State.base.scale * State.base.kx / mPerWorld(x, y);
  State.view.scale = clampScale((w / want) / k);
}
function followTo(fix) { const [x, y] = lonLatToWorld(fix.lon, fix.lat); followToWorld(x, y); }
function followToWorld(x, y) {
  const [sx, sy] = worldToScreen(x, y);
  const h = svg.clientHeight, cy = State.cam && State.nav ? State.cam.cy : h * 0.62;                // 與目前套用中的旋轉中心一致
  State.view.tx += svg.clientWidth / 2 - sx; State.view.ty += cy - sy;
}
function orientLabel() { const b = gid('navOrient'); if (b) { b.innerHTML = icon('north', 18) + (settings.orient === 'heading' ? '車頭朝上' : '北朝上'); b.title = '切換地圖方向'; } }
export function stopFollow() { if (State.nav && State.nav.follow) { State.nav.follow = false; const b = gid('navRecenter'); if (b) b.hidden = false; } }

// ---------- 開始／結束 ----------
export function startNavigation() {
  if (State.nav) return;
  const route = State.currentRoute;
  if (!route || !route._osm || getMode() === 'transit') { showStatus('請先規劃一條道路路線（大眾運輸不提供逐步 GPS 導航）', 'error'); return; }
  const vk0 = getVehicleKey(), vk = PROMPT_PROFILE[vk0] ? vk0 : 'car';
  // 語音必須在這個使用者操作內初始化（iOS Safari／Android Chrome 限制）
  voice = new VoiceEngine({ enabled: settings.voiceOn, rate: settings.rate, volume: settings.volume, onState: s => { if (s.ready === false) toast('語音無法使用：' + (s.reason || '')); else if (s.voiceFound === false) toast('這個裝置沒有中文語音，語音提示可能無聲或使用預設語音'); } });
  voice.init(); ann = new AnnouncementManager(voice, { profileKey: vk, scale: settings.promptScale });
  const gps = new GpsService(), engine = new NavigationEngine(), V = null;   // OSM 路線：每段時間由伺服器給（route._osm.timing），不需要本機路網的車種表
  State.nav = { engine, gps, voice, follow: true, fix: null, state: null, vk, first: true, rerouteBusy: false, planKey: ['shortest', 'pref'].includes(State.activeKey) ? State.activeKey : 'fastest' };   // 重新規劃沿用出發時選的路線種類
  for (const it of State.routeSet) it.visible = it.key === State.activeKey;                                // 導航中只顯示目前路線
  document.body.classList.add('navigating'); if (typeof CustomEvent !== 'undefined' && document.dispatchEvent) document.dispatchEvent(new CustomEvent('navstate', { detail: 'start' })); gid('navUI').hidden = false; watchTop(); gid('navRecenter').hidden = true; gid('navVoicePanel').hidden = true;
  engine.on((type, s) => { State.nav.state = engine.state; if (ann) ann.onNav(type, s); if (type === 'reroute-request') requestReroute(s.fix); if (type === 'arrived') toast(['已抵達目的地', VoiceTemplates.sideText(s.next)].filter(Boolean).join('，')); if (type === 'step-passed' && s.passed && s.passed.turnType === 'waypoint') { State.viaDone = Math.max(State.viaDone || 0, s.passed.wp || (State.viaDone || 0) + 1); toast(`已抵達途經點 ${s.passed.wp || ''}${s.passed.roadName ? '：' + s.passed.roadName : ''}`); } if (State.nav && State.nav.trip && (type === 'arrived' || type === 'offroute' || type === 'back-on-route')) State.nav.trip.event(Date.now(), type); if (type !== 'update') scheduleRender(); refreshUI(); });
  const H = hist(), smoother = new EtaSmoother(), vkm = vk0 === 'bus' ? 'car' : vk0;
  State.nav.trip = new TripLog({ vehicle: vkm, routeM: Math.round(route.distance || 0) });
  State.nav.cam = new CameraController({ vk: vkm, mode: settings.orient, tilt: settings.tilt });
  if (settings.orient === 'heading') { State.nav.compass = new Compass(); State.nav.compass.start(); }                // 必須在按下「開始導航」的操作中要求權限（iOS）
  engine.start(route, generateManeuvers(route), V ? k => V.spd[k] / 3.6 : null, {
    model: (r, t, m) => new EtaModel(r, t, m, vkm, H), smoother,
    onEdge: (k, meters, sec, t) => { H.add(k, meters, sec, t); } });   // OSM 路線的 k 是 'osm:<way id>'
  State.nav.speed = new SpeedMeter();
  State.nav.tick = setInterval(() => { refreshTime(); refreshSpeed(); if (State.nav && State.nav.trip && State.nav.state) State.nav.trip.pred(Date.now(), State.nav.state); }, 1000);
  gps.on('status', onGpsStatus); gps.on('fix', onFix); gps.on('reject', r => { if (r === 'jump') toast('已忽略異常定位跳點', 2000); });
  drawRoute(route, true); setNavZoom(); scheduleRender(); refreshUI();
  if (!gps.start()) return;                                                                             // 失敗原因由 status 事件處理
  acquireWakeLock();
}
function onFix(fix) {
  const n = State.nav; if (!n) return; n.fix = fix; if (n.trip) n.trip.fix(fix); if (n.speed) n.speed.update(fix); const s = n.engine.update(fix);
  if (n.first) { n.first = false; if (s && s.offsetM > 100 && n.engine.status === 'navigating') { toast('您不在路線上，從目前位置重新規劃'); requestReroute(fix); } setNavZoom(); }
  if (n.first === false && !n.zoomed) { n.zoomed = true; scheduleRender(); }                  // 第一次定位改了縮放：完整重畫一次
  animateMarker();                                                                           // 地圖跟隨與箭頭移動都在動畫裡做（只平移已畫好的畫面）
  refreshUI(); refreshSpeed();
}
async function requestReroute(fix) {
  const n = State.nav; if (!n || n.rerouteBusy) return; n.rerouteBusy = true; n.engine.rerouting = true; if (n.engine.status === 'navigating') n.engine._status('rerouting'); refreshUI();
  try {
    await new Promise(r => setTimeout(r, 0));
    const r = await osmReroute(fix, n.planKey);   // OSM 路線：伺服器從目前位置（含行進方向）重新規劃
    if (State.nav !== n) return;
    if (r.error) { toast(r.error); n.engine.rerouteFailed(); }
    else { n.reroutes = (n.reroutes || 0) + 1; if (n.trip) n.trip.event(Date.now(), 'rerouted'); State.currentRoute = r.route; State.routeSet = [r.item]; State.activeKey = r.item.key; n.engine.applyNewRoute(r.route, generateManeuvers(r.route)); drawRoute(r.route, false); }
  } catch (e) { console.error('重新規劃失敗', e); toast('重新規劃失敗'); if (State.nav === n) n.engine.rerouteFailed(); }
  finally { n.rerouteBusy = false; refreshUI(); }
}
export function endNavigation() {
  const n = State.nav; if (!n) return;
  n.engine.stop(); n.gps.stop(); if (voice) { voice.setEnabled(false); voice = null; } ann = null; releaseWakeLock();
  clearInterval(n.tick); if (n.compass) n.compass.stop(); if (edgeHist) edgeHist.save(); State.lastTrip = n.trip; State.cam = null; n.tiltApplied = null; applyTilt(0, 0.62);
  if (n.raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(n.raf);
  State.nav = null; document.body.classList.remove('navigating'); if (typeof CustomEvent !== 'undefined' && document.dispatchEvent) document.dispatchEvent(new CustomEvent('navstate', { detail: 'end' })); gid('navUI').hidden = true; if (gid('navStepList')) gid('navStepList').hidden = true; rm('navMarker'); applyBrowseCamera(); scheduleRender();   // 回到瀏覽模式的旋轉／3D 設定
}
async function acquireWakeLock() { try { if (navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); } } catch { /* 不支援或被拒：導航仍可進行，但螢幕可能自動關閉 */ } }
function releaseWakeLock() { try { wakeLock && wakeLock.release(); } catch {} wakeLock = null; }

// ---------- 使用目前位置當起點（一次性定位；必須由使用者按鈕觸發）----------
export function useMyLocation() {
  if (!osmOn()) { showStatus('伺服器的全台道路圖尚未就緒，請稍候', 'error'); return; }
  if (!navigator.geolocation) { showStatus('此瀏覽器不支援定位', 'error'); return; }
  if (typeof isSecureContext !== 'undefined' && !isSecureContext) { showStatus('定位需要 HTTPS（或 localhost）', 'error'); return; }
  showStatus('正在取得目前位置…', 'loading');
  navigator.geolocation.getCurrentPosition(pos => {
    const c = pos.coords;
    const p = osmPoint(c.longitude, c.latitude, '目前位置'); setPoint(p, 'from'); osmNameFor(p, 'fromInfo');
    showStatus(`📍 已用目前位置當起點（定位精度約 ${Math.round(c.accuracy)} m）` + (c.accuracy > 100 ? '<br>⚠ 精度不佳，建議移到空曠處或到設定開啟「精確位置」' : ''), c.accuracy > 100 ? 'loading' : 'success'); scheduleRender(); 
  }, e => showStatus(e.code === 1 ? '❌ 定位權限被拒絕，請到瀏覽器／系統設定允許此網站使用定位' : '❌ 無法取得目前位置：' + esc(e.message || ''), 'error'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}

// ---------- 綁定 ----------
export function init() {
  if (bound) return; bound = true;
  // 診斷用（DevTools／自動化量測）：目前路線的經緯度、導航狀態。不影響功能。
  if (typeof window !== 'undefined') window.__nav = { routeLL: () => (State.currentRoute ? State.currentRoute.coords.map(([x, y]) => { const [lo, la] = worldToLonLat(x, y); return [la, lo]; }) : null), status: () => (State.nav ? State.nav.engine.status : 'idle'), reroutes: () => (State.nav ? State.nav.reroutes || 0 : 0), loadInfo: () => State.loadInfo || null, dbg: () => { const s = State.nav && State.nav.state; return s ? [Math.round(s.offsetM), s.heading == null ? 'h-' : Math.round(s.heading), s.bearing == null ? 'b-' : Math.round(s.bearing), s.speed == null ? 'v-' : s.speed.toFixed(1)].join('/') : ''; } };
  Object.assign(settings, { voiceOn: navStore.get('voiceOn', true), rate: navStore.get('rate', 1), volume: navStore.get('volume', 1), promptScale: navStore.get('promptScale', 1), smooth: navStore.get('smooth', true), orient: navStore.get('orient', 'heading'), tilt: navStore.get('tilt', true), highway: navStore.get('highway', true) });
  gid('vOn').checked = settings.voiceOn; gid('vRate').value = settings.rate; gid('vVol').value = settings.volume; gid('vDist').value = String(settings.promptScale); if (gid('navSmooth')) gid('navSmooth').checked = settings.smooth; if (gid('navTilt')) gid('navTilt').checked = settings.tilt; if (gid('navHw')) gid('navHw').checked = settings.highway; orientLabel();
  paintIcons(); if (gid('navSteps')) gid('navSteps').addEventListener('click', () => toggleStepList());
  if (gid('navStepList')) gid('navStepList').addEventListener('click', ev => { if (ev.target.closest && ev.target.closest('[data-close]')) toggleStepList(false); });
  gid('startNav').addEventListener('click', startNavigation);
  const nm = gid('navMore'); if (nm && nm.addEventListener) nm.addEventListener('click', () => { const b = gid('navBottom'); if (b && b.classList) { const v = b.classList.toggle('show-more'); nm.setAttribute('aria-expanded', String(v)); } });
  gid('myLoc').addEventListener('click', useMyLocation);
  gid('navEnd').addEventListener('click', endNavigation);
  gid('navPause').addEventListener('click', () => { const n = State.nav; if (!n) return; if (n.engine.paused) { n.engine.resume(); } else { n.engine.pause(); if (voice) voice._cancel(); } refreshUI(); });
  gid('navRepeat').addEventListener('click', () => { if (voice && !voice.repeat()) toast('目前沒有可重複的提示'); });
  gid('navVoiceBtn').addEventListener('click', () => { const p = gid('navVoicePanel'); p.hidden = !p.hidden; if (!p.hidden) toggleStepList(false); refreshUI(); });
  if (gid('navHighway')) gid('navHighway').addEventListener('click', ev => { if (ev.target.closest && ev.target.closest('[data-hw]')) { hwOpen = !hwOpen; refreshUI(); } });
  if (gid('navOrient')) gid('navOrient').addEventListener('click', async () => {                     // 北朝上 ↔ 車頭朝上
    settings.orient = settings.orient === 'heading' ? 'north' : 'heading'; navStore.set('orient', settings.orient); orientLabel();
    const n = State.nav; if (n && n.cam) { n.cam.setMode(settings.orient); if (settings.orient === 'heading' && !n.compass) { n.compass = new Compass(); n.compass.start(); } kick(); }
  });
  if (gid('navLog')) gid('navLog').addEventListener('click', () => {                                     // 下載行程紀錄（給 tools/eta-eval.mjs 計算真實誤差）
    const t = State.nav ? State.nav.trip : State.lastTrip; if (!t) { toast('目前沒有行程紀錄'); return; }
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(t.toJSON())], { type: 'application/json' })); a.download = `trip-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } catch (e) { toast('無法下載：' + e.message); }
  });
  gid('navRecenter').addEventListener('click', () => { const n = State.nav; if (!n) return; n.follow = true; gid('navRecenter').hidden = true; if (n.disp) followToWorld(n.disp.x, n.disp.y); else if (n.fix) followTo(n.fix); setNavZoom(); scheduleRender(); });
  const upd = () => { settings.voiceOn = gid('vOn').checked; settings.rate = +gid('vRate').value; settings.volume = +gid('vVol').value; settings.promptScale = +gid('vDist').value; if (gid('navSmooth')) settings.smooth = gid('navSmooth').checked; if (gid('navHw')) settings.highway = gid('navHw').checked; if (gid('navTilt')) { settings.tilt = gid('navTilt').checked; if (State.nav && State.nav.cam) State.nav.cam.tiltOn = settings.tilt; } for (const k of Object.keys(settings)) navStore.set(k, settings[k]);
    if (voice) { voice.setEnabled(settings.voiceOn); voice.setRate(settings.rate); voice.setVolume(settings.volume); } if (ann) ann.setProfile(State.nav ? State.nav.vk : 'car', settings.promptScale); };
  for (const id of ['vOn', 'vRate', 'vVol', 'vDist', 'navSmooth', 'navTilt', 'navHw']) if (gid(id)) gid(id).addEventListener('change', upd);
  gid('vTest').addEventListener('click', () => { if (voice) voice.speak({ text: '語音測試，前方兩百公尺，右轉，進入中港路', priority: 2, key: 'test:' + Date.now(), force: true }); else toast('開始導航後才能測試語音（瀏覽器要求在操作中啟用語音）'); });
  document.addEventListener('visibilitychange', () => {
    const n = State.nav; if (!n) return;
    if (document.visibilityState === 'visible') { acquireWakeLock(); toast('網頁回到前景。網頁在背景時，瀏覽器可能暫停定位與語音', 5000); }
  });
}
