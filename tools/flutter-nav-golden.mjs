#!/usr/bin/env node
// flutter-nav-golden.mjs — 用網頁版（js/）的導航核心跑固定的模擬行程，把輸入與輸出寫成 JSON，給 Flutter App 的 test/nav_golden_test.dart 逐筆比對
// 路線與 GPS 都是合成的（固定種子）。改了 js/ 的導航邏輯後要重跑：node tools/flutter-nav-golden.mjs
import { writeFileSync } from 'node:fs';
const { State } = await import('../js/state.js'); State.coordType = 'wgs84';
const { GpsFilter } = await import('../js/gps-filter.js'), { NavigationEngine } = await import('../js/navigation.js'), { EtaModel, EtaSmoother } = await import('../js/eta-engine.js');
const { AnnouncementManager, PROMPT_PROFILE } = await import('../js/voice.js'), { SpeedMeter } = await import('../js/speed-meter.js'), { CameraController } = await import('../js/camera.js');

let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }, gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const LA0 = 24.15, LO0 = 120.66, KY = 110574, KX = Math.cos(LA0 * Math.PI / 180) * 111320, ll = (x, y) => [+(LO0 + x / KX).toFixed(7), +(LA0 + y / KY).toFixed(7)];
const angle = (dx, dy) => (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;

// 轉角座標（公尺）→ 伺服器格式的路線
function serverRoute(corners, { types = {}, kmh = 50, cls = 3 } = {}) {
  const pts = [], at = []; corners.forEach(([x, y], i) => { if (i) { const [a, b] = corners[i - 1], n = Math.max(1, Math.round(Math.hypot(x - a, y - b) / 80)); for (let k = 1; k <= n; k++) pts.push([a + (x - a) * k / n, b + (y - b) * k / n]); } else pts.push([x, y]); at.push(pts.length - 1); });
  const geometry = pts.map(p => ll(...p)), segS = [], delays = []; let dist = 0;
  for (let i = 1; i < pts.length; i++) { const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); dist += L; segS.push(+(L / (kmh / 3.6 * 0.62)).toFixed(2)); if (i % 3 === 0 && i < pts.length - 1) delays.push([i, 6]); }
  const steps = [{ index: 0, type: 'start', dir: '', road: '起點路', angle: 0 }];
  for (let i = 1; i < corners.length - 1; i++) { const a = angle(corners[i][0] - corners[i - 1][0], corners[i][1] - corners[i - 1][1]), b = angle(corners[i + 1][0] - corners[i][0], corners[i + 1][1] - corners[i][1]), d = ((b - a + 540) % 360) - 180, ty = types[i] || (Math.abs(d) < 50 ? 'slight' : Math.abs(d) > 120 ? 'sharp' : 'turn'); steps.push({ index: at[i], type: ty, dir: d > 0 ? 'right' : 'left', road: `第${i}路`, angle: Math.round(d) }); delays.push([at[i], 14]); }
  steps.push({ index: pts.length - 1, type: 'arrive', dir: '', road: '', angle: 0 }); delays.sort((p, q) => p[0] - q[0]);
  const drive = segS.reduce((a, b) => a + b, 0), delay = delays.reduce((a, b) => a + b[1], 0);
  return { key: 'fastest', label: '最快', distanceM: Math.round(dist), durationS: Math.round(drive + delay), geometry, roads: [], ways: [{ name: '起點路', ref: '', highway: 'secondary', m: Math.round(dist) }], steps,
    timing: { segS, segCls: segS.map(() => cls), segKnown: segS.map((_, i) => (i % 2 ? 1 : 0)), segWay: segS.map(() => 0), delays }, _pts: pts };
}
// 沿折線行駛 → 每秒一筆原始 GPS
function drive(path, { v = 12, noise = 5, acc = 8, t0 = 1.8e12, stops = [], weak = [], jumps = [], noSpeed = false }) {
  const cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const at = s => { let i = 1; while (i < path.length - 1 && cum[i] < s) i++; const f = Math.min(1, (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)), dx = path[i][0] - path[i - 1][0], dy = path[i][1] - path[i - 1][1]; return [path[i - 1][0] + dx * f, path[i - 1][1] + dy * f, angle(dx, dy)]; };
  const out = []; let s = 0, t = 0; const stopLeft = stops.map(x => ({ ...x }));
  while (s < cum[cum.length - 1] + 1 && t < 900) {
    const hold = stopLeft.find(x => s >= x.at && x.s > 0); let sp = v; if (hold) { hold.s--; sp = 0; } else s += sp;
    const [x, y, h] = at(Math.min(s, cum[cum.length - 1])), wk = weak.some(([a, b]) => t >= a && t < b), jp = jumps.includes(t) ? 900 : 0, [lon, lat] = ll(x + gauss() * noise * (wk ? 4 : 1) + jp, y + gauss() * noise * (wk ? 4 : 1));
    out.push({ lat, lon, accuracy: wk ? 70 : +(acc + rnd() * 3).toFixed(1), altitude: null, speed: noSpeed ? null : +Math.max(0, sp + (sp ? gauss() * 0.4 : 0)).toFixed(2), heading: noSpeed || !sp ? null : +((h + gauss() * 3 + 360) % 360).toFixed(1), timestamp: t0 + t * 1000 }); t++;
  }
  return out;
}
const main = serverRoute([[0, 0], [0, 900], [700, 900], [1000, 1200], [1000, 2000], [400, 2000]]);
const wrong = serverRoute([[0, 1500], [0, 2000], [400, 2000]]);
const loop = serverRoute([[0, 0], [600, 0], [600, 15], [0, 15], [0, 700]], { types: { 1: 'uturn' } });
const CASES = [
  { name: '正常行駛（含停等紅燈、跳點）', vk: 'car', route: main, fixes: drive(main._pts, { stops: [{ at: 880, s: 35 }, { at: 1500, s: 12 }], jumps: [40, 90] }) },
  { name: '轉錯彎 → 偏航 → 換新路線', vk: 'moto', route: main, reroute: wrong, fixes: drive([[0, 0], [0, 2000], [400, 2000]], { v: 11 }) },
  { name: '去回同一條分隔道路（HMM）、訊號弱', vk: 'car', route: loop, fixes: drive(loop._pts, { v: 9, noise: 7, acc: 12, weak: [[60, 68]] }) },
  { name: '步行、裝置沒有回報速度與方向', vk: 'walk', route: serverRoute([[0, 0], [0, 250], [180, 250]], { kmh: 8 }), fixes: drive([[0, 0], [0, 250], [180, 250]], { v: 1.4, noise: 3, acc: 6, noSpeed: true }) }
];
const r3 = v => (v == null || !Number.isFinite(v) ? null : +v.toFixed(3));
const cases = CASES.map(({ name, vk, route, reroute, fixes }) => {
  const toRoute = sr => ({ coords: sr.geometry, _ll: sr.geometry, distance: sr.distanceM, _osm: sr }), man = sr => sr.steps.map(s => ({ index: s.index, roadName: s.road || '', turnType: s.type, dir: s.dir || '', wp: s.waypoint || 0, twoStage: s.twoStage || '' }));
  const f = new GpsFilter(), e = new NavigationEngine(), meter = new SpeedMeter(), cam = new CameraController({ vk }), spoken = [], events = []; let clock = 0, pend = false;
  const eng = { queue: { clear() {} }, speak: it => { spoken.push([clock, it.priority, it.text]); return true; } }, ann = new AnnouncementManager(eng, { profileKey: PROMPT_PROFILE[vk] ? vk : 'car' });
  e.on((t, s) => { if (t !== 'update') events.push([clock, t]); if (t === 'reroute-request') pend = true; ann.onNav(t, s); });
  e.now = () => fixes[0].timestamp;
  e.start(toRoute(route), man(route), null, { model: (r, T, m) => new EtaModel(r, T, m, vk), smoother: new EtaSmoother() });
  const out = fixes.map((raw, i) => {
    clock = i; const r = f.process(raw); if (!r.accepted) return { reject: r.reason };
    const x = r.fix, s = e.update(x), sp = meter.update(x);
    if (pend && reroute) { pend = false; e.applyNewRoute(toRoute(reroute), man(reroute)); }
    const c = cam.step(1, { speed: x.speed ?? 0, heading: x.heading ?? s.bearing ?? null, accuracy: x.accuracy, compass: null, distToNext: s.distToNext ?? 1e9, next: s.next, complex: !!(s.next && s.after && s.after.s - s.next.s < 120), follow: true, aspect: 2 });
    return { lat: +x.lat.toFixed(8), lon: +x.lon.toFixed(8), acc: r3(x.accuracy), hdg: r3(x.heading), spd: r3(x.speed), st: s.status, s: r3(s.s), rem: r3(s.remainingM), remS: r3(s.remainingS), rawS: r3(s.rawRemainingS), next: s.next ? s.next.index : null, dn: r3(s.distToNext), off: r3(s.offsetM), conf: s.eta.confidence, low: r3(s.eta.lowS), kmh: sp.kmh, q: sp.quality, rot: r3(c.rot), w: r3(c.widthM), tilt: r3(c.tilt) };
  });
  const strip = sr => { if (!sr) return null; const { _pts, ...rest } = sr; return rest; };
  return { name, vk, route: strip(route), reroute: strip(reroute), fixes, out, events, spoken };
});
const file = new URL('../flutter/taiwantong_app/test/golden/nav.json', import.meta.url); writeFileSync(file, JSON.stringify({ note: '由 tools/flutter-nav-golden.mjs 產生，不要手改', cases }));
for (const c of cases) console.log(c.name, '｜', c.fixes.length, '筆｜', c.events.map(x => x.join(':')).join(' '), '｜播報', c.spoken.length);
