// 신속 서울 건물 (rapid layer, 2026-12-11) — 서울 전역의 기본 틀 건물: 자료(브이월드 GIS건물통합정보 + OSM) + 스마트서울맵 항공사진
//  · 만드는 곳: scripts/seoul/rapid/ (merge.py → tile.py → publish.mjs) → public/seoul-bld/<tx>_<tz>.bin (1 km 타일) + index.json
//  · SeoulWorld 가 칸(200 m)을 받을 때 그 칸의 건물 목록을 이것으로 바꿈 (타일이 있는 곳만). 그리기는 seoulWorld.ts 의 압출·facade.ts 그대로,
//    여기서는 외벽 종류(사무 큰 건물 유리/석재)·지붕(항공에서 본 색 종류, 작은 주택 박공·모임지붕)만 손봄
//  · 모든 건물은 rough (정밀 단계 — 거리뷰·Blender — 가 나중에 바꿈). flags 에 출처·추정 표시 (merge.py F_* 와 같음)
//  · 복제 구역(public/replica/*)이 지은 건물은 복제가 이김: 그 spec 에 맞는 원래 칸 건물을 그대로 두고, 겹치는 신속 건물은 뺌
//  · 끄기: ?rapid=0 또는 localStorage rt.seoul.rapid = '0' (비교용)
import * as THREE from 'three';
import { replicasIn } from './replica';
import { specFor, type BuildingSpec } from './replicaBuildings';
import { FACADE, type FacadeChoice } from './facade';
import { refreshNaruteo, type TitleMatch } from './naruteoBuildingFix';
import { resolveEstates } from './resolvedEstates';
import { expandEstates } from './estateExpansion';
import { resolveImun } from './resolvedEstatesImun';
import { registryRefine } from './registryRefine';
import { registryLocator } from './registryLocator';
import { registryFlats, applyBorder } from './registryFlats';
import { registryLegacy } from './registryLegacy';
import { residenceHint, residenceIndex, type ResidenceHint } from './residencePlan';

type Flat = number[];
/** seoulWorld RawChunk 건물 한 줄과 같은 꼴: 외곽, 높이, 바닥 높이, 종류, 이름, 색, 층수 */
export type RawB = [Flat, number, number, string, string | null, string | null, number | null];

export const RAPID_KINDS = ['yes', 'apartments', 'villa', 'house', 'retail', 'office', 'commercial', 'school', 'church', 'industrial', 'warehouse', 'hotel', 'hospital',
  'social', 'civic', 'sports', 'garage', 'part', 'detached', 'residential', 'university', 'kindergarten', 'public', 'government', 'train_station',
  'shed', 'garages', 'hut', 'kiosk', 'college', 'chapel', 'cathedral', 'terrace', 'semidetached_house', 'factory', 'dormitory', 'service',
  'transportation', 'greenhouse', 'temple', 'stadium', 'toilets'];
/** 출처·추정 표시 (scripts/seoul/rapid/merge.py) */
export const RF = {
  ROUGH: 1, FP_VW: 2, FP_OSM: 4, H_A16: 8, H_FL: 16, H_OSM: 32, H_GUESS: 64, AIR_OK: 128, AIR_MISS: 256, ROOF_AIR: 512, PART: 1024, REMAIN: 2048, ADDED_AIR: 4096, NEW: 8192,
} as const;
export const ROOF = { FLAT: 0, GABLE: 1, HIP: 2 } as const;
/** 지붕 색 종류 → 물리 바탕색 (sRGB): 1 초록 우레탄 방수, 2 회색 콘크리트, 3 밝은 판·칠, 4 어두운 판, 5 붉은 기와·칠, 6 푸른 강판·칠, 7 기와(진회색 한식 기와: 대장 목구조·OSM roof_tiles, 항공 화소 아님) */
const ROOF_COLS = [null, '#5b8a73', '#9a9893', '#c8c7c2', '#56585b', '#94594a', '#587290', '#45474a'].map((c) => (c ? new THREE.Color(c) : null));

