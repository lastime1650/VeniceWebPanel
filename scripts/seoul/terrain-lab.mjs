// 서울 전역 맨땅(public/seoul-ground) 맵 실험실 시험 — 잠금 아래 헤드리스 Edge (scripts/seoul/rapid/lab-mem·lab-shot 을 땅 켬/끔으로)
//  node scripts/seoul/terrain-lab.mjs mem <phone|desktop> <lat,lon> [base=http://127.0.0.1:5173]
//     땅 끔(?terrain=0)·켬(?terrain=1) 각각: 칸이 다 선 뒤 기하 MB, 땅 타일 수·MB, JS 힙, 그리기 호출·삼각형, 6 초 fps (눈높이 1.6 m)
//  node scripts/seoul/terrain-lab.mjs shot <이름> <lat,lon> [보는 방향 도=0] [base] [out=refs/terrain]
//     땅 켬: 위에서(450 m), 비스듬히(45°, 250 m), 눈높이(1.6 m) → <out>/<이름>-{top,oblique,eye}.jpg + <이름>.json (건물 바닥 검사)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../render/render-lock.mjs';

const [mode, a1, a2, a3, a4, a5] = process.argv.slice(2);
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const loc = (s) => { const [la, lo] = s.split(',').map(Number); return { x: (lo - 127.115) * KX, z: -(la - 37.5025) * KZ }; };
await acquireRenderLock(`terrain-lab-${mode}`);
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });

async function open(ctx, base, at, terrain) {
  const p = await ctx.newPage();
  await p.routeWebSocket(/.*/, () => {});
  p.on('pageerror', (e) => console.error('pageerror', e.message));
  await p.goto(`${base}/maplab/?flare=0&terrain=${terrain}${terrain && process.env.TL_Q ? '&' + process.env.TL_Q : ''}`, { waitUntil: 'load', timeout: 180000 });   // TL_Q: 땅 켬 쪽에만 붙는 주소 인자 (예 ground=3d)
  await p.waitForFunction(() => window.__lab?.world, null, { timeout: 180000 });
  await p.evaluate(async ({ x, z }) => {
    const L = window.__lab;
    for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click();
    const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 800));
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    window.__labHold = true; L.walker.visible = false; L.walker.position.set(x, 0, z);
    const w = L.world, want = (2 * w.radius + 1) ** 2;
    for (let k = 0; k < 600; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.filter((q) => q.group).length >= want && sts.every((q) => !q.loading) && !w.buildQueue.length && !(w.detailQueue || []).filter((q) => (q.detail ?? 2) < 2).length) break; }
    await new Promise((r) => setTimeout(r, 2000));
  }, at);
  return p;
}

