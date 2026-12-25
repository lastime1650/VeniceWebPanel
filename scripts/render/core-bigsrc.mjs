// 무거운 셰이더 소스 잡기 (render-core 2026-12-14): 롯데 hub 를 열고 정착까지 → core-progtime 이 모은 150 KB 넘는 프로그램 소스를 refs/rendering/teleport/bigsrc/ 에 저장
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { acquireRenderLock, releaseRenderLock } from './render-lock.mjs';
import { openLab, watchRequests } from './lab-load.mjs';
const out = 'refs/rendering/teleport/bigsrc'; fs.mkdirSync(out, { recursive: true });
const pose = JSON.parse(fs.readFileSync('docs/rendering/baselines/poses.json', 'utf8'))['hub-lotte-eye'].pose;
if (!process.env.RENDER_LOCK_HELD) await acquireRenderLock('core-bigsrc');
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 760 } });
  await p.addInitScript({ path: 'scripts/render/core-progtime.js' });
  await openLab(b, p, 'http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at=37.4842,127.0345&gate=0', { tag: 'core-bigsrc', pendingFn: watchRequests(p), timeout: 300000 });
  const got = await p.evaluate(async (pose) => {
    const L = window.__lab, w = L.world; const [x, y, z, tx, ty, tz] = pose;
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change')); window.__labHold = true; L.walker.visible = false;
    L.walker.position.set(x, w.groundAt(x, z), z); L.camera.position.set(x, y, z); L.controls.target.set(tx, ty, tz); L.controls.update();
    const t0 = performance.now();
    while (performance.now() - t0 < 180000) { await new Promise((r) => setTimeout(r, 1000)); const sts = [...w.states.values()]; if ((window.__bigSrc?.length || 0) >= 2 && !sts.some((s) => s.loading) && !w.buildQueue.length) break; }
    return { big: window.__bigSrc || [], log: window.__progLog.filter((q) => q.fsLen > 150000) };
  }, pose);
  got.big.forEach((g, i) => { fs.writeFileSync(`${out}/big${i}.frag`, g.fs); fs.writeFileSync(`${out}/big${i}.vert`, g.vs); });
  fs.writeFileSync(`${out}/log.json`, JSON.stringify(got.log, null, 1));
  console.log('captured', got.big.length, got.log.map((q) => [q.id, q.fsLen, q.compileMs]));
} finally { await b.close(); if (!process.env.RENDER_LOCK_HELD) releaseRenderLock(); }
