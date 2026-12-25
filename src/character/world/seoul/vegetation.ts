/**
 * 서울 식생 층 (식생 세션, 스위치 veg=data — 기본 끔): public/seoul-veg/
 *  · cover/<tx>_<tz>.json.gz — 땅 덮개 다각형 (숲 바닥·잔디·풀밭·덤불·논밭·과수원·화단·습지·골프), 1 km 타일
 *      원천: OSM 식생 면 (ODbL) + 국토지리정보원 1:5,000 경지계 (+ WorldCover 10 m) — scripts/seoul/vegetation/cover-bake.py
 *  · trees/<tx>_<tz>.bin — 나무 한 그루 8 B (x, z int16 dm 타일 원점 기준, h u8 0.25 m, cw u8 0.25 m, sp u8, flags u8)
 *      flags 1 = fill (자료 밀도로 채운 inferred), 2 = 수종 inferred. 원천: Meta/WRI 1 m 수관 높이 꼭짓점 — scripts/seoul/vegetation/trees-bake.py
 *  · canopy/<tx>_<tz>.bin — 먼 산 높이 덮개 (수관 높이 격자)
 *  높이는 공용 지형 H(x, z) 위. 양재 복제 핵심 안은 자료를 굽지 않음 (복제가 이김).
 */
import * as THREE from 'three';
import { pbrMaterial, type PbrName } from '../../render/realism';
import { treeField, type FieldTree } from './treeModels';
import { hdRoadsOn } from './hdRoads';
import { vegCoverPh } from './surfaceMaterials';   // ?mat=ph 덮개 세트 (materials 세션, 오케스트레이터 2026-12-14)

export function vegOn(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('veg');
    if (q != null) return q === 'data';
    return localStorage.getItem('rt.seoul.veg') === 'data';
  } catch { return false; }
}

type Hf = (x: number, z: number) => number;
interface CoverIndex { v: number; tile: number; cls: string[]; tiles: string[] }
interface TreeIndex { v: number; tile: number; sp: string[]; tiles: string[] }
interface VegIndex { v: number; tile: number; cover?: CoverIndex; trees?: TreeIndex; walkgreen?: string[]; attribution?: string }
/** 보도판 윗면 높이 (hd-roads: H + 0.26) */
const WALK_Y = 0.26;
interface CoverTile { v: number; cls: string[]; p: (number | number[])[][] }

/** 지금 판 (scripts/seoul/vegetation/publish.py 가 public/seoul-veg/<판>/ 으로 냄 — vite dev 가 기존 폴더의 새 파일을 못 봐서 판마다 새 폴더) */
export const VEG_VER = 't4';
const BASE = `/seoul-veg/${VEG_VER}/`;
async function gunzipJson<T>(r: Response): Promise<T> {
  const buf = await r.arrayBuffer(), b = new Uint8Array(buf, 0, 2);
  if (b[0] === 0x1f && b[1] === 0x8b) return JSON.parse(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text()) as T;
  return JSON.parse(new TextDecoder().decode(buf)) as T;
}
async function gunzipBin(r: Response): Promise<ArrayBuffer> {
  const buf = await r.arrayBuffer(), b = new Uint8Array(buf, 0, 2);
  if (b[0] === 0x1f && b[1] === 0x8b) return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return buf;
}

// 분류 → 재질 (CC0 Poly Haven 사진 재질, 색 꾸밈 없음)
const COVER_MAT: Record<string, PbrName> = {
  forest_floor: 'soil', scrub: 'soil', flowerbed: 'soil', farm_field: 'soil', farm_paddy: 'soil',
  lawn: 'grass', lawn_wc: 'grass', golf: 'grass', meadow: 'grass', orchard: 'grass', wetland: 'grass',
};

