// updateMatrixWorld 측정 (render-core 2026-12-14, 오케스트레이터): 정지 10 s · 걷기 10 s (1.4 m/s) · 주행 10 s (14 m/s) 동안
//  프레임당 scene.updateMatrixWorld 시간(ms, 한 프레임에 여러 번 그리면 합), 장면 객체 수, 그중 청크 안 객체 비율과 matrixAutoUpdate 켜진 수.
//  결정은 오케스트레이터 (프레임당 2 ms 넘으면 정적 행렬 고정 안).  node scripts/render/core-matrix-prof.mjs [tag] [--hub hub-gangnam-eye]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { acquireRenderLock, releaseRenderLock } from './render-lock.mjs';
import { openLab, watchRequests } from './lab-load.mjs';
const args = process.argv.slice(2);
const tag = args[0] && !args[0].startsWith('--') ? args[0] : 'now';
const hub = args.includes('--hub') ? args[args.indexOf('--hub') + 1] : 'hub-gangnam-eye';
const out = `refs/rendering/matrix/${tag}`; fs.mkdirSync(out, { recursive: true });
const pose = JSON.parse(fs.readFileSync('docs/rendering/baselines/poses.json', 'utf8'))[hub].pose;   // 첫 촬영에서 얼린 숫자 자세
if (!process.env.RENDER_LOCK_HELD) await acquireRenderLock('core-matrix-prof');
const rep = { tag, hub, at: new Date().toISOString() };
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 760 } });
  const pending = watchRequests(p);
  const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
  await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at=37.4842,127.0345`, { tag: 'core-matrix-prof', pendingFn: pending, timeout: 300000 });
  rep.phases = await p.evaluate(async (pose) => {
    const L = window.__lab, w = L.world, scene = L.scene;
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    window.__labHold = true; L.walker.visible = false; L.controls.enableDamping = false;
    const [x, y, z, tx, ty, tz] = pose;
    const place = (dx, dz) => { L.walker.position.set(x + dx, w.groundAt(x + dx, z + dz), z + dz); L.camera.position.set(x + dx, y, z + dz); L.controls.target.set(tx + dx, ty, tz + dz); L.controls.update(); };
    place(0, 0);
    const idle = () => { const sts = [...w.states.values()]; return w.info.chunks >= (2 * w.radius + 1) ** 2 && !sts.some((s) => s.loading) && !w.buildQueue.length && !(w.detailQueue?.length) && !w.buildingPending; };
    const t00 = performance.now(); while (!idle() && performance.now() - t00 < 240000) await new Promise((r) => setTimeout(r, 300));
    await new Promise((r) => setTimeout(r, 3000));
    // scene.updateMatrixWorld 시간 (렌더러가 그릴 때마다 부름)
    let acc = 0, calls = 0; const orig = scene.updateMatrixWorld.bind(scene);
    scene.updateMatrixWorld = function (force) { const t = performance.now(); const r = orig(force); acc += performance.now() - t; calls++; return r; };
    const count = () => {
      let all = 0, auto = 0, inChunk = 0, inChunkAuto = 0, worldAuto = 0;
      const chunkGroups = new Set([...w.states.values()].map((s) => s.group).filter(Boolean));
      const walk = (o, inC) => { all++; const c = inC || chunkGroups.has(o); if (o.matrixAutoUpdate) auto++; if (c) { inChunk++; if (o.matrixAutoUpdate) inChunkAuto++; } if (o.matrixWorldAutoUpdate !== false && o.matrixAutoUpdate) worldAuto++; for (const ch of o.children) walk(ch, c); };
      walk(scene, false);
      return { objects: all, matrixAuto: auto, inChunk, inChunkAuto, chunkGroups: chunkGroups.size, chunkShare: +(inChunk / all).toFixed(3) };
    };
    const phase = async (name, speed, secs) => {
      const frames = []; let d = 0, last = performance.now(); const t0 = last;
      while (performance.now() - t0 < secs * 1000) {
        acc = 0; calls = 0;
        await new Promise(requestAnimationFrame);
        const now = performance.now(); const dt = (now - last) / 1000; last = now;
        frames.push([acc, calls, dt * 1000]);
        if (speed) { d += speed * dt; place(d * 0.7071, d * 0.7071); }   // 대각선으로 이동 (청크 경계를 넘게)
      }
      const ms = frames.map((f) => f[0]).sort((a, b) => a - b), q = (k) => +ms[Math.min(ms.length - 1, Math.floor(k * ms.length))].toFixed(2);
      return { name, speed, frames: frames.length, umwMsMedian: q(0.5), umwMsP95: q(0.95), umwMsMax: +ms.at(-1).toFixed(2), umwMsMean: +(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(2),
        callsPerFrame: +(frames.reduce((a, f) => a + f[1], 0) / frames.length).toFixed(2), frameMsMedian: +frames.map((f) => f[2]).sort((a, b) => a - b)[frames.length >> 1].toFixed(1), moved: Math.round(d), scene: count() };
    };
    const r = [];
    r.push(await phase('idle', 0, 10));
    r.push(await phase('walk', 1.4, 10));
    place(0, 0); await new Promise((res) => setTimeout(res, 2000));
    r.push(await phase('drive', 14, 10));
    scene.updateMatrixWorld = orig;
    return r;
  }, pose);
  rep.pageErrors = errs;
} finally { await b.close(); if (!process.env.RENDER_LOCK_HELD) releaseRenderLock(); }
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(rep, null, 1));
for (const ph of rep.phases) console.log(JSON.stringify(ph));
console.log('END', out);
