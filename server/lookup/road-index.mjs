// road-index.mjs — 路名、路口、門牌的索引檔（v1.28）：格式、讀寫、文字正規化
// tools/osm/osm-roads.mjs 產生 roads.twrix，放在道路圖資料夾；server/lookup/road-search.mjs 用它回答搜尋。
//
// 記憶體只放路名與每條路的摘要（全台約 20 萬個路名）；路口與門牌（數百萬筆）留在磁碟，查到哪條路才讀那一小段。
// 檔案：'TWRIX1\0\0' ＋ 表頭長度（uint32）＋ 表頭 JSON ＋ 對齊 8 bytes 的各區段
import { closeSync, fstatSync, openSync, readSync, writeSync } from 'node:fs';

const MAGIC = 'TWRIX1\0\0', TYPES = { u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i32: Int32Array };
export const ROAD_FILE = 'roads.twrix', DISK = ['addr', 'cross'];                     // 這兩段不載入記憶體
const typeOf = a => Object.keys(TYPES).find(k => a instanceof TYPES[k]);
const pad8 = n => (8 - (n % 8)) % 8;

// ---------- 文字 ----------
const DIGIT = { 〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
// 一段＝1段、二十三街＝23街、五〇一＝501；單獨的「十」＝10
export const foldNumerals = s => s.replace(/[〇零一二三四五六七八九十]+/g, m => {
  if (!m.includes('十')) return [...m].map(c => DIGIT[c]).join('');
  const p = m.split('十'); if (p.length > 2 || p[0].length > 1 || p[1].length > 1) return m;
  return String((p[0] ? DIGIT[p[0]] : 1) * 10 + (p[1] ? DIGIT[p[1]] : 0));
});
export const plain = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/台/g, '臺');
export const fold = s => foldNumerals(plain(s));
// 路線編號 → 一般說法：國道1號、台61線、縣道178、苗12
export function refLabel(ref, highway) {
  const m = /^(\d{1,3})([甲乙丙丁戊己庚辛]?)$/.exec(ref.normalize('NFKC').replace(/^[台臺](?=\d)/, '').replace(/線$/, '')); if (!m) return /^\p{Script=Han}{1,3}\d+/u.test(ref) ? ref : null;
  const n = +m[1]; if (/^motorway/.test(highway) && [1, 2, 3, 4, 5, 6, 8, 10].includes(n)) return `國道${n}號${m[2]}`;
  return n < 100 ? `台${n}${m[2]}線` : `縣道${n}${m[2]}`;
}
// 門牌「2之4號」「12-1」→ [2, 4]；不是號碼的（「臨」「附」…）回 null
export function parseDoor(s) { const m = /^(\d{1,5})(?:(?:之|-)(\d{1,4}))?(?:號.*)?$/.exec(plain(s)); return m && +m[1] > 0 && +m[1] < 65536 ? [+m[1], +(m[2] || 0)] : null; }

// ---------- 讀寫 ----------
export function writeRoadIndex(file, { meta, arrays, names, folded }) {
  const secs = { ...arrays, names: new Uint8Array(Buffer.from(names.join('\n'))), folded: new Uint8Array(Buffer.from(folded.join('\n'))) }, list = []; let off = 0;
  for (const [name, a] of Object.entries(secs)) { list.push({ name, type: typeOf(a), offset: off, length: a.length }); off += a.byteLength + pad8(a.byteLength); }
  const head = Buffer.from(JSON.stringify({ version: 1, meta, sections: list })), pre = Buffer.alloc(12); pre.write(MAGIC, 0, 'latin1'); pre.writeUInt32LE(head.length, 8);
  const fd = openSync(file, 'w'), put = b => { for (let p = 0; p < b.length;) p += writeSync(fd, b, p, Math.min(b.length - p, 1 << 26)); };
  try { put(pre); put(head); put(Buffer.alloc(pad8(12 + head.length))); for (const a of Object.values(secs)) { put(Buffer.from(a.buffer, a.byteOffset, a.byteLength)); put(Buffer.alloc(pad8(a.byteLength))); } } finally { closeSync(fd); }
}
export function openRoadIndex(file) {
  const fd = openSync(file, 'r');
  try {
    const read = (pos, n) => { const b = Buffer.alloc(n); let p = 0; while (p < n) { const k = readSync(fd, b, p, n - p, pos + p); if (!k) throw new Error(`${file} 不完整`); p += k; } return b; };
    const pre = read(0, 12); if (pre.toString('latin1', 0, 8) !== MAGIC) throw new Error(`${file} 不是路名索引檔`);
    const hl = pre.readUInt32LE(8), head = JSON.parse(read(12, hl).toString('utf8')), base = 12 + hl + pad8(12 + hl); if (head.version !== 1) throw new Error(`路名索引版本 ${head.version} 不支援，請重新執行 npm run osm:roads`);
    const S = {}, at = {}, view = (T, b) => new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    let end = 0; for (const s of head.sections) { const T = TYPES[s.type], bytes = s.length * T.BYTES_PER_ELEMENT; end = Math.max(end, base + s.offset + bytes); at[s.name] = { pos: base + s.offset, T, n: s.length }; if (!DISK.includes(s.name)) S[s.name] = view(T, read(base + s.offset, bytes)); }
    if (fstatSync(fd).size < end) throw new Error(`${file} 不完整`);
    const text = k => Buffer.from(S[k].buffer).toString('utf8'), names = text('names').split('\n'), folded = '\n' + text('folded') + '\n'; delete S.names; delete S.folded;
    const start = new Uint32Array(names.length + 1); for (let i = 0, p = 0; i < names.length; i++) { start[i] = p; p = folded.indexOf('\n', p + 1); } start[names.length] = folded.length - 1;
    return { meta: head.meta, names, folded, start, ...S, slice: (k, i, n) => (n ? view(at[k].T, read(at[k].pos + i * at[k].T.BYTES_PER_ELEMENT, n * at[k].T.BYTES_PER_ELEMENT)) : new at[k].T(0)), close: () => closeSync(fd) };
  } catch (e) { closeSync(fd); throw e; }
}
