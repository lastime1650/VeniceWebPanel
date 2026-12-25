// render-core P1-2: WebGL ShaderMaterial 컴파일 검사 (r187 올림 회귀). maplab 실사 길(webgl)을 열고
//  Photoreal 인스턴스(aeMeter·cinema·glare 등)와 PanoShell 이 가진 ShaderMaterial 을 모두 찾아 사각형에 붙여 renderer.compile + 한 번 그림.
//  three 가 낸 셰이더 오류(console.error)·프로그램 진단(runnable=false)·GL 오류를 적음. street.ts 하늘은 core-vrm-stage 길거리에서.
//  node scripts/render/core-shader-check.mjs <tag>
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from './render-lock.mjs';
const PORT = process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : '5173';   // 별도 사본(5199) 시험용
import { openLab, guardBrowser, watchRequests } from './lab-load.mjs';
const tag = process.argv[2] || 'now';
const out = `refs/rendering/smoke/shaders-${tag}`; fs.mkdirSync(out, { recursive: true });
await acquireRenderLock('core-shader-check');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const rep = { tag, errors: [], console: [] };
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 760 } });
  const pending = watchRequests(p);
  p.on('pageerror', (e) => rep.errors.push(String(e).slice(0, 600)));
  p.on('console', (m) => { if (m.type() === 'error') rep.console.push(m.text().slice(0, 1500)); });
  await openLab(b, p, `http://localhost:${PORT}/maplab/?light=replica&photoreal=1&weather=clear&flare=1&at=37.4842,127.0345`, { tag: 'core-shader-check', pendingFn: pending, timeout: 240000 });
  rep.check = await p.evaluate(async () => {
    const L = window.__lab, T = L.THREE, r = L.renderer;
    for (let i = 0; i < 240 && !L.photoreal.instance; i++) await new Promise((res) => setTimeout(res, 500));
    const pr = L.photoreal.instance;
    if (pr) { Object.assign(pr.parts, { volume: true, ao: true, cinema: true }); pr.glare = 0.04; pr.flare = 0.25; pr.key = ''; }
    for (let i = 0; i < 40; i++) await new Promise(requestAnimationFrame);
    // 찾기: 객체 그래프를 4단계까지 (배열·Map 포함), ShaderMaterial 만
    const found = new Map(); const seen = new Set();
    const walk = (o, path, d) => {
      if (!o || typeof o !== 'object' || seen.has(o) || d > 4) return; seen.add(o);
      if (o.isShaderMaterial || o.isRawShaderMaterial) { if (!found.has(o)) found.set(o, path); return; }
      if (o.isObject3D && o.material) walk(o.material, path + '.material', d + 1);
      if (o.isTexture || o.isBufferGeometry || o.isWebGLRenderer || o.isObject3D && o.children?.length > 50 || ArrayBuffer.isView(o)) return;
      const ks = o instanceof Map ? [...o.entries()] : Object.entries(o);
      for (const [k, v] of ks.slice(0, 400)) if (v && typeof v === 'object') walk(v, path + '.' + k, d + 1);
    };
    walk(pr, 'photoreal', 0); walk(L.pano, 'pano', 0);
    const scene = new T.Scene(); const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); const geo = new T.PlaneGeometry(2, 2);
    for (const m of found.keys()) scene.add(new T.Mesh(geo, m));
    const p0 = r.info.programs.length;
    r.compile(scene, cam);
    const rt = new T.WebGLRenderTarget(8, 8, { type: T.HalfFloatType }); const prev = r.getRenderTarget(); r.setRenderTarget(rt);
    for (const m of scene.children) { m.visible = true; } r.render(scene, cam); r.setRenderTarget(prev); rt.dispose();
    const gl = r.getContext(); const glErr = gl.getError();
    const bad = r.info.programs.filter((q) => q.diagnostics && !q.diagnostics.runnable).map((q) => ({ name: q.name, vs: q.diagnostics.vertexShader?.log?.slice(0, 300), fs: q.diagnostics.fragmentShader?.log?.slice(0, 600) }));
    return { three: T.REVISION, shadowType: r.shadowMap.type, materials: [...found.values()], newPrograms: r.info.programs.length - p0, programs: r.info.programs.length, bad, glErr };
  });
  await p.screenshot({ path: `${out}/maplab.png` });
} finally { await b.close(); }
rep.ok = !rep.errors.length && !rep.console.filter((c) => /shader|program|THREE/i.test(c)).length && !rep.check?.bad?.length && !rep.check?.glErr;
fs.writeFileSync(`${out}/result.json`, JSON.stringify(rep, null, 1));
console.log(JSON.stringify({ ok: rep.ok, ...rep.check, errors: rep.errors.slice(0, 3), console: rep.console.slice(0, 5) }));
process.exit(rep.ok ? 0 : 1);
