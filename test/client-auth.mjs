// 用戶端權杖（App／網頁）與真實 IP：簽章、過期、竄改、分類統計；第 1 階段只記錄、不阻擋任何請求
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const { createClientAuth } = await import('../server/client-auth.mjs'), { clientIp } = await import('../server/http-util.mjs');
const { createApp } = await import('../server/server.mjs'), { readConfig } = await import('../server/config.mjs');
let fails = 0; const ok = (n, c, x = '') => { console.log((c ? '  ✓ ' : '  ✗ ') + n + (x !== '' ? '｜' + x : '')); if (!c) fails++; };
const DEV = 'a1b2c3d4-0000-4000-8000-1234567890ab', reqOf = (headers = {}, ip = '9.9.9.9') => ({ headers: { host: 'x.test', ...headers }, socket: { remoteAddress: ip } });
const throwsCode = (fn, code) => { try { fn(); return false; } catch (e) { return e.code === code; } };

console.log('① 權杖');
{ let t = 1e12; const logs = [], a = createClientAuth({ mode: 'observe', secret: 's'.repeat(32), appTtlS: 3600, webTtlS: 1800, deviceLimit: 3, now: () => t, log: s => logs.push(s) });
  const app = a.issue({ client: 'app', device: DEV }), web = a.issue({ client: 'web' });
  ok('App 60 分鐘、網頁 30 分鐘', app.expiresInS === 3600 && web.expiresInS === 1800);
  const v = a.verify(app.token); ok('驗證通過：看得出是 App，且標明還沒有裝置驗證', v.status === 'ok' && v.client === 'app' && v.level === 'none');
  ok('權杖裡沒有裝置代號原文', !Buffer.from(app.token.split('.')[1], 'base64url').toString().includes(DEV));
  ok('同一台裝置換新權杖後還是同一個代號', a.verify(a.issue({ client: 'app', device: DEV }).token).device === v.device && a.verify(web.token).device !== v.device);
  const [h, p, s] = app.token.split('.'), forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), exp: 9e12 })).toString('base64url');
  ok('竄改內容、亂填、空字串 → invalid，不會丟例外', [`${h}.${forged}.${s}`, `${h}.${p}.AAAA`, 'abc', '..', 'v1..', 'x'.repeat(5000)].every(x => a.verify(x).status === 'invalid'));
  ok('別的密鑰簽的 → invalid', a.verify(createClientAuth({ mode: 'observe', secret: 'z'.repeat(32) }).issue({ client: 'app', device: DEV }).token).status === 'invalid');
  ok('client 不對、裝置代號格式不對 → 400', throwsCode(() => a.issue({ client: 'bot' }), 'BAD_CLIENT') && throwsCode(() => a.issue({ client: 'app', device: '<x>' }), 'BAD_DEVICE') && throwsCode(() => a.issue({ client: 'app' }), 'BAD_DEVICE'));
  ok('密鑰太短 → 拒絕啟用', throwsCode(() => createClientAuth({ mode: 'observe', secret: 'short' }), 'BAD_SECRET'));

  console.log('② 分類統計');
  a.observe(reqOf({ 'x-client-token': app.token }), 'api'); a.observe(reqOf({ cookie: `a=1; twt_client=${web.token}` }), 'tile'); a.observe(reqOf(), 'api');
  a.observe(reqOf({ origin: 'https://other.test' }), 'api'); a.observe(reqOf({ origin: 'http://x.test' }), 'api'); a.observe(reqOf({ 'x-client-token': 'bad' }), 'tdx');
  const c = a.stats().since; ok('App、網頁、沒帶、其他網站、無效 分開計', c.api.app === 1 && c.tile.web === 1 && c.api.none === 2 && c.api.crossOrigin === 1 && c.tdx.invalid === 1, JSON.stringify(c));
  for (let i = 0; i < 4; i++) a.observe(reqOf({ 'x-client-token': app.token }), 'api');
  ok('同一裝置超過上限只計數，不丟例外', a.stats().since.api.overLimit === 2, a.stats().since.api.overLimit);
  t += 3601e3; ok('過期 → expired', a.verify(app.token).status === 'expired');
  a.observe(reqOf({ 'x-client-token': app.token }), 'api'); ok('每小時印一行摘要，不含權杖與 IP', logs.length === 1 && !logs[0].includes(app.token) && !logs[0].includes('9.9.9.9'), logs[0]);
}

console.log('③ 真實 IP');
{ const H = { 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '6.6.6.6, 5.5.5.5' };
  ok('有設定標頭 → 用 Cloudflare 給的 IP', clientIp(reqOf(H), true, 'cf-connecting-ip') === '1.2.3.4');
  ok('沒有設定 → 照舊用 X-Forwarded-For', clientIp(reqOf(H), true) === '6.6.6.6');
  ok('不在代理後面 → 一律用連線 IP，不信標頭', clientIp(reqOf(H), false, 'cf-connecting-ip') === '9.9.9.9');
  ok('標頭不是 IP 或沒有 → 退回 X-Forwarded-For', clientIp(reqOf({ ...H, 'cf-connecting-ip': 'evil' }), true, 'cf-connecting-ip') === '6.6.6.6' && clientIp(reqOf({ 'x-forwarded-for': '6.6.6.6' }), true, 'cf-connecting-ip') === '6.6.6.6');
  ok('IPv6 也可以', clientIp(reqOf({ 'cf-connecting-ip': '2001:db8::1' }), true, 'cf-connecting-ip') === '2001:db8::1'); }

