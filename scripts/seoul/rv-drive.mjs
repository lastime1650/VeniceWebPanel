// 운전자 눈높이 주행 띠 (길 세션 2026-12-10, 총괄 지시): 차로 가운데 길을 따라 5 m 마다 1.2 m 눈높이로 앞을 봄
//  node scripts/seoul/rv-drive.mjs <routes.json> <out-dir> [route-tag …]
//  routes.json = { "routes": [ { "tag": "WB-L1-left", "pts": [[x, z], …], "note": "…" } ] }   (지도 좌표, 차로 가운데, 가는 방향 순서)
//  env: ROADS=<후보 yangjae.roads.json>  — 페이지가 /replica/yangjae.roads.json 대신 이 파일을 받음 (트리는 그대로; 미리보기)
//       REPLICA=<후보 yangjae.json> — 같은 식으로 /replica/yangjae.json 을 바꿔 줌 (총괄 2026-12-11: yangjae.json 후보도 트리 밖에서)
//       STEP=5 (m), EYE=1.2 (m, 발밑 실제 노면 위), FOV=55 (세로 도), LOOK=12 (m 앞 접선으로 방향), W=1280 H=720, WAIT=1600 (ms/프레임)
//       WEATHER=overcast, LEVEL=0 (photoreal 화질 단계), PITCH=0 (쉼표 목록, 도; 예 "0,-30" = 앞 + 30° 아래)
//  걷기 (총괄 2026-12-11): 길마다 "mode": "walk" 이면 눈 1.6 m, 4 m 마다, 앞 + 30° 아래 두 장 (fNNN.jpg, fNNN_d30.jpg)
//   길마다 "eye", "step", "pitch": [0, -30] 로 따로 정할 수도 있음
//  결과: <out-dir>/<tag>/f000.jpg … + <out-dir>/<tag>/frames.json (자리·방향·눈높이) — 띠 그림은 scripts/seoul/rv-drive-strip.py
//  렌더 잠금 (한 번에 하나). vite 가 페이지를 새로 고치면 그 프레임부터 다시.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../render/render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from '../render/lab-load.mjs';
import { CAM_SURF_JS } from './rv-pose.mjs';

const [routesFile, outDir, ...only] = process.argv.slice(2);
if (!routesFile || !outDir) { console.error('usage: rv-drive.mjs <routes.json> <out-dir> [tag …]'); process.exit(1); }
const E = process.env;
const STEP = +(E.STEP || 5), EYE = +(E.EYE || 1.2), FOV = +(E.FOV || 55), LOOK = +(E.LOOK || 12), W = +(E.W || 1280), H = +(E.H || 720), WAIT = +(E.WAIT || 1600);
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

await acquireRenderLock('rv-drive');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const ctx = await b.newContext({ viewport: { width: W, height: H } });
await ctx.addInitScript(() => { Object.keys(localStorage).filter((k) => k.startsWith('rt.pr.level')).forEach((k) => localStorage.removeItem(k)); });
const p = await ctx.newPage();
await p.routeWebSocket(/.*/, () => {});   // vite HMR 막기: 다른 세션의 저장이 찍는 중 페이지를 새로 고치지 않게
if (ROADS) await p.route('**/replica/yangjae.roads.json', (r) => r.fulfill({ path: ROADS, contentType: 'application/json' }));
if (REPLICA) await p.route(/\/replica\/yangjae\.json(\?|$)/, (r) => r.fulfill({ path: REPLICA, contentType: 'application/json' }));
const pending = watchRequests(p);

async function setup(x, z) {
  await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=${WEATHER}&flare=${process.env.FLARE ?? 0}`, { tag: 'rv-drive', pendingFn: pending });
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
async function frame(f, EYE, PITCH) {
  return p.evaluate(async ({ f, EYE, FOV, WAIT, PITCH }) => {
    const L = window.__lab, w = L.world;
    L.walker.position.set(f.x, w.groundAt(f.x, f.z), f.z);
    L.walker.visible = false; L.walker.traverse?.((q) => { q.visible = false; });   // (2026-12-12 길 감사) 걷는 사람 몸이 걷기 아래 장면에 찍힘 (WALK-E-north f022 분홍 물체) → 장마다 숨김
    // 길에 "under": true (2026-12-12 길 감사): 지하차도·진입로 바닥(underFloorAt) 기준 — 없으면 지형 위 표면
    const g0 = (f.under ? w.underFloorAt?.(f.x, f.z) : null) ?? w.groundAt(f.x, f.z), gy = window.__rvCamY({ x: f.x, z: f.z }, g0, 0, EYE);
    const bb = (f.bearing * Math.PI) / 180;
    L.camera.fov = FOV; L.camera.updateProjectionMatrix();
    L.camera.position.set(f.x, gy, f.z);
    const pt = Math.tan((PITCH * Math.PI) / 180) * 50;
    L.controls.target.set(f.x + Math.sin(bb) * 50, gy + pt, f.z - Math.cos(bb) * 50); L.controls.update();
    for (let k = 0; k < 40; k++) { const sts = [...w.states.values()]; if (sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; await new Promise((r) => setTimeout(r, 250)); }
    await new Promise((r) => setTimeout(r, WAIT));
    return { surf: +(window.__rvSurf ?? 0).toFixed(3), eyeY: +gy.toFixed(2), held: !!window.__labHold };
  }, { f, EYE, FOV, WAIT, PITCH });
}

let ready = false;
for (const r of routes) {
  const walk = r.mode === 'walk';
  const eye = r.eye ?? (walk ? 1.6 : EYE), step = r.step ?? (walk ? 4 : STEP);
  const pitches = r.pitch ?? (walk ? [0, -30] : (E.PITCH || '0').split(',').map(Number));
  const F = stations(r.pts, step), dir = path.join(outDir, r.tag); fs.mkdirSync(dir, { recursive: true });
  if (r.under) for (const o of F) o.under = true;
  if (!ready) { await setup(F[0].x, F[0].z); ready = true; }
  const meta = [];
  for (let i = 0; i < F.length; i++) {
    const files = [];
    let info;
    for (const pitch of pitches) {
      let tries = 0;
      for (;;) {
        try { info = await frame(F[i], eye, pitch); if (!info.held) throw new Error('page reloaded'); break; }
        catch (e) { if (++tries > 3) throw e; console.log(`redo ${r.tag} f${i}: ${String(e).slice(0, 60)}`); await setup(F[i].x, F[i].z); }
      }
      const fn = `f${String(i).padStart(3, '0')}${pitch ? `_d${Math.abs(pitch)}` : ''}.jpg`;
      await p.locator('canvas').first().screenshot({ path: path.join(dir, fn), type: 'jpeg', quality: 88 });
      files.push(fn);
    }
    meta.push({ file: files[0], files, ...F[i], ...info });
  }
  fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify({ tag: r.tag, note: r.note ?? '', roads: ROADS ?? 'tree', replica: REPLICA ?? 'tree', mode: walk ? 'walk' : 'drive', step, eye, pitch: pitches, fov: FOV, look: LOOK, frames: meta }, null, 1));
  console.log(`${r.tag}: ${F.length} frames`);
}
await b.close();
console.log('END');
