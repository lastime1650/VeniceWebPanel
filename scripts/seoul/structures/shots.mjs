// 구조물 레이어 렌더 검사 (잠금 아래, maplab 페이지 한 번): 보기마다 끔/켬 두 장
//  node scripts/seoul/structures/shots.mjs <views.json> <out-dir> [base=http://127.0.0.1:5173]
//  views.json = [{ name, pos:[x,y,z], target:[x,y,z], g?: true (y 를 그 자리 지도 땅 + pos[1] 로), fov?: 55, near?: [x,z] (칸 받을 자리) }]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock, releaseRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests } from '../../render/lab-load.mjs';

const [viewsFile, outDir, base = 'http://127.0.0.1:5173'] = process.argv.slice(2);
const views = JSON.parse(fs.readFileSync(viewsFile, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
await acquireRenderLock('structures-shots');
const t0 = Date.now();
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.error('pageerror', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.error('console', m.text().slice(0, 200)); });
  const pend = watchRequests(p);
  // REAL=1: seoulWorld 연결(diff)로 켬 (?struct=data) — 땅 열기는 seoulWorld 재질이 받음
const REAL = process.env.REAL === '1';
await openLab(b, p, `${base}/maplab/${REAL ? '?struct=data' : ''}`, { tag: 'structures', pendingFn: pend });
  await p.evaluate(async (REAL) => {
    const L = window.__lab;
    for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click();
    const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 800));
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    window.__labHold = true; L.walker.visible = false;
    const m = await import('/src/character/world/seoul/structures.ts');
    window.__structMod = m;
    window.__S = REAL ? L.world.structs : m.attachStructures(L.scene, L.camera);
    await window.__S.ready;
    if (REAL) { window.__hideOsmWater = () => {}; return; }
    // seoulWorld diff 흉내 (검사용): 땅·찻길 재질에 구조물 땅 열기, OSM 물 면 숨김
    const sm = L.world.smats;
    for (const k of ['ground', 'area', 'road', 'walk', 'line', 'curb']) if (sm[k]) { m.applyStructCut(sm[k]); sm[k].needsUpdate = true; }
    window.__hideOsmWater = (on) => { L.scene.traverse((o) => { if (o.isMesh && o.material === sm.water) o.visible = !on; }); };
  }, REAL);
  const report = [];
  for (const v of views) {
    if (Date.now() - t0 > 17 * 60 * 1000) { console.log('time cap: stop'); break; }
    const info = await p.evaluate(async (v) => {
      const L = window.__lab, w = L.world, S = window.__S;
      const [nx, nz] = v.near ?? [v.pos[0], v.pos[2]];
      L.walker.position.set(nx, 0, nz);
      L.camera.position.set(v.pos[0], 200, v.pos[2]);
      // 칸·땅 받기 기다림
      const want = (2 * w.radius + 1) ** 2;
      for (let k = 0; k < 400; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.filter((q) => q.group).length >= want && sts.every((q) => !q.loading) && !w.buildQueue.length) break; }
      await w.terrain?.ensure?.(v.pos[0] - 50, v.pos[2] - 50, v.pos[0] + 50, v.pos[2] + 50);
      const gy = v.g ? w.groundAt(v.pos[0], v.pos[2]) : 0, gt = v.gt ? w.groundAt(v.target[0], v.target[2]) : 0;
      L.camera.fov = v.fov ?? 55; L.camera.updateProjectionMatrix();
      L.camera.position.set(v.pos[0], v.pos[1] + gy, v.pos[2]);
      L.controls.target.set(v.target[0], v.target[1] + gt, v.target[2]); L.controls.update();
      S.update(v.pos[0], v.pos[2]);
      for (let k = 0; k < 120; k++) { await new Promise((r) => setTimeout(r, 250)); if (![...S.tiles.values()].includes('loading')) break; }
      await new Promise((r) => setTimeout(r, 1500));
      return { ...S.stats(), camY: +(v.pos[1] + gy).toFixed(2), groundHere: +w.groundAt(v.pos[0], v.pos[2]).toFixed(2) };
    }, v);
    for (const on of [false, true]) {
      await p.evaluate((on) => { window.__S.root.visible = on; window.__hideOsmWater(on); window.__structMod.setStructCuts(on ? [...window.__S.tiles.values()].filter((b) => b && b !== 'loading').flatMap((b) => b.cuts) : []); }, on);
      await p.waitForTimeout(1200);
      await p.screenshot({ path: path.join(outDir, `${v.name}-${on ? 'on' : 'off'}.jpg`), quality: 85 });
    }
    report.push({ name: v.name, ...info });
    console.log(JSON.stringify(report[report.length - 1]));
  }
  fs.writeFileSync(path.join(outDir, 'shots.json'), JSON.stringify(report, null, 1));
} finally {
  await b.close();
  releaseRenderLock();
}
