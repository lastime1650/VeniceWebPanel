// 실제 서울 맵 (VRM Full-Duplex) — 송파구 실제 길·건물·공원·호수 위를 캐릭터가 걷는다
//  · 자료: 서버 /api/seoul/* (OpenStreetMap → 200m 칸), 지형: 서울 전역 맨땅 public/seoul-ground (Copernicus GLO-30 − 건물·숲, ground.ts)
//  · 하늘·해·날씨·비는 길거리 맵(StreetWorld)의 것을 그대로 이어받고, 땅 위의 것만 실제 지도로 바꾼다
//  · 칸(청크) 스트리밍: 캐릭터 주변 칸만 받아서 그리고(한 프레임에 한 칸씩 — 끊김 방지), 멀어진 칸은 버림
//  · 캐릭터 창구(WorldMap): 땅 높이·구역(건물 안/차도/인도/공원/물)·막힌 곳 밀어내기·근처 장소·장소 찾기(실제 이름)·걷는 길(서버 A*)
//  좌표: 원점(송파 가운데) 기준 미터, x = 동쪽, z = 남쪽 (−z = 북쪽)
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { StreetWorld } from '../street';
import { toonGradient } from '../toon';
import { pbrMaterial } from '../../render/realism';
import { dongNumber, facadeMaterial, facadeGroups, facadeOf, chunkAtlas, CHUNK_SLOTS, wordForKind, FACADE, type AtlasItem } from './facade';
import { parodyText } from './brands';
import { interiorBaker, roomForShop } from './interiors';
import { atFace, FrontageIndex, shopBays, type Footprint } from './buildingFaces';
import { BuildingKit, type BuildingBatch } from './buildingKit';
import { SIGN_WORDS } from './facade';
import { roadMaterial, walkMaterial, curbMaterial, sidewalkMaterial, WIDE } from './roads';
import { treeMaterials, treeGeo, TREE_KINDS, TREE_VARIANTS, treeVariantAt } from './trees';
import { buildFurniture, buildGuideSigns } from './furniture';
import { streetDataOn, streetFurnitureChunk, streetLod } from './streetFurniture';
const STREET_DATA = streetDataOn();   // 스위치 street=data (길가 시설 세션) — 끄면 예전 그대로
import { loadRoutes, routesReady, matchRoadRoutes, type RouteTag } from './routes';
import { loadGuideSigns, guideSignsIn } from './guideSigns';
import { readyPlates } from './trafficPlates';
import { treeFixAt, loadReplicas, dropsAt, replicaList, replicasIn, fixRoadWidths, underpassDepth } from './replica';
import { collideOf, inFlat, nearestOnLine } from './replicaCollide';
import { applyCut, inCut } from './cuts';
import { SeoulLandscape } from './seoulLandscape';
import { SeoulInfrastructure, infrastructureOn } from './seoulInfrastructure';
import { vegOn } from './vegetation';
import { cyclePaths, treeBeds, shoreMesh, paved } from './landscapeDetails';
import { CitySkyline } from './citySkyline';
import { lawnField, updateLawn } from './canopyGrass';
import { CityBlocks } from './cityBlocks';
import { extrude } from './rapidExtrusion';
import { addRailCorridor } from './railCorridor';
import { estateGardenIn, applyEstateSurface, estateGardenField, estateGardenStatus, updateEstateGarden, type GardenChunk } from './estateGarden';
import { coverIn, canopyField, canopyStatus, type Crown } from './canopy';
import { giWorldBus, type GIBuildingRec } from '../../../rendering/gi/world/giWorldBus';   // render-gi: 칸 생성·해제 이벤트만 (듣는 쪽 없으면 아무 일 없음)
import { varyPavers, mappedGround } from './landscapeMaterials';
import { areaSurface } from './surfaceMaterials';   // ?mat=ph: OSM 면 종류별 Poly Haven 세트 (materials 세션, 오케스트레이터 승인 2026-12-14)
import { hdTreeSight, planeH, hdLaneY, hdLaneReady } from './hdRoads';
import { courtTerrain, courtBlock, courtLevel, metroPortal, metroGround } from './estateCourtPlan';
import { approachPortal, approachFence } from './estateApproach';
import { respectObservedGround } from './residenceSurvey';
import { ResidenceSky } from './residenceLight';
import { estateCourts } from './estateCourt';
import { isRicenzCabin } from './ricenzPlan';
import { courtModelReady } from './courtModels';
import { ricenzCabin } from './ricenzCourt';
import { parkingCourtRoot } from './estateApproachCourt';
import { courtSoilIn, courtRootConflict } from './estateCourtSoil';
import { gardenAnnexBlocked } from './estateGardenAnnex';
import { estateBoundaryReady, addEstateBoundary } from './estateBoundary';
import { estatePlayReady, addEstatePlay, estatePlayBlocked } from './estatePlay';
import { lampSurvey, treeSightConflict, type TreeSight } from './hdFacilities';
import { taebongTerrain, taebongTreeConflict } from './taebongTerrain';
import { naruteoTree, naruteoCrown } from './naruteoSurvey';
import { buildDistrictUtility } from './districtUtility';
import { buildSeooreungCorner,districtPosts,districtSolids,hospitalBed,hospitalHedge } from './districtCorner';
import { addDistrictPines, buildDistrictGreen, updateDistrictGreen, districtTree, districtCrown, districtIslandTrees } from './districtGreen';
import { prepareBonseobu } from '../../../../pipelines/seoul_v5/threejs_bridge/districts/bonseobu';
import { treesIn, treeKindOf, type DataTree } from './streetTrees';
import { treeField, speciesAsset, formAsset, STREET_CROWN, type FieldTree } from './treeModels';
import { normalizeOneway, junctionMask, JMASK } from './roadMarks';
import { crossingsIn, type CrossWay } from './crossings';
import { buildReplica, type ReplicaBuilt } from './replicaBuild';
import { buildSpecBuilding, mergeBuilt, specFor, type BuildingSpec, type BuiltBuilding } from './replicaBuildings';
import { streetField, contourWalls, chunkPlane, sampleField, SW, type StreetField, type FieldRoad } from './streetField';
import { rapidChunk, mergeRapid, applyBorderHomes, rapidInfoOf, rapidFacade, rapidEaves, rapidRoof } from './rapidBuildings';
import { SeoulStructures, structOn, applyStructCut } from './structures';
import { SeoulLandmarks } from './seoulLandmarks';
import { rapidEnabled } from './rapidBuildings';
import { hdRoadsOn, hdStreetField, hdFilterRoads, mergeHdField, hdEraseLanes, hdCovers, hdHasFacAt, HdRoadsLayer } from './hdRoads';   // 스위치 roads=hd (hd-roads 세션)
import { openFacBlockersIn, hitOpenBlocker, type OpenFacBlocker } from './hdFacilities';
import { SeoulGround, groundOn, ground3d, groundStep, replicaCore, joinCore, type ReplicaCore } from './ground';
/** 면 삼각형을 나누는 변 길이 = 땅 자료 격자 (m) */
const GSPLIT = () => groundStep();   // 서울 전역 맨땅 (public/seoul-ground, scripts/seoul/terrain-bake.py)   // 신속 서울 건물 (public/seoul-bld, scripts/seoul/rapid)
import type { Zone, Point, Place, Obstacle, Landmark, Mover } from '../map';
import { headingOf } from '../map';

const BLANK_J = (() => { const t = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType); t.needsUpdate = true; return t; })();
export const SEOUL_ORIGIN = { lat: 37.5025, lon: 127.115 };
const CHUNK = 200;
const KX = 111320 * Math.cos((SEOUL_ORIGIN.lat * Math.PI) / 180);
const KZ = 110574;
export const toLocal = (lat: number, lon: number): Point => ({ x: (lon - SEOUL_ORIGIN.lon) * KX, z: -(lat - SEOUL_ORIGIN.lat) * KZ });
export const toLatLon = (x: number, z: number) => ({ lat: SEOUL_ORIGIN.lat - z / KZ, lon: SEOUL_ORIGIN.lon + x / KX });
/** 처음 서 있는 곳: 잠실역 남쪽, 석촌호수 서호 북쪽 길 */
const SPAWN = toLocal(37.5108, 127.0995);

// ── 원자료 (서버 칸 형식)
type Flat = number[];
interface RawChunk {
  b: [Flat, number, number, string, string | null, string | null, number | null][]; // 건물: 외곽, 높이, 바닥 높이, 종류, 이름, 색, 층수
  r: [string, number, Flat, number, string | null][]; // 길: 종류, 폭, 선, 플래그(1 다리, 2 일방, 8 인도), 이름
  a: [string, Flat[]][]; // 면: 종류, 고리들 (첫째 외곽, 나머지 구멍)
  l: [string, Flat][]; // 선: 철길·담·물길
  p: [string | null, string, number, number][]; // 장소: 이름, 종류, x, z
  t: number[]; // 나무 x,z,...
}
interface Poly { pts: Flat; bb: [number, number, number, number]; name: string | null; kind: string; h?: number }
interface Seg { ax: number; az: number; bx: number; bz: number; w: number; kind: string; name: string | null; car: boolean }
interface ChunkState {
  key: string; i: number; j: number;
  raw: RawChunk | null;
  indexed?: boolean;
  frontageWait?: ChunkState[];
  group: THREE.Group | null;
  buildings: Poly[]; water: Poly[]; parks: Poly[]; segs: Seg[]; trees: (Obstacle & { k?: number })[]; marks: Landmark[];
  /** 서울시 가로수 자료 (null = 자료 없는 곳) */
  dataTrees?: DataTree[] | null;
  sight?: TreeSight[];
  crowns?: Crown[];
  garden?: GardenChunk;
  surface?: Uint8Array;
  landStats?: Record<string,number>;
  /** 실제 횡단보도 길 (OSM) */
  crossWays?: CrossWay[];
  /** HD 차도 거리장 (roads=hd, HD 자료 없는 칸은 null) */
  hdField?: StreetField | null;
  /** 열린데이터 승차대·BRT·따릉이·그늘막 풋프린트 (1층 소형건물·가로수·보행울타리 충돌 회피용) */
  lampSurvey?: number[][];
  openBlockers?: OpenFacBlocker[];
  buildingBatch?: BuildingBatch;
  buildTrim?: () => BuildingBatch | undefined;
  /** 거리 세부 단계 (0 거리 지도·인도, 1 시설물, 2 끝) */
  detail?: number; field?: StreetField | null; guideField?: StreetField | null; guidesDone?: boolean; roadRoutes?: RouteTag[][];
  /** 보행·높이 판정용 경량 CPU 거리장 (GPU 텍스처 해제 후에도 유지) */
  surfField?: { x0: number; z0: number; d: Float32Array; w?: Float32Array } | null;
  loading: boolean;
}
type PlaceRec = [string, string, number, number];

/** 예전 인도 방식(길 조각마다 올린 띠) — 거리 지도 방식으로 바꿈 */
const OLD_STRIPS = false as boolean;
/** 칸 그리기 시간 재기 (실험실 디버그) */
export const PROF = { field: 0, walls: 0, furn: 0 };
(globalThis as Record<string, unknown>).__seoulProf = PROF;
const CAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
const BIG_ROAD = new Set(['trunk', 'primary', 'secondary', 'tertiary']);
const BRT_ONLY = new Set(['brtShelter']);
const SHELTER_ONLY = new Set(['busShelter', 'taxiShelter']);
const FENCE_CLEAR_KINDS = new Set(['brtShelter', 'busShelter', 'taxiShelter', 'bikeDock']);
const AREA_COLOR: Record<string, string> = {
  residential: '#d6d0c4', commercial: '#d4cdc4', school: '#d9cfb6', construction: '#c7b597', parking: '#9c9c9a', plaza: '#d2ccc0',
  park: '#8ec36f', forest: '#5e9a4d', pitch: '#6cab58', playground: '#d8b98b', sand: '#e3d3a1', water: '#4f9fd3',
};

// ── 땅 높이: 서울 전역 맨땅 (public/seoul-ground, ground.ts — 기본) + 복제 구역 핵심 이음. 끄면(rt.seoul.ground=0, ?terrain=0) 예전처럼 평평
/** 복제 구역 땅 격자 (public/backdrop/<구역>.ground.png — scripts/seoul/ground-bake.py).
 *  전역 땅이 켜져 있으면 seoul-ground/index.json 의 replicas 를 늘 읽어 핵심만 씀 (핵심 + 40 m = 핵심 높이, 200 m 동안 맨땅으로 — ground.ts joinCore).
 *  전역 땅이 꺼져 있거나 없으면 예전처럼 이 목록(maplab '실사')의 격자를 그대로, 가장자리 300 m 에서 0 으로. 새 SeoulWorld 전에 정함 */
let replicaGroundAreas: string[] | null = null;
export function setReplicaGround(areas: string[] | null) { replicaGroundAreas = areas; }
type GroundGrid = { x0: number; z0: number; step: number; n: number; h: Float32Array };
async function loadReplicaGrid(a: string): Promise<GroundGrid> {
  const m = await (await fetch(`/backdrop/${a}.ground.json`)).json();
  const bmp = await createImageBitmap(await (await fetch(`/backdrop/${a}.ground.png`)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = Object.assign(document.createElement('canvas'), { width: m.n, height: m.n }), g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, m.n, m.n).data, h = new Float32Array(m.n * m.n);
  for (let i = 0; i < h.length; i++) h[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 10 - 100;
  return { x0: m.x0, z0: m.z0, step: m.step, n: m.n, h };
}
class Terrain {
  /** 서울 전역 맨땅 (기본 켬) */
  readonly enabled = groundOn();
  private readonly ecoRoad = infrastructureOn();
  /** 복제 핵심부도 실제 땅 (?ground=3d) — 켜면 joinCore 덮어쓰기를 안 함: 서울 전역과 한 장의 땅이라 이음 자체가 없음 */
  readonly real3d = this.enabled && ground3d();
  private ground: SeoulGround | null = this.enabled ? new SeoulGround() : null;
  private grids: GroundGrid[] = [];
  private cores: ReplicaCore[] = [];
  private gridsReady: Promise<void>;
  constructor() {
    const own = replicaGroundAreas ?? [];
    this.gridsReady = (this.ground ? this.ground.ready : Promise.resolve(null)).then(async (ix) => {
      if (ix && this.real3d) return;
      if (ix) await Promise.all(ix.replicas.map(async (r) => { const c = replicaCore(await loadReplicaGrid(r.area), r.off); if (c) this.cores.push(c); }));
      else await Promise.all(own.map(async (a) => { this.grids.push(await loadReplicaGrid(a)); }));
    }).then(() => {}, () => {});
  }
  /** (전역 땅이 없을 때) 복제 땅 격자 값 (가장자리 300 m 에서 0 으로), 격자 밖이면 null */
  private gridAt(x: number, z: number): number | null {
    for (const g of this.grids) {
      const fx = (x - g.x0) / g.step, fz = (z - g.z0) / g.step, L = g.n - 1;
      if (fx < 0 || fz < 0 || fx > L || fz > L) continue;
      const i = Math.min(L - 1, Math.floor(fx)), j = Math.min(L - 1, Math.floor(fz)), u = fx - i, v = fz - j, k = j * g.n + i;
      const top = g.h[k] + (g.h[k + 1] - g.h[k]) * u, bot = g.h[k + g.n] + (g.h[k + g.n + 1] - g.h[k + g.n]) * u;
      const e = Math.min(fx, fz, L - fx, L - fz) * g.step, f = Math.min(1, e / 300);
      return (top + (bot - top) * v) * f * f * (3 - 2 * f);
    }
    return null;
  }
  /** 이 사각형의 땅 타일·복제 핵심을 받음 */
  ensure(x0: number, z0: number, x1: number, z1: number): Promise<void> {
    return Promise.all([this.gridsReady, this.ground?.ensure(x0, z0, x1, z1)]).then(() => {});
  }
  protect(x:number,z:number,r:number){this.ground?.protect(x,z,r);}
  /** 땅 높이 (y, 미터). 아직 못 받은 곳은 0 (받기 시작함) */
  at(x: number, z: number): number {
    if (this.ground) {
      const g = this.ground.sample(x, z);
      if (g == null) return 0;
      for (const c of this.cores) { const v = joinCore(c, x, z, g); if (v != null) return v; }
      return this.ecoRoad ? courtTerrain(x,z,taebongTerrain(x,z,g)) : g;
    }
    return (this.grids.length ? this.gridAt(x, z) : null) ?? 0;
  }
}

// ── 작은 기하 도우미
const bbOf = (f: Flat): [number, number, number, number] => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < f.length; i += 2) { const x = f[i], z = f[i + 1]; if (x < a) a = x; if (z < b) b = z; if (x > c) c = x; if (z > d) d = z; }
  return [a, b, c, d];
};
function inPoly(f: Flat, x: number, z: number) {
  let c = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i], zi = f[i + 1], xj = f[j], zj = f[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
/** 점에서 가장 가까운 다각형 가장자리 위의 점 */
function nearestOnPoly(f: Flat, x: number, z: number) {
  let best = { x, z, d: Infinity, nx: 0, nz: 0 };
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const ax = f[j], az = f[j + 1], bx = f[i], bz = f[i + 1];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { x: px, z: pz, d, nx: -dz, nz: dx };
  }
  return best;
}
function segDist(s: Seg, x: number, z: number) {
  const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2));
  const px = s.ax + dx * t, pz = s.az + dz * t;
  return { d: Math.hypot(x - px, z - pz), px, pz, t };
}
const rnd = (seed: number) => { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };
const DIRS = ['북쪽', '북동쪽', '동쪽', '남동쪽', '남쪽', '남서쪽', '서쪽', '북서쪽'];
const compass = (dx: number, dz: number) => DIRS[((Math.round((Math.atan2(dx, -dz) / (Math.PI * 2)) * 8) % 8) + 8) % 8];

/** 종류 이름 → 한국어 (말하기·찾기용) */
const KIND_KO: [RegExp, string][] = [
  [/^shop:convenience$/, '편의점'], [/^cafe$/, '카페'], [/^restaurant$/, '식당'], [/^fast_food$/, '패스트푸드점'], [/^bank$/, '은행'], [/^pharmacy$/, '약국'],
  [/^hospital|clinic|doctors$/, '병원'], [/^school$/, '학교'], [/^kindergarten$/, '유치원'], [/^bus_stop$/, '버스 정류장'], [/^subway_entrance$/, '지하철역 입구'],
  [/^station$/, '역'], [/^park$/, '공원'], [/^playground$/, '놀이터'], [/^bench$/, '벤치'], [/^toilets$/, '화장실'], [/^parking$/, '주차장'],
  [/^place_of_worship$/, '교회·절'], [/^post_office$/, '우체국'], [/^police$/, '경찰서'], [/^fuel$/, '주유소'], [/^shop:supermarket$/, '마트'],
  [/^shop:bakery$/, '빵집'], [/^shop:clothes$/, '옷가게'], [/^shop:hairdresser$/, '미용실'], [/^shop:/, '가게'], [/^building:apartments$/, '아파트'],
];
const kindKo = (k: string) => { for (const [re, ko] of KIND_KO) if (re.test(k)) return ko; return ''; };
/** 말에서 종류 찾기: "편의점 가자" → shop:convenience 등 */
const WANT_KIND: [RegExp, (k: string) => boolean, string][] = [
  [/편의점/, (k) => k === 'shop:convenience', '편의점'], [/카페|커피/, (k) => k === 'cafe', '카페'], [/식당|밥집|음식점/, (k) => k === 'restaurant', '식당'],
  [/약국/, (k) => k === 'pharmacy', '약국'], [/은행|atm/i, (k) => k === 'bank' || k === 'atm', '은행'], [/병원/, (k) => /hospital|clinic|doctors/.test(k), '병원'],
  [/버스 ?정류장|정류장/, (k) => k === 'bus_stop', '버스 정류장'], [/지하철|역 ?입구/, (k) => k === 'subway_entrance' || k === 'station', '지하철역'],
  [/공원/, (k) => k === 'park', '공원'], [/놀이터/, (k) => k === 'playground', '놀이터'], [/벤치|의자|앉을/, (k) => k === 'bench', '벤치'],
  [/화장실/, (k) => k === 'toilets', '화장실'], [/마트|슈퍼/, (k) => k === 'shop:supermarket' || k === 'shop:convenience', '마트'],
  [/빵집|베이커리/, (k) => k === 'shop:bakery', '빵집'], [/학교/, (k) => k === 'school', '학교'], [/가게|상점/, (k) => k.startsWith('shop:'), '가게'],
];

