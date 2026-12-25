// HD 도로 주행 띠 (hdroads 세션 2026-12-12, 메인 심사): rv-drive.mjs (감사 세션) 를 바탕으로 roads=hd 페이지 + 이어 찍기 + 시간 예산
//  node scripts/seoul/hdroads/hd-drive.mjs <routes.json> <out-dir> [route-tag …]   (routes = drive-routes.py 결과)
//  env: STEP=5 EYE=1.2 FOV=55 LOOK=12 W=960 H=540 WAIT=1000 ROADSW=hd (osm 이면 끔 비교) MAXMIN=120 (분: 넘으면 길 경계에서 멈추고 잠금 놓음 → 다시 실행하면 이어서)
//  이미 frames.json 이 있는 길은 건너뜀. 렌더 잠금 (한 번에 하나), flare=0, vite HMR 막음
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from '../../render/lab-load.mjs';
import { CAM_SURF_JS } from '../rv-pose.mjs';

const [routesFile, outDir, ...only] = process.argv.slice(2);
if (!routesFile || !outDir) { console.error('usage: hd-drive.mjs <routes.json> <out-dir> [tag …]'); process.exit(1); }
const E = process.env;
const STEP = +(E.STEP || 5), EYE = +(E.EYE || 1.2), FOV = +(E.FOV || 55), LOOK = +(E.LOOK || 12), W = +(E.W || 960), H = +(E.H || 540), WAIT = +(E.WAIT || 1000);
const ROADSW = E.ROADSW || 'hd', MAXMIN = +(E.MAXMIN || 120), T0 = Date.now();
const WEATHER = E.WEATHER || 'overcast', LEVEL = +(E.LEVEL || 0);
const routes = JSON.parse(fs.readFileSync(routesFile, 'utf8')).routes.filter((r) => !only.length || only.includes(r.tag));
const ROADS = E.ROADS ? path.resolve(E.ROADS) : null;
const REPLICA = E.REPLICA ? path.resolve(E.REPLICA) : null;

/** 꺾은선 위 일정 간격 점 + 그 점에서 LOOK m 앞 점 (방향) */
function stations(pts, STEP) {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const at = (d) => {
    d = Math.max(0, Math.min(s[s.length - 1], d));
    let i = 1; while (i < s.length - 1 && s[i] < d) i++;
    const t = (d - s[i - 1]) / (s[i] - s[i - 1] || 1);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
  };
  const out = [], L = s[s.length - 1];
  for (let d = 0; d <= L + 1e-6; d += STEP) {
    const p = at(d);
    let q = at(d + LOOK);
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1) { const b = at(d - 2); q = [p[0] + (p[0] - b[0]) * 6, p[1] + (p[1] - b[1]) * 6]; }   // 끝: 마지막 방향으로
    const bearing = ((Math.atan2(q[0] - p[0], -(q[1] - p[1])) * 180) / Math.PI + 360) % 360;
    out.push({ d: +d.toFixed(1), x: +p[0].toFixed(2), z: +p[1].toFixed(2), bearing: +bearing.toFixed(1) });
  }
  return out;
}

const todo = routes.filter((r) => !fs.existsSync(path.join(outDir, r.tag, 'frames.json')));
if (!todo.length) { console.log('all routes done'); process.exit(0); }
await acquireRenderLock('hd-drive');
{
  const { execFileSync } = await import('node:child_process');
  const free = () => +execFileSync('powershell', ['-NoProfile', '-Command', '[math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB,2)'], { encoding: 'utf8' }).trim();
  for (let k = 0; k < 120 && free() < 6; k++) { if (k % 6 === 0) console.log('waiting for RAM, free GB', free()); await new Promise((r) => setTimeout(r, 10000)); }
}
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const ctx = await b.newContext({ viewport: { width: W, height: H } });
await ctx.addInitScript(() => { Object.keys(localStorage).filter((k) => k.startsWith('rt.pr.level')).forEach((k) => localStorage.removeItem(k)); });
const p = await ctx.newPage();
await p.routeWebSocket(/.*/, () => {});   // vite HMR 막기: 다른 세션의 저장이 찍는 중 페이지를 새로 고치지 않게
if (ROADS) await p.route('**/replica/yangjae.roads.json', (r) => r.fulfill({ path: ROADS, contentType: 'application/json' }));
if (REPLICA) await p.route(/\/replica\/yangjae\.json(\?|$)/, (r) => r.fulfill({ path: REPLICA, contentType: 'application/json' }));
const pending = watchRequests(p);

