// build-crlf.mjs — Windows 用 git clone（core.autocrlf=true）取得的原始碼換行是 CRLF：打包也要成功，產出與 LF 相同
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ok, done } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), BUILD = path.join(ROOT, 'build.mjs');
const copy = (dir, eol) => {
  const T = mkdtempSync(path.join(tmpdir(), 'build-' + eol + '-'));
  const put = (rel, text) => { mkdirSync(path.dirname(path.join(T, rel)), { recursive: true }); writeFileSync(path.join(T, rel), eol === 'crlf' ? text.replace(/\r?\n/g, '\r\n') : text.replace(/\r\n/g, '\n')); };
  for (const f of readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'))) put('js/' + f, readFileSync(path.join(ROOT, 'js', f), 'utf8'));
  for (const f of ['index.html', 'css/app.css', 'sw.js', 'manifest.webmanifest']) put(f, readFileSync(path.join(ROOT, f), 'utf8'));
  return T;
};
const run = T => { try { return { ok: true, out: execFileSync(process.execPath, [BUILD], { cwd: T, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { ok: false, out: String(e.stderr || e.message) }; } };

const L = copy(ROOT, 'lf'), C = copy(ROOT, 'crlf');
const a = run(L), b = run(C);
ok('LF 原始碼：打包成功', a.ok, a.out.trim());
ok('CRLF 原始碼（Windows git clone）：打包成功', b.ok, b.out.trim());
if (a.ok && b.ok) {
  const x = readFileSync(path.join(L, 'dist/index.html'), 'utf8'), y = readFileSync(path.join(C, 'dist/index.html'), 'utf8');
  ok('CRLF 與 LF 打包出來的網頁完全相同', x === y, `${x.length} vs ${y.length} 字元`);
}
for (const T of [L, C]) rmSync(T, { recursive: true, force: true });
done();
