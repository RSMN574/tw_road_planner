// roads.mjs — 路名搜尋的排序（記憶體與 MySQL 查詢共用，兩邊結果相同）
import { HIGHWAYS } from '../osm/tags.mjs';

export const ROAD_MAX = 5000;                                                      // 命中太多時只排前面這些
const r6 = x => Math.round(x * 1e6) / 1e6;
// [緯度E7, 經度E7, 道路等級代碼, …]（每條 way 一個代表點）→ 同名道路每 2 km 留一個點
export function roadPoints(a) {
  const out = [];
  for (let i = 0; i < a.length; i += 3) { const la = a[i], lo = a[i + 1]; if (!out.some(([x, y]) => Math.hypot((x - la) / 1e7 * 110.6, (y - lo) / 1e7 * 101.9) < 2)) out.push([la, lo, a[i + 2]]); }
  return out;
}
export function rankRoads(s, rows, near, limit) {
  const lim = Math.min(30, Math.max(1, +limit || 15)), hits = [], d = (la, lo) => (near ? Math.hypot((la / 1e7 - near[0]) * 110.6, (lo / 1e7 - near[1]) * 101.9) : 0);
  for (const { name, pts } of rows) for (const [la, lo, hw] of pts) hits.push({ name, lat: r6(la / 1e7), lon: r6(lo / 1e7), highway: HIGHWAYS[hw], km: +d(la, lo).toFixed(1), exact: name === s });
  hits.sort((x, y) => (y.exact - x.exact) || (x.km - y.km) || (x.name.length - y.name.length));
  return { results: hits.slice(0, lim), note: near ? '依離目前地圖中心的距離排序' : '同名道路全台很多，可加 near=緯度,經度 依距離排序' };
}
