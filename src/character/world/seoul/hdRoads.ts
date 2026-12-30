/**
 * 서울 전역 HD 도로 노면 (국토지리정보원 정밀도로지도 → scripts/seoul/hdroads → public/seoul-hdroads) — hdroads 세션 담당 파일
 *  · 노면선(차선·중앙선·버스·가장자리·정지선·유도선 …): HD 폴리라인 그대로, 폭·색·겹선·점선은 별표6·노면표시 매뉴얼 표준
 *  · 횡단보도 줄 (HD 횡단보도 면 안을 0.45 m 줄로), 진행방향 화살표 (HD 상자에 맞춘 표준 도안)
 *  · 차도 바닥: 차로 링크 × 좌우 선 폭 띠 → hdStreetField() 가 streetField 와 같은 꼴의 거리장 (연석·인도 = HD 연석선)
 *  · 높이: 공용 땅 H(x,z) 위. 교량·고가·지하차도(HD A3 구조 구간 또는 땅에서 2.5 m 넘게 벗어난 곳)만 HD 정표고
 *  · 복제 핵심부(public/replica/*.json 의 반경·roadFill) 안은 그리지 않음 — 복제가 이김
 *  스위치: ?roads=hd 또는 localStorage rt.seoul.roads = 'hd' (기본 끔)
 */
import * as THREE from 'three';
import { pavementArrow } from './pavementGlyphs';
import { drapeGround, ownerCoord, subtractPaint } from './pavementGeometry';
import { glyphPatch, paintManifest, stripePatch, tilePaint, type Joint } from './pavementData';
import { replicaList } from './replica';
import { applyCut } from './cuts';
import { trimEstateWalk, rapidEnabledForPaving } from './residencePaving';
import { infrastructureOn } from './groundOpenings';
import { SF_N, SF_SIZE, W_LO, W_HI, type StreetField } from './streetField';
import { ASPHALT_TILE, deckAsphalt, streetPaint } from './roads';
import { bamGuide, fallbackLanes } from './roadGaps';
import { naruteoCell, formerNaruteoZebra, naruteoYellow } from './naruteoSurvey';
import { addNaruteoStreet } from './naruteoStreet';
import { addSeochoEntry, seochoEntryOpening } from './seochoEntry';
import { estateApproachRings, reclaimApproachWalk, addEstateApproach, oldApproachZebra, blendApproachEdge, trimApproachKerb } from './estateApproach';
import { onbitWalk } from './estateCourtPlan';
import { jagokCrossing } from './jagokCrossing';
import {Taebong,schoolYellow,taebongCell,taebongTurnBay,taebongZebra} from './taebongCrossing';
import { structOn } from './structures';
import { buildBridgeSubstructures } from './hdBridges';
import { MAT_PH, hdKerbSurface, hdSideSurface } from './surfaceMaterials';   // ?mat=ph (materials 세션, 오케스트레이터 승인 2026-12-14)
import { hdFacilitiesCell, hdFacilitiesLod, updateTrafficSignals, treeSightIn } from './hdFacilities';

export function hdRoadsOn(): boolean {
  try {
    const u = new URLSearchParams(location.search).get('roads');
    if (u) return u !== 'osm' && u !== '0' && u !== 'off';
    const ls = localStorage.getItem('rt.seoul.roads');
    if (ls) return ls !== 'osm' && ls !== '0' && ls !== 'off';
    return true;
  } catch { return true; }
}

// ───────────────────────── 타일 형식 (scripts/seoul/hdroads/build.py write_tile)
interface Style { c: 'y' | 'w' | 'b'; dbl: boolean; w: number; d1: number[] | null; d2: number[] | null; gap?: number }
interface Index { version: number; base?: string; tile: number; q: number; xoff: number; datum: number; styles: Style[]; glyphs: string[]; tiles: Record<string, number>; fac?: string[]; builtAt: string }
interface Run { style: number; flags: number; s0: number; x: Float32Array; z: Float32Array; y: Float32Array }
interface Mark { k: number; x: number; z: number; a: number; L: number; W: number; y: number }
/** 다각형: cls 0 땅 찻길(HD + 좁은 길) · 1 다리·고가 노면 · 2 보도(섬 포함). rings[0] 껍질, 나머지 구멍. ry = 꼭짓점 HD 높이(다리만) */
interface Poly { cls: number; rings: Float32Array[]; ry: Float32Array[] }
interface Tile { i: number; j: number; runs: Run[]; polys: Poly[]; glyphs: Mark[]; stripes: (Mark & { c: number })[]; edges: Float32Array[] }

const MAGIC = 0x44524448;
const YNONE = -32768;

/** 꺾은선·고리 묶음 읽기: 첫 점 u16 x·z (묶음 전체), 차분 i16 x (전체), 차분 i16 z (전체), [y i16 전체] */
function unpackLines(dv: DataView, o: number, lens: number[], q: number, ox: number, oz: number, withY: boolean) {
  const n = lens.length, tot = lens.reduce((a, b) => a + b, 0), nd = tot - n;
  const fo = o, dxo = o + 4 * n, dzo = dxo + 2 * nd, yo = dzo + 2 * nd;
  const xs: Float32Array[] = [], ys: Float32Array[] = [];
  let k = 0, m = 0;
  for (let r = 0; r < n; r++) {
    const L = lens[r], a = new Float32Array(L * 2), yy = new Float32Array(L);
    let X = dv.getUint16(fo + 4 * r, true), Z = dv.getUint16(fo + 4 * r + 2, true);
    for (let t = 0; t < L; t++) {
      if (t > 0) { X += dv.getInt16(dxo + 2 * k, true); Z += dv.getInt16(dzo + 2 * k, true); k++; }
      a[2 * t] = X * q + ox; a[2 * t + 1] = Z * q + oz;
      if (withY) { const v = dv.getInt16(yo + 2 * m, true); yy[t] = v === YNONE ? NaN : v / 100; }
      m++;
    }
    xs.push(a); ys.push(yy);
  }
  return { xs, ys, end: withY ? yo + 2 * tot : yo };
}

/** 타일 v4 (scripts/seoul/hdroads/batch.py write_tile4) */
function decode(buf: ArrayBuffer, ix: Index): Tile | null {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== MAGIC || dv.getUint16(4, true) !== 4) return null;
  const i = dv.getInt32(8, true), j = dv.getInt32(12, true);
  const U = (k: number) => dv.getUint32(16 + 4 * k, true);
  const nR = U(0), nP = U(2), nRing = U(3), nG = U(5), nS = U(6), nE = U(7);
  const q = ix.q, xo = ix.xoff, ox = i * ix.tile + xo, oz = j * ix.tile + xo;
  const al = (v: number) => v + ((4 - (v % 4)) % 4);
  let o = 64;
  const hdr: { st: number; fl: number; n: number; s0: number; x0: number; z0: number }[] = [];
  for (let k = 0; k < nR; k++) { hdr.push({ st: dv.getUint8(o), fl: dv.getUint8(o + 1), n: dv.getUint16(o + 2, true), s0: dv.getFloat32(o + 4, true), x0: dv.getUint16(o + 8, true), z0: dv.getUint16(o + 10, true) }); o += 16; }
  const tot = hdr.reduce((a, h) => a + h.n, 0), nd = tot - nR;
  const dxo = o, dzo = o + 2 * nd, yo = dzo + 2 * nd;
  const runs: Run[] = [];
  let k = 0, m = 0;
  for (const h of hdr) {
    const x = new Float32Array(h.n), z = new Float32Array(h.n), y = new Float32Array(h.n);
    let X = h.x0, Z = h.z0;
    for (let t = 0; t < h.n; t++) {
      if (t > 0) { X += dv.getInt16(dxo + 2 * k, true); Z += dv.getInt16(dzo + 2 * k, true); k++; }
      x[t] = X * q + ox; z[t] = Z * q + oz;
      const v = dv.getInt16(yo + 2 * m, true); y[t] = v === YNONE ? NaN : v / 100; m++;
    }
    runs.push({ style: h.st, flags: h.fl, s0: h.s0, x, z, y });
  }
  o = al(yo + 2 * tot);
  const ph: [number, number][] = [];
  for (let p = 0; p < nP; p++) { ph.push([dv.getUint8(o), dv.getUint16(o + 2, true)]); o += 4; }
  const rl: number[] = [];
  for (let r = 0; r < nRing; r++) rl.push(dv.getUint16(o + 2 * r, true));
  o = al(o + 2 * nRing);
  const R = unpackLines(dv, o, rl, q, ox, oz, true);
  o = al(R.end);
  const polys: Poly[] = [];
  let r0 = 0;
  for (const [cls, nr] of ph) { polys.push({ cls, rings: R.xs.slice(r0, r0 + nr), ry: R.ys.slice(r0, r0 + nr) }); r0 += nr; }
  const ang = (u: number) => (u / 65535) * Math.PI * 2;
  const glyphs: Mark[] = [];
  for (let g = 0; g < nG; g++) {
    const y = dv.getInt16(o + 12, true);
    glyphs.push({ k: dv.getUint16(o, true), x: dv.getUint16(o + 2, true) * q + ox, z: dv.getUint16(o + 4, true) * q + oz, a: ang(dv.getUint16(o + 6, true)), L: dv.getUint16(o + 8, true) / 100, W: dv.getUint16(o + 10, true) / 100, y: y === YNONE ? NaN : y / 100 });
    o += 16;
  }
  const stripes: (Mark & { c: number })[] = [];
  for (let s = 0; s < nS; s++) {
    const y = dv.getInt16(o + 10, true);
    stripes.push({ k: 0, x: dv.getUint16(o, true) * q + ox, z: dv.getUint16(o + 2, true) * q + oz, a: ang(dv.getUint16(o + 4, true)), L: dv.getUint16(o + 6, true) / 100, W: dv.getUint16(o + 8, true) / 100, y: y === YNONE ? NaN : y / 100, c: dv.getUint16(o + 12, true) });
    o += 14;
  }
  o = al(o);
  const el: number[] = [];
  for (let e = 0; e < nE; e++) el.push(dv.getUint16(o + 2 * e, true));
  o = al(o + 2 * nE);
  const E = unpackLines(dv, o, el, q, ox, oz, false);
  return { i, j, runs, polys, glyphs, stripes, edges: E.xs };
}

let indexP: Promise<Index | null> | null = null;
let indexNow: Index | null = null;
let facSetNow: Set<string> | null = null;
const tiles = new Map<string, Promise<Tile | null>>();
let indexTried = false;   // (terrain-core 2026-12-15) 색인을 받아 봤음 (실패·없음 포함) — hdLaneReady 가 영원히 기다리지 않게
const loadIndex = () => (indexP ??= fetch('/seoul-hdroads/index.json').then((r) => (r.ok ? r.json() : null)).then((ix: Index | null) => {
  indexNow = ix;
  facSetNow = ix?.fac ? new Set(ix.fac) : null;
  return ix;
}).catch(() => null).finally(() => { indexTried = true; }));
/** 이 좌표 (x, z) 에 fac/*.json 실측 시설 타일이 배포되어 있는가 */
export function hdHasFacAt(x: number, z: number): boolean {
  if (!indexNow || !facSetNow) return false;
  const T = indexNow.tile;
  return facSetNow.has(`${Math.floor(x / T)}_${Math.floor(z / T)}`);
}
export async function hdTreeSight(x:number,z:number,size:number){
  await loadIndex();
  return facSetNow?treeSightIn(facSetNow,x,z,size):[];
}

async function inflate(buf: ArrayBuffer): Promise<ArrayBuffer | null> {
  const b = new Uint8Array(buf, 0, 2);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;     // 서버가 이미 풀어 준 경우
  if (typeof DecompressionStream === 'undefined') return null;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
/** (terrain-core 2026-12-15) 해석이 끝난 타일 — 물 칸을 건너는 땅 찻길 판 바탕(seoulWorld.plateBase)이 HD 노면 높이를 동기로 읽음 */
const tilesNow = new Map<string, Tile | null>();
const laneGrid = new Map<string, Map<string, number[]>>();
function laneIndex(k: string, tl: Tile) {
  let g = laneGrid.get(k);
  if (g) return g;
  g = new Map();
  for (const r of tl.runs) for (let t = 0; t < r.x.length; t++) {
    const y = r.y[t]; if (!Number.isFinite(y)) continue;
    const key = Math.floor(r.x[t] / 5) + ',' + Math.floor(r.z[t] / 5); let a = g.get(key); if (!a) g.set(key, a = []); a.push(r.x[t], r.z[t], y);
  }
  laneGrid.set(k, g); return g;
}
/** (x, z) 둘레 r m 안 가장 가까운 HD 도색 꼭짓점의 노면 높이 y. 타일이 아직 안 왔으면 undefined (그리고 받기 시작), 없으면 null */
export function hdLaneY(x: number, z: number, r = 4, at?: number[]): number | null | undefined {
  if (!indexNow) { void loadIndex(); return indexTried ? null : undefined; }
  const T = indexNow.tile, i = Math.floor(x / T), j = Math.floor(z / T), k = `${i}_${j}`;
  if (!(k in indexNow.tiles)) return null;
  if (!tilesNow.has(k)) { void tileAt(indexNow, i, j); return undefined; }
  const tl = tilesNow.get(k); if (!tl) return null;
  const g = laneIndex(k, tl); let best: number | null = null, bd = r * r;
  for (let a = Math.floor((x - r) / 5); a <= Math.floor((x + r) / 5); a++) for (let b = Math.floor((z - r) / 5); b <= Math.floor((z + r) / 5); b++) {
    const P = g.get(a + ',' + b); if (!P) continue;
    for (let q = 0; q < P.length; q += 3) { const d = (P[q] - x) ** 2 + (P[q + 1] - z) ** 2; if (d < bd) { bd = d; best = P[q + 2]; if (at) { at[0] = P[q]; at[1] = P[q + 1]; } } }
  }
  return best;
}
/** 상자 안 HD 타일이 다 해석됐나 (아니면 받기 시작) */
export function hdLaneReady(x0: number, z0: number, x1: number, z1: number): boolean {
  if (!indexNow) { void loadIndex(); return indexTried; }   // 색인 실패·없음 = 물 칸 보정 없이 (surfaceBase)
  const T = indexNow.tile; let ok = true;
  for (let i = Math.floor(x0 / T); i <= Math.floor(x1 / T); i++) for (let j = Math.floor(z0 / T); j <= Math.floor(z1 / T); j++) {
    const k = `${i}_${j}`; if (!(k in indexNow.tiles) || tilesNow.has(k)) continue; ok = false; void tileAt(indexNow, i, j);
  }
  return ok;
}
function tileAt(ix: Index, i: number, j: number): Promise<Tile | null> {
  const k = `${i}_${j}`;
  if (!(k in ix.tiles)) return Promise.resolve(null);
  let p = tiles.get(k);
  if (p) {
    tiles.delete(k);
    tiles.set(k, p);
  } else {
    p = fetch(`/seoul-hdroads/${k}.bin?v=${ix.tiles[k]}`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? inflate(b) : null)).then((b) => (b ? decode(b, ix) : null)).catch(() => null);
    tiles.set(k, p);
    if (tiles.size > 64) { const first = tiles.keys().next().value; if (first !== undefined) tiles.delete(first); }
  }
  if (!tilesNow.has(k)) void p.then((tl) => { tilesNow.set(k, tl); laneGrid.delete(k); if (tilesNow.size > 96) { const f = tilesNow.keys().next().value; if (f !== undefined && f !== k) { tilesNow.delete(f); laneGrid.delete(f); } } });
  return p;
}

