#!/usr/bin/env node
// osm-roads.mjs — 從 OSM PBF 與道路圖產生路名、路口、門牌索引（v1.28），以及出口與方向路標
//   roads.twrix       路名（含巷弄、國道與省道編號）、每條路在哪個行政區、和哪些路相交、門牌位置 → 搜尋（server/lookup/road-search.mjs）
//   signs-extra.json  交流道出口編號與名稱、匝道的方向（往○○）→ 導航（server/osm/signs.mjs）
// 門牌來自 OSM 的 addr:*（台灣各縣市的開放門牌資料匯入）；沒有登錄的地方就是沒有，不推測。
// 用法：npm run osm:roads [-- --pbf 檔案 --dir 道路圖資料夾]
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scan } from '../../server/osm/pbf.mjs';
import { readGraph } from '../../server/osm/graph-file.mjs';
import { Grow } from '../../server/osm/grow.mjs';
import { HIGHWAYS } from '../../server/osm/tags.mjs';
import { fold, parseDoor, plain, refLabel, ROAD_FILE, writeRoadIndex } from '../../server/lookup/road-index.mjs';
import { parseCli } from './cli.mjs';

const NO_HW = 255, CROSS_MERGE_M = 60;
const metres = (la1, lo1, la2, lo2) => Math.hypot((la2 - la1) / 1e7 * 110574, (lo2 - lo1) / 1e7 * 111320 * Math.cos(la1 / 1e7 * Math.PI / 180));

// ---------- 行政區界 ----------
// ways：每條 way 的 node id 陣列 → 首尾相接成環
export function joinRings(ways) {
  const left = new Set(ways.keys()), ends = new Map(), out = [], add = (k, i) => { const a = ends.get(k); if (a) a.push(i); else ends.set(k, [i]); };
  ways.forEach((w, i) => { add(w[0], i); add(w[w.length - 1], i); });
  for (const i of ways.keys()) {
    if (!left.delete(i)) continue; let ring = Array.from(ways[i]);
    while (ring[0] !== ring[ring.length - 1]) { const e = ring[ring.length - 1], j = (ends.get(e) || []).find(x => left.has(x)); if (j == null) break; left.delete(j); const w = Array.from(ways[j]); if (w[0] !== e) w.reverse(); ring = ring.concat(w.slice(1)); }
    if (ring.length > 3 && ring[0] === ring[ring.length - 1]) out.push(ring);
  }
  return out;
}
export function createAreas(polys) {   // polys：[{ name, level, rings: [Int32Array [lat, lon, …]] }]
  for (const p of polys) { p.box = [Infinity, Infinity, -Infinity, -Infinity]; for (const r of p.rings) for (let i = 0; i < r.length; i += 2) { p.box[0] = Math.min(p.box[0], r[i]); p.box[1] = Math.min(p.box[1], r[i + 1]); p.box[2] = Math.max(p.box[2], r[i]); p.box[3] = Math.max(p.box[3], r[i + 1]); } }
  const inside = (p, la, lo) => { if (la < p.box[0] || la > p.box[2] || lo < p.box[1] || lo > p.box[3]) return false; let c = false; for (const r of p.rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i] > la) !== (r[j] > la) && lo < (r[j + 1] - r[i + 1]) * (la - r[i]) / (r[j] - r[i]) + r[i + 1]) c = !c; return c; };
  const county = polys.filter(p => p.level === 4), town = polys.filter(p => p.level > 4); let last = null;
  return (la, lo) => {
    if (last && inside(last, la, lo)) return last.full; const t = town.find(p => inside(p, la, lo)), c = t && t.full ? null : county.find(p => inside(p, la, lo));
    if (!t) return c ? c.name : ''; if (!t.full) { if (!c) return t.name; t.full = c.name + t.name; } last = t; return t.full;
  };
}

