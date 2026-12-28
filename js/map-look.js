// map-look.js — 目前的地圖樣式與標記外形（v1.26）：使用者的選擇存在瀏覽器裡；'auto'＝跟隨介面的淺色／深色
// 打包會合併模組：頂層名稱用 lk 前綴
import { MAP_STYLES, mapStyleOf } from './map-styles.js';
import { MARKER_PRESETS, markerGlyphName, markerSvg } from './map-markers.js';
import { VEHICLE_ICONS } from './vehicle-icons.js';
import { iconPath } from './ui-icons.js';

export const LOOK_SHAPES = { pin: '水滴', bubble: '圓角方塊', pushpin: '圖釘' };        // 網頁與 App 讓使用者選的外形（都指向座標點）
const lkGet = k => { try { return JSON.parse(localStorage.getItem('ui.' + k)); } catch { return null; } };
const lkSet = (k, v) => { try { localStorage.setItem('ui.' + k, JSON.stringify(v)); } catch { /* 無痕模式：只在這次有效 */ } };
const lkOwn = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
let lkStyle = null, lkShape = null, lkVeh = null;
// 導航中代表自己的圖標；'auto'＝依交通方式
export function navVehiclePref() { if (lkVeh == null) { const v = lkGet('navVehicle'); lkVeh = lkOwn(VEHICLE_ICONS, v) ? v : 'auto'; } return lkVeh; }
export function setNavVehiclePref(v) { lkVeh = lkOwn(VEHICLE_ICONS, v) ? v : 'auto'; lkSet('navVehicle', lkVeh); }
export function mapStylePref() { if (lkStyle == null) { const v = lkGet('mapStyle'); lkStyle = lkOwn(MAP_STYLES, v) ? v : 'auto'; } return lkStyle; }
export function setMapStylePref(v) { lkStyle = lkOwn(MAP_STYLES, v) ? v : 'auto'; lkSet('mapStyle', lkStyle); }
export function markerShapePref() { if (lkShape == null) { const v = lkGet('markerShape'); lkShape = lkOwn(LOOK_SHAPES, v) ? v : 'pin'; } return lkShape; }
export function setMarkerShapePref(v) { lkShape = lkOwn(LOOK_SHAPES, v) ? v : 'pin'; lkSet('markerShape', lkShape); }
// 現在要用的配色
export function mapLook() { const el = typeof document !== 'undefined' ? document.documentElement : null; return mapStyleOf(mapStylePref(), !!(el && el.dataset && el.dataset.theme === 'dark')); }
// 類別標記的 SVG 內容（原點＝座標點）；不認得的類別用一般地點
export function lookMarker(preset, o = {}) { const p = lkOwn(MARKER_PRESETS, preset) ? preset : 'pin', g = markerGlyphName(p); return markerSvg({ shape: markerShapePref(), preset: p, glyph: g && iconPath(g), ...o }); }
// 選單用的小圖：同一個角落畫出海、陸、綠地與道路的顏色
export function styleSwatch(s) { return `<svg viewBox="0 0 64 36" preserveAspectRatio="none" aria-hidden="true"><rect width="64" height="36" fill="${s.land}"/><path d="M0 0h20L8 36H0z" fill="${s.water}"/><path d="M44 0h20v15H40z" fill="${s.green[1]}"/><path d="M0 26 64 12" stroke="${s.casing}" stroke-width="5"/><path d="M0 26 64 12" stroke="${s.roads.default}" stroke-width="3"/><path d="M16 36 58 0" stroke="${s.casing}" stroke-width="7"/><path d="M16 36 58 0" stroke="${s.roads.motorway}" stroke-width="5"/></svg>`; }
