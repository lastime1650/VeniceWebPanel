// 실사 렌더링: 화풍 선택(실사/애니), 사진 기반 PBR 재질(Poly Haven CC0), HDRI 하늘·환경광, 캐릭터 재질 바꾸기
//  - 애니: 예전 그대로 (MToon 캐릭터 + 셀 셰이딩 거리, 톤 매핑 없음)
//  - 실사: 거리·소품은 물리 기반 재질, 하늘은 실제 사진 하늘(HDRI)이 빛과 반사를 줌, 캐릭터는 피부·머리카락·눈·옷별 물리 재질
import * as THREE from 'three';
import { tagPort } from '../../rendering/materials/portTags';
import { BUDGET, trimCompressed } from './budget';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { VRM } from '@pixiv/three-vrm';

export type RenderStyle = 'real' | 'anime';
let style: RenderStyle = localStorage.getItem('rt.render') === 'anime' ? 'anime' : 'real';
export const getRenderStyle = () => style;
export const isReal = () => style === 'real';
/** 화풍 값만 바꿈 (재질은 무대가 다시 만듦: VrmStage.setRenderStyle) */
export function setRenderStyleValue(s: RenderStyle) {
  style = s;
  localStorage.setItem('rt.render', s);
}

// ── 사진 기반 재질 세트 (public/textures/pbr/<이름>/diff·nor·rough·ao.jpg, 1K)
const SETS = {
  asphalt: 'asphalt_02',
  paver: 'brick_pavement_02',
  plaster: 'beige_wall_001',
  brick: 'brick_wall_006',
  concrete: 'concrete_floor_01',
  // 양재역 거리뷰 복제용 (2026-12)
  sidewalk: 'large_grey_tiles',     // 회색 보도블록
  granite: 'granite_tile',          // 연석·광장 화강석
  stoneClad: 'stone_tiles_02',      // 저층 석재 마감
  soil: 'forrest_ground_01',        // 화단 흙
  grass: 'leafy_grass',             // 교통섬·녹지
  wallConcrete: 'concrete_wall_003',// 지하차도 옹벽
  greyPlaster: 'grey_plaster',      // 회색 미장 벽
  metalPanel: 'metal_plate',        // 금속 패널 외장
  pebbles: 'ganges_river_pebbles',  // 교통섬 화단 강자갈
  squarePavers: 'square_concrete_pavers', // 서울 30cm 회색 보도블록 (gray 로 무채색)
  rampConcrete: 'concrete_floor_worn_001', // 지하차도 옹벽 (회색 콘크리트, 길 세션 2026-12-09)
  setts: 'cobblestone_floor_04',     // 화강석 사고석(소형 각석) 포장 (길 세션 2026-12-09, 사진 36)
  wood: 'oak_veneer_01',              // 나무 살 벤치·격자 가림막 (도로 세션 2026-12-12, CC0 Poly Haven; 색은 물건마다 tint)
  tunnelConcrete: 'concrete_wall_008', // 지하차도 깊은 곳 거푸집 콘크리트 (대리석 결 없음, 길 세션 2026-12-10, 사진 30·11)
  // materials 세션 2026-12-14 (?mat=ph, surfaceMaterials.ts): KTX2 만 public 에 둠 (JPG 원본은 refs/materials/src)
  asphaltNear: 'clean_asphalt_2k', asphaltClean: 'clean_asphalt', paversNear: 'square_concrete_pavers_2k', interlock: 'interlocking_concrete_pavers',
  asphaltWorn: 'worn_asphalt', concreteRoad: 'grooved_concrete_driveway', concreteLot: 'concrete_floor_02',
  rubber: 'rubber_tiles', sandPlay: 'playground_sand', dirtPitch: 'park_dirt', track: 'rubberized_track', sand: 'sand_01',
  mudDry: 'brown_mud_dry', grassSparse: 'sparse_grass', forestLitter: 'forest_leaves_02', scrubSoil: 'brown_mud_leaves_01',
  farmSoil: 'farm_soil', gravel: 'gravel', riprap: 'river_small_rocks', barkPlane: 'bark_platanus', barkCherry: 'sakura_bark', barkMetaseq: 'metasequoia_bark',
} as const;
/** KTX2 만 있는 세트를 KTX2 없이 그릴 때(사진 모드 아님 등) 1×1 대역: 색은 세트 사진 평균 (refs/materials/albedo-raw.json), 법선 평평, 거칠기 0.8, AO 1. KTX2 가 오면 바꿔 끼움 */
const KTX_MEAN: Record<string, [number, number, number]> = {'bark_platanus':[86,71,60],'brown_mud_dry':[115,91,62],'brown_mud_leaves_01':[101,84,51],'clean_asphalt_2k':[69,70,70],'concrete_floor_02':[120,110,91],'farm_soil':[88,63,40],'forest_leaves_02':[142,112,58],'gravel':[80,62,44],'grooved_concrete_driveway':[149,110,82],'interlocking_concrete_pavers':[105,80,60],'metasequoia_bark':[88,61,42],'park_dirt':[121,100,60],'playground_sand':[123,104,70],'river_small_rocks':[121,108,91],'rubber_tiles':[32,33,37],'rubberized_track':[116,61,53],'sakura_bark':[123,105,88],'sand_01':[165,149,111],'sparse_grass':[79,61,21],'square_concrete_pavers_2k':[124,103,82],'worn_asphalt':[70,57,47]};
function ktxOnlyStandIn(folder: string, file: string, dir: string) {
  const c = file.startsWith('diff') ? (KTX_MEAN[folder] ?? [128, 128, 128]) : file.startsWith('nor') ? [128, 128, 255] : file.startsWith('rough') ? [204, 204, 204] : [255, 255, 255];
  const t = new THREE.DataTexture(new Uint8Array([c[0], c[1], c[2], 255]), 1, 1, THREE.RGBAFormat); t.needsUpdate = true;
  t.userData.lazySrc = dir + file; return t;
}
/** KTX2 판만 있는 세트 (JPG 를 받지 않음: 자리만 두고 KTX2 가 오면 바꿔 끼움, JPG 로 되돌리지 않음) */
const KTX_ONLY = new Set<string>(['asphaltNear', 'paversNear', 'interlock', 'asphaltWorn', 'concreteRoad', 'concreteLot', 'rubber', 'sandPlay', 'dirtPitch', 'track', 'sand', 'mudDry', 'grassSparse', 'forestLitter', 'scrubSoil', 'farmSoil', 'gravel', 'riprap', 'barkPlane', 'barkCherry', 'barkMetaseq']);
export type PbrName = keyof typeof SETS;
/** 세트 이름 → public/textures/pbr/ 폴더 (VoxelAlbedo 가 텍스처 평균을 찾음) */
export const PBR_SET_FOLDERS: Readonly<Record<PbrName, string>> = SETS;
interface PbrSet { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture; aoMap: THREE.Texture | null }
const texLoader = new THREE.TextureLoader();
const sets = new Map<string, PbrSet>();
let lowTextures = false;
/** 화질 '낮음'이면 AO 맵을 쓰지 않고 이방성 필터를 줄임 (휴대폰 GPU 메모리·대역폭) */
export function setLowTextures(on: boolean) { lowTextures = on; }