// ---------- 索引 ----------
// g：道路圖；addr：{ streets: [{ area, name }], g, key, lat, lon }（門牌，逐筆）；areaAt(lat7, lon7) → 行政區全名
export function buildRoadIndex({ g, addr, areaAt, meta = {} }) {
  const { V, E, G, W, strings } = g, groups = new Map(), nameId = new Map(), names = [], areaId = new Map([['', 0]]), areas = [''];
  const nid = s => { let i = nameId.get(s); if (i === undefined) { nameId.set(s, i = names.length); names.push(s); } return i; }, aid = s => { let i = areaId.get(s); if (i === undefined) { areaId.set(s, i = areas.length); areas.push(s); } return i; };
  const clean = s => s.replace(/[\n\r]/g, ' ').trim();
  const group = (n, a) => { const k = n * 4096 + a; let x = groups.get(k); if (!x) groups.set(k, x = { n, a, hw: NO_HW, hwLen: 0, len: 0, slat: 0, slon: 0, pts: [], doors: [] }); return x; };
  // ① 道路：同名、同行政區的 way 併成一筆；編號（台61線…）也當成名稱
  const wayNames = new Array(W.n);
  for (let w = 0; w < W.n; w++) {
    const e0 = W.edgeOff[w], e1 = W.edgeOff[w + 1]; if (e1 <= e0) continue; const hw = HIGHWAYS[W.hw[w]], own = [], nm = clean(strings[W.name[w]] || '');
    if (nm) own.push(nid(nm)); for (const r of (strings[W.ref[w]] || '').split(/[;,、]/)) { const l = r.trim() && refLabel(clean(r), hw); if (l) { const i = nid(l); if (!own.includes(i)) own.push(i); } }
    if (!own.length) continue; wayNames[w] = own;
    let len = 0; for (let e = e0; e < e1; e++) len += E.len[e]; const p = G.lat ? E.goff[e0 + ((e1 - e0) >> 1)] : 0, la = G.lat[p], lo = G.lon[p], a = aid(areaAt(la, lo));
    for (const i of own) { const x = group(i, a); x.len += len; x.slat += la * len; x.slon += lo * len; x.pts.push(la, lo); if (len > x.hwLen) { x.hwLen = len; x.hw = W.hw[w]; } }
  }
  // ② 門牌：街名和道路對得上就併在同一筆，對不上的（多半是巷弄、聚落）自成一筆
  const byFold = new Map(); for (const [k, x] of groups) byFold.set(fold(names[x.n]) + '|' + x.a, k);
  const of = addr.streets.map(s => { const a = aid(s.area), nm = clean(s.name), k = byFold.get(fold(nm) + '|' + a); if (k !== undefined) return groups.get(k); const x = group(nid(nm), a); byFold.set(fold(nm) + '|' + a, x.n * 4096 + a); return x; });
  const N = addr.g.length, ord = new Uint32Array(N), cnt = new Uint32Array(addr.streets.length + 1); for (let i = 0; i < N; i++) cnt[addr.g[i] + 1]++; for (let i = 1; i < cnt.length; i++) cnt[i] += cnt[i - 1];
  { const p = cnt.slice(); for (let i = 0; i < N; i++) ord[p[addr.g[i]]++] = i; } of.forEach((x, s) => x.doors.push([cnt[s], cnt[s + 1]]));
  // ③ 依名稱排列、寫出門牌（依號碼排序，同號只留一筆）
  const list = [...groups.values()].filter(x => x.pts.length || x.doors.some(([a, b]) => b > a)).sort((x, y) => x.n - y.n || x.a - y.a), M = list.length, entOff = new Uint32Array(names.length + 1), door = new Grow(Int32Array, 1 << 20);
  const area = new Uint16Array(M), hw = new Uint8Array(M), lat = new Int32Array(M), lon = new Int32Array(M), len = new Uint32Array(M), addrOff = new Uint32Array(M + 1);
  list.forEach((x, i) => {
    entOff[x.n + 1]++; area[i] = x.a; hw[i] = x.hw; len[i] = Math.round(x.len); addrOff[i] = door.n / 3;
    const ids = x.doors.flatMap(([a, b]) => Array.from(ord.subarray(a, b))).sort((p, q) => addr.key[p] - addr.key[q] || p - q); let last = -1; const from = door.n;
    for (const k of ids) { if (addr.key[k] === last) continue; last = addr.key[k]; door.pushArr([last | 0, addr.lat[k], addr.lon[k]]); }
    // 代表點：離重心最近的實際位置（不會落在路外面）
    let pts = x.pts, cy = x.slat / x.len, cx = x.slon / x.len; if (!pts.length) { pts = []; cy = cx = 0; for (let j = from; j < door.n; j += 3) { pts.push(door.a[j + 1], door.a[j + 2]); cy += door.a[j + 1]; cx += door.a[j + 2]; } cy /= pts.length / 2; cx /= pts.length / 2; }
    let best = Infinity; for (let j = 0; j < pts.length; j += 2) { const d = metres(pts[j], pts[j + 1], cy, cx); if (d < best || !Number.isFinite(best)) { best = d; lat[i] = pts[j]; lon[i] = pts[j + 1]; } }
  });
  addrOff[M] = door.n / 3; for (let i = 1; i < entOff.length; i++) entOff[i] += entOff[i - 1];
  // ④ 路口：同一個頂點接到兩個以上的名稱。分隔道路的一個路口有好幾個頂點 → 60 m 內併成一個（取平均）
  const vn = new Map(); for (let w = 0; w < W.n; w++) { const own = wayNames[w]; if (own) for (let e = W.edgeOff[w]; e < W.edgeOff[w + 1]; e++) for (const v of [E.u[e], E.v[e]]) { const a = vn.get(v); if (!a) vn.set(v, [own]); else if (!a.includes(own)) a.push(own); } }
  const pairs = new Map(); let nCross = 0;
  for (const [v, sets] of vn) { if (sets.length < 2) continue; const L = [...new Set(sets.flat())]; for (let i = 0; i < L.length; i++) for (let j = 0; j < L.length; j++) {
    if (L[i] >= L[j] || sets.some(o => o.includes(L[i]) && o.includes(L[j]))) continue;   // 同一條路的路名與編號（中山高速公路、國道1號）不是路口
    const k = L[i] * 0x200000 + L[j]; let c = pairs.get(k); if (!c) pairs.set(k, c = []);
    const hit = c.find(p => metres(p[0] / p[2], p[1] / p[2], V.lat[v], V.lon[v]) < CROSS_MERGE_M); if (hit) { hit[0] += V.lat[v]; hit[1] += V.lon[v]; hit[2]++; } else { c.push([V.lat[v], V.lon[v], 1]); nCross++; }
  } }
  const crossOff = new Uint32Array(names.length + 1); for (const [k, c] of pairs) { crossOff[Math.floor(k / 0x200000) + 1] += c.length; crossOff[k % 0x200000 + 1] += c.length; } for (let i = 1; i < crossOff.length; i++) crossOff[i] += crossOff[i - 1];
  const cross = new Int32Array(crossOff[names.length] * 4), p = crossOff.slice();
  for (const [k, c] of pairs) { const a = Math.floor(k / 0x200000), b = k % 0x200000; for (const [y, x, n] of c) { const la = Math.round(y / n), lo = Math.round(x / n), ar = aid(areaAt(la, lo)); for (const [me, ot] of [[a, b], [b, a]]) cross.set([ot, la, lo, ar], p[me]++ * 4); } }
  // ⑤ 名稱依正規化後的文字排序（搜尋用二分法找完全相同與開頭相同的路名）
  const folded = names.map(fold), ord2 = names.map((_, i) => i).sort((a, b) => (folded[a] < folded[b] ? -1 : folded[a] > folded[b] ? 1 : a - b)), rank = new Uint32Array(names.length); ord2.forEach((o, i) => { rank[o] = i; });
  const csr = (off, cols) => { const o2 = new Uint32Array(off.length), idx = []; ord2.forEach((o, i) => { o2[i + 1] = o2[i] + off[o + 1] - off[o]; for (let j = off[o]; j < off[o + 1]; j++) idx.push(j); }); return [o2, ...cols.map(([a, w]) => { const b = new a.constructor(a.length); idx.forEach((j, i) => { for (let c = 0; c < w; c++) b[i * w + c] = a[j * w + c]; }); return b; })]; };
  const addrN = Uint32Array.from(area, (_, i) => addrOff[i + 1] - addrOff[i]);
  const [entOff2, area2, hw2, lat2, lon2, len2, addrOff2, addrN2] = csr(entOff, [area, hw, lat, lon, len, addrOff.slice(0, M), addrN].map(a => [a, 1])), [crossOff2, cross2] = csr(crossOff, [[cross, 4]]); for (let i = 0; i < cross2.length; i += 4) cross2[i] = rank[cross2[i]];
  const stats = { names: names.length, entries: M, doors: addrOff[M], crossings: nCross, areas: areas.length - 1 };
  return { meta: { ...meta, areas, stats }, names: ord2.map(o => names[o]), folded: ord2.map(o => folded[o]), arrays: { entOff: entOff2, area: area2, hw: hw2, lat: lat2, lon: lon2, len: len2, addrOff: addrOff2, addrN: addrN2, crossOff: crossOff2, addr: door.trim(), cross: cross2 } };
}

