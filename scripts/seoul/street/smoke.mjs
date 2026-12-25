// Smoke test of streetFurniture.ts without the seoulWorld hook: import it in a maplab page, add chunks around spots, shoot.
//  node scripts/seoul/street/smoke.mjs <outDir> tag:cx:cz:lx:lz ...
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from '../../render/lab-load.mjs';
const [outDir, ...specs] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
await acquireRenderLock('street-smoke');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const p = await ctx.newPage();
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('page', m.type(), m.text().slice(0, 240)); });
p.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
await openLab(b, p, 'http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast', { tag: 'street-smoke', pendingFn: watchRequests(p) });
for (const s of specs) {
  const [tag, cx, cz, lx, lz] = s.split(':'); const J = { cx: +cx, cz: +cz, lx: +lx, lz: +lz };
  const info = await p.evaluate(async (J) => {
    const L = window.__lab; window.__labHold = true;
    const c = document.getElementById('cam'); c.value = 'orbit'; c.dispatchEvent(new Event('change'));
    L.walker.position.set(J.cx, L.world.groundAt(J.cx, J.cz), J.cz);
    const SF = await import('/src/character/world/seoul/streetFurniture.ts');
    const H = (x, z) => L.world.groundAt(x, z);
    let n = 0;
    for (let i = Math.floor(J.cx / 200) - 1; i <= Math.floor(J.cx / 200) + 1; i++) for (let j = Math.floor(J.cz / 200) - 1; j <= Math.floor(J.cz / 200) + 1; j++) {
      const g = await SF.streetFurnitureChunk(i * 200, j * 200, 200, H); if (g) { L.scene.add(g); g.children.forEach((m) => { n += m.count; }); }
    }
    return { inst: n };
  }, J);
  await p.waitForTimeout(14000);
  await p.evaluate((J) => { const L = window.__lab; L.controls.target.set(J.lx, L.world.groundAt(J.lx, J.lz) + 2.5, J.lz); L.camera.position.set(J.cx, L.world.groundAt(J.cx, J.cz) + 1.6, J.cz); L.controls.update(); }, J);
  await p.waitForTimeout(2500);
  await p.locator('canvas').first().screenshot({ path: path.join(outDir, `${tag}.jpg`), type: 'jpeg', quality: 88 });
  console.log(tag, JSON.stringify(info));
}
await b.close();
