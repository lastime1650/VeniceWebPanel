// 디버그 보기 (SPEC §13, ?debugRender=): 그래프를 만들 때 한 번 고름 (실행 중 바꾸면 그래프를 다시 짓는 것이므로 개발 도구로만).
//  P1 기본: albedoCheck · clayLighting · directOnly / indirectOnly (자리) · tonemapSplit · gpuTimings.
//  GI 쪽 보기(skyVisibility · voxels · probes · aoOnly · reflectionSource)는 render-gi 가 같은 이름표로 붙임.
import { Fn, uv, vec3, vec4, float, dot, clamp, mix, select, max, pow } from 'three/tsl';
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export const DEBUG_VIEWS = ['none', 'albedoCheck', 'clayLighting', 'directOnly', 'indirectOnly', 'tonemapSplit', 'gpuTimings', 'skyVisibility', 'voxels', 'probes', 'aoOnly', 'reflectionSource', 'veilAudit'] as const;
export type DebugView = typeof DEBUG_VIEWS[number];

export function debugViewFromUrl(search = typeof location !== 'undefined' ? location.search : ''): DebugView {
  const v = new URLSearchParams(search).get('debugRender') ?? 'none';
  return (DEBUG_VIEWS as readonly string[]).includes(v) ? (v as DebugView) : 'none';
}

/** 선형 → sRGB 부호화 (디버그 표시용) */
const toSRGB = (c: Node) => {
  const lo = c.mul(12.92), hi = pow(max(c, vec3(0)), vec3(1 / 2.4)).mul(1.055).sub(0.055);
  return mix(lo, hi, c.greaterThan(vec3(0.0031308)));
};

/**
 * albedoCheck (INV-3): 비금속(금속도 < 0.5) 알베도가 sRGB 30–240 밖이면 표시 — 어두움 = 파랑, 밝음 = 빨강. 안쪽은 알베도를 흑백 절반 밝기로.
 * albedo: 선형 알베도 (MRT 'albedo' = diffuseColor), pbr: MRT 'pbr' (r 금속도)
 */
export function albedoCheckNode(albedo: Node, pbr: Node): Node {
  return Fn(() => {
    const s = toSRGB(clamp(albedo.rgb, 0, 1)).mul(255);
    const lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
    const metal = pbr.r.greaterThan(0.5);
    const lo = s.x.lessThan(30).and(s.y.lessThan(30)).and(s.z.lessThan(30));
    const hi = s.x.greaterThan(240).or(s.y.greaterThan(240)).or(s.z.greaterThan(240));
    const grey = vec3(lum.div(255).mul(0.5));
    const flag = select(metal, grey, select(lo, vec3(0.1, 0.3, 1.0), select(hi, vec3(1.0, 0.15, 0.1), grey)));
    return vec4(flag, 1);
  })();
}

/** tonemapSplit: 왼쪽 = 톤 매핑 전 (노출만 곱하고 잘라 sRGB), 오른쪽 = AgX 뒤. 가운데 1 px 선 */
export function tonemapSplitNode(linearExposed: Node, toneMapped: Node): Node {
  return Fn(() => {
    const x = uv().x;
    const left = vec4(toSRGB(clamp(linearExposed.rgb, 0, 1)), 1);
    const line = x.sub(0.5).abs().lessThan(0.0008);
    return select(line, vec4(1, 1, 0, 1), select(x.lessThan(0.5), left, toneMapped));
  })();
}

export const debugUnit = float(1);
