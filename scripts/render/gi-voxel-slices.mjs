// B1 증거: maplab(WebGL 그대로)에서 해석 복셀 공급기를 돌려 캐스케이드 단면을 찍음 (GPU 없이 CPU 거울)
//  node scripts/render/gi-voxel-slices.mjs [view ids…]   (render-lock 기본 줄, flare=0)
//  2026-12-14 오케스트레이터: 한 번에 ~15 분까지만 잠금 (시점 하나씩 부르는 것을 권함), 페이지가 죽거나 5 분 진행이 없으면 바로 끝냄. stats.json 은 시점별로 합침
//  → docs/rendering/baselines/reference/b1/<view>-c<n>-{y1,y10,sec,nrm}.png, stats.json, index.html
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from './render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from './lab-load.mjs';

const OUT = path.join('docs', 'rendering', 'baselines', 'reference', 'b1');
const views = JSON.parse(fs.readFileSync('docs/rendering/baselines/views.json', 'utf8')).views;
const poses = JSON.parse(fs.readFileSync('docs/rendering/baselines/poses.json', 'utf8'));
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['leak-yangjae-underpass', 'hub-hannam-eye', 'leak-apartment-piloti', 'hub-lotte-eye'];
const pick = ids.map((id) => {
  const v = views.find((q) => q.id === id), p = poses[id]?.pose ?? v?.pose;
  if (!p) throw new Error('no pose ' + id);
  return { id, x: p[0], z: p[2], y: typeof p[1] === 'number' ? p[1] : null };
});
fs.mkdirSync(OUT, { recursive: true });
await acquireRenderLock('gi-voxel-slices');
const T0 = Date.now(), DEADLINE = T0 + 15 * 60_000;
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0)}s]`, ...a);
const within = (pr, ms, what) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout ${ms / 1000}s: ${what}`)), ms))]);
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const closeAll = guardBrowser(b);
setTimeout(() => { log('deadline 15 min — 끝냄'); closeAll(3, 'deadline'); }, 16 * 60_000).unref();
const ctx = await b.newContext({ viewport: { width: 1280, height: 760 } });
const p = await ctx.newPage();
const errs = [];
p.on('crash', () => { log('page crashed'); closeAll(2, 'page crash'); });
p.on('close', () => { if (globalThis.__done) return; log('page closed'); closeAll(2, 'page close'); });
p.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
p.on('console', (m) => { if (m.type() === 'error' || /gi /.test(m.text())) errs.push(m.text().slice(0, 300)); });
await openLab(b, p, 'http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0', { tag: 'gi-voxel', pendingFn: watchRequests(p) });
log('lab open');
const SP = path.join(OUT, 'stats.json');
const stats = fs.existsSync(SP) ? JSON.parse(fs.readFileSync(SP, 'utf8')) : { views: {} };
stats.at = new Date().toISOString();
for (const v of pick) {
  if (Date.now() > DEADLINE - 5 * 60_000) { log('시간 모자람 — 남은 시점은 다음 실행', v.id); break; }
  const t0 = Date.now();
  log(v.id, 'start');
  // GI_PROFILE=1: 순간이동부터 CPU 프로필 (1 ms 표본) → 함수·파일별 자기 시간 상위 (긴 작업 출처 찾기, 오케스트레이터 2026-12-14)
  let cdp = null;
  if (process.env.GI_PROFILE) { cdp = await ctx.newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 1000 }); await cdp.send('Profiler.start'); }
  await within(p.evaluate(async (v) => {
    const L = window.__lab;
    L.walker.position.set(v.x, L.world.groundAt(v.x, v.z), v.z);
    window.__giMod ??= await import('/src/rendering/gi/debug/voxelProbe.ts');
    window.__giProbe ??= window.__giMod.startVoxelProbe(L, 0);
    window.__giProbe.mark();
    window.__giLong ??= []; if (!window.__giLongObs) { window.__giLongObs = new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__giLong.push(Math.round(e.duration)); }); try { window.__giLongObs.observe({ entryTypes: ['longtask'] }); } catch {} }   // 순간이동부터 잼 (수렴 시각)
    window.__giB0 = window.__giProbe.feeder.stats.bricks; window.__giMs0 = window.__giProbe.feeder.stats.brickMs; window.__giT0 = performance.now();
  }, v), 120_000, 'probe start');
  // 다 될 때까지: C0·C1 벽돌 0, 칸 높이장 다 지음 (최대 240 초)
  let prog = null, lastB = -1, lastChange = Date.now(), stalls = 0;
  for (let i = 0; i < 240; i++) {
    await p.waitForTimeout(1000);
    try { prog = await within(p.evaluate(() => { const P = window.__giProbe; const pr = P.feeder.progress(); return { ...pr, c0: P.feeder.ledger.pending(0), c1: P.feeder.ledger.pending(1), c3: P.feeder.ledger.pending(3), fields: [...P.adapter['recs'].values()].filter((r) => !r.field).length, chunks: P.adapter.stats.chunks, bricks: P.feeder.stats.bricks }; }), 60_000, 'progress'); }
    catch (e) { stalls++; log(v.id, '주 스레드가 60 초 넘게 응답 없음', stalls); if (stalls >= 4) break; continue; }
    if (prog.bricks !== lastB) { lastB = prog.bricks; lastChange = Date.now(); }
    if (Date.now() - lastChange > 300_000) { log(v.id, '5 분 진행 없음 — 이 시점 그만'); break; }
    if (Date.now() > DEADLINE) { log('deadline'); break; }
    if (i > 20 && prog.pending === 0 && prog.inflight === 0 && prog.fields === 0) break;
  }
  log(v.id, 'ready', JSON.stringify(prog));
  const r = await within(p.evaluate((v) => {
    const P = window.__giProbe, M = window.__giMod, L = window.__lab;
    const gy = L.world.groundAt(v.x, v.z);
    const ims = {};
    P.feeder.ledger.cascades.forEach((c, ci) => {
      ims[`c${ci}-y1`] = M.sliceImage(P, ci, gy + 1.5);
      ims[`c${ci}-y10`] = M.sliceImage(P, ci, gy + 10);
      ims[`c${ci}-sec`] = M.sectionImage(P, ci, v.z);
    });
    ims['c0-nrm'] = M.sliceImage(P, 0, gy + 1.5, 'normal');
    const fm = [...P.frameMs].sort((a, b) => a - b), q = (x) => fm[Math.min(fm.length - 1, Math.floor(fm.length * x))] ?? 0;
    return { ims, gy, adapter: { ...P.adapter.stats }, skip: P.adapter.skip, feeder: { ...P.feeder.stats, avgBrickMs: P.feeder.stats.brickMs / Math.max(1, P.feeder.stats.bricks) }, ledger: { ...P.feeder.ledger.stats },
      mainMs: { p50: q(0.5), p95: q(0.95), max: fm.at(-1) ?? 0 },
      parts: Object.fromEntries(Object.entries(P.parts).map(([k, a]) => { const s = [...a].sort((x, y) => x - y); return [k, { p50: +(s[Math.floor(s.length * 0.5)] ?? 0).toFixed(3), p95: +(s[Math.floor(s.length * 0.95)] ?? 0).toFixed(3), max: +(s.at(-1) ?? 0).toFixed(2) }]; })),
      ready: { ...P.ready }, longTasksMs: (window.__giLong ?? []).slice().sort((a, b) => b - a).slice(0, 10), bricksPerSec: Math.round((P.feeder.stats.bricks - window.__giB0) / ((performance.now() - window.__giT0) / 1000)), workerMsPerBrick: +((P.feeder.stats.brickMs - window.__giMs0) / Math.max(1, P.feeder.stats.bricks - window.__giB0)).toFixed(2), heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null };
  }, v), 180_000, 'slices');
  for (const [k, d] of Object.entries(r.ims)) fs.writeFileSync(path.join(OUT, `${v.id}-${k}.png`), Buffer.from(d.split(',')[1], 'base64'));
  delete r.ims;
  let profile = null;
  if (cdp) {
    try {
      const { profile: pr } = await within(cdp.send('Profiler.stop'), 120_000, 'profiler stop');
      const byId = new Map(pr.nodes.map((n) => [n.id, n])), self = new Map(), selfFile = new Map(), incl = new Map();
      const dt = pr.timeDeltas, cnt = new Map();
      pr.samples.forEach((id, k) => cnt.set(id, (cnt.get(id) ?? 0) + (dt[k] ?? 0) / 1000));
      const parent = new Map(); for (const n of pr.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
      const key = (cf) => `${cf.functionName || '(anon)'} ${cf.url.replace(/^.*\/src\//, 'src/').replace(/\?.*$/, '')}:${cf.lineNumber + 1}`;
      for (const [id, ms] of cnt) {
        const n = byId.get(id), cf = n.callFrame;
        if (['(idle)', '(program)', '(garbage collector)'].includes(cf.functionName)) { self.set(cf.functionName, (self.get(cf.functionName) ?? 0) + ms); continue; }
        self.set(key(cf), (self.get(key(cf)) ?? 0) + ms);
        const f = cf.url.replace(/^.*\/src\//, 'src/').replace(/\?.*$/, '') || '(native)'; selfFile.set(f, (selfFile.get(f) ?? 0) + ms);
        const seen = new Set();
        for (let a = id; a != null; a = parent.get(a)) { const k2 = key(byId.get(a).callFrame); if (seen.has(k2)) continue; seen.add(k2); incl.set(k2, (incl.get(k2) ?? 0) + ms); }
      }
      const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, ms]) => [k, Math.round(ms)]);
      profile = { selfMs: top(self, 25), selfByFile: top(selfFile, 20), inclusiveMs: top(incl, 40) };
      fs.writeFileSync(path.join(OUT, `${v.id}-profile.json`), JSON.stringify(profile, null, 1));
      log(v.id, 'profile', JSON.stringify(profile.selfByFile.slice(0, 8)));
    } catch (e) { log(v.id, 'profile 실패', String(e).slice(0, 200)); }
  }
  // GI_DRIVE=<초>: 준비 뒤 50 km/h (13.9 m/s) 로 +x 방향 직선 주행 — SPEC §14.3: 복셀·높이장이 덜 된 채 C0 반경(48 m) 에 든 청크 0
  let drive = null, staticMs = null;
  if (+process.env.GI_DRIVE > 0) {
    // 정지 10 초 (준비 뒤, 첫 채움 끝): GI 주 스레드 몫 — SPEC §14.3 정지 ≤ 0.5 ms
    try {
      staticMs = await within(p.evaluate(() => new Promise((res) => { const P = window.__giProbe; let k = 0; const cnt = () => { k++; if (k < 1e6) requestAnimationFrame(cnt); }; requestAnimationFrame(cnt); setTimeout(() => { const fm = P.frameMs.slice(-Math.max(1, Math.min(k, P.frameMs.length))).sort((a, b) => a - b); k = 1e6; const q = (x) => fm[Math.min(fm.length - 1, Math.floor(fm.length * x))] ?? 0; res({ frames: fm.length, p50: q(0.5), p95: q(0.95), max: fm.at(-1) ?? 0, rebuilding: P.feeder.ledger.rebuilding }); }, 10_000); })), 60_000, 'static');
      log(v.id, 'static', JSON.stringify(staticMs));
    } catch (e) { log(v.id, 'static 실패', String(e).slice(0, 200)); }
    const secs = +process.env.GI_DRIVE;
    try {
      drive = await within(p.evaluate((secs) => new Promise((res) => {
        const P = window.__giProbe, L = window.__lab, W = L.walker.position, Ld = P.feeder.ledger, c0 = Ld.cascades[0], B = 8 * c0.cell;
        const x0 = W.x, z0 = W.z, t0 = performance.now(), R = 48, CH = 200;
        const missChunks = new Set(), n0 = P.frameMs.length; let framesPending = 0, maxPending = 0, frames = 0;
        const mainAt0 = P.frameMs.length;
        const step = () => {
          const t = (performance.now() - t0) / 1000;
          W.x = x0 + 13.89 * t; W.y = L.world.groundAt(W.x, W.z);
          frames++;
          // C0 벽돌 중 카메라 R 안 (xz), 아직 안 끝난 것
          let pend = 0;
          for (let i = 0; i < c0.ver.length; i++) if (c0.ver[i] !== c0.done[i]) { const dx = (c0.bx[i] + 0.5) * B - W.x, dz = (c0.bz[i] + 0.5) * B - W.z; if (dx * dx + dz * dz < R * R) pend++; }
          if (pend) framesPending++; maxPending = Math.max(maxPending, pend);
          for (const r of P.adapter['recs'].values()) { const cx = (r.st.i + 0.5) * CH, cz = (r.st.j + 0.5) * CH; if (Math.max(Math.abs(cx - W.x), Math.abs(cz - W.z)) < CH / 2 + R && (!r.field)) missChunks.add(r.st.i + ',' + r.st.j); }
          if (t < secs) requestAnimationFrame(step);
          else {
            const fm = P.frameMs.slice(-Math.min(P.frameMs.length, frames)).sort((a, b) => a - b), q = (x) => fm[Math.min(fm.length - 1, Math.floor(fm.length * x))] ?? 0;
            res({ seconds: secs, meters: Math.round(13.89 * secs), frames, framesWithPendingC0Near: framesPending, maxPendingC0Near: maxPending, chunksNearWithoutField: [...missChunks], mainMs: { p50: q(0.5), p95: q(0.95), max: fm.at(-1) ?? 0 }, partsP95: Object.fromEntries(Object.entries(P.parts).map(([k, a]) => { const s2 = a.slice(-Math.min(a.length, frames)).sort((x, y) => x - y); return [k, +(s2[Math.floor(s2.length * 0.95)] ?? 0).toFixed(2)]; })), ledger: { ...Ld.stats } });
            void n0; void mainAt0;
          }
        };
        requestAnimationFrame(step);
      }), secs), (secs + 120) * 1000, 'drive');
      log(v.id, 'drive', JSON.stringify(drive));
    } catch (e) { log(v.id, 'drive 실패', String(e).slice(0, 200)); }
  }
  stats.views[v.id] = { ...r, progress: prog, seconds: Math.round((Date.now() - t0) / 1000), profiled: !!profile, drive, staticMs };
  console.log(v.id, JSON.stringify(stats.views[v.id]));
}
stats.errors = errs.slice(0, 50);
fs.writeFileSync(path.join(OUT, 'stats.json'), JSON.stringify(stats, null, 1));
const rows = Object.keys(stats.views).map((id) => ({ id })).map((v) => `<h2>${v.id}</h2><p>${['c0', 'c1', 'c2', 'c3'].map((c) => `<figure><img src="${v.id}-${c}-y1.png"><img src="${v.id}-${c}-y10.png"><img src="${v.id}-${c}-sec.png"><figcaption>${c}: 지면+1.5 m · +10 m · 세로 단면</figcaption></figure>`).join('')}<figure><img src="${v.id}-c0-nrm.png"><figcaption>c0 법선</figcaption></figure></p>`).join('\n');
fs.writeFileSync(path.join(OUT, 'index.html'), `<!doctype html><meta charset="utf-8"><title>B1 해석 복셀 단면</title><style>body{font:13px sans-serif;background:#222;color:#ddd}img{image-rendering:pixelated;width:256px;margin:2px;border:1px solid #444}figure{display:inline-block;margin:4px}</style><h1>B1 해석 복셀 단면 (CPU 거울, 칸 L0: 1·2·4·8 m, 창 128×64×128)</h1><p>빈 칸 하늘색, 알베도(√) × 불투명도, 잎 초록, 상판 자홍, 속(INTERIOR) 어둡게. 카메라가 단면 가운데.</p>${rows}<pre>${JSON.stringify(stats, null, 1).replace(/</g, '&lt;')}</pre>`);
globalThis.__done = true;
await b.close();
console.log('wrote', OUT);