// ───────────────────────── 감사 세션 고침 (public/seoul-hdroads/fix/<타일>.json — 감사 세션 폴더, 근거 src 필수)
//  { v: 1, tile, ops: [ { op: 'hide', what: 'line'|'stripe'|'glyph'|'all', poly? | near+r, src }, { op: 'add', mark: replicaMarks 항목 (rects|line|poly), src },
//                       { op: 'phase', near, r, shift: m, src }, { op: 'surface'|'sidewalk', add?|cut?: [[x,z]…], src } ] }
//  fix/index.json = { tiles: ['i_j', …] } (감사 세션이 고친 타일 목록)
interface FixOp { op: string; id?: string; ids?: string[]; what?: string; poly?: number[][]; near?: number[]; r?: number; shift?: number; add?: number[][]; cut?: number[][];
  mark?: { t: string; c?: string; w?: number; r?: number[][]; pts?: number[][]; holes?: number[][][]; dash?: number[] }; src?: string }
interface Fix { v: number; tile: string; base?: string; ops: FixOp[] }
/** 기본 층 id (생성기 batch.py → ids/<타일>.json): run 조각마다 [HD 기록 id, s 시작, s 끝, 근거], 줄·화살표마다 id. base = 기본 층 판 */
interface Ids { base: string; tile: string; runs: [string, number, number, string?][][]; stripes: string[]; glyphs: string[] }
const idsCache = new Map<string, Promise<Ids | null>>();
function idsAt(i: number, j: number): Promise<Ids | null> {
  const k = `${i}_${j}`;
  let p = idsCache.get(k);
  if (!p) { p = fetch(`/seoul-hdroads/ids/${k}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null); idsCache.set(k, p); }
  return p;
}
function inRings(rs: Float32Array[], x: number, z: number) {
  let c = false;
  for (const r of rs) {
    const n = r.length / 2;
    for (let a = 0, b = n - 1; a < n; b = a++) {
      const xa = r[2 * a], za = r[2 * a + 1], xb = r[2 * b], zb = r[2 * b + 1];
      if ((za > z) !== (zb > z) && x < ((xb - xa) * (z - za)) / (zb - za + 1e-12) + xa) c = !c;
    }
  }
  return c;
}
let fixIndexP: Promise<Set<string> | null> | null = null;
const fixes = new Map<string, Promise<Fix | null>>();
function fixAt(i: number, j: number): Promise<Fix | null> {
  fixIndexP ??= fetch('/seoul-hdroads/fix/index.json').then((r) => (r.ok ? r.json() : null)).then((j: { tiles?: string[] } | null) => (j?.tiles ? new Set(j.tiles) : null)).catch(() => null);
  const k = `${i}_${j}`;
  let p = fixes.get(k);
  if (!p) {
    p = fixIndexP.then((set) => (set && set.has(k) ? fetch(`/seoul-hdroads/fix/${k}.json`).then((r) => (r.ok ? r.json() : null)) : null)).catch(() => null);
    fixes.set(k, p);
  }
  return p;
}
function opHits(o: FixOp, x: number, z: number) {
  if (o.poly && o.poly.length >= 3) return inPoly(o.poly, x, z);
  if (o.near) return Math.hypot(x - o.near[0], z - o.near[1]) < (o.r ?? 1);
  return false;
}
function hideTest(ops: FixOp[], what: string) {
  const hs = ops.filter((o) => o.op === 'hide' && (o.what === what || o.what === 'all' || !o.what));
  return hs.length ? (x: number, z: number) => hs.some((o) => opHits(o, x, z)) : null;
}

// ───────────────────────── 보도 안 녹지 (식생 세션 public/seoul-veg/<VEG_VER>/walkgreen/<tx>_<tz>.json.gz, dm 정수 지도 좌표)
let vegMetaP: Promise<{ ver: string; set: Set<string> } | null> | null = null;
const vegTiles = new Map<string, Promise<Float32Array[][]>>();
async function walkGreen(x0: number, z0: number, x1: number, z1: number): Promise<Float32Array[][]> {
  vegMetaP ??= import('./vegetation').then(async (m) => {
    // 식생 층(veg=data)이 꺼져 있으면 녹지를 보도에서 빼지 않음 — 빼면 녹지를 그릴 층이 없어 보도에 땅이 드러남. 토지피복 격자 모양이라 계단 톱니 구멍이 됐음 (분리대 sep1 왼쪽 비탈 보도, 2026-12-12)
    if (typeof (m as { vegOn?: () => boolean }).vegOn === 'function' && !(m as { vegOn: () => boolean }).vegOn()) return null;
    const ver = (m as { VEG_VER?: string }).VEG_VER;
    if (!ver) return null;
    const j = await fetch(`/seoul-veg/${ver}/meta/index.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    return j?.walkgreen ? { ver, set: new Set<string>(j.walkgreen) } : null;
  }).catch(() => null);
  const meta = await vegMetaP;
  if (!meta) return [];
  const out: Float32Array[][] = [];
  for (let i = Math.floor(x0 / 1000); i <= Math.floor(x1 / 1000); i++) for (let j = Math.floor(z0 / 1000); j <= Math.floor(z1 / 1000); j++) {
    const k = `${i}_${j}`;
    if (!meta.set.has(k)) continue;
    let p = vegTiles.get(k);
    if (!p) {
      p = fetch(`/seoul-veg/${meta.ver}/walkgreen/${k}.json.gz`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? inflate(b) : null))
        .then((b) => (b ? (JSON.parse(new TextDecoder().decode(b)) as { p: [number, ...number[][]][] }) : null))
        .then((j) => (j ? j.p.map((q) => (q.slice(1) as number[][]).map((r) => Float32Array.from(r, (v) => v / 10))) : []))
        .catch(() => []);
      vegTiles.set(k, p);
    }
    for (const rs of await p) {
      const r = rs[0];
      let hit = false;
      for (let t = 0; t < r.length && !hit; t += 2) hit = r[t] > x0 && r[t] < x1 && r[t + 1] > z0 && r[t + 1] < z1;
      if (hit) out.push(rs);
    }
  }
  return out;
}

// ───────────────────────── 복제 핵심부 (그 안은 복제가 그림)
/** 복제 구역의 HD 없는 원 반경 = dropRadius (없으면 radius + 2). 그 안은 roads=hd 를 켜도 꺼진 때와 똑같음: HD 노면·연석·표시·글리프·거리장·OSM 걸러내기 모두 안 함.
 *  원 안 roadFill·raised 밖을 HD 장으로 채우던 때는 SE 광장 흙이 포장으로, SW 공원에 보도 띠, NW 옆길이 바뀌었음 (길 감사 SEAM-AUDIT A1–A4, 2026-12-12) */
function noHdR(a: { radius: number; dropRadius?: number }) { return a.dropRadius ?? a.radius + 2; }
function noHdAt(x: number, z: number) { for (const a of replicaList()) if (Math.hypot(x - a.cx, z - a.cz) < noHdR(a)) return true; return false; }
function coreTest(x0: number, z0: number, x1: number, z1: number): ((x: number, z: number) => boolean) | null {
  const areas = replicaList().filter((a) => a.cx + noHdR(a) + 400 > x0 && a.cx - noHdR(a) - 400 < x1 && a.cz + noHdR(a) + 400 > z0 && a.cz - noHdR(a) - 400 < z1);
  if (!areas.length) return null;
  const polys = areas.flatMap((a) => ((a as unknown as { roadFill?: number[][][] }).roadFill ?? []));
  return (x, z) => {
    for (const a of areas) if (Math.hypot(x - a.cx, z - a.cz) < noHdR(a)) return true;
    for (const p of polys) if (inPoly(p, x, z)) return true;
    return false;
  };
}
/** 복제 핵심부가 실제로 가진 바닥 면만 (찻길 roadFill + 올린 보도·섬 raised) — 거리장 합치기용. 원 전체를 빼면 그 밖이 세계 땅으로 남았음 (감사 2026-12-12 seam-se) */
function coreSurfTest(x0: number, z0: number, x1: number, z1: number): ((x: number, z: number) => boolean) | null {
  const areas = replicaList().filter((a) => a.cx + a.radius + 400 > x0 && a.cx - a.radius - 400 < x1 && a.cz + a.radius + 400 > z0 && a.cz - a.radius - 400 < z1);
  const polys = areas.flatMap((a) => { const q = a as unknown as { roadFill?: number[][][]; raised?: number[][][] }; return [...(q.roadFill ?? []), ...(q.raised ?? [])]; })
    .filter((p) => p.length >= 3 && p.some(([x, z]) => x > x0 - 5 && x < x1 + 5 && z > z0 - 5 && z < z1 + 5));
  if (!polys.length) return null;
  const bb = polys.map((p) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, z] of p) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); } return [a, b, c, d]; });
  return (x, z) => { for (let k = 0; k < polys.length; k++) { const q = bb[k]; if (x >= q[0] && x <= q[2] && z >= q[1] && z <= q[3] && inPoly(polys[k], x, z)) return true; } return false; };
}
/** 두 좌표 u, v 가 같은 타일 경계선(T 의 배수) 위인가 — 타일로 잘린 다각형 변 가려내기 */
function tileEdge(u: number, v: number, T: number) { const c = Math.round(u / T) * T; return Math.abs(u - c) < 0.05 && Math.abs(v - c) < 0.05; }
/** 낮은 다리 조각 = 구조물 아님: 다리 노면(cls 1) 조각의 HD 높이가 어디서도 땅보다 LOW_DECK_E 를 넘지 않으면 접속부 성토. 땅 높이로 그림 (노면·선 둘 다).
 *  hdLift 가 e 1..3 에서 반쯤 띄워 옆 땅 찻길과 0.3–0.8 m 턱·검은 옆면이 생겼음 (주행 R06 f022: 106 m² 조각, e 1.2–1.9, 2026-12-12).
 *  타일 경계에 닿은 조각은 이웃 타일의 나머지를 못 보니 그대로 둠 */
const LOW_DECK_E = 2.5, LOW_DECK_SMALL_A = 400, LOW_DECK_SMALL_E = 4;
/** 다리 옆면(skirt)을 그리는 최대 높이 (m): 이보다 높은 다리 가장자리는 구조물 층 몫 */
const SKIRT_MAX = 3;
function lowDeckTest(list: Tile[], H: (x: number, z: number) => number, T: number): ((x: number, z: number) => boolean) | null {
  const low: { rings: Float32Array[]; bb: number[] }[] = [];
  for (const t of list) for (const pg of t.polys) {
    if (pg.cls !== 1) continue;
    let m = -Infinity, edge = false, area = 0;
    const bb = [Infinity, Infinity, -Infinity, -Infinity];
    pg.rings.forEach((r, ri) => {
      const ry = pg.ry[ri];
      for (let a = 0, b = r.length / 2 - 1; a < r.length / 2; b = a++) area += (r[2 * b] * r[2 * a + 1] - r[2 * a] * r[2 * b + 1]) / 2;   // 구멍은 반대 방향이라 빠짐 (절댓값은 아래)
      for (let k = 0; k < r.length; k += 2) {
        const x = r[k], z = r[k + 1], y = ry[k / 2];
        if (Math.abs(x - Math.round(x / T) * T) < 0.05 || Math.abs(z - Math.round(z / T) * T) < 0.05) edge = true;
        if (Number.isFinite(y)) m = Math.max(m, y - planeH(H, x, z));
        bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], z); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], z);
      }
    });
    // 작은 조각(400 m² 미만)은 e < 4 m 까지 낮은 조각 — 주행 R06 f020: 106 m² 조각이 2.5 m 를 조금 넘어 그대로 뜸
    if (!edge && (m < LOW_DECK_E || (Math.abs(area) < LOW_DECK_SMALL_A && m < LOW_DECK_SMALL_E))) low.push({ rings: pg.rings, bb });
  }
  if (!low.length) return null;
  return (x, z) => low.some((q) => x >= q.bb[0] - 0.4 && x <= q.bb[2] + 0.4 && z >= q.bb[1] - 0.4 && z <= q.bb[3] + 0.4 && (inRings(q.rings, x, z) || nearRings(q.rings, x, z, 0.4)));
}
/** 땅 찻길-다리 노면 이음까지 거리 (m, 40 m 넘으면 Infinity): 다리 노면 변 중 땅 찻길(cls 0) 변에서 0.35 m 안이고, 그 변의 HD 높이가 땅에서 JOINT_E 안인 것 = 이음
 *  (v22 생성기: 접속부 e ≈ 1 m 선). 높이 조건이 없으면 땅길 위를 지나는 고가의 가장자리(평면에서 땅길 변과 겹침)까지 이음으로 봐서
 *  고가를 땅 높이로 끌어내려 찻길 앞에 회색 판이 생겼음 (주행 v21·v22 R06 f009–f011·f037–f044, R08 f005–f013·f032–f046) */
const JOINT_E = 2.8;   // v23 생성기: 90백분위+1.5 m 접속부 절단과 맞물려 2.8 m 이하 교대 이음을 부드럽게 테이퍼
const DECK_E = 0.85;   // build.py DECK_E 와 동일
type JointFn = (x: number, z: number) => [number, number];
function jointDistFn(list: Tile[], T: number, H: (x: number, z: number) => number): JointFn | null {
  const GB = 5, gb = new Map<string, number[][]>();
  for (const t of list) for (const pg of t.polys) if (pg.cls === 0) for (const r of pg.rings) for (let a = 0, b = r.length / 2 - 1; a < r.length / 2; b = a++) {
    const ax = r[2 * b], az = r[2 * b + 1], bx = r[2 * a], bz = r[2 * a + 1];
    if (tileEdge(ax, bx, T) || tileEdge(az, bz, T)) continue;
    for (let i = Math.floor(Math.min(ax, bx) / GB); i <= Math.floor(Math.max(ax, bx) / GB); i++) for (let j = Math.floor(Math.min(az, bz) / GB); j <= Math.floor(Math.max(az, bz) / GB); j++) { const k = i + ',' + j; (gb.get(k) ?? gb.set(k, []).get(k)!).push([ax, az, bx, bz]); }
  }
  const segD = (x: number, z: number, ax: number, az: number, bx: number, bz: number) => { const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)); return Math.hypot(x - ax - vx * t, z - az - vz * t); };
  const onG = (x: number, z: number) => { for (let i = Math.floor(x / GB) - 1; i <= Math.floor(x / GB) + 1; i++) for (let j = Math.floor(z / GB) - 1; j <= Math.floor(z / GB) + 1; j++) for (const q of gb.get(i + ',' + j) ?? []) if (segD(x, z, q[0], q[1], q[2], q[3]) < 0.35) return true; return false; };
  const JB = 10, jb = new Map<string, number[][]>();
  let n = 0;
  for (const t of list) for (const pg of t.polys) if (pg.cls === 1) pg.rings.forEach((r, ri) => { const ry = pg.ry[ri]; for (let a = 0, b = r.length / 2 - 1; a < r.length / 2; b = a++) {
    const ax = r[2 * b], az = r[2 * b + 1], bx = r[2 * a], bz = r[2 * a + 1];
    const ea = ry[b] - planeH(H, ax, az), eb = ry[a] - planeH(H, bx, bz);
    if (!(ea < JOINT_E && eb < JOINT_E)) continue;   // 높은 변(고가 가장자리) = 이음 아님
    if (!onG((ax + bx) / 2, (az + bz) / 2)) continue;
    n++;
    for (let i = Math.floor(Math.min(ax, bx) / JB); i <= Math.floor(Math.max(ax, bx) / JB); i++) for (let j = Math.floor(Math.min(az, bz) / JB); j <= Math.floor(Math.max(az, bz) / JB); j++) { const k = i + ',' + j; (jb.get(k) ?? jb.set(k, []).get(k)!).push([ax, az, bx, bz, Math.max(0, (ea + eb) / 2 - ROAD)]); }
  } });
  if (!n) return null;
  return (x, z) => {
    let m = Infinity, off = 0;
    for (let i = Math.floor(x / JB) - 4; i <= Math.floor(x / JB) + 4; i++) for (let j = Math.floor(z / JB) - 4; j <= Math.floor(z / JB) + 4; j++) for (const q of jb.get(i + ',' + j) ?? []) { const dd = segD(x, z, q[0], q[1], q[2], q[3]); if (dd < m) { m = dd; off = q[4]; } }
    return m <= 40 ? [m, off] : [Infinity, 0];
  };
}
/** 이음 테이퍼 (메인 2026-12-12 '거리 테이퍼는 보조'): 이음에서 0 → L 에서 hdLift 그대로. L = 10 × 띄울 높이 (6–40 m, 경사 ≤ 약 10 %).
 *  이음 앞뒤 높이차가 없게 상판·옆면·노면선이 같은 식을 씀 */
