// ui-icons.js — 自繪圖示（v1.12）：簡單幾何線條 SVG，24×24、線寬 2、顏色跟隨文字（currentColor）
// 全部是本專案自己畫的，不取自任何圖標庫或第三方導航 App（避免授權問題）。
// 打包會合併模組：頂層名稱用 ic 前綴
const IC_P = {
  menu: 'M4 6h16M4 12h16M4 18h16',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
  layers: 'M12 3 3 8l9 5 9-5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5',
  event: 'M12 3 2.5 20h19L12 3zM12 10v4.5M12 17.2v.3',
  cube: 'M12 3 4 7v10l8 4 8-4V7l-8-4zM4 7l8 4 8-4M12 11v10',
  north: 'M12 3 7 20l5-4 5 4-5-17z',
  locate: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  home: 'M4 11 12 4l8 7M6 10v10h12V10M10 20v-5h4v5',
  work: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  swap: 'M7 4v16M4 7l3-3 3 3M17 20V4M14 17l3 3 3-3',
  car: 'M5 16V11l2-5h10l2 5v5M5 16h14M5 16v2M19 16v2M7.5 13.5h.01M16.5 13.5h.01M5 11h14',
  moto: 'M9 17a3 3 0 1 0-6 0 3 3 0 1 0 6 0zM21 17a3 3 0 1 0-6 0 3 3 0 1 0 6 0zM18 17 15.5 7.5H13M9 17h4.5l3.2-5M5.5 13.5H12',
  heavy: 'M9 16.5a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0zM22 16.5a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0zM18.5 16.5 15.5 8h-3M4.5 11.5h12M8.5 11.5c1-2.2 4-3 7.6-1.8M9 16.5h5l2.5-4.5',   // v1.23 大型重機（較大的車身與油箱）
  bike: 'M9 17a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0zM22 17a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0zM5.5 17 9 10h6l3.5 7M9 10l3.5 7h-7M12.5 17 15 10M15 10l-1-4h2.5M7.5 7.5h2.5M9 10l-.3-2.5',
  walk: 'M13 4.5a1.5 1.5 0 1 0 0-.01M10 21l2-6 3 3v3M9 12l2-4 3 1 2 3M12 15l-1-4',
  transit: 'M7 3h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM5 11h14M8 21l2-4M16 21l-2-4M8.5 14h.01M15.5 14h.01',
  close: 'M6 6l12 12M18 6 6 18', more: 'M5 12h.01M12 12h.01M19 12h.01',
  route: 'M6 19a2 2 0 1 0 0-.01M18 5a2 2 0 1 0 0-.01M6 17V9a4 4 0 0 1 4-4h2M18 7v8a4 4 0 0 1-4 4h-2',
  light: 'M9 3h6v18H9zM12 7h.01M12 12h.01M12 17h.01',
  toll: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9.5c0-1.2 1.3-2 3-2s3 .8 3 2-1.3 1.7-3 2-3 .8-3 2 1.3 2 3 2 3-.8 3-2M12 6v1.5M12 16.5V18',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z', sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  // 轉向（車頭朝上）
  t_straight: 'M12 20V4M6 10l6-6 6 6',
  t_left: 'M17 20v-8a3 3 0 0 0-3-3H5M9 4.5 4.5 9 9 13.5', t_right: 'M7 20v-8a3 3 0 0 1 3-3h9M15 4.5 19.5 9 15 13.5',
  t_slight_left: 'M15 20v-7L8 6M7 11V5h6', t_slight_right: 'M9 20v-7l7-7M17 11V5h-6',
  t_sharp_left: 'M16 20V6L6.5 15.5M6.5 9v6.5H13', t_sharp_right: 'M8 20V6l9.5 9.5M17.5 9v6.5H11',
  t_exit_right: 'M8 21V3M8 15.5c0-5 3-7.5 9-8.5M13 3.5l4.5 3.3-3.3 4.5', t_exit_left: 'M16 21V3M16 15.5c0-5-3-7.5-9-8.5M11 3.5 6.5 6.8l3.3 4.5', t_merge: 'M12 13V3M8 7l4-4 4 4M12 13c0 4-5 4-5 8M12 13c0 4 5 4 5 8',
  t_uturn: 'M16 20V9a4 4 0 0 0-8 0v4M11.5 9.5 8 13 4.5 9.5', t_uturn_right: 'M8 20V9a4 4 0 0 1 8 0v4M12.5 9.5 16 13l3.5-3.5', t_arrive: 'M6 21V4M6 4h11l-2 4 2 4H6', t_ferry: 'M3 17c2 2 4 2 6 0s4-2 6 0 4 2 6 0M5 14l1-5h12l1 5M12 4v5',
  // v1.28 搜尋與導航按鈕
  road: 'M8 3 5 21M16 3l3 18M12 4v3M12 10.5v3M12 17v3', crossing: 'M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6', door: 'M6 21V4h12v17M3 21h18M14.5 12.5h.01', pause: 'M8 5v14M16 5v14', play: 'M8 5v14l11-7z', repeat: 'M5 11V9a3 3 0 0 1 3-3h11M16 3l3 3-3 3M19 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3',
  volume: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11', download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14', check: 'M5 12.5l4.5 4.5L19 7.5',
  warn: 'M12 3 2.5 20h19L12 3zM12 10v4.5M12 17.2v.3',
  // 店家地點類別（v1.13）
  pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  food: 'M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M16 3c-2 0-3 2.5-3 6h3v12M16 3v18',
  cafe: 'M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3',
  store: 'M4 9l1.5-5h13L20 9M4 9h16M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5 11v9h14v-9M10 20v-5h4v5',
  cart: 'M3 4h2l2.4 11h10.2L20 7H6.2M9 20a1 1 0 1 0 0-.01M17 20a1 1 0 1 0 0-.01',
  fuel: 'M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h14M5 10h10M15 8l3 3v6a1.5 1.5 0 0 0 3 0V9l-3-3',
  parking: 'M5 3h14v18H5zM10 17V7h3a3 3 0 0 1 0 6h-3',
  bank: 'M3 9l9-5 9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18',
  health: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v8M8 12h8',
  pill: 'M9.5 4.5a4.2 4.2 0 0 1 6 6l-5 5a4.2 4.2 0 0 1-6-6l5-5zM7 7l6 6',
  bed: 'M3 19V6M3 14h18v5M21 14v-2a3 3 0 0 0-3-3h-7v5M7 11.5a1.5 1.5 0 1 0 0-.01',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  park: 'M12 21v-6M12 3 6 12h3l-3 4h12l-3-4h3l-6-9z',
  school: 'M2 9l10-5 10 5-10 5L2 9zM6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6',
  temple: 'M3 8h18L12 3 3 8zM5 8v2h14V8M7 10v9M17 10v9M3 21h18M10 21v-5h4v5',
  toilet: 'M7 5a1.5 1.5 0 1 0 0-.01M17 5a1.5 1.5 0 1 0 0-.01M5 21v-6H4l1.5-6h3L10 15H9v6M15 21V9h4v6h-1v6M12 3v18',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  flag: 'M6 21V4M6 4h11l-2 4 2 4H6',
  // 地圖標記（v1.26）
  from: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 11.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1z', star: 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z', charge: 'M13 2 5 13.5h6L10 22l9-12h-6.5z',
  bus: 'M7 3h10a2 2 0 0 1 2 2v12H5V5a2 2 0 0 1 2-2zM5 11h14M8 17v3M16 17v3M8.5 14h.01M15.5 14h.01',
  metro: 'M8 3h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM5 10h14M12 3v7M7 21l2-4M17 21l-2-4M8.5 13.5h.01M15.5 13.5h.01',
  train: 'M12 3c4 0 6 2.5 6.5 7l.5 4a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3l.5-4C6 5.5 8 3 12 3zM7 10h10M7 21l2-4M17 21l-2-4M12 13.5h.01',
  // v1.27 車輛與交通工具
  taxi: 'M5 17V12l2-5h10l2 5v5M5 17h14M5 17v2M19 17v2M7.5 14.5h.01M16.5 14.5h.01M5 12h14M10 7V4h4v3',
  truck: 'M2 6h11v11H2zM13 10h4.5l3.5 4v3h-8M6.5 19.5a2 2 0 1 0 0-.01M17 19.5a2 2 0 1 0 0-.01',
  coach: 'M3 6h16a2 2 0 0 1 2 2v9H3zM3 12h18M8 6v6M13 6v6M6.5 19.5a1.5 1.5 0 1 0 0-.01M17 19.5a1.5 1.5 0 1 0 0-.01',
  tram: 'M8 2h8M12 2v4M8 6h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM6 11h12M9 14h.01M15 14h.01M8 21l2-4M16 21l-2-4',
  hsr: 'M3 7h9c5 0 9 4 9 7a3 3 0 0 1-3 3H3M3 12h7l1-5M14 8v4h5M3 20.5h18',
  plane: 'M12 3v18M12 9 3 14v2l9-2.5L21 16v-2l-9-5M9 21l3-2 3 2',
  gondola: 'M3 6 21 3M12 4.5V9M6 9h12v7a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3zM6 13.5h12M12 9v4.5',
  scooter: 'M6.5 19a2 2 0 1 0 0-.01M18.5 19a2 2 0 1 0 0-.01M8.5 19h6c0-3 1.5-4.5 4-5L16 4h-3',
  wheelchair: 'M10 4.5a1.2 1.2 0 1 0 0-.01M10 7.5v6h5.5l2.5 5.5 2-.8M10 10h4.5M7.5 11.5a5 5 0 1 0 6.8 5.8',
  police: 'M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6zM12 8l1.2 2.5 2.8.3-2 1.9.5 2.8-2.5-1.4-2.5 1.4.5-2.8-2-1.9 2.8-.3z',
  ambulance: 'M2 7h11v10H2zM13 10h4.5l3.5 4v3h-8M7.5 9.5v5M5 12h5M6.5 19.5a2 2 0 1 0 0-.01M17 19.5a2 2 0 1 0 0-.01',
  firetruck: 'M2 10h11v7H2zM13 10h4.5l3.5 4v3h-8M2 6l11-2M2 8.5l11-2M5 5.5v2.5M9 4.7v2.5M6.5 19.5a2 2 0 1 0 0-.01M17 19.5a2 2 0 1 0 0-.01',
  port: 'M12 7.5a2 2 0 1 0 0-.01M12 9.5V21M8 12h8M4 14c0 4 3.5 7 8 7s8-3 8-7M4 14l-1.5 2M4 14l2 1.5M20 14l1.5 2M20 14l-2 1.5',
  up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6',
  // v1.28 App 共用（flutter/taiwantong_app 由 tools/gen-map-styles.mjs 產生同一組）
  compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z', back: 'M19 12H5M11 6l-6 6 6 6', next: 'M9 5l7 7-7 7', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5.5M12 7.7v.01', pencil: 'M4 20l1-4.5L16 4.5l3.5 3.5-11 11zM13.5 7l3.5 3.5', live: 'M12 12h.01M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7M5.5 18.5a9 9 0 0 1 0-13M18.5 5.5a9 9 0 0 1 0 13',
  offline: 'M7 18h10a4 4 0 0 0 1-7.9A6 6 0 0 0 9 6.6M6.4 9.6A4.3 4.3 0 0 0 7 18M4 4l16 16', nolocate: 'M8.6 8.6a5 5 0 0 0 6.8 6.8M16.6 13.8A5 5 0 0 0 10.2 7.4M12 2v3M12 19v3M2 12h3M19 12h3M4 4l16 16', mute: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5',
  sign: 'M12 3v18M5 5h12l3 3-3 3H5zM9 21h6', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM9 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', server: 'M4 4h16v7H4zM4 13h16v7H4zM7.5 7.5h.01M7.5 16.5h.01', block: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.7 5.7l12.6 12.6',
  t_waypoint: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM9.5 9.5l2 2 3.5-3.5'
};
// 圖案的路徑（地圖標記用）；沒有這個名稱回 null
export const iconPath = name => (Object.prototype.hasOwnProperty.call(IC_P, name) ? IC_P[name] : null);
export function icon(name, size = 24, extra = '') {
  const d = IC_P[name] || IC_P.more;
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${extra}><path d="${d}"/></svg>`;
}
// 有 data-ic 的按鈕：在文字前面放圖示（只做一次）
export function paintIcons(root = document) { if (root.querySelectorAll) for (const b of root.querySelectorAll('[data-ic]')) { if (b.dataset.icOk) continue; b.dataset.icOk = '1'; b.insertAdjacentHTML('afterbegin', icon(b.dataset.ic, +b.dataset.icSize || 18)); } }
// 導航步驟 → 轉向圖示名稱
export function turnIcon(st) {
  if (!st) return 't_straight';
  if (st.turnType === 'arrive') return 't_arrive'; if (st.turnType === 'waypoint') return 't_waypoint'; if (st.turnType === 'ferry') return 't_ferry'; if (st.turnType === 'uturn') return st.dir === 'right' ? 't_uturn_right' : 't_uturn';   // 靠右行駛：迴轉通常往左
 
  const L = st.dir === 'left'; if (st.exit) return L ? 't_exit_left' : 't_exit_right'; if (st.merge) return 't_merge'; if (st.turnType === 'sharp') return L ? 't_sharp_left' : 't_sharp_right'; if (st.turnType === 'turn') return L ? 't_left' : 't_right'; if (st.turnType === 'slight') return L ? 't_slight_left' : 't_slight_right';
  return 't_straight';
}
export const ICON_NAMES = Object.keys(IC_P);
