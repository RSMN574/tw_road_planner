// vehicle-icons.js — 俯視的車輛與交通工具圖標（v1.27）的唯一來源：導航中的自己、會移動的車輛標記。網頁版直接使用；SDK 與 App 由 tools/gen-map-styles.mjs 產生
// 全部自己畫：48×48、車頭朝上、中心 (24,24)。路徑只用 M L Q C Z（絕對座標），App 才能用同一份資料畫
// 打包會合併模組：頂層名稱用 vh 前綴
const vhN = n => String(+n.toFixed(2)), vhP = (...a) => a.map(x => (typeof x === 'number' ? vhN(x) : x)).join(' ');
const vhRect = (x, y, w, h, r) => vhP('M', x + r, y, 'L', x + w - r, y, 'Q', x + w, y, x + w, y + r, 'L', x + w, y + h - r, 'Q', x + w, y + h, x + w - r, y + h, 'L', x + r, y + h, 'Q', x, y + h, x, y + h - r, 'L', x, y + r, 'Q', x, y, x + r, y, 'Z');
const vhOval = (x, y, a, b = a) => { const p = a * 0.5523, q = b * 0.5523; return vhP('M', x, y - b, 'C', x + p, y - b, x + a, y - q, x + a, y, 'C', x + a, y + q, x + p, y + b, x, y + b, 'C', x - p, y + b, x - a, y + q, x - a, y, 'C', x - a, y - q, x - p, y - b, x, y - b, 'Z'); };
// 顏色代號：body＝車身色；其他固定。每個形狀 [路徑, 顏色, 是否屬於外輪廓（畫白邊）]
export const VEHICLE_INK = { glass: '#22303F', shade: '#00000030', shine: '#FFFFFF40', light: '#FFFFFF', lamp: '#FFE08A', tail: '#FF6B6B', dark: '#27313D', red: '#E5383B', blue: '#2F7BFF', skin: '#F2C9A1', suit: '#33475B' };
const vhWheels = (x, w, ys) => ys.flatMap(y => [[vhRect(x - 1.6, y, 4, 7, 1.4), 'dark', 1], [vhRect(x + w - 2.4, y, 4, 7, 1.4), 'dark', 1]]);
const vhCar = extra => [...vhWheels(14, 20, [9, 32]), [vhRect(14, 4, 20, 40, 7), 'body', 1], ['M 16.6 17 Q 24 12.6 31.4 17 L 29.4 22.6 L 18.6 22.6 Z', 'glass'], ['M 18.8 34 L 29.2 34 L 31 38.6 Q 24 40.8 17 38.6 Z', 'glass'], [vhRect(18.4, 23.4, 11.2, 9.8, 2), 'shine'], [vhRect(15.6, 4.8, 4.4, 2.6, 1.2), 'lamp'], [vhRect(28, 4.8, 4.4, 2.6, 1.2), 'lamp'], [vhRect(15.6, 41.4, 4.4, 1.8, 0.8), 'tail'], [vhRect(28, 41.4, 4.4, 1.8, 0.8), 'tail'], ...extra];
const vhBus = extra => [...vhWheels(13, 22, [8, 34]), [vhRect(13, 2, 22, 44, 4.5), 'body', 1], ['M 15 8.4 Q 24 4.4 33 8.4 L 32 12 L 16 12 Z', 'glass'], [vhRect(16.5, 15, 15, 27, 2), 'shine'], [vhRect(14.6, 2.8, 4.4, 2.2, 1), 'lamp'], [vhRect(29, 2.8, 4.4, 2.2, 1), 'lamp'], ...extra];
const vhRail = extra => [[vhRect(14.5, 1.5, 19, 45, 4), 'body', 1], ['M 16.6 8.6 Q 24 4 31.4 8.6 L 30.6 12.4 L 17.4 12.4 Z', 'glass'], ...extra];
const vhTruck = extra => [...vhWheels(13.4, 21.2, [5.5, 30, 37.5]), [vhRect(15, 2.5, 18, 13, 4), 'body', 1], ['M 17 8 Q 24 4.6 31 8 L 30.4 11.4 L 17.6 11.4 Z', 'glass'], ...extra];
// 騎士：w＝車寬、color 由車身色決定；hw＝龍頭寬
const vhRider = (w, hw, wheel) => [[vhRect(24 - wheel / 2, 2.5, wheel, 12, wheel / 2), 'dark', 1], [vhRect(24 - wheel / 2, 33.5, wheel, 12, wheel / 2), 'dark', 1], [vhRect(24 - w / 2, 9.5, w, 30, w / 2), 'body', 1], [vhRect(24 - hw / 2, 12, hw, 3.2, 1.6), 'dark', 1],
  ['M 15.4 28 C 15.4 22 19 20.6 24 20.6 C 29 20.6 32.6 22 32.6 28 C 32.6 31 29 32 24 32 C 19 32 15.4 31 15.4 28 Z', 'suit', 1], [vhOval(24, 24.6, 5.4, 5.8), 'light', 1], ['M 19.6 22.6 Q 24 17.8 28.4 22.6 Q 24 21 19.6 22.6 Z', 'glass'], [vhOval(24, 6, 1.7), 'lamp']];
