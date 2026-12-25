// P4 DDGI CPU 기준 시험: 프로브 보간 오차(무차별 몬테카를로 1회 되튐 대비)와 빛샘(체비셰프)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SourceStore } from '../../../src/rendering/gi/voxel/sourceStore.ts';
import { voxelizeBrick } from '../../../src/rendering/gi/voxel/analyticVoxelizer.ts';
import { ClipmapLedger } from '../../../src/rendering/gi/clipmap/ClipmapLedger.ts';
import { vscForTier } from '../../../src/rendering/gi/voxel/format.ts';
import { CpuVolume } from '../../../src/rendering/gi/cpu/cpuTracer.ts';
import { CpuDDGI } from '../../../src/rendering/gi/cpu/cpuDDGI.ts';
import { brickOccWordCpu } from './occ.helper.ts';
import type { GIChunkSource } from '../../../src/rendering/gi/voxel/primitives.ts';

const box = (x0: number, z0: number, x1: number, z1: number) => new Float32Array([x0, z0, x1, z0, x1, z1, x0, z1]);
const g = [0.8, 0.8, 0.8] as [number, number, number];
const flat = { x0: -600, z0: -600, step: 8, nx: 151, nz: 151, h: new Float32Array(151 * 151).fill(0), priority: 1, cls: new Uint8Array(151 * 151) };
function build(parts: Partial<GIChunkSource>, cam: [number, number, number]) {
  const st = new SourceStore();
  st.set({ key: 's', bounds: [0, 0, 0, 0], prisms: [], fields: [], decks: [], crowns: [], emitters: [], version: 1, ...parts });
  const cfg = vscForTier(0)!, L = new ClipmapLedger(cfg), V = new CpuVolume(cfg);
  L.update(...cam); V.setWindows(L);
  for (const j of L.take(1e9)) { const b = voxelizeBrick(st, j.cascade, j.cell, j.bx, j.by, j.bz); V.write(j, b, brickOccWordCpu(b)); L.complete(j); }
  return V;
}
/** 참 하늘 조도 (균일 위 반구 1): 코사인 가중 광선이 위로 빠지는 비율 × π — 칸마다 저장 */
function skyFn(V: CpuVolume, rays = 96) {
  const cache = new Map<string, number>();
  return (p: [number, number, number], n: [number, number, number]): [number, number, number] => {
    const key = `${Math.floor(p[0])},${Math.floor(p[1])},${Math.floor(p[2])},${n.map((x) => Math.round(x * 2)).join()}`;
    let e = cache.get(key);
    if (e === undefined) {
      let s = 0;
      for (let r = 0; r < rays; r++) {
        const u1 = (r + 0.5) / rays, u2 = (r * 0.618034) % 1, rr = Math.sqrt(u1), a = 2 * Math.PI * u2;
        const t = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const b1 = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]], l1 = Math.hypot(...b1); for (let k = 0; k < 3; k++) b1[k] /= l1;
        const b2 = [n[1] * b1[2] - n[2] * b1[1], n[2] * b1[0] - n[0] * b1[2], n[0] * b1[1] - n[1] * b1[0]];
        const z = Math.sqrt(1 - u1), d = [0, 1, 2].map((k) => b1[k] * rr * Math.cos(a) + b2[k] * rr * Math.sin(a) + n[k] * z);
        if (d[1] <= 0) continue;
        const res = V.trace(p[0], p[1], p[2], d[0], d[1], d[2]);
        s += res[0] * res[1];
      }
      e = (Math.PI * s) / rays; cache.set(key, e);
    }
    return [e, e, e];
  };
}