export interface RapidInfo {
  fc: number; roof: number; roofCol: number; flags: number; air: number; year: number; fl: number;
  courtyard?: boolean;
  holes?: Flat[];
  dong?: number;
  title?: TitleMatch;
  manualWall?: boolean;
  residence?: ResidenceHint;
  /** 수치지도의 외곽·층수·동명과 분리한다. 개별 동별 실측 외장이 아닌 경우. */
  inferred?: boolean;
}
const infoOf = new WeakMap<Flat, RapidInfo>();
/** 칸 건물 외곽 배열 → 신속 정보 (신속 타일에서 온 건물만) */
export const rapidInfoOf = (pts: Flat) => infoOf.get(pts);

export function applyBorderHomes(rows:RawB[],i:number,j:number) {
  if(rapidEnabled())applyBorder(rows,infoOf,i,j);
}

export function rapidEnabled() {
  try {
    const q = new URLSearchParams(location.search).get('rapid');
    if (q != null) return q !== '0';
    const v = localStorage.getItem('rt.seoul.rapid');
    if (v != null) return v !== '0';
  } catch { /* 없음 */ }
  return true;
}

// ── 타일
export interface Tile {
  key: string; n: number;
  ringStart: Uint32Array; vertStart: Uint32Array; verts: Int16Array; ox: number; oz: number;
  h: Uint16Array | Float64Array; minH: Uint16Array; flags: Uint16Array; year: Uint16Array; small: Uint8Array; name: Int32Array; names: string[];
  titles?: Map<number,TitleMatch>;
  manualWall?:number;
  cx: Float32Array; cz: Float32Array;
}
const Q = 0.05;
export type TileIndex = Record<string, [number, number, string]>;
type DongIndex = Record<string, [string, Record<number, number>]>;
let indexP: Promise<TileIndex | null> | null = null;
let dongP: Promise<DongIndex | null> | null = null;
const tiles = new Map<string, Promise<Tile | null>>();
const order: string[] = [];
const KEEP_TILES = 12;

function loadIndex() {
  indexP ??= fetch('/seoul-bld/index.json').then((r) => (r.ok ? r.json() : null)).then((j) => (j?.tiles ?? null)).catch(() => null);
  return indexP;
}
function loadDong() {
  dongP ??= fetch('/seoul-bld-dong/index.json').then(r => r.ok ? r.json() : null)
    .then(j => j?.version === 1 ? j.tiles : null).catch(() => null);
  return dongP;
}
function parseTile(key: string, buf: ArrayBuffer, digest: string, index: TileIndex): Tile | null {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x444c4253 || dv.getUint16(4, true) !== 1) return null;
  const ox = dv.getInt32(8, true), oz = dv.getInt32(12, true), n = dv.getUint32(16, true), nR = dv.getUint32(20, true), nV = dv.getUint32(24, true), sB = dv.getUint32(28, true);
  let p = 32;
  const al = (b: number) => (b + 3) & ~3;
  const ringStart = new Uint32Array(buf, p, n + 1); p += (n + 1) * 4;
  const vertStart = new Uint32Array(buf, p, nR + 1); p += (nR + 1) * 4;
  const verts = new Int16Array(buf, p, nV * 2); p += al(nV * 4);
  const h = new Uint16Array(buf, p, n); p += al(n * 2);
  const minH = new Uint16Array(buf, p, n); p += al(n * 2);
  const flags = new Uint16Array(buf, p, n); p += al(n * 2);
  const year = new Uint16Array(buf, p, n); p += al(n * 2);
  const small = new Uint8Array(buf, p, n * 8); p += n * 8;
  const name = new Int32Array(buf, p, n); p += n * 4;
  const names = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, p, sB))) as string[];
  const cx = new Float32Array(n), cz = new Float32Array(n);
  const edgeKeys = new Set<string>();
  for (let b = 0; b < n; b++) {
    const r = ringStart[b], v0 = vertStart[r], v1 = vertStart[r + 1];
    let sx = 0, sz = 0;
    for (let v = v0; v < v1; v++) { sx += verts[v * 2]; sz += verts[v * 2 + 1]; }
    const k = Math.max(1, v1 - v0);
    cx[b] = ox + (sx / k) * Q; cz[b] = oz + (sz / k) * Q;
    // 발행 당시에는 원본 도형으로 타일을 정하고 단순화한 뒤 저장한다. 단순화 뒤
    // 중심이 경계를 넘으면 소속 칸만 원래 타일 가장자리에 묶는다. 정점·모델 좌표는 불변.
    if (cx[b] < ox-500 || cx[b] >= ox+500 || cz[b] < oz-500 || cz[b] >= oz+500) {
      const id = [h[b], minH[b], name[b], small[b*8], ...verts.subarray(v0*2, v1*2)].join(',');
      if (edgeKeys.has(id)) { cx[b] = Infinity; continue; }
      edgeKeys.add(id);
      cx[b] = Math.max(ox-500, Math.min(ox+500-Q,cx[b]));
      cz[b] = Math.max(oz-500, Math.min(oz+500-Q,cz[b]));
    }
  }
  const initial = refreshNaruteo({ key, n, ringStart, vertStart, verts, ox, oz, h, minH, flags, year, small, name, names, cx, cz }, digest);
  const estate = resolveImun(expandEstates(resolveEstates(initial, digest), digest), digest);
  const titled=registryFlats(registryLocator(registryRefine(estate, digest, index), digest), digest);
  return registryLegacy(titled,digest,index);
}
function getTile(key: string): Promise<Tile | null> {
  let t = tiles.get(key);
  if (!t) {
    t = loadIndex().then((idx) => (idx && idx[key] ? fetch(`/seoul-bld/${key}.bin?v=${idx[key][2] ?? 0}`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? parseTile(key, b, idx[key][2], idx) : null)) : null)).catch(() => null);
    tiles.set(key, t); order.push(key);
    while (order.length > KEEP_TILES) tiles.delete(order.shift()!);
  } else { order.splice(order.indexOf(key), 1); order.push(key); }
  return t;
}

