// 신속 건물 맵 실험실 화면 (잠금 아래 헤드리스 Edge): 위에서 본 것 + 거리 눈높이, 신속 켬/끔
//  node scripts/seoul/rapid/lab-shot.mjs <이름> <x> <z> [위 높이=450] [눈 방향 도=45] [out=refs/rapid/review]
//  → <out>/lab-<이름>-top-{off,rapid}.jpg, lab-<이름>-street-{off,rapid}.jpg
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';

const [name = 'yangjae', xs = '-7108', zs = '2023', tops = '450', dirs = '45', outDir = 'refs/rapid/review'] = process.argv.slice(2);
const x = +xs, z = +zs, top = +tops, dir = (+dirs * Math.PI) / 180;
await acquireRenderLock('rapid-lab-shot');
fs.mkdirSync(outDir, { recursive: true });
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const rapid of [0, 1]) {
  const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
  await p.routeWebSocket(/.*/, () => {});
  await p.goto(`http://127.0.0.1:3847/maplab/?rapid=${rapid}&light=replica`, { waitUntil: 'load', timeout: 150000 });
  await p.waitForFunction(() => window.__lab?.world, null, { timeout: 150000 });
  const tag = rapid ? 'rapid' : 'off';
  await p.evaluate(async ({ x, z }) => {
    const L = window.__lab;
    for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click();
    const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 800));
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    window.__labHold = true; L.walker.visible = false; L.walker.position.set(x, 0, z);
    const w = L.world, want = (2 * w.radius + 1) ** 2;
    for (let k = 0; k < 480; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.filter((q) => q.group).length >= want && sts.every((q) => !q.loading) && !w.buildQueue.length && !(w.detailQueue || []).filter((q) => (q.detail ?? 2) < 2).length) break; }
    await new Promise((r) => setTimeout(r, 2500));
  }, { x, z });
  // 위에서
  await p.evaluate(({ x, z, top }) => { const L = window.__lab; L.controls.minPolarAngle = 0; L.camera.position.set(x, top, z + 0.5); L.controls.target.set(x, 0, z); L.controls.update(); }, { x, z, top });
  await p.waitForTimeout(2500);
  await p.screenshot({ path: path.join(outDir, `lab-${name}-top-${tag}.jpg`), quality: 85 });
  // 거리 눈높이 1.6 m
  await p.evaluate(({ x, z, dir }) => { const L = window.__lab, w = L.world; const gy = w.groundAt(x, z) + 1.6; L.camera.position.set(x, gy, z); L.controls.target.set(x + Math.sin(dir) * 40, gy + 6, z - Math.cos(dir) * 40); L.controls.update(); }, { x, z, dir });
  await p.waitForTimeout(2500);
  await p.screenshot({ path: path.join(outDir, `lab-${name}-street-${tag}.jpg`), quality: 85 });
  await p.close();
}
await b.close();
console.log('ok', outDir);
