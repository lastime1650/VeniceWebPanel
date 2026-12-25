// 이식 2단계 (SPEC §10.3-2): landscapeMaterials.ts — 땅(earth: 잔디·흙·바위·광장·도로 표면 섞기), 덮개 지도(mappedGround), 강물(water), 자전거길(cycle), 보도 톤(varyPavers 덧붙임).
//  GLSL 원본과 같은 식. earth 는 map_fragment·color_fragment 를 통째로 바꾸므로 colorNode 가 색 전체를 정하고 정점색 곱하기를 끔.
import * as THREE from 'three/webgpu';
import * as TSLMod from 'three/tsl';
// TSL 은 any 로: r187 TSL 타입이 연산 사슬(.y·.mul·overload)을 못 따라감 — r180·r187 두 타입 모두 초록 (2026-12-14 관문 1차 tsc 34건)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const {
  Fn, vec2, vec3, vec4, float, attribute, positionWorld, positionLocal, texture, uniform, mix, dot, abs, max, clamp, smoothstep, fract, floor, normalize, cross, dFdx, dFdy,
  distance, cameraPosition, mat2, varying, Discard, materialReference, materialColor, normalMap, fwidth, cos, sin, exp2, sqrt, length, reflect, pow, positionView, cameraViewMatrix, Loop, int, vertexColor,
} = TSLMod as any;
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
import { registerPort, registerMod, type PortInfo } from '../MaterialRegistry';
import { pbrNodeMaterial, copyLegacy, worldUv, type PbrArgs } from './pbr';

type N = Node;
/** landHash: fract 기반 (sin 없음) */
const landHash = Fn(([v]: [N]) => {
  const p = fract(vec3(v.x, v.y, v.x).mul(0.1031)).toVar();
  p.addAssign(dot(p, p.yzx.add(33.33)));
  return fract(p.x.add(p.y).mul(p.z));
}) as unknown as (v: N) => N;
const landNoise = Fn(([p]: [N]) => {
  const i = floor(p), f0 = fract(p), f = f0.mul(f0).mul(float(3).sub(f0.mul(2)));
  return mix(mix(landHash(i), landHash(i.add(vec2(1, 0))), f.x), mix(landHash(i.add(vec2(0, 1))), landHash(i.add(vec2(1, 1))), f.x), f.y);
}) as unknown as (p: N) => N;

const LAND: PortInfo = { id: 'opaque', gi: 'static' };

/** earth 이름표 인자: 흙·바위·제방 콘크리트·포장 텍스처 (+ mappedGround 가 덮개 지도·원점·survey) */
interface EarthArgs { soil: THREE.Texture; rock: THREE.Texture; concrete: THREE.Texture; paving: THREE.Texture; pavingNormal: THREE.Texture; cover?: THREE.Texture; origin?: [number, number]; survey?: boolean }

