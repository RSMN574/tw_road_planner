// v1.29 國道與快速公路資訊：伺服器沿路線找出口與服務區、前端依位置列出前方項目。node test/highway.mjs
import { createSigns } from '../server/osm/signs.mjs';
import { HIGHWAYS } from '../server/osm/tags.mjs';
import { highwayAhead, highwayBadge, highwayPick, highwayTitle } from '../js/highway.js';
let fails = 0; const ok = (n, c, x = '') => { console.log((c ? '  ✓ ' : '  ✗ ') + n + (x ? '｜' + x : '')); if (!c) fails++; };
const hw = n => HIGHWAYS.indexOf(n);

console.log('① 伺服器：沿路線找出口');
// 平面 0→1，匝道 1→2，國道 2→3→4→5→6→7，出口匝道：3→10→11（路標在第二段）、4→12（對向匝道 13→4 匯入）、5→14 服務區、6→15、7→8 是要走的出口，8→9 平面
const E = [[0, 1, 'primary'], [1, 2, 'motorway_link'], [2, 3, 'motorway'], [3, 4, 'motorway'], [4, 5, 'motorway'], [5, 6, 'motorway'], [6, 7, 'motorway'], [7, 8, 'motorway_link'], [8, 9, 'primary'],
  [3, 10, 'motorway_link'], [10, 11, 'motorway_link'], [4, 12, 'motorway_link'], [13, 4, 'motorway_link'], [5, 14, 'motorway_link'], [6, 15, 'motorway_link'], [7, 16, 'motorway']];
const n = 17, tail = a => E[a >> 1][a & 1], outL = Array.from({ length: n }, (_, v) => E.flatMap((_, e) => [2 * e, 2 * e + 1]).filter(a => tail(a) === v)), cost = Float64Array.from({ length: E.length * 2 }, (_, a) => (a & 1 ? Infinity : 1));
const R = { g: { strings: ['', '1'], V: { osm: Array.from({ length: n }, (_, i) => i) }, E: { way: E.map((_, i) => i), len: E.map(() => 5000) }, W: { hw: E.map(e => hw(e[2])), id: E.map((_, i) => 100 + i), ref: E.map(e => (e[2] === 'motorway' ? 1 : 0)) } },
  tail, outStart: outL.reduce((a, l) => [...a, a[a.length - 1] + l.length], [0]), outArc: Int32Array.from(outL.flat()), turnAngle: () => 0, profile: () => ({ cost }) };
R.g.E.len[9] = 300;
const extra = { exits: { 3: { ref: '174', name: '大雅交流道' }, 4: { ref: '165', name: '台中系統交流道', to: ['清水', '豐原', '清水'] }, 5: { name: '泰安服務區', to: ['泰安服務區'] }, 6: { ref: '150', name: '三義交流道' }, 7: { ref: '140', name: '銅鑼交流道' }, 13: { ref: '999', name: '對向' } },
  ways: { 110: { to: ['台中', '大雅'] }, 112: { to: ['對向的路標'] } } };
const arcs = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(e => 2 * e), route = { arcs, segArc: arcs.map((_, i) => i), coords: Array.from({ length: 10 }, (_, i) => [120.6, 24 + i * 0.05]) };
const H = createSigns({ router: R, extra }).highway(route);
ok('依行進順序列出五個，沒有對向的', H.map(x => x.name).join() === '大雅交流道,台中系統交流道,泰安服務區,三義交流道,銅鑼交流道', H.map(x => x.name).join());
ok('分類：出口、系統交流道、服務區', H.map(x => x.kind).join() === 'exit,system,service,exit,exit');
ok('匝道中段的路標也找得到，重複的方向只列一次', H[0].to.join() === '台中,大雅' && H[1].to.join() === '清水,豐原');
ok('沒有路標就不寫方向；服務區不重複自己的名字', H[3].to === undefined && H[2].to === undefined);
ok('道路與方向：國道 1 號編號遞減＝北向', H.every(x => x.road === '國道1號' && x.bound === '北向'));
ok('要下去的出口有標記，其他沒有', H.map(x => !!x.take).join() === 'false,false,false,false,true');
ok('from＝上國道的位置，距離遞增', H.every(x => x.from === 2) && H.every((x, i) => !i || x.m > H[i - 1].m) && H[0].index === 3);
ok('只有一個編號時不判斷方向', createSigns({ router: R, extra: { exits: { 3: extra.exits[3] } } }).highway(route)[0].bound === undefined);
ok('沒有路標資料、全程平面道路 → 空的', !createSigns({ router: R }).highway(route).length && !createSigns({ router: R, extra }).highway({ arcs: [0], segArc: [0], coords: route.coords.slice(0, 2) }).length);

console.log('② 前端：依位置列出前方');
const at = i => i * 1000, names = s => highwayAhead(H, at, s).map(x => x.name).join();
ok('還沒上國道不顯示', names(1500) === '' && names(2000).startsWith('大雅交流道'));
ok('經過的拿掉，到要下去的出口為止', names(4100) === '泰安服務區,三義交流道,銅鑼交流道' && names(7100) === '');
ok('距離從目前位置算', highwayAhead(H, at, 4400)[0].left === 600);
{ const two = [...H, { index: 9, from: 8, kind: 'exit', name: '另一條國道', road: '國道3號' }]; ok('換到另一條國道才顯示那一條', highwayAhead(two, at, 5000).every(x => x.from === 2) && highwayAhead(two, at, 8200).map(x => x.name).join() === '另一條國道'); }
{ const A = highwayAhead(H, at, 2000); ok('放不下時：最近的＋下一個服務區', highwayPick(A, 2).map(x => x.name).join() === '大雅交流道,泰安服務區' && highwayPick(A, 3).map(x => x.name).join() === '大雅交流道,台中系統交流道,泰安服務區' && highwayPick(A, 1).length === 1 && !highwayPick(A, 0).length); ok('標題與標籤', highwayTitle(A) === '國道1號 北向' && highwayTitle([]) === '' && highwayBadge(H[2]) === '服務區' && highwayBadge(H[0]) === '174' && highwayBadge({ kind: 'exit' }) === '出口'); }
ok('沒有資料不出錯', !highwayAhead(undefined, at, 0).length);
console.log(fails ? `\n✗ ${fails} 項失敗` : '\n全部通過'); process.exit(fails ? 1 : 0);
