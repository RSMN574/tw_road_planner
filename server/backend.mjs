// backend.mjs — 路線計算在哪裡跑
//   ・inline（WORKERS=0）：在主執行緒同步計算（測試用）
//   ・worker（WORKERS≥1，預設 1）：放到 worker_threads 背景執行緒；主執行緒只處理網頁、TDX 代理、快取、排隊，
//     一次較久的搜尋不會卡住同一個 Node 程序裡的其他請求（例如 server_2 的其他 API）
// 記憶體：每個背景執行緒各自載入一份全台 OSM 道路圖；主執行緒不載入（WORKERS=N 約 N 倍）。
// v1.18：舊的台中路網（engine.mjs）與它的 API 已移除，只剩全台 OSM（osm-engine.mjs）。
import { Worker } from 'node:worker_threads';
import { ApiError } from './http-util.mjs';
import * as osm from './osm-engine.mjs';

export const OSM_OPS = ['osmRoute', 'osmNearest', 'osmSearch', 'osmTile', 'osmBuildingTile', 'osmBaseTile', 'osmMvtTile', 'osmTransitPlan', 'osmTransitStatus', 'osmTransitStops', 'osmTransitStop', 'osmTransitRoute', 'osmTrafficEvents', 'osmTrafficFlow', 'osmPoiSearch', 'osmPoiNearby', 'osmPoiDetail', 'osmPoiCategories'];          // 全台 OSM 道路圖（osm-engine.mjs）；沒有圖檔時回 503

export function inlineBackend() {
  const be = { kind: 'inline', size: 0, stats: () => ({ mode: 'inline' }), close: async () => {} };
  Object.assign(be, { osmInfo: osm.osmInfo, osmLoad: async cfg => osm.loadOsm(cfg), osmReloadIfChanged: async () => osm.osmReloadIfChanged(), osmWarmup: async m => osm.osmWarmup(m || []) });
  for (const op of OSM_OPS) be[op] = async q => osm[op](q);
  return be;
}

const revive = e => {
  if (e.api) { const x = new ApiError(e.status, e.code, e.message, e.details); if (e.retryAfter) x.retryAfter = e.retryAfter; return x; }
  const x = new Error(e.message); if (e.stack) x.stack = e.stack; return x;
};

