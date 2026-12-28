// MySQL 地點／路名查詢（v1.27）：匯入 → 查詢和記憶體版逐一比對；版本不同、逾時、候選太多、連不上時退回記憶體；重新匯入後快取要換新
// 用假的資料庫（只懂 lookup-sync／mysql-lookup 用到的那幾種 SQL）；真的 MySQL 要另外用 npm run lookup:sync 驗證
import assert from 'node:assert/strict';
import { buildIndex, nearbyPois, poiDetail, searchPois } from '../server/osm/poi.mjs';
import { createMysqlLookup, MAX_CAND, sourceKey, SUFFIX_LEN, suffixes } from '../server/lookup/mysql-lookup.mjs';
import { rankRoads } from '../server/lookup/roads.mjs';
import { importLookup } from '../tools/lookup-sync.mjs';

let n = 0; const t = async (name, f) => { await f(); n++; console.log('  ok', name); };
class FakeDb {
  constructor() { this.t = new Map(); this.desc = 'fake'; this.count = 0; this.fail = null; }
  tab(x) { if (!this.t.has(x)) throw Object.assign(new Error('no table ' + x), { code: 'ER_NO_SUCH_TABLE' }); return this.t.get(x); }
  async close() {}
  async query(sql, p = []) {
    this.count++; if (this.fail) throw this.fail; let m; const pre = v => { assert.ok(v.endsWith('%')); return v.slice(0, -1).replace(/\\([\\%_])/g, '$1'); };
    if ((m = /^DROP TABLE (?:IF EXISTS )?(.+)$/.exec(sql))) { for (const x of m[1].split(', ')) this.t.delete(x); return []; }
    if ((m = /^CREATE TABLE IF NOT EXISTS (\w+) LIKE/.exec(sql)) || (m = /^CREATE TABLE IF NOT EXISTS (\w+)/.exec(sql))) { if (!this.t.has(m[1])) this.t.set(m[1], []); return []; }
    if ((m = /^CREATE TABLE (\w+)/.exec(sql))) { assert.ok(!this.t.has(m[1])); this.t.set(m[1], []); return []; }
    if ((m = /^INSERT (?:IGNORE )?INTO (\w+) VALUES \?$/.exec(sql))) { this.tab(m[1]).push(...p[0]); return []; }
    if (/^ANALYZE/.test(sql)) return [];
    if ((m = /^RENAME TABLE (.+)$/.exec(sql))) { for (const r of m[1].split(', ')) { const [a, b] = r.split(' TO '); this.t.set(b, this.tab(a)); this.t.delete(a); } return []; }
    if (/^REPLACE INTO bp_meta/.test(sql)) { const o = new Map(this.tab('bp_meta')); for (const [k, v] of p[0]) o.set(k, v); this.t.set('bp_meta', [...o]); return []; }
    if (sql === 'SELECT k, v FROM bp_meta') return this.tab('bp_meta').map(([k, v]) => ({ k, v }));
    const lim = +(/LIMIT (\d+)/.exec(sql) || [0, 1e9])[1], poi = r => ({ id: r[0], pid: r[1], cat: r[2], lat: r[3], lon: r[4], road: r[6], doc: r[7] }), P = () => this.tab('bp_poi');
    if (/JOIN \(SELECT DISTINCT id FROM bp_poi_suffix/.test(sql)) { const k = pre(p[0]), ids = new Set(this.tab('bp_poi_suffix').filter(r => r[0].startsWith(k)).map(r => r[1]).slice(0, lim)); return P().filter(r => ids.has(r[0])).map(poi); }
    if (/JOIN \(SELECT DISTINCT id FROM bp_road_suffix/.test(sql)) { const k = pre(p[0]), ids = new Set(this.tab('bp_road_suffix').filter(r => r[0].startsWith(k)).map(r => r[1])); return this.tab('bp_road').filter(r => ids.has(r[0])).map(r => ({ id: r[0], name: r[1], pts: r[2] })); }
    if (/WHERE p.pid = \?$/.test(sql)) return P().filter(r => r[1] === p[0]).map(poi);
    if (/p.cat = \? AND p.naddr LIKE/.test(sql)) { const k = pre(p[1]).slice(1); return P().filter(r => r[2] === p[0] && r[5].includes(k)).slice(0, lim).map(poi); }
    if (/p.lat BETWEEN/.test(sql)) { const q = [...p], c = /p.cat = \?/.test(sql) ? q.shift() : null; return P().filter(r => (!c || r[2] === c) && r[3] >= q[0] && r[3] <= q[1] && r[4] >= q[2] && r[4] <= q[3]).slice(0, lim).map(poi); }
    throw new Error('假資料庫不懂：' + sql);
  }
}
// 3000 個固定亂數的地點
const COLS = ['id', 'cat', 'lat', 'lon', 'name', 'en', 'brand', 'alt', 'addr', 'hours', 'phone', 'web', 'level', 'area', 'cuis', 'ext', 'tour'];
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)];
const D = Object.fromEntries(COLS.map(c => [c, []]));
const add = o => { for (const c of COLS) D[c].push(o[c] ?? (c === 'ext' || c === 'tour' ? null : c === 'area' ? 0 : '')); };
for (let i = 0; i < 3000; i++) {
  const [name, brand, cat] = pick([['7-ELEVEN', '7-ELEVEN', 'convenience'], ['全家便利商店', '全家', 'convenience'], ['台灣中油', '中油', 'fuel'], ['', '', 'fuel'], ['老王牛肉麵', '', 'restaurant'], ['100%_咖啡', '', 'cafe']]);
  add({ id: 'n' + i, cat, name: name && name + pick(['', ' 逢甲門市', ' 信義店', '一中店']), brand, en: name === '老王牛肉麵' ? 'Wang Beef' : '', addr: pick(['', '', `台中市西屯區${pick(['福星路', '文華路'])}${i}號`]), hours: pick(['', '24/7', 'Mo-Su 08:00-20:00']), lat: Math.round((24.1 + rnd() * 0.2) * 1e7), lon: Math.round((120.6 + rnd() * 0.2) * 1e7) });
}
add({ id: 'n9001', cat: 'attraction', name: '逢甲夜市', lat: 241790000, lon: 1206450000 });
const X = buildIndex(D), roads = [{ name: '福星路', pts: [[241780000, 1206460000, 1], [242500000, 1207000000, 2]] }, { name: '福星北路', pts: [[241800000, 1206400000, 1]] }, { name: '文華路', pts: [[241770000, 1206470000, 3]] }];
const info = { loaded: true, version: 'g1', poi: { available: true, version: '2+x' } }, src = { pois: D, roads, roadNear: () => '測試路' }, NOW = Date.parse('2026-12-29T10:00+08:00');
const db = new FakeDb(), quiet = { log: () => {} }; let clock = NOW;
const make = (o = {}) => createMysqlLookup({ open: async () => db, info: () => info, now: () => clock, ...quiet, ...o });
const plain = r => JSON.parse(JSON.stringify(r, (k, v) => (k === 'nearRoad' || k === 'source' ? undefined : v)));
const near = '24.18,120.65', N = { lat: 24.18, lon: 120.65 };