function taperLift(h: number, y: number, j: [number, number] | null) {
  const full = deckLift(h, y);
  if (!Number.isFinite(full) || !j || !Number.isFinite(j[0]) || j[1] <= 0) return full;
  // 이음에서 잰 어긋남(off = 이음 변 HD 높이 − 땅 찻길 높이)만 L 에 걸쳐 빼 나감 → 노면은 HD 자체 기울기를 그대로 따름.
  //  자리마다의 띄울 높이로 줄이면 다리 밑 DEM 이 꺼진 곳에서 테이퍼가 부풀었음 (v22 R08 NW 이음 2 m 턱)
  const off = j[1], L = Math.min(15, Math.max(6, 10 * off)), t = Math.min(1, j[0] / L);
  return Math.max(h + ROAD, full - off * (1 - t * t * (3 - 2 * t)));
}
/** 다리 노면 높이 = HD Z (e ≥ 1.85), e ≤ 0.85 는 땅 찻길 높이, 사이 smoothstep. 이음 쪽은 taperLift 가 짧게(6–15 m) 맞춤 */
function deckLift(h: number, y: number) {
  if (!Number.isFinite(y)) return h + ROAD;
  const e = y - h;
  if (e <= DECK_E) return h + ROAD;
  if (e >= DECK_E + 1.0) return Math.max(y, h + ROAD);
  const t = (e - DECK_E) / 1.0, s = t * t * (3 - 2 * t);
  return h + ROAD + (y - h - ROAD) * s;
}
function nearRings(rs: Float32Array[], x: number, z: number, r: number) {
  for (const q of rs) for (let a = 0, b = q.length / 2 - 1; a < q.length / 2; b = a++) {
    const ax = q[2 * b], az = q[2 * b + 1], vx = q[2 * a] - ax, vz = q[2 * a + 1] - az, L2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
    if (Math.hypot(x - ax - vx * t, z - az - vz * t) < r) return true;
  }
  return false;
}
function inPoly(p: number[][], x: number, z: number) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i], [xj, zj] = p[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) c = !c;
  }
  return c;
}

// ───────────────────────── 도안 (HD 상자 L×W 에 맞춤; x 앞, y 왼쪽, 단위 m)
// 537·538·543은 측량 상자의 진행축과 좌측축에 맞춘 단일 외곽을 쓴다.
type Tri = number[];   // [x0,y0,x1,y1,x2,y2]
function rect(ax: number, ay: number, bx: number, by: number): Tri[] { return [[ax, ay, bx, ay, bx, by], [ax, ay, bx, by, ax, by]]; }
/** 선분 (폭 w) */
function segTris(ax: number, ay: number, bx: number, by: number, w: number): Tri[] {
  const l = Math.hypot(bx - ax, by - ay) || 1, nx = (-(by - ay) / l) * w / 2, ny = ((bx - ax) / l) * w / 2;
  return [[ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny], [ax + nx, ay + ny, bx - nx, by - ny, ax - nx, ay - ny]];
}
/** 고리 띠 (가운데 cx,cy, 안 r0 밖 r1, 각 a0..a1) */
function ringTris(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number, n: number): Tri[] {
  const out: Tri[] = [];
  for (let k = 0; k < n; k++) {
    const t0 = a0 + ((a1 - a0) * k) / n, t1 = a0 + ((a1 - a0) * (k + 1)) / n;
    const p = (r: number, t: number) => [cx + r * Math.cos(t), cy + r * Math.sin(t)];
    const [ax, ay] = p(r0, t0), [bx, by] = p(r1, t0), [qx, qy] = p(r1, t1), [dx, dy] = p(r0, t1);
    out.push([ax, ay, bx, by, qx, qy], [ax, ay, qx, qy, dx, dy]);
  }
  return out;
}

/** 자전거 기호 1.00 × 0.65 (별표6 534): 바퀴 둘 + 뼈대. 가운데 x0, 위(앞) 방향 s (±1: 다가오는 쪽에서 바로 읽히게) */
function bikeTris(x0: number, s: 1 | -1): Tri[] {
  const out: Tri[] = [], w = 0.05, R = 0.17, wy = -0.12 * s;
  const P = (x: number, y: number): [number, number] => [x0 + x, y * s];
  for (const dx of [-0.32, 0.32]) out.push(...ringTris(x0 + dx, wy, R - w / 2, R + w / 2, 0, Math.PI * 2, 14));
  const seat = P(-0.08, 0.16), bar = P(0.18, 0.2), crank = P(-0.02, -0.12), rw = P(-0.32, -0.12), fw = P(0.32, -0.12);
  for (const [a, b_] of [[rw, crank], [crank, seat], [seat, rw], [crank, bar], [bar, fw], [seat, bar]]) out.push(...segTris(a[0], a[1], b_[0], b_[1], w));
  return out;
}
function arrowTris(kind: string, L: number, W: number): Tri[] {
  const hx = L / 2, out: Tri[] = [];
  if (kind.startsWith('537') || kind.startsWith('538') || kind === '5431' || kind === '5432') {
    return pavementArrow(kind, L, W);
  }
  switch (kind) {
    case '544': {                                                                    // 544 오르막경사면: 흰 이등변 삼각형, 꼭짓점 = 턱 쪽(앞), 차로 폭마다 하나
      const h = Math.max(1.0, Math.min(1.8, L)), bw = 0.85, n = Math.max(1, Math.round(W / 3.25));
      for (let k = 0; k < n; k++) { const yc = -W / 2 + (W * (k + 0.5)) / n; out.push([-h / 2, yc - bw / 2, -h / 2, yc + bw / 2, h / 2, yc]); }
      break;
    }
    case '534': {                                                                    // 534 자전거횡단도: 두 긴 변 따라 0.5 m 네모 (1.0 m 간격) + 양 끝 자전거 기호
      const half = W / 2 - 0.25;
      for (let x = -hx + 0.25; x <= hx - 0.25 + 1e-6; x += 1.0) for (const yc of [-half, half]) out.push(...rect(x - 0.25, yc - 0.25, x + 0.25, yc + 0.25));
      if (L > 4) { out.push(...bikeTris(-hx + 1.5, 1)); out.push(...bikeTris(hx - 1.5, -1)); }
      break;
    }
    default: return [];
  }
  return out;
}
const DRAW_GLYPHS = new Set(['5371', '5372', '5373', '5374', '5379', '5381', '5382', '5383', '5431', '5432', '544', '534']);

// ───────────────────────── 칸 메시
const PAINT: Record<string, string> = { w: '#d9d9d4', y: '#e0ae2c', b: '#7e8fa0', p: '#e7869f', g: '#3f9a5e', B: '#4a76ab' };   // replicaMarks.ts 와 같은 사진 맞춤 도료 색
const ROAD = 0.10, PAINT_UP = 0.015, BRIDGE_PAINT_UP = 0.035, STEP = 1.0, DBL = 0.15, SEP_TOP = 0.26;
/**
 * 노면 높이: 땅 위 찻길 = H + 0.10. HD 정표고(yd = Z − datum)가 땅보다 DECK_E 넘게 높으면
 *  (다리·고가·오르막 진입로) 그 높이로 부드럽게 옮겨 감. 땅보다 2.5 m 넘게 낮으면 NaN = 그리지 않음.
 */
export function hdLift(H: number, yd: number) {
  if (!Number.isFinite(yd)) return H + ROAD;
  const e = yd - H;
  if (e < -2.5) return NaN;
  if (e <= DECK_E) return H + ROAD;
  if (e >= DECK_E + 2.0) return yd;
  const t = (e - DECK_E) / 2.0, s = t * t * (3 - 2 * t);
  return H + ROAD + (yd - H - ROAD) * s;
}

/**
 * 찻길 판(streetField.chunkPlane: 5 m 격자 삼각형, 대각선 (b+1,a)–(a,b+1))과 똑같은 높이 — 쌍선형 H 를 쓰면 울퉁불퉁한 땅에서
 *  판이 표시보다 몇 cm 높아져 표시가 묻힘 (2026-12-12 양재 W 다리 1.2 m 화면). 칸 원점이 200 m 배수라 격자는 전역 5 m 에 맞음
 */
export function planeH(H: (x: number, z: number) => number, x: number, z: number, step = 5) {
  const xi = Math.floor(x / step) * step, zj = Math.floor(z / step) * step, u = (x - xi) / step, v = (z - zj) / step;
  const h00 = H(xi, zj), h10 = H(xi + step, zj), h01 = H(xi, zj + step), h11 = H(xi + step, zj + step);
  return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}

class Builder {
  pos: number[] = []; col: number[] = [];
  /** ramp: 지하차도·터널 램프 다각형 안이면 true (그 안에서 땅보다 낮은 노면은 HD Z 그대로 — 구조물 세션 U 형 벽 사이) */
  constructor(private H: (x: number, z: number) => number, private ramp: ((x: number, z: number) => boolean) | null = null, private lowDeck: ((x: number, z: number) => boolean) | null = null, private jd: JointFn | null = null, private plateStep = 5) {}
  y(x: number, z: number, yd: number) {
    const h = planeH(this.H, x, z, this.plateStep);
    if (this.lowDeck && Number.isFinite(yd) && yd - h < LOW_DECK_SMALL_E && this.lowDeck(x, z)) return h + ROAD + PAINT_UP;   // 낮은 다리 조각 위 선 = 땅 (lowDeckTest)
    if (this.ramp && Number.isFinite(yd) && yd < h && this.ramp(x, z)) return yd + BRIDGE_PAINT_UP;
    if (Number.isFinite(yd) && yd - h > DECK_E) return taperLift(h, yd, this.jd ? this.jd(x, z) : null) + BRIDGE_PAINT_UP;
    return hdLift(h, yd) + PAINT_UP;
  }
  // Local survey overlays pass final heights (raised crossings and measured ramps).
  quad(p: number[][], c: THREE.Color) { this.ink(p,c,false); }
  private groundHeight = (x: number, z: number) => planeH(this.H,x,z,this.plateStep) + ROAD + PAINT_UP;
  // Only ground ink uses the 5 m triangular plate. Deck and ramp elevations are surveyed independently.
  ink(p: number[][], c: THREE.Color, ground: boolean) {
    const fan = (points: number[][]) => {
      for (let j=2; j<points.length; j++) {
        const a=points[0], d=points[j-1], e=points[j];
        const cross=(d[0]-a[0])*(e[2]-a[2])-(d[2]-a[2])*(e[0]-a[0]);
        if (Math.abs(cross) < 1e-8) continue;
        this.tri(cross > 0 ? [a,e,d] : [a,d,e],c);
      }
    };
    if (ground) drapeGround(p,this.groundHeight,fan,this.plateStep);
    else fan(p);
  }
  /** 칠한 띠: 점 목록(x,z,yd) 을 따라 폭 w, 옆 띄움 off */
  ribbon(xs: number[], zs: number[], ys: number[], w: number, off: number, c: THREE.Color, angles?: number[]) {
    const n = xs.length;
    if (n < 2) return;
    const nx: number[] = [], nz: number[] = [];
    for (let k = 0; k < n; k++) {
      if (angles) { nx.push(Math.sin(angles[k])); nz.push(-Math.cos(angles[k])); continue; }
      const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
      let tx = xs[b] - xs[a], tz = zs[b] - zs[a];
      const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      nx.push(tz); nz.push(-tx);   // 진행 방향 왼쪽 (x 동, z 남)
    }
    const L: number[][] = [], R: number[][] = [];
    for (let k = 0; k < n; k++) {
      const cx = xs[k] + nx[k] * off, cz = zs[k] + nz[k] * off;
      const lx = cx + nx[k] * w / 2, lz = cz + nz[k] * w / 2, rx = cx - nx[k] * w / 2, rz = cz - nz[k] * w / 2;
      L.push([lx, this.y(lx, lz, ys[k]), lz]); R.push([rx, this.y(rx, rz, ys[k]), rz]);
    }
    for (let k = 0; k + 1 < n; k++) {
      if (!Number.isFinite(L[k][1]) || !Number.isFinite(L[k+1][1]) || !Number.isFinite(R[k][1]) || !Number.isFinite(R[k+1][1])) continue;
      this.ink([R[k], R[k+1], L[k+1], L[k]], c, !Number.isFinite(ys[k]) && !Number.isFinite(ys[k+1]));
    }
  }
  tri(t: number[][], c: THREE.Color) { for (const p of t) { this.pos.push(p[0], p[1], p[2]); this.col.push(c.r, c.g, c.b); } }
  mesh(mat: THREE.Material) {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    // World-locked pore normals and roughness match asphalt through chunk borders.
    const uv = new Float32Array(this.pos.length / 3 * 2);
    for (let i=0,j=0; i<this.pos.length; i+=3) {
      uv[j++]=this.pos[i]/ASPHALT_TILE; uv[j++]=this.pos[i+2]/ASPHALT_TILE;
    }
    g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.name = 'hd-paint'; m.receiveShadow = true; m.renderOrder = 1;
    return m;
  }
}

