/*! 台灣通地圖 JavaScript SDK v1.2（taiwantong.maps）— 語法與 Google Maps JavaScript API 相同的常用子集
 *  <script src="https://你的伺服器/sdk/v1/maps.js"></script>
 *  const map = new taiwantong.maps.Map(document.getElementById('map'), { center: { lat: 25.0478, lng: 121.517 }, zoom: 15 });
 *  new taiwantong.maps.Marker({ position: { lat: 25.0478, lng: 121.517 }, map, title: '台北車站' });
 *  資料：台灣通伺服器（OpenStreetMap 道路與底圖、交通部 TDX）；地圖畫面右下角會顯示 © OpenStreetMap contributors，請保留。
 *  零依賴、Canvas 繪圖；道路與底圖圖磚由伺服器提供（/api/v1/osm/tiles、/api/v1/osm/base），路線規劃用 /api/v1/osm/route、/api/v1/transit/plan。
 */
(function (global) {
  'use strict';
  const T = 256, EXT = 4096, ZMIN = 5, ZMAX = 21, D2R = Math.PI / 180;
  const script = typeof document !== 'undefined' && document.currentScript;
  const DEFAULT_BASE = script && script.src ? script.src.replace(/\/sdk\/v1\/[^/]*$/, '') : '';
  // ---------- 投影（Web Mercator，世界座標＝zoom 0 的像素 0～256）----------
  const projX = lng => (lng + 180) / 360 * T;
  const projY = lat => { const s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * D2R); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * T; };
  const unX = x => x / T * 360 - 180;
  const unY = y => { const n = Math.PI - 2 * Math.PI * y / T; return 180 / Math.PI * Math.atan(Math.sinh(n)); };
  const tileLon = (x, z) => x / 2 ** z * 360 - 180, tileLat = (y, z) => unY(y / 2 ** z * T);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- 事件（google.maps.event 相同介面）----------
  const LKEY = '__twListeners';
  const event = {
    addListener(obj, name, fn) { const m = obj[LKEY] || (obj[LKEY] = {}); (m[name] || (m[name] = [])).push(fn); return { remove() { event.removeListener(this); }, obj, name, fn }; },
    addListenerOnce(obj, name, fn) { const h = event.addListener(obj, name, (...a) => { h.remove(); fn(...a); }); return h; },
    removeListener(h) { if (!h || !h.obj || !h.obj[LKEY]) return; const a = h.obj[LKEY][h.name]; if (a) { const i = a.indexOf(h.fn); if (i >= 0) a.splice(i, 1); } },
    clearListeners(obj, name) { if (obj[LKEY]) delete obj[LKEY][name]; },
    clearInstanceListeners(obj) { delete obj[LKEY]; },
    trigger(obj, name, ...args) { const a = obj && obj[LKEY] && obj[LKEY][name]; if (a) for (const f of a.slice()) { try { f.apply(obj, args); } catch (e) { setTimeout(() => { throw e; }); } } },
    addDomListener(el, name, fn, capture) { el.addEventListener(name, fn, capture); return { remove() { el.removeEventListener(name, fn, capture); } }; }
  };
  class MVCObject {
    addListener(name, fn) { return event.addListener(this, name, fn); }
    set(k, v) { this['_' + k] = v; event.trigger(this, k.toLowerCase() + '_changed'); }
    get(k) { return this['_' + k]; }
    setValues(o) { for (const k in o) this.set(k, o[k]); }
  }
  class MVCArray extends MVCObject {
    constructor(a) { super(); this._a = (a || []).slice(); }
    getArray() { return this._a; } getAt(i) { return this._a[i]; } getLength() { return this._a.length; } get length() { return this._a.length; }
    forEach(f) { this._a.forEach((v, i) => f(v, i)); } clear() { this._a.length = 0; event.trigger(this, 'remove_at'); }
    push(v) { this._a.push(v); event.trigger(this, 'insert_at', this._a.length - 1); return this._a.length; } pop() { const v = this._a.pop(); event.trigger(this, 'remove_at', this._a.length); return v; }
    insertAt(i, v) { this._a.splice(i, 0, v); event.trigger(this, 'insert_at', i); } removeAt(i) { const v = this._a.splice(i, 1)[0]; event.trigger(this, 'remove_at', i, v); return v; }
    setAt(i, v) { const o = this._a[i]; this._a[i] = v; event.trigger(this, 'set_at', i, o); }
  }

  // ---------- 座標 ----------
  class LatLng {
    constructor(lat, lng, noWrap) { if (lat && typeof lat === 'object') { lng = typeof lat.lng === 'function' ? lat.lng() : lat.lng; lat = typeof lat.lat === 'function' ? lat.lat() : lat.lat; } this._lat = Math.max(-90, Math.min(90, +lat)); this._lng = noWrap ? +lng : ((((+lng + 180) % 360) + 360) % 360) - 180; }
    lat() { return this._lat; } lng() { return this._lng; }
    equals(o) { return !!o && Math.abs(this._lat - o.lat()) < 1e-9 && Math.abs(this._lng - o.lng()) < 1e-9; }
    toJSON() { return { lat: this._lat, lng: this._lng }; } toString() { return `(${this._lat}, ${this._lng})`; }
    toUrlValue(p = 6) { return `${+this._lat.toFixed(p)},${+this._lng.toFixed(p)}`; }
  }
  const LL = v => (v instanceof LatLng ? v : v && v.lat != null ? new LatLng(v) : null);
  class LatLngBounds {
    constructor(sw, ne) { this._s = Infinity; this._w = Infinity; this._n = -Infinity; this._e = -Infinity; if (sw && !(sw instanceof LatLng) && sw.south != null) { this.extend({ lat: sw.south, lng: sw.west }); this.extend({ lat: sw.north, lng: sw.east }); } else { if (sw) this.extend(sw); if (ne) this.extend(ne); } }
    extend(p) { p = LL(p); if (!p) return this; this._s = Math.min(this._s, p.lat()); this._n = Math.max(this._n, p.lat()); this._w = Math.min(this._w, p.lng()); this._e = Math.max(this._e, p.lng()); return this; }
    union(b) { if (b && !b.isEmpty()) { this.extend(b.getSouthWest()); this.extend(b.getNorthEast()); } return this; }
    contains(p) { p = LL(p); return !!p && p.lat() >= this._s && p.lat() <= this._n && p.lng() >= this._w && p.lng() <= this._e; }
    intersects(b) { return !(b._w > this._e || b._e < this._w || b._s > this._n || b._n < this._s); }
    isEmpty() { return !(this._n >= this._s); }
    getCenter() { return new LatLng((this._s + this._n) / 2, (this._w + this._e) / 2); }
    getNorthEast() { return new LatLng(this._n, this._e); } getSouthWest() { return new LatLng(this._s, this._w); }
    toSpan() { return new LatLng(this._n - this._s, this._e - this._w); }
    toJSON() { return { south: this._s, west: this._w, north: this._n, east: this._e }; } toString() { return `((${this._s}, ${this._w}), (${this._n}, ${this._e}))`; }
    toUrlValue(p = 6) { return [this._s, this._w, this._n, this._e].map(v => +v.toFixed(p)).join(','); }
  }
  class Point { constructor(x, y) { this.x = x; this.y = y; } equals(o) { return !!o && o.x === this.x && o.y === this.y; } toString() { return `(${this.x}, ${this.y})`; } }
  class Size { constructor(w, h) { this.width = w; this.height = h; } equals(o) { return !!o && o.width === this.width && o.height === this.height; } }
  const spherical = {
    computeDistanceBetween(a, b) { a = LL(a); b = LL(b); const h = Math.sin((b.lat() - a.lat()) * D2R / 2) ** 2 + Math.cos(a.lat() * D2R) * Math.cos(b.lat() * D2R) * Math.sin((b.lng() - a.lng()) * D2R / 2) ** 2; return 12742000 * Math.asin(Math.min(1, Math.sqrt(h))); },
    computeLength(path) { const p = path instanceof MVCArray ? path.getArray() : path; let s = 0; for (let i = 1; i < p.length; i++) s += spherical.computeDistanceBetween(p[i - 1], p[i]); return s; },
    computeHeading(a, b) { a = LL(a); b = LL(b); const y = Math.sin((b.lng() - a.lng()) * D2R) * Math.cos(b.lat() * D2R), x = Math.cos(a.lat() * D2R) * Math.sin(b.lat() * D2R) - Math.sin(a.lat() * D2R) * Math.cos(b.lat() * D2R) * Math.cos((b.lng() - a.lng()) * D2R); return Math.atan2(y, x) / D2R; },
    computeOffset(from, dist, heading) { from = LL(from); const d = dist / 6371000, h = heading * D2R, la = from.lat() * D2R, lo = from.lng() * D2R, la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(h)); return new LatLng(la2 / D2R, (lo + Math.atan2(Math.sin(h) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2))) / D2R); }
  };
  // 編碼折線（Google polyline algorithm，與 Google 的 geometry.encoding 相同）
  const encoding = {
    decodePath(s) { const out = []; let i = 0, la = 0, lo = 0; while (i < s.length) { for (const k of [0, 1]) { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const d = r & 1 ? ~(r >> 1) : r >> 1; if (k) lo += d; else la += d; } out.push(new LatLng(la / 1e5, lo / 1e5)); } return out; },
    encodePath(path) { const p = path instanceof MVCArray ? path.getArray() : path; let o = '', pla = 0, plo = 0; const enc = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); }; for (const q of p) { const x = LL(q), la = Math.round(x.lat() * 1e5), lo = Math.round(x.lng() * 1e5); o += enc(la - pla) + enc(lo - plo); pla = la; plo = lo; } return o; }
  };

  // ---------- 樣式 ----------
  /* @gen:map-styles（tools/gen-map-styles.mjs 產生，請改 js/map-styles.js、js/map-markers.js） */
  const msRoads = (big, trunk, pri, sec, ter, minor, o = {}) => ({
    motorway: big, motorway_link: big, trunk, trunk_link: trunk, primary: pri, primary_link: pri, secondary: sec, secondary_link: sec, tertiary: ter, tertiary_link: ter,
    unclassified: minor, residential: minor, road: minor, service: minor, escape: minor, living_street: minor, busway: '#BFDBFE', track: '#D6B38A', pedestrian: '#E2E8F0', footway: '#FCA5A5', path: '#A8A29E', steps: '#F87171',
    cycleway: '#60A5FA', bridleway: '#A8A29E', corridor: '#CBD5E1', ferry: '#38BDF8', pier_link: '#94A3B8', default: minor, ...o });
  const msDarkMinor = (a, b, c, water) => ({ busway: a, service: b, living_street: b, pedestrian: b, corridor: a, pier_link: a, footway: c, path: c, steps: c, bridleway: c, track: c, cycleway: a, ferry: water });
  const MAP_STYLES = {
    standard: { label: '標準', dark: false, sea: '#AAD3DF', land: '#F2EFE9', water: '#AAD3DF', river: '#8CC4D6', green: ['#D5EDC4', '#CDEBB8', '#ADD19E', '#D5EDC4', '#EEF0D5', '#D1E0C3', '#F5E9C6', '#C9E1D6', '#C3E6B1', '#B9DBA6'],
      rail: '#8A8A8A', railDash: '#FFFFFF', subway: '#7B5BA6', admin4: '#9C7FB8', admin7: '#B9A6CC', place: ['#333333', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777'], station: '#1A5FB4', landmark: '#6B4E16', halo: '#FFFFFF',
      casing: '#CBD5E1', arrow: '#64748B', roadLabel: '#475569', building: '#DAD2C5', bld: ['#E4DDD2', '#CFC6B8', '#ECE7DF', '#D6CFC4'], bld3d: ['#A8A29E', '#78716C', '#E7E5E4', '#CBD5E1'],
      roads: msRoads('#F59E0B', '#FB923C', '#FCD34D', '#FDE68A', '#FFFFFF', '#FFFFFF', { living_street: '#F1F5F9' }) },
    clean: { label: '簡約', dark: false, sea: '#D3DEE6', land: '#F7F8F9', water: '#D3DEE6', river: '#BFCFDA', green: ['#EAF0E8', '#E6EEE3', '#DFEADB', '#EAF0E8', '#F1F3EC', '#E9EDE6', '#F3F0E6', '#E5EDEA', '#E4EDE0', '#E0EADB'],
      rail: '#B4BAC2', railDash: '#FFFFFF', subway: '#A79BC0', admin4: '#B8BFC8', admin7: '#D0D5DB', place: ['#4B5563', '#374151', '#4B5563', '#5B6472', '#6B7280', '#6B7280', '#6B7280'], station: '#4B6A92', landmark: '#6B7280', halo: '#FFFFFF',
      casing: '#DDE2E8', arrow: '#8A94A3', roadLabel: '#5B6472', building: '#E6E8EB', bld: ['#ECEEF1', '#DCE0E5', '#F2F4F6', '#DDE1E6'], bld3d: ['#D3D8DE', '#B4BBC5', '#F0F2F4', '#DDE2E8'],
      roads: msRoads('#C9D1DC', '#D3DAE3', '#DDE3EA', '#E5E9EF', '#FFFFFF', '#FFFFFF', { busway: '#DCE6F3', track: '#DAD3C8', pedestrian: '#ECEFF3', footway: '#D9C9C9', path: '#CFCBC5', steps: '#D3B5B5', cycleway: '#AEC6E4', bridleway: '#CFCBC5', ferry: '#9CC3DA' }) },
    outdoor: { label: '戶外', dark: false, sea: '#8FC7DE', land: '#F3F1E4', water: '#8FC7DE', river: '#4FA3C4', green: ['#C2E2A8', '#B5DB99', '#8FC57F', '#BFE0A3', '#E3EBBE', '#BAD4A4', '#F0DFAE', '#ABD3C1', '#A6D690', '#98CB82'],
      rail: '#7A746A', railDash: '#FFFFFF', subway: '#7B5BA6', admin4: '#A0703C', admin7: '#C3A27C', place: ['#2F3A22', '#25301A', '#2F3A22', '#3F4A31', '#4F5A40', '#5B6549', '#667054'], station: '#1F5F8F', landmark: '#7A4A12', halo: '#FBFAF2',
      casing: '#C9C2A8', arrow: '#6B6A55', roadLabel: '#4A4A38', building: '#DCCFB4', bld: ['#E5DAC3', '#CBBD9E', '#EEE6D3', '#D5C9AE'], bld3d: ['#B5A88B', '#85795F', '#EBE3D0', '#CFC4A9'],
      roads: msRoads('#E8903A', '#EFA65A', '#F6CF7A', '#FAE3A6', '#FFFFFF', '#FFFDF5', { track: '#B07A3E', footway: '#D9534F', path: '#A4552B', steps: '#C0392B', cycleway: '#2F7ED8', bridleway: '#8A6A3A' }) },
    vivid: { label: '鮮明', dark: false, sea: '#7EC8F2', land: '#FFFFFF', water: '#7EC8F2', river: '#3FA7E0', green: ['#BDEBA6', '#B0E695', '#8ED97B', '#BDEBA6', '#E4F2B8', '#C2E6AC', '#FFEBA8', '#AEE3CF', '#A4E088', '#94D679'],
      rail: '#5B6472', railDash: '#FFFFFF', subway: '#8A3FC2', admin4: '#8A4FC0', admin7: '#B08AD8', place: ['#111827', '#0B1220', '#111827', '#1F2937', '#374151', '#374151', '#4B5563'], station: '#0B57D0', landmark: '#8A4B00', halo: '#FFFFFF',
      casing: '#94A3B8', arrow: '#334155', roadLabel: '#1F2937', building: '#D5DAE3', bld: ['#E1E6EE', '#BCC5D3', '#EEF1F6', '#C6CFDB'], bld3d: ['#A9B4C4', '#6F7C90', '#E7ECF3', '#C2CBD8'],
      roads: msRoads('#F4511E', '#FB8C00', '#FFC107', '#FFE46B', '#F8FAFC', '#F1F4F8', { footway: '#F48A8A', path: '#9C8F82', cycleway: '#1E88E5', ferry: '#0288D1' }) },
    retro: { label: '復古', dark: false, sea: '#B7CFC4', land: '#F1E4C8', water: '#B7CFC4', river: '#8FB3A6', green: ['#D3D3A0', '#CCCE96', '#B3BD82', '#D3D3A0', '#E5DBAE', '#C9CBA0', '#EBD49C', '#BFCDB0', '#C5CA8C', '#BAC181'],
      rail: '#7D6A55', railDash: '#F6ECD6', subway: '#8A5A78', admin4: '#9A6B52', admin7: '#BF9C80', place: ['#4A3423', '#3E2A1B', '#4A3423', '#5A4330', '#6A513B', '#705640', '#785D46'], station: '#34597A', landmark: '#83401F', halo: '#F8EFDB',
      casing: '#C8B088', arrow: '#7D6A55', roadLabel: '#5A4330', building: '#DDC9A2', bld: ['#E4D3B0', '#C9B185', '#ECDFC2', '#D3BE96'], bld3d: ['#B79F75', '#86704D', '#E8DABA', '#CDB88F'],
      roads: msRoads('#C8683C', '#D58A50', '#E2AF68', '#ECCB8E', '#FBF4E2', '#FBF4E2', { busway: '#B9C8C6', track: '#A9835A', pedestrian: '#E9DCC0', footway: '#C98872', path: '#A08A6C', steps: '#B9694F', cycleway: '#6E95A8', bridleway: '#A08A6C', corridor: '#D8C8A8', ferry: '#6F9C95', pier_link: '#A79A80' }) },
    dark: { label: '深色', dark: true, sea: '#0F2B3A', land: '#1B1E24', water: '#123448', river: '#1D4A63', green: ['#20321F', '#1E3322', '#1A2E1F', '#20321F', '#252A1E', '#212C22', '#2E2A1E', '#1C2E2A', '#1F3420', '#1A2F1E'],
      rail: '#6C717A', railDash: '#2A2F38', subway: '#9C7CD0', admin4: '#7E6A99', admin7: '#5C5070', place: ['#E3E6EA', '#E8EAED', '#D6D9DE', '#C4C9D0', '#AEB4BC', '#9AA0A6', '#8A9097'], station: '#8AB4F8', landmark: '#D9B97A', halo: '#151922',
      casing: '#232833', arrow: '#9AA0A6', roadLabel: '#C4C9D0', building: '#2E343F', bld: ['#2B303B', '#3A404C', '#262A33', '#343A45'], bld3d: ['#4A4F5A', '#5F6470', '#3A3F49', '#2F343D'],
      roads: { motorway: '#C98A2B', trunk: '#B9772F', primary: '#8F7A3A', secondary: '#6F6A48', tertiary: '#4A5263', motorway_link: '#A8752B', trunk_link: '#9A6630', primary_link: '#7A6A36', secondary_link: '#5F5C44', tertiary_link: '#434B5A', unclassified: '#424A59', residential: '#3D4452', road: '#3D4452',
        living_street: '#363C48', busway: '#2F4A6E', service: '#343A46', track: '#5B4A36', escape: '#3D4452', pedestrian: '#3A404C', footway: '#7A4A4A', path: '#5A5550', steps: '#8A4646', cycleway: '#3A5F8F', bridleway: '#5A5550', corridor: '#444A55', ferry: '#3B7FA3', pier_link: '#4A5260', default: '#3D4452' } },
    midnight: { label: '午夜藍', dark: true, sea: '#071426', land: '#0F2038', water: '#0A1A30', river: '#1B4468', green: ['#12302F', '#133332', '#0F2D2E', '#12302F', '#1A2F33', '#143034', '#242F33', '#11313A', '#12342F', '#102F2C'],
      rail: '#5F7899', railDash: '#13263F', subway: '#8F86E8', admin4: '#6C78B8', admin7: '#44537F', place: ['#DCE8F8', '#E6F0FC', '#D0DFF2', '#B9CCE4', '#A2B8D4', '#93AAC8', '#869EBD'], station: '#7CC4FF', landmark: '#E2C48A', halo: '#0A182B',
      casing: '#0A182B', arrow: '#93AAC8', roadLabel: '#B9CCE4', building: '#1B3352', bld: ['#182E4B', '#28456B', '#152842', '#213B5D'], bld3d: ['#2C4A72', '#3E608D', '#213A5B', '#182E4B'],
      roads: msRoads('#3E8ED0', '#377FB9', '#326C9C', '#2D5C85', '#294E70', '#22415F', msDarkMinor('#2B5680', '#1D3853', '#3A5270', '#2F6E9C')) },
    contrast: { label: '高對比', dark: true, sea: '#001B3D', land: '#000000', water: '#00224D', river: '#2F7FD0', green: ['#06240A', '#06280B', '#052108', '#06240A', '#12200A', '#0A220D', '#231D05', '#05231C', '#07290B', '#052508'],
      rail: '#BDBDBD', railDash: '#000000', subway: '#D29BFF', admin4: '#E08BFF', admin7: '#9A6BB5', place: ['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#F1F1F1', '#E4E4E4', '#D9D9D9'], station: '#7FD0FF', landmark: '#FFD36B', halo: '#000000',
      casing: '#000000', arrow: '#FFFFFF', roadLabel: '#FFFFFF', building: '#262626', bld: ['#1F1F1F', '#4D4D4D', '#171717', '#333333'], bld3d: ['#3A3A3A', '#6B6B6B', '#2B2B2B', '#1F1F1F'],
      roads: msRoads('#FF9100', '#FFB300', '#FFE000', '#D9CF6A', '#A8A8A8', '#7C7C7C', msDarkMinor('#4FA0FF', '#5E5E5E', '#B06A6A', '#33B5FF')) }
  };
  const MAP_STYLE_NAMES = Object.keys(MAP_STYLES);
  function mapStyleOf(name, dark = false) { return (name && Object.prototype.hasOwnProperty.call(MAP_STYLES, name) && MAP_STYLES[name]) || (dark ? MAP_STYLES.dark : MAP_STYLES.standard); }
  const MARKER_PRESETS = {
    pin: ['#D93025', '地點', null], from: ['#16803C', '起點'], to: ['#D32F2F', '終點', 'flag'], via: ['#7B4FC9', '途經點', 'more'], home: ['#1558C8', '家'], work: ['#5B4BB7', '公司'], star: ['#B26A00', '收藏'],
    food: ['#D4570A', '餐飲'], cafe: ['#8A5A35', '咖啡'], store: ['#0F7F8C', '商店'], cart: ['#0B7A6B', '賣場'], fuel: ['#B4540A', '加油站'], charge: ['#1B8043', '充電站'], parking: ['#1967D2', '停車場'], bank: ['#4A5A70', '銀行'],
    health: ['#C5283D', '醫療'], pill: ['#B3337A', '藥局'], bed: ['#7A4BB5', '住宿'], camera: ['#A34700', '景點'], park: ['#2E7D32', '公園'], school: ['#6D4C41', '學校'], temple: ['#A63A1E', '廟宇'], toilet: ['#3F6C8A', '廁所'],
    bus: ['#16803C', '公車'], metro: ['#1A5FB4', '捷運'], train: ['#34495E', '火車'], transit: ['#1A5FB4', '車站'], bike: ['#8A6D00', '自行車'], car: ['#1967D2', '汽車'], moto: ['#0F7F8C', '機車'], heavy: ['#8A2BB0', '重機'], warn: ['#B26A00', '注意'],
    taxi: ['#9A6B00', '計程車'], truck: ['#0B7A6B', '貨車'], coach: ['#C2410C', '客運'], tram: ['#0E7490', '輕軌'], hsr: ['#C2410C', '高鐵'], ferry: ['#1E6091', '渡輪', 't_ferry'], plane: ['#4361EE', '機場'], gondola: ['#7C3AED', '纜車'],
    scooter: ['#00796B', '電動滑板車'], walk: ['#2E7D32', '步行'], wheelchair: ['#1558C8', '無障礙'], police: ['#1F4E9E', '警察'], ambulance: ['#C5283D', '急救'], firetruck: ['#B3261E', '消防'], port: ['#1E6091', '港口']
  };
  const markerGlyphName = k => (MARKER_PRESETS[k] ? (MARKER_PRESETS[k][2] === undefined ? k : MARKER_PRESETS[k][2]) : null);
  const MARKER_SHAPES = { pin: '水滴', bubble: '圓角方塊', pushpin: '圖釘', circle: '圓形', square: '方形', flag: '旗子', dot: '圓點', pill: '文字膠囊' };
  const mkEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mkTextW = s => [...String(s)].reduce((w, c) => w + (c.charCodeAt(0) > 0x2e7f ? 13 : 7.6), 0);
  const MK_SHAPE = {
    pin: { d: 'M0 0C-3-6.5-15-15-15-27a15 15 0 1 1 30 0C15-15 3-6.5 0 0z', c: [0, -27], g: 17, box: [-17, -44, 17, 3], hi: 'M-11.5-29a11.5 11.5 0 0 1 9-9.4' },
    bubble: { d: 'M0 0l-5.5-7H-10a6 6 0 0 1-6-6v-19a6 6 0 0 1 6-6h20a6 6 0 0 1 6 6v19a6 6 0 0 1-6 6H5.5z', c: [0, -22.5], g: 19, box: [-18, -40, 18, 3], hi: 'M-12.5-29v-2.5a3.2 3.2 0 0 1 3.2-3.2H-4' },
    pushpin: { d: 'M14-30a14 14 0 1 1-28 0a14 14 0 1 1 28 0z', c: [0, -30], g: 16, box: [-16, -46, 16, 4], hi: 'M-10.5-31.5a10.6 10.6 0 0 1 8-8.8', stem: true },
    circle: { d: 'M14 0a14 14 0 1 1-28 0a14 14 0 1 1 28 0z', c: [0, 0], g: 16, box: [-16, -16, 16, 16], hi: 'M-10.5-1.5a10.6 10.6 0 0 1 8-8.8' },
    square: { d: 'M-8-14H8a6 6 0 0 1 6 6V8a6 6 0 0 1-6 6H-8a6 6 0 0 1-6-6V-8a6 6 0 0 1 6-6z', c: [0, 0], g: 17, box: [-16, -16, 16, 16], hi: 'M-10.6-5v-2.4a3.2 3.2 0 0 1 3.2-3.2H-3' },
    flag: { d: 'M0-42H27l-5 9.5 5 9.5H0z', c: [11.5, -32.5], g: 14, box: [-5, -45, 30, 4], pole: true },
    dot: { d: 'M7 0a7 7 0 1 1-14 0a7 7 0 1 1 14 0z', c: [0, 0], g: 0, box: [-10, -10, 10, 10] }
  };
  function markerSvg(o = {}) {
    const preset = Object.prototype.hasOwnProperty.call(MARKER_PRESETS, o.preset) ? o.preset : 'pin', color = mkEsc(o.color || MARKER_PRESETS[preset][0]), ink = mkEsc(o.glyphColor || '#FFFFFF'), k = (+o.scale || 1) * (o.selected ? 1.22 : 1), label = o.label == null ? '' : String(o.label);
    let S, h = '';
    if (o.shape === 'pill') { const w = Math.max(30, mkTextW(label || MARKER_PRESETS[preset][1]) + (o.glyph ? 34 : 20)) / 2; S = { d: `M0 0l-5-6.5H${-w + 12}a12 12 0 0 1 0-24H${w - 12}a12 12 0 0 1 0 24H5z`, box: [-w - 2, -33, w + 2, 3], w }; }
    else S = MK_SHAPE[o.shape] || MK_SHAPE.pin;
    const flat = o.shape === 'circle' || o.shape === 'square' || o.shape === 'dot';
    if (!flat) h += '<ellipse cx="0" cy="0" rx="6.5" ry="2.4" fill="#000" fill-opacity=".22"/>';
    if (S.stem) h += `<path d="M0 0V-17" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M0 0V-17" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/>`;
    if (S.pole) h += '<path d="M0 0V-42" stroke="#fff" stroke-width="5.5" stroke-linecap="round"/><path d="M0 0V-42" stroke="#334155" stroke-width="3" stroke-linecap="round"/>';
    if (o.selected) h += `<path d="${S.d}" fill="none" stroke="${color}" stroke-opacity=".35" stroke-width="9" stroke-linejoin="round"/>`;
    h += `<path class="mk-body" d="${S.d}" fill="${color}" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" paint-order="stroke"/>`;
    if (S.hi) h += `<path d="${S.hi}" fill="none" stroke="#fff" stroke-opacity=".38" stroke-width="2" stroke-linecap="round"/>`;
    if (o.shape === 'pill') {
      const tx = o.glyph ? 8 : 0; h += `<text x="${tx}" y="-13.8" text-anchor="middle" font-size="13" font-weight="700" fill="${mkEsc(o.labelColor || ink)}">${mkEsc(label || MARKER_PRESETS[preset][1])}</text>`;
      if (o.glyph) h += mkGlyph(o.glyph, -S.w + 14, -18.5, 14, ink);
    } else if (label && S.g) h += `<text x="${S.c[0]}" y="${S.c[1] + (label.length > 2 ? 3.8 : 5)}" text-anchor="middle" font-size="${label.length > 2 ? 11 : 14}" font-weight="700" fill="${mkEsc(o.labelColor || ink)}">${mkEsc(label)}</text>`;
    else if (o.glyph && S.g) h += mkGlyph(o.glyph, S.c[0], S.c[1], S.g, ink);
    else if (S.g) h += `<circle cx="${S.c[0]}" cy="${S.c[1]}" r="5" fill="${ink}" fill-opacity=".92"/>`;
    return { svg: k === 1 ? h : `<g transform="scale(${k.toFixed(3)})">${h}</g>`, box: S.box.map(v => v * k), anchorTop: -S.box[1] * k };
  }
  function mkGlyph(d, cx, cy, size, ink) { const s = size / 24; return `<path d="${mkEsc(d)}" transform="translate(${(cx - size / 2).toFixed(2)} ${(cy - size / 2).toFixed(2)}) scale(${s.toFixed(3)})" fill="none" stroke="${ink}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`; }
  function markerHtml(o) {
    const m = markerSvg(o), [l, t, r, b] = m.box, w = Math.ceil(r - l), h = Math.ceil(b - t);
    return { html: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${l} ${t} ${w} ${h}" font-family="system-ui,sans-serif">${m.svg}</svg>`, w, h, ax: -l, ay: -t, anchorTop: m.anchorTop };
  }
  const vhN = n => String(+n.toFixed(2)), vhP = (...a) => a.map(x => (typeof x === 'number' ? vhN(x) : x)).join(' ');
  const vhRect = (x, y, w, h, r) => vhP('M', x + r, y, 'L', x + w - r, y, 'Q', x + w, y, x + w, y + r, 'L', x + w, y + h - r, 'Q', x + w, y + h, x + w - r, y + h, 'L', x + r, y + h, 'Q', x, y + h, x, y + h - r, 'L', x, y + r, 'Q', x, y, x + r, y, 'Z');
  const vhOval = (x, y, a, b = a) => { const p = a * 0.5523, q = b * 0.5523; return vhP('M', x, y - b, 'C', x + p, y - b, x + a, y - q, x + a, y, 'C', x + a, y + q, x + p, y + b, x, y + b, 'C', x - p, y + b, x - a, y + q, x - a, y, 'C', x - a, y - q, x - p, y - b, x, y - b, 'Z'); };
  const VEHICLE_INK = { glass: '#22303F', shade: '#00000030', shine: '#FFFFFF40', light: '#FFFFFF', lamp: '#FFE08A', tail: '#FF6B6B', dark: '#27313D', red: '#E5383B', blue: '#2F7BFF', skin: '#F2C9A1', suit: '#33475B' };
  const vhWheels = (x, w, ys) => ys.flatMap(y => [[vhRect(x - 1.6, y, 4, 7, 1.4), 'dark', 1], [vhRect(x + w - 2.4, y, 4, 7, 1.4), 'dark', 1]]);
  const vhCar = extra => [...vhWheels(14, 20, [9, 32]), [vhRect(14, 4, 20, 40, 7), 'body', 1], ['M 16.6 17 Q 24 12.6 31.4 17 L 29.4 22.6 L 18.6 22.6 Z', 'glass'], ['M 18.8 34 L 29.2 34 L 31 38.6 Q 24 40.8 17 38.6 Z', 'glass'], [vhRect(18.4, 23.4, 11.2, 9.8, 2), 'shine'], [vhRect(15.6, 4.8, 4.4, 2.6, 1.2), 'lamp'], [vhRect(28, 4.8, 4.4, 2.6, 1.2), 'lamp'], [vhRect(15.6, 41.4, 4.4, 1.8, 0.8), 'tail'], [vhRect(28, 41.4, 4.4, 1.8, 0.8), 'tail'], ...extra];
  const vhBus = extra => [...vhWheels(13, 22, [8, 34]), [vhRect(13, 2, 22, 44, 4.5), 'body', 1], ['M 15 8.4 Q 24 4.4 33 8.4 L 32 12 L 16 12 Z', 'glass'], [vhRect(16.5, 15, 15, 27, 2), 'shine'], [vhRect(14.6, 2.8, 4.4, 2.2, 1), 'lamp'], [vhRect(29, 2.8, 4.4, 2.2, 1), 'lamp'], ...extra];
  const vhRail = extra => [[vhRect(14.5, 1.5, 19, 45, 4), 'body', 1], ['M 16.6 8.6 Q 24 4 31.4 8.6 L 30.6 12.4 L 17.4 12.4 Z', 'glass'], ...extra];
  const vhTruck = extra => [...vhWheels(13.4, 21.2, [5.5, 30, 37.5]), [vhRect(15, 2.5, 18, 13, 4), 'body', 1], ['M 17 8 Q 24 4.6 31 8 L 30.4 11.4 L 17.6 11.4 Z', 'glass'], ...extra];
  const vhRider = (w, hw, wheel) => [[vhRect(24 - wheel / 2, 2.5, wheel, 12, wheel / 2), 'dark', 1], [vhRect(24 - wheel / 2, 33.5, wheel, 12, wheel / 2), 'dark', 1], [vhRect(24 - w / 2, 9.5, w, 30, w / 2), 'body', 1], [vhRect(24 - hw / 2, 12, hw, 3.2, 1.6), 'dark', 1],
    ['M 15.4 28 C 15.4 22 19 20.6 24 20.6 C 29 20.6 32.6 22 32.6 28 C 32.6 31 29 32 24 32 C 19 32 15.4 31 15.4 28 Z', 'suit', 1], [vhOval(24, 24.6, 5.4, 5.8), 'light', 1], ['M 19.6 22.6 Q 24 17.8 28.4 22.6 Q 24 21 19.6 22.6 Z', 'glass'], [vhOval(24, 6, 1.7), 'lamp']];
  const VEHICLE_ICONS = {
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
  const vehicleOf = k => (Object.prototype.hasOwnProperty.call(VEHICLE_ICONS, k) ? VEHICLE_ICONS[k] : VEHICLE_ICONS.arrow);
  const vehicleForMode = m => (['car', 'moto', 'heavy', 'bike', 'walk'].includes(m) ? m : 'arrow');
  const vhEsc = s => String(s).replace(/[^#\w(),.% -]/g, '');
  function vehicleSvg({ vehicle = 'car', color = '', rotation = 0, size = 48 } = {}) {
    const v = vehicleOf(vehicle), body = vhEsc(color || v.color), k = (+size || 48) / 48, r = +rotation || 0, ink = c => (c === 'body' ? body : VEHICLE_INK[c]);
    const paint = c => { const x = ink(c); return x.length === 9 ? `fill="${x.slice(0, 7)}" fill-opacity="${(parseInt(x.slice(7), 16) / 255).toFixed(2)}"` : `fill="${x}"`; };
    const sil = v.shapes.filter(s => s[2]).map(s => s[0]).join(' ');
    return `<g transform="rotate(${r.toFixed(1)}) scale(${k.toFixed(3)}) translate(-24 -24)"><path d="${sil}" fill="#000" fill-opacity=".22" stroke="#000" stroke-opacity=".10" stroke-width="6" stroke-linejoin="round" transform="translate(0 1.2)"/><path d="${sil}" fill="#fff" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>${v.shapes.map(s => `<path d="${s[0]}" ${paint(s[1])}/>`).join('')}</g>`;
  }
  function vehicleHtml(o = {}) { const s = Math.ceil((+o.size || 48) * 1.5); return { html: `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="${-s / 2} ${-s / 2} ${s} ${s}" aria-hidden="true">${vehicleSvg(o)}</svg>`, w: s, h: s, ax: s / 2, ay: s / 2, anchorTop: (+o.size || 48) / 2 }; }
  const MARKER_GLYPHS = { from: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 11.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1z',
    flag: 'M6 21V4M6 4h11l-2 4 2 4H6',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    home: 'M4 11 12 4l8 7M6 10v10h12V10M10 20v-5h4v5',
    work: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
    star: 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z',
    food: 'M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M16 3c-2 0-3 2.5-3 6h3v12M16 3v18',
    cafe: 'M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3',
    store: 'M4 9l1.5-5h13L20 9M4 9h16M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5 11v9h14v-9M10 20v-5h4v5',
    cart: 'M3 4h2l2.4 11h10.2L20 7H6.2M9 20a1 1 0 1 0 0-.01M17 20a1 1 0 1 0 0-.01',
    fuel: 'M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h14M5 10h10M15 8l3 3v6a1.5 1.5 0 0 0 3 0V9l-3-3',
    charge: 'M13 2 5 13.5h6L10 22l9-12h-6.5z',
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
    bus: 'M7 3h10a2 2 0 0 1 2 2v12H5V5a2 2 0 0 1 2-2zM5 11h14M8 17v3M16 17v3M8.5 14h.01M15.5 14h.01',
    metro: 'M8 3h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM5 10h14M12 3v7M7 21l2-4M17 21l-2-4M8.5 13.5h.01M15.5 13.5h.01',
    train: 'M12 3c4 0 6 2.5 6.5 7l.5 4a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3l.5-4C6 5.5 8 3 12 3zM7 10h10M7 21l2-4M17 21l-2-4M12 13.5h.01',
    transit: 'M7 3h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM5 11h14M8 21l2-4M16 21l-2-4M8.5 14h.01M15.5 14h.01',
    bike: 'M5.5 17a3.5 3.5 0 1 0 0-.01M18.5 17a3.5 3.5 0 1 0 0-.01M5.5 17 9 9h6l3.5 8M9 9l3 8h-6.5M14 6h2',
    car: 'M5 16V11l2-5h10l2 5v5M5 16h14M5 16v2M19 16v2M7.5 13.5h.01M16.5 13.5h.01M5 11h14',
    moto: 'M5 17a3 3 0 1 0 0-.01M19 17a3 3 0 1 0 0-.01M5 17l4-7h5l2 4h3M12 10l-1-3h3',
    heavy: 'M5 16a3.5 3.5 0 1 0 0-.01M19 16a3.5 3.5 0 1 0 0-.01M5 16l3-5h4l2 2h3l2 3M8 11l1-3h4l3 3M16 8l2 0',
    warn: 'M12 3 2.5 20h19L12 3zM12 10v4.5M12 17.2v.3',
    taxi: 'M5 17V12l2-5h10l2 5v5M5 17h14M5 17v2M19 17v2M7.5 14.5h.01M16.5 14.5h.01M5 12h14M10 7V4h4v3',
    truck: 'M2 6h11v11H2zM13 10h4.5l3.5 4v3h-8M6.5 19.5a2 2 0 1 0 0-.01M17 19.5a2 2 0 1 0 0-.01',
    coach: 'M3 6h16a2 2 0 0 1 2 2v9H3zM3 12h18M8 6v6M13 6v6M6.5 19.5a1.5 1.5 0 1 0 0-.01M17 19.5a1.5 1.5 0 1 0 0-.01',
    tram: 'M8 2h8M12 2v4M8 6h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM6 11h12M9 14h.01M15 14h.01M8 21l2-4M16 21l-2-4',
    hsr: 'M3 7h9c5 0 9 4 9 7a3 3 0 0 1-3 3H3M3 12h7l1-5M14 8v4h5M3 20.5h18',
    t_ferry: 'M3 17c2 2 4 2 6 0s4-2 6 0 4 2 6 0M5 14l1-5h12l1 5M12 4v5',
    plane: 'M12 3v18M12 9 3 14v2l9-2.5L21 16v-2l-9-5M9 21l3-2 3 2',
    gondola: 'M3 6 21 3M12 4.5V9M6 9h12v7a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3zM6 13.5h12M12 9v4.5',
    scooter: 'M6.5 19a2 2 0 1 0 0-.01M18.5 19a2 2 0 1 0 0-.01M8.5 19h6c0-3 1.5-4.5 4-5L16 4h-3',
    walk: 'M13 4.5a1.5 1.5 0 1 0 0-.01M10 21l2-6 3 3v3M9 12l2-4 3 1 2 3M12 15l-1-4',
    wheelchair: 'M10 4.5a1.2 1.2 0 1 0 0-.01M10 7.5v6h5.5l2.5 5.5 2-.8M10 10h4.5M7.5 11.5a5 5 0 1 0 6.8 5.8',
    police: 'M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6zM12 8l1.2 2.5 2.8.3-2 1.9.5 2.8-2.5-1.4-2.5 1.4.5-2.8-2-1.9 2.8-.3z',
    ambulance: 'M2 7h11v10H2zM13 10h4.5l3.5 4v3h-8M7.5 9.5v5M5 12h5M6.5 19.5a2 2 0 1 0 0-.01M17 19.5a2 2 0 1 0 0-.01',
    firetruck: 'M2 10h11v7H2zM13 10h4.5l3.5 4v3h-8M2 6l11-2M2 8.5l11-2M5 5.5v2.5M9 4.7v2.5M6.5 19.5a2 2 0 1 0 0-.01M17 19.5a2 2 0 1 0 0-.01',
    port: 'M12 7.5a2 2 0 1 0 0-.01M12 9.5V21M8 12h8M4 14c0 4 3.5 7 8 7s8-3 8-7M4 14l-1.5 2M4 14l2 1.5M20 14l1.5 2M20 14l-2 1.5' };
  /* @end:map-styles */
  // 道路寬度（像素；乘上縮放係數）
  const ROAD_W = { motorway: 3.2, trunk: 2.8, primary: 2.4, secondary: 2, tertiary: 1.8, motorway_link: 1.6, trunk_link: 1.5, primary_link: 1.4, secondary_link: 1.3, tertiary_link: 1.2, unclassified: 1.4, residential: 1.3, road: 1.2, living_street: 1.2, busway: 1.2, service: 0.9, escape: 0.9, track: 0.9, pedestrian: 1, footway: 0.7, path: 0.7, cycleway: 0.8, steps: 0.8, ferry: 1 };
  // mapStyle：樣式名稱，或 { base: 'clean', land: '#fff', roads: { motorway: '#f00' } }（以 base 為底，只改給的顏色）
  function resolveStyle(o) {
    const v = o.mapStyle, custom = v && typeof v === 'object', name = custom ? v.base : v && v !== 'auto' ? v : null, base = mapStyleOf(name, o.theme === 'dark' || (o.theme === 'auto' && !!global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches));
    return custom ? { ...base, ...v, green: Array.isArray(v.green) ? base.green.map((c, i) => v.green[i] || c) : typeof v.green === 'string' ? base.green.map(() => v.green) : base.green, place: Array.isArray(v.place) ? base.place.map((c, i) => v.place[i] || c) : base.place, roads: { ...base.roads, ...v.roads } } : base;
  }
  const ORDER = ['path', 'footway', 'steps', 'cycleway', 'track', 'service', 'pedestrian', 'living_street', 'road', 'residential', 'unclassified', 'busway', 'tertiary_link', 'secondary_link', 'primary_link', 'trunk_link', 'motorway_link', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway', 'ferry'];
  const TRAFFIC = { 1: '#1E8E3E', 2: '#F9AB00', 3: '#D93025', '-1': '#3C4043' };

  // ---------- 圖磚（解碼成圖磚內 0～256 像素座標的 Path2D，畫的時候只換 transform）----------
  class TileStore {
    constructor(base, onLoad) { this.base = base; this.onLoad = onLoad; this.road = new globalThis.Map(); this.bm = new globalThis.Map(); this.inflight = new Set(); this.ver = ''; this.max = 300; }
    key(k, z, x, y) { return k + z + '/' + x + '/' + y; }
    get(kind, z, x, y) { const m = kind === 'r' ? this.road : this.bm, k = this.key(kind, z, x, y), t = m.get(k); if (t) return t; this.fetch(kind, z, x, y); return null; }
    fetch(kind, z, x, y) {
      const k = this.key(kind, z, x, y); if (this.inflight.has(k) || this.inflight.size > 16) return; this.inflight.add(k);
      fetch(`${this.base}/api/v1/osm/${kind === 'r' ? 'tiles' : 'base'}/${z}/${x}/${y}.json?v=${encodeURIComponent(this.ver)}`)
        .then(r => (r.ok ? r.json() : null)).then(j => { if (!j) return; const t = kind === 'r' ? this.decodeRoad(j.data || j, z, x, y) : this.decodeBase(j.data || j, z, x, y); const m = kind === 'r' ? this.road : this.bm; m.set(k, t); if (m.size > this.max) m.delete(m.keys().next().value); this.onLoad(); })
        .catch(() => {}).finally(() => this.inflight.delete(k));
    }
    // 道路圖磚：座標是 bbox 內的線性經緯度、差分編碼 → 換成 Web Mercator 的圖磚像素
    decodeRoad(t, z, x, y) {
      const [w, s, e, n] = t.bbox, X = t.extent || EXT, kx = (e - w) / X, ky = (n - s) / X, S = 2 ** z, ox = x * T / S, oy = y * T / S, paths = {}, names = [];
      for (const [hi, ni, , c] of t.roads) {
        const hw = t.hw[hi], p = paths[hw] || (paths[hw] = new Path2D()); let px = 0, py = 0, best = null, bl = 0, lx = 0, ly = 0;
        for (let i = 0; i < c.length / 2; i++) { if (!i) { px = c[0]; py = c[1]; } else { px += c[2 * i]; py += c[2 * i + 1]; } const lon = w + px * kx, lat = n - py * ky, tx = (projX(lon) - ox) * S, ty = (projY(lat) - oy) * S;
          if (i) { p.lineTo(tx, ty); const L = Math.hypot(tx - lx, ty - ly); if (L > bl) { bl = L; best = [(tx + lx) / 2, (ty + ly) / 2]; } } else p.moveTo(tx, ty); lx = tx; ly = ty; }
        if (ni && best) names.push({ x: best[0], y: best[1], len: bl, text: t.names[ni - 1] });
      }
      return { z, x, y, paths, names };
    }
    // 底圖圖磚：座標已經是 Web Mercator 的圖磚座標（0～4096）
    decodeBase(t, z, x, y) {
      const k = T / EXT, poly = rings => { const p = new Path2D(); for (const r of rings) { for (let i = 0; i < r.length; i += 2) (i ? p.lineTo : p.moveTo).call(p, r[i] * k, r[i + 1] * k); p.closePath(); } return p; };
      const lines = rs => { const p = new Path2D(); for (const r of rs) for (let i = 0; i < r.length; i += 2) (i ? p.lineTo : p.moveTo).call(p, r[i] * k, r[i + 1] * k); return p; };
      const green = {}; for (const [s, r] of t.green) (green[s] = green[s] || []).push(r);
      const rail = [], metro = {}; for (const [s, tun, col, r] of t.rail) { if (s >= 3 || col) { const kk = (col || '') + '|' + (tun ? 1 : 0); (metro[kk] = metro[kk] || []).push(r); } else rail.push(r); }
      return { z, x, y, hasLand: t.land.length > 0, land: poly(t.land), water: poly(t.water), green: Object.fromEntries(Object.entries(green).map(([s, r]) => [s, poly(r)])), river: lines(t.river.map(r => r[1])),
        admin4: lines(t.admin.filter(a => a[0] <= 4).map(a => a[1])), admin7: lines(t.admin.filter(a => a[0] > 4).map(a => a[1])), rail: lines(rail), metro: Object.fromEntries(Object.entries(metro).map(([kk, r]) => [kk, lines(r)])),
        labels: t.labels.map(([lx, ly, name, kind, sub, rank]) => ({ x: lx * k, y: ly * k, name, kind, sub, rank })) };
    }
  }

  // 車站：彩色圓底＋白色圖案（與網頁版相同）
  const stationPath = {};
  function drawStation(ctx, x, y, kind) {
    const g = stationPath[kind] || (stationPath[kind] = new Path2D(MARKER_GLYPHS[kind])), t = ctx.getTransform();
    ctx.beginPath(); ctx.arc(x, y, 7.6, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.beginPath(); ctx.arc(x, y, 6.4, 0, 7); ctx.fillStyle = MARKER_PRESETS[kind][0]; ctx.fill();
    ctx.translate(x - 4, y - 4); ctx.scale(1 / 3, 1 / 3); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.stroke(g); ctx.setTransform(t);
  }
  // ---------- 地圖 ----------
  let MAP_ID = 0;
  class Map extends MVCObject {
    constructor(div, opts = {}) {
      super(); if (!div) throw new Error('taiwantong.maps.Map：需要一個容器元素');
      opts = Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined && v !== null));   // 沒給（undefined／null）的選項用預設值
      this._div = div; this._id = ++MAP_ID; this._ov = new Set(); this._o = { zoomControl: true, clickableIcons: true, gestureHandling: 'auto', disableDefaultUI: false, minZoom: ZMIN, maxZoom: ZMAX, theme: 'light', apiBase: DEFAULT_BASE, traffic: false, ...opts };
      const c = LL(opts.center) || new LatLng(23.7, 121); this._cx = projX(c.lng()); this._cy = projY(c.lat()); this._z = Math.max(this._o.minZoom, Math.min(this._o.maxZoom, opts.zoom ?? 8));
      if (!div.style.position && (typeof getComputedStyle !== 'function' || getComputedStyle(div).position === 'static')) div.style.position = 'relative';   // 頁面的 CSS 已經定位（absolute／fixed）就不改
      div.style.overflow = 'hidden'; div.style.touchAction = 'none'; div.style.userSelect = 'none';
      this._cv = document.createElement('canvas'); Object.assign(this._cv.style, { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' }); div.appendChild(this._cv);
      this._pane = document.createElement('div'); Object.assign(this._pane.style, { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', pointerEvents: 'none' }); div.appendChild(this._pane);
      this._float = document.createElement('div'); Object.assign(this._float.style, { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', pointerEvents: 'none' }); div.appendChild(this._float);
      const at = document.createElement('div'); at.innerHTML = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" style="color:inherit">OpenStreetMap</a> contributors・台灣通'; Object.assign(at.style, { position: 'absolute', right: '4px', bottom: '2px', font: '10px sans-serif', color: '#555', background: 'rgba(255,255,255,.75)', padding: '1px 4px', borderRadius: '3px', pointerEvents: 'auto' }); div.appendChild(at); this._attr = at; if (!this._o.mapStyle && opts.mapTypeId && opts.mapTypeId !== 'roadmap') this._o.mapStyle = opts.mapTypeId; this._restyle();
      this._tiles = new TileStore(this._o.apiBase, () => this._dirty());
      this._controls(); this._gestures(); this._resize();
      if (typeof ResizeObserver !== 'undefined') { this._ro = new ResizeObserver(() => this._resize()); this._ro.observe(div); } else global.addEventListener('resize', () => this._resize());
      fetch(`${this._o.apiBase}/api/v1/health`).then(r => r.json()).then(j => { const o = j.data && j.data.osm; if (o) { this._tiles.ver = (o.version || '') + '|' + ((o.basemap && o.basemap.version) || ''); this._dirty(); } }).catch(() => {});
      if (this._o.traffic) new TrafficLayer().setMap(this);
    }
    // --- 相機 ---
    getCenter() { return new LatLng(unY(this._cy), unX(this._cx)); }
    setCenter(c) { c = LL(c); if (!c) return; this._cx = projX(c.lng()); this._cy = projY(c.lat()); this._changed(true, false); }
    getZoom() { return this._z; }
    setZoom(z) { z = Math.max(this._o.minZoom, Math.min(this._o.maxZoom, +z)); if (z === this._z) return; this._z = z; this._changed(false, true); }
    panTo(c) { c = LL(c); if (c) this._animate(projX(c.lng()), projY(c.lat()), this._z); }
    panBy(dx, dy) { const s = 2 ** this._z; this._animate(this._cx + dx / s, this._cy + dy / s, this._z); }
    fitBounds(b, padding) {
      b = b instanceof LatLngBounds ? b : new LatLngBounds(b); if (b.isEmpty()) return;
      const p = typeof padding === 'number' ? { top: padding, right: padding, bottom: padding, left: padding } : { top: 40, right: 40, bottom: 40, left: 40, ...(padding || {}) };
      const x0 = projX(b._w), x1 = projX(b._e), y0 = projY(b._n), y1 = projY(b._s), W = Math.max(1, this._W - p.left - p.right), H = Math.max(1, this._H - p.top - p.bottom);
      const z = Math.min(this._o.maxZoom, Math.max(this._o.minZoom, Math.log2(Math.min(W / Math.max(1e-9, x1 - x0), H / Math.max(1e-9, y1 - y0)))));
      const s = 2 ** z; this._z = z; this._cx = (x0 + x1) / 2 + (p.right - p.left) / 2 / s; this._cy = (y0 + y1) / 2 + (p.bottom - p.top) / 2 / s; this._changed(true, true);
    }
    panToBounds(b, padding) { this.fitBounds(b, padding); }
    getBounds() { const a = this._fromPx(0, this._H), b = this._fromPx(this._W, 0); return new LatLngBounds(a, b); }
    getDiv() { return this._div; }
    setOptions(o) { Object.assign(this._o, o || {}); if (o && o.center) this.setCenter(o.center); if (o && o.zoom != null) this.setZoom(o.zoom); if (o && 'zoomControl' in o) this._zc.style.display = o.zoomControl === false || this._o.disableDefaultUI ? 'none' : ''; if (o && ('mapStyle' in o || 'theme' in o)) this._restyle(); this._dirty(); }
    setMapStyle(v) { this.setOptions({ mapStyle: v }); } getMapStyle() { return this._o.mapStyle || 'auto'; }
    setMapTypeId(id) { this.setMapStyle(!id || id === 'roadmap' ? 'auto' : id); } getMapTypeId() { const v = this._o.mapStyle; return typeof v === 'string' && v !== 'auto' ? v : 'roadmap'; }
    _restyle() { this._style = resolveStyle(this._o); const d = this._style.dark; if (this._attr) Object.assign(this._attr.style, { color: d ? '#D6D9DE' : '#555', background: d ? 'rgba(15,20,28,.7)' : 'rgba(255,255,255,.75)' }); event.trigger(this, 'maptypeid_changed'); }
    getMapTypeId() { return 'roadmap'; } setMapTypeId() {}
    get controls() { return this._ctl || (this._ctl = {}); }
    // 經緯度 ↔ 容器像素（overlayView 的 getProjection 也用這個）
    _toPx(ll) { const s = 2 ** this._z; return [(projX(ll.lng()) - this._cx) * s + this._W / 2, (projY(ll.lat()) - this._cy) * s + this._H / 2]; }
    _fromPx(px, py) { const s = 2 ** this._z; return new LatLng(unY(this._cy + (py - this._H / 2) / s), unX(this._cx + (px - this._W / 2) / s)); }
    _changed(center, zoom) { if (zoom) event.trigger(this, 'zoom_changed'); if (center) event.trigger(this, 'center_changed'); event.trigger(this, 'bounds_changed'); this._dirty(); clearTimeout(this._idleT); this._idleT = setTimeout(() => event.trigger(this, 'idle'), 250); }
    _animate(cx, cy, z, ms = 300) {
      const x0 = this._cx, y0 = this._cy, z0 = this._z, t0 = performance.now(); cancelAnimationFrame(this._anim);
      const step = now => { const k = Math.min(1, (now - t0) / ms), e = 1 - (1 - k) ** 3; this._cx = x0 + (cx - x0) * e; this._cy = y0 + (cy - y0) * e; this._z = z0 + (z - z0) * e; this._changed(true, z !== z0); if (k < 1) this._anim = requestAnimationFrame(step); };
      this._anim = requestAnimationFrame(step);
    }
    _resize() { const r = this._div.getBoundingClientRect(), d = global.devicePixelRatio || 1; this._W = r.width || 300; this._H = r.height || 300; this._cv.width = Math.round(this._W * d); this._cv.height = Math.round(this._H * d); this._dpr = d; this._dirty(); event.trigger(this, 'resize'); }
    _dirty() { if (this._raf) return; this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw(); }); }
    // --- 繪圖 ---
    _draw() {
      const ctx = this._cv.getContext('2d'), P = this._style || (this._style = resolveStyle(this._o)), W = this._W, H = this._H, Z = this._z, s = 2 ** Z, d = this._dpr;
      ctx.setTransform(d, 0, 0, d, 0, 0); ctx.fillStyle = P.land; ctx.fillRect(0, 0, W, H);
      const zt = Math.max(ZMIN, Math.min(18, Math.floor(Z) - 1)), n = 2 ** zt, ts = T / n * s;   // 一張 zt 圖磚在畫面上的寬度（像素）
      const tx0 = Math.floor((this._cx - W / 2 / s) / T * n), tx1 = Math.floor((this._cx + W / 2 / s) / T * n), ty0 = Math.max(0, Math.floor((this._cy - H / 2 / s) / T * n)), ty1 = Math.min(n - 1, Math.floor((this._cy + H / 2 / s) / T * n));
      const tiles = []; for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) tiles.push([x, y]);
      const at = (x, y) => [(x * T / n - this._cx) * s + W / 2, (y * T / n - this._cy) * s + H / 2];
      // 找圖磚（沒有就用上一層代替）：回傳 [tile, 繪圖的 transform]
      const pick = kind => { const out = [], seen = new Set(); for (const [x, y] of tiles) { let t = this._tiles.get(kind, zt, x, y), dz = 0; while (!t && dz < 4 && zt - dz > ZMIN) { dz++; const k = kind + (zt - dz) + '/' + (x >> dz) + '/' + (y >> dz); t = (kind === 'r' ? this._tiles.road : this._tiles.bm).get(k); if (t && seen.has(k)) t = null, dz = 9; else if (t) seen.add(k); } if (t) { const [ox, oy] = at(t.x * 2 ** (zt - t.z), t.y * 2 ** (zt - t.z)); out.push([t, ox, oy, ts * 2 ** (zt - t.z) / T]); } } return out; };
      const B = pick('b'), R = pick('r'), lw = (k, px) => { ctx.lineWidth = px / k; };
      if (B.some(([t]) => t.hasLand)) { ctx.fillStyle = P.sea; ctx.fillRect(0, 0, W, H); }
      for (const [t, ox, oy, k] of B) { ctx.setTransform(d * k, 0, 0, d * k, d * ox, d * oy); ctx.fillStyle = P.land; ctx.fill(t.land); for (const g in t.green) { ctx.fillStyle = P.green[g] || P.green[0]; ctx.fill(t.green[g]); } ctx.fillStyle = P.water; ctx.fill(t.water); ctx.strokeStyle = P.river; lw(k, Math.max(0.8, Math.min(3, Z - 9))); ctx.stroke(t.river); ctx.setLineDash([4 / k, 3 / k]); ctx.strokeStyle = P.admin7; lw(k, 1); ctx.stroke(t.admin7); ctx.setLineDash([8 / k, 4 / k]); ctx.strokeStyle = P.admin4; lw(k, 1.8); ctx.stroke(t.admin4); ctx.setLineDash([]); }
      const zk = Math.max(0.6, Math.min(2.4, 0.55 + (Z - 10) * 0.2));
      for (const pass of [0, 1]) for (const hw of ORDER) for (const [t, ox, oy, k] of R) { const p = t.paths[hw]; if (!p) continue; const st = ROAD_W[hw] || 1; ctx.setTransform(d * k, 0, 0, d * k, d * ox, d * oy); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; if (pass === 0) { if (st < 1) continue; ctx.strokeStyle = P.casing; lw(k, st * zk + 1.4); } else { ctx.strokeStyle = P.roads[hw] || P.roads.default; lw(k, st * zk); } ctx.stroke(p); }
      const rw = Math.max(1.6, Math.min(4, (Z - 8) * 0.5));
      for (const [t, ox, oy, k] of B) { ctx.setTransform(d * k, 0, 0, d * k, d * ox, d * oy); ctx.strokeStyle = P.rail; lw(k, rw + 1); ctx.stroke(t.rail); ctx.setLineDash([6 / k, 6 / k]); ctx.strokeStyle = P.railDash; lw(k, rw - 0.6); ctx.stroke(t.rail); ctx.setLineDash([]); for (const kk in t.metro) { const [col, tun] = kk.split('|'); ctx.strokeStyle = col || P.subway; ctx.globalAlpha = tun === '1' ? 0.75 : 1; if (tun === '1') ctx.setLineDash([5 / k, 4 / k]); lw(k, rw); ctx.stroke(t.metro[kk]); ctx.setLineDash([]); ctx.globalAlpha = 1; } }
      ctx.setTransform(d, 0, 0, d, 0, 0);
      for (const o of [...this._ov].sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0))) if (o._drawCanvas) o._drawCanvas(ctx, this);
      this._labels(ctx, P, B, R, Z);
      for (const o of this._ov) if (o._place) o._place(this);
      if (!this._tiles.inflight.size) event.trigger(this, 'tilesloaded');
    }
    _labels(ctx, P, B, R, Z) {
      const d = this._dpr, placed = [], cands = [], seen = new Set();
      for (const [t, ox, oy, k] of B) for (const l of t.labels) { if (seen.has(l.name)) continue; seen.add(l.name); const pri = l.kind === 8 ? [0, 6000, 5000, 4000, 2000, 900, 700][l.rank] : l.kind === 9 ? 3000 : 1200; cands.push({ x: ox + l.x * k, y: oy + l.y * k, text: l.name, pri, l }); }
      if (Z >= 15) for (const [t, ox, oy, k] of R) for (const nm of t.names) { if (nm.len * k < 70 || seen.has(nm.text)) continue; seen.add(nm.text); cands.push({ x: ox + nm.x * k, y: oy + nm.y * k, text: nm.text, pri: 100 + nm.len * k, road: true }); }
      cands.sort((a, b) => b.pri - a.pri); ctx.textAlign = 'center'; ctx.lineJoin = 'round';
      for (const c of cands) {
        if (c.x < -20 || c.y < -10 || c.x > this._W + 20 || c.y > this._H + 10) continue;
        const fs = c.road ? 11 : c.l.kind === 8 ? [0, 16, 15, 13, 12, 11, 10][c.l.rank] || 10 : 11, bold = !c.road && c.l.kind === 8 && c.l.rank <= 3; ctx.font = `${bold ? '700 ' : ''}${fs}px sans-serif`;
        const w = ctx.measureText(c.text).width + 6, ty = c.road ? c.y + 4 : c.l.kind === 8 ? c.y + 4 : c.l.kind === 9 ? c.y - 11 : c.y - 7, bb = [c.x - w / 2, ty - fs, c.x + w / 2, ty + 3];
        if (placed.some(p => !(bb[2] < p[0] || p[2] < bb[0] || bb[3] < p[1] || p[3] < bb[1]))) continue; placed.push(bb); if (placed.length > 120) break;
        const col = c.road ? P.roadLabel : c.l.kind === 9 ? P.station : c.l.kind === 10 ? P.landmark : P.place[c.l.rank] || P.place[6];
        if (!c.road && c.l.kind === 9) drawStation(ctx, c.x, c.y, c.l.sub === 1 || c.l.sub === 2 ? 'train' : 'metro');
        ctx.strokeStyle = P.halo; ctx.lineWidth = 3; ctx.strokeText(c.text, c.x, ty); ctx.fillStyle = col; ctx.fillText(c.text, c.x, ty);
      }
      ctx.setTransform(d, 0, 0, d, 0, 0);
    }
    // --- 控制項與手勢 ---
    _controls() {
      const z = document.createElement('div'); Object.assign(z.style, { position: 'absolute', right: '10px', bottom: '24px', display: 'flex', flexDirection: 'column', boxShadow: '0 1px 4px rgba(0,0,0,.3)', borderRadius: '6px', overflow: 'hidden', pointerEvents: 'auto' });
      for (const [t, dz] of [['+', 1], ['−', -1]]) { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.setAttribute('aria-label', dz > 0 ? '放大' : '縮小'); Object.assign(b.style, { width: '36px', height: '36px', border: 0, background: '#fff', font: '20px sans-serif', cursor: 'pointer' }); b.onclick = e => { e.stopPropagation(); this._animate(this._cx, this._cy, Math.max(this._o.minZoom, Math.min(this._o.maxZoom, Math.round(this._z) + dz)), 200); }; z.appendChild(b); }
      if (this._o.zoomControl === false || this._o.disableDefaultUI) z.style.display = 'none'; this._div.appendChild(z); this._zc = z;
    }
    _gestures() {
      const el = this._div, ptr = new globalThis.Map(); let drag = null, moved = false, pinch = null, lastTap = 0, press = null;
      const pos = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      el.addEventListener('pointerdown', e => {
        if (e.target.closest && e.target.closest('[data-tw-ui]')) return; if (this._o.gestureHandling === 'none') return;
        el.setPointerCapture(e.pointerId); ptr.set(e.pointerId, pos(e)); moved = false;
        if (ptr.size === 1) { const [x, y] = pos(e); drag = { x, y, cx: this._cx, cy: this._cy }; clearTimeout(press); press = setTimeout(() => { if (!moved && ptr.size === 1) { const ll = this._fromPx(x, y); event.trigger(this, 'rightclick', { latLng: ll, pixel: new Point(x, y) }); event.trigger(this, 'contextmenu', { latLng: ll, pixel: new Point(x, y) }); drag = null; } }, 600); }
        else if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: this._z, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ll: this._fromPx((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) }; drag = null; clearTimeout(press); }
      });
      el.addEventListener('pointermove', e => {
        if (!ptr.has(e.pointerId)) { const [x, y] = pos(e); event.trigger(this, 'mousemove', { latLng: this._fromPx(x, y), pixel: new Point(x, y) }); return; }
        ptr.set(e.pointerId, pos(e));
        if (pinch && ptr.size === 2) { const [a, b] = [...ptr.values()], dd = Math.hypot(a[0] - b[0], a[1] - b[1]); this._zoomAround(pinch.ll, pinch.m, pinch.z + Math.log2(dd / pinch.d)); moved = true; return; }
        if (drag) { const [x, y] = pos(e); if (!moved && Math.hypot(x - drag.x, y - drag.y) < 4) return; if (!moved) { moved = true; clearTimeout(press); event.trigger(this, 'dragstart'); } const s = 2 ** this._z; this._cx = drag.cx - (x - drag.x) / s; this._cy = drag.cy - (y - drag.y) / s; this._changed(true, false); event.trigger(this, 'drag'); }
      });
      const up = e => {
        if (!ptr.has(e.pointerId)) return; ptr.delete(e.pointerId); clearTimeout(press);
        if (pinch) { if (ptr.size < 2) pinch = null; return; }
        if (drag && moved) event.trigger(this, 'dragend');
        else if (drag && !moved) { const [x, y] = pos(e), ll = this._fromPx(x, y), now = Date.now();
          const hit = [...this._ov].filter(o => o._hit && o._clickable !== false).sort((a, b) => (b._zIndex || 0) - (a._zIndex || 0)).find(o => o._hit(x, y, this));
          if (hit) event.trigger(hit, 'click', { latLng: ll, pixel: new Point(x, y) });
          else if (now - lastTap < 300) { event.trigger(this, 'dblclick', { latLng: ll, pixel: new Point(x, y) }); if (!this._o.disableDoubleClickZoom) this._zoomAround(ll, [x, y], Math.round(this._z) + 1, true); }
          else event.trigger(this, 'click', { latLng: ll, pixel: new Point(x, y) });
          lastTap = now; }
        drag = null;
      };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      el.addEventListener('wheel', e => { if (this._o.gestureHandling === 'none' || this._o.scrollwheel === false) return; e.preventDefault(); const [x, y] = pos(e); this._zoomAround(this._fromPx(x, y), [x, y], this._z - e.deltaY * (e.deltaMode ? 0.05 : 0.002)); }, { passive: false });
    }
    _zoomAround(ll, [px, py], z, anim) {
      z = Math.max(this._o.minZoom, Math.min(this._o.maxZoom, z)); const s = 2 ** z, cx = projX(ll.lng()) - (px - this._W / 2) / s, cy = projY(ll.lat()) - (py - this._H / 2) / s;
      if (anim) this._animate(cx, cy, z, 220); else { this._z = z; this._cx = cx; this._cy = cy; this._changed(true, true); }
    }
  }

  // ---------- 覆蓋物 ----------
  class Overlay extends MVCObject {
    setMap(m) { if (this._map === m) return; if (this._map) { this._map._ov.delete(this); this._detach && this._detach(); this._map._dirty(); } this._map = m || null; if (m) { m._ov.add(this); this._attach && this._attach(m); m._dirty(); } }
    getMap() { return this._map || null; }
    _redraw() { if (this._map) this._map._dirty(); }
  }
  const SymbolPath = { CIRCLE: 0, FORWARD_CLOSED_ARROW: 1, FORWARD_OPEN_ARROW: 2, BACKWARD_CLOSED_ARROW: 3, BACKWARD_OPEN_ARROW: 4 };
  // 內建標記的圖案：glyph 可以是類別名稱（'cafe'）或 24×24 的 SVG 線條路徑；false＝不畫圖案
  const glyphPath = o => { if (o.glyph === false) return null; const n = o.glyph == null ? markerGlyphName(o.preset || 'pin') : markerGlyphName(o.glyph) || o.glyph; return n ? MARKER_GLYPHS[n] || (/^[Mm][-\d\s.,a-zA-Z]+$/.test(n) ? n : null) : null; };
  class Marker extends Overlay {
    constructor(o = {}) { super(); this._o = { clickable: true, draggable: false, visible: true, opacity: 1, ...o }; this._pos = LL(o.position); this._zIndex = o.zIndex || 0; this._el = null; if (o.map) this.setMap(o.map); }
    _attach(m) {
      const el = document.createElement('div'); el.setAttribute('data-tw-ui', '1'); Object.assign(el.style, { position: 'absolute', left: 0, top: 0, pointerEvents: 'auto', cursor: this._o.clickable ? 'pointer' : 'default', willChange: 'transform' }); this._el = el; this._render(); m._pane.appendChild(el);
      let dragging = null;
      el.addEventListener('pointerdown', e => { e.stopPropagation(); if (!this._o.draggable) return; el.setPointerCapture(e.pointerId); dragging = { moved: false }; event.trigger(this, 'dragstart', { latLng: this._pos }); });
      el.addEventListener('pointermove', e => { if (!dragging) return; dragging.moved = true; const r = m._div.getBoundingClientRect(); this._pos = m._fromPx(e.clientX - r.left, e.clientY - r.top + this._anchor()[1] * 0); this._place(m); event.trigger(this, 'drag', { latLng: this._pos }); });
      el.addEventListener('pointerup', e => { e.stopPropagation(); if (dragging && dragging.moved) { dragging = null; event.trigger(this, 'position_changed'); event.trigger(this, 'dragend', { latLng: this._pos }); return; } dragging = null; if (this._o.clickable) event.trigger(this, 'click', { latLng: this._pos }); });
    }
    _detach() { if (this._el) this._el.remove(); this._el = null; }
    _anchor() { const i = this._o.icon; if (i && typeof i === 'object' && i.anchor) return [i.anchor.x, i.anchor.y]; if (i && typeof i === 'object' && i.path != null) return [0, 0]; if (i && typeof i === 'object' && i.scaledSize) return [i.scaledSize.width / 2, i.scaledSize.height]; return i ? [16, 32] : [this._b.ax, this._b.anchorTop]; }
    get _b() { const o = this._o, L = o.label; return this._bc || (this._bc = o.vehicle ? vehicleHtml({ vehicle: o.vehicle, color: o.color, size: (+o.vehicleSize || 40) * (+o.scale || 1) * (o.selected ? 1.2 : 1), rotation: o.rotation }) : markerHtml({ ...o, glyph: glyphPath(o), label: L && typeof L === 'object' ? L.text : L, labelColor: L && typeof L === 'object' ? L.color : undefined })); }
    _render() {
      this._bc = null; if (!this._el) return; const i = this._o.icon, L = i ? this._o.label : null; let h;
      if (i && typeof i === 'object' && i.path === SymbolPath.CIRCLE) { const r = (i.scale || 6); h = `<svg width="${2 * r + 4}" height="${2 * r + 4}" style="position:absolute;left:${-r - 2}px;top:${-r - 2}px"><circle cx="${r + 2}" cy="${r + 2}" r="${r}" fill="${esc(i.fillColor || '#4285F4')}" fill-opacity="${i.fillOpacity ?? 1}" stroke="${esc(i.strokeColor || '#fff')}" stroke-width="${i.strokeWeight ?? 2}"/></svg>`; }
      else if (i) { const url = typeof i === 'string' ? i : i.url, sz = typeof i === 'object' && i.scaledSize ? i.scaledSize : null, [ax, ay] = this._anchor(); h = `<img src="${esc(url)}" alt="" draggable="false" style="position:absolute;left:${-ax}px;top:${-ay}px;${sz ? `width:${sz.width}px;height:${sz.height}px` : ''}">`; }
      else { const b = this._b; h = `<div style="position:absolute;left:${-b.ax}px;top:${-b.ay}px;width:${b.w}px;height:${b.h}px">${b.html}</div>`; }
      if (L) { const t = typeof L === 'string' ? { text: L } : L; h += `<div style="position:absolute;left:-14px;top:-24px;width:28px;text-align:center;font:${t.fontWeight || 600} ${t.fontSize || '13px'} ${t.fontFamily || 'sans-serif'};color:${esc(t.color || '#fff')}">${esc(t.text)}</div>`; }
      this._el.innerHTML = h; this._el.title = this._o.title || ''; this._el.style.opacity = this._o.opacity; this._el.style.zIndex = this._zIndex;
    }
    _place(m) { if (!this._el) return; if (!this._pos || this._o.visible === false) { this._el.style.display = 'none'; return; } const [x, y] = m._toPx(this._pos), off = x < -60 || y < -60 || x > m._W + 60 || y > m._H + 60; this._el.style.display = off ? 'none' : ''; this._el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; }
    getPosition() { return this._pos; } setPosition(p) { this._pos = LL(p); event.trigger(this, 'position_changed'); this._redraw(); }
    getTitle() { return this._o.title; } setTitle(t) { this._o.title = t; this._render(); }
    getIcon() { return this._o.icon; } setIcon(i) { this._o.icon = i; this._render(); this._redraw(); }
    getLabel() { return this._o.label; } setLabel(l) { this._o.label = l; this._render(); }
    setVehicle(v) { this.setOptions({ vehicle: v }); } getRotation() { return +this._o.rotation || 0; } setRotation(d) { this.setOptions({ rotation: +d || 0 }); }
    setPreset(p) { this.setOptions({ preset: p }); } setShape(v) { this.setOptions({ shape: v }); } setSelected(v) { this.setOptions({ selected: !!v }); } getSelected() { return !!this._o.selected; }
    getVisible() { return this._o.visible !== false; } setVisible(v) { this._o.visible = !!v; this._redraw(); }
    getDraggable() { return !!this._o.draggable; } setDraggable(v) { this._o.draggable = !!v; }
    getZIndex() { return this._zIndex; } setZIndex(z) { this._zIndex = z || 0; this._render(); }
    setOpacity(o) { this._o.opacity = o; this._render(); } setOptions(o) { Object.assign(this._o, o); if (o.position) this._pos = LL(o.position); if ('zIndex' in o) this._zIndex = o.zIndex; if (o.map !== undefined) this.setMap(o.map); this._render(); this._redraw(); }
  }
  // 折線、多邊形、圓：畫在地圖 canvas 上；點選用像素距離判斷
  const pathOf = p => (p instanceof MVCArray ? p.getArray() : (p || [])).map(LL).filter(Boolean);
  const segDist = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L)) : 0; return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy); };
  class Polyline extends Overlay {
    constructor(o = {}) { super(); this._o = { strokeColor: '#1A73E8', strokeOpacity: 1, strokeWeight: 4, clickable: true, visible: true, ...o }; this._clickable = this._o.clickable; this._zIndex = o.zIndex || 0; this.setPath(o.path || []); if (o.map) this.setMap(o.map); }
    getPath() { return this._path; } setPath(p) { this._path = p instanceof MVCArray ? p : new MVCArray(pathOf(p)); for (const n of ['insert_at', 'remove_at', 'set_at']) event.addListener(this._path, n, () => this._redraw()); this._redraw(); }
    setOptions(o) { Object.assign(this._o, o); if (o.path) this.setPath(o.path); if ('zIndex' in o) this._zIndex = o.zIndex; if ('clickable' in o) this._clickable = o.clickable; if (o.map !== undefined) this.setMap(o.map); this._redraw(); }
    getVisible() { return this._o.visible !== false; } setVisible(v) { this._o.visible = !!v; this._redraw(); }
    _pts(m) { return pathOf(this._path).map(p => m._toPx(p)); }
    _drawCanvas(ctx, m) {
      if (this._o.visible === false) return; const P = this._pts(m); if (P.length < 2) return;
      ctx.beginPath(); P.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const ic = (this._o.icons || [])[0]; if (ic && ic.icon && ic.icon.strokeOpacity === 0) { /* 只有虛線圖示：不畫實線 */ } else { ctx.strokeStyle = this._o.strokeColor; ctx.globalAlpha = this._o.strokeOpacity; ctx.lineWidth = this._o.strokeWeight; ctx.stroke(); }
      if (ic && ic.repeat) { ctx.setLineDash([2, parseFloat(ic.repeat) || 12]); ctx.strokeStyle = (ic.icon && ic.icon.strokeColor) || this._o.strokeColor; ctx.globalAlpha = 1; ctx.lineWidth = this._o.strokeWeight; ctx.stroke(); ctx.setLineDash([]); }
      ctx.globalAlpha = 1;
    }
    _hit(x, y, m) { if (this._o.visible === false) return false; const P = this._pts(m); for (let i = 1; i < P.length; i++) if (segDist(x, y, P[i - 1], P[i]) <= this._o.strokeWeight / 2 + 5) return true; return false; }
  }
  class Polygon extends Polyline {
    constructor(o = {}) { super({ strokeColor: '#1A73E8', strokeOpacity: 0.8, strokeWeight: 2, fillColor: '#1A73E8', fillOpacity: 0.3, ...o, path: undefined }); this.setPaths(o.paths || o.path || []); }
    setPaths(p) { const arr = p instanceof MVCArray ? p.getArray() : p; this._paths = Array.isArray(arr) && arr.length && (Array.isArray(arr[0]) || arr[0] instanceof MVCArray) ? arr.map(pathOf) : [pathOf(arr)]; this._path = new MVCArray(this._paths[0] || []); this._redraw(); }
    getPaths() { return new MVCArray(this._paths.map(p => new MVCArray(p))); } getPath() { return new MVCArray(this._paths[0] || []); }
    setOptions(o) { if (o.paths) this.setPaths(o.paths); super.setOptions({ ...o, paths: undefined, path: undefined }); }
    _drawCanvas(ctx, m) {
      if (this._o.visible === false || !this._paths) return; ctx.beginPath();
      for (const ring of this._paths) { ring.forEach((p, i) => { const [x, y] = m._toPx(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); }
      ctx.fillStyle = this._o.fillColor; ctx.globalAlpha = this._o.fillOpacity; ctx.fill('evenodd'); ctx.globalAlpha = this._o.strokeOpacity; ctx.strokeStyle = this._o.strokeColor; ctx.lineWidth = this._o.strokeWeight; if (this._o.strokeWeight > 0) ctx.stroke(); ctx.globalAlpha = 1;
    }
    _hit(x, y, m) { if (this._o.visible === false || !this._paths) return false; let inside = false; for (const ring of this._paths) { const P = ring.map(p => m._toPx(p)); for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) inside = !inside; } return inside; }
  }
  class Circle extends Overlay {
    constructor(o = {}) { super(); this._o = { strokeColor: '#1A73E8', strokeOpacity: 0.8, strokeWeight: 2, fillColor: '#1A73E8', fillOpacity: 0.25, clickable: true, visible: true, radius: 100, ...o }; this._c = LL(o.center); this._clickable = this._o.clickable; this._zIndex = o.zIndex || 0; if (o.map) this.setMap(o.map); }
    getCenter() { return this._c; } setCenter(c) { this._c = LL(c); this._redraw(); } getRadius() { return this._o.radius; } setRadius(r) { this._o.radius = +r; this._redraw(); }
    getBounds() { const n = spherical.computeOffset(this._c, this._o.radius, 0), e = spherical.computeOffset(this._c, this._o.radius, 90), s = spherical.computeOffset(this._c, this._o.radius, 180), w = spherical.computeOffset(this._c, this._o.radius, 270); return new LatLngBounds({ lat: s.lat(), lng: w.lng() }, { lat: n.lat(), lng: e.lng() }); }
    setOptions(o) { Object.assign(this._o, o); if (o.center) this._c = LL(o.center); if (o.map !== undefined) this.setMap(o.map); this._redraw(); }
    setVisible(v) { this._o.visible = !!v; this._redraw(); }
    _rPx(m) { const [x0, y0] = m._toPx(this._c), [x1, y1] = m._toPx(spherical.computeOffset(this._c, this._o.radius, 90)); return [x0, y0, Math.hypot(x1 - x0, y1 - y0)]; }
    _drawCanvas(ctx, m) { if (this._o.visible === false || !this._c) return; const [x, y, r] = this._rPx(m); ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = this._o.fillColor; ctx.globalAlpha = this._o.fillOpacity; ctx.fill(); ctx.globalAlpha = this._o.strokeOpacity; ctx.strokeStyle = this._o.strokeColor; ctx.lineWidth = this._o.strokeWeight; if (this._o.strokeWeight > 0) ctx.stroke(); ctx.globalAlpha = 1; }
    _hit(x, y, m) { if (this._o.visible === false || !this._c) return false; const [cx, cy, r] = this._rPx(m); return Math.hypot(x - cx, y - cy) <= r; }
  }
  class Rectangle extends Polygon {
    constructor(o = {}) { const b = o.bounds instanceof LatLngBounds ? o.bounds : new LatLngBounds(o.bounds); super({ ...o, paths: Rectangle._ring(b) }); this._b = b; }
    static _ring(b) { return [{ lat: b._n, lng: b._w }, { lat: b._n, lng: b._e }, { lat: b._s, lng: b._e }, { lat: b._s, lng: b._w }]; }
    getBounds() { return this._b; } setBounds(b) { this._b = b instanceof LatLngBounds ? b : new LatLngBounds(b); this.setPaths(Rectangle._ring(this._b)); }
  }
  class InfoWindow extends Overlay {
    constructor(o = {}) { super(); this._o = { content: '', pixelOffset: null, maxWidth: 280, ...o }; this._pos = LL(o.position); this._anchorObj = null; }
    open(a, b) { let map = a, anchor = b; if (a && !(a instanceof Map) && (a.map || a.anchor)) { map = a.map || (a.anchor && a.anchor.getMap()); anchor = a.anchor; } if (anchor) this._anchorObj = anchor; if (!map && anchor) map = anchor.getMap(); this.setMap(map); event.trigger(this, 'domready'); }
    close() { this.setMap(null); event.trigger(this, 'closeclick'); }
    getContent() { return this._o.content; } setContent(c) { this._o.content = c; this._render(); }
    getPosition() { return this._anchorObj ? this._anchorObj.getPosition() : this._pos; } setPosition(p) { this._pos = LL(p); this._anchorObj = null; this._redraw(); }
    setOptions(o) { Object.assign(this._o, o); if (o.position) this.setPosition(o.position); this._render(); }
    _attach(m) {
      const el = document.createElement('div'); el.setAttribute('data-tw-ui', '1'); Object.assign(el.style, { position: 'absolute', left: 0, top: 0, pointerEvents: 'auto', willChange: 'transform' }); this._el = el; m._float.appendChild(el); this._render();
      el.addEventListener('pointerdown', e => e.stopPropagation()); el.addEventListener('click', e => { if (e.target.closest('[data-tw-close]')) { this.close(); return; } event.trigger(this, 'click'); });
    }
    _detach() { if (this._el) this._el.remove(); this._el = null; }
    _render() {
      if (!this._el) return; const c = this._o.content;
      this._el.innerHTML = `<div style="position:absolute;left:0;bottom:0;transform:translateX(-50%);max-width:${this._o.maxWidth}px;min-width:80px;background:#fff;color:#202124;border-radius:8px;box-shadow:0 2px 7px 1px rgba(0,0,0,.3);padding:10px 28px 10px 12px;font:13px/1.45 sans-serif"><button type="button" data-tw-close="1" aria-label="關閉" style="position:absolute;right:2px;top:2px;border:0;background:none;font-size:18px;line-height:1;cursor:pointer;color:#5f6368">×</button><div data-tw-content></div><div style="position:absolute;left:50%;bottom:-8px;margin-left:-8px;border:8px solid transparent;border-bottom:0;border-top-color:#fff"></div></div>`;
      const slot = this._el.querySelector('[data-tw-content]'); if (c && typeof c === 'object' && c.nodeType) slot.appendChild(c); else slot.innerHTML = c == null ? '' : String(c);
    }
    _place(m) {
      if (!this._el) return; const p = this.getPosition(); if (!p) { this._el.style.display = 'none'; return; }
      let [x, y] = m._toPx(p); const a = this._anchorObj; if (a && a._anchor) y -= a._anchor()[1] + 2; const o = this._o.pixelOffset; if (o) { x += o.width || 0; y += o.height || 0; }
      this._el.style.display = ''; this._el.style.transform = `translate(${x.toFixed(1)}px,${(y - 10).toFixed(1)}px)`;
    }
  }
  // 自訂覆蓋物（與 google.maps.OverlayView 相同的 onAdd／draw／onRemove 生命週期）
  class OverlayView extends Overlay {
    getPanes() { return this._map ? { floatPane: this._map._float, overlayMouseTarget: this._map._pane, overlayLayer: this._map._pane, markerLayer: this._map._pane } : null; }
    getProjection() { const m = this._map; return m ? { fromLatLngToDivPixel: ll => { const [x, y] = m._toPx(LL(ll)); return new Point(x, y); }, fromLatLngToContainerPixel: ll => { const [x, y] = m._toPx(LL(ll)); return new Point(x, y); }, fromDivPixelToLatLng: p => m._fromPx(p.x, p.y), fromContainerPixelToLatLng: p => m._fromPx(p.x, p.y) } : null; }
    _attach() { if (this.onAdd) this.onAdd(); } _detach() { if (this.onRemove) this.onRemove(); } _place() { if (this.draw) this.draw(); }
  }

  // ---------- 即時路況圖層（TDX）----------
  class TrafficLayer extends Overlay {
    constructor(o = {}) { super(); this._data = []; this._bb = null; if (o.map) this.setMap(o.map); }
    _attach(m) { this._h = event.addListener(m, 'idle', () => this._load()); this._load(); }
    _detach() { if (this._h) this._h.remove(); }
    _load() {
      const m = this._map; if (!m) return; const b = m.getBounds(), bb = [b._w, b._s, b._e, b._n];
      if (this._bb && bb[0] >= this._bb[0] && bb[1] >= this._bb[1] && bb[2] <= this._bb[2] && bb[3] <= this._bb[3] && Date.now() - this._at < 150e3) return;
      const pw = (bb[2] - bb[0]) * 0.25, ph = (bb[3] - bb[1]) * 0.25, q = [bb[0] - pw, bb[1] - ph, bb[2] + pw, bb[3] + ph];
      fetch(`${m._o.apiBase}/api/v1/traffic/flow?bbox=${q.map(v => v.toFixed(4)).join(',')}`).then(r => r.json()).then(j => { if (j.ok) { this._data = j.data.sections || []; this._bb = q; this._at = Date.now(); m._dirty(); } }).catch(() => {});
    }
    _drawCanvas(ctx, m) { ctx.lineCap = 'round'; ctx.lineWidth = Math.max(2, Math.min(4, m._z - 9)); for (const s of this._data) { ctx.strokeStyle = TRAFFIC[s.lv] || TRAFFIC[1]; for (const line of s.g) { ctx.beginPath(); line.forEach(([lo, la], i) => { const [x, y] = m._toPx(new LatLng(la, lo)); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); } } }
  }

  // ---------- 路線規劃（DirectionsService／DirectionsRenderer）----------
  const TravelMode = { DRIVING: 'DRIVING', WALKING: 'WALKING', BICYCLING: 'BICYCLING', TRANSIT: 'TRANSIT', TWO_WHEELER: 'TWO_WHEELER', HEAVY_MOTORCYCLE: 'HEAVY_MOTORCYCLE' };
  const DirectionsStatus = { OK: 'OK', NOT_FOUND: 'NOT_FOUND', ZERO_RESULTS: 'ZERO_RESULTS', INVALID_REQUEST: 'INVALID_REQUEST', OVER_QUERY_LIMIT: 'OVER_QUERY_LIMIT', REQUEST_DENIED: 'REQUEST_DENIED', UNKNOWN_ERROR: 'UNKNOWN_ERROR' };
  const MODE = { DRIVING: 'car', WALKING: 'walk', BICYCLING: 'bike', TWO_WHEELER: 'moto', HEAVY_MOTORCYCLE: 'heavy' };
  const MODE_NAME = { DRIVING: '開車', WALKING: '步行', BICYCLING: '單車', TRANSIT: '大眾運輸', TWO_WHEELER: '機車', HEAVY_MOTORCYCLE: '重機' };
  // 大眾運輸每一段：[交通方式, 標記類別, 顏色]
  const LEG = { BUS_RIDE: ['TRANSIT', 'bus', '#16803C'], METRO_RIDE: ['TRANSIT', 'metro', '#DC2626'], LIGHT_RAIL_RIDE: ['TRANSIT', 'metro', '#0D9488'], TRAIN_RIDE: ['TRANSIT', 'train', '#1D4ED8'], THSR_RIDE: ['TRANSIT', 'train', '#EA580C'], BIKE_RIDE: ['BICYCLING', 'bike', '#A16207'], WAIT: ['WAITING', null, '#6B7280'] };
  const TRANSIT_MODES = { BUS: 'bus', SUBWAY: 'metro', METRO: 'metro', TRAM: 'lrt', LIGHT_RAIL: 'lrt', TRAIN: 'tra', RAIL: 'metro,lrt,tra,thsr', HIGH_SPEED_RAIL: 'thsr' };
  const fmtD = m => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} 公里` : `${Math.round(m)} 公尺`);
  const fmtT = s => { const mi = Math.round(s / 60); return mi >= 60 ? `${Math.floor(mi / 60)} 小時 ${mi % 60} 分` : `${Math.max(1, mi)} 分鐘`; };
  const TURN = { start: '出發', arrive: '抵達', waypoint: '抵達途經點', straight: '直行', slight: '微', turn: '', sharp: '急', uturn: '迴轉', ferry: '搭乘渡輪' };
  const stepText = s => { if (s.type === 'start') return `從 ${s.road || '起點'} 出發`; if (s.type === 'arrive') return `抵達 ${s.road || '目的地'}`; if (s.type === 'waypoint') return '抵達途經點'; if (s.type === 'uturn') return `迴轉${s.road ? '進入 ' + s.road : ''}`; if (s.type === 'ferry') return `搭乘渡輪 ${s.road || ''}`; const d = s.dir === 'left' ? '左轉' : s.dir === 'right' ? '右轉' : ''; return `${s.type === 'straight' ? '直行' : (TURN[s.type] || '') + d}${s.road ? ' 進入 ' + s.road : ''}`; };
  async function resolvePlace(base, p) {
    if (p == null) throw Object.assign(new Error('缺少起點或終點'), { status: 'INVALID_REQUEST' });
    if (typeof p === 'string') { const r = await new Geocoder({ apiBase: base }).geocode({ address: p }); if (!r.results.length) throw Object.assign(new Error('找不到地點：' + p), { status: 'NOT_FOUND' }); return r.results[0].geometry.location; }
    if (p.location) return resolvePlace(base, p.location); if (p.query) return resolvePlace(base, p.query);
    return LL(p);
  }
  class DirectionsService {
    constructor(o = {}) { this._base = o.apiBase || DEFAULT_BASE; }
    route(req, cb) {
      const p = this._route(req).then(r => { if (cb) cb(r, DirectionsStatus.OK); return r; }, e => { const st = e.status || DirectionsStatus.UNKNOWN_ERROR; if (cb) cb(null, st); throw Object.assign(e, { code: st }); });
      if (cb) p.catch(() => {}); return p;
    }
    async _route(req) {
      const o = await resolvePlace(this._base, req.origin), d = await resolvePlace(this._base, req.destination), mode = req.travelMode || TravelMode.DRIVING;
      if (mode === TravelMode.TRANSIT) return this._transit(o, d, req);
      if (!MODE[mode]) throw Object.assign(new Error('不支援的 travelMode：' + mode), { status: 'INVALID_REQUEST' });
      const via = (req.waypoints || []).map(w => LL(w.location || w)).filter(Boolean), q = new URLSearchParams({ from: o.toUrlValue(), to: d.toUrlValue(), mode: MODE[mode], alternatives: req.provideRouteAlternatives ? '1' : '0' });
      if (via.length) q.set('via', via.map(v => v.toUrlValue()).join(';')); if (req.drivingOptions && req.drivingOptions.departureTime) q.set('depart', new Date(req.drivingOptions.departureTime).toISOString());
      const j = await (await fetch(`${this._base}/api/v1/osm/route?${q}`)).json();
      if (!j.ok) throw Object.assign(new Error(j.error && j.error.message), { status: j.error && j.error.code === 'NO_ROUTE' ? DirectionsStatus.ZERO_RESULTS : j.error && /NO_NEARBY|BAD_COORD/.test(j.error.code) ? DirectionsStatus.NOT_FOUND : DirectionsStatus.UNKNOWN_ERROR });
      return { request: req, geocoded_waypoints: [], status: 'OK', routes: j.data.routes.filter(r => r.ok).map(r => {
        const path = r.geometry.map(([lo, la]) => new LatLng(la, lo)), b = new LatLngBounds(); path.forEach(x => b.extend(x));
        const steps = (r.steps || []).map((s, i, a) => { const nx = a[i + 1], m = nx ? nx.fromStartM - s.fromStartM : 0; return { instructions: stepText(s), maneuver: s.type === 'turn' || s.type === 'slight' || s.type === 'sharp' ? `turn-${s.type === 'turn' ? '' : s.type + '-'}${s.dir}`.replace('--', '-') : s.type, distance: { value: Math.round(m), text: fmtD(m) }, start_location: path[s.index] || path[0], end_location: nx ? path[nx.index] : path[path.length - 1] }; }).filter(s => s.maneuver !== 'arrive');
        return { summary: (r.roads || []).slice(0, 3).join('、'), bounds: b, overview_path: path, overview_polyline: encoding.encodePath(path), warnings: [], copyrights: '© OpenStreetMap contributors', waypoint_order: via.map((_, i) => i),
          legs: [{ distance: { value: r.distanceM, text: fmtD(r.distanceM) }, duration: { value: r.durationS, text: fmtT(r.durationS) }, start_location: path[0], end_location: path[path.length - 1], start_address: '', end_address: '', steps, via_waypoints: via }],
          taiwantong: { key: r.key, speedLimits: r.speedLimits, flow: r.flow, raw: r } };
      }) };
    }
    async _transit(o, d, req) {
      const q = new URLSearchParams({ from: o.toUrlValue(), to: d.toUrlValue() }); const t = req.transitOptions || {};
      if (t.arrivalTime) throw Object.assign(new Error('還不支援指定抵達時間（arrivalTime）'), { status: 'INVALID_REQUEST' });
      if (t.departureTime) q.set('depart', new Date(t.departureTime).toISOString());
      if (t.modes && t.modes.length) { const bad = t.modes.filter(m => !TRANSIT_MODES[m]); if (bad.length) throw Object.assign(new Error('不支援的 transitOptions.modes：' + bad.join('、')), { status: 'INVALID_REQUEST' }); q.set('modes', [...new Set(t.modes.flatMap(m => TRANSIT_MODES[m].split(',')))].join(',')); }
      if (t.bike === false) q.set('bike', '0'); if (t.maxWalkMeters != null) q.set('maxWalk', t.maxWalkMeters); if (t.maxTransfers != null) q.set('maxTransfers', t.maxTransfers);
      const j = await (await fetch(`${this._base}/api/v1/transit/plan?${q}`)).json();
      if (!j.ok) throw Object.assign(new Error(j.error && j.error.message), { status: DirectionsStatus.ZERO_RESULTS });
      if (!j.data.itineraries.length) throw Object.assign(new Error(['找不到大眾運輸方案', ...(j.data.notes || [])].join('：')), { status: DirectionsStatus.ZERO_RESULTS });
      return { request: req, status: 'OK', routes: j.data.itineraries.map(it => {
        const path = [], b = new LatLngBounds(), steps = (it.legs || []).map(l => { const g = (l.geometry && l.geometry.coords) || []; const pts = g.map(([lo, la]) => new LatLng(la, lo)); pts.forEach(p => { path.push(p); b.extend(p); }); const [tm, preset, color] = LEG[l.type] || ['WALKING', null, '#6B7280'], ride = tm === 'TRANSIT', end = e => (e && e.name) || ''; return { travel_mode: tm, color: l.color || color, marker: preset, start_location: pts[0], end_location: pts[pts.length - 1],
          instructions: ride ? `搭乘 ${l.routeName}${l.headsign ? ' 往 ' + l.headsign : ''}（${end(l.from)} → ${end(l.to)}）` : tm === 'BICYCLING' ? `騎 YouBike（${end(l.from)} → ${end(l.to)}）` : tm === 'WAITING' ? '等車' : '步行', bike: tm === 'BICYCLING' ? { from: end(l.from), to: end(l.to), live: l.live } : undefined, duration: { value: l.durationS || 0, text: fmtT(l.durationS || 0) }, path: pts, transit: ride ? { line: { short_name: l.routeName, name: l.routeName, vehicle: { type: l.type } }, departure_stop: { name: l.from && l.from.name }, arrival_stop: { name: l.to && l.to.name }, departure_time: { value: new Date(l.departAt) }, arrival_time: { value: new Date(l.arriveAt) }, num_stops: l.stops, headsign: l.headsign } : undefined, distance: l.distanceM != null ? { value: l.distanceM, text: fmtD(l.distanceM) } : undefined }; });
        return { summary: (it.legs || []).filter(l => l.routeName).map(l => l.routeName).join(' → ') || '步行', taiwantong: { raw: it, notes: j.data.notes || [] }, bounds: b, overview_path: path, overview_polyline: encoding.encodePath(path), legs: [{ duration: { value: it.durationS, text: fmtT(it.durationS) }, distance: { value: 0, text: '' }, steps, start_location: path[0], end_location: path[path.length - 1], departure_time: { value: new Date(it.departAt) }, arrival_time: { value: new Date(it.arriveAt) } }], fare: it.fare && it.fare.complete ? { value: it.fare.total, currency: 'TWD', text: `NT${it.fare.total}` } : undefined, taiwantong: { transfers: it.transfers, walkM: it.walkM, raw: it } };
      }) };
    }
  }
  // 一次規劃好幾種交通方式（各自成功或失敗，不會因為一種失敗就全部失敗）
  // plan({ origin, destination, modes: ['DRIVING', 'TRANSIT'], waypoints, departureTime, transitOptions })
  // → { origin, destination, plans: [{ travelMode, name, status, message, result, best: { duration, distance, summary } }], fastest }
  class PlannerService {
    constructor(o = {}) { this._base = o.apiBase || DEFAULT_BASE; this._ds = new DirectionsService({ apiBase: this._base }); }
    async plan(req) {
      const [origin, destination] = await Promise.all([resolvePlace(this._base, req.origin), resolvePlace(this._base, req.destination)]), modes = req.modes && req.modes.length ? [...new Set(req.modes)] : ['DRIVING', 'TWO_WHEELER', 'TRANSIT', 'BICYCLING', 'WALKING'], via = req.waypoints || [];
      const plans = await Promise.all(modes.map(async travelMode => {
        const p = { travelMode, name: MODE_NAME[travelMode] || travelMode };
        if (travelMode === 'TRANSIT' && via.length) return { ...p, status: 'INVALID_REQUEST', message: '大眾運輸不支援途經點', result: null, best: null };
        try {
          const result = await this._ds.route({ origin, destination, travelMode, waypoints: via, provideRouteAlternatives: req.provideRouteAlternatives !== false, drivingOptions: { departureTime: req.departureTime }, transitOptions: { departureTime: req.departureTime, ...req.transitOptions } }), i = result.routes.reduce((b, r, k) => (r.legs[0].duration.value < result.routes[b].legs[0].duration.value ? k : b), 0), r = result.routes[i], leg = r.legs[0];
          return { ...p, status: 'OK', message: '', result, best: { routeIndex: i, duration: leg.duration, distance: leg.distance, summary: r.summary } };
        } catch (e) { return { ...p, status: e.code || 'UNKNOWN_ERROR', message: e.message, result: null, best: null }; }
      }));
      const ok = plans.filter(p => p.best); return { origin, destination, plans, fastest: ok.length ? ok.reduce((a, b) => (b.best.duration.value < a.best.duration.value ? b : a)) : null };
    }
  }
  class DirectionsRenderer extends MVCObject {
    constructor(o = {}) { super(); this._o = { suppressMarkers: false, preserveViewport: false, polylineOptions: {}, routeIndex: 0, ...o }; this._ov = []; this._map = null; if (o.map) this.setMap(o.map); if (o.directions) this.setDirections(o.directions); }
    setMap(m) { this._map = m || null; this._show(); } getMap() { return this._map; }
    setDirections(d) { this._d = d; this._show(); event.trigger(this, 'directions_changed'); } getDirections() { return this._d; }
    setRouteIndex(i) { this._o.routeIndex = i; this._show(); event.trigger(this, 'routeindex_changed'); } getRouteIndex() { return this._o.routeIndex; }
    setOptions(o) { Object.assign(this._o, o); this._show(); }
    _show() {
      for (const o of this._ov) o.setMap(null); this._ov = []; const r = this._d && this._d.routes && this._d.routes[this._o.routeIndex]; if (!this._map || !r) return;
      const map = this._map, po = this._o.polylineOptions || {}, w = po.strokeWeight || 6, leg = r.legs[0], add = o => { this._ov.push(o); return o; }, line = o => add(new Polyline({ clickable: false, ...o, map })), z = po.zIndex ?? 10;
      // 其他方案：灰線，點一下換成那一條
      if (this._o.showAlternatives) this._d.routes.forEach((x, i) => { if (i === this._o.routeIndex || !x.overview_path.length) return; line({ path: x.overview_path, strokeColor: '#FFFFFF', strokeWeight: w + 3, zIndex: z - 4 }); add(new Polyline({ path: x.overview_path, strokeColor: '#8A94A3', strokeWeight: w, zIndex: z - 3, map })).addListener('click', () => this.setRouteIndex(i)); });
      const legs = leg.steps.filter(x => x.marker && x.path && x.path.length > 1);
      if (legs.length && !po.strokeColor) for (const x of leg.steps) { if (!x.path || x.path.length < 2) continue;   // 大眾運輸：每一段用自己的顏色，步行是虛線
        if (x.travel_mode === 'WALKING') { line({ path: x.path, strokeColor: '#5F6B7A', strokeWeight: 5, zIndex: z, icons: [{ icon: { strokeOpacity: 0 }, repeat: '9px' }] }); continue; }
        line({ path: x.path, strokeColor: '#FFFFFF', strokeWeight: w + 4, zIndex: z }); line({ path: x.path, strokeColor: x.color, strokeWeight: w, zIndex: z + 1 }); }
      else { line({ path: r.overview_path, strokeColor: '#FFFFFF', strokeWeight: w + 4, strokeOpacity: 0.95, zIndex: z - 1 }); add(new Polyline({ path: r.overview_path, strokeColor: '#1A73E8', strokeWeight: 6, zIndex: 10, ...po, map })); }
      if (!this._o.suppressMarkers) {
        const mo = this._o.markerOptions || {}; for (const x of legs) add(new Marker({ position: x.start_location, map, shape: 'circle', scale: 0.8, preset: x.marker, color: x.color, title: x.instructions, zIndex: 5 }));
        for (const p of leg.via_waypoints || []) add(new Marker({ preset: 'via', ...mo, position: p, map, zIndex: 6 }));
        if (leg.start_location) add(new Marker({ preset: 'from', ...mo, position: leg.start_location, map, title: '起點', zIndex: 7 })); if (leg.end_location) add(new Marker({ preset: 'to', ...mo, position: leg.end_location, map, title: '終點', zIndex: 8 }));
      }
      if (!this._o.preserveViewport && r.bounds) this._map.fitBounds(r.bounds, 50);
    }
  }
  // ---------- 地址／地點搜尋、反查（Geocoder）----------
  class Geocoder {
    constructor(o = {}) { this._base = o.apiBase || DEFAULT_BASE; }
    geocode(req, cb) {
      const p = this._geocode(req).then(r => { if (cb) cb(r.results, r.results.length ? 'OK' : 'ZERO_RESULTS'); return r; }, e => { if (cb) cb([], 'ERROR'); throw e; }); if (cb) p.catch(() => {}); return p;
    }
    async _geocode(req) {
      if (req.location) { const l = LL(req.location), j = await (await fetch(`${this._base}/api/v1/osm/nearest?lat=${l.lat()}&lon=${l.lng()}&radius=300`)).json(); if (!j.ok) return { results: [] };
        return { results: [{ formatted_address: j.data.name || j.data.ref || '（無路名）', types: ['route'], geometry: { location: new LatLng(j.data.at[0], j.data.at[1]), location_type: 'GEOMETRIC_CENTER' }, place_id: 'osm-way:' + j.data.osmWay }] }; }
      const q = String(req.address || '').trim(), c = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/); if (c) return { results: [{ formatted_address: q, types: ['coordinate'], geometry: { location: new LatLng(+c[1], +c[2]) } }] };
      const near = req.bounds ? (req.bounds instanceof LatLngBounds ? req.bounds : new LatLngBounds(req.bounds)).getCenter() : null;
      const [poi, road] = await Promise.all([fetch(`${this._base}/api/v1/poi/search?q=${encodeURIComponent(q)}${near ? `&near=${near.toUrlValue()}` : ''}&limit=5`).then(r => r.json()).catch(() => null), fetch(`${this._base}/api/v1/osm/search?q=${encodeURIComponent(q)}${near ? `&near=${near.toUrlValue()}` : ''}`).then(r => r.json()).catch(() => null)]);
      const out = [];
      for (const x of (poi && poi.ok && (poi.data.results || poi.data.items)) || []) out.push({ formatted_address: [x.name, x.address].filter(Boolean).join('・'), name: x.name, types: ['point_of_interest', x.category].filter(Boolean), geometry: { location: new LatLng(x.lat, x.lon) }, place_id: String(x.id) });
      for (const x of (road && road.ok && road.data.results) || []) out.push({ formatted_address: x.name, name: x.name, types: ['route'], geometry: { location: new LatLng(x.lat, x.lon) }, place_id: 'osm-road:' + x.name + ':' + x.lat.toFixed(4) });
      return { results: out };
    }
  }

  global.taiwantong = global.taiwantong || {};
  global.taiwantong.maps = { version: '1.2.0', Map, LatLng, LatLngBounds, Point, Size, MVCObject, MVCArray, Marker, Polyline, Polygon, Circle, Rectangle, InfoWindow, OverlayView, TrafficLayer, SymbolPath,
    DirectionsService, PlannerService, DirectionsRenderer, DirectionsStatus, TravelMode, Geocoder, GeocoderStatus: { OK: 'OK', ZERO_RESULTS: 'ZERO_RESULTS', ERROR: 'ERROR' }, MapTypeId: { ROADMAP: 'roadmap', ...Object.fromEntries(MAP_STYLE_NAMES.map(k => [k.toUpperCase(), k])) },
    mapStyles: MAP_STYLE_NAMES.map(name => ({ name, label: MAP_STYLES[name].label, dark: MAP_STYLES[name].dark, swatch: { land: MAP_STYLES[name].land, water: MAP_STYLES[name].water, green: MAP_STYLES[name].green[1], road: MAP_STYLES[name].roads.motorway, casing: MAP_STYLES[name].casing } })),
    vehicleIcons: Object.entries(VEHICLE_ICONS).map(([name, v]) => ({ name, label: v.label, color: v.color })),
    markerPresets: Object.entries(MARKER_PRESETS).map(([name, [color, label]]) => ({ name, label, color })), markerShapes: Object.entries(MARKER_SHAPES).map(([name, label]) => ({ name, label })),
    ControlPosition: { TOP_LEFT: 1, TOP_CENTER: 2, TOP_RIGHT: 3, LEFT_TOP: 5, RIGHT_TOP: 7, LEFT_CENTER: 4, RIGHT_CENTER: 8, LEFT_BOTTOM: 6, RIGHT_BOTTOM: 9, BOTTOM_LEFT: 10, BOTTOM_CENTER: 11, BOTTOM_RIGHT: 12 },
    event, geometry: { spherical, encoding }, _internal: { projX, projY, unX, unY, tileLon, tileLat } };
})(typeof window !== 'undefined' ? window : globalThis);