/** 칸 (200 m, i·j) 의 신속 건물. null = 신속 타일 없음 (원래 칸 건물을 씀) */
export async function rapidChunk(i: number, j: number, size = 200): Promise<RawB[] | null> {
  if (!rapidEnabled()) return null;
  const key = `${Math.floor((i * size) / 1000)}_${Math.floor((j * size) / 1000)}`;
  const [t, index, labels, homes] = await Promise.all([getTile(key), loadIndex(), loadDong(), residenceIndex()]);
  if (!t) return null;
  // 버전이 다른 타일의 같은 행 번호를 새 건물에 붙이지 않는다.
  const extra = labels?.[key];
  const numbers = extra && extra[0] === index?.[key]?.[2] ? extra[1] : undefined;
  const x0 = i * size, z0 = j * size, x1 = x0 + size, z1 = z0 + size;
  const out: RawB[] = [];
  for (let b = 0; b < t.n; b++) {
    if (t.cx[b] < x0 || t.cx[b] >= x1 || t.cz[b] < z0 || t.cz[b] >= z1) continue;
    const r = t.ringStart[b], v0 = t.vertStart[r], v1 = t.vertStart[r + 1];
    const pts: Flat = new Array((v1 - v0) * 2);
    for (let v = v0, k = 0; v < v1; v++, k += 2) { pts[k] = t.ox + t.verts[v * 2] * Q; pts[k + 1] = t.oz + t.verts[v * 2 + 1] * Q; }
    const s = b * 8, kind = RAPID_KINDS[t.small[s]] ?? 'yes', fl = t.small[s + 2];
    let holes: Flat[] | undefined;
    for (let h = r + 1; h < t.ringStart[b + 1]; h++) {
      const ring: Flat = [];
      for (let v = t.vertStart[h]; v < t.vertStart[h + 1]; v++)
        ring.push(t.ox + t.verts[v * 2] * Q, t.oz + t.verts[v * 2 + 1] * Q);
      if (ring.length >= 6 && polyArea(ring) > 0.01) (holes ??= []).push(ring);
    }
    const title=t.titles?.get(b);
    infoOf.set(pts, { fc: t.small[s + 1], roof: t.small[s + 3], roofCol: t.small[s + 4], air: t.small[s + 5],
      flags: t.flags[b], year: t.year[b], fl, courtyard: !!holes, holes, title, manualWall:t.manualWall===b,
      residence: residenceHint(homes,key,index?.[key]?.[2]??'',b,t.cx[b],t.cz[b]),
      dong: title ? (title.inferredNumber ? 0 : title.dong) : numbers?.[b], inferred: true });
    out.push([pts, t.h[b] / 10, t.minH[b] / 10, kind, t.name[b] >= 0 ? t.names[t.name[b]] : null, null, fl || null]);
  }
  return out;
}