function pbrSet(name: PbrName): PbrSet {
  const key = `${name}|${lowTextures}`;
  let s = sets.get(key);
  if (s) return s;
  const dir = `/textures/pbr/${SETS[name]}/`;
  const load = (file: string, srgb: boolean) => {
    // KTX2 가 켜져 있으면 JPG 는 내려받지 않음 (자리만, userData.lazySrc) — JPG 로 되돌릴 때 ensureJpg 가 읽음. 폰 첫 읽기에 JPG + KTX2 를 둘 다 받지 않게
    const t = KTX_ONLY.has(name) && !ktx.on ? ktxOnlyStandIn(SETS[name], file, dir) : ktx.on ? Object.assign(new THREE.Texture(), { userData: { lazySrc: dir + file } }) : texLoader.load(dir + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = lowTextures ? 2 : 8;
    t.userData.src = dir + file;   // VoxelAlbedo: 텍스처 → 세트 폴더 → 평균 (render-gi 복셀 알베도)
    return t;
  };
  s = { map: load('diff.jpg', true), normalMap: load('nor.jpg', false), roughnessMap: load('rough.jpg', false), aoMap: lowTextures ? null : load('ao.jpg', false) };
  sets.set(key, s); ktx.jpg.set(key, s);
  if (ktx.on) void swapTo(key, true);   // KTX2 켜진 뒤 새로 만든 세트: 일단 JPG, 읽히면 바꿔 끼움
  return s;
}

// ── KTX2 (UASTC) 판 — 렌더 세션 2026-12-10, A/B 중: 기본은 꺼짐 (JPG 그대로). tools/ktx/pbr-ktx2.mjs 가 같은 자리에 .ktx2 를 만듦
//  setPbrKtx2(true, renderer): 이미 만든 재질의 텍스처도 KTX2 판으로 바꿔 끼움 (짝 A/B: 같은 페이지에서 앞뒤). false = JPG 로 되돌림
type KtxLoader = { loadAsync: (url: string) => Promise<THREE.Texture> };
const ktx: { on: boolean; prof: string; loader: KtxLoader | null; ready: Promise<void> | null; alt: Map<string, Promise<PbrSet>>; jpg: Map<string, PbrSet> } = { on: false, prof: '', loader: null, ready: null, alt: new Map(), jpg: new Map() };
const imgLoader = new THREE.ImageLoader();
/** 자리만 만든 JPG 텍스처를 실제로 읽음 (KTX2 → JPG 로 되돌릴 때) */
function ensureJpg(s: PbrSet) {
  for (const t of [s.map, s.normalMap, s.roughnessMap, s.aoMap]) {
    const src = t?.userData?.lazySrc as string | undefined; if (!t || !src) continue;
    delete t.userData.lazySrc; imgLoader.load(src, (im) => { t.image = im; t.needsUpdate = true; });
  }
}
const pbrMats = new Map<string, Set<THREE.MeshStandardMaterial>>();   // 세트 열쇠 → 그 세트 텍스처를 쓰는 재질 (바꿔 끼우기용)
function ktxSet(key: string, prof: string): Promise<PbrSet> {
  const [name, low] = key.split('|'); const dir = `/textures/pbr/${SETS[name as PbrName]}/`;
  const load = async (file: string, srgb: boolean) => {
    await ktx.ready;
    const t = await ktx.loader!.loadAsync(dir + (prof ? file.replace('.ktx2', `.${prof}.ktx2`) : file));   // 판: diff.ktx2 (UASTC) / diff.rdo.ktx2 · diff.mix.ktx2 (tools/ktx/pbr-ktx2.mjs --profile)
    t.userData.src = dir + file;   // VoxelAlbedo (위와 같음)
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = low === 'true' ? 2 : 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true;
    trimCompressed(t as THREE.CompressedTexture, srgb ? BUDGET.texMax : BUDGET.texMaxData);   // 폰 메모리 예산 (budget.ts): 위 밉을 버림
    return t;
  };
  return Promise.all([load('diff.ktx2', true), load('nor.ktx2', false), load('rough.ktx2', false), low === 'true' ? Promise.resolve(null) : load('ao.ktx2', false)])
    .then(([map, normalMap, roughnessMap, aoMap]) => ({ map, normalMap, roughnessMap, aoMap }));
}
async function swapTo(key: string, on: boolean) {
  let want: PbrSet;
  if (on) { const ak = key + '#' + ktx.prof; let pr = ktx.alt.get(ak); if (!pr) ktx.alt.set(ak, (pr = ktxSet(key, ktx.prof))); try { want = await pr; } catch (e) { console.warn('KTX2 load failed, keeping JPG', key, e); return; } if (!ktx.on) return; }
  else { if (KTX_ONLY.has(key.split('|')[0])) return; want = ktx.jpg.get(key)!; ensureJpg(want); }
  // 그 칸이 아직 이 세트의 텍스처일 때만 바꿈: 세트로 만든 뒤 맵을 따로 바꾼 재질(예: 복제 구역 길 = asphalt 세트 + clean_asphalt 맵)은 그대로
  //  (2026-12-10 고침: 예전엔 모두 덮어써서 KTX 를 켜면 복제 길이 asphalt_02 금 간 결로 바뀜 → 관문 p2·p12 아스팔트 ▲)
  const was = sets.get(key);
  for (const m of pbrMats.get(key) ?? []) {
    let ch = false;
    if (!was || m.map === was.map) { m.map = want.map; ch = true; }
    if (!was || m.normalMap === was.normalMap) { m.normalMap = want.normalMap; ch = true; }
    if (!was || m.roughnessMap === was.roughnessMap) { m.roughnessMap = want.roughnessMap; ch = true; }
    if (m.aoMap && (!was || m.aoMap === was.aoMap)) { m.aoMap = want.aoMap; ch = true; }
    if (ch) m.needsUpdate = true;
  }
  sets.set(key, want);
}
/** on: false = JPG, true = UASTC (.ktx2), 문자열 = 그 판 (예 'rdo', 'mix' → diff.rdo.ktx2) */
export async function setPbrKtx2(on: boolean | string, renderer?: THREE.WebGLRenderer) {
  if (on && !ktx.ready) {
    if (!renderer) throw new Error('setPbrKtx2: renderer needed the first time');
    ktx.ready = import('three/examples/jsm/loaders/KTX2Loader.js').then(({ KTX2Loader }) => { ktx.loader = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer) as unknown as KtxLoader; });
  }
  ktx.on = !!on; ktx.prof = typeof on === 'string' ? on : '';   // 먼저 켬: 이 뒤에 만드는 세트는 JPG 를 받지 않음
  await Promise.all([...ktx.jpg.keys()].map((k) => swapTo(k, !!on)));
}
(globalThis as unknown as { __pbrKtx2?: typeof setPbrKtx2 }).__pbrKtx2 = setPbrKtx2;   // 시험 도구(pr-align PR_KTX)가 같은 모듈 인스턴스를 부르도록

