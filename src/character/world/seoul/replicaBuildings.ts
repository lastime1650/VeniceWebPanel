/**
 * 복제 구역 건물 (public/replica/<구역>.buildings.json → three.js): 거리뷰 사진에서 읽은 그대로
 *  · 건물마다 OSM 바닥(무게중심 key)을 찾아 규칙 외벽 대신 이 spec 으로 짓는다 (remove = 사진에 없는 건물 지움,
 *    footprint = 지도에 없는/틀린 바닥을 사진대로)
 *  · 덩어리(mass) = 바닥(또는 그 안쪽으로 inset) × 높이 구간 — 저층부·탑·옥탑을 따로
 *  · 외벽: curtain(유리 커튼월 + 멀리언·층 띠), punched(벽에 창 — 창은 안으로 들어감), solid(창 없음), 1층 shop(가게 유리 + 간판 띠)
 *    면마다 다른 외벽은 faces(바깥 방위 범위) / edges(변 번호)
 *  · 재질은 Poly Haven 사진 재질(realism.ts pbrMaterial)과 유리·금속 물리 재질만
 *  · 간판: 면(바깥 방위)과 그 면의 왼쪽→오른쪽 비율 s, 높이 y — 가게 이름은 살짝 바꾼 것(spec 에 바꾼 글자), 공공 간판은 그대로
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SIGNS_ON, replicaSignsObject } from './replicaSigns';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { pbrMaterial, realSurface, type PbrName } from '../../render/realism';
import { drawSign } from './brands';
import { treeGeo, treeMaterials } from './trees';
import type { DecalSpec } from '../../render/photoreal/decals';
import { probes } from '../../render/photoreal/probes';

export interface WallSpec { /** PbrName, 'paint', 또는 'ph:<poly haven id>' (public/textures/pbr/<id>, 크기 = 실제 크기) */ mat: PbrName | 'paint' | `ph:${string}`; tint?: string; tile?: number; gray?: number; flat?: number; /** 사진 재질이 어두워 밝은 벽이 안 나올 때 색 곱 (>1) */ bright?: number }
export interface FacadeSpec {
  type: 'curtain' | 'punched' | 'solid' | 'grid';
  wall?: WallSpec;
  /** 유리 색 */ glass?: string;
  /** 창 아래 빗물 얼룩 (사진에 보이는 면만) */ grime?: boolean;
  /** 창틀·멀리언 색 */ frame?: string;
  floorH?: number;
  /** 창 간격 (m) — 면 길이로 나눠 떨어지게 맞춤 */ bay?: number;
  /** punched 창 [너비, 높이] */ win?: [number, number];
  /** punched: 칸마다 오른쪽에 좁은 둘째 창 [너비, 높이, 유리색?] (사진의 넓은 창 + 좁은 짙은 창) */ win2?: [number, number, string?];
  /** punched: 칸 경계마다 세로 기둥띠 [너비, 돌출, 색] */ pilaster?: [number, number, string];
  sill?: number;
  /** curtain: 멀리언 너비 / 층마다 불투명 띠 높이 */ mullion?: number; spandrel?: number; spandrelColor?: string;
  /** 멀리언·띠가 벽에서 나온 정도 */ fin?: number;
  /** 가장자리 여백 (punched 창 줄 양 끝) */ margin?: number;
  /** 면을 왼쪽→오른쪽 비율로 나눠 다른 외벽 (사진에서 한 면에 유리·벽이 나뉜 곳) */
  parts?: { s: [number, number]; /** 꼭대기에서의 s (사선으로 넓어지는 면) */ sTop?: [number, number]; facade: FacadeSpec }[];
  /** 벽에서 튀어나온 상자 발코니 (층·칸마다, fill = 비율, pattern diag = 계단처럼 엇갈림) */
  boxes?: { w: number; d: number; fill?: number; pattern?: 'diag' | 'random'; wall?: WallSpec; glass?: string };
  /** 1층(또는 아래쪽) 다른 외벽: 가게 유리 */
  ground?: { h: number; type: 'shop' | 'solid' | 'glass'; frame?: string; /** 기둥 너비 (기본 0.12) */ post?: number; postColor?: string; band?: number; bandColor?: string; bay?: number; glass?: string; wall?: WallSpec };
}
export interface MassSpec {
  ring?: number[][];
  /** from > 0 인 덩이의 밑면 재질 (기본 = 외벽) */ soffit?: WallSpec;
  /** from > 0: 밑면을 테두리(두께 0.3 m)보다 lip m 위로 (사진의 처마 보·앞 테두리) */ lip?: number;
  inset?: number;
  from?: number; to: number;
  facade: FacadeSpec;
  /** 바깥 방위(도) 범위 → 다른 외벽 */ faces?: { bearing: [number, number]; facade: FacadeSpec }[];
  /** 변 번호 → 다른 외벽 */ edges?: Record<string, FacadeSpec>;
  /** plants: 옥상 정원 나무 수 (사진), scale: 나무 크기 */
  roof?: { color?: string; parapet?: number; plants?: number; scale?: number;
    /** 사진에 보이는 옥상 설비만: box(냉각탑·실외기·기계실, 지도 좌표 x,z 중심, w×d×h, ry 도), mast(안테나·피뢰침, 높이 h) */
    items?: { t: 'box' | 'mast'; x: number; z: number; w?: number; d?: number; h: number; ry?: number; color?: string }[];
    /** 옥상 난간 높이 (m): 테두리를 따라 가로대 2줄 + 기둥 */
    rail?: number; /** 톱니 옥상 테두리: 높이, 이 너비, 틈 */ merlons?: { h: number; w: number; gap: number; wall?: WallSpec } };
}
export interface SignSpec {
  /** 면의 바깥 방위(도): 가장 가까운 면 */ face: number;
  /** 덩어리 번호 (기본 0) */ mass?: number;
  /** 면 왼쪽(밖에서 볼 때)→오른쪽 비율 (가운데) */ s: number;
  y: number; w: number; h: number;
  text: string; sub?: string;
  bg?: string; fg?: string;
  /** panel 판 간판 / letters 벽에 글자만 / brand 가게 간판(이름으로 패러디 그림) / blade 벽에서 직각으로 나온 세로 간판 / screen 전광판 */
  style?: 'panel' | 'letters' | 'brand' | 'blade' | 'screen' | 'awning';
  vertical?: boolean;
  d?: number;
  /** 벽에서 더 띄움 (둥근 벽 위 평판 간판) */ out?: number;
}
export interface BuildingSpec {
  id: string;
  key: [number, number];
  name?: string; source?: string; note?: string;
  remove?: boolean;
  footprint?: number[][];
  masses?: MassSpec[];
  signs?: SignSpec[];
  /** Blender 로 지은 정밀 모델 (scripts/seoul/bld → public/replica/bld/<id>.glb): 있으면 masses 는 짓지 않고 간판·얼룩 자리(면)로만 씀.
   *  glb 좌표 = (x − key.x, y − base, z − key.z); 재질 이름 = 계열 (wall:ph:<id>[|r90] / paint / glass / frame / dark / light / interior), 색은 COLOR_0 */
  model?: { url: string; lod1?: string; lodDist?: number };
  /** 사진에 보이는 벽 얼룩만 (빗물 자국 leak, 벽 밑 때 grime, 얼룩 stain): 면·s·y(아래 끝)·크기 = 간판과 같은 방식, src = 사진 지점:방위 */
  stains?: StainSpec[];
}
export interface StainSpec { face: number; mass?: number; s: number; y: number; w: number; h: number; kind: 'leak' | 'grime' | 'stain'; strength?: number; src: string }

/** 건물마다 지은 얼룩 → 렌더 세션 DecalLayer.fromSpec(getReplicaDecals(), 건물 root) */
const decalsById = new Map<string, DecalSpec[]>();
export function getReplicaDecals(): DecalSpec[] { return [...decalsById.values()].flat(); }

type H = (x: number, z: number) => number;
const KEY_TOL = 1.5;

/** OSM 바닥(flat 점열)의 무게중심 = spec key (점 평균) */
export function footprintKey(pts: number[]): [number, number] {
  let sx = 0, sz = 0; const n = pts.length / 2;
  for (let i = 0; i < pts.length; i += 2) { sx += pts[i]; sz += pts[i + 1]; }
  return [sx / n, sz / n];
}
export function specFor(list: BuildingSpec[] | undefined, pts: number[]) {
  if (!list?.length) return null;
  const [x, z] = footprintKey(pts);
  for (const b of list) if (Math.abs(b.key[0] - x) < KEY_TOL && Math.abs(b.key[1] - z) < KEY_TOL) return b;
  return null;
}