/**
 * 칸 건물 목록 바꾸기: 신속 건물 + 복제 구역 spec 이 쓰는 원래 건물
 *  원래 칸 건물 중 spec(거리뷰로 지은 것·지운 것)에 맞는 것은 그대로 두고(복제가 그 바닥으로 지음), spec 바닥 중심(key)을 품은 신속 건물은 뺌
 */
export function mergeRapid(orig: RawB[], rapid: RawB[], x0: number, z0: number, size = 200): RawB[] {
  const specs = replicasIn(x0 - 60, z0 - 60, x0 + size + 60, z0 + size + 60).flatMap((a) => (a.buildings ?? []) as unknown as BuildingSpec[]);
  if (!specs.length) return rapid;
  // 짝짓기(keep)는 지우지 않는 spec 만: remove key 가 복제 대상 아닌 OSM 원본 안에 떨어지면 그 원본이 keep 이 되어
  //  그 고리 안에 무게중심이 든 다른 신속 건물까지 지워질 수 있었음 (메인 2026-12-11). remove key 는 지우기(아래 key 검사)에만 씀
  const live = specs.filter((s) => !s.remove);
  const keep = orig.filter((r) => specFor(live, r[0]));
  const keys = specs.map((s) => s.key);
  const foot = keep.map((r) => r[0]).concat(live.filter((s) => s.footprint).map((s) => s.footprint!.flat()));
  // 복제 건물 바닥: spec footprint, 없으면 짝지은 OSM 고리, 그것도 없으면 key 를 품은 원래 고리
  const shapes: Flat[] = [];
  for (const s of live) {
    const f = s.footprint ? s.footprint.flat() : (keep.find((r) => specFor([s], r[0]))?.[0] ?? orig.find((r) => inPoly(r[0], s.key[0], s.key[1]))?.[0]);
    if (f) shapes.push(f);
  }
  const out = rapid.filter((r) => {
    const pts = r[0];
    for (const [kx, kz] of keys) if (inPoly(pts, kx, kz)) return false;
    const [cx, cz] = mean(pts);
    for (const f of foot) if (inPoly(f, cx, cz)) return false;
    // 겹침 면적: 신속 건물 넓이의 30% 이상이 복제 바닥 안이면 뺌 — 양재 B19 key 가 -8_1#899 의 변 위에 걸려 key·무게중심 검사를 둘 다 피했음.
    //  양재 시험: 손으로 지운 -8_1#474(41%)·#476(69%)·-7_1#46(40%) 가 규칙만으로 빠지고, 이웃 #901(0%)은 남음; #398 은 29% 라 remove key 로 지움
    if (shapes.length && overlapShare(pts, shapes) >= 0.3) return false;
    return true;
  });
  return [...keep, ...out];
}

/** 다각형 pts 넓이 중 shapes 안에 드는 몫 (격자 표본, 칸 = √넓이/12 를 0.5–2 m 로) */
function overlapShare(pts: Flat, shapes: Flat[]): number {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); z0 = Math.min(z0, pts[i + 1]); z1 = Math.max(z1, pts[i + 1]); }
  const near = shapes.filter((f) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (let i = 0; i < f.length; i += 2) { a = Math.min(a, f[i]); c = Math.max(c, f[i]); b = Math.min(b, f[i + 1]); d = Math.max(d, f[i + 1]); }
    return !(c < x0 || a > x1 || d < z0 || b > z1);
  });
  if (!near.length) return 0;
  const st = Math.min(2, Math.max(0.5, Math.sqrt(Math.max(1, polyArea(pts))) / 12));
  let n = 0, hit = 0;
  for (let x = x0 + st / 2; x < x1; x += st) for (let z = z0 + st / 2; z < z1; z += st) {
    if (!inPoly(pts, x, z)) continue;
    n++;
    for (const f of near) if (inPoly(f, x, z)) { hit++; break; }
  }
  return n ? hit / n : 0;
}

