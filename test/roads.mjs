// roads.mjs — v1.28 路名搜尋與出口路標：文字正規化、索引檔（建立、讀寫、損壞）、道路／路口／門牌查詢、出口與方向、步驟精簡、目的地在哪一側、API
import http from 'node:http';
import { existsSync, mkdtempSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HIGHWAYS } from '../server/osm/tags.mjs';
import { fold, openRoadIndex, parseDoor, refLabel, ROAD_FILE, writeRoadIndex } from '../server/lookup/road-index.mjs';
import { createRoadSearch, roadSearchLoader } from '../server/lookup/road-search.mjs';
import { buildRoadIndex, createAreas, joinRings } from '../tools/osm/osm-roads.mjs';
import { arrivalSide, createSigns, trimSteps } from '../server/osm/signs.mjs';
import { VoiceTemplates as T } from '../js/voice.js';
import { turnIcon } from '../js/ui-icons.js';
let fails = 0; const ok = (n, c, x = '') => { console.log((c ? '  ✓ ' : '  ✗ ') + n + (x ? '｜' + x : '')); if (!c) fails++; };
const hw = k => HIGHWAYS.indexOf(k);

console.log('① 文字');
ok('一段＝1段、二十三街＝23街、五〇一＝501、台＝臺、全形＝半形', fold('台灣大道三段') === '臺灣大道3段' && fold('二十三街') === '23街' && fold('五〇一巷') === '501巷' && fold('中山路 １段') === '中山路1段');
ok('編號 → 國道、省道、縣道', refLabel('1', 'motorway') === '國道1號' && refLabel('61', 'trunk') === '台61線' && refLabel('127', 'secondary') === '縣道127' && refLabel('台74', 'trunk') === '台74線');
ok('門牌：12號、3之1號、12-1；不是號碼的不收', [['12號', '12,0'], ['3之1號', '3,1'], ['12-1', '12,1']].every(([a, b]) => String(parseDoor(a)) === b) && parseDoor('臨') === null && parseDoor('0') === null);

console.log('② 行政區');
{ const r = joinRings([[1, 2, 3], [5, 4, 3], [5, 1], [8, 9]]); ok('界線的 way 方向不一也接得起來；沒接成環的不用', r.length === 1 && r[0][0] === r[0][r[0].length - 1] && r[0].length === 6);
  const sq = (a, b, c, d) => [Int32Array.from([a, b, a, d, c, d, c, b, a, b])], f = createAreas([{ name: '臺中市', level: 4, rings: sq(0, 0, 100, 100) }, { name: '西區', level: 7, rings: sq(0, 0, 50, 50) }]);
  ok('在區內＝縣市＋區、只在縣市內＝縣市、外面＝空', f(10, 10) === '臺中市西區' && f(80, 80) === '臺中市' && f(200, 200) === ''); }

console.log('③ 建立索引與搜尋');
// 五條路：中山路一段（東西向，跨兩區）與五權路、二十一街相交；北區另有一條五權路；國道不和任何路相交
const P = [[24.150, 120.650], [24.150, 120.652], [24.150, 120.654], [24.150, 120.662], [24.146, 120.652], [24.154, 120.652], [24.156, 120.654], [24.170, 120.670], [24.174, 120.670], [24.180, 120.600], [24.190, 120.600]].map(p => p.map(x => Math.round(x * 1e7)));
const ways = [['中山路一段', '', 'primary', [[0, 1], [1, 2]]], ['中山路一段', '', 'primary', [[2, 3]]], ['五權路', '', 'secondary', [[4, 1], [1, 5]]], ['大墩二十一街', '', 'residential', [[2, 6]]], ['五權路', '', 'residential', [[7, 8]]], ['中山高速公路', '1', 'motorway', [[9, 10]]]];
const strings = [...new Set(['', ...ways.flatMap(w => [w[0], w[1]])])], ed = ways.flatMap((w, i) => w[3].map(([u, v]) => ({ u, v, way: i }))), m = (a, b) => Math.round(Math.hypot((a[0] - b[0]) / 1e7 * 110574, (a[1] - b[1]) / 1e7 * 101500));
const edgeOff = [0]; for (const w of ways) edgeOff.push(edgeOff[edgeOff.length - 1] + w[3].length);
const g = { V: { lat: P.map(p => p[0]), lon: P.map(p => p[1]) }, E: { u: ed.map(e => e.u), v: ed.map(e => e.v), way: ed.map(e => e.way), len: ed.map(e => m(P[e.u], P[e.v])), goff: [...ed.map((_, i) => i * 2), ed.length * 2] },
  G: { lat: ed.flatMap(e => [P[e.u][0], P[e.v][0]]), lon: ed.flatMap(e => [P[e.u][1], P[e.v][1]]) }, W: { n: ways.length, edgeOff, hw: ways.map(w => hw(w[2])), name: ways.map(w => strings.indexOf(w[0])), ref: ways.map(w => strings.indexOf(w[1])) }, strings };