// ── 공유 재질
const matCache = new Map<string, THREE.Material>();
function wallMat(w: WallSpec | undefined): THREE.Material {
  const s = w ?? { mat: 'greyPlaster' as PbrName };
  const k = `w|${s.mat}|${s.tint}|${s.tile}|${s.gray}|${s.flat}|${s.bright}`;
  let m = matCache.get(k);
  if (!m) {
    // bright 는 예전 파란 그늘 빛에서 어두워 보이던 걸 메우던 값 — 사진처럼 빛(중립 그늘)에선 절반 아래로만 (밝은 벽이 하얗게 날지 않게, 창 격자가 보이게)
    const tint = new THREE.Color(s.tint ?? '#ffffff').multiplyScalar(1 + ((s.bright ?? 1) - 1) * 0.35);
    m = s.mat === 'paint' ? realSurface(tint) : s.mat.startsWith('ph:') ? phWallMat(s.mat.slice(3), s.tile, { tint, gray: s.gray, flat: s.flat }) : pbrMaterial(s.mat as PbrName, s.tile ?? 3, { tint, gray: s.gray, flat: s.flat });
    matCache.set(k, m);
  }
  return m;
}
// ── 건물 외벽 사진 재질 (Poly Haven CC0, scripts/seoul/ph-fetch.mjs): 면 방향 따라 실제 크기로 입힘 (축 투영이 아니라서 비스듬한 면도 줄눈 간격이 사진과 같음)
/** Poly Haven 이 적은 실제 크기 (m) */
const PH_SIZE: Record<string, number> = { granite_tile_03: 1.8, stone_tile_wall: 2, exterior_wall_cladding: 2, concrete_wall_008: 2.71, plaster_grey_04: 1.5, painted_metal_shutter: 2, rectangular_facade_tiles: 2, red_brick_03: 1, metal_plate_02: 2, painted_concrete_02: 4 };
/** 사진 재질 diff.jpg 의 평균 선형 밝기 (흑백): 정밀 모델 벽의 색 맞춤 (scripts/seoul/bld: numpy 로 잼) */
const PH_MEAN: Record<string, number> = { granite_tile_03: 0.104, concrete_wall_008: 0.225, painted_concrete_02: 0.082,
  // 2026-12-11 (건물 세션): 정밀 모델이 쓰는 나머지 — diff.jpg 선형 휘도 평균
  granite_tile: 0.077, stone_tile_wall: 0.382, exterior_wall_cladding: 0.178, large_grey_tiles: 0.22, rectangular_facade_tiles: 0.093, metal_plate_02: 0.069, metal_plate: 0.031, brick_wall_006: 0.24, red_brick_03: 0.111, oak_veneer_01: 0.234, rough_linen: 0.396 };
const phTex = new Map<string, THREE.Texture>();
const phLoader = new THREE.TextureLoader();
export function phLoad(id: string, file: string, srgb: boolean) {
  const k = id + '/' + file;
  let t = phTex.get(k);
  if (!t) {
    t = phLoader.load(`/textures/pbr/${id}/${file}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
    phTex.set(k, t);
  }
  return t;
}
function phWallMat(id: string, tile: number | undefined, o: { tint: THREE.Color; gray?: number; flat?: number; rot90?: boolean; rot45?: boolean; vc?: boolean }) {
  const size = tile ?? PH_SIZE[id] ?? 2;
  const m = new THREE.MeshStandardMaterial({ color: o.tint, map: phLoad(id, 'diff', true), normalMap: phLoad(id, 'nor', false), roughnessMap: phLoad(id, 'rough', false), aoMap: phLoad(id, 'ao', false), roughness: 1, metalness: 0 });
  m.aoMapIntensity = 0.8;
  const g = o.gray ?? 0, f = o.flat ?? 0;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTile = { value: 1 / size };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTile;
varying vec2 vMacroUv;
varying float vFaceH;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        vec3 wn = normalize(mat3(modelMatrix) * objectNormal);
        vec2 uv;
        if (abs(wn.y) > 0.7) uv = wp.xz;
        else { vec2 t = normalize(vec2(-wn.z, wn.x)); uv = vec2(dot(wp.xz, t), wp.y); }
        // 면마다 다른 자리 (면의 평면 거리·방향으로 정한 값): 같은 무늬가 이웃 면에 그대로 되풀이되지 않게
        float plane = floor(dot(wp.xz, normalize(wn.xz + 1e-4)) * 2.0 + 0.5) + floor(atan(wn.z, wn.x) * 20.0);
        vFaceH = fract(sin(plane * 12.9898) * 43758.5453);
        ${o.rot90 ? 'uv = uv.yx; // 판 줄눈이 가로로 (사진 재질은 세로 판)' : ''}
        ${o.rot45 ? 'uv = vec2(uv.x + uv.y, uv.y - uv.x) * 0.70710678; // 45° 빗살 벽돌 (꽃담 판, B02)' : ''}
        uv += vec2(vFaceH * 7.31, 0.0) / uTile;
        uv *= uTile;
        vMacroUv = uv * 0.093 + vFaceH;
        #ifdef USE_MAP
          vMapUv = uv;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = uv;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = uv;
        #endif
        #ifdef USE_AOMAP
          vAoMapUv = uv;
        #endif
      }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vMacroUv;
varying float vFaceH;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        // 큰 얼룩: 같은 사진 재질을 아주 크게 본 밝기 (지어낸 무늬가 아니라 재질 자신의 얼룩) + 면마다 ±4 %
        vec3 mc = texture2D(map, vMacroUv).rgb;
        float ml = dot(mc, vec3(0.333)) / max(1e-3, dot(texture2D(map, vMacroUv * 0.0 + 0.5, 12.0).rgb, vec3(0.333)));
        diffuseColor.rgb *= mix(1.0, clamp(ml, 0.7, 1.3), 0.35) * (0.96 + 0.08 * vFaceH);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))), ${g.toFixed(2)});
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * 0.62, ${f.toFixed(2)});
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor * (0.92 + 0.16 * vFaceH), 0.05, 1.0);`);
  };
  if (o.vc) m.vertexColors = true;
  m.customProgramCacheKey = () => `phWall|g${g}|f${f}|r${o.rot90 ? 1 : 0}${o.rot45 ? 'd' : ''}`;
  return m;
}
/** 유리에 따로 비출 환경광 (maplab '사진처럼' 빛): 실제 유리는 맞은편 건물·나무를 비춰 어두운데, 하늘 HDRI 만 비추면 하얗게 뜸 → 약하게 */
let glassEnv: { tex: THREE.Texture | null; rotY: number; intensity: number } = { tex: null, rotY: 0, intensity: 1 };
const glassMats: THREE.MeshPhysicalMaterial[] = [];
function applyGlassEnv(m: THREE.MeshPhysicalMaterial) {
  m.envMap = glassEnv.tex; m.envMapIntensity = glassEnv.intensity; m.envMapRotation.set(0, glassEnv.rotY, 0);
}
export function setReplicaGlassEnv(tex: THREE.Texture | null, rotY = 0, intensity = 1) {
  const prev = glassEnv.tex, changed = tex !== prev;
  glassEnv = { tex, rotY, intensity };
  for (const m of glassMats) {
    if (m.envMap && m.envMap !== prev) continue; // 렌더 세션 탐침(probes)이 구운 env 는 그대로
    applyGlassEnv(m); if (changed) m.needsUpdate = true;
  }
}
// 유리 재질은 탐침 칸(60 m)마다 따로: 칸마다 다른 반사 envMap 을 받게 (probes.assign). 지을 때 건물 중심으로 정함
const PROBE_CELL = 60;
let glassAt: [number, number] | null = null;
function glassKey(k: string) { return glassAt ? `${k}|${Math.round(glassAt[0] / PROBE_CELL)},${Math.round(glassAt[1] / PROBE_CELL)}` : k; }
function newGlass(k: string, m: THREE.MeshPhysicalMaterial) {
  matCache.set(k, m); glassMats.push(m); if (glassEnv.tex) applyGlassEnv(m);
  if (glassAt) probes.assign(m, glassAt[0], glassAt[1]); // 구워지기 전엔 위 setReplicaGlassEnv env 그대로
  return m;
}
function glassMat(c: string) {
  const k = glassKey(`g|${c}`);
  const m = matCache.get(k) as THREE.MeshPhysicalMaterial | undefined;
  return m ?? newGlass(k, new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.25, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.25, vertexColors: true }));
}
/** 가게 유리: 안이 비쳐 보이게 반투명 (반사는 유리와 같은 환경광) */
function shopGlassMat(c: string) {
  const k = glassKey(`sg|${c}`);
  const m = matCache.get(k) as THREE.MeshPhysicalMaterial | undefined;
  return m ?? newGlass(k, new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.2, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.38, depthWrite: false }));
}
/** 가게 유리 너머 (사진 재질이 올 때까지 중립 어두운 면): 렌더 세션의 인테리어 매핑이 setReplicaInterior 로 갈아끼움.
 *  늘 자리표시 재질(interiorPlaceholder)로 지어 합치고, 훅이 오면/빠지면 이미 지은 메시의 재질만 바꿈 (소급) */