/** run 조각 하나를 칸 안 구간만 칠 (s0 = run 시작부터 거리 → 점선 위상 이어짐) */
function paintRun(b: Builder, r: Run, st: Style, inCell: (x: number, z: number) => boolean, core: ((x: number, z: number) => boolean) | null, hideSpans: [number, number][] | null = null, shift = 0, cuts?: [number,number][], joint?: Joint) {
  const n = r.x.length;
  if (n < 2) return;
  const s = new Float64Array(n); s[0] = r.s0;
  for (let k = 1; k < n; k++) s[k] = s[k - 1] + Math.hypot(r.x[k] - r.x[k - 1], r.z[k] - r.z[k - 1]);
  const length = s[n-1]-r.s0;
  if (length < 1e-6) return;
  const factor = joint?.[2] != null ? (joint[2]+shift-r.s0)/length : 1;
  if (factor !== 1) for (let i=1;i<n;i++) s[i]=r.s0+(s[i]-r.s0)*factor;
  const exclusions = hideSpans ? [...hideSpans] : [];
  if (cuts) for (const [a,e] of cuts) exclusions.push([r.s0-shift+a*factor,r.s0-shift+e*factor]);
  // All cells evaluate the same tangent *before* clipping. At a km seam the
  // split record has only one neighbour, so use the matched pair's bisector.
  const theta = new Float64Array(n-1);
  for (let i=0; i<n-1; i++) theta[i]=Math.atan2(r.z[i+1]-r.z[i],r.x[i+1]-r.x[i]);
  const at = (t: number): [number,number,number,number] => {
    let lo=0, hi=n-1;
    while (hi-lo>1) { const k=(lo+hi)>>1; if (s[k]<t) lo=k; else hi=k; }
    const k=lo;
    const u = Math.max(0, Math.min(1, (t - s[k]) / (s[k + 1] - s[k] || 1)));
    const ya = r.y[k], yb = r.y[k + 1];
    let a=theta[k];
    if (t<=s[0]+1e-6) a=joint?.[0]??a;
    else if (t>=s[n-1]-1e-6) a=joint?.[1]??a;
    else if (k+1<n-1 && Math.abs(t-s[k+1])<1e-6) {
      const delta=theta[k+1]-a;
      a+=Math.atan2(Math.sin(delta),Math.cos(delta))*.5;
    }
    return [r.x[k] + (r.x[k + 1] - r.x[k]) * u, r.z[k] + (r.z[k + 1] - r.z[k]) * u, Number.isFinite(ya) && Number.isFinite(yb) ? ya + (yb - ya) * u : NaN, a];
  };
  const c = new THREE.Color(PAINT[st.c]);
  const g_ = (st as Style & { gap?: number }).gap ?? DBL;
  const offs = st.dbl ? [g_, -g_] : [0];
  offs.forEach((off, li) => {
    const d = li === 0 ? st.d1 : st.d2;
    const spans: [number, number][] = [];
    if (!d) spans.push([s[0], s[n - 1]]);
    else {
      const P = d[0] + d[1];
      for (let k = Math.floor(s[0] / P); k * P <= s[n - 1]; k++) { const a = Math.max(k * P, s[0]), e = Math.min(k * P + d[0], s[n - 1]); if (e > a + 1e-5) spans.push([a, e]); }
    }
    for (const [a, e] of subtractPaint(spans,exclusions,shift)) {
      // 1 m 이하로 쪼갠 점들 (원래 꼭짓점 포함)
      const ts: number[] = [a];
      for (let k = 0; k < n; k++) if (s[k] > a + 1e-6 && s[k] < e - 1e-6 && s[k]>ts[ts.length-1]+1e-6) ts.push(s[k]);
      ts.push(e);
      const xs: number[] = [], zs: number[] = [], ys: number[] = [], angles: number[] = [];
      const flush = () => {
        if (xs.length >= 2) b.ribbon(xs,zs,ys,st.w,off,c,angles);
        xs.length=zs.length=ys.length=angles.length=0;
      };
      let prev = at(a);
      for (let k=1;k<ts.length;k++) {
        const start=ts[k-1], parts=Math.max(1,Math.ceil((ts[k]-start)/STEP));
        for (let m=1;m<=parts;m++) {
          const next=at(m===parts ? ts[k] : start+(ts[k]-start)*m/parts);
          const mx=(prev[0]+next[0])*.5, mz=(prev[1]+next[1])*.5;
          if (inCell(mx,mz) && !core?.(mx,mz)) {
            if (!xs.length) { xs.push(prev[0]); zs.push(prev[1]); ys.push(prev[2]); angles.push(prev[3]); }
            xs.push(next[0]); zs.push(next[1]); ys.push(next[2]); angles.push(next[3]);
          } else flush();
          prev=next;
        }
      }
      flush();
    }
  });
}

/** 방향 a, 길이 L(앞), 폭 W 사각형 — 길이 축으로 1 m 이하로 쪼갬 */
function paintRect(b: Builder, m: Mark, c: THREE.Color) {
  const ca = Math.cos(m.a), sa = Math.sin(m.a), n = Math.max(1, Math.ceil(m.L / STEP));
  const xs: number[] = [], zs: number[] = [], ys: number[] = [];
  for (let k = 0; k <= n; k++) { const t = -m.L / 2 + (m.L * k) / n; xs.push(m.x + ca * t); zs.push(m.z + sa * t); ys.push(m.y); }
  b.ribbon(xs, zs, ys, m.W, 0, c);
}
function paintGlyph(b: Builder, m: Mark, kind: string, c: THREE.Color) {
  const ca = Math.cos(m.a), sa = Math.sin(m.a);
  // 앞 = (ca, sa), 왼쪽 = (sa, −ca)
  for (const t of arrowTris(kind, m.L, m.W)) {
    const p: number[][] = [];
    for (let k = 0; k < 3; k++) {
      const u = t[2 * k], v = t[2 * k + 1], x = m.x + ca * u + sa * v, z = m.z + sa * u - ca * v;
      p.push([x, b.y(x, z, m.y), z]);
    }
    if (p.every(q => Number.isFinite(q[1]))) b.ink(p,c,!Number.isFinite(m.y));
  }
}

let paintMat: THREE.MeshStandardMaterial | null = null;
function material() {
  return paintMat ??= applyCut(streetPaint(true));
}

// The 1:5,000 road boundary fills some blocks where the HD source has no
// A2/B2 survey. Only pre-screened A002 centre lines and measured lane counts
// are used. Existing HD markings, corrections and replica polygons win.
let medianMat:THREE.MeshStandardMaterial|undefined;
function fillSurveyGaps(b:Builder,g:THREE.Group,x0:number,z0:number,size:number,
  H:(x:number,z:number)=>number,belongs:(x:number,z:number)=>boolean){
  const near=(path:number[][])=>{
    for(let i=1;i<path.length;i++){
      const [x,z]=path[i-1],[u,v]=path[i];
      if(Math.max(x,u)>x0-20&&Math.min(x,u)<x0+size+20&&Math.max(z,v)>z0-20&&Math.min(z,v)<z0+size+20)return true;
    }
    return false;
  };
  const lanes=(path:number[][],n:number,r:number,median:number)=>{
    const tangents=path.map((_,i)=>{
      const [x,z]=path[Math.max(0,i-1)],[u,v]=path[Math.min(i+1,path.length-1)];
      return Math.atan2(v-z,u-x);
    });
    for(const side of [-1,1])for(let i=0;i<=n/2;i++){
      const d=side*(median+(r-median)*2*i/n),count=path.length;
      const x=new Float32Array(count),z=new Float32Array(count),y=new Float32Array(count).fill(NaN);
      path.forEach(([u,v],k)=>{x[k]=u-Math.sin(tangents[k])*d;z[k]=v+Math.cos(tangents[k])*d;});
      const dash:[number,number]|null=i===0||i===n/2?null:[3,5];
      paintRun(b,{x,z,y,style:0,flags:0,s0:0},{c:i?'w':'y',dbl:false,w:.15,d1:dash,d2:dash},belongs,null);
    }
  };
  for(const [n,r,pts] of fallbackLanes)if(near(pts))lanes(pts,n,r,.15);
  if(!near(bamGuide))return;
  // 밤고개로. 2026-01-30 panoramas 000/060/104/149/194 and OSM 522332637.
  // Surveyed CSU001 ends at z=2912. Keep the temporary work-zone cones out.
  lanes(bamGuide,8,13.38,.74);
  const pos:number[]=[],col:number[]=[],idx:number[]=[];
  const unit=new THREE.BoxGeometry(1,1,1),verts=unit.getAttribute('position');
  for(let k=1;k<bamGuide.length;k++){
    const [x,z]=bamGuide[k-1],[xx,zz]=bamGuide[k];
    const length=Math.hypot(xx-x,zz-z),dx=(xx-x)/length,dz=(zz-z)/length;
    const count=Math.max(1,Math.round(length/2)),step=length/count;
    const xyz=(s:number,u:number,h:number)=>{
      const a=x+dx*s-dz*u,c=z+dz*s+dx*u;
      return [a,planeH(H,a,c)+.1+h,c];
    };
    const box=(s:number,u:number,h:number,l:number,w:number,depth:number,tint:number)=>{
      const [cx,,cz]=xyz(s,u,h);
      if(!belongs(cx,cz))return;
      const color=new THREE.Color(tint),base=pos.length/3;
      for(let i=0;i<verts.count;i++){
        pos.push(...xyz(s+l*verts.getX(i),u+w*verts.getZ(i),h+depth*verts.getY(i)));
        col.push(color.r,color.g,color.b);
      }
      for(let i=0;i<unit.index!.count;i++)idx.push(base+unit.index!.getX(i));
    };
    for(let m=0;m<count;m++){
      const s=(m+.5)*step;
      box(s,0,.038,step,.97,.083,0xaaa79d);
      box(s,0,.394,.107,.135,.65,0x747b77);
      for(const side of [-1,1]){
        box(s,side*.135,.35,step,.096,.132,0x919894);
        box(s,side*.135,.48,step,.104,.094,0xa6a8a2);
      }
      box(s,0,.701,step,.237,.124,0x64774f);
      box(s,0,.821,.095,.15,.111,0xf2c641);
    }
    // Southbound straight arrows, visible in the two survey frames.
    if(z<2848&&zz>2848){
      const start=(2848-z)/dz;
      for(const u of [2.32,5.48,8.64]){
        const [a,,c]=xyz(start,u,0);
        if(!belongs(a,c))continue;
        paintRect(b,{k:0,x:a,z:c,a:Math.atan2(dz,dx),L:3.6,W:.195,y:NaN},new THREE.Color(PAINT.w));
        b.tri([xyz(start+1.73,u-.42,.017),xyz(start+1.73,u+.42,.017),xyz(start+3.4,u,.017)],new THREE.Color(PAINT.w));
      }
    }
  }
  unit.dispose();
  if(!idx.length)return;
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
  geo.setIndex(idx);geo.computeVertexNormals();geo.computeBoundingSphere();
  medianMat??=applyCut(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.58,metalness:.24}));
  const median=new THREE.Mesh(geo,medianMat);
  median.name='hd-bam-median';median.castShadow=median.receiveShadow=true;g.add(median);
}