async function setup(x, z, sw = ROADSW) {
  await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=${WEATHER}&flare=${process.env.FLARE ?? 0}&roads=${sw}`, { tag: 'hd-drive', pendingFn: pending });
  for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!window.__lab?.photoreal?.instance?.gov).catch(() => false)) break; await p.waitForTimeout(1000); }
  await p.evaluate(CAM_SURF_JS);
  await p.evaluate(async ({ x, z, LEVEL }) => {
    const L = window.__lab, w = L.world, g = L.photoreal.instance.gov; g.state = 'run'; g.cost = () => {}; g.set(LEVEL);
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    L.walker.visible = false; window.__labHold = true; if (L.pano) L.pano.enabled = false;
    // 화면 위 글자판(패널·화질 측정 상자·저작권)을 모두 숨김: 캔버스와 그 조상만 남김
    const cv = document.querySelector('canvas');
    const hideOthers = (root) => { for (const e of root.children) { if (e === cv) continue; if (e.contains(cv)) hideOthers(e); else e.style.display = 'none'; } };
    hideOthers(document.body);
    L.walker.position.set(x, w.groundAt(x, z), z);
    L.controls.minPolarAngle = 0; L.controls.maxPolarAngle = Math.PI;
    for (let k = 0; k < 320; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 25 && sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
  }, { x, z, LEVEL });
  await p.waitForTimeout(8000);   // 셰이더·자동 노출
}

/** 한 프레임: 걷는이(덩이 불러오기 기준)를 옮기고 카메라 = 발밑 실제 노면 + EYE, 수평 시선 */
async function frame(f, EYE, PITCH, first = false) {
  return p.evaluate(async ({ f, EYE, FOV, WAIT, PITCH, first }) => {
    const L = window.__lab, w = L.world;
    L.walker.position.set(f.x, w.groundAt(f.x, f.z), f.z);
    const g0 = w.groundAt(f.x, f.z);
    let gy = window.__rvCamY({ x: f.x, z: f.z }, g0, 0, EYE);
    // 발밑 면 = 앞 장 발밑 높이에 가장 가까운 면 (땅 또는 HD 노면). 노선 첫 장은 땅에서 시작.
    //  예전엔 머리 위 HD 노면이 있으면 무조건 그 위로 올라가, 고가 밑 땅길(R06 f010)에서 카메라가 고가 위로 뛰었음 (메인 심사 2026-12-12).
    //  다리로 오르는 접속부는 장마다 조금씩 오르니 그대로 따라감 (R08)
    if (first) window.__rvPrevY = null;
    if (w.hd) {
      const T = L.THREE, ms = []; w.hd.group.traverse((o) => { if (o.isMesh) ms.push(o); });
      const hits = new T.Raycaster(new T.Vector3(f.x, g0 + 40, f.z), new T.Vector3(0, -1, 0), 0, 60).intersectObjects(ms, false).filter((h) => h.face && Math.abs(h.face.normal.y) > 0.5 && h.point.y > g0 + 0.15);   // 이음 테이퍼로 낮게 시작하는 상판도 (v22)
      // 노선표에 그 차로 링크의 HD 높이(yd, route-yd.py)가 있으면: 땅보다 1 m 넘게 뜬 차로면 yd 에 가장 가까운 HD 면, 아니면 땅.
      //  없으면 앞 장 발밑 높이에 가장 가까운 면 (연속)
      const hasYd = typeof f.yd === 'number';
      const prev = hasYd ? (f.yd - g0 > 1 ? f.yd : g0) : window.__rvPrevY ?? g0;
      let best = g0;
      for (const h of hits) if (Math.abs(h.point.y - prev) < Math.abs(best - prev)) best = h.point.y;
      if (best > g0 + 0.15) { gy = best + EYE; window.__rvSurf = best - g0; }   // 다리 위: 발밑 면 = 다리 노면
      window.__rvPrevY = best;
    }
    const bb = (f.bearing * Math.PI) / 180;
    L.camera.fov = FOV; L.camera.updateProjectionMatrix();
    L.camera.position.set(f.x, gy, f.z);
    const pt = Math.tan((PITCH * Math.PI) / 180) * 50;
    L.controls.target.set(f.x + Math.sin(bb) * 50, gy + pt, f.z - Math.cos(bb) * 50); L.controls.update();
    for (let k = 0; k < 40; k++) { const sts = [...w.states.values()]; if (sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; await new Promise((r) => setTimeout(r, 250)); }
    await new Promise((r) => setTimeout(r, WAIT));
    return { surf: +(window.__rvSurf ?? 0).toFixed(3), eyeY: +gy.toFixed(2), held: !!window.__labHold };
  }, { f, EYE, FOV, WAIT, PITCH, first });
}

async function settle(f) {
  await p.evaluate(async (f) => {
    const L = window.__lab, w = L.world;
    L.walker.position.set(f.x, w.groundAt(f.x, f.z), f.z);
    await new Promise((r) => setTimeout(r, 1500));
    for (let k = 0; k < 160; k++) { const sts = [...w.states.values()]; if (sts.length >= 9 && sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length && (!w.hd || w.hd.stats().cells > 0)) break; await new Promise((r) => setTimeout(r, 250)); }
    await new Promise((r) => setTimeout(r, 2500));
  }, f);
}
let ready = false;
for (const r of todo) {
  if ((Date.now() - T0) / 60000 > MAXMIN) { console.log('time budget reached - stopping; rerun to continue'); break; }
  const walk = r.mode === 'walk';
  const eye = r.eye ?? (walk ? 1.6 : EYE), step = r.step ?? (walk ? 4 : STEP);
  const pitches = r.pitch ?? (walk ? [0, -30] : (E.PITCH || '0').split(',').map(Number));
  const F = r.frames ?? stations(r.pts, step), dir = path.join(outDir, r.tag); fs.mkdirSync(dir, { recursive: true });
  if (!ready) { await setup(F[0].x, F[0].z); ready = true; }
  const meta = [];
  for (let i = 0; i < F.length; i++) {
    const files = [];
    let info;
    for (const pitch of pitches) {
      let tries = 0;
      if (i === 0) await settle(F[0]);   // 노선 첫 장: 먼 곳으로 뛰었으니 칸이 다 지어질 때까지 (2026-12-12 첫 장이 덜 지어진 채 찍혔음)
      for (;;) {
        try { info = await frame(F[i], eye, pitch, i === 0); if (!info.held) throw new Error('page reloaded'); break; }
        catch (e) { if (++tries > 3) throw e; console.log(`redo ${r.tag} f${i}: ${String(e).slice(0, 60)}`); await setup(F[i].x, F[i].z); }
      }
      const fn = `f${String(i).padStart(3, '0')}${pitch ? `_d${Math.abs(pitch)}` : ''}.jpg`;
      await p.locator('canvas').first().screenshot({ path: path.join(dir, fn), type: 'jpeg', quality: 88 });
      files.push(fn);
    }
    meta.push({ file: files[0], files, ...F[i], ...info });
  }
  fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify({ tag: r.tag, note: r.note ?? '', roads: ROADSW, replica: REPLICA ?? 'tree', mode: walk ? 'walk' : 'drive', step, eye, pitch: pitches, fov: FOV, look: LOOK, frames: meta }, null, 1));
  console.log(`${r.tag}: ${F.length} frames`);
}
// 끔 비교 (메인 2026-12-12): 노선마다 첫 장과 가운데 장만 roads=osm 으로 → fNNN_off.jpg
if (E.OFF !== '0') {
  let first = true;
  for (const r of todo) {
    const dir = path.join(outDir, r.tag), fj = path.join(dir, 'frames.json');
    if (!fs.existsSync(fj)) continue;
    const M = JSON.parse(fs.readFileSync(fj, 'utf8')), fr = M.frames;
    for (const k of [...new Set([0, Math.floor(fr.length / 2)])]) {
      const f = fr[k];
      if (first) { await setup(f.x, f.z, 'osm'); first = false; }
      if (k === 0) await settle(f);
      await frame(f, M.eye, 0);
      await p.locator('canvas').first().screenshot({ path: path.join(dir, f.file.replace('.jpg', '_off.jpg')), type: 'jpeg', quality: 88 });
      f.off = f.file.replace('.jpg', '_off.jpg');
    }
    fs.writeFileSync(fj, JSON.stringify(M, null, 1));
  }
}
await b.close();
console.log('END');
