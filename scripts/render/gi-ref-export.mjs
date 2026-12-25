// B3: 고정 시점(빛샘 6 + 거리뷰 12) 둘레의 불러온 maplab 장면을 GLB 로 → Cycles 참조 (gi-ref-batch.mjs)
//  node scripts/render/gi-ref-export.mjs [view ids…] [--radius 220]   (render-lock 기본 줄, flare=0, WebGL 경로 그대로)
//  카메라: render-core 가 얼린 docs/rendering/baselines/poses.json (같은 시점 = 엔진 촬영과 같은 카메라). 얼리지 않은 시점은 건너뜀
//  결과: docs/rendering/baselines/reference/maplab/<view>.glb + <view>.json (meta: 카메라·해 방향·삼각형·뺀 것)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from './render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from './lab-load.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const RADIUS = +opt('radius', 220);
const VIEWS = JSON.parse(fs.readFileSync('docs/rendering/baselines/views.json', 'utf8'));
const frozen = JSON.parse(fs.readFileSync('docs/rendering/baselines/poses.json', 'utf8'));
const ids = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const want = ids.length ? ids : VIEWS.views.filter((v) => v.group === 'leak' || v.group === 'rv').map((v) => v.id);
const OUT = path.join('docs', 'rendering', 'baselines', 'reference', 'maplab');
fs.mkdirSync(OUT, { recursive: true });
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const latlon = (x, z) => `${(37.5025 - z / KZ).toFixed(7)},${(127.115 + x / KX).toFixed(7)}`;
const todo = want.filter((id) => { if (!frozen[id]) { console.log('skip (pose 미동결)', id); return false; } return !fs.existsSync(path.join(OUT, `${id}.json`)); });
if (!todo.length) { console.log('할 것 없음'); process.exit(0); }

await acquireRenderLock('gi-ref-export');
// 단계 기록 + 시간 제한 (2026-12-14: 첫 실행이 출력 없이 22 분 잠금을 붙잡음 → 어디서 멈췄는지 남기고, 멈추면 닫고 끝냄)
const T0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0)}s]`, ...a);
const within = (pr, ms, what) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout ${ms / 1000}s: ${what}`)), ms))]);
log('lock');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const closeAll = guardBrowser(b);
log('browser');
setTimeout(() => { log('watchdog'); closeAll(3, 'watchdog'); }, Math.min(15, todo.length * 10 + 4) * 60000).unref();
const p = await within((await b.newContext({ viewport: { width: VIEWS.viewport[0], height: VIEWS.viewport[1] } })).newPage(), 60000, "newPage");
const pending = watchRequests(p);
p.on('crash', () => { log('page crashed'); closeAll(2, 'page crash'); });
log('page');
const a0 = frozen[todo[0]].pose;
await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at=${latlon(a0[0], a0[2])}`, { tag: 'gi-ref-export', pendingFn: pending, timeout: 240000 });
log('lab open');
await p.evaluate(() => { const L = window.__lab; const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change')); window.__labHold = true; L.walker.visible = false; L.world.onRelocate = undefined; });
const settle = (ms = 240000) => p.waitForFunction(() => {
  const w = window.__lab.world; const sts = [...w.states.values()];
  return w.info.chunks >= (2 * w.radius + 1) ** 2 && !sts.some((s) => s.loading) && !w.buildQueue.length && !(w.detailQueue?.length) && (!w.hd || !w.hd.busy)
    && !(w.guidePending?.length) && ![...(w.replicas?.values?.() ?? [])].includes('loading') && !w.buildingPending && !w.icons?.busy && !w.landscape?.busy && !w.skyline?.busy && !w.blocks?.busy && !w.infrastructure?.busy;
}, null, { timeout: ms, polling: 250 });
for (const id of todo) {
  const t0 = Date.now();
  const { pose, fov = 55 } = frozen[id];
  try {
    await p.evaluate(([x, z]) => { const L = window.__lab; L.walker.position.set(x, L.world.groundAt(x, z), z); }, [pose[0], pose[2]]);
    log(id, 'settle');
    await settle();
    await p.waitForTimeout(8000);
    log(id, 'export');   // 나무 무리·GLB 비동기 읽기
    const meta = await within(p.evaluate(async ({ id, pose, fov, R }) => {
      const L = window.__lab, [x, y, z, tx, ty, tz] = pose;
      L.camera.fov = fov; L.camera.updateProjectionMatrix();
      L.camera.position.set(x, y, z); L.controls.target.set(tx, ty, tz); L.controls.update();
      L.camera.updateMatrixWorld(true);
      const mod = await import('/src/rendering/gi/reference/sceneExport.ts');
      let sun = null;
      L.scene.traverse((o) => { if (o.isDirectionalLight && !sun) { const d = new L.THREE.Vector3().subVectors(o.position, o.target.position).normalize(); sun = d; } });
      const { glb, meta } = await mod.exportAround(L, id, new L.THREE.Vector3(x, y, z), R, sun);
      window.__glb = new Uint8Array(glb);
      return meta;
    }, { id, pose, fov, R: RADIUS }), 600000, 'exportAround');
    log(id, 'exported, reading');
    const size = await p.evaluate(() => window.__glb.length);
    if (size < 1024) throw new Error(`GLB 비었음 (${size} B, 삼각형 ${meta.tris}, 출처 ${JSON.stringify(meta.trisBy)}) — 내보내기 실패`);
    const parts = [];
    for (let o = 0; o < size; o += 4 << 20) parts.push(Buffer.from(await p.evaluate(([o, n]) => { const s = window.__glb.subarray(o, o + n); let b = ''; for (let i = 0; i < s.length; i += 0x8000) b += String.fromCharCode(...s.subarray(i, i + 0x8000)); return btoa(b); }, [o, 4 << 20]), 'base64'));
    await p.evaluate(() => { window.__glb = null; });
    fs.writeFileSync(path.join(OUT, `${id}.glb`), Buffer.concat(parts));
    meta.camera.aspect = VIEWS.viewport[0] / VIEWS.viewport[1];
    fs.writeFileSync(path.join(OUT, `${id}.json`), JSON.stringify(meta, null, 1));
    console.log(`${id}: ${(size / 1e6).toFixed(1)} MB, ${meta.tris} tris, trees ${meta.treeInstances}, cut ${meta.cutTris}, ${Math.round((Date.now() - t0) / 1000)} s, skipped ${JSON.stringify(meta.skipped)}`);
  } catch (e) { console.log('ERR', id, String(e).slice(0, 400)); }
}
globalThis.__done = true;
await b.close();