/** A separate surface pack can share the active decoder without allocating another worker pool.
 * Keep the same channel and colour interpretation for both encodings. */
export async function loadPbrMixChannel(stem: string, srgb: boolean) {
  if (ktx.on && ktx.ready) {
    try {
      await ktx.ready;
      const t = await ktx.loader!.loadAsync(stem + '.mix.ktx2');
      trimCompressed(t as THREE.CompressedTexture, srgb ? BUDGET.texMax : BUDGET.texMaxData);
      t.userData.src = stem + '.mix.ktx2';
      return t;
    } catch (e) {
      console.warn('PBR channel fallback', stem, e);
    }
  }
  const t = await new THREE.TextureLoader().loadAsync(stem + '.jpg');
  t.userData.src = stem + '.jpg';
  return t;
}


/**
 * 세계 좌표로 텍스처 입히기: 상자·판의 크기와 상관없이 실제 크기(tile m)마다 반복되게.
 * 면마다 주된 방향(바닥/벽)에 맞춰 평면 투영. which.map=false면 색 텍스처는 원래 UV를 씀 (창문 면 등)
 */
export function worldMapped<T extends THREE.MeshStandardMaterial>(mat: T, tile: number, which: { map?: boolean } = { map: true }): T {
  const useMap = which.map !== false;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWorldTile = { value: 1 / tile };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWorldTile;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 wpW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpW = instanceMatrix * wpW;
        #endif
        wpW = modelMatrix * wpW;
        vec3 wnW = normalize(mat3(modelMatrix) * objectNormal);
        vec3 anW = abs(wnW);
        vec2 wuv = anW.y > max(anW.x, anW.z) ? wpW.xz
          : (anW.x > anW.z ? vec2(-wpW.z * sign(wnW.x), wpW.y) : vec2(wpW.x * sign(wnW.z), wpW.y));
        wuv *= uWorldTile;
        ${useMap ? '#ifdef USE_MAP\n        vMapUv = wuv;\n        #endif' : ''}
        #ifdef USE_NORMALMAP
          vNormalMapUv = wuv;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = wuv;
        #endif
        #ifdef USE_AOMAP
          vAoMapUv = wuv;
        #endif
      }`);
  };
  mat.customProgramCacheKey = () => `worldMapped${useMap ? 1 : 0}`;
  // 새 렌더 경로 (WebGPU, src/rendering/materials): 같은 월드 투영을 TSL 로 — 이름표만, WebGL 은 무시
  mat.userData.pbrArgs = { ...(mat.userData.pbrArgs ?? {}), tile, useMap };
  if (!mat.userData.port || mat.userData.port === 'pbr') tagPort(mat, 'pbr', { obc: mat.onBeforeCompile });   // obc: 뒤에 다른 고리가 붙었는지 알아보는 표
  return mat;
}

/** 사진 재질: tile = 텍스처 한 장이 덮는 실제 크기(m), tint = 색 곱하기 (흰색이면 사진 그대로) */
export function pbrMaterial(name: PbrName, tile: number, opts: { tint?: THREE.ColorRepresentation; roughness?: number; normalScale?: number; mapFromUv?: boolean; gray?: number; flat?: number } = {}) {
  const s = pbrSet(name);
  const m = new THREE.MeshStandardMaterial({
    color: opts.tint ?? '#ffffff',
    map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap, aoMap: s.aoMap,
    roughness: opts.roughness ?? 1, metalness: 0,
  });
  m.normalScale.setScalar(opts.normalScale ?? 1);
  { const k = `${name}|${lowTextures}`; let ms = pbrMats.get(k); if (!ms) pbrMats.set(k, (ms = new Set())); ms.add(m); }   // KTX2 바꿔 끼우기용
  m.userData.pbr = name;   // 재질 갈래 (심사 가림판 pr-ids 가 읽음)
  if (s.aoMap) m.aoMapIntensity = 0.8;
  worldMapped(m, tile, { map: !opts.mapFromUv });
  if (opts.gray || opts.flat) {
    // gray: 사진 색을 무채색 쪽으로 (0~1) — 누런 사진을 서울 회색 블록으로
    // flat: 얼룩 대비를 줄임 (0~1, 사진 평균 밝기 쪽으로) — 깨끗한 칠한 콘크리트 등
    const g = opts.gray ?? 0, f = opts.flat ?? 0, prev = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.onBeforeCompile = (sh, r) => {
      prev.call(m, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))), ${g.toFixed(2)});
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * 0.62, ${f.toFixed(2)});`);
    };
    m.customProgramCacheKey = () => `${key.call(m)}|gray${g}|flat${f}`;
    m.userData.pbrArgs = { ...(m.userData.pbrArgs ?? {}), gray: g, flat: f };
    if (m.userData.port === 'pbr') tagPort(m, 'pbr', { obc: m.onBeforeCompile });
  }
  return m;
}

