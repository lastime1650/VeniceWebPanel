// P3 추적기·SVF CPU 기준 시험: 해석 복셀 → 클립맵 → 추적 → SVF 를 해석해와 비교
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SourceStore } from '../../../src/rendering/gi/voxel/sourceStore.ts';
import { voxelizeBrick } from '../../../src/rendering/gi/voxel/analyticVoxelizer.ts';
import { ClipmapLedger } from '../../../src/rendering/gi/clipmap/ClipmapLedger.ts';
import { vscForTier } from '../../../src/rendering/gi/voxel/format.ts';
import { CpuVolume } from '../../../src/rendering/gi/cpu/cpuTracer.ts';
import { brickOccWordCpu } from './occ.helper.ts';
import type { GIChunkSource } from '../../../src/rendering/gi/voxel/primitives.ts';

const box = (x0: number, z0: number, x1: number, z1: number) => new Float32Array([x0, z0, x1, z0, x1, z1, x0, z1]);
const g = [0.8, 0.8, 0.8] as [number, number, number];
function build(parts: Partial<GIChunkSource>, cam: [number, number, number], level = 0) {
  const st = new SourceStore();
  st.set({ key: 's', bounds: [0, 0, 0, 0], prisms: [], fields: [], decks: [], crowns: [], emitters: [], version: 1, ...parts });
  const cfg = vscForTier(level)!, L = new ClipmapLedger(cfg), V = new CpuVolume(cfg);
  L.update(...cam);
  V.setWindows(L);
  for (const j of L.take(1e9)) { const b = voxelizeBrick(st, j.cascade, j.cell, j.bx, j.by, j.bz); V.write(j, b, brickOccWordCpu(b)); L.complete(j); }
  return V;
}
/** 정확한 기준: 땅 평면 y=h + 축 정렬 상자들, 같은 추정식 (k0 + k1·n) — 부호화(SH L1) 치우침을 빼고 복셀·추적만 봄 */
function exactFv(o: [number, number, number], n: [number, number, number], boxes: number[][], ground = 0, N = 8192) {
  const ga = Math.PI * (3 - Math.sqrt(5));
  let e0 = 0, e1 = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    const y = 1 - ((i + 0.5) * 2) / N, r = Math.sqrt(1 - y * y), a = i * ga, d = [Math.cos(a) * r, y, Math.sin(a) * r];
    if (d[1] <= 0) continue;
    let hit = o[1] < ground;
    for (const b of boxes) {   // [x0,y0,z0,x1,y1,z1]
      let t0 = 0, t1 = 1e9;
      for (let k = 0; k < 3; k++) { const inv = 1 / (d[k] || 1e-12); let ta = (b[k] - o[k]) * inv, tb = (b[k + 3] - o[k]) * inv; if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); }
      if (t1 >= t0 && t1 > 0) { hit = true; break; }
    }
    if (!hit) { e0++; for (let k = 0; k < 3; k++) e1[k] += d[k]; }
  }
  return e0 / N + (2 / N) * (e1[0] * n[0] + e1[1] * n[1] + e1[2] * n[2]);
}
const flat = (h: number) => ({ x0: -600, z0: -600, step: 8, nx: 151, nz: 151, h: new Float32Array(151 * 151).fill(h), priority: 1 });

test('P3-T1 탁 트인 평지: 땅 위 칸 SVF = 1 (위 법선 코사인 가중), 걸음 적음', () => {
  const V = build({ fields: [flat(0)] }, [0, 1.6, 0]);
  const s = V.svfAt(0, 3, 1, 5, 256);   // y=1 칸 (공기)
  const fv = s[0] + s[2];
  assert.ok(Math.abs(fv - 1) < 0.02, `fv ${fv.toFixed(3)}`);
  assert.ok(Math.abs(s[0] - 0.5) < 0.02, `k0 ${s[0].toFixed(3)}`);
  console.log(`  평지 평균 걸음 ${s[4].toFixed(1)}`);
  assert.ok(s[4] < 40, `걸음 ${s[4]}`);
  // 땅 표면 칸 (y=0, 단단함): 법선 위 공기에서 쏨 → 같은 값
  const s0 = V.svfAt(0, 3, 0, 5, 256);
  assert.ok(Math.abs(s0[0] + s0[2] - 1) < 0.02, `표면 칸 fv ${(s0[0] + s0[2]).toFixed(3)}`);
});