if (mode === 'mem') {
  const phone = a1 !== 'desktop', at = loc(a2), base = a3 || 'http://127.0.0.1:5173';
  const out = {};
  for (const terrain of [0, 1]) {
    const ctx = await b.newContext(phone
      ? { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' }
      : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const p = await open(ctx, base, at, terrain);
    out[terrain ? 'on' : 'off'] = await p.evaluate(async ({ x, z }) => {
      const L = window.__lab, w = L.world;
      // 눈높이: 가장 가까운 찻길 위, 길을 따라 (땅 켬/끔 같은 자리·방향 — 끔에서도 오르막 쪽을 자료 땅으로 고르지 않고 길 방향 그대로)
      let best = null;
      for (const st of w.states.values()) for (const sg of st.segs ?? []) {
        if (!sg.car || sg.kind === 'service') continue;
        const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - sg.ax) * dx + (z - sg.az) * dz) / L2));
        const px = sg.ax + dx * t, pz = sg.az + dz * t, d = Math.hypot(px - x, pz - z);
        if (d < 120 && (!best || d < best.d)) best = { d, px, pz, a: Math.atan2(dx, -dz) };
      }
      const ex = best ? best.px : x, ez = best ? best.pz : z, a = best ? best.a : 0;
      const gy = w.groundAt(ex, ez) + 1.6, gf = w.groundAt(ex + Math.sin(a) * 40, ez - Math.cos(a) * 40) + 1.6;
      L.camera.position.set(ex, gy, ez); L.controls.target.set(ex + Math.sin(a) * 40, gf, ez - Math.cos(a) * 40); L.controls.update();
      const seen = new Set(); let bytes = 0;
      L.scene.traverse((o) => { const g = o.geometry; if (!g || seen.has(g)) return; seen.add(g); for (const a of Object.values(g.attributes)) bytes += a.array.byteLength; if (g.index) bytes += g.index.array.byteLength; });
      const gr = w.terrain?.ground, tiles = gr ? [...gr.tiles.values()].filter(Boolean).length : 0;
      const cores = (w.terrain?.cores ?? []).reduce((s, c) => s + c.dist.byteLength + c.val.byteLength, 0);
      const fpsFor = async (ms) => { const t0 = performance.now(); let n = 0; await new Promise((r) => { const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); }); return n / ((performance.now() - t0) / 1000); };
      await fpsFor(4000);
      window.gc?.(); await new Promise((r) => setTimeout(r, 300));
      const heap = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
      const fps = await fpsFor(6000);
      const ri = L.renderer.info;
      return { radius: w.radius, chunks: [...w.states.values()].filter((q) => q.group).length, groundY: +w.groundAt(x, z).toFixed(1), geomMB: +(bytes / 1048576).toFixed(1),
        groundTiles: tiles, groundMB: +(((gr ? [...gr.tiles.values()].filter(Boolean).reduce((s, t) => s + t.h.byteLength, 0) : 0) + cores) / 1048576).toFixed(2), calls: ri.render.calls, trisK: Math.round(ri.render.triangles / 1000), heapMB: heap, fps: +fps.toFixed(1) };
    }, at);
    // TL_HD=<json {hd:[[x,z,yHD]…]}>: 땅 켬 쪽에서 그 점들의 지도 높이(groundAt)와 정밀도로지도 노면 높이 차 (스위치 검증)
    if (terrain && process.env.TL_HD) {
      const hd = JSON.parse(fs.readFileSync(process.env.TL_HD, 'utf8')).hd;
      out.hd = await p.evaluate(async (hd) => {
        const w = window.__lab.world; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of hd) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        await w.terrain.ensure(x0 - 10, z0 - 10, x1 + 10, z1 + 10);
        const r = hd.map(([x, z, y]) => y - w.groundAt(x, z)).sort((a, b) => a - b), a = r.map(Math.abs).sort((p, q) => p - q);
        return { n: r.length, mean: +(r.reduce((s, v) => s + v, 0) / r.length).toFixed(3), p90abs: +a[Math.floor(a.length * 0.9)].toFixed(3), maxAbs: +a[a.length - 1].toFixed(3), p5: +r[Math.floor(r.length * 0.05)].toFixed(2), p95: +r[Math.floor(r.length * 0.95)].toFixed(2), real3d: !!w.terrain.real3d };
      }, hd);
    }
    await ctx.close();
  }
  console.log(JSON.stringify({ mode: phone ? 'phone' : 'desktop', at: a2, ...out }));
} else if (mode === 'shot') {
  const name = a1, at = loc(a2), look = a3 && a3.includes(',') ? loc(a3) : null, dir = look ? Math.atan2(look.x - at.x, -(look.z - at.z)) : ((+(a3 ?? 0)) * Math.PI) / 180, base = a4 || 'http://127.0.0.1:5173', outDir = a5 || 'refs/terrain';
  fs.mkdirSync(outDir, { recursive: true });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
  const p = await open(ctx, base, at, process.env.TL_TERRAIN ?? 1);
  const set = (fn, arg) => p.evaluate(fn, arg).then(() => p.waitForTimeout(2500));
  await set(({ x, z }) => { const L = window.__lab, gy = L.world.groundAt(x, z); L.controls.minPolarAngle = 0; L.camera.position.set(x, gy + 450, z + 0.5); L.controls.target.set(x, gy, z); L.controls.update(); }, at);
  await p.screenshot({ path: path.join(outDir, `${name}-top.jpg`), quality: 85 });
  await set(({ x, z, dir }) => { const L = window.__lab, gy = L.world.groundAt(x, z); L.camera.position.set(x - Math.sin(dir) * 180, gy + 180, z + Math.cos(dir) * 180); L.controls.target.set(x, gy, z); L.controls.update(); }, { ...at, dir });
  await p.screenshot({ path: path.join(outDir, `${name}-oblique.jpg`), quality: 85 });
  // 눈높이: 가장 가까운 찻길(80 m 안) 위로 옮겨, 보는 곳(look)이 있으면 그쪽, 없으면 길 방향 중 dir 에 가까운 쪽 (오르막·내리막이 보이게)
  await set(async ({ x, z, dir, look, nosnap }) => {
    const L = window.__lab, w = L.world; let best = null;
    await w.terrain?.ensure?.(x - 300, z - 300, x + 300, z + 300);   // 타일 오기 전 groundAt 은 평평한 0
    if (nosnap) { const a = look ? Math.atan2(look.x - x, -(look.z - z)) : dir, gy = w.groundAt(x, z) + 1.6; L.camera.position.set(x, gy, z); L.controls.target.set(x + Math.sin(a) * 40, gy - 1.5, z - Math.cos(a) * 40); L.controls.update(); return; }   // TL_NOSNAP: 둔치 걷기 (길로 안 옮김)
    for (const st of w.states.values()) for (const sg of st.segs ?? []) {
      if (!sg.car || sg.kind === 'service') continue;
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - sg.ax) * dx + (z - sg.az) * dz) / L2));
      const px = sg.ax + dx * t, pz = sg.az + dz * t, d = Math.hypot(px - x, pz - z);
      if (d < 80 && (!best || d < best.d)) best = { d, px, pz, a: Math.atan2(dx, -dz) };
    }
    let ex = x, ez = z, a = dir;
    if (best) { ex = best.px; ez = best.pz; if (!look) { const c1 = Math.cos(best.a - dir), a2 = best.a + Math.PI; a = c1 >= 0 ? best.a : a2; } }
    if (look) a = Math.atan2(look.x - ex, -(look.z - ez));
    const gy = w.groundAt(ex, ez) + 1.6, ty = look ? w.groundAt(look.x, look.z) + 20 : gy + 1;
    L.camera.position.set(ex, gy, ez); L.controls.target.set(ex + Math.sin(a) * 40, look ? gy + (ty - gy) * 40 / Math.hypot(look.x - ex, look.z - ez) : ty, ez - Math.cos(a) * 40); L.controls.update();
  }, { ...at, dir, look, nosnap: !!process.env.TL_NOSNAP });
  await p.screenshot({ path: path.join(outDir, `${name}-eye.jpg`), quality: 85 });
  // 건물 바닥 검사: 칸 건물마다 벽 아래 끝(가장 낮은 땅 − 0.2)과 둘레 땅의 차 — 뜬 건물(바닥 아래 땅이 낮음)이 있나
  const rep = await p.evaluate(({ x, z }) => {
    const w = window.__lab.world; let n = 0, floating = 0, worst = 0, flat = 0;
    for (const st of w.states.values()) for (const b of st.buildings ?? []) {
      const f = b.pts; let lo = Infinity, hi = -Infinity;
      for (let i = 0; i + 1 < f.length; i += 2) { const h = w.groundAt(f[i], f[i + 1]); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      // 바닥 안 격자(5 m)에서 더 낮은 땅이 있으면 뜬 것
      let minIn = lo; const [x0, z0, x1, z1] = b.bb;
      const inside = (px, pz) => { let c = false; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) { const xi = f[i], zi = f[i + 1], xj = f[j], zj = f[j + 1]; if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) c = !c; } return c; };
      for (let xx = x0; xx <= x1; xx += 5) for (let zz = z0; zz <= z1; zz += 5) if (inside(xx, zz)) minIn = Math.min(minIn, w.groundAt(xx, zz));
      n++; const gap = lo - 0.2 - minIn; if (gap > 0.3) floating++; worst = Math.max(worst, gap); if (hi - lo < 0.5) flat++;
    }
    return { buildings: n, floatingOver30cm: floating, worstGap: +worst.toFixed(2), groundY: +w.groundAt(x, z).toFixed(2) };
  }, at);
  fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(rep));
  console.log(JSON.stringify({ name, ...rep }));
  await ctx.close();
}
await b.close();