/** 캐릭터가 서 있는 실제 동네 (영상통화 서울 무대): 말로 쓸 이름, 한 줄 설명, 가운데, 큰 장소 (서버 장소 찾기로 받음 — q 로 찾고 kind 로 거름) */
export interface SeoulArea { name: string; detail?: string; at: Point; landmarks?: { name: string; q?: string; kind?: RegExp }[] }
/** 걸어서 1분에 가는 거리 (m) — 길 굽이를 셈해 곧은 거리 × 1.3 으로 나눔 */
const WALK_M_PER_MIN = 75;
export const walkMinutes = (straight: number) => Math.max(1, Math.round((straight * 1.3) / WALK_M_PER_MIN));
/** 이동 규칙 (서울 무대): 걷기·뛰기만 — 탈것도, 장면 건너뛰기도 없음 */
export const WALK_ONLY_RULE =
  '[이동] 너는 두 발로만 다닌다 (걷기·뛰기). 버스·지하철·택시·자전거·킥보드·자동차는 탈 수 없다 — 정류장이나 역 입구까지 걸어가 볼 수는 있어도 타고 다른 곳으로 가지는 못한다. ' +
  '어디든 [[go 장소]]로 직접 걸어가야 하고 (먼 곳도 이름으로: [[go 양재시민의숲]]처럼 하면 실제 길을 따라 걷는다), 걸어서 1km에 15분쯤 걸린다. ' +
  '몸이 그곳에 닿기 전까지는 가는 중이다 — 도착했다고 말하거나 장면을 건너뛰지 않는다. 너무 먼 곳(몇 km 이상)은 걸어서 못 간다고 솔직히 말한다.';
const FAR_MAX = 5000;   // 걸어서 가 보는 곳 한계 (m, 곧은 거리)
const FAR_PLACE_KIND = /^(park|wood|attraction|station|townhall|museum|stadium|marketplace|university|college|hospital|library|water|river|stream|peak|area|square|zoo|theme_park)/;
const FAR_BAD_KIND = /^(bus_stop|stop|bicycle_rental|platform|stop_position|building:)/;

const clipInfo = new WeakMap<number[], unknown>() as WeakMap<number[], NonNullable<ReturnType<typeof rapidInfoOf>>>;   // Claude V5.1 host clip: facade info of the clipped pieces

export class SeoulWorld extends StreetWorld {
  readonly isSeoul = true;
  readonly spawn: Point = { ...SPAWN };
  /** 받은 칸이 생겨 처음 선 곳이 건물 안이면 옮겨 달라고 알림 */
  onRelocate?: (p: Point) => void;
  private terrain = new Terrain();
  private states = new Map<string, ChunkState>();
  private buildQueue: ChunkState[] = [];
  private buildingPending = false;
  private radius = /Mobi|Android|iPhone|iPad/.test(navigator.userAgent) ? 1 : 2;
  private places: PlaceRec[] = [];
  /** 캐릭터가 있는 동네 (opts.area) — 상황 설명 첫머리에 씀 */
  area: SeoulArea | null = null;
  /** 동네의 큰 장소 (멀어도 이름으로 걸어갈 수 있는 곳) */
  private farMarks: { name: string; x: number; z: number }[] = [];
  /** 장소 목록은 주변 6km만 (서울+근교 전체는 수십만 개) — 2km 넘게 움직이면 다시 받음. 영상통화 무대는 활동 범위가 작아 더 좁게 (opts.placesR) */
  private placesR = 6000;
  private readonly districtPlanting = !vegOn();
  private placesAt: Point | null = null;
  private placesLoading = false;
  private placesRetryAt = 0;
  private loadPlaces(x: number, z: number) {
    if (this.placesLoading || performance.now() < this.placesRetryAt) return;
    this.placesLoading = true;
    this.placesAt = { x, z };
    fetch(`/api/seoul/places?x=${x.toFixed(0)}&z=${z.toFixed(0)}&r=${this.placesR}`).then((r) => r.json()).then((d) => { this.places = d.places || []; })
      .catch(() => { this.placesAt = null; this.placesRetryAt = performance.now() + 5000; })
      .finally(() => { this.placesLoading = false; });
  }
  private smats: Record<string, THREE.Material> = {};
  private spawnChecked = false;
  /** 건물 벽을 실사 사진 재질로 (rt.seoul.photo = '0'이면 그림 창문) */
  private photoWalls = localStorage.getItem('rt.seoul.photo') !== '0';
  private treeMats: THREE.Material[] | null = null;
  private lastFocus = new THREE.Vector3();
  /** 구조물 레이어 (교량·고가·육교·옹벽·하천·지하차도 입구, ?struct=data — structures.ts). 켜면 OSM 물 면은 안 그림 (하천은 구조물 레이어 수면) */
  private structs: SeoulStructures | null = null;
  private icons?: SeoulLandmarks;
  /** Host renderer for KTX2 support detection (Claude V5.1 releases). Call once after construction. */
  attachRenderer(r: THREE.WebGLRenderer) { this.icons?.attachRenderer(r); }
  private blocks?: CityBlocks;
  private skyline?: CitySkyline;
  urbanTrees(){return {...canopyStatus(), estates:estateGardenStatus()};}
  private landscape?: SeoulLandscape;
  private infrastructure?: SeoulInfrastructure;
  /** 정밀도로지도 노면 층 (?roads=hd — hdRoads.ts). 끄면 null */
  private hd: HdRoadsLayer | null = null;
  info = { chunks: 0, built: 0, partial: false, attribution: terrainAttr('© OpenStreetMap contributors · 지형 AWS Terrain Tiles') };

  /** opts.spawn: 시작 자리 (장소 목록을 처음부터 그 둘레로 받음 — 기본 자리(송파)를 먼저 받으면 그동안 다른 자리 요청이 무시됨), opts.placesR: 장소 목록 반경 m */
  constructor(scene: THREE.Scene, opts: { spawn?: Point; placesR?: number; area?: SeoulArea } = {}) {
    super(scene, { street: false });
    if (opts.spawn) this.spawn = { x: opts.spawn.x, z: opts.spawn.z };
    if (opts.placesR) this.placesR = opts.placesR;
    loadReplicas(toLocal);     // 복제 구역 (거리뷰로 옮긴 곳: 규칙 시설 끔)
    loadGuideSigns(toLocal);   // 실제 도로안내표지 (국토교통부 표준데이터)
    loadRoutes();              // 고속국도·일반국도·지방도 노선 (OSM 노선 관계)
    this.makeMats();
    if (this.real && this.photoWalls && new URLSearchParams(location.search).get('landmarks') !== '0') {
      this.icons = new SeoulLandmarks(this.group, this.terrain, rapidEnabled(), hdRoadsOn());
    }
    if (structOn()) this.structs = new SeoulStructures(scene);
    if (this.real && this.photoWalls && !this.structs && infrastructureOn()) this.infrastructure=new SeoulInfrastructure(this.terrain.enabled);
    if (this.real && this.photoWalls && !this.structs && new URLSearchParams(location.search).get('landscape') !== '0')
      this.landscape = new SeoulLandscape(this.group, this.terrain.enabled, this.terrain, this.radius);
    if (this.landscape && this.terrain.enabled) {
      this.blocks=new CityBlocks();
      if (rapidEnabled() && new URLSearchParams(location.search).get('skyline')!=='0')
        this.skyline=new CitySkyline(this.group,this.radius,this.icons);
    }
    if (this.real && this.photoWalls && !scene.getObjectByName('interiorBaker')) scene.add(interiorBaker()); // 창 안 3D 방을 처음 그릴 때 한 번 구움
    fetch('/api/seoul/meta').then((r) => r.json()).then((m) => { this.info.partial = !!m.partial; if (m.attribution) this.info.attribution = terrainAttr(m.attribution); }).catch(() => {});
    this.loadPlaces(this.spawn.x, this.spawn.z);
    if (opts.area) { this.area = opts.area; void this.loadFarMarks(); }
    if (hdRoadsOn()) {
      this.hd = new HdRoadsLayer((x, z) => this.plateBase(x, z), async (a, b, c, d) => {
        await Promise.all([this.terrain.ensure(a,b,c,d), this.icons?.ready, this.landscape?.ensure(a,b,c,d)]);
      });
      if (this.icons && this.terrain.enabled && !this.structs) this.hd.riverLevel=(x,z)=>this.icons?.riverAt(x,z);
      // streetDetail uses 80 subdivisions with CityBlocks and 40 without.
      // If markings stream first, use the same cached survey tile as the upcoming plate.
      if (this.blocks) this.hd.plateStep = async (x,z) => {
        const st = this.states.get(`${Math.floor(x/CHUNK)},${Math.floor(z/CHUNK)}`);
        const surface = st?.raw ? st.surface : await this.blocks?.vertices(x,z);
        return CHUNK / (surface ? 80 : 40);
      };
      this.group.add(this.hd.group);
    }
    // 멀리는 안개로 (칸 반경에 맞춰)
    this.fog.near = 120;
    this.fog.far = this.radius >= 2 ? 520 : 320;
  }

