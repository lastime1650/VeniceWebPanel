// rv-align 와 같은 자리·방위·빛으로 지도를 찍되, 실사 파이프라인(photoreal)을 켜고 찍음 (빛 볼륨·AO·LUT·렌즈)
//  node scripts/render/pr-align.mjs <area> <panoId> [variants=pr]
//   variants (쉼표): pr = 전부 / nolut = LUT·렌즈 끔, CSS 필터도 끔 (LUT 맞추기용 원본) / off = 파이프라인 끔 (예전 그대로, CSS 필터 그대로)
//   PR_SET='{"volume":{"bounceSky":1.2},"lens":{"blur":0.6},"ao":{"radius":0.8}}' 로 값 바꿔 찍기
//  결과: refs/roadview/<area>/<id>/_<variant>-pan-XXX.jpg
//  maplab/main.ts 를 고치지 않고 __lab.pano.render 를 바꿔 끼워 그림 (빛 세션과 고리 합의 전까지)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { applyPosefix, CAM_SURF_JS, rigOf } from '../seoul/rv-pose.mjs';   // rv-align 과 같은 자리·높이 (posefix, 발밑 표면 + 2.5 m)
import { acquireRenderLock } from './render-lock.mjs';
import { openLab, watchRequests, diagDump, guardBrowser } from './lab-load.mjs';
const [area, idArg, varArg = 'pr'] = process.argv.slice(2);
const variants = varArg.split(',');
// 여러 지점: 쉼표로 id 들, 또는 'all' (captures.json 전부) — 한 페이지에서 차례로 (다시 읽지 않음)
const capAll = JSON.parse(fs.readFileSync(path.join('refs', 'roadview', area, 'captures.json'), 'utf8'));
const ids = idArg === 'all' ? Object.values(capAll).map((r) => r.id).filter((i) => fs.existsSync(path.join('refs', 'roadview', area, i, 'meta.json'))) : idArg.split(',');
const alts = Object.values(JSON.parse(fs.readFileSync(path.join('refs', 'roadview', area, 'captures.json'), 'utf8'))).map((r) => r.altitude).filter((a) => a != null).sort((a, b) => a - b);
const medAlt = alts[Math.floor(alts.length / 2)];
function sunAt(photodate, lat, lon) {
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
let skyAll = {}; try { skyAll = JSON.parse(fs.readFileSync(path.join('refs', 'roadview', area, 'sky.json'), 'utf8')); } catch {}
function panoInfo(id) {
  const m = JSON.parse(fs.readFileSync(path.join('refs', 'roadview', area, id, 'meta.json'), 'utf8'));
  const pose = applyPosefix(area, id, m);   // GPS 고침 (지하차도 등) — 해 자리·높이 판정도 고친 자리로
  const sk = skyAll[id];
  return { id, m, pose, DIR: path.join('refs', 'roadview', area, id), under: m.altitude != null && m.altitude < medAlt - 2, sun: m.photodate ? sunAt(m.photodate, m.lat, m.lon) : null,
    skyBlue: sk ? [sk.blue, sk.deep, (Math.max(...sk.sky) - Math.min(...sk.sky)) / Math.max(...sk.sky), sk.gain ?? 1] : null };
}
const SET = process.env.PR_SET ? JSON.parse(process.env.PR_SET) : {};
await acquireRenderLock(`pr-align ${ids.map((q) => q.slice(0, 6)).join(',').slice(0, 40)}`);   // 무거운 렌더는 한 번에 하나 (refs/render/.render-lock)
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);   // 오류·신호로 끝나도 Edge 를 닫음
const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
// vite HMR 끊기: 다른 세션의 파일 저장으로 페이지가 새로 고쳐지지 않게 (가짜 웹소켓 — 서버 메시지가 안 옴)
await p.routeWebSocket(/.*/, () => {});
const pendingReq = watchRequests(p);
p.on('crash', () => { console.error('page crashed'); diagDump(b, p, pendingReq, 'pr-align-crash', 'Target crashed').catch(() => {}); });
p.on('console', (msg) => { if (msg.type() === 'error' || (process.env.PR_WARN && msg.type() === 'warning')) console.log('page:', msg.text().slice(0, process.env.PR_WARN === '2' ? 2500 : 300)); });
async function setup() {
  // weather=photo: 사진 맞춤 빛에서 시작 (자유 이동 기본은 흐림 — 2026-12-10). 하늘 HDRI 도 예전처럼 사진 하늘부터 읽힘
  await openLab(b, p, 'http://localhost:5173/maplab/?light=replica&weather=photo', { tag: 'pr-align', pendingFn: pendingReq });
  await p.evaluate(CAM_SURF_JS);
  await p.evaluate(async ({ VOL, SET, NONE }) => {
    const L = window.__lab;
    for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click();
    const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 800));
    if (NONE) { L.photoreal = null; window.__prMode = 'off'; }   // PR_NONE=1: Photoreal 을 아예 안 만듦 (참 maplab — 고리도 없음)
    else {
    const mod = await import('/src/character/render/photoreal/index.ts');   // 고리 설치 (생성자에서)
    window.__prPR = mod.PR;
    const pr = new mod.Photoreal(L.renderer); pr.tier = 'high'; pr.auto = false;   // 측정용: 자동 화질·30 fps 고정 끔 (찍을 때마다 같게)
    pr.setSize(innerWidth, innerHeight);
    await pr.loadArea(VOL);
    Object.assign(pr.volume.params, SET.volume ?? {}); pr.volume.apply();
    Object.assign(pr.lens, SET.lens ?? {}); Object.assign(pr.ao, SET.ao ?? {}); Object.assign(pr.parts, SET.parts ?? {}); mod.PR.prDebug.value = SET.debug ?? 0; if (SET.sunSize != null) pr.sunSize = SET.sunSize; if (SET.envGain != null) pr.envGain = SET.envGain; if (SET.skyGain != null) pr.skyGain = SET.skyGain; Object.assign(pr.ae, SET.ae ?? {});
    L.photoreal = pr; window.__prMode = 'pr';
    const orig = L.pano.render.bind(L.pano); let t = 0;
    L.pano.render = (scene, camera, g) => { t += 1 / 60; if (window.__prMode === 'off') return orig(scene, camera, g); pr.render(scene, camera, t); return null; };
    }
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    L.walker.visible = false; window.__labHold = true; L.pano.enabled = false;
    for (const e of document.querySelectorAll('#panel, #credit')) e.style.display = 'none';
  }, { VOL: process.env.PR_VOL || area, SET, NONE: process.env.PR_NONE === '1' });
  cur = null;
}
let cur = null;
/** 지점으로 옮기고 칸이 다 지어질 때까지 */
async function goPano(P) {
  await p.evaluate(async ({ lat, lon }) => {
    const L = window.__lab, w = L.world; const c = L.toLocal(lat, lon);
    L.walker.position.set(c.x, 0, c.z); L.camera.position.set(c.x, 3, c.z); L.controls.target.set(c.x + 10, 3, c.z); L.controls.update();
    await new Promise((r) => setTimeout(r, 500));
    for (let k = 0; k < 320; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 25 && sts.every((q) => !q.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
    if (!window.__prForest) { const spec = await fetch('/replica/yangjae.json').then((r) => r.json()).catch(() => null);
      if ((spec?.parts ?? []).some((q) => /forest/.test(q))) { for (let k = 0; k < 240; k++) { let ok = false; L.scene.traverse((o) => { if (o.name === 'forestFill') ok = true; }); if (ok) break; await new Promise((r) => setTimeout(r, 250)); } await new Promise((r) => setTimeout(r, 3000)); } window.__prForest = true; }
  }, { lat: P.m.lat, lon: P.m.lon });
  cur = P.id;
}
/** 빛: 사진 하늘 + 해. underHack = 예전 rv-align 의 지하차도 하늘빛 줄이기 (off 만 — 새 파이프라인은 빛 볼륨이 대신) */
async function light(P, underHack) {
  await p.evaluate(async ({ sun, skyBlue, under }) => {
    const L = window.__lab;
    if (sun && L.light) { if (skyBlue) L.light.setSky(skyBlue[0], skyBlue[1], skyBlue[2], skyBlue[3]); if (under) { const Pm = L.light.params; Pm.env *= 0.75; Pm.hemi *= 0.75; L.light.refresh(); } L.light.setSun(sun[0], sun[1]); }
    window.__prCss = L.renderer.domElement.style.filter;
    await new Promise((r) => setTimeout(r, 600));
    // 고른 하늘 HDRI 가 읽힐 때까지 (그 전엔 기본 하늘빛으로 그려짐) — 많아야 60 초
    for (let i = 0; i < 600 && L.light.skyReady === false; i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
  }, { sun: P.sun, skyBlue: P.skyBlue, under: P.under && underHack });
}
const IDS_JS = fs.readFileSync(new URL('./pr-ids.browser.js', import.meta.url), 'utf8');
const OBJ_JS = fs.readFileSync(new URL('./pr-objids.browser.js', import.meta.url), 'utf8');
const BLACK_JS = fs.readFileSync(new URL('./pr-black.browser.js', import.meta.url), 'utf8');
// 시험 스크립트: PR_EVAL_FILE=<파일> 을 권함 (Git Bash 가 PR_EVAL 값 맨 앞의 '//' 를 경로로 보고 '/' 로 바꿔 주석이 깨짐, 2026-12-10)
const EVAL_SRC = process.env.PR_EVAL_FILE ? fs.readFileSync(process.env.PR_EVAL_FILE, 'utf8') : process.env.PR_EVAL;
await setup();
const aeLog = [];
for (const id of ids) {
const P = panoInfo(id), m = P.m, DIR = P.DIR, under = P.under;
for (let tryP = 0; tryP < 3; tryP++) { try { await goPano(P); break; } catch (e) { console.log('reload', String(e).slice(0, 80)); await setup(); } }
for (const variant of variants) {
  await light(P, variant.startsWith('off') || process.env.PR_UNDERHACK === '1');
  if (EVAL_SRC) { let r; try { r = await p.evaluate(EVAL_SRC); } catch (e) { console.log('FATAL probe error:', String(e).split(String.fromCharCode(10))[0].slice(0, 300)); console.error('FATAL probe error:', String(e).slice(0, 600)); await b.close().catch(() => {}); process.exit(4); }   // 깨진 시험은 '변화 없음' 으로 보이지 않게 바로 멈춤
    if (r !== undefined) console.log('eval', JSON.stringify(r)); }   // 시험: 빛 항 하나씩 끄기 등 (예: 'window.__lab.scene.environmentIntensity = 0'), 값을 돌려주면 찍음
  // 변형마다 다른 설정 (짝 A/B: 같은 페이지·같은 장면에서 앞뒤를 찍음 — 다른 세션이 파일을 고쳐도 둘이 같은 장면)
  //  PR_VARSET='{"base":{"skyGain":1},"sky":{"skyGain":1.35}}' — Photoreal 속성에 그대로 (parts·lens·ae 는 합침)
  if (process.env.PR_VARSET) await p.evaluate(({ v, vs }) => {
    window.__prVarParts = Object.fromEntries(Object.entries(vs).filter(([, x]) => x && x.parts).map(([k, x]) => [k, x.parts]));
    const pr = window.__lab.photoreal, o = vs[v]; if (!pr || !o) return;
    for (const [k, val] of Object.entries(o)) { if (val && typeof val === 'object' && pr[k] && typeof pr[k] === 'object') Object.assign(pr[k], val); else pr[k] = val; }
  }, { v: variant, vs: JSON.parse(process.env.PR_VARSET) });
  // 빛 볼륨 짝 A/B: PR_VOLSET='{"v1":"yangjae-v1","v2":"yangjae-v2"}' — 변형마다 다른 볼륨 (public/bake/<이름>.vol.*) 을 같은 페이지에서
  if (process.env.PR_VOLSET) { const vn = JSON.parse(process.env.PR_VOLSET)[variant]; if (vn) { const r = await p.evaluate(async (vn) => { const pr = window.__lab.photoreal; if (!pr) return 'no photoreal'; await pr.loadArea(vn); pr.volume.apply(); return 'volume ' + vn; }, vn); console.log(r); await p.waitForTimeout(1000); } }
  // KTX2 짝 A/B: PR_KTX='{"jpg":false,"ktx":true}' — 같은 페이지에서 PBR 텍스처를 JPG ↔ KTX2(UASTC) 로 바꿔 끼움 (realism.ts setPbrKtx2)
  if (process.env.PR_KTX) { const on = JSON.parse(process.env.PR_KTX)[variant]; if (on != null) { const r = await p.evaluate(async (on) => { if (!window.__pbrKtx2) return 'no __pbrKtx2'; const t0 = performance.now(); const pr = window.__lab.photoreal; if (pr) { pr.ktx = on; pr.ktxState = on; } await window.__pbrKtx2(on, window.__lab.renderer); return `ktx2 ${on} in ${Math.round(performance.now() - t0)} ms`; }, on); console.log(r); await p.waitForTimeout(1500); } }
  await p.evaluate((v) => {
    const L = window.__lab, pr = L.photoreal;
    window.__prMode = v.startsWith('off') ? 'off' : 'pr';
    if (!pr) { L.renderer.domElement.style.filter = window.__prCss ?? L.renderer.domElement.style.filter; window.__rvBaked = null; return; }   // PR_NONE
    if (v.startsWith('off')) pr.suspend();   // off = 참 기본 길: 볼륨·PCSS·환경 배율 고리를 끔 (안 끄면 prVolOn 이 1 로 남음 — 길 세션 2026-12-10). 'pr' 변형은 render 가 매 프레임 다시 켬
    if (v === 'nolut') { pr.parts.lut = false; pr.parts.lens = false; }
    else if (v !== 'off') { pr.parts.lut = true; pr.parts.lens = true; }
    const vp = window.__prVarParts?.[v]; if (vp) Object.assign(pr.parts, vp);   // PR_VARSET 의 parts 가 이김 (카메라 끔 변형 등)
    // nolut·pr: CSS 필터 끔 (LUT 가 대신) / off: 빛 세션의 CSS 그대로
    L.renderer.domElement.style.filter = v.startsWith('off') ? window.__prCss : (v === 'pr' && !pr.lutLoaded ? window.__prCss : '');
    window.__rvBaked = null;
  }, variant);
  if (variant.startsWith('off')) {   // off = 참 기본 길이어야 함: Photoreal 이 남긴 값(빛 배율·탐침 env)이 있으면 바로 멈춤 (2026-12-10 새어 나간 사진 재발 방지)
    await p.waitForTimeout(300);
    const leaks = process.env.PR_NONE === '1' ? [] : await p.evaluate(() => window.__lab.photoreal?.leaks?.() ?? ['photoreal.leaks() missing']);
    if (leaks.length) { console.error('FATAL off variant not clean:', leaks.join(', ')); process.exit(3); }
    console.log('off clean');
  }
  const HEADS = process.env.PR_HEADS ? process.env.PR_HEADS.split(',') : null;   // 방위 몇 개만 (예: PR_HEADS=060,000)
  const queue = m.shots.filter((x) => !HEADS || HEADS.includes(String(x.file || x.name || x.pan).replace(/^pan-|.jpg$/g, ""))); let tries = 0;
  while (queue.length && tries++ < m.shots.length * 4) {
    const s = queue.shift();
    try {
      await p.evaluate(async ({ lat, lon, bearing, tilt, fov, under, rigH }) => {
        const L = window.__lab, w = L.world; const c = L.toLocal(lat, lon); const gy = window.__rvCamY(c, (under ? w.underFloorAt?.(c.x, c.z) : null) ?? w.groundAt(c.x, c.z), 0, rigH);
        const bb = (bearing * Math.PI) / 180, tt = (tilt * Math.PI) / 180;
        L.camera.fov = fov; L.camera.updateProjectionMatrix();
        L.camera.position.set(c.x, gy, c.z);
        L.controls.minPolarAngle = 0; L.controls.maxPolarAngle = Math.PI;
        L.controls.target.set(c.x + Math.sin(bb) * Math.cos(tt) * 50, gy + Math.sin(tt) * 50, c.z - Math.cos(bb) * Math.cos(tt) * 50); L.controls.update();
        if (window.__rvBaked !== `${c.x},${c.z}`) L.photoreal?.snapExposure();
        if (L.light?.bakeReflections && L.light.preset === 'replica' && window.__rvBaked !== `${c.x},${c.z}`) { await new Promise((r) => setTimeout(r, 500)); L.light.bakeReflections(c.x, gy + 10, c.z); }
        window.__rvBaked = `${c.x},${c.z}`;
        await new Promise((r) => setTimeout(r, 1200));
      }, { lat: m.lat, lon: m.lon, bearing: s.pan + (P.pose?.dh || 0), tilt: s.tilt || 0, fov: 80, under, rigH: rigOf(P.pose) });
      if (process.env.PR_BLACK) { const br = await p.evaluate(`window.__hazeOff = ${/haze/i.test(variant)}; window.__blackOff = false; ` + BLACK_JS); if (variant === variants[0]) console.log('black', JSON.stringify(br).slice(0, 600)); await p.waitForTimeout(1500); }   // 검은 물체 시험 (scripts/render/pr-black.browser.js)
      if (variant === 'objs') {   // 물체 갈래 (어느 물체·재질이 상자를 덮나) — PR_OBJBOX='{"060":[x0,y0,x1,y1]}' 인 방위만, scripts/render/pr-objids.browser.js
        const bx = JSON.parse(process.env.PR_OBJBOX || '{}')[s.file.replace(/^pan-|\.jpg$/g, '')];
        if (bx) { const r = await p.evaluate(`window.__objBox = ${JSON.stringify(bx)}; ` + OBJ_JS); fs.writeFileSync(path.join(DIR, `_objs-${s.file.replace(/\.jpg$/, '.json')}`), JSON.stringify(r, null, 1)); console.log('objs', s.file, JSON.stringify(r).slice(0, 2000)); }
      } else if (variant === 'ids') {   // 재질 갈래 그림 (pr-metrics 가림판) — scripts/render/pr-ids.browser.js
        const url = await p.evaluate(IDS_JS);
        fs.writeFileSync(path.join(DIR, `_ids-${s.file.replace(/\.jpg$/, '.png')}`), Buffer.from(url.split(',')[1], 'base64'));
      } else await p.screenshot({ path: path.join(DIR, `_${variant}-${s.file}`), type: 'jpeg', quality: 90 });
      aeLog.push(await p.evaluate(() => { const a = window.__lab.photoreal?.ae; return a ? +a.value.toFixed(3) + '/' + a.measured.toFixed(4) : '-'; }));
      if (!(await p.evaluate((n) => !!window.__labHold && (n || !!window.__lab.photoreal), process.env.PR_NONE === '1').catch(() => false))) throw new Error('page reloaded');
    } catch (e) { console.log('redo', s.file, String(e).slice(0, 80)); queue.unshift(s); try { await setup(); await goPano(P); await light(P, variant.startsWith('off')); } catch {} }
  }
}
console.log('done', id, (m.points || []).join(','), 'ae', aeLog.slice(-1)[0]);
}
const fps = await p.evaluate(async () => { const t0 = performance.now(); let n = 0; await new Promise((r) => { const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); }); return n / ((performance.now() - t0) / 1000); }).catch(() => 0);
await b.close();
console.log('ok', ids.length, 'panos', variants.join(','), 'fps(headless)', fps.toFixed(1));
