// 자유 이동 화면 찍기 (렌더 세션 2026-12-10): maplab ?photoreal=1 에서 자리·방향·날씨·화질 칸을 정해 캔버스를 찍음 (따라가는 카메라 = 사용자 화면)
//  node scripts/render/pr-shot.mjs <out-dir> <spec…>   spec = tag:x:z:heading:level[:weather[:cam]]   weather overcast|photo, cam follow|eye
//  예: node scripts/render/pr-shot.mjs refs/render/overcast user-e:-7225:1997:0:0:overcast user-e-photo:-7225:1997:0:0:photo
//  날씨마다 페이지를 새로 엶 (?weather=). 렌더 잠금. 1605×702 (사용자 화면 크기)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from './render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from './lab-load.mjs';

const [outDir, ...specs] = process.argv.slice(2);
const W = +(process.env.SHOT_W || 1605), H = +(process.env.SHOT_H || 702);
const jobs = specs.map((s) => { const [tag, x, z, h, l = '0', weather = 'overcast', cam = 'follow'] = s.split(':'); return { tag, x: +x, z: +z, h: +h, l: +l, weather, cam }; });
await acquireRenderLock('pr-shot');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const tmp = path.join(process.env.TEMP || 'C:/Windows/Temp', 'pr-shot'); fs.mkdirSync(tmp, { recursive: true });
const done = [];
for (const weather of [...new Set(jobs.map((j) => j.weather))]) {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  await ctx.addInitScript(() => { Object.keys(localStorage).filter((k) => k.startsWith('rt.pr.level')).forEach((k) => localStorage.removeItem(k)); });
  const p = await ctx.newPage();
  const pending = watchRequests(p);
  await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=${weather}`, { tag: `shot-${weather}`, pendingFn: pending });
  for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!window.__lab?.photoreal?.instance?.gov).catch(() => false)) break; await p.waitForTimeout(1000); }
  await p.evaluate(() => { const g = window.__lab.photoreal.instance.gov; g.state = 'run'; g.cost = () => {}; });
  for (const j of jobs.filter((q) => q.weather === weather)) {
    await p.evaluate((j) => {
      const L = window.__lab; L.walker.position.set(j.x, L.world.groundAt(j.x, j.z), j.z); L.heading = j.h * Math.PI / 180;
      const c = document.getElementById('cam'); c.value = j.cam; c.dispatchEvent(new Event('change'));
      L.photoreal.instance.gov.set(j.l);
    }, j);
    await p.waitForTimeout(+(process.env.SHOT_WAIT || 14000));   // 둘레 덩이·셰이더·자동 노출·시네마 쌓기
    // SHOT_VARIANTS=<json>: 같은 자리에서 값만 바꿔 여러 장 — [{ tag, light: {LIGHT 값}, grade: {흐림 그레이드}, ae: {자동 노출}, pr: {Photoreal 값} }]
    const variants = process.env.SHOT_VARIANTS ? JSON.parse(fs.readFileSync(process.env.SHOT_VARIANTS, 'utf8')) : [{ tag: '' }];
    for (const v of variants) {
      if (v.tag) {
        await p.evaluate((v) => {
          const L = window.__lab, pr = L.photoreal.instance;
          window.__shotBase ??= { light: { ...L.light.params }, grade: { ...L.light.grade.overcast }, ae: { ...pr.ae } };
          Object.assign(L.light.params, window.__shotBase.light, v.light || {}); Object.assign(L.light.grade.overcast, window.__shotBase.grade, v.grade || {});
          Object.assign(pr.ae, window.__shotBase.ae, v.ae || {}); Object.assign(pr, v.pr || {}); L.light.refresh(); pr.snapExposure();
        }, v);
        await p.waitForTimeout(+(process.env.SHOT_VWAIT || 5000));
      }
      const tag = v.tag ? `${j.tag}-${v.tag}` : j.tag, f = path.join(tmp, `${tag}.png`);
      await p.locator('canvas').first().screenshot({ path: f });
      const info = await p.evaluate(() => { const pr = window.__lab.photoreal.instance; return `L${pr.gov.level} ae ${pr.ae.value.toFixed(2)} measured ${pr.ae.measured.toFixed(3)}`; });
      console.log(`${tag}: ${info}`); done.push([f, tag]);
    }
  }
  await ctx.close();
}
await b.close();
fs.mkdirSync(outDir, { recursive: true });
for (const [f, tag] of done) fs.copyFileSync(f, path.join(outDir, `${tag}.png`));
console.log('END');
