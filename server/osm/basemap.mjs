// basemap.mjs — 底圖資訊（v1.22）：陸地（海岸線組成的島嶼）、水域、河流、綠地、鐵路與捷運、行政區界、地名、車站、地標
// 從 OSM PBF 擷取 → 存成二進位檔（TWBM1）→ 載入後建格網 → 依圖磚裁切、簡化、量化（圖磚座標 0～4096）
//
// 擷取（三趟讀檔）：
//   1. node 的地名（place）、車站（railway=station）、地標；relation：多邊形（水域、綠地）的 outer、行政區界（admin_level 4、7）、
//      捷運／鐵路路線的顏色（route=subway／train／light_rail 的 colour）
//   2. way：海岸線、水域、河流、綠地、鐵路，以及第 1 趟記下的 relation 成員
//   3. 用到的 node 座標
// 海岸線與多邊形 relation 的 outer 依端點 node id 接成環（joinRings）；接不成環的海岸線只當線畫，不填色
// 多邊形的 inner（洞）不處理：綠地裡的湖由「水域畫在綠地之上」呈現
import { writeFileSync, readFileSync, renameSync } from 'node:fs';
import { scan } from './pbf.mjs';
import { Grow } from './grow.mjs';

export const K = { LAND: 1, WATER: 2, GREEN: 3, RIVER: 4, RAIL: 5, ADMIN: 6, COAST: 7, PLACE: 8, STATION: 9, LANDMARK: 10 };
const GREEN_SUB = { park: 1, garden: 1, recreation_ground: 1, playground: 1, forest: 2, wood: 2, scrub: 2, grass: 3, meadow: 3, grassland: 3, village_green: 3, farmland: 4, orchard: 4, cemetery: 5, beach: 6, sand: 6, wetland: 7, golf_course: 8, nature_reserve: 9 };
const RAIL_SUB = { rail: 1, narrow_gauge: 2, subway: 3, light_rail: 4, monorail: 5 };
const PLACE_RANK = { country: 1, county: 2, city: 2, town: 3, suburb: 3, village: 4, island: 3, islet: 4, quarter: 5, neighbourhood: 5, hamlet: 6, locality: 6 };
const LANDMARK_SUB = { attraction: 1, museum: 2, theme_park: 1, zoo: 1, viewpoint: 3, university: 4, hospital: 5, aerodrome: 6, stadium: 7, temple: 8 };
const greenOf = t => GREEN_SUB[t.leisure] || GREEN_SUB[t.landuse] || GREEN_SUB[t.natural] || GREEN_SUB[t.boundary === 'protected_area' ? 'nature_reserve' : ''] || 0;
const isWater = t => t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin';
const landmarkOf = t => LANDMARK_SUB[t.tourism] || LANDMARK_SUB[t.amenity] || (t.aeroway === 'aerodrome' && (t.iata || t.aerodrome === 'international' || t.aerodrome === 'public') ? 6 : 0) || (t.leisure === 'stadium' ? 7 : 0) || 0;
const nameOf = t => t.name || t['name:zh'] || t['name:zh-Hant'] || '';

// 依端點接成環：ways＝node id 陣列；回傳 { rings（首尾相同的 id 陣列）, open（接不起來的鏈） }
export function joinRings(ways) {
  const rings = [], chains = [];
  for (const w of ways) { if (w.length < 2) continue; if (w[0] === w[w.length - 1] && w.length >= 4) rings.push(Array.from(w)); else chains.push(Array.from(w)); }
  const byEnd = new Map(), add = (k, c) => { const a = byEnd.get(k); if (a) a.push(c); else byEnd.set(k, [c]); }, del = (k, c) => { const a = byEnd.get(k); if (a) { const i = a.indexOf(c); if (i >= 0) a.splice(i, 1); } };
  for (const c of chains) { add(c[0], c); add(c[c.length - 1], c); }
  const used = new Set(), open = [];
  for (const c0 of chains) {
    if (used.has(c0)) continue; used.add(c0); del(c0[0], c0); del(c0[c0.length - 1], c0); let cur = c0.slice();
    for (let guard = 0; guard < 100000; guard++) {
      const end = cur[cur.length - 1]; if (end === cur[0] && cur.length >= 4) break;
      const cand = (byEnd.get(end) || []).find(x => !used.has(x)); if (!cand) break;
      used.add(cand); del(cand[0], cand); del(cand[cand.length - 1], cand);
      cur = cand[0] === end ? cur.concat(cand.slice(1)) : cur.concat(cand.slice(0, -1).reverse());
    }
    if (cur[0] === cur[cur.length - 1] && cur.length >= 4) rings.push(cur); else open.push(cur);
  }
  return { rings, open };
}