/** 소품의 종류 (실사일 때 재질 성격) */
export type SurfaceKind = 'plain' | 'metal' | 'paint' | 'glass' | 'rubber' | 'wood' | 'leaf' | 'fabric' | 'plastic' | 'light';

/** 실사 모드의 일반 재질: 색 + 종류별 거칠기·금속성, 미세한 표면 요철(콘크리트 노멀)을 아주 약하게 */
export function realSurface(color: THREE.ColorRepresentation, kind: SurfaceKind = 'plain', opts: { map?: THREE.Texture | null; emissive?: number } = {}) {
  let m: THREE.MeshStandardMaterial;
  switch (kind) {
    case 'paint': // 자동차 도장: 클리어코트
      m = new THREE.MeshPhysicalMaterial({ color, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 });
      break;
    case 'glass':
      m = new THREE.MeshPhysicalMaterial({ color, metalness: 0.1, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.4 });
      break;
    case 'metal':
      m = new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness: 0.42 });
      break;
    case 'rubber':
      m = new THREE.MeshStandardMaterial({ color, metalness: 0, roughness: 0.92 });
      break;
    case 'leaf':
      m = new THREE.MeshStandardMaterial({ color, metalness: 0, roughness: 0.95 });
      break;
    case 'fabric':
      m = new THREE.MeshPhysicalMaterial({ color, metalness: 0, roughness: 0.85, sheen: 0.6, sheenRoughness: 0.6, sheenColor: new THREE.Color(color) });
      break;
    case 'plastic':
      m = new THREE.MeshPhysicalMaterial({ color, metalness: 0, roughness: 0.35, clearcoat: 0.3 });
      break;
    case 'light':
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0 });
      break;
    case 'wood': {
      const s = pbrSet('concrete');
      m = worldMapped(new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0, normalMap: s.normalMap }), 0.8);
      m.normalScale.setScalar(0.25);
      break;
    }
    default: {
      // 칠한 콘크리트·금속판 등: 아주 약한 요철로 '컴퓨터 그래픽 같은 매끈함'을 없앰
      const s = pbrSet('concrete');
      m = worldMapped(new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0, normalMap: s.normalMap, roughnessMap: s.roughnessMap }), 1.6);
      m.normalScale.setScalar(0.35);
    }
  }
  if (opts.map) m.map = opts.map;
  if (opts.emissive) { m.emissive = new THREE.Color(color); m.emissiveIntensity = opts.emissive * 3; }
  return m;
}