const west = '臺中市西區', north = '臺中市北區', areaAt = (la, lo) => (lo < 120.66e7 ? west : north);
const D = [[0, 1, 0, 24.1501, 120.6502], [0, 99, 0, 24.1501, 120.6530], [0, 99, 0, 24.1502, 120.6531], [0, 101, 2, 24.1501, 120.6532], [1, 8, 0, 24.1600, 120.6400], [2, 5, 0, 24.1720, 120.6701]];
const addr = { streets: [{ area: west, name: '中山路1段' }, { area: west, name: '五權路12巷' }, { area: north, name: '五權路' }], g: Int32Array.from(D, d => d[0]), key: Uint32Array.from(D, d => d[1] * 65536 + d[2]), lat: Int32Array.from(D, d => Math.round(d[3] * 1e7)), lon: Int32Array.from(D, d => Math.round(d[4] * 1e7)) };
const dir = mkdtempSync(path.join(tmpdir(), 'roads-')), file = path.join(dir, ROAD_FILE), R = buildRoadIndex({ g, addr, areaAt }); writeRoadIndex(file, R);
const X = openRoadIndex(file), S = createRoadSearch(X), q = (s, o) => S.search(s, o).results;
ok('統計：同號的門牌只留一筆', X.meta.stats.doors === 5 && X.meta.stats.crossings === 2, JSON.stringify(X.meta.stats));
ok('路名：國字、數字、台與臺都查得到', ['中山路一段', '中山路1段', '中山路 １段'].every(s => q(s)[0]?.name === '中山路一段') && q('大墩21街')[0]?.name === '大墩二十一街' && q('大墩二十')[0]?.name === '大墩二十一街');
ok('同名道路每個行政區一筆；加上行政區只剩一筆；near 近的在前', q('五權路').filter(r => r.name === '五權路').length === 2 && q('台中市北區五權路').every(r => r.area === north) && q('五權路', { near: [24.172, 120.67] })[0].area === north && q('五權路', { near: [24.15, 120.652] })[0].area === west);
ok('國道編號', q('國道1號')[0]?.highway === 'motorway');
{ const a = q('中山路一段與五權路口')[0], b = q('五權路/中山路1段')[0]; ok('路口：兩種寫法、位置在交點', a.kind === 'crossing' && b.kind === 'crossing' && Math.abs(a.lat - 24.15) < 1e-5 && Math.abs(a.lon - 120.652) < 1e-5 && a.area === west); }
{ const r = S.search('大墩二十一街與五權路口'); ok('兩條路都有但沒有相交：說明原因，不編造路口', r.results.length > 0 && r.results.every(x => x.kind === 'road') && /找不到/.test(r.note), r.note); }
{ const a = q('中山路一段99號')[0], b = S.search('中山路一段103號'), c = S.search('中山路一段900號'); ok('門牌：有登錄的是準確位置', a.kind === 'address' && a.exact && a.name === '中山路一段99號');
  ok('門牌：沒有的給最接近的並標示', b.results[0].approx === true && b.results[0].name === '中山路一段101之2號' && /最接近/.test(b.note)); ok('差太多：退回道路，不當成那個門牌', c.results.length > 0 && c.results.every(x => x.kind === 'road') && /沒有這個門牌/.test(c.note)); }
