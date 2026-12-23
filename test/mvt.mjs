// mvt.mjs — MVT 向量圖磚：protobuf 編碼（用獨立的解碼器讀回來比對）、座標換算、環的方向、伺服器路由
import http from 'node:http';
import { ok, done } from './helpers.mjs';
const { encodeMvt, mercatorY } = await import('../server/osm/mvt.mjs'), { createApp } = await import('../server/server.mjs'), { readConfig } = await import('../server/config.mjs');

// 獨立的小型解碼器（依 MVT 2.1 規格）
function pb(b) { const o = []; let i = 0; const vi = () => { let v = 0, m = 1, c; do { c = b[i++]; v += (c & 127) * m; m *= 128; } while (c > 127); return v; };
  while (i < b.length) { const t = vi(), f = Math.floor(t / 8), w = t % 8; if (w === 0) o.push([f, vi()]); else if (w === 2) { const n = vi(); o.push([f, b.subarray(i, i + n)]); i += n; } else if (w === 1) { o.push([f, new DataView(b.buffer, b.byteOffset + i, 8).getFloat64(0, true)]); i += 8; } else throw new Error('wire ' + w); } return o; }
const packed = b => { const o = []; let v = 0, m = 1; for (const c of b) { v += (c & 127) * m; if (c > 127) m *= 128; else { o.push(v); v = 0; m = 1; } } return o; };
const unzz = v => (v % 2 ? -(v + 1) / 2 : v / 2), str = b => new TextDecoder().decode(b);
function decodeTile(buf) {
  const out = {};
  for (const [, lb] of pb(buf)) {
    const L = pb(lb), keys = L.filter(x => x[0] === 3).map(x => str(x[1])), vals = L.filter(x => x[0] === 4).map(x => { const [f, v] = pb(x[1])[0]; return f === 1 ? str(v) : v; });
    out[str(L.find(x => x[0] === 1)[1])] = { version: L.find(x => x[0] === 15)[1], extent: L.find(x => x[0] === 5)[1], features: L.filter(x => x[0] === 2).map(x => {
      const F = pb(x[1]), tg = packed((F.find(y => y[0] === 2) || [0, []])[1]), g = packed(F.find(y => y[0] === 4)[1]), props = {}, pts = []; for (let i = 0; i < tg.length; i += 2) props[keys[tg[i]]] = vals[tg[i + 1]];
      let cx = 0, cy = 0, closed = false; for (let i = 0; i < g.length;) { const c = g[i] % 8, n = Math.floor(g[i] / 8); i++; if (c === 7) { closed = true; continue; } for (let k = 0; k < n; k++) { cx += unzz(g[i++]); cy += unzz(g[i++]); pts.push([cx, cy]); } }
      return { type: F.find(y => y[0] === 3)[1], props, pts, closed }; }) };
  }
  return out;
}
const area = p => p.reduce((s, [x, y], i) => { const [a, b] = p[(i + 1) % p.length]; return s + x * b - a * y; }, 0);

