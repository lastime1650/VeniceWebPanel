// materials session copy of scripts/render/core-baseline.mjs: own views/poses (refs/materials/), --q "mat=ph" extra query, out refs/materials/shots/<tag>/
// 렌더링 기준선 촬영 (render-core P1-1, 2026-12-14): refs/materials/views.json 의 고정 시점을 날씨마다 찍고
//  프레임 ms 분포 · 그리기 호출(본·그림자) · 메모리를 함께 적음. 같은 도구로 r187·WebGPU 경로를 다시 찍어 ΔE 비교(core-delta.py).
//  node scripts/render/core-baseline.mjs <tag> [--renderer webgl|webgpu] [--weather overcast,clear] [--only id,id] [--port 5173]
//  결과: refs/rendering/baselines/<tag>/<weather>/<id>.png (화면 그대로, 무손실) + docs/rendering/baselines/<tag>.json (수치)
//  자리: 처음 찍을 때 'g<h>'·find·rv 를 풀어 refs/materials/poses.json 에 얼림 → 이후 모든 촬영이 같은 카메라.
//  렌더 잠금(main lane) + flare=0 (openLab). 화질 칸은 views.json 의 level 로 고정 (조정기 끔).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { acquireRenderLock, releaseRenderLock } from '../render/render-lock.mjs';
import crypto from 'node:crypto';
import { openLab, guardBrowser, watchRequests } from '../render/lab-load.mjs';
import { applyPosefix, rigOf, CAM_SURF_JS } from '../seoul/rv-pose.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const tag = args[0];
if (!tag || tag.startsWith('--')) { console.error('usage: core-baseline.mjs <tag> [--renderer webgl|webgpu] [--weather a,b] [--only id,id]'); process.exit(2); }
const rendererKind = opt('renderer', 'webgl');
const port = +opt('port', 5173);
const VIEWS = JSON.parse(fs.readFileSync('refs/materials/views.json', 'utf8'));
const POSES_F = 'refs/materials/poses.json';
const frozen = fs.existsSync(POSES_F) ? JSON.parse(fs.readFileSync(POSES_F, 'utf8')) : {};
const only = opt('only', '') ? opt('only').split(',') : null;
const weatherArg = opt('weather', '') ? opt('weather').split(',') : Object.keys(VIEWS.weathers);
const [VW, VH] = VIEWS.viewport;
const imgRoot = path.join('refs', 'materials', 'shots', tag);
const outJson = path.join('refs', 'materials', 'shots', `${tag}.json`);
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const latlon = (x, z) => `${(37.5025 - z / KZ).toFixed(7)},${(127.115 + x / KX).toFixed(7)}`;

// 거리뷰 지점: posefix 적용한 위경도·방위 (node 쪽)
for (const v of VIEWS.views) if (v.rv) {
  const m = JSON.parse(fs.readFileSync(path.join('refs', 'roadview', v.rv.area, v.rv.id, 'meta.json'), 'utf8'));
  const P = applyPosefix(v.rv.area, v.rv.id, m);
  const shot = m.shots.find((s) => Math.abs(((s.pan - v.rv.pan + 540) % 360) - 180) < 3) ?? m.shots[0];
  v._rv = { lat: m.lat, lon: m.lon, bearing: shot.pan + (P?.dh || 0), tilt: shot.tilt || 0, rigH: rigOf(P), x: (m.lon - 127.115) * KX, z: (37.5025 - m.lat) * KZ };
}
const anchor = (v) => frozen[v.id]?.pose ?? (v.pose ? [v.pose[0], 0, v.pose[2]] : v._rv ? [v._rv.x, 0, v._rv.z] : [v.find.near[0][0], 0, v.find.near[0][1]]);