/** 한 칸(x0,z0 ~ +size) 의 노면 표시 메시 (없으면 null) */
type RiverLevel = (x: number, z: number) => number | undefined;
export async function hdRoadsCell(x0: number, z0: number, size: number, H: (x: number, z: number) => number, river?: RiverLevel, plateStep = 5): Promise<THREE.Group | null> {
  const ix = await loadIndex();
  if (!ix) return null;
  const T = ix.tile, want: Promise<Tile | null>[] = [];
  for (let i = Math.floor(x0 / T); i <= Math.floor((x0 + size - 1e-6) / T); i++) for (let j = Math.floor(z0 / T); j <= Math.floor((z0 + size - 1e-6) / T); j++) want.push(tileAt(ix, i, j));
  const [tilesInCell, doc] = await Promise.all([Promise.all(want),paintManifest(ix)]);
  const list = tilesInCell.filter((t): t is Tile => !!t);
  const stats = { finePlate: Number(plateStep===2.5), tiles:0, clips:0, stripes:0, arrows:0, borders:0 };
  if (!list.length) return null;
  const inCell = (x: number, z: number) => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size;
  const core = coreTest(x0, z0, x0 + size, z0 + size);
  // 감사 세션 고침: 복제 핵심부 안 op 는 버림, id 로 지정한 op 는 ids 사이드카로 찾음 (못 찾으면 고아로 셈)
  const fixList = await Promise.all(list.map((t) => fixAt(t.i, t.j)));
  const idsList = await Promise.all(list.map((t, k) => (fixList[k] ? idsAt(t.i, t.j) : Promise.resolve(null))));
  const ops = fixList.flatMap((f) => (f?.ops ?? []).filter((o) => !(core && o.near && core(o.near[0], o.near[1]))));
  const hideIds = new Set(ops.filter((o) => o.op === 'hide' && o.ids).flatMap((o) => o.ids!));
  const rampRings: Float32Array[][] = [];
  for (const t of list) for (const pg of t.polys) if (pg.cls === 3) rampRings.push(pg.rings);
  const inRamp = rampRings.length ? (x: number, z: number) => rampRings.some((rs) => inRings(rs, x, z)) : null;
  const or = (a: ((x: number, z: number) => boolean) | null, b2: ((x: number, z: number) => boolean) | null) => (a && b2 ? (x: number, z: number) => a(x, z) || b2(x, z) : a ?? b2);
  const exLine = or(core, hideTest(ops, 'line')), exStripe = or(core, hideTest(ops, 'stripe')), exGlyph = or(core, hideTest(ops, 'glyph'));
  const phases = ops.filter((o) => o.op === 'phase' && o.near);
  const lowDeck = lowDeckTest(list, H, T), jd = jointDistFn(list, T, H);
  const b = new Builder(H, inRamp, lowDeck, jd, plateStep);
  const naruteo=naruteoCell(x0,z0,size)&&infrastructureOn();
  const taebong=taebongCell(x0,z0,size)&&infrastructureOn()
    ? new Taebong(b,(x,z)=>planeH(H,x,z),(x,z)=>inCell(x,z)&&!exLine?.(x,z)):null;
  const white = new THREE.Color(PAINT.w);
  // 보도(cls 2) 위로 삐져나온 노면표시(횡단보도 줄 49건 등) 필터용 폴리곤 색인
  const walkOnlyRings: Float32Array[][] = [];
  const roadAnyRings: Float32Array[][] = [];
  for (const t of list) for (const pg of t.polys) {
    if (pg.cls === 2) walkOnlyRings.push(pg.rings);
    else if (pg.cls === 0 || pg.cls === 1 || pg.cls === 3) roadAnyRings.push(pg.rings);
  }
  const onWalkOnly = (x: number, z: number) =>
    walkOnlyRings.some((rs) => inRings(rs, x, z)) && !roadAnyRings.some((rs) => inRings(rs, x, z));
  for (const [ti, t] of list.entries()) {
    const ids = idsList[ti];
    const patch = tilePaint(doc,t);
    if (patch) stats.tiles++;
    const owns = (m: Mark) => inCell(ownerCoord(m.x,t.i,T),ownerCoord(m.z,t.j,T));
    for (const [ri, r] of t.runs.entries()) {
      let hit = false;
      for (let k = 1; k < r.x.length && !hit; k++) hit =
        Math.max(r.x[k-1],r.x[k]) > x0-2 && Math.min(r.x[k-1],r.x[k]) < x0+size+2 &&
        Math.max(r.z[k-1],r.z[k]) > z0-2 && Math.min(r.z[k-1],r.z[k]) < z0+size+2;
      if (!hit) continue;
      let shift = 0;
      for (const o of phases) { for (let k = 0; k < r.x.length; k++) if (opHits(o, r.x[k], r.z[k])) { shift += o.shift ?? 0; break; } }
      // id 로 지운 HD 기록: 그 기록이 차지한 s 구간만 빼고 칠함
      const spans = (ids?.runs[ri] ?? []).filter((q) => hideIds.has(q[0])).map((q) => [q[1], q[2]] as [number, number]);
      const style=taebong&&taebongTurnBay(r.x,r.z)
        ? {...ix.styles[r.style],w:.39,d1:[.54,.53]}:ix.styles[r.style];
      const cuts=patch?.c[ri];
      if (cuts) stats.clips+=cuts.length;
      paintRun(b, shift ? { ...r, s0: r.s0 + shift } : r, style, inCell, exLine, spans.length ? spans : null, shift, cuts, patch?.e[ri]);
    }
    t.stripes.forEach((source, k) => {
      if (!owns(source)) return;
      const s=stripePatch(source,patch?.z[k]);
      if (!s) return;
      if(naruteo&&formerNaruteoZebra(s.x,s.z))return;
      if(infrastructureOn()&&oldApproachZebra(s.x,s.z))return;
      const id=ids?.stripes[k];
      if(!exStripe?.(s.x,s.z)&&!(id&&hideIds.has(id))&&!onWalkOnly(s.x,s.z)){
        if(!inCell(source.x,source.z)) stats.borders++;
        stats.stripes++;
        const school=(taebong&&taebongZebra(s.x,s.z))||(naruteo&&naruteoYellow(s.x,s.z));
        paintRect(b,s,school?schoolYellow:white);
      }
    });
    t.glyphs.forEach((source, k) => {
      if (!owns(source)) return;
      const g=glyphPatch(source,patch?.a[k]);
      if (!g) return;
      const kind = ix.glyphs[g.k], id = ids?.glyphs[k];
      if(exGlyph?.(g.x,g.z)||(id&&hideIds.has(id))||onWalkOnly(g.x,g.z))return;
      if(taebong?.mark(g,kind,(m,code)=>paintGlyph(b,m,code,white),(x,z)=>roadAnyRings.some(rs=>inRings(rs,x,z))))return;
      if(DRAW_GLYPHS.has(kind)){
        if(!inCell(source.x,source.z)) stats.borders++;
        if(kind.startsWith('537')||kind.startsWith('538')||kind.startsWith('543')) stats.arrows++;
        paintGlyph(b,g,kind,white);
      }
    });
  }
  // 고아 op (참조한 id 가 기본 층에 없음) — 콘솔과 window.__hdFix 에 셈 (감사 세션 추적)
  if (ops.length) {
    const base = idsList.find((q) => q)?.base;
    const allIds = new Set<string>();
    for (const q of idsList) if (q) { for (const rr of q.runs) for (const e of rr) allIds.add(e[0]); q.stripes.forEach((v) => allIds.add(v)); q.glyphs.forEach((v) => allIds.add(v)); }
    const orphan = ops.filter((o) => o.ids && o.ids.some((q) => !allIds.has(q)));
    const stale = fixList.filter((f) => f && f.base && base && f.base !== base).length;
    const W = window as unknown as { __hdFix?: Record<string, { ops: number; orphan: string[]; stale: number }> };
    (W.__hdFix ??= {})[`${x0},${z0}`] = { ops: ops.length, orphan: orphan.map((o) => o.id ?? '?'), stale };
    if (orphan.length || stale) console.warn(`[hdroads fix] 칸 ${x0},${z0}: op ${ops.length}, 고아 ${orphan.length} (${orphan.map((o) => o.id).join(', ')}), base 다름 ${stale}`);
  }
  // 감사 세션이 더한 표시 (replicaMarks 꼴: rects · line · poly) — 칸 안에 중심이 있는 것만
  for (const o of ops) {
    const m = o.op === 'add' ? o.mark : undefined;
    if (!m) continue;
    const c = new THREE.Color(PAINT[m.c ?? 'w'] ?? PAINT.w);
    if (m.t === 'rects' && m.r) {
      for (const [x, z, bear, L, W] of m.r) if (inCell(x, z)) { const br = (bear * Math.PI) / 180; paintRect(b, { k: 0, x, z, a: Math.atan2(-Math.cos(br), Math.sin(br)), L, W, y: NaN }, c); }
    } else if (m.t === 'line' && m.pts && m.pts.length >= 2) {
      const n = m.pts.length, x = new Float32Array(n), z = new Float32Array(n), y = new Float32Array(n).fill(NaN);
      m.pts.forEach(([px_, pz_], k) => { x[k] = px_; z[k] = pz_; });
      const d = m.dash ? [m.dash[0], m.dash[1]] : null;
      paintRun(b, { style: 0, flags: 0, s0: m.dash?.[2] ?? 0, x, z, y }, { c: (m.c ?? 'w') as Style['c'], dbl: false, w: m.w ?? 0.15, d1: d, d2: d }, inCell, core);
    } else if (m.t === 'poly' && m.pts && m.pts.length >= 3) {
      const [cx, cz] = m.pts.reduce((a, p) => [a[0] + p[0] / m.pts!.length, a[1] + p[1] / m.pts!.length], [0, 0]);
      if (!inCell(cx, cz)) continue;
      const rings = [m.pts, ...(m.holes ?? [])].map((r) => r.map(([px_, pz_]) => new THREE.Vector2(px_, pz_)));
      const flat = rings.flat();
      for (const f of THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1))) {
        const P = f.map((v) => [flat[v].x, b.y(flat[v].x, flat[v].y, NaN), flat[v].y]);
        const cr = (P[1][0] - P[0][0]) * (P[2][2] - P[0][2]) - (P[1][2] - P[0][2]) * (P[2][0] - P[0][0]);
        b.tri(cr > 0 ? [P[0], P[2], P[1]] : P, c);
      }
    }
  }
  const g = new THREE.Group();
  const belongs=(x:number,z:number)=>inCell(x,z)&&!exLine?.(x,z);
  if(infrastructureOn())fillSurveyGaps(b,g,x0,z0,size,H,belongs);
  if(infrastructureOn()&&belongs(-707.8033,2637.2673))jagokCrossing(b,g,(x,z)=>planeH(H,x,z));
  if(taebong)await taebong.build(g);
  if(naruteo)addNaruteoStreet(b,g,(x,z)=>planeH(H,x,z),inCell);
  if(infrastructureOn()&&belongs(-10941.45895,1351.17005))addSeochoEntry(g,x0,z0,size,(x,z)=>planeH(H,x,z));
  if(infrastructureOn())addEstateApproach(g,x0,z0,size,(x,z)=>planeH(H,x,z));
  const paint = b.mesh(material());
  if (paint) { paint.userData.pavement=stats; g.add(paint); }
  // 땅 찻길(cls 0) 가장자리 가까이(0.35 m) 있는 다리 노면 꼭짓점 = 땅과 맞닿은 이음 → 땅 높이 (안 그러면 e 1–1.5 m 에서 0.1–0.3 m 턱 + 옆면이
  //  찻길을 가로지르는 검은 띠로 보였음, 주행 R03 2026-12-12)
  const gseg: number[][] = [];
  for (const t of list) for (const pg of t.polys) if (pg.cls === 0) for (const r of pg.rings) for (let k = 0; k + 3 < r.length + 2; k += 2) {
    const k2 = (k + 2) % r.length; const ax = r[k], az = r[k + 1], bx = r[k2], bz = r[k2 + 1];
    if (Math.max(ax, bx) < x0 - 5 || Math.min(ax, bx) > x0 + size + 5 || Math.max(az, bz) < z0 - 5 || Math.min(az, bz) > z0 + size + 5) continue;
    if (tileEdge(ax, bx, T) || tileEdge(az, bz, T)) continue;   // 타일 경계에서 잘린 변은 땅 찻길 가장자리가 아님
    gseg.push([ax, az, bx, bz]);
  }
  const GH = new Map<string, number[][]>();
  for (const sg of gseg) for (let i = Math.floor(Math.min(sg[0], sg[2]) / 5); i <= Math.floor(Math.max(sg[0], sg[2]) / 5); i++) for (let j = Math.floor(Math.min(sg[1], sg[3]) / 5); j <= Math.floor(Math.max(sg[1], sg[3]) / 5); j++) { const k = i + ',' + j; (GH.get(k) ?? GH.set(k, []).get(k)!).push(sg); }
  const onGround = (x: number, z: number) => {
    for (let i = Math.floor(x / 5) - 1; i <= Math.floor(x / 5) + 1; i++) for (let j = Math.floor(z / 5) - 1; j <= Math.floor(z / 5) + 1; j++) for (const [ax, az, bx, bz] of GH.get(i + ',' + j) ?? []) {
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
      if (Math.hypot(x - ax - vx * t, z - az - vz * t) < 0.35) return true;
    }
    return false;
  };
  const gRings: Float32Array[][] = [];
  for (const t of list) for (const pg of t.polys) if (pg.cls === 0) gRings.push(pg.rings);
  const inGround = (x: number, z: number) => gRings.some((rs) => inRings(rs, x, z));
  const deckY = (h: number, y: number, x: number, z: number) => (Number.isFinite(y) && y - h < LOW_DECK_SMALL_E && lowDeck !== null && lowDeck(x, z) ? h + ROAD : Number.isFinite(y) && y - h > DECK_E ? taperLift(h, y, jd ? jd(x, z) : null) : hdLift(h, y));
  // 다각형 상자 검사: 현재 200 m 칸과 겹치는 다각형만 삼각분할 (CPU 5–10× 절감)
  const polyHitsCell = (rs: Float32Array[]) => {
    const r = rs[0];
    let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
    for (let k = 0; k < r.length; k += 2) { const x = r[k], z = r[k + 1]; if (x < ax) ax = x; if (x > bx) bx = x; if (z < az) az = z; if (z > bz) bz = z; }
    return bx >= x0 - 2 && ax <= x0 + size + 2 && bz >= z0 - 2 && az <= z0 + size + 2;
  };
  // 다리·고가 위 노면 (HD 차로 링크가 땅보다 DECK_E 넘게 뜬 곳): 아스팔트 한 장만, 높이 = HD Z (2.5D 다층 교량 지원)
  const pos: number[] = [];
  for (const t of list) {
    for (const pg of t.polys) {
      if ((pg.cls !== 1 && pg.cls !== 3) || !polyHitsCell(pg.rings)) continue;
      const ramp = pg.cls === 3;
      const pts: THREE.Vector2[][] = pg.rings.map((r) => { const v: THREE.Vector2[] = []; for (let k = 0; k < r.length; k += 2) v.push(new THREE.Vector2(r[k], r[k + 1])); return v; });
      const ys: number[] = pg.ry.flatMap((r) => Array.from(r));
      const flat = pts.flat();
      const faces = THREE.ShapeUtils.triangulateShape(pts[0], pts.slice(1));
      for (const f of faces) {
        const cx = (flat[f[0]].x + flat[f[1]].x + flat[f[2]].x) / 3, cz = (flat[f[0]].y + flat[f[1]].y + flat[f[2]].y) / 3;
        if (!inCell(cx, cz) || (core && core(cx, cz))) continue;
        const P = f.map((v) => { const x = flat[v].x, z = flat[v].y, h = planeH(H, x, z); return [x, ramp && ys[v] < h ? ys[v] : ramp ? hdLift(h, ys[v]) : deckY(h, ys[v], x, z), z]; });
        if (!P.every((qq) => Number.isFinite(qq[1]))) continue;
        // 다층 교량/램프 병합으로 생긴 수직·사선 절벽 삼각형(3D 법선 기울기 > 21.5°, |Ny| < 0.93) 완전 차단
        const e1x = P[1][0] - P[0][0], e1y = P[1][1] - P[0][1], e1z = P[1][2] - P[0][2];
        const e2x = P[2][0] - P[0][0], e2y = P[2][1] - P[0][1], e2z = P[2][2] - P[0][2];
        const nx3 = e1y * e2z - e1z * e2y, ny3 = e1z * e2x - e1x * e2z, nz3 = e1x * e2y - e1y * e2x;
        const nLen = Math.hypot(nx3, ny3, nz3);
        if (nLen < 1e-6 || Math.abs(ny3) / nLen < 0.93) continue;
        const cr = (P[1][0] - P[0][0]) * (P[2][2] - P[0][2]) - (P[1][2] - P[0][2]) * (P[2][0] - P[0][0]);
        for (const qq of cr > 0 ? [P[0], P[2], P[1]] : P) pos.push(qq[0], qq[1], qq[2]);
      }
    }
  }
  // 다리 노면 가장자리 옆면 (skirt) — DoubleSide 재질 사용으로 정점 수 절반 절감
  const side: number[] = [], kerb: number[] = [];
  for (const t of list) {
    for (const pg of t.polys) {
      if (pg.cls !== 1 || !polyHitsCell(pg.rings)) continue;
      pg.rings.forEach((r, ri) => {
        const ry = pg.ry[ri], n = r.length / 2;
        for (let k = 0; k < n; k++) {
          const k2 = (k + 1) % n, ax = r[2 * k], az = r[2 * k + 1], bx = r[2 * k2], bz = r[2 * k2 + 1];
          const mx = (ax + bx) / 2, mz = (az + bz) / 2;
          if (!inCell(mx, mz) || (core && core(mx, mz)) || tileEdge(ax, bx, T) || tileEdge(az, bz, T)) continue;   // 타일 경계 변엔 옆면 없음
          const ga = planeH(H, ax, az), gb = planeH(H, bx, bz), ya = deckY(ga, ry[k], ax, az), yb = deckY(gb, ry[k2], bx, bz);
          const segL = Math.hypot(bx - ax, bz - az);
          if (!Number.isFinite(ya) || !Number.isFinite(yb) || Math.max(ya - ga, yb - gb) < ROAD + 0.06) continue;
          if (Math.abs(yb - ya) > Math.max(1.5, segL * 0.30)) continue;
          if (Math.max(ya - ga, yb - gb) > SKIRT_MAX || inGround(mx, mz) || onGround(mx, mz)) continue;   // 땅 찻길 위·교대 신축이음 가로 변에는 옆면(skirt) 금지 — 찻길을 가로지르는 검은 틈·턱 원천 제거
          const a0 = [ax, ga - 0.1, az], b0 = [bx, gb - 0.1, bz], a1 = [ax, ya, az], b1 = [bx, yb, bz];
          for (const q of [a0, b0, b1, a0, b1, a1]) side.push(q[0], q[1], q[2]);
        }
      });
    }
  }
  // cls 4 = 두 찻길 사이 좁은 분리대 (폭 < 1.2 m, 양쪽이 찻길)
  for (const t of list) {
    for (const pg of t.polys) {
      if (pg.cls !== 4 || !polyHitsCell(pg.rings)) continue;
      const pts: THREE.Vector2[][] = pg.rings.map((r) => { const v: THREE.Vector2[] = []; for (let k = 0; k < r.length; k += 2) v.push(new THREE.Vector2(r[k], r[k + 1])); return v; });
      const flat = pts.flat();
      for (const f of THREE.ShapeUtils.triangulateShape(pts[0], pts.slice(1))) {
        const cx = (flat[f[0]].x + flat[f[1]].x + flat[f[2]].x) / 3, cz = (flat[f[0]].y + flat[f[1]].y + flat[f[2]].y) / 3;
        if (!inCell(cx, cz) || (core && core(cx, cz))) continue;
        const P = f.map((v) => [flat[v].x, planeH(H, flat[v].x, flat[v].y) + SEP_TOP, flat[v].y]);
        const cr = (P[1][0] - P[0][0]) * (P[2][2] - P[0][2]) - (P[1][2] - P[0][2]) * (P[2][0] - P[0][0]);
        for (const qq of cr > 0 ? [P[0], P[2], P[1]] : P) side.push(qq[0], qq[1], qq[2]);
      }
      for (const r of pg.rings) {
        const n = r.length / 2;
        for (let k = 0; k < n; k++) {
          const k2 = (k + 1) % n, ax = r[2 * k], az = r[2 * k + 1], bx = r[2 * k2], bz = r[2 * k2 + 1];
          if (!inCell((ax + bx) / 2, (az + bz) / 2) || (core && core((ax + bx) / 2, (az + bz) / 2)) || tileEdge(ax, bx, T) || tileEdge(az, bz, T)) continue;
          const ga = planeH(H, ax, az), gb = planeH(H, bx, bz);
          const a0 = [ax, ga + ROAD - 0.03, az], b0 = [bx, gb + ROAD - 0.03, bz], a1 = [ax, ga + SEP_TOP, az], b1 = [bx, gb + SEP_TOP, bz];
          for (const q of [a0, b0, b1, a0, b1, a1]) side.push(q[0], q[1], q[2]);
        }
      }
    }
  }
  // 보도 없는 찻길 가장자리 연석 (kerbMesh) — DoubleSide 로 정점 수 절반 절감
  {
    const bbOf = (rs: Float32Array[]) => { const r = rs[0]; let x0_ = Infinity, z0_ = Infinity, x1_ = -Infinity, z1_ = -Infinity; for (let k = 0; k < r.length; k += 2) { x0_ = Math.min(x0_, r[k]); x1_ = Math.max(x1_, r[k]); z0_ = Math.min(z0_, r[k + 1]); z1_ = Math.max(z1_, r[k + 1]); } return [x0_, z0_, x1_, z1_, rs] as const; };
    const others = list.flatMap((t) => t.polys.filter((pg) => pg.cls !== 0 && pg.cls !== 4).map((pg) => bbOf(pg.rings)));
    if(infrastructureOn()){
      // Newly surveyed aprons own their curb detail on the same footing as
      // existing measured sidewalks. Otherwise a second HD kerb seals the drive.
      const access:Float32Array[][]=[];
      estateApproachRings(x0,z0,access,access);
      onbitWalk(x0,z0,access);
      others.push(...access.map(bbOf));
    }
    const grounds = gRings.map(bbOf);
    const hit = (B: (readonly [number, number, number, number, Float32Array[]])[], x: number, z: number) => B.some((q) => x >= q[0] && x <= q[2] && z >= q[1] && z <= q[3] && inRings(q[4], x, z));
    const KW = 0.3;
    const surveyedKerbs=infrastructureOn(),seochoCurb=surveyedKerbs&&inCell(-10941.46,1351.17);
    for (const t of list) {
      for (const pg of t.polys) {
        if (pg.cls !== 0 || !polyHitsCell(pg.rings)) continue;
        for (const r of pg.rings) {
          const n = r.length / 2;
          for (let k = 0; k < n; k++) {
            const k2 = (k + 1) % n;
            let ax = r[2 * k], az = r[2 * k + 1], bx = r[2 * k2], bz = r[2 * k2 + 1];
            if(surveyedKerbs){
              const trim=trimApproachKerb(ax,az,bx,bz);
              if(trim===false)continue;
              if(trim)[ax,az,bx,bz]=trim;
            }
            const L = Math.hypot(bx - ax, bz - az);
            if (L < 0.05) continue;
            const mx = (ax + bx) / 2, mz = (az + bz) / 2;
            if (!inCell(mx, mz) || (core && core(mx, mz)) || tileEdge(ax, bx, T) || tileEdge(az, bz, T)) continue;
            let nx = -(bz - az) / L, nz = (bx - ax) / L;   // 바깥 = 찻길이 아닌 쪽
            if (hit(grounds, mx + nx * 0.3, mz + nz * 0.3)) { nx = -nx; nz = -nz; }
            if (hit(grounds, mx + nx * 0.3, mz + nz * 0.3)) continue;   // 양쪽 다 찻길 (겹친 다각형)
            let joint = false;
            for (const u of [0.25, 0.5, 0.75]) { const px = ax + (bx - ax) * u, pz = az + (bz - az) * u; for (const dd of [0.3, 0.6, 1.0, 1.5]) if (hit(others, px + nx * dd, pz + nz * dd)) { joint = true; break; } if (joint) break; }
            if (joint || (seochoCurb && seochoEntryOpening(mx,mz))) continue;
            const ga = planeH(H, ax, az), gb = planeH(H, bx, bz);
            const a0 = [ax, ga + ROAD - 0.03, az], b0 = [bx, gb + ROAD - 0.03, bz];
            const a1 = [ax, ga + SEP_TOP + 0.01, az], b1 = [bx, gb + SEP_TOP + 0.01, bz];
            const a2 = [ax + nx * KW, ga + SEP_TOP + 0.01, az + nz * KW], b2 = [bx + nx * KW, gb + SEP_TOP + 0.01, bz + nz * KW];
            const a3 = [ax + nx * KW, ga - 0.1, az + nz * KW], b3 = [bx + nx * KW, gb - 0.1, bz + nz * KW];
            for (const q of [a0, b0, b1, a0, b1, a1,
              a1, b1, b2, a1, b2, a2,
              a2, b2, b3, a2, b3, a3]) kerb.push(q[0], q[1], q[2]);
          }
        }
      }
    }
  }
  if (kerb.length) {
    const kg = new THREE.BufferGeometry(); kg.setAttribute('position', new THREE.Float32BufferAttribute(kerb, 3)); kg.computeVertexNormals();
    kerbMat ??= applyCut(MAT_PH ? hdKerbSurface() : new THREE.MeshStandardMaterial({ color: '#9a9994', roughness: 0.9, metalness: 0, side: THREE.DoubleSide }));
    const m3 = new THREE.Mesh(kg, kerbMat); m3.name = 'hd-kerb'; m3.receiveShadow = true; m3.castShadow = true;
    g.add(m3);
  }
  if (pos.length) {
    const topArr = new Float32Array(pos);
    const top = new THREE.BufferGeometry(); top.setAttribute('position', new THREE.BufferAttribute(topArr, 3)); top.computeVertexNormals();
    const m1 = new THREE.Mesh(top, deckMaterial()); m1.name = 'hd-deck'; m1.receiveShadow = true;
    g.add(m1);
    g.userData.deckTris = topArr;
  }
  if (side.length) {
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(side, 3)); sg.computeVertexNormals();
    sideMat ??= applyCut(MAT_PH ? hdSideSurface() : new THREE.MeshStandardMaterial({ color: '#8c8b86', roughness: 0.92, metalness: 0, side: THREE.DoubleSide }));
    const m2 = new THREE.Mesh(sg, sideMat); m2.name = 'hd-skirt+sep'; m2.receiveShadow = true; m2.castShadow = true;
    g.add(m2);
  }
  // 서울 전역 교량·고가 하부 구조물 (교각·기초대·코핑부·박스거더 밑면·방호벽·강재 난간·신축이음 철판)
  if (!structOn()) {
    const bridgeDecks = list.flatMap((t) => t.polys.filter((pg) => pg.cls === 1 && polyHitsCell(pg.rings)));
    if (bridgeDecks.length) {
      const sub = buildBridgeSubstructures({
        x0, z0, size, tileSize: T,
        decks: bridgeDecks,
        groundRings: gRings,
        H: (x, z) => planeH(H, x, z),
        deckY,
        onGround,
        inGround,
        tileEdge,
        inCell,
        core,
      });
      if (sub) g.add(sub);
    }
  }
  // 571타일 fac/*.json (C6 지주·C1 신호등·B1 표지판·C4 과속방지턱) + HD 횡단보도(점자블록·볼라드) + 우수받이/맨홀 3D 자동 배치
  {
    const deckTris = g.userData.deckTris as Float32Array | undefined;
    const deckAt = deckTris ? (x: number, z: number): number | null => {
      let best: number | null = null;
      for (let i = 0; i < deckTris.length; i += 9) {
        const ax = deckTris[i], ay = deckTris[i + 1], az = deckTris[i + 2];
        const bx = deckTris[i + 3], by = deckTris[i + 4], bz = deckTris[i + 5];
        const cx = deckTris[i + 6], cy = deckTris[i + 7], cz = deckTris[i + 8];
        if (x < Math.min(ax, bx, cx) - 0.01 || x > Math.max(ax, bx, cx) + 0.01 || z < Math.min(az, bz, cz) - 0.01 || z > Math.max(az, bz, cz) + 0.01) continue;
        const v0x = cx - ax, v0z = cz - az, v1x = bx - ax, v1z = bz - az, v2x = x - ax, v2z = z - az;
        const den = v0x * v1z - v0z * v1x;
        if (Math.abs(den) < 1e-8) continue;
        const u = (v2x * v1z - v2z * v1x) / den, v = (v0x * v2z - v0z * v2x) / den;
        if (u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4) {
          const y = ay + (cy - ay) * u + (by - ay) * v;
          if (best === null || y > best) best = y;
        }
      }
      return best;
    } : undefined;
    // 동호대교 분기점처럼 HD 선형에 높잇값이 빠진 구간이 있으면 상판에서 강바닥까지
    // 도색 띠가 늘어진다. 확인된 수역 안에서만 낮은 점을 실제 상판 삼각형에 투영한다.
    if (paint && deckAt && river) {
      const points = paint.geometry.getAttribute('position');
      let changed = false;
      for (let k=0; k<points.count; k+=3) {
        let gap = false;
        for (let i=k; i<k+3; i++) {
          const x=points.getX(i), z=points.getZ(i), y=points.getY(i);
          if (y>=-20) continue;
          const water=river(x,z);
          if (water===undefined || y>water+5) continue;
          const deck=deckAt(x,z);
          if (deck===null || deck<=water+5) gap=true;
          else points.setY(i,deck+BRIDGE_PAINT_UP);
          changed=true;
        }
        // 셀 경계 등 상판을 확인할 수 없는 곳엔 허공을 잇는 삼각형을 남기지 않는다.
        if (gap) for (let i=k+1;i<k+3;i++) points.setXYZ(i,points.getX(k),points.getY(k),points.getZ(k));
      }
      if (changed) paint.geometry.computeBoundingSphere();
    }
    const fac = await hdFacilitiesCell({
      x0, z0, size, tileSize: T,
      facSet: facSetNow ?? new Set(ix.fac ?? []),
      tiles: list,
      trafficBase:ix.base,
      H: (x, z) => planeH(H, x, z,plateStep),
      cushionSurface: {step:plateStep, at:(x,z)=>planeH(H,x,z,plateStep)},
      deckY: deckAt,
      core,
    });
    if (fac) g.add(fac);
  }
  return g.children.length ? g : null;
}
let deckMat: THREE.Material | null = null;
let sideMat: THREE.Material | null = null, kerbMat: THREE.Material | null = null;
/** 다리·램프 노면 = 땅 찻길(roads.ts roadMaterial)과 동일한 물리 반사율(0.095)·2.37배 회전 안티타일링 아스팔트 셰이더 */
function deckMaterial() {
  if (!deckMat) {
    deckMat = applyCut(deckAsphalt());
  }
  return deckMat;
}