/** 외벽: 신속 자료의 외벽 종류(용도·층수·연도)로 facadeOf 결과를 손봄 — 사무 큰 건물 유리 커튼월 / 석재 격자 (facade.ts: stone = fract(seed·11) < 0.35) */
export function rapidFacade(fc: FacadeChoice, info: RapidInfo): FacadeChoice {
  const style = info.fc & 15, variant = info.fc & 48;
  if (fc.fac[0] === FACADE.APT) {
    // 외장 색·창 분할 실측이 없는 동은 같은 준공 시기의 중성 도장으로 통일한다.
    const old = info.year > 0 && info.year < 2000;
    fc.tint.set(old ? '#ede9df' : '#f1f1ec');
    fc.fac[2] = old ? 3.3 : 3.65;
  }
  // tile.py는 대형 판매시설도 OFFICE로 분류한다. 아래층 상가는 POI와 도로 방향으로 따로 판정한다.
  if (style === FACADE.OFFICE && fc.fac[0] === FACADE.SHOP) {
    fc.mat = 'wallConcrete';
    fc.fac = [style, info.fl ? fc.fac[1] + 0.7 / info.fl : 3.9, 1.6, fc.fac[3]];
    fc.tint.set('#d9d7d1');
  }
  if (fc.fac[0] === FACADE.SHOP && info.year >= 2005 && fc.mat !== 'wallPlaster') {
    fc.mat = 'wallConcrete';
    fc.tint.set(fc.fac[3] < .5 ? '#dbd9d2' : '#b1b2b2');
  }
  if (fc.mat === 'wallBrick' && info.year >= 2000 && fc.fac[3] > .47) fc.tint.set('#c0c6ca');
  if (style === FACADE.OFFICE && fc.fac[0] === FACADE.OFFICE && variant) {
    const k = Math.floor(fc.fac[3] * 1000) % 7;
    fc.fac[3] = variant === 16 ? (k + 0.4 + fc.fac[3] * 0.5) / 11 : (k + 0.05 + fc.fac[3] * 0.25) / 11;   // 16 유리 → fract ∈ [0.4, 0.9), 32 석재 → [0.05, 0.3)
  }
  return fc;
}

// ── 지붕
const mean = (f: Flat): [number, number] => { let x = 0, z = 0; const n = f.length / 2; for (let i = 0; i < f.length; i += 2) { x += f[i]; z += f[i + 1]; } return [x / n, z / n]; };
function inPoly(f: Flat, x: number, z: number) {
  let c = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i], zi = f[i + 1], xj = f[j], zj = f[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function polyArea(f: Flat) { let s = 0; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) s += f[j] * f[i + 1] - f[i] * f[j + 1]; return Math.abs(s / 2); }
