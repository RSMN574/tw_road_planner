// highway.js — 國道與快速公路導航：前方的出口、系統交流道、服務區（v1.29）
// 清單由伺服器隨路線回傳（route.highway），這裡只依目前位置算距離，不再向伺服器查詢。
// 資料只有 OSM 登錄的；沒有登錄的出口不會出現。
const PASSED_M = 30;
// list：路線的 highway；distAt(座標序號) → 沿路線的公尺數；pos：目前位置（同一種公尺數）
// 回傳這一段快速道路上還沒經過的項目：[{ ...項目, left（公尺） }]；到了要下去的出口為止。不在快速道路上＝空陣列
export function highwayAhead(list, distAt, pos) {
  const out = []; let run = null;
  for (const x of list || []) {
    const left = distAt(x.index) - pos; if (left < -PASSED_M || distAt(x.from) > pos) continue;
    if (run === null) run = x.from; else if (x.from !== run) break;
    if (left < 0 && x.take) break; if (left < 0) continue; out.push({ ...x, left }); if (x.take) break;
  }
  return out;
}
// 只放得下幾筆時：保留最近的，並讓下一個服務區一定看得到
export function highwayPick(ahead, max) {
  if (max <= 0) return []; const top = ahead.slice(0, max); if (max < 2 || top.some(x => x.kind === 'service')) return top;
  const s = ahead.find(x => x.kind === 'service'); return s ? [...top.slice(0, max - 1), s] : top;
}
export const highwayTitle = ahead => (ahead.length ? [ahead[0].road, ahead[0].bound].filter(Boolean).join(' ') || '快速道路' : '');
export const highwayBadge = x => (x.kind === 'service' ? '服務區' : x.ref || '出口');
