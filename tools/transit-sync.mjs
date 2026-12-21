#!/usr/bin/env node
// transit-sync.mjs — 把 TDX 的公車／捷運靜態資料抓到本機快取，並印出資料品質報告。
//
//   node tools/transit-sync.mjs                  只抓到期的資料
//   node tools/transit-sync.mjs --force          全部重抓
//   node tools/transit-sync.mjs --offline        不連網，只用磁碟上已有的資料重建並印報告
//   選項：--city Taichung  --operators TMRT   （v1.16：--city all＝全台 22 縣市＋公路客運＋台灣好行；也可 --city Taipei,NewTaipei,InterCity）
//   v1.11：--rail TRA,THSR（台鐵、高鐵：車站、定期／當日時刻表、票價、即時誤點）  --extras（捷運站別時刻表、跨系統轉乘、共站、GIS 軌道線型）
//         全台建議：--city Taipei --operators TRTC,NTMC,TYMC,KRTC,TMRT,KLRT,NTDLRT,NTALRT --rail TRA,THSR --extras（伺服器的 /api/v1/transit/plan 讀同一個快取）
//   v1.24：--source mysql（或環境變數 TRANSIT_SOURCE=mysql）：先讀 server_2 的 MySQL（Train、Metro、Bus 資料庫），資料庫沒有的資料再向 TDX 取
//         --mysql-only：資料庫沒有的就不抓（不用 TDX）  --db-inspect：只列出資料庫有哪些表、每種資料會從哪裡來，不同步
//         --mysql-map 檔案.json：自訂「資料集 → 資料表」對照（格式見 server/transit/mysql-source.mjs 的 DEFAULT_MYSQL_MAP）
//   同步後寫 CACHE_DIR/transit/selection.json（這次的 city、operators、rail）：伺服器沒有另外設定 TRANSIT_* 時照這份載入
//   沒有給 --city／--operators／--rail／--extras → 範圍（與 --source）沿用上次同步的 selection.json，不會縮回預設的台中
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { resolveToken } from './_tdx.mjs';
import { openMysql } from './_mysql.mjs';
import { createTdxFetcher, createTransitData, readSelection } from '../server/transit/snapshot.mjs';
import { createMysqlFetcher, chainFetchers, tdxSourced, DEFAULT_MYSQL_MAP } from '../server/transit/mysql-source.mjs';
import { dateStrOf } from '../server/transit/time.mjs';

// 參數：--key 值。值可以是「TRA,THSR」或被 PowerShell 拆開的「TRA THSR」（收集到下一個 -- 為止）；--key 後面沒有值 → 用預設值
const has = k => process.argv.includes('--' + k), arg = (k, d) => { const i = process.argv.indexOf('--' + k); if (i < 0) return d; const v = []; for (let j = i + 1; j < process.argv.length && !process.argv[j].startsWith('--'); j++) v.push(process.argv[j]); const s = v.join(',').split(/[\s,]+/).filter(Boolean).join(','); return s || d; };
const tk = resolveToken(), dir = path.join(tk.cfg.cacheDir, 'transit');
const tdxFetch = tk.getToken ? tdxSourced(createTdxFetcher({ upstream: tk.cfg.tdx.upstream, getToken: tk.getToken, log: console.log })) : null;
const prev = ['city', 'operators', 'rail', 'extras'].some(has) ? null : readSelection(dir);
const source = String(arg('source', process.env.TRANSIT_SOURCE || prev?.source || 'tdx')).toLowerCase(), useDb = source === 'mysql' || has('mysql-only') || has('db-inspect');
const sel = prev ? { city: prev.city, operators: prev.operators, rail: prev.rail, extras: prev.extras }
  : { city: arg('city', 'Taichung'), operators: arg('operators', 'TMRT').split(',').filter(Boolean), rail: arg('rail', '').split(',').filter(Boolean), extras: has('extras') };