registerPort('earth', (legacy, a0) => {
  const a = a0 as unknown as EarthArgs;
  if (!a.soil || !a.cover) throw new Error('earth: args missing (template, not mappedGround)');
  const lm = legacy as THREE.MeshStandardMaterial;
  const m = pbrNodeMaterial(legacy, (legacy.userData.pbrArgs as PbrArgs) ?? { tile: 3.35 });
  m.vertexColors = false;   // color_fragment 를 지움 (정점색은 vSurface 로만 씀)
  const origin = uniform(new THREE.Vector2(a.origin?.[0] ?? 0, a.origin?.[1] ?? 0));
  const land = varying(positionLocal, 'vLand') as unknown as N;   // 원본: vLand = position (모델 좌표 = 월드, 칸 메시는 변환 없음)
  const surface = varying(vertexColor().rg, 'vSurface') as unknown as N;
  const survey = a.survey ? (varying(attribute('aSurvey', 'vec4'), 'vSurvey') as unknown as N) : vec4(0);
  const map = lm.map!;
  m.colorNode = Fn(() => {
    const p = land.xz;
    const site = texture(a.cover!, p.sub(origin).div(200.0));
    const cover = site.rgb;
    Discard(cover.r.greaterThan(0.44));
    const patches = landNoise(p.mul(0.086)).add(landNoise(p.mul(0.34)).mul(0.46)).add(landNoise(p.mul(1.4)).mul(0.2));
    const coarse = (mat2 as N)(0.8, -0.6, 0.6, 0.8).mul(p);
    const nGround = normalize(cross(dFdx(land), dFdy(land)));
    const steep = float(1).sub(abs(nGround.y));
    const upland = smoothstep(75.0, 195.0, land.y);
    const forest = max(survey.g, max(cover.b, upland.mul(0.9)));
    const dirt = clamp(smoothstep(0.89, 1.38, patches.add(forest.mul(0.26))).mul(0.75).add(forest.mul(0.18)), 0.0, 1.0);
    const stone = smoothstep(0.12, 0.47, steep.add(patches.sub(0.7).mul(0.13)).add(upland.mul(0.10))).toVar();
    stone.assign(max(stone, smoothstep(405.0, 690.0, land.y).mul(float(1).sub(surface.x.mul(0.94)))));
    const lawn = mix(texture(map, p.div(3.35)).rgb, texture(map, coarse.div(5.26)).rgb, float(0.28).add(landNoise(p.mul(0.24)).mul(0.42)));
    const earthColor = texture(a.soil, coarse.div(3.83)).rgb;
    const ledge = texture(a.rock, p.add(vec2(0.34, 0.65).mul(land.y)).div(4.26)).rgb;
    const value = dot(lawn, vec3(0.27, 0.58, 0.15));
    const turf = mix(lawn.mul(vec3(0.35, 0.67, 0.28)), vec3(0.25, 0.46, 0.158).mul(value), forest).toVar();
    turf.assign(mix(turf, mix(turf.mul(vec3(0.59, 0.75, 1.21)), vec3(0.098, 0.226, 0.101).mul(value), 0.22), survey.r.mul(float(1).sub(survey.g))));
    const base = mix(turf, earthColor.mul(vec3(0.34, 0.29, 0.22)), dirt);
    const natural = mix(base, ledge.mul(vec3(0.38, 0.40, 0.42)), stone).mul(float(0.69).add(landNoise(p.mul(0.035)).mul(0.43)).add(landNoise(p.mul(0.47)).mul(0.21)));
    const urban = texture(a.concrete, p.div(3.5)).rgb.mul(vec3(0.275, 0.262, 0.241)).toVar();
    urban.assign(mix(urban, vec3(0.99, 1.0, 1.01).mul(dot(urban, vec3(0.25, 0.62, 0.13))), 0.75));
    const plaza = max(0.0, site.a.sub(cover.g).sub(cover.r));
    const slab = abs(fract(p.mul(vec2(1.25, 2.5))).sub(0.5));
    const aa = max(fwidth(p).mul(vec2(1.25, 2.5)), vec2(0.004));
    const line = smoothstep(vec2(0.486).sub(aa), vec2(0.49).add(aa), slab);
    urban.assign(mix(urban, urban.mul(vec3(1.69, 1.66, 1.59)).mul(float(1).sub(max(line.x, line.y).mul(0.21))).mul(float(0.93).add(landNoise(p.mul(0.28)).mul(0.14))), plaza));
    const coord = p.div(2.4);
    const paving = texture(a.paving, coord).rgb;
    const slate = dot(paving, vec3(0.28, 0.54, 0.18));
    const court = slate.mul(0.71).add(0.044).mul(vec3(1.035, 1.01, 0.983));
    const seams = landNoise(p.mul(0.035)).mul(0.13).add(landNoise(p.mul(0.25)).mul(0.08));
    const road = smoothstep(0.55, 0.88, survey.b);
    const driveway = texture(a.concrete, coarse.div(4.35)).rgb.mul(vec3(0.245, 0.25, 0.261)).toVar();
    driveway.assign(mix(driveway, vec3(0.30, 0.34, 0.36).mul(dot(driveway, vec3(1.1, 1.4, 0.8))), 0.79));
    const built = mix(court, driveway, road).mul(float(0.88).add(seams));
    urban.assign(mix(urban, built, smoothstep(0.035, 0.24, survey.b).mul(float(1).sub(plaza.mul(0.93)))));
    const green = max(smoothstep(0.13, 0.87, max(cover.g, survey.r)), upland.mul(float(1).sub(smoothstep(0.1, 0.3, survey.b))));
    const c = mix(urban, natural, green).toVar();
    c.mulAssign(float(1).sub(clamp(survey.a, 0.0, 1.0).mul(0.79)));
    const canopy = surface.x.mul(smoothstep(42.0, 180.0, distance(land, cameraPosition))).mul(green);
    c.assign(mix(c, vec3(0.018, 0.048, 0.014).mul(float(0.52).add(landNoise(p.mul(0.27)).mul(0.75))), canopy.mul(0.83)));
    return vec4(c, 1.0);   // 불투명도는 three 가 뒤에 곱함
  })() as never;
  // 법선: 잔디 법선 지도(월드 UV) → 포장 쪽으로 갈수록 포장 법선(×0.39)
  if (lm.normalMap) {
    const wuv = worldUv(((legacy.userData.pbrArgs as PbrArgs) ?? { tile: 3.35 }).tile);
    const grassN = normalMap(texture(lm.normalMap, wuv), materialReference('normalScale', 'vec2')) as unknown as N;
    const dryN = normalMap(texture(a.pavingNormal, land.xz.div(2.4)), vec2(0.39)) as unknown as N;
    m.normalNode = normalize(mix(grassN, dryN, smoothstep(0.05, 0.29, survey.b))) as never;
  }
  return { material: m, info: { ...LAND } };
});

