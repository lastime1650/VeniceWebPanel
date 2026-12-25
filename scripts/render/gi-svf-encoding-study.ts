// SVF 부호화 비교 (오케스트레이터 2026-12-14, SPEC §6.5 결정용): (a) 지금 L1 + n.y² 섞기, (b) SH L2, (c) 앰비언트 큐브 (축 6 방향 코사인 가중 가시성, −y 는 늘 0)
//  같은 합성 장면(복셀화 = 하네스와 같은 원천)에서 카메라에 보이는 면 점마다: 참값 = 그 점에서 법선 둘레 코사인 가중 2048 광선 하늘 보임 몫,
//  부호화 = 같은 점에서 위 반구 512 광선(피보나치)으로 계수를 만들고 법선으로 되살림 → 보임 몫(탁 트임 대비 비) 오차. 공간 보간 오차는 빼고 부호화 자체만 봄.
//  node scripts/render/gi-svf-encoding-study.ts [장면…]  → docs/rendering/baselines/reference/svf-encoding.json
import fs from 'node:fs';
import { SourceStore } from '../../src/rendering/gi/voxel/sourceStore.ts';
import { voxelizeBrick } from '../../src/rendering/gi/voxel/analyticVoxelizer.ts';
import { ClipmapLedger } from '../../src/rendering/gi/clipmap/ClipmapLedger.ts';
import { vscForTier, VF } from '../../src/rendering/gi/voxel/format.ts';
import { CpuVolume } from '../../src/rendering/gi/cpu/cpuTracer.ts';
import { brickOccWordCpu } from './gi-tests/occ.helper.ts';

type V3 = [number, number, number];
const DIR = 'docs/rendering/baselines/reference/synthetic';
const scenes = process.argv.slice(2).length ? process.argv.slice(2) : ['canyon', 'overpass', 'eaves', 'closedbox', 'furnace'];
const A: V3 = [0.8, 0.8, 0.8];
function build(name: string) {
  const meta = JSON.parse(fs.readFileSync(`${DIR}/${name}.json`, 'utf8'));
  const prisms: unknown[] = [], fields: unknown[] = [];
  for (const g of meta.gi ?? []) {
    if (g.type === 'prism') prisms.push({ ring: Float32Array.from(g.ring), y0: g.y0, y1: g.y1, wall: A, roof: A, flags: 0 });
    else { const step = 4, nx = Math.round((g.x1 - g.x0) / step) + 1, nz = Math.round((g.z1 - g.z0) / step) + 1; fields.push({ x0: g.x0, z0: g.z0, step, nx, nz, h: new Float32Array(nx * nz).fill(g.y), priority: 1 }); }
  }
  const st = new SourceStore();
  st.set({ key: 'scene', bounds: [0, 0, 0, 0], prisms, fields, decks: [], crowns: [], emitters: [], version: 1 } as never);
  const cfg = vscForTier(0)!, L = new ClipmapLedger(cfg), V = new CpuVolume(cfg);
  const cp = meta.camera.pos; L.update(cp[0], cp[1], cp[2]); V.setWindows(L);
  for (const j of L.take(1e9)) { const b = voxelizeBrick(st, j.cascade, j.cell, j.bx, j.by, j.bz); V.write(j, b, brickOccWordCpu(b)); L.complete(j); }
  return { V, meta };
}
const norm = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// 하늘로 빠지는가 (위로 가는 광선만 하늘)
const sky = (V: CpuVolume, p: V3, d: V3) => { if (d[1] <= 0) return 0; const r = V.trace(p[0], p[1], p[2], d[0], d[1], d[2], 2500, 400); return r[0] * r[1]; };
// 실제 SH 기저 (l ≤ 2)
const Y = (d: V3) => { const [x, y, z] = d; return [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)]; };
const AL = [Math.PI, (2 * Math.PI) / 3, (2 * Math.PI) / 3, (2 * Math.PI) / 3, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4];
const AX: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
// 탁 트인 하늘의 큐브 값 (+y 1, −y 0, 옆 0.5)
const CUBE_OPEN = [0.5, 0.5, 1, 0, 0.5, 0.5];
const cubeEval = (c: number[], n: V3) => n[0] * n[0] * c[n[0] >= 0 ? 0 : 1] + n[1] * n[1] * c[n[1] >= 0 ? 2 : 3] + n[2] * n[2] * c[n[2] >= 0 ? 4 : 5];
const fo = (n: V3) => 0.5 + 0.5 * n[1];   // 탁 트임 코사인 가중 하늘 몫

