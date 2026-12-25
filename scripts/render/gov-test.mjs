// 화질 조절기 시험 (렌더 세션 2026-12-10): 실제 Edge 창(화면 주사율 그대로)에서 maplab ?photoreal=1 을 열고
//  사용자 자리에 서서 측정 → 걷기·달리기·차 속도 이동 동안 단계·그린 fps·그리기 비용을 1 초마다 기록
//  node scripts/render/gov-test.mjs [desktop|phone] [초=150] [x z heading]
//  결과: refs/render/gov-test-<mode>.txt (+ 끝 화면 .png). 렌더 잠금을 씀
import fs from 'node:fs';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from './render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from './lab-load.mjs';

const [mode = 'desktop', secArg = '150', xs = '-7225', zs = '1997', hs = '0'] = process.argv.slice(2);
const SEC = +secArg, X = +xs, Z = +zs, H = +hs;
const out = `refs/render/gov-test-${mode}.txt`;
// 도는 동안은 프로젝트 밖(임시 폴더)에 씀: 프로젝트 안 글 파일이 바뀌면 vite 의 tailwind 가 페이지를 다시 읽힘 (git 저장소가 아니라 refs/ 까지 훑음)
const tmpOut = `${process.env.TEMP || 'C:/Windows/Temp'}/gov-test-${mode}.txt`;
const lines = []; const log = (s) => { lines.push(s); console.log(s); fs.writeFileSync(tmpOut, lines.join('\n') + '\n'); };
await acquireRenderLock(`gov-test ${mode}`);
const phone = mode === 'phone';
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: false,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', phone ? '--window-size=480,1000' : '--window-size=1621,800'] });
guardBrowser(b);
const ctx = await b.newContext(phone
  ? { viewport: { width: 412, height: 860 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' }
  : { viewport: { width: 1605, height: 702 } });
await ctx.addInitScript(() => {
  Object.keys(localStorage).filter((k) => k.startsWith('rt.pr.level')).forEach((k) => localStorage.removeItem(k));   // 저장된 단계 없이 (처음 여는 기기처럼)
  addEventListener('beforeunload', () => console.warn('BEFOREUNLOAD nav=' + performance.getEntriesByType('navigation')[0]?.type));
  document.addEventListener('webglcontextlost', (e) => console.warn('WEBGL CONTEXT LOST ' + e.target?.tagName), true);
  window.__ticks = 0; const loop = () => { window.__ticks++; requestAnimationFrame(loop); }; requestAnimationFrame(loop);
});
const p = await ctx.newPage();
const pending = watchRequests(p);
p.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) log('console: ' + m.text().slice(0, 160)); });
p.on('websocket', (ws) => { ws.on('framereceived', (f) => { const t = String(f.payload); if (!/"type":"(connected|ping)"/.test(t)) log('ws: ' + t.slice(0, 300)); }); });
p.on('crash', () => log('PAGE CRASHED'));
if (process.env.GOV_ALLCON) p.on('console', (m) => log(`con.${m.type()}: ${m.text().slice(0, 200)}`)); p.on('pageerror', (e) => log('pageerror: ' + String(e).slice(0, 200)));
p.on('framenavigated', (f) => { if (f === p.mainFrame()) log(`navigated ${f.url()}`); });
p.on('console', (m) => { if (/\[vite\]/.test(m.text())) log('vite: ' + m.text().slice(0, 160)); });
// GOV_URL: 다른 주소 (예: 빌드된 3847 쪽 http://127.0.0.1:3847/maplab/?light=replica&photoreal=1)
await openLab(b, p, process.env.GOV_URL || 'http://localhost:5173/maplab/?light=replica&photoreal=1', { tag: `gov-${mode}`, pendingFn: pending });
// 페이지가 한 번 다시 읽힐 수 있음 (vite 의존성 다시 최적화) → 세계가 설 때까지 기다렸다가 자리 잡기
for (let i = 0; i < 120; i++) { const ok = await p.evaluate(() => !!window.__lab?.world?.groundAt).catch(() => false); if (ok) break; await p.waitForTimeout(1000); }
await p.waitForTimeout(3000);
await p.evaluate(({ X, Z, H }) => { const L = window.__lab; const y = L.world.groundAt(X, Z); L.walker.position.set(X, y, Z); L.heading = H; document.getElementById('cam').value = 'follow'; document.getElementById('cam').dispatchEvent(new Event('change')); }, { X, Z, H });
log(`mode ${mode} at x ${X} z ${Z} heading ${H} for ${SEC} s`);
let lastOrigin = 0;
const t0 = Date.now(); let lastTicks = 0, lastDraws = 0, lastT = t0, phase = '';
// GOV_PROFILE=1: 걷기·차 이동 중 8 초씩 CPU 프로필 → 자기 시간 상위 함수 (어디서 끊기나)
const cdp = process.env.GOV_PROFILE ? await ctx.newCDPSession(p) : null;
if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); }
const profiled = new Set();
async function profile(tag) {
  if (!cdp || profiled.has(tag)) return; profiled.add(tag);
  await cdp.send('Profiler.start'); await p.waitForTimeout(8000); const { profile: pf } = await cdp.send('Profiler.stop');
  const self = new Map(), byId = new Map(pf.nodes.map((n) => [n.id, n])), dts = pf.timeDeltas; let tot = 0;
  pf.samples.forEach((id, i) => { const n = byId.get(id), d = dts[i] || 0; tot += d; const f = n.callFrame; const k = `${f.functionName || '(anon)'} ${f.url.replace(/^.*\/(src|maplab|node_modules)\//, '$1/').replace(/\?.*$/, '')}:${f.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + d); });
  const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
  log(`PROFILE ${tag} (${(tot / 1e6).toFixed(1)} s sampled)`); for (const [k, v] of top) log(`  ${(v / 1000).toFixed(0).padStart(6)} ms ${(100 * v / tot).toFixed(1).padStart(5)}%  ${k}`);
}
const setPhase = async (ph) => {
  if (ph === phase) return; phase = ph;
  await p.keyboard.up('w').catch(() => {}); await p.keyboard.up('Shift').catch(() => {}); await p.keyboard.up('d').catch(() => {});
  await p.evaluate(() => { clearInterval(window.__drive); });
  if (ph === 'walk') await p.keyboard.down('w');
  if (ph === 'run') { await p.keyboard.down('Shift'); await p.keyboard.down('w'); }
  if (ph === 'turn') await p.keyboard.down('d');
  if (ph === 'drive') await p.evaluate(() => { const L = window.__lab; const h = L.heading; window.__drive = setInterval(() => { const w = L.walker.position; w.x += Math.cos(h) * 0.5; w.z -= Math.sin(h) * 0.5; const y = L.world.groundAt(w.x, w.z); if (y != null) w.y = y; }, 33); });   // ≈ 54 km/h
};
while (Date.now() - t0 < SEC * 1000 + 60000) {
  await p.waitForTimeout(1000);
  const s = (Date.now() - t0) / 1000;
  let r; try { r = await p.evaluate(() => { const g = window.__lab?.photoreal?.instance?.gov; if (!window.__lab?.walker) return { ticks: window.__ticks, g: null, x: 0, z: 0, origin: performance.timeOrigin }; const w = window.__lab.walker.position; return { ticks: window.__ticks, g: g ? { level: g.level, state: g.state, draws: g.draws, cost: g.costP90, gpu: g.gpuMs, log: g.benchLog } : null, x: w.x, z: w.z, origin: performance.timeOrigin }; }); } catch (e) { log(`${s.toFixed(0)}s evaluate failed: ${String(e).split(String.fromCharCode(10))[0].slice(0, 120)} url ${p.url()}`); continue; }
  if (r.origin !== lastOrigin) {
    if (lastOrigin) {
      log(`${s.toFixed(0)}s PAGE RELOADED (timeOrigin changed) — placing again`);
      for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!window.__lab?.world?.groundAt).catch(() => false)) break; await p.waitForTimeout(1000); }
      await p.evaluate(({ X, Z, H }) => { const L = window.__lab; const y = L.world.groundAt(X, Z); L.walker.position.set(X, y, Z); L.heading = H; const c = document.getElementById('cam'); c.value = 'follow'; c.dispatchEvent(new Event('change')); }, { X, Z, H }).catch(() => {});
    }
    lastOrigin = r.origin;
  }
  const now = Date.now(), dt = (now - lastT) / 1000;
  const raf = (r.ticks - lastTicks) / dt, drawn = r.g ? (r.g.draws - lastDraws) / dt : 0; lastTicks = r.ticks; lastDraws = r.g?.draws ?? 0; lastT = now;
  if (!r.g) { log(`${s.toFixed(0)}s no governor yet`); continue; }
  if (r.g.state === 'run') {
    if (!phase) var runAt = s;
    const k = s - runAt;
    // GOV_PLAN=walk: 20 초 선 뒤 계속 걷기 (30 초마다 2 초 돌기) — 조정자 기준 'L0 에서 걸으며 150 초'
    if (process.env.GOV_PLAN === 'walk') await setPhase(k < 20 ? 'stand' : (k - 20) % 30 < 28 ? 'walk' : 'turn');
    else await setPhase(k < 20 ? 'stand' : k < 50 ? 'walk' : k < 52 ? 'turn' : k < 80 ? 'run' : k < 110 ? 'drive' : k < 112 ? 'turn' : 'walk');
    if (phase === 'walk' && k > 25) await profile('walk'); if (phase === 'drive' && k > 85) await profile('drive');
    if (k > SEC) break;
  }
  log(`${s.toFixed(0)}s ${phase || '-'} L${r.g.level} ${r.g.state} raf ${raf.toFixed(0)} drawn ${drawn.toFixed(1)} cost_p90 ${r.g.cost.toFixed(1)} gpu ${r.g.gpu.toFixed(1)} pos ${r.x.toFixed(0)},${r.z.toFixed(0)}${r.g.log.length ? ' bench[' + r.g.log.join('; ') + ']' : ''}`);
}
await setPhase('end');
await p.screenshot({ path: out.replace('.txt', '.png') });
log('END');
fs.copyFileSync(tmpOut, out);
await b.close();
