// render-core P1-2: 월드 GLSL 컴파일 커버 검사 (r187 올림 회귀, 오케스트레이터 2026-12-14).
//  maplab 실사 길(webgl, checkShaderErrors=true)로 docs/rendering/baselines/glsl-cover.json 의 시점을 돌며
//   1) 불러온 덩이 전체를 renderer.compile(scene, camera) 로 강제 컴파일 + 한 번 그림 → three 셰이더 오류(console.error)·프로그램 진단·GL 오류
//   2) 장면 재질의 onBeforeCompile 을 가짜 표준 셰이더(Proxy)로 한 번 더 불러 호출 스택에서 소스 파일을 얻고, 결과 GLSL 에서 12개 GLSL 모듈의 함수 이름을 찾음
//  → 파일→시점 커버 표 (refs/rendering/smoke/glsl-cover-<tag>/result.json). 감사 B 24파일 + 12모듈 중 빠진 것을 적음.
//  node scripts/render/core-glsl-cover.mjs <tag> [--only id,id]   (잠금: 15분 묶음, render-lock run 안이면 물려받음)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { acquireRenderLock, releaseRenderLock } from './render-lock.mjs';
const PORT = process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : '5173';   // 별도 사본(5199) 시험용
import { openLab, guardBrowser, watchRequests } from './lab-load.mjs';
const args = process.argv.slice(2);
const tag = args[0] || 'now';
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const CFG = JSON.parse(fs.readFileSync('docs/rendering/baselines/glsl-cover.json', 'utf8'));
const POSES = JSON.parse(fs.readFileSync('docs/rendering/baselines/poses.json', 'utf8'));
const out = `refs/rendering/smoke/glsl-cover-${tag}`; fs.mkdirSync(out, { recursive: true });
// 감사 B 목록
const OBC = ['roads', 'landscapeMaterials', 'replicaBuild', 'cuts', 'treeModels', 'structures', 'seoulWorld', 'replicaStreet', 'replicaMarks', 'facade', 'seoulLandscape', 'seoulLandmarks', 'replicaSigns', 'replicaBuildings', 'estateGardenPlants', 'coverMaterial', 'citySkyline', 'buildingKit'].map((n) => `src/character/world/seoul/${n}.ts`)
  .concat(['inject', 'surface', 'decals', 'interior'].map((n) => `src/character/render/photoreal/${n}.ts`), ['src/character/render/realism.ts', 'src/character/vrmStage.ts']);
