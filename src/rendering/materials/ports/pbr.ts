// 이식: realism.ts worldMapped + pbrMaterial (gray·flat) — 사진 PBR 재질의 월드 평면 투영 UV.
//  GLSL 원본: 면마다 주된 방향(바닥 xz / 벽 ±z·y, ±x·y)으로 월드 좌표를 투영, uWorldTile 로 나눔. which.map=false 면 색 텍스처만 원래 UV.
//  TSL: 표준 재질 길을 그대로 두고(법선 지도·거칠기 .g·AO 모두 three 기본 셈), 텍스처 UV 만 문맥(getUV)으로 바꿈 → WebGL 과 같은 셈.
//  주의 (WebGL 과 같게): 투영 축은 인스턴스 회전 전 기하 법선 × modelMatrix (원본이 objectNormal 을 씀).
import * as THREE from 'three/webgpu';
import * as TSLMod from 'three/tsl';
// TSL 은 any 로: r187 TSL 타입이 연산 사슬(.y·.mul·overload)을 못 따라감 — r180·r187 두 타입 모두 초록 (2026-12-14 관문 1차 tsc 34건)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Fn, vec2, vec3, vec4, float, abs, sign, max, mix, dot, context, positionWorld, normalGeometry, modelWorldMatrix, materialColor, materialReference, varying, select } = TSLMod as any;
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
import { registerPort, type PortInfo } from '../MaterialRegistry';

/** 지금 재질의 값을 새 노드 재질로 옮김 (three NodeLibrary.fromMaterial 과 같은 방식: 모든 열거 속성) */
// copyLegacy 는 copyLegacy.ts 로 (GlslBridge → pbr → MaterialRegistry 순환이 registerPort 를 초기화 전에 불러 r187 maplab 이 안 떴음, 2026-12-14)
export { copyLegacy } from '../copyLegacy';
import { copyLegacy } from '../copyLegacy';

/** 월드 투영 UV (정점 단계에서 셈, 보간) */
export function worldUv(tile: number): Node {
  return varying(Fn(() => {
    const wp = positionWorld;   // 인스턴스 행렬 포함
    const wn = modelWorldMatrix.mul(vec4(normalGeometry, 0)).xyz.normalize();
    const an = abs(wn);
    const floorUv = wp.xz;
    const wallX = vec2(wp.z.negate().mul(sign(wn.x)), wp.y);
    const wallZ = vec2(wp.x.mul(sign(wn.z)), wp.y);
    const w = select(an.y.greaterThan(max(an.x, an.z)), floorUv, select(an.x.greaterThan(an.z), wallX, wallZ));
    return w.mul(1 / tile);
  })(), 'vWorldUv') as unknown as Node;
}

export interface PbrArgs { tile: number; useMap?: boolean; gray?: number; flat?: number }

/** 사진 PBR 기본 재질 (다른 이식이 이것 위에 colorNode 등을 얹음) */
export function pbrNodeMaterial(legacy: THREE.Material, a: PbrArgs) {
  const m = copyLegacy(new THREE.MeshStandardNodeMaterial(), legacy);
  const wuv = worldUv(a.tile), useMap = a.useMap !== false, lm = legacy as THREE.MeshStandardMaterial;
  // 텍스처 UV 바꾸기: 색 지도는 useMap 일 때만, 나머지(법선·거칠기·AO)는 늘 월드 UV
  (m as unknown as { contextNode: unknown }).contextNode = (context as (o: unknown) => unknown)({
    getUV: (tex: { value?: THREE.Texture }) => {
      const t = tex.value;
      if (!t) return null;
      if (t === lm.map) return useMap ? wuv : null;   // null = 메시 UV (three 기본)
      return wuv;
    },
  }) as never;
  const g = a.gray ?? 0, f = a.flat ?? 0;
  if (g || f) {
    m.colorNode = Fn(() => {
      const base = vec4(materialColor);
      let c = base.rgb as unknown as Node;
      c = mix(c, vec3(dot(c, vec3(0.333))), g);
      c = mix(c, materialReference('color', 'color').mul(0.62), f);
      return vec4(c, base.a);
    })() as never;
  }
  return m;
}

export const PBR_INFO: PortInfo = { id: 'opaque', gi: 'static' };

registerPort('pbr', (legacy, args) => ({ material: pbrNodeMaterial(legacy, (legacy.userData.pbrArgs as PbrArgs) ?? (args as unknown as PbrArgs)), info: { ...PBR_INFO } }));
// seoulWorld.ts 지붕 (콘크리트 사진의 누런 기를 빼 정점색이 그대로): map_fragment 뒤 mix(c, 회색×1.25, 0.85)
registerPort('roofGray', (legacy) => {
  const m = pbrNodeMaterial(legacy, (legacy.userData.pbrArgs as PbrArgs) ?? { tile: 4 });
  m.colorNode = Fn(() => { const b = vec4(materialColor); return vec4(mix(b.rgb, vec3(dot(b.rgb, vec3(0.333)).mul(1.25)), 0.85), b.a); })() as never;
  return { material: m, info: { ...PBR_INFO } };
});
export const _float = float;
