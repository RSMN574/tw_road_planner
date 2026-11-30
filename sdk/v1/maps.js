/*! 台灣通地圖 JavaScript SDK v1.0（taiwantong.maps）— 語法與 Google Maps JavaScript API 相同的常用子集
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
  const ROAD = { motorway: ['#F59E0B', 3.2], trunk: ['#FB923C', 2.8], primary: ['#FCD34D', 2.4], secondary: ['#FDE68A', 2.0], tertiary: ['#FFFFFF', 1.8], motorway_link: ['#F59E0B', 1.6], trunk_link: ['#FB923C', 1.5], primary_link: ['#FCD34D', 1.4], secondary_link: ['#FDE68A', 1.3], tertiary_link: ['#FFFFFF', 1.2], unclassified: ['#FFFFFF', 1.4], residential: ['#FFFFFF', 1.3], road: ['#FFFFFF', 1.2], living_street: ['#F1F5F9', 1.2], busway: ['#BFDBFE', 1.2], service: ['#FFFFFF', 0.9], track: ['#D6B38A', 0.9], pedestrian: ['#E2E8F0', 1.0], footway: ['#F0A0A0', 0.7], path: ['#C8B9A6', 0.7], cycleway: ['#93C5FD', 0.8], steps: ['#E09090', 0.8], ferry: ['#60A5FA', 1.0] };
  const ROAD_DARK = { motorway: '#C98A2B', trunk: '#B9772F', primary: '#8F7A3A', secondary: '#6F6A48', tertiary: '#4A5263', unclassified: '#424A59', residential: '#3D4452', service: '#343A46', footway: '#7A4A4A', cycleway: '#3A5F8F', ferry: '#3B7FA3' };
  const ORDER = ['path', 'footway', 'steps', 'cycleway', 'track', 'service', 'pedestrian', 'living_street', 'road', 'residential', 'unclassified', 'busway', 'tertiary_link', 'secondary_link', 'primary_link', 'trunk_link', 'motorway_link', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway', 'ferry'];
  const THEME = {
    light: { bg: '#F2EFE9', sea: '#AAD3DF', land: '#F2EFE9', water: '#AAD3DF', river: '#8CC4D6', green: ['#D5EDC4', '#CDEBB8', '#ADD19E', '#D5EDC4', '#EEF0D5', '#D1E0C3', '#F5E9C6', '#C9E1D6', '#C3E6B1', '#B9DBA6'], casing: '#CBD5E1', rail: '#8A8A8A', railDash: '#FFFFFF', subway: '#7B5BA6', admin4: '#9C7FB8', admin7: '#B9A6CC', label: '#333333', road: '#555555', station: '#1A5FB4', landmark: '#6B4E16', halo: '#FFFFFF' },
    dark: { bg: '#1B1E24', sea: '#0F2B3A', land: '#1B1E24', water: '#123448', river: '#1D4A63', green: ['#20321F', '#1E3322', '#1A2E1F', '#20321F', '#252A1E', '#212C22', '#2E2A1E', '#1C2E2A', '#1F3420', '#1A2F1E'], casing: '#232833', rail: '#6C717A', railDash: '#2A2F38', subway: '#9C7CD0', admin4: '#7E6A99', admin7: '#5C5070', label: '#E3E6EA', road: '#C4C9D0', station: '#8AB4F8', landmark: '#D9B97A', halo: '#151922' }
  };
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
      const at = document.createElement('div'); at.innerHTML = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" style="color:inherit">OpenStreetMap</a> contributors・台灣通'; Object.assign(at.style, { position: 'absolute', right: '4px', bottom: '2px', font: '10px sans-serif', color: '#555', background: 'rgba(255,255,255,.75)', padding: '1px 4px', borderRadius: '3px', pointerEvents: 'auto' }); div.appendChild(at); this._attr = at;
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
    setOptions(o) { Object.assign(this._o, o || {}); if (o && o.center) this.setCenter(o.center); if (o && o.zoom != null) this.setZoom(o.zoom); if (o && 'zoomControl' in o) this._zc.style.display = o.zoomControl === false || this._o.disableDefaultUI ? 'none' : ''; this._dirty(); }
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
      const ctx = this._cv.getContext('2d'), P = THEME[this._o.theme === 'dark' ? 'dark' : 'light'], W = this._W, H = this._H, Z = this._z, s = 2 ** Z, d = this._dpr;
      ctx.setTransform(d, 0, 0, d, 0, 0); ctx.fillStyle = P.bg; ctx.fillRect(0, 0, W, H);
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
      for (const pass of [0, 1]) for (const hw of ORDER) for (const [t, ox, oy, k] of R) { const p = t.paths[hw]; if (!p) continue; const st = ROAD[hw] || ['#FFFFFF', 1]; ctx.setTransform(d * k, 0, 0, d * k, d * ox, d * oy); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; if (pass === 0) { if (st[1] < 1) continue; ctx.strokeStyle = P.casing; lw(k, st[1] * zk + 1.4); } else { ctx.strokeStyle = this._o.theme === 'dark' ? ROAD_DARK[hw] || ROAD_DARK.residential : st[0]; lw(k, st[1] * zk); } ctx.stroke(p); }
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
        const w = ctx.measureText(c.text).width + 6, ty = c.road ? c.y + 4 : c.l.kind === 8 ? c.y + 4 : c.y - 7, bb = [c.x - w / 2, ty - fs, c.x + w / 2, ty + 3];
        if (placed.some(p => !(bb[2] < p[0] || p[2] < bb[0] || bb[3] < p[1] || p[3] < bb[1]))) continue; placed.push(bb); if (placed.length > 120) break;
        const col = c.road ? P.road : c.l.kind === 9 ? P.station : c.l.kind === 10 ? P.landmark : P.label;
        if (!c.road && c.l.kind === 9) { ctx.beginPath(); ctx.arc(c.x, c.y, 3.5, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke(); }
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
  const PIN = (c = '#EA4335') => `<svg xmlns="http://www.w3.org/2000/svg" width="27" height="43" viewBox="0 0 27 43"><path d="M13.5 0C6 0 0 6 0 13.5 0 23.6 13.5 43 13.5 43S27 23.6 27 13.5C27 6 21 0 13.5 0z" fill="${c}" stroke="rgba(0,0,0,.25)"/><circle cx="13.5" cy="13.5" r="5" fill="#fff" fill-opacity=".9"/></svg>`;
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
    _anchor() { const i = this._o.icon; if (i && typeof i === 'object' && i.anchor) return [i.anchor.x, i.anchor.y]; if (i && typeof i === 'object' && i.path != null) return [0, 0]; if (i && typeof i === 'object' && i.scaledSize) return [i.scaledSize.width / 2, i.scaledSize.height]; return i ? [16, 32] : [13.5, 43]; }
    _render() {
      if (!this._el) return; const i = this._o.icon, L = this._o.label; let h;
      if (i && typeof i === 'object' && i.path === SymbolPath.CIRCLE) { const r = (i.scale || 6); h = `<svg width="${2 * r + 4}" height="${2 * r + 4}" style="position:absolute;left:${-r - 2}px;top:${-r - 2}px"><circle cx="${r + 2}" cy="${r + 2}" r="${r}" fill="${esc(i.fillColor || '#4285F4')}" fill-opacity="${i.fillOpacity ?? 1}" stroke="${esc(i.strokeColor || '#fff')}" stroke-width="${i.strokeWeight ?? 2}"/></svg>`; }
      else if (i) { const url = typeof i === 'string' ? i : i.url, sz = typeof i === 'object' && i.scaledSize ? i.scaledSize : null, [ax, ay] = this._anchor(); h = `<img src="${esc(url)}" alt="" draggable="false" style="position:absolute;left:${-ax}px;top:${-ay}px;${sz ? `width:${sz.width}px;height:${sz.height}px` : ''}">`; }
      else h = `<div style="position:absolute;left:-13.5px;top:-43px">${PIN(this._o.color)}</div>`;
      if (L) { const t = typeof L === 'string' ? { text: L } : L; h += `<div style="position:absolute;left:-14px;top:${i ? -24 : -36}px;width:28px;text-align:center;font:${t.fontWeight || 600} ${t.fontSize || '13px'} ${t.fontFamily || 'sans-serif'};color:${esc(t.color || '#fff')}">${esc(t.text)}</div>`; }
      this._el.innerHTML = h; this._el.title = this._o.title || ''; this._el.style.opacity = this._o.opacity; this._el.style.zIndex = this._zIndex;
    }
    _place(m) { if (!this._el) return; if (!this._pos || this._o.visible === false) { this._el.style.display = 'none'; return; } const [x, y] = m._toPx(this._pos), off = x < -60 || y < -60 || x > m._W + 60 || y > m._H + 60; this._el.style.display = off ? 'none' : ''; this._el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; }
    getPosition() { return this._pos; } setPosition(p) { this._pos = LL(p); event.trigger(this, 'position_changed'); this._redraw(); }
    getTitle() { return this._o.title; } setTitle(t) { this._o.title = t; this._render(); }
    getIcon() { return this._o.icon; } setIcon(i) { this._o.icon = i; this._render(); this._redraw(); }
    getLabel() { return this._o.label; } setLabel(l) { this._o.label = l; this._render(); }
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
  const TravelMode = { DRIVING: 'DRIVING', WALKING: 'WALKING', BICYCLING: 'BICYCLING', TRANSIT: 'TRANSIT', TWO_WHEELER: 'TWO_WHEELER' };
  const DirectionsStatus = { OK: 'OK', NOT_FOUND: 'NOT_FOUND', ZERO_RESULTS: 'ZERO_RESULTS', INVALID_REQUEST: 'INVALID_REQUEST', OVER_QUERY_LIMIT: 'OVER_QUERY_LIMIT', REQUEST_DENIED: 'REQUEST_DENIED', UNKNOWN_ERROR: 'UNKNOWN_ERROR' };
  const MODE = { DRIVING: 'car', WALKING: 'walk', BICYCLING: 'bike', TWO_WHEELER: 'moto' };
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
      const via = (req.waypoints || []).map(w => LL(w.location || w)).filter(Boolean), q = new URLSearchParams({ from: o.toUrlValue(), to: d.toUrlValue(), mode: MODE[mode] || 'car', alternatives: req.provideRouteAlternatives ? '1' : '0' });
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
      const q = new URLSearchParams({ from: o.toUrlValue(), to: d.toUrlValue() }); if (req.transitOptions && req.transitOptions.departureTime) q.set('depart', new Date(req.transitOptions.departureTime).toISOString());
      const j = await (await fetch(`${this._base}/api/v1/transit/plan?${q}`)).json();
      if (!j.ok) throw Object.assign(new Error(j.error && j.error.message), { status: DirectionsStatus.ZERO_RESULTS });
      if (!j.data.itineraries.length) throw Object.assign(new Error('找不到大眾運輸方案'), { status: DirectionsStatus.ZERO_RESULTS });
      return { request: req, status: 'OK', routes: j.data.itineraries.map(it => {
        const path = [], b = new LatLngBounds(), steps = (it.legs || []).map(l => { const g = (l.geometry && l.geometry.coords) || []; const pts = g.map(([lo, la]) => new LatLng(la, lo)); pts.forEach(p => { path.push(p); b.extend(p); }); return { travel_mode: /WALK|TRANSFER/.test(l.type) ? 'WALKING' : 'TRANSIT', instructions: l.routeName ? `搭乘 ${l.routeName}${l.headsign ? ' 往 ' + l.headsign : ''}` : '步行', duration: { value: l.durationS || 0, text: fmtT(l.durationS || 0) }, path: pts, transit: l.routeName ? { line: { short_name: l.routeName, name: l.routeName, vehicle: { type: l.type } }, departure_stop: { name: l.from && l.from.name }, arrival_stop: { name: l.to && l.to.name }, departure_time: { value: new Date(l.departAt) }, arrival_time: { value: new Date(l.arriveAt) }, num_stops: l.stops, headsign: l.headsign } : undefined, distance: l.distanceM != null ? { value: l.distanceM, text: fmtD(l.distanceM) } : undefined }; });
        return { summary: (it.legs || []).filter(l => l.routeName).map(l => l.routeName).join(' → '), bounds: b, overview_path: path, overview_polyline: encoding.encodePath(path), legs: [{ duration: { value: it.durationS, text: fmtT(it.durationS) }, distance: { value: 0, text: '' }, steps, start_location: path[0], end_location: path[path.length - 1], departure_time: { value: new Date(it.departAt) }, arrival_time: { value: new Date(it.arriveAt) } }], fare: it.fare && it.fare.complete ? { value: it.fare.total, currency: 'TWD', text: `NT${it.fare.total}` } : undefined, taiwantong: { transfers: it.transfers, walkM: it.walkM, raw: it } };
      }) };
    }
  }
  class DirectionsRenderer extends MVCObject {
    constructor(o = {}) { super(); this._o = { suppressMarkers: false, preserveViewport: false, polylineOptions: {}, routeIndex: 0, ...o }; this._ov = []; this._map = null; if (o.map) this.setMap(o.map); if (o.directions) this.setDirections(o.directions); }
    setMap(m) { this._map = m || null; this._show(); } getMap() { return this._map; }
    setDirections(d) { this._d = d; this._show(); event.trigger(this, 'directions_changed'); } getDirections() { return this._d; }
    setRouteIndex(i) { this._o.routeIndex = i; this._show(); } getRouteIndex() { return this._o.routeIndex; }
    setOptions(o) { Object.assign(this._o, o); this._show(); }
    _show() {
      for (const o of this._ov) o.setMap(null); this._ov = []; const r = this._d && this._d.routes && this._d.routes[this._o.routeIndex]; if (!this._map || !r) return;
      this._ov.push(new Polyline({ path: r.overview_path, strokeColor: '#1A73E8', strokeWeight: 6, strokeOpacity: 0.9, zIndex: 10, ...this._o.polylineOptions, map: this._map }));
      if (!this._o.suppressMarkers) { const leg = r.legs[0]; this._ov.push(new Marker({ position: leg.start_location, map: this._map, label: 'A' }), new Marker({ position: leg.end_location, map: this._map, label: 'B' })); }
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
  global.taiwantong.maps = { version: '1.0.0', Map, LatLng, LatLngBounds, Point, Size, MVCObject, MVCArray, Marker, Polyline, Polygon, Circle, Rectangle, InfoWindow, OverlayView, TrafficLayer, SymbolPath,
    DirectionsService, DirectionsRenderer, DirectionsStatus, TravelMode, Geocoder, GeocoderStatus: { OK: 'OK', ZERO_RESULTS: 'ZERO_RESULTS', ERROR: 'ERROR' }, MapTypeId: { ROADMAP: 'roadmap' },
    ControlPosition: { TOP_LEFT: 1, TOP_CENTER: 2, TOP_RIGHT: 3, LEFT_TOP: 5, RIGHT_TOP: 7, LEFT_CENTER: 4, RIGHT_CENTER: 8, LEFT_BOTTOM: 6, RIGHT_BOTTOM: 9, BOTTOM_LEFT: 10, BOTTOM_CENTER: 11, BOTTOM_RIGHT: 12 },
    event, geometry: { spherical, encoding }, _internal: { projX, projY, unX, unY, tileLon, tileLat } };
})(typeof window !== 'undefined' ? window : globalThis);
