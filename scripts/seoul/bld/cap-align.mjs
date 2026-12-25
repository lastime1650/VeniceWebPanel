// cap-align (buildings session 2026-12-12): map shot at the exact pose of sign-capture jsons (position, heading, pitch, fov)
//  node scripts/seoul/bld/cap-align.mjs <area> <cap.json>[,<cap.json>...]  → <cap>.map.jpg beside each capture (NOVEG=1 hides street trees)
// 로드뷰 사진과 maplab 을 같은 자리·같은 방위로 나란히: 각도 맞추기 확인
//  node scripts/seoul/rv-align.mjs <구역> <파노라마id> [fov=80] [panOffset=0]
//  결과: refs/roadview/<구역>/<id>/align-<방위>.jpg (위: 거리뷰, 아래: 지도)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { applyPosefix, CAM_SURF_JS, rigOf } from '../rv-pose.mjs';   // pr-align 과 같은 자리 함수
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests, diagDump, guardBrowser } from '../../render/lab-load.mjs';
//  여러 지점 한 번에 (2026-12-11, 메인): 두 번째 인자에 id 를 쉼표로 이어 주면 지도 페이지를 한 번만 열고 지점마다 옮겨 찍음
//   (지점마다 새로 열던 1.5–2 분을 아낌). 빛 설정이 앞 지점과 맞지 않는 지점(해·하늘 자료 없음)만 페이지를 새로 엶.
const [area, idArg, fovArg = '80', offArg = '0'] = process.argv.slice(2);
const IDS = idArg.split(',').filter(Boolean);
const alts = Object.values(JSON.parse(fs.readFileSync(path.join('refs', 'roadview', area, 'captures.json'), 'utf8'))).map((r) => r.altitude).filter((a) => a != null).sort((a, b) => a - b);
// 빛: 기본은 '사진처럼'(replica) + 사진 찍은 시각의 해 자리 (RV_LIGHT=default 면 평소 빛)
const LIGHT = process.env.RV_LIGHT || 'replica';
function sunAt(photodate, lat, lon) {
  // NOAA 근사, photodate = 한국 시각 'YYYY-MM-DD hh:mm:ss'
  const [d, t] = photodate.split(' '); const [Y, Mo, D] = d.split('-').map(Number); const [h, mi, se] = t.split(':').map(Number);
  const ut = new Date(Date.UTC(Y, Mo - 1, D, h - 9, mi, se)); const n = Math.floor((ut - Date.UTC(ut.getUTCFullYear(), 0, 0)) / 864e5);
  const g = (2 * Math.PI / 365) * (n - 1 + (ut.getUTCHours() - 12) / 24);
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const tst = ut.getUTCHours() * 60 + ut.getUTCMinutes() + ut.getUTCSeconds() / 60 + eqt + 4 * lon;
  const ha = ((tst / 4 - 180) * Math.PI) / 180, la = (lat * Math.PI) / 180;
  const z = Math.acos(Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(ha));
  const az = ((Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(la) - Math.tan(decl) * Math.cos(la)) * 180) / Math.PI + 540) % 360;
  return [90 - (z * 180) / Math.PI, az];
}
let skyAll = {};
try { skyAll = JSON.parse(fs.readFileSync(path.join('refs', 'roadview', area, 'sky.json'), 'utf8')); } catch {}
function ctxOf(capPath) {
  const j = JSON.parse(fs.readFileSync(capPath, 'utf8')); const DIR = path.dirname(capPath); const id = j.pano;
  const name = path.basename(capPath).replace(/\.json$/, '');
  const vfov = process.env.CAP_FOV_H === '1' ? (2 * Math.atan(Math.tan(((j.fov || 80) * Math.PI) / 360) * 860 / 1400) * 180) / Math.PI : (j.fov || 80);   // default: capture fov is vertical, like the road-view shots (fov 80 vertical)   // capture fov is horizontal (1400 px wide)
  const m = { lat: j.lat, lon: j.lon, altitude: j.altitude, photodate: j.photodate, shots: [{ file: name, pan: j.heading, tilt: (j.pitch || 0) * (+(process.env.CAP_TILT_SIGN || 1)), fov: vfov }] };
  const POSE = applyPosefix(area, id, m);
  const under = m.altitude != null && m.altitude < alts[Math.floor(alts.length / 2)] - 2;
  const sun = m.photodate ? sunAt(m.photodate, m.lat, m.lon) : null;
  const sk = skyAll[id]; const skyBlue = sk ? [sk.blue, sk.deep, (Math.max(...sk.sky) - Math.min(...sk.sky)) / Math.max(...sk.sky), sk.gain ?? 1] : null;
  return { id, DIR, m, POSE, under, sun, skyBlue };
}
const CTX0 = IDS.map(ctxOf);
// 가까운 지점끼리 이어서 (2026-12-11): 다음 지점마다 새 구역을 불러오는 시간(1.5–2 분)이 거리에 따라 줄어듦
const CTX = [CTX0.shift()].filter(Boolean);
while (CTX0.length) { const a = CTX[CTX.length - 1].m; let bi = 0, bd = Infinity; CTX0.forEach((c, i) => { const d = Math.hypot((c.m.lat - a.lat) * 110574, (c.m.lon - a.lon) * 88300); if (d < bd) { bd = d; bi = i; } }); CTX.push(CTX0.splice(bi, 1)[0]); }
await acquireRenderLock(`rv-align ${IDS[0].slice(0, 6)}${IDS.length > 1 ? ` +${IDS.length - 1}` : ''}`);   // 무거운 렌더는 한 번에 하나
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);   // 오류·신호로 끝나도 Edge 를 닫음
const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
await p.routeWebSocket(/.*/, () => {});
// 후보 명세 미리보기 (2026-12-12, 길 감사 — rv-drive 와 같은 식): REPLICA=<후보 yangjae.json> 이면 페이지가 트리 파일 대신 받음. 없으면 아무 일 없음
if (process.env.REPLICA) await p.route(/\/replica\/yangjae\.json(\?|$)/, (r) => r.fulfill({ path: path.resolve(process.env.REPLICA), contentType: 'application/json' }));
if (process.env.ROADS) await p.route(/\/replica\/yangjae\.roads\.json(\?|$)/, (r) => r.fulfill({ path: path.resolve(process.env.ROADS), contentType: 'application/json' }));   // 후보 노면 명세 (2026-12-12 길 감사), 없으면 아무 일 없음
const pendingReq = watchRequests(p);
p.on('crash', () => { console.error('page crashed'); diagDump(b, p, pendingReq, `rv-align-${IDS[0].slice(0, 6)}-crash`, 'Target crashed').catch(() => {}); });
// 지킴이 (2026-12-09): /api/seoul 요청이 하나라도 200 이 아니거나 OSM 덩어리(chunk)가 하나도 안 오면 찍지 않고 실패 — vite 가 엉뚱한 서버로 붙었을 때 건물 없는 판이 심사에 들어가던 것
const apiBad = []; let chunkOk = 0;
p.on('response', (r) => { const u = r.url(); if (!u.includes('/api/seoul/')) return; if (r.status() !== 200) apiBad.push(`${r.status()} ${u.replace(/^https?:\/\/[^/]+/, '')}`); else if (u.includes('/api/seoul/chunk')) chunkOk++; });   // block vite HMR: other sessions' saves must not reload a capture (render session tip 2026-12-09)
// 다른 세션의 파일 수정으로 vite 가 페이지를 새로 고치면 처음부터 다시 (빈 화면 저장 방지)
let opened = false, litSun = false, litSky = false;
async function openPage() {
  await openLab(b, p, `http://localhost:5173/maplab/?light=${LIGHT}&weather=photo`, { tag: `rv-align-${IDS[0].slice(0, 6)}`, pendingFn: pendingReq });   // weather=photo: 사진 맞춤 빛에서 시작 (자유 이동 기본은 흐림, 렌더 세션 2026-12-10)
  await p.evaluate(CAM_SURF_JS); await p.evaluate((nv) => { window.__capNoveg = nv; }, process.env.NOVEG === '1');
  await p.evaluate(async () => { for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click(); const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change')); await new Promise((r) => setTimeout(r, 800)); });
  await p.evaluate(() => { const L = window.__lab; window.__rvLightBase = L.light ? { ...L.light.params } : null; window.__rvBaked = null; });
  opened = true; litSun = false; litSky = false;
}
/** 이 지점으로 옮기고 다 지어질 때까지 + 이 지점의 빛 */
async function place(C, fresh = false) {
  const useSun = LIGHT === 'replica' && !!C.sun;
  if (fresh || !opened || (!useSun && litSun) || (useSun && !C.skyBlue && litSky)) await openPage();   // 빛을 되돌릴 수 없는 경우만 새로 엶
  await p.evaluate(async ({ lat, lon, sun, skyBlue, under }) => {
    const L = window.__lab, w = L.world; const c = L.toLocal(lat, lon);
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    L.walker.visible = false; window.__labHold = true; L.walker.position.set(c.x, 0, c.z); L.pano.enabled = false;
    for (let k = 0; k < 320; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 25 && sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
    // 먼 숲(forestFill)이 실제 땅 위에 다 지어질 때까지 (구역에 forest 부분이 있을 때만, 최대 60 s) — 없으면 언덕 없는 판이 찍힘 (2026-12-09)
    { const spec = await fetch('/replica/yangjae.json').then((r) => r.json()).catch(() => null);
      if ((spec?.parts ?? []).some((q) => /forest/.test(q))) { for (let k = 0; k < 240; k++) { let ok = false; L.scene.traverse((o) => { if (o.name === 'forestFill') ok = true; }); if (ok) break; await new Promise((r) => setTimeout(r, 250)); } await new Promise((r) => setTimeout(r, 3000)); } }
    // 장면이 다 지어질 때까지: 메시 수·정점 수가 6 s 동안 그대로일 때 (최대 180 s). vite 가 차가우면(재시작 직후) 건물·타일이 늦게 붙어 빠진 채 찍히던 것 (2026-12-09 총괄 심사 p25 23:04)
    { let last = '', same = 0, t0 = Date.now();
      while (Date.now() - t0 < 180000) { let n = 0, v = 0; L.scene.traverse((o) => { if (o.isMesh) { n++; v += o.geometry?.attributes?.position?.count ?? 0; } }); const key = `${n}:${v}`; same = key === last && !w.buildQueue.length && !(w.detailQueue || []).length ? same + 1 : 0; last = key; if (same >= 6) break; await new Promise((r) => setTimeout(r, 1000)); }
      window.__rvSettle = { ms: Date.now() - t0, key: last, ok: same >= 6 }; }
    for (const e of document.querySelectorAll('#panel, #credit')) e.style.display = 'none';
    if (L.light && window.__rvLightBase) { Object.assign(L.light.params, window.__rvLightBase); L.light.refresh?.(); }
    if (sun && L.light) { if (skyBlue) L.light.setSky(skyBlue[0], skyBlue[1], skyBlue[2], skyBlue[3]); if (under) { const P = L.light.params; P.env *= 0.75; P.hemi *= 0.75; L.light.refresh(); } /* 지하차도 안: 하늘빛이 천장을 뚫고 들어오지 않게 */ L.light.setSun(sun[0], sun[1]); }
    await new Promise((r) => setTimeout(r, 600));
    for (let i = 0; i < 600 && L.light?.skyReady === false; i++) await new Promise((r) => setTimeout(r, 100));   // 고른 하늘 HDRI 가 읽힐 때까지 (렌더 세션 2026-12-10)
  }, { lat: C.m.lat, lon: C.m.lon, sun: LIGHT === 'replica' ? C.sun : null, skyBlue: C.skyBlue, under: C.under });
  litSun = litSun || useSun; litSky = litSky || (useSun && !!C.skyBlue);
  if (apiBad.length || !chunkOk) { console.error(`FAIL api guard: ${apiBad.length} bad /api/seoul responses (${apiBad.slice(0, 3).join(', ')}), chunks ok ${chunkOk}`); await b.close(); process.exit(2); }
}
for (const C of CTX) {
  await place(C);
  const queue = [...C.m.shots]; let tries = 0;
  while (queue.length && tries++ < C.m.shots.length * 4) {
    const s = queue.shift();
    try {
    const bearing = s.pan + +offArg + (C.POSE?.dh || 0);
  await p.evaluate(async ({ lat, lon, bearing, tilt, fov, under, dy, rigH }) => {
    const L = window.__lab, w = L.world; const c = L.toLocal(lat, lon); await w.terrain?.ensure?.(c.x - 20, c.z - 20, c.x + 20, c.z + 20);   // 지형 타일이 오기 전 groundAt 은 평평한 0 (ground=3d 에서 카메라가 땅 밑으로, 2026-12-12)
    const g0 = (under ? w.underFloorAt?.(c.x, c.z) : null) ?? w.groundAt(c.x, c.z);   // (2026-12-12 길 감사) 예전 식 (under && …) ?? 은 땅 위 파노라마에서 false → 카메라가 절대 0 + 2.65 (끔의 평평한 0 에서만 맞았음; ground=3d 에서 땅 밑·노면 높이 카메라)
    // 카메라 높이는 발밑의 실제 표면(차도 0.135 m 들어 올림·보도) 기준 2.5 m: 지형 기준이면 0.13 m 낮아 가까운 노면이 사진보다 4% 위로 보임 (2026-12-09 잔차 기울기 검사, p7 RV_DY 0.12 로 기울기 0)
    const gy = window.__rvCamY(c, g0, dy, rigH);   // 발밑 실제 표면 + 카메라 높이 (posefix rigH 또는 2.65, scripts/seoul/rv-pose.mjs)
    const bb = (bearing * Math.PI) / 180, tt = (tilt * Math.PI) / 180;
    L.camera.fov = fov; L.camera.updateProjectionMatrix();
    L.camera.position.set(c.x, gy, c.z);
    L.controls.minPolarAngle = 0; L.controls.maxPolarAngle = Math.PI;   // 궤도 조작의 각도 제한(89.1°)이 수평 시선을 막아 카메라를 0.8 m 들어 올리던 것 (2026-12-09, 사진보다 가까운 땅이 1.26배 아래로)
    L.controls.target.set(c.x + Math.sin(bb) * Math.cos(tt) * 50, gy + Math.sin(tt) * 50, c.z - Math.cos(bb) * Math.cos(tt) * 50); L.controls.update();
    // 유리 반사: 이 자리에서 주변을 한 번 찍어 둠 (하늘 + 맞은편 건물)
    if (L.light?.bakeReflections && L.light.preset === 'replica' && window.__rvBaked !== `${c.x},${c.z}`) { await new Promise((r) => setTimeout(r, 500)); L.light.bakeReflections(c.x, gy + 10, c.z); window.__rvBaked = `${c.x},${c.z}`; }
    // noveg (buildings session 2026-12-12): hide street-tree meshes so the facade behind can be judged (veg layer is separate)
    if (window.__capNoveg) { L.scene.traverse((o) => { if (!o.isMesh) return; const ms = [].concat(o.material || []);
        const isTree = /tree/i.test(o.name || '') || /tree/i.test(o.parent?.name || '') || ms.some((m) => (m.alphaTest === 0.45 && m.vertexColors) || /zelkova|leaf|tree/i.test(String(m.map?.image?.currentSrc || m.map?.image?.src || m.name || '')));
        if (isTree) o.visible = false; }); }
    await new Promise((r) => setTimeout(r, 1200));
  }, { lat: C.m.lat, lon: C.m.lon, bearing, tilt: s.tilt || 0, fov: s.fov || +fovArg, under: C.under, dy: +(process.env.RV_DY || 0), rigH: rigOf(C.POSE) });
    const mapShot = path.join(C.DIR, `${s.file}.map${process.env.CAP_TAG || ''}${process.env.NOVEG === '1' ? '-noveg' : ''}.jpg`);
    await p.screenshot({ path: mapShot, type: 'jpeg', quality: 85 });
    if (!(await p.evaluate(() => !!window.__labHold).catch(() => false))) throw new Error('page reloaded');
    } catch (e) { console.log('redo', s.file, String(e).slice(0, 60)); queue.unshift(s); try { await place(C, true); } catch {} }
  }
  const surf = await p.evaluate(() => window.__rvSurf).catch(() => '?'); const settle = await p.evaluate(() => window.__rvSettle).catch(() => null);
  console.log('ok surf', surf, 'settle', JSON.stringify(settle), IDS.length > 1 ? `id ${C.id}` : '');
}
await b.close();