/** 가장 작은 둘레 사각형 (볼록 껍질 변마다 돌려 봄) → 가운데, 긴 축, 반 길이 */
function obb(f: Flat) {
  const P: [number, number][] = [];
  for (let i = 0; i < f.length; i += 2) P.push([f[i], f[i + 1]]);
  const hull = convexHull(P);
  let best: { cx: number; cz: number; ux: number; uz: number; L: number; S: number; area: number } | null = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const ux = dx / len, uz = dz / len;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of hull) { const u = x * ux + z * uz, v = -x * uz + z * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
      const cx = cu * ux - cv * uz, cz = cu * uz + cv * ux;
      const lu = (u1 - u0) / 2, lv = (v1 - v0) / 2;
      best = lu >= lv ? { cx, cz, ux, uz, L: lu, S: lv, area } : { cx, cz, ux: -uz, uz: ux, L: lv, S: lu, area };
    }
  }
  return best;
}
function convexHull(P: [number, number][]) {
  const p = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
/** 경사 지붕이 될 수 있나: 박공·모임 + 바닥이 둘레 사각형을 85% 넘게 채움 */
function pitchedShape(pts: Flat, info: RapidInfo) {
  if (info.courtyard) return null;
  if (info.roof !== ROOF.GABLE && info.roof !== ROOF.HIP) return null;
  const o = obb(pts);
  if (!o || o.S < 1.5 || polyArea(pts) < 0.85 * o.area) return null;
  return o;
}
/** 경사 지붕 오름 (m): 27° 쯤, 바닥 높이 위 최소 2.4 m 는 벽 */
const riseOf = (S: number) => Math.min(4, (S + 0.35) * Math.tan((27 * Math.PI) / 180));
/** 벽 꼭대기 (경사 지붕이면 처마, 아니면 지붕 높이) */
export function rapidEaves(pts: Flat, h: number, minH: number, info: RapidInfo) {
  const o = pitchedShape(pts, info);
  if (!o) return h;
  return Math.max(minH + 2.4, h - riseOf(o.S));
}
/**
 * 지붕 손보기: 평지붕은 항공에서 본 색 종류로 정점 색을 바꾸고, 경사 지붕은 처마(yEaves)에서 꼭대기(yTop)까지 박공·모임지붕을 새로 만듦
 *  roof: seoulWorld extrude 가 만든 평지붕 (같은 속성: position·color·normal·uv)
 */
export function rapidRoof(roof: THREE.BufferGeometry, pts: Flat, yEaves: number, yTop: number, info: RapidInfo, r: () => number): THREE.BufferGeometry {
  const base = ROOF_COLS[info.roofCol];
  const col = base ? base.clone().multiplyScalar(0.94 + r() * 0.1) : null;
  const o = pitchedShape(pts, info);
  if (!o || yTop - yEaves < 0.3) {
    if (col) { const c = roof.getAttribute('color') as THREE.BufferAttribute; for (let i = 0; i < c.count; i++) c.setXYZ(i, col.r, col.g, col.b); c.needsUpdate = true; }
    return roof;
  }
  roof.dispose();
  const c = col ?? new THREE.Color('#7d6f66');
  const ov = 0.35, L = o.L + (info.roof === ROOF.HIP ? ov : 0.12), S = o.S + ov, rise = yTop - yEaves, yE = yEaves - ov * (rise / Math.max(0.5, o.S));
  const { cx, cz, ux, uz } = o, vx = -uz, vz = ux;
  const P = (u: number, v: number, y: number): [number, number, number] => [cx + ux * u + vx * v, y, cz + uz * u + vz * v];
  const hip = info.roof === ROOF.HIP, rl = hip ? Math.max(0, L - S) : L;
  const e = [P(-L, -S, yE), P(L, -S, yE), P(L, S, yE), P(-L, S, yE)];
  const r0 = P(-rl, 0, yTop), r1 = P(rl, 0, yTop);
  const tris: [number, number, number][][] = [];
  // 긴 두 면 (사다리꼴 / 직사각형)
  tris.push([e[0], r0, r1], [e[0], r1, e[1]], [e[2], r1, r0], [e[2], r0, e[3]]);
  // 짧은 두 면 (모임: 경사 삼각형, 박공: 세운 삼각형 벽)
  tris.push([e[3], r0, e[0]], [e[1], r1, e[2]]);
  const pos: number[] = [], nor: number[] = [], cols: number[] = [], uv: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (const t of tris) {
    a.set(t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]); b.set(t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]);
    d.crossVectors(a, b).normalize();
    let tt = t;
    if (d.y < -1e-3) { tt = [t[0], t[2], t[1]]; d.negate(); }   // 위·바깥을 보게
    const shade = Math.abs(d.y) < 0.2 ? 0.82 : 1;   // 박공 세운 면은 조금 어둡게
    for (const q of tt) { pos.push(q[0], q[1], q[2]); nor.push(d.x, d.y, d.z); cols.push(c.r * shade, c.g * shade, c.b * shade); uv.push(0, 0); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** 시험용 (maplab __lab): 지금까지 읽은 신속 타일 */
export const rapidDebug = { tiles, loadIndex };
export { getTile as skylineTile };
