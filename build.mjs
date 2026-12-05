// build.mjs — 零依賴打包：把 js/*.js 依 import 順序合併成單一 dist/index.html（CSS、JS 全內嵌，可直接雙擊開啟）
// 用法：node build.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
// Windows 的 git clone（core.autocrlf=true）會把換行改成 CRLF：讀進來先統一成 LF，下面依行處理 import／export、註解的規則才對得上
const read = f => readFileSync(f, 'utf8').replace(/\r\n?/g, '\n');
const mods = Object.fromEntries(readdirSync('js').filter(f => f.endsWith('.js')).map(f => [f.slice(0, -3), read(`js/${f}`)]));
const deps = m => [...mods[m].matchAll(/^import .*? from '\.\/([\w-]+)\.js';$/gm)].map(x => x[1]);
const order = [], seen = new Set();
const visit = m => { if (seen.has(m)) return; seen.add(m); deps(m).forEach(visit); order.push(m); };   // 無循環，所以簡單的 DFS 後序就是合法順序
Object.keys(mods).filter(m => m !== 'main').forEach(visit); visit('main');
const strip = (m, t) => t.replace(/^import .*?;\n/gm, '')
  .replace(/^export function init\(\)/m, `function init_${m.replace(/-/g, '_')}()`)      // 各模組的 init 改成不重名
  .replace(/^export (async function\*?|function\*?|const|let|class) ?/gm, (m, k) => k + (k.endsWith('*') ? ' ' : ' '));
// v1.21 載入速度：去掉整行註解（原始碼的說明大多是整行註解，約佔 12%）；多行樣板字串（`…`）裡的行不動
const noComments = t => {
  let inT = false;
  return t.split('\n').filter(l => {
    const keep = inT || !/^\s*\/\//.test(l);
    if (keep) for (let i = 0; i < l.length; i++) { if (l[i] === '\\') { i++; continue; } if (l[i] === '`') inT = !inT; }
    return keep;
  }).join('\n');
};
const js = order.map(m => `// ---- ${m}.js ----\n${noComments(strip(m, mods[m]))}`).join('\n');
if (/^(import|export) /m.test(js)) { console.error('✗ 打包失敗：仍有未處理的 import/export'); process.exit(1); }   // 不要悄悄產出壞檔
import vm from 'node:vm';
try { new vm.Script(js); } catch (e) { console.error('✗ 打包失敗：合併後的程式無法解析（常見原因：兩個模組有同名的頂層變數）\n  ' + e.message); process.exit(1); }
const css = read('css/app.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n');   // CSS 註解與空行
let html = read('index.html')
  .replace('<link rel="stylesheet" href="css/app.css">', () => `<style>\n${css}</style>`)
  .replace('<script type="module" src="js/main.js"></script>', () => `<script>\n${js}\n</script>`);
mkdirSync('dist', { recursive: true }); writeFileSync('dist/index.html', html);
// PWA 靜態檔一併複製到 dist（Service Worker 與 manifest 不能內嵌進 HTML）
import { cpSync, existsSync } from 'node:fs';
for (const f of ['sw.js', 'manifest.webmanifest']) if (existsSync(f)) cpSync(f, `dist/${f}`);
if (existsSync('icons')) cpSync('icons', 'dist/icons', { recursive: true });
if (existsSync('sdk')) cpSync('sdk', 'dist/sdk', { recursive: true });   // v1.22 地圖 SDK（給台灣通 App 與其他網頁使用；不打包進 index.html）
console.log(`dist/index.html 已產生：${order.length} 個模組，${(html.length / 1024).toFixed(0)} KB`);
