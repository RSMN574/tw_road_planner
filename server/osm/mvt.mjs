// mvt.mjs — Mapbox Vector Tile（MVT 2.1，protobuf）編碼：把道路、底圖、建築三種 JSON 圖磚合成一張向量圖磚，給 Flutter App 的 MapLibre 用（零依賴）
// 圖層：land、water、green、river、rail、admin、coast、place（地名、車站、地標）、road、building
// 座標：MVT 的 y 是麥卡托座標；道路與建築的 JSON 圖磚 y 是「緯度線性內插」，這裡要換算（底圖圖磚本來就是麥卡托）
import { clipLine } from './basemap.mjs';

const EXT = 4096;

// ---------- protobuf ----------
class Pb {
  constructor() { this.a = new Uint8Array(4096); this.n = 0; }
  room(k) { if (this.n + k > this.a.length) { const b = new Uint8Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a.subarray(0, this.n)); this.a = b; } }
  varint(v) { this.room(10); while (v > 127) { this.a[this.n++] = (v % 128) | 128; v = Math.floor(v / 128); } this.a[this.n++] = v; }
  bytes(field, b) { this.varint(field * 8 + 2); this.varint(b.length); this.room(b.length); this.a.set(b, this.n); this.n += b.length; }
  uint(field, v) { this.varint(field * 8); this.varint(v); }
  double(field, v) { this.varint(field * 8 + 1); this.room(8); new DataView(this.a.buffer).setFloat64(this.n, v, true); this.n += 8; }
  packed(field, arr) { const p = new Pb(); for (const v of arr) p.varint(v); this.bytes(field, p.done()); }
  done() { return this.a.subarray(0, this.n); }
}
const enc = new TextEncoder(), zz = v => (v < 0 ? -2 * v - 1 : 2 * v);

// ---------- 圖層 ----------
export const POINT = 1, LINE = 2, POLYGON = 3;
const area2 = p => { let s = 0; for (let i = 0, n = p.length; i < n; i += 2) { const j = (i + 2) % n; s += p[i] * p[j + 1] - p[j] * p[i + 1]; } return s; };
class Layer {
  constructor(name) { this.name = name; this.f = []; this.keys = new Map(); this.vals = new Map(); }
  add(type, pts, props = {}) {
    const g = geometry(type, pts); if (!g) return;
    const tags = []; for (const [k, v] of Object.entries(props)) { if (v === '' || v == null) continue; tags.push(this._ix(this.keys, k), this._ix(this.vals, v)); }
    this.f.push([type, tags, g]);
  }
  _ix(m, v) { let i = m.get(v); if (i === undefined) m.set(v, i = m.size); return i; }
  encode() {
    const L = new Pb(); L.uint(15, 2); L.bytes(1, enc.encode(this.name));
    for (const [type, tags, g] of this.f) { const F = new Pb(); if (tags.length) F.packed(2, tags); F.uint(3, type); F.packed(4, g); L.bytes(2, F.done()); }
    for (const k of this.keys.keys()) L.bytes(3, enc.encode(k));
    for (const v of this.vals.keys()) { const V = new Pb(); if (typeof v === 'string') V.bytes(1, enc.encode(v)); else if (Number.isInteger(v) && v >= 0) V.uint(5, v); else V.double(3, v); L.bytes(4, V.done()); }
    L.uint(5, EXT); return L.done();
  }
}
// 幾何指令：MoveTo＝1、LineTo＝2、ClosePath＝7；座標是差值（zigzag）。重複的點與退化的圖形不送
function geometry(type, src) {
  const p = []; for (let i = 0; i < src.length; i += 2) if (type === POINT || !p.length || src[i] !== p[p.length - 2] || src[i + 1] !== p[p.length - 1]) p.push(src[i], src[i + 1]);
  if (type === POINT) return p.length ? [9, zz(p[0]), zz(p[1])] : null;
  let q = p;
  if (type === POLYGON) {
    if (q.length > 2 && q[0] === q[q.length - 2] && q[1] === q[q.length - 1]) q = q.slice(0, -2);
    const a = q.length >= 6 ? area2(q) : 0; if (!a) return null;
    if (a < 0) { const r = []; for (let i = q.length - 2; i >= 0; i -= 2) r.push(q[i], q[i + 1]); q = r; }        // 外環：面積為正（MVT 規格）
  } else if (q.length < 4) return null;
  const out = [9, zz(q[0]), zz(q[1]), (q.length / 2 - 1) * 8 + 2]; for (let i = 2; i < q.length; i += 2) out.push(zz(q[i] - q[i - 2]), zz(q[i + 1] - q[i - 1]));
  if (type === POLYGON) out.push(15); return out;
}

// 緯度線性內插的 y（0～4096）→ 麥卡托的 y
export function mercatorY(z, y) {
  const lat = v => { const n = Math.PI - 2 * Math.PI * v / 2 ** z; return 180 / Math.PI * Math.atan(Math.sinh(n)); }, north = lat(y), south = lat(y + 1);
  return ty => { const r = (north - ty / EXT * (north - south)) * Math.PI / 180; return Math.round(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z - y) * EXT); };
}
// 差值編碼 [x0, y0, dx, dy…] → 絕對座標（y 換成麥卡托）
function decode(a, from, my) { const o = []; let x = 0, y = 0; for (let i = from; i + 1 < a.length; i += 2) { x += a[i]; y += a[i + 1]; o.push(x, my(y)); } return o; }

const PLACE_KIND = { 8: 'place', 9: 'station', 10: 'landmark' };
// 三種 JSON 圖磚（可以缺）→ MVT。buildings 只在 z ≥ 15 有內容
export function encodeMvt({ z, x, y, roads = null, base = null, buildings = null }) {
  const my = mercatorY(z, y), L = {}, layer = n => L[n] || (L[n] = new Layer(n));
  if (base) {
    for (const r of base.land) layer('land').add(POLYGON, r);
    for (const [s, r] of base.green) layer('green').add(POLYGON, r, { sub: s });
    for (const r of base.water) layer('water').add(POLYGON, r);
    for (const [s, r] of base.river) layer('river').add(LINE, r, { sub: s });
    for (const [lv, r] of base.admin) layer('admin').add(LINE, r, { level: lv });
    for (const r of base.coast) layer('coast').add(LINE, r);
    for (const [s, tun, col, r] of base.rail) layer('rail').add(LINE, r, { sub: s, tunnel: tun ? 1 : 0, color: /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(col || '') ? col : '' });
    for (const [tx, ty, name, kind, sub, rank] of base.labels) if (name) layer('place').add(POINT, [tx, ty], { name, kind: PLACE_KIND[kind] || 'place', sub, rank });
  }
  if (roads) for (const [hi, ni, ow, c, wm] of roads.roads) for (const line of clipLine(decode(c, 0, my))) layer('road').add(LINE, line, { class: roads.hw[hi], name: ni ? roads.names[ni - 1] : '', oneway: ow === 1 ? 1 : ow === -1 ? 2 : '', width: wm || '' });
  if (buildings) for (const f of buildings.b) layer('building').add(POLYGON, decode(f, 5, my), { height: f[0] / 10, min_height: f[1] / 10, name: f[4] ? buildings.names[f[4] - 1] : '' });
  const T = new Pb(); for (const l of Object.values(L)) if (l.f.length) T.bytes(3, l.encode());
  return T.done().slice();
}
