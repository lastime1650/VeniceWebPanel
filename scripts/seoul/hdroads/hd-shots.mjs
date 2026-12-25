// HD 도로 층 찍기 (hdroads 세션): 페이지 한 번 열고 → 모든 장면 '끔' → hdRoads 층을 런타임에 붙여 같은 장면 '켬'
//  node scripts/seoul/hdroads/hd-shots.mjs <views.json> <out-dir>
//  views.json = { "views": [ { "tag": "n-leg", "x": …, "z": …, "bearing": 도(0 북, 시계), "eye": 1.2, "pitch": 0, "fov": 55, "dist": 0 } ] }
//   eye = 발밑 땅 위 눈높이 (주행 1.2, 걷기 1.6, 위에서 비스듬히 = 40 등), pitch 도 (아래 −)
//  렌더 잠금 (한 번에 하나), vite HMR 막음 (openLab). 결과: <out>/<tag>_off.jpg, <tag>_on.jpg, stats.json
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from '../../render/lab-load.mjs';

const [viewsFile, outDir] = process.argv.slice(2);
const E = process.env;
const W = +(E.W || 1280), H = +(E.H || 720), WAIT = +(E.WAIT || 1500), WEATHER = E.WEATHER || 'overcast', LEVEL = +(E.LEVEL || 0);
const views = JSON.parse(fs.readFileSync(viewsFile, 'utf8')).views;
fs.mkdirSync(outDir, { recursive: true });

