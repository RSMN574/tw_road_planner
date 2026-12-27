// bike.mjs — YouBike 接駁與多方案（v1.25）：站點正規化、起終點接駁、轉乘騎車、好處門檻、關閉、即時車輛數（沒車就換站）、回程班次推估、借用當日班表、下一班
import { createStore } from '../server/transit/timetable-store.mjs';
import { buildBus } from '../server/transit/bus-provider.mjs';
import { makeContext } from '../server/transit-engine.mjs';
import { planTransit } from '../server/transit/raptor.mjs';
import { normalizeBikes, BIKE, BIKE_CITIES } from '../server/transit/bike-engine.mjs';
import { createBikeLive } from '../server/transit/bike-live.mjs';
import { createRealtimeCache } from '../server/transit/realtime-cache.mjs';
import { datasetList } from '../server/transit/snapshot.mjs';
let fails = 0; const ok = (n, c, x = '') => { console.log((c ? '  ✓ ' : '  ✗ ') + n + (x ? '｜' + x : '')); if (!c) fails++; };
const M = 1 / 111320 / Math.cos(25 * Math.PI / 180), at = (x, y = 0) => [25 + y / 110574, 121.5 + x * M];           // 公尺座標
const pos = p => ({ PositionLat: p[0], PositionLon: p[1] }), WEEK = { Sunday: 1, Monday: 1, Tuesday: 1, Wednesday: 1, Thursday: 1, Friday: 1, Saturday: 1 };
const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const route = (uid, dir, stops) => ({ RouteUID: uid, SubRouteUID: uid, RouteName: { Zh_tw: uid }, SubRouteName: { Zh_tw: uid }, Direction: dir, City: 'Taipei', Stops: stops.map(([id, p], i) => ({ StopUID: id, StopID: id, StopName: { Zh_tw: id }, StopSequence: i + 1, StopPosition: pos(p) })) });
const table = (uid, dir, stops, starts, step, extra = {}) => ({ RouteUID: uid, SubRouteUID: uid, Direction: dir, ...extra, Timetables: starts.map((s, k) => ({ TripID: uid + k, ServiceDay: extra.BusDate ? undefined : WEEK, StopTimes: stops.map((x, i) => ({ StopSequence: i + 1, StopUID: x[0], ArrivalTime: hm(s + i * step), DepartureTime: hm(s + i * step) })) })) });
const bike = (uid, p, name = uid) => ({ StationUID: uid, StationName: { Zh_tw: 'YouBike2.0_' + name }, StationPosition: pos(p), BikesCapacity: 20 });
const when = s => Date.parse(`2026-12-28T${s}:00+08:00`);
const plan = (ctx, from, to, t, q = {}) => planTransit(ctx, { from, to, departMs: when(t), maxWalkM: 800, ...q });
const bikes = it => it.legs.filter(l => l.type === 'BIKE_RIDE'), rides = it => it.legs.filter(l => l.type.endsWith('_RIDE') && l.type !== 'BIKE_RIDE').map(l => l.routeName);
// 時間前後相接、位置連續
const chained = it => { let t = Date.parse(it.departAt), p = null; for (const l of it.legs) { if (Math.abs(Date.parse(l.departAt) - t) > 1000) return false; t = Date.parse(l.arriveAt); if (l.type === 'WAIT') continue; if (p && l.from.uid && p !== l.from.uid) return false; p = l.to.uid || null; } return Math.abs(t - Date.parse(it.arriveAt)) < 1000; };

console.log('① 資料');
{ const b = normalizeBikes([bike('A', at(0), '捷運站'), { StationUID: 'X', StationPosition: {} }, null], 'Taipei');
  ok('站名去掉「YouBike2.0_」、沒有座標的不收', b.length === 1 && b[0].name === '捷運站' && b[0].city === 'Taipei');
  const L = datasetList('all', [], { extras: true }).filter(d => d.group === 'bike');
  ok('全台同步：只問有公共自行車資料的縣市', L.length === BIKE_CITIES.length && L.every(d => d.optional) && !L.some(d => /Keelung/.test(d.path)), String(L.length));
  ok('同步範圍只有基隆 → 不問 YouBike', !datasetList('Keelung', [], { extras: true }).some(d => d.group === 'bike')); }

