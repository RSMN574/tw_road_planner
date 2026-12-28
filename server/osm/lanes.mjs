// lanes.mjs — 車道級導航（v1.27）：每個轉彎前，接近路段有哪些車道、該走哪幾個
//
// 兩種來源，回傳時分開標示，畫面不能混用：
//   'osm'   ：OSM 有標線方向（turn:lanes）→ 每個車道實際的箭頭，標出能走的車道
//   'count' ：OSM 只有車道數（lanes）→ 只能推估「靠哪一側」；標線方向不知道，要提示依現場標線
//   都沒有  ：不輸出（不猜）
// 台灣 OSM 有 turn:lanes 的路很少（2026-11 約 430 條 way），大多數路口只會有 'count' 或沒有。
// 資料：道路圖的 lanes＋道路圖資料夾的 lanes-extra.json（tools/osm/osm-lanes.mjs）。車道由左到右排列（與 OSM 相同、台灣靠右行駛）。
import { ST } from './access.mjs';

const LOOKBACK_M = 80, MOTOR = new Set(['car', 'heavy', 'moto']);
const KNOWN = new Set(['through', 'left', 'right', 'slight_left', 'slight_right', 'sharp_left', 'sharp_right', 'reverse', 'merge_to_left', 'merge_to_right']);
export const parseTurnLanes = s => String(s).split('|').map(l => l.split(';').map(x => x.trim()).filter(x => KNOWN.has(x)));
const parseAccess = s => (s ? String(s).split('|').map(x => x.trim()) : null);
// 這個轉彎可以用的箭頭，依相符程度分組；前一組有車道符合就不看後面
function wanted(st) {
  const d = st.dir; if (st.type === 'straight') return [['through']]; if (!d && st.type !== 'uturn') return null;
  switch (st.type) {
    case 'turn': return [[d], ['sharp_' + d, 'slight_' + d]];
    case 'sharp': return [['sharp_' + d], [d]];
    case 'slight': return [['slight_' + d], [d], ['through']];
    case 'uturn': return [['reverse'], ['left']];
    default: return null;
  }
}
function phrase(lanes) {
  const n = lanes.length, ix = lanes.flatMap((l, i) => (l.ok ? [i] : [])), k = ix.length; if (!k || k === n) return null;
  const run = ix[k - 1] - ix[0] === k - 1;
  if (run && ix[0] === 0) return k === 1 ? '走最左側車道' : `走左側 ${k} 個車道`;
  if (run && ix[k - 1] === n - 1) return k === 1 ? '走最右側車道' : `走右側 ${k} 個車道`;
  return `走左邊數來第 ${ix.map(i => i + 1).join('、')} 車道`;
}
// router：OsmRouter；extra：{ ways: { wayId: { tl, tf, tb, lf, lb, ml, mf, mb, bl, bf, bb } } }
export function createLanes({ router: R, extra = null }) {
  const { E, W } = R.g, X = (extra && extra.ways) || {};
  // 一條有向邊的車道：{ turns: [[…]] 或 null, n, moto, bus }
  function ofArc(a, pi) {
    const w = E.way[a >> 1], x = X[String(W.id[w])] || {}, back = a & 1, oneway = (R.status(a ^ 1, pi) & 7) === ST.ONEWAY;
    if (oneway && back) return null;                                              // oneway=-1：車道標籤的方向有歧義，不用
    const pick = (all, f, b) => (back ? x[b] : x[f]) || (oneway ? x[all] : null), tag = pick('tl', 'tf', 'tb'), turns = tag ? parseTurnLanes(tag) : null;
    const total = W.lanes ? W.lanes[w] : 0, own = +(back ? x.lb : x.lf) || 0, n = turns ? turns.length : own || (oneway ? total : total % 2 ? 0 : total / 2);
    return { turns, n, moto: parseAccess(pick('ml', 'mf', 'mb')), bus: parseAccess(pick('bl', 'bf', 'bb')) };
  }
  function forStep(st, arcs, mode, pi) {
    const want = wanted(st); if (!want || (mode === 'moto' && st.twoStage === 'yes')) return null;   // 兩段式左轉不走左轉車道
    const near = arcs.map(a => ofArc(a, pi)).filter(Boolean), L = near.find(l => l.turns && l.turns.some(t => t.length)) || near.find(l => l.n >= 2); if (!L || L.n < 2 || L.n > 12) return null;
    const may = i => !(mode === 'moto' && L.moto && L.moto.length === L.n && L.moto[i] === 'no') && !(L.bus && L.bus.length === L.n && L.bus[i] === 'designated');
    if (L.turns) {
      for (const set of want) {
        const lanes = L.turns.map((dirs, i) => { const use = may(i) ? set.find(d => dirs.includes(d)) || (!dirs.length && st.type === 'straight' ? 'through' : null) : null; return { dirs, ok: !!use, ...(use ? { use } : {}) }; });
        if (lanes.some(l => l.ok)) return { source: 'osm', lanes, text: phrase(lanes) };
      }
      return null;                                                               // 標線和路線對不上（資料可能過時）：不顯示
    }
    if (st.type === 'straight' || (mode === 'moto' && st.dir !== 'right')) return null;   // 機車左轉：內側車道常禁行機車，只有車道數時不建議靠左
    const left = st.dir === 'left' || st.type === 'uturn', order = [...Array(L.n).keys()]; if (!left) order.reverse();
    const best = order.find(may); if (best == null) return null;
    return { source: 'count', lanes: order.sort((a, b) => a - b).map(i => ({ dirs: [], ok: i === best })), text: `建議靠${left ? '左' : '右'}側車道` };
  }
  // r：describe／mergeLegs 的結果 → 每個步驟的車道（陣列，沒有就是 null）
  function forRoute(r, mode) {
    if (!MOTOR.has(mode)) return r.steps.map(() => null);
    const pi = R.profile(mode).pi, C = r.coords, S = r.segArc || []; let prev = 0;
    return r.steps.map(st => {
      const from = prev; prev = st.index; if (!wanted(st) || st.type === 'start') return null;
      const arcs = []; let m = 0;
      for (let j = st.index - 1; j >= from && m < LOOKBACK_M; j--) {
        const k = S[j]; if (k == null || k < 0) continue; const a = r.arcs[k]; if (arcs[arcs.length - 1] !== a) arcs.push(a);
        m += Math.hypot((C[j + 1][1] - C[j][1]) * 110574, (C[j + 1][0] - C[j][0]) * 111320 * Math.cos(C[j][1] * Math.PI / 180));
      }
      return forStep(st, arcs, mode, pi);
    });
  }
  return { ofArc, forStep, forRoute, tagged: Object.keys(X).length };
}