function study(name: string) {
  const { V, meta } = build(name);
  const cam = meta.camera, P = cam.pos as V3, f = norm([cam.target[0] - P[0], cam.target[1] - P[1], cam.target[2] - P[2]]);
  const r = norm(cross(f, [0, 1, 0])), u = cross(r, f), th = Math.tan((cam.fov * Math.PI) / 360);
  const GW = 48, GH = 28, NE = 512, NT = 2048, ga = Math.PI * (3 - Math.sqrt(5));
  const rows: { tr: number; a: number; b: number; c: number; ny: number; occ: boolean }[] = [];
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const sx = ((i + 0.5) / GW) * 2 - 1, sy = 1 - ((j + 0.5) / GH) * 2;
    const d = norm([f[0] + (r[0] * sx * cam.aspect + u[0] * sy) * th, f[1] + (r[1] * sx * cam.aspect + u[1] * sy) * th, f[2] + (r[2] * sx * cam.aspect + u[2] * sy) * th]);
    const h = V.trace(P[0], P[1], P[2], d[0], d[1], d[2], 2500, 400);
    if (h[1]) continue;   // 하늘
    const hp = V.hitPos, c = V.cascadeAt(hp[0], hp[1], hp[2]); if (c < 0) continue;
    const cell = V.cells[c], ix = Math.floor(hp[0] / cell), iy = Math.floor(hp[1] / cell), iz = Math.floor(hp[2] / cell);
    let n = V.normal(c, ix, iy, iz) as V3;
    if (V.normalFlags(c, ix, iy, iz)[2] & VF.THIN && dot(n, d) > 0) n = [-n[0], -n[1], -n[2]];
    if (dot(n, d) >= 0) continue;
    n = norm(n);
    // 면 점: 맞은 점에서 법선으로 칸 0.55 (GPU 표본 자리와 비슷)
    const q: V3 = [hp[0] + n[0] * cell * 0.55, hp[1] + n[1] * cell * 0.55, hp[2] + n[2] * cell * 0.55];
    // 참값: 법선 둘레 코사인 가중 (층화)
    const t1 = Math.abs(n[1]) < 0.9 ? cross(n, [0, 1, 0]) : cross(n, [1, 0, 0]), b1 = norm(t1), b2 = cross(n, b1);
    let vis = 0;
    for (let k = 0; k < NT; k++) { const u1 = (k + 0.5) / NT, a = k * ga, rr = Math.sqrt(u1), z = Math.sqrt(1 - u1);
      const w: V3 = [b1[0] * rr * Math.cos(a) + b2[0] * rr * Math.sin(a) + n[0] * z, b1[1] * rr * Math.cos(a) + b2[1] * rr * Math.sin(a) + n[1] * z, b1[2] * rr * Math.cos(a) + b2[2] * rr * Math.sin(a) + n[2] * z];
      vis += sky(V, q, w); }
    const Tcos = vis / NT;   // = (1/π)∫ vis cos  (탁 트임 = fo(n))
    const tr = Tcos;   // 절대 (코사인 가중 하늘 보임, 탁 트인 수평 = 1, 아래를 보는 면 = 0)
    // 부호화 계수: 구 전체 피보나치 NE 광선 중 위로 가는 것 (SkyVisibility 와 같은 꼴)
    let k0 = 0; const k1: V3 = [0, 0, 0]; const sh = new Array(9).fill(0); const cube = new Array(6).fill(0);
    for (let k = 0; k < NE; k++) {
      const yy = 1 - ((k + 0.5) * 2) / NE, rr = Math.sqrt(Math.max(0, 1 - yy * yy)), a = k * ga, w: V3 = [Math.cos(a) * rr, yy, Math.sin(a) * rr];
      if (w[1] <= 0) continue;
      const v = sky(V, q, w); if (!v) continue;
      k0 += v; for (let m = 0; m < 3; m++) k1[m] += w[m] * v;
      const yb = Y(w); for (let m = 0; m < 9; m++) sh[m] += yb[m] * v;
      for (let m = 0; m < 6; m++) cube[m] += Math.max(0, dot(AX[m], w)) * v;
    }
    k0 /= NE; for (let m = 0; m < 3; m++) k1[m] *= 2 / NE;
    for (let m = 0; m < 9; m++) sh[m] *= (4 * Math.PI) / NE;
    for (let m = 0; m < 6; m++) cube[m] *= 4 / NE;   // (4/N)Σ v·max(0, a·w) = 축 방향 코사인 가중 보임 몫
    // (a) 지금 GPU: fv/fo 와 2·k1.y 를 n.y² 로 섞음
    const fv = Math.min(1, Math.max(0, k0 + dot(k1, n)));
    const ra = Math.min(1, Math.max(0, fv / Math.max(fo(n), 0.03))), rUp = Math.min(1, Math.max(0, 2 * k1[1])), wUp = Math.max(0, n[1]) ** 2;
    const a = (ra + (rUp - ra) * wUp) * fo(n);
    // (b) SH L2: (1/π) Σ A_l c_lm Y_lm(n) / fo
    const yn = Y(n); let e2 = 0; for (let m = 0; m < 9; m++) e2 += AL[m] * sh[m] * yn[m];
    const b = Math.min(fo(n), Math.max(0, e2 / Math.PI));
    // (c) 앰비언트 큐브: 보간 / 탁 트임 큐브의 보간
    // 큐브 보간은 탁 트임에서도 정확하지 않음 (n = 45° 위: 0.75 vs 0.854) → 탁 트임 큐브로 나눈 비 × 참 탁 트임 fo
    const c3 = Math.min(fo(n), Math.max(0, (cubeEval(cube, n) / Math.max(cubeEval(CUBE_OPEN, n), 1e-3)) * fo(n)));
    rows.push({ tr, a, b, c: c3, ny: n[1], occ: fo(n) > 0.02 && tr < 0.6 * fo(n) });
  }
  return rows;
}
// 면 휘도 (흙빛 0.8 × 하늘 몫, 탁 트임 수평 = 0.8) → L* — 하늘 항만의 ΔE (회색이라 ΔE ≈ ΔL*)
const Lstar = (Y: number) => { const t = Y; return t > 0.008856 ? 116 * Math.cbrt(t) - 16 : 903.3 * t; };
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN; };
const out: Record<string, unknown> = {};
for (const name of scenes) {
  const t0 = Date.now(), rows = study(name);
  const res: Record<string, unknown> = { points: rows.length, occluded: rows.filter((r) => r.occ).length, ms: Date.now() - t0 };
  for (const k of ['a', 'b', 'c'] as const) {
    const dE = rows.map((r) => Math.abs(Lstar(0.8 * r[k] * 0.75) - Lstar(0.8 * r.tr * 0.75)));   // 휘도 척도: 탁 트인 수평 = 0.6 쯤 (하네스 화면 평균과 비슷)
    const ab = rows.map((r) => Math.abs(r[k] - r.tr));
    const occ = rows.filter((r) => r.occ && r.tr > 0.01), rel = occ.map((r) => r[k] / r.tr - 1);
    const occMean = occ.length ? occ.reduce((s, r) => s + r[k], 0) / occ.reduce((s, r) => s + r.tr, 0) - 1 : NaN;
    res[k] = { dE_p50: +pct(dE, 0.5).toFixed(2), dE_p95: +pct(dE, 0.95).toFixed(2), dE_max: +Math.max(...dE).toFixed(2), absErr_p95: +pct(ab, 0.95).toFixed(3), occluded_meanPct: +(occMean * 100).toFixed(1), occluded_absRel_p95Pct: +(pct(rel.map(Math.abs), 0.95) * 100).toFixed(1) };
  }
  out[name] = res;
  console.log(name, JSON.stringify(res));
}
fs.writeFileSync('docs/rendering/baselines/reference/svf-encoding.json', JSON.stringify({ at: new Date().toISOString(), note: '코사인 가중 하늘 보임 (고른 하늘, 탁 트인 수평 = 1) 부호화 오차만. 참값 2048 코사인 가중 광선, 부호화 512 광선, 같은 점. 공간 보간·하늘 모양 보정은 뺌', bytesPerCell: { a_L1: 4, b_SH_L2: 12, c_cube: 8 }, scenes: out }, null, 1));