export function extractBasemap(pbf, { log = () => {} } = {}) {
  const t0 = Date.now(), feats = [], strings = [''], strIx = new Map([['', 0]]), str = s => { s = s || ''; let i = strIx.get(s); if (i === undefined) { i = strings.length; strings.push(s); strIx.set(s, i); } return i; };
  const points = [], mpOuter = new Map(), mpTags = new Map(), adminWays = new Map(), railColor = new Map(), stats = { places: 0, stations: 0, landmarks: 0 };
  // ---- 第一趟：點、relation ----
  scan(pbf, { nodeTags: true,
    node(id, la, lo, t) {
      if (!t) return; const nm = nameOf(t);
      if (t.place && PLACE_RANK[t.place] && nm) { points.push({ k: K.PLACE, sub: PLACE_RANK[t.place], rank: PLACE_RANK[t.place], name: nm, la, lo }); stats.places++; }
      else if ((t.railway === 'station' || t.railway === 'halt') && nm) { points.push({ k: K.STATION, sub: t.station === 'subway' ? 3 : t.station === 'light_rail' ? 4 : t.railway === 'halt' ? 2 : 1, rank: t.station === 'subway' || t.station === 'light_rail' ? 4 : 3, name: nm, la, lo }); stats.stations++; }
      else if (landmarkOf(t) && nm) { points.push({ k: K.LANDMARK, sub: landmarkOf(t), rank: 5, name: nm, la, lo }); stats.landmarks++; }
    },
    relation(id, members, t) {
      if (!t) return;
      if (t.type === 'multipolygon' && (isWater(t) || greenOf(t))) { mpTags.set(id, t); for (const m of members) if (m.type === 'w' && (m.role === 'outer' || m.role === '')) { const a = mpOuter.get(m.ref); if (a) a.push(id); else mpOuter.set(m.ref, [id]); } }
      if (t.boundary === 'administrative' && (t.admin_level === '4' || t.admin_level === '7')) for (const m of members) if (m.type === 'w') { const lv = +t.admin_level, o = adminWays.get(m.ref); if (!o || lv < o) adminWays.set(m.ref, lv); }
      if (t.type === 'route' && ['subway', 'train', 'light_rail', 'monorail'].includes(t.route) && t.colour) for (const m of members) if (m.type === 'w' && !railColor.has(m.ref)) railColor.set(m.ref, t.colour);
    } });
  log(`  第一趟：地名 ${stats.places}、車站 ${stats.stations}、地標 ${stats.landmarks}、多邊形 relation ${mpTags.size}、界線 way ${adminWays.size}（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
  // ---- 第二趟：way ----
  const coast = [], mpParts = new Map(), wayFeats = [];
  scan(pbf, { way(id, r, t) {
    t = t || {};
    if (mpOuter.has(id)) for (const rid of mpOuter.get(id)) { const a = mpParts.get(rid); if (a) a.push(Array.from(r)); else mpParts.set(rid, [Array.from(r)]); }
    if (adminWays.has(id)) wayFeats.push({ k: K.ADMIN, sub: adminWays.get(id), rank: adminWays.get(id), refs: Array.from(r), closed: false });
    if (t.natural === 'coastline') { coast.push(Array.from(r)); return; }
    const closed = r.length >= 4 && r[0] === r[r.length - 1];
    if (closed && isWater(t)) { wayFeats.push({ k: K.WATER, sub: 0, rank: 0, name: nameOf(t), refs: Array.from(r), closed: true }); return; }
    const g = greenOf(t); if (closed && g) { wayFeats.push({ k: K.GREEN, sub: g, rank: 0, name: nameOf(t), refs: Array.from(r), closed: true }); return; }
    if (t.waterway === 'river' || t.waterway === 'canal') { wayFeats.push({ k: K.RIVER, sub: t.waterway === 'river' ? 1 : 2, rank: 0, name: nameOf(t), refs: Array.from(r), closed: false }); return; }
    if (RAIL_SUB[t.railway] && !t.service && t.usage !== 'industrial') { wayFeats.push({ k: K.RAIL, sub: RAIL_SUB[t.railway], rank: t.tunnel === 'yes' || t.location === 'underground' || t.layer < 0 ? 1 : 0, name: railColor.get(id) || '', refs: Array.from(r), closed: false }); return; }
    if (closed && landmarkOf(t) && nameOf(t)) wayFeats.push({ k: K.LANDMARK, sub: landmarkOf(t), rank: 5, name: nameOf(t), refs: Array.from(r), closed: true, label: true });
  } });
  const cj = joinRings(coast); for (const ring of cj.rings) wayFeats.push({ k: K.LAND, sub: 0, rank: 0, refs: ring, closed: true }); for (const c of cj.open) wayFeats.push({ k: K.COAST, sub: 0, rank: 0, refs: c, closed: false });
  let mpN = 0; for (const [rid, parts] of mpParts) { const t = mpTags.get(rid), j = joinRings(parts), k = isWater(t) ? K.WATER : K.GREEN, sub = k === K.GREEN ? greenOf(t) : 0; for (const ring of j.rings) { wayFeats.push({ k, sub, rank: 0, name: nameOf(t), refs: ring, closed: true }); mpN++; } }
  log(`  第二趟：線與面 ${wayFeats.length.toLocaleString()}（海岸線 ${cj.rings.length} 個島、${cj.open.length} 段未封閉；多邊形 relation 組成 ${mpN} 個環）（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
  // ---- 第三趟：座標 ----
  const need = new Set(); for (const f of wayFeats) for (const n of f.refs) need.add(n);
  const uniq = Float64Array.from(need).sort(), u = uniq.length, nLat = new Int32Array(u).fill(-2147483648), nLon = new Int32Array(u);
  const bs = id => { let lo = 0, hi = u - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = uniq[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
  scan(pbf, { nodeKey: id => bs(id), node(id, la, lo, tg, k) { nLat[k] = la; nLon[k] = lo; } });
  // ---- 組合 ----
  const kind = new Grow(Uint8Array), sub = new Grow(Uint8Array), rank = new Grow(Uint8Array), name = new Grow(Int32Array), off = new Grow(Int32Array), lat = new Grow(Int32Array, 1 << 22), lon = new Grow(Int32Array, 1 << 22);
  off.push(0); let missing = 0;
  for (const f of wayFeats) {
    const la = [], lo = []; for (const n of f.refs) { const j = bs(n); if (j < 0 || nLat[j] === -2147483648) continue; la.push(nLat[j]); lo.push(nLon[j]); }
    if (la.length < 2) { missing++; continue; }
    if (f.label) { let a = 0, b = 0; for (let i = 0; i < la.length; i++) { a += la[i]; b += lo[i]; } points.push({ k: f.k, sub: f.sub, rank: f.rank, name: f.name, la: Math.round(a / la.length), lo: Math.round(b / lo.length) }); continue; }
    kind.push(f.k); sub.push(f.sub); rank.push(f.rank); name.push(str(f.name)); for (let i = 0; i < la.length; i++) { lat.push(la[i]); lon.push(lo[i]); } off.push(lat.n);
  }
  for (const p of points) { kind.push(p.k); sub.push(p.sub); rank.push(p.rank); name.push(str(p.name)); lat.push(p.la); lon.push(p.lo); off.push(lat.n); }
  const by = {}; const K2 = Object.fromEntries(Object.entries(K).map(([a, b]) => [b, a])); const KK = kind.trim(); for (const x of KK) by[K2[x]] = (by[K2[x]] || 0) + 1;
  return { kind: KK, sub: sub.trim(), rank: rank.trim(), name: name.trim(), off: off.trim(), lat: lat.trim(), lon: lon.trim(), strings, stats: { ...stats, byKind: by, missingCoords: missing, islands: cj.rings.length, openCoast: cj.open.length, seconds: (Date.now() - t0) / 1000 } };
}

// ---------- 存檔／讀檔（TWBM1：表頭 JSON＋8 bytes 對齊的型別陣列；讀檔時直接用檔案緩衝區的檢視）----------
const MAGIC = 'TWBM1\0\0\0', ARR = ['kind', 'sub', 'rank', 'name', 'off', 'lat', 'lon'];
export function writeBasemap(path, b, meta = {}) {
  const strBuf = Buffer.from(b.strings.join('\0'), 'utf8'), parts = ARR.map(k => b[k]).concat([new Uint8Array(strBuf.buffer, strBuf.byteOffset, strBuf.length)]);
  let o = 0; const sec = parts.map((a, i) => { const d = { name: i < ARR.length ? ARR[i] : 'strings', type: a.constructor.name, length: a.length, offset: o }; o += Math.ceil(a.byteLength / 8) * 8; return d; });
  const head = Buffer.from(JSON.stringify({ version: 1, created: new Date().toISOString(), meta, stats: b.stats, sections: sec })), pre = Buffer.alloc(12); pre.write(MAGIC, 0, 'latin1'); pre.writeUInt32LE(head.length, 8);
  const pad = (8 - ((12 + head.length) % 8)) % 8, chunks = [pre, head, Buffer.alloc(pad)];
  for (const a of parts) { const x = Buffer.from(a.buffer, a.byteOffset, a.byteLength); chunks.push(x); const p = (8 - (x.length % 8)) % 8; if (p) chunks.push(Buffer.alloc(p)); }
  writeFileSync(path + '.tmp', Buffer.concat(chunks)); renameSync(path + '.tmp', path);
  return { bytes: chunks.reduce((s, c) => s + c.length, 0) };
}
const TYPES = { Uint8Array, Int32Array };
export function readBasemap(path) {
  const buf = readFileSync(path); if (buf.toString('latin1', 0, 8) !== MAGIC) throw new Error(`${path} 不是 TWBM1 底圖檔`);
  const hl = buf.readUInt32LE(8), head = JSON.parse(buf.toString('utf8', 12, 12 + hl)), base = 12 + hl + ((8 - ((12 + hl) % 8)) % 8), out = { head, stats: head.stats };
  for (const s of head.sections) { const start = buf.byteOffset + base + s.offset; if (s.name === 'strings') out.strings = Buffer.from(buf.buffer, start, s.length).toString('utf8').split('\0'); else { const T = TYPES[s.type], al = start % T.BYTES_PER_ELEMENT === 0; out[s.name] = al ? new T(buf.buffer, start, s.length) : new T(buf.buffer.slice(start, start + s.length * T.BYTES_PER_ELEMENT)); } }
  return out;
}

// ---------- 索引與圖磚 ----------
const CELL = 0.05 * 1e7;
export function indexBasemap(B) {
  const n = B.kind.length, box = new Int32Array(n * 4), cells = new Map();
  for (let f = 0; f < n; f++) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = B.off[f]; i < B.off[f + 1]; i++) { const la = B.lat[i], lo = B.lon[i]; if (lo < a) a = lo; if (la < b) b = la; if (lo > c) c = lo; if (la > d) d = la; }
    box[f * 4] = a; box[f * 4 + 1] = b; box[f * 4 + 2] = c; box[f * 4 + 3] = d;
    for (let y = Math.floor(b / CELL); y <= Math.floor(d / CELL); y++) for (let x = Math.floor(a / CELL); x <= Math.floor(c / CELL); x++) { const k = y * 100000 + x, arr = cells.get(k); if (arr) arr.push(f); else cells.set(k, [f]); }
  }
  return { ...B, box, cells, n };
}
// 各縮放層級顯示什麼（最小縮放層級；面積太小的面不畫）
const MINZ = { [K.LAND]: 0, [K.COAST]: 0, [K.WATER]: 8, [K.GREEN]: 10, [K.RIVER]: 9, [K.RAIL]: 7, [K.ADMIN]: 7 };
const placeMinZ = r => [0, 5, 7, 10, 13, 15, 16][r] ?? 16;
const pointMinZ = (k, sub, r) => (k === K.PLACE ? placeMinZ(r) : k === K.STATION ? (sub === 3 || sub === 4 ? 13 : sub === 2 ? 14 : 11) : sub === 6 ? 9 : sub === 4 || sub === 5 ? 14 : 13);
const EXT = 4096, PAD = 64;
function clipPoly(pts) {                                                                       // Sutherland–Hodgman，pts＝[x,y,x,y…]（圖磚座標）
  const lo = -PAD, hi = EXT + PAD; let P = pts;
  const edges = [[0, lo, 1], [0, hi, -1], [1, lo, 1], [1, hi, -1]];
  for (const [ax, v, s] of edges) {
    const out = [], n = P.length / 2; if (!n) return P;
    for (let i = 0; i < n; i++) {
      const cx = P[2 * i], cy = P[2 * i + 1], j = (i + n - 1) % n, px = P[2 * j], py = P[2 * j + 1], ci = ((ax ? cy : cx) - v) * s >= 0, pi = ((ax ? py : px) - v) * s >= 0;
      if (ci !== pi) { const t = (v - (ax ? py : px)) / ((ax ? cy : cx) - (ax ? py : px)); out.push(px + (cx - px) * t, py + (cy - py) * t); }
      if (ci) out.push(cx, cy);
    }
    P = out;
  }
  return P.map(Math.round);
}
// 線段裁切（Liang–Barsky）：每一段各自裁到（加邊界的）圖磚內，相連的段接成同一條線；兩端都在圖磚外、但穿過圖磚的長直線段也保留
export function clipLine(pts) {
  const lo = -PAD, hi = EXT + PAD, out = []; let cur = null;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x0 = pts[i], y0 = pts[i + 1], dx = pts[i + 2] - x0, dy = pts[i + 3] - y0; let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, x0 - lo], [dx, hi - x0], [-dy, y0 - lo], [dy, hi - y0]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const r = q / p; if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
    }
    if (!ok) { if (cur) { out.push(cur); cur = null; } continue; }
    const ax = Math.round(x0 + dx * t0), ay = Math.round(y0 + dy * t0), bx = Math.round(x0 + dx * t1), by = Math.round(y0 + dy * t1);
    if (!cur || t0 > 0) { if (cur) out.push(cur); cur = [ax, ay]; }
    cur.push(bx, by); if (t1 < 1) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out.filter(c => c.length >= 4);
}
function simplifyDP(pts, tol) {
  const n = pts.length / 2; if (n < 3) return pts; const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [0, n - 1], t2 = tol * tol;
  while (st.length) { const b = st.pop(), a = st.pop(); let md = 0, mi = -1; const ax = pts[2 * a], ay = pts[2 * a + 1], dx = pts[2 * b] - ax, dy = pts[2 * b + 1] - ay, L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) { const px = pts[2 * i] - ax, py = pts[2 * i + 1] - ay, t = L ? Math.max(0, Math.min(1, (px * dx + py * dy) / L)) : 0, ex = px - t * dx, ey = py - t * dy, d = ex * ex + ey * ey; if (d > md) { md = d; mi = i; } }
    if (md > t2) { keep[mi] = 1; st.push(a, mi, mi, b); } }
  const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(pts[2 * i], pts[2 * i + 1]); return o;
}
const tile2lon = (x, z) => x / 2 ** z * 360 - 180, tile2lat = (y, z) => { const n = Math.PI - 2 * Math.PI * y / 2 ** z; return 180 / Math.PI * Math.atan(Math.sinh(n)); };
// 一張底圖圖磚：{ v, z, x, y, extent, land, water, green:[[sub, ring]], river, rail:[[sub, tunnel, color, line]], admin:[[level, line]], coast, labels:[[x, y, name, kind, sub, rank]] }
export function basemapTile(B, z, x, y) {
  const w = tile2lon(x, z), e = tile2lon(x + 1, z), n = tile2lat(y, z), s = tile2lat(y + 1, z);
  const lat2y = la => { const r = la * Math.PI / 180, yy = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; return Math.round((yy - y) * EXT); };
  const lon2x = lo => Math.round(((lo + 180) / 360 * 2 ** z - x) * EXT);
  const pad = (e - w) * PAD / EXT, a0 = (w - pad) * 1e7, a1 = (e + pad) * 1e7, b0 = (s - pad) * 1e7, b1 = (n + pad) * 1e7, seen = new Set();
  const out = { v: 1, z, x, y, extent: EXT, land: [], water: [], green: [], river: [], rail: [], admin: [], coast: [], labels: [] };
  const tol = z >= 15 ? 4 : z >= 13 ? 8 : z >= 11 ? 14 : 20, minPx = z >= 14 ? 3 : z >= 12 ? 6 : 10;   // tol：圖磚單位（16 單位＝1 像素）；minPx：面的大小小於這個像素就不畫
  for (let cy = Math.floor(b0 / CELL); cy <= Math.floor(b1 / CELL); cy++) for (let cx = Math.floor(a0 / CELL); cx <= Math.floor(a1 / CELL); cx++) for (const f of B.cells.get(cy * 100000 + cx) || []) {
    if (seen.has(f)) continue; seen.add(f);
    const bx = f * 4; if (B.box[bx] > a1 || B.box[bx + 2] < a0 || B.box[bx + 1] > b1 || B.box[bx + 3] < b0) continue;
    const k = B.kind[f], sb = B.sub[f], rk = B.rank[f], i0 = B.off[f], i1 = B.off[f + 1];
    if (i1 - i0 === 1) {                                                                            // 點：地名、車站、地標
      if (z < pointMinZ(k, sb, rk)) continue; const la = B.lat[i0] / 1e7, lo = B.lon[i0] / 1e7; if (lo < w || lo > e || la < s || la > n) continue;
      out.labels.push([lon2x(lo), lat2y(la), B.strings[B.name[f]], k, sb, rk]); continue;
    }
    if (z < (MINZ[k] ?? 12) || (k === K.ADMIN && rk === 7 && z < 10)) continue;
    const pts = []; for (let i = i0; i < i1; i++) pts.push(lon2x(B.lon[i] / 1e7), lat2y(B.lat[i] / 1e7));
    if (k === K.LAND || k === K.WATER || k === K.GREEN) {
      const bwPx = (B.box[bx + 2] - B.box[bx]) / 1e7 / (e - w) * EXT / 16, bhPx = (B.box[bx + 3] - B.box[bx + 1]) / 1e7 / (n - s) * EXT / 16;   // 約略的螢幕像素（256 像素圖磚）
      if (k !== K.LAND && Math.max(bwPx, bhPx) < minPx) continue;
      const c = clipPoly(simplifyDP(pts, tol)); if (c.length < 6) continue;
      if (k === K.LAND) out.land.push(c); else if (k === K.WATER) out.water.push(c); else out.green.push([sb, c]);
    } else for (const line of clipLine(simplifyDP(pts, tol))) {
      if (k === K.RIVER) out.river.push([sb, line]); else if (k === K.RAIL) out.rail.push([sb, rk, B.strings[B.name[f]], line]); else if (k === K.ADMIN) out.admin.push([rk, line]); else out.coast.push(line);
    }
  }
  return out;
}