// ── 하늘: 실제 사진 하늘(HDRI) → 배경 + 환경광·반사. 비가 오면 흐린 하늘로
interface Sky { tex: THREE.DataTexture; env: THREE.Texture; azimuth: number }
export class RealSky {
  private pmrem: THREE.PMREMGenerator | null;
  private clear: Sky | null = null;
  private overcast: Sky | null = null;
  private disposed = false;

  constructor(renderer: THREE.WebGLRenderer) {
    // WebGPU 경로(?renderer=webgpu): 장면 환경을 등장방형 그대로 두면 WebGPURenderer 가 PMREM 을 스스로 만듦 (WebGL PMREMGenerator 는 못 씀)
    this.pmrem = (renderer as unknown as { isWebGPURenderer?: boolean }).isWebGPURenderer ? null : new THREE.PMREMGenerator(renderer);
    // 16비트 반정밀도: 32비트 float 텍스처는 휴대폰 GPU 대부분이 보간(필터링)을 못 해서 하늘이 검게 나옴
    const loader = new HDRLoader().setDataType(THREE.HalfFloatType);
    const load = (url: string, set: (s: Sky) => void) => loader.load(url, (tex) => {
      if (this.disposed) { tex.dispose(); return; }
      tex.mapping = THREE.EquirectangularReflectionMapping;
      set({ tex, env: this.pmrem ? this.pmrem.fromEquirectangular(tex).texture : tex, azimuth: sunAzimuth(tex) });
    });
    load('/hdri/kloofendal_48d_partly_cloudy_puresky_2k.hdr', (s) => (this.clear = s));
    load('/hdri/overcast_soil_puresky_1k.hdr', (s) => (this.overcast = s));
  }