export function workerBackend(cfg, { size = 1, timeoutMs = 60000, quiet = !cfg.log } = {}) {
  size = Math.max(1, Math.min(16, size | 0));
  const workers = [], pending = new Map(), st = { jobs: 0, errors: 0, timeouts: 0, restarts: 0, maxQueue: 0, totalMs: 0 };
  let seq = 0, closed = false, cfgRef = cfg, osmInfo = { loaded: false, reason: 'OSM 道路圖尚未載入' }, osmWanted = false;
  // 大眾運輸資料（全台約 1～3 分鐘）只用背景工作載入：沒有逾時，不會被 60 秒逾時中止又重開執行緒、重開後又重讀的循環
  const TRANSIT_OPS = new Set(['osmTransitPlan', 'osmTransitStops', 'osmTransitStop', 'osmTransitRoute']);
  // 載入大眾運輸時執行緒連續當掉（通常是記憶體不足）→ 停止重試：否則執行緒一直重開、重讀道路圖，連地圖都不能用
  let transitCrashes = 0, transitOff = null;
  const refreshTransit = w => {
    if (w.tr.running) return w.tr.p; if (closed || !osmInfo.loaded || transitOff) return Promise.resolve(); w.tr.running = true; const t0 = Date.now();
    return w.tr.p = send(w, 'osmTransitRefresh', null, 0).then(r => { w.tr.ready = !!(r && r.ok) || w.tr.ready; w.tr.error = r && !r.ok ? r.error : null; if (r && r.reloaded && !quiet) console.log(`[bus-planner] 大眾運輸資料已載入：版本 ${r.version}，${Date.now() - t0} ms`); })
      .catch(e => { w.tr.error = e.message; }).finally(() => { w.tr.running = false; });
  };

  const send = (w, op, arg, ms = timeoutMs) => new Promise((resolve, reject) => {
    const id = ++seq, job = { w, op, resolve, reject, t0: Date.now(), timer: null };
    if (ms > 0) job.timer = setTimeout(() => {                                       // 太久：回 504，並重開這個執行緒（它可能卡在很大的搜尋）
      if (!pending.has(id)) return; pending.delete(id); w.busy--;
      if (w.tr.running) { const e = new ApiError(503, 'TRANSIT_LOADING', '伺服器正在載入大眾運輸資料，請 1～2 分鐘後再試'); e.retryAfter = 30; reject(e); return; }   // 排在載入後面：不是卡住，不重開
      st.timeouts++;
      reject(new ApiError(504, 'COMPUTE_TIMEOUT', `路線計算超過 ${Math.round(ms / 1000)} 秒，已中止`));
      w.terminate().catch(() => {});
    }, ms);
    pending.set(id, job); w.busy++; st.maxQueue = Math.max(st.maxQueue, w.busy);
    w.postMessage({ id, op, arg });
  });

  function spawn(i) {
    const w = new Worker(new URL('./route-worker.mjs', import.meta.url), { workerData: { quiet } });
    w.busy = 0; w.tr = { ready: false, running: false, error: null }; w.unref();                                                          // 不讓背景執行緒擋住程序結束
    w.on('message', m => {
      const job = pending.get(m.id); if (!job) return;
      pending.delete(m.id); clearTimeout(job.timer); w.busy--; st.jobs++; st.totalMs += m.ms || 0;
      if (m.ok) job.resolve(m.r); else { st.errors++; job.reject(revive(m.e)); }
    });
    w.on('error', e => console.error('[bus-planner] 背景執行緒錯誤：' + (e && e.message)));
    w.on('exit', () => {
      if (w.tr.running && !closed && ++transitCrashes >= 2 && !transitOff) {
        transitOff = `計算執行緒載入大眾運輸資料時當掉 ${transitCrashes} 次（通常是記憶體不足），大眾運輸暫停，地圖與其他功能照常。請縮小同步範圍（例如 --city Taipei,NewTaipei,Taichung,Kaohsiung,InterCity）或調高記憶體，再重新啟動伺服器`;
        console.error('[bus-planner] ' + transitOff);
      }
      for (const [id, job] of pending) if (job.w === w) { pending.delete(id); clearTimeout(job.timer); job.reject(new ApiError(503, 'WORKER_RESTARTED', '計算執行緒重新啟動中，請再試一次')); }
      if (closed || workers[i] !== w) return;
      st.restarts++; const nw = spawn(i); workers[i] = nw;
      if (osmWanted) send(nw, 'osmLoad', cfgRef, 0).then(() => refreshTransit(nw)).catch(e => console.error('[bus-planner] 重新啟動的執行緒載入 OSM 道路圖失敗：' + e.message));
    });
    return w;
  }
  for (let i = 0; i < size; i++) workers.push(spawn(i));
  const trTimer = setInterval(() => { for (const w of workers) if (w.busy === 0) refreshTransit(w); }, 30e3); trTimer.unref();   // 同步後換新：在執行緒閒置時檢查

  const pick = () => workers.reduce((a, b) => (b.busy < a.busy ? b : a));
  const be = {
    kind: 'worker', size,
    stats: () => ({ mode: 'worker_threads', size, transit: { ready: workers.map(w => w.tr.ready), crashes: transitCrashes, off: transitOff }, busy: workers.map(w => w.busy), jobs: st.jobs, errors: st.errors, timeouts: st.timeouts, restarts: st.restarts, maxQueue: st.maxQueue, avgMs: st.jobs ? +(st.totalMs / st.jobs).toFixed(1) : 0 }),
    close: async () => { closed = true; clearInterval(trTimer); await Promise.all(workers.map(w => w.terminate().catch(() => {}))); },
    // OSM 道路圖：各執行緒依序載入（一次一個，避免同時讀好幾份大檔造成記憶體高峰）
    osmInfo: () => osmInfo,
    osmLoad: async c => { cfgRef = c || cfgRef; osmWanted = true; if (!osmInfo.loaded) osmInfo = { loaded: false, loading: true }; let first = null; for (const w of workers) { const r = await send(w, 'osmLoad', cfgRef, 0); if (!first) first = r; } osmInfo = first || { loaded: false }; for (const w of workers) refreshTransit(w); return osmInfo; },
    osmReloadIfChanged: async () => { if (!osmWanted) return false; const r = await send(workers[0], 'osmReloadIfChanged', null, 0); if (!r) return false; for (const w of workers.slice(1)) await send(w, 'osmLoad', cfgRef, 0); osmInfo = r; return true; },
    // v1.21 預熱：拆成小步驟，執行緒閒置（沒有排隊的請求）時才送下一步——預熱期間的圖磚、路線請求優先處理，不用等 30 秒
    osmWarmup: async m => { const t0 = Date.now(), steps = osm.warmSteps(m || []), idle = w => new Promise(r => { const k = () => (closed || w.busy === 0 ? r() : setTimeout(k, 25)); k(); });
      await Promise.all(workers.map(async w => { for (const s of steps) { await idle(w); if (closed) return; await send(w, 'osmWarmStep', s, 0).catch(() => {}); } })); return Date.now() - t0; },
    transitInfo: () => ({ off: transitOff, crashes: transitCrashes, ready: workers.map(w => w.tr.ready) }),
    transitRefresh: () => Promise.all(workers.map(refreshTransit)),   // 立刻檢查大眾運輸資料要不要換新（測試、管理用；平常每 30 秒在閒置時檢查）
    _workers: workers
  };
  for (const op of OSM_OPS) be[op] = async q => {
    if (!osmInfo.loaded) throw new ApiError(503, 'OSM_NOT_LOADED', osmInfo.reason || 'OSM 道路圖尚未載入');
    const w = pick();
    if (TRANSIT_OPS.has(op) && transitOff && !w.tr.ready) throw new ApiError(503, 'TRANSIT_NOT_LOADED', transitOff);
    if (TRANSIT_OPS.has(op) && !w.tr.ready) {                                     // 還沒載入：開始背景載入，馬上回 503（不讓查詢等到逾時）
      const failed = w.tr.error && !w.tr.running; refreshTransit(w);
      const e = new ApiError(503, failed ? 'TRANSIT_NOT_LOADED' : 'TRANSIT_LOADING', failed ? w.tr.error : '大眾運輸資料載入中，請 1～2 分鐘後再試'); if (!failed) e.retryAfter = 30; throw e;
    }
    return send(w, op, q);
  };
  return be;
}

export const createBackend = (cfg, opts = {}) => (cfg.workers > 0 ? workerBackend(cfg, { size: cfg.workers, timeoutMs: cfg.workerTimeoutMs, ...opts }) : inlineBackend());
