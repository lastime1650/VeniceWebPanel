// u32 묶음 (WebGPU 핵심만, SPEC §6.6·§6.7): RGB9E5 (공유 지수, 가수 9 bit — 조도), 팔면체 법선 8+8 bit
import { T, type N } from './tsl';

/** vec3 (≥ 0, ≤ 65408) → u32 RGB9E5 */
export function packRGB9E5(v: N): N {
  const { clamp, max, floor, log2, exp2, uint, float, If } = T;
  const c = clamp(v, 0, 65408).toConst(), m = max(max(c.x, c.y), c.z).toConst();
  const e = max(float(-16), floor(log2(max(m, 1e-30)))).add(16).toVar();
  const den = exp2(e.sub(24)).toVar();
  If(floor(m.div(den).add(0.5)).greaterThanEqual(512), () => { den.mulAssign(2); e.addAssign(1); });
  const q = (x: N) => uint(clamp(floor(x.div(den).add(0.5)), 0, 511));
  return q(c.x).bitOr(q(c.y).shiftLeft(uint(9))).bitOr(q(c.z).shiftLeft(uint(18))).bitOr(uint(clamp(e, 0, 31)).shiftLeft(uint(27)));
}
export function unpackRGB9E5(u: N): N {
  const { float, vec3, exp2, uint } = T;
  const sc = exp2(float(u.shiftRight(uint(27))).sub(24));
  return vec3(float(u.bitAnd(uint(511))), float(u.shiftRight(uint(9)).bitAnd(uint(511))), float(u.shiftRight(uint(18)).bitAnd(uint(511)))).mul(sc);
}
/** 단위 벡터 → 팔면체 (−1..1)² */
export function octEnc(n: N): N {
  const { vec2, abs, select, float } = T;
  const l = abs(n.x).add(abs(n.y)).add(abs(n.z));
  const p = vec2(n.x, n.z).div(l).toConst();
  const sx = select(p.x.greaterThanEqual(0), float(1), float(-1)), sz = select(p.y.greaterThanEqual(0), float(1), float(-1));
  return select(n.y.lessThan(0), vec2(float(1).sub(abs(p.y)).mul(sx), float(1).sub(abs(p.x)).mul(sz)), p);
}
export function octDec(e: N): N {
  const { vec3, abs, select, float, normalize } = T;
  const y = float(1).sub(abs(e.x)).sub(abs(e.y));
  const x = select(y.lessThan(0), float(1).sub(abs(e.y)).mul(select(e.x.greaterThanEqual(0), 1, -1)), e.x);
  const z = select(y.lessThan(0), float(1).sub(abs(e.x)).mul(select(e.y.greaterThanEqual(0), 1, -1)), e.y);
  return normalize(vec3(x, y, z));
}
/** render-core MRT 법선 풀기: octEncode(normalView) = (x, y) 평면, z < 0 이면 접음 (RenderPipelineGraph.octEncode 와 짝) */
export function decodeViewNormal(e: N): N {
  const { vec3, abs, select, float, normalize } = T;
  const z = float(1).sub(abs(e.x)).sub(abs(e.y));
  const x = select(z.lessThan(0), float(1).sub(abs(e.y)).mul(select(e.x.greaterThanEqual(0), 1, -1)), e.x);
  const y = select(z.lessThan(0), float(1).sub(abs(e.x)).mul(select(e.y.greaterThanEqual(0), 1, -1)), e.y);
  return normalize(vec3(x, y, z));
}
/** 깊이(m, f16) + 세계 법선 팔면체 8+8 bit → u32 */
export function packDepthNormal(d: N, n: N): N {
  const { uint, clamp, floor } = T;
  const e = octEnc(n).mul(0.5).add(0.5);
  const h = T.packHalf2x16(T.vec2(d, 0)).bitAnd(uint(0xffff));
  return h.bitOr(uint(clamp(floor(e.x.mul(255).add(0.5)), 0, 255)).shiftLeft(uint(16))).bitOr(uint(clamp(floor(e.y.mul(255).add(0.5)), 0, 255)).shiftLeft(uint(24)));
}
/** → vec4(n.xyz, d) */
export function unpackDepthNormal(u: N): N {
  const { uint, float, vec2, vec4 } = T;
  const d = T.unpackHalf2x16(u.bitAnd(uint(0xffff))).x;
  const e = vec2(float(u.shiftRight(uint(16)).bitAnd(uint(255))), float(u.shiftRight(uint(24)).bitAnd(uint(255)))).div(255).mul(2).sub(1);
  return vec4(octDec(e), d);
}
