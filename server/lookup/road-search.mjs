// road-search.mjs — 路名搜尋（v1.28）：道路、路口、門牌。資料是 roads.twrix（road-index.mjs；tools/osm/osm-roads.mjs 產生）
//
// 看得懂的寫法（可混用國字與數字、台與臺、全形半形）：
//   中山路／臺灣大道3段          → 道路，每個行政區一筆
//   台中市西屯區福星路、西屯區福星路 → 限定行政區
//   忠孝東路與復興南路口、忠孝東路/復興南路 → 路口
//   臺灣大道三段99號、福星路12巷3之1號 → 門牌；沒有登錄這一號時給最接近的門牌並標示 approx
//   國道1號、台61線、苗12         → 依編號
// 在主執行緒執行：只掃記憶體裡的路名（數毫秒），路口與門牌只讀那條路的一小段，不和路線計算排隊。
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { HIGHWAYS } from '../osm/tags.mjs';
import { fold, openRoadIndex, plain, ROAD_FILE } from './road-index.mjs';

const r6 = x => Math.round(x * 1e6) / 1e6, LANE = /巷|弄/, SRC = '© OpenStreetMap contributors（ODbL）';
const NO_HW = 255, MAX_NAMES = 4000, MAX_STREETS = 60, NEAR_DOOR = 30, TAILS = [/的?(交叉路口|10字路口|交叉口)$/, /的?(交會處?|路口)$/, /口$/, /$/], JOIN = /^(與|和|及|跟|&|\/|、|\+|,|，|x|×|@|-)/;
const km = (near, la, lo) => (near ? Math.hypot((la / 1e7 - near[0]) * 110.6, (lo / 1e7 - near[1]) * 111.3 * Math.cos(near[0] * Math.PI / 180)) : 0);