let interiorM: THREE.Material | null = null;
let interiorHook: ((i: number) => THREE.Material) | null = null;
const interiorMeshes = new Set<WeakRef<THREE.Mesh>>();
function interiorPlaceholder() {
  if (!interiorM) { interiorM = new THREE.MeshStandardMaterial({ color: '#3a3835', roughness: 0.9, metalness: 0 }); matCache.set('int', interiorM); }
  return interiorM;
}
function interiorNow() { return interiorHook ? interiorHook(0) : interiorPlaceholder(); }
function trackInterior(mesh: THREE.Mesh) { interiorMeshes.add(new WeakRef(mesh)); mesh.material = interiorNow(); }
export function setReplicaInterior(fn: ((i: number) => THREE.Material) | null) {
  interiorHook = fn;
  const mat = interiorNow();
  for (const r of interiorMeshes) { const m = r.deref(); if (!m) interiorMeshes.delete(r); else m.material = mat; }
}
function interiorMat(_i: number) { return interiorPlaceholder(); }
/** 창 아래 빗물 얼룩: ambientCG Leaking012A (CC0) 의 줄무늬를 알파로 — 사진에 얼룩이 보이는 면(facade.grime)에만 */
let grimeM: THREE.MeshStandardMaterial | null = null;
function grimeMat() {
  if (!grimeM) {
    const t = new THREE.TextureLoader().load('/textures/pbr/leaking_012a/streaks.jpg'); t.wrapS = t.wrapT = THREE.RepeatWrapping;
    grimeM = new THREE.MeshStandardMaterial({ color: '#2e2a26', alphaMap: t, transparent: true, opacity: 0.35, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 });
    matCache.set('grime', grimeM);
  }
  return grimeM;
}
function metalMat(c: string) {
  const k = `m|${c}`;
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: c, metalness: 0.6, roughness: 0.45 }); matCache.set(k, m); }
  return m;
}
function paintMat(c: string) {
  const k = `p|${c}`;
  let m = matCache.get(k);
  if (!m) { m = realSurface(c); matCache.set(k, m); }
  return m;
}
let roofM: THREE.Material | null = null;
let treeM: THREE.Material[] | null = null;
const roofMat = () => (roofM ??= pbrMaterial('concrete', 4, { tint: '#9a9a96', gray: 0.8, normalScale: 0.5 }));

// ── 기하 모으기 (재질마다)
class Bucket {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = []; seed: number[] = []; bay: number[] = [];
  /** 가게 안 판 (유리면에 한 장, uv 0..1): aSeed = 칸마다 0..1, aBay = 칸 너비·높이·깊이 (m) — 렌더 세션의 인테리어 매핑 셰이더용 */
  quadInt(a: number[], b: number[], c: number[], d: number[], n: number[], seed: number, bay: number[]) {
    this.quad(a, b, c, d, n);
    this.uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    for (let i = 0; i < 6; i++) { this.seed.push(seed); this.bay.push(bay[0], bay[1], bay[2]); }
  }
  /** 텍스처 붙는 사각형 (가게 안·얼룩): uv = 아래왼→위왼 순서의 [u0,v0,u1,v1] */
  quadUV(a: number[], b: number[], c: number[], d: number[], n: number[], [u0, v0, u1, v1]: number[]) {
    this.quad(a, b, c, d, n);
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  }
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], k = 1) {
    // a b c d = 아래왼, 아래오, 위오, 위왼 (바깥에서 볼 때 반시계)
    for (const p of [a, b, c, a, c, d]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(k, k, k); }
  }
  tri(a: number[], b: number[], c: number[], n: number[]) {
    for (const p of [a, b, c]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(1, 1, 1); }
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.seed.length) { g.setAttribute('aSeed', new THREE.Float32BufferAttribute(this.seed, 1)); g.setAttribute('aBay', new THREE.Float32BufferAttribute(this.bay, 3)); }
    return g;
  }
}

function inPoly(r: number[][], x: number, z: number) {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[j], [bx, bz] = r[i];
    if ((az > z) !== (bz > z) && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) ins = !ins;
  }
  return ins;
}
function toRing(pts: number[]) {
  const r: number[][] = [];
  for (let i = 0; i < pts.length; i += 2) r.push([pts[i], pts[i + 1]]);
  if (r.length > 2 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 0.01) r.pop();
  // 거의 같은 점·일직선 점 빼기
  const out: number[][] = [];
  for (let i = 0; i < r.length; i++) {
    const p = r[(i - 1 + r.length) % r.length], c = r[i], q = r[(i + 1) % r.length];
    if (Math.hypot(c[0] - p[0], c[1] - p[1]) < 0.05) continue;
    const cr = (c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0]);
    if (Math.abs(cr) / (Math.hypot(c[0] - p[0], c[1] - p[1]) * Math.hypot(q[0] - c[0], q[1] - c[1]) || 1) < 0.003) continue;
    out.push(c);
  }
  return out;
}
const area2 = (r: number[][]) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a; };
/** 안쪽으로 d m (변마다 평행 이동, 꼭짓점은 이웃 변 교점) */
function insetRing(r: number[][], d: number) {
  if (!d) return r;
  const sg = area2(r) > 0 ? 1 : -1; // x 동, z 남: area2>0 이면 화면에서 시계 → 안쪽 법선 = (-dz, dx)*sg
  const lines = r.map((p, i) => {
    const q = r[(i + 1) % r.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, dx = (q[0] - p[0]) / L, dz = (q[1] - p[1]) / L;
    const nx = -dz * sg, nz = dx * sg;
    return { px: p[0] + nx * d, pz: p[1] + nz * d, dx, dz };
  });
  return lines.map((l, i) => {
    const m = lines[(i - 1 + lines.length) % lines.length];
    const den = m.dx * l.dz - m.dz * l.dx;
    if (Math.abs(den) < 1e-6) return [l.px, l.pz];
    const t = ((l.px - m.px) * l.dz - (l.pz - m.pz) * l.dx) / den;
    return [m.px + m.dx * t, m.pz + m.dz * t];
  });
}
const bearingOf = (nx: number, nz: number) => ((Math.atan2(nx, -nz) * 180) / Math.PI + 360) % 360;
const angDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const inRange = (b: number, [lo, hi]: [number, number]) => (lo <= hi ? b >= lo && b <= hi : b >= lo || b <= hi);

interface Face { a: number[]; b: number[]; L: number; dx: number; dz: number; nx: number; nz: number; bearing: number; i: number }
function facesOf(r: number[][]): Face[] {
  return r.map((a, i) => {
    const b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
    let nx = dz, nz = -dx;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (inPoly(r, mx + nx * 0.05, mz + nz * 0.05)) { nx = -nx; nz = -nz; }
    // 면을 밖에서 볼 때 왼쪽→오른쪽이 a→b 가 되게 (오른쪽 = (nz, -nx))
    if (dx * nz + dz * -nx < 0) return { a: b, b: a, L, dx: -dx, dz: -dz, nx, nz, bearing: bearingOf(nx, nz), i };
    return { a, b, L, dx, dz, nx, nz, bearing: bearingOf(nx, nz), i };
  });
}

// ── 정밀 모델 (glb)
const gltfCache = new Map<string, Promise<THREE.Group>>();
const gltfLoader = new GLTFLoader();
function loadModel(url: string) {
  let p = gltfCache.get(url);
  if (!p) { p = gltfLoader.loadAsync(url).then((g) => { fitModel(g.scene); return g.scene; }); gltfCache.set(url, p); }
  return p;
}
/** glb 재질 이름(계열) → 이 파일의 재질 (색은 정점색 COLOR_0) */
function modelMat(name: string): THREE.Material {
  const k = `model|${name}`;
  let m = matCache.get(k);
  if (m) return m;
  if (name.startsWith('wall:ph:')) {
    const [id, ...opt] = name.slice(8).split('|');
    // 정점색 = 사진에서 잰 벽 색(선형) → 재질 색으로 사진 재질의 평균 밝기를 나눠 평균 albedo 가 잰 색이 되게 (무늬·줄눈은 그대로)
    const tOpt = opt.find((o) => /^t[\d.]+$/.test(o));      // '|t3.6' = texture repeat size in m (panel size from the photo)
    m = phWallMat(id, tOpt ? +tOpt.slice(1) : undefined, { tint: new THREE.Color(1, 1, 1).multiplyScalar(1 / (PH_MEAN[id] ?? 0.2)), gray: 1, rot90: opt.includes('r90'), rot45: opt.includes('r45'), vc: true });
  } else if (name.startsWith('wall:')) m = wallMat({ mat: name.slice(5).split('|')[0] as PbrName });
  else if (name === 'paint' || name === 'dark') { m = realSurface('#ffffff'); (m as THREE.MeshStandardMaterial).vertexColors = true; }
  else if (name === 'glass') m = modelGlassMat();
  else if (name === 'shopglass') m = modelShopGlassMat();
  else if (name === 'frame') m = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.6, roughness: 0.45, vertexColors: true });
  else if (name === 'light') m = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, toneMapped: true });
  else if (name === 'interior') m = interiorPlaceholder();
  else m = paintMat('#808080');
  if (name !== 'glass' && name !== 'shopglass' && name !== 'interior') matCache.set(k, m);
  return m;
}
/** 정밀 모델 창·커튼월 유리: 반사 + 안쪽(interior 면)이 조금 비침 (불투명 거울이면 뒤의 interior 가 안 보임, 2026-12-11) */
function modelGlassMat() {
  const k = glassKey('mg');
  const m = matCache.get(k) as THREE.MeshPhysicalMaterial | undefined;
  return m ?? newGlass(k, new THREE.MeshPhysicalMaterial({ color: '#ffffff', metalness: 0.15, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.1,
    transparent: true, opacity: 0.72, depthWrite: false, vertexColors: true }));
}
/** 정밀 모델 가게 유리 (slot shopglass): 매장 안이 보이게 맑은 유리 (반사는 같은 환경광) */
function modelShopGlassMat() {
  const k = glassKey('msg');
  const m = matCache.get(k) as THREE.MeshPhysicalMaterial | undefined;
  return m ?? newGlass(k, new THREE.MeshPhysicalMaterial({ color: '#ffffff', metalness: 0.1, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 0.9,
    transparent: true, opacity: 0.22, depthWrite: false, vertexColors: true }));
}
function fitModel(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = (mesh.material as THREE.Material).name || '';
    if (name.startsWith('sign:')) {   // 간판 (scripts/seoul/bld): glb 안 그림(텍스처)을 그대로 씀 — 재질을 바꾸지 않음
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.geometry.userData.shared = true;
      return;
    }
    (mesh.material as THREE.Material).dispose();
    if (name === 'interior') {
      // interior.ts 약속: aBay = (폭, 높이, 깊이) = TEXCOORD_1.xy + TEXCOORD_2.x, aSeed = TEXCOORD_2.y
      const g = mesh.geometry, a = g.getAttribute('uv1'), b = g.getAttribute('uv2'), n = g.getAttribute('position').count;
      const bay = new Float32Array(n * 3), seed = new Float32Array(n);
      // glTF(Blender) 내보내기는 UV 의 V 를 1 − v 로 뒤집음 → 되돌림 (안 되돌리면 방 높이가 음수: 2026-12-11)
      for (let i = 0; i < n; i++) { bay[i * 3] = a ? a.getX(i) : 3; bay[i * 3 + 1] = a ? 1 - a.getY(i) : 3; bay[i * 3 + 2] = b ? b.getX(i) : 4; seed[i] = b ? 1 - b.getY(i) : 0.5; }
      g.setAttribute('aBay', new THREE.BufferAttribute(bay, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
      const uv0 = g.getAttribute('uv');   // 같은 뒤집힘: 방의 v 는 위로 (interior.ts 약속)
      if (uv0 && !g.userData.ivFlipped) { for (let i = 0; i < uv0.count; i++) uv0.setY(i, 1 - uv0.getY(i)); uv0.needsUpdate = true; g.userData.ivFlipped = true; }
      trackInterior(mesh);
    } else mesh.material = modelMat(name);
    mesh.castShadow = name !== 'interior' && name !== 'light' && name !== 'glass' && name !== 'shopglass'; mesh.receiveShadow = true;
    mesh.geometry.userData.shared = true;   // 칸을 버릴 때 지우지 않음 (모델은 url 마다 한 번 읽어 복제해 씀)
  });
}
function modelObject(spec: BuildingSpec, base: number) {
  const md = spec.model!;
  const lod = new THREE.LOD();
  lod.position.set(spec.key[0], base, spec.key[1]);
  lod.name = `replica-model:${spec.id}`;
  const add = (url: string, d: number) => loadModel(url).then((sc) => { const c = sc.clone(true); lod.addLevel(c, d); c.updateMatrixWorld(true); }).catch((e) => console.warn('replica model', url, e));
  add(md.url, 0);
  if (md.lod1) add(md.lod1, md.lodDist ?? 180);
  lod.updateMatrix();
  return lod;
}