// ---------- 讀 PBF ----------
export function readPbf(pbf, log = () => {}) {
  const streets = [], sid = new Map(), g = new Grow(Int32Array, 1 << 20), key = new Grow(Uint32Array, 1 << 20), lat = new Grow(Int32Array, 1 << 20), lon = new Grow(Int32Array, 1 << 20), rels = [], exits = {}, ways = {}, st = { doors: 0, skipped: 0, exits: 0, signs: 0 }, late = [];
  const door = (t, la, lo) => {
    const s = t['addr:street'] || t['addr:place'], d = parseDoor(t['addr:housenumber']); if (!s || !d) { st.skipped++; return; }
    const ar = plain(t['addr:city'] || '') + plain(t['addr:district'] || ''), k = ar + '|' + s; let i = sid.get(k); if (i === undefined) { sid.set(k, i = streets.length); streets.push({ area: ar, name: s, lat: la, lon: lo }); }
    g.push(i); key.push(d[0] * 65536 + d[1]); lat.push(la); lon.push(lo); st.doors++;
  };
  const list = s => String(s || '').split(/[;,、／/]/).map(x => x.trim()).filter(Boolean).slice(0, 4);
  scan(pbf, { nodeTags: true,
    node(id, la, lo, t) { if (!t) return; if (t['addr:housenumber']) door(t, la, lo); if (t.highway === 'motorway_junction' && (t.ref || t.name)) { exits[id] = { ...(t.ref ? { ref: t.ref } : {}), ...(t.name ? { name: t.name } : {}), ...(t['exit_to:zh'] || t.exit_to ? { to: list(t['exit_to:zh'] || t.exit_to) } : {}) }; st.exits++; } },
    way(id, refs, t) { if (!t) return; if (t['addr:housenumber'] && !t.highway) late.push([refs[0], t]); if (t.highway && (t.destination || t['junction:ref'])) { ways[id] = { ...(t.destination ? { to: list(t.destination) } : {}), ...(t['destination:ref'] ? { ref: list(t['destination:ref']) } : {}), ...(t['junction:ref'] ? { exit: t['junction:ref'] } : {}) }; st.signs++; } },
    relation(id, m, t) { if (t && t.boundary === 'administrative' && ['4', '7', '8'].includes(t.admin_level) && t.name && t.name !== '福建省') rels.push({ name: plain(t['name:zh'] && !/[^\p{Script=Han}]/u.test(t['name:zh']) ? t['name:zh'] : t.name), level: +t.admin_level, ways: m.filter(x => x.type === 'w' && x.role !== 'inner').map(x => x.ref) }); } });
  log(`  門牌 ${st.doors.toLocaleString()}（略過 ${st.skipped.toLocaleString()} 筆不是號碼的）、出口 ${st.exits}、方向路標 ${st.signs}`);
  const want = new Map(rels.flatMap(r => r.ways.map(w => [w, null]))), pos = new Map(late.map(([n]) => [n, null]));
  scan(pbf, { way(id, refs) { if (want.has(id)) { const r = Array.from(refs); want.set(id, r); for (const n of r) pos.set(n, null); } } });
  scan(pbf, { nodeKey: id => (pos.has(id) ? 0 : -1), node(id, la, lo) { pos.set(id, [la, lo]); } });
  for (const [n, t] of late) { const q = pos.get(n); if (q) door(t, q[0], q[1]); }
  const polys = rels.map(r => ({ name: r.name, level: r.level, rings: joinRings(r.ways.map(w => want.get(w)).filter(Boolean)).map(ring => Int32Array.from(ring.flatMap(n => pos.get(n) || []))) })).filter(p => p.rings.length);
  return { addr: { streets, g: g.trim(), key: key.trim(), lat: lat.trim(), lon: lon.trim() }, polys, exits, ways, stats: st };
}

