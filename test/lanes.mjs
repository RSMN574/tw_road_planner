// 車道級導航（v1.27）：標線解析、各種轉彎選哪個車道、機車與公車專用道、只有車道數時的推估；網頁顯示與玻璃底色的文字對比
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLanes, parseTurnLanes } from '../server/osm/lanes.mjs';
import { ST } from '../server/osm/access.mjs';
import { LANE_GLYPHS, laneHtml, laneLabel, laneNote, lanesVisible } from '../js/lanes.js';

let n = 0; const t = (name, f) => { f(); n++; console.log('  ok', name); };
// 假的道路圖：way 0 雙向、way 1 單行；邊 i 屬於 way i（正向 2i、反向 2i+1）
const make = (extra, lanes = [4, 3]) => createLanes({ router: { g: { E: { way: [0, 1] }, W: { id: [100, 200], lanes } }, status: a => (a === 3 ? ST.ONEWAY : ST.ALLOWED ?? 0), profile: () => ({ pi: 0 }) }, extra: extra && { ways: extra } });
const step = (type, dir, x = {}) => ({ type, dir, ...x }), oks = r => r && r.lanes.map(l => +l.ok).join('');

t('標線解析：多方向、空車道、不認得的值', () => assert.deepEqual(parseTurnLanes('left|through;right||foo;none'), [['left'], ['through', 'right'], [], []]));
t('有標線：選到能走的車道，並記下要走的方向', () => {
  const L = make({ 200: { tl: 'left|through|through;right' } }), r = L.forStep(step('turn', 'right'), [2], 'car', 0);
  assert.equal(r.source, 'osm'); assert.equal(oks(r), '001'); assert.equal(r.lanes[2].use, 'right'); assert.equal(r.text, '走最右側車道');
  assert.equal(oks(L.forStep(step('turn', 'left'), [2], 'car', 0)), '100'); assert.equal(oks(L.forStep(step('straight', ''), [2], 'car', 0)), '011');
  assert.equal(L.forStep(step('straight', ''), [2], 'car', 0).text, '走右側 2 個車道'); assert.equal(oks(L.forStep(step('uturn', ''), [2], 'car', 0)), '100', '沒有迴轉標線時用左轉車道');
});
t('標線和路線對不上：不顯示，也不退回推估', () => assert.equal(make({ 200: { tl: 'through|through' } }).forStep(step('turn', 'right'), [2], 'car', 0), null));
t('雙向道路：正向與反向各用自己的標線', () => { const L = make({ 100: { tf: 'left|right', tb: 'through|through|right' } }); assert.equal(oks(L.forStep(step('turn', 'right'), [0], 'car', 0)), '01'); assert.equal(oks(L.forStep(step('turn', 'right'), [1], 'car', 0)), '001'); });
t('只有車道數：標明是推估，不附標線方向', () => {
  const L = make(null), r = L.forStep(step('turn', 'right'), [2], 'car', 0), l = L.forStep(step('turn', 'left'), [2], 'car', 0);
  assert.equal(r.source, 'count'); assert.equal(oks(r), '001'); assert.equal(oks(l), '100'); assert.ok(r.lanes.every(x => !x.dirs.length)); assert.match(r.text, /^建議靠右/);
  assert.equal(L.forStep(step('straight', ''), [2], 'car', 0), null); assert.equal(oks(L.forStep(step('turn', 'right'), [0], 'car', 0)), '01', '雙向 4 車道＝單向 2');
});
t('車道數不夠或雙向奇數：不猜', () => { assert.equal(make(null, [3, 1]).forStep(step('turn', 'right'), [0], 'car', 0), null); assert.equal(make(null, [3, 1]).forStep(step('turn', 'right'), [2], 'car', 0), null); });
t('機車：兩段式左轉、只有車道數的左轉都不建議；禁行機車的車道不選', () => {
  const L = make({ 200: { tl: 'left|left|through', ml: 'no|yes|yes' } });
  assert.equal(L.forStep(step('turn', 'left', { twoStage: 'yes' }), [2], 'moto', 0), null); assert.equal(oks(L.forStep(step('turn', 'left'), [2], 'moto', 0)), '010'); assert.equal(oks(L.forStep(step('turn', 'left'), [2], 'car', 0)), '110');
  assert.equal(make(null).forStep(step('turn', 'left'), [2], 'moto', 0), null);
});
t('公車專用道不選', () => { assert.equal(oks(make({ 200: { bl: '||designated' } }).forStep(step('turn', 'right'), [2], 'car', 0)), '010'); });
t('顯示：距離與速度、推估註記、讀屏文字、每個方向都有圖案', () => {
  const s = { lanes: { source: 'osm', text: 'x', lanes: [{ dirs: ['left'], ok: false }, { dirs: ['through', 'right'], ok: true, use: 'right' }] } };
  assert.ok(lanesVisible(s, 499, 10)); assert.ok(!lanesVisible(s, 700, 10)); assert.ok(lanesVisible(s, 700, 25)); assert.ok(!lanesVisible({}, 10, 0));
  assert.equal(laneNote(s.lanes), 'x'); assert.match(laneNote({ ...s.lanes, source: 'count' }), /推估/); assert.match(laneLabel(s.lanes), /可走左邊數來第 2 車道/); assert.match(laneLabel({ ...s.lanes, source: 'count' }), /建議/);
  const h = laneHtml(s.lanes); assert.equal((h.match(/class="ln/g) || []).length, 3); assert.ok(h.includes(LANE_GLYPHS.right)); for (const p of Object.values(LANE_GLYPHS)) assert.match(p, /^[MLQCZ\d. ]+$/);
});
t('玻璃底色：底下是全白或全黑的地圖時，文字對比都有 4.5:1', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8'), blocks = [...css.matchAll(/--lg-bar:[^}]*/g)].map(m => m[0]).filter(b => /--lg-bar: rgba/.test(b)); assert.equal(blocks.length, 2, '淺色、深色各一組');
  const col = s => { s = s.trim(); if (s[0] === '#') { const h = s.length === 4 ? [...s.slice(1)].map(c => c + c).join('') : s.slice(1); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(1); } return s.match(/[\d.]+/g).map(Number); };
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const get = (b, k) => { const m = new RegExp(`--lg-${k}:\\s*([^;]+)`).exec(b); return m && m[1]; };
  for (const b of blocks) for (const [fg, bg] of [['bar-ink', 'bar'], ['bar-ink', 'bar-alert'], ['ink', 'card'], ['ink-2', 'card'], ['bar-ink', 'end']]) for (const m of [0, 255]) {
    const f = col(get(b, fg) || get(blocks[0], fg)), g = col(get(b, bg)), mix = g.slice(0, 3).map(v => v * g[3] + m * (1 - g[3])), [x, y] = [lum(f.slice(0, 3)), lum(mix)].sort((p, q) => q - p), c = (x + 0.05) / (y + 0.05);
    assert.ok(c >= 4.5, `${fg}／${bg} 在${m ? '白' : '黑'}底只有 ${c.toFixed(2)}`);
  }
});
t('面板玻璃：最不利的地圖與卡片底色上，文字與狀態色都有 4.5:1', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8'), at = css.indexOf('全部頁面的液態玻璃'), part = css.slice(at); assert.ok(at > 0);
  const parse = s => { s = s.trim(); if (s[0] === '#') { const h = s.length === 4 ? [...s.slice(1)].map(c => c + c).join('') : s.slice(1); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(1); } const n = s.match(/[\d.]+/g).map(Number); return n.length === 3 ? [...n, 1] : n; };
  const over = (f, b) => f.slice(0, 3).map((v, i) => v * f[3] + b[i] * (1 - f[3])), lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const all = (src, k) => [...src.matchAll(new RegExp(`--${k}: ([^;]+);`, 'g'))].map(m => m[1]).filter(v => /^(#|rgba)/.test(v)), sheets = all(part, 'lg-sheet'), inks = ['lg-ink', 'lg-ink-2'].map(k => all(css, k));
  assert.equal(sheets.length, 2, '淺色、深色各一個面板底色');
  for (const dark of [0, 1]) for (const map of [0, 255]) {
    const sheet = over(parse(sheets[dark]), [map, map, map]), bgs = { 面板: sheet }; for (const k of ['c-surface-2', 'c-surface-solid', 'c-primary-tint']) bgs[k] = over(parse(all(part, k)[dark]), sheet);
    const fgs = { ink: inks[0][dark], ink2: inks[1][dark] }; for (const k of ['c-text-3', 'c-primary', 'c-good', 'c-slow', 'c-jam']) fgs[k] = all(part, k)[dark];
    for (const [f, fv] of Object.entries(fgs)) for (const [b, bv] of Object.entries(bgs)) { const [x, y] = [lum(parse(fv).slice(0, 3)), lum(bv)].sort((p, q) => q - p), c = (x + 0.05) / (y + 0.05); assert.ok(c >= 4.5, `${dark ? '深' : '淺'}色 ${f}／${b} 在${map ? '白' : '黑'}底只有 ${c.toFixed(2)}`); }
  }
});
console.log(`車道級導航：${n} 項通過`);