/** 다각형(구멍 포함)을 땅 H 에 얹은 그물: 삼각형 변이 maxEdge 보다 길면 가운데를 나눔 (변 기준이라 이웃끼리 틈 없음) */
function drape(rings: number[][], H: Hf, lift: number, maxEdge = 5): { pos: number[]; idx: number[] } | null {
  const toV = (f: number[]) => { const v: THREE.Vector2[] = []; for (let i = 0; i + 1 < f.length; i += 2) v.push(new THREE.Vector2(f[i] / 10, f[i + 1] / 10)); return v; };
  const outer = toV(rings[0]); if (outer.length < 3) return null;
  const holes = rings.slice(1).map(toV).filter((h) => h.length >= 3);
  let tris: number[][];
  try { tris = THREE.ShapeUtils.triangulateShape(outer, holes); } catch { return null; }
  const all = outer.concat(...holes), vx: number[] = [], vz: number[] = [];
  for (const v of all) { vx.push(v.x); vz.push(v.y); }
  const mid = new Map<string, number>();
  const midOf = (a: number, b: number) => { const k = a < b ? `${a},${b}` : `${b},${a}`; let m = mid.get(k); if (m === undefined) { m = vx.length; vx.push((vx[a] + vx[b]) / 2); vz.push((vz[a] + vz[b]) / 2); mid.set(k, m); } return m; };
  const L = (a: number, b: number) => Math.hypot(vx[a] - vx[b], vz[a] - vz[b]);
  const out: number[] = [];
  const split = (a: number, b: number, c: number, depth: number) => {
    const ab = L(a, b), bc = L(b, c), ca = L(c, a), m = Math.max(ab, bc, ca);
    if (m <= maxEdge || depth > 12) { out.push(a, b, c); return; }
    if (m === ab) { const d = midOf(a, b); split(a, d, c, depth + 1); split(d, b, c, depth + 1); }
    else if (m === bc) { const d = midOf(b, c); split(a, b, d, depth + 1); split(a, d, c, depth + 1); }
    else { const d = midOf(c, a); split(a, b, d, depth + 1); split(d, b, c, depth + 1); }
  };
  for (const t of tris) split(t[0], t[1], t[2], 0);
  const pos: number[] = [];
  for (let i = 0; i < vx.length; i++) pos.push(vx[i], H(vx[i], vz[i]) + lift, vz[i]);
  return { pos, idx: out };
}

/** 나무 수종군 번호 (trees-bake.py SP 와 같은 순서) */
const SP = ['broad', 'conifer', 'larch', 'park'];
const ATTRIBUTION = '식생: 환경부 세분류 토지피복지도 2025; 산림청 1:5,000 임상도; © OpenStreetMap contributors (ODbL); 국토지리정보원 1:5,000 연속수치지도; High Resolution Canopy Height Maps — WRI & Meta, CC BY 4.0 (Maxar imagery); ESA WorldCover 2021 © ESA, CC BY 4.0; Copernicus DEM GLO-30';
/** 자료 응답인가 (없는 타일에 vite dev 는 SPA html 200 을 줌) */
const isData = (r: Response) => r.ok && !/text\/html/.test(r.headers.get('content-type') ?? '');
const SP_ASSET: Record<string, string> = { broad: 'zelkova', conifer: 'pine', larch: 'metasequoia', park: 'chestnut' };
/** 활엽은 자리마다 두 꼴(느티·칠엽 꼴: 참나무류 대용 활엽 모형) — 한 숲이 한 모형으로 되풀이되지 않게 */
const broadAsset = (x: number, z: number) => (((Math.sin(x * 3.17 + z * 1.91) * 43758.5453) % 1 + 1) % 1 < 0.5 ? 'zelkova' : 'chestnut');

interface TileState { key: string; tx: number; tz: number; group: THREE.Group | null; loading: boolean }

