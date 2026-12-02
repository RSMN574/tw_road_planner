// tourism.mjs — v1.23：TDX 觀光資料（餐飲、旅宿、景點）併入店家搜尋；機車兩段式左轉標示
// 用合成資料，不連網：假的 fetchJson 模擬 TDX 分頁、失敗；假的地點檔測合併（補充 vs 新增）
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok, done } from './helpers.mjs';
const TT = await import('../server/places/tdx-tourism.mjs'), P = await import('../server/osm/poi.mjs'), { OsmRouter } = await import('../server/osm/router.mjs');
const { ST } = await import('../server/osm/access.mjs'), { HIGHWAYS } = await import('../server/osm/tags.mjs');

console.log('① 一筆 TDX 資料 → 精簡紀錄');
{ const s = TT.slimTourism('Restaurant', { RestaurantID: 'R1', RestaurantName: '佳樂蛋糕', PositionLat: 24.99234, PositionLon: 121.31392, PostalAddress: { City: '桃園市', Town: '桃園區', StreetAddress: '民生路124號' }, Telephones: [{ Tel: '03-1234567', Ext: 12 }], Description: 'x'.repeat(400), ServiceTimeInfo: '10:00-21:00' });
  ok('地址＝縣市＋鄉鎮＋街道；電話含分機；描述截短', s.addr === '桃園市桃園區民生路124號' && s.tel === '03-1234567#12' && s.desc.length === 161 && s.hours === '10:00-21:00' && s.lat === 249923400, JSON.stringify(s).slice(0, 160)); }
ok('沒有座標、在台灣外、沒有名稱 → 不收（不猜位置）', !TT.slimTourism('Hotel', { HotelID: 'H', HotelName: 'a' }) && !TT.slimTourism('Hotel', { HotelID: 'H', HotelName: 'a', PositionLat: 35, PositionLon: 139 }) && !TT.slimTourism('Hotel', { HotelID: 'H', HotelName: '', PositionLat: 24, PositionLon: 121 }));

console.log('② 分頁同步（TDX 每頁最多 500 筆）、失敗時沿用舊資料');
const mk = (set, n, off = 0) => Array.from({ length: n }, (_, k) => ({ [TT.TOURISM_SETS[set].idKey]: `${set}_${off + k}`, [TT.TOURISM_SETS[set].nameKey]: `${set}${off + k}`, PositionLat: 24 + k * 1e-4, PositionLon: 121 }));
const DIR = mkdtempSync(path.join(tmpdir(), 'tour-')), calls = [];
const fake = (sizes, fail = {}) => async p => { calls.push(p); const set = p.slice(1).split('?')[0], top = +/%24top=(\d+)/.exec(p)[1], skip = +/%24skip=(\d+)/.exec(p)[1];
  if (top > 500) return { status: 400, data: null, detail: 'limit 500' }; if (fail[set]) return { status: 503, data: null };
  return { status: 200, data: { value: mk(set, Math.max(0, Math.min(top, sizes[set] - skip)), skip) } }; };
{ const r = await TT.syncTourism(fake({ Restaurant: 1200, Hotel: 500, Attraction: 3 }), DIR);
  const rest = calls.filter(c => c.startsWith('/Restaurant'));
  ok('餐飲 1200 筆 → 3 頁（500、500、200）；剛好 500 筆的旅宿多問一頁確認沒有了', r.counts.Restaurant === 1200 && rest.length === 3 && calls.filter(c => c.startsWith('/Hotel')).length === 2 && r.counts.Attraction === 3, JSON.stringify(r.counts));
  ok('每頁 $top 不超過 500', calls.every(c => +/%24top=(\d+)/.exec(c)[1] <= 500)); }
{ const r = await TT.syncTourism(fake({ Restaurant: 10, Hotel: 10, Attraction: 10 }, { Hotel: true }), DIR), f = TT.readTourism(path.join(DIR, TT.TOURISM_FILE));
  ok('旅宿這次失敗 → 沿用上次的 500 筆，其他照常更新', r.counts.Hotel === 500 && r.counts.Restaurant === 10 && f.sets.Hotel.length === 500 && r.report.some(x => /沿用上次/.test(x)), r.report.join('；')); }

