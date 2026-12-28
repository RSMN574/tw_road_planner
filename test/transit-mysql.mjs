// transit-mysql.mjs — v1.24：大眾運輸資料改從 MySQL 讀（server_2 的 Train、Metro、Bus），資料庫沒有的才向 TDX 取；
//   伺服器（含掛在 server_2）沒有設定 TRANSIT_* 時照 transit-sync 寫的 selection.json 載入
// 用假的資料庫（query 函式）與假的 TDX，不連網、不需要 MySQL
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok, done } from './helpers.mjs';
const M = await import('../server/transit/mysql-source.mjs'), S = await import('../server/transit/snapshot.mjs'), DB = await import('../tools/_mysql.mjs');
const E = await import('../server/transit-engine.mjs');

// ---------- 假的 MySQL：資料表 → 列；information_schema 由資料表的欄位產生 ----------
const J = o => JSON.stringify(o);
const nm = (zh, en = '') => J({ Zh_tw: zh, En: en });
const TABLES = {
  'Train.Train_Station': [
    { StationUID: 'TRA-1000', StationID: '1000', StationName: nm('臺北', 'Taipei'), StationPosition: J({ PositionLat: 25.04775, PositionLon: 121.51711 }), OperatorID: 'TRA' },
    { StationUID: 'TRA-1080', StationID: '1080', StationName: nm('桃園', 'Taoyuan'), StationPosition: J({ PositionLat: 24.98917, PositionLon: 121.31398 }), OperatorID: 'TRA' }],
  // 攤平存法：車次資訊一欄（TrainInfo）、停靠站一欄（StopTimes）、行駛日一欄（ServiceDay）
  'Train.GeneralTrainTimetable': [
    { TrainInfo: J({ TrainNo: '1234', Direction: 1, TrainTypeName: { Zh_tw: '區間車' } }), StopTimes: J([{ StopSequence: 1, StationID: '1000', ArrivalTime: '08:00', DepartureTime: '08:00' }, { StopSequence: 2, StationID: '1080', ArrivalTime: '08:40', DepartureTime: '08:41' }]),
      ServiceDay: J({ Monday: 1, Tuesday: 1, Wednesday: 1, Thursday: 1, Friday: 1, Saturday: 1, Sunday: 1 }), UpdateTime: new Date('2026-12-01T00:00:00Z') },
    { StopTimes: J([{ StopSequence: 1, StationID: '1000' }]), ServiceDay: J({}) }],                   // 沒有車次 → 不收
  'Metro.metro_station': [
    { StationUID: 'TRTC-R10', StationID: 'R10', StationName: nm('台北車站'), StationPosition: J({ PositionLat: 25.0462, PositionLon: 121.5174 }) },
    { StationUID: 'TRTC-R11', StationID: 'R11', StationName: nm('中山'), StationPosition: J({ PositionLat: 25.0527, PositionLon: 121.5204 }) },
    { StationUID: 'KRTC-R10', StationID: 'R10', StationName: nm('美麗島'), StationPosition: J({ PositionLat: 22.6315, PositionLon: 120.3020 }) },
    { StationUID: 'KRTC-R11', StationID: 'R11', StationName: nm('高雄車站'), StationPosition: J({ PositionLat: 22.6390, PositionLon: 120.3025 }) },
    { StationUID: 'NTMCC-Y07', StationID: 'Y07', StationName: nm('板新'), StationPosition: J({ PositionLat: 25.0144, PositionLon: 121.4723 }) }],
  'Metro.metro_station_of_line': [
    { LineID: 'R', LineNo: 'R', Stations: J([{ Sequence: 1, StationID: 'R10', StationName: { Zh_tw: '台北車站' } }, { Sequence: 2, StationID: 'R11', StationName: { Zh_tw: '中山' } }]) },
    { LineID: 'R', LineNo: 'R', Stations: J([{ Sequence: 1, StationID: 'R10', StationName: { Zh_tw: '美麗島' } }, { Sequence: 2, StationID: 'R11', StationName: { Zh_tw: '高雄車站' } }]) },
    { LineID: 'X', LineNo: 'X', Stations: J([{ Sequence: 1, StationID: 'R10', StationName: { Zh_tw: '不知道' } }, { Sequence: 2, StationID: 'R11', StationName: { Zh_tw: '哪裡' } }]) }],
  'Bus.stopOfRoute': [{ City: 'Taichung', RouteUID: 'TXG300', SubRouteUID: 'TXG3000', Direction: 0, Stops: J([{ StopUID: 'TXG1', StopSequence: 1 }]) }]
};
const calls = [];
const query = async (sql, params = []) => {
  calls.push(sql);
  if (/information_schema\.COLUMNS/.test(sql)) return Object.entries(TABLES).flatMap(([k, rows]) => { const [s, t] = k.split('.'); return [...new Set(rows.flatMap(r => Object.keys(r)))].map(c => ({ s, t, c })); });
  if (/information_schema\.TABLES/.test(sql)) return Object.entries(TABLES).map(([k, rows]) => { const [s, t] = k.split('.'); return { s, t, n: rows.length }; });
  const m = /FROM `(\w+)`\.`(\w+)`(?: WHERE (.*))?$/.exec(sql); if (!m) throw new Error('unexpected SQL ' + sql);
  let rows = TABLES[`${m[1]}.${m[2]}`] || []; if (m[3]) { const cols = [...m[3].matchAll(/`(\w+)` = \?/g)].map(x => x[1]); rows = rows.filter(r => cols.every((c, i) => String(r[c]) === String(params[i]))); }
  return rows.map(r => ({ ...r }));
};
const fetchDb = M.createMysqlFetcher({ query });
const ds = (o) => ({ name: o.name || 'x', ...o });

