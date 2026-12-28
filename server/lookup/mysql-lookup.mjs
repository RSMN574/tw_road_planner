// mysql-lookup.mjs — 地點與路名查詢改由 MySQL 提供（v1.27；LOOKUP_DB=mysql 才啟用）
//
// 為什麼：地點、路名原本和路線規劃排在同一個計算執行緒；有人算長途路線時，一個簡單的搜尋要等好幾秒。
//   改成主執行緒直接問 MySQL（非同步 I/O），搜尋不用排隊。路線、轉乘（RAPTOR）仍在記憶體計算——那些用資料庫只會更慢。
// 結果相同：MySQL 只負責「用索引找出候選」，排序、類別判斷、營業時間用和記憶體版同一份程式（osm/poi.mjs、lookup/roads.mjs）。
//   子字串搜尋不用 FULLTEXT（受伺服器的停用詞、斷詞設定影響），而是「字尾表」：每個名稱的每個字尾一列，
//   LIKE '關鍵字%' 就是索引範圍查詢，等於「名稱裡有出現這段字」。
// 不能用時（沒連上、逾時、資料版本和伺服器的道路圖不同、候選太多、參數要報錯）回傳 null → 呼叫端改用原本的記憶體查詢。
import { buildIndex, findPoi, nearbyPois, norm, parsePoiQuery, poiDetail, poiTerms, searchPois } from '../osm/poi.mjs';
import { CATEGORIES } from '../osm/poi-categories.mjs';
import { rankRoads, ROAD_MAX } from './roads.mjs';

export const SUFFIX_LEN = 40, MAX_CAND = 12000, SCHEMA = 1;
export const COLS = ['name', 'en', 'brand', 'alt', 'addr', 'hours', 'phone', 'web', 'level', 'area', 'cuis', 'ext', 'tour'];
const SRC = '© OpenStreetMap contributors（ODbL）';
const like = s => s.replace(/[\\%_]/g, '\\$&');
// 名稱 → 所有字尾（最長 SUFFIX_LEN 字；不從代理對的中間切開）
export function suffixes(fields) {
  const out = new Set();
  for (const f of fields) for (let i = 0; i < f.length; i++) { const c = f.charCodeAt(i); if (c >= 0xDC00 && c <= 0xDFFF) continue; let s = f.slice(i, i + SUFFIX_LEN); if (/[\uD800-\uDBFF]$/.test(s)) s = s.slice(0, -1); if (s) out.add(s); }
  return [...out];
}
// 伺服器目前資料的版本（道路圖＋地點檔）；匯入時寫進 bp_meta，不同就不用 MySQL
export const sourceKey = info => (info && info.loaded && info.poi && info.poi.available ? `${SCHEMA}|${info.version}|${String(info.poi.version).split('+')[0]}` : null);
const coord = v => { const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(String(v ?? '')); return m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180 ? [+m[1], +m[2]] : null; };
const yes = v => /^(1|true|yes|on)$/i.test(String(v ?? ''));

// 候選列 → 小型索引（只含候選，順序和完整索引相同），再交給原本的搜尋程式
function mini(rows) {
  rows = [...new Map(rows.map(r => [r.id, r])).values()].sort((a, b) => a.id - b.id);
  const D = { id: [], cat: [], lat: [], lon: [] }; for (const c of COLS) D[c] = [];
  const road = new Map();
  for (const r of rows) { const d = typeof r.doc === 'string' ? JSON.parse(r.doc) : r.doc; D.id.push(r.pid); D.cat.push(r.cat); D.lat.push(r.lat); D.lon.push(r.lon); for (const c of COLS) D[c].push(d[c] ?? (c === 'ext' || c === 'tour' ? null : c === 'area' ? 0 : '')); if (r.road) road.set(r.pid, r.road); }
  const X = buildIndex(D); X.road = road; return X;
}
const withRoad = (X, list) => { for (const r of list.slice(0, 20)) if (!r.address && X.road.has(r.id)) r.nearRoad = X.road.get(r.id); return list; };