  get ready() { return !!this.clear; }

  /** 매 프레임: 해 방향에 하늘 사진의 해가 오도록 돌리고, 비가 오면 흐린 하늘로 */
  apply(scene: THREE.Scene, sunDir: THREE.Vector3, rain: number) {
    const sky = rain > 0.45 && this.overcast ? this.overcast : this.clear;
    if (!sky) return;
    scene.background = sky.tex;
    scene.environment = sky.env;
    const want = Math.atan2(sunDir.z, sunDir.x);
    const rot = sky === this.clear ? want - sky.azimuth : 0;
    scene.backgroundRotation.set(0, rot, 0);
    scene.environmentRotation.set(0, rot, 0);
    scene.backgroundIntensity = 1.1 - rain * 0.35;
    scene.environmentIntensity = sky === this.clear ? 1.2 : 1.0;
  }

  detach(scene: THREE.Scene) {
    if (this.clear && scene.background === this.clear.tex) scene.background = null;
    if (this.overcast && scene.background === this.overcast.tex) scene.background = null;
    scene.environment = null;
  }

  dispose() {
    this.disposed = true;
    for (const s of [this.clear, this.overcast]) { s?.tex.dispose(); if (s && s.env !== s.tex) s.env.dispose(); }
    this.pmrem?.dispose();
  }
}

