// 하늘 보임 앰비언트 큐브 되살리기 (SPEC §6.5): A = (+x, −x, +y, +z), B = (−z, k0, 0, 0). GILight·반사가 함께 씀 (TSL), CPU 기준 = sky/svfCubeCpu.ts
import { T, type N } from './tsl.ts';

/** Σ n_i² C_i (−y = 0) — 법선 n 쪽 코사인 가중 하늘 보임 (근사; 탁 트임 수평 1) */
export function cubeVis(A: N, B: N, n: N): N {
  const nn = n.mul(n);
  return nn.x.mul(T.select(n.x.greaterThanEqual(0), A.x, A.y)).add(nn.y.mul(T.select(n.y.greaterThanEqual(0), A.z, T.float(0)))).add(nn.z.mul(T.select(n.z.greaterThanEqual(0), A.w, B.x)));
}
/** 탁 트임 대비 비 (고른 하늘 무게): Σ n²C / Σ n²C_open — 탁 트임 1, 닫힘 0 */
export function cubeRatio(A: N, B: N, n: N): N {
  const nn = n.mul(n);
  const open = nn.x.mul(0.5).add(nn.z.mul(0.5)).add(nn.y.mul(T.select(n.y.greaterThanEqual(0), T.float(1), T.float(0))));
  return T.clamp(cubeVis(A, B, n).div(open.max(1e-3)), 0, 1);
}