export interface BuiltBuilding { meshes: THREE.Object3D[]; mats: THREE.Material[]; texs: THREE.Texture[] }

/** spec 건물 하나 짓기 (base = 바닥 높이 y, pts = OSM 바닥) */
export function buildSpecBuilding(spec: BuildingSpec, pts: number[] | null, base: number, osmH: number): BuiltBuilding {
  const ringAll = spec.footprint ?? (pts ? toRing(pts) : []);
  glassAt = ringAll.length ? [ringAll.reduce((a, p) => a + p[0], 0) / ringAll.length, ringAll.reduce((a, p) => a + p[1], 0) / ringAll.length] : null;
  const buckets = new Map<THREE.Material, Bucket>();
  const B = (m: THREE.Material) => { let b = buckets.get(m); if (!b) { b = new Bucket(); buckets.set(m, b); } return b; };
  const masses = spec.masses ?? [{ to: osmH, facade: { type: 'punched' } as FacadeSpec }];
  const massFaces: Face[][] = [];
  const extra: THREE.Object3D[] = [];
  let seed = Math.abs(Math.round(spec.key[0] * 7 + spec.key[1] * 13)) % 9973 + 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  for (const ms of masses) {
    const ring = insetRing(ms.ring ? ms.ring : ringAll, ms.inset ?? 0);
    const faces = facesOf(ring);
    massFaces.push(faces);
    if (spec.model) continue;     // 정밀 모델: 덩어리는 간판·얼룩 면으로만
    const y0 = base + (ms.from ?? 0), y1 = base + ms.to;
    const fsOf = (f: Face) => ms.edges?.[String(f.i)] ?? ms.faces?.find((q) => inRange(f.bearing, q.bearing))?.facade ?? ms.facade;
    // 볼록한 세로 모서리 3 cm 모따기 (실제 외장 모서리처럼 빛을 받는 선; 면 끝을 3 cm 당기고 그 사이에 비스듬한 띠)
    const nR = ring.length, sg = area2(ring) > 0 ? 1 : -1;
    const convex = ring.map((p, k) => {
      const a = ring[(k - 1 + nR) % nR], c = ring[(k + 1) % nR];
      return ((p[0] - a[0]) * (c[1] - p[1]) - (p[1] - a[1]) * (c[0] - p[0])) * sg > 0;
    });
    const BEV = 0.03;
    for (const f of faces) {
      const ia = f.a === ring[f.i] ? f.i : (f.i + 1) % nR, ib = ia === f.i ? (f.i + 1) % nR : f.i;
      const ok = f.L > 1, ta = ok && convex[ia] ? BEV : 0, tb = ok && convex[ib] ? BEV : 0;
      const g = { ...f, a: [f.a[0] + f.dx * ta, f.a[1] + f.dz * ta], b: [f.b[0] - f.dx * tb, f.b[1] - f.dz * tb], L: f.L - ta - tb };
      buildFace(g, y0, y1, fsOf(f), (ms.from ?? 0) === 0);
    }
    for (let k = 0; k < nR; k++) {
      if (!convex[k]) continue;
      const P = ring[k], A0 = ring[(k - 1 + nR) % nR], C0 = ring[(k + 1) % nR];
      const l1 = Math.hypot(P[0] - A0[0], P[1] - A0[1]), l2 = Math.hypot(C0[0] - P[0], C0[1] - P[1]);
      if (l1 <= 1 || l2 <= 1) continue;
      const A = [P[0] - ((P[0] - A0[0]) / l1) * BEV, P[1] - ((P[1] - A0[1]) / l1) * BEV], Cc = [P[0] + ((C0[0] - P[0]) / l2) * BEV, P[1] + ((C0[1] - P[1]) / l2) * BEV];
      let nx = P[0] - (A[0] + Cc[0]) / 2, nz = P[1] - (A[1] + Cc[1]) / 2; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
      const [Lp, Rp] = (Cc[0] - A[0]) * nz + (Cc[1] - A[1]) * -nx > 0 ? [A, Cc] : [Cc, A];
      const fe = faces.find((q) => q.i === (k - 1 + nR) % nR) ?? faces[0], fs = fsOf(fe);
      const bk = B(fs.type === 'curtain' ? metalMat(fs.frame ?? '#3c4146') : wallMat(fs.wall));
      bk.quad([Lp[0], y0, Lp[1]], [Rp[0], y0, Rp[1]], [Rp[0], y1, Rp[1]], [Lp[0], y1, Lp[1]], [nx, 0, nz]);
    }
    // 톱니 옥상 테두리 (사진의 요철 그대로: 테두리를 따라 이 w, 틈 gap, 두께 0.8 m)
    if (ms.roof?.merlons) {
      const mr = ms.roof.merlons, wb = B(wallMat(mr.wall ?? ms.facade.wall));
      for (const f of faces) {
        const n = Math.max(1, Math.floor((f.L + mr.gap) / (mr.w + mr.gap))), step = f.L / n;
        for (let i = 0; i < n; i++) {
          const u0 = i * step + (step - mr.w) / 2, u1 = u0 + mr.w, ya = y1, yb = y1 + mr.h, t = 0.8;
          const Q = (u: number, y: number, off: number) => [f.a[0] + f.dx * u + f.nx * off, y, f.a[1] + f.dz * u + f.nz * off];
          wb.quad(Q(u0, ya, 0), Q(u1, ya, 0), Q(u1, yb, 0), Q(u0, yb, 0), [f.nx, 0, f.nz]);
          wb.quad(Q(u1, ya, -t), Q(u0, ya, -t), Q(u0, yb, -t), Q(u1, yb, -t), [-f.nx, 0, -f.nz]);
          wb.quad(Q(u0, ya, -t), Q(u0, ya, 0), Q(u0, yb, 0), Q(u0, yb, -t), [-f.dx, 0, -f.dz]);
          wb.quad(Q(u1, ya, 0), Q(u1, ya, -t), Q(u1, yb, -t), Q(u1, yb, 0), [f.dx, 0, f.dz]);
          wb.quad(Q(u0, yb, 0), Q(u1, yb, 0), Q(u1, yb, -t), Q(u0, yb, -t), [0, 1, 0]);
        }
      }
    }
    // 옥상 정원 (사진에 나무가 보이는 곳만)
    if (ms.roof?.plants) {
      const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
      const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
      const im = new THREE.InstancedMesh(treeGeo(3), (treeM ??= treeMaterials()), ms.roof.plants);
      const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = ms.roof.scale ?? 0.8;
      let k = 0;
      for (let t = 0; t < ms.roof.plants * 20 && k < ms.roof.plants; t++) {
        const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
        if (!inPoly(insetRing(ring, 1.2), x, z)) continue;
        const s1 = sc * (0.75 + rnd() * 0.5);
        im.setMatrixAt(k++, mtx.compose(new THREE.Vector3(x, y1, z), q.setFromAxisAngle(up, rnd() * 6.28), new THREE.Vector3(s1, s1, s1)));
      }
      im.count = k; im.castShadow = true; im.receiveShadow = true;
      extra.push(im);
    }
    // 옥상 설비 (사진에 보이는 것만)
    for (const it of ms.roof?.items ?? []) {
      const bk = B(paintMat(it.color ?? (it.t === 'mast' ? '#6d7072' : '#a9aba8')));
      const w = it.t === 'mast' ? 0.12 : it.w ?? 2, d = it.t === 'mast' ? 0.12 : it.d ?? 2, a = ((it.ry ?? 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
      const P = (u: number, y: number, v: number) => [it.x + u * ca - v * sa, y, it.z + u * sa + v * ca];
      const ya = y1, yb = y1 + it.h, hu = w / 2, hv = d / 2;
      const c = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]];
      for (let i = 0; i < 4; i++) {
        const [u0, v0] = c[i], [u1, v1] = c[(i + 1) % 4], nx = (v1 - v0), nz = -(u1 - u0), L = Math.hypot(nx, nz) || 1;
        const n = [(nx * ca - nz * sa) / L, 0, (nx * sa + nz * ca) / L];
        bk.quad(P(u0, ya, v0), P(u1, ya, v1), P(u1, yb, v1), P(u0, yb, v0), n);
      }
      bk.quad(P(-hu, yb, -hv), P(-hu, yb, hv), P(hu, yb, hv), P(hu, yb, -hv), [0, 1, 0]);
    }
    if (ms.roof?.rail) {
      const rh = ms.roof.rail, rk = B(paintMat('#8a8d8f')), rr = insetRing(ring, 0.25);
      for (const f of facesOf(rr)) {
        const Q = (u: number, y: number, off: number) => [f.a[0] + f.dx * u + f.nx * off, y, f.a[1] + f.dz * u + f.nz * off];
        for (const yy of [y1 + rh * 0.5, y1 + rh]) {
          rk.quad(Q(0, yy - 0.05, 0), Q(f.L, yy - 0.05, 0), Q(f.L, yy, 0), Q(0, yy, 0), [f.nx, 0, f.nz]);
          rk.quad(Q(f.L, yy - 0.05, 0), Q(0, yy - 0.05, 0), Q(0, yy, 0), Q(f.L, yy, 0), [-f.nx, 0, -f.nz]);
        }
        for (let u = 0; u <= f.L; u += 1.8) {
          rk.quad(Q(u - 0.03, y1, 0), Q(u + 0.03, y1, 0), Q(u + 0.03, y1 + rh, 0), Q(u - 0.03, y1 + rh, 0), [f.nx, 0, f.nz]);
          rk.quad(Q(u + 0.03, y1, 0), Q(u - 0.03, y1, 0), Q(u - 0.03, y1 + rh, 0), Q(u + 0.03, y1 + rh, 0), [-f.nx, 0, -f.nz]);
        }
      }
    }
    // 지붕 (+ 난간벽 윗면)
    const contour = ring.map((p) => new THREE.Vector2(p[0], p[1]));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const rb = B(roofMat());
    const up = [0, 1, 0];
    for (const [i, j, k] of tris) {
      const a = [ring[i][0], y1, ring[i][1]], b = [ring[j][0], y1, ring[j][1]], c = [ring[k][0], y1, ring[k][1]];
      // 위에서 보이게 (반시계)
      const cr = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
      if (cr < 0) rb.tri(a, b, c, up); else rb.tri(a, c, b, up);
    }
    // 띄운 덩이(from > 0, 사진의 처마·내민 층)의 밑면: 아래에서 보이게, 벽 재질
    if ((ms.from ?? 0) > 0) {
      const sb = B(wallMat(ms.soffit ?? ms.facade.wall)), dn = [0, -1, 0];
      const under = (r: number[][], y: number, t: number[][]) => {
        for (const [i, j, k] of t) {
          const a = [r[i][0], y, r[i][1]], b = [r[j][0], y, r[j][1]], c = [r[k][0], y, r[k][1]];
          const cr = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
          if (cr < 0) sb.tri(a, c, b, dn); else sb.tri(a, b, c, dn);
        }
      };
      if (ms.lip && ms.lip > 0) {
        // 테두리 띠 밑면 (y0) + 안쪽 벽 (y0 → y0+lip) + 들어간 밑면 (y0+lip)
        const inner = insetRing(ring, 0.3), hole = inner.map((p) => new THREE.Vector2(p[0], p[1]));
        const all = [...ring, ...inner];
        under(all, y0, THREE.ShapeUtils.triangulateShape(contour, [hole]));
        under(inner, y0 + ms.lip, THREE.ShapeUtils.triangulateShape(hole, []));
        const fb = B(wallMat(ms.soffit ?? ms.facade.wall));
        for (const f of facesOf(inner)) {
          const Q = (u: number, y: number) => [f.a[0] + f.dx * u, y, f.a[1] + f.dz * u];
          fb.quad(Q(f.L, y0), Q(0, y0), Q(0, y0 + ms.lip), Q(f.L, y0 + ms.lip), [-f.nx, 0, -f.nz]);
        }
      } else under(ring, y0, tris);
    }
  }

  function buildFace(f: Face, y0: number, y1: number, fs: FacadeSpec, atGround: boolean) {
    if (fs.parts?.some((p) => p.sTop)) {
      const fh = fs.floorH ?? 3.4, n = Math.max(1, Math.round((y1 - y0) / fh));
      for (let k = 0; k < n; k++) {
        const ya = y0 + ((y1 - y0) * k) / n, yb = y0 + ((y1 - y0) * (k + 1)) / n, t = (k + 0.5) / n;
        const parts = fs.parts!.map((p) => ({ s: [p.s[0] + ((p.sTop ?? p.s)[0] - p.s[0]) * t, p.s[1] + ((p.sTop ?? p.s)[1] - p.s[1]) * t] as [number, number], facade: { ...p.facade, floorH: yb - ya } }));
        buildFace(f, ya, yb, { ...fs, floorH: yb - ya, ground: undefined, parts }, false);
      }
      return;
    }
    if (fs.parts?.length) {
      const cuts: { s0: number; s1: number; fs: FacadeSpec }[] = [];
      let at = 0;
      for (const p of [...fs.parts].sort((a, b) => a.s[0] - b.s[0])) {
        if (p.s[0] > at + 1e-3) cuts.push({ s0: at, s1: p.s[0], fs: { ...fs, parts: undefined } });
        cuts.push({ s0: p.s[0], s1: p.s[1], fs: p.facade }); at = p.s[1];
      }
      if (at < 1 - 1e-3) cuts.push({ s0: at, s1: 1, fs: { ...fs, parts: undefined } });
      for (const c of cuts) {
        const a = [f.a[0] + f.dx * f.L * c.s0, f.a[1] + f.dz * f.L * c.s0], b = [f.a[0] + f.dx * f.L * c.s1, f.a[1] + f.dz * f.L * c.s1];
        buildFace({ ...f, a, b, L: f.L * (c.s1 - c.s0) }, y0, y1, c.fs, atGround);
      }
      return;
    }
    if (fs.boxes) addBoxes(f, y0, y1, fs, atGround);
    const P = (u: number, y: number, off = 0) => [f.a[0] + f.dx * u + f.nx * off, y, f.a[1] + f.dz * u + f.nz * off];
    const N = [f.nx, 0, f.nz];
    const wall = B(wallMat(fs.wall));
    const rect = (bk: Bucket, u0: number, u1: number, ya: number, yb: number, off = 0, k = 1) => {
      if (u1 - u0 < 1e-3 || yb - ya < 1e-3) return;
      bk.quad(P(u0, ya, off), P(u1, ya, off), P(u1, yb, off), P(u0, yb, off), N, k);
    };
    // 상자 (멀리언·기둥): 면 앞으로 dep 만큼
    const box = (bk: Bucket, u0: number, u1: number, ya: number, yb: number, dep: number) => {
      rect(bk, u0, u1, ya, yb, dep);
      const L = [-f.dx, 0, -f.dz], R = [f.dx, 0, f.dz];
      bk.quad(P(u0, ya, 0), P(u0, ya, dep), P(u0, yb, dep), P(u0, yb, 0), L);
      bk.quad(P(u1, ya, dep), P(u1, ya, 0), P(u1, yb, 0), P(u1, yb, dep), R);
      bk.quad(P(u0, yb, dep), P(u1, yb, dep), P(u1, yb, 0), P(u0, yb, 0), [0, 1, 0]);
      bk.quad(P(u0, ya, 0), P(u1, ya, 0), P(u1, ya, dep), P(u0, ya, dep), [0, -1, 0]);
    };
    // 들어간 창: 유리(뒤로 dep) + 옆·위·아래 벽 두께
    const hole = (gb: Bucket, wb: Bucket, u0: number, u1: number, ya: number, yb: number, dep: number, k: number) => {
      rect(gb, u0, u1, ya, yb, -dep, k);
      wb.quad(P(u0, ya, 0), P(u0, ya, -dep), P(u0, yb, -dep), P(u0, yb, 0), [f.dx, 0, f.dz]);
      wb.quad(P(u1, ya, -dep), P(u1, ya, 0), P(u1, yb, 0), P(u1, yb, -dep), [-f.dx, 0, -f.dz]);
      wb.quad(P(u0, yb, -dep), P(u1, yb, -dep), P(u1, yb, 0), P(u0, yb, 0), [0, -1, 0]);
      wb.quad(P(u0, ya, 0), P(u1, ya, 0), P(u1, ya, -dep), P(u0, ya, -dep), [0, 1, 0]);
    };
    const nBays = (L: number, bay: number) => Math.max(1, Math.round(L / bay));
    let yStart = y0;
    // 1층 가게
    if (atGround && fs.ground) {
      const g = fs.ground, gh = y0 + g.h;
      if (g.type === 'solid') rect(B(wallMat(g.wall ?? fs.wall)), 0, f.L, y0, gh);
      else {
        const band = g.band ?? 0, frame = B(metalMat(g.frame ?? '#3a3c40')), gl = B(shopGlassMat(g.glass ?? '#3d4a52'));
        const n = nBays(f.L, g.bay ?? 3.2), bw = f.L / n;
        if (band > 0) box(B(paintMat(g.bandColor ?? '#2c2e33')), 0, f.L, gh - band, gh, 0.12);
        const pw = g.post ?? 0.12, post = g.postColor ? B(paintMat(g.postColor)) : frame, pd = pw > 0.3 ? 0.25 : 0.06;
        for (let i = 0; i < n; i++) {
          const u0 = i * bw, u1 = u0 + bw;
          box(post, u0, u0 + pw, y0, gh - band, pd);
          const dep = 0.12 + (pw > 0.3 ? 0.4 : 0), ya = y0 + 0.05, yb = gh - band, D = dep + 3.5, ua = u0 + pw;
          hole(gl, frame, ua, u1, ya, yb, dep, 0.85 + rnd() * 0.25);
          // 유리 너머 가게 안: 뒷벽(진열) + 천장 + 바닥 + 옆벽
          // 유리 바로 뒤 한 장 (방은 렌더 세션의 인테리어 매핑이 그 뒤로 3.5 m 그려냄)
          B(interiorMat(0)).quadInt(P(ua, y0, -dep - 0.02), P(u1, y0, -dep - 0.02), P(u1, yb, -dep - 0.02), P(ua, yb, -dep - 0.02), N, rnd(), [u1 - ua, yb - y0, D - dep]);
        }
        box(post, f.L - pw, f.L, y0, gh - band, pd);
      }
      yStart = gh;
    }
    if (y1 - yStart < 0.05) return;
    const fh = fs.floorH ?? 3.4;
    const floors = Math.max(1, Math.floor((y1 - yStart) / fh + 0.2));
    const top = Math.min(y1, yStart + floors * fh);
    if (fs.type === 'solid') { rect(wall, 0, f.L, yStart, y1); return; }
    if (fs.type === 'curtain' || fs.type === 'grid') {
      // 유리 커튼월: 판마다 살짝 다른 밝기, 멀리언(세로)·층 띠(가로)
      const gl = B(glassMat(fs.glass ?? '#5b7383')), fr = B(metalMat(fs.frame ?? '#8d939a'));
      const n = nBays(f.L, fs.bay ?? 1.5), bw = f.L / n, mw = fs.mullion ?? 0.08, fin = fs.fin ?? 0.08;
      const sp = fs.spandrel ?? 0, spb = sp > 0 ? B(fs.type === 'grid' ? wallMat(fs.wall) : paintMat(fs.spandrelColor ?? '#3e4850')) : null;
      for (let k = 0; k < floors; k++) {
        const ya = yStart + k * fh, yb = Math.min(top, ya + fh);
        for (let i = 0; i < n; i++) rect(gl, i * bw, (i + 1) * bw, ya + sp, yb, fs.type === 'grid' ? -0.15 : 0, 0.8 + rnd() * 0.35);
        if (spb) rect(spb, 0, f.L, ya, ya + sp, fs.type === 'grid' ? 0 : 0.01);
        box(fr, 0, f.L, ya - mw / 2, ya + mw / 2, fin);
      }
      for (let i = 0; i <= n; i++) box(fs.type === 'grid' && fs.wall ? B(wallMat(fs.wall)) : fr, Math.max(0, i * bw - mw / 2), Math.min(f.L, i * bw + mw / 2), yStart, top, fin);
      if (y1 > top + 0.02) rect(spb ?? wall, 0, f.L, top, y1);
      return;
    }
    // punched: 벽 + 창 구멍
    const [ww, wh] = fs.win ?? [1.6, 1.6], sill = fs.sill ?? 0.9, margin = fs.margin ?? 0.4;
    const usable = f.L - 2 * margin;
    const n = Math.max(0, Math.floor(usable / (fs.bay ?? 2.4) + 0.3));
    const bw = n ? usable / n : 0, w = Math.min(ww, bw - 0.25);
    const gl = B(glassMat(fs.glass ?? '#4a5660')), sillB = B(paintMat('#b9b6ae')), grimeB = B(grimeMat());
    for (let k = 0; k < floors; k++) {
      const ya = yStart + k * fh, yb = Math.min(top, ya + fh), wa = ya + sill, wb = Math.min(yb - 0.1, wa + wh);
      if (!n || w < 0.3 || wb - wa < 0.3) { rect(wall, 0, f.L, ya, yb); continue; }
      rect(wall, 0, f.L, ya, wa); rect(wall, 0, f.L, wb, yb);
      let u = 0;
      for (let i = 0; i < n; i++) {
        const w2 = fs.win2 ? Math.min(fs.win2[0], Math.max(0, bw - w - 0.55)) : 0, gap = w2 > 0.15 ? 0.3 : 0;
        const c = margin + (i + 0.5) * bw, u0 = c - (w + gap + w2) / 2, u1 = u0 + w;
        rect(wall, u, u0, wa, wb); hole(gl, wall, u0, u1, wa, wb, 0.18, 0.75 + rnd() * 0.4); u = u1;
        box(sillB, u0 - 0.05, u1 + 0.05, wa - 0.07, wa, 0.07); // 창턱
        if (gap) {
          const v0 = u1 + gap, v1 = v0 + w2, h2 = Math.min(wb - wa, fs.win2![1]), vb = wa + h2;
          rect(wall, u, v0, wa, wb);
          hole(B(glassMat(fs.win2![2] ?? fs.glass ?? '#4a5660')), wall, v0, v1, wa, vb, 0.18, 0.6 + rnd() * 0.3);
          if (vb < wb - 0.01) rect(wall, v0, v1, vb, wb);
          u = v1;
        }
        const gL = 0.4 + rnd() * 0.9; if (fs.grime) grimeB.quadUV(P(u0 + 0.05, wa - 0.07 - gL, 0.012), P(u1 - 0.05, wa - 0.07 - gL, 0.012), P(u1 - 0.05, wa - 0.07, 0.012), P(u0 + 0.05, wa - 0.07, 0.012), N, [rnd(), 0, rnd() + 0.5, 1]);
      }
      rect(wall, u, f.L, wa, wb);
    }
    if (fs.pilaster && n) {
      const [pw, pd, pc] = fs.pilaster, pb = B(paintMat(pc));
      for (let i = 0; i <= n; i++) { const c = margin + i * bw; box(pb, Math.max(0, c - pw / 2), Math.min(f.L, c + pw / 2), yStart, top, pd); }
    }
    if (y1 > top + 0.02) rect(wall, 0, f.L, top, y1);
  }

  /** 상자 발코니: 칸마다 앞으로 d 만큼 나온 상자 (앞면 창 + 벽 테두리) */
  function addBoxes(f: Face, y0: number, y1: number, fs: FacadeSpec, atGround: boolean) {
    const bx = fs.boxes!, fh = fs.floorH ?? 3.4, gh = atGround && fs.ground ? fs.ground.h : 0;
    const nB = Math.max(1, Math.round(f.L / (fs.bay ?? 2.4))), bw = f.L / nB, w = bw * bx.w;
    const floors = Math.floor((y1 - y0 - gh) / fh);
    const wb = B(wallMat(bx.wall ?? fs.wall)), gb = B(glassMat(bx.glass ?? fs.glass ?? '#3a4248'));
    const P = (u: number, y: number, off: number) => [f.a[0] + f.dx * u + f.nx * off, y, f.a[1] + f.dz * u + f.nz * off];
    const N = [f.nx, 0, f.nz], d = bx.d;
    for (let k = 1; k < floors; k++) for (let i = 0; i < nB; i++) {
      const on = bx.pattern === 'diag' ? (i + k) % 3 === 0 : rnd() < (bx.fill ?? 0.4);
      if (!on) continue;
      const u0 = i * bw + (bw - w) / 2, u1 = u0 + w, ya = y0 + gh + k * fh, yb = ya + fh * 0.97;
      // 앞면: 테두리 벽 + 가운데 유리
      const fr = 0.18;
      wb.quad(P(u0, ya, d), P(u1, ya, d), P(u1, ya + fr, d), P(u0, ya + fr, d), N);
      wb.quad(P(u0, yb - fr, d), P(u1, yb - fr, d), P(u1, yb, d), P(u0, yb, d), N);
      wb.quad(P(u0, ya + fr, d), P(u0 + fr, ya + fr, d), P(u0 + fr, yb - fr, d), P(u0, yb - fr, d), N);
      wb.quad(P(u1 - fr, ya + fr, d), P(u1, ya + fr, d), P(u1, yb - fr, d), P(u1 - fr, yb - fr, d), N);
      gb.quad(P(u0 + fr, ya + fr, d - 0.08), P(u1 - fr, ya + fr, d - 0.08), P(u1 - fr, yb - fr, d - 0.08), P(u0 + fr, yb - fr, d - 0.08), N, 0.7 + rnd() * 0.4);
      // 옆·위·아래
      wb.quad(P(u0, ya, 0), P(u0, ya, d), P(u0, yb, d), P(u0, yb, 0), [-f.dx, 0, -f.dz]);
      wb.quad(P(u1, ya, d), P(u1, ya, 0), P(u1, yb, 0), P(u1, yb, d), [f.dx, 0, f.dz]);
      wb.quad(P(u0, yb, d), P(u1, yb, d), P(u1, yb, 0), P(u0, yb, 0), [0, 1, 0]);
      wb.quad(P(u0, ya, 0), P(u1, ya, 0), P(u1, ya, d), P(u0, ya, d), [0, -1, 0]);
    }
  }

  // 간판 (?signs=1: 예전 간판은 oldSigns 에 모아 replicaSigns 가 새 패러디 간판으로 바꿈 — 기본은 예전 그대로)
  const texs: THREE.Texture[] = [];
  const oldSigns: THREE.Object3D[] = [];
  const signOut = SIGNS_ON ? oldSigns : extra;
  for (const s of spec.signs ?? []) {
    const faces = massFaces[s.mass ?? 0];
    if (!faces?.length) continue;
    let f = faces[0];
    for (const q of faces) if (angDiff(q.bearing, s.face) - q.L * 0.02 < angDiff(f.bearing, s.face) - f.L * 0.02) f = q;
    const u = s.s * f.L, y = base + s.y;
    const tex = signTexture(s); texs.push(tex);
    const d = s.d ?? (s.style === 'letters' ? 0.03 : 0.15);
    const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: s.style === 'letters', alphaTest: s.style === 'letters' ? 0.4 : 0, roughness: s.style === 'screen' ? 0.3 : 0.55, metalness: 0, emissive: s.style === 'screen' ? '#ffffff' : '#000000', emissiveMap: s.style === 'screen' ? tex : null, emissiveIntensity: s.style === 'screen' ? 1.1 : 0 });
    if (s.style === 'awning') {
      // 차양: 벽에서 d 만큼 비스듬히 내려온 천 (위 끝 y+h, 아래 끝 y)
      const dd = s.d ?? 1.0, geo = new THREE.BoxGeometry(s.w, 0.05, Math.hypot(dd, s.h));
      const m = new THREE.Mesh(geo, paintMat(s.bg ?? '#1aa0a8'));
      const cx = f.a[0] + f.dx * u + f.nx * dd / 2, cz = f.a[1] + f.dz * u + f.nz * dd / 2;
      m.position.set(cx, y + s.h / 2, cz);
      m.rotation.order = 'YXZ'; m.rotation.y = Math.atan2(f.nx, f.nz); m.rotation.x = Math.atan2(s.h, dd);
      m.castShadow = true; signOut.push(m);
      tex.dispose(); continue;
    }
    if (s.style === 'blade') {
      // 벽에서 직각으로: 판의 면은 면 방향(dx,dz) 쪽을 봄
      const geo = new THREE.BoxGeometry(s.w, s.h, 0.2);
      const side = paintMat(s.bg ?? '#ffffff');
      const m = new THREE.Mesh(geo, [side, side, side, side, mat, mat]);
      m.position.set(f.a[0] + f.dx * u + f.nx * (0.25 + s.w / 2), y + s.h / 2, f.a[1] + f.dz * u + f.nz * (0.25 + s.w / 2));
      m.rotation.y = Math.atan2(f.dx, f.dz);
      m.castShadow = true; signOut.push(m);
      continue;
    }
    const geo = s.style === 'letters' ? new THREE.PlaneGeometry(s.w, s.h) : new THREE.BoxGeometry(s.w, s.h, d);
    const side = paintMat(s.style === 'screen' ? '#202226' : (s.bg ?? '#dddddd'));
    const m = new THREE.Mesh(geo, s.style === 'letters' ? mat : [side, side, side, side, mat, side]);
    const off = d / 2 + 0.02 + (s.out ?? 0);
    m.position.set(f.a[0] + f.dx * u + f.nx * off, y + s.h / 2, f.a[1] + f.dz * u + f.nz * off);
    m.rotation.y = Math.atan2(f.nx, f.nz);
    m.castShadow = s.style !== 'letters';
    signOut.push(m);
  }

  if (SIGNS_ON) {
    const pick = (mass: number, face: number, faceI?: number) => {
      const faces = massFaces[mass];
      if (!faces?.length) return null;
      // exact face when the sign data names it (a stepped facade has several faces with the same bearing)
      if (faceI != null && faces[faceI] && angDiff(faces[faceI].bearing, face) < 20) return faces[faceI];
      let f = faces[0];
      for (const q of faces) if (angDiff(q.bearing, face) - q.L * 0.02 < angDiff(f.bearing, face) - f.L * 0.02) f = q;
      return f;
    };
    extra.push(replicaSignsObject(spec.id, pick, base, oldSigns));
  }
  if (spec.model) extra.push(modelObject(spec, base));

  // 벽 얼룩 → 세계 좌표 데칼 (면 가운데, 법선 = 면 바깥)
  const dl: DecalSpec[] = [];
  for (const st of spec.stains ?? []) {
    const faces = massFaces[st.mass ?? 0];
    if (!faces?.length) continue;
    let f = faces[0];
    for (const q of faces) if (angDiff(q.bearing, st.face) - q.L * 0.02 < angDiff(f.bearing, st.face) - f.L * 0.02) f = q;
    const u = st.s * f.L;
    dl.push({ kind: st.kind, x: f.a[0] + f.dx * u, z: f.a[1] + f.dz * u, y: base + st.y + st.h / 2, w: st.w, h: st.h, normal: [f.nx, 0, f.nz], strength: st.strength, src: `${spec.id} ${st.src}` });
  }
  if (dl.length) decalsById.set(spec.id, dl); else decalsById.delete(spec.id);

  const meshes: THREE.Object3D[] = [];
  for (const [m, b] of buckets) {
    if (!b.pos.length) continue;
    const mesh = new THREE.Mesh(b.geo(), m);
    mesh.castShadow = m !== roofM; mesh.receiveShadow = true;
    if (m === interiorM) trackInterior(mesh);
    meshes.push(mesh);
  }
  glassAt = null;
  const mats: THREE.Material[] = [];
  for (const o of extra) { if ((o as THREE.InstancedMesh).isInstancedMesh || !(o as THREE.Mesh).isMesh) continue; const ms = (o as THREE.Mesh).material; for (const x of Array.isArray(ms) ? ms : [ms]) if (!cachedSet().has(x)) mats.push(x); }
  meshes.push(...extra);
  return { meshes, mats: [...new Set(mats)], texs };
}
const cachedSet = () => new Set<THREE.Material>(matCache.values());

