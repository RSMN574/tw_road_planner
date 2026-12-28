#!/usr/bin/env node
// osm-lanes.mjs — 從 OSM PBF 抽出車道標籤（v1.27），寫到道路圖資料夾的 lanes-extra.json；車道級導航用（server/osm/lanes.mjs）
//   turn:lanes（每個車道的箭頭）、lanes:forward／backward（各方向車道數）、motorcycle:lanes（禁行機車的車道）、bus:lanes（公車專用道）；都含 :forward／:backward
// 用法：npm run osm:lanes [-- --pbf 檔案 --dir 道路圖資料夾]（預設：data/osm/raw 最新的 PBF、data/osm/graph/current.json 指的資料夾）
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scan } from '../../server/osm/pbf.mjs';
import { parseCli } from './cli.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), cli = parseCli(['pbf', 'dir', 'raw']);
const rawDir = path.resolve(cli.str('raw') || path.join(ROOT, 'data/osm/raw'));
let pbf = cli.str('pbf') || cli.rest.find(x => /\.osm\.pbf$/i.test(x));
if (!pbf) { const c = existsSync(rawDir) ? readdirSync(rawDir).filter(f => f.endsWith('.osm.pbf')).map(f => ({ f, t: statSync(path.join(rawDir, f)).mtimeMs })).sort((a, b) => b.t - a.t || b.f.localeCompare(a.f)) : []; if (c.length) pbf = path.join(rawDir, c[0].f); }
if (!pbf || !existsSync(pbf)) { console.error('✗ 找不到 OSM PBF；用 --pbf 指定，或先 npm run osm:download'); process.exit(1); }
let dir = cli.str('dir');
if (!dir) { const cur = path.join(ROOT, 'data/osm/graph/current.json'); if (!existsSync(cur)) { console.error('✗ 沒有 data/osm/graph/current.json；先 npm run osm:build，或用 --dir 指定'); process.exit(1); } dir = path.join(ROOT, 'data/osm/graph', JSON.parse(readFileSync(cur, 'utf8')).dir); }
dir = path.resolve(dir);
console.log(`讀取 ${pbf}`);
const t0 = Date.now(), ways = {}, st = { highwayWays: 0, laneCount: 0, turnLanes: 0, laneDirection: 0, motorcycle: 0, bus: 0 };
const TAGS = [['turn:lanes', 't'], ['motorcycle:lanes', 'm'], ['bus:lanes', 'b']], num = v => { const n = parseInt(v, 10); return n > 0 && n < 20 ? n : 0; };
scan(pbf, { way(id, refs, t) {
  if (!t || !t.highway) return; st.highwayWays++; if (t.lanes) st.laneCount++;
  const x = {}; for (const [k, c] of TAGS) { if (t[k]) x[c + 'l'] = t[k]; if (t[k + ':forward']) x[c + 'f'] = t[k + ':forward']; if (t[k + ':backward']) x[c + 'b'] = t[k + ':backward']; }
  const f = num(t['lanes:forward']), b = num(t['lanes:backward']); if (f) x.lf = f; if (b) x.lb = b;
  if (x.tl || x.tf || x.tb) st.turnLanes++; if (f || b) st.laneDirection++; if (x.ml || x.mf || x.mb) st.motorcycle++; if (x.bl || x.bf || x.bb) st.bus++;
  if (Object.keys(x).length) ways[String(id)] = x;
} });
const out = path.join(dir, 'lanes-extra.json'), doc = { builtAt: new Date().toISOString(), source: path.basename(pbf), stats: st, ways };
writeFileSync(out + '.tmp', JSON.stringify(doc)); renameSync(out + '.tmp', out);
console.log(`✅ ${out}：道路 ${st.highwayWays} 條，有車道箭頭 ${st.turnLanes}、各方向車道數 ${st.laneDirection}、機車車道限制 ${st.motorcycle}、公車專用道 ${st.bus}；只有車道數 ${st.laneCount}（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