test('P3-T2 거리 협곡 W16/H24: 바닥 가운데 SVF ≈ cos(atan(2H/W)) = 0.316 (Oke)', () => {
  const V = build({ fields: [flat(0)], prisms: [
    { ring: box(-38, -100, -8, 100), y0: 0, y1: 24, wall: g, roof: g, flags: 0 },
    { ring: box(8, -100, 38, 100), y0: 0, y1: 24, wall: g, roof: g, flags: 0 },
  ] }, [0, 1.6, 0]);
  const s = V.svfAt(0, 0, 1, 0, 2048);   // x 0..1, y 1..2 (바닥 위)
  const fv = s[0] + s[2];
  const ex = exactFv([0.5, 1.5, 0.5], [0, 1, 0], [[-38, 0, -100, -8, 24, 100], [8, 0, -100, 38, 24, 100]]);
  console.log(`  협곡 fv ${fv.toFixed(3)}, 정확(같은 L1 추정) ${ex.toFixed(3)}, Oke 코사인 가중 0.316 (L1 은 좁은 천정 띠를 낮게 봄), 걸음 ${s[4].toFixed(1)}`);
  assert.ok(Math.abs(fv - ex) < 0.03, `fv ${fv.toFixed(3)} vs ${ex.toFixed(3)}`);
  // 벽 높이 반 (x 7.5, y 12, 벽 쪽 −x 를 보는 면): 열린 쪽 ≈ 0.5·(1 − sin(atan((H−h)/W)))… 대략 0.2–0.35
  const w = V.svfAt(0, 7, 12, 0, 1024);
  const nx = -1; const fvw = w[0] + w[1] * nx;
  assert.ok(fvw > 0.12 && fvw < 0.4, `벽 fv ${fvw.toFixed(3)}`);
});

test('P3-T3 고가 밑: 상판 아래 가운데는 하늘이 거의 없음, 옆으로만', () => {
  const V = build({ fields: [flat(0)], prisms: [{ ring: box(-10, -150, 10, 150), y0: 8, y1: 9, wall: g, roof: g, flags: 0 }] }, [0, 1.6, 0]);
  const s = V.svfAt(0, 0, 1, 0, 2048);
  const fv = s[0] + s[2];
  // 해석: 폭 20 m, 높이 8 m 무한 덮개 밑 가운데 — 보이는 하늘은 양옆 θ > atan(10/8) 인 띠: fv = 1 − sin(atan(10/8))·… (2D: (1 − sin β)) β = atan(10/(8-1.5)) → ≈ 0.16
  const expect = exactFv([0.5, 1.5, 0.5], [0, 1, 0], [[-10, 8, -150, 10, 9, 150]]);
  console.log(`  고가 밑 fv ${fv.toFixed(3)} (정확 ${expect.toFixed(3)})`);
  assert.ok(Math.abs(fv - expect) < 0.03, `fv ${fv.toFixed(3)} vs ${expect.toFixed(3)}`);
});

test('P3-T4 닫힌 방: 안쪽 SVF 0 (빛샘 0), 모든 캐스케이드 경계 넘어도', () => {
  const V = build({ fields: [flat(0)], prisms: [
    { ring: box(-10, -10, 10, 10), y0: 0, y1: 0.3, wall: g, roof: g, flags: 0 }, { ring: box(-10, -10, 10, 10), y0: 6, y1: 6.3, wall: g, roof: g, flags: 0 },
    { ring: box(-10, -10, -9.7, 10), y0: 0, y1: 6.3, wall: g, roof: g, flags: 0 }, { ring: box(9.7, -10, 10, 10), y0: 0, y1: 6.3, wall: g, roof: g, flags: 0 },
    { ring: box(-9.7, -10, 9.7, -9.7), y0: 0, y1: 6.3, wall: g, roof: g, flags: 0 }, { ring: box(-9.7, 9.7, 9.7, 10), y0: 0, y1: 6.3, wall: g, roof: g, flags: 0 },
  ] }, [0, 1.6, 0]);
  let worst = 0;
  for (const [x, y, z] of [[0, 2, 0], [-5, 4, 3], [7, 1, -8], [8, 5, 8]]) { const s = V.svfAt(0, x, y, z, 512); worst = Math.max(worst, s[0]); }
  assert.ok(worst < 0.005, `방 안 k0 최대 ${worst}`);
});
