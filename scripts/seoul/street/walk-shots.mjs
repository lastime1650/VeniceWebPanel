// 1.6 m walking-eye shots, street=data off vs on, on ONE maplab page per variant (render lock held throughout)
//  node scripts/seoul/street/walk-shots.mjs [spots.json] [outDir]
//  spots: [{ tag, cam:[x,z], look:[x,z], step:[dx,dz] }] → <out>/<tag>-<a|b>-<off|on>.jpg (a = start, b = 10 m on)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from '../../render/lab-load.mjs';

const [spotsFile = 'data/seoul/street-work/walk-spots.json', outDir = 'refs/street/yangjae/walk'] = process.argv.slice(2);
const spots = JSON.parse(fs.readFileSync(spotsFile, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
await acquireRenderLock('street-walk');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const t0 = Date.now();
for (const [variant, q] of [['off', 'street=off'], ['on', 'street=data']]) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage();
  const pending = watchRequests(p);
  p.on('console', (m) => { if (m.type() === 'error' && /street/i.test(m.text())) console.log('page:', m.text().slice(0, 200)); });
  await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&${q}`, { tag: `street-${variant}`, pendingFn: pending });
  for (const s of spots) {
    for (const [fr, k] of [['a', 0], ['b', 1]]) {
      const cx = s.cam[0] + s.step[0] * k, cz = s.cam[1] + s.step[1] * k, lx = s.look[0] + s.step[0] * k, lz = s.look[1] + s.step[1] * k;
      await p.evaluate(({ cx, cz, lx, lz }) => {
        const L = window.__lab; window.__labHold = true;
        const c = document.getElementById('cam'); c.value = 'orbit'; c.dispatchEvent(new Event('change'));
        L.walker.position.set(cx, L.world.groundAt(cx, cz), cz);
        L.controls.target.set(lx, L.world.groundAt(lx, lz) + 2.2, lz);
        L.camera.position.set(cx, L.world.groundAt(cx, cz) + 1.6, cz);
        L.controls.update();
      }, { cx, cz, lx, lz });
      // wait until the chunk under the camera has its street detail (furniture stage) or 45 s
      for (let t = 0; t < (k === 0 ? 45 : 12); t++) {
        await p.waitForTimeout(1000);
        const ready = await p.evaluate(({ cx, cz }) => { const L = window.__lab; let near = 0; L.scene.traverse((o) => { if (o.isInstancedMesh && o.count > 0 && o.boundingSphere && Math.hypot(o.boundingSphere.center.x - cx, o.boundingSphere.center.z - cz) < 150) near++; }); return near; }, { cx, cz });
        if (t >= (k === 0 ? 14 : 5) && ready > 3) break;
      }
      await p.evaluate(() => { for (const e of document.body.querySelectorAll('body > *')) if (!e.querySelector('canvas') && e.tagName !== 'CANVAS') e.style.visibility = 'hidden'; document.querySelectorAll('canvas ~ div, .panel, #ui, #hud').forEach((e) => { e.style.visibility = 'hidden'; }); });
      // camera again (chunks may have shifted the ground under it)
      await p.evaluate(({ cx, cz }) => { const L = window.__lab; L.camera.position.set(cx, L.world.groundAt(cx, cz) + 1.6, cz); L.controls.update(); }, { cx, cz });
      await p.waitForTimeout(1500);
      await p.locator('canvas').first().screenshot({ path: path.join(outDir, `${s.tag}-${fr}-${variant}.jpg`), type: 'jpeg', quality: 88 });
    }
    console.log(variant, s.tag, Math.round((Date.now() - t0) / 1000), 's');
  }
  if (variant === 'on') {
    const n = await p.evaluate(() => { let c = 0, inst = 0; window.__lab.scene.traverse((o) => { if (o.name === 'streetData') { c++; o.children.forEach((m) => { inst += m.count || 0; }); } }); return { groups: c, instances: inst }; });
    console.log('streetData', JSON.stringify(n));
  }
  await ctx.close();
}
await b.close();
console.log('done', Math.round((Date.now() - t0) / 1000), 's');
