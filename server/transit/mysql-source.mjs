// mysql-source.mjs — 大眾運輸靜態資料改從 MySQL 讀（server_2 的 Train、Metro、Bus 資料庫），讀不到的才向 TDX 取（v1.24）
//
// server_2 的資料表是 TDX 回應存進 MySQL：欄位名稱＝TDX 欄位（StationID、StationName…），巢狀欄位存成 JSON（StationPosition、Stops、StopTimes…）。
// 這裡把資料表的列還原成 TDX 回應的格式，交給原本的 bus／metro／rail provider，後面的建圖、RAPTOR 都不用改。
//
// 規則（不猜資料）：
//   ・每個資料集先問 MySQL；對照表（MYSQL_MAP）沒有、資料表不存在、欄位不符、或這個業者／縣市在資料表裡沒有任何一筆 → 回 404，由 TDX 補（有 token 時）
//   ・捷運資料表沒有業者欄位：車站用 StationUID 前綴（TRTC-BL01）判斷；路線的站序用「站代碼都屬於哪個業者、站名對不對得上」判斷，判斷不出來的不收並計數
//   ・資料表名稱、欄位名稱只能是英數字與底線（組 SQL 前檢查）；條件值一律用參數
const ID_RE = /^[A-Za-z0-9_]{1,64}$/;
// 對照表：依序比對，第一個符合的用。match 的欄位對應 snapshot.datasetList 的資料集描述（group、key、src、operator）。
//   table：「資料庫.資料表」；where：欄位 → 值（'$src' 換成縣市代碼、'$op' 換成業者代碼）；need：必須有的欄位（資料表沒有就不用，改問 TDX）
//   filter：'stationUid'（捷運車站：StationUID 前綴＝業者）、'stations'（捷運站序：依站代碼與站名判斷業者）；shape：'railGeneral'、'railDaily'（台鐵、高鐵時刻表還原成 TDX v2 的巢狀格式）
// 可以用 JSON 檔覆蓋（tools/transit-sync.mjs --mysql-map 檔案，或環境變數 TRANSIT_MYSQL_MAP）。預設只列已確認存在的資料表（server_2 程式碼裡查詢過的）
export const DEFAULT_MYSQL_MAP = [
  { match: { group: 'rail', operator: 'TRA', key: 'station' }, table: 'Train.Train_Station', need: ['StationID', 'StationName', 'StationPosition'] },
  { match: { group: 'rail', operator: 'TRA', key: 'general' }, table: 'Train.GeneralTrainTimetable', shape: 'railGeneral', need: ['StopTimes'] },
  { match: { group: 'metro', key: 'station' }, table: 'Metro.metro_station', filter: 'stationUid', need: ['StationUID', 'StationID', 'StationName', 'StationPosition'] },
  { match: { group: 'metro', key: 'stationOfLine' }, table: 'Metro.metro_station_of_line', filter: 'stations', need: ['LineID', 'Stations'] },
  { match: { group: 'metro', key: 'stationOfRoute' }, table: 'Metro.metro_station_of_route', filter: 'stations', need: ['RouteID', 'LineID', 'Direction', 'Stations'] },
  { match: { group: 'bus', src: 'InterCity', key: 'stopOfRoute' }, table: 'Bus.Bus_InterCity_Route_Stop', need: ['RouteUID', 'Direction', 'Stops'] },
  { match: { group: 'bus', key: 'stopOfRoute' }, table: 'Bus.stopOfRoute', where: { City: '$src' }, need: ['RouteUID', 'Direction', 'Stops'] }
];
// 業者代碼在資料表裡的別名（server_2 的捷運車站表用 NTMCC，TDX 用 NTMC）
export const OPERATOR_ALIASES = { NTMC: ['NTMC', 'NTMCC'], NTMCC: ['NTMCC', 'NTMC'] };
const aliasesOf = op => OPERATOR_ALIASES[op] || [op];

