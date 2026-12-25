// terrain-river 시점 촬영: 한 maplab 페이지에서 여러 시점 (렌더 잠금, flare=0, HMR 막음 — openLab)
//  node scripts/seoul/terrain/river-shots.mjs <views.json> <outDir> [extraQuery e.g. groundv=river] [base=http://127.0.0.1:5173]
//  views.json: [{name, x, z, yaw(deg, 0 = 북쪽(−z), 90 = 동쪽), pitch(deg, 0 = 수평), h(눈높이 m, 땅 위)=1.6, surface('terrain' 맨땅 | 'walk' groundAt)}]
//  → <outDir>/<name>.jpg + shots.json (카메라, 땅 높이, 시점 아래 groundAt)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, guardBrowser, watchRequests } from '../../render/lab-load.mjs';

const [viewsPath, outDir, extra = '', base = 'http://127.0.0.1:5173'] = process.argv.slice(2);
const views = JSON.parse(fs.readFileSync(viewsPath, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
await acquireRenderLock('terrain-river-shots');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--js-flags=--expose-gc'] });
const close = guardBrowser(b);
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
const p = await ctx.newPage();
const errs = [], cerrs = [], nfail = [];
p.on('console', (m) => { if (m.type() === 'error') cerrs.push(m.text().slice(0, 300)); });
p.on('requestfailed', (r) => nfail.push(['failed', r.url().slice(0, 200), r.failure()?.errorText]));
p.on('response', (r) => { if (r.status() >= 400) nfail.push([r.status(), r.url().slice(0, 200)]); });
p.on('pageerror', (e) => errs.push(e.message));
const pend = watchRequests(p);
const baseQ = process.env.RIVER_SHOTS_BASEQ || 'light=replica&photoreal=1&weather=overcast&flare=0';   // 층 끄기 시험용으로 바꿀 수 있음
const url = `${base}/maplab/?${baseQ}${extra ? '&' + extra : ''}`;
await openLab(b, p, url, { tag: 'river-shots', pendingFn: pend });
await p.evaluate(async () => {
  for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click();
  const cam = document.getElementById('cam'); if (cam) { cam.value = 'orbit'; cam.dispatchEvent(new Event('change')); }
  window.__labHold = true;
});
const out = [];
for (const v of views) {
  const t0 = Date.now();
  const r = await p.evaluate(async (v) => {
    const L = window.__lab, w = L.world;
    L.walker.visible = false; L.walker.position.set(v.x, 0, v.z);
    const want = (2 * w.radius + 1) ** 2;
    for (let k = 0; k < 480; k++) {
      await new Promise((r) => setTimeout(r, 250));
      const sts = [...w.states.values()];
      if (sts.filter((q) => q.group).length >= want && sts.every((q) => !q.loading) && !w.buildQueue.length && !(w.detailQueue || []).filter((q) => (q.detail ?? 2) < 2).length) break;
    }
    if (w.terrain?.ensure) await w.terrain.ensure(v.x - 60, v.z - 60, v.x + 60, v.z + 60);
    const gy = (v.surface === 'walk' || !w.terrain?.at) ? w.groundAt(v.x, v.z) : w.terrain.at(v.x, v.z), h = v.h ?? 1.6, yaw = (v.yaw * Math.PI) / 180, pit = ((v.pitch ?? 0) * Math.PI) / 180;
    const ey = v.ey ?? (gy + h);                       // v.ey: 절대 눈높이 (땅 판끼리 같은 카메라)
    L.controls.minPolarAngle = 0;
    L.camera.position.set(v.x, ey, v.z);
    L.controls.target.set(v.x + Math.sin(yaw) * Math.cos(pit) * 40, ey + Math.sin(pit) * 40, v.z - Math.cos(yaw) * Math.cos(pit) * 40);
    if (v.fov) { L.camera.fov = v.fov; L.camera.updateProjectionMatrix(); }
    L.controls.update();
    await new Promise((r) => setTimeout(r, 2500));
    return { groundY: +gy.toFixed(2), eyeY: +ey.toFixed(2) };
  }, v);
  const f = path.join(outDir, `${v.name}.jpg`);
  if (process.env.RIVER_SHOTS_PNG) await p.screenshot({ path: f.replace(/\.jpg$/, '.png') });
  await p.screenshot({ path: f, quality: 85 });
  if (process.env.RIVER_SHOTS_PROBE) {
    // 정확히 0 인 화소 10 개에 광선 (모든 층). 화면 PNG 를 페이지에서 풀어 화소를 고름
    const png = await p.screenshot({ type: 'png' });
    r.probe = await p.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
      const d = cx.getImageData(0, 0, img.width, img.height).data; const blk = [];
      for (let y = 0; y < img.height - 60; y++) for (let x = 0; x < img.width; x++) { const o = (y * img.width + x) * 4; if (d[o] + d[o + 1] + d[o + 2] === 0) blk.push([x, y]); }
      const pick = []; for (let k = 0; k < 10 && blk.length; k++) pick.push(blk[Math.floor((k + 0.5) * blk.length / 10)]);
      const L = window.__lab, T = L.THREE, rc = new T.Raycaster(); rc.far = 5000;
      const vis = (o) => { for (let q = o; q; q = q.parent) if (q.visible === false) return false; return true; };
      const nm = (o) => { const a = []; for (let q = o; q && a.length < 4; q = q.parent) if (q.name) a.push(q.name); return a.join(' < ') || o.type; };
      return { blackPixels: blk.length, rays: pick.map(([x, y]) => {
        rc.setFromCamera(new T.Vector2((x + 0.5) / img.width * 2 - 1, -((y + 0.5) / img.height * 2 - 1)), L.camera);
        const hits = rc.intersectObjects(L.scene.children, true).filter((h) => vis(h.object)).slice(0, 3);
        return { px: [x, y], hits: hits.map((h) => { const m = Array.isArray(h.object.material) ? h.object.material[h.face?.materialIndex ?? 0] : h.object.material;
          const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : null;
          const ud = Object.keys(h.object.userData || {}).slice(0, 6).join(','), ga = Object.keys(h.object.geometry?.attributes || {}).join(',');
          return { obj: nm(h.object), self: h.object.name || '', ud, attrs: ga, layer: h.object.userData?.layer ?? h.object.userData?.kind ?? null, renderOrder: h.object.renderOrder,
            matInfo: m ? { name: m.name || '', transparent: !!m.transparent, opacity: m.opacity, depthWrite: m.depthWrite, obc: !!m.onBeforeCompile && m.onBeforeCompile.toString().length > 30, color: m.color?.getHexString?.(), map: !!m.map, vtx: !!m.vertexColors, ud: Object.keys(m.userData || {}).join(',') } : null,
            vtxColor: (h.face && h.object.geometry?.attributes?.color) ? [h.face.a].map((ix) => { const c = h.object.geometry.attributes.color; return [c.getX(ix), c.getY(ix), c.getZ(ix)].map((v) => +v.toFixed(3)); })[0] : null,
            obj2: nm(h.object), type: h.object.type, inst: h.instanceId ?? null, mat: m ? `${m.type}${m.name ? ':' + m.name : ''}` : null, side: m ? ['Front', 'Back', 'Double'][m.side] : null,
            facing: n ? (n.dot(rc.ray.direction) < 0 ? 'front' : 'back') : null, dist: +h.distance.toFixed(2), y: +h.point.y.toFixed(2) }; }) };
      }) };
    }, png.toString('base64'));
  }
  out.push({ ...v, ...r, ms: Date.now() - t0 });
  console.log(v.name, JSON.stringify(r), Date.now() - t0, 'ms');
}
fs.writeFileSync(path.join(outDir, 'shots.json'), JSON.stringify({ url, at: new Date().toISOString(), errors: errs.slice(0, 20), consoleErrors: cerrs.length, consoleErrorSample: cerrs.slice(0, 10), responseFailures: nfail.length, responseFailureSample: nfail.slice(0, 20), shots: out }, null, 1));
await close(0);