/**
 * HD 차도 바닥 → streetField 와 같은 꼴의 거리장 (d: 차도 안 음수, 밖 양수, m). 연석 = d 0 선.
 *  HD 자료가 이 칸에 없으면 null (호출 쪽이 OSM 길로 만든 거리장을 씀)
 */
export async function hdStreetField(x0: number, z0: number): Promise<StreetField | null> {
  const ix = await loadIndex();
  if (!ix) return null;
  const T = ix.tile, step = SF_SIZE / (SF_N - 1), LO = -6, HI = 10, REACH = 16, SWB = 3.4;
  // The bounded distance transform can see a pavement up to 10 + 1.5 m
  // beyond a sample. Compute those neighbours on both sides of every seam.
  // Keep only the central 201 x 201 samples in the public street field.
  const pad=Math.ceil(13/step),N=SF_N+pad*2,ox=x0-pad*step,oz=z0-pad*step;
  const list: Tile[] = [];
  for (let i = Math.floor((x0 - REACH) / T); i <= Math.floor((x0 + SF_SIZE + REACH) / T); i++) for (let j = Math.floor((z0 - REACH) / T); j <= Math.floor((z0 + SF_SIZE + REACH) / T); j++) { const t = await tileAt(ix, i, j); if (t) list.push(t); }
  const near=(r:Float32Array)=>nearB(r,x0-REACH,z0-REACH,x0+SF_SIZE+REACH,z0+SF_SIZE+REACH);
  const carr: Float32Array[][] = [], walk: Float32Array[][] = [], outer: Float32Array[] = [], decks: Float32Array[][] = [];
  for (const t of list) {
    for (const pg of t.polys) if ((pg.cls === 0 || pg.cls === 2) && pg.rings.some(near)) (pg.cls === 0 ? carr : walk).push(pg.rings);
    for (const pg of t.polys) if (pg.cls === 1 && pg.rings.some(near)) decks.push(pg.rings);
    for (const e of t.edges) if (near(e)) outer.push(e);
  }
  if (infrastructureOn()) {
    estateApproachRings(x0,z0,carr,walk);
    onbitWalk(x0,z0,walk);
  }
  if (!carr.length && !walk.length) return null;
  const inC = new Uint8Array(N * N), inW = new Uint8Array(N * N), cutWalk = new Uint8Array(N * N);
  const fill = (rings: Float32Array[], mask: Uint8Array, N=Math.sqrt(mask.length), x0=ox, z0=oz) => {   // 짝홀 규칙 줄 채우기 (격자 점 = x0 + i·step)
    let zmin = Infinity, zmax = -Infinity;
    for (const r of rings) for (let k = 1; k < r.length; k += 2) { zmin = Math.min(zmin, r[k]); zmax = Math.max(zmax, r[k]); }
    const j0 = Math.max(0, Math.ceil((zmin - z0) / step)), j1 = Math.min(N - 1, Math.floor((zmax - z0) / step));
    const xs: number[] = [];
    for (let j = j0; j <= j1; j++) {
      const z = z0 + j * step; xs.length = 0;
      for (const r of rings) {
        const n = r.length / 2;
        for (let a = 0, b = n - 1; a < n; b = a++) {
          const za = r[2 * a + 1], zb = r[2 * b + 1];
          if ((za > z) !== (zb > z)) xs.push(r[2 * a] + ((z - za) / (zb - za)) * (r[2 * b] - r[2 * a]));
        }
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - x0) / step)), i1 = Math.min(N - 1, Math.floor((xs[k + 1] - x0) / step));
        for (let i = i0; i <= i1; i++) mask[j * N + i] = 1;
      }
    }
  };
  for (const r of carr) fill(r, inC);
  for (const r of walk) fill(r, inW);
  if(infrastructureOn())reclaimApproachWalk(x0,z0,inC,inW,fill);
  // 보도 안 녹지 (식생 세션 walkgreen, 환경부 토지피복 423·3xx ∩ 도로경계면): 그 자리는 보도판을 빼고 식생 층이 H + 0.26 에 그림 — 녹지 가장자리 = 보도 바깥 가장자리
  const greenR: Float32Array[] = [];
  for (const rs of await walkGreen(x0 - REACH, z0 - REACH, x0 + SF_SIZE + REACH, z0 + SF_SIZE + REACH)) {
    const m = new Uint8Array(N * N);
    fill(rs, m);
    for (let k = 0; k < N * N; k++) if (m[k] && !inC[k]) { inW[k] = 0; cutWalk[k] = 1; }
    for (const r of rs) { const c = new Float32Array([...r, r[0], r[1]]); outer.push(c); greenR.push(c); }
  }
  // 감사 세션 고침: 찻길 더하기·빼기(빼면 보도), 보도 더하기·빼기 — 고침 다각형의 변도 연석·보도 가장자리로 씀
  const fx: Float32Array[] = [], fw: Float32Array[] = [];
  for (const t of list) for (const o of (await fixAt(t.i, t.j))?.ops ?? []) {
    if (o.op !== 'surface' && o.op !== 'sidewalk') continue;
    for (const [poly, add] of [[o.add, true], [o.cut, false]] as [number[][] | undefined, boolean][]) {
      if (!poly || poly.length < 3) continue;
      const ring = new Float32Array(poly.flat()), m = new Uint8Array(N * N);
      fill([ring], m);
      for (let k = 0; k < N * N; k++) if (m[k]) {
        if (o.op === 'surface') { inC[k] = add ? 1 : 0; if (!add) inW[k] = 1; }
        else { if (add && !inC[k]) inW[k] = 1; if (!add) { inW[k] = 0; cutWalk[k] = 1; } }
      }
      (o.op === 'surface' ? fx : fw).push(ring);
    }
  }
  const dist = (segsOf: (cb: (ax: number, az: number, bx: number, bz: number) => void) => void, N=SF_N+pad*2, x0=ox,z0=oz) => {
    const d = new Float32Array(N * N).fill(HI);
    segsOf((ax, az, bx, bz) => {
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - HI - x0) / step)), i1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + HI - x0) / step));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - HI - z0) / step)), j1 = Math.min(N - 1, Math.ceil((Math.max(az, bz) + HI - z0) / step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = x0 + i * step, z = z0 + j * step, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
        const dd = Math.hypot(x - ax - vx * t, z - az - vz * t);
        if (dd < d[j * N + i]) d[j * N + i] = dd;
      }
    });
    return d;
  };
  // 타일(1 km) 경계에서 잘린 다각형 변은 연석이 아님 — 거리장에 넣으면 찻길을 가로지르는 연석·검은 띠가 생겼음 (주행 R03 f082·f130, 2026-12-12)
  const onTileEdge = (u: number, v: number) => tileEdge(u, v, T);
  const ringSegs = (rs: Float32Array[], cb: (ax: number, az: number, bx: number, bz: number) => void) => {
    for (const r of rs) {
      const n = r.length / 2;
      for (let a = 0, b = n - 1; a < n; b = a++) {
        const ax = r[2 * b], az = r[2 * b + 1], bx = r[2 * a], bz = r[2 * a + 1];
        if (onTileEdge(ax, bx) || onTileEdge(az, bz)) continue;
        cb(ax, az, bx, bz);
      }
    }
  };
  const dk = dist((cb) => { for (const rs of carr) ringSegs(rs, cb); ringSegs(fx, cb); });
  // 보도 바깥 가장자리: 타일 edges 에 더해 보도 다각형 변 가운데 찻길에서 0.6 m 넘게 떨어진 변 (edges 에 없는 바깥 변은 거리장이 보도 끝에서
  //  곧장 뛰어 격자 계단 모양 보도 끝이 생겼음 — 분리대 sep1 왼쪽 비탈, 2026-12-12)
  const dkAt = (x: number, z: number) => {
    const u = Math.max(0, Math.min(N - 1.001, (x - ox) / step)), w = Math.max(0, Math.min(N - 1.001, (z - oz) / step));
    const i = Math.floor(u), j = Math.floor(w), fu = u - i, fv = w - j, k = j * N + i;
    return (dk[k] * (1 - fu) + dk[k + 1] * fu) * (1 - fv) + (dk[k + N] * (1 - fu) + dk[k + N + 1] * fu) * fv;
  };
  const dO = dist((cb) => {
    for (const e of outer) for (let k = 2; k < e.length; k += 2) cb(e[k - 2], e[k - 1], e[k], e[k + 1]);
    ringSegs(fw, cb);
    // A polygon side can span more than one chunk, or follow both the kerb
    // and the far edge. Test short, globally aligned intervals on the segment,
    // never a chunk-clamped midpoint several dozen metres from the sample.
    for (const rs of walk) ringSegs(rs,(ax,az,bx,bz)=>{
      if(Math.max(ax,bx)<x0-HI||Math.min(ax,bx)>x0+SF_SIZE+HI||
         Math.max(az,bz)<z0-HI||Math.min(az,bz)>z0+SF_SIZE+HI)return;
      const dx=bx-ax,dz=bz-az,count=Math.max(1,Math.ceil(Math.hypot(dx,dz)/2));
      for(let i=0;i<count;i++){
        const u=(i+.5)/count,x=ax+dx*u,z=az+dz*u;
        if(x<x0-HI-1||x>x0+SF_SIZE+HI+1||z<z0-HI-1||z>z0+SF_SIZE+HI+1)continue;
        if(dkAt(x,z)>.6)cb(ax+dx*i/count,az+dz*i/count,ax+dx*(i+1)/count,az+dz*(i+1)/count);
      }
    });
  });
  // 보도 칸까지 거리 (칸 단위 체임퍼, m): 찻길 칸에서 가장 가까운 가장자리가 보도 없는 가장자리인지 가림
  const dW = new Float32Array(N * N).fill(1e9);
  for (let k = 0; k < N * N; k++) if (inW[k]) dW[k] = 0;
  const R2 = Math.SQRT2 * step;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i; let v = dW[k];
    if (i > 0) v = Math.min(v, dW[k - 1] + step);
    if (j > 0) { v = Math.min(v, dW[k - N] + step); if (i > 0) v = Math.min(v, dW[k - N - 1] + R2); if (i < N - 1) v = Math.min(v, dW[k - N + 1] + R2); }
    dW[k] = v;
  }
  for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) {
    const k = j * N + i; let v = dW[k];
    if (i < N - 1) v = Math.min(v, dW[k + 1] + step);
    if (j < N - 1) { v = Math.min(v, dW[k + N] + step); if (i < N - 1) v = Math.min(v, dW[k + N + 1] + R2); if (i > 0) v = Math.min(v, dW[k + N - 1] + R2); }
    dW[k] = v;
  }
  // 땅 찻길 - 다리 노면 이음: 땅 찻길은 메시 없이 이 거리장의 바닥 판(H + 0.1)이 그림. 매끈하게 한 땅 다각형과 차로 띠마다 다른 자리에서
  //  시작하는 다리 다각형 사이에 노면 없는 틈이 남아, 그 아래 땅이 노면 그림자 속에서 검은 띠로 보였음 (주행 R06 f020·f022·f044, R08 f045).
  //  → 둘 다에서 1.5 m 안(다리 안 포함)인 칸은 찻길로 셈: 바닥 판이 틈을 메우고 다리 밑 1.5 m 까지 들어감 (다리 판이 polygonOffset 으로 위에 그려짐)
  const jointC = new Uint8Array(N * N);
  if (decks.length) {
    const mD = new Uint8Array(N * N);
    for (const r of decks) fill(r, mD);
    const dD = dist((cb) => { for (const rs of decks) ringSegs(rs, cb); });
    for (let k = 0; k < N * N; k++) if (!inC[k] && !inW[k] && dk[k] < 1.5 && (mD[k] || dD[k] < 1.5)) jointC[k] = 1;
  }
  // 보도 부호거리 (보도 안 +, 밖 −, m): 보도 판을 이 0 선에서 자름 (roads.ts sidewalkMaterial, RG 텍스처일 때만 = roads=hd).
  //  찻길 거리장 하나로는 '찻길 바로 옆 아무것도 없음'을 격자 보간이 0..3.4(보도) 를 지나며 표현해 이음매·보도 없는 가장자리에 물결 보도 띠가 생겼음 (R08 f045)
  const dWB = dist((cb) => {
    for (const rs of walk) ringSegs(rs, cb);
    ringSegs(fw, cb); ringSegs(fx, cb);
    for (const e of greenR) for (let k = 2; k < e.length; k += 2) cb(e[k - 2], e[k - 1], e[k], e[k + 1]);
  });
  const w = new Float32Array(N * N);
  // 차도와 보도를 각각 벡터화한 곳의 작은 틈만 연결한다. 중화역 횡단보도
  // (-3114,-10952)에서 두 원본 사이 23 cm가 '보도 없음'으로 판정돼
  // 거리장 R은 +2.94, G는 -0.02였고 검은 연석 뒤로 흙이 드러났다.
  // 녹지·수정 구역·교량 접속부 및 한쪽 자료만 있는 곳은 그대로 둔다.
  for (let k = 0; k < N * N; k++) {
    if (!inC[k] && !inW[k] && !cutWalk[k] && !jointC[k] &&
        dW[k] <= 1.42 && dk[k] + dWB[k] <= .34) inW[k] = 1;
    w[k] = inW[k] && !inC[k] ? dWB[k] : -dWB[k];
  }
  const d = new Float32Array(N * N), px = new Uint8Array(N * N), own = new Uint8Array(N * N);
  for (let k = 0; k < N * N; k++) {
    let v: number;
    if (inC[k] || inW[k] || jointC[k] || dk[k] < 6 || dO[k] < 4) own[k] = 1;
    // 보도 없는 가장자리 쪽 찻길: 거리를 NW_G 배로 (안팎 같은 기울기라 0 선은 그대로, 0..3.4 띠는 3.42/NW_G ≈ 0.24 m → 연석 띠 0.3 m 아래)
    if (jointC[k]) v = -Math.max(0.05, 1.5 - dk[k]);   // 이음 틈: 찻길 (가장자리에서 멀수록 −, 1.5 m 에서 0 → 다리 안쪽에서 바닥 판 끝남)
    else if (inC[k]) v = dW[k] > dk[k] + 1.5 ? -NW_G * dk[k] : -dk[k];
    else if (inW[k]) {
      // 보도: 연석에서 1 m 까지는 실제 거리, 그 뒤 바깥 가장자리까지를 1..3.4 로 눌러 담음 (보도 판·연석 셰이더가 0..3.4 를 보도로 그림)
      //  바깥 가장자리 1 m 도 실제 거리 (SWB − b, 밖은 SWB + dO): 기울기가 안팎 같아 d = SWB 등고선(바깥 경계석 벽)이 실제 변 위에 옴.
      //  예전 식은 바깥 변에서 기울기가 0.5 → 1 로 꺾이고 0.1 뛰어 좁은 보도 바깥 벽이 격자 따라 물결졌음 (sep1 왼쪽 비탈, 덤프 2.4 → 3.6)
      const a = dk[k], b = dO[k], W = a + b;
      v = W < 2 ? (SWB * a) / Math.max(W, 1e-3) : a <= 1 ? a : b <= 1 ? SWB - b : 1 + ((SWB - 2) * (a - 1)) / (W - 2);
    } else {
      // 보도 없는 찻길 가장자리: 거리장이 −(찻길) 에서 3.4 넘게 한 칸(1 m) 안에 뛰면 셰이더가 그 사이 0..3.4 를 보도로 칠해 격자와 맞물려
      //  출렁이는 보도 조각이 생겼음 (주행 R08 f026·f030, R06 f022, 분리대 '물결 보도')
      //  (2026-12-12 거리장 덤프: −0.9 → 4.0 이 한 칸 안). 건너뛰기만 하면 보간이 여전히 0..3.4 를 지나며 0 선이 한 칸까지 흔들림
      //  → 안팎 모두 거리 × NW_G: 0 선은 실제 가장자리, 보도 띠는 ≤ 0.24 m 로 칸 메시 연석(kerbMesh, 0.3 m) 아래에 숨음
      const a = dk[k];
      v = NW_G * a;
      if (dO[k] < a) v = Math.min(v, SWB + dO[k]);
    }
    // The road face, curb contour and walk mask must interpolate through the
    // same zero near a surveyed paired edge. Keep distinct outer boundaries.
    if (!cutWalk[k] && !jointC[k] && dk[k] < 1.42 && Math.abs(dWB[k]-dk[k]) <= .36) {
      if (inC[k] && dW[k] < dk[k]+1.5) w[k] = -dk[k];
      else if (inW[k] && (dO[k] > .45 || dk[k] < .36)) w[k] = v = dk[k];
    }
    v = Math.max(LO, Math.min(HI, v)); d[k] = v; px[k] = Math.round(((v - LO) / (HI - LO)) * 255);
  }
  // Sliding everything into the core after the transform keeps the same
  // geometry and index contract for the survey and building masks.
  function core<T extends Float32Array|Uint8Array>(source:T,target:T):T{
    for(let j=0;j<SF_N;j++){
      const k=(j+pad)*N+pad;
      target.set(source.subarray(k,k+SF_N),j*SF_N);
    }
    return target;
  }
  const f=()=>new Float32Array(SF_N*SF_N),u=()=>new Uint8Array(SF_N*SF_N);
  const lane=core(d,f()),sidewalk=core(w,f()),pixels=core(px,u()),owner=core(own,u());
  if(infrastructureOn()) blendApproachEdge(x0,z0,lane,sidewalk,pixels);
  if(rapidEnabledForPaving(x0,z0))await trimEstateWalk(x0,z0,ix.tiles,sidewalk,owner,core(inC,u()),core(jointC,u()),
    (rings,m)=>fill(rings,m,SF_N,x0,z0),segs=>dist(segs,SF_N,x0,z0));
  const tex = new THREE.DataTexture(pixels, SF_N, SF_N, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  // 덮임 격자 (칸 + 둘레 COV m, 1 m): HD 찻길·다리 노면·램프 안 = 1 (보도 빼고) — OSM 띠는 칸 밖까지 수백 m 한 토막이라 칸 거리장만으로는 못 거름 (2026-12-12 양재 far-sw)
  const cN = SF_SIZE + 2 * COV + 1, cov = new Uint8Array(cN * cN), cx0 = x0 - COV, cz0 = z0 - COV;
  const all: Float32Array[][] = [];
  for (const t of list) for (const pg of t.polys) if (pg.cls !== 2 && pg.rings.some((r) => nearB(r, cx0, cz0, cx0 + cN, cz0 + cN))) all.push(pg.rings);
  if (infrastructureOn()) estateApproachRings(x0,z0,all,[]);
  for (const rs of all) fillGrid(rs, cov, cx0, cz0, cN, 1);
  for (const r of fx) fillGrid([r], cov, cx0, cz0, cN, 1);
  // 이 칸(200 m)에 HD 노면선이 있는가 — OSM 규칙 차선은 HD 선이 실제로 깔린 칸의 HD 찻길에서만 지움 (메인 2026-12-12). 선 6 m 안만 지우면
  //  HD 칸 안 좁은 길(1:5,000, 중앙선 없음)에 OSM 이 지어낸 중앙선이 남았음 (주행 R12)
  // The previous stride of four vertices missed short runs and through segments.
  // Check every segment against the chunk, including its end and an adjacent stripe.
  const hasLines = list.some(t =>
    t.stripes.some(s => s.x>=x0 && s.x<x0+SF_SIZE && s.z>=z0 && s.z<z0+SF_SIZE) ||
    t.runs.some(r => {
      for (let k=1; k<r.x.length; k++) {
        if (Math.max(r.x[k-1],r.x[k]) >= x0 && Math.min(r.x[k-1],r.x[k]) < x0+SF_SIZE &&
            Math.max(r.z[k-1],r.z[k]) >= z0 && Math.min(r.z[k-1],r.z[k]) < z0+SF_SIZE) return true;
      }
      return false;
    }));
  const out: HdField = { x0, z0, d:lane, tex, cov, covX0: cx0, covZ0: cz0, covN: cN, hasLines, own:owner, w:sidewalk };
  return out;
}
/** HD 거리장 + 덮임·선 격자 (StreetField 를 넓힘 — seoulWorld 는 StreetField 로만 다룸) */
interface HdField extends StreetField { cov: Uint8Array; covX0: number; covZ0: number; covN: number; hasLines: boolean; own: Uint8Array; w: Float32Array }
const COV = 12;
/** 보도 없는 찻길 가장자리의 거리장 기울기 배수 (격자 1 m 에서 보도 띠가 연석 띠 KW 0.3 m 안에 숨도록) */
const NW_G = 14;
// Include long edges whose endpoints lie on opposite sides of a cell.
const nearB = (r: Float32Array, ax: number, az: number, bx: number, bz: number) => {
  let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
  for(let k=0;k<r.length;k+=2){
    const x=r[k],z=r[k+1];
    if(x>=ax&&x<=bx&&z>=az&&z<=bz)return true;
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);
  }
  return minX<=bx&&maxX>=ax&&minZ<=bz&&maxZ>=az;
};
/** 짝홀 규칙 줄 채우기 (격자 점 = gx0 + i·step, n × n) */
function fillGrid(rings: Float32Array[], mask: Uint8Array, gx0: number, gz0: number, n: number, step: number) {
  let zmin = Infinity, zmax = -Infinity;
  for (const r of rings) for (let k = 1; k < r.length; k += 2) { zmin = Math.min(zmin, r[k]); zmax = Math.max(zmax, r[k]); }
  const j0 = Math.max(0, Math.ceil((zmin - gz0) / step)), j1 = Math.min(n - 1, Math.floor((zmax - gz0) / step));
  const xs: number[] = [];
  for (let j = j0; j <= j1; j++) {
    const z = gz0 + j * step; xs.length = 0;
    for (const r of rings) {
      const m = r.length / 2;
      for (let a = 0, b = m - 1; a < m; b = a++) {
        const za = r[2 * a + 1], zb = r[2 * b + 1];
        if ((za > z) !== (zb > z)) xs.push(r[2 * a] + ((z - za) / (zb - za)) * (r[2 * b] - r[2 * a]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - gx0) / step)), i1 = Math.min(n - 1, Math.floor((xs[k + 1] - gx0) / step));
      for (let i = i0; i <= i1; i++) mask[j * n + i] = 1;
    }
  }
}