console.log('① 一列 → TDX 格式');
{ const r = M.parseRow({ a: '{"x":1}', b: '[1,2]', c: '純文字', d: '{壞掉', t: new Date('2026-01-01T00:00:00Z'), n: 7n });
  ok('JSON 字串欄位解析、一般字串與壞掉的 JSON 保留、日期轉字串', r.a.x === 1 && r.b[1] === 2 && r.c === '純文字' && r.d === '{壞掉' && r.t === '2026-01-01T00:00:00.000Z' && r.n === 7); }
{ const g = M.SHAPES.railGeneral({ TrainInfo: { TrainNo: '1' }, StopTimes: [], ServiceDay: { Monday: 1 } }), f = M.SHAPES.railGeneral({ TrainNo: '2', Direction: 0, StopTimes: [], ServiceDay: null });
  ok('台鐵時刻表：攤平的列還原成 { GeneralTimetable: { GeneralTrainInfo, StopTimes, ServiceDay } }（車次一欄或直接在列上都可以）', g.GeneralTimetable.GeneralTrainInfo.TrainNo === '1' && f.GeneralTimetable.GeneralTrainInfo.TrainNo === '2' && M.SHAPES.railGeneral({ StopTimes: [] }) === null); }

console.log('② 依資料集讀資料表');
{ const r = await fetchDb('/Rail/TRA/Station', ds({ name: 'rail.TRA.station', group: 'rail', operator: 'TRA', key: 'station' }));
  ok('台鐵車站 ← Train.Train_Station（StationPosition 是物件）', r.status === 200 && r.data.length === 2 && r.data[0].StationPosition.PositionLat === 25.04775 && r.source === 'MySQL Train.Train_Station', r.source); }
{ const r = await fetchDb('/Rail/TRA/GeneralTimetable', ds({ name: 'rail.TRA.general', group: 'rail', operator: 'TRA', key: 'general' }));
  ok('台鐵定期時刻表：沒有車次的那列不收', r.status === 200 && r.data.length === 1 && r.dropped === 1 && r.data[0].GeneralTimetable.StopTimes.length === 2); }
{ const t = await fetchDb('', ds({ group: 'metro', operator: 'TRTC', key: 'station' })), k = await fetchDb('', ds({ group: 'metro', operator: 'KRTC', key: 'station' })), n = await fetchDb('', ds({ group: 'metro', operator: 'NTMC', key: 'station' }));
  ok('捷運車站依 StationUID 前綴分業者；資料表的 NTMCC 當成 NTMC（UID 也改成 NTMC-…）', t.data.length === 2 && k.data.length === 2 && n.data.length === 1 && n.data[0].StationUID === 'NTMC-Y07', n.data.map(x => x.StationUID).join()); }
{ const t = await fetchDb('', ds({ group: 'metro', operator: 'TRTC', key: 'stationOfLine' })), k = await fetchDb('', ds({ group: 'metro', operator: 'KRTC', key: 'stationOfLine' }));
  ok('站序沒有業者欄位：站代碼兩邊都有（R10、R11）→ 比站名判斷；判斷不出來的那條不收', t.data.length === 1 && t.data[0].Stations[0].StationName.Zh_tw === '台北車站' && k.data.length === 1 && k.data[0].Stations[0].StationName.Zh_tw === '美麗島'); }
{ const r = await fetchDb('', ds({ group: 'bus', src: 'Taichung', key: 'stopOfRoute' })), x = await fetchDb('', ds({ group: 'bus', src: 'Taipei', key: 'stopOfRoute' }));
  ok('公車站序依 City 篩選；這個縣市沒有資料 → 404（讓 TDX 補）', r.status === 200 && r.data[0].Stops[0].StopUID === 'TXG1' && x.status === 404 && /Taipei/.test(x.detail), x.detail); }
{ const a = await fetchDb('', ds({ group: 'metro', operator: 'TRTC', key: 's2s' })), b = await fetchDb('', ds({ group: 'rail', operator: 'THSR', key: 'station' })), c = await fetchDb('', ds({ group: 'bus', src: 'InterCity', key: 'stopOfRoute' }));
  ok('對照表沒有（捷運站間時間）、資料表不存在（公路客運）→ 404 並說明原因', a.status === 404 && /對應/.test(a.detail) && b.status === 404 && c.status === 404 && /沒有資料表 Bus\.Bus_InterCity_Route_Stop/.test(c.detail), c.detail); }
{ const f = M.createMysqlFetcher({ query, map: [{ match: { group: 'rail', key: 'station' }, table: 'Train.Train_Station', need: ['StationID', 'Nope'] }] }), r = await f('', ds({ group: 'rail', operator: 'TRA', key: 'station' }));
  ok('資料表缺必要欄位 → 不用（404，列出缺的欄位）', r.status === 404 && /缺欄位 Nope/.test(r.detail), r.detail); }
{ const f = M.createMysqlFetcher({ query: async () => [], map: [{ match: { group: 'rail' }, table: 'a.b;DROP' }] }); let err = '';
  try { await f('', ds({ group: 'rail' })); } catch (e) { err = e.message; } ok('名稱不合規的資料表不會被組進 SQL', calls.every(s => !/DROP/.test(s)), err || '（不存在的表直接 404）'); }