// 字串欄位如果是 JSON（{…}、[…]）就解析；mysql2 的 JSON 欄位本來就是物件
export function parseRow(row) {
  const o = {};
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'string') { const t = v.trim(); if ((t[0] === '{' && t.endsWith('}')) || (t[0] === '[' && t.endsWith(']'))) { try { o[k] = JSON.parse(t); continue; } catch { /* 不是 JSON：保留原字串 */ } } }
    if (v instanceof Date) { o[k] = v.toISOString(); continue; }
    if (typeof v === 'bigint') { o[k] = Number(v); continue; }
    o[k] = v;
  }
  return o;
}
// 台鐵／高鐵時刻表：資料表可能存成 TDX v2 的巢狀（GeneralTimetable: {GeneralTrainInfo, StopTimes, ServiceDay}）或攤平（StopTimes、ServiceDay、TrainInfo／GeneralTrainInfo 各一欄，或車次欄位直接在列上）
const TRAIN_INFO_COLS = ['TrainNo', 'Direction', 'StartingStationID', 'StartingStationName', 'EndingStationID', 'EndingStationName', 'TrainTypeID', 'TrainTypeCode', 'TrainTypeName', 'TripLine', 'WheelchairFlag', 'BikeFlag', 'DailyFlag', 'Note', 'SuspendedFlag'];
function trainInfoOf(r, own) {
  const x = r[own] || r.TrainInfo || r.GeneralTrainInfo || r.DailyTrainInfo; if (x && typeof x === 'object' && x.TrainNo != null) return x;
  if (r.TrainNo == null) return null; const o = {}; for (const k of TRAIN_INFO_COLS) if (r[k] !== undefined) o[k] = r[k]; return o;
}
export const SHAPES = {
  railGeneral: r => { if (r.GeneralTimetable && r.GeneralTimetable.StopTimes) return r; const info = trainInfoOf(r, 'GeneralTrainInfo'); if (!info || !Array.isArray(r.StopTimes)) return null;
    return { UpdateTime: r.UpdateTime ?? null, EffectiveDate: r.EffectiveDate, ExpiringDate: r.ExpiringDate, GeneralTimetable: { GeneralTrainInfo: info, StopTimes: r.StopTimes, ServiceDay: r.ServiceDay || null, SrcUpdateTime: r.SrcUpdateTime ?? r.UpdateTime ?? null } }; },
  railDaily: r => { if (r.DailyTrainInfo && r.StopTimes) return r; const info = trainInfoOf(r, 'DailyTrainInfo'); if (!info || !Array.isArray(r.StopTimes)) return null; return { TrainDate: r.TrainDate ?? null, DailyTrainInfo: info, StopTimes: r.StopTimes, UpdateTime: r.UpdateTime ?? null }; }
};
const nameZh = n => (n && typeof n === 'object' ? n.Zh_tw : n) || '';
const normName = s => String(s || '').replace(/臺/g, '台').replace(/站$/, '').replace(/\s+/g, '');

export function matchEntry(map, d) {
  for (const e of map) { const m = e.match || {}; if (Object.entries(m).every(([k, v]) => d[k] === v)) return e; }
  return null;
}