/**
 * 스스로 칸을 받고 버리는 층 — seoulWorld 연결 전 시험(maplab: __lab) 과 연결 뒤 모두 씀
 *  update(x, z) 를 매 프레임(또는 자주) 부르면 반경 안 200 m 칸을 한 프레임에 하나씩 짓고, 멀어진 칸은 버림
 */
export class HdRoadsLayer {
  readonly group = new THREE.Group();
  riverLevel?: RiverLevel;
  plateStep?: (x0:number,z0:number) => Promise<number>;
  private cells = new Map<string, { mesh: THREE.Group | null; busy: boolean }>();
  private busy = false;
  private lodPos = new THREE.Vector3();
  constructor(private H: (x: number, z: number) => number, private ensure?: (x0: number, z0: number, x1: number, z1: number) => Promise<void>, private size = 200, private radius = 450) {
    this.group.name = 'hdRoads';
  }
  update(fx: number, fz: number) {
    this.lodPos.set(fx, 0, fz);
    hdFacilitiesLod(this.lodPos);
    updateTrafficSignals();
    const S = this.size, R = this.radius;
    for (const [k, c] of this.cells) {
      const [i, j] = k.split(',').map(Number);
      if (Math.hypot((i + 0.5) * S - fx, (j + 0.5) * S - fz) > R + S * 1.5) {
        if (c.mesh) { this.group.remove(c.mesh); disposeGroup(c.mesh); }
        this.cells.delete(k);
      }
    }
    if (this.busy) return;
    let best: [number, number, number] | null = null;
    for (let i = Math.floor((fx - R) / S); i <= Math.floor((fx + R) / S); i++) for (let j = Math.floor((fz - R) / S); j <= Math.floor((fz + R) / S); j++) {
      const dd = Math.hypot((i + 0.5) * S - fx, (j + 0.5) * S - fz);
      if (dd > R + S * 0.71 || this.cells.has(`${i},${j}`)) continue;
      if (!best || dd < best[2]) best = [i, j, dd];
    }
    if (!best) return;
    const [i, j] = best, k = `${i},${j}`, x0 = i * S, z0 = j * S;
    const cell = { mesh: null as THREE.Group | null, busy: true };
    this.cells.set(k, cell); this.busy = true;
    (this.ensure ? this.ensure(x0 - 5, z0 - 5, x0 + S + 5, z0 + S + 5) : Promise.resolve())
      .then(async () => hdRoadsCell(x0, z0, S, this.H, this.riverLevel, await this.plateStep?.(x0,z0)))
      .then((m) => { cell.busy = false; if (this.cells.get(k) !== cell) { if (m) disposeGroup(m); return; } cell.mesh = m; if (m) this.group.add(m); })
      // 못 받은 칸은 10초 뒤 다시 (멀리 갔다 올 때까지 빈 구멍으로 남지 않게)
      .catch(() => { cell.busy = false; window.setTimeout(() => { if (this.cells.get(k) === cell && !cell.mesh) this.cells.delete(k); }, 10000); })
      .finally(() => { this.busy = false; });
  }
  /** (x, z) 위 교량·고가·램프 상판 높이 (없으면 null) — 보행·주행 물리용 (2.5D 다층 교량 시 refY에 가장 가까운 층 선택) */
  deckHeightAt(x: number, z: number, refY?: number): number | null {
    const S = this.size, k = `${Math.floor(x / S)},${Math.floor(z / S)}`;
    const cell = this.cells.get(k);
    const arr = cell?.mesh?.userData.deckTris as Float32Array | null | undefined;
    if (!arr) return null;
    let best: number | null = null, bestD = Infinity;
    for (let i = 0; i < arr.length; i += 9) {
      const ax = arr[i], ay = arr[i + 1], az = arr[i + 2];
      const bx = arr[i + 3], by = arr[i + 4], bz = arr[i + 5];
      const cx = arr[i + 6], cy = arr[i + 7], cz = arr[i + 8];
      if (x < Math.min(ax, bx, cx) - 0.01 || x > Math.max(ax, bx, cx) + 0.01 || z < Math.min(az, bz, cz) - 0.01 || z > Math.max(az, bz, cz) + 0.01) continue;
      const v0x = cx - ax, v0z = cz - az, v1x = bx - ax, v1z = bz - az, v2x = x - ax, v2z = z - az;
      const den = v0x * v1z - v0z * v1x;
      if (Math.abs(den) < 1e-8) continue;
      const u = (v2x * v1z - v2z * v1x) / den, v = (v0x * v2z - v0z * v2x) / den;
      if (u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4) {
        const y = ay + (cy - ay) * u + (by - ay) * v;
        if (refY !== undefined) {
          const dd = Math.abs(y - refY);
          if (dd < bestD) { bestD = dd; best = y; }
        } else if (best === null || y > best) {
          best = y;
        }
      }
    }
    return best;
  }
  /** 지은 칸 수, 꼭짓점 수 (폰 예산 확인용) */
  stats() {
    let cells = 0, verts = 0;
    for (const c of this.cells.values()) if (c.mesh) { cells++; c.mesh.traverse((o) => { if ((o as THREE.Mesh).isMesh) verts += (o as THREE.Mesh).geometry.getAttribute('position').count; }); }
    return { cells, verts };
  }
  dispose() { for (const c of this.cells.values()) if (c.mesh) disposeGroup(c.mesh); this.cells.clear(); this.group.clear(); }
}

