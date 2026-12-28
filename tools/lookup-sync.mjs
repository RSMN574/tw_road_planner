// lookup-sync.mjs — 把地點（OSM＋TDX 停車場、充電站、觀光）與路名匯入 MySQL，給伺服器的搜尋用（v1.27）
//   npm run lookup:sync            資料沒變就略過
//   npm run lookup:sync -- --force 重新匯入
// 連線：LOOKUP_DB_HOST／PORT／USER／PASSWORD；沒設就沿用 TRANSIT_DB_*、DB_*、server_2 的 .env（見 _mysql.mjs）。
// 資料庫：LOOKUP_DB_NAME（預設 bus_planner），只建立／替換 bp_ 開頭的 5 張表，不碰其他資料表。
// 先寫到 bp_*_new 再一次 RENAME：匯入途中伺服器照常查舊資料。
import { statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { loadDotEnv, readConfig } from '../server/config.mjs';
import { loadOsm, lookupSource, osmInfo } from '../server/osm-engine.mjs';
import { norm, poiFields } from '../server/osm/poi.mjs';
import { COLS, sourceKey, suffixes } from '../server/lookup/mysql-lookup.mjs';
import { openMysql } from './_mysql.mjs';

const T = ['bp_poi', 'bp_poi_suffix', 'bp_road', 'bp_road_suffix'];
export async function importLookup(db, src, key, { log = () => {}, extraKey = '' } = {}) {
  const D = src.pois, n = D.id.length, opt = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
  for (const t of T) await db.query(`DROP TABLE IF EXISTS ${t}_new, ${t}_old`);
  await db.query(`CREATE TABLE bp_poi_new (id INT NOT NULL PRIMARY KEY, pid VARCHAR(191) NOT NULL, cat VARCHAR(32) NOT NULL, lat INT NOT NULL, lon INT NOT NULL, naddr VARCHAR(255) NOT NULL, road VARCHAR(191) NULL, doc MEDIUMTEXT NOT NULL, KEY pid (pid), KEY cat_pos (cat, lat, lon), KEY pos (lat, lon)) ${opt}`);
  await db.query(`CREATE TABLE bp_road_new (id INT NOT NULL PRIMARY KEY, name VARCHAR(255) NOT NULL, pts MEDIUMTEXT NOT NULL) ${opt}`);
  for (const t of ['bp_poi_suffix', 'bp_road_suffix']) await db.query(`CREATE TABLE ${t}_new (s VARCHAR(40) NOT NULL, id INT NOT NULL, PRIMARY KEY (s, id)) ${opt}`);
  const put = async (sql, rows, size) => { for (let i = 0; i < rows.length; i += size) await db.query(sql, [rows.slice(i, i + size)]); };
  // 字尾先排序再寫入：依主鍵順序新增，InnoDB 不用一直搬頁
  const suf = rows => rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
  let rows = [], sfx = [], t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const doc = {}; for (const c of COLS) { const v = D[c] && D[c][i]; if (v) doc[c] = v; }
    rows.push([i, D.id[i], D.cat[i], D.lat[i], D.lon[i], norm(D.addr[i]).slice(0, 255), D.addr[i] ? null : src.roadNear(+(D.lat[i] / 1e7).toFixed(6), +(D.lon[i] / 1e7).toFixed(6)), JSON.stringify(doc)]);
    for (const s of suffixes(poiFields(D, i))) sfx.push([s, i]);
    if (rows.length === 1000 || i === n - 1) { await db.query('INSERT INTO bp_poi_new VALUES ?', [rows]); rows = []; if (i % 50000 < 1000) log(`   地點 ${i + 1}／${n}（${Math.round((Date.now() - t0) / 1000)} 秒）`); }
  }
  log(`   地點字尾 ${sfx.length} 列…`); await put('INSERT IGNORE INTO bp_poi_suffix_new VALUES ?', suf(sfx), 5000); const nSfx = sfx.length;
  await put('INSERT INTO bp_road_new VALUES ?', src.roads.map((r, i) => [i, r.name, JSON.stringify(r.pts)]), 1000);
  sfx = []; src.roads.forEach((r, i) => { for (const s of suffixes([r.name])) sfx.push([s, i]); }); await put('INSERT IGNORE INTO bp_road_suffix_new VALUES ?', suf(sfx), 5000);
  await db.query(`ANALYZE TABLE ${T.map(t => t + '_new').join(', ')}`);
  await db.query('CREATE TABLE IF NOT EXISTS bp_meta (k VARCHAR(32) NOT NULL PRIMARY KEY, v VARCHAR(512) NOT NULL) ' + opt);
  for (const t of T) await db.query(`CREATE TABLE IF NOT EXISTS ${t} LIKE ${t}_new`);
  await db.query('RENAME TABLE ' + T.map(t => `${t} TO ${t}_old, ${t}_new TO ${t}`).join(', '));
  await db.query('REPLACE INTO bp_meta VALUES ?', [[['source', key], ['places', extraKey], ['importedAt', new Date().toISOString()]]]);
  await db.query(`DROP TABLE ${T.map(t => t + '_old').join(', ')}`);
  return { pois: n, poiSuffixes: nSfx, roads: src.roads.length, roadSuffixes: sfx.length };
}

async function main() {
  loadDotEnv(); const cfg = readConfig(), force = process.argv.includes('--force'), name = cfg.lookup.database; if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error('LOOKUP_DB_NAME 只能用英文、數字、底線');
  const t0 = Date.now(), o = loadOsm(cfg); if (!o.loaded) throw new Error(o.reason); const key = sourceKey(osmInfo()); if (!key) throw new Error('沒有店家地點資料（npm run osm:poi）');
  const extraKey = ['places-static.json.gz', 'tourism-static.json.gz'].map(f => path.join(cfg.cacheDir, 'places', f)).map(f => (existsSync(f) ? statSync(f).mtimeMs + ':' + statSync(f).size : '')).join('|');
  let db; const opt = { prefix: 'LOOKUP_DB_', connections: 1 };
  try { db = await openMysql({ ...opt, database: name }); await db.query('SELECT 1'); }
  catch (e) { if (e.code !== 'ER_BAD_DB_ERROR') throw e; await db.close(); const a = await openMysql(opt); await a.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` DEFAULT CHARACTER SET utf8mb4`); await a.close(); db = await openMysql({ ...opt, database: name }); }
  try {
    console.log(`MySQL：${db.desc}，資料庫 ${name}`);
    const m = await db.query('SELECT k, v FROM bp_meta').catch(e => { if (e.code === 'ER_NO_SUCH_TABLE') return []; throw e; }), old = Object.fromEntries(m.map(r => [r.k, r.v]));
    if (!force && old.source === key && old.places === extraKey) { console.log(`✓ 已是最新（${old.importedAt} 匯入），不用重做`); return; }
    const r = await importLookup(db, lookupSource(), key, { log: console.log, extraKey });
    console.log(`✅ 匯入完成：地點 ${r.pois}、路名 ${r.roads}，共 ${Math.round((Date.now() - t0) / 1000)} 秒。伺服器設 LOOKUP_DB=mysql 後生效（已啟用的話 1 分鐘內自動換新）`);
  } finally { await db.close(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename || new URL(import.meta.url).pathname)) main().then(() => process.exit(0), e => { console.error('❌ ' + (e.code ? e.code + ' ' : '') + e.message); process.exit(1); });