console.log('③ MySQL 先、TDX 補');
{ const tdx = async p => ({ status: 200, data: [{ from: 'tdx', p }] });
  const ch = M.chainFetchers(fetchDb, tdx), a = await ch('/Rail/TRA/Station', ds({ group: 'rail', operator: 'TRA', key: 'station' })), b = await ch('/Rail/Metro/S2STravelTime/TRTC', ds({ group: 'metro', operator: 'TRTC', key: 's2s' }));
  ok('資料庫有 → 用資料庫；沒有 → 改問 TDX，來源寫明原因', a.source.startsWith('MySQL') && b.data[0].from === 'tdx' && /^TDX（MySQL 沒有對應的資料表）$/.test(b.source), b.source);
  const only = M.chainFetchers(fetchDb, tdx, { mysqlOnly: true }), c = await only('', ds({ group: 'metro', operator: 'TRTC', key: 's2s' }));
  ok('--mysql-only：資料庫沒有就不抓（不呼叫 TDX）', c.status === 404 && !c.data);
  const down = M.chainFetchers(async () => { throw new Error('ECONNREFUSED'); }, tdx), d = await down('/x', ds({ group: 'rail' }));
  ok('資料庫連不上 → 改問 TDX，並註明 MySQL 錯誤', d.status === 200 && /ECONNREFUSED/.test(d.source), d.source);
  const downOnly = M.chainFetchers(async () => { throw new Error('ECONNREFUSED'); }, tdx, { mysqlOnly: true }), e = await downOnly('/x', ds({ group: 'rail' }));
  ok('--mysql-only 且資料庫連不上 → 503（10 分鐘後重試），不是 404（404 要等一整個更新週期）', e.status === 503, String(e.status)); }
{ const r = await fetchDb.inspect([ds({ name: 'rail.TRA.station', group: 'rail', operator: 'TRA', key: 'station' }), ds({ name: 'metro.TRTC.s2s', group: 'metro', operator: 'TRTC', key: 's2s' })]);
  ok('--db-inspect：列出資料表、欄位、筆數，與每種資料的來源', r.tables.some(t => t.table === 'Metro.metro_station' && t.rows === 5) && r.plan[0].from === 'MySQL' && r.plan[1].from === 'TDX'); }

