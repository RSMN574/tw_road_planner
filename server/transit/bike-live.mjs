// bike-live.mjs — YouBike 即時車輛數（TDX Bike/Availability/City/{City}）：只抓方案裡用到的縣市，經 RealtimeDataCache 快取
// 「現在出發」的方案才看即時資料：半小時內要借的站沒車、要還的站沒位 → 把沒車／沒位的站排除，重新規劃一次；其他只標示現在的數量
// 抓不到即時資料時方案照樣給，標示「沒有即時車輛數」，不假裝有車
export const BIKE_LIVE = { ttlMs: 90e3, soonMs: 30 * 60e3, timeoutMs: 6000 };
const legsOf = d => d.itineraries.flatMap(it => it.legs.filter(l => l.type === 'BIKE_RIDE'));

export function createBikeLive({ fetchJson, cache }) {
  const city = async c => {
    const r = await cache.get('bike:' + c, { ttlMs: BIKE_LIVE.ttlMs, errTtlMs: 30e3, timeoutMs: BIKE_LIVE.timeoutMs }, async () => {
      const x = await fetchJson(`/Bike/Availability/City/${encodeURIComponent(c)}?%24format=JSON`); if (x.status !== 200 || !Array.isArray(x.data)) throw new Error(`TDX HTTP ${x.status}`);
      const m = new Map(); for (const s of x.data) if (s && s.StationUID) { const on = Number(s.ServiceStatus) === 1; m.set(String(s.StationUID), { rent: on ? Number(s.AvailableRentBikes) || 0 : 0, ret: on ? Number(s.AvailableReturnBikes) || 0 : 0, on }); } return m;
    });
    return r.value && !(r.stale && Date.now() - r.fetchedAt > 10 * 60e3) ? { m: r.value, at: r.fetchedAt } : null;   // 超過 10 分鐘的舊資料不拿來用
  };
  // replan(params) → 重新規劃的結果；plan 是（可能是快取的）原始結果，不改它的內容
  return async function apply(plan, nowMs, replan) {
    const live = new Map(), need = async d => { const L = legsOf(d), cs = new Set([...L.map(l => l.from), ...L.map(l => l.to), ...(d.bikeOnly ? [d.bikeOnly.from, d.bikeOnly.to] : [])].map(s => s.city).filter(c => c && !live.has(c)));
      await Promise.all([...cs].map(async c => { let v = null; try { v = await city(c); } catch { /* 額度用完或上游錯誤：當作沒有即時資料 */ } live.set(c, v); })); };
    const at = s => { const c = live.get(s.city); return c ? c.m.get(s.uid) || null : null; };
    const soon = iso => Date.parse(iso) - nowMs < BIKE_LIVE.soonMs;
    const short = d => legsOf(d).some(l => (soon(l.departAt) && at(l.from)?.rent === 0) || (soon(l.arriveAt) && at(l.to)?.ret === 0)) || (d.bikeOnly && (at(d.bikeOnly.from)?.rent === 0 || at(d.bikeOnly.to)?.ret === 0));
    await need(plan); let out = plan;
    if (short(plan)) {
      const noRent = [], noReturn = []; for (const c of live.values()) if (c) for (const [u, s] of c.m) { if (s.rent === 0) noRent.push(u); if (s.ret === 0) noReturn.push(u); }
      out = await replan({ noRent: noRent.sort().join(','), noReturn: noReturn.sort().join(',') }); await need(out);
    }
    if (!legsOf(out).length && !out.bikeOnly) return out;
    const info = (a, b) => { const x = at(a), y = at(b), c = live.get(a.city); return { bikes: x ? x.rent : null, docks: y ? y.ret : null, at: c ? c.at : null }; };
    return { ...out, itineraries: out.itineraries.map(it => { if (!it.legs.some(l => l.type === 'BIKE_RIDE')) return it; const extra = [];
      const legs = it.legs.map(l => { if (l.type !== 'BIKE_RIDE') return l; const v = info(l.from, l.to); if (v.bikes == null) extra.push(`${l.from.name}：沒有即時車輛數，請先確認有沒有車`); else if (v.bikes === 0) extra.push(`${l.from.name}：現在沒有車`); if (v.docks === 0) extra.push(`${l.to.name}：現在沒有空位`); return { ...l, live: v }; });
      return { ...it, legs, notes: [...it.notes, ...new Set(extra)] }; }),
      bikeOnly: out.bikeOnly ? { ...out.bikeOnly, live: info(out.bikeOnly.from, out.bikeOnly.to) } : null };
  };
}
