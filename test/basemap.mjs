// basemap.mjs — v1.22 底圖資訊：接環（海岸線、多邊形）、存讀檔、裁切、各縮放層級顯示什麼、標籤
// 用合成的資料（不是真實地圖），只驗證演算法
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok, done } from './helpers.mjs';
const { joinRings, writeBasemap, readBasemap, indexBasemap, basemapTile, K } = await import('../server/osm/basemap.mjs');

console.log('① 接環（海岸線、多邊形 relation 的 outer）');
{ const r = joinRings([[1, 2, 3], [3, 4, 5], [5, 6, 1], [10, 11, 12, 10], [20, 21], [21, 22]]);
  ok('三段首尾相接 → 一個環；本來就封閉的保留', r.rings.length === 2 && r.rings.some(x => x.length === 7 && x[0] === x[6]) && r.rings.some(x => x[0] === 10));
  ok('接不成環的 → 開放鏈（只畫線，不填色）', r.open.length === 1 && r.open[0].join() === '20,21,22');
  const rv = joinRings([[1, 2, 3], [1, 9, 3]]); ok('方向相反的段也能接（反轉）', rv.rings.length === 1 && rv.rings[0].length === 5); }

// 合成資料：一個大島（120～122°E、22～25°N）、島上一片綠地、一條鐵路、一個縣界、兩個地名、一個車站
const sq = (w, s, e, n) => [[s, w], [s, e], [n, e], [n, w], [s, w]];
const feats = [
  { k: K.LAND, sub: 0, rank: 0, name: 0, pts: sq(120, 22, 122, 25) },
  { k: K.GREEN, sub: 2, rank: 0, name: 0, pts: sq(121.0, 24.0, 121.05, 24.04) },
  { k: K.RAIL, sub: 1, rank: 0, name: 0, pts: [[23.9, 120.9], [24.14, 121.14]] },   // 兩個端點都在 z14 圖磚外、直線穿過圖磚
  { k: K.ADMIN, sub: 4, rank: 4, name: 0, pts: [[23.5, 120.5], [24.5, 121.5]] },
  { k: K.PLACE, sub: 2, rank: 2, name: 1, pts: [[24.02, 121.02]] },
  { k: K.PLACE, sub: 4, rank: 4, name: 2, pts: [[24.022, 121.022]] },
  { k: K.STATION, sub: 1, rank: 3, name: 3, pts: [[24.021, 121.023]] }];
const lat = [], lon = [], off = [0];
for (const f of feats) { for (const [la, lo] of f.pts) { lat.push(Math.round(la * 1e7)); lon.push(Math.round(lo * 1e7)); } off.push(lat.length); }
const B0 = { kind: Uint8Array.from(feats.map(f => f.k)), sub: Uint8Array.from(feats.map(f => f.sub)), rank: Uint8Array.from(feats.map(f => f.rank)), name: Int32Array.from(feats.map(f => f.name)), off: Int32Array.from(off), lat: Int32Array.from(lat), lon: Int32Array.from(lon), strings: ['', '測試縣', '測試村', '測試站'], stats: { test: true } };

console.log('② 存檔、讀檔（TWBM1）');
const file = path.join(mkdtempSync(path.join(tmpdir(), 'bm-')), 't.twbm'); writeBasemap(file, B0);
const B = indexBasemap(readBasemap(file));
ok('讀回來的內容相同', B.n === feats.length && B.lat.join() === B0.lat.join() && B.strings[3] === '測試站' && B.stats.test === true);

const lon2x = (lo, z) => Math.floor((lo + 180) / 360 * 2 ** z), lat2y = (la, z) => { const r = la * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
const tileAt = (z, la, lo) => basemapTile(B, z, lon2x(lo, z), lat2y(la, z));
console.log('③ 圖磚：裁切與各層級');
{ const t = tileAt(14, 24.02, 121.02), ring = t.land[0], xs = ring.filter((_, i) => i % 2 === 0), ys = ring.filter((_, i) => i % 2 === 1);
  ok('圖磚完全在島內 → 陸地被裁成整張圖磚（含邊界外 64）', t.land.length === 1 && Math.min(...xs) === -64 && Math.max(...xs) === 4160 && Math.min(...ys) === -64 && Math.max(...ys) === 4160);
  ok('z14：綠地、鐵路、縣界、地名（縣、村）、車站都有', t.green.length === 1 && t.green[0][0] === 2 && t.rail.length === 1 && t.admin.length === 1 && t.labels.some(l => l[2] === '測試縣') && t.labels.some(l => l[2] === '測試村') && t.labels.some(l => l[2] === '測試站'));
  const t9 = tileAt(9, 24.02, 121.02);
  ok('z9：綠地（z10 起）與村名（z13 起）不顯示；縣名、鐵路、縣界顯示', t9.green.length === 0 && !t9.labels.some(l => l[2] === '測試村') && t9.labels.some(l => l[2] === '測試縣') && t9.rail.length === 1 && t9.admin.length === 1);
  const sea = tileAt(12, 21.5, 119.5); ok('海上的圖磚：沒有陸地', sea.land.length === 0 && sea.labels.length === 0);
  ok('兩端都在圖磚外的長直線段：仍裁出穿過圖磚的那一段', t.rail.length === 1 && t.rail[0][3].length === 4);
  ok('座標是整數（圖磚座標 0～4096）', t.rail[0][3].every(Number.isInteger) && t.land[0].every(Number.isInteger)); }
done();