console.log('③ 併入店家資料：名稱相近、80 m 內 → 補充那筆 OSM；否則新增');
const E7 = x => Math.round(x * 1e7), base = { id: [], name: [], en: [], brand: [], alt: [], cat: [], lat: [], lon: [], addr: [], hours: [], phone: [], web: [], level: [], area: [], cuis: [] };
const D = JSON.parse(JSON.stringify(base)); const addOsm = (id, name, cat, la, lo) => { for (const [k, v] of Object.entries({ id, name, en: '', brand: '', alt: '', cat, lat: E7(la), lon: E7(lo), addr: '', hours: 'Mo-Su 10:00-20:00', phone: '', web: '', level: '', area: 0, cuis: '' })) D[k].push(v); };
addOsm('n1', '佳樂蛋糕', 'bakery', 24.99234, 121.31392); addOsm('n2', '海景民宿', 'hotel', 24.0, 121.6);
const T = { fetchedAt: 1, sets: {
  Restaurant: [{ set: 'Restaurant', id: 'R1', name: '佳樂蛋糕桃園店', alt: [], lat: E7(24.99240), lon: E7(121.31395), addr: '桃園市桃園區民生路124號', tel: '03-1234567', web: '', hours: '10:00-21:00', desc: '以波士頓派聞名' }],
  Hotel: [{ set: 'Hotel', id: 'H1', name: '海景民宿', alt: [], lat: E7(24.0050), lon: E7(121.6), addr: '花蓮縣', tel: '', web: '', hours: '', desc: '' },      // 同名但 550 m 外 → 另一間
          { set: 'Hotel', id: 'H2', name: '山中小屋', alt: ['山屋'], lat: E7(23.9), lon: E7(121.0), addr: '南投縣', tel: '049-111', web: 'https://example.tw', hours: '', desc: '木造' }],
  Attraction: [] } };
const M = P.mergeTourism(D, T), X = P.buildIndex(M);
ok('名稱相近（佳樂蛋糕 ⊂ 佳樂蛋糕桃園店）、7 m 內 → 補到 OSM，不重複列', M.tourismStats.enriched === 1 && M.tour[0] && M.tour[0].desc === '以波士頓派聞名' && M.addr[0] === '桃園市桃園區民生路124號' && M.phone[0] === '03-1234567', JSON.stringify(M.tourismStats));
ok('同名但距離 550 m、對不到的 → 新增（id t:…、類別依資料集）', M.id.includes('t:H1') && M.id.includes('t:H2') && M.cat[M.id.indexOf('t:H2')] === 'hotel' && M.tourismStats.added.Hotel === 2);
{ const d = P.poiDetail(X, P.findPoi(X, 't:H2')); ok('新增的觀光署地點：詳細資料標示來源、介紹；營業時間不放進 OSM 格式（不判斷營業中）', d.source.includes('觀光署') && d.tdx.kind === 'tourism' && d.tdx.description === '木造' && d.hours === null && d.open === 'unknown' && d.website === 'https://example.tw', JSON.stringify(d.tdx)); }
{ const d = P.poiDetail(X, 0); ok('補充過的 OSM 地點：保留 OSM 營業時間判斷，另附觀光署介紹', d.hoursEvaluable && d.tourism && d.tourism.description === '以波士頓派聞名' && d.osm && d.osm.id === '1'); }
{ const r = P.searchPois(X, { q: '山屋', near: [23.9, 121.0] }); ok('別名（AlternateNames）也能搜', r.results[0] && r.results[0].name === '山中小屋'); }

console.log('④ 機車兩段式左轉（道路交通安全規則第 99 條：同向三車道以上）');
{ const hw = n => HIGHWAYS.indexOf(n);
  const fakeR = (lanes, hwName, oneway) => Object.assign(Object.create(OsmRouter.prototype), { g: { E: { way: Int32Array.from([0]) }, W: { lanes: Uint8Array.from([lanes]), hw: Uint8Array.from([hw(hwName)]) } }, status: a => (a === 1 && oneway ? ST.ONEWAY : ST.ALLOWED) });
  ok('雙向 6 車道（同向 3）→ 要兩段式', fakeR(6, 'secondary', false).twoStageLeft(0, 2) === 'yes');
  ok('雙向 4 車道（同向 2）→ 不用', fakeR(4, 'primary', false).twoStageLeft(0, 2) === null);
  ok('單行道 3 車道 → 要兩段式', fakeR(3, 'secondary', true).twoStageLeft(0, 2) === 'yes');
  ok('沒有車道資料的省道／主要道路 → maybe（依現場標誌）；一般道路 → 不標', fakeR(0, 'primary', false).twoStageLeft(0, 2) === 'maybe' && fakeR(0, 'residential', false).twoStageLeft(0, 2) === null); }
done();
