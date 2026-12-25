// Count rule furniture (furniture.ts shared geometries) vs data furniture in the loaded chunks, street=off and street=data.
//  Visits the walk spots on one page per variant; counts instances once per mesh (uuid). Render lock.
import fs from 'node:fs';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from '../../render/lab-load.mjs';
const spots = JSON.parse(fs.readFileSync('data/seoul/street-work/walk-spots.json', 'utf8'));
await acquireRenderLock('street-count');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const res = {};
for (const [variant, q] of [['off', 'street=off'], ['on', 'street=data']]) {
  const ctx = await b.newContext({ viewport: { width: 640, height: 360 } }); const p = await ctx.newPage();
  await openLab(b, p, `http://localhost:5173/maplab/?light=replica&${q}`, { tag: `street-count-${variant}`, pendingFn: watchRequests(p) });
  await p.evaluate(() => { window.__cnt = { seen: new Set(), rule: {}, data: {} }; });
  for (const s of spots) {
    await p.evaluate((s) => { const L = window.__lab; L.walker.position.set(s.cam[0], L.world.groundAt(s.cam[0], s.cam[1]), s.cam[1]); }, s);
    await p.waitForTimeout(12000);
    await p.evaluate(() => {
      const C = window.__cnt, L = window.__lab;
      L.scene.traverse((o) => {
        if (!o.isInstancedMesh || C.seen.has(o.uuid)) return;
        let up = o, data = false; while (up) { if (up.name === 'streetData') data = true; up = up.parent; }
        if (data) { C.seen.add(o.uuid); const k = o.material?.name || o.geometry.uuid.slice(0, 4); C.data[k] = (C.data[k] || 0) + o.count; return; }
        if (!o.geometry.userData.shared) return;
        C.seen.add(o.uuid);
        const k = `${o.geometry.attributes.position.count}v`; C.rule[k] = (C.rule[k] || 0) + o.count;
      });
    });
  }
  res[variant] = await p.evaluate(() => ({ rule: window.__cnt.rule, data: window.__cnt.data }));
  await ctx.close();
}
await b.close();
fs.writeFileSync('data/seoul/street-work/count-rule.json', JSON.stringify(res, null, 1));
console.log(JSON.stringify(res));
