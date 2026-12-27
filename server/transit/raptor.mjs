// raptor.mjs — TransitRouter（v1.11）：多運具時刻表路由（公車、捷運、輕軌、台鐵、高鐵）
//
// 演算法：RAPTOR（Delling et al. 2012；以「轉乘輪數」為回合的動態規劃），每一輪＝多搭一段車：
//   ・有班次時刻（台鐵、高鐵、公車班表）：依營運日的班次群組（同一群組不超車）二分搜尋最早可搭的一班 —— 時間相依（Time-dependent）
//   ・捷運／輕軌：有「站別時刻表」就用該站的實際發車時刻；沒有就用班距（候車取平均班距的一半，標示「依班距推估」）；兩者都沒有＝資訊不足，不搭
//   ・每輪之後做一次步行轉乘（TransferEngine 的 OSM 步行路徑／TDX 站內轉乘）
//   ・起點、終點：步行可達的站（OSM 步行路網上實際走，不是直線）
// 輸出：各輪數的最早抵達 → Pareto（抵達時間 × 轉乘次數）；再用較短的步行上限跑一次得到「少步行」候選；
//       依最快、最少轉乘、最少步行、最低票價（所有乘車段都有票價資料時）、綜合建議 標記
// YouBike（v1.25，bike-engine.mjs）：起終點接駁與轉乘都可以改騎 YouBike；另外跑一輪，和不騎車的方案並列（不會取代不騎車的方案）
// 為什麼不是 CSA：CSA 要把所有班次攤平成依時間排序的連線（connection），全台公車＋台鐵班次很多、記憶體與排序成本高；
//   RAPTOR 直接用 timetable-store 已經排好的班次群組，而且天然得到「轉乘次數」這個維度（McRAPTOR 的子集）。
import { DAY_S, dateStrOf, midnightMs, addDays, runsOn } from './time.mjs';
import { BIKE, BIKE_SRC } from './bike-engine.mjs';
import { MIN_CHANGE_S, STATION_ACCESS_S, KIND } from './transfer-engine.mjs';

export const LEG_TYPE = { bus: 'BUS_RIDE', metro: 'METRO_RIDE', lrt: 'LIGHT_RAIL_RIDE', tra: 'TRAIN_RIDE', thsr: 'THSR_RIDE' };
export const MODE_LABEL = { bus: '公車', metro: '捷運', lrt: '輕軌', tra: '台鐵', thsr: '高鐵' };
const WALK_MPS = 1.2;
const hav = (a, b, c, d) => { const R = Math.PI / 180, h = Math.sin((c - a) * R / 2) ** 2 + Math.cos(a * R) * Math.cos(c * R) * Math.sin((d - b) * R / 2) ** 2; return 12742000 * Math.asin(Math.min(1, Math.sqrt(h))); };

// 起點／終點到附近各站的步行（秒、公尺、來源）
function walkTo(ctx, pt, maxWalkS) {
  const { store, tr, router } = ctx, maxM = maxWalkS * WALK_MPS, res = new Map(), cand = tr.grid.near(pt[0], pt[1], maxM);
  const acc = i => STATION_ACCESS_S[store.stops[i].mode] ?? 0;
  if (router) {
    const sn = router.footSnap(pt[0], pt[1], 500);
    if (sn) { const R = router.footReach(sn, { maxS: maxWalkS }); for (const [i] of cand) { const r = tr.snaps[i] ? R.at(tr.snaps[i]) : null; if (r) res.set(i, { s: r.s + acc(i), m: r.m, kind: 0 }); } return { res, snapped: true, snapM: Math.round(sn.snapM) }; }
  }
  for (const [i, d] of cand) res.set(i, { s: Math.round(d * 1.35 / WALK_MPS) + acc(i), m: Math.round(d * 1.35), kind: 2 });
  return { res, snapped: false };
}

// 捷運／輕軌（沒有班次時刻的型態）：在 pos 站、時間 need 之後的發車
function boardNoTrips(ctx, p, pos, date, need) {
  const { store } = ctx, sd = p.stationDeps && p.stationDeps[pos];
  if (sd && sd.length) {
    const sure = sd.filter(x => runsOn(x.days, date) === true), use = sure.length ? sure : sd.filter(x => runsOn(x.days, date) !== false);
    let best = Infinity; for (const x of use) { const a = x.deps; let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] >= need) hi = m; else lo = m + 1; } if (lo < a.length && a[lo] < best) best = a[lo]; }
    return best < Infinity ? { dep: best, kind: 'stationTimetable', dayUncertain: !sure.length, source: use[0] && use[0].source } : null;
  }
  const f = store.freqAt(p.index, date, need); if (!f) return null;
  const sv = store.serviceState(p.index, pos, date, need); if (sv.state === 'closed') return null;
  const mean = (f.minS + f.maxS) / 2; return { dep: Math.round(need + mean / 2), kind: 'frequency', headwayS: [f.minS, f.maxS], dayUncertain: f.dayUncertain, source: f.source, serviceUnknown: sv.state === 'unknown' };
}

