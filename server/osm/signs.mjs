// signs.mjs — 導航用的出口與方向路標（v1.28）：交流道出口編號與名稱、匝道「往○○」、目的地在路的哪一側
// 資料：道路圖資料夾的 signs-extra.json（tools/osm/osm-roads.mjs 從 OSM 的 motorway_junction、destination 標籤抽出）
// 只輸出 OSM 有登錄的內容；沒有登錄就沒有路標，不從路名推測。
import { HIGHWAYS } from './tags.mjs';

const LOOKAHEAD_M = 400, SIDE_MIN_M = 8, SIDE_MAX_M = 150, STEPS = new Set(['straight', 'slight', 'turn', 'sharp']);
const FAST = new Set(['motorway', 'trunk']);
const uniq = a => [...new Set(a)];
export function createSigns({ router: R, extra = null }) {
  const { V, E, W } = R.g, exits = (extra && extra.exits) || {}, ways = (extra && extra.ways) || {}, link = a => /_link$/.test(HIGHWAYS[W.hw[E.way[a >> 1]]]), signOf = a => ways[String(W.id[E.way[a >> 1]])];
  // 回傳每個步驟的 { exit?: { ref, name }, to?: [地名], ref?: [路線編號], dir?: 'left'|'right', merge?: true（匝道匯入主線）, enter?: true（主線進匝道） } 或 null
  function forRoute(r) {
    return r.steps.map(st => {
      if (!STEPS.has(st.type)) return null; const k = (r.segArc || [])[st.index]; if (k == null || k < 1) return null;
      const inn = r.arcs[k - 1], out = r.arcs[k], v = R.tail(out), ex = link(out) && !link(inn) ? exits[String(V.osm[v])] : null, x = {};
      let sg = null; for (let j = k, m = 0; j < r.arcs.length && m < LOOKAHEAD_M; m += E.len[r.arcs[j++] >> 1]) { sg = signOf(r.arcs[j]); if ((sg && sg.to) || !link(r.arcs[j])) break; }   // 路標常標在匝道中段
      if (ex) { x.exit = { ...(ex.ref || (sg && sg.exit) ? { ref: String(ex.ref || sg.exit) } : {}), ...(ex.name ? { name: ex.name } : {}) }; if (!st.dir || st.type === 'straight') { const main = [...R.outArc.subarray(R.outStart[v], R.outStart[v + 1])].find(a => a !== out && a !== (inn ^ 1) && !link(a)); if (main != null) x.dir = R.turnAngle(inn, out) >= R.turnAngle(inn, main) ? 'right' : 'left'; } }
      const to = (sg && sg.to) || (ex && ex.to); if (to && to.length) x.to = uniq(to).slice(0, 3); if (sg && sg.ref) x.ref = uniq(sg.ref).slice(0, 2);
      const li = link(inn), lo = link(out); if (li && !lo && FAST.has(HIGHWAYS[W.hw[E.way[out >> 1]]])) x.merge = true; else if (!li && lo) x.enter = true;
      return Object.keys(x).length ? x : null;
    });
  }
  return { forRoute, counts: { exits: Object.keys(exits).length, ways: Object.keys(ways).length } };
}
// 只是路名換了（過橋、換段）而且照直走：沒有要做的事，併進下一步，不顯示也不念
export function trimSteps(steps) {
  const out = []; let carry = 0;
  for (const s of steps) { if (s.type === 'straight' && !(s.exit || s.to || s.merge || s.enter || (s.lanes && s.lanes.source === 'osm'))) { carry += s.distanceFromPrev || 0; continue; } out.push(carry ? { ...s, distanceFromPrev: (s.distanceFromPrev || 0) + carry } : s); carry = 0; }
  return out;
}
// 目的地在行進方向的左側或右側：coords＝[經度, 緯度] 路線，to＝[緯度, 經度]。太近（就在路上）或太遠（路線到不了門口）不說
export function arrivalSide(coords, to) {
  const e = coords[coords.length - 1], kx = 111320 * Math.cos(to[0] * Math.PI / 180), ky = 110574; if (!e) return null; const dx = (to[1] - e[0]) * kx, dy = (to[0] - e[1]) * ky, d = Math.hypot(dx, dy); if (d < SIDE_MIN_M || d > SIDE_MAX_M) return null;
  let i = coords.length - 2; while (i >= 0 && Math.hypot((e[0] - coords[i][0]) * kx, (e[1] - coords[i][1]) * ky) < 5) i--; if (i < 0) return null;
  const hx = (e[0] - coords[i][0]) * kx, hy = (e[1] - coords[i][1]) * ky, s = (hx * dy - hy * dx) / (Math.hypot(hx, hy) * d); return Math.abs(s) < 0.35 ? null : s > 0 ? 'left' : 'right';
}