export class SeoulVegetation {
  readonly group = new THREE.Group();
  private idx: VegIndex | null = null;
  private ready: Promise<VegIndex | null>;
  private tiles = new Map<string, TileState>();
  private mats = new Map<string, THREE.MeshStandardMaterial>();
  private queue: TileState[] = [];
  /** 덮개·나무를 그리는 반경 (m): 이 밖은 먼 산 덮개가 맡음 */
  radius = 1000;
  constructor(private H: Hf, private ensureGround: (x0: number, z0: number, x1: number, z1: number) => Promise<void>) {
    this.group.name = 'seoul-veg';
    // index 가 없거나(vite dev 가 새 .json 을 못 볼 때 SPA html 을 줌) 읽히지 않으면 기본값 — 타일은 받아 보고 없으면 건너뜀
    const fallback: VegIndex = { v: 1, tile: 1000, attribution: ATTRIBUTION };
    this.ready = fetch(`${BASE}meta/index.json`).then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? r.json() : fallback))
      .catch(() => fallback).then((ix: VegIndex) => (this.idx = ix));
  }
  get attribution() { return this.idx?.attribution ?? ''; }
  private mat(cls: string) {
    let m = this.mats.get(cls);
    if (!m) {
      m = vegCoverPh(cls) ?? pbrMaterial(COVER_MAT[cls] ?? 'grass', cls === 'lawn' || cls === 'lawn_wc' || cls === 'golf' ? 2.5 : 3.5);
      m.polygonOffset = true; m.polygonOffsetFactor = -1.5; m.polygonOffsetUnits = -1.5;   // 옛 면(area −1) 위, 보도(−2) 아래
      this.mats.set(cls, m);
    }
    return m;
  }
  update(focus: THREE.Vector3) {
    const ix = this.idx; if (!ix) return;
    const T = ix.tile, R = this.radius, ci = Math.floor(focus.x / T), cj = Math.floor(focus.z / T), n = Math.ceil(R / T);
    for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) {
      const k = `${i}_${j}`; if (this.tiles.has(k)) continue;
      if (ix.cover && ix.trees && !ix.cover.tiles.includes(k) && !ix.trees.tiles.includes(k)) continue;   // index 가 있으면 없는 타일은 묻지 않음
      const st: TileState = { key: k, tx: i, tz: j, group: null, loading: true };
      this.tiles.set(k, st); void this.load(st);
    }
    for (const [k, st] of this.tiles) {
      if (Math.max(Math.abs(st.tx - ci), Math.abs(st.tz - cj)) > n + 1) { if (st.group) { this.group.remove(st.group); dispose(st.group); } this.tiles.delete(k); }
    }
    const next = this.queue.shift();
    if (next && this.tiles.get(next.key) === next) void this.build(next);
  }
  private async load(st: TileState) {
    const T = this.idx!.tile;
    await this.ensureGround(st.tx * T - 5, st.tz * T - 5, (st.tx + 1) * T + 5, (st.tz + 1) * T + 5);
    st.loading = false; this.queue.push(st);
  }
  private building = false;
  private async build(st: TileState) {
    if (this.building) { this.queue.unshift(st); return; }   // 한 번에 한 타일 (땅 타일 캐시가 작아 — 받은 땅이 그리기 전에 밀려나지 않게)
    this.building = true;
    try { await this.buildOne(st); } finally { this.building = false; }
  }
  private async buildOne(st: TileState) {
    const ix = this.idx!, T = ix.tile, g = new THREE.Group(); g.name = `veg-${st.key}`;
    const get = async (path: string, ok: boolean) => { if (!ok) return null; try { const r = await fetch(`${BASE}${path}`); return isData(r) ? r : null; } catch { return null; } };
    // 1) 자료를 다 받은 뒤  2) 땅을 받고  3) 곧바로(동기) 땅에 얹음 — 사이에 땅 타일이 캐시에서 밀려 H = 0 이 되는 것을 막음 (2026-12-12 공중에 뜬 덮개)
    const [rc, rw, rt] = await Promise.all([
      get(`cover/${st.key}.json.gz`, !ix.cover || ix.cover.tiles.includes(st.key)),
      get(`walkgreen/${st.key}.json.gz`, !ix.walkgreen || ix.walkgreen.includes(st.key)),
      get(`trees/${st.key}.bin`, !ix.trees || ix.trees.tiles.includes(st.key)),
    ]);
    const cover = rc ? await gunzipJson<CoverTile>(rc).catch(() => null) : null;
    const walk = rw ? await gunzipJson<CoverTile>(rw).catch(() => null) : null;
    const tbuf = rt ? await gunzipBin(rt).catch(() => null) : null;
    await this.ensureGround(st.tx * T - 5, st.tz * T - 5, (st.tx + 1) * T + 5, (st.tz + 1) * T + 5);
    if (cover) {
      const by = new Map<string, { pos: number[]; idx: number[] }>();
      for (const p of cover.p) {
        const cls = cover.cls[p[0] as number], rings = p.slice(1) as number[][];
        const d = drape(rings, this.H, 0.03); if (!d) continue;
        let acc = by.get(cls); if (!acc) by.set(cls, (acc = { pos: [], idx: [] }));
        const o = acc.pos.length / 3; acc.pos.push(...d.pos); for (const v of d.idx) acc.idx.push(v + o);
      }
      for (const [cls, a] of by) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3)); geo.setIndex(a.idx); geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, this.mat(cls)); m.receiveShadow = true; m.name = `cover:${cls}`; g.add(m);
      }
    }
    // 보도 안 녹지 (토지피복 423 등 ∩ 도로경계면): hd-roads 보도판(H + 0.26)이 그 자리를 비움 → 같은 높이에 덮개
    if (walk) {
      const acc = { pos: [] as number[], idx: [] as number[] }, y = hdRoadsOn() ? WALK_Y : 0.03;   // 옛 길(hd 끔)은 보도판이 없음
      for (const p of walk.p) { const d = drape(p.slice(1) as number[][], this.H, y); if (!d) continue; const o = acc.pos.length / 3; acc.pos.push(...d.pos); for (const v of d.idx) acc.idx.push(v + o); }
      if (acc.idx.length) {
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3)); geo.setIndex(acc.idx); geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, this.mat('lawn')); m.receiveShadow = true; m.name = 'walkgreen'; g.add(m);
      }
    }
    if (tbuf) {
      const dv = new DataView(tbuf), n = tbuf.byteLength / 8, ox = st.tx * T, oz = st.tz * T;
      const by: Record<string, FieldTree[]> = {};
      for (let k = 0; k < n; k++) {
        const o = k * 8, x = ox + dv.getInt16(o, true) / 10, z = oz + dv.getInt16(o + 2, true) / 10;
        const h = dv.getUint8(o + 4) / 4, sp = (ix.trees?.sp ?? SP)[dv.getUint8(o + 6)] ?? 'broad';
        let cw = dv.getUint8(o + 5) / 4;
        if (sp === 'conifer') cw = Math.max(cw, h * 0.5);   // 소나무 모형(가로수 꼴)을 숲 키로 늘리면 줄기만 길어져 '마른 나무'로 보임 — 수관을 덜 좁힘 (숲 침엽 모형 생기면 뺌)
        const ry = ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * 6.283;
        (by[sp === 'broad' || sp === 'park' ? broadAsset(x, z) : SP_ASSET[sp] ?? 'zelkova'] ??= []).push({ x, y: this.H(x, z), z, h, cw, ry });
      }
      for (const [asset, list] of Object.entries(by)) g.add(treeField(asset, list, { tiers: [{ lod: 0, r: 25, max: 12 }, { lod: 1, r: 45, max: 40 }] }));
    }
    if (this.tiles.get(st.key) !== st) { dispose(g); return; }
    st.group = g; this.group.add(g);
  }
  dispose() { for (const st of this.tiles.values()) if (st.group) dispose(st.group); this.tiles.clear(); }
}
function dispose(g: THREE.Object3D) {
  g.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose(); });
}