  // ── 재질 (칸끼리 공유)
  private makeMats() {
    const real = this.real;
    const mk = (o: THREE.MeshStandardMaterialParameters) => (real
      ? new THREE.MeshStandardMaterial({ roughness: 0.9, ...o })
      : new THREE.MeshToonMaterial({ gradientMap: toonGradient(), ...(o as THREE.MeshToonMaterialParameters) }));
    const facade = facadeTexture(real);
    facade.repeat.set(1 / 3.2, 1 / 3.1); // 벽 uv가 m 단위 → 그림 창문 한 칸 = 3.2m × 3.1m
    this.smats.ground = mk({ color: real ? '#b8b2a8' : '#cdc6b9' });
    this.smats.area = mk({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.smats.water = real ? new THREE.MeshStandardMaterial({ color: '#3f7fa8', roughness: 0.12, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }) : mk({ color: AREA_COLOR.water, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.smats.walk = mk({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.smats.road = mk({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.smats.line = mk({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.smats.wall = mk({ map: facade, vertexColors: true });
    this.smats.roof = mk({ vertexColors: true });
    // 실사 사진 벽 (기본 켜짐 — 끄면 예전 그림 창문)
    if (this.photoWalls && real) {
      // 차도: 아스팔트 사진 + 차선 도색, 인도: 보도블록 사진, 연석
      this.smats.road = roadMaterial();
      this.smats.walk = walkMaterial();
      this.smats.curb = curbMaterial();
      // 인도 바깥 땅·면(주거·상가 터, 광장, 주차장)도 콘크리트 사진 (밝은 크림색 판이 아니게)
      this.smats.ground = pbrMaterial('concrete', 3.5, { tint: '#8f8c87', normalScale: 0.6 });
      const area = pbrMaterial('concrete', 3.5, { tint: '#b4b1ab', normalScale: 0.6 });
      area.vertexColors = true; area.polygonOffset = true; area.polygonOffsetFactor = -1; area.polygonOffsetUnits = -1;
      this.smats.area = area;
    }
    if (this.photoWalls) {
      this.smats.wallPlaster = facadeMaterial('plaster', 2.4, [0.8, 1.45]);
      this.smats.wallBrick = facadeMaterial('brick', 1.5);
      this.smats.wallConcrete = facadeMaterial('concrete', 3.0, [0.5, 1.15]);
      const roof = pbrMaterial('concrete', 4, { tint: '#ffffff', normalScale: 0.5 }); // 색은 정점 색(녹색 방수·회색)으로
      // 콘크리트 사진의 누런 기를 빼서(무채색) 정점 색이 그대로 보이게
      const roofPrev = roof.onBeforeCompile;
      roof.onBeforeCompile = (sh, rr) => {
        roofPrev.call(roof, sh, rr);
        sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333)) * 1.25), 0.85);');
      };
      roof.customProgramCacheKey = () => 'seoulRoofGray';
      roof.vertexColors = true;
      this.smats.roof = roof;
    }
    // 땅 구멍(지하차도 진입로)을 그리지 않을 재질
    for (const k of ['ground', 'area', 'road', 'walk', 'line', 'curb'] as const) if (this.smats[k]) applyCut(this.smats[k]);
    // 구조물 땅 열기 (지하차도 램프·터널 입구 앞, structures.ts) — 스위치 끔이면 걸지 않음 (화소 그대로)
    if (structOn()) for (const k of ['ground', 'area', 'road', 'walk', 'line', 'curb'] as const) if (this.smats[k]) applyStructCut(this.smats[k]);
    this.smats.trunk = mk({ color: '#6b5440' });
    this.smats.crown = mk({ color: real ? '#4f7a3a' : '#66a95a' });
    this.smats.rail = mk({ color: '#6d6a66' });
  }

  // ── 매 프레임
  update(dt: number, focus: THREE.Vector3, camera: THREE.Camera) {
    super.update(dt, focus, camera);
    if (STREET_DATA) streetLod((camera as THREE.Object3D).position);
    this.lastFocus.copy(focus);
    this.terrain.protect(focus.x,focus.z,(this.radius+3)*CHUNK+230);
    this.structs?.update(focus.x, focus.z);
    this.hd?.update(focus.x, focus.z);
    this.icons?.update(focus, camera.position);
    this.landscape?.update(dt,focus.x,focus.z);
    this.infrastructure?.update(focus.x,focus.z);
    if (!this.placesAt || Math.hypot(focus.x - this.placesAt.x, focus.z - this.placesAt.z) > 2000) this.loadPlaces(focus.x, focus.z);
    const ci = Math.floor(focus.x / CHUNK), cj = Math.floor(focus.z / CHUNK);
    const R = this.radius;
    // 필요한 칸: 가까운 순으로
    const want: [number, number, number][] = [];
    for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) {
      const cx = (i + 0.5) * CHUNK - focus.x, cz = (j + 0.5) * CHUNK - focus.z;
      want.push([i, j, cx * cx + cz * cz]);
    }
    want.sort((a, b) => a[2] - b[2]);
    for (const [i, j] of want) {
      const key = `${i},${j}`;
      let st = this.states.get(key);
      if (!st) {
        if ((this.retryAt.get(key) ?? 0) > performance.now()) continue;
        st = { key, i, j, raw: null, group: null, buildings: [], water: [], parks: [], segs: [], trees: [], marks: [], loading: true };
        this.states.set(key, st);
        this.fetchChunk(st);
      }
    }
    // 멀어진 칸: 그림은 버리고(반경+1 밖), 자료는 더 멀어지면(반경+3 밖) 버림
    for (const [key, st] of this.states) {
      const far = Math.max(Math.abs(st.i - ci), Math.abs(st.j - cj));
      if (far > R + 1 && st.group) this.dropGroup(st);
      st.buildingBatch?.update(camera.position);
      updateLawn(st.group,camera.position);
      updateEstateGarden(st.group,camera.position);
      updateDistrictGreen(st.group,camera.position);
      if (!st.group && st.raw && !st.loading && far <= R && !this.buildQueue.includes(st)) this.buildQueue.push(st);
      if (far > R + 3 && !st.loading) this.states.delete(key);
    }
    // 한 프레임에 한 칸만 그림 (그리는 데 몇 ms 걸림 → 몰아서 하면 끊김)
    // Arrival order must not decide whether a facade is a shop or a home.
    // Build other ready cells while a neighbour's spatial index is pending.
    const slot = this.photoWalls ? this.buildQueue.findIndex(s =>
      this.states.get(s.key) !== s || Math.max(Math.abs(s.i-ci), Math.abs(s.j-cj)) > R+1 ||
      this.frontageReady(s)) : 0;
    const next = slot < 0 ? undefined : slot === 0 ? this.buildQueue.shift() : this.buildQueue.splice(slot, 1)[0];
    if (next) next.frontageWait = undefined;
    if (next && this.states.get(next.key) === next) {
      const far = Math.max(Math.abs(next.i - ci), Math.abs(next.j - cj));
      if (far <= R + 1) { next.group = this.buildGroup(next); this.group.add(next.group); this.info.built++; giWorldBus.built(this, next); }
    } else {
      // 이 프레임에 칸을 안 그렸으면 거리 세부 한 단계
      this.detailQueue = this.detailQueue.filter((s) => s.group && (s.detail ?? 2) < 2);
      // 가까운 칸 먼저
      this.detailQueue.sort((a, b) => Math.max(Math.abs(a.i - ci), Math.abs(a.j - cj)) - Math.max(Math.abs(b.i - ci), Math.abs(b.j - cj)));
      const d = this.detailQueue[0];
      if (d) this.streetDetail(d);
      else if (!this.replicaStage(focus)) this.guideStage(ci, cj);
    }
    // 부속물은 원래 지형·도로·표지판을 막지 않도록 프레임마다 가까운 한 칸씩.
    this.buildingPending = false;
    if (!next) {
      let pending: ChunkState | undefined, best = Infinity;
      for (const st of this.states.values()) {
        if (!st.group || !st.buildTrim) continue;
        const dx = Math.max(0, Math.abs(camera.position.x - (st.i + .5)*CHUNK) - CHUNK/2);
        const dz = Math.max(0, Math.abs(camera.position.z - (st.j + .5)*CHUNK) - CHUNK/2);
        const d = dx*dx + dz*dz;
        if (d < 245*245 && d < best) { best = d; pending = st; }
      }
      if (pending) {
        this.buildingPending = true;
        const batch = pending.buildTrim!();
        pending.buildTrim = undefined;
        if (batch) {
          pending.buildingBatch = batch;
          pending.group!.add(batch.mesh);
          batch.update(camera.position);
        }
      }
    }
    this.skyline?.update(ci,cj,this.states);
    this.info.chunks = [...this.states.values()].filter((s) => s.group).length;
    if (!this.spawnChecked) {
      const st = this.states.get(`${Math.floor(this.spawn.x / CHUNK)},${Math.floor(this.spawn.z / CHUNK)}`);
      if (st?.raw) {
        this.spawnChecked = true;
        const p = this.clampWalkable(this.spawn);
        if (Math.hypot(p.x - this.spawn.x, p.z - this.spawn.z) > 0.05) this.onRelocate?.(p);
      }
    }
  }

  // FrontageIndex and shop matching read the eight adjacent cells. Snapshot
  // only neighbours already requested for this view. A failed request may be
  // retried independently. Neither GPU work nor neighbour groups are required.
  private frontageReady(st: ChunkState) {
    if (!st.frontageWait) {
      const pending: ChunkState[] = [];
      for (let i=st.i-1; i<=st.i+1; i++) for (let j=st.j-1; j<=st.j+1; j++) {
        const n = this.states.get(`${i},${j}`);
        if (n && n !== st && n.loading && !n.indexed) pending.push(n);
      }
      if (!pending.length) return true;
      st.frontageWait = pending;
    }
    return !st.frontageWait.some(n => n.loading && !n.indexed && this.states.get(n.key) === n);
  }

  /** 못 받은 칸을 다시 받아 볼 때 (서버가 꺼져 있는 동안 매 프레임 다시 요청하지 않게) */
  private retryAt = new Map<string, number>();
  private fetchChunk(st: ChunkState) {
    const x0 = st.i * CHUNK, z0 = st.j * CHUNK;
    Promise.all([
      fetch(`/api/seoul/chunk?cx=${st.i}&cz=${st.j}`).then((r) => { if (!r.ok) throw new Error(`chunk ${r.status}`); return r.json(); }),
      this.terrain.ensure(x0 - 10, z0 - 10, x0 + CHUNK + 10, z0 + CHUNK + 10),
      loadReplicas(toLocal),
      treesIn(x0, z0, x0 + CHUNK, z0 + CHUNK),
      crossingsIn(x0, z0, x0 + CHUNK, z0 + CHUNK),
      rapidChunk(st.i, st.j, CHUNK).catch(() => null),
      hdRoadsOn() ? hdStreetField(x0, z0).catch(() => null) : Promise.resolve(null),
      hdRoadsOn() ? openFacBlockersIn(x0 - 15, z0 - 15, x0 + CHUNK + 15, z0 + CHUNK + 15).catch(() => []) : Promise.resolve([]),
      this.landscape && hdRoadsOn() ? hdTreeSight(x0,z0,CHUNK).catch(()=>[]) : Promise.resolve([]),
      this.landscape?.ensure(x0-20,z0-20,x0+CHUNK+20,z0+CHUNK+20),
      this.infrastructure?.ready,
      this.landscape && !vegOn() ? coverIn(st.i,st.j) : Promise.resolve([]),
      this.blocks?.vertices(x0,z0),
      this.landscape && !vegOn() ? estateGardenIn(st.i,st.j) : Promise.resolve(undefined),
      this.landscape && !vegOn() ? estateBoundaryReady() : undefined,
      this.landscape && !vegOn() ? estatePlayReady() : undefined,
      this.infrastructure && this.terrain.enabled ? courtModelReady(st.i,st.j) : undefined,
      hdRoadsOn()&&!STREET_DATA ? lampSurvey(x0,z0,CHUNK).catch(()=>[]) : [],
      readyPlates(), loadGuideSigns(toLocal),
    ]).then(async ([raw, , , dt, cw, rb, hf, ob, sight, , , crowns, surface, garden, , , , lamps]) => {
      st.lampSurvey=lamps;
      st.crowns=crowns;
      st.surface=surface;
      st.garden=garden;
      if(surface && garden) applyEstateSurface(surface,garden);
      st.hdField = hf as StreetField | null;
      st.openBlockers = ob as OpenFacBlocker[];
      st.dataTrees = dt as DataTree[] | null;
      st.sight = sight;
      if (this.landscape) st.landStats = { signs: sight.filter(s => s.plate).length, blocked: 0, b1: 0 };
      st.crossWays = cw as CrossWay[];
      st.loading = false;
      if (this.states.get(st.key) !== st) return;
      st.raw = raw || { b: [], r: [], a: [], l: [], p: [], t: [] };
      // 신속 서울 건물 타일이 있으면 칸 건물을 그것으로 (복제 구역 spec 건물은 원래 것 그대로) — rapidBuildings.ts
      if (rb) st.raw!.b = mergeRapid(st.raw!.b as never, rb, x0, z0, CHUNK) as never;
      else applyBorderHomes(st.raw!.b as never,st.i,st.j);
      if (rb && this.icons) {
        st.loading = true;
        await this.icons.prepare(st.i, st.j, st.raw!.b);
        st.loading = false;
        if (this.states.get(st.key) !== st) return;
      }
      fixRoadWidths(st.raw!.r);   // 복제 구역: 사진대로 길 폭 (지하차도 진입로 등)
      normalizeOneway(st.raw!.r as never);   // 왕복 분리 큰길: 마주 보는 두 쪽이 겹치지 않게
      this.index(st);
      st.indexed = true;
      // 칸 자료가 칸 밖으로 뻗은 만큼(길 조각 끝 등)까지 땅 타일을 받은 뒤 그림 — 못 받은 타일 자리는 높이 0 이라 산에서 길이 꺼짐
      const bb = rawBounds(st.raw!);
      if (!bb || !this.terrain.enabled) { this.buildQueue.push(st); return; }
      st.loading = true;
      this.terrain.ensure(bb[0] - 12, bb[1] - 12, bb[2] + 12, bb[3] + 12).then(() => { st.loading = false; if (this.states.get(st.key) === st) this.buildQueue.push(st); });
    }).catch(() => { st.loading = false; if (this.states.get(st.key) === st) this.states.delete(st.key); this.retryAt.set(st.key, performance.now() + 5000); });
  }

  /** 캐릭터 질의용 색인 */
  private index(st: ChunkState) {
    const raw = st.raw!;
    // 걷기를 막는 건물: 땅에 닿은 것만 (공중 통로·차양·지붕만 있는 구조물(roof)은 아래로 지나갈 수 있음)
    //  building:part(서버에서 kind 'part')는 본 건물 외곽선이 이미 막으므로 빼고 — 외곽선 밖으로 나온 부분은 대개 차양·연결 통로
    // 복제 구역에서 사진에 없다고 확인해 지운 건물(yangjae.buildings.json remove)은 걷기도 막지 않음
    const removed = replicasIn(st.i * CHUNK - 60, st.j * CHUNK - 60, (st.i + 1) * CHUNK + 60, (st.j + 1) * CHUNK + 60).flatMap((a) => ((a.buildings ?? []) as unknown as BuildingSpec[]).filter((b) => b.remove));
    st.buildings = raw.b.filter(([pts, h, minH, kind, , , levels]) => minH < 2.5 && kind !== 'roof' && kind !== 'carport' && kind !== 'part' && !(removed.length && specFor(removed, pts)) && !this.isShelterStubBld(st, pts, h, levels ?? null)).map(([pts, h, , kind, name]) => ({ pts, bb: bbOf(pts), name, kind, h }));
    if (this.icons) {
      // 광화문 홍예는 열린 통로다. 원본 도형을 소유한 첫 칸에서만 교각 충돌을 만든다.
      st.buildings = st.buildings.flatMap((b): Poly[] => {
        const k = this.icons!.claudeClip(b.pts);   // Claude V5.1 host clip: block as the clipped pieces
        if (k) return k.map((pts) => ({ ...b, pts, bb: bbOf(pts) }));
        const icon = this.icons!.replacement(b.pts);
        if (!icon) return [b];
        if (icon.key !== 'gwang') return [{...b, name:icon.name}];
        const [i,j,x,z] = icon.source[0];
        if (i!==st.i || j!==st.j || Math.round(b.pts[0]*20)!==x || Math.round(b.pts[1]*20)!==z) return [];
        return icon.piers.map((pts,k) => ({...b,pts,bb:bbOf(pts),name:k===0?icon.name:null}));
      });
    }
    // Claude V5.1 standalone releases: a live model with no rapid host row lends its outline as a blocker (removed on release)
    this.icons?.claudeBlockers(st.i, st.j, st.buildings);
    st.water = raw.a.filter((a) => a[0] === 'water').map(([kind, rings]) => ({ pts: rings[0], bb: bbOf(rings[0]), name: null, kind }));
    st.parks = raw.a.filter((a) => a[0] === 'park' || a[0] === 'forest' || a[0] === 'playground' || a[0] === 'pitch').map(([kind, rings]) => ({ pts: rings[0], bb: bbOf(rings[0]), name: null, kind }));
    st.segs = [];
    for (const [kind, w, pts, , name] of raw.r) {
      for (let k = 2; k < pts.length; k += 2) st.segs.push({ ax: pts[k - 2], az: pts[k - 1], bx: pts[k], bz: pts[k + 1], w, kind, name, car: CAR.has(kind) });
    }
    st.trees = [];
    // 가로수: 서울은 실제 자료(자리·수종) 우선 배치, 자료 없는 곳만 규칙
    if (st.dataTrees) { for (const tr of this.placeDataTrees(st, st.dataTrees)) st.trees.push(tr); }
    else for (const tr of this.streetTrees(st)) st.trees.push(tr);
    // OSM 점 나무(raw.t): 차도·열린데이터 승차대/따릉이/그늘막 관통 제거 및 기배치 서울시 가로수와 3.5 m 중복 제거
    for (let k = 0; k < raw.t.length; k += 2) {
      const tx = raw.t[k], tz = raw.t[k + 1];
      if (st.hdField && hdCovers(st.hdField, tx, tz, 0.35)) continue;
      if (st.openBlockers?.length && hitOpenBlocker(st.openBlockers, tx, tz, 1.25)) continue;
      if (st.dataTrees && st.trees.some((tr) => Math.hypot(tr.x - tx, tr.z - tz) < 3.5)) continue;
      if(this.infrastructure&&taebongTreeConflict(tx,tz))continue;
      st.trees.push({ x: tx, z: tz, r: 0.35, name: '나무' });
    }
    if(this.infrastructure)st.trees.push(...districtIslandTrees(st.i*CHUNK,st.j*CHUNK,CHUNK));
    const land = this.landscape;
    if (land) st.trees = st.trees.filter(({x,z}) => {
      const obstacle = treeSightConflict(st.sight ?? [],x,z);
      if (obstacle) {
        st.landStats!.blocked++;
        if (obstacle.plate) st.landStats!.b1++;
        return false;
      }
      if (land.distance(x,z)>0 || hitOpenBlocker(st.openBlockers ?? [],x,z,1.1)) return false;
      if (st.hdField && hdCovers(st.hdField,x,z,.35)) return false;
      return !st.buildings.some(b => x>=b.bb[0]-.95 && x<=b.bb[2]+.95 && z>=b.bb[1]-.95 && z<=b.bb[3]+.95
        && (inPoly(b.pts,x,z) || nearestOnPoly(b.pts,x,z).d<.95));
    });
    if (this.infrastructure) st.trees=st.trees.filter(t=>!this.infrastructure!.solidAt(t.x,t.z,1.05)
      && !courtBlock(t.x,t.z,1.44,true) && !courtRootConflict(t.x,t.z,1.44) && !parkingCourtRoot(t.x,t.z) && !gardenAnnexBlocked(t.x,t.z,1.5));
    st.marks = [];
    for (const [name, kind, x, z] of raw.p) {
      if (kind === 'crossing') st.marks.push({ x, z, name: '횡단보도', kind: 'crosswalk' });
      else if (kind === 'traffic_signals') continue;
      else st.marks.push({ x, z, name: name || kindKo(kind) || kind, kind });
    }
    for (const b of st.buildings) if (b.name) { const c = centroid(b.pts); st.marks.push({ x: c.x, z: c.z, name: b.name, kind: `building:${b.kind}` }); }
    for (const t of st.trees.slice(0, 60)) st.marks.push({ x: t.x, z: t.z, name: t.name || '가로수', kind: 'tree' });
  }

  /** 큰길 인도에 가로수 (OSM엔 나무가 거의 없음 — 서울 큰길엔 10m마다 은행나무·플라타너스) */
  private streetTrees(st: ChunkState): Obstacle[] {
    const out: Obstacle[] = [];
    const r = rnd(st.i * 92821 + st.j * 7 + 3);
    for (const [kind, w, pts, flags] of st.raw!.r) {
      if (!BIG_ROAD.has(kind) || flags & 1) continue;
      let carry = r() * 10;
      for (let k = 2; k < pts.length; k += 2) {
        const ax = pts[k - 2], az = pts[k - 1], bx = pts[k], bz = pts[k + 1];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 0.1) continue;
        const nx = -(bz - az) / L, nz = (bx - ax) / L;
        for (let d = carry; d < L; d += 10) {
          const t = d / L, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          for (const side of [1, -1]) {
            const off = w / 2 + 1.1;
            const tx = x + nx * off * side, tz = z + nz * off * side;
            if (this.insideAny(st, tx, tz) || dropsAt('streetTrees', tx, tz)) continue;
            out.push({ x: tx, z: tz, r: 0.35, name: '가로수' });
          }
        }
        carry = (carry - L) % 10;
        if (carry < 0) carry += 10;
      }
    }
    return out;
  }
  /**
   * 자료 가로수 놓기: 건물 안이면 뺌, 지도 찻길 안이면(지도 길 폭이 실제보다 넓게 잡힌 곳) 그 길 가장자리 + 1.1m 인도 쪽으로 옮김
   */
  private placeDataTrees(st: ChunkState, list: DataTree[]) {
    const out: (Obstacle & { k: number })[] = [];
    for (const t of list) {
      let { x, z } = t;
      if(this.infrastructure&&taebongTreeConflict(x,z))continue;
      const row=this.infrastructure&&(naruteoTree(x,z) ?? districtTree(x,z));
      if(row)[x,z]=row;
      let inB = false;
      for (const b of st.buildings) if (x >= b.bb[0] && x <= b.bb[2] && z >= b.bb[1] && z <= b.bb[3] && inPoly(b.pts, x, z)) { inB = true; break; }
      if (inB) continue;
      // HD 보도 위 실측점은 OSM의 추정 도로 폭으로 이동시키지 않는다.
      const surveyed = this.landscape && paved(st.hdField,x,z);
      for (let it = 0; !surveyed && it < 2; it++) {
        let moved = false;
        for (const s of st.segs) {
          if (!s.car || s.kind === 'service') continue;
          const r = segDist(s, x, z);
          if (r.d < s.w / 2 + 0.3) {
            const vx = s.bx - s.ax, vz = s.bz - s.az, L = Math.hypot(vx, vz) || 1;
            let nx = -vz / L, nz = vx / L;
            // 길 가운데선에서 어느 쪽인지
            const t0 = Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / (L * L)));
            const px = s.ax + vx * t0, pz = s.az + vz * t0;
            if ((x - px) * nx + (z - pz) * nz < 0) { nx = -nx; nz = -nz; }
            x = px + nx * (s.w / 2 + 1.1); z = pz + nz * (s.w / 2 + 1.1);
            moved = true; break;
          }
        }
        if (!moved) break;
      }
      if (st.hdField && hdCovers(st.hdField, x, z, 0.35)) continue;
      // 가로수 1,163그루가 버스승차대·BRT·따릉이·그늘막을 관통하는 충돌 차단 (지붕·BIT 여유 반경 1.1 m)
      if (st.openBlockers?.length && hitOpenBlocker(st.openBlockers, x, z, 1.1)) continue;
      out.push({ x, z, r: 0.35, name: `가로수(${t.sp})`, k: treeKindOf(t.sp) });
    }
    return out;
  }
  /** NGII 1층 소형 승차대 캐노피가 일반 건물(실내 책상·책장 포함)로 압출되어 BRT·버스승차대와 겹치는 결함(436건+) 판별 */
  private isShelterStubBld(st: ChunkState, pts: Flat, h: number, levels: number | null): boolean {
    if (h > 6.5 || (levels !== null && levels > 1)) return false;
    let area2 = 0, cx = 0, cz = 0;
    const n = pts.length / 2;
    if (n < 3) return false;
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const x1 = pts[2 * k], z1 = pts[2 * k + 1], x2 = pts[2 * k2], z2 = pts[2 * k2 + 1];
      area2 += x1 * z2 - x2 * z1;
      cx += x1; cz += z1;
    }
    const area = Math.abs(area2) * 0.5;
    if (area > 150) return false;
    cx /= n; cz /= n;
    if (st.openBlockers?.length) {
      if (hitOpenBlocker(st.openBlockers, cx, cz, 2.0, BRT_ONLY)) return true;
      if (area < 48 && hitOpenBlocker(st.openBlockers, cx, cz, 1.0, SHELTER_ONLY)) return true;
    }
    if (st.hdField && area < 75 && hdCovers(st.hdField, cx, cz, 0)) return true;
    return false;
  }
  private insideAny(st: ChunkState, x: number, z: number, surveyedWall = false) {
    if (st.hdField && hdCovers(st.hdField, x, z, 0.35)) return true;
    if (st.openBlockers?.length && hitOpenBlocker(st.openBlockers, x, z, 0.45)) return true;
    for (const b of st.buildings) if (x >= b.bb[0] && x <= b.bb[2] && z >= b.bb[1] && z <= b.bb[3] && inPoly(b.pts, x, z)) return true;
    for (const s of st.segs) if (s.car) {
      const p = segDist(s, x, z);
      if (p.d >= s.w / 2 + .2) continue;
      // On a surveyed wall the guessed OSM width can extend beyond the HD
      // kerb. Require both a centreline inside the mapped lane and a clear
      // wall outside it. Keep the raw width on unmapped lanes and driveways.
      if (surveyedWall && st.hdField && s.kind === 'residential' &&
          sampleField(st.hdField, p.px, p.pz) < -.35 && sampleField(st.hdField, x, z) > .35) continue;
      return true;
    }
    return false;
  }

  private detailQueue: ChunkState[] = [];
  /** 연석·인도를 끊을 곳: 칸의 다른 찻길(폭 6m 이상) 위 */
  private cutForRoads(raw: RawChunk) {
    const cutSegs: [number, number, number, number, number, number][] = [];
    raw.r.forEach(([kind, w, pts], ri) => {
      if (!CAR.has(kind) || w < 6) return;
      for (let i = 0; i + 3 < pts.length; i += 2) cutSegs.push([pts[i], pts[i + 1], pts[i + 2], pts[i + 3], w / 2 + 0.6, ri]);
    });
    return (self: number) => (x: number, z: number) => {
      for (const [ax, az, bx, bz, r, ri] of cutSegs) {
        if (ri === self) continue;
        if (x < Math.min(ax, bx) - r || x > Math.max(ax, bx) + r || z < Math.min(az, bz) - r || z > Math.max(az, bz) + r) continue;
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) < r) return true;
      }
      return false;
    };
  }
  /** 거리 세부 한 단계: 0 = 거리 지도 → 아스팔트 바닥(교차로·둥근 모서리)·15cm 올린 인도·연석 세로 면·인도 바깥 턱, 1 = 시설물 */
  // The height grid contains deck returns in the river. Use the same bed for pier feet,
  // terrain and ground-level strips. The HD decks and lane paint retain their absolute Z.
  private surfaceBase(x: number, z: number) {
    const bed = this.landscape?.bed(x,z);
    if (bed !== undefined) return bed;
    const level = this.terrain.enabled && !this.structs ? this.icons?.riverAt(x,z) : undefined;
    return level === undefined ? this.terrain.at(x,z) : level - 0.68;
  }
  // (terrain-core 2026-12-15) 땅 찻길 판 바탕: 물 칸(bed 가 있는 칸)에서 12 m 안 HD 도색 노면이 있으면 (보도까지) max(bed, HD − 0.10) — 물길을 건너는 암거·작은 다리에서
  //  판이 물길 바닥으로 톱니처럼 꺼지던 것. 둑 땅(12·20 m 둘레 8 곳씩 + 제자리 terrain.at 최고)과 3 m 넘게 어긋난 HD(오류·큰 다리 상판)는 안 씀. 물 칸 밖은 surfaceBase 그대로.
  private laneWait = new Map<string, number>();
  private plateBase(x: number, z: number) {
    const base = this.surfaceBase(x, z);
    if (!this.hd || this.landscape?.bed(x, z) === undefined) return base;
    const at = [x, z], y = hdLaneY(x, z, 12, at);
    if (y === undefined || y === null || y - 0.10 <= base) return base;
    let bank = this.terrain.at(x, z);
    for (const rr of [12, 20]) for (let a = 0; a < 8; a++) { const v = this.terrain.at(x + rr * Math.cos(a * Math.PI / 4), z + rr * Math.sin(a * Math.PI / 4)); if (v > bank) bank = v; }
    return Math.abs(y - bank) < 3 || Math.abs(y - this.terrain.at(at[0], at[1])) < 3 ? y - 0.10 : base;   // 도색 자리 땅(HD 가 자료라 노면 − 0.1)과 3 m 안이어도 씀 — 물 칸이 둑길 보도까지 덮은 곳
  }

  private streetDetail(st: ChunkState) {
    const g = st.group!, raw = st.raw!;
    const x0 = st.i * CHUNK, z0 = st.j * CHUNK;
    if (this.hd && (st.detail ?? 0) === 0 && !hdLaneReady(x0 - 10, z0 - 10, x0 + CHUNK + 10, z0 + CHUNK + 10)) {   // 판 바탕이 HD 노면을 읽음 — 타일이 올 때까지 다음 차례로 (5 s 넘으면 그냥 지음)
      const w0 = this.laneWait.get(st.key) ?? performance.now(); this.laneWait.set(st.key, w0);
      if (performance.now() - w0 < 5000) return;
    }
    this.laneWait.delete(st.key);
    const H = (x: number, z: number) => this.plateBase(x, z);
    const extra = (g.userData.extra ??= { mats: [] as THREE.Material[], tex: [] as THREE.Texture[] }) as { mats: THREE.Material[]; tex: THREE.Texture[] };
    if ((st.detail ?? 0) === 0) {
      const tf0 = performance.now();
      const froads: FieldRoad[] = [];
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const rr = di || dj ? this.states.get(`${st.i + di},${st.j + dj}`)?.raw : raw;
        if (!rr) continue;
        rr.r.forEach((rd, ri) => {
          const [kind, w, pts] = rd;
          if (!CAR.has(kind) || kind === 'service' || kind === 'motorway' || w < 6) return;
          let near = false;
          for (let k = 0; k < pts.length && !near; k += 2) near = pts[k] > x0 - 20 - w && pts[k] < x0 + CHUNK + 20 + w && pts[k + 1] > z0 - 20 - w && pts[k + 1] < z0 + CHUNK + 20 + w;
          if (near) {
            const parts = (rd[3] & 1) && this.icons ? this.icons.outsideDeck(pts) : [pts];
            for (const part of parts) froads.push({ pts: part, w, id: (di + 1) * 30000 + (dj + 1) * 10000 + ri });
          }
        });
      }
      st.field = null;
      // 교차로 지도 (둘레 9칸 길)
      const jt = g.userData.jmask as { value: THREE.Texture } | undefined;
      if (jt) {
        const all: never[] = [];
        for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const rr = di || dj ? this.states.get(`${st.i + di},${st.j + dj}`)?.raw : raw; if (rr) all.push(...(rr.r as never[])); }
        const tex = junctionMask(all, x0, z0, st.crossWays ?? []);
        jt.value = tex; extra.tex.push(tex);
        hdEraseLanes(tex, x0, z0, st.hdField ?? null);          // roads=hd: HD 찻길 위 OSM 셰이더 차선 지움 (HD 없으면 그대로)
      }
      if (froads.length || st.hdField) {
        const fills = replicasIn(x0 - 20, z0 - 20, x0 + CHUNK + 20, z0 + CHUNK + 20).flatMap((a) => (a as { roadFill?: number[][][] }).roadFill ?? []);   // 복제 구역 찻길 바닥 다각형 (길 세션)
        const raised = replicasIn(x0 - 20, z0 - 20, x0 + CHUNK + 20, z0 + CHUNK + 20).flatMap((a) => (a as { raised?: number[][][] }).raised ?? []);   // 사진 연석선 안쪽을 인도로 (길 세션)
        const field = st.hdField
          ? mergeHdField(st.hdField, streetField(hdFilterRoads(froads, st.hdField), x0, z0, fills, raised))   // roads=hd: 찻길 = HD 바닥 ∪ HD 없는 OSM 길, 핵심부 = 복제
          : streetField(froads, x0, z0, fills, raised);
        if(this.infrastructure)metroGround(field);
        PROF.field += performance.now() - tf0;
        st.field = field;
        st.surfField = { x0, z0, d: field.d, w: field.w };
        const fo = { tex: field.tex, x0, z0 };
        // 복제 구역과 겹치면: 원 밖은 원래 보도, 원 안은 거리뷰대로 회색 보도블록 (판 두 장)
        const rep = replicasIn(x0, z0, x0 + CHUNK, z0 + CHUNK)[0];
        const ra = rep ? { x: rep.cx, z: rep.cz, r: (rep as { walkRadius?: number }).walkRadius ?? rep.radius } : undefined;   // 복제 넓은 보도 원 (2026-12-12 길 감사 diff, 메인이 넣음: 핵심 상자 전체; 없으면 radius)
        const fillMat = cutBoth(roadMaterial(fo)), walkMat = cutBoth(sidewalkMaterial(fo, ra && { ...ra, inside: false }));
        if (this.landscape && !ra) varyPavers(walkMat);
        extra.mats.push(fillMat, walkMat); extra.tex.push(field.tex);
        const plateN = st.surface ? 80 : 40;   // 땅 그물 n 과 같게 (buildGroup: surface 칸 80) — 2.5 m 땅 꼭짓점이 5 m 판 삼각형 위로 나오던 것 (abovemesh.py r2 3,851 점, 2026-12-14 terrain-core)
        const fill = new THREE.Mesh(chunkPlane(x0, z0, H, 0.1, plateN), fillMat); fill.name = 'street-fill'; fill.receiveShadow = true; g.add(fill);
        const top = new THREE.Mesh(chunkPlane(x0, z0, H, 0.26, plateN), walkMat); top.name = 'street-walk'; top.receiveShadow = true; g.add(top);
        if (ra) {
          const greyMat = cutBoth(sidewalkMaterial(fo, { ...ra, inside: true })); extra.mats.push(greyMat);
          const top2 = new THREE.Mesh(chunkPlane(x0, z0, H, 0.26, plateN), greyMat); top2.name = 'street-walk'; top2.receiveShadow = true; g.add(top2);
        }
        const portalGap = this.infrastructure
          ? (x:number,z:number)=>!metroPortal(x,z) && (!st.hdField || !approachPortal(x,z)) : undefined;
        const curbFace = contourWalls(field, 0, H, 0.09, 0.265, -1, portalGap);
        if (curbFace) { const m = new THREE.Mesh(curbFace, this.smats.curb); m.receiveShadow = true; m.castShadow = true; g.add(m); }
        const inRep = (x: number, z: number) => !!ra && Math.hypot(x - ra.x, z - ra.z) < ra.r;
        const outer = contourWalls(field, SW, H, -0.03, 0.265, 1, ra ? (x, z) => !inRep(x, z) && (!portalGap || portalGap(x,z)) : portalGap);
        if (outer) { const m = new THREE.Mesh(outer, this.smats.curb); m.receiveShadow = true; g.add(m); }
        if (ra) {
          const wide = contourWalls(field, WIDE, H, -0.03, 0.265, 1, inRep);
          if (wide) { const m = new THREE.Mesh(wide, this.smats.curb); m.receiveShadow = true; g.add(m); }
        }
      }
      if (this.landscape) {
        const field = st.field ?? st.hdField;
        if (field) Object.assign(st.landStats!,treeBeds(g,this.landscape,field,H,st.trees,st.openBlockers ?? [],st.sight ?? []));
        st.landStats!.paths = cyclePaths(g,this.landscape,field,H,raw.r,st.trees);
      }
      PROF.walls += performance.now() - tf0;
      st.detail = 1;
      return;
    }
    // 길거리 시설물: 가로등·신호등·횡단보도·점자블록·볼라드·표지·방호울타리·초록 표지판
    const tf1 = performance.now();
    const fld = st.field ?? null;
    const inWater = st.water.length
      ? (wx: number, wz: number) => st.water.some((w) => wx >= w.bb[0] && wx <= w.bb[2] && wz >= w.bb[1] && wz <= w.bb[3] && inPoly(w.pts, wx, wz))
      : undefined;
    const f = buildFurniture(raw.r as never, raw.p as never, H, this.cutForRoads(raw), this.places as never, st.i * 7919 + st.j * 104729, fld ? (x, z) => sampleField(fld, x, z) : undefined, st.crossWays ?? [], [x0, z0, x0 + CHUNK, z0 + CHUNK], { postY: this.postBase, surveyedLamps: st.lampSurvey, streetData: STREET_DATA, hdFac: !STREET_DATA && !!st.hdField && hdHasFacAt(x0 + CHUNK * 0.5, z0 + CHUNK * 0.5), hdCross: !STREET_DATA && !!st.hdField, ...(st.hdField ? { noPaint: (x: number, z: number) => hdCovers(st.hdField!, x, z, 3) } : {}), noFence: (x,z) => !!(st.openBlockers?.length && hitOpenBlocker(st.openBlockers, x, z, 1.5, FENCE_CLEAR_KINDS)) ||
        !!(this.infrastructure && st.hdField && (approachFence(x,z)||hospitalHedge(x,z))), inWater });
    for (const o of f.objs) g.add(o);
    if(this.infrastructure){
      buildDistrictUtility(g,x0,z0,CHUNK,this.postBase);
      buildSeooreungCorner(g,x0,z0,CHUNK,this.postBase);
    }
    // 자료 길가 시설 (streetFurniture.ts): 서는 자리 위면 = 거리 지도에서 찻길 밖이면 보도 높이(+0.26, 지금 지도의 보도), 아니면 땅.
    //  hd-roads 보도 타일이 켜지면 그 높이 함수로 바꿈
    if (STREET_DATA) {
      streetFurnitureChunk(x0,z0,CHUNK,H,this.postBase)
        .then((sg) => { if (sg && st.group === g) g.add(sg); });
    }
    extra.mats.push(...f.mats); extra.tex.push(...f.tex);
    st.guideField = fld; st.guidesDone = false;
    if (!this.guidePending.includes(st)) this.guidePending.push(st);
    st.field = null;
    st.detail = 2;
    PROF.furn += performance.now() - tf1;
  }

  /**
   * 실제 도로안내표지 단계 (칸 시설물 다음): 그 둘레 지명(places)이 읽힌 뒤에 세움 — 왼쪽·앞·오른쪽 지명으로 진행 방향을 맞추기 때문
   * 길은 둘레 9칸 것을 씀 (표지 좌표 옆 길이 옆 칸에 있을 수 있음)
   */
  private guidePending: ChunkState[] = [];
  /** 복제 구역 (거리뷰로 옮겨 지은 것): 가까워지면 지형을 받아 한 번 짓고, 멀어지면 버림 */
  private replicas = new Map<string, ReplicaBuilt | 'loading'>();
  private replicaStage(focus: THREE.Vector3) {
    for (const a of replicaList()) {
      const d = Math.hypot(focus.x - a.cx, focus.z - a.cz), have = this.replicas.get(a.area);
      if (d > 1500 && have && have !== 'loading') { this.group.remove(have.group); have.dispose(); this.replicas.delete(a.area); continue; }
      if (d > 900 || have) continue;
      this.replicas.set(a.area, 'loading');
      const R = a.radius + 20;
      this.terrain.ensure(a.cx - R, a.cz - R, a.cx + R, a.cz + R).then(() => {
        if (this.replicas.get(a.area) !== 'loading') return;
        const built = buildReplica(a, (x, z) => this.terrain.at(x, z));
        this.replicas.set(a.area, built); this.group.add(built.group);
      });
      return true;
    }
    return false;
  }
  private guideStage(ci: number, cj: number) {
    this.guidePending = this.guidePending.filter((q) => q.group && !q.guidesDone);
    if (!this.guidePending.length || this.placesLoading || !this.placesAt || !routesReady()) return false;
    this.guidePending.sort((a, b) => Math.max(Math.abs(a.i - ci), Math.abs(a.j - cj)) - Math.max(Math.abs(b.i - ci), Math.abs(b.j - cj)));
    const st = this.guidePending[0];
    const x0 = st.i * CHUNK, z0 = st.j * CHUNK;
    if (Math.hypot(x0 + CHUNK / 2 - this.placesAt.x, z0 + CHUNK / 2 - this.placesAt.z) > 4500) return false;   // 지명이 아직 먼 곳 것
    st.guidesDone = true;
    const gs = guideSignsIn(x0, z0, x0 + CHUNK, z0 + CHUNK);
    const fld = st.guideField ?? null; st.guideField = null;
    if (!st.group || !st.raw) return true;
    const H = (x: number, z: number) => this.terrain.at(x, z);
    const fD = fld ? (x: number, z: number) => sampleField(fld, x, z) : undefined;
    const extra = (st.group.userData.extra ??= { mats: [] as THREE.Material[], tex: [] as THREE.Texture[] }) as { mats: THREE.Material[]; tex: THREE.Texture[] };
    const add = (f: { objs: THREE.Object3D[]; mats: THREE.Material[]; tex: THREE.Texture[] }) => { for (const o of f.objs) st.group!.add(o); extra.mats.push(...f.mats); extra.tex.push(...f.tex); };
    // 길마다 노선 (칸 자료에 한 번)
    const routesOfState = (q: ChunkState) => (q.roadRoutes ??= matchRoadRoutes(q.raw!.r as never, q.i, q.j));
    if(!gs.length)return true;
    const near: unknown[] = [], nearRoutes: RouteTag[][] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const n = this.states.get(`${st.i + a},${st.j + b}`); if (n?.raw?.r) { near.push(...(n.raw.r as unknown[])); nearRoutes.push(...routesOfState(n)); } }
    add(buildGuideSigns(gs, near as never, this.places as never, H, fD, nearRoutes, [x0, z0, x0 + CHUNK, z0 + CHUNK], this.postBase));
    return true;
  }

  private dropGroup(st: ChunkState) {
    if (!st.group) return;
    giWorldBus.dropped(st.key);
    this.infrastructure?.drop(st.key);
    st.buildTrim = undefined;
    st.buildingBatch?.dispose();
    st.buildingBatch = undefined;
    this.group.remove(st.group);
    st.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      const geo = (o as THREE.Mesh).geometry;
      if (geo && !geo.userData.shared) geo.dispose();
    });
    const extra = st.group.userData.extra as { mats: THREE.Material[]; tex: THREE.Texture[] } | undefined;
    if (extra) { extra.mats.forEach((m) => m.dispose()); extra.tex.forEach((t) => t.dispose()); }
    // 칸마다 만든 외벽 재질·이름 글자 판
    const own = st.group.userData.own as { mats: THREE.Material[]; tex?: THREE.Texture; sky?: ResidenceSky } | undefined;
    if (own) { own.mats.forEach((m) => m.dispose()); own.tex?.dispose(); own.sky?.dispose(); }
    st.group = null;
    st.detail = 2; st.field = null; st.guideField = null; st.surfField = null; st.guidesDone = false;
    // 다시 가까워지는 순간에만 캐시한 원자료로 재생성한다.
  }

  // ── 칸 하나 그리기 (재질별로 하나의 메시로 합침 → 칸당 그리기 호출 ~10개)
  private buildGroup(st: ChunkState): THREE.Group {
    const g = new THREE.Group();
    const raw = st.raw!;
    const x0 = st.i * CHUNK, z0 = st.j * CHUNK;
    const H = (x: number, z: number) => this.surfaceBase(x, z);
    const land = this.landscape;
    const waterH = (x: number, z: number) => {
      const h = land?.water(x,z);
      return h !== undefined && Number.isFinite(h) ? h : (this.terrain.enabled ? this.icons?.riverAt(x,z) : undefined) ?? H(x,z);
    };
    // 땅 (지형을 따라 땅 자료 격자 간격(5 m)으로, 땅 자료 격자점과 같은 자리 → 길·면과 높이가 어긋나지 않음. 전역 땅 끔이면 10×10)
    {
      const n = st.surface ? 80 : this.terrain.enabled ? Math.max(10, Math.round(CHUNK / groundStep())) : 10, pos: number[] = [], idx: number[] = [];
      const canopy:number[]=[];
      const terrainLayer = land && (st.surface || raw.a.some(([k])=>k==='water'||k==='forest'||k==='park'||k==='plaza') || H(x0+100,z0+100)>60);
      for (let a = 0; a <= n; a++) for (let b = 0; b <= n; b++) {
        const x = x0 + (b / n) * CHUNK, z = z0 + (a / n) * CHUNK;
        pos.push(x,(terrainLayer ? this.terrain.at(x,z) : H(x,z))-.02,z);
        if (terrainLayer) canopy.push(land.density(x,z),0,0);
      }
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const p = a * (n + 1) + b; idx.push(p, p + n + 1, p + 1, p + 1, p + n + 1, p + n + 2); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      if (st.surface) geo.setAttribute('aSurvey',new THREE.BufferAttribute(st.surface,4,true));
      if (terrainLayer) geo.setAttribute('color',new THREE.Float32BufferAttribute(canopy,3));
      const m = new THREE.Mesh(geo,terrainLayer ? mappedGround(g,land.mats.earth,x0,z0,raw.a,!!st.surface,st.crowns) : this.smats.ground);
      if (terrainLayer) m.name='land-earth';
      m.receiveShadow = true;
      g.add(m);
    }
    // 면 (공원·물·주차장 …): 층마다 조금씩 위로
    const areaGeos: THREE.BufferGeometry[] = [], waterGeos: THREE.BufferGeometry[] = [], phGeos = new Map<THREE.Material, THREE.BufferGeometry[]>();
    raw.a.forEach(([kind, rings], order) => {
      if (land && (kind==='forest'||kind==='park'||kind==='plaza')) return;
      // OSM land-use extents can cover an entire apartment compound. Their
      // flat overlays used to hide the measured lawn and paving underneath.
      if(st.surface && (kind==='residential'||kind==='commercial'||kind==='school'))return;
      const wet = kind === 'water';
      const tint = new THREE.Color(AREA_COLOR[kind] || '#cccccc');
      const geo = fillPolygon(rings,wet ? waterH : H,land && wet ? .045 : .03 + order*.004,tint);
      if (!geo) return;
      if (land && wet) {
        const pos = geo.getAttribute('position'), shore = new Float32Array(pos.count);
        for (let i=0;i<pos.count;i++) shore[i] = Math.max(0,Math.min(32,land.distance(pos.getX(i),pos.getZ(i))));
        geo.setAttribute('aShore',new THREE.BufferAttribute(shore,1));
      }
      const pm = wet ? null : areaSurface(kind);   // ?mat=ph (끄면 null = 예전 콘크리트 × AREA_COLOR)
      if (pm) { let l = phGeos.get(pm); if (!l) phGeos.set(pm, (l = [])); l.push(geo); } else (wet ? waterGeos : areaGeos).push(geo);
    });
    this.addMerged(g, areaGeos, this.smats.area, true);
    for (const [pm, gs] of phGeos) this.addMerged(g, gs, pm, true);   // ?mat=ph 공유 재질 (dropGroup 이 지우지 않음)
    if (!this.structs) this.addMerged(g, waterGeos, land?.mats.water ?? this.smats.water, true);
    if (land) {
      st.landStats!.shore = shoreMesh(g,land,raw.a,(x,z)=>this.terrain.at(x,z));
    }
    // 길: 큰길은 인도 띠(회색 보도) 위에 차도(아스팔트), 좁은 길·보행로는 한 띠
    const walkGeos: THREE.BufferGeometry[] = [], roadGeos: THREE.BufferGeometry[] = [], lineGeos: THREE.BufferGeometry[] = [], curbGeos: THREE.BufferGeometry[] = [];
    const realRoads = this.real && this.photoWalls;
    // 연석·인도를 끊을 곳: 이 칸의 다른 찻길(폭 6m 이상) 위
    const cutSegs: [number, number, number, number, number, number][] = [];
    raw.r.forEach(([kind, w, pts], ri) => {
      if (!CAR.has(kind) || w < 6) return;
      for (let i = 0; i + 3 < pts.length; i += 2) cutSegs.push([pts[i], pts[i + 1], pts[i + 2], pts[i + 3], w / 2 + 0.6, ri]);
    });
    const cutFor = (self: number) => (x: number, z: number) => {
      for (const [ax, az, bx, bz, r, ri] of cutSegs) {
        if (ri === self) continue;
        if (x < Math.min(ax, bx) - r || x > Math.max(ax, bx) + r || z < Math.min(az, bz) - r || z > Math.max(az, bz) + r) continue;
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) < r) return true;
      }
      return false;
    };
    raw.r.forEach(([kind, w, pts, flags], ri) => {
      const bridge = (flags & 1) !== 0;
      const yOf = bridge ? bridgeY(pts, H) : H;
      const strips = bridge && this.icons ? this.icons.outsideDeck(pts) : [pts];
      if (!strips.length) return;
      if (CAR.has(kind)) {
        const sidewalk = kind !== 'service' && kind !== 'motorway' && !kind.endsWith('_link');
        if (sidewalk && !realRoads) walkGeos.push(ribbon(pts, w + 6, yOf, 0.07, new THREE.Color(this.real ? '#b9b4ab' : '#cfcac1')));
        const cls = kind === 'motorway' || kind === 'trunk' || kind === 'primary' ? 2 : kind === 'secondary' || kind === 'tertiary' ? 1 : 0;
        // roads=hd (2026-12-12, hd-roads 세션 diff, 메인이 넣음): HD 찻길(+3 m)이 덮은 구간은 띠를 빼고 남은 OSM 구간만 — 거리장 판이 HD 바닥대로 깖. 끄면 그대로
        const pieces = st.hdField ? hdFilterRoads(strips.map(pts => ({ pts, w, id: ri })), st.hdField).map((q) => q.pts) : strips;
        for (const pp of pieces) roadGeos.push(ribbon(pp, w, yOf, 0.11, new THREE.Color(this.real ? '#4a4c50' : '#62656b'), realRoads ? ((flags & 2) ? 1 : 0) + cls * 2 : -1));
        if (!realRoads && w >= 9 && !(flags & 2)) lineGeos.push(ribbon(pts, 0.32, yOf, 0.13, new THREE.Color('#e9c23d'))); // 가운데 노란 중앙선
        // 연석(높이 15cm) + 올린 인도 (교차로·골목 입구·길 끝은 비움)
        if (OLD_STRIPS && realRoads && sidewalk && w >= 6) { // (예전 방식: 길 조각마다 띠 — 거리 지도 방식으로 바뀜)
          const hw = w / 2, cut = cutFor(ri);
          for (const sg of [1, -1]) {
            const curb = sideBand(pts, sg * hw, sg * (hw + 0.25), yOf, 0.26, 0.15, 7, cut, new THREE.Color('#ffffff'));
            if (curb) curbGeos.push(curb);
            const walk = sideBand(pts, sg * (hw + 0.25), sg * (hw + 3.0), yOf, 0.255, 0, 7, cut, new THREE.Color('#ddd8d0'));
            if (walk) walkGeos.push(walk);
          }
        }
      } else {
        // roads=hd: HD 정밀 도로·보도가 덮은 구간의 OSM 보행로 띠는 제거해 이중 겹침·갈색 띠 돌출 방지 (공원·골목 등 HD 외 구간은 유지)
        const wPieces = st.hdField ? hdFilterRoads(strips.map(pts => ({ pts, w, id: ri })), st.hdField).map((q) => q.pts) : strips;
        const col = new THREE.Color(kind === 'footway' || kind === 'pedestrian' ? (this.real ? '#b7a796' : '#d1bfa8') : kind === 'cycleway' ? '#b96b5c' : '#c9b9a2');
        for (const wp of wPieces) walkGeos.push(ribbon(wp, w, yOf, 0.09, col));
      }
    });
    this.addMerged(g, walkGeos, this.smats.walk, true);
    // 차도 띠: 칸마다 재질 (교차로 지도 텍스처는 거리 세부 0단계에서 둘레 칸 길까지 보고 채움)
    if (realRoads) {
      const jt = { value: BLANK_J as THREE.Texture };
      const rm = cutBoth(roadMaterial(undefined, { tex: jt, x0: st.i * CHUNK, z0: st.j * CHUNK, size: JMASK.N * JMASK.RES }));
      (g.userData.extra ??= { mats: [] as THREE.Material[], tex: [] as THREE.Texture[] }).mats.push(rm);
      g.userData.jmask = jt;
      this.addMerged(g, roadGeos, rm, true);
    } else this.addMerged(g, roadGeos, this.smats.road, true);
    this.addMerged(g, lineGeos, this.smats.line, false);
    if (curbGeos.length) this.addMerged(g, curbGeos, this.smats.curb, true);
    // 거리 지도(아스팔트 바닥·올린 인도·연석)와 길거리 시설물은 다음 프레임들에 나눠서 (한 프레임이 길어지지 않게)
    if (realRoads) { st.detail = 0; this.detailQueue.push(st); }
    // 건물 (사진 벽이면 종류별 사진 재질로 나눠 합침: 아파트·주거 = 회반죽, 주택·학교·교회 = 벽돌, 상가·사무 = 콘크리트)
    const walls: Record<string, THREE.BufferGeometry[]> = { wall: [], wallPlaster: [], wallBrick: [], wallConcrete: [] };
    const roofs: THREE.BufferGeometry[] = [];
    // 외벽 세트: 종류(아파트·빌라·상가·사무·주택·학교·공장·교회)마다 무늬, 층수를 알면 실제 층마다 창 한 줄
    // 복제 구역 건물 (yangjae.buildings.json): 거리뷰대로 지은 건물은 규칙 외벽에서 빼고 replicaBuildings 로 (remove = 사진에 없는 건물)
    const repSpecs = replicasIn(st.i * CHUNK - 60, st.j * CHUNK - 60, (st.i + 1) * CHUNK + 60, (st.j + 1) * CHUNK + 60).flatMap((a) => (a.buildings ?? []) as unknown as BuildingSpec[]);
    const repBuilt: BuiltBuilding[] = [];
    if (repSpecs.length) {
      const mine = (s: BuildingSpec) => Math.floor(s.key[0] / CHUNK) === st.i && Math.floor(s.key[1] / CHUNK) === st.j;
      for (const s of repSpecs) {
        if (s.remove || !mine(s)) continue;
        let src: RawChunk['b'][number] | null = null;
        for (let di = -1; di <= 1 && !src; di++) for (let dj = -1; dj <= 1 && !src; dj++) {
          const rr = di || dj ? this.states.get(`${st.i + di},${st.j + dj}`)?.raw : raw;
          for (const q of rr?.b ?? []) if (specFor([s], q[0])) { src = q; break; }
        }
        if (!src && !s.footprint) continue;
        const fp = s.footprint ? s.footprint.flat() : src![0];
        repBuilt.push(buildSpecBuilding(s, src ? src[0] : null, minBaseY(fp, H, this.terrain.real3d), src ? src[1] : 10));
      }
    }
    const planB = (repSpecs.length ? raw.b.filter(([pts]) => !specFor(repSpecs, pts)) : raw.b)
      .filter(([pts]) => !this.icons?.replacement(pts))
      .flatMap((r) => {   // Claude V5.1 host clip: a neighbour row reaching into a live release outline is built as the row minus the outline
        const k = this.icons?.claudeClip(r[0]); if (!k) return [r];
        const info = rapidInfoOf(r[0]);
        return k.map((p) => { if (info) clipInfo.set(p, info); return [p, ...r.slice(1)] as typeof r; });
      })
      .filter(([p,h,mh,,,,fl])=>{
        if(!this.infrastructure||!isRicenzCabin(p,h,mh,fl))return true;
        ricenzCabin(g,(x,z)=>planeH(H,x,z));
        return false;
      })
      .filter(([pts, h, , , , , levels]) => !this.isShelterStubBld(st, pts, h, levels ?? null));
    const plan = planB.map(([pts, h, minH, kind, name, colour, levels]) => {
      const r = rnd(Math.round(pts[0] * 10) ^ Math.round(pts[1] * 10));
      const fc0 = this.photoWalls ? facadeOf(kind, h, minH, levels ?? null, colour, r) : null;
      const rp = rapidInfoOf(pts) ?? clipInfo.get(pts), fc = fc0 && rp ? rapidFacade(fc0, rp) : fc0;   // 신속 건물: 외벽 종류(유리/석재)
      return { pts, h, minH, kind, name, colour, r, fc, levels, rp, label: fc ? wallLabel(fc.fac[0], name) : null,
        shops: [] as { name: string; kind: string; x: number; z: number }[], kw: -1, slot: -1, bb: bbOf(pts),
        foot: null as Footprint | null, base: 0, top: 0 };
    });
    const items: AtlasItem[] = [];
    const neighbourhood=this.photoWalls?this.near(x0+CHUNK/2,z0+CHUNK/2):[];
    const fronts = this.photoWalls && plan.length ? new FrontageIndex(neighbourhood,x0,z0,CHUNK,st.hdField) : null;
    // Keep delayed neighbours in the reflection without rebuilding the street.
    // A field copies only heights and directions, never a reference to a chunk.
    for(const neighbour of neighbourhood){
      const other:ResidenceSky|undefined=neighbour.group?.userData.own?.sky;
      other?.ingest(st,H);
    }
    if (this.photoWalls) {
      // 지도 가게(편의점·약국·식당 …) → 들어 있는(없으면 10m 안 가장 가까운) 건물의 1층 간판
      //  이름 있는 가게 = 실제 간판 (브랜드는 패러디), 이름 없는 가게 = 업종 이름
      const x0c = st.i * CHUNK - 40, z0c = st.j * CHUNK - 40, x1c = (st.i + 1) * CHUNK + 40, z1c = (st.j + 1) * CHUNK + 40;
      const pois = [...raw.p];
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const nb = this.states.get(`${st.i + di},${st.j + dj}`)?.raw;
        if (nb) for (const q of nb.p) if (q[2] > x0c && q[2] < x1c && q[3] > z0c && q[3] < z1c) pois.push(q);
      }
      // Rows replaced by a landmark or Claude V5.1 model carry their shops on the model. Skip POIs nearer to such a row,
      // else they jump to the nearest visible neighbour's 1F while the release is live (T4 2026-12-17).
      const gone = this.icons ? raw.b.filter(([pts]) => this.icons!.replacement(pts)).map(([pts]) => ({ pts, bb: bbOf(pts) })) : [];
      for (const [pname, pkind, px, pz] of pois) {
        if (!pkind) continue;
        if (this.icons?.shopOwned(px, pz)) continue;   // inside / within 3 m of a Claude release outline: its model carries the shop, in every chunk
        const w = wordForKind(pkind);
        if (w < 0) continue;
        let best: (typeof plan)[number] | null = null, bd = 10;
        for (const b of plan) {
          if (px < b.bb[0] - bd || px > b.bb[2] + bd || pz < b.bb[1] - bd || pz > b.bb[3] + bd) continue; // 상자 밖이면 볼 것도 없음
          const d = polyDist(b.pts, px, pz);
          // 겹친 건물(지도 + 브이월드) 안이면 더 큰 쪽 — 앞에 보이는 벽에 간판이 붙게
          const area = (b.bb[2] - b.bb[0]) * (b.bb[3] - b.bb[1]);
          if (d < bd || (d === 0 && bd === 0 && best && area > (best.bb[2] - best.bb[0]) * (best.bb[3] - best.bb[1]))) { bd = d; best = b; }
        }
        if (gone.some((g) => px >= g.bb[0] - bd && px <= g.bb[2] + bd && pz >= g.bb[1] - bd && pz <= g.bb[3] + bd && polyDist(g.pts, px, pz) < bd)) continue;   // nearer to a replaced row: skip
        if (!best || best.minH >= 0.5) continue;
        if (best.kw < 0) best.kw = w; // 간판 칸이 모자라면 쓸 업종
        if (pname && best.shops.length < 6 && !best.shops.some((q) => q.name === pname)) best.shops.push({ name: pname, kind: pkind, x: px, z: pz });
      }
      for (const b of plan) {
        const style = b.fc!.fac[0];
        if (b.minH >= .5 || b.h < 2.6 || (style > 6) || (style === 0 && b.kw < 0 && (b.kind !== 'yes' || b.h < 6))) continue;
        const retail = style === FACADE.SHOP || (style === FACADE.OFFICE && b.kind === 'retail');
        const eligible = retail || (b.kw >= 0 && style <= 5 && (style !== FACADE.APT || !!b.shops.length));
        b.foot = fronts!.plan(b.pts, b.shops, eligible);
        if(style===FACADE.APT)respectObservedGround(b.pts,b.foot);
        const ft = b.foot.front;
        if (!ft) continue;
        ft.word = b.kw;
      }
      // 글자 판 64칸: 건물 이름, 실제 가게, 그 뒤 남은 곳만 일반 업종으로 채운다.
      const rank = (st: number) => (st === FACADE.SCHOOL ? 0 : st === FACADE.OFFICE ? 1 : st === FACADE.CHURCH ? 2 : st === FACADE.APT ? 3 : st === FACADE.SHOP ? 4 : st === FACADE.VILLA ? 5 : 6);
      const nameSlot = new Map<string, number>();
      for (const b of [...plan].filter((b) => b.label).sort((a, c) => rank(a.fc!.fac[0]) - rank(c.fc!.fac[0]) || c.h - a.h)) {
        let k = nameSlot.get(b.label!);
        if (k === undefined && nameSlot.size < 10) { k = items.length; items.push({ type: 'name', text: b.label! }); nameSlot.set(b.label!, k); }
        b.slot = k ?? -1;
      }
      const retail = plan.filter(b => b.foot?.front).sort((a,c) => c.shops.length-a.shops.length);
      for (const b of retail) for(const ft of [b.foot!.front,b.foot!.corner]) {
        if(!ft) continue;
        const f = b.foot!.faces[ft.face];
        const shops = ft.indices.map(i=>b.shops[i]).sort((a,c) => (a.x-c.x)*f.ux + (a.z-c.z)*f.uz);
        const n = Math.min(shops.length, CHUNK_SLOTS - items.length, shopBays(f.length));
        if (n <= 0) continue;
        ft.first = items.length;
        ft.count = n;
        for (let i = 0; i < n; i++) items.push({ type: 'sign', text: shops[i].name, room: roomForShop(shops[i].name, shops[i].kind) });
      }
      const signs = items.length - nameSlot.size, defaults = new Map<number,number>();
      for (const b of retail) {
        const ft = b.foot!.front!;
        if (ft.count) continue;
        if (ft.word < 0) { ft.word = -2; continue; } // 상호·업종 근거가 없는 점포는 유리만 남긴다.
        const text = SIGN_WORDS[ft.word];
        if (!defaults.has(ft.word) && items.length<CHUNK_SLOTS) {
          defaults.set(ft.word, items.length);
          items.push({type:'sign', text, room:roomForShop(text,''), generic:true});
        }
        ft.first = defaults.get(ft.word) ?? -1;
        ft.count = ft.first<0 ? 0 : 1;
      }
      // 세로판은 빈 슬롯만 이용한다. 실제 상호를 밀어내지 않는다.
      const blades = new Map<string,number>();
      for (const it of items.slice()) {
        if (it.type!=='sign' || items.length>=CHUNK_SLOTS) continue;
        const label=parodyText(it.text).replace(/\s+|\(.*?\)/g,'');
        if (!/^[가-힣]{1,5}$/.test(label)) continue;
        if (!blades.has(label)) {blades.set(label,items.length); items.push({type:'blade',text:label});}
        it.blade=blades.get(label);
      }
      g.userData.textStats = { names: nameSlot.size, named: plan.filter((b) => b.slot >= 0).length, signs, shopBuildings: retail.length, buildings: plan.length };
      if (items.length || plan.length) {
        const tex=items.length?chunkAtlas(items):undefined;
        const sky=new ResidenceSky(x0,z0,H(x0+100,z0+100));
        for(const neighbour of neighbourhood)if(neighbour===st||neighbour.group)sky.ingest(neighbour,H);
        const mats: Record<string, THREE.Material> = {
          wallPlaster: facadeMaterial('plaster', 2.4, [0.8, 1.45], tex, 'street', sky),
          wallBrick: facadeMaterial('brick', 1.5, [0, 1], tex, 'street', sky),
          wallConcrete: facadeMaterial('concrete', 3.0, [0.5, 1.15], tex, 'street', sky),
        };
        g.userData.own = { mats: Object.values(mats), tex, sky };
        g.userData.mats = mats;
      }
    }
    const finishBonseobu = this.photoWalls ? prepareBonseobu(plan) : undefined;
    const giB: GIBuildingRec[] | null = giWorldBus.active ? [] : null;   // render-gi 해석 복셀화용 기록 (켜졌을 때만)
    for (const b of plan) {
      const [lowY, meanY] = baseYs(b.pts, H);   // 비탈: 벽은 가장 낮은 땅부터 (뜨지 않게), 높이는 평균 땅부터 (오르막 쪽이 묻히지 않게)
      const base = b.minH > 0.5 ? meanY : lowY, rise = meanY - base;
      const col = b.fc ? b.fc.tint : buildingColor(b.kind, b.colour, b.r, this.real);
      const front = b.foot?.front;
      const rp = rapidInfoOf(b.pts) ?? clipInfo.get(b.pts), top = rp ? rapidEaves(b.pts, b.h, b.minH, rp) : b.h;   // 신속 건물 경사 지붕: 벽은 처마까지
      b.top = base + rise + top;
      b.base = base;
      if (front) {
        const f = b.foot!.faces[front.face], p = atFace(f, f.length / 2, .12);
        b.base = Math.max(base, Math.min(b.top-2.65, H(p.x,p.z)-.13));
      }
      const geo = extrude(b.pts, base + b.minH, b.top, col, b.r, b.fc?.fac ?? [0, 3.1, 3.2, 0], b.minH, dongNumber(b.name), b.slot, b.foot, b.base-base, H);
      if(b.fc && b.foot?.faces.some(f=>f.survey?.finish===2))b.fc.mat='wallBrick';
      if (geo && rp) geo.roof = rapidRoof(geo.roof, b.pts, base + rise + top, base + rise + b.h, rp, b.r);   // 항공 지붕 색·박공/모임지붕
      if (geo) { walls[b.fc?.mat ?? 'wall'].push(geo.walls); roofs.push(geo.roof); }
      if (giB && geo) giB.push({ pts: b.pts, holes: rp?.holes, y0: base + b.minH, y1: b.top, ridge: base + rise + b.h, col, mat: b.fc?.mat, fac: b.fc?.fac[0], roofCol: rp?.roofCol });
    }
    if (giB) g.userData.giBuildings = giB;
    finishBonseobu?.(g,H);
    const chunkMats = g.userData.mats as Record<string, THREE.Material> | undefined;
    for (const [k, list] of Object.entries(walls)) this.addMerged(g, list, chunkMats?.[k] ?? this.smats[k], true, true);
    this.addMerged(g, roofs, this.smats.roof, true);
    if (fronts && this.real) st.buildTrim = () => {
      const kit = new BuildingKit(fronts, (x,z,pad) => !!(st.openBlockers?.length && hitOpenBlocker(st.openBlockers,x,z,pad))
        || (!!st.hdField && sampleField(st.hdField,x,z)<.05),H,items);
      for (const b of plan) if (b.foot && b.fc) {
        kit.add({pts:b.pts, plan:b.foot, fc:b.fc, base:b.base, top:b.top, year:b.rp?.year ?? 0,
          levels:b.levels ?? Math.round((b.h-b.minH)/b.fc.fac[1]), flat:!b.rp?.roof && !b.rp?.courtyard && !finishBonseobu?.hasRoof(b.pts)});
      }
      return kit.build(g.userData.own?.tex);
    };
    if (repBuilt.length) {
      const rb = mergeBuilt(repBuilt);
      for (const o of rb.objects) g.add(o);
      const ex = (g.userData.extra ??= { mats: [] as THREE.Material[], tex: [] as THREE.Texture[] }) as { mats: THREE.Material[]; tex: THREE.Texture[] };
      ex.mats.push(...rb.mats); ex.tex.push(...rb.texs);
    }
    // Observed crowns include small urban pockets. Reject conflicts at the actual trunk.
    if(this.infrastructure)estateCourts(g,x0,z0,CHUNK,(x,z)=>planeH(H,x,z),
      (x,z,pad)=>hitOpenBlocker(st.openBlockers??[],x,z,pad));
    if (land && !vegOn()) {
      const replicas = replicasIn(x0,z0,x0+CHUNK,z0+CHUNK);
      const blocked=(x:number,z:number,r:number)=>{
        if(estatePlayBlocked(x,z,Math.min(.45,r))||courtRootConflict(x,z,r)||parkingCourtRoot(x,z))return true;
        if(this.infrastructure&&(taebongTreeConflict(x,z)||courtBlock(x,z,r,true)))return true;
        const edge=Math.max(.85,Math.min(1.8,r*.6));
        if (land.distance(x,z)>-3 || inCut(x,z) || paved(st.hdField,x,z) ||
            this.insideAny(st,x,z) || this.infrastructure?.solidAt(x,z,2.1)) return true;
        if (st.hdField && hdCovers(st.hdField,x,z,1.6)) return true;
        if (treeSightConflict(st.sight??[],x,z,Math.max(.8,r)) ||
            hitOpenBlocker(st.openBlockers??[],x,z,Math.max(1.8,edge))) return true;
        if (replicas.some(p=>Math.hypot(p.cx-x,p.cz-z)<p.radius)) return true;
        return st.segs.some(s=>segDist(s,x,z).d<s.w/2+edge) ||
          st.trees.some(t=>Math.hypot(x-t.x,z-t.z)<4.5);
      };
      st.landStats!.planted=canopyField(g,st.crowns??[],H,
        (x,z,r)=>gardenAnnexBlocked(x,z,r+.14)||blocked(x,z,r));
      const garden=st.garden??(courtSoilIn(x0,z0)?{x0,z0,edits:[],plants:[],walks:[],terminals:[]}:undefined);
      if(garden) st.landStats!.estatePlanted=estateGardenField(g,garden,H,blocked,
        (x:number,z:number,r:number)=>!!(hitOpenBlocker(st.openBlockers??[],x,z,r) ||
          treeSightConflict(st.sight??[],x,z,r) || this.insideAny(st,x,z) || inCut(x,z) ||
          this.infrastructure?.solidAt(x,z,r) || courtBlock(x,z,r)));
      if(st.surface)st.landStats!.lawns=lawnField(g,x0,z0,st.surface,H,blocked);
      const perimeterBlocked=(x:number,z:number,pad:number,surveyedWall=false)=>
        land.distance(x,z)>-1 || inCut(x,z) || this.insideAny(st,x,z,surveyedWall) ||
        !!this.infrastructure?.solidAt(x,z,pad) || (!!st.hdField && hdCovers(st.hdField,x,z,pad)) ||
        hitOpenBlocker(st.openBlockers??[],x,z,pad) || !!treeSightConflict(st.sight??[],x,z,pad) ||
        st.trees.some(t=>Math.hypot(x-t.x,z-t.z)<pad+.35);
      const estateGround=(x:number,z:number)=>planeH(H,x,z);
      addEstateBoundary(g,x0,z0,estateGround,perimeterBlocked);
      addEstatePlay(g,x0,z0,estateGround,perimeterBlocked);
      if(this.infrastructure)buildDistrictGreen(g,x0,z0,CHUNK,estateGround,perimeterBlocked);
    }
    if (st.trees.length && this.real && this.photoWalls) {
      // 실사 가로수 (잎 판 수관, 종류 3) — 종류마다 인스턴싱 한 번
      const tm = (this.treeMats ??= treeMaterials());
      const islandPines=this.infrastructure ? addDistrictPines(g,st.trees,H,tm) : undefined;
      const r = rnd(st.i * 31 + st.j * 17);
      const byKind: { x: number; z: number; sc: number; ry: number }[][] = Array.from({ length: TREE_KINDS * TREE_VARIANTS }, () => []);   // 수종 × 모양
      for (const t of st.trees) {
        if(islandPines?.has(t))continue;
        const k = t.k ?? Math.floor(Math.abs(Math.sin(Math.floor(t.x / 60) * 12.9898 + Math.floor(t.z / 60) * 78.233) * 43758.5453) % 1 * 3); // 자료 수종, 없으면 길 구간마다 같은 종류(3가지)
        byKind[k * TREE_VARIANTS + treeVariantAt(t.x, t.z)].push({ x: t.x, z: t.z, sc: 0.92 + r() * 0.16, ry: r() * 6.28 });   // 크기는 trees.ts KINDS 가 사진에서 잰 m — 흔들림만 ±8%
      }
      const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      // 활엽 가로수(0 느티·1 은행·2 버즘·6 칠엽·7 꽃나무)는 수종별 꼴 + 임포스터 (treeModels.ts) — 크기는 예전 모양의 높이·수관 폭 그대로
      const field: Record<string, FieldTree[]> = {};
      byKind.forEach((list, k) => {
        if (!list.length) return;
        const kind = Math.floor(k / TREE_VARIANTS);
        if ([0, 1, 2, 4, 5, 6, 7, 8].includes(kind) && (!land || kind !== 7)) {
          const tg = treeGeo(kind, k % TREE_VARIANTS); if (!tg.boundingBox) tg.computeBoundingBox(); const bb = tg.boundingBox!, cw0 = ((bb.max.x - bb.min.x) + (bb.max.z - bb.min.z)) / 2;
          for (const t of list) { const fx = treeFixAt(t.x, t.z) ?? naruteoCrown(t.x,t.z) ?? districtCrown(t.x,t.z), h = fx?.h ?? bb.max.y * t.sc; (field[formAsset(speciesAsset(kind), t.x, t.z)] ??= []).push({ x: t.x, y: H(t.x, t.z), z: t.z, h, cw: fx?.cw ?? h * STREET_CROWN[speciesAsset(kind)], ry: t.ry }); }   // treeFix: 사진에서 잰 높이 (replica spec)
          return;
        }
        const im = new THREE.InstancedMesh(treeGeo(kind, k % TREE_VARIANTS), tm, list.length);
        list.forEach((t, n) => { q.setFromAxisAngle(up, t.ry); mtx.compose(pv.set(t.x, H(t.x, t.z), t.z), q, sv.set(t.sc, t.sc, t.sc)); im.setMatrixAt(n, mtx); });
        im.castShadow = true; im.receiveShadow = true;
        g.add(im);
      });
      for (const [asset, list] of Object.entries(field)) g.add(treeField(asset, list, { tiers: [{ lod: 0, r: 30, max: 10 }, { lod: 1, r: 45, max: 16 }] }));
    } else if (st.trees.length) {
      const trunkGeo = new THREE.CylinderGeometry(0.12, 0.16, 2.4, 6);
      trunkGeo.translate(0, 1.2, 0);
      const crownGeo = new THREE.IcosahedronGeometry(1.6, 0);
      crownGeo.translate(0, 3.6, 0);
      const trunk = new THREE.InstancedMesh(trunkGeo, this.smats.trunk, st.trees.length);
      const crown = new THREE.InstancedMesh(crownGeo, this.smats.crown, st.trees.length);
      const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
      const r = rnd(st.i * 31 + st.j * 17);
      st.trees.forEach((t, k) => {
        const sc = 0.8 + r() * 0.5;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28);
        mtx.compose(p.set(t.x, H(t.x, t.z), t.z), q, s.set(sc, sc, sc));
        trunk.setMatrixAt(k, mtx);
        crown.setMatrixAt(k, mtx);
      });
      trunk.castShadow = crown.castShadow = true;
      trunk.receiveShadow = crown.receiveShadow = true;
      g.add(trunk, crown);
    }
    // 철길·담 (얇은 띠)
    const railGeos: THREE.BufferGeometry[] = [];
    for (const [kind, pts] of raw.l) {
      if (kind === 'rail') { if (!realRoads) railGeos.push(ribbon(pts, 3, H, 0.1, new THREE.Color('#77736d'))); }
      else if (kind === 'waterway' && !(land && pts.some((x,i)=>!(i%2) && land.distance(x,pts[i+1])>=-15)))
        railGeos.push(ribbon(pts, 2.5, H, 0.05, new THREE.Color(AREA_COLOR.water)));
    }
    if (realRoads) addRailCorridor(g,st.i,st.j,H);
    this.addMerged(g, railGeos, this.smats.walk, true);
    this.infrastructure?.build(st.key,g,H,st.hdField,st.openBlockers??[]);
    g.name = `seoul-${st.key}`;
    return g;
  }

  private addMerged(g: THREE.Group, geos: THREE.BufferGeometry[], mat: THREE.Material, receive: boolean, cast = false) {
    if (!geos.length) return;
    const merged = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)), false);
    geos.forEach((x) => x.dispose());
    if (!merged) return;
    const m = new THREE.Mesh(merged, facadeGroups(merged,mat));
    if (mat === this.landscape?.mats.water) m.name='land-water';
    m.receiveShadow = receive;
    m.castShadow = cast;
    g.add(m);
  }

  // ── 캐릭터 창구 (WorldMap)
  private near(x: number, z: number) {
    const ci = Math.floor(x / CHUNK), cj = Math.floor(z / CHUNK);
    const out: ChunkState[] = [];
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) { const s = this.states.get(`${i},${j}`); if (s?.raw) out.push(s); }
    return out;
  }
  /** 칸 거리장에서 (x, z) 의 차도 거리 d 와 보도 부호거리 w 읽기 (없으면 null) */
  private sampleSurf(x: number, z: number): { d: number; w?: number } | null {
    const st = this.states.get(`${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`);
    const sf = st?.surfField;
    if (!sf) return null;
    const N = 201, step = CHUNK / (N - 1);
    const fx = (x - sf.x0) / step, fz = (z - sf.z0) / step;
    if (fx < 0 || fz < 0 || fx > N - 1 || fz > N - 1) return null;
    const i = Math.min(N - 2, Math.floor(fx)), j = Math.min(N - 2, Math.floor(fz)), tx = fx - i, tz = fz - j;
    const k = j * N + i;
    const d = (sf.d[k] * (1 - tx) + sf.d[k + 1] * tx) * (1 - tz) + (sf.d[k + N] * (1 - tx) + sf.d[k + N + 1] * tx) * tz;
    if (!sf.w) return { d };
    const w = (sf.w[k] * (1 - tx) + sf.w[k + 1] * tx) * (1 - tz) + (sf.w[k + N] * (1 - tx) + sf.w[k + N + 1] * tx) * tz;
    return { d, w };
  }
  // Fixed roadside objects stand on the surface at the foot, not the nearest bridge deck.
  private postBase=(x:number,z:number)=>{
    const st=this.states.get(`${Math.floor(x/CHUNK)},${Math.floor(z/CHUNK)}`);
    const h=planeH((u,v)=>this.plateBase(u,v),x,z,st?.surface?2.5:5);
    const f=this.sampleSurf(x,z);
    if(!f)return h;
    if(f.d<0)return h+.10;
    return h+(f.d<=SW&&(f.w===undefined||f.w>=-.05)?.26:0);
  };
  // 보행·주행 정밀 바닥 높이: 지하차도 → 교량/고가 상판(HD deckHeightAt) → 보도(+0.26 m) → 차도(+0.10 m) → 맨땅
  groundAt(x: number, z: number) {
    const g = this.terrain.at(x, z), d = underpassDepth(x, z, false, this.terrain.real3d ? g : undefined);
    if (d != null && d > 0.15) return g - d;
    const pit = this.icons?.claudeFloor(x, z);          // Claude V5.1 ground cut (sunken court): only while its model is live
    if (pit != null) return pit;
    const dy = this.hd?.deckHeightAt(x, z);
    if (dy != null && (dy > g + 0.35 || dy < g - 0.15)) return dy;
    const mouth=this.infrastructure?.floorAt(x,z,g);
    if(mouth!=null)return mouth;
    const level=this.infrastructure?courtLevel(x,z):undefined;
    if(level!==undefined)return g+level;
    const sf = this.sampleSurf(x, z);
    if (sf) {
      if (sf.d < 0) return g + 0.10;
      if (sf.d <= SW && (sf.w === undefined || sf.w >= -0.05)) return g + 0.26;
    }
    return g;
  }
  /** 터널 안까지 포함한 지하차도 바닥 (없으면 null) — 거리뷰 맞추기용 */
  underFloorAt(x: number, z: number) { const g = this.terrain.at(x, z), d = underpassDepth(x, z, true, this.terrain.real3d ? g : undefined); return d == null ? null : g - d; }
  private buildingAt(x: number, z: number) {
    for (const st of this.near(x, z)) for (const b of st.buildings) if (x >= b.bb[0] && x <= b.bb[2] && z >= b.bb[1] && z <= b.bb[3] && inPoly(b.pts, x, z)) return b;
    return null;
  }
  private waterAt(x: number, z: number) {
    for (const st of this.near(x, z)) for (const w of st.water) if (x >= w.bb[0] && x <= w.bb[2] && z >= w.bb[1] && z <= w.bb[3] && inPoly(w.pts, x, z)) return w;
    return null;
  }
  private nearestSeg(x: number, z: number, filter?: (s: Seg) => boolean, maxD = 40) {
    let best: { s: Seg; d: number; px: number; pz: number } | null = null;
    for (const st of this.near(x, z)) for (const s of st.segs) {
      if (filter && !filter(s)) continue;
      const r = segDist(s, x, z);
      if (r.d < maxD && (!best || r.d < best.d)) best = { s, d: r.d, px: r.px, pz: r.pz };
    }
    return best;
  }
  zoneAt(x: number, z: number): Zone {
    const b = this.buildingAt(x, z);
    if (b) return { id: 'building', name: b.name ? `${b.name} 건물 안` : '건물 안', kind: 'blocked' };
    const so = this.solidAt(x, z);
    if (so) return { id: 'fixture', name: `${so.name} 안`, kind: 'blocked' };
    if (this.waterAt(x, z)) return { id: 'water', name: '물 (호수·하천)', kind: 'blocked' };
    const road = this.nearestSeg(x, z, (s) => s.car, 30);
    // 정밀 HD/거리장 우선 판정 (차도 d < -0.05 / 보도 0 <= d <= SW && w >= -0.05)
    const sf = this.sampleSurf(x, z);
    if (sf) {
      if (sf.d < -0.05) {
        const dx = road ? road.s.bx - road.s.ax : 1, dz = road ? road.s.bz - road.s.az : 0;
        const side = road ? Math.sign(dx * (z - road.pz) - dz * (x - road.px)) || 1 : 1;
        const traffic: 1 | -1 = (Math.sign(dx) || 1) * side > 0 ? 1 : -1;
        return { id: `road:${road?.s.name || road?.s.kind || 'hd'}`, name: `${road?.s.name ? road.s.name + ' ' : ''}차도`, kind: 'road', traffic };
      }
      if (sf.d <= SW && (sf.w === undefined || sf.w >= -0.05)) {
        return { id: 'sidewalk', name: `${road?.s.name ? road.s.name + ' ' : ''}인도`, kind: 'walk' };
      }
    }
    if (road && road.d < road.s.w / 2) {
      // 우측통행: 길 방향 기준 오른쪽이 그 방향 차선 → 차들이 가는 방향(+x 성분 부호)
      const dx = road.s.bx - road.s.ax, dz = road.s.bz - road.s.az;
      const side = Math.sign(dx * (z - road.pz) - dz * (x - road.px)) || 1;
      const traffic: 1 | -1 = (Math.sign(dx) || 1) * side > 0 ? 1 : -1;
      return { id: `road:${road.s.name || road.s.kind}`, name: `${road.s.name ? road.s.name + ' ' : ''}차도${road.d < 0.5 ? ' 한가운데' : ''}`, kind: 'road', traffic };
    }
    for (const st of this.near(x, z)) for (const p of st.parks) if (x >= p.bb[0] && x <= p.bb[2] && z >= p.bb[1] && z <= p.bb[3] && inPoly(p.pts, x, z)) return { id: 'park', name: p.kind === 'playground' ? '놀이터' : '공원', kind: 'walk' };
    const walk = this.nearestSeg(x, z, (s) => !s.car, 6);
    if (walk && walk.d < walk.s.w / 2 + 0.3) return { id: 'path', name: walk.s.name || (walk.s.kind === 'footway' ? '보행로' : '산책로'), kind: 'walk' };
    if (road && road.d < road.s.w / 2 + 3.5) return { id: 'sidewalk', name: `${road.s.name ? road.s.name + ' ' : ''}인도`, kind: 'walk' };
    return { id: 'ground', name: '길가', kind: 'walk' };
  }
  clampWalkable(p: Point): Point {
    let { x, z } = p;
    for (let k = 0; k < 3; k++) {
      const b = this.buildingAt(x, z) ?? this.waterAt(x, z) ?? this.solidAt(x, z);
      if (!b) break;
      const e = b.pts===hospitalBed.pts ? nearestOnLine(hospitalBed.walkEdge,x,z) : nearestOnPoly(b.pts,x,z);
      const dx = e.x - x, dz = e.z - z, L = Math.hypot(dx, dz) || 1;
      x = e.x + (dx / L) * 0.45; z = e.z + (dz / L) * 0.45;
    }
    return { x, z };
  }
  obstaclesNear(p: Point, radius: number) {
    const out: Obstacle[] = [];
    if(this.infrastructure)for(const t of districtPosts)
      if(Math.hypot(t.x-p.x,t.z-p.z)<radius+t.r)out.push(t);
    if(this.infrastructure&&this.landscape&&this.districtPlanting)for(const s of districtSolids){
      const near=radius+.12;
      if(p.x<s.x0-near||p.x>s.x1+near||p.z<s.z0-near||p.z>s.z1+near)continue;
      const e=nearestOnPoly(s.pts,p.x,p.z);
      if(e.d<near)out.push({x:e.x,z:e.z,r:.12,name:s.name});
    }
    for(const s of this.infrastructure?.nearby(p.x,p.z,radius+.5)??[]){
      const e=nearestOnPoly(s.pts,p.x,p.z);
      if(e.d<radius+.5)out.push({x:e.x,z:e.z,r:.5,name:s.name});
    }
    for (const st of this.near(p.x, p.z)) {
      for (const t of st.trees) if (Math.hypot(t.x - p.x, t.z - p.z) < radius + t.r) out.push(t);
      // 건물 벽: 가까운 벽 위의 점을 작은 원으로 (피해 걷게)
      for (const b of st.buildings) {
        if (p.x < b.bb[0] - radius || p.x > b.bb[2] + radius || p.z < b.bb[1] - radius || p.z > b.bb[3] + radius) continue;
        const e = nearestOnPoly(b.pts, p.x, p.z);
        if (e.d < radius + 0.5) out.push({ x: e.x, z: e.z, r: 0.5, name: b.name ? `${b.name} 벽` : '건물 벽' });
      }
    }
    // 복제 구역 시설물 (replicaCollide.ts — 규칙 시설을 끈 곳이라 여기서): 기둥·나무 = 원, 상자·출구·화단 = 가장 가까운 면 위 점, 난간 = 가장 가까운 선 위 점
    for (const a of replicasIn(p.x - radius, p.z - radius, p.x + radius, p.z + radius)) {
      const c = collideOf(a);
      for (const q of c.posts) if (Math.hypot(q.x - p.x, q.z - p.z) < radius + q.r) out.push(q);
      const m = radius + 0.5;
      for (const s of c.solids) {
        if (p.x < s.bb[0] - m || p.x > s.bb[2] + m || p.z < s.bb[1] - m || p.z > s.bb[3] + m) continue;
        const e = nearestOnPoly(s.pts, p.x, p.z);
        if (e.d < m) out.push({ x: e.x, z: e.z, r: 0.5, name: s.name });
      }
      for (const w of c.walls) {
        const mw = radius + w.r;
        if (p.x < w.bb[0] - mw || p.x > w.bb[2] + mw || p.z < w.bb[1] - mw || p.z > w.bb[3] + mw) continue;
        const e = nearestOnLine(w.pts, p.x, p.z);
        if (e.d < mw) out.push({ x: e.x, z: e.z, r: w.r, name: w.name });
      }
    }
    return out;
  }
  /** 복제 구역의 막힌 시설물(쉘터·부스·지하철 출구 계단·화단 …) 안이면 그것 */
  private solidAt(x: number, z: number) {
    const access=this.infrastructure?.solidAt(x,z);
    if(access)return access;
    const court=this.infrastructure&&courtBlock(x,z);
    if(court)return court;
    if(this.infrastructure&&this.landscape&&this.districtPlanting)for(const s of districtSolids){
      if(x>=s.x0&&x<=s.x1&&z>=s.z0&&z<=s.z1&&inFlat(s.pts,x,z)&&
        (!s.opening||!inFlat(s.opening,x,z)))return s;
    }
    for (const a of replicasIn(x - 1, z - 1, x + 1, z + 1)) for (const s of collideOf(a).solids) if (x >= s.bb[0] && x <= s.bb[2] && z >= s.bb[1] && z <= s.bb[3] && inFlat(s.pts, x, z)) return s;
    return null;
  }
  landmarksNear(p: Point, radius: number) {
    const out: Landmark[] = [];
    for (const st of this.near(p.x, p.z)) for (const m of st.marks) if (Math.hypot(m.x - p.x, m.z - p.z) < radius) out.push(m);
    return out;
  }
  movers(): Mover[] { return []; }
  placeHint() {
    if (this.area) return `실제 ${this.area.name} 둘레의 장소 이름(${(this.area.landmarks ?? []).map((l) => l.name).slice(0, 5).join(', ')}, 근처 가게·건물 이름), 편의점·카페·식당·약국·버스 정류장·지하철역 입구·공원·벤치·횡단보도 같은 종류, 인도`;
    return '실제 서울 송파구의 장소 이름(석촌호수, 롯데월드, 올림픽공원, 잠실역, 근처 가게·아파트·학교 이름), 편의점·카페·식당·약국·버스 정류장·지하철역·공원·놀이터·벤치·횡단보도 같은 종류, 차도, 인도';
  }

  /** 이름이나 종류로 장소 찾기 (가까운 것 우선) → 서버에 걷는 길을 물어 거쳐 갈 곳을 채움 */
  resolvePlace(query: string, from: Point & { heading: number }): Place | null {
    const q = query.replace(/\s+/g, ' ').trim();
    const withRoute = (x: number, z: number, label: string, extra: Partial<Place> = {}): Place => this.placeTo(from, x, z, label, extra);
    // 차도·인도
    if (/차도|찻길|도로 ?(가운데|중앙)?|중앙선/.test(q) && !/건너/.test(q)) {
      const r = this.nearestSeg(from.x, from.z, (s) => s.car, 60);
      if (r) return { x: r.px, z: r.pz, label: `${r.s.name ? r.s.name + ' ' : ''}차도`, face: from.heading };
    }
    if (/^인도|보도|길가/.test(q)) {
      const r = this.nearestSeg(from.x, from.z, (s) => s.car, 40);
      if (r) { const dx = from.x - r.px, dz = from.z - r.pz, L = Math.hypot(dx, dz) || 1; const off = r.s.w / 2 + 1.8; return { x: r.px + (dx / L) * off, z: r.pz + (dz / L) * off, label: '인도' }; }
    }
    if (/횡단보도|건널목/.test(q)) {
      const cw = this.landmarksNear(from, 250).filter((m) => m.kind === 'crosswalk').sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z))[0];
      if (cw) return withRoute(cw.x, cw.z, '횡단보도');
    }
    // 종류 ("편의점 가자", "벤치에 앉자") — 말이 아는 장소 이름으로 시작하면 종류가 아니라 이름 ("양재천 카페거리"는 카페가 아님)
    const nq0 = norm(q.replace(/(으)?로|에|까지|가자|가기|쪽|앞|근처|가서|갈래|걸어|가 ?보자/g, ''));
    const named = this.farMarks.some((m) => nq0.startsWith(norm(m.name))) || this.places.some((r) => { const n = norm(r[0]); return n.length >= 3 && nq0.startsWith(n); });
    for (const [re, test, ko] of named ? [] : WANT_KIND) {
      if (!re.test(q)) continue;
      const near = this.landmarksNear(from, 300).filter((m) => test(m.kind));
      let best = near.sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z))[0] as Landmark | undefined;
      if (!best) {
        const far = this.places.filter((p) => test(p[1])).map((p) => ({ name: p[0], kind: p[1], x: p[2], z: p[3] }));
        best = far.sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z))[0];
      }
      if (best) return withRoute(best.x, best.z, best.name && best.name !== ko ? `${best.name}(${ko})` : ko, /앉/.test(q) && ko === '벤치' ? { then: 'sit' } : {});
    }
    // 이름 ("석촌호수", "롯데월드", "잠실엘스")
    const nq = norm(q.replace(/(으)?로|에|까지|가자|가기|쪽|앞|근처|가서|갈래|걸어|가 ?보자/g, ''));
    if (nq.length >= 2) {
      // 동네 큰 장소 이름이 먼저 ("양재시민의숲"이 가까운 "양재" 정류장으로 가지 않게)
      const fm = this.farMarks.find((m) => norm(m.name) === nq);
      if (fm) return withRoute(fm.x, fm.z, fm.name);
      let best: { rec: PlaceRec; score: number } | null = null;
      for (const rec of this.places) {
        const n = norm(rec[0]);
        // 말 속에 장소 이름이 들어 있는 경우("쿠니라멘집")는 이름이 말의 대부분일 때만
        let s = n === nq ? 3 : n.startsWith(nq) ? 2 : n.includes(nq) ? 1.2 : nq.includes(n) && n.length >= Math.max(2, nq.length * 0.7) ? 0.9 : 0;
        if (!s) continue;
        s += 1 / (1 + Math.hypot(rec[2] - from.x, rec[3] - from.z) / 800);
        if (!best || s > best.score) best = { rec, score: s };
      }
      if (best) return withRoute(best.rec[2], best.rec[3], best.rec[0]);
    }
    return null;
  }

  /** 그곳으로 가는 Place (25 m 넘으면 서버에 걷는 길을 물어 둠) */
  private placeTo(from: Point, x: number, z: number, label: string, extra: Partial<Place> = {}): Place {
    const dest = this.clampWalkable({ x, z });
    const far = Math.hypot(dest.x - from.x, dest.z - from.z) > 25;
    const place: Place = { ...dest, label, face: headingOf(x - from.x, z - from.z), ...extra };
    if (far) place.routeTo = this.route(from, dest);
    return place;
  }

  /** 받아 둔 장소 목록(가까운 곳)에 없는 이름: 서버 장소 찾기로 (정류장·따릉이 같은 같은 이름 다른 것은 거름, 'X역'은 역으로) */
  private async findFar(query: string, from: Point): Promise<{ name: string; x: number; z: number } | null> {
    const q = query.replace(/(으)?로|에|까지|가자|가기|쪽|앞|근처|가서|갈래|걸어|가 ?보자|뛰어/g, '').replace(/\s+/g, ' ').trim();
    const nq = norm(q);
    if (nq.length < 2) return null;
    const mark = this.farMarks.find((m) => norm(m.name) === nq || norm(m.name).startsWith(nq));
    if (mark) return mark;
    type Hit = { name: string; kind: string; x: number; z: number; dist: number };
    const search = (w: string) => fetch(`/api/seoul/search?q=${encodeURIComponent(w)}&x=${from.x.toFixed(0)}&z=${from.z.toFixed(0)}`).then((r) => (r.ok ? r.json() : { results: [] })).then((d) => (d.results || []) as Hit[]).catch(() => [] as Hit[]);
    const ok = (h: Hit) => h.dist <= FAR_MAX;
    const hits = (await search(q)).filter(ok);
    let best = hits.find((h) => norm(h.name) === nq && !FAR_BAD_KIND.test(h.kind));
    if (!best && /역$/.test(q)) best = (await search(q.slice(0, -1))).filter(ok).find((h) => norm(h.name) === nq.slice(0, -1) && /station|subway/.test(h.kind));
    if (best && /station/.test(best.kind) && !/역$/.test(best.name)) best = { ...best, name: `${best.name}역` };
    // 이름 앞부분만 같은 것은 공원·역·명소 같은 '곳'만 ("부산" → '부산아지매국밥' 같은 가게로 가지 않게)
    best ??= hits.find((h) => norm(h.name) === nq && h.kind !== 'bicycle_rental') ?? hits.find((h) => norm(h.name).startsWith(nq) && FAR_PLACE_KIND.test(h.kind));
    return best ? { name: best.name, x: best.x, z: best.z } : null;
  }
  /** 이름으로 먼 곳 찾기 → 그리로 걸어가는 Place (resolvePlace 가 못 찾은 이름에만) */
  async searchPlace(query: string, from: Point): Promise<Place | null> {
    const f = await this.findFar(query, from);
    return f ? this.placeTo(from, f.x, f.z, f.name) : null;
  }
  private async loadFarMarks() {
    const a = this.area;
    if (!a?.landmarks?.length) return;
    const out: { name: string; x: number; z: number }[] = [];
    await Promise.all(a.landmarks.map(async (l) => {
      const r = await fetch(`/api/seoul/search?q=${encodeURIComponent(l.q ?? l.name)}&x=${a.at.x.toFixed(0)}&z=${a.at.z.toFixed(0)}`).then((x) => (x.ok ? x.json() : { results: [] })).catch(() => ({ results: [] }));
      const hits = (r.results || []) as { name: string; kind: string; x: number; z: number; dist: number }[];
      const want = norm(l.q ?? l.name);
      const h = hits.find((x) => norm(x.name) === want && (!l.kind || l.kind.test(x.kind))) ?? hits.find((x) => norm(x.name).startsWith(want) && (!l.kind || l.kind.test(x.kind)));
      if (h && h.dist <= FAR_MAX) out.push({ name: l.name, x: h.x, z: h.z });
    }));
    this.farMarks = out;
  }
  /** [[go 장소]]로 갈 수 있는 곳 (서울 무대): 가까운 이름 있는 곳 + 동네 큰 장소 (걸어서 몇 분) */
  placesNear(p: Point, word: (x: number, z: number) => string) {
    const MOVE_KINDS = /^(subway_entrance|bus_stop|cafe|restaurant|fast_food|pharmacy|bank|bench|toilets|park|playground|shop:|crosswalk|townhall|post_office)/;
    const near = this.landmarksNear(p, 160)
      .filter((m) => MOVE_KINDS.test(m.kind) && m.name)
      .map((m) => ({ m, d: Math.hypot(m.x - p.x, m.z - p.z) }))
      .sort((a, b) => a.d - b.d)
      .filter((v, i, a) => a.findIndex((u) => u.m.name === v.m.name) === i)
      .slice(0, 9)
      .map(({ m, d }) => `${m.name}${kindKo(m.kind) && !m.name.includes(kindKo(m.kind)) ? `(${kindKo(m.kind)})` : ''} ${word(m.x, m.z)} ${Math.round(d)}m`);
    const far = this.bigLandmarks(p.x, p.z).filter((b) => b.d > 160).slice(0, 6)
      .map((b) => `${b.name} ${compass(b.x - p.x, b.z - p.z)} ${b.d >= 1000 ? `${(b.d / 1000).toFixed(1)}km` : `${Math.round(b.d)}m`} (걸어서 약 ${walkMinutes(b.d)}분)`);
    return [near.join(', ') || '이름 있는 곳 없음', far.length ? `멀리 (이름으로 걸어갈 수 있음): ${far.join(', ')}` : ''].filter(Boolean).join('\n');
  }
  /** 몸이 향한 쪽을 말로: 방위 + 그쪽 길 이름 */
  facingText(p: Point, fwd: { x: number; z: number }) {
    const dir = compass(fwd.x, fwd.z);
    const r = this.nearestSeg(p.x, p.z, (s) => !!s.name && s.car, 40);
    if (!r) return `${dir}`;
    const along = Math.abs((r.s.bx - r.s.ax) * fwd.x + (r.s.bz - r.s.az) * fwd.z) / (Math.hypot(r.s.bx - r.s.ax, r.s.bz - r.s.az) || 1);
    return `${dir} (${r.s.name}${along > 0.7 ? '를 따라' : along < 0.35 ? ' 쪽을 가로질러' : ' 비스듬히'})`;
  }

  private route(from: Point, to: Point): Promise<Point[] | null> {
    return fetch(`/api/seoul/route?fx=${from.x.toFixed(1)}&fz=${from.z.toFixed(1)}&tx=${to.x.toFixed(1)}&tz=${to.z.toFixed(1)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d?.path ? (d.path as [number, number][]).map(([x, z]) => ({ x, z })) : null))
      .catch(() => null);
  }

  /** 산책: 가까운 길 방향을 따라 (큰길이면 인도 줄을 지킴) */
  strollAxis(p: Point, heading: number) {
    const r = this.nearestSeg(p.x, p.z, undefined, 35);
    if (!r) return null;
    let axis = headingOf(r.s.bx - r.s.ax, r.s.bz - r.s.az);
    if (Math.cos(axis - heading) < 0) axis += Math.PI;
    // 큰길: 길 가운데에서 (폭/2 + 1.8m) 떨어진 인도 줄로, 좁은 길은 길 위로
    const want = r.s.car ? r.s.w / 2 + 1.8 : 0;
    const dx = p.x - r.px, dz = p.z - r.pz;
    const side = Math.sign(dx * Math.sin(axis) + dz * Math.cos(axis)) || 1; // 진행 방향 기준 왼쪽(+)/오른쪽(−)
    const err = r.d - want;
    return { axis, correction: THREE.MathUtils.clamp(-err * 0.12 * side, -0.35, 0.35) };
  }

  /** 캐릭터 LLM에게 줄 지금 상황 설명 */
  describe(x: number, z = 0) {
    const w = this.weather === 'rain' ? '비가 내리고 있다' : this.overcast ? `하늘이 잔뜩 흐리다 (기온 ${Math.round(this.temperature)}도)` : this.temperature >= 33 ? `햇볕이 쨍쨍하고 엄청 덥다 (기온 ${Math.round(this.temperature)}도)` : `맑고 화창하다 (기온 ${Math.round(this.temperature)}도)`;
    const zone = this.zoneAt(x, z);
    const road = this.nearestSeg(x, z, (s) => !!s.name, 60);
    const near = this.landmarksNear({ x, z }, 90)
      .filter((m) => m.kind !== 'tree' && m.kind !== 'crosswalk' && m.name && !/^(shop:|building:)/.test(m.name))
      .map((m) => ({ m, d: Math.hypot(m.x - x, m.z - z) }))
      .sort((a, b) => a.d - b.d)
      .filter((v, i, a) => a.findIndex((u) => u.m.name === v.m.name) === i)
      .slice(0, 6)
      .map(({ m, d }) => `${m.name}${kindKo(m.kind) && !m.name.includes(kindKo(m.kind)) ? `(${kindKo(m.kind)})` : ''} ${compass(m.x - x, m.z - z)} ${Math.round(d)}m`);
    const big = this.bigLandmarks(x, z).slice(0, 3).map((b) => `${b.name} ${compass(b.x - x, b.z - z)} ${b.d >= 1000 ? `${(b.d / 1000).toFixed(1)}km` : `${Math.round(b.d)}m`}${b.d > 300 ? ` (걸어서 약 ${walkMinutes(b.d)}분)` : ''}`);
    if (this.area) {
      const a = this.area, da = Math.hypot(a.at.x - x, a.at.z - z);
      const where = da < 180 ? a.name : `${a.name}에서 ${compass(x - a.at.x, z - a.at.z)}으로 ${da >= 1000 ? `${(da / 1000).toFixed(1)}km` : `${Math.round(da)}m`} 떨어진 곳`;
      return `지금 시각 ${this.timeText}, ${w}. 너는 지금 실제 서울, ${where}에 나와 있다${a.detail && da < 400 ? ` — ${a.detail}` : ''}. 지금 선 곳: ${zone.name}${road?.s.name && !zone.name.includes(road.s.name) ? ` (${road.s.name} 근처)` : ''}. 근처: ${near.join(', ') || '이름 있는 곳 없음'}. 큰 장소: ${big.join(', ') || '없음'}.\n${WALK_ONLY_RULE}`;
    }
    return `지금 시각 ${this.timeText}, ${w}. 너는 실제 서울 거리에 혼자 나와 있다 (${zone.name}${road?.s.name && !zone.name.includes(road.s.name) ? `, ${road.s.name} 근처` : ''}). 근처: ${near.join(', ') || '주택가 골목'}. 큰 장소: ${big.join(', ') || '없음'}.`;
  }
  private bigLandmarks(x: number, z: number) {
    if (this.farMarks.length) return this.farMarks.map((m) => ({ ...m, d: Math.hypot(m.x - x, m.z - z) })).sort((a, b) => a.d - b.d);
    const names = ['석촌호수', '롯데월드타워', '롯데월드', '올림픽공원', '잠실종합운동장', '잠실역', '가락시장', '송파구청', '잠실한강공원', '방이동 고분군', '석촌역', '송파나루공원',
      '양재역', '서초구청', '말죽거리공원', '양재시민의숲', '양재천', '우면산', '강남역'];   // 양재 (영상통화 서울 무대)
    const out: { name: string; x: number; z: number; d: number }[] = [];
    for (const n of names) {
      const rec = this.places.find((p) => p[0] === n) ?? this.places.find((p) => p[0].startsWith(n));
      if (rec) out.push({ name: rec[0], x: rec[2], z: rec[3], d: Math.hypot(rec[2] - x, rec[3] - z) });
    }
    return out.sort((a, b) => a.d - b.d);
  }

  dispose() {
    this.icons?.dispose();
    this.skyline?.dispose();
    this.blocks?.dispose();
    this.landscape?.dispose();
    this.infrastructure?.dispose();
    for (const st of this.states.values()) this.dropGroup(st);
    for (const r of this.replicas.values()) if (r !== 'loading') { this.group.remove(r.group); r.dispose(); }
    this.replicas.clear();
    this.buildQueue = [];
    super.dispose();
  }
}

const norm = (s: string) => s.toLowerCase().replace(/[\s·.()\-_]/g, '');
const centroid = (f: Flat): Point => { let x = 0, z = 0; for (let i = 0; i < f.length; i += 2) { x += f[i]; z += f[i + 1]; } const n = f.length / 2; return { x: x / n, z: z / n }; };

/** 건물 벽 무늬: 층마다 창문 줄 (u: 3.2m, v: 3.1m 한 칸) */
function facadeTexture(real: boolean) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = real ? '#5d6b78' : '#7fa6c9';
  g.fillRect(10, 16, 44, 30);
  g.fillStyle = real ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.45)';
  g.fillRect(12, 18, 14, 26);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(0, 56, 64, 8);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function buildingColor(kind: string, colour: string | null, r: () => number, real: boolean) {
  if (colour) { try { return new THREE.Color(colour); } catch { /* 이상한 색 이름 */ } }
  const pick = (xs: string[]) => xs[Math.floor(r() * xs.length)];
  const c = kind === 'apartments' ? pick(['#f1ece2', '#ece6da', '#f4f1ea', '#e7e1d6', '#efe7dc'])
    : kind === 'house' || kind === 'detached' || kind === 'villa' ? pick(['#b9796a', '#c98f74', '#d8c3a5', '#a86b5c'])
      : kind === 'school' ? pick(['#d8c09a', '#cdb38d'])
        : kind === 'commercial' || kind === 'retail' || kind === 'office' ? pick(['#cfd6dc', '#d9d2c8', '#bfc8cf', '#e2ddd3', '#b8c4cc'])
          : pick(['#ddd5c9', '#d2cabd', '#e4dccf', '#c9c3b8', '#d8cfc2', '#bfb6a8']);
  const col = new THREE.Color(c);
  if (real) col.multiplyScalar(0.92);
  return col;
}

/**
 * 벽에 쓸 건물 이름 (지도 자료의 실제 이름) — 종류마다: 아파트 = 단지 이름(동 번호 뺌), 빌라·상가·사무·학교·교회·공장 = 건물 이름, 단독주택 = 없음
 *  "주택"·"근린생활시설"·"가동"처럼 이름이 아닌 것은 뺌
 */
function wallLabel(style: number, name: string | null): string | null {
  if (!name || style === FACADE.HOUSE) return null;
  let n = name.replace(/\(.*?\)/g, '').replace(/(?:\s*제?\s*[0-9A-Za-z]{1,4}동|\s+[가-힣]{1,4}동|\s+[0-9]{1,4})$/u, '').trim();
  if (style === FACADE.APT) n = n.replace(/아파트$/, '').trim() || n;
  if (n.length < 2 || n.length > 18) return null;
  if (/^[0-9A-Za-z\s\-]+$/.test(n) && style !== FACADE.OFFICE) return null; // 번호·영문 기호만
  if (/^(주택|단독주택|다세대주택|다가구주택|공동주택|연립주택|아파트|근린생활시설|제[12]종근린생활시설|근생|창고|사무소|공장|상가|주차장|경비실|관리동|관리사무소|부속동|기계실|전기실|화장실|노유자시설|판매시설|업무시설|숙박시설)$/.test(n)) return null;
  if (/(시설|부속|경비|기계실|창고)$/.test(n)) return null;
  return parodyText(n);
}
/** 점에서 다각형까지 거리 (안이면 0) */
function polyDist(f: Flat, x: number, z: number) {
  let inside = false, best = Infinity;
  const n = f.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = f[i * 2], zi = f[i * 2 + 1], xj = f[j * 2], zj = f[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    const dx = xj - xi, dz = zj - zi, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / L2));
    best = Math.min(best, Math.hypot(xi + dx * t - x, zi + dz * t - z));
  }
  return inside ? 0 : best;
}

/** 건물 바닥: [가장 낮은 땅 − 0.2, 평균 땅] — 꼭짓점과 긴 벽 10 m 마다 (골짜기를 가로지르는 긴 동이 뜨지 않게) */
function baseYs(f: Flat, H: (x: number, z: number) => number): [number, number] {
  let m = Infinity, s = 0, n = 0;
  for (let i = 0; i + 1 < f.length; i += 2) {
    const x = f[i], z = f[i + 1], h = H(x, z); m = Math.min(m, h); s += h; n++;
    const j = i + 2 < f.length ? i + 2 : 0, L = Math.hypot(f[j] - x, f[j + 1] - z), k = Math.floor(L / 10);
    for (let q = 1; q <= k; q++) { const t = q / (k + 1), hh = H(x + (f[j] - x) * t, z + (f[j + 1] - z) * t); m = Math.min(m, hh); s += hh; n++; }
  }
  return Number.isFinite(m) ? [m - 0.2, s / n] : [0, 0];
}
/** 칸 자료 전체의 상자 (길 조각은 칸 밖으로 한 구간쯤 뻗음) */
function rawBounds(raw: RawChunk): [number, number, number, number] | null {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const add = (f: Flat) => { for (let i = 0; i + 1 < f.length; i += 2) { const x = f[i], z = f[i + 1]; if (x < a) a = x; if (z < b) b = z; if (x > c) c = x; if (z > d) d = z; } };
  for (const r of raw.r) add(r[2]);
  for (const ar of raw.a) for (const ring of ar[1]) add(ring);
  for (const l of raw.l) add(l[1]);
  for (const q of raw.b) add(q[0]);
  return Number.isFinite(a) ? [a, b, c, d] : null;
}
/** 출처 표시: 지형은 이제 Copernicus (서버 meta 의 예전 'AWS Terrain Tiles' 를 바꿈) */
export function terrainAttr(s: string) {
  if (infrastructureOn() && !s.includes('서울교통공사')) s += ' · 출입구 서울시·서울교통공사';
  if (groundOn() && !s.includes('토지피복')) s += ' · 지표 환경부 세분류 토지피복지도 2025';
  if (groundOn() && !s.includes('WRI')) s += ' · 수관 WRI & Meta CHM (Maxar, CC BY 4.0)';
  return groundOn() ? s.replace(/지형:? ?AWS Terrain Tiles/, '지형: 국토지리정보원 수치지형도·정밀도로지도, Copernicus DEM GLO-30 (© DLR e.V., © Airbus — ESA·EU Copernicus)') : s;
}

/** 복제 건물 바닥 = 바닥 둘레의 가장 낮은 땅 − 0.2 m (떠 보이는 쪽이 없게). dense: 둘레를 2 m 마다도 봄 (?ground=3d — 꼭짓점 사이가 더 낮은 비탈) */
function minBaseY(f: Flat, H: (x: number, z: number) => number, dense = false) {
  let m = Infinity;
  for (let i = 0; i < f.length; i += 2) {
    m = Math.min(m, H(f[i], f[i + 1]));
    if (!dense) continue;
    const j = (i + 2) % f.length, dx = f[j] - f[i], dz = f[j + 1] - f[i + 1], k = Math.floor(Math.hypot(dx, dz) / 2);
    for (let t = 1; t <= k; t++) m = Math.min(m, H(f[i] + (dx * t) / (k + 1), f[i + 1] + (dz * t) / (k + 1)));
  }
  return (Number.isFinite(m) ? m : 0) - 0.2;
}

/** 칸마다 만드는 땅·찻길 재질: 복제 구역 땅 구멍 + (struct=data 일 때) 구조물 땅 열기 */
function cutBoth<T extends THREE.Material>(m: T): T { return structOn() ? applyStructCut(applyCut(m)) : applyCut(m); }

/** 다리: 양 끝 땅 높이를 곧게 잇는 높이 + 0.5 m (아래 물·길보다 위) — 비탈진 땅에서 한쪽 끝에 턱이 생기지 않게 */
function bridgeY(pts: Flat, H: (x: number, z: number) => number) {
  const ax = pts[0], az = pts[1], bx = pts[pts.length - 2], bz = pts[pts.length - 1];
  const a = H(ax, az), b = H(bx, bz), dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
  return (x: number, z: number) => a + (b - a) * Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / L2)) + 0.5;
}

/** 선을 폭 w의 띠로 (꺾이는 곳은 이음, 지형을 따라 8m마다 나눔). 정점 색 */
function ribbon(pts: Flat, w: number, H: (x: number, z: number) => number, lift: number, col: THREE.Color, roadFlags = -1) {
  // 8m보다 긴 구간은 나눔
  const P: [number, number][] = [];
  for (let i = 0; i < pts.length; i += 2) {
    if (i > 0) {
      const ax = pts[i - 2], az = pts[i - 1], bx = pts[i], bz = pts[i + 1];
      const L = Math.hypot(bx - ax, bz - az), n = Math.floor(L / 8);
      for (let k = 1; k <= n; k++) { const t = k / (n + 1); P.push([ax + (bx - ax) * t, az + (bz - az) * t]); }
    }
    P.push([pts[i], pts[i + 1]]);
  }
  const pos: number[] = [], colr: number[] = [], idx: number[] = [];
  const hw = w / 2;
  // 차도면 차선 그리기용 좌표 (u 가로, v 따라간 거리, 폭, 전체 길이)
  const rd: number[] = [], rf: number[] = [];
  const cum: number[] = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const total = cum[cum.length - 1];
  for (let i = 0; i < P.length; i++) {
    const prev = P[Math.max(0, i - 1)], next = P[Math.min(P.length - 1, i + 1)];
    let dx = next[0] - prev[0], dz = next[1] - prev[1];
    const L = Math.hypot(dx, dz) || 1;
    dx /= L; dz /= L;
    // 꺾이는 곳: 양쪽 구간 법선의 평균 방향으로, 너무 뾰족하면 제한
    let k = 1;
    if (i > 0 && i < P.length - 1) {
      const ax = P[i][0] - prev[0], az = P[i][1] - prev[1], la = Math.hypot(ax, az) || 1;
      const nxa = -az / la, nza = ax / la;
      const dot = nxa * -dz + nza * dx;
      k = 1 / Math.max(0.5, dot);
    }
    const nx = -dz * hw * k, nz = dx * hw * k;
    const [x, z] = P[i];
    pos.push(x + nx, H(x + nx, z + nz) + lift, z + nz, x - nx, H(x - nx, z - nz) + lift, z - nz);
    colr.push(col.r, col.g, col.b, col.r, col.g, col.b);
    if (roadFlags >= 0) { rd.push(hw, cum[i], w, total, -hw, cum[i], w, total); rf.push(roadFlags, roadFlags); }
    if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } // 위를 보게 (왼쪽 = 진행 방향 기준 +법선)
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  if (roadFlags >= 0) { geo.setAttribute('aRd', new THREE.Float32BufferAttribute(rd, 4)); geo.setAttribute('aRf', new THREE.Float32BufferAttribute(rf, 1)); }
  geo.setIndex(idx);
  return geo;
}

/**
 * 길 옆 띠 (연석·올린 인도): 중심선에서 a~b m 떨어진 띠 (부호 = 진행 방향 왼쪽 +). 길 조각 양 끝 trim m 와
 * 다른 찻길(cut)이 지나가는 곳은 비움 (교차로·골목 입구). face > 0 이면 안쪽 가장자리에 높이 face 의 세로 면(연석 옆면)
 */
function sideBand(pts: Flat, a: number, b: number, H: (x: number, z: number) => number, lift: number, face: number, trim: number,
  cut: (x: number, z: number) => boolean, col: THREE.Color) {
  const P: [number, number][] = [];
  for (let i = 0; i < pts.length; i += 2) {
    if (i > 0) {
      const ax = pts[i - 2], az = pts[i - 1], bx = pts[i], bz = pts[i + 1];
      const L = Math.hypot(bx - ax, bz - az), n = Math.floor(L / 3);
      for (let k = 1; k <= n; k++) { const t = k / (n + 1); P.push([ax + (bx - ax) * t, az + (bz - az) * t]); }
    }
    P.push([pts[i], pts[i + 1]]);
  }
  if (P.length < 2) return null;
  const cum: number[] = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const total = cum[cum.length - 1];
  if (total < trim * 2 + 3) return null;
  const pos: number[] = [], nor: number[] = [], colr: number[] = [], idx: number[] = [];
  const nrm = P.map((p, i) => {
    const prev = P[Math.max(0, i - 1)], next = P[Math.min(P.length - 1, i + 1)];
    let dx = next[0] - prev[0], dz = next[1] - prev[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    return [-dz, dx];
  });
  const sgn = Math.sign(a + b) || 1;
  for (let i = 1; i < P.length; i++) {
    if (cum[i - 1] < trim || cum[i] > total - trim) continue;
    const [x0, z0] = P[i - 1], [x1, z1] = P[i], [nx0, nz0] = nrm[i - 1], [nx1, nz1] = nrm[i];
    const mx = (x0 + x1) / 2 + ((nx0 + nx1) / 2) * (a + b) / 2, mz = (z0 + z1) / 2 + ((nz0 + nz1) / 2) * (a + b) / 2;
    if (cut(mx, mz)) continue;
    const q = [[x0 + nx0 * a, z0 + nz0 * a], [x0 + nx0 * b, z0 + nz0 * b], [x1 + nx1 * a, z1 + nz1 * a], [x1 + nx1 * b, z1 + nz1 * b]];
    const base = pos.length / 3;
    for (const [x, z] of q) { pos.push(x, H(x, z) + lift, z); nor.push(0, 1, 0); colr.push(col.r, col.g, col.b); }
    if (sgn > 0) idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3); else idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    if (face > 0) {
      // 안쪽(차도 쪽) 세로 면
      const f0 = q[0], f1 = q[2], b2 = pos.length / 3;
      const fnx = -sgn * (nx0 + nx1) / 2, fnz = -sgn * (nz0 + nz1) / 2;
      for (const [[x, z], dy] of [[f0, 0], [f0, -face], [f1, 0], [f1, -face]] as [number[], number][]) { pos.push(x, H(x, z) + lift + dy, z); nor.push(fnx, 0, fnz); colr.push(col.r * 0.92, col.g * 0.92, col.b * 0.92); }
      if (sgn > 0) idx.push(b2, b2 + 1, b2 + 2, b2 + 2, b2 + 1, b2 + 3); else idx.push(b2, b2 + 2, b2 + 1, b2 + 2, b2 + 3, b2 + 1);
    }
  }
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  geo.setIndex(idx);
  return geo;
}

/** 면 채우기 (구멍 포함). 지형 높이 + lift
 *  삼각형을 땅 격자(5 m)만큼 잘게 나눔 (변마다 정해 이웃끼리 틈 없음): 큰 공원·단지 면이 언덕을 뚫거나 뜨지 않게.
 *  물도 땅을 따라 그림 (맨땅 자료가 호수·연못을 한 높이로 굽고, 공원 면이 호수를 덮어도 물이 맨 위 — 평평한 물을 가장 낮은 땅에 두면 공원 면 밑에 묻혔음) */
function fillPolygon(rings: Flat[], H: (x: number, z: number) => number, lift: number, col: THREE.Color) {
  const toV = (f: Flat) => {
    const v: THREE.Vector2[] = [];
    for (let i = 0; i < f.length; i += 2) v.push(new THREE.Vector2(f[i], f[i + 1]));
    if (v.length > 1 && v[0].equals(v[v.length - 1])) v.pop();
    return v;
  };
  const outer = toV(rings[0]);
  if (outer.length < 3) return null;
  const holes = rings.slice(1).map(toV).filter((h) => h.length >= 3);
  let tris: number[][];
  try { tris = THREE.ShapeUtils.triangulateShape(outer, holes); } catch { return null; }
  if (!tris.length) return null;
  const all = outer.concat(...holes);
  const vx: number[] = [], vz: number[] = [], vy: number[] = [];
  for (const v of all) { vx.push(v.x); vz.push(v.y); vy.push(H(v.x, v.y)); }
  const mid = new Map<number, number>(), NV = 1 << 20;
  const midOf = (a: number, b: number) => {
    const key = a < b ? a * NV + b : b * NV + a;
    let m = mid.get(key);
    if (m === undefined) { m = vx.length; const x = (vx[a] + vx[b]) / 2, z = (vz[a] + vz[b]) / 2; vx.push(x); vz.push(z); vy.push(H(x, z)); mid.set(key, m); }
    return m;
  };
  // 변마다 나눌지 정함 (변 두 끝만 보고 정하므로 이웃 삼각형도 같은 변을 같이 나눔 → T 이음 틈 없음), 삼각형은 나뉜 변 수대로 2·3·4 조각
  //  땅 격자(5 m)보다 긴 변은 늘 나눔 — 변 가운데만 보면 삼각형 속(호숫가·둑)이 땅에서 미터 단위로 벗어남. 온 땅이 평평하면(전역 땅 끔) 나누지 않음
  const flatGround = vy.every((y) => y === 0);
  const need = (p: number, q: number) => {
    if (flatGround) return -1;
    const L = Math.hypot(vx[q] - vx[p], vz[q] - vz[p]);
    return L > GSPLIT() ? midOf(p, q) : -1;
  };
  let cur: number[] = [];
  for (const t of tris) cur.push(t[0], t[1], t[2]);
  for (let round = 0; round < 12; round++) {
    const nxt: number[] = [];
    let any = false;
    for (let k = 0; k < cur.length; k += 3) {
      const a = cur[k], b = cur[k + 1], c = cur[k + 2];
      const mab = need(a, b), mbc = need(b, c), mca = need(c, a);
      const n = (mab >= 0 ? 1 : 0) + (mbc >= 0 ? 1 : 0) + (mca >= 0 ? 1 : 0);
      if (!n) { nxt.push(a, b, c); continue; }
      any = true;
      if (n === 3) nxt.push(a, mab, mca, mab, b, mbc, mca, mbc, c, mab, mbc, mca);
      else if (n === 1) {
        if (mab >= 0) nxt.push(a, mab, c, mab, b, c);
        else if (mbc >= 0) nxt.push(b, mbc, a, mbc, c, a);
        else nxt.push(c, mca, b, mca, a, b);
      } else {
        // 두 변: 나뉘지 않은 변의 맞은 꼭짓점에서
        if (mab < 0) nxt.push(c, mca, mbc, mca, a, b, mca, b, mbc);
        else if (mbc < 0) nxt.push(a, mab, mca, mab, b, c, mab, c, mca);
        else nxt.push(b, mbc, mab, mbc, c, a, mbc, a, mab);
      }
    }
    cur = nxt;
    if (!any) break;
  }
  const out = cur;
  const pos: number[] = [], colr: number[] = [], nrm: number[] = [];
  for (let k = 0; k < vx.length; k++) { pos.push(vx[k], vy[k] + lift, vz[k]); colr.push(col.r, col.g, col.b); nrm.push(0, 1, 0); }
  const idx: number[] = [];
  for (let k = 0; k < out.length; k += 3) idx.push(out[k], out[k + 2], out[k + 1]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setIndex(idx);
  // 위를 보게 (감긴 방향이 반대면 뒤집음)
  geo.computeBoundingBox();
  return fixUp(geo);
}
function fixUp(geo: THREE.BufferGeometry) {
  const p = geo.attributes.position, idx = geo.index!;
  if (idx.count >= 3) {
    const a = new THREE.Vector3().fromBufferAttribute(p, idx.getX(0)), b = new THREE.Vector3().fromBufferAttribute(p, idx.getX(1)), c = new THREE.Vector3().fromBufferAttribute(p, idx.getX(2));
    const n = b.sub(a).cross(c.sub(a));
    if (n.y < 0) { const arr = idx.array as Uint16Array | Uint32Array; for (let i = 0; i < arr.length; i += 3) { const t = arr[i + 1]; arr[i + 1] = arr[i + 2]; arr[i + 2] = t; } }
  }
  return geo;
}
