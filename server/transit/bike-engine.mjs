// bike-engine.mjs — YouBike（公共自行車）接駁：給 RAPTOR 當「走路以外的另一種接駁」
//
// ・站點：TDX Bike/Station/City/{City}（bike.<縣市>.station）；沒有資料的縣市就沒有 YouBike 選項，不假裝有
// ・三種用法：起點→站牌、站牌→終點、下車→騎車→轉乘下一段（一次轉乘最多騎一段）
// ・搜尋時用保守的推估（直線 × DETOUR、12 km/h），選中的方案再用 OSM 自行車路網實際算一次；實際比較久、趕不上下一班的就記下實際時間重新搜尋
// ・時間含借車 RENT_S、還車 RETURN_S（推估）；坡度、紅燈以外的停等沒有算
// ・有沒有車、有沒有空位：即時資料由主執行緒抓（server/transit/bike-live.mjs），把沒車／沒位的站用 avoid 傳進來
import { stopGrid, STATION_ACCESS_S } from './transfer-engine.mjs';

// TDX 有公共自行車資料的縣市（2026-12 實測；其他縣市 Bike/Station 回 HTTP 400）
export const BIKE_CITIES = ['Taipei', 'NewTaipei', 'Taoyuan', 'Taichung', 'Tainan', 'Kaohsiung', 'Hsinchu', 'HsinchuCounty', 'MiaoliCounty', 'ChanghuaCounty', 'YunlinCounty', 'ChiayiCounty', 'Chiayi', 'PingtungCounty', 'HualienCounty', 'TaitungCounty'];
export const BIKE = { mps: 12 / 3.6, detour: 1.35, walkMps: 1.2, rentS: 90, returnS: 60, placeWalkM: 500, stopWalkM: 300, minM: 400, midM: 2500, endM: 4000, onlyM: 5000 };
export const BIKE_SRC = 'OSM 自行車路徑（時速 12 公里推估，含借還車）';
const K = lat => Math.cos(lat * Math.PI / 180) * 111320;
const crow = (a, b) => Math.hypot((a.lon - b.lon) * K(a.lat), (a.lat - b.lat) * 110574);
const zh = v => (v && typeof v === 'object' ? v.Zh_tw ?? v.En ?? '' : v ?? '');

export function normalizeBikes(rows, city) {
  const out = []; for (const r of Array.isArray(rows) ? rows : []) {
    const lat = Number(r?.StationPosition?.PositionLat), lon = Number(r?.StationPosition?.PositionLon); if (!r?.StationUID || !(lat > 20 && lat < 27) || !(lon > 117 && lon < 123)) continue;
    out.push({ uid: String(r.StationUID), name: zh(r.StationName).replace(/^YouBike\s*[\d.]*E?_/i, '') || String(r.StationUID), lat, lon, city, capacity: Number(r.BikesCapacity) || null });
  }
  return out;
}