await t('字尾：每個位置都有、長度有上限、不切開表情符號', () => { assert.deepEqual(suffixes(['abc']).sort(), ['abc', 'bc', 'c']); assert.ok(suffixes(['字'.repeat(90)]).every(s => s.length <= SUFFIX_LEN)); for (const s of suffixes(['😀店'])) assert.ok(!/^[\uDC00-\uDFFF]/.test(s)); });
await t('匯入：五張表換上新的，沒有留下暫存表', async () => { const r = await importLookup(db, src, sourceKey(info), { extraKey: 'a' }); assert.equal(r.pois, 3001); assert.equal(r.roads, 3); assert.deepEqual([...db.t.keys()].sort(), ['bp_meta', 'bp_poi', 'bp_poi_suffix', 'bp_road', 'bp_road_suffix']); });
await t('搜尋：和記憶體版結果完全相同（店名、品牌、類別、地址、英文、％與底線、店名＋地標）', async () => {
  const L = make(); let hit = 0;
  for (const q of ['7-11', '7-eleven', '全家', '全家 逢甲', '牛肉麵', 'wang', '加油站', '便利商店', '中油 福星路', '100%_', '%', '逢甲夜市', '逢甲夜市 加油站', '福星路 加油站', '沒有這家店', '信義店']) for (const at of [null, near]) for (const x of [{}, { openNow: '1' }, { limit: 40 }]) {
    const r = await L.osmPoiSearch({ q, ...(at ? { near: at } : {}), ...x }); if (!r) continue; hit++;
    const mem = searchPois(X, { q, near: at ? [N.lat, N.lon] : null, openNow: !!x.openNow, limit: x.limit || 15, now: NOW }); assert.deepEqual(plain(r), plain(mem), `${q}｜${at}｜${JSON.stringify(x)}`);
  }
  assert.ok(hit >= 80, '大多數查詢要真的由資料庫回答：' + hit); assert.equal(L.stats().errors, 0);
});
await t('附近、詳細資料、路名', async () => {
  const L = make(), r = await L.osmPoiNearby({ at: near, radius: 2000, category: 'fuel' }); assert.ok(r.results.length); assert.deepEqual(plain(r), plain(nearbyPois(X, { ...N, category: 'fuel', radiusKm: 2, limit: 20, now: NOW })));
  assert.deepEqual(plain(await L.osmPoiDetail({ id: 'n5' })), plain(poiDetail(X, 5, NOW))); assert.equal(await L.osmPoiDetail({ id: '沒有' }), null);
  assert.deepEqual(await L.osmSearch({ q: '福星', near }), rankRoads('福星', roads.slice(0, 2), [N.lat, N.lon])); assert.equal((await L.osmSearch({ q: '福星路', near })).results[0].name, '福星路');
});
await t('參數有錯交給原本的程式報錯，不當成連線問題', async () => { const L = make(); for (const p of [{}, { q: 'a', near: 'x' }, { q: 'a', category: 'nope' }, { q: 'a', bbox: '1,2' }]) assert.equal(await L.osmPoiSearch(p), null); assert.equal(L.stats().errors, 0); assert.equal(await L.osmPoiNearby({ at: near, radius: 9e9 }), null); });
await t('道路圖版本和匯入的不同：不用 MySQL', async () => { const L = make({ info: () => ({ ...info, version: 'g2' }) }); assert.equal(await L.osmPoiSearch({ q: '全家' }), null); assert.equal(L.stats().state, 'stale'); });
await t('資料庫出錯：退回記憶體，等一段時間才再試，之後恢復', async () => {
  const L = make({ retryMs: 1000 }); assert.ok(await L.osmPoiSearch({ q: '全家' })); db.fail = Object.assign(new Error('x'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT' });
  assert.equal(await L.osmPoiSearch({ q: '牛肉麵' }), null); assert.equal(L.stats().state, 'down'); const c = db.count; assert.equal(await L.osmPoiSearch({ q: '牛肉麵' }), null); assert.equal(db.count, c, '冷卻期間不該再問資料庫');
  db.fail = null; clock += 1500; assert.ok(await L.osmPoiSearch({ q: '牛肉麵' })); assert.equal(L.stats().state, 'ready');
});
await t('連不上資料庫：退回記憶體，不會丟出例外', async () => { const L = make({ open: async () => { throw Object.assign(new Error('no'), { code: 'ECONNREFUSED' }); } }); assert.equal(await L.osmPoiSearch({ q: '全家' }), null); assert.equal(L.stats().error, 'ECONNREFUSED'); });
await t('候選太多：退回記憶體，不算錯誤', async () => { const s = db.t.get('bp_poi'), big = Array.from({ length: MAX_CAND + 1 }, (_, i) => { const r = [...s[0]]; r[0] = i; return r; }), sf = db.t.get('bp_poi_suffix'); db.t.set('bp_poi', big); db.t.set('bp_poi_suffix', big.map(r => ['測', r[0]])); const L = make(); assert.equal(await L.osmPoiSearch({ q: '測' }), null); assert.deepEqual([L.stats().tooMany, L.stats().errors], [1, 0]); db.t.set('bp_poi', s); db.t.set('bp_poi_suffix', sf); });
await t('只更新地點檔（道路圖版本相同）後重新匯入：1 分鐘內換成新資料', async () => {
  const L = make(); assert.equal((await L.osmPoiSearch({ q: '新開的店' })).results.length, 0); add({ id: 'n9002', cat: 'cafe', name: '新開的店', lat: 241790000, lon: 1206450000 }); await new Promise(r => setTimeout(r, 5));
  await importLookup(db, src, sourceKey(info), { extraKey: 'b' }); clock += 61e3; assert.equal((await L.osmPoiSearch({ q: '新開的店' })).results.length, 1);
});
console.log(`MySQL 查詢：${n} 項通過`);
