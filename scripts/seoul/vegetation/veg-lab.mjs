// 식생 층 maplab 시험 (식생 세션) — 잠금 아래 헤드리스 Edge, 페이지 한 번 열고 장면 묶음
//  node scripts/seoul/vegetation/veg-lab.mjs shots <out dir> [base=http://127.0.0.1:5173]
//     장면마다 식생 끔/켬: 위(450 m), 눈높이(1.6 m), 원경 → <out>/<이름>-<보기>-{off,on}.jpg
//  node scripts/seoul/vegetation/veg-lab.mjs perf <phone|desktop> <x,z> [base]
//     식생 끔/켬: 첫 화면까지 받은 seoul-veg 바이트, 그리기 호출·삼각형, 6 초 fps (눈높이)
//  식생은 페이지 안에서 vegetation.ts 를 직접 읽어 붙임 (seoulWorld 연결 전 시험 — 연결 diff 는 지형 세션에)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';

const [mode, a1, a2, a3] = process.argv.slice(2);
await acquireRenderLock(`veg-lab-${mode}`);
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--enable-precise-memory-info'] });
const T0 = Date.now(), LIMIT = 18 * 60 * 1000;   // 한 작업 18 분 넘지 않게

async function open(ctx, base, at) {
  const p = await ctx.newPage();
  await p.routeWebSocket(/.*/, () => {});
  p.on('pageerror', (e) => console.error('pageerror', e.message));
  const vegBytes = { n: 0, bytes: 0 };
  p.on('response', async (r) => { if (r.url().includes('/seoul-veg/')) { try { const bb = await r.body(); vegBytes.n++; vegBytes.bytes += bb.length; } catch {} } });
  await p.goto(`${base}/maplab/?terrain=1&flare=0`, { waitUntil: 'load', timeout: 180000 });
  await p.waitForFunction(() => window.__lab?.world, null, { timeout: 180000 });
  await p.evaluate(async ({ x, z }) => {
    const L = window.__lab;
    for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click();
    const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 800));
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    window.__labHold = true; L.walker.visible = false;
    const m = await import('/src/character/world/seoul/vegetation.ts');
    const w = L.world;
    const veg = new m.SeoulVegetation((px, pz) => w.groundAt(px, pz), (a, b2, c, d) => w.terrain.ensure(a, b2, c, d));
    L.scene.add(veg.group); window.__veg = veg;
    setInterval(() => veg.update(L.camera.position), 40);
  }, at);
  return { p, vegBytes };
}
/** 카메라를 옮기고 지도 칸·식생 타일이 다 설 때까지 */
async function goSettle(p, pos, target) {
  await p.evaluate(async ({ pos, target }) => {
    const L = window.__lab, w = L.world;
    L.walker.position.set(pos.x, 0, pos.z);
    await w.terrain.ensure(pos.x - 50, pos.z - 50, pos.x + 50, pos.z + 50); await w.terrain.ensure(target.x - 5, target.z - 5, target.x + 5, target.z + 5);
    const gy = w.groundAt(pos.x, pos.z), ty = w.groundAt(target.x, target.z);
    L.camera.position.set(pos.x, gy + pos.y, pos.z); L.controls.target.set(target.x, ty + target.y, target.z); L.controls.update();
    const want = (2 * w.radius + 1) ** 2;
    for (let k = 0; k < 480; k++) {
      await new Promise((r) => setTimeout(r, 250));
      const sts = [...w.states.values()], v = window.__veg;
      const vegDone = v && [...v.tiles.values()].every((t) => t.group) && !v.queue.length;
      if (sts.filter((q) => q.group).length >= want && sts.every((q) => !q.loading) && !w.buildQueue.length && vegDone) break;
    }
    await new Promise((r) => setTimeout(r, 2500));
  }, { pos, target });
}
const setVeg = (p, on) => p.evaluate((on) => { window.__veg.group.visible = on; }, on).then(() => p.waitForTimeout(600));

