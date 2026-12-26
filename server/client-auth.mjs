// client-auth.mjs — 用戶端短期權杖（手機 App／網頁共用一套）與來源統計
// 第 1 階段：只記錄、不阻擋。現在換權杖還不需要證明身分（level: 'none'），所以權杖只能用來統計與分裝置計量，不能當成「確定是我們的 App」；
// 之後接 Turnstile（網頁）與 App Check（App）時，由 issue() 的 level 標明通過了哪一種驗證，再決定要不要阻擋。
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { ApiError, rateLimiter } from './http-util.mjs';

export const TOKEN_HEADER = 'x-client-token', COOKIE = 'twt_client';
const KINDS = ['api', 'tile', 'tdx'], TILE_FACTOR = 20, LOG_EVERY_MS = 3600e3, MAX_TOKEN = 1024;
const zero = () => Object.fromEntries(KINDS.map(k => [k, { app: 0, web: 0, none: 0, crossOrigin: 0, expired: 0, invalid: 0, overLimit: 0 }]));

export function createClientAuth({ mode = 'observe', secret = '', appTtlS = 3600, webTtlS = 1800, deviceLimit = 0, now = Date.now, log = console.log } = {}) {
  if (secret && secret.length < 32) throw new ApiError(500, 'BAD_SECRET', 'CLIENT_TOKEN_SECRET 至少要 32 個字');
  const key = secret || randomBytes(32);                                                   // 沒設定：每次啟動換一把（重啟後用戶端要重新換權杖）
  const sign = s => createHmac('sha256', key).update(s).digest();
  const over = Object.fromEntries(KINDS.map(k => [k, rateLimiter(k === 'tile' ? deviceLimit * TILE_FACTOR : deviceLimit)]));
  let total = zero(), hour = zero(), hourT = now(); const startedAt = now();

  // 裝置代號只存雜湊：權杖與統計都看不到原文
  function issue({ client, device } = {}) {
    if (client !== 'app' && client !== 'web') throw new ApiError(400, 'BAD_CLIENT', 'client 要是 app 或 web');
    if (client === 'app' && !/^[A-Za-z0-9-]{16,64}$/.test(String(device ?? ''))) throw new ApiError(400, 'BAD_DEVICE', 'device 要是 16～64 個英數字或連字號');
    const ttl = client === 'app' ? appTtlS : webTtlS, exp = now() + ttl * 1000, d = createHash('sha256').update(client === 'app' ? String(device) : randomUUID()).digest('base64url').slice(0, 22);
    const body = 'v1.' + Buffer.from(JSON.stringify({ c: client, d, l: 'none', exp })).toString('base64url');
    return { token: body + '.' + sign(body).toString('base64url'), client, expiresInS: ttl, expiresAt: new Date(exp).toISOString() };
  }
  function verify(token) {
    const bad = { status: 'invalid' }, p = typeof token === 'string' && token.length <= MAX_TOKEN ? token.split('.') : [];
    if (p.length !== 3 || p[0] !== 'v1') return bad;
    const got = Buffer.from(p[2], 'base64url'), want = sign(p[0] + '.' + p[1]);
    if (got.length !== want.length || !timingSafeEqual(got, want)) return bad;
    const c = JSON.parse(Buffer.from(p[1], 'base64url').toString());                       // 簽章對了才解析：內容一定是自己產生的
    return { status: now() >= c.exp ? 'expired' : 'ok', client: c.c, device: c.d, level: c.l };
  }
  const tokenOf = req => { const h = req.headers[TOKEN_HEADER]; if (h) return String(h); const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.cookie || ''); return m ? m[1] : null; };
  const crossOrigin = req => { const o = req.headers.origin; if (!o) return false; try { return new URL(o).host !== req.headers.host; } catch { return true; } };

  // 記一筆請求；永遠不丟例外、不影響回應
  function observe(req, kind) {
    const t = tokenOf(req), v = t ? verify(t) : null, add = f => { total[kind][f]++; hour[kind][f]++; };
    if (!v) add(crossOrigin(req) ? 'crossOrigin' : 'none'); else if (v.status !== 'ok') add(v.status);
    else { add(v.client); try { over[kind](v.device); } catch { add('overLimit'); } }
    if (now() - hourT >= LOG_EVERY_MS) { log(`[client-auth] 過去一小時（只記錄）：${KINDS.map(k => `${k} ${Object.entries(hour[k]).filter(([, n]) => n).map(([f, n]) => `${f}=${n}`).join(' ') || '0'}`).join('｜')}`); hour = zero(); hourT = now(); }
    return v;
  }
  const cookie = (token, secure) => `${COOKIE}=${token}; Path=/; Max-Age=${webTtlS}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
  return { mode, issue, verify, observe, cookie, stats: () => ({ mode, startedAt: new Date(startedAt).toISOString(), persistentSecret: !!secret, deviceLimitPerMin: deviceLimit, since: total }) };
}

// 依設定建立；CLIENT_AUTH=off → null。設定有錯只提醒，不讓整個伺服器起不來（可能和其他服務在同一個程序裡）
export function clientAuthFrom(cfg, now = Date.now) {
  const c = cfg.clientAuth; if (!c || c.mode === 'off') return null;
  if (c.mode !== 'observe') console.warn(`⚠ CLIENT_AUTH=${c.mode} 還沒支援，照 observe（只記錄、不阻擋）執行`);
  const o = { mode: 'observe', secret: c.secret, deviceLimit: cfg.rateLimit, now };
  try { return createClientAuth(o); } catch (e) { console.warn(`⚠ ${e.message}：改用這次啟動的臨時密鑰`); return createClientAuth({ ...o, secret: '' }); }
}
