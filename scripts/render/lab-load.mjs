// maplab 페이지 열기 (pr-align, rv-align 공용, 2026-12-10): 'load' 대신 domcontentloaded + 앱 준비 신호(window.__lab.world),
// 넉넉한 시간, 한 번 자동 재시도, 실패하면 진단 덤프 (밀린 요청, JS 힙, GPU 프로세스 메모리) → refs/render/diag/
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/** 페이지의 요청을 지켜봄: 아직 답이 안 온 것 목록 */
export function watchRequests(p) {
  const pending = new Map();
  p.on('request', (r) => pending.set(r, Date.now()));
  for (const ev of ['requestfinished', 'requestfailed']) p.on(ev, (r) => pending.delete(r));
  return () => [...pending.entries()].map(([r, t]) => `${Math.round((Date.now() - t) / 1000)}s ${r.method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`);
}

function gpuProcesses(browser) {
  try {
    const bp = browser.process?.()?.pid; if (!bp || process.platform !== 'win32') return null;
    const out = execFileSync('powershell', ['-NoProfile', '-Command',
      `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.ParentProcessId -eq ${bp} -and $_.CommandLine -match 'type=gpu-process' } | ForEach-Object { '{0} {1}MB' -f $_.ProcessId, [math]::Round($_.WorkingSetSize/1MB) }`], { encoding: 'utf8', timeout: 20000 });
    return out.trim();
  } catch (e) { return 'n/a ' + String(e).slice(0, 80); }
}

export async function diagDump(browser, p, pendingFn, tag, err) {
  const d = { tag, at: new Date().toISOString(), error: String(err).slice(0, 300), url: p.url() };
  try { d.pending = pendingFn ? pendingFn().slice(0, 300) : null; d.pendingCount = pendingFn ? pendingFn().length : null; } catch {}
  try { const c = await p.context().newCDPSession(p); await c.send('Performance.enable'); const m = (await c.send('Performance.getMetrics')).metrics; d.metrics = Object.fromEntries(m.filter((x) => /JSHeap|TaskDuration|ScriptDuration|Nodes|Documents/.test(x.name)).map((x) => [x.name, x.value])); await c.detach(); } catch (e) { d.metrics = 'n/a ' + String(e).slice(0, 80); }
  try { d.gl = await p.evaluate(() => { const r = window.__lab?.renderer; return r ? { ...r.info.memory, programs: r.info.programs?.length } : null; }); } catch { d.gl = 'page not responding'; }
  d.gpuProcess = gpuProcesses(browser);
  fs.mkdirSync(path.join('refs', 'render', 'diag'), { recursive: true });
  const f = path.join('refs', 'render', 'diag', `${tag}-${Date.now()}.json`);
  fs.writeFileSync(f, JSON.stringify(d, null, 1));
  console.error(`diag dump: ${f} (pending ${d.pendingCount}, heap ${d.metrics?.JSHeapUsedSize ? Math.round(d.metrics.JSHeapUsedSize / 1e6) + 'MB' : '?'}, gpu ${d.gpuProcess})`);
  return f;
}