export function createBikeNet(stations, { store, tr, router }) {
  if (!stations || !stations.length) return null;
  const S = stations, grid = stopGrid(S), ix = new Map(S.map((s, i) => [s.uid, i])), near = new Map(), nbr = new Map(), snaps = new Map(), rides = new Map(), foots = new Map(), rideOv = new Map(), walkOv = new Map();
  const cap = (m, n) => { if (m.size > n) for (const k of m.keys()) { m.delete(k); if (m.size <= n * 0.8) break; } };
  const snap = i => { if (!snaps.has(i)) snaps.set(i, router ? router.footSnap(S[i].lat, S[i].lon, 200) : null); return snaps.get(i); };
  const acc = s => STATION_ACCESS_S[store.stops[s].mode] ?? 0;
  const rideS = (a, b, m) => { const o = rideOv.size ? rideOv.get(a * 100000 + b) : undefined; return BIKE.rentS + BIKE.returnS + (o ?? m * BIKE.detour / BIKE.mps); };
  // 借還車站 i 附近的站牌／車站：[站, 秒（含進出站）, 公尺]
  const stopsOf = i => { let L = near.get(i); if (!L) near.set(i, L = tr.grid.near(S[i].lat, S[i].lon, BIKE.stopWalkM).map(([s, d]) => { const m = Math.round(d * 1.35); return [s, Math.round(m / BIKE.walkMps) + acc(s), m]; })); return L; };
  const bikesOf = new Map();                                                       // 站牌 → 附近的借還車站
  const bikesNear = s => { let L = bikesOf.get(s); if (!L) { const p = store.stops[s]; bikesOf.set(s, L = p.lat == null ? [] : grid.near(p.lat, p.lon, BIKE.stopWalkM).map(([i, d]) => { const m = Math.round(d * 1.35); return [i, Math.round(m / BIKE.walkMps) + acc(s), m]; })); } return L; };
  const walkS = (i, s, w) => (walkOv.size ? walkOv.get(i * 1e6 + s) ?? w : w);
  // 借車站 a 騎得到的還車站（≤ midM）：{ to, d }（直線公尺；型別陣列，全台約 1 萬站也只要幾十 MB）
  const nbrs = a => { let L = nbr.get(a); if (!L) { const c = grid.near(S[a].lat, S[a].lon, BIKE.midM).filter(([b, d]) => b !== a && d >= BIKE.minM); nbr.set(a, L = { to: Int32Array.from(c, x => x[0]), d: Float32Array.from(c, x => x[1]) }); } return L; };
  // 起點／終點走得到的借還車站（最多 8 個）：[站, 秒, 公尺]
  const aroundPoint = pt => {
    const c = grid.near(pt[0], pt[1], BIKE.placeWalkM); if (!c.length) return []; let out = [];
    const sn = router ? router.footSnap(pt[0], pt[1], 500) : null;
    if (sn) { const R = router.footReach(sn, { maxS: BIKE.placeWalkM * 1.35 / BIKE.walkMps }); for (const [i] of c) { const r = snap(i) && R.at(snap(i)); if (r) out.push([i, r.s, r.m]); } }
    else if (!router) out = c.map(([i, d]) => [i, Math.round(d * 1.35 / BIKE.walkMps), Math.round(d * 1.35)]);
    return out.sort((x, y) => x[1] - y[1]).slice(0, 8);
  };
  // 起點（或終點）經 YouBike 到各站牌：Map(站 → { s, m, kind, bike })。end＝true 時是「站牌 → 終點」（a＝靠站牌那邊的借車站）
  function reach(pt, { end = false, noRent = null, noReturn = null } = {}) {
    const res = new Map(), P = aroundPoint(pt).filter(([i]) => !(end ? noReturn : noRent)?.has(i)); if (!P.length) return res;
    for (const [q, d0] of grid.near(pt[0], pt[1], BIKE.endM)) {
      if (d0 < BIKE.minM || (end ? noRent : noReturn)?.has(q)) continue; let bs = Infinity, bp = null, br = 0;
      for (const [p, w] of P) { if (p === q) continue; const m = crow(S[p], S[q]); if (m < BIKE.minM) continue; const r = end ? rideS(q, p, m) : rideS(p, q, m); if (w + r < bs) { bs = w + r; bp = p; br = r; } }
      if (bp == null) continue; const P0 = P.find(x => x[0] === bp);
      for (const [s, w0, m2] of stopsOf(q)) { const w = walkS(q, s, w0), t = Math.round(bs + w), o = res.get(s); if (o && o.s <= t) continue;
        res.set(s, { s: t, m: P0[2] + m2, kind: 0, bike: end ? { a: q, b: bp, w1: w, m1: m2, r: Math.round(br), w2: P0[1], m2: P0[2] } : { a: bp, b: q, w1: P0[1], m1: P0[2], r: Math.round(br), w2: w, m2 } }); }
    }
    return res;
  }
  // 實際路徑（選中的方案才算；有快取）
  const ride = (a, b) => { const k = a * 100000 + b; let v = rides.get(k); if (v !== undefined) return v; cap(rides, 4000);
    if (!router) v = { s: Math.round(crow(S[a], S[b]) * BIKE.detour / BIKE.mps), m: Math.round(crow(S[a], S[b]) * BIKE.detour), coords: null };
    else { const r = router.route({ from: [S[a].lat, S[a].lon], to: [S[b].lat, S[b].lon], profile: 'bike', steps: false }); v = r.error ? null : { s: Math.round(Math.max(r.durationS, r.distanceM / BIKE.mps)), m: Math.round(r.distanceM), coords: r.coords }; }
    rides.set(k, v); return v; };
  const foot = (i, s) => { const k = i + '|' + s; let v = foots.get(k); if (v !== undefined) return v; cap(foots, 8000); const p = store.stops[s];
    if (!router) { const m = Math.round(crow(S[i], p) * 1.35); v = { s: Math.round(m / BIKE.walkMps) + acc(s), m }; }
    else { const t = tr.snaps[s], f = snap(i), r = f && t ? router.footReach(f, { maxS: 900 }).at(t) : null; v = r ? { s: r.s + acc(s), m: r.m } : null; }
    foots.set(k, v); return v; };
  // 把推估的騎車接駁換成實際時間；from／to 是站牌索引（null＝起點或終點，走路時間本來就是實際的）。走不到或騎不到 → null，之後不再選
  function refine(x, from, to) {
    const r = ride(x.a, x.b), w1 = from == null ? { s: x.w1, m: x.m1 } : foot(x.a, from), w2 = to == null ? { s: x.w2, m: x.m2 } : foot(x.b, to);
    rideOv.set(x.a * 100000 + x.b, r ? r.s : 1e7); if (from != null) walkOv.set(x.a * 1e6 + from, w1 ? w1.s : 1e7); if (to != null) walkOv.set(x.b * 1e6 + to, w2 ? w2.s : 1e7);
    cap(rideOv, 20000); cap(walkOv, 20000);
    return r && w1 && w2 ? { a: x.a, b: x.b, w1: w1.s, m1: w1.m, r: r.s + BIKE.rentS + BIKE.returnS, rideM: r.m, w2: w2.s, m2: w2.m } : null;
  }
  // 全程騎車（近距離）：起點走到借車站 → 騎 → 走到終點
  function direct(from, to, { noRent = null, noReturn = null } = {}) {
    const d = crow({ lat: from[0], lon: from[1] }, { lat: to[0], lon: to[1] }); if (d < BIKE.minM || d > BIKE.onlyM) return null;
    const A = aroundPoint(from).filter(([i]) => !noRent?.has(i)), B = aroundPoint(to).filter(([i]) => !noReturn?.has(i)), c = [];
    for (const [a, w1, m1] of A) for (const [b, w2, m2] of B) { const m = crow(S[a], S[b]); if (a !== b && m >= BIKE.minM) c.push({ a, b, w1, m1, w2, m2, t: w1 + w2 + rideS(a, b, m) }); }
    let best = null; for (const x of c.sort((p, q) => p.t - q.t).slice(0, 3)) { const r = refine(x, null, null); if (r && (!best || r.w1 + r.r + r.w2 < best.w1 + best.r + best.w2)) best = r; }
    return best;
  }
  // 預熱：第一次用自行車路網要建時間表（全台約 4 秒），在背景載入時先做掉
  const warm = () => { if (!router || S.length < 2) return; const near1 = grid.near(S[0].lat, S[0].lon, BIKE.midM).find(([i]) => i !== 0); if (near1) ride(0, near1[0]); };
  const setOf = list => { if (!list || !list.length) return null; const o = new Set(); for (const u of list) if (ix.has(u)) o.add(ix.get(u)); return o; };
  return { stations: S, reach, bikesNear, stopsOf, nbrs, rideS, walkS, refine, direct, warm, setOf, coordsOf: (a, b) => (rides.get(a * 100000 + b) || {}).coords || null,
    out: i => ({ uid: S[i].uid, name: 'YouBike ' + S[i].name, mode: 'bike', lat: S[i].lat, lon: S[i].lon, city: S[i].city, capacity: S[i].capacity }) };
}
