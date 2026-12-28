// express-mount.mjs — 把 bus-planner 掛進現有的 Express 伺服器（例如 rsmn574.com 的 server_2）
//
//   import { busPlanner } from './bus-planner/server/express-mount.mjs';
//   app.use('/bus-planner', busPlanner());      // 放在 cors／rate limit／express.json() 之前
//
// ・網頁、/api/v1/*、/tdx 代理全部在 /bus-planner/ 底下，原伺服器的路由完全不受影響
// ・TDX token：直接讀原伺服器由 cron 更新的 token.txt（TOKEN_FILE），不另外取 token、不需要金鑰
// ・全台 OSM 道路圖在背景執行緒（worker_threads，BUS_PLANNER_WORKERS，預設 1）載入與計算（v1.18：舊的台中路網已移除）：載入和每次路線搜尋都不會卡住原伺服器的其他請求
// ・設定都用 BUS_PLANNER_ 開頭的環境變數，不會跟原伺服器的 .env 衝突
import path from 'node:path';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { ROOT, readConfig } from './config.mjs';
import { createApp, startFlowPoller, startPlacesSync, startTransitSync } from './server.mjs';

export function busPlanner(opts = {}) {
  const e = process.env, E = (k, d) => (e['BUS_PLANNER_' + k] ?? d);
  const dist = path.join(ROOT, 'dist');
  const cfg = readConfig({
    DATA_DIR: E('DATA_DIR', path.join(ROOT, 'data')),
    // 有打包好的 dist/ 就用；沒有（例如 dist 被 .gitignore 排除）就直接提供原始碼（ES Modules），一樣能用
    STATIC_DIR: E('STATIC_DIR', existsSync(path.join(dist, 'index.html')) ? dist : ROOT),
    CACHE_DIR: E('CACHE_DIR', path.join(ROOT, '.cache')),
    TRUST_PROXY: E('TRUST_PROXY', '1'),                       // 原伺服器在 Nginx 後面（app.set('trust proxy', 1)）
    LOG: E('LOG', '0'), RATE_LIMIT_PER_MIN: E('RATE_LIMIT_PER_MIN', '120'), TDX_RATE_LIMIT_PER_MIN: E('TDX_RATE_LIMIT_PER_MIN', '60'),
    WORKERS: E('WORKERS', '1'), WORKER_TIMEOUT_MS: E('WORKER_TIMEOUT_MS', '60000'),           // 路線計算放背景執行緒：不卡 server_2 的其他請求
    OSM: E('OSM', '1'), OSM_GRAPH_DIR: E('OSM_GRAPH_DIR', 'osm/graph'), OSM_WARM: E('OSM_WARM', 'car'),   // 全台 OSM 道路圖（tools/osm/osm-build.mjs 建好的 data/osm/graph）
    ADMIN_TOKEN: E('ADMIN_TOKEN', ''), CORS_ORIGINS: E('CORS_ORIGINS', ''), TDX_CACHE_MS: E('TDX_CACHE_MS', '15000'),
    TDX_UPSTREAM: E('TDX_UPSTREAM', 'https://tdx.transportdata.tw/api/basic/v2'),
    // v1.24 大眾運輸：BUS_PLANNER_TRANSIT_CITY／METRO／RAIL（沒設定時照 transit-sync 寫的 selection.json）、TRANSIT_SOURCE（tdx／mysql）、TRANSIT_SYNC_HOURS（預設 0＝不自動同步，用排程跑 transit-sync）
    ...Object.fromEntries(['TRANSIT_CITY', 'TRANSIT_METRO', 'TRANSIT_RAIL', 'TRANSIT_MAX_WALK_M', 'TRANSIT_SOURCE', 'LOOKUP_DB', 'LOOKUP_DB_NAME', 'LOOKUP_DB_TIMEOUT_MS'].filter(k => E(k) !== undefined).map(k => [k, E(k)])),
    TRAFFIC_POLL_MIN: E('TRAFFIC_POLL_MIN', '5'),             // v1.26 即時路況：每 5 分鐘向 TDX 更新（一次 13 個呼叫）；0＝關閉
    TRANSIT_SYNC_HOURS: E('TRANSIT_SYNC_HOURS', '0'), ...(opts.env || {})
  });
  const tokenFile = opts.tokenFile ?? e.TOKEN_FILE ?? path.resolve(process.cwd(), 'token.txt');      // 與原伺服器同一個 token.txt
  const getToken = opts.getToken || (async () => (await readFile(tokenFile, 'utf8')).trim());
  const handler = createApp(cfg, { getToken, tokenSource: 'token.txt' });

  const be = handler.backend;
  // 全台 OSM 道路圖：在背景載入（沒有圖檔時 OSM API 回 503，網頁照常）
  const loadOsm = () => (cfg.osm && cfg.osm.enabled && be.osmLoad ? be.osmLoad(cfg).then(async o => {
    if (!o.loaded) { console.log(`[bus-planner] OSM 道路圖：${o.reason || '未載入'}`); return o; }
    console.log(`[bus-planner] OSM 道路圖：${o.vertices.toLocaleString()} 頂點、${o.edges.toLocaleString()} 邊（${o.loadMs} ms${o.alt ? '，ALT 地標 ' + o.alt.join('、') : ''}）`);
    if (cfg.osm.warm.length) await be.osmWarmup(cfg.osm.warm);
    handler.cache.clear(); handler.tiles.clear(); return o;
  }).catch(err => { console.error('[bus-planner] OSM 道路圖載入失敗：' + err.message); return null; }) : Promise.resolve(null));
  // v1.23：停車場、充電站、TDX 觀光資料每 7 天自動更新（token 照樣讀 server_2 的 token.txt）；BUS_PLANNER_PLACES_SYNC=0 關閉
  if (cfg.osm && cfg.osm.enabled && E('PLACES_SYNC', '1') !== '0' && opts.placesSync !== false) startPlacesSync(cfg);
  if (cfg.osm && cfg.osm.enabled && cfg.transitSyncHours > 0 && opts.transitSync !== false) startTransitSync(cfg);   // v1.24：BUS_PLANNER_TRANSIT_SYNC_HOURS=6 → 每 6 小時同步（子行程，全台約需 1.5 GB 記憶體）
  const flow = cfg.osm && cfg.osm.enabled && cfg.traffic.pollMin > 0 && opts.trafficPoll !== false ? startFlowPoller(cfg, { getToken, tag: '[bus-planner] ' }) : null;
  const readyP = opts.loadNow ? loadOsm() : new Promise(r => setTimeout(() => r(loadOsm()), opts.loadDelayMs ?? 0));

  const mw = (req, res) => {
    // 「/bus-planner」沒有結尾斜線 → 轉到「/bus-planner/」，網頁裡的相對路徑（api/、sw.js）才會正確
    const orig = String(req.originalUrl || req.url), [p, q] = orig.split('?');
    if (req.url.split('?')[0] === '/' && !p.endsWith('/')) { res.writeHead(301, { Location: p + '/' + (q ? '?' + q : '') }); return res.end(); }
    handler(req, res);
  };
  mw.cfg = cfg; mw.handler = handler; mw.reload = loadOsm; mw.ready = readyP; mw.osmReady = readyP; mw.close = () => { if (flow) flow.stop(); return be.close(); };
  return mw;
}