/** 강물: 파도 법선 7겹 + 가장자리 색 + 프레넬 틴트 (outgoingLight 에, 안개 전) */
class RiverMaterial extends THREE.MeshPhysicalNodeMaterial {
  tintNode: N | null = null;
  setupLighting(builder: unknown) {
    const ol = (super.setupLighting as (b: unknown) => N)(builder);
    const t = this.tintNode as unknown as { xyz: N; w: N } | null;
    return t ? mix(ol, t.xyz, t.w) : ol;
  }
}

registerPort('river', (legacy, a) => {
  const time = a.time as { value: number } | undefined;
  if (!time) throw new Error('river: time missing');
  const m = copyLegacy(new RiverMaterial(), legacy);
  const t = uniform(0); (t as unknown as { onRenderUpdate(f: () => number): void }).onRenderUpdate(() => time.value);
  const river = varying(vec3(positionLocal.xz, attribute('aShore', 'float')), 'vRiver') as unknown as N;
  m.colorNode = Fn(() => {
    const pR = river.xy;
    const edge = smoothstep(0.0, 10.0, river.z);
    const ripple = landNoise(pR.mul(0.18).add(vec2(0.022, 0.018).mul(t)));
    return vec4(mix(vec3(0.082, 0.149, 0.115), vec3(0.014, 0.081, 0.093), edge).mul(float(0.78).add(ripple.mul(0.28))), 1.0);
  })() as never;
  const waterNormalView = Fn(() => {
    const pR = river.xy;
    const slope = vec2(0).toVar();
    const rayDist = length(positionView);
    const bend = landNoise(pR.mul(0.53).sub(vec2(0.08, 0.017).mul(t))).sub(0.5).mul(1.6);
    Loop({ start: int(0), end: int(7), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const j = float(i);
      const k = exp2(j.mul(0.865)).mul(1.18);
      const ang = j.mul(2.36).add(0.32);
      const dir = vec2(cos(ang), sin(ang));
      const phi = k.mul(dot(pR, dir)).sub(t.mul(sqrt(k.mul(9.81)))).add(bend.mul(j.mul(0.45).add(1.0)));
      const atten = float(1).sub(smoothstep(1.1, 4.6, rayDist.mul(k).div(740.0)));
      slope.addAssign(dir.mul(cos(phi)).mul(j.mul(0.007).add(0.038)).mul(atten));
    });
    const wn = normalize(vec3(slope.x, 1.0, slope.y));
    return normalize(cameraViewMatrix.mul(vec4(wn, 0)).xyz);
  })();
  m.normalNode = waterNormalView as never;
  // 프레넬 틴트 (원본 opaque_fragment 앞): outgoingLight = mix(outgoingLight, tint, .54·fres)
  m.tintNode = Fn(() => {
    const n = waterNormalView as unknown as N;
    const vdir = normalize(positionView.negate());
    const ndv = clamp(dot(n, vdir), 0.0, 1.0);
    const fres = pow(float(1).sub(ndv), 5.0).mul(0.9796).add(0.0204);
    const refl = reflect(vdir.negate(), n);
    const sky = clamp(cameraViewMatrix.transpose().mul(vec4(refl, 0)).y.mul(2.7), 0.0, 1.0);
    const tint = mix(vec3(0.081, 0.151, 0.166), vec3(0.38, 0.475, 0.55), sky);
    return vec4(tint, fres.mul(0.54));
  })() as unknown as N;
  return { material: m, info: { id: 'water', gi: 'static' } };
});

/** 자전거길: 사진 아스팔트를 밝히고 결 */
registerPort('cycle', (legacy) => {
  const m = pbrNodeMaterial(legacy, (legacy.userData.pbrArgs as PbrArgs) ?? { tile: 3.2 });
  const wuv = worldUv(((legacy.userData.pbrArgs as PbrArgs) ?? { tile: 3.2 }).tile);
  m.colorNode = Fn(() => {
    const dc = vec4(materialColor);   // color × map (월드 UV, 재질 문맥)
    const aval = float(0.79).add(landHash(floor(wuv.mul(106.0))).mul(0.24)).add(landNoise(wuv.mul(4.0)).mul(0.14));
    return vec4(dc.rgb.mul(1.55).add(0.54).mul(aval), dc.a);
  })() as never;
  return { material: m, info: { ...LAND } };
});

/** varyPavers 덧붙임: 보도 색에 큰·잔 얼룩 (roughnessmap 앞 = 색이 다 정해진 뒤) */
registerMod('varyPavers', (m) => {
  const prev = (m as unknown as { colorNode: N | null }).colorNode;
  if (!prev) return;
  const wxz = varying(positionWorld.xz, 'vWXZ') as unknown as N;
  (m as unknown as { colorNode: N }).colorNode = Fn(() => {
    const c = vec4(prev);
    const drift = landNoise(wxz.mul(0.09)).mul(0.15).add(landNoise(wxz.mul(0.43)).mul(0.093));
    return vec4(c.rgb.mul(float(0.866).add(drift).add(landNoise(wxz.mul(3.8)).mul(0.034))), c.a);
  })() as unknown as N;
});

export const _keep = [THREE];
