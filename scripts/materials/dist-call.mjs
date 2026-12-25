// materials session: open the deployed call page (3847 /beta/?scene=seoul, no call started) under the render lock;
//  record console errors, HTTP >= 400, KTX2 requests of the new Poly Haven sets, and a screenshot.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from '../render/render-lock.mjs';
import { guardBrowser } from '../render/lab-load.mjs';
const out = 'refs/materials/shots/dist-call'; fs.mkdirSync(out, { recursive: true });
const NEW = /\/textures\/pbr\/(clean_asphalt_2k|square_concrete_pavers_2k|interlocking_concrete_pavers|worn_asphalt|grooved_concrete_driveway|concrete_floor_02|rubber_tiles|playground_sand|park_dirt|rubberized_track|sand_01|brown_mud_dry|sparse_grass|forest_leaves_02|brown_mud_leaves_01|farm_soil|gravel|river_small_rocks|bark_platanus|sakura_bark|metasequoia_bark)\/.*\.ktx2/;
await acquireRenderLock('materials-dist-call');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--use-fake-ui-for-media-stream'] });
guardBrowser(b);
const res = { errors: [], http: [], newKtx2: [], ktx2All: 0, jpgPbr: 0 };
try {
  const p = await b.newPage({ viewport: { width: 900, height: 900 } });
  p.on('console', (m) => { if (m.type() === 'error') res.errors.push(m.text().slice(0, 300)); });
  p.on('pageerror', (e) => res.errors.push('pageerror ' + String(e).slice(0, 300)));
  p.on('response', (r) => { const u = r.url().replace(/^https?:\/\/[^/]+/, ''); if (r.status() >= 400) res.http.push(`${r.status()} ${u}`);
    if (/\/textures\/pbr\/.*\.ktx2/.test(u)) res.ktx2All++; if (/\/textures\/pbr\/.*\.jpg/.test(u)) res.jpgPbr++; if (NEW.test(u)) res.newKtx2.push(u.split('?')[0]); });
  await p.goto('http://127.0.0.1:3847/beta/?scene=seoul', { waitUntil: 'load', timeout: 180000 });
  await p.waitForTimeout(70000);
  await p.screenshot({ path: `${out}/beta-seoul.png` });
} finally { await b.close(); }
res.newKtx2 = [...new Set(res.newKtx2)];
fs.writeFileSync(`${out}/result.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify({ ...res, newKtx2: res.newKtx2.length })); process.exit(0);