await acquireRenderLock('hd-shots');
// 빈 RAM 6 GB 이상일 때만 (렌더 하나 ≈ 6 GB; 12-12 01:5x 에 빈 RAM 0.6 GB 에서 페이지가 죽었음)
{
  const { execFileSync } = await import('node:child_process');
  const free = () => +execFileSync('powershell', ['-NoProfile', '-Command', '[math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB,2)'], { encoding: 'utf8' }).trim();
  for (let k = 0; k < 120 && free() < 6; k++) { if (k % 6 === 0) console.log('waiting for RAM, free GB', free()); await new Promise((r) => setTimeout(r, 10000)); }
}
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const ctx = await b.newContext({ viewport: { width: W, height: H } });
const p = await ctx.newPage();
const pending = watchRequests(p);
p.on('console', (m) => { if (m.type() === 'error') console.log('page error:', m.text().slice(0, 200)); });
async function setup(on) {
  await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=${WEATHER}${on ? '&roads=hd' : '&roads=osm'}`, { tag: 'hd-shots', pendingFn: pending });
  for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!window.__lab?.photoreal?.instance?.gov).catch(() => false)) break; await p.waitForTimeout(1000); }
  await p.evaluate(({ LEVEL }) => {
    const L = window.__lab, g = L.photoreal.instance.gov; g.state = 'run'; g.cost = () => {}; g.set(LEVEL);
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    L.walker.visible = false; window.__labHold = true; if (L.pano) L.pano.enabled = false;
    const cv = document.querySelector('canvas');
    const hideOthers = (root) => { for (const e of root.children) { if (e === cv) continue; if (e.contains(cv)) hideOthers(e); else e.style.display = 'none'; } };
    hideOthers(document.body);
    L.controls.minPolarAngle = 0; L.controls.maxPolarAngle = Math.PI;
  }, { LEVEL });
}

async function shot(v, file, hd) {
  const info = await p.evaluate(async ({ v, WAIT, hd }) => {
    const L = window.__lab, w = L.world;
    L.walker.position.set(v.x, w.groundAt(v.x, v.z), v.z);
    // 칸이 다 지어질 때까지
    for (let k = 0; k < 480; k++) { const sts = [...w.states.values()]; if (sts.length >= 9 && sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; await new Promise((r) => setTimeout(r, 250)); }
    const hdl = w.hd;   // seoulWorld 의 HdRoadsLayer (roads=hd 일 때)
    if (hd && hdl) { for (let k = 0; k < 240; k++) { const st = hdl.stats(); await new Promise((r) => setTimeout(r, 250)); if (hdl.stats().cells === st.cells && st.cells > 0 && k > 8) break; } }
    const g0 = w.groundAt(v.x, v.z), bb = ((v.bearing ?? 0) * Math.PI) / 180, back = v.dist ?? 0;
    const cx = v.x - Math.sin(bb) * back, cz = v.z + Math.cos(bb) * back;
    const gy = w.groundAt(cx, cz) + (v.eye ?? 1.2);
    L.camera.fov = v.fov ?? 55; L.camera.updateProjectionMatrix();
    L.camera.position.set(cx, gy, cz);
    const pt = Math.tan(((v.pitch ?? 0) * Math.PI) / 180) * 50;
    L.controls.target.set(cx + Math.sin(bb) * 50, gy + pt, cz - Math.cos(bb) * 50); L.controls.update();
    await new Promise((r) => setTimeout(r, WAIT));
    return { g0: +g0.toFixed(2), hd: hdl ? hdl.stats() : null, fix: window.__hdFix ?? null };
  }, { v, WAIT, hd });
  await p.locator('canvas').first().screenshot({ path: path.join(outDir, file), type: 'jpeg', quality: 88 });
  return info;
}

const stats = {};
// 끔 (roads=osm: 지금 지도) → 켬 (roads=hd: seoulWorld 연결 — HD 표시 층 + HD 거리장(보도·좁은 길) + OSM 차선 끔). 페이지 두 번
await setup(false);
for (const v of views) stats[v.tag] = { off: await shot(v, `${v.tag}_off.jpg`, false) };
await setup(true);
for (const v of views) stats[v.tag].on = await shot(v, `${v.tag}_on.jpg`, true);
// 복제 핵심부 이음매: 경계(반경 r)를 step 마다 안(r − 0.5)·밖(r + 0.5) 걷는 면 높이 (광선, 땅 위 0.05–0.6 m, 위 보는 면 중 가장 낮은 것)
const seamCfg = JSON.parse(fs.readFileSync(viewsFile, 'utf8')).seam;
if (seamCfg) {
  stats.seam = await p.evaluate(async (c) => {
    const L = window.__lab, w = L.world, T = L.THREE;
    L.walker.position.set(c.cx, w.groundAt(c.cx, c.cz), c.cz);
    for (let k = 0; k < 600; k++) { const sts = [...w.states.values()]; if (sts.length >= 9 && sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; await new Promise((r) => setTimeout(r, 250)); }
    await new Promise((r) => setTimeout(r, 3000));
    const ms = []; L.scene.traverse((o) => { if (o.isMesh && o.visible && !o.isInstancedMesh && !o.isSprite) ms.push(o); });   // 복제 핵심부 메시도 (world.group 밖)
    const surf = (x, z) => {
      const g0 = w.groundAt(x, z), rc = new T.Raycaster(new T.Vector3(x, g0 + 3, z), new T.Vector3(0, -1, 0), 0, 3.4);
      let best = null;
      for (const h of rc.intersectObjects(ms, false)) { const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : null; const y = h.point.y; if (y < g0 + 0.6 && y >= g0 + 0.05 && (!n || Math.abs(n.y) > 0.8) && (best === null || y < best)) best = y; }
      return best === null ? null : best - g0;
    };
    const n = Math.round((2 * Math.PI * c.r) / c.step), both = [], mixed = [], out = [];
    for (let k = 0; k < n; k++) {
      const t = (k / n) * Math.PI * 2, sx = Math.sin(t), sz = -Math.cos(t);
      const a = surf(c.cx + sx * (c.r - 0.5), c.cz + sz * (c.r - 0.5)), b = surf(c.cx + sx * (c.r + 0.5), c.cz + sz * (c.r + 0.5));
      if (a === null || b === null) continue;
      const wa = a > 0.18, wb = b > 0.18;
      if (wa && wb) { both.push(Math.abs(a - b)); if (Math.abs(a - b) > 0.02) out.push([+(c.cx + sx * c.r).toFixed(1), +(c.cz + sz * c.r).toFixed(1), +a.toFixed(3), +b.toFixed(3)]); }
      else if (wa !== wb) mixed.push([+(c.cx + sx * c.r).toFixed(1), +(c.cz + sz * c.r).toFixed(1), +a.toFixed(3), +b.toFixed(3)]);
    }
    const mean = both.length ? both.reduce((p, q) => p + q, 0) / both.length : null;
    // 복제 면 경계 (roadFill ∪ raised 의 바깥 둘레): 2026-12-12 메인 — 핵심부는 자기 면만 이기고 그 밖은 HD 가 이어짐 → 실제 이음매는 이 둘레
    let edge = null;
    try {
      const spec = await (await fetch('/replica/yangjae.roads.json')).json();
      const polys = [...(spec.roadFill ?? []), ...(spec.raised ?? [])].filter((q) => q.length >= 3);
      const inP = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, zi] = p[i], [xj, zj] = p[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) c = !c; } return c; };
      const inAny = (x, z) => polys.some((q) => inP(q, x, z));
      const wb = [], rb = [], kerb = [];
      for (const q of polys) for (let i = 0; i < q.length; i++) {
        const [ax, az] = q[i], [bx, bz] = q[(i + 1) % q.length], L = Math.hypot(bx - ax, bz - az);
        if (L < 0.01) continue;
        const nx = -(bz - az) / L, nz = (bx - ax) / L;
        for (let t = 0.25; t < L; t += 0.5) {
          const x = ax + ((bx - ax) * t) / L, z = az + ((bz - az) * t) / L;
          const p1 = [x + nx * 0.5, z + nz * 0.5], p2 = [x - nx * 0.5, z - nz * 0.5];
          const i1 = inAny(...p1), i2 = inAny(...p2);
          if (i1 === i2) continue;                       // 둘레가 아님 (이웃 다각형과 맞닿은 변)
          const [pin, pout] = i1 ? [p1, p2] : [p2, p1];
          const hi = surf(...pin), ho = surf(...pout);
          if (hi === null || ho === null) continue;
          const wi = hi > 0.18, wo = ho > 0.18, rec = [+x.toFixed(1), +z.toFixed(1), +hi.toFixed(3), +ho.toFixed(3)];
          if (wi && wo) wb.push([Math.abs(hi - ho), rec]); else if (!wi && !wo) rb.push([Math.abs(hi - ho), rec]); else kerb.push(rec);
        }
      }
      const st = (a) => a.length ? { n: a.length, max: +Math.max(...a.map((v) => v[0])).toFixed(3), mean: +(a.reduce((p, v) => p + v[0], 0) / a.length).toFixed(4), over_2cm: a.filter((v) => v[0] > 0.02).length, worst: a.sort((u, v) => v[0] - u[0]).slice(0, 8).map((v) => v[1]) } : { n: 0 };
      edge = { polys: polys.length, walk_walk: st(wb), road_road: st(rb), walk_vs_road: kerb.length, walk_vs_road_pts: kerb.slice(0, 40) };
    } catch (e) { edge = { error: String(e).slice(0, 120) }; }
    return { edge, samples: n, walk_both: both.length, max: both.length ? +Math.max(...both).toFixed(3) : null, mean: mean === null ? null : +mean.toFixed(4), over_2cm: out.slice(0, 50), n_over_2cm: out.length, walk_vs_road: mixed.length, walk_vs_road_pts: mixed.slice(0, 60) };
  }, seamCfg);
}
fs.writeFileSync(path.join(outDir, 'stats.json'), JSON.stringify(stats, null, 1));
console.log(JSON.stringify(stats));
await b.close();
console.log('END');