// 東西向：幹線 T（0 → 10 km）；起點在幹線起站南方 2 km（走不到），附近有 YouBike
const T = [['T1', at(0)], ['T2', at(5000)], ['T3', at(10000)]], bus = r => buildBus(r, {});
const mk = (rows, sched, bk, daily) => { const b = bus({ stopOfRoute: rows, schedule: sched, ...(daily ? { daily } : {}) }), store = createStore({ bus: b }); return makeContext(store, { bikes: normalizeBikes(bk, 'Taipei') }, null); };

console.log('② 起點、終點騎車接駁');
{ const S = at(0, -2000), BK = [bike('B1', at(50, -2000)), bike('B2', at(60, 0)), bike('B3', at(10050, 0)), bike('B4', at(10000, 1500))];
  const c = mk([route('T', 0, T)], [table('T', 0, T, [480, 500, 520, 540, 560], 10)], BK);
  const r = plan(c, S, at(10000, 100), '08:00'), it = r.itineraries.find(x => x.bikeLegs);
  ok('走不到站牌、騎得到 → 有方案，而且標示 YouBike', !!it && bikes(it)[0].from.uid === 'B1' && bikes(it)[0].to.uid === 'B2' && it.tags.includes('bike'));
  ok('時間前後相接、位置連續', chained(it)); ok('騎車時間含借還車、標示推估；費用沒有計入有註明', bikes(it)[0].durationS >= BIKE.rentS + BIKE.returnS + 2000 / BIKE.mps && it.estimated && it.notes.some(n => /費用沒有計入/.test(n)));
  ok('bike:false → 不用 YouBike', plan(c, S, at(10000, 100), '08:00', { bike: false }).itineraries.length === 0);
  const e = plan(c, S, at(10000, 1600), '08:00').itineraries.find(x => x.bikeLegs === 2); ok('起點與終點都騎車', !!e && chained(e) && bikes(e)[1].to.uid === 'B4');
  const nr = plan(c, S, at(10000, 100), '08:00', { noRent: ['B1'] }); ok('起點附近唯一的站沒車 → 不假裝可以騎', nr.itineraries.length === 0); }

console.log('③ 轉乘騎車；沒有好處就不列');
{ const U = [['U1', at(5000, 1500)], ['U2', at(5000, 6000)]], BK = [bike('C1', at(5050, 0)), bike('C2', at(5050, 1500))];
  const c = mk([route('T', 0, T), route('U', 0, U)], [table('T', 0, T, [480, 500], 10), table('U', 0, U, [510, 530, 550], 10)], BK), r = plan(c, at(0, 50), at(5000, 6050), '07:55'), it = r.itineraries[0];
  ok('兩條路線的站相距 1.5 km：下車騎 YouBike 轉乘', !!it && rides(it).join('>') === 'T>U' && bikes(it).length === 1 && chained(it), it && it.legs.map(l => l.type).join());
  const near = mk([route('T', 0, T)], [table('T', 0, T, [480, 500, 520], 10)], [bike('N1', at(30, -300)), bike('N2', at(40, 0)), bike('N3', at(10000, 0))]), q = plan(near, at(0, -300), at(10000, 50), '07:50');
  ok('走 300 m 就到站：不推薦多騎一段', q.itineraries.length > 0 && q.itineraries.every(x => !x.bikeLegs)); }

console.log('④ 全程騎車（近距離）');
{ const c = mk([route('T', 0, T)], [table('T', 0, T, [480], 10)], [bike('D1', at(0, 3000)), bike('D2', at(2500, 3000))]), r = plan(c, at(0, 3050), at(2500, 3050), '08:00');
  ok('沒有公車也給全程 YouBike 的時間', r.bikeOnly && r.bikeOnly.from.uid === 'D1' && r.bikeOnly.durationS > 600 && r.bikeOnly.estimated); }