function main() {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), cli = parseCli(['pbf', 'dir', 'raw']), rawDir = path.resolve(cli.str('raw') || path.join(ROOT, 'data/osm/raw')), t0 = Date.now(), sec = () => `${Math.round((Date.now() - t0) / 1000)} 秒`;
  let pbf = cli.str('pbf') || cli.rest.find(x => /\.osm\.pbf$/i.test(x));
  if (!pbf && existsSync(rawDir)) { const c = readdirSync(rawDir).filter(f => f.endsWith('.osm.pbf')).map(f => ({ f, t: statSync(path.join(rawDir, f)).mtimeMs })).sort((a, b) => b.t - a.t || b.f.localeCompare(a.f)); if (c.length) pbf = path.join(rawDir, c[0].f); }
  if (!pbf || !existsSync(pbf)) { console.error('✗ 找不到 OSM PBF；用 --pbf 指定，或先 npm run osm:download'); process.exit(1); }
  const cur = path.join(ROOT, 'data/osm/graph/current.json'); let dir = cli.str('dir');
  if (!dir) { if (!existsSync(cur)) { console.error('✗ 沒有 data/osm/graph/current.json；先 npm run osm:build，或用 --dir 指定'); process.exit(1); } dir = path.join(ROOT, 'data/osm/graph', JSON.parse(readFileSync(cur, 'utf8')).dir); }
  dir = path.resolve(dir); console.log(`讀取 ${pbf}`); const P = readPbf(pbf, console.log); console.log(`  行政區 ${P.polys.length} 個（${sec()}）`);
  const areaAt = createAreas(P.polys), known = new Set(), g = readGraph(path.join(dir, 'osm-graph.twosm'));
  // 門牌的縣市＋鄉鎮市區通常直接可用；寫法和界線的名稱對不上時改用位置判斷
  for (const p of P.polys) if (p.level > 4 && p.rings[0].length) for (const q of P.polys) if (q.level === 4) known.add(q.name + p.name);
  let fixed = 0; for (const s of P.addr.streets) if (!known.has(s.area)) { s.area = areaAt(s.lat, s.lon) || s.area; fixed++; }
  const R = buildRoadIndex({ g, addr: P.addr, areaAt, meta: { builtAt: new Date().toISOString(), source: path.basename(pbf), graphCreated: g.head.created } });
  const save = (f, w) => { const p = path.join(dir, f); w(p + '.tmp'); try { renameSync(p + '.tmp', p); } catch (e) { if (e.code !== 'EPERM' && e.code !== 'EBUSY') throw e; console.error(`✗ ${f} 正在使用中（Windows：先停止伺服器再執行一次）`); process.exit(1); } return p; };
  const out = save(ROAD_FILE, p => writeRoadIndex(p, R)); save('signs-extra.json', p => writeFileSync(p, JSON.stringify({ builtAt: R.meta.builtAt, source: R.meta.source, stats: { exits: P.stats.exits, signs: P.stats.signs }, exits: P.exits, ways: P.ways })));
  const s = R.meta.stats; console.log(`✅ ${out}（${(statSync(out).size / 1048576).toFixed(0)} MB）：路名 ${s.names.toLocaleString()}、路段 ${s.entries.toLocaleString()}、路口 ${s.crossings.toLocaleString()}、門牌 ${s.doors.toLocaleString()}、行政區 ${s.areas}${fixed ? `（${fixed} 條街的行政區由位置判斷）` : ''}，${sec()}`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