// 標籤分兩種（McRAPTOR 常見做法）：搭車抵達（R）與步行抵達（W）。步行轉乘只從「搭車抵達」出發，
// 所以兩者要分開比較——否則一個較早的「步行抵達」會擋掉較晚的「搭車抵達」，而後者才能再步行轉到別的路線（轉乘集合不是遞移封閉的）
function raptor(ctx, { t0, date, views, access, egress, maxRounds, modes, fpMaxS, banned = null, bikes = null, noRent = null, noReturn = null, latest = Infinity }) {
  const { store, tr } = ctx, N = store.stops.length, K = maxRounds + 1, bestR = new Float64Array(N).fill(Infinity), bestW = new Float64Array(N).fill(Infinity);
  const tauR = [], tauW = [], parR = [], parW = []; for (let k = 0; k <= K; k++) { tauR.push(new Float64Array(N).fill(Infinity)); tauW.push(new Float64Array(N).fill(Infinity)); parR.push(new Map()); parW.push(new Map()); }
  let marked = new Set(), target = latest;                                       // latest：比這個時間晚的方案反正不會列出來，不必往下找
  for (const [i, a] of access) { const t = t0 + a.s; tauW[0][i] = t; bestW[i] = t; parW[0].set(i, { t: 'access', s: a.s, m: a.m, kind: a.kind, bike: a.bike }); marked.add(i); }
  const tgt = () => { let b = Infinity; for (const [i, e] of egress) for (let k = 0; k <= K; k++) { const v = tauR[k][i] + e.s; if (v < b) b = v; } return b; };
  const delayOf = (p, id) => { if (p.mode !== 'tra' || !ctx.delays) return 0; const d = ctx.delays.get(String(id).replace(/^TRA-/, '')); return d ? d.delayMin * 60 : 0; };
  // 轉乘改騎 YouBike：下車站 → 走到借車站 → 騎 → 還車 → 走到下一個站牌（只從「搭車抵達」出發，一次轉乘最多騎一段）
  const ridePass = (k, newR, newW) => {
    const n = bikes.stations.length, rentT = new Float64Array(n).fill(Infinity), rentBy = [], retT = new Float64Array(n).fill(Infinity), retA = new Int32Array(n), retR = new Float64Array(n), soon = t0 + 1800;                     // 即時車輛數只拿來判斷半小時內的借還
    for (const s of newR) { const at = tauR[k][s]; for (const [a, w0, m1] of bikes.bikesNear(s)) { const w1 = bikes.walkS(a, s, w0), t = at + w1; if (t >= target || (t < soon && noRent?.has(a))) continue; if (t < rentT[a]) { rentT[a] = t; rentBy[a] = { s, w1, m1 }; } } }
    for (let a = 0; a < n; a++) if (rentT[a] < Infinity) { const L = bikes.nbrs(a); for (let q = 0; q < L.to.length; q++) { const b = L.to[q], d = L.d[q]; if (rentT[a] + d / 5 >= retT[b]) continue; const r = bikes.rideS(a, b, d), t = rentT[a] + r; if (t >= target || t >= retT[b] || (t < soon && noReturn?.has(b))) continue; retT[b] = t; retA[b] = a; retR[b] = r; } }
    for (let b = 0; b < n; b++) if (retT[b] < Infinity) for (const [j, w0, m2] of bikes.stopsOf(b)) { const w2 = bikes.walkS(b, j, w0), at = Math.round(retT[b] + w2);
      if (at < bestW[j] && at < bestR[j] && at < target) { const x = rentBy[retA[b]]; if (x.s === j) continue; tauW[k][j] = at; bestW[j] = at; parW[k].set(j, { t: 'bike', from: x.s, bike: { a: retA[b], b, w1: x.w1, m1: x.m1, r: Math.round(retR[b]), w2, m2 } }); newW.add(j); } }
  };
  for (let k = 1; k <= K && marked.size; k++) {
    const Q = new Map();                                                         // 型態 → 最早要掃的位置
    for (const s of marked) for (const [pi, pos] of store.stopPatterns[s]) { const p = store.patterns[pi]; if (!modes.has(p.mode) || (banned && banned.has(pi))) continue; const q = Q.get(pi); if (q === undefined || pos < q) Q.set(pi, pos); }
    const pR = tauR[k - 1], pW = tauW[k - 1], newR = new Set(), newW = new Set();
    // 上一輪在 s 的最早時間與來源；搭車抵達的要預留換車時間
    const from = s => { const r = pR[s] + (pR[s] < Infinity ? (MIN_CHANGE_S[store.stops[s].mode] ?? 60) : 0), w = pW[s]; return r <= w ? { t: r, src: 'R' } : { t: w, src: 'W' }; };
    const relax = (s, at, info) => { if (at < bestR[s] && at < target) { tauR[k][s] = at; bestR[s] = at; parR[k].set(s, info); newR.add(s); } };
    for (const [pi, pos0] of Q) {
      const p = store.patterns[pi], S = p.stopIdx.length;
      let scanned = false;
      for (const v of views) {
        const D = v.day, gs = D.groupsOf[pi]; if (!gs || !gs.length) continue; scanned = true;
        for (const gi of gs) {
          const g = D.groups[gi]; let trip = -1, bpos = -1, dly = 0, bsrc = 'W';
          for (let i = pos0; i < S; i++) {
            const s = p.stopIdx[i];
            if (trip >= 0) { const a = g.arr[trip * S + i]; if (a !== store.UNKNOWN) relax(s, a + v.shift + dly, { t: 'ride', pi, view: v.date, shift: v.shift, gi, trip, bpos, apos: i, dly, src: bsrc }); }
            if (i === S - 1) continue; const f = from(s); if (f.t === Infinity) continue;
            const tt = store.earliest(g, i, f.t - v.shift);
            if (tt >= 0 && g.dep[tt * S + i] !== store.UNKNOWN && (trip < 0 || g.dep[tt * S + i] < g.dep[trip * S + i])) { trip = tt; bpos = i; dly = delayOf(p, g.ids[tt]); bsrc = f.src; }
          }
        }
      }
      if ((scanned && !p.freqs.length) || !p.offArr) continue;                   // 同時有班次與班距的公車（台北：頭末班給時刻、中間給班距）兩種都看
      // 沒有班次時刻的捷運／輕軌：站別時刻表或班距
      let curDep = Infinity, bpos = -1, meta = null, bsrc = 'W';
      for (let i = pos0; i < S; i++) {
        const s = p.stopIdx[i];
        if (bpos >= 0) { const off = p.offArr[i] - p.offDep[bpos]; if (Number.isFinite(off)) relax(s, curDep + off, { t: 'ride', pi, view: date, shift: 0, gi: -1, bpos, apos: i, dep: curDep, board: meta, src: bsrc }); }
        if (i === S - 1 || !Number.isFinite(p.offDep[i])) continue; const f = from(s); if (f.t === Infinity) continue;
        const c = boardNoTrips(ctx, p, i, date, f.t); if (!c) continue;
        if (bpos < 0 || c.dep < curDep + (p.offDep[i] - p.offDep[bpos])) { curDep = c.dep; bpos = i; meta = c; bsrc = f.src; }
      }
    }
    // 步行轉乘：只從這一輪「搭車抵達」的站出發（不連續走兩段）
    for (const s of newR) for (let q = tr.start[s]; q < tr.start[s + 1]; q++) {
      // 步行轉乘時間上限（fpMaxS）不限軌道↔軌道：那些本來就限 450 m 內，時間長是因為含進出站（例如高鐵台中↔台鐵新烏日約 13 分）
      const sec = tr.sec[q], j = tr.to[q]; if (sec > fpMaxS && tr.kind[q] !== 1 && (store.stops[s].mode === 'bus' || store.stops[j].mode === 'bus')) continue;
      const at = tauR[k][s] + sec;
      if (at < bestW[j] && at < bestR[j] && at < target) { tauW[k][j] = at; bestW[j] = at; parW[k].set(j, { t: 'walk', from: s, s: sec, m: tr.m[q] >= 0 ? tr.m[q] : null, kind: tr.kind[q], meta: tr.meta.get(q) || null }); newW.add(j); }
    }
    if (bikes) ridePass(k, newR, newW);
    target = Math.min(target, tgt()); marked = new Set([...newR, ...newW]);
  }
  const run = { tauR, tauW, parR, parW, K }; if (ctx.debug) (ctx._runs ||= []).push(run);
  return run;
}