export function createRoadSearch(X) {
  const { names, folded, start, meta } = X, N = names.length, foldedAt = i => folded.slice(start[i] + 1, start[i + 1]);
  const areas = meta.areas.map(a => { const f = fold(a), m = /^(.{2,3}?[縣市])(.*)$/.exec(f); return { full: a, county: m ? m[1] : f, town: m ? m[2] : '' }; });
  const counties = [...new Set(areas.map(a => a.county))].filter(Boolean), towns = new Set(areas.map(a => a.town).filter(Boolean));
  const lower = s => { let lo = 0, hi = N; while (lo < hi) { const m = (lo + hi) >> 1; if (foldedAt(m) < s) lo = m + 1; else hi = m; } return lo; };
  const exact = s => { const out = []; if (s) for (let i = lower(s); i < N && foldedAt(i) === s; i++) out.push(i); return out; };
  const sections = s => { const out = []; if (s) for (let i = lower(s + '0'); i < N; i++) { const f = foldedAt(i); if (!f.startsWith(s) || f[s.length] > '9') break; if (/^\d+段$/.test(f.slice(s.length))) out.push(i); } return out; };   // 中山路 → 中山路一段…
  const family = s => [...exact(s), ...sections(s)];
  // 名稱裡有這段文字的路名
  function contains(s, ok = null) {
    const out = []; let last = -1; for (let p = folded.indexOf(s, 1); p >= 0 && out.length < MAX_NAMES; p = folded.indexOf(s, p + 1)) {
      let lo = 0, hi = N - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (start[m] < p) lo = m; else hi = m - 1; } if (lo !== last && (!ok || ok(lo))) out.push(lo); last = lo; p = Math.max(p, start[lo + 1] - 1);
    } return out;
  }
  // 開頭的縣市、鄉鎮市區 → 可能的解讀（不拆、拆縣市、拆到區）。「台中路」不會被當成台中市的「路」
  function readings(s) {
    const out = [{ s, county: '', town: '' }], add = (rest, county, town) => { if (rest.length >= 2 && !/^[路街道段巷]/.test(rest)) out.push({ s: rest, county, town }); };
    const town = (rest, county) => { for (const t of towns) if (rest.startsWith(t) && (!county || areas.some(a => a.county === county && a.town === t))) add(rest.slice(t.length), county, t); };
    town(s, ''); for (const c of counties) { const full = s.startsWith(c), short = !full && s.startsWith(c.slice(0, -1)); if (!full && !short) continue; const rest = s.slice(full ? c.length : c.length - 1); add(rest, c, ''); town(rest, c); }
    return out.reverse();                                                      // 拆得最細的先試
  }
  const inArea = (a, r) => (!r.county || areas[a].county === r.county) && (!r.town || areas[a].town === r.town);
  const entries = (ids, r) => ids.flatMap(i => { const out = []; for (let e = X.entOff[i]; e < X.entOff[i + 1]; e++) if (inArea(X.area[e], r)) out.push({ i, e }); return out; });
  const base = (la, lo, near) => ({ lat: r6(la / 1e7), lon: r6(lo / 1e7), ...(near ? { km: +km(near, la, lo).toFixed(1) } : {}) });
  const hwOf = e => HIGHWAYS[X.hw[e]] || null;

  function doors(r, near) {
    const m = /^(.*\D)(\d{1,5})(?:(?:之|-)(\d{1,4}))?號(?:之(\d{1,4}))?/.exec(r.s) || /^(.*[路街道段巷弄])(\d{1,5})(?:(?:之|-)(\d{1,4}))?$/.exec(r.s); if (!m) return null;
    const num = +m[2], sub = +(m[3] || m[4] || 0), L = entries(family(m[1]), r).filter(({ e }) => X.addrN[e]); if (!L.length) return { road: m[1], hits: [] };
    L.sort((a, b) => km(near, X.lat[a.e], X.lon[a.e]) - km(near, X.lat[b.e], X.lon[b.e])); const hits = [], close = [];
    for (const { i, e } of L.slice(0, MAX_STREETS)) {
      const D = X.slice('addr', X.addrOff[e] * 3, X.addrN[e] * 3); let best = null;
      for (let j = 0; j < D.length; j += 3) { const k = D[j] >>> 0, n = k >>> 16, u = k & 65535; const d = Math.abs(n - num) * 4 + ((n ^ num) & 1 ? 3 : 0) + (n === num ? Math.min(2, Math.abs(u - sub)) : 0); if (!best || d < best.d) best = { d, n, u, la: D[j + 1], lo: D[j + 2] }; if (d === 0) break; }
      const row = { kind: 'address', name: `${names[i]}${best.n}${best.u ? `之${best.u}` : ''}號`, road: names[i], area: areas[X.area[e]].full, ...base(best.la, best.lo, near), highway: hwOf(e), exact: best.d === 0 };
      if (best.d === 0) hits.push(row); else if (Math.abs(best.n - num) <= NEAR_DOOR) close.push({ d: best.d, row: { ...row, approx: true, note: `沒有 ${num}${sub ? `之${sub}` : ''} 號的資料，這是最接近的門牌` } });
    }
    return { road: m[1], hits: hits.length ? hits : close.sort((a, b) => a.d - b.d).map(c => c.row) };
  }
  // 回傳 { hits, apart }：apart＝兩條路都有、但沒有相交
  function crossings(r, near) {
    const seen = new Set(), out = []; let apart = null; if (!/[路街道段巷弄線號橋]./.test(r.s)) return { hits: out, apart };
    for (const t of TAILS) {
      const s = r.s.replace(t, ''); for (let p = 2; p < s.length - 1; p++) {
        if (!/[路街道段巷弄線號橋\d]/.test(s[p - 1])) continue; const rest = s.slice(p), sep = JOIN.test(rest), b = sep ? rest.replace(JOIN, '') : rest; if (/^\d*[段巷弄號]|^\d+$/.test(b) || (!sep && /\d/.test(s[p - 1]))) continue;
        const B = new Set(family(b)); if (!B.size) continue;
        const A = family(s.slice(0, p)); if (A.length && sep) apart ||= [names[A[0]], names[[...B][0]]];
        for (const a of A) { const C = X.slice('cross', X.crossOff[a] * 4, (X.crossOff[a + 1] - X.crossOff[a]) * 4);
          for (let j = 0; j < C.length; j += 4) { if (!B.has(C[j]) || !inArea(C[j + 3], r)) continue; const k = C[j + 1] + ',' + C[j + 2]; if (seen.has(k)) continue; seen.add(k); out.push({ kind: 'crossing', name: `${names[a]}與${names[C[j]]}路口`, roads: [names[a], names[C[j]]], area: areas[C[j + 3]].full, ...base(C[j + 1], C[j + 2], near), highway: null, exact: true }); } }
      }
      if (out.length) break;
    }
    // 「三段、四段」在同一個路口交接：60 m 內只留一筆
    const hits = []; for (const h of out.sort((a, b) => (a.km || 0) - (b.km || 0))) if (!hits.some(o => Math.hypot((o.lat - h.lat) * 110574, (o.lon - h.lon) * 101000) < 60)) hits.push(h); return { hits, apart };
  }
  const roadRow = (i, e, near) => ({ kind: 'road', name: names[i], area: areas[X.area[e]].full, ...base(X.lat[e], X.lon[e], near), highway: hwOf(e), lengthM: X.len[e], doors: X.addrN[e] });
  function roads(r, near, raw) {
    const s = r.s, lane = LANE.test(s), ids = contains(s);
    // 還沒打完的國字數字：「二十」也要找得到「二十一街」
    const tail = /[一二三四五六七八九十]+$/.exec(raw); if (tail) { const h = fold(raw.slice(0, tail.index)), have = new Set(ids); if (h.length >= 2) for (const i of contains(h, i => plain(names[i]).includes(raw))) if (!have.has(i)) ids.push(i); }
    const tier = i => { const f = foldedAt(i); return (f === s ? 0 : f.startsWith(s) ? (/^\d+段$/.test(f.slice(s.length)) ? 1 : 2) : 3) + (!lane && LANE.test(f) ? 3 : 0); };
    return ids.flatMap(i => { const t = tier(i); return entries([i], r).map(({ e }) => ({ i, e, t: t + (X.hw[e] === NO_HW && !LANE.test(foldedAt(i)) ? 6 : 0), w: near ? km(near, X.lat[e], X.lon[e]) - Math.min(5, X.len[e] / 1000) : -X.len[e] })); }).sort((a, b) => a.t - b.t || a.w - b.w || a.i - b.i);
  }

  return {
    stats: meta.stats,
    // q：文字；near：[緯度, 經度] 或 null
    search(q, { near = null, limit = 15 } = {}) {
      const lim = Math.min(30, Math.max(1, +limit || 15)), raw = plain(q).replace(/^\d{3,6}(?=.{1,3}[縣市])/, '').replace(/^臺灣(?=.{2}[縣市])/, ''), s = fold(raw), out = [], key = new Set(); let notes = null;
      const put = L => { for (const x of L) { const k = `${x.name}|${x.area}|${x.lat}`; if (out.length < lim && !key.has(k)) { key.add(k); out.push(x); } } };
      if (!s) return { results: [], note: '' }; const R = readings(s);
      for (const r of R) { const d = doors(r, near); if (d) { put(d.hits); if (d.hits.length) { notes = d.hits[0].approx ? d.hits[0].note : ''; break; } } }
      const list = (r, w, ok = () => true) => put(roads(r, near, w).filter(ok).slice(0, lim).map(h => ({ ...roadRow(h.i, h.e, near), exact: foldedAt(h.i) === r.s })));
      let apart = null; if (!out.length) for (const r of R) { const c = crossings(r, near); put(c.hits); apart ||= c.apart; if (out.length) break; }
      if (!out.length && apart) { for (const n of apart) for (const r of R.slice(0, 1)) list({ ...r, s: fold(n) }, plain(n), h => h.t === 0); if (out.length) notes = `找不到${apart[0]}與${apart[1]}相交的路口，以下是這兩條路`; }
      if (!out.length) for (const r of R) { list(r, r.s === s ? raw : r.s); if (out.length >= lim || (out.length && r.town)) break; }
      // 門牌查不到：退回那條巷弄，再退回路
      if (!out.length) for (const cut of [/\D(?=\d{1,5}(?:[之-]\d{1,4})?號)/, /[路街道段](?=\d+[巷弄])/]) { for (const r of R) { const m = cut.exec(r.s); if (!m) continue; const road = r.s.slice(0, m.index + 1); list({ ...r, s: road }, road, h => h.t < 2); if (out.length) break; } if (out.length) { notes = '沒有這個門牌的資料，以下是道路的位置'; break; } }
      return { results: out, note: notes || (near ? '依離參考位置的距離與道路長度排序' : '同名道路很多時，可加上行政區或 near=緯度,經度'), source: SRC };
    },
    // 一條路的摘要與相交的道路（依道路方向排列）；同名時用 area 或離 near 最近的
    detail(name, { area = '', near = null } = {}) {
      const L = entries(exact(fold(name)), { county: '', town: '' }), f = fold(area), pick = L.filter(({ e }) => !f || fold(areas[X.area[e]].full) === f).sort((a, b) => km(near, X.lat[a.e], X.lon[a.e]) - km(near, X.lat[b.e], X.lon[b.e]) || X.len[b.e] - X.len[a.e])[0]; if (!pick) return null;
      const { i, e } = pick, C = X.slice('cross', X.crossOff[i] * 4, (X.crossOff[i + 1] - X.crossOff[i]) * 4), P = []; for (let j = 0; j < C.length; j += 4) if (C[j + 3] === X.area[e]) P.push({ name: names[C[j]], la: C[j + 1], lo: C[j + 2] });
      const c = Math.cos(X.lat[e] / 1e7 * Math.PI / 180), my = P.reduce((a, p) => a + p.la, 0) / (P.length || 1), mx = P.reduce((a, p) => a + p.lo, 0) / (P.length || 1); let xx = 0, yy = 0, xy = 0; for (const p of P) { const x = (p.lo - mx) * c, y = p.la - my; xx += x * x; yy += y * y; xy += x * y; }
      const th = 0.5 * Math.atan2(2 * xy, xx - yy), ux = Math.cos(th) * c, uy = Math.sin(th), pos = p => (p.lo - mx) * ux + (p.la - my) * uy; P.sort((a, b) => pos(a) - pos(b));
      const D = X.addrN[e] ? X.slice('addr', X.addrOff[e] * 3, X.addrN[e] * 3) : null;
      return { ...roadRow(i, e, near), doors: D ? { count: X.addrN[e], from: (D[0] >>> 0) >>> 16, to: (D[D.length - 3] >>> 0) >>> 16 } : null, crossings: P.slice(0, 300).map(p => ({ name: p.name, ...base(p.la, p.lo, near) })), crossingsTotal: P.length, source: SRC };
    }
  };
}

