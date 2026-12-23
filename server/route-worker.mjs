// route-worker.mjs — 背景執行緒：自己載入一份全台 OSM 道路圖（osm-engine.mjs），依序處理主執行緒送來的計算請求
// 每個背景執行緒各有一份道路圖（記憶體 × 執行緒數）；主執行緒不載入，只負責網頁、TDX 代理、快取與排隊。
import { parentPort, workerData } from 'node:worker_threads';
import * as osm from './osm-engine.mjs';
import { transitBackgroundMode } from './transit-engine.mjs';
transitBackgroundMode(true);   // 大眾運輸資料由 backend 送 osmTransitRefresh（沒有逾時）載入，查詢不會自己讀

if (workerData && workerData.quiet) { console.info = () => {}; console.log = () => {}; }      // LOG=0：模組載入訊息不輸出（警告與錯誤照常）

const OPS = {
  osmLoad: cfg => osm.loadOsm(cfg), osmReloadIfChanged: () => (osm.osmReloadIfChanged() ? osm.osmInfo() : null), osmWarmup: m => osm.osmWarmup(m || []), osmWarmStep: s => osm.osmWarmStep(String(s)),
  osmRoute: q => osm.osmRoute(q), osmNearest: q => osm.osmNearest(q), osmSearch: q => osm.osmSearch(q), osmTile: q => osm.osmTile(q), osmBuildingTile: q => osm.osmBuildingTile(q), osmBaseTile: q => osm.osmBaseTile(q), osmMvtTile: q => osm.osmMvtTile(q), osmTransitPlan: q => osm.osmTransitPlan(q), osmTransitStatus: () => osm.osmTransitStatus(), osmTransitRefresh: () => osm.osmTransitRefresh(), osmTransitStops: q => osm.osmTransitStops(q), osmTransitStop: q => osm.osmTransitStop(q), osmTransitRoute: q => osm.osmTransitRoute(q), osmTrafficEvents: q => osm.osmTrafficEvents(q), osmTrafficFlow: q => osm.osmTrafficFlow(q), osmPoiSearch: q => osm.osmPoiSearch(q), osmPoiNearby: q => osm.osmPoiNearby(q), osmPoiDetail: q => osm.osmPoiDetail(q), osmPoiCategories: () => osm.osmPoiCategories(),
  ping: () => 'pong'
};

parentPort.on('message', ({ id, op, arg }) => {
  const t0 = performance.now(); let msg;
  try {
    if (!OPS[op]) throw new Error('未知的工作：' + op);
    msg = { id, ok: true, r: OPS[op](arg) };
  } catch (e) {
    msg = { id, ok: false, e: { message: e.message, status: e.status, code: e.code, details: e.details, retryAfter: e.retryAfter, api: e.status != null && e.code != null, stack: e.status == null ? e.stack : undefined } };
  }
  msg.ms = performance.now() - t0;
  parentPort.postMessage(msg);
});