/** HDRI에서 가장 밝은 곳(해)의 방위각 — 등장방형 좌표 u → atan2(z, x) */
function sunAzimuth(tex: THREE.DataTexture): number {
  const { data, width, height } = tex.image as { data: Uint16Array | Float32Array; width: number; height: number };
  const f = data instanceof Uint16Array ? (i: number) => THREE.DataUtils.fromHalfFloat(data[i]) : (i: number) => data[i];
  let best = -1, bi = 0;
  // 위쪽 절반(하늘)만, 4픽셀 간격으로 훑기
  for (let y = 0; y < height / 2; y += 2) for (let x = 0; x < width; x += 2) {
    const i = (y * width + x) * 4;
    const l = f(i) * 0.2126 + f(i + 1) * 0.7152 + f(i + 2) * 0.0722;
    if (l > best) { best = l; bi = x; }
  }
  const u = (bi + 0.5) / width;
  return (u - 0.5) * Math.PI * 2;
}

/** 스튜디오(실내)용 환경광 */
export function studioEnvironment(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  // r187 은 RoomEnvironment 를 y −3.5 로 내림 (방 안 조명과 찍는 점의 높이가 바뀌어 실사 스튜디오가 밝게 바램) → r180 과 같은 자리 0 (r180 에선 아무 변화 없음)
  const room = new RoomEnvironment(); room.position.y = 0;
  const env = pmrem.fromScene(room, 0.04).texture;
  pmrem.dispose();
  return env;
}

// ── 캐릭터: MToon(애니 셰이딩) ↔ 물리 재질
type Part = 'skin' | 'hair' | 'eye' | 'mouth' | 'line' | 'cloth';
function partOf(name: string): Part {
  const n = name.toLowerCase();
  if (/eye|iris|pupil|highlight|白目|瞳|目|ハイライト/.test(n) && !/brow|lash|line|まゆ|眉|まつ/.test(n)) return 'eye';
  if (/brow|lash|eyeline|まゆ|眉|まつげ|アイライン/.test(n)) return 'line';
  if (/mouth|teeth|tooth|tongue|口|歯|舌/.test(n)) return 'mouth';
  if (/hair|髪|ヘア/.test(n)) return 'hair';
  if (/skin|body|face|顔|肌|素体/.test(n)) return 'skin';
  return 'cloth';
}

