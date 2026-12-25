// 순간이동 멈춤 측정 (render-core 2026-12-14, 오케스트레이터 배정). maplab 실사 길(webgl)을 양재에서 열어 가라앉힌 뒤
//  롯데 → 강남으로 순간이동하고, 이동마다 60 s 동안: 주 스레드 긴 작업(longtask ≥ 50 ms) 목록, 새 프로그램 수·종류, 미리 컴파일 문 통계,
//  칸이 다 지어지고 문이 빌 때까지 시간. 변형마다 새 브라우저 (--disable-gpu-shader-disk-cache: 드라이버 캐시로 둘째 판이 빨라지지 않게).
//  node scripts/render/core-teleport-prof.mjs <tag> [--variants 0,1]   (gate=0 지금 / gate=1 고침)  (렌더 잠금, 변형마다 잡음)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { acquireRenderLock, releaseRenderLock } from './render-lock.mjs';
import { openLab, guardBrowser, watchRequests, waitProgramGate } from './lab-load.mjs';
import { spawnSync } from 'node:child_process';
const args = process.argv.slice(2); const tag = args[0] || 'now';
const variants = (args.includes('--variants') ? args[args.indexOf('--variants') + 1] : '0,1').split(',');
const port = args.includes('--port') ? args[args.indexOf('--port') + 1] : '5173';
// render-gi 조건 재현 (오케스트레이터): --probe (순간이동 전 GI 복셀 탐침 켬), --cache (셰이더 디스크 캐시 그대로), --walker (걷는 사람만 옮김: gi-voxel-slices 와 같게),
//  --profile (CDP 표본 1 ms → 이동마다 종류별 자기 시간: 셰이더·GL 올리기·GL 그리기·월드 짓기·GI·three·GC·기타)
const PROBE = args.includes('--probe'), CACHE = args.includes('--cache'), WALKER = args.includes('--walker'), PROFILE = args.includes('--profile');
const CATS = [['shader', /^(getProgramInfoLog|getShaderInfoLog|compileShader|linkProgram|getProgramParameter|getShaderParameter|useProgram|getUniformLocation|getActiveUniform|getActiveAttrib|getAttribLocation)$/],
  ['glUpload', /^(texSubImage2D|texImage2D|texImage3D|texSubImage3D|compressedTex\w*|bufferData|bufferSubData|generateMipmap|texStorage\w*)$/],
  ['glDraw', /^(draw\w*|bindBuffer|bindVertexArray|vertexAttrib\w*|uniform\w*|bindTexture|enable\w*|disable|blendFunc\w*|depthFunc|viewport|scissor|clear\w*|bindFramebuffer|readPixels|getImageData|getParameter|getError|fenceSync|clientWaitSync)$/],
  ['gc', /^\(garbage collector\)$/], ['idle', /^\((idle|program)\)$/]];
