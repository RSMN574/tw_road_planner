// tdx-tourism.mjs — 交通部觀光署「觀光資訊資料庫」（TDX 觀光 OData V2）→ 店家地點（v1.23）
//   餐飲店家 Restaurant、旅館民宿 Hotel、景點 Attraction；每 7 天更新一次（約 30～60 次呼叫，依資料量）
//
// 實測（2026-12-02）：舊的 /api/basic/v2/Tourism/ScenicSpot、Restaurant、Hotel 已回 404；
//   現行網址 https://tdx.transportdata.tw/api/tourism/service/odata/V2/Tourism/{Attraction|Restaurant|Hotel}（OAS：docs/oas/tdx-tourism-poi-v2.json）
//   回應 { value: [...] }；不支援 $count；$top 最多 500；$select 含 PostalAddress、Telephones（複合欄位）會 HTTP 500 → 不用 $select；
//   呼叫太快會 429（createTdxFetcher 會等待重試）。
//   類型代碼（CuisineClasses、HotelClasses、AttractionClasses）OAS 沒有說明代碼意義 → 不翻譯、不猜，類別直接依資料集（餐廳／旅館／景點）。
import { mkdirSync, readFileSync, renameSync, statSync, existsSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import path from 'node:path';

export const TOURISM_BASE = 'https://tdx.transportdata.tw/api/tourism/service/odata/V2/Tourism';
export const TOURISM_FILE = 'tourism-static.json.gz', TOURISM_MAX_AGE_MS = 7 * 864e5;
export const TOURISM_SETS = {
  Restaurant: { idKey: 'RestaurantID', nameKey: 'RestaurantName', cat: 'restaurant', label: '餐飲店家' },
  Hotel: { idKey: 'HotelID', nameKey: 'HotelName', cat: 'hotel', label: '旅館民宿' },
  Attraction: { idKey: 'AttractionID', nameKey: 'AttractionName', cat: 'attraction', label: '景點' }
};
const DESC_MAX = 160;   // 描述只留前 160 字（景點的介紹常有上千字；詳細卡只需要摘要）

const rowsOf = d => (Array.isArray(d) ? d : d && Array.isArray(d.value) ? d.value : []);
// 一筆 TDX 資料 → 精簡紀錄（只留地點搜尋用得到的欄位）
export function slimTourism(set, x) {
  const S = TOURISM_SETS[set], la = +x.PositionLat, lo = +x.PositionLon;
  if (!(la > 20 && la < 27 && lo > 117 && lo < 123)) return null;                          // 沒有座標或在台灣外：不放（不猜位置）
  const name = String(x[S.nameKey] || '').trim(); if (!name) return null;
  const a = x.PostalAddress || {}, addr = [a.City, a.Town, a.StreetAddress].filter(Boolean).join('');
  const tel = (x.Telephones || []).map(t => (t && t.Tel ? t.Tel + (t.Ext ? '#' + t.Ext : '') : '')).filter(Boolean).join(';');
  const desc = String(x.Description || '').replace(/\s+/g, ' ').trim();
  return { set, id: String(x[S.idKey] || ''), name, alt: (x.AlternateNames || []).filter(s => typeof s === 'string' && s.trim()), lat: Math.round(la * 1e7), lon: Math.round(lo * 1e7),
    addr, tel, web: x.WebsiteUrl || '', hours: String(x.ServiceTimeInfo || '').trim(), status: x.ServiceStatus ?? null, desc: desc.length > DESC_MAX ? desc.slice(0, DESC_MAX) + '…' : desc };
}

// 分頁抓完一個資料集（每頁 pageSize 筆、TDX 上限 500，回來不滿一頁就停；最多 maxPages 頁防止無限迴圈）
async function fetchSet(fetchJson, set, { pageSize = 500, maxPages = 400, log = () => {} } = {}) {
  const S = TOURISM_SETS[set], out = []; let pages = 0, raw = 0;
  for (let skip = 0; pages < maxPages; skip += pageSize) {
    const r = await fetchJson(`/${set}?%24top=${pageSize}&%24skip=${skip}&%24format=JSON`); pages++;
    if (!r || r.status !== 200) return { error: `HTTP ${r ? r.status : '—'}（第 ${pages} 頁）${r && r.detail ? '：' + String(r.detail).slice(0, 80) : ''}`, rows: out, raw, pages };
    const rows = rowsOf(r.data); raw += rows.length;
    for (const x of rows) { const s = slimTourism(set, x); if (s) out.push(s); }
    log(`  ${S.label}：第 ${pages} 頁 ${rows.length} 筆`);
    if (rows.length < pageSize) break;
  }
  return { rows: out, raw, pages };
}
// 全部三個資料集 → CACHE_DIR/places/tourism-static.json.gz。有任何資料集失敗：保留舊檔的那一份（不讓一次失敗清空資料）
export async function syncTourism(fetchJson, dir, { log = () => {}, sets = Object.keys(TOURISM_SETS), pageSize = 500 } = {}) {
  mkdirSync(dir, { recursive: true });
  const f = path.join(dir, TOURISM_FILE), old = existsSync(f) ? (() => { try { return readTourism(f); } catch { return null; } })() : null;
  const out = { fetchedAt: Date.now(), source: '交通部觀光署 觀光資訊資料庫（TDX 觀光 OData V2）', sets: {} }, report = [];
  for (const set of sets) {
    const r = await fetchSet(fetchJson, set, { pageSize, log });
    if (r.error) { const keep = old && old.sets && old.sets[set]; out.sets[set] = keep || r.rows; report.push(`✗ ${TOURISM_SETS[set].label}：${r.error}${keep ? `，沿用上次的 ${keep.length} 筆` : ''}`); }
    else { out.sets[set] = r.rows; report.push(`✓ ${TOURISM_SETS[set].label}：${r.rows.length} 筆有座標（原始 ${r.raw} 筆、${r.pages} 頁）`); }
    log(report[report.length - 1]);
  }
  writeFileSync(f + '.tmp', gzipSync(JSON.stringify(out), { level: 6 })); renameSync(f + '.tmp', f);
  return { report, counts: Object.fromEntries(Object.entries(out.sets).map(([k, v]) => [k, v.length])) };
}
export const readTourism = f => JSON.parse(gunzipSync(readFileSync(f)).toString('utf8'));
export const tourismAgeMs = dir => { const f = path.join(dir, TOURISM_FILE); return existsSync(f) ? Date.now() - statSync(f).mtimeMs : Infinity; };
