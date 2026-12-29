// signs.mjs — 導航用的出口與方向路標（v1.28）：交流道出口編號與名稱、匝道「往○○」、目的地在路的哪一側
// 資料：道路圖資料夾的 signs-extra.json（tools/osm/osm-roads.mjs 從 OSM 的 motorway_junction、destination 標籤抽出）
// 只輸出 OSM 有登錄的內容；沒有登錄就沒有路標，不從路名推測。
import { HIGHWAYS } from './tags.mjs';
import { refLabel } from '../lookup/road-index.mjs';

const LOOKAHEAD_M = 400, SIDE_MIN_M = 8, SIDE_MAX_M = 150, STEPS = new Set(['straight', 'slight', 'turn', 'sharp']);
const FAST = new Set(['motorway', 'trunk']);
const RAMP_M = 1500, SAME_M = 1500, SERVICE = /服務區|休息站/, SYSTEM = /系統/;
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
  // 出口匝道的方向路標：沿匝道往前找；分岔後各走各的，就不再找
  function rampSign(v) {
    const car = R.profile ? R.profile('car') : null, next = (x, from) => [...R.outArc.subarray(R.outStart[x], R.outStart[x + 1])].filter(a => a !== (from ^ 1) && link(a) && (!car || car.cost[a] < Infinity));
    let c = next(v, -2), m = 0; const seen = new Set();
    while (c.length === 1 && m < RAMP_M && !seen.has(c[0])) { const a = c[0], s = signOf(a); if (s && s.to) return s; seen.add(a); m += E.len[a >> 1]; c = next(R.tail(a ^ 1), a); }
    return null;
  }
  // 國道與快速公路沿途經過的出口、系統交流道、服務區（v1.29）：[{ index（路線座標序號）, from, m, kind, ref?, name?, to?, road, bound?, take? }]
  // from＝這一段快速道路從哪個座標序號開始：還沒上去之前不顯示。
  // take＝這條路線就從這裡下去。沿主線的行進方向找，所以不會列到對向的出口。
  function highway(r) {
    const cl = a => HIGHWAYS[W.hw[E.way[a >> 1]]], label = a => refLabel(((W.ref && R.g.strings[W.ref[E.way[a >> 1]]]) || '').split(/[;,、]/)[0].trim(), cl(a)), first = new Map(), out = [];
    (r.segArc || []).forEach((k, i) => { if (k >= 0 && !first.has(k)) first.set(k, i); });
    const cum = [0]; for (let i = 1; i < r.coords.length; i++) { const [a, b] = r.coords[i - 1], [c, d] = r.coords[i]; cum.push(cum[i - 1] + Math.hypot((c - a) * 111320 * Math.cos(b * Math.PI / 180), (d - b) * 110574)); }
    let run = -1;
    for (let k = 0; k < r.arcs.length; k++) {
      const was = run; if (!FAST.has(cl(r.arcs[k]))) run = -1; else if (run < 0) run = first.get(k) ?? 0;
      if (!k) continue; const inn = r.arcs[k - 1], o = r.arcs[k], v = R.tail(o), ex = exits[String(V.osm[v])], i = first.get(k); if (!ex || i === undefined || !FAST.has(cl(inn)) || R.tail(inn ^ 1) !== v) continue;
      const take = link(o), nm = ex.name || '', kind = SERVICE.test(nm) ? 'service' : SYSTEM.test(nm) ? 'system' : 'exit', to = kind === 'service' ? null : ex.to || (rampSign(v) || {}).to, m = Math.round(cum[i]), road = label(inn) || '';
      const p = out.findLast(q => q.ref === ex.ref && q.name === (nm || undefined) && m - q.m < SAME_M); if (p) { if (take) p.take = true; continue; }   // 同一個出口分成幾個點
      out.push({ index: i, from: was, m, kind, ref: ex.ref, name: nm || undefined, to: to && to.length ? uniq(to).slice(0, 3) : undefined, road, ...(take ? { take: true } : {}) });
    }
    // 往哪個方向：國道的出口編號就是里程，單數國道由北往南、雙數由西往東遞增；同一段至少要有兩個編號才判斷
    for (let i = 0; i < out.length;) {
      let j = i; while (j < out.length && out[j].road === out[i].road) j++;
      const n = /^國道(\d+)號$/.exec(out[i].road), refs = out.slice(i, j).map(x => parseInt(x.ref, 10)).filter(Number.isFinite), d = refs.length > 1 ? refs[refs.length - 1] - refs[0] : 0;
      if (n && d) { const b = +n[1] % 2 ? (d > 0 ? '南向' : '北向') : (d > 0 ? '東向' : '西向'); for (let q = i; q < j; q++) out[q].bound = b; } i = j;
    }
    return out;
  }
  return { forRoute, highway, counts: { exits: Object.keys(exits).length, ways: Object.keys(ways).length } };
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