const MODS = ['interiors', 'residenceFacade', 'residenceGlass', 'streetField', 'resolvedEstatesBailey', 'resolvedEstatesChurch', 'resolvedEstatesDeck', 'resolvedEstatesFacade', 'resolvedEstatesImunFacade', 'resolvedEstatesOnbit', 'resolvedEstatesStreet', 'resolvedEstatesWitness'];
// 모듈의 GLSL 함수 이름 (템플릿 문자열 안의 'float|vec?|void|mat? 이름(' 정의)
const modFns = {};
for (const m of MODS) {
  const src = fs.readFileSync(`src/character/world/seoul/${m}.ts`, 'utf8');
  const glsl = [...src.matchAll(/`([^`]*)`/gs)].map((x) => x[1]).join('\n');
  modFns[m] = [...new Set([...glsl.matchAll(/\b(?:float|vec[234]|void|mat[234]|bool|int)\s+([A-Za-z_]\w{3,})\s*\(/g)].map((x) => x[1]))].filter((n) => !/^(main|getShadow)$/.test(n));
}
const views = CFG.views.filter((v) => !only || only.includes(v.id));
const BATCH_MS = +(process.env.CORE_BATCH_MIN || 15) * 60000;
const prevF = `${out}/result.json`;
const prev = only && fs.existsSync(prevF) ? JSON.parse(fs.readFileSync(prevF, 'utf8')) : null;   // --only: 앞 결과에 덧붙임
const rep = { tag, at: new Date().toISOString(), views: prev?.views ?? {}, errors: [], console: [], modFns: Object.fromEntries(Object.entries(modFns).map(([k, v]) => [k, v.length])) };
let browser = null, p = null, lockT0 = 0, pageQ = null;
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const latlon = (x, z) => `${(37.5025 - z / KZ).toFixed(7)},${(127.115 + x / KX).toFixed(7)}`;
const open = async (xz, extra = '') => {
  pageQ = extra;
  await acquireRenderLock('core-glsl-cover'); lockT0 = Date.now();
  browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  guardBrowser(browser);
  p = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  const pending = watchRequests(p);
  p.on('pageerror', (e) => rep.errors.push(String(e).slice(0, 600)));
  p.on('console', (m) => { if (m.type() === 'error') rep.console.push(m.text().slice(0, 2000)); });
  await openLab(browser, p, `http://localhost:${PORT}/maplab/?light=replica&photoreal=1&weather=${CFG.weather}&flare=0&at=${latlon(...xz)}${extra ? '&' + extra : ''}`, { tag: 'core-glsl-cover', pendingFn: pending, timeout: 240000 });
  await p.evaluate(async () => {
    const L = window.__lab; L.renderer.debug.checkShaderErrors = true;
    for (let i = 0; i < 240 && !L.photoreal.instance; i++) await new Promise((r) => setTimeout(r, 500));
    const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    window.__labHold = true; L.walker.visible = false; L.controls.maxPolarAngle = Math.PI; L.controls.enableDamping = false;
  });
};
const close = async () => { if (browser) await browser.close().catch(() => {}); browser = null; pageQ = null; if (!process.env.RENDER_LOCK_HELD) releaseRenderLock(); };
try {
  for (const v of views) {
    const pose = v.find ? POSES[v.find]?.pose : null;
    const xz = pose ? [pose[0], pose[2]] : v.xz;
    if (!xz) { rep.views[v.id] = { error: 'no pose' }; continue; }
    // 스위치 켠 층(struct=data 등)은 쿼리가 달라 페이지를 새로 엶
    if (browser && (Date.now() - lockT0 > BATCH_MS || (v.q || '') !== pageQ)) await close();
    if (!browser) await open(xz, v.q || '');
    const c0 = rep.console.length, e0 = rep.errors.length, t0 = Date.now();
    const r = await p.evaluate(async ({ xz, pose, modFns }) => {
      const L = window.__lab, w = L.world, T = L.THREE, R = L.renderer;
      const [x, z] = xz; const gy = w.groundAt(x, z);
      L.walker.position.set(x, gy, z);
      if (pose) { L.camera.position.set(pose[0], pose[1], pose[2]); L.controls.target.set(pose[3], pose[4], pose[5]); }
      else { L.camera.position.set(x, gy + 1.7, z); L.controls.target.set(x + 30, gy + 3, z + 10); }
      L.controls.update();
      await w.terrain?.ensure?.(x - 30, z - 30, x + 30, z + 30);
      const idle = () => { const sts = [...w.states.values()]; return w.info.chunks >= (2 * w.radius + 1) ** 2 && !sts.some((s) => s.loading) && !w.buildQueue.length && !(w.detailQueue?.length) && (!w.hd || !w.hd.busy) && !w.buildingPending && !w.landscape?.busy && !w.blocks?.busy && !w.infrastructure?.busy; };
      // 순간 이동 뒤 덩이 갱신이 한 프레임 늦게 시작함 → 먼저 몇 프레임 돌리고, 두 번 가라앉힘 (core-baseline 과 같음)
      for (let i = 0; i < 20; i++) await new Promise(requestAnimationFrame);
      const settle = async (ms) => { const t0 = performance.now(); while (!idle() && performance.now() - t0 < ms) await new Promise((r) => setTimeout(r, 300)); };
      await settle(240000); await new Promise((r) => setTimeout(r, 800)); await settle(60000);
      for (let i = 0; i < 30; i++) await new Promise(requestAnimationFrame);
      const keys = [...w.states.keys()].slice(0, 3);
      // 1) 강제 컴파일 + 그림
      const p0 = R.info.programs.length;
      R.compile(L.scene, L.camera); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
      const gl = R.getContext(); const glErr = gl.getError();
      const bad = R.info.programs.filter((q) => q.diagnostics && !q.diagnostics.runnable).map((q) => ({ name: q.name, fs: q.diagnostics.fragmentShader?.log?.slice(0, 600), vs: q.diagnostics.vertexShader?.log?.slice(0, 300) }));
      // 2) onBeforeCompile 출처 (가짜 표준 셰이더로 한 번 더) — 이 페이지는 검사 전용이라 부작용(클로저가 가짜 셰이더를 잡음)은 상관없음
      const proto = T.Material.prototype.onBeforeCompile;
      const mats = new Set(); L.scene.traverse((o) => { for (const m of [].concat(o.material || [])) if (m && m.onBeforeCompile !== proto) mats.add(m); });
      const files = {}; const mods = {}; const kinds = {}; let probed = 0, threw = 0;
      const lib = T.ShaderLib;
      for (const m of mats) {
        const base = m.isMeshPhysicalMaterial ? lib.physical : m.isMeshStandardMaterial ? lib.standard : m.isMeshLambertMaterial ? lib.lambert : m.isMeshBasicMaterial ? lib.basic : m.isMeshPhongMaterial ? lib.phong : m.isPointsMaterial ? lib.points : m.isLineBasicMaterial ? lib.basic : lib.standard;
        const sh = { vertexShader: base.vertexShader, fragmentShader: base.fragmentShader, uniforms: T.UniformsUtils.clone(base.uniforms), defines: { ...(m.defines || {}) }, shaderName: m.type };
        const seen = new Set();
        const grab = () => { const st = new Error().stack || ''; for (const mm of st.matchAll(/\/(src\/[\w/.-]+\.ts)/g)) { if (!/core-glsl/.test(mm[1])) { seen.add(mm[1]); } } };
        const px = new Proxy(sh, { get(t, k) { if (k === 'vertexShader' || k === 'fragmentShader' || k === 'uniforms' || k === 'defines') grab(); return t[k]; }, set(t, k, val) { grab(); t[k] = val; return true; } });
        try { m.onBeforeCompile(px, R); probed++; } catch { threw++; }
        for (const f of seen) { files[f] = (files[f] || 0) + 1; const k = `${f}|${m.type}`; kinds[k] = (kinds[k] || 0) + 1; }
        const txt = sh.vertexShader + '\n' + sh.fragmentShader;
        for (const [mod, fns] of Object.entries(modFns)) if (fns.some((fn) => txt.includes(fn + '('))) mods[mod] = (mods[mod] || 0) + 1;
        // 단지 GLSL 은 함수가 아니라 본문 조각 → 외관 프로그램 갈래 정의로 (facade.ts: ESTATE_OBSERVED + ESTATE_<갈래>, resolvedEstatesFacade.ts 의 #if 사슬)
        if (/#define ESTATE_OBSERVED/.test(txt)) {
          const k = (txt.match(/#define ESTATE_(IMUN|DECK|WITNESS)\b/) || [])[1];
          const add = k === 'IMUN' ? ['resolvedEstatesImunFacade', 'resolvedEstatesChurch'] : k === 'DECK' ? ['resolvedEstatesDeck'] : k === 'WITNESS' ? ['resolvedEstatesWitness', 'resolvedEstatesOnbit', 'resolvedEstatesStreet', 'resolvedEstatesBailey'] : ['resolvedEstatesFacade'];
          for (const mod of add) mods[mod] = (mods[mod] || 0) + 1;
          if (k) mods.resolvedEstatesFacade = (mods.resolvedEstatesFacade || 0) + 1;
        }
      }
      return { keys, chunks: w.info.chunks, newPrograms: R.info.programs.length - p0, programs: R.info.programs.length, bad, glErr, obcMaterials: mats.size, probed, threw, files, mods, kinds };
    }, { xz, pose, modFns });
    r.secs = Math.round((Date.now() - t0) / 1000);
    r.shaderConsole = rep.console.slice(c0).filter((c) => /shader|program|THREE\.WebGL/i.test(c)).map((c) => c.slice(0, 600));
    r.pageErrors = rep.errors.slice(e0);
    rep.views[v.id] = r;
    console.log(`${v.id}: chunks ${r.chunks} programs ${r.programs} (+${r.newPrograms}) obc ${r.obcMaterials} bad ${r.bad.length} shaderErr ${r.shaderConsole.length} files ${Object.keys(r.files).length} mods ${Object.keys(r.mods).join(',')} · ${r.secs}s`);
    await p.screenshot({ path: `${out}/${v.id}.png` }).catch(() => {});
    fs.writeFileSync(`${out}/result.json`, JSON.stringify(rep, null, 1));
  }
} finally { await close(); }
// 커버 표
const cover = {};
for (const f of OBC) cover[f] = Object.entries(rep.views).filter(([, r]) => r.files?.[f]).map(([id]) => id);
for (const m of MODS) cover[`module:${m}`] = Object.entries(rep.views).filter(([, r]) => r.mods?.[m]).map(([id]) => id);
const other = new Set(); for (const r of Object.values(rep.views)) for (const f of Object.keys(r.files || {})) if (!OBC.includes(f)) other.add(f);
rep.cover = cover; rep.otherFiles = [...other];
rep.missing = Object.entries(cover).filter(([, v]) => !v.length).map(([k]) => k).filter((k) => !CFG.notUsed?.[k]);
rep.notUsed = CFG.notUsed ?? {};   // 기본 경로에서 그려지지 않는 것 (이유 적음)
rep.shaderErrors = Object.values(rep.views).reduce((n, r) => n + (r.bad?.length || 0) + (r.shaderConsole?.length || 0), 0);
rep.glErrViews = Object.entries(rep.views).filter(([, r]) => r.glErr).map(([id, r]) => `${id}:${r.glErr}`);   // r180 에도 있는 GL 오류 표시 (관문은 r180 과 비교)
// 재질 종류 덮개 (오케스트레이터): 그려진 (파일|three 재질 종류) ↔ 코드에서 onBeforeCompile 파일이 만드는 재질 종류 (정적: 그 파일의 new THREE.<X>Material(…))
{
  const seenK = new Set(); for (const r of Object.values(rep.views)) for (const k of Object.keys(r.kinds || {})) seenK.add(k);
  const MAT = /new\s+(?:THREE\.)?(Mesh\w*Material|PointsMaterial|LineBasicMaterial|LineDashedMaterial|SpriteMaterial)\s*\(/g;
  const defined = [];
  for (const f of [...OBC, ...rep.otherFiles]) { if (!fs.existsSync(f)) continue; const types = new Set([...fs.readFileSync(f, 'utf8').matchAll(MAT)].map((m) => m[1])); for (const t of types) defined.push(`${f}|${t}`); }
  rep.kinds = { drawn: [...seenK].sort(), defined: defined.sort(), definedNotDrawn: defined.filter((k) => !seenK.has(k) && !CFG.notUsed?.[k.split('|')[0]]).sort() };
}
rep.ok = rep.shaderErrors === 0 && !rep.errors.length;
fs.writeFileSync(`${out}/result.json`, JSON.stringify(rep, null, 1));
console.log(JSON.stringify({ ok: rep.ok, shaderErrors: rep.shaderErrors, pageErrors: rep.errors.length, missing: rep.missing, other: rep.otherFiles }));
process.exit(rep.ok ? 0 : 1);