function disposeGroup(g: THREE.Group) {
  g.traverse((o) => {
    if(o instanceof THREE.InstancedMesh)o.dispose();
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry && !m.geometry.userData?.shared) m.geometry.dispose();
  });
}

/** 시험용: maplab 의 world(__lab.world) 에 붙임 — world.terrain.at / ensure 를 씀. 반환한 층의 update 를 부를 타이머를 돎 */
export function attachHdRoads(world: { group: THREE.Group; terrain: { at(x: number, z: number): number; ensure(x0: number, z0: number, x1: number, z1: number): Promise<void> } }, focus: () => { x: number; z: number }) {
  const layer = new HdRoadsLayer((x, z) => world.terrain.at(x, z), (a, b, c, d) => world.terrain.ensure(a, b, c, d));
  world.group.add(layer.group);
  const id = setInterval(() => { const f = focus(); layer.update(f.x, f.z); }, 50);
  return { layer, stop: () => { clearInterval(id); world.group.remove(layer.group); layer.dispose(); } };
}

// ───────────────────────── seoulWorld 연결용 (메인이 넣음: roads=hd 일 때만 부름)
/** HD 차도 거리장에서 (x,z) 가 HD 찻길 안(+margin m)인가. 다리·램프 노면과 칸 둘레 12 m 까지는 덮임 격자(찻길·다리·램프)로, 그 밖이면 false */
export function hdCovers(f: StreetField | null | undefined, x: number, z: number, margin = 0) {
  if (!f || noHdAt(x, z)) return false;   // 복제 원 안은 HD 가 덮지 않음 (OSM 차선·시설 칠 그대로)
  const step = SF_SIZE / (SF_N - 1), i = Math.round((x - f.x0) / step), j = Math.round((z - f.z0) / step);
  const h = f as Partial<HdField>;
  if (i >= 0 && j >= 0 && i < SF_N && j < SF_N && f.d[j * SF_N + i] < margin) return true;
  if (!h.cov) return false;
  const ci = Math.round(x - h.covX0!), cj = Math.round(z - h.covZ0!), n = h.covN!;
  return ci >= 0 && cj >= 0 && ci < n && cj < n && h.cov[cj * n + ci] === 1;
}
/** 칸 거리장으로 HD 찻길·보도에서 거리장 값 < d 인가 (칸 밖이면 false) */
function hdNear(f: StreetField, x: number, z: number, d: number) {
  const step = SF_SIZE / (SF_N - 1), i = Math.round((x - f.x0) / step), j = Math.round((z - f.z0) / step);
  return i >= 0 && j >= 0 && i < SF_N && j < SF_N && f.d[j * SF_N + i] < d;
}
/** 칸 + 둘레 12 m 밖인가 (그 밖의 OSM 띠 토막은 옆 칸이 자기 것으로 그리고 거름) */
function hdBeyond(f: StreetField, x: number, z: number) {
  const h = f as Partial<HdField>;
  if (!h.cov) return false;
  return x < h.covX0! || z < h.covZ0! || x > h.covX0! + h.covN! - 1 || z > h.covZ0! + h.covN! - 1;
}
/**
 * OSM 길 조각에서 HD 가 이미 덮은 구간(HD 찻길 + 3 m, 다리·램프 노면)을 뺌 → 남은 OSM 길(HD 없는 좁은 길·이면도로)만 씀
 *  (그래야 OSM 의 그럴듯한 폭이 HD 연석선을 넘어 찻길을 넓히지 않음). OSM 토막은 수백 m 라 4 m 마다 나눠 봄, 칸 + 12 m 밖 토막은 버림 (옆 칸 몫)
 */
export function hdFilterRoads<T extends { pts: number[]; w: number; id: number }>(roads: T[], f: StreetField | null): T[] {
  if (!f) return roads;
  const out: T[] = [];
  for (const r of roads) {
    const p = r.pts;
    // 이 칸 안 길이 대부분(≥ 50 %)이 HD 길 둘레(거리장 < 12)를 따라가는 OSM 길 = HD 가 이미 그린 길 → 통째로 뺌. 가까운 토막만 빼면 OSM 중심선이
    //  HD 길에서 몇 m 어긋나 들락날락하는 곳에 토막마다 OSM 보도 띠가 남아 길가 보도가 물결쳤음 (주행 R08 f026·f030)
    //  복제 원(noHdAt) 안 토막은 언제나 남김 — 원 안 거리장은 꺼진 때와 같은 OSM 장 (길 감사 A1)
    let nIn = 0, nNear = 0, nKeep = 0;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
      for (let s_ = 0; s_ < n; s_++) { const x = ax + ((bx - ax) * (s_ + 0.5)) / n, z = az + ((bz - az) * (s_ + 0.5)) / n; if (noHdAt(x, z)) { nKeep++; continue; } if (hdBeyond(f, x, z)) continue; nIn++; if (hdNear(f, x, z, 12) || hdCovers(f, x, z, 3)) nNear++; }
    }
    const dropAll = nIn > 0 && nNear >= 0.5 * nIn;
    if (dropAll && !nKeep) continue;
    let cur: number[] = [];
    const flush = () => { if (cur.length >= 4) out.push({ ...r, pts: cur }); cur = []; };
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
      for (let s = 0; s < n; s++) {
        const x1 = ax + ((bx - ax) * s) / n, z1 = az + ((bz - az) * s) / n, x2 = ax + ((bx - ax) * (s + 1)) / n, z2 = az + ((bz - az) * (s + 1)) / n;
        const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
        const drop = !noHdAt(mx, mz) && (dropAll || hdBeyond(f, mx, mz) || (hdCovers(f, mx, mz, 3) && hdCovers(f, x1, z1, 3) && hdCovers(f, x2, z2, 3)));
        if (drop) { flush(); continue; }
        if (!cur.length) cur.push(x1, z1);
        cur.push(x2, z2);
      }
    }
    flush();
  }
  return out;
}
/** 칸 거리장 합치기: 복제 핵심부가 가진 면(roadFill·raised) 안은 osm(복제 면 포함) 그대로, 밖은 min(HD, 남은 OSM) — 핵심부 원 안이라도 복제 면 밖은 HD 보도·찻길이 이어짐 */
export function mergeHdField(hd: StreetField | null, osm: StreetField): StreetField {
  if (!hd) return osm;
  const N = SF_N, step = SF_SIZE / (N - 1), LO = -6, HI = 10;
  const core = coreSurfTest(osm.x0, osm.z0, osm.x0 + SF_SIZE, osm.z0 + SF_SIZE);
  const hw = (hd as Partial<HdField>).w;
  const d = new Float32Array(N * N), px = new Uint8Array(hw ? 2 * N * N : N * N);
  const wOut = hw ? new Float32Array(N * N) : undefined;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i;
    const own = (hd as Partial<HdField>).own;
    const mine = own ? own[k] === 1 : hd.d[k] < 8;
    const gx = osm.x0 + i * step, gz = osm.z0 + j * step;
    const isCore = noHdAt(gx, gz) || (!!core && core(gx, gz));   // 복제 원 안 = 꺼진 때와 같은 OSM·복제 장 (길 감사 A1)
    const v = isCore ? osm.d[k] : mine ? hd.d[k] : Math.min(hd.d[k], osm.d[k]);
    d[k] = Math.max(LO, Math.min(HI, v));
    const r8 = Math.round(((d[k] - LO) / (HI - LO)) * 255);
    if (!hw) { px[k] = r8; continue; }
    // RG: R = 찻길 거리 (그대로), G = 보도 부호거리 (W_LO..W_HI). HD 몫이 아닌 곳(OSM·핵심부)은 G = 255 (제한 없음 → 지금과 같음)
    const wv = !isCore && mine ? Math.max(W_LO, Math.min(W_HI, hw[k])) : W_HI;
    wOut![k] = wv;
    px[2 * k] = r8; px[2 * k + 1] = Math.round(((wv - W_LO) / (W_HI - W_LO)) * 255);
  }
  osm.tex.dispose();
  const tex = hw ? new THREE.DataTexture(px, N, N, THREE.RGFormat, THREE.UnsignedByteType) : new THREE.DataTexture(px, N, N, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  return { x0: osm.x0, z0: osm.z0, d, tex, w: wOut };
}
/** 도로 셰이더의 규칙(OSM) 차선 지우기: 교차로 지도 텍스처(roadMarks.junctionMask, 0.5 m, 255 = 차선 없음)에 HD 찻길(+2 m)을 255 로 */
export function hdEraseLanes(tex: THREE.DataTexture, x0: number, z0: number, f: StreetField | null, N = 400, RES = 0.5) {
  if (!f) return;
  const data = tex.image.data as Uint8Array;
  // HD 선이 실제로 깔린 칸의 HD 찻길(+2 m)·다리·램프만 — HD 선이 없는 칸(시험판 밖 등)은 OSM 차선 그대로 (메인 2026-12-12)
  if ((f as Partial<HdField>).hasLines === false) return;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (hdCovers(f, x0 + (i + 0.5) * RES, z0 + (j + 0.5) * RES, 2)) data[j * N + i] = 255;
  tex.needsUpdate = true;
}