ok('只有門牌、沒有道路的巷弄也查得到', q('五權路12巷8號')[0]?.exact === true && q('五權路12巷')[0]?.highway === null);
ok('空字串、查不到、奇怪的輸入不會出錯', ['', '   ', '不存在的路名', '號', '(((', '巷'.repeat(200)].every(s => Array.isArray(q(s))) && q('不存在的路名').length === 0);
{ const d = S.detail('中山路一段', { area: west }); ok('一條路：路口依道路方向排列、門牌範圍', JSON.stringify(d.crossings.map(c => c.name).sort()) === JSON.stringify(['大墩二十一街', '五權路'].sort()) && d.doors.count === 3 && d.doors.from === 1 && d.doors.to === 101); ok('沒有這條路 → null', S.detail('沒有這條路') === null); }
X.close();

console.log('④ 換檔、損壞');
{ let t = 0, cur = dir; const L = roadSearchLoader({ dir: () => cur, log: () => {}, checkMs: 10, now: () => t }); ok('有檔案就能用', !!L.get() && L.info().available); cur = mkdtempSync(path.join(tmpdir(), 'roads-none-')); t += 5; ok('檢查間隔內沿用', !!L.get()); t += 20; ok('換成沒有索引的資料夾 → null，並說明怎麼建立', L.get() === null && /osm:roads/.test(L.info().reason));
  const bad = path.join(cur, ROAD_FILE); writeRoadIndex(bad, R); truncateSync(bad, 600); t += 20; ok('檔案不完整 → 不使用、不當掉', L.get() === null && !!L.info().reason); writeFileSync(bad, 'hello world, not an index'); t += 20; ok('不是索引檔 → 不使用', L.get() === null); L.close(); ok('原本的檔案還在', existsSync(file)); }

console.log('⑤ 出口、方向、匯入');
{ // 0→1→2 主線（motorway）；1→3 出口匝道、3→4 平面道路；5→1 入口匝道
  const E = [[0, 1, 'motorway'], [1, 2, 'motorway'], [1, 3, 'motorway_link'], [3, 4, 'primary'], [5, 1, 'motorway_link']], n = 6, tail = a => E[a >> 1][a & 1 ? 1 : 0], out = Array.from({ length: n }, (_, v) => E.flatMap((_, e) => [e * 2, e * 2 + 1]).filter(a => tail(a) === v && !(a & 1))), ang = { 2: 0, 4: 20 };
  const router = { g: { V: { osm: [10, 11, 12, 13, 14, 15] }, E: { way: E.map((_, i) => i), len: E.map(() => 200) }, W: { hw: E.map(e => hw(e[2])), id: E.map((_, i) => 100 + i) } }, tail, outStart: out.reduce((a, l) => [...a, a[a.length - 1] + l.length], [0]), outArc: Int32Array.from(out.flat()), turnAngle: (a, b) => ang[b] || 0 };
  const signs = createSigns({ router, extra: { exits: { 11: { ref: '168', name: '豐原交流道' } }, ways: { 102: { to: ['豐原', '神岡'] } } } });
  const x = signs.forRoute({ arcs: [0, 4, 6], segArc: [0, 1, 2], steps: [{ type: 'start', index: 0 }, { type: 'straight', index: 1 }, { type: 'turn', dir: 'left', index: 2 }] });
  ok('出口編號、名稱、往哪裡、靠哪一側', x[0] === null && x[1].exit.ref === '168' && x[1].exit.name === '豐原交流道' && x[1].to.join() === '豐原,神岡' && x[1].dir === 'right', JSON.stringify(x[1]));
  ok('下匝道接平面道路不是匯入', !(x[2] && x[2].merge)); const y = signs.forRoute({ arcs: [8, 2], segArc: [0, 1], steps: [{ type: 'straight', index: 1 }] }); ok('匝道進主線＝匯入', y[0].merge === true);
  ok('沒有登錄的不顯示', createSigns({ router }).forRoute({ arcs: [0, 4], segArc: [0, 1], steps: [{ type: 'straight', index: 1 }] })[0]?.exit === undefined); }
{ const s = trimSteps([{ type: 'start', distanceFromPrev: 0 }, { type: 'straight', distanceFromPrev: 100 }, { type: 'straight', distanceFromPrev: 50, exit: { ref: '1' } }, { type: 'straight', distanceFromPrev: 30 }, { type: 'arrive', distanceFromPrev: 20 }]); ok('沒有動作的直行併入下一步，總距離不變', s.map(x => x.type + x.distanceFromPrev).join() === 'start0,straight150,arrive50'); }
{ const c = [[120.65, 24.15], [120.65, 24.152]]; ok('往北走：東邊＝右側、西邊＝左側；就在路上或太遠不說', arrivalSide(c, [24.152, 120.6503]) === 'right' && arrivalSide(c, [24.152, 120.6497]) === 'left' && arrivalSide(c, [24.152, 120.65001]) === null && arrivalSide(c, [24.152, 120.66]) === null); }