// ---------- 結果：分段 ----------
const iso = (date, sec) => new Date(midnightMs(date) + sec * 1000).toISOString();
function legsOf(ctx, run, k, s) {
  const { store } = ctx, legs = []; let cur = s, kk = k, kind = 'R', guard = 0;
  while (guard++ < 50) {
    const pr = (kind === 'R' ? run.parR : run.parW)[kk].get(cur); if (!pr) return null;
    if (pr.bike) { legs.unshift({ type: 'BIKE', role: pr.t === 'access' ? 'access' : 'transfer', fromStop: pr.t === 'access' ? null : pr.from, toStop: cur, bike: pr.bike }); if (pr.t === 'access') break; cur = pr.from; kind = 'R'; continue; }
    if (pr.t === 'access') { legs.unshift({ type: 'WALK', role: 'access', toStop: cur, s: pr.s, m: pr.m, source: KIND[pr.kind] }); break; }
    if (pr.t === 'walk') { const tdx = pr.kind === 1 || pr.kind === 3; legs.unshift({ type: tdx ? 'TRANSFER' : 'WALK', role: 'transfer', fromStop: pr.from, toStop: cur, s: pr.s, m: pr.m, source: pr.meta ? pr.meta.source : KIND[pr.kind], onSite: pr.meta ? pr.meta.onSite : null }); cur = pr.from; kind = 'R'; continue; }
    const p = store.patterns[pr.pi], S = p.stopIdx.length, boardStop = p.stopIdx[pr.bpos];
    let dep, arr, tripId = null, trainNo = null, timing;
    if (pr.gi >= 0) { const D = store.day(pr.view), g = D.groups[pr.gi]; dep = g.dep[pr.trip * S + pr.bpos] + pr.shift + pr.dly; arr = g.arr[pr.trip * S + pr.apos] + pr.shift + pr.dly; tripId = g.ids[pr.trip]; const t = p.trips.find(x => x.id === tripId); trainNo = t ? t.trainNo || null : null; timing = { kind: g.src === 'daily' ? 'daily' : 'schedule', estimated: !!(g.flags[pr.trip] & 1), dayUncertain: !!(g.flags[pr.trip] & 2), derived: t ? t.derived || null : null, borrowedDate: g.flags[pr.trip] & 4 && t ? t.date : null, trainType: t ? t.trainType : null, headsign: t ? t.headsign : null, delayMin: pr.dly ? pr.dly / 60 : 0 }; }
    else { dep = pr.dep; arr = pr.dep + (p.offArr[pr.apos] - p.offDep[pr.bpos]); timing = { kind: pr.board.kind, estimated: pr.board.kind === 'frequency' || p.runEstimated > 0, headwayS: pr.board.headwayS || null, dayUncertain: !!pr.board.dayUncertain, runSource: p.runSource, derived: p.returnOf ? 'return' : null, assumed: pr.board.kind === 'frequency' && !!p.headwayAssumed }; }
    legs.unshift({ type: LEG_TYPE[p.mode] || 'RIDE', mode: p.mode, pi: pr.pi, fromStop: boardStop, toStop: p.stopIdx[pr.apos], bpos: pr.bpos, apos: pr.apos, depS: dep, arrS: arr, tripId, trainNo, timing });
    cur = boardStop; kk--; kind = pr.src;
  }
  return legs;
}
// 騎車接駁的實際時間（OSM 路網）換掉推估值；趕不上下一段車、或實際騎不到 → false（實際時間已記在 bikes 裡，重新搜尋就會避開）
function refineBikes(ctx, legs, egress, lastStop) {
  let ok = true, prevArr = -Infinity; const nextRide = i => legs.slice(i + 1).find(l => l.depS != null);
  for (let i = 0; i < legs.length; i++) { const l = legs[i]; if (l.depS != null) { prevArr = l.arrS; continue; } if (!l.bike) continue;
    const r = ctx.bikes.refine(l.bike, l.fromStop, l.toStop); if (!r) { ok = false; continue; } l.bike = r; const n = nextRide(i), t = r.w1 + r.r + r.w2; if (n && (l.fromStop == null ? l.t0 : prevArr) + t > n.depS) ok = false; }
  const e = egress.get(lastStop); if (!e || !e.bike) return ok ? e || null : false;
  const r = ctx.bikes.refine(e.bike, lastStop, null); return ok && r ? { s: r.w1 + r.r + r.w2, m: r.m1 + r.m2, kind: 0, bike: r } : false;
}
function finishItinerary(ctx, legs, { date, t0, reqT0 = t0, eg, lastStop }) {
  const { store } = ctx, out = [], st = i => { const s = store.stops[i]; return { uid: s.uid, name: s.name, mode: s.mode, lat: s.lat, lon: s.lon, stationId: s.stationId ?? s.stopId ?? null, operator: s.operator ?? null }; };
  const rides = legs.filter(l => l.depS != null), first = rides[0]; if (!first) return null;
  const access = legs[0], accS = access.bike ? access.bike.w1 + access.bike.r + access.bike.w2 : access.s, startS = first.timing.kind === 'frequency' ? Math.min(t0, first.depS - accS) : first.depS - accS;                       // 建議出發時間：剛好走到車站搭第一班（一定不早於查詢時間）
  let t = startS, walkM = 0, walkS = 0, waitS = 0, fareTotal = 0, fareOk = true, bikeM = 0, bikeS = 0, bikeLegs = 0; const fares = [], notes = new Set(), modes = [];
  // 一段騎車接駁＝走到借車站、騎車（含借還車）、走到站牌或終點
  const putBike = (x, from, to) => {
    const B = ctx.bikes, a = B.out(x.a), b = B.out(x.b), walk = (f, g, s, m) => { out.push({ type: 'WALK', from: f, to: g, departAt: iso(date, t), arriveAt: iso(date, t + s), durationS: s, distanceM: m, source: KIND[0], onSite: null, estimated: false }); walkM += m; walkS += s; t += s; };
    walk(from, a, x.w1, x.m1); const cs = B.coordsOf(x.a, x.b);
    out.push({ type: 'BIKE_RIDE', mode: 'bike', routeName: 'YouBike', from: a, to: b, departAt: iso(date, t), arriveAt: iso(date, t + x.r), durationS: x.r, distanceM: x.rideM ?? null, rentS: BIKE.rentS, returnS: BIKE.returnS, stops: 0, stopList: [a, b], source: BIKE_SRC, estimated: true,
      geometry: cs ? { coords: cs.map(([lo, la]) => [+lo.toFixed(6), +la.toFixed(6)]), source: 'OSM 自行車路徑' } : null });
    bikeM += x.rideM || 0; bikeS += x.r; bikeLegs++; t += x.r; walk(b, to, x.w2, x.m2);
  };
  for (const l of legs) {
    if (l.bike) { putBike(l.bike, l.fromStop != null ? st(l.fromStop) : { name: '起點' }, st(l.toStop)); continue; }
    if (l.depS == null) {                                                         // 步行／轉乘
      const from = l.fromStop != null ? st(l.fromStop) : { name: '起點' }, to = st(l.toStop);
      out.push({ type: l.type, from, to, departAt: iso(date, t), arriveAt: iso(date, t + l.s), durationS: l.s, distanceM: l.m, source: l.source, onSite: l.onSite ?? null, estimated: l.source !== KIND[0] && l.source !== KIND[1] });
      walkM += l.m || 0; walkS += l.s; t += l.s; continue;
    }
    const p = store.patterns[l.pi], w = l.depS - t;
    if (w >= 30) { out.push({ type: 'WAIT', at: st(l.fromStop), departAt: iso(date, t), arriveAt: iso(date, l.depS), durationS: Math.round(w) }); waitS += w; }
    const stops = []; for (let i = l.bpos; i <= l.apos; i++) stops.push(st(p.stopIdx[i]));
    const fare = ctx.fareOf ? ctx.fareOf(p, store.stops[l.fromStop], store.stops[l.toStop], l.timing) : null; if (fare && Number.isFinite(fare.price)) { fareTotal += fare.price; fares.push(fare); } else fareOk = false;
    if (l.timing.estimated) notes.add(l.timing.kind === 'frequency' ? `${MODE_LABEL[p.mode]}${p.name ? ' ' + p.name : ''}：沒有時刻表，候車時間依班距推估` : p.runEstimated > 0 && p.mode === 'bus' ? `${MODE_LABEL[p.mode]}${p.name ? ' ' + p.name : ''}：只有起站發車時刻，之後各站的時間依站距推估，實際可能有出入` : `${MODE_LABEL[p.mode]}${p.name ? ' ' + p.name : ''}：部分站間時間是推估`);
    const who = `${MODE_LABEL[p.mode]}${p.name ? ' ' + p.name : ''}`;
    if (l.timing.derived === 'return') notes.add(`${who}：TDX 沒有這個方向的時刻，依對向班次開到終點後折返推估`);
    if (l.timing.borrowedDate) notes.add(`${who}：沒有這一天的班表，借用 ${l.timing.borrowedDate} 的當日班表，請以站牌為準`);
    if (l.timing.assumed) notes.add(`${who}：TDX 沒有班距資料，候車時間以 ${Math.round(l.timing.headwayS[0] / 60)}～${Math.round(l.timing.headwayS[1] / 60)} 分一班假設`);
    if (l.timing.dayUncertain) notes.add(`${MODE_LABEL[p.mode]}${p.name ? ' ' + p.name : ''}：資料沒有註明適用星期`);
    if (l.timing.delayMin) notes.add(`台鐵 ${l.trainNo} 次即時誤點 ${l.timing.delayMin} 分（已計入）`);
    modes.push(p.mode);
    out.push({ type: l.type, mode: p.mode, operator: p.operator, routeName: p.busKind && p.name ? p.busKind + ' ' + (p.tourName && p.tourName !== p.name ? p.tourName + '（' + p.name + '）' : p.name) : p.name, busKind: p.busKind || null, routeUID: p.routeUID, direction: p.direction, headsign: l.timing.headsign || p.headsign || null, tripId: l.tripId, trainNo: l.trainNo, trainType: l.timing.trainType || null,
      from: st(l.fromStop), to: st(l.toStop), departAt: iso(date, l.depS), arriveAt: iso(date, l.arrS), durationS: Math.round(l.arrS - l.depS), stops: stops.length - 1, stopList: stops, timing: l.timing, fare,
      geometry: ctx.rideGeometry ? ctx.rideGeometry(p, stops) : { coords: stops.map(s => [s.lon, s.lat]), source: '站與站之間直線（沒有線型資料）' } });
    t = l.arrS;
  }
  if (eg.bike) putBike(eg.bike, st(lastStop), { name: '終點' });
  else { out.push({ type: 'WALK', from: st(lastStop), to: { name: '終點' }, departAt: iso(date, t), arriveAt: iso(date, t + eg.s), durationS: eg.s, distanceM: eg.m, source: KIND[eg.kind], estimated: eg.kind !== 0 });
  walkM += eg.m || 0; walkS += eg.s; t += eg.s; }
  if (bikeLegs) { fareOk = false; notes.add('YouBike：費用沒有計入；時間以時速 12 公里加借還車推估，沒有考慮坡度'); }
  const transfers = Math.max(0, rides.length - 1);
  return { departAt: iso(date, startS), arriveAt: iso(date, t), durationS: Math.round(t - startS), totalFromRequestS: Math.round(t - reqT0), waitS: Math.round(waitS), walkM: Math.round(walkM), walkS: Math.round(walkS), transfers, bikeLegs, bikeM: Math.round(bikeM), bikeS: Math.round(bikeS), modes: [...new Set(modes)],
    fare: fares.length ? { total: fareOk ? fareTotal : null, known: fares.length, rides: rides.length, complete: fareOk, currency: 'TWD', note: fareOk ? '各段單程票價加總（未含轉乘優惠）' : bikeLegs ? '不含 YouBike 費用，不計算總價' : '有乘車段沒有票價資料（例如公車），不計算總價' } : null,
    legs: out, notes: [...notes], estimated: out.some(l => l.estimated || (l.timing && l.timing.estimated)), _key: rides.map(l => `${l.pi}:${l.bpos}:${l.apos}:${l.tripId ?? l.depS}`).join('|') + out.filter(l => l.type === 'BIKE_RIDE').map(l => '|B' + l.from.uid + '>' + l.to.uid).join('') };
}