console.log('⑤ 只有去程有班次：回程用去程推估');
{ const back = [...T].reverse(), rows = [route('R', 0, T), route('R', 1, back)], c = mk(rows, [table('R', 0, T, [480, 500, 520], 10)], []), p = c.store.patterns.find(x => x.direction === 1);
  ok('回程班次＝去程到終點＋掉頭，標示推估', p.trips.length === 3 && p.trips.every(t => t.est && t.derived === 'return') && p.trips[0].dep[0] === (500 * 60 + 180), String(p.trips[0] && p.trips[0].dep[0]));
  const r = plan(c, at(10000, 50), at(0, 50), '08:25').itineraries[0]; ok('可以搭回程，並註明是推估', !!r && r.notes.some(n => /折返推估/.test(n)) && r.estimated);
  const far = back.map(([id, q], i) => [id + 'x', i ? q : at(20000)]), c2 = mk([route('R', 0, T), route('R', 1, far)], [table('R', 0, T, [480], 10)], []);
  ok('回程起站離去程終點很遠 → 不推', c2.store.patterns.find(x => x.direction === 1).trips.length === 0); }

console.log('⑥ 整個縣市只有別天的當日班表');
{ const d = [table('K', 0, T, [480, 540], 10, { BusDate: '2026-08-24' }), table('K', 0, T, [600], 10, { BusDate: '2026-08-22' })], c = mk([route('K', 0, T)], [], [], d), r = plan(c, at(0, 50), at(10000, 50), '07:50').itineraries[0];
  ok('平日借平日的班表，註明借用日期', !!r && r.departAt.startsWith('2026-12-27T23:') && r.notes.some(n => n.includes('借用 2026-08-24')), r && r.notes.join('；')); }

console.log('⑦ 只有一條路線時補下一班');
{ const c = mk([route('T', 0, T)], [table('T', 0, T, [480, 500, 520, 540], 10)], []), r = plan(c, at(0, 50), at(10000, 50), '07:55');
  ok('三班都列出，後面的標「下一班」', r.itineraries.length === 3 && r.itineraries.filter(x => x.tags.includes('later')).length === 2 && !r.itineraries[0].later, r.itineraries.map(x => x.departAt.slice(11, 16)).join()); }

console.log('⑧ 即時車輛數');
{ const S = at(0, -2000), BK = [bike('B1', at(50, -2000)), bike('B1b', at(-200, -2000)), bike('B2', at(60, 0))], c = mk([route('T', 0, T)], [table('T', 0, T, [480, 500, 520], 10)], BK), now = when('07:55');
  const run = q => plan(c, S, at(10000, 100), '07:55', { noRent: String(q.noRent || '').split(',').filter(Boolean), noReturn: String(q.noReturn || '').split(',').filter(Boolean) });
  const av = (u, n, m = 5) => ({ StationUID: u, ServiceStatus: 1, AvailableRentBikes: n, AvailableReturnBikes: m }); let calls = 0;
  const live = data => createBikeLive({ cache: createRealtimeCache(), fetchJson: async p => { calls++; return p.startsWith('/Bike/Availability/City/Taipei') ? data : { status: 404 }; } });
  const p0 = run({}); let n = 0; const rep = async q => { n++; return run(q); };
  const a = await live({ status: 200, data: [av('B1', 7), av('B1b', 3), av('B2', 1, 9)] })(p0, now, rep), la = bikes(a.itineraries.find(x => x.bikeLegs))[0];
  ok('有車 → 標示可借、可還數量，不重新規劃', la.live.bikes === 7 && la.live.docks === 9 && n === 0 && calls === 1); ok('不改到快取裡的原始結果', !bikes(p0.itineraries.find(x => x.bikeLegs))[0].live);
  const b = await live({ status: 200, data: [av('B1', 0), av('B1b', 3), av('B2', 1, 9)] })(p0, now, rep), lb = bikes(b.itineraries.find(x => x.bikeLegs))[0]; ok('最近的站沒車 → 改到別站借', n === 1 && lb.from.uid === 'B1b' && lb.live.bikes === 3);
  const e = await live({ status: 500 })(p0, now, rep), le = e.itineraries.find(x => x.bikeLegs); ok('抓不到即時資料 → 方案照給，註明沒有即時車輛數', bikes(le)[0].live.bikes === null && le.notes.some(x => /沒有即時車輛數/.test(x)) && n === 1); }

console.log(fails ? `\n✗ ${fails} 項失敗` : '\n✓ YouBike 與多方案測試全部通過'); process.exit(fails ? 1 : 0);