console.log('⑥ 語音文字與圖示');
{ const st = { turnType: 'straight', dir: 'right', roadName: '豐原交流道', exit: { ref: '168', name: '豐原交流道' }, to: ['豐原', '神岡', '后里'] };
  ok('出口', T.ahead(st, 500) === '前方500公尺，靠右走出口，168 豐原交流道，往豐原、神岡' && T.now(st) === '現在靠右走出口，168 豐原交流道', T.ahead(st, 500)); ok('圖示', turnIcon(st) === 't_exit_right' && turnIcon({ merge: true, turnType: 'straight' }) === 't_merge' && turnIcon({ turnType: 'uturn' }) === 't_uturn');
  ok('一般轉彎不變', T.now({ turnType: 'turn', dir: 'right', roadName: '中正路' }) === '現在右轉，進入中正路' && T.sideText({ side: 'left' }) === '目的地在左側' && T.sideText(null) === ''); }

console.log('⑦ API');
{ const { createApp } = await import('../server/server.mjs'), { readConfig } = await import('../server/config.mjs'), cache = mkdtempSync(path.join(tmpdir(), 'roads-c-')), X2 = openRoadIndex(file), S2 = createRoadSearch(X2); let on = true;
  const app = createApp(readConfig({ DATA_DIR: cache, CACHE_DIR: cache, LOG: '0', RATE_LIMIT_PER_MIN: '2000', WORKERS: '0', TRANSIT_SYNC_HOURS: '0' }), { roads: { get: () => (on ? S2 : null), info: () => ({ available: on }), close() {} } }), s = http.createServer(app); await new Promise(r => s.listen(0, '127.0.0.1', r));
  const J = async p => { const r = await fetch(`http://127.0.0.1:${s.address().port}/api/v1/${p}`); return { st: r.status, j: await r.json() }; }, e = encodeURIComponent;
  const a = await J(`osm/search?q=${e('五權路')}&near=24.172,120.67`); ok('osm/search', a.st === 200 && a.j.data.results[0].area === north && a.j.data.results[0].km < 1); const b = await J(`osm/road?name=${e('中山路一段')}`); ok('osm/road', b.st === 200 && b.j.data.crossings.length === 2);
  ok('缺參數 400、查不到 404', (await J('osm/search')).st === 400 && (await J('osm/road')).st === 400 && (await J(`osm/road?name=${e('沒有這條路')}`)).st === 404); on = false; ok('沒有索引：osm/road 回 503 並說明', (await J(`osm/road?name=${e('中山路一段')}`)).st === 503);
  s.close(); s.closeAllConnections?.(); X2.close(); }

console.log(fails ? `\n❌ ${fails} 項失敗` : '\n✅ 路名搜尋與路標測試通過'); process.exit(fails ? 1 : 0);