// 伺服器用：檔案放在目前的道路圖資料夾；換了新的圖就重新開啟，沒有檔案或讀不出來時回 null（改用舊的路名搜尋）
export function roadSearchLoader({ dir, log = console.log, checkMs = 60e3, now = Date.now }) {
  let S = null, X = null, sig = '', at = -Infinity, error = null;
  const get = () => {
    if (now() - at < checkMs) return S; at = now(); const d = dir(), f = d && path.join(d, ROAD_FILE), k = f && existsSync(f) ? `${f}:${statSync(f).mtimeMs}:${statSync(f).size}` : ''; if (k === sig) return S;
    sig = k; if (X) X.close(); X = S = error = null; if (!k) return null; const t0 = performance.now();
    try { X = openRoadIndex(f); S = createRoadSearch(X); log(`   路名搜尋：${S.stats.names.toLocaleString()} 個路名、${S.stats.crossings.toLocaleString()} 個路口、${S.stats.doors.toLocaleString()} 筆門牌，${Math.round(performance.now() - t0)} ms`); } catch (e) { error = e.message; log('   路名索引讀取失敗，改用原本的路名搜尋：' + e.message); }
    return S;
  };
  return { get, info: () => { const s = get(); return s ? { available: true, ...s.stats } : { available: false, reason: error || `沒有 ${ROAD_FILE}；用 npm run osm:roads 建立` }; }, close: () => { if (X) X.close(); X = S = null; sig = ''; at = -Infinity; } };
}