if (prev) console.log(`範圍沿用上次同步（selection.json）：公車 ${sel.city || '無'}；捷運 ${sel.operators.join(',') || '無'}；軌道 ${sel.rail.join(',') || '無'}${sel.extras ? '；--extras' : ''}；來源 ${source}（要改範圍就加 --city／--operators／--rail）`);
let db = null, fetchJson = tdxFetch, inspect = null;
if (useDb && !has('offline')) {
  try { db = await openMysql(); } catch (e) { console.error('MySQL：' + e.message); process.exit(2); }
  const mapFile = arg('mysql-map', process.env.TRANSIT_MYSQL_MAP || ''); let map = DEFAULT_MYSQL_MAP;
  if (mapFile) { try { map = JSON.parse(readFileSync(mapFile, 'utf8')); if (!Array.isArray(map)) throw new Error('內容要是陣列'); } catch (e) { console.error(`--mysql-map ${mapFile}：${e.message}`); process.exit(2); } }
  const dbFetch = createMysqlFetcher({ query: db.query, map, log: console.log }); inspect = dbFetch.inspect;
  console.log(`MySQL：${db.desc}${mapFile ? '；對照表 ' + mapFile : ''}${has('mysql-only') ? '；資料庫沒有的不抓（--mysql-only）' : tdxFetch ? '；資料庫沒有的改向 TDX 取' : '；沒有 TDX token：資料庫沒有的不抓'}`);
  fetchJson = chainFetchers(dbFetch, tdxFetch, { mysqlOnly: has('mysql-only') });
}
const td = createTransitData({ dir, ...sel, fetchJson, log: console.log });
if (has('db-inspect')) {
  let r; try { r = await inspect(td.datasets); } catch (e) { console.error(`MySQL 查詢失敗：${e.code ? e.code + ' ' : ''}${e.message}`); await db.close().catch(() => {}); process.exit(2); }
  await db.close();
  console.log(`\n資料庫內容（${r.tables.length} 個資料表）：`); for (const t of r.tables) console.log(`  ${t.table}${t.rows != null ? `（約 ${t.rows} 筆）` : ''}：${t.columns.join(', ')}`);
  console.log('\n每種資料的來源：'); for (const p of r.plan) console.log(`  ${p.from === 'MySQL' ? '◆ MySQL' : '◇ TDX  '}  ${p.name}${p.table ? '  ← ' + p.table : '  （' + p.why + '）'}`);
  process.exit(0);
}
td.load();
if (!has('offline')) {
  if (!fetchJson) { console.error('找不到 TDX token：在 .env 設 TDX_CLIENT_ID＋TDX_CLIENT_SECRET（TDX 會員中心的 API 金鑰），或設定 TOKEN_FILE、TDX_TOKEN_URL＋TDX_API_KEY（或加 --source mysql 改讀資料庫、--offline 只用現有快取）'); process.exit(2); }
  const t0 = Date.now(); let r; try { r = await td.refresh({ force: has('force') }); } finally { if (db) await db.close(); }
  for (const x of r.report) console.log(`  ${({ updated: '↻ 已更新', unchanged: '＝ 沒變', fresh: '· 未到期', failed: x.optional ? '△ 抓不到（選用）' : '✗ 抓不到（必要）' })[x.action]}  ${x.name}${x.rows != null ? `（${x.rows} 筆）` : ''}${x.source && x.action !== 'fresh' ? '  ← ' + x.source : ''}${x.error ? ' — ' + x.error + (x.keptOld ? '；沿用舊資料' : '') : ''}`);
  console.log(`同步完成：${r.changed} 種資料有變動（${Date.now() - t0} ms）\n`);
  // 記下這次同步的範圍：伺服器（含掛在 server_2 時）沒有設定 TRANSIT_* 就照這份載入，不會只讀到預設的台中
  //   （這次什麼都沒有讀到就不寫，避免一次失敗的同步改掉伺服器的載入範圍）
  if (td.status().version) { mkdirSync(dir, { recursive: true }); const sf = path.join(dir, 'selection.json');
    writeFileSync(sf + '.tmp', JSON.stringify({ ...sel, source, writtenAt: new Date().toISOString() }, null, 1)); renameSync(sf + '.tmp', sf); }
}
const s = td.status();
if (!s.version) { console.log('目前沒有任何資料。'); process.exit(1); }
console.log(`資料版本 ${s.version}（建立 ${s.buildMs} ms；快取位置 ${dir}）`);
console.log(`站點 ${s.stats.stops}（公車 ${s.stats.busStops}、捷運 ${s.stats.metroStations}）；路線型態 ${s.stats.patterns}（公車 ${s.stats.busPatterns}、捷運 ${s.stats.metroPatterns}）`);
console.log(`班次 ${s.stats.trips}（其中 ${s.stats.estimatedTrips} 班的中途站時刻是用站間行駛時間推算）；完全沒有班次／班距資料的型態 ${s.stats.noServiceInfo}`);
const today = dateStrOf(Date.now()), v = td.store.day(today), by = {}; for (const i of v.info) by[i] = (by[i] || 0) + 1;
console.log(`今天（${today}）：${v.trips} 班；各型態資料來源 ${JSON.stringify(by)}（daily＝當日班表、schedule＝固定班表、frequency＝只有班距、none＝資訊不足、not-today＝班表註明今天不開）`);
for (const [op, r] of Object.entries(s.detail.rail || {})) console.log(`軌道 ${op}：${r.stops} 站、${r.patterns} 種停靠型態、${r.trips} 班（當日停駛 ${r.suspended}、部分停駛 ${r.partial}）${r.missing.length ? '；缺 ' + r.missing.join('、') : ''}`);
if (s.detail.crossTransfers) console.log(`跨系統轉乘（StationTransfer／TransferStations）：${s.detail.crossTransfers} 筆`);
for (const [op, m] of Object.entries(s.detail.metro || {})) console.log(`捷運 ${op}：${m.patterns} 個方向型態、${m.withFreq} 個有班距、站間時間推估的型態 ${m.runEstimatedPatterns}${m.missing.length ? '；缺 ' + m.missing.join('、') : ''}`);
if (s.warnings.length) { console.log(`\n資料警告（${s.warnings.length}）：`); for (const w of s.warnings.slice(0, 40)) console.log('  - ' + w); }
process.exit(0);
