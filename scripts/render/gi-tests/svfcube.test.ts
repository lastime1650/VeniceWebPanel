// SPEC §6.5 앰비언트 큐브 시험 (2026-12-14 결정): 흰 화로(탁 트임)·닫힌 상자에서 오차 0, 축 방향 법선에서 큐브 값 = 그 축 반구 코사인 적분
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SourceStore } from '../../../src/rendering/gi/voxel/sourceStore.ts';
import { voxelizeBrick } from '../../../src/rendering/gi/voxel/analyticVoxelizer.ts';
import { ClipmapLedger } from '../../../src/rendering/gi/clipmap/ClipmapLedger.ts';
import { vscForTier } from '../../../src/rendering/gi/voxel/format.ts';
import { CpuVolume } from '../../../src/rendering/gi/cpu/cpuTracer.ts';
import { cubeRatioCpu } from '../../../src/rendering/gi/sky/svfCubeCpu.ts';
import { brickOccWordCpu } from './occ.helper.ts';
import type { GIChunkSource } from '../../../src/rendering/gi/voxel/primitives.ts';

const box = (x0: number, z0: number, x1: number, z1: number) => new Float32Array([x0, z0, x1, z0, x1, z1, x0, z1]);
const g = [0.8, 0.8, 0.8] as [number, number, number];
const flat = { x0: -600, z0: -600, step: 8, nx: 151, nz: 151, h: new Float32Array(151 * 151).fill(0), priority: 1, cls: new Uint8Array(151 * 151) };
function build(parts: Partial<GIChunkSource>, cam: [number, number, number]) {
  const st = new SourceStore();
  st.set({ key: 's', bounds: [0, 0, 0, 0], prisms: [], fields: [flat], decks: [], crowns: [], emitters: [], version: 1, ...parts } as GIChunkSource);
  const cfg = vscForTier(0)!, L = new ClipmapLedger(cfg), V = new CpuVolume(cfg);
  L.update(...cam); V.setWindows(L);
  for (const j of L.take(1e9)) { const b = voxelizeBrick(st, j.cascade, j.cell, j.bx, j.by, j.bz); V.write(j, b, brickOccWordCpu(b)); L.complete(j); }
  return V;
}
const AX: [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]];

test('SVF-C1 흰 화로 (탁 트인 땅): 큐브 = 탁 트임 (+x .5, −x .5, +y 1, +z .5, −z .5), 어느 법선이든 비 1', () => {
  const V = build({}, [0, 1.6, 0]);
  const c = V.svfCubeAt(0, 3, 2, -4, 256);
  const open = [0.5, 0.5, 1, 0.5, 0.5];
  for (let k = 0; k < 5; k++) assert.ok(Math.abs(c[k] - open[k]) < 0.02, `축 ${k}: ${c[k].toFixed(3)} vs ${open[k]}`);
  for (const n of [[0, 1, 0], [1, 0, 0], [0.6, 0.8, 0], [-0.3, 0.4, -0.866], [0, -1, 0]] as [number, number, number][]) {
    const l = Math.hypot(...n), r = cubeRatioCpu(c, n[0] / l, n[1] / l, n[2] / l);
    if (n[1] >= 0) assert.ok(Math.abs(r - 1) < 0.03, `n ${n}: 비 ${r.toFixed(3)}`);
  }
});

test('SVF-C2 닫힌 상자 (벽·지붕 0.3 m): 안 칸의 큐브 모든 축 0', () => {
  const W = 0.3, prisms = [
    { ring: box(-10, -10, 10, 10), y0: 6, y1: 6 + W, wall: g, roof: g, flags: 0 },
    { ring: box(-10, -10, -10 + W, 10), y0: 0, y1: 6, wall: g, roof: g, flags: 0 },
    { ring: box(10 - W, -10, 10, 10), y0: 0, y1: 6, wall: g, roof: g, flags: 0 },
    { ring: box(-10 + W, -10, 10 - W, -10 + W), y0: 0, y1: 6, wall: g, roof: g, flags: 0 },
    { ring: box(-10 + W, 10 - W, 10 - W, 10), y0: 0, y1: 6, wall: g, roof: g, flags: 0 },
  ];
  const V = build({ prisms } as never, [0, 1.6, 0]);
  for (const [x, y, z] of [[0, 1, 0], [5, 3, -5], [-8, 4, 8], [8, 1, 8]]) {
    const c = V.svfCubeAt(0, x, y, z, 256);
    assert.ok(Math.max(...c) < 1e-6, `(${x},${y},${z}): ${c.map((v) => v.toFixed(3))}`);
  }
});

test('SVF-C3 축 법선: 큐브 값 = 그 축 반구 코사인 가중 하늘 보임 (협곡, 무차별 4096 광선, ±0.03)', () => {
  const V = build({ prisms: [
    { ring: box(-38, -100, -8, 100), y0: 0, y1: 24, wall: g, roof: g, flags: 0 },
    { ring: box(8, -100, 38, 100), y0: 0, y1: 24, wall: g, roof: g, flags: 0 },
  ] } as never, [0, 1.6, 0]);
  for (const [ix, iy, iz] of [[0, 1, 0], [-7, 3, 5], [6, 10, -3]]) {
    const c = V.svfCubeAt(0, ix, iy, iz, 512);
    const o = [ix + 0.5, iy + 0.5, iz + 0.5];   // C0 칸 1 m, 빈 칸 = 가운데서 쏨
    AX.forEach((a, k) => {
      // 그 축 둘레 코사인 가중 (층화) → 위로 빠진 몫 = (1/π)∫ vis max(0, a·w) dω
      const t = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const b1 = [a[1] * t[2] - a[2] * t[1], a[2] * t[0] - a[0] * t[2], a[0] * t[1] - a[1] * t[0]], l1 = Math.hypot(...b1); for (let q = 0; q < 3; q++) b1[q] /= l1;
      const b2 = [a[1] * b1[2] - a[2] * b1[1], a[2] * b1[0] - a[0] * b1[2], a[0] * b1[1] - a[1] * b1[0]];
      let s = 0; const R = 4096, ga = Math.PI * (3 - Math.sqrt(5));
      for (let r = 0; r < R; r++) {
        const u1 = (r + 0.5) / R, an = r * ga, rr = Math.sqrt(u1), z = Math.sqrt(1 - u1);
        const w = [0, 1, 2].map((q) => b1[q] * rr * Math.cos(an) + b2[q] * rr * Math.sin(an) + a[q] * z);
        if (w[1] <= 0) continue;
        const res = V.trace(o[0], o[1], o[2], w[0], w[1], w[2]); s += res[0] * res[1];
      }
      const ref = s / R;
      assert.ok(Math.abs(c[k] - ref) < 0.03, `칸 (${ix},${iy},${iz}) 축 ${a}: 큐브 ${c[k].toFixed(3)} vs 적분 ${ref.toFixed(3)}`);
    });
  }
});
