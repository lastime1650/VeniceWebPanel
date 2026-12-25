// 단계별 프레임 측정: 같은 자리에서 off / phone / normal / high 로 4초씩 (이 PC: Ryzen Z1 Extreme 내장 GPU)
//  node scripts/render/pr-fps.mjs [area=yangjae] [panoId] [w=1280] [h=720] [dpr=1]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
const [area = 'yangjae', id = 'pkYu0RU1plVYZNG5rTYsHA', w = '1280', h = '720', dpr = '1'] = process.argv.slice(2);
const m = JSON.parse(fs.readFileSync(path.join('refs', 'roadview', area, id, 'meta.json'), 'utf8'));
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr });
// vite HMR 끊기: 다른 세션의 파일 저장으로 페이지가 새로 고쳐지지 않게 (가짜 웹소켓 — 서버 메시지가 안 옴)
await p.routeWebSocket(/.*/, () => {});
let out = null;
for (let a = 0; a < 6 && !out; a++) { try {
  await p.goto('http://localhost:5173/maplab/?light=replica', { waitUntil: 'load', timeout: 150000 });
  await p.waitForFunction(() => window.__lab?.world, null, { timeout: 150000 });
  out = await p.evaluate(async ({ area, lat, lon }) => {
    const mod = await import('/src/character/render/photoreal/index.ts');
    const L = window.__lab;
    for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click();
    const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 800));
    const w = L.world, c = L.toLocal(lat, lon);
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    L.walker.visible = false; window.__labHold = true; L.walker.position.set(c.x, 0, c.z); L.pano.enabled = false;
    for (let k = 0; k < 320; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 25 && sts.every((q) => !q.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
    const gy = (w.underFloorAt?.(c.x, c.z) ?? w.groundAt(c.x, c.z)) + 2.5;
    L.camera.position.set(c.x, gy, c.z); L.controls.minPolarAngle = 0; L.controls.maxPolarAngle = Math.PI; L.controls.target.set(c.x + 40, gy, c.z + 10); L.controls.update();
    const orig = L.pano.render.bind(L.pano); let mode = 'off', pr = null, t = 0;
    L.pano.render = (scene, camera, g) => { t += 1 / 60; if (mode === 'off' || !pr) return orig(scene, camera, g); pr.render(scene, camera, t); return null; };
    const measure = async (sec) => { await new Promise((r) => setTimeout(r, 1500)); const t0 = performance.now(); let n = 0; await new Promise((r) => { const f = () => { n++; if (performance.now() - t0 < sec * 1000) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); }); return +(n / ((performance.now() - t0) / 1000)).toFixed(1); };
    const res = { off: await measure(4) };
    // 화질 사다리 칸마다 (tiers.ts) — 자동 화질 끄고 칸을 직접 (30 fps 고정 없이 잼)
    const tiers = await import('/src/character/render/photoreal/tiers.ts');
    pr = new mod.Photoreal(L.renderer); pr.tier = 'high'; pr.auto = false; pr.setSize(innerWidth, innerHeight); await pr.loadArea(area); mode = 'pr';
    // 잡음 줄이기: 칸마다 2.5 초 데움(셰이더 다시 컴파일) + 4 초 잼, 사다리를 세 번 번갈아 돌고 중앙값 (+ 95% 프레임 ms)
    const runs = {};
    const measure2 = async (sec) => { await new Promise((r) => setTimeout(r, 2500)); const dts = []; let last = performance.now(); const t0 = last; await new Promise((r) => { const f = () => { const n = performance.now(); dts.push(n - last); last = n; if (n - t0 < sec * 1000) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); }); dts.sort((a, b) => a - b); return [1000 * dts.length / (last - t0), dts[Math.floor(dts.length * 0.95)]]; };
    for (let rep = 0; rep < 3; rep++) for (let l = 0; l < tiers.QUALITY_LADDER.length; l++) { pr.applyQuality(l); (runs['L' + l] ??= []).push(await measure2(4)); }
    for (const [k, v] of Object.entries(runs)) { const f = v.map((x) => x[0]).sort((a, b) => a - b), q = v.map((x) => x[1]).sort((a, b) => a - b); res[k] = `${f[1].toFixed(1)}fps p95 ${q[1].toFixed(0)}ms (${f.map((x) => x.toFixed(0)).join('/')})`; }
    res.info = { calls: L.renderer.info.render.calls, tris: L.renderer.info.render.triangles, gpu: (() => { const gl = L.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; })() };
    return res;
  }, { area, lat: m.lat, lon: m.lon });
} catch (e) { console.log('retry', String(e).slice(0, 100)); } }
await b.close();
console.log(JSON.stringify({ point: m.points, size: `${w}x${h}@${dpr}`, ...out }));
