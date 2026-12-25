// 그물 고침 (A) 전후 비교 (terrain-core 2026-12-14): 같은 페이지 설정으로 'old'(streetField chunkPlane n 40 고정 — 모듈을 가로채 고침) / 'new'(지금 파일)
//  시점마다 사진 + 삼각형 수·rAF 간격 + 판 높이(찻길 판 − 땅 그물) 표본
//  node scripts/seoul/terrain/mesh-ab.mjs <outdir> [query]
import fs from 'node:fs';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from '../../render/lab-load.mjs';
const [outdir, q = 'groundv=core'] = process.argv.slice(2); fs.mkdirSync(outdir, { recursive: true });
let VIEWS = [
  { id: 'poke1', x: -15576.9, z: 3507.3 }, { id: 'poke2', x: -15928.0, z: 3453.1 }, { id: 'poke3', x: -13921.4, z: 1687.3 },
  { id: 'poke4', x: -11632.2, z: -1906.7 }, { id: 'banpoN', x: -10451.5, z: -2050.5 }, { id: 'ctrl', x: -19000, z: -1500 }];
if (process.env.MESHAB_VIEWS) VIEWS.push(...JSON.parse(process.env.MESHAB_VIEWS));
const OLD = process.env.MESHAB_OLD || 'n40';   // n40 = 판 n 40 (그물 고침 A 전) · plate = plateBase 끔 (물 칸 판 고침 전)
await acquireRenderLock('mesh-ab');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const res = {};
for (const variant of (process.env.MESHAB_ONLY ? [process.env.MESHAB_ONLY] : ['old', 'new'])) {
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 } }); const p = await ctx.newPage();
  await p.routeWebSocket(/.*/, () => {});
  if (variant === 'old' && OLD === 'plate') await p.route(/seoulWorld\.ts(\?|$)/, async (r) => { const resp = await r.fetch(); let body = await resp.text();
    const n0 = body.length; body = body.split('this.plateBase(x, z)').join('this.surfaceBase(x, z)'); if (body.length === n0) console.log('WARN: plateBase patch not applied');
    await r.fulfill({ response: resp, body, headers: { ...resp.headers(), 'content-length': String(Buffer.byteLength(body)) } }); });
  if (variant === 'old' && OLD === 'n40') await p.route(/streetField\.ts(\?|$)/, async (r) => { const resp = await r.fetch(); let body = await resp.text();
    const n0 = body.length; body = body.replace(/(function chunkPlane\([^)]*?)n\s*=\s*40\)\s*\{/, '$1_nIgnored = 40) { const n = 40;'); if (body.length === n0) console.log('WARN: chunkPlane patch not applied');
    await r.fulfill({ response: resp, body, headers: { ...resp.headers(), 'content-length': String(Buffer.byteLength(body)) } }); });
  if (process.env.MESHAB_BLOCK_HDIX) await p.route(/\/seoul-hdroads\/index\.json/, (r) => r.fulfill({ status: 404, body: 'blocked' }));   // 색인 없는 배포 흉내
  const pending = watchRequests(p);
  await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&${q}`, { tag: 'mesh-ab', pendingFn: pending });
  for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!window.__lab?.world).catch(() => false)) break; await p.waitForTimeout(1000); }
  await p.evaluate(() => { const L = window.__lab; const cam = document.getElementById('cam'); if (cam) { cam.value = 'orbit'; cam.dispatchEvent(new Event('change')); }
    L.walker.visible = false; window.__labHold = true; if (L.pano) L.pano.enabled = false; L.controls.minPolarAngle = 0; L.controls.maxPolarAngle = Math.PI;
    const cv = document.querySelector('canvas'); const hide = (r) => { for (const e of r.children) { if (e === cv) continue; if (e.contains(cv)) hide(e); else e.style.display = 'none'; } }; hide(document.body); });
  res[variant] = [];
  for (const v of VIEWS) {
    const m = await p.evaluate(async (v) => {
      const L = window.__lab, w = L.world, TH = L.THREE || window.THREE;
      L.walker.position.set(v.x, w.groundAt(v.x, v.z), v.z);
      for (let k = 0; k < 240; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 9 && sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
      const y = w.groundAt(v.x, v.z) + (v.h ?? 1.2); L.camera.fov = 70; L.camera.updateProjectionMatrix(); L.camera.position.set(v.x, y, v.z);
      if (v.yaw !== undefined) { const yr = v.yaw * Math.PI / 180, pr = (v.pitch ?? 0) * Math.PI / 180; L.controls.target.set(v.x + Math.sin(yr) * Math.cos(pr) * 30, y + Math.sin(pr) * 30, v.z - Math.cos(yr) * Math.cos(pr) * 30); }
      else L.controls.target.set(v.x + 30, y - 6, v.z + 10);
      L.controls.update();
      await new Promise((r) => setTimeout(r, 4000));
      // 판·땅 높이 표본 (반경 40 m 격자 3 m) — 아래로 광선: 맨 위 맞음의 이름·높이
      const ms = []; L.scene.traverse((o) => { if (o.isMesh && o.visible) ms.push(o); });
      const earth = ms.filter((o) => o.name === 'land-earth'); const fills = ms.filter((o) => o.name === 'street-fill'); const walks = ms.filter((o) => o.name === 'street-walk');
      const rc = new TH.Raycaster(); let n = 0, pokeF = 0, pokeW = 0; const lf = [], lw = [];
      const near = (hs, ey) => { let best = null; for (const h of hs) { const d = h.point.y - ey; if (Math.abs(d) < 3 && (best === null || Math.abs(d - 0.12) < Math.abs(best - 0.12))) best = d; } return best; };
      for (let dx = -40; dx <= 40; dx += 1.7) for (let dz = -40; dz <= 40; dz += 1.7) {
        rc.set(new TH.Vector3(v.x + dx, 500, v.z + dz), new TH.Vector3(0, -1, 0));
        const he = rc.intersectObjects(earth, false)[0]; if (!he) continue; n++;
        const df = near(rc.intersectObjects(fills, false), he.point.y), dw = near(rc.intersectObjects(walks, false), he.point.y);
        if (df !== null) { lf.push(df); if (df < 0.02) pokeF++; } if (dw !== null) { lw.push(dw); if (dw < 0.18) pokeW++; }
      }
      const st = (a) => { a.sort((x, y) => x - y); return a.length ? { min: +a[0].toFixed(3), med: +a[a.length >> 1].toFixed(3), max: +a[a.length - 1].toFixed(3) } : null; };
      const fillIdx = [...new Set(fills.map((o) => o.geometry.index.count))];
      // 화면 격자 광선 → 처음 맞은 메시 이름 (조상 이름 포함) 세기
      const tally = {}; const hits = []; L.camera.updateMatrixWorld();
      for (let sy = 0.05; sy < 1; sy += 0.06) for (let sx = 0.03; sx < 1; sx += 0.04) {
        rc.setFromCamera(new TH.Vector2(sx * 2 - 1, 1 - sy * 2), L.camera);
        const h = rc.intersectObjects(ms, false)[0]; if (!h) continue;
        let o = h.object, nm = o.name || '?'; while (o.parent && o.parent !== L.scene) { o = o.parent; if (o.name) { nm = o.name + '/' + nm; break; } }
        tally[nm] = (tally[nm] || 0) + 1; if (sy > 0.5) hits.push([+sx.toFixed(2), +sy.toFixed(2), nm, +h.point.x.toFixed(1), +h.point.y.toFixed(2), +h.point.z.toFixed(1)]);
      }
      let tri = 0, n9600 = 0, n38400 = 0; for (const o of ms) { const c = o.geometry?.index?.count; if (c === 9600) n9600++; if (c === 38400) n38400++; }
      tri = L.renderer?.info?.render?.triangles ?? null;
      const t = []; let last = performance.now(); for (let k = 0; k < 40; k++) { await new Promise((r) => requestAnimationFrame(r)); const now = performance.now(); t.push(now - last); last = now; }
      t.sort((a, b) => a - b);
      return { id: v.id, samples: n, fillMinusEarth: st(lf), walkMinusEarth: st(lw), pokeFill: pokeF, pokeWalk: pokeW, fillIndexCounts: fillIdx, fillMeshes: fills.length, meshes9600: n9600, meshes38400: n38400, triangles: tri, calls: L.renderer?.info?.render?.calls ?? null, rafMedMs: +t[20].toFixed(1), rafP90Ms: +t[36].toFixed(1), tally, hits };
    }, v);
    await p.screenshot({ path: `${outdir}/${variant}-${v.id}.png` });
    res[variant].push(m); console.log(variant, JSON.stringify(m));
  }
  await ctx.close();
}
fs.writeFileSync(`${outdir}/mesh-ab.json`, JSON.stringify(res, null, 1));
await b.close(); process.exit(0);