console.log('④ 整個同步流程：台鐵從 MySQL 建出時刻表');
const DIR = mkdtempSync(path.join(tmpdir(), 'tmysql-')), TDIR = path.join(DIR, 'transit');
{ const td = S.createTransitData({ dir: TDIR, city: 'Taichung', operators: [], rail: ['TRA'], fetchJson: M.chainFetchers(fetchDb, null, { mysqlOnly: true }) });
  const r = await td.refresh({ force: true }), st = r.report.find(x => x.name === 'rail.TRA.station'), s = td.status();
  ok('報告標示每種資料的來源（MySQL 資料表）', st.action === 'updated' && st.source === 'MySQL Train.Train_Station' && s.datasets.find(d => d.name === 'rail.TRA.general').source === 'MySQL Train.GeneralTrainTimetable', JSON.stringify(st));
  ok('台鐵 2 站、1 班車建進時刻表', s.detail.rail.TRA.stops === 2 && s.detail.rail.TRA.trips === 1, JSON.stringify(s.detail.rail.TRA)); }

{ const rd = S.createTransitData({ dir: TDIR, city: 'Taichung', operators: [], rail: ['TRA'] }), st0 = rd.load(), st = rd.status();   // 伺服器（沒有 fetchJson）：建好後放掉原始資料
  ok('伺服器讀快取：建好時刻表後不留原始資料（全台省數百 MB），狀態仍標示已載入', st0 && st0.stats.byMode.tra === 2 && st.datasets.find(d => d.name === 'rail.TRA.station').loaded === true, JSON.stringify(st0 && st0.stats.byMode)); }
console.log('⑤ 伺服器載入範圍：TRANSIT_* ＞ selection.json ＞ 預設');
{ const T = { city: 'Taichung', metro: ['TMRT'], rail: ['TRA', 'THSR'] };
  ok('沒有 selection.json → 預設', S.effectiveSelection({ ...T, explicit: false }, TDIR).from === '預設');
  writeFileSync(path.join(TDIR, 'selection.json'), JSON.stringify({ city: '', operators: [], rail: ['TRA'], source: 'mysql' }));
  const p = S.effectiveSelection({ ...T, metro: ['KRTC'], explicit: true, set: { city: false, metro: true, rail: false } }, TDIR), sel0 = S.readSelection(TDIR);
  ok('只設 TRANSIT_METRO → 捷運照設定，公車與軌道仍照 selection.json', p.city === sel0.city && p.operators.join() === 'KRTC' && p.rail.join() === sel0.rail.join(), JSON.stringify(p));
  const a = S.effectiveSelection({ ...T, explicit: false }, TDIR), b = S.effectiveSelection({ ...T, explicit: true }, TDIR);
  ok('沒有設定 TRANSIT_* → 照 selection.json；有設定 → 照設定', a.from === 'selection.json' && a.rail.join() === 'TRA' && !a.operators.length && b.from === 'TRANSIT_*' && b.operators[0] === 'TMRT'); }
{ E.resetTransit(); E.transitConfigure({ cacheDir: DIR, transit: { city: 'Taichung', metro: ['TMRT'], rail: ['TRA', 'THSR'], explicit: false, maxWalkM: 1000 } });
  const okp = E.transitPrepare(null), s = E.transitStatus();
  ok('掛在 server_2 的情況（沒有 TRANSIT_*）：伺服器照 selection.json 載入，讀得到同步好的台鐵', okp && s.scope.from === 'selection.json' && s.stats.byMode.tra === 2, JSON.stringify(s.scope)); E.resetTransit(); }