function physicalTwin(src: THREE.Material): THREE.Material {
  const m = src as any;
  if (m.isOutline) { const inv = new THREE.MeshBasicMaterial(); inv.visible = false; return inv; }
  const part = partOf(src.name || '');
  const p = new THREE.MeshPhysicalMaterial({
    name: `${src.name}(real)`,
    map: m.map ?? null,
    color: m.color ? (m.color as THREE.Color).clone() : new THREE.Color('#ffffff'),
    normalMap: m.normalMap ?? null,
    emissive: m.emissive ? (m.emissive as THREE.Color).clone() : new THREE.Color('#000000'),
    emissiveMap: m.emissiveMap ?? null,
    emissiveIntensity: m.emissiveIntensity ?? 1,
    transparent: !!m.transparent,
    opacity: m.opacity ?? 1,
    alphaTest: m.alphaTest ?? 0,
    side: m.side ?? THREE.FrontSide,
    depthWrite: m.depthWrite ?? true,
    metalness: 0,
  });
  if (m.normalMap && m.normalScale) p.normalScale.copy(m.normalScale);
  switch (part) {
    case 'skin': // 피부: 반사는 약하게, 살짝 붉은 빛이 번지는 느낌(sheen)으로 표면 아래 산란 흉내
      Object.assign(p, { roughness: 0.55, specularIntensity: 0.3, sheen: 0.18, sheenRoughness: 0.6 });
      p.sheenColor.set('#ff7a5c');
      // 피부 속에서 번져 나오는 따뜻한 빛 흉내: 그늘이 잿빛이 되지 않게 아주 약하게 스스로 빛남 (원래 MToon 그늘색을 씀)
      if (!m.emissiveMap && (!m.emissive || (m.emissive as THREE.Color).getHex() === 0)) {
        p.emissive.copy(m.shadeColorFactor ?? new THREE.Color('#e8a08a')).multiplyScalar(0.16);
        p.emissiveMap = m.map ?? null;
      }
      p.color.multiply(new THREE.Color('#fff3ec'));
      break;
    case 'hair': // 머리카락: 결 방향으로 늘어나는 광택
      Object.assign(p, { roughness: 0.38, specularIntensity: 0.7, anisotropy: 0.65, sheen: 0.25, sheenRoughness: 0.4 });
      p.sheenColor.copy(p.color);
      break;
    case 'eye': // 눈: 젖은 각막 반사
      Object.assign(p, { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1 });
      break;
    case 'mouth':
      Object.assign(p, { roughness: 0.35, specularIntensity: 0.6 });
      break;
    case 'line': // 눈썹·속눈썹: 거의 반사 없음
      Object.assign(p, { roughness: 0.9, specularIntensity: 0.1, envMapIntensity: 0.4 });
      break;
    default: // 옷: 천의 결 (sheen)
      Object.assign(p, { roughness: 0.78, specularIntensity: 0.45, sheen: 0.45, sheenRoughness: 0.65 });
      p.sheenColor.copy(p.color).lerp(new THREE.Color('#ffffff'), 0.2);
  }
  return p;
}

/** 실사면 캐릭터의 MToon 재질을 물리 재질로, 애니면 원래대로 (원래 재질은 보관) */
export function applyCharacterStyle(vrm: VRM, real: boolean) {
  vrm.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const orig: THREE.Material | THREE.Material[] = mesh.userData.animeMaterial ?? mesh.material;
    if (!mesh.userData.animeMaterial) mesh.userData.animeMaterial = orig;
    if (!real) { mesh.material = orig; return; }
    const twins: Map<THREE.Material, THREE.Material> = (vrm.scene.userData.realTwins ??= new Map());
    const conv = (x: THREE.Material) => {
      if (!(x as any).isMToonMaterial && x.type !== 'MToonMaterial') return x;
      let t = twins.get(x);
      if (!t) twins.set(x, (t = physicalTwin(x)));
      return t;
    };
    mesh.material = Array.isArray(orig) ? orig.map(conv) : conv(orig);
  });
}