test('P4-D1 협곡 바닥 1회 되튐: DDGI 프로브 보간 ≈ 무차별 MC (±8 %, 2026-12-14 끝까지 추적 뒤)', () => {
  const V = build({ fields: [flat], prisms: [
    { ring: box(-38, -100, -8, 100), y0: 0, y1: 24, wall: g, roof: g, flags: 0 },
    { ring: box(8, -100, 38, 100), y0: 0, y1: 24, wall: g, roof: g, flags: 0 },
  ] }, [0, 1.6, 0]);
  const sky = skyFn(V);
  const p: [number, number, number] = [0.5, 0.3, 0.5], n: [number, number, number] = [0, 1, 0];
  // 무차별 1회 되튐: 코사인 가중 광선 → 맞은 면 albedo/π·E_sky(맞은 점)
  let s = 0; const R = 1024;
  for (let r = 0; r < R; r++) {
    const u1 = (r + 0.5) / R, a = 2 * Math.PI * ((r * 0.618034) % 1), rr = Math.sqrt(u1), d = [rr * Math.cos(a), Math.sqrt(1 - u1), rr * Math.sin(a)];
    const res = V.trace(p[0], p[1], p[2], d[0], d[1], d[2]);
    if (res[1]) continue;
    const h = V.hitPos, c = V.cascadeAt(h[0], h[1], h[2]), cell = V.cells[c];
    const nn = V.normal(c, Math.floor(h[0] / cell), Math.floor(h[1] / cell), Math.floor(h[2] / cell));
    if (nn[0] * d[0] + nn[1] * d[1] + nn[2] * d[2] >= 0) continue;
    s += (0.8 / Math.PI) * sky([h[0] + nn[0] * cell, h[1] + nn[1] * cell, h[2] + nn[2] * cell], nn)[0];
  }
  const ref = (Math.PI * s) / R;
  const D = new CpuDDGI(V, [0, 1.6, 0], { rays: 256, spacing: 4 });
  // 점 둘레 8 프로브만 갱신 (시간)
  const near: number[] = [];
  for (let i = 0; i < D.n; i++) { const q = D.probePos(i); if (Math.abs(q[0] - p[0]) <= 4 && Math.abs(q[1] - p[1]) <= 4 && Math.abs(q[2] - p[2]) <= 4) near.push(i); }
  D.relocate(near);
  D.update(sky, true, near);
  const e = D.irradiance(p, n)[0];
  console.log(`  협곡 바닥 E_bounce: DDGI ${e.toFixed(3)} vs MC ${ref.toFixed(3)} (프로브 ${near.length})`);
  assert.ok(ref > 0.05, `MC ${ref}`);
  assert.ok(Math.abs(e / ref - 1) < 0.08, `DDGI ${e.toFixed(3)} vs ${ref.toFixed(3)}`);
});

test('P4-D2 빛샘: 지붕 없는 방 옆 닫힌 방(벽 0.3 m) — 벽 가까이도 되튐 ≈ 0', () => {
  const W = [
    { ring: box(-12, -10, 12, -9.7), y0: 0, y1: 6, wall: g, roof: g, flags: 0 }, { ring: box(-12, 9.7, 12, 10), y0: 0, y1: 6, wall: g, roof: g, flags: 0 },
    { ring: box(-12, -10, -11.7, 10), y0: 0, y1: 6, wall: g, roof: g, flags: 0 }, { ring: box(11.7, -10, 12, 10), y0: 0, y1: 6, wall: g, roof: g, flags: 0 },
    { ring: box(-0.15, -10, 0.15, 10), y0: 0, y1: 6, wall: g, roof: g, flags: 0 },          // 가운데 벽
    { ring: box(0.15, -10, 12, 10), y0: 6, y1: 6.3, wall: g, roof: g, flags: 0 },           // 오른쪽 방만 지붕
  ];
  const V = build({ fields: [flat], prisms: W }, [0, 2, 0]);
  const sky = skyFn(V);
  const D = new CpuDDGI(V, [0, 2, 0], { rays: 128, spacing: 4 });
  const near: number[] = [];
  for (let i = 0; i < D.n; i++) { const q = D.probePos(i); if (Math.abs(q[0]) <= 10 && q[1] >= -2 && q[1] <= 8 && Math.abs(q[2]) <= 6) near.push(i); }
  D.relocate(near);
  D.update(sky, true, near);
  const openSide = D.irradiance([-1, 0.3, 0.5], [0, 1, 0])[0];
  let worst = 0;
  for (const x of [1.2, 2, 3.5]) for (const z of [-3, 0.5, 4]) worst = Math.max(worst, D.irradiance([x, 0.3, z], [0, 1, 0])[0]);
  for (const y of [1, 3, 5]) for (const z of [-3, 0.5, 4]) worst = Math.max(worst, D.irradiance([1.02, y, z], [1, 0, 0])[0]);   // 가운데 벽의 닫힌 방 쪽 면 (복셀로 두꺼워진 면 = x 1)
  // 알려진 한계 (log-gi R-D1): 칸보다 얇은 벽에서 한 칸 안(x < 1)은 두꺼워진 복셀 속이라 건너편 빛이 섞일 수 있음 — 기록만
  console.log(`  (한계) 벽 0.25 m 앞 바닥 ${D.irradiance([0.4, 0.3, 0.5], [0, 1, 0])[0].toFixed(3)}`);
  console.log(`  열린 방 E_bounce ${openSide.toFixed(3)}, 닫힌 방 최대 ${worst.toFixed(4)}`);
  assert.ok(openSide > 0.1, `열린 방 ${openSide}`);
  assert.ok(worst < 0.1 * openSide, `닫힌 방 새는 빛 ${worst.toFixed(4)} (열린 방의 ${(100 * worst / openSide).toFixed(1)} %)`);
});