// ---------- 替代路線 ----------
// RAPTOR 每個轉乘次數只留最早抵達的一個方案（台北車站→台北101 只會有捷運）。這裡把最快方案搭的路線（同名、同運具的所有型態，含反向與區間車）
// 排除後再找兩次，抵達不晚於最快的 max(20 分, 行程時間的 40%) 才列出，標 alternative
function routeKeyIndex(ctx) {
  if (ctx._routeKeys) return ctx._routeKeys; const by = new Map(), keyOf = p => p.mode + '|' + (p.operator || '') + '|' + (p.name || p.id);
  ctx.store.patterns.forEach((p, pi) => { const k = keyOf(p); (by.get(k) || by.set(k, []).get(k)).push(pi); });
  return (ctx._routeKeys = { by, keyOf });
}
function alternatives(ctx, list, rerun, { rounds = 3 } = {}) {
  if (!list.length) return [];
  const best = list.reduce((x, y) => (y.arriveAt < x.arriveAt ? y : x)), lim = Date.parse(best.arriveAt) + Math.max(20 * 60, best.totalFromRequestS * 0.4) * 1000;
  const { by, keyOf } = routeKeyIndex(ctx), banned = new Set(), out = [];
  const ban = it => { for (const part of it._key.split('|')) { const pi = +part.split(':')[0]; if (Number.isInteger(pi) && ctx.store.patterns[pi]) for (const x of by.get(keyOf(ctx.store.patterns[pi])) || []) banned.add(x); } };
  ban(best);
  for (let r = 0; r < rounds; r++) {
    const its = rerun(new Set(banned), lim).filter(it => Date.parse(it.arriveAt) <= lim && !list.some(x => x._key === it._key) && !out.some(x => x._key === it._key));
    if (!its.length) break;
    const pick = its.reduce((x, y) => (y.arriveAt < x.arriveAt || (y.arriveAt === x.arriveAt && y.transfers < x.transfers) ? y : x));
    pick.alternative = true; out.push(pick); ban(pick);
  }
  return out;
}

