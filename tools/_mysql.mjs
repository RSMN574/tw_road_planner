// _mysql.mjs — 工具共用：連到 server_2 的 MySQL（大眾運輸資料改從資料庫讀，v1.24）。密碼不會印出來。
//   連線設定（先找到的用）：
//     1. 環境變數 TRANSIT_DB_HOST、TRANSIT_DB_PORT、TRANSIT_DB_USER、TRANSIT_DB_PASSWORD
//     2. 環境變數 DB_HOST、DB_PORT、DB_USER、DB_PASSWORD（與 server_2 相同的名稱）
//     3. server_2 根目錄（bus-planner 的上一層）的 .env 裡的 DB_*
//   驅動程式：mysql2（server_2 已經安裝；bus-planner 放在 server_2 底下時，Node 會往上一層的 node_modules 找到）。
//   大眾運輸同步只執行 SELECT，帳號用唯讀的就可以；地點查詢表（tools/lookup-sync.mjs，v1.27）需要能建表、寫入的帳號，可另外設 LOOKUP_DB_*。
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { ROOT } from '../server/config.mjs';

const KEYS = ['HOST', 'PORT', 'USER', 'PASSWORD'];
// 只取 DB_ 開頭的設定（不把 server_2 的其他設定讀進來）
export function parseDbEnv(text) {
  const o = {};
  for (const line of String(text).split(/\r?\n/)) { const m = /^\s*(DB_[A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line); if (!m) continue; let v = m[2]; if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1); o[m[1]] = v; }
  return o;
}
export function resolveDbConfig({ env = process.env, parentEnvFile = path.resolve(ROOT, '..', '.env'), prefix = null } = {}) {
  const pick = pre => (env[pre + 'HOST'] && env[pre + 'USER'] ? Object.fromEntries(KEYS.map(k => [k, env[pre + k]])) : null);
  let c = prefix && pick(prefix), source = prefix + '*';
  if (!c) { c = pick('TRANSIT_DB_'); source = 'TRANSIT_DB_*'; }
  if (!c) { c = pick('DB_'); source = 'DB_*'; }
  if (!c && existsSync(parentEnvFile)) { const e = parseDbEnv(readFileSync(parentEnvFile, 'utf8')); c = e.DB_HOST && e.DB_USER ? Object.fromEntries(KEYS.map(k => [k, e['DB_' + k]])) : null; source = parentEnvFile; }
  if (!c) return null;
  return { host: c.HOST, port: Number(c.PORT) || 3306, user: c.USER, password: c.PASSWORD || '', source };
}
async function loadDriver() {
  try { return await import('mysql2/promise'); } catch { /* 專案本身沒有安裝 */ }
  for (const base of [path.resolve(ROOT, '..'), process.cwd()]) { try { return createRequire(path.join(base, 'package.json'))('mysql2/promise'); } catch { /* 下一個 */ } }
  throw new Error('找不到 mysql2：在 server_2 底下執行（server_2 已安裝 mysql2），或在 bus-planner 執行 npm install mysql2 --no-save');
}
// 回傳 { query(sql, params) → 列, close(), desc }
export async function openMysql(opts = {}) {
  const c = resolveDbConfig(opts); if (!c) throw new Error('找不到 MySQL 連線設定：設定 TRANSIT_DB_HOST／TRANSIT_DB_USER／TRANSIT_DB_PASSWORD，或 DB_HOST／DB_USER／DB_PASSWORD，或在 server_2 根目錄的 .env 裡');
  const mysql = await loadDriver();
  const pool = mysql.createPool({ host: c.host, port: c.port, user: c.user, password: c.password, waitForConnections: true, connectionLimit: opts.connections || 2, connectTimeout: opts.connectTimeoutMs || 10000, charset: 'utf8mb4', supportBigNumbers: true, ...(opts.database ? { database: opts.database } : {}) });
  return { query: async (sql, params = [], timeout) => (await pool.query(timeout ? { sql, values: params, timeout } : { sql, values: params }))[0], close: () => pool.end(), desc: `${c.user}@${c.host}:${c.port}（設定來源：${c.source}）` };
}
