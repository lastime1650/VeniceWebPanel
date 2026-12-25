// 양재 지하차도 천장 진단 (terrain-core 2026-12-14): 터널 축 점마다 바닥 위 1.2 m 에서 위로 광선 → 맞는 메시(재질 이름·y·법선) 목록 + 땅·바닥 높이
//  node scripts/seoul/terrain/tunnel-probe.mjs <out.json> [query 덧붙임 예 "groundv=core&ground=3d"]   (기본 렌더 잠금, 짧게)
import fs from 'node:fs';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from '../../render/lab-load.mjs';
const [out, q = ''] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync('public/replica/yangjae.json', 'utf8')).underpass[0];
const T = spec.tunnel.map((p) => ({ x: p[0], z: p[1], depth: p[2], fy: p[4] }));
await acquireRenderLock('tunnel-probe');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const p = await (await b.newContext({ viewport: { width: 800, height: 450 } })).newPage();
await p.routeWebSocket(/.*/, () => {});
const pending = watchRequests(p);
await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0${q ? '&' + q : ''}`, { tag: 'tunnel-probe', pendingFn: pending });
for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!window.__lab?.world).catch(() => false)) break; await p.waitForTimeout(1000); }
const res = await p.evaluate(async (T) => {
  const L = window.__lab, w = L.world, TH = L.THREE || window.THREE;
  L.walker.position.set(T[20].x, w.groundAt(T[20].x, T[20].z), T[20].z); window.__labHold = true;
  for (let k = 0; k < 240; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 20 && sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
  await new Promise((r) => setTimeout(r, 4000));
  const ms = []; L.scene.traverse((o) => { if (o.isMesh && o.visible) ms.push(o); });
  const rows = [];
  for (const [i, t] of T.entries()) {
    if (i % 3 && i !== T.length - 1) continue;
    const fl = w.underFloorAt?.(t.x, t.z), g = w.terrain?.at ? w.terrain.at(t.x, t.z) : null, ga = w.groundAt(t.x, t.z);
    const y0 = (fl ?? t.fy) + 1.2;
    const rc = new TH.Raycaster(new TH.Vector3(t.x, y0, t.z), new TH.Vector3(0, 1, 0), 0, 30);
    const hits = rc.intersectObjects(ms, false).slice(0, 4).map((h) => ({ y: +h.point.y.toFixed(2), mat: (Array.isArray(h.object.material) ? h.object.material[0] : h.object.material)?.name || h.object.material?.type, obj: h.object.name || h.object.parent?.name || '', side: (Array.isArray(h.object.material) ? h.object.material[0] : h.object.material)?.side, ny: h.face ? +h.face.normal.clone().transformDirection(h.object.matrixWorld).y.toFixed(2) : null }));
    rows.push({ i, x: t.x, z: t.z, specFloorAbs: t.fy, underFloorAt: fl == null ? null : +fl.toFixed(2), terrain: g == null ? null : +g.toFixed(2), groundAt: +ga.toFixed(2), hits });
  }
  return { real3d: !!w.terrain?.real3d, rows };
}, T);
fs.writeFileSync(out, JSON.stringify(res, null, 1)); console.log('wrote', out, res.real3d, res.rows.length);
await b.close(); process.exit(0);