// 오케스트레이터 2026-12-14: 이 한계를 건너뛰지 말고 실패로 남김 — P4 관문은 이것이 통과해야 열림.
//  같은 장면, 닫힌 방 쪽 가운데 벽 0.25–0.85 m 앞 (칸 1 m 보다 얇은 벽이 두꺼워진 복셀 칸 안) 의 되튐이 열린 방의 10 % 미만이어야 함
test('P4-D2b 빛샘: 얇은 벽(0.3 m) 바로 앞 한 칸 안도 새지 않음 [R-D1]', () => {
  const W = [
    { ring: box(-12, -10, 12, -9.7), y0: 0, y1: 6, wall: g, roof: g, flags: 0 }, { ring: box(-12, 9.7, 12, 10), y0: 0, y1: 6, wall: g, roof: g, flags: 0 },
    { ring: box(-12, -10, -11.7, 10), y0: 0, y1: 6, wall: g, roof: g, flags: 0 }, { ring: box(11.7, -10, 12, 10), y0: 0, y1: 6, wall: g, roof: g, flags: 0 },
    { ring: box(-0.15, -10, 0.15, 10), y0: 0, y1: 6, wall: g, roof: g, flags: 0 },
    { ring: box(0.15, -10, 12, 10), y0: 6, y1: 6.3, wall: g, roof: g, flags: 0 },
  ];
  const V = build({ fields: [flat], prisms: W }, [0, 2, 0]);
  const sky = skyFn(V);
  const D = new CpuDDGI(V, [0, 2, 0], { rays: 128, spacing: 4 });
  const near: number[] = [];
  for (let i = 0; i < D.n; i++) { const q = D.probePos(i); if (Math.abs(q[0]) <= 10 && q[1] >= -2 && q[1] <= 8 && Math.abs(q[2]) <= 6) near.push(i); }
  D.relocate(near);
  D.update(sky, true, near);
  const openSide = D.irradiance([-1, 0.3, 0.5], [0, 1, 0])[0];
  let worst = 0, at = '';
  for (const x of [0.4, 0.6, 0.85]) for (const z of [-3, 0.5, 4]) { const e = D.irradiance([x, 0.3, z], [0, 1, 0])[0]; if (e > worst) { worst = e; at = `바닥 x ${x} z ${z}`; } }
  for (const y of [1, 3, 5]) for (const z of [-3, 0.5, 4]) { const e = D.irradiance([0.16, y, z], [1, 0, 0])[0]; if (e > worst) { worst = e; at = `벽면 y ${y} z ${z}`; } }
  assert.ok(worst < 0.1 * openSide, `닫힌 방 벽 앞 새는 빛 ${worst.toFixed(4)} (열린 방 ${openSide.toFixed(3)} 의 ${(100 * worst / openSide).toFixed(1)} %, ${at})`);
});