const catOf = (fn, url) => { for (const [k, re] of CATS) if (re.test(fn)) return k; if (/src\/rendering\/gi\//.test(url)) return 'gi'; if (/src\/character\/world\//.test(url)) return 'worldBuild'; if (/GLTFLoader|KTX2|DRACO|meshopt/i.test(url)) return 'assetParse'; if (/src\/character\/render\//.test(url)) return 'photoreal'; if (/node_modules\/\.vite\/deps/.test(url)) return 'three'; return url ? 'otherJs' : 'native'; };
const summarize = (prof) => {
  const byId = new Map(prof.nodes.map((n) => [n.id, n])); const self = new Map();
  for (let i = 0; i < prof.samples.length; i++) { const dt = (prof.timeDeltas[i + 1] ?? 0) / 1000; self.set(prof.samples[i], (self.get(prof.samples[i]) || 0) + dt); }
  const cats = {}, fns = new Map();
  for (const [id, ms] of self) { const n = byId.get(id); const fn = n.callFrame.functionName || '(anon)', url = n.callFrame.url || ''; const c = catOf(fn, url); cats[c] = (cats[c] || 0) + ms; const k = fn + ' ' + url.replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, '') + (n.callFrame.lineNumber >= 0 && url ? ':' + (n.callFrame.lineNumber + 1) : ''); fns.set(k, (fns.get(k) || 0) + ms); }
  return { cats: Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, Math.round(v)]).sort((a, b) => b[1] - a[1])), top: [...fns].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => [k, Math.round(v)]) };
};
const POSES = JSON.parse(fs.readFileSync('docs/rendering/baselines/poses.json', 'utf8'));
const HOPS = ['hub-lotte-eye', 'hub-gangnam-eye'];
const out = `refs/rendering/teleport/${tag}`; fs.mkdirSync(out, { recursive: true });
const rep = { tag, at: new Date().toISOString(), opts: { PROBE, CACHE, WALKER, PROFILE }, variants: {} };
for (const v of variants) {
  await acquireRenderLock('core-teleport-prof');
  const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...(CACHE ? [] : ['--disable-gpu-shader-disk-cache', '--disable-gpu-program-cache'])] });
  guardBrowser(b);
  const R = { hops: {} };
  try {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 760 } });
    const p = await ctx.newPage();
    const pending = watchRequests(p);
    const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
    await p.addInitScript({ path: 'scripts/render/core-progtime.js' });   // 프로그램별 컴파일 시간 (오케스트레이터)
    await p.addInitScript(() => { window.__long = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch {} });
    await openLab(b, p, `http://localhost:${port}/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at=37.4842,127.0345&gate=${v}`, { tag: 'core-teleport-prof', pendingFn: pending, timeout: 300000 });
    const idleFn = `(() => { const L = window.__lab, w = L.world; const sts = [...w.states.values()]; const g = L.photoreal.instance?.gate;
      return w.info.chunks >= (2 * w.radius + 1) ** 2 && !sts.some((s) => s.loading) && !w.buildQueue.length && !(w.detailQueue?.length) && !w.buildingPending && !(g && g.pending.size); })()`;
    await p.evaluate(async (idleFn) => {
      const L = window.__lab; const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
      window.__labHold = true; L.walker.visible = false; L.controls.enableDamping = false;
      const t0 = performance.now(); while (!eval(idleFn) && performance.now() - t0 < 240000) await new Promise((r) => setTimeout(r, 300));
    }, idleFn);
    if (PROBE) await p.evaluate(async () => { const L = window.__lab; window.__giMod ??= await import('/src/rendering/gi/debug/voxelProbe.ts'); window.__giProbe ??= window.__giMod.startVoxelProbe(L, 0); });
    await p.waitForTimeout(3000);
    for (const id of HOPS) {
      let cdp = null;
      if (PROFILE) { cdp = await ctx.newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 1000 }); await cdp.send('Profiler.start'); }
      const [x, y, z, tx, ty, tz] = POSES[id].pose;
      const r = await p.evaluate(async ({ x, y, z, tx, ty, tz, idleFn, WALKER }) => {
        const L = window.__lab, w = L.world, R = L.renderer, pr = L.photoreal.instance;
        const prog0 = R.info.programs.length, names0 = new Set(R.info.programs.map((q) => q.id)); const pl0 = window.__progLog.length;
        window.__long.length = 0;
        const t0 = performance.now();
        L.walker.position.set(x, w.groundAt(x, z), z);
        if (!WALKER) { L.camera.position.set(x, y, z); L.controls.target.set(tx, ty, tz); L.controls.update(); }
        let tIdle = null; const frames = []; let last = performance.now();
        while (performance.now() - t0 < 60000) {
          await new Promise(requestAnimationFrame); const now = performance.now(); frames.push(now - last); last = now;
          if (tIdle === null && performance.now() - t0 > 1500 && eval(idleFn)) tIdle = Math.round(performance.now() - t0);
          if (tIdle !== null && performance.now() - t0 > tIdle + 3000) break;
        }
        const progs = R.info.programs; const fresh = progs.filter((q) => !names0.has(q.id));
        const byName = {}; for (const q of fresh) { const k = (q.type || '?') + (q.name ? ':' + q.name : ''); byName[k] = (byName[k] || 0) + 1; }
        const long = window.__long.filter((e) => e[0] >= t0).map((e) => e[1]).sort((a, b) => b - a);
        frames.sort((a, b) => b - a);
        // 프로그램별: 이 이동에서 link 된 것 (완료 안 된 것은 지금까지 걸린 시간을 하한으로)
        const now2 = performance.now(); const pl = window.__progLog.slice(pl0).map((q) => ({ ...q, compileMs: q.compileMs ?? Math.round(now2 - q.linkAt), unfinished: q.doneAt == null, blockMs: Math.round(q.blockMs), blockMax: Math.round(q.blockMax) }));
        pl.sort((a, b) => b.compileMs - a.compileMs);
        // 안전장치에 걸린 묶음: 강제로 보인 뒤 그 프로그램이 끝나기까지 더 걸린 시간
        const tl = (pr?.gate?.timeoutLog || []).filter((e) => e.t >= t0).map((e) => ({ at: Math.round(e.t - t0), n: e.programs.length, extraMs: e.programs.map((g) => (g.__rec ? (g.__rec.doneAt != null ? Math.round(g.__rec.doneAt - e.t) : 'unfinished') : '?')), types: e.programs.map((g) => g.__rec ? g.__rec.type + (g.__rec.pcss ? '+pcss' : '') : '?') }));
        return { progTop: pl.slice(0, 12), progCount: pl.length, progOver2s: pl.filter((q) => q.compileMs > 2000).length, progBlockSum: Math.round(pl.reduce((a, q) => a + q.blockMs, 0)), timeoutsHop: tl, idleMs: tIdle, programs: progs.length, newPrograms: progs.length - prog0, newByName: Object.entries(byName).sort((a, b) => b[1] - a[1]).slice(0, 15),
          longTasks: long.length, longOver500: long.filter((d) => d > 500).length, longTop: long.slice(0, 12), longSum: long.reduce((a, b) => a + b, 0),
          worstFrames: frames.slice(0, 8).map(Math.round), gate: pr?.gate ? { ...pr.gate.stats, pending: pr.gate.pending.size } : null, fast: pr?.fastTeleport ?? null };
      }, { x, y, z, tx, ty, tz, idleFn, WALKER });
      if (cdp) { const { profile } = await cdp.send('Profiler.stop'); r.profile = summarize(profile); await cdp.detach().catch(() => {}); }
      // 정착 뒤 화면 (gate 0/1 ΔE 용): 문이 비고, 신호 시각 고정, 노출 적응 6 s
      r.gateWait = await waitProgramGate(p);
      await p.evaluate(() => window.__setSignalTime?.(9)); await p.waitForTimeout(6000);
      await p.locator('canvas').first().screenshot({ path: path.join(out, `gate${v}-${id}.png`) });
      R.hops[id] = r; console.log(`gate=${v} ${id}`, JSON.stringify(r));
    }
    R.pageErrors = errs;
  } finally { await b.close(); if (!process.env.RENDER_LOCK_HELD) releaseRenderLock(); }
  rep.variants[v] = R;
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(rep, null, 1));
}
// gate 0 ↔ 1 정착 화면 ΔE (오케스트레이터: 다 보인 뒤 같아야 함)
if (variants.length > 1) {
  const py = `import json,numpy as np\nfrom PIL import Image\nfrom skimage.color import rgb2lab, deltaE_ciede2000\nr={}\nfor h in ${JSON.stringify(HOPS)}:\n  a=np.asarray(Image.open('${out}/gate${variants[0]}-'+h+'.png').convert('RGB'),dtype=np.float32)[::2,::2]/255; b=np.asarray(Image.open('${out}/gate${variants[1]}-'+h+'.png').convert('RGB'),dtype=np.float32)[::2,::2]/255\n  d=deltaE_ciede2000(rgb2lab(a),rgb2lab(b)); r[h]={'median':round(float(np.median(d)),3),'p95':round(float(np.percentile(d,95)),3),'over5':round(float((d>5).mean()),4)}\nprint(json.dumps(r))`;
  const d = spawnSync('python', ['-X', 'utf8', '-c', py], { encoding: 'utf8' });
  try { rep.deltaGate = JSON.parse(d.stdout.trim().split('\n').pop()); } catch { rep.deltaGate = { error: (d.stderr || '').slice(-300) }; }
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(rep, null, 1));
  console.log('deltaGate', JSON.stringify(rep.deltaGate));
}
console.log('END', out);
