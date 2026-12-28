// 地圖樣式與標記：三端（網頁、SDK、App）同步、顏色可讀性、SDK 的規劃 API（假伺服器回應，不連網路）
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { MAP_STYLES, MAP_STYLE_NAMES, mapStyleOf } from '../js/map-styles.js';
import { MARKER_PRESETS, MARKER_SHAPES, markerSvg, markerHtml, markerGlyphName } from '../js/map-markers.js';
import { VEHICLE_ICONS, vehicleForMode, vehicleOf, vehicleSvg } from '../js/vehicle-icons.js';
import { iconPath } from '../js/ui-icons.js';
import { lookMarker, setMapStylePref, mapStylePref, setMarkerShapePref, markerShapePref } from '../js/map-look.js';
import { outOfSync } from '../tools/gen-map-styles.mjs';

let n = 0; const t = async (name, f) => { await f(); n++; console.log('  ok', name); };
const lum = h => { const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const HEX = /^#[0-9a-f]{6}$/i;

await t('SDK 與 App 的樣式和來源一致（不同步請執行 node tools/gen-map-styles.mjs）', () => { const r = outOfSync(); assert.ok(!r || (Array.isArray(r) && !r.length), String(r)); });
await t('每種樣式欄位齊全、顏色格式正確', () => {
  assert.ok(MAP_STYLE_NAMES.length >= 8); const keys = Object.keys(MAP_STYLES.standard).sort(), roads = Object.keys(MAP_STYLES.standard.roads).sort();
  for (const [k, s] of Object.entries(MAP_STYLES)) {
    assert.deepEqual(Object.keys(s).sort(), keys, k); assert.deepEqual(Object.keys(s.roads).sort(), roads, k);
    for (const f of ['green', 'place', 'bld', 'bld3d']) assert.equal(s[f].length, MAP_STYLES.standard[f].length, `${k}.${f}`);
    for (const [f, v] of [...Object.entries(s), ...Object.entries(s.roads)]) if (typeof v === 'string' && f !== 'label') assert.match(v, HEX, `${k}.${f}`);
    for (const c of [...s.green, ...s.place, ...s.bld]) assert.match(c, HEX, k);
  }
});
await t('路名、車站與主要地名對陸地的對比至少 4.5:1；深淺標示正確', () => {
  for (const [k, s] of Object.entries(MAP_STYLES)) { for (const [f, c] of [['roadLabel', s.roadLabel], ['station', s.station], ['place0', s.place[0]], ['place1', s.place[1]]]) assert.ok(contrast(c, s.land) >= 4.5, `${k}.${f} 只有 ${contrast(c, s.land).toFixed(2)}`); assert.equal(s.dark, lum(s.land) < 0.2, k); }
});
await t('不認得的樣式名稱不會壞', () => { for (const v of [null, '', 'nope', 'constructor', '__proto__']) { assert.equal(mapStyleOf(v), MAP_STYLES.standard); assert.equal(mapStyleOf(v, true), MAP_STYLES.dark); } });
await t('標記顏色對白色圖案的對比至少 3:1，圖案都存在', () => { for (const [k, [c]] of Object.entries(MARKER_PRESETS)) { assert.ok(contrast(c, '#ffffff') >= 3, `${k} 只有 ${contrast(c, '#ffffff').toFixed(2)}`); const g = markerGlyphName(k); if (g) assert.ok(iconPath(g), `${k} 沒有圖案 ${g}`); } });
await t('每種外形都包含座標點；文字會跳脫', () => {
  for (const shape of Object.keys(MARKER_SHAPES)) { const m = markerSvg({ shape, preset: 'food', label: '<b>"' }); assert.ok(m.box[0] < 0 && m.box[1] < 0 && m.box[2] > 0 && m.box[3] > 0, shape); assert.ok(!m.svg.includes('<b>'), shape); assert.ok(!/NaN|undefined/.test(m.svg), shape); }
  assert.ok(!markerSvg({ color: '"><script>' }).svg.includes('<script>')); const h = markerHtml({ shape: 'pin' }); assert.ok(h.ax > 0 && h.ay > 0 && h.ax < h.w && h.ay < h.h);
});
await t('網頁設定：存取樣式與外形，壞值回到預設', () => { setMapStylePref('retro'); assert.equal(mapStylePref(), 'retro'); setMapStylePref('x'); assert.equal(mapStylePref(), 'auto'); setMarkerShapePref('bubble'); assert.equal(markerShapePref(), 'bubble'); setMarkerShapePref('x'); assert.equal(markerShapePref(), 'pin'); assert.ok(lookMarker('沒有').svg); });

await t('車輛圖標：路徑只用 App 也能畫的指令、都在 48×48 內；不認得的名稱用箭頭', () => {
  assert.ok(Object.keys(VEHICLE_ICONS).length >= 21);
  for (const [k, v] of Object.entries(VEHICLE_ICONS)) { assert.match(v.color, HEX, k); assert.ok(v.label && v.shapes.some(s => s[2]), k); for (const [d] of v.shapes) { assert.match(d, /^M [MLQCZ\d. -]+$/, k); for (const x of d.match(/-?[\d.]+/g)) assert.ok(x >= 0 && x <= 48, `${k} ${x}`); } }
  for (const k of ['nope', 'constructor', '__proto__']) assert.equal(vehicleOf(k), VEHICLE_ICONS.arrow); for (const m of ['car', 'moto', 'heavy']) assert.ok(VEHICLE_ICONS[vehicleForMode(m)]); assert.ok(!/NaN|undefined/.test(JSON.stringify(vehicleSvg('taxi'))));
});

// ---- SDK（在沒有 DOM 的環境載入，只測規劃）
const calls = [], road = { ok: true, key: 'fast', distanceM: 21000, geometry: [[121.51, 25.04], [121.45, 25.17]], steps: [], roads: ['省道台2乙線'] };
const pt = (name, lat, lon) => ({ name, lat, lon });
const reply = url => {
  const u = new URL(url), q = u.searchParams; calls.push(u);
  if (u.pathname.endsWith('/transit/plan')) return q.get('to').startsWith('23') ? { ok: true, data: { itineraries: [], notes: ['附近沒有站牌'] } } : { ok: true, data: { notes: ['測試'], itineraries: [{ durationS: 3000, legs: [
    { type: 'WALK', from: pt('起點', 25.04, 121.51), to: pt('台北車站', 25.046, 121.517), durationS: 300, distanceM: 400, geometry: { coords: [[121.51, 25.04], [121.517, 25.046]] } },
    { type: 'METRO_RIDE', routeName: '淡水信義線', from: pt('台北車站', 25.046, 121.517), to: pt('淡水', 25.168, 121.445), durationS: 2100, geometry: { coords: [[121.517, 25.046], [121.445, 25.168]] } },
    { type: 'BIKE_RIDE', from: pt('捷運淡水站', 25.168, 121.445), to: pt('淡江大學', 25.175, 121.45), durationS: 600, distanceM: 1500, geometry: { coords: [[121.445, 25.168], [121.45, 25.175]] } }] }] } };
  if (q.get('mode') === 'walk' || q.get('mode') === 'foot') return { ok: false, error: { code: 'NO_ROUTE', message: '找不到路線' } };
  return { ok: true, data: { routes: [{ ...road, durationS: 2700 }, { ...road, durationS: 2400 }] } };
};
const ctx = vm.createContext({ console, setTimeout, clearTimeout, URLSearchParams, URL, Date, fetch: async u => ({ json: async () => reply(u) }) });
vm.runInContext(readFileSync(new URL('../sdk/v1/maps.js', import.meta.url), 'utf8'), ctx);
const M = ctx.taiwantong.maps, A = { lat: 25.04, lng: 121.51 }, B = { lat: 25.175, lng: 121.45 }, base = { apiBase: 'http://t' };
await t('SDK 列出樣式、標記類別與外形', () => { assert.deepEqual([...M.mapStyles].map(s => s.name), MAP_STYLE_NAMES); for (const s of M.mapStyles) assert.ok(s.label && s.swatch.land); assert.equal(Object.keys(M.markerPresets).length, Object.keys(MARKER_PRESETS).length); assert.equal(Object.keys(M.markerShapes).length, Object.keys(MARKER_SHAPES).length); });
await t('SDK 的車輛圖標和網頁相同', () => { assert.deepEqual([...M.vehicleIcons].map(v => v.name).sort(), Object.keys(VEHICLE_ICONS).sort()); });
await t('PlannerService：比較各種方式，一種失敗不影響其他種，選出最快', async () => {
  const r = await new M.PlannerService(base).plan({ origin: A, destination: B, modes: ['DRIVING', 'HEAVY_MOTORCYCLE', 'TRANSIT', 'WALKING'] }), by = Object.fromEntries(r.plans.map(p => [p.travelMode, p]));
  assert.equal(by.DRIVING.best.duration.value, 2400); assert.equal(by.DRIVING.best.routeIndex, 1); assert.equal(by.HEAVY_MOTORCYCLE.status, 'OK'); assert.equal(by.TRANSIT.best.duration.value, 3000);
  assert.equal(by.WALKING.status, 'ZERO_RESULTS'); assert.equal(by.WALKING.best, null); assert.equal(r.fastest.travelMode, 'DRIVING');
  const m = calls.filter(u => u.pathname.endsWith('/osm/route')).map(u => u.searchParams.get('mode')); assert.equal(new Set(m).size, 3, '重機要用自己的模式：' + m);
});
await t('大眾運輸：分段方式、YouBike、選項傳給伺服器；沒有方案時說明原因', async () => {
  const ds = new M.DirectionsService(base), r = await ds.route({ origin: A, destination: B, travelMode: 'TRANSIT', transitOptions: { bike: false, maxWalkMeters: 800, maxTransfers: 1, modes: ['METRO'] } }), st = r.routes[0].legs[0].steps;
  assert.deepEqual([...st].map(s => s.travel_mode), ['WALKING', 'TRANSIT', 'BICYCLING']); assert.match(st[1].instructions, /淡水信義線/); assert.match(st[2].instructions, /YouBike/);
  const q = calls.at(-1).searchParams; assert.deepEqual([q.get('bike'), q.get('maxWalk'), q.get('maxTransfers')], ['0', '800', '1']); assert.ok(q.get('modes'));
  await assert.rejects(ds.route({ origin: A, destination: { lat: 23, lng: 121 }, travelMode: 'TRANSIT' }), e => e.code === 'ZERO_RESULTS' && /附近沒有站牌/.test(e.message));
  for (const o of [{ arrivalTime: new Date() }, { modes: ['BOAT'] }]) await assert.rejects(ds.route({ origin: A, destination: B, travelMode: 'TRANSIT', transitOptions: o }), e => e.code === 'INVALID_REQUEST');
});
await t('大眾運輸加途經點：這一種標示不支援，其他照常', async () => { const r = await new M.PlannerService(base).plan({ origin: A, destination: B, waypoints: [{ location: A }], modes: ['TRANSIT', 'DRIVING'] }); assert.deepEqual([...r.plans].map(p => p.status), ['INVALID_REQUEST', 'OK']); });
console.log(`map-styles：${n} 項全部通過`);