/** maplab 열기: 실패하면 진단 남기고 한 번 더 */
export async function openLab(browser, p, url, { tag = 'lab', timeout = 300000, pendingFn = null } = {}) {
  // LAB_QUERY (2026-12-11, 지형 세션 — ?ground=3d 같은 스위치를 켜고 끈 비교용): 있으면 주소 끝에 붙임. 없으면 아무 일 없음
  if (process.env.LAB_QUERY) url += (url.includes('?') ? '&' : '?') + process.env.LAB_QUERY;
  // 심사·비교 렌더는 렌즈 고스트 끔 (2026-12-12, 메인): 네이버 사진엔 고스트가 없고, glare.ts 고스트가 주행 띠에 흰 고리·번쩍임을 만듦.
  //  주소에 flare= 가 이미 있으면 그대로, LAB_FLARE=1 이면 켬 그대로 (렌더 시험용)
  if (!/[?&]flare=/.test(url) && process.env.LAB_FLARE !== '1') url += (url.includes('?') ? '&' : '?') + 'flare=0';
  // vite 가 모듈을 못 옮기면 (500, 문법 오류) 기다리지 말고 바로 실패 + 오류 글 (2026-12-10: main.ts 문법 오류로 렌더가 300 초 × 2 씩 헛돌던 것)
  let viteErr = null;
  const onResp = async (r) => { if (r.status() >= 500 && /\.(m?[jt]sx?)(\?|$)/.test(r.url())) { let t = ''; try { t = await r.text(); } catch {} const i = t.indexOf('"message":"'); const msg = i >= 0 ? t.slice(i + 11, i + 400).split('","')[0].replace(/\\n/g, ' ') : 'server error'; viteErr = `${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}: ${msg.slice(0, 300)}`; } };
  p.on('response', onResp);
  // vite HMR 막기 (2026-12-11, 메인): 다른 세션이 public/ 에 써도 렌더 페이지가 새로 고쳐지지 않게 — 모든 openLab 도구 공통.
  //  이것 덕분에 public/ 쓰기는 렌더 잠금 없이 원자적으로(임시 파일 → 이름 바꾸기) 할 수 있음 (scripts/render/atomic_write.py · atomic-write.mjs)
  if (!p.__viteWsBlocked) { await p.routeWebSocket(/.*/, () => {}); p.__viteWsBlocked = true; }
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await p.goto(url, { waitUntil: 'domcontentloaded', timeout });
      const t0 = Date.now();
      while (true) {
        if (viteErr) throw new Error('vite module error: ' + viteErr);
        if (await p.evaluate(() => !!window.__lab?.world).catch(() => false)) break;
        if (Date.now() - t0 > timeout) throw new Error(`page not ready after ${timeout / 1000}s`);
        await new Promise((r) => setTimeout(r, 1000));
      }
      p.off('response', onResp);
      return;
    } catch (e) {
      await diagDump(browser, p, pendingFn, `${tag}-open${attempt}`, e);
      if (attempt === 2 || viteErr) { p.off('response', onResp); throw e; }   // 문법 오류는 다시 해도 같음
      console.log(`openLab: retry after ${String(e).slice(0, 80)}`);
      await new Promise((r) => setTimeout(r, 10000));
    }
  }
}

/** 스크립트가 어떻게 끝나든 headless Edge 를 닫음 (고아 Edge 가 GPU 메모리 6~7 GB 를 붙잡던 것, 2026-12-10) */
export function guardBrowser(b) {
  let closing = false;
  const close = async (code, why) => { if (closing) return; closing = true; if (why) console.error(why); try { await Promise.race([b.close(), new Promise((r) => setTimeout(r, 15000))]); } catch {} process.exit(code); };
  process.on('uncaughtException', (e) => close(1, 'uncaught: ' + String(e?.stack || e).slice(0, 400)));
  process.on('unhandledRejection', (e) => close(1, 'unhandled: ' + String(e?.stack || e).slice(0, 400)));
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => close(130, 'signal ' + s));
  return close;
}

/** 셰이더 미리 컴파일 문(src/character/render/photoreal/programGate.ts)이 빌 때까지 기다림 (render-core 2026-12-14).
 *  문이 켜진 길(gate=1, 사람 브라우저의 기본)에서는 새 칸이 컴파일 끝까지 숨어 있으므로, 찍기 전에 부름.
 *  문이 없으면(gate 끔·WebGPU·기본 길) 바로 돌아옴. stableMs 동안 계속 비어 있어야 끝. 돌려줌: { waitedMs, pending, timeouts, present } */
export async function waitProgramGate(p, { timeout = 60000, stableMs = 500 } = {}) {
  return p.evaluate(async ({ timeout, stableMs }) => {
    const t0 = performance.now(); let emptySince = null;
    for (;;) {
      const g = window.__programGate;
      if (!g) return { waitedMs: Math.round(performance.now() - t0), pending: 0, timeouts: 0, present: false };
      const now = performance.now();
      if (g.pending === 0) { emptySince ??= now; if (now - emptySince >= stableMs) return { waitedMs: Math.round(now - t0), pending: 0, timeouts: g.timeouts, present: true }; }
      else emptySince = null;
      if (now - t0 > timeout) return { waitedMs: Math.round(now - t0), pending: g.pending, timeouts: g.timeouts, present: true, timedOut: true };
      await new Promise((r) => setTimeout(r, 100));
    }
  }, { timeout, stableMs });
}