/** 여러 건물을 재질마다 합침 (칸 그룹에 넣을 것) — 기하는 그룹을 버릴 때 같이, 간판 재질·그림은 mats/texs 로 넘겨 버림 */
const IDENT = new THREE.Matrix4();
export function mergeBuilt(list: BuiltBuilding[]) {
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const cached = cachedSet();
  const objects: THREE.Object3D[] = [];
  for (const b of list) for (const o of b.meshes) {
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material) && (cached.has(m.material) || m.material === roofM)) {
      const arr = byMat.get(m.material) ?? [];
      m.updateMatrix();
      if (!m.matrix.equals(IDENT)) m.geometry.applyMatrix4(m.matrix);
      arr.push(m.geometry); byMat.set(m.material, arr);
    } else objects.push(o);
  }
  for (const [mat, geos] of byMat) {
    const g = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    if (geos.length > 1) geos.forEach((x) => x.dispose());
    if (!g) continue;
    const mesh = new THREE.Mesh(g, mat); mesh.castShadow = mat !== roofM; mesh.receiveShadow = true;
    if (mat === interiorM) trackInterior(mesh);
    objects.push(mesh);
  }
  return { objects, mats: list.flatMap((b) => b.mats), texs: list.flatMap((b) => b.texs) };
}

// ── 간판 그림
const FONT = (px: number) => `bold ${px}px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
/** 간판 캔버스 해상도: 긴 변 = 실제 긴 변(m) × SIGN_PXM, 128~1024 px (예전 1024 고정). 160 px/m = 6 mm/px — 거리뷰 지점(4 m 이상)에서 화면 픽셀보다 촘촘함 */
export const SIGN_PXM = (() => { try { const q = new URLSearchParams(location.search).get('signPxm'); return q ? +q : 160; } catch { return 160; } })();
function signScale(s: SignSpec, cw: number, ch: number) {
  if (!SIGN_PXM) return 1;   // ?signPxm=0 → 예전 해상도 (A/B 용)
  const L = Math.max(s.w, s.h), want = Math.min(1024, Math.max(128, Math.round(L * SIGN_PXM)));
  return Math.min(1, want / Math.max(cw, ch));
}
function signTexture(s: SignSpec) {
  const ar = s.style === 'blade' ? s.h / s.w : s.w / s.h;
  const vertical = s.vertical ?? (s.style === 'blade' ? false : s.h > s.w * 1.4);
  const W = vertical ? Math.round(Math.min(256, 1024 / Math.max(1, ar))) : 1024, Hh = vertical ? 1024 : Math.round(Math.max(64, Math.min(1024, 1024 / ar)));
  // 그리는 좌표(cw×ch)는 예전 그대로, 캔버스만 간판 실제 크기에 맞춰 (긴 변 SIGN_PXM px/m, 128~1024): 3 m 간판에 1024 px 를 쓰던 것 → 메모리 (2026-12-10 총괄: 캔버스 텍스처 530 MB)
  const cw = s.style === 'blade' ? Math.round(1024 * s.w / s.h) || 128 : W, ch = s.style === 'blade' ? 1024 : Hh;
  const k = signScale(s, cw, ch);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(cw * k)); c.height = Math.max(1, Math.round(ch * k));
  const g = c.getContext('2d')!;
  g.setTransform(c.width / cw, 0, 0, c.height / ch, 0, 0);
  if (s.style === 'brand') drawSign(g, 0, 0, cw, ch, s.text);
  else if (s.style === 'screen' && !s.text) {
    // 켜진 전광판: 광고 화면은 늘 바뀌므로 내용은 베끼지 않고, 밝은 사진 같은 화면(하늘빛 바탕·빛 번짐·흐린 형체)만
    const gr = g.createLinearGradient(0, 0, 0, ch);
    gr.addColorStop(0, '#5fa8f0'); gr.addColorStop(0.6, s.bg ?? '#9ccaf4'); gr.addColorStop(1, '#e8f3fb');
    g.fillStyle = gr; g.fillRect(0, 0, cw, ch);
    let q = 7; const r = () => ((q = (q * 16807) % 2147483647) / 2147483647);
    g.filter = 'blur(10px)';
    for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(255,255,255,${0.35 + r() * 0.4})`; g.beginPath(); g.ellipse(r() * cw, ch * (0.55 + r() * 0.45), cw * (0.08 + r() * 0.12), ch * (0.05 + r() * 0.08), 0, 0, 6.3); g.fill(); }
    for (let i = 0; i < 4; i++) { g.fillStyle = ['#1c2a4a', '#d8c2a8', '#2f3f6b', '#f0e0d0'][i]; g.beginPath(); g.ellipse(cw * (0.2 + i * 0.2 + r() * 0.05), ch * (0.35 + r() * 0.2), cw * 0.035, ch * 0.22, (r() - 0.5) * 0.8, 0, 6.3); g.fill(); }
    g.filter = 'none';
    // 화면 칸 줄 (LED 모듈)
    g.fillStyle = 'rgba(0,0,0,0.06)';
    for (let x = 0; x < cw; x += 32) g.fillRect(x, 0, 1, ch);
    for (let y = 0; y < ch; y += 32) g.fillRect(0, y, cw, 1);
  }
  else {
    if (s.style !== 'letters') { g.fillStyle = s.bg ?? '#ffffff'; g.fillRect(0, 0, cw, ch); }
    g.fillStyle = s.fg ?? '#111111'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const vert = vertical || (s.style === 'blade' && s.h > s.w);
    if (vert) {
      const chars = [...s.text], step = ch / (chars.length + 0.4), px = Math.min(cw * 0.8, step * 0.86);
      g.font = FONT(px);
      chars.forEach((t, i) => g.fillText(t, cw / 2, step * (i + 0.7)));
    } else {
      const subs = s.sub ? s.sub.split(' / ') : [];
      if (subs.length > 1) {
        // 층별 안내판: 제목 + 줄마다 한 층
        const n = subs.length + 1, step = ch / (n + 0.2);
        [s.text, ...subs].forEach((t, i) => {
          let px = step * (i ? 0.62 : 0.5); g.font = FONT(px);
          const tw = g.measureText(t).width; if (tw > cw * 0.92) { px *= (cw * 0.92) / tw; g.font = FONT(px); }
          if (i) { g.fillStyle = i % 2 ? '#3f7fd0' : '#2e6db8'; g.fillRect(cw * 0.04, step * (i + 0.12), cw * 0.92, step * 0.84); g.fillStyle = s.fg ?? '#ffffff'; }
          g.fillText(t, cw / 2, step * (i + 0.55));
        });
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
        return t;
      }
      const lines = s.sub ? [s.text, s.sub] : [s.text];
      const px0 = lines.length > 1 ? ch * 0.48 : ch * 0.7;
      lines.forEach((t, i) => {
        let px = i ? px0 * 0.5 : px0; g.font = FONT(px);
        const tw = g.measureText(t).width; if (tw > cw * 0.92) { px *= (cw * 0.92) / tw; g.font = FONT(px); }
        g.fillText(t, cw / 2, lines.length > 1 ? (i ? ch * 0.8 : ch * 0.38) : ch * 0.54);
      });
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