console.log('① 編碼與解碼');
{ const z = 15, x = 27365, y = 14110;
  const t = decodeTile(encodeMvt({ z, x, y,
    base: { land: [[0, 0, 0, 4096, 4096, 4096, 4096, 0, 0, 0]], water: [], green: [[2, [10, 10, 50, 10, 50, 50]]], river: [], rail: [[3, 1, '#0070BD', [0, 0, 100, 100]], [1, 0, 'javascript', [0, 5, 9, 9]]], admin: [[4, [0, 0, 5, 5]]], coast: [], labels: [[100, 200, '臺中車站', 9, 1, 3], [1, 1, '', 8, 1, 1]] },
    roads: { hw: ['primary', 'residential'], names: ['台灣大道'], roads: [[0, 1, -1, [100, 100, 300, 0, 0, 200], 12.5], [1, 0, 0, [-9000, 50, 20000, 0]]] },
    buildings: { names: ['大樓'], b: [[305, 0, 1, 0, 1, 1000, 1000, 100, 0, 0, 100, -100, 0]] } }));
  ok('圖層、版本 2、extent 4096', ['land', 'green', 'rail', 'admin', 'place', 'road', 'building'].every(k => t[k] && t[k].version === 2 && t[k].extent === 4096) && !t.water);
  ok('多邊形：外環面積為正、有 ClosePath、不重複首尾點', ['land', 'green', 'building'].every(k => t[k].features.every(f => f.type === 3 && f.closed && area(f.pts) > 0)) && t.land.features[0].pts.length === 4);
  const p = t.place.features; ok('地名：UTF-8、類別；沒有名字的不送', p.length === 1 && p[0].props.name === '臺中車站' && p[0].props.kind === 'station' && p[0].pts[0].join() === '100,200');
  ok('鐵路顏色只收 #rrggbb', t.rail.features[0].props.color === '#0070BD' && t.rail.features[1].props.color === undefined);
  const r = t.road.features; ok('道路：類別、路名、單行方向、寬度（小數）', r[0].props.class === 'primary' && r[0].props.name === '台灣大道' && r[0].props.oneway === 2 && r[0].props.width === 12.5 && r[1].props.name === undefined);
  ok('很長的道路裁到圖磚範圍（含 64 邊界）', r[1].pts.every(([a]) => a >= -64 && a <= 4160));
  ok('建築：高度換成公尺、名稱', t.building.features[0].props.height === 30.5 && t.building.features[0].props.name === '大樓'); }

console.log('② 緯度線性 y → 麥卡托 y');
{ const f = mercatorY(7, 55), g = mercatorY(16, 28240); ok('兩端不變', f(0) === 0 && f(4096) === 4096 && g(0) === 0 && g(4096) === 4096);
  const z = 7, y = 55, lat = v => 180 / Math.PI * Math.atan(Math.sinh(Math.PI - 2 * Math.PI * v / 2 ** z)), n = lat(y), s = lat(y + 1), truth = 2000, linear = (n - lat(y + truth / 4096)) / (n - s) * 4096;
  ok('低縮放層級的中間點換算正確（誤差 ≤ 1）', Math.abs(f(linear) - truth) <= 1, `線性 ${linear.toFixed(1)} → ${f(linear)}`); }

console.log('③ 伺服器路由');
{ const tile = Buffer.from(encodeMvt({ z: 14, x: 1, y: 2, roads: { hw: ['primary'], names: [], roads: Array.from({ length: 300 }, (_, i) => [0, 0, 0, [i * 10, 0, 5, 4000]]) } })); let calls = 0;
  const backend = { osmInfo: () => ({ loaded: true, version: 'v1', basemap: { version: 'b1' }, buildings: { version: 'k1' } }), stats: () => ({}), osmMvtTile: async () => { calls++; return new Uint8Array(tile); }, close: async () => {} };
  const s = http.createServer(createApp(readConfig({ LOG: '0' }), { backend, noTileDisk: true })); await new Promise(r => s.listen(0, '127.0.0.1', r));
  const get = (p, headers = {}) => new Promise((res, rej) => http.get(`http://127.0.0.1:${s.address().port}${p}`, { headers }, r => { const c = []; r.on('data', d => c.push(d)); r.on('end', () => res({ status: r.statusCode, h: r.headers, body: Buffer.concat(c) })); }).on('error', rej));
  const a = await get('/api/v1/osm/mvt/14/1/2.mvt'); ok('200、MVT 型別、內容相同', a.status === 200 && a.h['content-type'] === 'application/vnd.mapbox-vector-tile' && a.body.equals(tile));
  const gz = await get('/api/v1/osm/mvt/14/1/2.mvt', { 'Accept-Encoding': 'gzip' }); ok('gzip、第二次走快取', gz.h['content-encoding'] === 'gzip' && gz.body.length < tile.length && calls === 1);
  ok('ETag 相同 → 304', (await get('/api/v1/osm/mvt/14/1/2.mvt', { 'If-None-Match': a.h.etag })).status === 304);
  ok('副檔名和類型不符 → 404', (await get('/api/v1/osm/mvt/14/1/2.json')).status === 404 && (await get('/api/v1/osm/tiles/14/1/2.mvt')).status === 404);
  s.close(); }
done();
