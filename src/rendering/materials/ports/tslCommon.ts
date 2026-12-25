// 이식 공용 TSL 함수: GLSL 원본의 해시·값 잡음·띠 함수를 같은 식으로 (같은 화소 값이 나오게)
import * as TSLMod from 'three/tsl';
// TSL 은 any 로: r187 TSL 타입이 연산 사슬(.y·.mul·overload)을 못 따라감 — r180·r187 두 타입 모두 초록 (2026-12-14 관문 1차 tsc 34건)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Fn, vec2, float, fract, sin, dot, floor, mix, smoothstep, fwidth } = TSLMod as any;
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

type N = Node;
/** fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453) — roads·streetPaint·deck 등 공통 */
export const hash127 = Fn(([p]: [N]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453))) as unknown as (p: N) => N;
/** 값 잡음 (smoothstep 보간), 원본 rNoise / pNoise / dNoise */
export const noise127 = Fn(([p]: [N]) => {
  const i = floor(p), f0 = fract(p);
  const f = f0.mul(f0).mul(float(3).sub(f0.mul(2)));
  const a = hash127(i), b = hash127(i.add(vec2(1, 0))), c = hash127(i.add(vec2(0, 1))), d = hash127(i.add(vec2(1, 1)));
  return mix(mix(a, b, f.x), mix(c, d, f.y), f.y);
}) as unknown as (p: N) => N;
/** rBand(x, a, b): fwidth 로 부드러운 [a,b] 띠 */
export const band = Fn(([x, a, b]: [N, N, N]) => {
  const f = fwidth(x).mul(0.75).add(1e-4);
  return smoothstep(a.sub(f), a.add(f), x).sub(smoothstep(b.sub(f), b.add(f), x));
}) as unknown as (x: N, a: N | number, b: N | number) => N;

export const _unused = smoothstep;