export const VEHICLE_ICONS = {
  arrow: { label: '箭頭', color: '#1A6CF0', shapes: [['M 24 4 L 41 42 L 24 33.6 L 7 42 Z', 'body', 1], ['M 24 4 L 24 33.6 L 7 42 Z', 'shine']] },
  car: { label: '汽車', color: '#1967D2', shapes: vhCar([]) },
  taxi: { label: '計程車', color: '#F2B705', shapes: vhCar([[vhRect(19.4, 25.6, 9.2, 5, 1.6), 'light'], [vhRect(21, 27.2, 6, 1.8, 0.6), 'dark']]) },
  van: { label: '廂型車', color: '#5B6B7F', shapes: [...vhWheels(13.4, 21.2, [8, 33]), [vhRect(13.4, 3, 21.2, 42, 5), 'body', 1], ['M 15.6 11 Q 24 6.4 32.4 11 L 31 15.6 L 17 15.6 Z', 'glass'], [vhRect(17, 18, 14, 23, 2), 'shine'], [vhRect(15, 3.8, 4.4, 2.4, 1), 'lamp'], [vhRect(28.6, 3.8, 4.4, 2.4, 1), 'lamp']] },
  truck: { label: '貨車', color: '#0B7A6B', shapes: vhTruck([[vhRect(13.4, 17, 21.2, 29, 2), 'light', 1], [vhRect(15.4, 19, 17.2, 25, 1), 'shade']]) },
  moto: { label: '機車', color: '#0F8B8D', shapes: vhRider(8.4, 20, 4) },
  heavy: { label: '大型重機', color: '#8A2BB0', shapes: [...vhRider(11.5, 25, 5.6), [vhRect(19, 34.5, 3, 7, 1.4), 'dark'], [vhRect(26, 34.5, 3, 7, 1.4), 'dark']] },
  scooter: { label: '電動滑板車', color: '#00A67E', shapes: [[vhRect(22.4, 4, 3.2, 8, 1.6), 'dark', 1], [vhRect(20, 9, 8, 33, 3.6), 'body', 1], [vhRect(15, 9.4, 18, 3, 1.5), 'dark', 1], [vhOval(24, 26, 8.6, 5.4), 'suit', 1], [vhOval(24, 24.8, 4.8, 5.2), 'light', 1]] },
  bike: { label: '自行車', color: '#B07D00', shapes: vhRider(3.4, 17, 2.8) },
  walk: { label: '行人', color: '#2E7D32', shapes: [['M 24 3 L 31 13 L 17 13 Z', 'body', 1], [vhOval(24, 27, 14.5, 8.6), 'body', 1], [vhOval(24, 26, 7.4, 7.8), 'skin', 1], ['M 16.6 26 C 16.6 17.6 31.4 17.6 31.4 26 C 29 22.6 19 22.6 16.6 26 Z', 'dark']] },
  bus: { label: '公車', color: '#16803C', shapes: vhBus([[vhRect(19, 18, 10, 7, 1.6), 'light'], [vhRect(19, 30, 10, 7, 1.6), 'light']]) },
  coach: { label: '客運', color: '#C2410C', shapes: vhBus([['M 13 26 L 35 18 L 35 23 L 13 31 Z', 'light'], ['M 13 34 L 35 26 L 35 28 L 13 36 Z', 'light']]) },
  tram: { label: '輕軌', color: '#0891B2', shapes: vhRail([[vhRect(17.4, 15, 13.2, 12, 2), 'shine'], [vhRect(17.4, 31, 13.2, 12, 2), 'shine'], [vhRect(14.5, 28, 19, 2, 0.6), 'dark'], ['M 20 18 L 28 18 L 24 24 Z', 'light']]) },
  metro: { label: '捷運', color: '#1A5FB4', shapes: vhRail([[vhRect(14.5, 15, 19, 3.6, 0.4), 'light'], [vhRect(17.6, 21, 12.8, 8, 1.6), 'shine'], [vhRect(17.6, 32, 12.8, 8, 1.6), 'shine'], [vhRect(14.5, 42, 19, 2, 0.4), 'light']]) },
  train: { label: '火車', color: '#34495E', shapes: vhRail([['M 14.5 15 L 33.5 15 L 24 23 Z', 'lamp'], [vhRect(17.6, 26, 12.8, 7, 1.6), 'shine'], [vhRect(17.6, 36, 12.8, 7, 1.6), 'shine']]) },
  hsr: { label: '高鐵', color: '#E8590C', shapes: [['M 24 1 C 30 5 33.6 12 33.6 21 L 33.6 44 Q 33.6 47 30.6 47 L 17.4 47 Q 14.4 47 14.4 44 L 14.4 21 C 14.4 12 18 5 24 1 Z', 'light', 1], ['M 14.4 22 C 16.4 27 17.4 33 17.4 47 Q 14.4 47 14.4 44 Z', 'body', 1], ['M 33.6 22 C 31.6 27 30.6 33 30.6 47 Q 33.6 47 33.6 44 Z', 'body', 1], ['M 24 2.4 C 27 5 29 8 30 11 L 18 11 C 19 8 21 5 24 2.4 Z', 'body'], ['M 18.6 14 Q 24 11 29.4 14 L 28.4 18.6 L 19.6 18.6 Z', 'glass']] },
  ferry: { label: '渡輪', color: '#1E6091', shapes: [['M 24 1 C 31 7 35.4 15 35.4 24 L 33.4 45 Q 24 47.6 14.6 45 L 12.6 24 C 12.6 15 17 7 24 1 Z', 'body', 1], ['M 24 6.4 C 29 11 31.6 17 31.6 24 L 30.2 42 Q 24 43.6 17.8 42 L 16.4 24 C 16.4 17 19 11 24 6.4 Z', 'light'], [vhRect(19, 19, 10, 16, 2.4), 'body'], ['M 20 20.4 L 28 20.4 L 27 24 L 21 24 Z', 'glass'], [vhOval(24, 30, 2.6), 'red']] },
  plane: { label: '飛機', color: '#4361EE', shapes: [['M 24 1.6 C 26.6 4 27.4 8 27.4 12 L 27.4 17.6 L 46 29 L 46 33 L 27.4 27.6 L 26.6 38 L 32.6 42.6 L 32.6 45.6 L 24 43.4 L 15.4 45.6 L 15.4 42.6 L 21.4 38 L 20.6 27.6 L 2 33 L 2 29 L 20.6 17.6 L 20.6 12 C 20.6 8 21.4 4 24 1.6 Z', 'body', 1], ['M 22 8.6 Q 24 5.6 26 8.6 L 25.6 11 L 22.4 11 Z', 'light']] },
  police: { label: '警車', color: '#1F4E9E', shapes: vhCar([[vhRect(17.4, 25.6, 6.6, 4.4, 1.2), 'red'], [vhRect(24, 25.6, 6.6, 4.4, 1.2), 'light']]) },
  ambulance: { label: '救護車', color: '#D62839', shapes: [...vhWheels(13.4, 21.2, [8, 33]), [vhRect(13.4, 3, 21.2, 42, 4.5), 'body', 1], ['M 15.6 10 Q 24 5.8 32.4 10 L 31 14 L 17 14 Z', 'glass'], [vhRect(15.6, 19, 16.8, 23, 2), 'light'], ['M 22 23 L 26 23 L 26 28 L 31 28 L 31 32 L 26 32 L 26 37 L 22 37 L 22 32 L 17 32 L 17 28 L 22 28 Z', 'red'], [vhRect(17, 15.6, 6, 2.4, 1), 'blue'], [vhRect(25, 15.6, 6, 2.4, 1), 'blue']] },
  firetruck: { label: '消防車', color: '#C1121F', shapes: vhTruck([[vhRect(13.4, 16.4, 21.2, 29.6, 2), 'body', 1], [vhRect(19, 18.6, 2, 25, 0.6), 'light'], [vhRect(27, 18.6, 2, 25, 0.6), 'light'], ...[21, 26, 31, 36, 41].map(y => [vhRect(19, y, 10, 1.6, 0.4), 'light']), [vhRect(17, 13, 6, 2.2, 1), 'blue'], [vhRect(25, 13, 6, 2.2, 1), 'blue']]) }
};
export const vehicleOf = k => (Object.prototype.hasOwnProperty.call(VEHICLE_ICONS, k) ? VEHICLE_ICONS[k] : VEHICLE_ICONS.arrow);
// 導航模式 → 預設圖標；使用者選 'auto' 時用
export const vehicleForMode = m => (['car', 'moto', 'heavy', 'bike', 'walk'].includes(m) ? m : 'arrow');
const vhEsc = s => String(s).replace(/[^#\w(),.% -]/g, '');
// <g> 內容，原點＝車輛中心、車頭朝上；rotation（度，順時針）、size（像素）、color（車身）
export function vehicleSvg({ vehicle = 'car', color = '', rotation = 0, size = 48 } = {}) {
  const v = vehicleOf(vehicle), body = vhEsc(color || v.color), k = (+size || 48) / 48, r = +rotation || 0, ink = c => (c === 'body' ? body : VEHICLE_INK[c]);
  const paint = c => { const x = ink(c); return x.length === 9 ? `fill="${x.slice(0, 7)}" fill-opacity="${(parseInt(x.slice(7), 16) / 255).toFixed(2)}"` : `fill="${x}"`; };
  const sil = v.shapes.filter(s => s[2]).map(s => s[0]).join(' ');
  return `<g transform="rotate(${r.toFixed(1)}) scale(${k.toFixed(3)}) translate(-24 -24)"><path d="${sil}" fill="#000" fill-opacity=".22" stroke="#000" stroke-opacity=".10" stroke-width="6" stroke-linejoin="round" transform="translate(0 1.2)"/><path d="${sil}" fill="#fff" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>${v.shapes.map(s => `<path d="${s[0]}" ${paint(s[1])}/>`).join('')}</g>`;
}
// 完整的 <svg>：四周留邊，旋轉後不會被切到；(ax, ay)＝中心
export function vehicleHtml(o = {}) { const s = Math.ceil((+o.size || 48) * 1.5); return { html: `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="${-s / 2} ${-s / 2} ${s} ${s}" aria-hidden="true">${vehicleSvg(o)}</svg>`, w: s, h: s, ax: s / 2, ay: s / 2, anchorTop: (+o.size || 48) / 2 }; }