if (mode === 'shots') {
  const out = a1, base = a2 || 'http://127.0.0.1:5173';
  fs.mkdirSync(out, { recursive: true });
  const SC = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), 'veg-scenes.json'), 'utf8'));
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
  const { p } = await open(ctx, base, SC[0].pos);
  for (const s of SC) {
    if (Date.now() - T0 > LIMIT) { console.log('time limit — stop at', s.name); break; }
    await goSettle(p, s.pos, s.target);
    for (const on of [false, true]) { await setVeg(p, on); await p.screenshot({ path: path.join(out, `${s.name}-${on ? 'on' : 'off'}.jpg`), quality: 85 }); }
    const info = await p.evaluate(() => { const r = window.__lab.renderer.info.render; return { calls: r.calls, trisK: Math.round(r.triangles / 1000), vegTiles: [...window.__veg.tiles.values()].filter((t) => t.group).length }; });
    console.log(s.name, JSON.stringify(info));
  }
  await ctx.close();
} else if (mode === 'pano') {
  // node veg-lab.mjs pano <out dir> <capture id> [pans …]  — 거리뷰 지점에서 사진과 같은 방위·fov 80 (rv-pose: posefix + 발밑 + 2.65 m), 식생 끔/켬
  const out = a1, id = a2, pans = process.argv.slice(6).map(Number);
  const { applyPosefix, rigOf } = await import('../rv-pose.mjs');
  const caps = JSON.parse(fs.readFileSync('refs/roadview/yangjae/captures.json', 'utf8')); const C = (Array.isArray(caps) ? caps : Object.values(caps)).find((q) => q.id === id);
  const m = { lat: C.lat, lon: C.lon }; const POSE = applyPosefix('yangjae', id, m);
  fs.mkdirSync(out, { recursive: true });
  const ctx = await b.newContext({ viewport: { width: 1400, height: 860 } });
  const { p } = await open(ctx, 'http://127.0.0.1:5173', {});
  const c = await p.evaluate(({ lat, lon }) => window.__lab.toLocal(lat, lon), m);
  await goSettle(p, { x: c.x, z: c.z, y: rigOf(POSE) }, { x: c.x, z: c.z - 50, y: rigOf(POSE) });
  for (const s of C.shots) {
    if (pans.length && !pans.some((q) => Math.abs(q - s.pan) < 1)) continue;
    const bearing = s.pan + (POSE?.dh || 0);
    await p.evaluate(async ({ c, bearing, rigH }) => {
      const L = window.__lab, gy = L.world.groundAt(c.x, c.z) + rigH, bb = (bearing * Math.PI) / 180;
      L.camera.fov = 80; L.camera.updateProjectionMatrix(); L.controls.minPolarAngle = 0; L.controls.maxPolarAngle = Math.PI;
      L.camera.position.set(c.x, gy, c.z); L.controls.target.set(c.x + Math.sin(bb) * 50, gy, c.z - Math.cos(bb) * 50); L.controls.update();
      for (const e of document.querySelectorAll('#panel, #credit')) e.style.display = 'none';
      await new Promise((r) => setTimeout(r, 2500));
    }, { c, bearing, rigH: rigOf(POSE) });
    for (const on of [false, true]) { await setVeg(p, on); await p.screenshot({ path: path.join(out, `${id.slice(0, 6)}-${s.file.replace('.jpg', '')}-${on ? 'on' : 'off'}.jpg`), quality: 85 }); }
    fs.copyFileSync(path.join('refs', 'roadview', 'yangjae', id, s.file), path.join(out, `${id.slice(0, 6)}-${s.file.replace('.jpg', '')}-photo.jpg`));
  }
  await ctx.close();
} else if (mode === 'perf') {
  const phone = a1 !== 'desktop', [x, z] = a2.split(',').map(Number), base = a3 || 'http://127.0.0.1:5173';
  const ctx = await b.newContext(phone
    ? { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const { p, vegBytes } = await open(ctx, base, { x, z });
  await goSettle(p, { x, z, y: 1.6 }, { x: x + 40, z: z + 1, y: 1.6 });
  const res = { mode: phone ? 'phone' : 'desktop', at: [x, z], vegRequests: vegBytes.n, vegKB: Math.round(vegBytes.bytes / 1024) };
  for (const on of [false, true]) {
    await setVeg(p, on);
    res[on ? 'on' : 'off'] = await p.evaluate(async () => {
      const fpsFor = async (ms) => { const t0 = performance.now(); let n = 0; await new Promise((r) => { const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); }); return n / ((performance.now() - t0) / 1000); };
      await fpsFor(3000); const fps = await fpsFor(6000); const r = window.__lab.renderer.info.render;
      return { fps: +fps.toFixed(1), calls: r.calls, trisK: Math.round(r.triangles / 1000), heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null };
    });
  }
  console.log(JSON.stringify(res));
  await ctx.close();
}
await b.close();
