// GI 독립 시험 장면 (B4): 합성 GLB + 해석 복셀(같은 장면) → VSC 올리기 → SVF → GILight 흙빛 렌더 (선형 HDR) — three r187 WebGPU
//  scripts/render/gi-harness.mjs 가 번들·서버·Edge 를 돌림. 결과는 Cycles 참조와 같은 단위 (log-gi.md "참조 단위")
import { W, T } from '../../../src/rendering/gi/gpu/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SourceStore } from '../../../src/rendering/gi/voxel/sourceStore';
import { voxelizeBrick } from '../../../src/rendering/gi/voxel/analyticVoxelizer';
import { GROUND_ALBEDO } from '../../../src/rendering/gi/voxel/albedo';
import { GROUND_CLASS, type GIChunkSource, type GIPrism, type GIHeightField, type GIMesh } from '../../../src/rendering/gi/voxel/primitives';
import { ClipmapLedger } from '../../../src/rendering/gi/clipmap/ClipmapLedger';
import { vscForTier } from '../../../src/rendering/gi/voxel/format';
import { VoxelGPU } from '../../../src/rendering/gi/gpu/VoxelGPU';
import { SkyVisibility } from '../../../src/rendering/gi/gpu/SkyVisibility';
import { GIField, GILight, registerGILight } from '../../../src/rendering/gi/gpu/GILight';
import { SKY } from '../../../src/rendering/gi/sky/skySH';
import { makeTracer } from '../../../src/rendering/gi/gpu/Tracer';
import { ProbeCascades } from '../../../src/rendering/gi/gpu/ProbeCascades';
import { ProbeScheduler } from '../../../src/rendering/gi/gpu/ProbeScheduler';
import { HybridReflections } from '../../../src/rendering/reflections/HybridReflections';
import type { BrickUpload } from '../../../src/rendering/gi/voxel/GIVoxelFeeder';
import { GIResolve } from '../../../src/rendering/gi/resolve/GIResolve';

type Opts = { scene: string; sky: 'overcast' | 'uniform'; level?: number; rays?: number; res?: [number, number]; albedo?: number; svfBatch?: number; ddgi?: boolean; ddgiRounds?: number; ddgiPacked?: boolean; ddgiGrid?: [number, number, number]; ddgiCascades?: number; costFrames?: number; noGI?: boolean; overdraw?: boolean; resolve?: boolean; resolveScale?: number; refl?: boolean; reflFrames?: number };
const log: string[] = [];
(window as any).__giLog = log;
const say = (s: string) => { log.push(s); console.log(s); };

async function gpuMs(renderer: any, type: string) {
  try { await renderer.resolveTimestampsAsync(type); const t = renderer.info?.[type]?.timestamp; return typeof t === 'number' ? t : null; } catch { return null; }
}

