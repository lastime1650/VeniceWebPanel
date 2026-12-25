// 양재 지하차도 바닥 수정 뒤 검사 (terrain-core 2026-12-14):
//  (1) land-earth 그물 직접 측정: 덮개 t0–t39 를 0.5 m 간격 × 가로 9 줄(±반폭)로 위→아래 광선, land-earth 메시에만 → 흙 − 천장 윗면(바닥+CH) 최솟값
//  (2) 터널 안·입구 시점 사진 (켬/끔 시트용)
//  node scripts/seoul/terrain/tunnel-probe2.mjs <outdir> <tag> [query]
import fs from 'node:fs';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from '../../render/lab-load.mjs';
const [outdir, tag, q = ''] = process.argv.slice(2); fs.mkdirSync(outdir, { recursive: true });
const U = JSON.parse(fs.readFileSync('public/replica/yangjae.json', 'utf8')).underpass[0];
const CH = U.section?.ceiling ?? 4.8;
await acquireRenderLock('tunnel-probe2');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage();
await p.routeWebSocket(/.*/, () => {});
const pending = watchRequests(p);
await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0${q ? '&' + q : ''}`, { tag: 'tunnel-probe2', pendingFn: pending });
for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!window.__lab?.world).catch(() => false)) break; await p.waitForTimeout(1000); }
const T = U.tunnel, R0 = U.ramps[0].line, R1 = U.ramps[1].line;
const res = await p.evaluate(async ({ T, R0, R1, CH }) => {
  const L = window.__lab, w = L.world, TH = L.THREE || window.THREE;
  const m = T[20]; L.walker.position.set(m[0], w.groundAt(m[0], m[1]), m[1]); window.__labHold = true;
  for (let k = 0; k < 240; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 20 && sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
  await new Promise((r) => setTimeout(r, 4000));
  const earth = []; L.scene.traverse((o) => { if (o.isMesh && o.name === 'land-earth') earth.push(o); });
  const rc = new TH.Raycaster(); let min = { v: 1e9 }; let n = 0, miss = 0; const per = [];
  for (let i = 1; i < T.length; i++) {
    const a = T[i - 1], c = T[i], L2 = Math.hypot(c[0] - a[0], c[1] - a[1]), nx = -(c[1] - a[1]) / L2, nz = (c[0] - a[0]) / L2; let segMin = 1e9;
    for (let s = 0; s <= L2; s += 0.5) {
      const t = s / L2, x = a[0] + (c[0] - a[0]) * t, z = a[1] + (c[1] - a[1]) * t, hw = a[3] + (c[3] - a[3]) * t, fy = a[4] + (c[4] - a[4]) * t;
      for (let k = -4; k <= 4; k++) {
        const o = (k / 4) * hw, px = x + nx * o, pz = z + nz * o;
        rc.set(new TH.Vector3(px, 80, pz), new TH.Vector3(0, -1, 0)); const h = rc.intersectObjects(earth, false);
        n++; if (!h.length) { miss++; continue; }
        const ey = Math.min(...h.map((q) => q.point.y)), v = ey - (fy + CH);
        if (v < segMin) segMin = v; if (v < min.v) min = { v, i, s: +s.toFixed(1), o: +o.toFixed(1), x: +px.toFixed(1), z: +pz.toFixed(1), earth: +ey.toFixed(2), ceilTop: +(fy + CH).toFixed(2) };
      }
    }
    per.push({ seg: i, min: +segMin.toFixed(2) });
  }
  const fl = T.map((t, i) => ({ i, spec: t[4], underFloorAt: w.underFloorAt?.(t[0], t[1]) ?? null }));
  const floorMismatch = Math.max(...fl.filter((f) => f.underFloorAt != null).map((f) => Math.abs(f.underFloorAt - f.spec)));
  // 땅 판 표시 (오케스트레이터 2026-12-14): 주소·채널·index version·baseHash
  const gv = new URLSearchParams(location.search).get('groundv'); const base = gv ? `/seoul-ground-${gv}/` : '/seoul-ground/';
  let gi = null; try { const r = await fetch(base + 'index.json', { cache: 'no-store' }); const j = await r.json(); gi = { version: j.version ?? null, baseHash: j.baseHash ?? null, builtAt: j.builtAt ?? j.built ?? null }; } catch {}
  const ground = { url: location.search, channel: base, ...gi };
  return { ground, real3d: !!w.terrain?.real3d, earthMeshes: earth.length, rays: n, miss, min, per, floorMismatch };
}, { T, R0, R1, CH });
fs.writeFileSync(`${outdir}/probe-${tag}.json`, JSON.stringify(res, null, 1)); console.log(tag, JSON.stringify({ ...res, per: undefined }));
// 시점: 서·동 입구 밖(진입로 위, 축 따라 안쪽 봄), 터널 안 t6·t20·t33 (바닥+1.2, 동쪽 봄)
const V = [];
const ax = (q, r) => { const dx = r[0] - q[0], dz = r[1] - q[1], l = Math.hypot(dx, dz); return [dx / l, dz / l]; };
const e = ax(T[0], T[T.length - 1]);
V.push({ id: 'W-portal', x: R0[12][0], z: R0[12][1], fy: R0[12][4], d: e });
for (const k of [6, 20, 33]) V.push({ id: `in-t${k}`, x: T[k][0], z: T[k][1], fy: T[k][4], d: e });
V.push({ id: 'E-portal', x: R1[12][0], z: R1[12][1], fy: R1[12][4], d: [-e[0], -e[1]] });
await p.evaluate(() => { const L = window.__lab; const cam = document.getElementById('cam'); if (cam) { cam.value = 'orbit'; cam.dispatchEvent(new Event('change')); }
  L.walker.visible = false; if (L.pano) L.pano.enabled = false; L.controls.minPolarAngle = 0; L.controls.maxPolarAngle = Math.PI;
  const cv = document.querySelector('canvas'); const hide = (r) => { for (const e of r.children) { if (e === cv) continue; if (e.contains(cv)) hide(e); else e.style.display = 'none'; } }; hide(document.body); });
for (const v of V) {
  await p.evaluate(async ({ v }) => { const L = window.__lab, w = L.world; const f = w.underFloorAt?.(v.x, v.z); const y = (f ?? w.groundAt(v.x, v.z)) + 1.2;
    L.walker.position.set(v.x, y - 1.2, v.z); L.camera.fov = 80; L.camera.updateProjectionMatrix(); L.camera.position.set(v.x, y, v.z);
    L.controls.target.set(v.x + v.d[0] * 50, y, v.z + v.d[1] * 50); L.controls.update();
    for (let k = 0; k < 40; k++) { const sts = [...w.states.values()]; if (sts.every((s) => !s.loading) && !w.buildQueue.length) break; await new Promise((r) => setTimeout(r, 250)); } }, { v });
  await p.waitForTimeout(3000);
  await p.screenshot({ path: `${outdir}/${tag}-${v.id}.png` });
}
await b.close(); process.exit(0);
