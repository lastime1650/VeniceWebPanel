// 이식 2단계: coverMaterial.ts (맨홀 뚜껑: 채도 누르기 + 닳은 테두리 광택), seoulLandscape.ts 먼 땅 부조(relief: 경사 음영·연무·깊이 범위 끝 붙잡기 + 구멍).
import * as THREE from 'three/webgpu';
import * as TSLMod from 'three/tsl';
// TSL 은 any 로: r187 TSL 타입이 연산 사슬(.y·.mul·overload)을 못 따라감 — r180·r187 두 타입 모두 초록 (2026-12-14 관문 1차 tsc 34건)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const {
  Fn, vec2, vec3, vec4, float, mix, dot, length, smoothstep, uv, materialColor, materialReference, texture, positionLocal, cameraPosition, cameraViewMatrix, cameraProjectionMatrix,
  varying, distance, normalize, cross, dFdx, dFdy, abs, floor, fract, max, min, exp, vertexColor,
} = TSLMod as any;
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
import { registerPort } from '../MaterialRegistry';
import { copyLegacy } from './pbr';

type N = Node;

registerPort('cover', (legacy) => {
  const m = copyLegacy(new THREE.MeshStandardNodeMaterial(), legacy);
  const lm = legacy as THREE.MeshStandardMaterial;
  m.colorNode = Fn(() => { const c = vec4(materialColor); const lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)); return vec4(mix(vec3(lum), c.rgb, 0.25), c.a); })() as never;
  if (lm.map) {
    m.roughnessNode = Fn(() => {
      const r = materialReference('roughness', 'float').mul(lm.roughnessMap ? texture(lm.roughnessMap).g : float(1));
      const rr = length(uv().sub(0.5)).mul(2.0);
      return r.mul(mix(1.0, 0.45, smoothstep(0.80, 0.90, rr).mul(float(1).sub(smoothstep(0.97, 1.0, rr)))));
    })() as never;
  }
  return { material: m, info: { id: 'road', gi: 'static' } };
});

const mottled = Fn(([v]: [N]) => { const p = fract(vec3(v.x, v.y, v.x).mul(0.1031)).toVar(); p.addAssign(dot(p, p.yzx.add(33.33))); return fract(p.x.add(p.y).mul(p.z)); }) as unknown as (v: N) => N;

/** 먼 땅 부조 (MeshBasicMaterial + 정점색): 깊이 범위 끝을 먼 봉우리에 남겨 둠 (gl_Position.z 붙잡기) */
registerPort('relief', (legacy) => {
  const m = copyLegacy(new THREE.MeshBasicNodeMaterial(), legacy);
  const relief = varying(positionLocal, 'vRelief') as unknown as N;
  m.vertexNode = Fn(() => {
    const dist = length(positionLocal.sub(cameraPosition));
    const clip = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(positionLocal, 1.0))).toVar();
    clip.z.assign(min(clip.z, clip.w.mul(min(1.0, dist.div(15700.0)).mul(0.000012).add(0.999986))));
    return clip;
  })() as never;
  m.colorNode = Fn(() => {
    const c0 = vec4(materialColor).mul(vec4(vertexColor()));   // color_fragment 뒤 (정점색 곱한 뒤)
    const dist = distance(relief, cameraPosition);
    const norm = normalize(cross(dFdx(relief), dFdy(relief)));
    const slope = abs(norm.y);
    const f = mottled(floor(relief.xz.mul(0.17))).add(mottled(floor(relief.xz.mul(0.43)))).sub(1.0);
    const hill = smoothstep(25.0, 105.0, relief.y);
    const col = c0.rgb.toVar();
    const crag = max(smoothstep(440.0, 710.0, relief.y), float(1).sub(smoothstep(0.52, 0.83, slope)));
    col.assign(mix(col, vec3(0.185, 0.18, 0.172), hill.mul(crag).mul(0.90)));
    col.mulAssign(mix(0.66, 1.16, abs(dot(norm, normalize(vec3(-0.47, 0.82, 0.33))))));
    col.mulAssign(float(1).add(hill.mul(0.21).add(0.12).mul(f)));
    const haze = float(1).sub(exp(max(0.0, dist.sub(310.0)).mul(-0.000193)));
    return vec4(mix(col, vec3(0.34, 0.415, 0.492), haze), c0.a);
  })() as never;
  m.vertexColors = false;   // 위에서 직접 곱함
  return { material: m, info: { id: 'opaque', gi: 'none' } };
});

export const _k = [vec2];