const result = fs.existsSync(outJson) && only ? JSON.parse(fs.readFileSync(outJson, 'utf8')) : { tag, renderer: rendererKind, at: null, viewport: VIEWS.viewport, level: VIEWS.level, runs: {} };
result.at = new Date().toISOString();
// 땅 판 (오케스트레이터 2026-12-14): A/B 두 쪽은 같은 땅 판에서. 판이 촬영 중 바뀌면 묶음마다 기록
const groundVer = () => { try { const b = fs.readFileSync('public/seoul-ground/index.json'); const j = JSON.parse(b.toString('utf8')); return { version: j.version, builtAt: j.builtAt, md5: crypto.createHash('md5').update(b).digest('hex') }; } catch (e) { return { error: String(e).slice(0, 120) }; } };
result.ground = groundVer();
const save = () => { fs.mkdirSync(path.dirname(outJson), { recursive: true }); fs.writeFileSync(outJson, JSON.stringify(result, null, 1)); };
const saveFrozen = () => fs.writeFileSync(POSES_F, JSON.stringify(frozen, null, 1));

function gpuProcessMB(browser) {
  try {
    const bp = browser.process?.()?.pid; if (!bp) return null;
    const out = execFileSync('powershell', ['-NoProfile', '-Command',
      // GPU 프로세스: 부모 pid 가 브라우저이거나, 같은 --user-data-dir 를 쓰는 type=gpu-process (playwright 가 감싸 띄우면 부모가 다름)
      `$all = Get-CimInstance Win32_Process -Filter "Name='msedge.exe'"; $b = $all | Where-Object { $_.ProcessId -eq ${bp} }; ` +
      `$dir = if ($b -and $b.CommandLine -match '--user-data-dir=("?)([^"\s]+)') { $Matches[2] } else { '' }; ` +
      `$all | Where-Object { $_.CommandLine -match 'type=gpu-process' -and ($_.ParentProcessId -eq ${bp} -or ($dir -and $_.CommandLine.Contains($dir))) } | ForEach-Object { [math]::Round($_.WorkingSetSize/1MB) }`], { encoding: 'utf8', timeout: 20000 });
    return +out.trim().split(/\s+/)[0] || null;
  } catch { return null; }
}

