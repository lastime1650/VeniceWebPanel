// 나무 임포스터 굽기: maplab/tree-bake.html 을 Edge(headless)로 열어 방위 n 장 아틀라스 → public/plant-models/<asset>/imp_c.png, imp_n.png + tree.json 의 imp
//  node scripts/seoul/tree-bake.mjs <asset> [lod=bake] [n=16] [cell=512]   (vite 개발 서버 5173 필요)
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
const [asset, lod = 'bake', n = '16', cell = '512'] = process.argv.slice(2);
const OUT = path.join('public/plant-models', asset);
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage();
p.on('console', (m) => { if (m.type() === 'error') console.log('page:', m.text()); });
await p.goto(`http://localhost:5173/maplab/tree-bake.html?asset=${asset}&lod=${lod}&n=${n}&cell=${cell}`);
await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
const r = await p.evaluate(() => window.bake());
await b.close();
for (const k of ['c', 'n']) fs.writeFileSync(path.join(OUT, `imp_${k}.png`), Buffer.from(r[k].split(',')[1], 'base64'));
// 투명 자리 색·법선을 이웃 값으로 채움 (밉맵 테두리)
execFileSync('python', ['scripts/seoul/tree-imp-fill.py', path.join(OUT, 'imp_c.png'), path.join(OUT, 'imp_n.png'), String(r.imp.cell)], { stdio: 'inherit' });
const metaP = path.join(OUT, 'tree.json'), meta = JSON.parse(fs.readFileSync(metaP, 'utf8'));
meta.imp = r.imp;
if (lod === 'bake' && meta.bake) { fs.rmSync(path.join(OUT, meta.bake.file), { force: true }); delete meta.bake; }   // 굽기용 전체 잎 메시는 배포하지 않음
fs.writeFileSync(metaP, JSON.stringify(meta, null, 1));
console.log('imp', JSON.stringify(r.imp));
