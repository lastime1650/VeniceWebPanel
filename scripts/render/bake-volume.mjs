// 빛 볼륨 굽기 (1단계: 브라우저에서 칸 나누기) → refs/bake/<area>/vox.*  그 다음 bake-trace.mjs 가 광선 추적
//  node scripts/render/bake-volume.mjs [area=yangjae] [cell=1]
//  maplab(vite 5173)을 headless Edge 로 열어 'real' + replica 빛으로 복제 구역을 다 지은 뒤 photoreal/voxelize.ts 를 부름.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const await_md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from './render-lock.mjs';
import { guardBrowser } from './lab-load.mjs';
const [area = 'yangjae', cellArg = '1'] = process.argv.slice(2);
// 구역 상자 (지도 좌표 m): 양재 = 파노라마 지점 둘레 + 지하차도 진입로 여유
// <구역>-3d: 같은 상자를 ?ground=3d (복제 핵심부도 실제 땅) 기하로 굽기 (render-core 2026-12-14: ground=3d 에서 지하차도가 1.9 m 올라가
//  끔 기하로 구운 볼륨의 천장 칸이 하늘을 봄). BAKE_QUERY 로 다른 쿼리도 붙일 수 있음
const BASE_AREA = area.replace(/-3d$/, '');
const QUERY = [area.endsWith('-3d') ? 'ground=3d' : '', process.env.BAKE_QUERY || ''].filter(Boolean).join('&');
const BOX0 = { yangjae: { x0: -7300, x1: -6920, z0: 1850, z1: 2200, y0: -10, y1: 22, center: [-7110, 2030] } }[BASE_AREA];
// 시험: BAKE_BOX='x0,x1,z0,z1' 로 작은 상자
const BOX = process.env.BAKE_BOX ? (([x0, x1, z0, z1]) => ({ ...BOX0, x0, x1, z0, z1, center: [(x0 + x1) / 2, (z0 + z1) / 2] }))(process.env.BAKE_BOX.split(',').map(Number)) : BOX0;
const cell = +cellArg;
const dims = [Math.round((BOX.x1 - BOX.x0) / cell), Math.round((BOX.y1 - BOX.y0) / cell), Math.round((BOX.z1 - BOX.z0) / cell)];
const OUT = path.join('refs', 'bake', process.env.BAKE_BOX ? area + '-test' : area); fs.mkdirSync(OUT, { recursive: true });
await acquireRenderLock(`bake-volume ${area}`);   // 무거운 렌더는 한 번에 하나
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const p = await b.newPage({ viewport: { width: 800, height: 600 } });
// vite HMR 끊기: 다른 세션의 파일 저장으로 페이지가 새로 고쳐지지 않게 (가짜 웹소켓 — 서버 메시지가 안 옴)
await p.routeWebSocket(/.*/, () => {});
p.on('console', (m) => { const t = m.text(); if (/^\[vox\]|error/i.test(t)) console.log(t.slice(0, 300)); });
p.on('crash', () => console.log('[vox] PAGE CRASH'));
// 다른 세션이 파일을 고치면 vite 가 페이지를 새로 고침 → 처음부터 다시 (최대 8번)
let res = null;
for (let attempt = 0; attempt < 8 && !res; attempt++) { try {
await p.goto('http://localhost:5173/maplab/?light=replica' + (QUERY ? '&' + QUERY : ''), { waitUntil: 'load', timeout: 150000 });
await p.waitForFunction(() => window.__lab?.world, null, { timeout: 150000 });
res = await p.evaluate(async ({ BOX, dims, cell, DEBUG, TREES, LEAF }) => {
  const vx0 = await import('/src/character/render/photoreal/voxelize.ts');
  vx0.install();   // 같은 모듈 그래프의 inject (vite ?t= 로 두 벌이 되지 않게)
  const L = window.__lab;
  const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change'));   // 새 맵 = 고리 달린 재질
  await new Promise((r) => setTimeout(r, 800));
  const w = L.world;
  const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
  L.walker.visible = false; window.__labHold = true; L.pano.enabled = false;
  L.walker.position.set(BOX.center[0], 0, BOX.center[1]);
  L.camera.position.set(BOX.center[0], 3, BOX.center[1]); L.controls.target.set(BOX.center[0] + 10, 2, BOX.center[1]); L.controls.update();
  for (let k = 0; k < 400; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 25 && sts.every((q) => !q.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
  console.log('[vox] world loaded, chunks ' + w.states.size);
  await new Promise((r) => setTimeout(r, 4000));
  L.renderer.render(L.scene, L.camera); console.log('[vox] normal render ok');
  const vx = await import('/src/character/render/photoreal/voxelize.ts');
  // maplab 프레임 고리 멈춤 (굽는 동안 하늘·안개·해를 되살리지 않게)
  window.requestAnimationFrame = () => 0; await new Promise((r) => setTimeout(r, 300));
  window.__voxLeafSolid = LEAF === 'solid';   // VOX_LEAF=solid: 잎 카드 알파 구멍 무시 (voxelize.ts)
  const t0 = performance.now();
  const box = { min: [BOX.x0, BOX.y0, BOX.z0], dims, cell, topTo: 220, debugLayer: DEBUG };
  // VOX_TREES=replica (렌더 세션 2026-12-10): 복제 구역(replica:…) 나무만 채움 — v1 볼륨과 같은 나무 내용 (가로수 타일 96 무리는 treeAO 가 맡음)
  const treeOk = (o) => { if (TREES !== 'replica') return true; let t = false, rep = false; for (let q = o; q; q = q.parent) { if (q.name?.startsWith('trees:')) t = true; if (q.name?.startsWith('replica:')) rep = true; } return !t || rep; };
  let nTreeSkip = 0;
  const r = await vx.voxelize(L.renderer, L.scene, L.camera, box, (o) => { const ok = o !== L.walker && !L.walker.children.includes(o); if (ok && !treeOk(o)) { nTreeSkip++; return false; } return ok; }, 2, (t) => console.log('[vox] ' + t));
  console.log('[vox] trees: ' + (TREES || 'all') + ', skipped tree meshes ' + nTreeSkip);
  console.log('[vox] done ' + ((performance.now() - t0) / 1000).toFixed(1) + ' s');
  window.__vox = r;
  return { n: r.data.length };
}, { BOX, dims, cell, DEBUG: process.env.BAKE_DEBUG ? +process.env.BAKE_DEBUG : undefined, TREES: process.env.VOX_TREES || '', LEAF: process.env.VOX_LEAF || '' });
} catch (e) { console.log('[vox] retry after: ' + String(e).slice(0, 120)); } }
if (!res) throw new Error('bake failed');
console.log('voxels bytes', res.n);
// 조각으로 꺼내기
const parts = [];
for (let i = 0; i < res.n; i += 4 << 20) parts.push(Buffer.from(await p.evaluate(async ({ i }) => (await import('/src/character/render/photoreal/voxelize.ts')).toB64(window.__vox.data, i, Math.min(window.__vox.data.length, i + (4 << 20))), { i }), 'base64'));
fs.writeFileSync(path.join(OUT, 'vox.bin'), Buffer.concat(parts));
const hb = await p.evaluate(async () => { const vx = await import('/src/character/render/photoreal/voxelize.ts'); const r = window.__vox; return [vx.toB64(new Uint8Array(r.height.buffer)), vx.toB64(r.heightAlb)]; });
fs.writeFileSync(path.join(OUT, 'height.f32'), Buffer.from(hb[0], 'base64'));
fs.writeFileSync(path.join(OUT, 'height-alb.bin'), Buffer.from(hb[1], 'base64'));
// 땅 판 (오케스트레이터 2026-12-14): 어떤 땅으로 구웠는지 — ?groundv=<이름> 미리보기면 public/seoul-ground-<이름>/, 아니면 public/seoul-ground/
const gv = (QUERY.match(/(?:^|&)groundv=([a-z0-9-]+)/) || [])[1];
const gIdx = path.join('public', gv ? `seoul-ground-${gv}` : 'seoul-ground', 'index.json');
const ground = (() => { try { const b = fs.readFileSync(gIdx); const j = JSON.parse(b.toString('utf8')); return { dir: path.dirname(gIdx), version: j.version, builtAt: j.builtAt, baseHash: j.baseHash ?? null, md5: (await_md5(b)) }; } catch (e) { return { error: String(e).slice(0, 100) }; } })();
fs.writeFileSync(path.join(OUT, 'vox.json'), JSON.stringify({ min: [BOX.x0, BOX.y0, BOX.z0], dims, cell, made: new Date().toISOString(), query: QUERY, ground }));
// 확인용: 바닥 위 두 층(지하차도 바닥·지면) 채움 그림
await b.close();
console.log('ok', dims.join('x'));