// 잠금 묶음 (오케스트레이터 2026-12-14): 잠금을 CORE_BATCH_MIN(기본 15)분 안팎만 쥐고, 넘으면 시점 사이에서 브라우저를 닫고 잠금을 놓았다가 줄 서서 다시 잡음
//  (지형·GI 세션이 사이사이 촬영). 한 묶음 안에서는 한 페이지로 여러 시점.
const BATCH_MS = +(process.env.CORE_BATCH_MIN || 15) * 60000;
let browser = null, lockT0 = 0;
const ensure = async () => {
  if (browser) return;
  await acquireRenderLock(`core-baseline-${tag}`); lockT0 = Date.now();
  browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  guardBrowser(browser);
};
const yieldLock = async () => {
  if (!browser) return;
  await browser.close().catch(() => {}); browser = null;
  if (!process.env.RENDER_LOCK_HELD) { releaseRenderLock(); console.log(`lock released after ${Math.round((Date.now() - lockT0) / 60000)} min (batch)`); }
};
const overBudget = () => Date.now() - lockT0 > BATCH_MS;
try {
  for (const weather of weatherArg) {
    const scope = VIEWS.weathers[weather];
    const list = VIEWS.views.filter((v) => (scope === 'all' || v.group === scope) && (!only || only.includes(v.id)));
    if (!list.length) continue;
    const run = (result.runs[weather] ??= { views: {}, errors: [], consoleErrors: [], missing: [] });
    let rest = list;
    while (rest.length) {
    if (browser && overBudget()) await yieldLock();
    await ensure();
    const gv = groundVer(); if (gv.md5 !== result.ground.md5) { (run.groundChanged ??= []).push({ at: new Date().toISOString(), ...gv }); console.log('GROUND VERSION CHANGED', JSON.stringify(gv)); }
    const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => { Object.keys(localStorage).filter((k) => k.startsWith('rt.pr.level')).forEach((k) => localStorage.removeItem(k)); });
    const p = await ctx.newPage();
    if (args.includes('--phone')) {   // phone tier: budget.ts with BUDGET.on = true (KTX2 top-mip trim, the phone path of vrmStage)
      await p.route(/\/src\/character\/render\/budget\.ts(\?|$)/, async (r) => { const resp = await r.fetch(); let body = await resp.text(); const n0 = body.length;
        body = body.replace(/on:\s*false/, 'on: true'); if (body.length === n0 && !/on: true/.test(body)) console.log('WARN budget patch not applied');
        await r.fulfill({ response: resp, body, headers: { ...resp.headers(), 'content-length': String(Buffer.byteLength(body)) } }); });
    }
    if (args.includes('--old')) {   // switch-off identity: serve the pre-edit modules (scripts/materials/ab-old.mjs make)
      const { OLD, copyOf } = await import('./ab-old.mjs');
      for (const [live] of OLD) await p.route(new RegExp('/' + live.replace(/[.]/g, '\\.') + '(\\?|$)'), (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: `export * from '/${copyOf(live)}';\n` }));
    }
    const pending = watchRequests(p);
    // texture traffic (orchestrator 2026-12-14): every /textures/ response, bytes from the body; new 21 sets flagged
    const NEWSETS = /\/textures\/pbr\/(clean_asphalt_2k|square_concrete_pavers_2k|interlocking_concrete_pavers|worn_asphalt|grooved_concrete_driveway|concrete_floor_02|rubber_tiles|playground_sand|park_dirt|rubberized_track|sand_01|brown_mud_dry|sparse_grass|forest_leaves_02|brown_mud_leaves_01|farm_soil|gravel|river_small_rocks|bark_platanus|sakura_bark|metasequoia_bark)\//;
    result.net = result.net ?? { tex: {}, newSets: [] };
    p.on('response', (r) => { if (r.status() >= 400) { (result.net.bad ??= []).push(`${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); console.log('HTTP', r.status(), r.url()); } });
    p.on('response', async (r) => { const u = r.url().replace(/^https?:\/\/[^/]+/, '').split('?')[0]; if (!u.startsWith('/textures/')) return;
      let n = 0; try { n = (await r.body()).length; } catch { n = +(r.headers()['content-length'] || 0); }
      result.net.tex[u] = n; if (NEWSETS.test(u) && !result.net.newSets.includes(u)) result.net.newSets.push(u); });
    p.on('pageerror', (e) => { run.errors.push(String(e).slice(0, 600)); console.error('pageerror', String(e).slice(0, 200)); });
    p.on('console', (m) => { if (m.type() === 'error') { run.consoleErrors.push(m.text().slice(0, 600)); console.error('console', m.text().slice(0, 200)); } });
    p.on('response', (r) => { if (r.status() >= 400) run.missing.push([r.url().replace(/^https?:\/\/[^/]+/, ''), r.status()]); });
    const a0 = anchor(rest[0]);
    const q = `light=replica&photoreal=1&weather=${weather}&flare=0${opt('q', '') ? '&' + opt('q') : ''}&at=${latlon(a0[0], a0[2])}` + (rendererKind !== 'webgl' ? `&renderer=${rendererKind}` : '');
    await openLab(browser, p, `http://localhost:${port}/maplab/?${q}`, { tag: `core-baseline-${weather}`, pendingFn: pending, timeout: 240000 });
    await p.evaluate(CAM_SURF_JS);
    // 화질 칸 고정 + 계측 고리 (렌더러 종류에 상관없이: info.render.calls|drawCalls, 그림자 패스는 shadowMap.render 앞뒤 차이)
    const env = await p.evaluate(async (level) => {
      const L = window.__lab;
      for (let i = 0; i < 240 && L.photoreal.enabled && !L.photoreal.instance?.gov && !window.__renderCore; i++) await new Promise((r) => setTimeout(r, 500));
      const g = L.photoreal.instance?.gov;
      if (g) { g.state = 'run'; g.cost = () => {}; g.set(level); }
      window.__renderCore?.setLevel?.(level);
      const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
      window.__labHold = true; L.walker.visible = false; L.world.onRelocate = undefined;
      L.controls.minPolarAngle = 0; L.controls.maxPolarAngle = Math.PI; L.controls.enableDamping = false;
      document.querySelectorAll('body > *:not(canvas)').forEach((o) => (o.style.display = 'none'));
      const r = L.renderer, info = r.info; info.autoReset = false;
      const calls = () => info.render.calls ?? info.render.drawCalls ?? 0;
      const st = (window.__coreStat = { frames: [], shadow: 0, last: null, t: 0 });
      const sm = r.shadowMap;
      if (sm?.render && !sm.__coreWrapped) { const o = sm.render.bind(sm); sm.render = (...a) => { const c0 = calls(); const res = o(...a); st.shadow += calls() - c0; return res; }; sm.__coreWrapped = true; }
      const upd = L.world.update.bind(L.world);
      L.world.update = (...a) => {
        const now = performance.now();
        if (calls()) st.last = { calls: calls(), shadow: st.shadow, tris: info.render.triangles ?? 0, dt: st.t ? now - st.t : 0 };
        st.t = now; st.shadow = 0; info.reset?.(); if (!info.reset) { info.render.calls = 0; info.render.triangles = 0; }
        return upd(...a);
      };
      let gpu = '';
      try { const gl = r.getContext?.(); const e = gl?.getExtension?.('WEBGL_debug_renderer_info'); gpu = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; } catch {}
      if (!gpu && r.backend) gpu = (r.backend.isWebGPUBackend ? 'WebGPU ' : 'WebGL2 ') + (r.backend.adapter?.info?.description || r.backend.adapter?.info?.vendor || '');
      return { gpu, three: L.THREE.REVISION, renderer: r.isWebGPURenderer ? 'WebGPURenderer' : 'WebGLRenderer', backend: r.backend ? (r.backend.isWebGPUBackend ? 'webgpu' : 'webgl2') : 'webgl', timer: !!(r.getContext?.()?.getExtension?.('EXT_disjoint_timer_query_webgl2')), level: g?.level ?? window.__renderCore?.level ?? null };
    }, VIEWS.level);
    run.env = env; console.log(weather, JSON.stringify(env));
    // --ab: 이식 A/B 조건 (P1-4) — 두 경로 모두 같은 빛만: 양재 볼륨·GTAO·시네마 누적·빛번짐 끄고 자동 노출 배율 1 고정.
    //  남는 차이 = 재질 이식 + 안티에일리어싱(MSAA vs TRAA) + 그림자 필터. 기준선(이 플래그 없음)과 섞지 않음
    if (args.includes('--ab')) {
      run.ab = await p.evaluate(async () => {
        const L = window.__lab, pr = L.photoreal.instance, rc = window.__renderCore;
        if (pr) { Object.assign(pr.parts, { volume: false, ao: false, cinema: false }); pr.glare = 0; pr.flare = 0; pr.ae.on = false; pr.key = ''; }
        if (rc) { rc.fixedExposure = 1; rc.flare = 0; }
        return { webgl: !!pr, webgpu: !!rc };
      });
    }

    let k = 0;
    for (const v of rest) {
      if (k > 0 && overBudget()) break;
      k++;
      const t0 = Date.now();
      const a = anchor(v);
      // 1) 자리로 옮기고 둘레 덩이가 다 지어질 때까지
      const settle = async (ms = 240000) => p.waitForFunction(() => {
        const w = window.__lab.world; const sts = [...w.states.values()];
        return w.info.chunks >= (2 * w.radius + 1) ** 2 && !sts.some((s) => s.loading) && !w.buildQueue.length && !(w.detailQueue?.length) && (!w.hd || !w.hd.busy)
          && !(w.guidePending?.length) && ![...(w.replicas?.values?.() ?? [])].includes('loading') && !w.buildingPending && !w.icons?.busy && !w.landscape?.busy && !w.skyline?.busy && !w.blocks?.busy && !w.infrastructure?.busy;
      }, null, { timeout: ms, polling: 250 });
      await p.evaluate(async ([x, z]) => {
        const L = window.__lab, w = L.world; L.walker.position.set(x, w.groundAt(x, z), z);
        L.camera.position.set(x, w.groundAt(x, z) + 15, z); L.controls.target.set(x + 25, w.groundAt(x, z) + 18, z + 10); L.controls.update();
        await w.terrain?.ensure?.(x - 30, z - 30, x + 30, z + 30);
      }, [a[0], a[2]]);
      try { await settle(); } catch (e) { console.log(v.id, 'settle timeout, continuing', String(e).slice(0, 80)); }
      await p.waitForTimeout(800); try { await settle(60000); } catch {}
      // 2) 카메라 자리 (얼린 것이 있으면 그대로)
      let pose = frozen[v.id]?.pose;
      if (!pose) {
        pose = await p.evaluate(async ({ v }) => {
          const L = window.__lab, w = L.world, T = L.THREE;
          const gy = (x, z) => w.groundAt(x, z);
          const res = (h, x, z) => typeof h === 'string' ? gy(x, z) + Number(h.slice(1)) : h;
          if (v.pose) { const [x, y, z, tx, ty, tz] = v.pose; return [x, res(y, x, z), z, tx, res(ty, tx, tz), tz]; }
          if (v._rv) {
            const c = { x: v._rv.x, z: v._rv.z }; const y = window.__rvCamY(c, gy(c.x, c.z), 0, v._rv.rigH);
            const bb = v._rv.bearing * Math.PI / 180, tt = v._rv.tilt * Math.PI / 180;
            return [c.x, y, c.z, c.x + Math.sin(bb) * Math.cos(tt) * 50, y + Math.sin(tt) * 50, c.z - Math.cos(bb) * Math.cos(tt) * 50];
          }
          // find overhead: 지면 위 min–max m 에 덮개(메시)가 있고 건물 안이 아닌 자리, near 에 가장 가까운 곳
          const rc = new T.Raycaster(); const up = new T.Vector3(0, 1, 0); const box = new T.Box3();
          for (const [nx, nz, R] of v.find.near) {
            // 후보 메시: 세계 상자가 찾는 범위와 겹치고 지면 위 min 보다 높이 있는 것만 (모든 메시에 광선을 쏘면 몇 분 걸림)
            const g0 = gy(nx, nz), meshes = [];
            L.scene.traverse((o) => {
              if (!o.isMesh || !o.visible || o.isSprite || !o.geometry) return;
              if (o.isInstancedMesh) { if (!o.boundingBox) o.computeBoundingBox?.(); box.copy(o.boundingBox ?? new T.Box3()).applyMatrix4(o.matrixWorld); }
              else { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); }
              if (box.isEmpty() || box.max.x < nx - R || box.min.x > nx + R || box.max.z < nz - R || box.min.z > nz + R || box.max.y < g0 - 30 + v.find.min) return;
              meshes.push(o);
            });
            const cover = (x, z) => { const g = gy(x, z); rc.set(new T.Vector3(x, g + 1.2, z), up); rc.far = v.find.max; const h = rc.intersectObjects(meshes, false).find((q) => q.distance + 1.2 >= v.find.min); return h ? h.distance + 1.2 : 0; };
            const pts = [];
            for (let dx = -R; dx <= R; dx += 8) for (let dz = -R; dz <= R; dz += 8) if (Math.hypot(dx, dz) <= R) pts.push([Math.hypot(dx, dz), nx + dx, nz + dz]);
            pts.sort((p, q) => p[0] - q[0]);
            const cands = []; const t0 = performance.now();
            for (const [, x, z] of pts) {
              if (cands.length >= 12 || performance.now() - t0 > 60000) break;
              if (w.buildingAt?.(x, z)) continue;
              if (v.find.land && /water|river/.test(String(w.zoneAt?.(x, z)?.kind ?? ''))) continue;   // 고가 밑 = 땅 위 (강 위 다리 밑 아님)
              const c = cover(x, z); if (c) cands.push([0, x, z, c]);
            }
            for (const [, x, z, c] of cands) {
              let best = null;
              for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; let n = 0; for (const d of [5, 10, 15, 20]) { const X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d; if (w.buildingAt?.(X, Z)) { n = -1; break; } if (cover(X, Z)) n++; } if (n > 0 && (!best || n > best[0])) best = [n, a]; }
              if (!best) continue;
              const y = gy(x, z) + 1.62;
              return [x, y, z, x + Math.cos(best[1]) * 30, y + Math.min(2, c * 0.25), z + Math.sin(best[1]) * 30, { cover: c, near: [nx, nz] }];
            }
          }
          return null;
        }, { v });
        if (!pose) { console.log(v.id, 'FIND FAILED'); run.views[v.id] = { error: 'find failed' }; save(); continue; }
        const meta = pose.length > 6 ? pose.pop() : null;
        frozen[v.id] = { pose, fov: v.fov ?? 55, meta, at: new Date().toISOString() }; saveFrozen();
        if (Math.hypot(pose[0] - a[0], pose[2] - a[2]) > 60) { await p.evaluate(([x, z]) => { const L = window.__lab; L.walker.position.set(x, L.world.groundAt(x, z), z); }, [pose[0], pose[2]]); try { await settle(); } catch {} }
      }
      const fov = frozen[v.id]?.fov ?? v.fov ?? 55;
      await p.evaluate(({ pose, fov }) => {
        const L = window.__lab; const [x, y, z, tx, ty, tz] = pose;
        L.walker.position.set(x, L.world.groundAt(x, z), z);
        L.camera.fov = fov; L.camera.updateProjectionMatrix();
        L.camera.position.set(x, y, z); L.controls.target.set(tx, ty, tz); L.controls.update(); window.__setSignalTime?.(9);
      }, { pose, fov });
      await p.waitForTimeout(600); try { await settle(90000); } catch {}
      // 자동 노출·누적이 자리 잡을 때까지
      await p.waitForTimeout(+(process.env.CORE_WAIT || 6000));
      // 3) 잼: 30 fps 잠금 그대로 60 그림 (사용자 화면) + 잠금 풀고 90 rAF (처리량). 렌더러 무관 — 매 프레임 world.update 고리
      const stat = await p.evaluate(async () => {
        const L = window.__lab, r = L.renderer, st = window.__coreStat, g = L.photoreal.instance?.gov;
        const q = (a, f) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * f))].toFixed(2) : null; };
        const sample = async (n, uncapped) => {
          const of = g?.frame; if (g && uncapped) g.frame = function (now) { of.call(this, now); return true; };
          const rc = window.__renderCore; if (rc && uncapped) rc.uncapped = true;
          const ds = [], calls = [], shadow = [], tris = [], cpu = [], gpuMs = []; let lastDraw = g ? g.draws : 0, lastT = 0, k = 0;
          const t0 = performance.now();
          while (ds.length < n && performance.now() - t0 < 30000) {
            const now = await new Promise(requestAnimationFrame);
            const drew = g ? g.draws !== lastDraw : true; if (g) lastDraw = g.draws;
            if (!drew) continue;
            if (lastT && k++ > 2) { ds.push(now - lastT); if (st.last) { calls.push(st.last.calls); shadow.push(st.last.shadow); tris.push(st.last.tris); } if (g) { cpu.push(g.cpuMs); if (g.gpuMs >= 0) gpuMs.push(g.gpuMs); } if (rc?.lastGpuMs >= 0) gpuMs.push(rc.lastGpuMs); if (rc?.lastCpuMs >= 0) cpu.push(rc.lastCpuMs); }
            lastT = now;
          }
          if (g && uncapped) g.frame = of; if (rc) rc.uncapped = false;
          const mean = ds.reduce((a, b) => a + b, 0) / Math.max(1, ds.length);
          return { n: ds.length, fps: +(1000 / mean).toFixed(2), ms: { mean: +mean.toFixed(2), p50: q(ds, 0.5), p95: q(ds, 0.95), p99: q(ds, 0.99), max: q(ds, 1) }, cpuMs: cpu.length ? { p50: q(cpu, 0.5), p95: q(cpu, 0.95) } : null, gpuMs: gpuMs.length ? { p50: q(gpuMs, 0.5), p95: q(gpuMs, 0.95) } : null, calls: q(calls, 0.5), shadowCalls: q(shadow, 0.5), triangles: q(tris, 0.5) };
        };
        const locked = await sample(60, false);
        const uncapped = await sample(90, true);
        await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
        const mem = { ...(r.info.memory || {}), programs: r.info.programs?.length ?? null, jsHeapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null };
        const lost = r.getContext?.()?.isContextLost?.() ?? false;
        // surface probe (materials session): what mesh/material is hit at 15 screen points of the lower half
        { const TH = L.THREE, rc = new TH.Raycaster(), hits = [];
          for (const [sx, sy] of [[-.6,-.2],[0,-.2],[.6,-.2],[-.6,-.45],[0,-.45],[.6,-.45],[-.6,-.7],[0,-.7],[.6,-.7],[-.3,-.1],[.3,-.1],[-.3,-.3],[.3,-.3],[-.3,-.85],[.3,-.85]]) {
            rc.setFromCamera(new TH.Vector2(sx, sy), L.camera); const hs = rc.intersectObjects(L.scene.children, true).filter((x) => x.object.visible && x.object.isMesh).slice(0, 5);
            hits.push(hs.map((h) => { const m = [].concat(h.object.material)[0]; return `${h.object.name || h.object.type}:${(m?.customProgramCacheKey?.() ?? '').split('|').pop()}:${m?.userData?.pbr ?? ''}:${Math.round(h.distance)}m`; }).join(' > ')); }
          mem.probe = hits; }
        // GPU texture MB (materials session): unique textures on scene materials; compressed = transcoded mip bytes, images = w*h*4*4/3
        { const seen = new Set(), keys = ['map', 'normalMap', 'roughnessMap', 'aoMap', 'metalnessMap', 'alphaMap', 'emissiveMap', 'bumpMap'];
          let all = 0, pbr = 0, neu = 0; const NEW = /clean_asphalt_2k|square_concrete_pavers_2k|interlocking_concrete_pavers|worn_asphalt|grooved_concrete_driveway|concrete_floor_02|rubber_tiles|playground_sand|park_dirt|rubberized_track|sand_01|brown_mud_dry|sparse_grass|forest_leaves_02|brown_mud_leaves_01|farm_soil|\/gravel\/|river_small_rocks|bark_platanus|sakura_bark|metasequoia_bark/;
          L.scene.traverse((o) => { for (const m of [].concat(o.material || [])) for (const k of keys) { const t = m?.[k]; if (!t || seen.has(t)) continue; seen.add(t);
            let b = 0; if (t.isCompressedTexture && t.mipmaps?.length) for (const mm of t.mipmaps) b += mm.data?.byteLength ?? 0; else { const im = t.image; if (im?.width) b = im.width * im.height * 4 * (t.generateMipmaps === false ? 1 : 4 / 3); }
            all += b; const src = t.userData?.src || ''; if (src.includes('/textures/pbr/')) pbr += b; if (NEW.test(src)) neu += b; } });
          mem.texMB = { all: +(all / 1048576).toFixed(1), pbr: +(pbr / 1048576).toFixed(1), newSets: +(neu / 1048576).toFixed(1) }; }
        return { locked, uncapped, mem, level: g?.level ?? window.__renderCore?.level ?? null, ae: g ? +(L.photoreal.instance.ae?.value ?? 0).toFixed(4) : null, contextLost: lost, camera: L.camera.position.toArray().map((n) => +n.toFixed(3)), chunks: L.world.info.chunks };
      });
      const dir = path.join(imgRoot, weather); fs.mkdirSync(dir, { recursive: true });
      try { await p.locator('canvas').first().screenshot({ path: path.join(dir, `${v.id}.png`), timeout: 15000 }); }
      catch { await p.screenshot({ path: path.join(dir, `${v.id}.png`), timeout: 30000 }); console.log(v.id, 'page screenshot (canvas not stable)'); }
      stat.secs = Math.round((Date.now() - t0) / 1000);
      run.views[v.id] = stat; save();
      console.log(`${weather} ${v.id}: locked ${stat.locked.fps}fps p95 ${stat.locked.ms.p95} · uncapped ${stat.uncapped.fps}fps p50 ${stat.uncapped.ms.p50} p95 ${stat.uncapped.ms.p95} · calls ${stat.uncapped.calls} shadow ${stat.uncapped.shadowCalls} · geo ${stat.mem.geometries} tex ${stat.mem.textures} prog ${stat.mem.programs} heap ${stat.mem.jsHeapMB}MB · ${stat.secs}s`);
    }
    rest = rest.slice(k);
    run.gpuProcessMB = Math.max(run.gpuProcessMB ?? 0, gpuProcessMB(browser) ?? 0) || null;
    save();
    await ctx.close();
    if (rest.length) await yieldLock();
    }
  }
} finally { save(); if (browser) await browser.close().catch(() => {}); }
const bad = Object.values(result.runs).reduce((n, r) => n + r.errors.length + r.consoleErrors.length, 0);
console.log('END', outJson, 'errors', bad);