(window as any).runGI = async (o: Opts) => {
  log.length = 0;
  const t0 = performance.now();
  const A = o.albedo ?? 0.8, [w, h] = o.res ?? [640, 380];
  const renderer = new W.WebGPURenderer({ antialias: false, trackTimestamp: true });
  await renderer.init();
  if (!renderer.backend?.isWebGPUBackend) throw new Error('not WebGPU backend');
  registerGILight(renderer);
  const adapterInfo = (renderer.backend as any).adapter?.info ?? null;
  const meta = await (await fetch(`/scenes/${o.scene}.json`)).json();
  // 해석 꼴: 흙빛 알베도
  GROUND_ALBEDO[GROUND_CLASS.EARTH] = [A, A, A];
  const prisms: GIPrism[] = [], fields: GIHeightField[] = [], meshes: GIMesh[] = [];
  const gltf = await new GLTFLoader().loadAsync(`/scenes/${o.scene}.glb`);
  gltf.scene.updateMatrixWorld(true);
  if (!meta.gi) {
    // maplab 내보내기: GLB 삼각형 자체를 복셀화 (메시 = 래스터 CPU 판, 잎 = 알파 평균 광학 두께)
    const alphaMean = (t: any) => { try { const im = t.image; const c = new OffscreenCanvas(32, 32), g = c.getContext('2d')!; g.drawImage(im, 0, 0, 32, 32); const d = g.getImageData(0, 0, 32, 32).data; let a = 0; for (let i = 3; i < d.length; i += 4) a += d[i] > 127 ? 1 : 0; return a / 1024; } catch { return 0.4; } };
    gltf.scene.traverse((m: any) => {
      if (!m.isMesh) return;
      const g = m.geometry, pos = g.getAttribute('position'), idx = g.getIndex(), cnt = idx ? idx.count : pos.count;
      const t = new Float32Array(Math.floor(cnt / 3) * 9), v = new W.Vector3();
      for (let i = 0; i + 2 < cnt; i += 3) for (let c = 0; c < 3; c++) { v.fromBufferAttribute(pos, idx ? idx.getX(i + c) : i + c).applyMatrix4(m.matrixWorld); t.set([v.x, v.y, v.z], (i + c) * 3); }
      const leaf = m.material?.alphaTest > 0 && m.material?.map;
      meshes.push({ tris: t, alb: [A, A, A], flags: 0, leafAlpha: leaf ? alphaMean(m.material.map) : undefined });
    });
  }
  for (const g of meta.gi ?? []) {
    if (g.type === 'prism') prisms.push({ ring: Float32Array.from(g.ring), y0: g.y0, y1: g.y1, wall: [A, A, A], roof: [A, A, A], flags: 0 });
    else { const step = 4, nx = Math.round((g.x1 - g.x0) / step) + 1, nz = Math.round((g.z1 - g.z0) / step) + 1; fields.push({ x0: g.x0, z0: g.z0, step, nx, nz, h: new Float32Array(nx * nz).fill(g.y), priority: 1 }); }
  }
  const store = new SourceStore();
  store.set({ key: 'scene', bounds: [0, 0, 0, 0], prisms, fields, decks: [], crowns: [], emitters: [], meshes, version: 1 } as GIChunkSource);
  const cfg = vscForTier(o.level ?? 0)!;
  const ledger = new ClipmapLedger(cfg);
  const cp = meta.camera.pos;
  ledger.update(cp[0], cp[1], cp[2]);
  const gpu = new VoxelGPU(cfg, 64);
  gpu.setWindows((c) => ledger.windowMin(c));
  // 복셀화 (주 스레드, 작은 장면) → 올리기
  const tv = performance.now();
  const jobs = ledger.take(1e9);
  const ups: BrickUpload[] = [];
  const kinds = { empty: 0, solid: 0, mixed: 0 };
  for (const job of jobs) { const brick = voxelizeBrick(store, job.cascade, job.cell, job.bx, job.by, job.bz); kinds[brick.kind]++; ledger.complete(job); ups.push({ job, brick, stale: false }); }
  const voxMs = performance.now() - tv;
  for (let i = 0; i < ups.length; i += gpu.maxPerFrame) gpu.upload(renderer, ups.slice(i, i + gpu.maxPerFrame));
  const upMs = await gpuMs(renderer, 'compute');
  say(`voxelize ${jobs.length} bricks ${voxMs.toFixed(0)} ms (${JSON.stringify(kinds)}), upload GPU ${upMs}`);
  // SVF: 비지 않은 벽돌 + 그 이웃 (빈 벽돌은 빠른 판만) — 시험은 전체 광선
  const svf = new SkyVisibility(gpu, o.svfBatch ?? 8);
  const rays = o.rays ?? 128;
  const near = ups.filter((u) => u.brick.kind !== 'solid').map((u) => u.job);
  const ts = performance.now();
  let svfGpu = 0;
  for (let i = 0; i < near.length; i += svf.maxBricks) {
    svf.run(renderer, near.slice(i, i + svf.maxBricks), rays);
    if ((i / svf.maxBricks) % 16 === 15) { const m = await gpuMs(renderer, 'compute'); if (m) svfGpu += m; }
  }
  const m2 = await gpuMs(renderer, 'compute'); if (m2) svfGpu += m2;
  say(`svf ${near.length} bricks × ${rays} rays: wall ${(performance.now() - ts).toFixed(0)} ms, GPU ${svfGpu.toFixed(1)} ms → ${(svfGpu / Math.max(1, near.length)).toFixed(3)} ms/brick`);
  // SVF 탐침 (GPU 값을 바로 읽음): 카메라·과녁·그 아래 바닥 위 0.5 m·meta.probes
  {
    const ct = meta.camera.target;
    const pts: number[][] = [cp, ct, [cp[0], 0.5, cp[2]], [ct[0], 0.5, ct[2]], ...(meta.probes ?? [])];
    const inB = new W.StorageBufferAttribute(new Float32Array(pts.flatMap((q) => [q[0], q[1], q[2], 0])), 4);
    const outB = new W.StorageBufferAttribute(new Float32Array(pts.length * 8), 4);
    const fld = new GIField(gpu);
    const { Fn, storage, instanceIndex } = T;
    const sin = storage(inB, 'vec4', pts.length).toReadOnly(), sout = storage(outB, 'vec4', pts.length * 2);
    const k = Fn(() => { const sm = fld.sampleSVF(sin.element(instanceIndex).xyz); sout.element(instanceIndex.mul(2)).assign(sm[0]); sout.element(instanceIndex.mul(2).add(1)).assign(sm[1]); })().compute(pts.length);
    renderer.compute(k);
    const buf = new Float32Array(await renderer.getArrayBufferAsync(outB));
    say('svf probe ' + pts.map((q, i) => `[${q.map((v) => v.toFixed(1)).join(',')}] cube +x ${buf[i * 8].toFixed(2)} -x ${buf[i * 8 + 1].toFixed(2)} +y ${buf[i * 8 + 2].toFixed(2)} +z ${buf[i * 8 + 3].toFixed(2)} -z ${buf[i * 8 + 4].toFixed(2)} k0 ${buf[i * 8 + 5].toFixed(3)}`).join(' ; '));
    say('win ' + JSON.stringify(Array.from({ length: gpu.C }, (_, c) => { const v = gpu.winMin.array[c]; return [v.x, v.y, v.z, v.w]; })));
  }
  // 추적기 예산 (오케스트레이터 B1 조건): 카메라 둘레 ±40 m·높이 0.5–20 m 에서 고른 방향 광선 131072 개 → 광선당 걸음 평균·p95, 10만 광선당 ms
  {
    const NR = 131072;
    const tr = makeTracer(gpu, { countSteps: true });
    const ob = new W.StorageBufferAttribute(new Float32Array(NR), 1), so = T.storage(ob, 'float', NR);
    const { Fn, instanceIndex, float, vec3, hash, uint, cos, sin, sqrt } = T;
    const kb = Fn(() => {
      const i = instanceIndex;
      const r = (k: number) => hash(i.mul(uint(7)).add(uint(k)));
      const o = vec3(float(cp[0]).add(r(1).sub(0.5).mul(80)), float(0.5).add(r(2).mul(19.5)), float(cp[2]).add(r(3).sub(0.5).mul(80)));
      const y = r(4).mul(2).sub(1), ph = r(5).mul(6.2831853), rr = sqrt(float(1).sub(y.mul(y)).max(0));
      const d = vec3(cos(ph).mul(rr), y, sin(ph).mul(rr));
      so.element(i).assign(tr(o, d, float(2500)).w);
    })().compute(NR);
    renderer.compute(kb); await gpuMs(renderer, 'compute');   // 예열 (파이프라인 만들기)
    renderer.compute(kb);
    const ms = await gpuMs(renderer, 'compute');
    const st = Float32Array.from(new Float32Array(await renderer.getArrayBufferAsync(ob))).sort();
    const mean = st.reduce((a, b) => a + b, 0) / NR;
    say(`tracer budget ${NR} rays: steps mean ${mean.toFixed(1)} p50 ${st[NR >> 1]} p95 ${st[Math.floor(NR * 0.95)]} max ${st[NR - 1]}; GPU ${ms?.toFixed(2)} ms → ${ms ? (ms * 1e5 / NR).toFixed(2) : '?'} ms/100k rays`);
  }
  // 원시 텍셀 진단: 카메라 칸의 svf·albedo 를 texture3DLoad 로 바로 → SVF 한 벽돌 다시 → 다시 읽기
  {
    const vx = cp.map((v: number) => Math.floor(v / cfg.cascades[0].cell));
    const bj = vx.map((v: number) => Math.floor(v / 8));
    const job = near.find((j: any) => j.cascade === 0 && j.bx === bj[0] && j.by === bj[1] && j.bz === bj[2]);
    const upj = ups.find((u) => u.job.cascade === 0 && u.job.bx === bj[0] && u.job.by === bj[1] && u.job.bz === bj[2]);
    say(`diag cam voxel ${vx} brick ${bj} job ${job ? `slot ${job.sx},${job.sy},${job.sz} idx ${near.indexOf(job)}` : 'none'} kind ${upj?.brick.kind}`);
    if (job) {
      const tx = [job.sx * 8 + vx[0] - bj[0] * 8, job.sy * 8 + vx[1] - bj[1] * 8, job.sz * 8 + vx[2] - bj[2] * 8];
      const ob = new W.StorageBufferAttribute(new Float32Array(8), 4), so = T.storage(ob, 'vec4', 2);
      const k = T.Fn(() => { const c = T.ivec3(tx[0], tx[1], tx[2]); so.element(0).assign(T.texture3DLoad(gpu.svf[0], c, T.int(0))); so.element(1).assign(T.texture3DLoad(gpu.albedo[0], c, T.int(0))); })().compute(1);
      const rd = async (tag: string) => { renderer.compute(k); const b = new Float32Array(await renderer.getArrayBufferAsync(ob)); say(`diag ${tag} texel ${tx} svf ${Array.from(b.slice(0, 4)).map((v) => v.toFixed(3))} alb ${Array.from(b.slice(4, 8)).map((v) => v.toFixed(3))}`); };
      await rd('after-all');
      // 카메라에서 6 축 광선 (T, 빠짐, 거리, 걸음) + +x 쪽 벽돌 점유 단어
      {
        const tr6 = makeTracer(gpu, { countSteps: true });
        const ob6 = new W.StorageBufferAttribute(new Float32Array(6 * 4 + 16 * 4), 4), so6 = T.storage(ob6, 'vec4', 6 + 16);
        const ax = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
        const NBv = gpu.nb[0] * gpu.nb[1] * gpu.nb[2];
        const k6 = T.Fn(() => {
          ax.forEach((d, i) => { so6.element(i).assign(tr6(T.vec3(cp[0], cp[1], cp[2]), T.vec3(d[0], d[1], d[2]), T.float(2500))); });
          for (let q = 0; q < 16; q++) {
            const bx = bj[0] + q - 2, sx = ((bx % gpu.nb[0]) + gpu.nb[0]) % gpu.nb[0], sy = ((bj[1] % gpu.nb[1]) + gpu.nb[1]) % gpu.nb[1], sz = ((bj[2] % gpu.nb[2]) + gpu.nb[2]) % gpu.nb[2];
            const idx = (sz * gpu.nb[1] + sy) * gpu.nb[0] + sx;
            so6.element(6 + q).assign(T.vec4(T.float(gpu.occ.element(T.uint(idx))), bx, idx, NBv));
          }
        })().compute(1);
        renderer.compute(k6);
        const b6 = new Float32Array(await renderer.getArrayBufferAsync(ob6));
        say('diag rays ' + ax.map((d, i) => `${d.join(',')}: T ${b6[i * 4].toFixed(2)} esc ${b6[i * 4 + 1]} d ${b6[i * 4 + 2].toFixed(1)} st ${b6[i * 4 + 3]}`).join(' ; '));
        say('diag occ +x ' + Array.from({ length: 16 }, (_, q) => `${b6[(6 + q) * 4 + 1]}:${b6[(6 + q) * 4].toString(16)}`).join(' '));
        const cpuOcc = Array.from({ length: 16 }, (_, q) => { const bx = bj[0] + q - 2; const u = ups.find((u2) => u2.job.cascade === 0 && u2.job.bx === bx && u2.job.by === bj[1] && u2.job.bz === bj[2]); return `${bx}:${u ? u.brick.kind[0] : '-'}`; });
        say('diag cpu kinds +x ' + cpuOcc.join(' '));
      }
      svf.run(renderer, [job], 128);
      await rd('rerun-one');
      // +x 쪽 원시 알베도·불투명도 (GPU 텍셀 vs CPU 벽돌) — 추적기가 벽을 못 보는 까닭
      {
        const D = gpu.dims, xs = Array.from({ length: 16 }, (_, q) => vx[0] + q);
        const obA = new W.StorageBufferAttribute(new Float32Array(16 * 4), 4), soA = T.storage(obA, 'vec4', 16);
        const kA = T.Fn(() => { xs.forEach((x, q) => { const t = [((x % D[0]) + D[0]) % D[0], ((vx[1] % D[1]) + D[1]) % D[1], ((vx[2] % D[2]) + D[2]) % D[2]]; soA.element(q).assign(T.texture3DLoad(gpu.albedo[0], T.ivec3(t[0], t[1], t[2]), T.int(0))); }); })().compute(1);
        renderer.compute(kA);
        const bA = new Float32Array(await renderer.getArrayBufferAsync(obA));
        const cpuA = xs.map((x) => { const bx = Math.floor(x / 8); const u = ups.find((u2) => u2.job.cascade === 0 && u2.job.bx === bx && u2.job.by === bj[1] && u2.job.bz === bj[2]); if (!u) return '-'; const b = u.brick; if (b.kind === 'empty') return 'e0'; if (b.kind === 'solid') return 's' + b.fill![3]; const v = ((vx[2] - bj[2] * 8) * 8 + (vx[1] - bj[1] * 8)) * 8 + (x - bx * 8); return String(b.albedoOpacity![v * 4 + 3]); });
        say('diag alb.a +x gpu ' + xs.map((x, q) => `${x}:${(bA[q * 4 + 3] * 255).toFixed(0)}`).join(' ') + ' | cpu ' + xs.map((x, q) => `${x}:${cpuA[q]}`).join(' '));
      }
      // 쓰기 경로 따로: (b) 상수 textureStore, (c) SkyVisibility 일감 버퍼·count·rays uniform 읽기
      {
        const kw = T.Fn(() => { T.textureStore(gpu.svf[0], T.ivec3(tx[0], tx[1], tx[2]), T.vec4(0.1, 0.2, 0.3, 0.4)); })().compute(1);
        renderer.compute(kw);
        await rd('const-store');
        const sv: any = svf;
        const ob2 = new W.StorageBufferAttribute(new Float32Array(8), 4), so2 = T.storage(ob2, 'vec4', 2);
        const kr = T.Fn(() => { so2.element(0).assign(T.vec4(T.float(sv.jobsNode[0].element(0)), T.float(sv.jobsNode[0].element(1)), T.float(sv.jobsNode[0].element(2)), T.float(sv.jobsNode[0].element(3)))); so2.element(1).assign(T.vec4(T.float(sv.countU[0]), T.float(sv.raysU), 0, 0)); })().compute(1);
        renderer.compute(kr);
        const b2 = new Float32Array(await renderer.getArrayBufferAsync(ob2));
        say(`diag svf jobs[0] ${Array.from(b2.slice(0, 4))} count ${b2[4]} rays ${b2[5]} (js count ${sv.countU[0].value} rays ${sv.raysU.value} job ${JSON.stringify(job)})`);
      }
    }
  }
  // 장면
  const scene = new W.Scene();
  const field = new GIField(gpu);
  field.setSkySH(o.sky === 'uniform' ? SKY.uniformUpper() : SKY.cieOvercast());
  // DDGI (P4): 프로브 갱신을 여러 번 (여러 번 되튐이 수렴)
  let ddgiMs = 0, probes: ProbeCascades | null = null;
  if (o.ddgi) {
    probes = new ProbeCascades(gpu, field, { rays: 96, maxPerFrame: 2048, packed: o.ddgiPacked ?? true, grid: o.ddgiGrid, cascades: o.ddgiCascades });
    const sch = new ProbeScheduler(probes);
    const cam3 = { x: cp[0], y: cp[1], z: cp[2] };
    const rounds = o.ddgiRounds ?? 400;
    const td = performance.now();
    // 정상 상태 시험: 한 회에 2048 프로브라 프로브마다 ~rounds/24 번만 갱신 → 이력 0.97 로는 여러 번 되튐이 수렴 못 함 → 앞 85 % 는 0.6, 끝은 0.97
    for (let k = 0; k < rounds; k++) { probes.setHysteresis(k < rounds * 0.85 ? 0.6 : 0.97); probes.run(renderer, sch.update(cam3, 196e3)); }
    const m = await gpuMs(renderer, 'compute'); ddgiMs = m ?? 0;
    say(`ddgi ${rounds} rounds × ≤2048 probes: wall ${(performance.now() - td).toFixed(0)} ms, GPU ${ddgiMs.toFixed(1)} ms (${(ddgiMs / rounds).toFixed(2)} ms/round)`);
    field.probes = probes;
    { // 아틀라스 버퍼 진단: 0 아닌 단어 수
      const pr: any = probes;
      const ia = new Uint32Array(await renderer.getArrayBufferAsync(pr.irrAttr)), da = new Uint32Array(await renderer.getArrayBufferAsync(pr.dstAttr));
      const st = new Float32Array(await renderer.getArrayBufferAsync(pr.stateAttr));
      let ni = 0, nd = 0, on = 0, off = 0; for (const v of ia) if (v) ni++; for (const v of da) if (v) nd++; for (let i = 3; i < st.length; i += 4) { if (st[i] > 0.5) on++; else off++; }
      say(`ddgi atlas nonzero irr ${ni}/${ia.length} dst ${nd}/${da.length}, probes on ${on} off ${off}`);
    }
    // DDGI 탐침: meta.ddgiProbes = [[x,y,z, nx,ny,nz], …] → GPU 되튐 조도·하늘 조도 (CPU 경로 추적 점검과 같은 점)
    if (meta.ddgiProbes?.length) {
      const pts = meta.ddgiProbes as number[][];
      const inB = new W.StorageBufferAttribute(new Float32Array(pts.flatMap((q) => [q[0], q[1], q[2], 0, q[3], q[4], q[5], 0])), 4);
      const outB = new W.StorageBufferAttribute(new Float32Array(pts.length * 4), 4);
      const { Fn, storage, instanceIndex, uint, vec4 } = T;
      const sin = storage(inB, 'vec4', pts.length * 2).toReadOnly(), sout = storage(outB, 'vec4', pts.length);
      const pr = probes;
      const k = Fn(() => {
        const i = instanceIndex;
        const pp = sin.element(i.mul(uint(2))).xyz, nn = sin.element(i.mul(uint(2)).add(uint(1))).xyz;
        const eb = pr.irradiance(pp, nn), es = field.skyIrradiance(pp, nn);
        sout.element(i).assign(vec4(eb.x, es.x, 0, 0));
      })().compute(pts.length);
      renderer.compute(k);
      const buf = new Float32Array(await renderer.getArrayBufferAsync(outB));
      say('ddgi probe ' + pts.map((q, i) => `[${q.slice(0, 3).join(',')}] Eb ${buf[i * 4].toFixed(3)} Esky ${buf[i * 4 + 1].toFixed(3)}`).join(' ; '));
      // 첫 점 아래 프로브 (C0) 텍셀 진단
      const S0 = pr.spacing[0], wmin = (pr.win.array[0] as any);
      const pi0 = [Math.floor(pts[0][0] / S0 - 0.5), Math.floor(pts[0][1] / S0 - 0.5) + 1, Math.floor(pts[0][2] / S0 - 0.5)];
      const ob = new W.StorageBufferAttribute(new Float32Array(8), 4), so = T.storage(ob, 'vec4', 2);
      const kd = T.Fn(() => { const r = pr.debugTexel(0, T.vec3(pi0[0], pi0[1], pi0[2])); so.element(0).assign(r[0]); so.element(1).assign(r[1]); })().compute(1);
      renderer.compute(kd);
      const bd = new Float32Array(await renderer.getArrayBufferAsync(ob));
      { // 같은 텍셀을 CPU 에서 (버퍼 읽기): 자리 → 타일 가운데
        const [px, py, pz] = pr.pd, m = (a: number, n: number) => ((a % n) + n) % n;
        const slot = (m(pi0[2], pz) * py + m(pi0[1], py)) * px + m(pi0[0], px);
        const tx = ((slot % px) + Math.floor(slot / px) % py * px) * 8 + 4, ty = Math.floor(slot / (px * py)) * 8 + 4;
        const ia = new Uint32Array(await renderer.getArrayBufferAsync(pr.irrAttr));
        const u = ia[ty * pr.irrW + tx], e = u >>> 27, sc = Math.pow(2, e - 24);
        say(`ddgi cpu texel slot ${slot} (${tx},${ty}) word ${u} → ${((u & 511) * sc).toFixed(3)},${(((u >>> 9) & 511) * sc).toFixed(3)},${(((u >>> 18) & 511) * sc).toFixed(3)}`);
      }
      say(`ddgi texel pi ${pi0} win ${[wmin.x, wmin.y, wmin.z, wmin.w]} irr raw ${Array.from(bd.slice(0, 3)).map((v) => v.toFixed(3))} bilerp.x ${bd[3].toFixed(3)} dst m1 ${bd[4].toFixed(2)} m2 ${bd[5].toFixed(2)} state ${bd[6]} slot ${bd[7]}`);
    }
    say(`gpu bytes: VSC ${(gpu.bytes() / 1e6).toFixed(1)} MB, DDGI ${(probes.bytes() / 1e6).toFixed(1)} MB`);
  }
  if (!o.noGI) scene.add(new GILight(field) as any);
  const mat = new W.MeshLambertNodeMaterial({ color: new W.Color(A, A, A) });
  // 반사 시험 (P4 §8): 바닥(높이 폭 < 0.2 m 인 가장 낮은 메시) = 반짝이는 금속 (거칠기 0.08) → 벽·하늘 반사. 나머지 흙빛 (거칠기 1)
  const gloss = new W.MeshStandardNodeMaterial({ color: new W.Color(A, A, A), roughness: 0.08, metalness: 1 });
  const clay = new W.MeshStandardNodeMaterial({ color: new W.Color(A, A, A), roughness: 1, metalness: 0 });
  gltf.scene.traverse((m: any) => {
    if (!m.isMesh) return;
    if (!o.refl) { m.material = mat; return; }
    const bb = new W.Box3().setFromObject(m);
    m.material = bb.max.y - bb.min.y < 0.2 && bb.min.y < 0.5 ? gloss : clay;
  });
  scene.add(gltf.scene);
  const cam = new W.PerspectiveCamera(meta.camera.fov, w / h, 0.05, 5000);
  cam.position.fromArray(meta.camera.pos); cam.lookAt(new W.Vector3().fromArray(meta.camera.target));
  cam.updateMatrixWorld(true);
  const rt = new W.RenderTarget(w, h, { type: W.HalfFloatType, depthBuffer: true });
  renderer.toneMapping = W.NoToneMapping;
  let rMs: number | null = null, rMs2: number | null = null, reflInfo: any = null, costInfo: any = null, overdraw: any = null;
  if (o.refl) {
    // 하늘 등장방형 (CIE 흐림, E_h = π: Lz 9/7 · (1 + 2 cosθ)/3, 지평선 아래 0) — EnvironmentSync.env 자리
    const SW = 256, SH = 128, sky = new Float32Array(SW * SH * 4);
    for (let y = 0; y < SH; y++) { const th = ((y + 0.5) / SH - 0.5) * Math.PI; /* three equirectUV: v = asin(y)/π + 0.5 → 위 = 마지막 줄 (DataTexture, flipY 없음) */ const L = th > 0 ? (o.sky === 'uniform' ? 1 : (9 / 7) * (1 + 2 * Math.sin(th)) / 3) : 0; for (let x = 0; x < SW; x++) sky.set([L, L, L, 1], (y * SW + x) * 4); }
    const skyTex = new W.DataTexture(sky, SW, SH, W.RGBAFormat, W.FloatType);
    skyTex.mapping = W.EquirectangularReflectionMapping; skyTex.flipY = false; skyTex.needsUpdate = true; skyTex.magFilter = skyTex.minFilter = W.LinearFilter;
    const refl = new HybridReflections(renderer, scene, { level: o.level ?? 0, field, sky: skyTex, world: { heightAt: () => 0 } });
    // 장면 패스 MRT (render-core RenderPipelineGraph 와 같은 꼴): output · normal(팔면체 뷰) · pbr
    const { mrt, output, normalView, metalness, roughness, vec4, abs, vec2, select, float, Fn } = T;
    const octEnc = Fn(([n]: any) => { const p = n.xy.div(abs(n.x).add(abs(n.y)).add(abs(n.z))); const sg = vec2(select(p.x.greaterThanEqual(0), float(1), float(-1)), select(p.y.greaterThanEqual(0), float(1), float(-1))); return select(n.z.lessThan(0), float(1).sub(abs(p.yx)).mul(sg), p); });
    const mrtRT = new W.RenderTarget(w, h, { type: W.HalfFloatType, depthBuffer: true, count: 3 });
    mrtRT.depthTexture = new W.DepthTexture(w, h);
    // r187 mrt(): 출력 이름 ↔ 렌더 타깃 텍스처 이름 (이름 없으면 조각 출력 구조체가 비어 파이프라인이 깨짐)
    mrtRT.textures[0].name = 'output'; mrtRT.textures[1].name = 'normal'; mrtRT.textures[2].name = 'pbr';
    refl.setSize(w, h);
    const sceneMRT = mrt({ output, normal: vec4(octEnc(normalView), 0, 0), pbr: vec4(metalness, roughness, 0, 0) });
    refl.setSceneTextures({ color: mrtRT.textures[0], normal: mrtRT.textures[1], pbr: mrtRT.textures[2], depth: mrtRT.depthTexture });
    // 등장방형 방향 약속 시험: EnvironmentSync 식(줄 0 = 위, u 0.5 = −z)으로 '방향 부호'를 저장 → 아틀라스(PMREM 경유)에서 +y·+x·−z 로 읽어 풀어 봄
    {
      const EW = 256, EH = 128;
      const et = new W.StorageTexture(EW, EH); et.type = W.HalfFloatType; et.mapping = W.EquirectangularReflectionMapping; et.minFilter = et.magFilter = W.LinearFilter; et.generateMipmaps = false;
      const { Fn: F2, instanceIndex: ii, textureStore, uvec2, cos, sin, vec3: v3, vec4: v4, float: fl, storage, uniform } = T;
      const ck = F2(() => { const x = ii.mod(EW), y = ii.div(EW); const u = fl(x).add(0.5).div(EW), v = fl(y).add(0.5).div(EH); const phi = u.sub(0.5).mul(2 * Math.PI), th = fl(0.5).sub(v).mul(Math.PI); const d = v3(cos(th).mul(sin(phi)).negate(), sin(th), cos(th).mul(cos(phi)).negate()); textureStore(et, uvec2(x, y), v4(d.mul(0.5).add(0.5), 1)); })().compute(EW * EH);
      say('refl: ck'); renderer.compute(ck);
      say('refl: fromEquirect'); refl.atlas.fromEquirect(renderer, et, 0);
      const dirs = [[0, 1, 0], [1, 0, 0], [0, 0, -1]];
      const ob = new W.StorageBufferAttribute(new Float32Array(dirs.length * 4), 4), so = storage(ob, 'vec4', dirs.length);
      const tile = uniform(0);
      const pk = F2(() => { dirs.forEach((dd, i) => { so.element(i).assign(v4(refl.atlas.sample(tile, v3(dd[0], dd[1], dd[2]), fl(0)).mul(2).sub(1), 0)); }); })().compute(1);
      say('refl: pk'); renderer.compute(pk);
      const ov = new Float32Array(await renderer.getArrayBufferAsync(ob));
      say('envsync-convention: ' + dirs.map((dd, i) => `look ${dd.join(',')} → stored dir ${[ov[i * 4], ov[i * 4 + 1], ov[i * 4 + 2]].map((v) => v.toFixed(2)).join(',')}`).join(' ; '));
      et.dispose();
    }
    const frames = o.reflFrames ?? 30;
    const tr = performance.now();
    for (let f = 0; f < frames; f++) {
      if (f < 2) say(`refl: frame ${f} before`); refl.beforeRender(renderer, cam);            // 캡처 (MRT 없음)
      renderer.setMRT(sceneMRT); renderer.setRenderTarget(mrtRT);
      await renderer.renderAsync(scene, cam);
      renderer.setMRT(null);
      if (f < 2) say(`refl: frame ${f} after`); refl.afterRender(renderer, cam);             // SSR → 다음 프레임 재질
    }
    rMs = await gpuMs(renderer, 'render');
    reflInfo = { frames, wallMs: performance.now() - tr, captures: refl.captures?.captures ?? 0, valid: refl.captures?.validCount() ?? 0, bytes: refl.bytes() };
    say(`refl ${frames} frames wall ${reflInfo.wallMs.toFixed(0)} ms, captures ${reflInfo.captures}, valid ${reflInfo.valid}, ${(reflInfo.bytes / 1e6).toFixed(1)} MB`);
    // 결과 = 마지막 프레임 output (MRT 0) → rt 로 복사 대신 그대로 읽음
    renderer.setMRT(null);
    const px0 = await renderer.readRenderTargetPixelsAsync(mrtRT, 0, 0, w, h, 0);
    (rt as any).__px = px0;
    refl.dispose(); mrtRT.dispose();
  } else {
    renderer.setRenderTarget(rt);
    await renderer.renderAsync(scene, cam);
    rMs = await gpuMs(renderer, 'render');
    // 두 번째 그리기 (셰이더 예열 뒤 시간)
    await renderer.renderAsync(scene, cam);
    rMs2 = await gpuMs(renderer, 'render');
    // 비용 관문 (2026-12-14): costFrames 장 평균 GPU ms (GI 켬/끔·묶음/32비트 비교, 칸별 해상도)
    if (o.costFrames) {
      const ms: number[] = [];
      for (let k = 0; k < o.costFrames; k++) { await renderer.renderAsync(scene, cam); const m = await gpuMs(renderer, 'render'); if (m != null) ms.push(m); }
      ms.sort((a, b) => a - b);
      costInfo = { frames: ms.length, median: ms[Math.floor(ms.length / 2)] ?? null, mean: ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length), p90: ms[Math.floor(ms.length * 0.9)] ?? null, w, h, noGI: !!o.noGI, packed: o.ddgiPacked ?? true };
      say('cost ' + JSON.stringify(costInfo));
    }
    // GI 화면 공간 해석 관문 (SPEC §6.7 a–d): 조각별(지금 rt) ↔ 해석 읽기. MRT(출력·팔면체 뷰 법선·선형 깊이)를 흉내, 이전 프레임 MRT 로 해석 → 다음 그리기가 읽음
    if (o.resolve && !o.noGI) {
      const per = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, w, h) as Float32Array | Uint16Array;
      const octE = T.Fn(([n]: any) => { const p = n.xy.div(T.abs(n.x).add(T.abs(n.y)).add(T.abs(n.z))); const sg = T.vec2(T.select(p.x.greaterThanEqual(0), T.float(1), T.float(-1)), T.select(p.y.greaterThanEqual(0), T.float(1), T.float(-1))); return T.select(n.z.lessThan(0), T.float(1).sub(T.abs(p.yx)).mul(sg), p); });
      const mrtRT = new W.RenderTarget(w, h, { count: 3, type: W.HalfFloatType, depthBuffer: true });
      mrtRT.depthTexture = new W.DepthTexture(w, h);
      mrtRT.textures[0].name = 'output'; mrtRT.textures[1].name = 'normal'; mrtRT.textures[2].name = 'lin';
      const sceneMRT = T.mrt({ output: T.output, normal: T.vec4(octE(T.normalView), 0, 0), lin: T.vec4(T.positionView.z.negate(), 0, 0, 1) });
      const res = new GIResolve(field, { scale: o.resolveScale ?? 0.5 });
      res.setInputs(mrtRT.depthTexture, mrtRT.textures[1]); res.setSize(w, h);
      const drawMRT = async (c: any) => { renderer.setMRT(sceneMRT); renderer.setRenderTarget(mrtRT); await renderer.renderAsync(scene, c); renderer.setMRT(null); };
      await drawMRT(cam);                 // 프레임 N (재질은 아직 조각별)
      res.render(renderer, cam);          // 해석
      const tRes = await gpuMs(renderer, 'compute');
      field.resolve = res;
      scene.traverse((m: any) => { if (m.material) m.material.needsUpdate = true; });   // 하네스만: 읽기 노드로 다시 짓기
      await drawMRT(cam);                 // 프레임 N+1: 해석 읽기 (같은 카메라 = 정지)
      const rd = await renderer.readRenderTargetPixelsAsync(mrtRT, 0, 0, w, h, 0) as any;
      const nrm = await renderer.readRenderTargetPixelsAsync(mrtRT, 0, 0, w, h, 1) as any;
      const lin = await renderer.readRenderTargetPixelsAsync(mrtRT, 0, 0, w, h, 2) as any;
      const f16 = (a: any, i: number) => (a instanceof Uint16Array ? W.DataUtils.fromHalfFloat(a[i]) : a[i]);
      // 가장자리 밖 (이웃 깊이 2 % 또는 법선 차 큼) 화소에서 L* 차 (회색 장면: ΔE ≈ ΔL*)
      const Ls = (y: number) => (y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y);
      const dE: number[] = []; let edges = 0;
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x, d0 = f16(lin, i * 4); if (!(d0 > 0)) continue;
        let edge = false;
        for (const j of [i - 1, i + 1, i - w, i + w]) { const d1 = f16(lin, j * 4); if (!(d1 > 0) || Math.abs(d1 - d0) > d0 * 0.02 + 0.02 || Math.abs(f16(nrm, j * 4) - f16(nrm, i * 4)) + Math.abs(f16(nrm, j * 4 + 1) - f16(nrm, i * 4 + 1)) > 0.1) { edge = true; break; } }
        if (edge) { edges++; continue; }
        const yp = (f16(per, i * 4) + f16(per, i * 4 + 1) + f16(per, i * 4 + 2)) / 3, yr = (f16(rd, i * 4) + f16(rd, i * 4 + 1) + f16(rd, i * 4 + 2)) / 3;
        dE.push(Math.abs(Ls(Math.min(1, yr)) - Ls(Math.min(1, yp))));
      }
      dE.sort((a, b) => a - b);
      const pq = (q: number) => dE[Math.min(dE.length - 1, Math.floor(dE.length * q))] ?? null;
      // 비용 (c): 해석 읽기 그리기 + 해석 계산
      const ms: number[] = [];
      for (let k = 0; k < (o.costFrames ?? 20); k++) { renderer.setRenderTarget(rt); await renderer.renderAsync(scene, cam); const m = await gpuMs(renderer, 'render'); if (m != null) ms.push(m); }
      ms.sort((a, b) => a - b);
      const cms: number[] = [];
      for (let k = 0; k < 10; k++) { res.render(renderer, cam); const m = await gpuMs(renderer, 'compute'); if (m != null) cms.push(m); }
      cms.sort((a, b) => a - b);
      // 대체 평가 비율 (d): 해석 카메라 A, 그리기 카메라 B (걷기 1.4 m/s · 50 km/h, 30 fps 한 프레임 + 몸 돌림 0.5°)
      const fb = async (stepM: number, yawDeg: number) => {
        const camB = cam.clone(); const fwd = new W.Vector3(); cam.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
        camB.position.addScaledVector(fwd, stepM); camB.rotateY((yawDeg * Math.PI) / 180); camB.updateMatrixWorld(true);
        await drawMRT(cam); res.render(renderer, cam);        // 해석은 A
        res.uDebug.value = 1; await drawMRT(camB); res.uDebug.value = 0;
        const px = await renderer.readRenderTargetPixelsAsync(mrtRT, 0, 0, w, h, 0) as any, ln = await renderer.readRenderTargetPixelsAsync(mrtRT, 0, 0, w, h, 2) as any;
        let cov = 0, red = 0; for (let i = 0; i < w * h; i++) { if (!(f16(ln, i * 4) > 0)) continue; cov++; if (f16(px, i * 4) > 100) red++; }
        return +(red / Math.max(1, cov) * 100).toFixed(2);
      };
      const fbStatic = await fb(0, 0), fbWalk = await fb(1.4 / 30, 0.5), fbDrive = await fb(13.9 / 30, 0.5);
      (globalThis as any).__resolveInfo = { scale: res.scale, w: res.w, h: res.h, bytes: res.bytes(), dE_p50: pq(0.5), dE_p95: pq(0.95), dE_p99: pq(0.99), pixels: dE.length, edgePixels: edges, renderMs: ms[Math.floor(ms.length / 2)] ?? null, resolveMs: cms[Math.floor(cms.length / 2)] ?? tRes, fallbackPct: { static: fbStatic, walk: fbWalk, drive50: fbDrive } };
      say('resolve ' + JSON.stringify((globalThis as any).__resolveInfo));
      (rt as any).__px = rd;   // 저장 그림 = 해석 읽기 판
      field.resolve = null; res.dispose(); mrtRT.dispose();
    }
    // 겹쳐 그리기 배율 (사전 패스 없음 = 깊이 시험을 지난 조각마다 재질·GI 표본): 덧셈 섞기로 조각 수를 셈, 불투명 목록 순서(앞→뒤 정렬) 그대로
    if (o.overdraw) {
      const odRT = new W.RenderTarget(w, h, { type: W.FloatType, depthBuffer: true });
      const om = new W.MeshBasicNodeMaterial({ color: new W.Color(1, 1, 1), blending: W.AdditiveBlending, depthTest: true, depthWrite: true });
      const bg = scene.background; scene.background = null; scene.overrideMaterial = om;
      renderer.setRenderTarget(odRT); renderer.setClearColor(0x000000, 1); await renderer.renderAsync(scene, cam);
      const od = await renderer.readRenderTargetPixelsAsync(odRT, 0, 0, w, h) as Float32Array;
      let sum = 0, cov = 0, mx = 0; for (let i = 0; i < w * h; i++) { const v = od[i * 4]; sum += v; if (v > 0) cov++; if (v > mx) mx = v; }
      overdraw = { fragmentsPerPixel: sum / (w * h), fragmentsPerCoveredPixel: sum / Math.max(1, cov), coverage: cov / (w * h), max: mx };
      say('overdraw ' + JSON.stringify(overdraw));
      scene.overrideMaterial = null; scene.background = bg; om.dispose(); odRT.dispose(); renderer.setRenderTarget(rt);
    }
  }
  const px = (rt as any).__px ?? await renderer.readRenderTargetPixelsAsync(rt, 0, 0, w, h);
  const f32 = new Float32Array(w * h * 3);
  const half = (u: number) => { const s = u & 0x8000 ? -1 : 1, e = (u >> 10) & 31, f = u & 1023; return e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15); };
  const src = px as Uint16Array | Float32Array, isHalf = src instanceof Uint16Array;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, j = (y * w + x) * 3;
    for (let c = 0; c < 3; c++) f32[j + c] = isHalf ? half((src as Uint16Array)[i + c]) : (src as Float32Array)[i + c];
  }
  const bytes = new Uint8Array(f32.buffer); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const res = { scene: o.scene, sky: o.sky, w, h, b64: btoa(bin), log, adapterInfo, refl: reflInfo, timings: { ddgiMs, voxMs, upMs, svfGpuMs: svfGpu, svfBricks: near.length, rays, renderMs: rMs, renderMs2: rMs2, totalMs: performance.now() - t0 }, cost: costInfo, overdraw, gpuBytes: gpu.bytes() };
  rt.dispose(); svf.dispose(); probes?.dispose(); gpu.dispose(); renderer.dispose();
  return res;
};
(window as any).giReady = true;
void T;
