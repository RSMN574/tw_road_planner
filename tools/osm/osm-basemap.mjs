#!/usr/bin/env node
// osm-basemap.mjs — 底圖資訊（v1.22）：陸地、水域、河流、綠地、鐵路與捷運、行政區界、地名、車站、地標 → 道路圖資料夾的 osm-basemap.twbm
// 用法：npm run osm:basemap [-- --pbf 檔案 --dir 道路圖資料夾]（預設：data/osm/raw 最新的 PBF、data/osm/graph/current.json 指的資料夾）
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCli } from './cli.mjs';
import { extractBasemap, writeBasemap } from '../../server/osm/basemap.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), cli = parseCli(['pbf', 'dir', 'raw']);
const rawDir = path.resolve(cli.str('raw') || path.join(ROOT, 'data/osm/raw'));
let pbf = cli.str('pbf') || cli.rest.find(x => /\.osm\.pbf$/i.test(x));
if (!pbf) { const c = existsSync(rawDir) ? readdirSync(rawDir).filter(f => f.endsWith('.osm.pbf')).map(f => ({ f, t: statSync(path.join(rawDir, f)).mtimeMs })).sort((a, b) => b.t - a.t || b.f.localeCompare(a.f)) : []; if (c.length) pbf = path.join(rawDir, c[0].f); }
if (!pbf || !existsSync(pbf)) { console.error('✗ 找不到 OSM PBF；用 --pbf 指定，或先 npm run osm:download'); process.exit(1); }
let dir = cli.str('dir');
if (!dir) { const cur = path.join(ROOT, 'data/osm/graph/current.json'); if (!existsSync(cur)) { console.error('✗ 沒有 data/osm/graph/current.json；先 npm run osm:build，或用 --dir 指定'); process.exit(1); } dir = path.join(ROOT, 'data/osm/graph', JSON.parse(readFileSync(cur, 'utf8')).dir); }
dir = path.resolve(dir);
console.log(`讀取 ${pbf}`);
const b = extractBasemap(pbf, { log: console.log }), out = path.join(dir, 'osm-basemap.twbm'), w = writeBasemap(out, b, { source: path.basename(pbf) });
writeFileSync(path.join(dir, 'basemap-report.json'), JSON.stringify({ builtAt: new Date().toISOString(), source: path.basename(pbf), bytes: w.bytes, ...b.stats }, null, 1));
console.log(`✅ ${out}：${b.kind.length.toLocaleString()} 個圖徵、${b.lat.length.toLocaleString()} 個點、${(w.bytes / 1048576).toFixed(1)} MB，${b.stats.seconds.toFixed(0)} 秒`);
console.log('   ' + JSON.stringify(b.stats.byKind));