console.log('⑤b 伺服器先載入、之後才同步（正式站的情況）：下一次查詢要換成新的範圍');
{ const D2 = mkdtempSync(path.join(tmpdir(), 'tmysql2-')), T2 = path.join(D2, 'transit');
  await S.createTransitData({ dir: T2, city: '', operators: [], rail: ['TRA'], fetchJson: M.chainFetchers(fetchDb, null, { mysqlOnly: true }) }).refresh({ force: true });
  E.resetTransit(); E.transitConfigure({ cacheDir: D2, transit: { city: 'Taichung', metro: ['TMRT'], rail: ['TRA', 'THSR'], explicit: false, maxWalkM: 1000 } });
  E.transitPrepare(null); const a = E.transitStatus();
  // 同步工具寫 selection.json、改 meta.json（這時伺服器還沒有檢查過任何變動）
  writeFileSync(path.join(T2, 'selection.json'), JSON.stringify({ city: '', operators: [], rail: ['TRA'] }));
  const mf = path.join(T2, 'meta.json'), meta = JSON.parse(readFileSync(mf, 'utf8')); meta._touch = Date.now(); writeFileSync(mf, JSON.stringify(meta));
  E._transitCheckNow(); E.transitPrepare(null); const b = E.transitStatus();
  ok('伺服器啟動時還沒有 selection.json → 預設範圍', a.scope.from === '預設', JSON.stringify(a.scope));
  ok('同步後（伺服器第一次檢查就在同步之後）→ 偵測到變動，改照 selection.json 載入', b.scope.from === 'selection.json' && b.scope.operators.length === 0, JSON.stringify(b.scope)); E.resetTransit(); }