// ---------- 對外 ----------
const WIDE_M = 2000, BIKE_GAIN_S = 180, MAX_OPTIONS = 8;
// q：{ from: [lat, lon], to: [lat, lon], departMs, maxWalkM（預設 1000）, maxTransfers（預設 4）, modes（陣列，預設全部） }
export function planTransit(ctx, q) {
  const { store } = ctx, departMs = q.departMs ?? Date.now(), date = dateStrOf(departMs), t0 = Math.round((departMs - midnightMs(date)) / 1000);
  const modes = new Set(q.modes && q.modes.length ? q.modes : Object.keys(LEG_TYPE)), maxRounds = Math.max(1, Math.min(6, q.maxTransfers ?? 4) + 1);
  const views = [{ date, shift: 0, day: store.day(date) }]; if (t0 < 6 * 3600) { const pd = addDays(date, -1); views.push({ date: pd, shift: -DAY_S, day: store.day(pd) }); }   // 凌晨：前一個營運日的 24:xx 班次
  const dv = views.map(v => ({ date: v.date, shift: v.shift, day: v.day })), B = q.bike === false ? null : ctx.bikes || null, noRent = B && B.setOf(q.noRent), noReturn = B && B.setOf(q.noReturn), W0 = q.maxWalkM ?? 1000, ends = new Map();
  const endsOf = m => { if (!ends.has(m)) ends.set(m, [walkTo(ctx, q.from, m / WALK_MPS), walkTo(ctx, q.to, m / WALK_MPS)]); return ends.get(m); };
  // 步行與騎車可達的站合在一起（同一站取較快的）
  const merge = (walk, ride) => { const r = new Map(walk); for (const [s, x] of ride) { const o = r.get(s); if (!o || x.s < o.s) r.set(s, x); } return r; };
  const near = hav(q.from[0], q.from[1], q.to[0], q.to[1]) < 6000;                 // 近的行程半小時內就會還車，終點端也看即時車位
  const runOnce = (maxWalkM, fpMaxS, banned = null, { bike = false, at = t0, untilMs = Infinity } = {}) => {
    const [A, E] = endsOf(maxWalkM); let best = [];
    for (let tries = 0; tries < (bike ? 2 : 1); tries++) {
      const access = bike ? merge(A.res, B.reach(q.from, { noRent, noReturn })) : A.res, egress = bike ? merge(E.res, B.reach(q.to, near ? { end: true, noRent, noReturn } : { end: true })) : E.res;
      if (!access.size || !egress.size) break;
      const run = raptor(ctx, { t0: at, date, views: dv, access, egress, maxRounds: bike ? Math.min(4, maxRounds) : maxRounds, modes, fpMaxS, banned, latest: (untilMs - departMs) / 1000 + t0 + 60, ...(bike ? { bikes: B, noRent, noReturn } : {}) }), its = []; let redo = false;
      for (let k = 1; k <= run.K; k++) {
        let bs = -1, bt = Infinity; for (const [i, e] of egress) { const v = run.tauR[k][i] + e.s; if (v < bt) { bt = v; bs = i; } }
        if (bs < 0) continue; const legs = legsOf(ctx, run, k, bs); if (!legs) continue; legs[0].t0 = at;
        const eg = bike ? refineBikes(ctx, legs, egress, bs) : egress.get(bs); if (!eg) { redo = true; continue; }
        const it = finishItinerary(ctx, legs, { date, t0: at, reqT0: t0, eg, lastStop: bs }); if (it) its.push(it);
      }
      best = best.concat(its); if (!redo || its.length > 1) break;                                   // 有趕不上的：實際時間已經記下，再找一次
    }
    return { its: best, A, E };
  };
  // 第一次找到之後，後面幾次只找「還可能列出來」的時間範圍（省一大半時間）
  const boundOf = (L, minS, ratio) => { if (!L.length) return Infinity; const b = L.reduce((x, y) => (y.arriveAt < x.arriveAt ? y : x)); return Date.parse(b.arriveAt) + Math.max(minS, b.totalFromRequestS * ratio) * 1000; };
  const main = runOnce(W0, 600), lessWalk = runOnce(Math.min(500, W0), 300, null, { untilMs: boundOf(main.its, 3600, 1) });
  // 合併、去重；Pareto（抵達 × 轉乘 × 步行）
  const all = new Map(); for (const it of [...main.its, ...lessWalk.its]) if (!all.has(it._key)) all.set(it._key, it);
  let list = [...all.values()], widened = 0;
  if (!list.length && q.widen && W0 < WIDE_M) { list = runOnce(WIDE_M, 600).its; if (list.length) widened = WIDE_M; }   // 步行範圍內沒有方案：放寬到 2 公里再找一次，並註明
  const altIts = alternatives(ctx, list, (banned, untilMs) => runOnce(widened || W0, 600, banned, { untilMs }).its);
  // 去掉繞回同一站的方案（例如搭出去再搭回來只為了少走幾步，實測資料會出現），再取 Pareto：步行少不到 300 m 不算「比較好」
  const rideLegs = it => it.legs.filter(l => l.type.endsWith('_RIDE') && l.type !== 'BIKE_RIDE');
  const loops = it => { const seen = new Set(); for (const l of rideLegs(it)) { for (const s of [l.from.uid, l.to.uid]) { if (seen.has(s) && s !== l.from.uid) return true; } seen.add(l.from.uid); seen.add(l.to.uid); } return false; };
  // 下車又搭同一條公車路線（例如 203 → 203）：不算合理的轉乘（台鐵的 routeName 是車種，區間→區間是正常換車，不算）
  const sameTwice = it => { const r = rideLegs(it); return r.some((l, i) => i && l.mode === 'bus' && r[i - 1].mode === 'bus' && l.routeName && l.routeName === r[i - 1].routeName); };
  const sane = it => !loops(it) && !sameTwice(it);
  list = list.filter(sane);
  const WALK_TOL = 300, arr = it => Date.parse(it.arriveAt), dom = (b, a) => b.arriveAt <= a.arriveAt && b.transfers <= a.transfers && b.walkM <= a.walkM + WALK_TOL && (b.arriveAt < a.arriveAt || b.transfers < a.transfers || b.walkM < a.walkM - WALK_TOL);
  list = list.filter(a => !list.some(b => b !== a && dom(b, a)));
  // 替代路線（不搭最快方案的那幾條路線，例如捷運之外的公車）：不參加 Pareto，但同樣不能比最快的晚太多（見 alternatives）
  for (const it of altIts) if (!list.some(x => x._key === it._key) && sane(it)) list.push(it);
  // 同樣的路線組合只留一個（只差在哪一站上下車），除非步行差 WALK_TOL 以上
  const sig = it => it.legs.map(l => (l.type === 'BIKE_RIDE' ? 'B' : l.type.endsWith('_RIDE') ? l.mode + ':' + (l.mode === 'tra' || l.mode === 'thsr' ? '' : l.routeName) : '')).filter(Boolean).join('>');
  const cost = it => it.totalFromRequestS + 300 * it.transfers + 1.5 * it.walkS + 0.5 * it.waitS + 120 * it.bikeLegs;
  const uniq = L => { const out = []; for (const it of [...L].sort((a, b) => cost(a) - cost(b))) if (!out.some(x => sig(x) === sig(it) && x.walkM <= it.walkM + WALK_TOL)) out.push(it); return out; };
  list = uniq(list);
  // 有 YouBike 的方案：和不騎車的並列，但要真的有好處（比每個「轉乘不比它多、步行不比它多」的方案早 BIKE_GAIN_S 以上），最多 3 個
  if (B) {
    const untilMs = boundOf(list, 900, 0), cand = runOnce(W0, 600, null, { bike: true, untilMs }).its.filter(it => it.bikeLegs && it.bikeLegs <= 2 && sane(it));
    if (cand.length) { const { by, keyOf } = routeKeyIndex(ctx), ban = new Set(), b0 = cand.reduce((x, y) => (cost(y) < cost(x) ? y : x)); for (const l of b0._key.split('|')) { const p = store.patterns[+l.split(':')[0]]; if (p) for (const x of by.get(keyOf(p)) || []) ban.add(x); }
      cand.push(...runOnce(W0, 600, ban, { bike: true, untilMs }).its.filter(it => it.bikeLegs && it.bikeLegs <= 2 && sane(it))); }
    const ok = uniq(cand).filter(a => !list.some(b => arr(b) <= arr(a) + BIKE_GAIN_S * 1000 && b.transfers <= a.transfers && b.walkM <= a.walkM + WALK_TOL));
    list.push(...ok.filter(a => !ok.some(b => b !== a && dom(b, a) && b.bikeLegs <= a.bikeLegs)).slice(0, 3));
  }
  // 繞遠路的方案不列：比最早抵達的晚超過 max(30 分, 最早那個方案行程時間的一半)、又沒有比它少轉乘（少轉乘也最多晚 2 小時或 1.5 倍；例如西門→南港展覽館繞到桃園機場 189 分）；
  // 比較慢但轉乘比較少的（例如直達公車）照樣保留。基準用不騎車的方案，才不會因為騎車很快就把大眾運輸方案都刪掉
  if (list.length > 1) { const base = list.filter(it => !it.bikeLegs), best = (base.length ? base : list).reduce((x, y) => (y.arriveAt < x.arriveAt ? y : x)), lim = arr(best) + Math.max(30 * 60, best.totalFromRequestS * 0.5) * 1000; list = list.filter(it => arr(it) <= lim || (it.transfers < best.transfers && arr(it) <= arr(best) + Math.max(7200, best.totalFromRequestS * 1.5) * 1000)); }
  if (list.length > MAX_OPTIONS) { const keep = new Set([...list].sort((a, b) => cost(a) - cost(b)).slice(0, MAX_OPTIONS - 3)); for (const fn of [arr, it => it.transfers * 1e10 + arr(it), it => it.walkM]) keep.add(list.reduce((x, y) => (fn(y) < fn(x) ? y : x))); list = list.filter(it => keep.has(it)); }   // 太多看不完：留綜合最好的，加上最快、最少轉乘、最少步行
  // 不同的路線不到 3 種：補同一路線的下一班（有時刻表才補；兩小時內出發），標 later，不會說成是不同路線
  if (list.length && list.length < 3) {
    let cur = list.filter(it => !it.bikeLegs).sort((a, b) => arr(a) - arr(b))[0]; const T0 = departMs - t0 * 1000;
    while (cur && list.length < 3) {
      const f = rideLegs(cur)[0]; if (!f || f.timing.kind === 'frequency') break; const at = Math.round((Date.parse(cur.departAt) - T0) / 1000) + 60; if (at - t0 > 7200) break;
      const nx = runOnce(widened || W0, 600, null, { at }).its.filter(it => sane(it) && !list.some(x => x._key === it._key)).sort((a, b) => arr(a) - arr(b) || a.transfers - b.transfers)[0]; if (!nx) break;
      nx.later = true; list.push(nx); cur = nx;
    }
  }
  const tag = (name, fn) => { if (!list.length) return; const b = list.reduce((x, y) => (fn(y) < fn(x) ? y : x)); (b.tags ||= []).push(name); };
  tag('fastest', it => arr(it)); tag('fewestTransfers', it => it.transfers * 1e10 + arr(it)); const fast = list.length ? Math.min(...list.map(arr)) : 0;
  tag('leastWalking', it => (arr(it) - fast > 30 * 60e3 ? 1e12 : 0) + it.walkM * 1e4 + arr(it) / 1e3);
  if (list.some(it => it.fare && it.fare.complete)) tag('cheapest', it => (it.fare && it.fare.complete ? it.fare.total : 1e9) * 1e10 + arr(it));
  tag('recommended', cost);
  for (const it of list) { if (it.bikeLegs) (it.tags ||= []).push('bike'); if (it.later) (it.tags ||= []).push('later'); }
  list.sort((a, b) => arr(a) - arr(b) || a.transfers - b.transfers);
  for (const it of list) { it.tags ||= []; delete it._key; }
  // 只走路（起終點很近時）
  let walkOnly = null; const crow = hav(q.from[0], q.from[1], q.to[0], q.to[1]);
  if (crow <= (q.maxWalkM ?? 1000) * 1.5 && ctx.router) { const r = ctx.router.route({ from: q.from, to: q.to, profile: 'foot' }); if (!r.error) walkOnly = { distanceM: r.distanceM, durationS: r.durationS, geometry: r.coords }; }
  let bikeOnly = null; if (B) { const x = B.direct(q.from, q.to, { noRent, noReturn }); if (x) { const cs = B.coordsOf(x.a, x.b); bikeOnly = { from: B.out(x.a), to: B.out(x.b), distanceM: x.rideM, durationS: x.w1 + x.r + x.w2, rideS: x.r, walkM: x.m1 + x.m2, geometry: cs, estimated: true, source: BIKE_SRC }; } }
  const info = {}; for (const v of views) { const by = {}; v.day.info.forEach((x, pi) => { if (modes.has(store.patterns[pi].mode)) by[x] = (by[x] || 0) + 1; }); info[v.date] = by; }
  return { itineraries: list, walkOnly, bikeOnly, request: { date, departAt: new Date(departMs).toISOString(), modes: [...modes], maxWalkM: widened || W0, maxTransfers: maxRounds - 1, bike: !!B },
    access: { stops: main.A.res.size, snapped: main.A.snapped }, egress: { stops: main.E.res.size, snapped: main.E.snapped }, serviceInfo: info,
    notes: [widened ? `${W0} m 步行範圍內沒有方案，已放寬到 ${widened} m` : '', !main.A.res.size ? `起點 ${q.maxWalkM ?? 1000} m 步行範圍內沒有車站／站牌` : '', !main.E.res.size ? `終點 ${q.maxWalkM ?? 1000} m 步行範圍內沒有車站／站牌` : ''].filter(Boolean) };
}
