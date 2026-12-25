// 신속 건물 켬/끔 메모리·fps 비교 (맵 실험실 = 영상통화 서울 무대와 같은 SeoulWorld) — 잠금 아래 헤드리스 Edge
//  폰 흉내: 412×915 @2, Android UA (SeoulWorld 칸 반경 1 = 폰 무대와 같음). 데스크톱: 1280×720 (반경 2)
//  node scripts/seoul/rapid/lab-mem.mjs [phone|desktop] [lat,lon=37.4842,127.0345] [base=http://127.0.0.1:3847]
//  잰 것: 칸이 다 선 뒤 기하 MB (장면 전체 · 건물 벽·지붕만), 그리기 호출·삼각형, JS 힙, 5 초 fps (거리 눈높이 1.6 m), 칸 건물 수
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';

const [mode = 'phone', at = '37.4842,127.0345', base = 'http://127.0.0.1:3847'] = process.argv.slice(2);
const [lat, lon] = at.split(',').map(Number);
await acquireRenderLock('rapid-lab-mem');
const phone = mode === 'phone';
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const out = {};
for (const rapid of [0, 1]) {
  const ctx = await b.newContext(phone
    ? { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.routeWebSocket(/.*/, () => {});
  await p.goto(`${base}/maplab/?at=${lat},${lon}&rapid=${rapid}`, { waitUntil: 'load', timeout: 150000 });
  await p.waitForFunction(() => window.__lab?.world, null, { timeout: 150000 });
  out[rapid ? 'rapid' : 'off'] = await p.evaluate(async () => {
    const L = window.__lab;
    for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click();
    const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 800));
    const w = L.world, R = w.radius;
    const want = (2 * R + 1) ** 2;
    for (let k = 0; k < 400; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.filter((q) => q.group).length >= want && sts.every((q) => !q.loading) && !w.buildQueue.length && !(w.detailQueue || []).filter((q) => (q.detail ?? 2) < 2).length) break; }
    await new Promise((r) => setTimeout(r, 1500));
    const c = L.walker.position;
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    window.__labHold = true; L.walker.visible = false;
    const gy = w.groundAt(c.x, c.z) + 1.6;
    L.camera.position.set(c.x, gy, c.z); L.controls.target.set(c.x + 30, gy + 2, c.z - 20); L.controls.update();
    const seen = new Set(); let bytes = 0, bld = 0;
    L.scene.traverse((o) => { const g = o.geometry; if (!g || seen.has(g)) return; seen.add(g); let bb = 0; for (const a of Object.values(g.attributes)) bb += a.array.byteLength; if (g.index) bb += g.index.array.byteLength; bytes += bb; });
    for (const st of w.states.values()) st.group?.traverse((o) => { const g = o.geometry; if (!g || !(g.attributes.aFac || (o.material === w.smats.roof))) return; for (const a of Object.values(g.attributes)) bld += a.array.byteLength; if (g.index) bld += g.index.array.byteLength; });
    let nb = 0; for (const st of w.states.values()) if (st.group) nb += st.raw?.b?.length ?? 0;
    const fpsFor = async (ms) => { const t0 = performance.now(); let n = 0; await new Promise((r) => { const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); }); return n / ((performance.now() - t0) / 1000); };
    await fpsFor(4000);   // 데우기 (셰이더·텍스처 올리기)
    window.gc?.(); await new Promise((r) => setTimeout(r, 300));
    const heap = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    const fps = await fpsFor(6000);
    const ri = L.renderer.info;
    return { radius: R, chunks: [...w.states.values()].filter((q) => q.group).length, buildings: nb, geomMB: +(bytes / 1048576).toFixed(1), buildingGeomMB: +(bld / 1048576).toFixed(1),
      calls: ri.render.calls, trisK: Math.round(ri.render.triangles / 1000), geometries: ri.memory.geometries, textures: ri.memory.textures,
      heapMB: heap, fps: +fps.toFixed(1) };
  });
  await ctx.close();
}
await b.close();
console.log(JSON.stringify({ mode, at, ...out }));