console.log('⑤c transit-sync 沒給範圍參數 → 沿用上次的 selection.json（不縮回預設的台中）');
{ const { execFileSync } = await import('node:child_process'), { fileURLToPath } = await import('node:url');
  const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'transit-sync.mjs');
  const run = (...a) => { try { return execFileSync(process.execPath, [TOOL, '--offline', ...a], { encoding: 'utf8', env: { ...process.env, CACHE_DIR: DIR, TRANSIT_SOURCE: '' }, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return String(e.stdout || '') + String(e.stderr || e.message); } };
  const a = run(), b = run('--city', 'Taichung');
  ok('沒給參數：照 selection.json（台鐵、來源 mysql）', /範圍沿用上次同步/.test(a) && /來源 mysql/.test(a) && /軌道 TRA：2 站/.test(a), a.split(/\r?\n/).slice(0, 2).join('｜'));
  ok('有給 --city：照參數，不沿用', !/範圍沿用上次同步/.test(b) && !/軌道 TRA/.test(b), b.split(/\r?\n/)[0]); }

console.log('⑥ MySQL 連線設定');
{ const e = DB.parseDbEnv('PORT=3920\nDB_HOST=10.0.0.5\n#DB_USER=old\nDB_USER="reader"\nDB_PASSWORD=p@ss=1\nAPI_KEY=secret');
  ok('server_2 的 .env 只取 DB_*（略過註解、去引號、值可以有 =）', e.DB_HOST === '10.0.0.5' && e.DB_USER === 'reader' && e.DB_PASSWORD === 'p@ss=1' && !('API_KEY' in e) && !('PORT' in e));
  const f = path.join(DIR, 'server2.env'); writeFileSync(f, 'DB_HOST=db.local\nDB_PORT=3307\nDB_USER=u\nDB_PASSWORD=x');
  const a = DB.resolveDbConfig({ env: { TRANSIT_DB_HOST: 'h1', TRANSIT_DB_USER: 'u1', DB_HOST: 'h2', DB_USER: 'u2' }, parentEnvFile: f }), b = DB.resolveDbConfig({ env: {}, parentEnvFile: f }), c = DB.resolveDbConfig({ env: {}, parentEnvFile: path.join(DIR, 'none') });
  ok('順序：TRANSIT_DB_* ＞ DB_* ＞ server_2 的 .env；都沒有 → null', a.host === 'h1' && b.host === 'db.local' && b.port === 3307 && c === null); }
console.log('⑦ 計算執行緒（WORKERS=1）：大眾運輸資料在背景載入（沒有逾時），查詢不在請求裡讀資料、不會逾時重開執行緒');
{ const { spawnSync } = await import('node:child_process'), { fileURLToPath } = await import('node:url'), ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const DATA = mkdtempSync(path.join(tmpdir(), 'tmysql-osm-')), OUT = path.join(DATA, 'osm', 'graph'); mkdirSync(OUT, { recursive: true });
  const b = spawnSync(process.execPath, [path.join(ROOT, 'tools/osm/osm-build.mjs'), '--pbf', path.join(ROOT, 'test/fixtures/osm/tw-mini.osm.pbf'), '--out', OUT, '--no-osmium'], { encoding: 'utf8' });
  ok('測試道路圖建好', b.status === 0, b.status ? b.stderr.slice(0, 200) : '');
  const { readConfig } = await import('../server/config.mjs'), { createBackend } = await import('../server/backend.mjs');
  const cfg = readConfig({ DATA_DIR: DATA, CACHE_DIR: DIR, WORKERS: '1', LOG: '0' }), be = createBackend(cfg), q = { bbox: '121.50,25.03,121.53,25.06' };
  await be.osmLoad(cfg);
  let first; try { first = await be.osmTransitStops(q); } catch (e) { first = e; }
  ok('剛載入道路圖、大眾運輸還在背景載入：馬上回 503 TRANSIT_LOADING（不是在請求裡讀、等到 60 秒逾時）', first.status === 503 && first.code === 'TRANSIT_LOADING', first.code || JSON.stringify(first).slice(0, 80));
  await be.transitRefresh(); const ts = await be.osmTransitStatus(); let r; try { r = await be.osmTransitStops(q); } catch (e) { r = e; }
  ok('背景載入完成後：照 selection.json 載入（台鐵 2 站），查詢正常回應', ts.loaded && ts.scope.from === 'selection.json' && ts.detail.rail.TRA.stops === 2 && Array.isArray(r.stops), JSON.stringify(ts.scope));
  const st = be.stats(); ok('執行緒沒有逾時、沒有重開', st.timeouts === 0 && st.restarts === 0, JSON.stringify({ timeouts: st.timeouts, restarts: st.restarts }));
  // 載入大眾運輸時執行緒當掉（正式站：全台資料記憶體不足）：連續 2 次就停止重試，地圖照常
  for (let k = 0; k < 2; k++) { const w = be._workers[0]; be.transitRefresh(); await w.terminate(); await new Promise(r => setTimeout(r, 50)); }
  let off; try { await be.osmTransitStops(q); } catch (e) { off = e; }
  ok('連續當掉 2 次 → 大眾運輸停止重試，回 503 並說明（記憶體不足、縮小範圍）', off && off.code === 'TRANSIT_NOT_LOADED' && /記憶體/.test(off.message) && be.stats().transit.crashes === 2, off && off.message.slice(0, 60));
  const rt = await be.osmRoute({ from: '24.15,120.65', to: '24.154,120.654', mode: 'car' }).catch(e => e);
  ok('道路規劃（地圖）照常', rt && rt.routes && rt.routes.length > 0, rt && rt.code);
  await be.close(); }
mkdirSync(DIR, { recursive: true });
done();
