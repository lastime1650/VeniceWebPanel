// 도로 층 구멍 후보(hd-gaps.json, hd-roads 노면 20 % 미만 덩이) 위에서 본 maplab 그림 — 기본 렌더 잠금, 한 페이지
//  node scripts/seoul/terrain/tophole.mjs <out dir> [query]
import fs from 'node:fs';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from '../../render/lab-load.mjs';
const [out, q = ''] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const G = JSON.parse(fs.readFileSync('refs/terrain/core/hd-gaps.json', 'utf8')).gaps.filter((g) => g.surfaceShare < 0.2);
await acquireRenderLock('terrain-tophole');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const p = await (await b.newContext({ viewport: { width: 640, height: 640 } })).newPage();
await p.routeWebSocket(/.*/, () => {});
const pending = watchRequests(p);
await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0${q ? '&' + q : ''}`, { tag: 'terrain-tophole', pendingFn: pending });
for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!window.__lab?.world).catch(() => false)) break; await p.waitForTimeout(1000); }
await p.evaluate(() => { const L = window.__lab; window.__labHold = true; L.walker.visible = false; const cam = document.getElementById('cam'); if (cam) { cam.value = 'orbit'; cam.dispatchEvent(new Event('change')); }
  const cv = document.querySelector('canvas'); const hide = (r) => { for (const e of r.children) { if (e === cv) continue; if (e.contains(cv)) hide(e); else e.style.display = 'none'; } }; hide(document.body); });
const t0 = Date.now(); let k = 0;
for (const g of G) {
  if (Date.now() - t0 > 13 * 60e3) { console.log('time budget reached at', k); break; }
  await p.evaluate(async ({ x, z }) => {
    const L = window.__lab, w = L.world; L.walker.position.set(x, w.groundAt(x, z), z);
    for (let i = 0; i < 120; i++) { await new Promise((r) => setTimeout(r, 250)); const s = [...w.states.values()]; if (s.length && s.every((q) => !q.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
    const y = w.groundAt(x, z); L.camera.fov = 40; L.camera.updateProjectionMatrix(); L.camera.position.set(x, y + 190, z + 0.01); L.controls.target.set(x, y, z); L.controls.update();
    await new Promise((r) => setTimeout(r, 2500));
  }, g);
  await p.screenshot({ path: `${out}/top-${String(k).padStart(2, '0')}.jpg`, quality: 80 }); k++;
}
fs.writeFileSync(`${out}/top.json`, JSON.stringify({ shots: k, query: q, gaps: G.slice(0, k) }, null, 1)); console.log('shots', k);
await b.close(); process.exit(0);
