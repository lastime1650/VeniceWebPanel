// GPU 비용 나눠 보기 (렌더 세션 2026-12-10): 실제 Edge 창에서 maplab ?photoreal=1, 한 자리에 서서
//  화질 칸별 GPU ms (EXT_disjoint_timer_query: 그리기 전체) + 기준 칸에서 끄고 켜기 차이 (그림자, 실사 끔, 맨 위 무리마다 숨기기)
//  node scripts/render/pr-gpuprof.mjs [x z heading] [기준 칸=9]  → refs/render/gpuprof.txt   (렌더 잠금)
import fs from 'node:fs';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from './render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from './lab-load.mjs';

const [xs = '-7225', zs = '1997', hs = '0', bs = '9'] = process.argv.slice(2);
const X = +xs, Z = +zs, H = +hs, BASE = +bs;
const out = 'refs/render/gpuprof.txt', tmpOut = `${process.env.TEMP || 'C:/Windows/Temp'}/gpuprof.txt`;
const lines = []; const log = (s) => { lines.push(s); console.log(s); fs.writeFileSync(tmpOut, lines.join('\n') + '\n'); };
await acquireRenderLock('pr-gpuprof');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: false, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1621,800'] });
guardBrowser(b);
const ctx = await b.newContext({ viewport: { width: 1605, height: 702 } });
await ctx.addInitScript(() => { Object.keys(localStorage).filter((k) => k.startsWith('rt.pr.level')).forEach((k) => localStorage.removeItem(k)); });
const p = await ctx.newPage();
const pending = watchRequests(p);
await openLab(b, p, 'http://localhost:5173/maplab/?light=replica&photoreal=1', { tag: 'gpuprof', pendingFn: pending });
for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!window.__lab?.photoreal?.instance?.gov).catch(() => false)) break; await p.waitForTimeout(1000); }
await p.evaluate(({ X, Z, H }) => { const L = window.__lab; L.walker.position.set(X, L.world.groundAt(X, Z), Z); L.heading = H; const c = document.getElementById('cam'); c.value = 'follow'; c.dispatchEvent(new Event('change')); }, { X, Z, H });
await p.waitForTimeout(+(process.env.PROF_SETTLE || 30000));   // 둘레 덩이·나무 읽기
// 조절기 멈추기: 측정 끝, 단계 고정
await p.evaluate(() => { const g = window.__lab.photoreal.instance.gov; g.state = 'run'; g.cost = () => {}; g.next = performance.now(); });
const measure = (tag, ms = 2500) => p.evaluate(async ({ ms }) => {
  const g = window.__lab.photoreal.instance.gov, r = window.__lab.renderer; await new Promise((res) => setTimeout(res, 1200));
  const xs = []; let last = -2, t0 = performance.now(); let calls = 0, tris = 0;
  while (performance.now() - t0 < ms) { await new Promise((res) => requestAnimationFrame(res)); if (g.gpuMs !== last && g.gpuMs > 0) { xs.push(g.gpuMs); last = g.gpuMs; } calls = r.info.render.calls; tris = r.info.render.triangles; }
  xs.sort((a, b) => a - b); return { n: xs.length, med: xs[Math.floor(xs.length / 2)] ?? -1, p90: xs[Math.floor(xs.length * 0.9)] ?? -1, calls, tris };
}, { ms }).then((m) => { log(`${tag.padEnd(34)} gpu med ${m.med.toFixed(1).padStart(6)} p90 ${m.p90.toFixed(1).padStart(6)} (n ${m.n})  calls ${m.calls} tris ${(m.tris / 1e6).toFixed(2)}M`); return m; });
const setLevel = (l) => p.evaluate((l) => { window.__lab.photoreal.instance.gov.set(l); }, l);
log(`gpuprof at x ${X} z ${Z} heading ${H}, 1605x702 DPR ${await p.evaluate(() => devicePixelRatio)}, base level L${BASE}`);
// 칸을 바꾸면 셰이더를 다시 지음 → 한 번 바꾸고 4 초 기다린 뒤 잼
for (const l of (process.env.PROF_LEVELS ?? '0,1,2,3,4,5,7,8,9').split(',').filter(Boolean).map(Number)) { await setLevel(l); await p.waitForTimeout(4000); await measure(`L${l}`); }
// 화면 크기별 그리기 (인스턴스 아닌 메시, 시야 안): 경계구 반지름이 화면에서 몇 px 인가
if (process.env.PROF_PX) log('screen-size buckets: ' + JSON.stringify(await p.evaluate(() => {
  const L = window.__lab, THREE = L.THREE, cam = L.camera, fr = new THREE.Frustum(), m4 = new THREE.Matrix4(), sp = new THREE.Sphere(), cp = new THREE.Vector3();
  cam.updateMatrixWorld(); fr.setFromProjectionMatrix(m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); cam.getWorldPosition(cp);
  const k = (innerHeight / 2) / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  const vis = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
  const b = { '<0.5': 0, '0.5-1': 0, '1-2': 0, '2-4': 0, '4-10': 0, '>10': 0, inst: 0, casters: 0, castersSub2: 0 };
  L.scene.traverse((o) => {
    if (!o.isMesh || !vis(o)) return; if (o.isInstancedMesh) { b.inst++; return; }
    const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); sp.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
    const px = sp.radius / Math.max(0.1, sp.center.distanceTo(cp)) * k;
    if (o.castShadow) { b.casters++; if (px < 2) b.castersSub2++; }
    if (o.frustumCulled && !fr.intersectsSphere(sp)) return;
    b[px < 0.5 ? '<0.5' : px < 1 ? '0.5-1' : px < 2 ? '1-2' : px < 4 ? '2-4' : px < 10 ? '4-10' : '>10']++;
  });
  return b;
})));
// 한 프레임의 그리기 수 (그림자 판 따로) + 그리기 CPU ms
const calls = (tag) => p.evaluate(async () => {
  const L = window.__lab, r = L.renderer, pr = L.photoreal.instance, g = pr.gov, sm = r.shadowMap;
  const o = pr.drawFrame, osm = sm.render; let main = 0, shadow = 0, cpu = [], gpu = [];
  sm.render = function (...a) { const c0 = r.info.render.calls; const res = osm.apply(this, a); shadow += r.info.render.calls - c0; return res; };
  r.info.autoReset = false;
  pr.drawFrame = function (...a) { r.info.reset(); const c0 = performance.now(); const res = o.apply(this, a); cpu.push(performance.now() - c0); main = r.info.render.calls; return res; };
  const t0 = performance.now(); while (performance.now() - t0 < 2500) { await new Promise((res) => requestAnimationFrame(res)); gpu.push(g.gpuMs); }
  pr.drawFrame = o; sm.render = osm; r.info.autoReset = true;
  const n = cpu.length; cpu.sort((a, b) => a - b); gpu.sort((a, b) => a - b);
  return { total: main, shadowPerFrame: Math.round(shadow / Math.max(1, n)), cpu: cpu[n >> 1], gpu: gpu[gpu.length >> 1], n };
}).then((m) => log(`${tag.padEnd(34)} calls/frame ${m.total} (shadow pass ${m.shadowPerFrame}) drawFrame CPU med ${m.cpu?.toFixed(1)} ms, gpu ${m.gpu?.toFixed(1)} (n ${m.n})`));
for (const l of (process.env.PROF_CALL_LEVELS ?? '').split(',').filter(Boolean).map(Number)) { await setLevel(l); await p.waitForTimeout(4000); await calls(`L${l}`); }
// 짜맞춘 설정 시험: PROF_CFG=1 → (칸, MSAA, 그림자 몇 프레임마다)
if (process.env.PROF_CFG) for (const [l, ms, se] of [[1, 4, 1], [1, 0, 1], [1, 0, 2], [3, 0, 1], [3, 0, 2], [5, 0, 2], [9, 0, 2]]) {
  await setLevel(l); await p.waitForTimeout(3000);
  await p.evaluate(({ ms, se }) => { const pr = window.__lab.photoreal.instance; pr.qSamples = ms; pr.shadowEvery = se; pr.key = ''; pr.setSize(pr.size.x, pr.size.y); }, { ms, se });
  await p.waitForTimeout(2500); await calls(`L${l} msaa ${ms} shadowEvery ${se}`);
  await p.evaluate(() => { const pr = window.__lab.photoreal.instance; pr.shadowEvery = 1; });
}
// 그리기 배율 (DPR 1 아래로): 픽셀 수에 비례하면 조각(픽셀) 셰이더가 병목
const scale = (s) => p.evaluate((s) => { const pr = window.__lab.photoreal.instance; pr.renderer.setPixelRatio(s); pr.key = ''; pr.setSize(pr.size.x, pr.size.y); }, s);
for (const l of (process.env.PROF_SCALE_LEVELS ?? '').split(',').filter(Boolean).map(Number)) {
  await setLevel(l); await p.waitForTimeout(4000);
  for (const s of [1, 0.85, 0.75, 0.6, 0.5]) { await scale(s); await measure(`L${l} scale ${s}`); }
  await scale(1);
}
await setLevel(BASE);
const base = await measure(`base L${BASE}`);
if (process.env.PROF_BASIC) {
  await p.evaluate(() => { const L = window.__lab; window.__ovr = new L.THREE.MeshBasicMaterial({ color: 0x808080 }); L.scene.overrideMaterial = window.__ovr; });
  const m = await measure('overrideMaterial = MeshBasic'); log(`   → Δ ${(m.med - base.med).toFixed(1)} ms`);
  await p.evaluate(() => { const L = window.__lab; L.scene.overrideMaterial = new L.THREE.MeshStandardMaterial({ color: 0x808080, roughness: 0.8 }); });
  const m2 = await measure('overrideMaterial = Standard (hooked)'); log(`   → Δ ${(m2.med - base.med).toFixed(1)} ms`);
  await p.evaluate(() => { window.__lab.scene.overrideMaterial = null; });
}
const ab = async (tag, on, off, arg) => { await p.evaluate(on, arg); const m = await measure(tag); await p.evaluate(off, arg); log(`   → Δ ${(m.med - base.med).toFixed(1)} ms`); };
await ab('shadows frozen (no shadow pass)', () => { const r = window.__lab.renderer; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false; }, () => { window.__lab.renderer.shadowMap.autoUpdate = true; });
await ab('photoreal off (plain render)', () => { window.__lab.photoreal.instance.enabled = false; }, () => { window.__lab.photoreal.instance.enabled = true; });
await ab('volume off', () => { window.__lab.photoreal.instance.parts.volume = false; }, () => { window.__lab.photoreal.instance.parts.volume = true; });
// 시야 안 삼각형을 종류별로 (이름 앞부분·부모 이름) → 큰 것부터 숨겨 보기
const cats = await p.evaluate(() => {
  const L = window.__lab, THREE = L.THREE, cam = L.camera, fr = new THREE.Frustum(), m4 = new THREE.Matrix4(), sp = new THREE.Sphere();
  cam.updateMatrixWorld(); fr.setFromProjectionMatrix(m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const key = (o) => { let n = o.name || ''; let q = o.parent; while (!n && q) { n = q.name || ''; q = q.parent; } return (n.replace(/[\d_:#.\-\s].*$/, '') || o.type) + ((o.material?.alphaTest > 0 || o.material?.transparent) ? '*' : ''); };
  const agg = new Map();
  const vis = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
  L.scene.traverse((o) => {
    if (!(o.isMesh) || !vis(o)) return; const g = o.geometry; if (!g) return;
    const tri = (g.index ? g.index.count : g.attributes.position.count) / 3;
    let n = 1;
    if (o.isInstancedMesh) n = o.count;
    else { if (!g.boundingSphere) g.computeBoundingSphere(); sp.copy(g.boundingSphere).applyMatrix4(o.matrixWorld); if (o.frustumCulled && !fr.intersectsSphere(sp)) return; }
    const k = key(o), a = agg.get(k) || { k, tris: 0, meshes: 0, inst: 0 }; a.tris += tri * n; a.meshes++; a.inst += n; agg.set(k, a);
  });
  return [...agg.values()].sort((a, b) => b.tris - a.tris).slice(0, 14);
});
log('in-view triangles by kind (* = alpha/transparent; instanced counted in full):');
for (const c of cats) log(`  ${c.k.padEnd(28)} ${(c.tris / 1e6).toFixed(2).padStart(6)}M tris  ${c.meshes} meshes  ${c.inst} instances`);
for (const c of cats.slice(0, 7)) {
  await ab(`hide kind ${c.k}`, (k) => { const L = window.__lab; window.__hid = []; const key = (o) => { let n = o.name || ''; let q = o.parent; while (!n && q) { n = q.name || ''; q = q.parent; } return (n.replace(/[\d_:#.\-\s].*$/, '') || o.type) + ((o.material?.alphaTest > 0 || o.material?.transparent) ? '*' : ''); }; L.scene.traverse((o) => { if (o.isMesh && o.visible && key(o) === k) { o.visible = false; window.__hid.push(o); } }); }, () => { for (const o of window.__hid) o.visible = true; }, c.k);
}
// 맨 위 무리마다 숨기기
const groups = await p.evaluate(() => { const s = window.__lab.scene; return s.children.map((c, i) => { let n = 0; c.traverse((o) => { if (o.isMesh || o.isInstancedMesh || o.isPoints || o.isLine) n++; }); return { i, name: c.name || c.type, n, vis: c.visible }; }).filter((g) => g.n > 0 && g.vis); });
log(`top-level groups: ${groups.map((g) => `${g.i}:${g.name}(${g.n})`).join(' ')}`);
for (const g of (process.env.PROF_GROUPS ? groups : [])) {
  if (g.n < 3 && groups.length > 25) continue;
  await ab(`hide ${g.i}:${g.name} (${g.n} meshes)`, (i) => { window.__lab.scene.children[i].visible = false; }, (i) => { window.__lab.scene.children[i].visible = true; }, g.i);
}
log('END');
fs.copyFileSync(tmpOut, out);
await b.close();