// query(sql, params) → 列陣列（mysql2 pool.query 的第一個值）
export function createMysqlFetcher({ query, map = DEFAULT_MYSQL_MAP, log = () => {} }) {
  let schema = null; const tableCache = new Map(), metroOps = { ready: null };
  // 資料庫裡有哪些資料表、欄位（information_schema；只讀一次）
  async function loadSchema() {
    if (schema) return schema;
    const rows = await query('SELECT TABLE_SCHEMA AS s, TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA NOT IN (?, ?, ?, ?)', ['mysql', 'sys', 'information_schema', 'performance_schema']);
    schema = new Map(); for (const r of rows) { const k = `${r.s}.${r.t}`; if (!schema.has(k)) schema.set(k, new Set()); schema.get(k).add(r.c); }
    return schema;
  }
  async function readTable(table, where) {
    const [db, t] = table.split('.'); if (!ID_RE.test(db || '') || !ID_RE.test(t || '')) throw new Error(`資料表名稱格式錯誤：${table}`);
    const cols = Object.keys(where || {}); for (const c of cols) if (!ID_RE.test(c)) throw new Error(`欄位名稱格式錯誤：${c}`);
    const key = table + '|' + JSON.stringify(where || {}); if (tableCache.has(key)) return tableCache.get(key);
    const sql = `SELECT * FROM \`${db}\`.\`${t}\`` + (cols.length ? ' WHERE ' + cols.map(c => `\`${c}\` = ?`).join(' AND ') : '');
    const rows = (await query(sql, cols.map(c => where[c]))).map(parseRow); tableCache.set(key, rows); return rows;
  }
  // 捷運：每個業者的站代碼 → 站名（判斷站序屬於哪個業者）
  async function metroStations(table) {
    if (metroOps.ready) return metroOps.ready;
    return (metroOps.ready = (async () => { const by = new Map(); for (const r of await readTable(table)) { const uid = String(r.StationUID || ''), i = uid.indexOf('-'); if (i < 1) continue; const op = uid.slice(0, i); if (!by.has(op)) by.set(op, new Map()); by.get(op).set(String(r.StationID), normName(nameZh(r.StationName))); } return by; })());
  }
  function operatorOfStations(stations, byOp) {
    const ids = (stations || []).map(s => String(s.StationID)); if (!ids.length) return null;
    const cands = [...byOp.entries()].filter(([, m]) => ids.every(id => m.has(id))); if (cands.length === 1) return cands[0][0]; if (!cands.length) return null;
    // 站代碼在多個業者都有（例如 R10）：比站名，最多相符的那一個（並列就不判斷）
    const score = cands.map(([op, m]) => [op, stations.filter(s => normName(nameZh(s.StationName)) && m.get(String(s.StationID)) === normName(nameZh(s.StationName))).length]).sort((a, b) => b[1] - a[1]);
    return score[0][1] > 0 && score[0][1] > (score[1] ? score[1][1] : -1) ? score[0][0] : null;
  }
  const sub = (v, d) => (v === '$src' ? d.src : v === '$op' ? d.operator : v);

  async function fetchFromMysql(p, d) {
    if (!d) return { status: 404, data: null, detail: 'MySQL：沒有資料集描述' };
    const e = matchEntry(map, d); if (!e) return { status: 404, data: null, detail: 'MySQL 沒有對應的資料表' };
    const sc = await loadSchema(), cols = sc.get(e.table);
    if (!cols) return { status: 404, data: null, detail: `MySQL 沒有資料表 ${e.table}` };
    const lack = (e.need || []).filter(c => !cols.has(c)); if (lack.length) return { status: 404, data: null, detail: `${e.table} 缺欄位 ${lack.join('、')}` };
    const where = e.where ? Object.fromEntries(Object.entries(e.where).map(([k, v]) => [k, sub(v, d)])) : null;
    let rows = await readTable(e.table, where), dropped = 0;
    if (e.filter === 'stationUid') { const pre = aliasesOf(d.operator).map(a => a + '-'); rows = rows.filter(r => pre.some(x => String(r.StationUID || '').startsWith(x))).map(r => ({ ...r, StationUID: d.operator + String(r.StationUID).slice(String(r.StationUID).indexOf('-')) })); }
    else if (e.filter === 'stations') {
      const st = (map.find(x => x.filter === 'stationUid' && x.match && x.match.group === 'metro') || {}).table || 'Metro.metro_station', byOp = await metroStations(st), want = new Set(aliasesOf(d.operator)); const out = [];
      for (const r of rows) { const op = operatorOfStations(r.Stations, byOp); if (op == null) { dropped++; continue; } if (want.has(op)) out.push(r); }
      rows = out;
    }
    if (e.shape) { const f = SHAPES[e.shape]; const out = []; for (const r of rows) { const x = f(r); if (x) out.push(x); else dropped++; } rows = out; }
    if (!rows.length) return { status: 404, data: null, detail: `${e.table} 沒有${d.operator ? ' ' + d.operator + ' 的' : d.src ? ' ' + d.src + ' 的' : ''}資料${dropped ? `（${dropped} 筆格式不符或判斷不出業者）` : ''}` };
    if (dropped) log(`  … ${d.name}：${e.table} 有 ${dropped} 筆格式不符或判斷不出業者，不收`);
    return { status: 200, data: rows, source: `MySQL ${e.table}`, dropped, bytes: 0 };
  }
  // 列出資料庫內容與每個資料集會從哪裡來（--db-inspect）
  async function inspect(datasets = []) {
    const sc = await loadSchema(); const tables = [...sc.keys()].sort();
    let counts = new Map(); try { for (const r of await query('SELECT TABLE_SCHEMA AS s, TABLE_NAME AS t, TABLE_ROWS AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA NOT IN (?, ?, ?, ?)', ['mysql', 'sys', 'information_schema', 'performance_schema'])) counts.set(`${r.s}.${r.t}`, Number(r.n)); } catch { counts = new Map(); }
    const plan = datasets.map(d => { const e = matchEntry(map, d); if (!e) return { name: d.name, from: 'TDX', why: '對照表沒有' }; const cols = sc.get(e.table); if (!cols) return { name: d.name, from: 'TDX', why: `沒有資料表 ${e.table}` };
      const lack = (e.need || []).filter(c => !cols.has(c)); return lack.length ? { name: d.name, from: 'TDX', why: `${e.table} 缺欄位 ${lack.join('、')}` } : { name: d.name, from: 'MySQL', table: e.table }; });
    return { tables: tables.map(t => ({ table: t, rows: counts.get(t) ?? null, columns: [...sc.get(t)] })), plan };
  }
  return Object.assign(fetchFromMysql, { inspect });
}

// MySQL 先、TDX 補：MySQL 沒有這種資料（404）或連線失敗時，用 TDX（有 token 時）；結果標示來源
export function chainFetchers(mysqlFetch, tdxFetch, { mysqlOnly = false } = {}) {
  return async function fetchJson(p, d) {
    let r; try { r = await mysqlFetch(p, d); } catch (e) { r = { status: 0, data: null, detail: 'MySQL 錯誤：' + e.message }; }
    if (r.status === 200) return r;
    if (mysqlOnly || !tdxFetch) return { ...r, status: r.status || 503, source: 'MySQL', detail: r.detail + (mysqlOnly ? '' : '（沒有 TDX token，無法改用 TDX）') };
    const t = await tdxFetch(p, d); return { ...t, source: `TDX（${r.detail}）` };
  };
}
export const tdxSourced = f => async (p, d) => ({ ...(await f(p, d)), source: 'TDX' });