// open：() → { query(sql, params, timeoutMs), close(), desc }；info：() → osmInfo
export function createMysqlLookup({ open, info, timeoutMs = 800, retryMs = 30e3, now = Date.now, log = console.log }) {
  let db = null, opening = null, badUntil = 0, meta = null, metaAt = 0, stamp = null, said = '';
  // 文字搜尋的候選和位置無關：連鎖店（7-ELEVEN、全聯…數千家）的小型索引留著，換地方再搜不用重讀；重新匯入後清掉
  const minis = new Map(); let miniRows = 0;
  const st = { hits: 0, fallbacks: 0, errors: 0, tooMany: 0, totalMs: 0, maxMs: 0, state: 'starting', error: null };
  const say = m => { if (m !== said) { said = m; log('   [查詢] ' + m); } };
  const fail = e => { st.errors++; st.state = 'down'; st.error = e.code || e.message; badUntil = now() + retryMs; metaAt = 0; say(`MySQL 查詢暫時不能用（${e.code || e.message}），改用記憶體查詢，${Math.round(retryMs / 1000)} 秒後再試`); };
  const q = (sql, p) => db.query(sql, p, timeoutMs);
  async function ready() {
    if (now() < badUntil) return false;
    if (!db) { opening ||= Promise.resolve().then(open).finally(() => { opening = null; }); db = await opening; }
    if (!meta || now() - metaAt > 60e3) { const m = Object.fromEntries((await q('SELECT k, v FROM bp_meta')).map(r => [r.k, r.v])); meta = m.source || ''; metaAt = now(); if (m.importedAt !== stamp) { stamp = m.importedAt; minis.clear(); miniRows = 0; } }
    const want = sourceKey(info()); if (!want) return false;
    if (meta !== want) { st.state = 'stale'; st.error = null; say('MySQL 的地點資料和目前的道路圖版本不同，改用記憶體查詢；請執行 npm run lookup:sync'); return false; }
    if (st.state !== 'ready') { st.state = 'ready'; st.error = null; say('地點與路名改由 MySQL 查詢'); }
    return true;
  }
  class TooMany extends Error {}
  const cap = (rows, n = MAX_CAND) => { if (rows.length > n) throw new TooMany(); return rows; };
  const SEL = 'SELECT p.id, p.pid, p.cat, p.lat, p.lon, p.doc, p.road FROM bp_poi p';
  const byTerm = async t => { if (t.length > SUFFIX_LEN) throw new TooMany();
    return cap(await q(`${SEL} JOIN (SELECT DISTINCT id FROM bp_poi_suffix WHERE s LIKE ? LIMIT ${MAX_CAND + 1}) x ON x.id = p.id`, [like(t) + '%'])); };
  // 圓的外接方框（多留一點；精確距離由 searchPois／nearbyPois 判斷）
  const inBox = async (la, lo, km, cat) => { const a = km / 110.5 * 1.01 * 1e7, b = km / (111.3 * Math.cos(la * Math.PI / 180)) * 1.01 * 1e7, y = la * 1e7, x = lo * 1e7;
    return cap(await q(`${SEL} WHERE ${cat ? 'p.cat = ? AND ' : ''}p.lat BETWEEN ? AND ? AND p.lon BETWEEN ? AND ? LIMIT ${MAX_CAND + 1}`, [...(cat ? [cat] : []), Math.floor(y - a), Math.ceil(y + a), Math.floor(x - b), Math.ceil(x + b)])); };

  async function textMini(Q) {
    const key = JSON.stringify([Q.cat, Q.nq, Q.words]), hit = minis.get(key); if (hit) { minis.delete(key); minis.set(key, hit); return hit; }
    const rows = (await Promise.all(poiTerms(Q).map(byTerm))).flat();
    if (Q.cat) rows.push(...cap(await q(`${SEL} WHERE p.cat = ? AND p.naddr LIKE ? LIMIT ${MAX_CAND + 1}`, [Q.cat, '%' + like(Q.nq) + '%'])));
    const m = { rows: cap(rows), X: mini(rows) }; minis.set(key, m); miniRows += rows.length;
    for (const [k, v] of minis) { if (miniRows <= 60000 && minis.size <= 200) break; minis.delete(k); miniRows -= v.rows.length; }
    return m;
  }

  const ops = {
    async osmPoiSearch(p) {
      const s = String(p.q ?? '').trim(), near = p.near ? coord(p.near) : null, bb = p.bbox ? String(p.bbox).split(',').map(Number) : null;
      if ((!s && !p.category) || (p.category && !CATEGORIES[p.category]) || (p.near && !near) || (bb && (bb.length !== 4 || bb.some(x => !Number.isFinite(x)))) || (p.at && !/^\d{10,14}$/.test(String(p.at)))) return null;
      const limit = Math.min(60, Math.max(1, +p.limit || 15)), opt = { q: s, near, category: p.category || null, openNow: yes(p.openNow), limit, bbox: bb, now: p.at ? +p.at : now() }, Q = parsePoiQuery(s, opt.category);
      let rows = [], X = null;
      if (Q.mode === 'category' || (!Q.nq && Q.cat)) { if (near) for (const r of [1, 3, 10, 30]) { rows = await inBox(near[0], near[1], r, Q.cat); if (nearbyPois(X = mini(rows), { lat: near[0], lon: near[1], category: Q.cat, radiusKm: r }).total >= limit * 2) break; } }
      else if (Q.nq) ({ rows, X } = await textMini(Q));
      X ||= mini(rows); let r = searchPois(X, opt);
      if (Q.cat && Q.nq && r.mode === 'category' && r.near) { X = mini([...rows, ...await inBox(r.near.lat, r.near.lon, 3, Q.cat)]); r = searchPois(X, opt); }   // 「信義區 加油站」退回以地標為中心：再取那附近的這一類
      return { ...r, results: withRoad(X, r.results), source: SRC };
    },
    async osmPoiNearby(p) {
      const at = p.lat != null ? coord(`${p.lat},${p.lon}`) : coord(p.at), rad = Number(p.radius ?? 1000); if (!at || (p.category && !CATEGORIES[p.category]) || !(rad >= 50 && rad <= 5000)) return null;
      const X = mini(await inBox(at[0], at[1], rad / 1000, p.category || null)), r = nearbyPois(X, { lat: at[0], lon: at[1], category: p.category || null, radiusKm: rad / 1000, limit: Math.min(50, Math.max(1, +p.limit || 20)), openNow: yes(p.openNow), now: now() });
      return { ...r, results: withRoad(X, r.results), source: SRC };
    },
    async osmPoiDetail(p) {
      const rows = await q(`${SEL} WHERE p.pid = ?`, [String(p.id ?? '')]); if (!rows.length) return null;
      const X = mini(rows); return withRoad(X, [poiDetail(X, findPoi(X, String(p.id)), now())])[0];
    },
    async osmSearch(p) {
      const s = String(p.q ?? '').trim(), near = p.near ? coord(p.near) : null; if (!s || (p.near && !near) || s.length > SUFFIX_LEN) return null;
      const rows = (await q(`SELECT r.id, r.name, r.pts FROM bp_road r JOIN (SELECT DISTINCT id FROM bp_road_suffix WHERE s LIKE ? LIMIT ${ROAD_MAX + 1}) x ON x.id = r.id ORDER BY r.id`, [like(s) + '%'])).map(r => ({ name: r.name, pts: typeof r.pts === 'string' ? JSON.parse(r.pts) : r.pts }));
      if (rows.reduce((a, r) => a + r.pts.length, 0) > ROAD_MAX) throw new TooMany();
      return rankRoads(s, rows, near, p.limit);
    }
  };
  const run = name => async p => {
    const t0 = performance.now();
    try {
      if (!(await ready())) { st.fallbacks++; return null; }
      const r = await ops[name](p); if (!r) { st.fallbacks++; return null; }
      const ms = performance.now() - t0; st.hits++; st.totalMs += ms; st.maxMs = Math.max(st.maxMs, ms); return r;
    } catch (e) { st.fallbacks++; if (e instanceof TooMany) st.tooMany++; else fail(e); return null; }
  };
  return { ...Object.fromEntries(Object.keys(ops).map(k => [k, run(k)])),
    stats: () => ({ backend: 'mysql', state: st.state, error: st.error, hits: st.hits, fallbacks: st.fallbacks, tooMany: st.tooMany, errors: st.errors, avgMs: st.hits ? +(st.totalMs / st.hits).toFixed(1) : 0, maxMs: +st.maxMs.toFixed(1) }),
    close: async () => { if (db) await db.close().catch(() => {}); db = null; } };
}
export { norm };