console.log('④ 伺服器：只記錄、不阻擋');
const tmp = () => mkdtempSync(path.join(tmpdir(), 'ca-'));
async function boot(extra = {}) { const h = createApp(readConfig({ DATA_DIR: tmp(), CACHE_DIR: tmp(), LOG: '0', OSM: '0', WORKERS: '0', ADMIN_TOKEN: 'adm1n', RATE_LIMIT_PER_MIN: '1000', ...extra })), s = http.createServer(h); await new Promise(r => s.listen(0, '127.0.0.1', r)); return { s, h, B: `http://127.0.0.1:${s.address().port}` }; }
const post = (B, body, headers = {}) => fetch(B + '/api/v1/client/token', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const adm = B => fetch(B + '/api/v1/admin/clients', { headers: { Authorization: 'Bearer adm1n' } }).then(r => r.json());
{ const { s, B } = await boot({ TRUST_PROXY: '1' });
  const a = await (await post(B, { client: 'app', device: DEV })).json(); ok('App 換權杖：放在回應裡', a.ok && a.data.token.startsWith('v1.') && a.data.expiresInS === 3600);
  const w = await post(B, { client: 'web' }, { 'x-forwarded-proto': 'https' }), wj = await w.json(), ck = w.headers.get('set-cookie') || '';
  ok('網頁換權杖：只放 HttpOnly Cookie，回應裡沒有', wj.ok && !wj.data.token && /HttpOnly/.test(ck) && /SameSite=Strict/.test(ck) && /Secure/.test(ck), ck.replace(/=v1[^;]+/, '=…'));
  ok('GET 不能換權杖 → 405', (await fetch(B + '/api/v1/client/token')).status === 405);
  const get = (headers = {}) => fetch(B + '/api/v1/osm/info', { headers });
  const rs = await Promise.all([get(), get({ 'x-client-token': a.data.token }), get({ cookie: ck.split(';')[0] }), get({ 'x-client-token': 'bad' })]);
  ok('沒帶、有效、無效的權杖都照常回應', rs.every(r => r.status === 200), rs.map(r => r.status).join('、'));
  await fetch(B + '/api/v1/health');
  const st = await adm(B); ok('管理端點看得到統計；health 與換權杖不計入', JSON.stringify(st.data.since.api) === JSON.stringify({ app: 1, web: 1, none: 1, crossOrigin: 0, expired: 0, invalid: 1, overLimit: 0 }), JSON.stringify(st.data && st.data.since));
  ok('沒有管理 token → 401', (await fetch(B + '/api/v1/admin/clients')).status === 401);
  ok('公開的 health 不透露這些統計', !(await (await fetch(B + '/api/v1/health')).text()).includes('crossOrigin'));
  const many = await Promise.all(Array.from({ length: 25 }, () => post(B, { client: 'web' }))); ok('換權杖太頻繁 → 429', many.some(r => r.status === 429)); s.close(); }
{ const { s, B } = await boot({ CLIENT_AUTH: 'off' }); ok('CLIENT_AUTH=off：不發權杖（404），其他照常', (await post(B, { client: 'web' })).status === 404 && (await fetch(B + '/api/v1/osm/info')).status === 200); s.close(); }
{ const warn = console.warn, w = []; console.warn = x => w.push(String(x)); const { s, B } = await boot({ CLIENT_AUTH: 'enforce' }); console.warn = warn;
  ok('CLIENT_AUTH=enforce 還沒支援：提醒並照常只記錄', w.some(x => /enforce/.test(x)) && (await fetch(B + '/api/v1/osm/info')).status === 200 && (await adm(B)).data.mode === 'observe'); s.close(); }
{ const { s, B } = await boot({ RATE_LIMIT_PER_MIN: '2', TRUST_PROXY: '1', CLIENT_IP_HEADER: 'cf-connecting-ip' }), g = (ip, xff) => fetch(B + '/api/v1/osm/info', { headers: { 'cf-connecting-ip': ip, 'x-forwarded-for': xff } }).then(r => r.status);
  const x = [await g('1.1.1.1', 'a'), await g('1.1.1.1', 'b'), await g('1.1.1.1', 'c'), await g('2.2.2.2', 'a')]; ok('改 X-Forwarded-For 躲不掉限流；不同使用者互不影響', x.join() === '200,200,429,200', x.join('、')); s.close(); }
console.log(fails ? `\n✗ ${fails} 項失敗` : '\n全部通過'); process.exit(fails ? 1 : 0);
