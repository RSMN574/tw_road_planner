#!/usr/bin/env node
// tourism-sync.mjs — TDX 觀光資料（餐飲店家、旅館民宿、景點）→ CACHE_DIR/places/tourism-static.json.gz（伺服器每 7 天也會自己更新）
//   npm run tourism:sync
// 店家搜尋在下一次查詢時自動重建索引，不用重新啟動伺服器
import path from 'node:path';
import { resolveToken } from './_tdx.mjs';
import { createTdxFetcher } from '../server/transit/snapshot.mjs';
import { syncTourism, TOURISM_BASE } from '../server/places/tdx-tourism.mjs';
const tk = resolveToken();
if (!tk.getToken) { console.error('找不到 TDX token：在 .env 設 TDX_CLIENT_ID＋TDX_CLIENT_SECRET，或 TOKEN_FILE、TDX_TOKEN_URL＋TDX_API_KEY'); process.exit(2); }
const t0 = Date.now(), dir = path.join(tk.cfg.cacheDir, 'places');
const r = await syncTourism(createTdxFetcher({ upstream: TOURISM_BASE, getToken: tk.getToken, log: console.log }), dir, { log: console.log });
console.log(`✅ 餐飲 ${r.counts.Restaurant ?? 0}、旅宿 ${r.counts.Hotel ?? 0}、景點 ${r.counts.Attraction ?? 0} → ${dir}（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
