// 서울 월드 → 해석 복셀 꼴 (B1). giWorldBus 의 칸 생성·해제 이벤트, HD 상판 칸, treeField 나무 목록에서 GIChunkSource 를 만들어 공급기에 넘김.
//  · 월드 로직·자료·충돌·높이는 읽기만 함 (INV-6). 물체를 지어내지 않음 (INV-9): 월드가 그리는 것만 옮김
//  · 프레임 예산: 높이장(1 m) 만들기는 시간을 잘라 프레임마다 ≤ budgetMs (기본 1.5 ms)
//  · 정밀하지 않은 곳(남은 위험, log-gi.md): 외벽 유리 비율·지붕 색은 MaterialRegistry(P1-4) 전까지 자료 갈래별 기본값
import { VF } from '../voxel/format';
import { giWorldBus, type GIBuildingRec } from './giWorldBus';
import { voxelAlbedo, voxelAlbedoForFacade } from '../../materials/VoxelAlbedo';
import type { GIVoxelFeeder } from '../voxel/GIVoxelFeeder';
import { GROUND_CLASS, type GIChunkSource, type GIPrism, type GICrown, type GIHeightField, type GIDeck, type GIMesh, type RGB } from '../voxel/primitives';
import * as THREE from 'three';
import { FACADE_TEX, GLASS_WALL, LEAF_ALBEDO, LEAF_SIGMA, DECK_TOP, DECK_UNDER, applyMeasuredAlbedo } from '../voxel/albedo';
import { srgbToLin } from '../voxel/format';
import { underpassDepth } from '../../../character/world/seoul/replica';
import measured from '../voxel/gi-albedo.json';

applyMeasuredAlbedo(measured as never);

const CHUNK = 200;
/** 신속 건물 지붕 색 (rapidBuildings.ts ROOF_COLS 와 같은 표 — 항공 지붕 종류) */
const ROOF_SRGB = [null, '#5b8a73', '#9a9893', '#c8c7c2', '#56585b', '#94594a', '#587290', '#45474a'];
const hexLin = (h: string): RGB => [srgbToLin(parseInt(h.slice(1, 3), 16) / 255), srgbToLin(parseInt(h.slice(3, 5), 16) / 255), srgbToLin(parseInt(h.slice(5, 7), 16) / 255)];
const ROOF_LIN = ROOF_SRGB.map((c) => (c ? hexLin(c) : null));
/** 외벽 유리(창) 비율 — 외벽 종류(facade.ts FACADE)별 기본값. 근거: 창 셰이더의 칸 비율 평균을 MaterialRegistry 가 줄 때까지의 임시값 (log-gi 위험 R1) */
const GLASS_BY_FAC = [0.2, 0.28, 0.22, 0.3, 0.45, 0.15, 0.3, 0.1, 0.1];
/** 고가 상판 두께: hdBridges.ts deckThickOf 본선 0.92 m 박스거더 */
const DECK_THICK = 0.92;
/** 터널 높이 (바닥에서 천장, 도로터널 표준 내공 ~ 5 m 대 + 여유) — 땅 위 0.8 m 는 남김 */
const TUNNEL_CLEAR = 5.6;

interface WorldLike {
  group: THREE.Group;
  smats?: Record<string, THREE.Material>;
  terrain?: { at(x: number, z: number): number; enabled?: boolean; real3d?: boolean };
  hd?: { group: { children: { uuid: string; userData: Record<string, unknown>; parent: unknown }[] } } | null;
  sampleSurf?: (x: number, z: number) => { d: number; w?: number } | null;
  states?: Map<string, ChunkLike>;
}
interface ChunkLike {
  key: string; i: number; j: number;
  group: { userData: Record<string, unknown>; traverse(f: (o: { userData?: Record<string, unknown>; parent?: unknown; uuid?: string }) => void): void } | null;
  raw: { a: [string, number[][]][] } | null;
  surfField?: unknown;
}
interface Rec {
  key: string; st: ChunkLike; prisms: GIPrism[]; crowns: GICrown[];
  field: GIHeightField | null; fieldJob: Generator<void, GIHeightField> | null; fieldWait: number;
  treeCount: number; version: number;
  /** 높이장을 만들 때의 땅 서명 (칸 안 9 점 높이) — 땅 판이 바뀌면(terrain-core 새 판·?groundv 미리보기) 달라져 다시 만듦 */
  gsig?: number;
}

const WATER_KINDS = new Set(['water', 'riverbank', 'reservoir', 'basin']);
const GRASS_KINDS = new Set(['park', 'grass', 'pitch', 'garden', 'meadow', 'recreation_ground', 'village_green', 'golf_course']);
const FOREST_KINDS = new Set(['forest', 'wood', 'scrub', 'nature_reserve']);
const PLAZA_KINDS = new Set(['plaza', 'pedestrian', 'parking']);

/** 200 m 지역 하나에 보내는 삼각형 상한 (접은 뒤, 150 m 안; 밖은 1/3) — 워커 메모리 ~36 B/삼각형 × 워커 수 */
const MESH_REGION_CAP = 600_000;
/** 모든 지역 합 상한 (워커 3 개면 ~260 MB) */
const MESH_TOTAL_CAP = 2_400_000;
/** 워커로 넘긴 메시 버퍼 합 상한 (이웃 띠 사본 포함) */
const MESH_BYTES_CAP = 300e6;

export class SeoulGIAdapter {
  private recs = new Map<string, Rec>();
  private decks = new Map<string, string>();     // hd 칸 uuid → 보낸 키
  private budgetMs: number;
  /** 순간이동 다시 짓기·C0 칸 높이장 프레임 몫 (ms) */
  rebuildBudgetMs = 8;
  private rescanAt = 0;
  private coarseAt: [number, number] | null = null;
  stats = { chunks: 0, prisms: 0, crowns: 0, decks: 0, fieldMs: 0, meshRegions: 0, meshTris: 0, meshTrisRaw: 0, meshCount: 0, meshSkipped: 0, maxHeapMB: 0, meshMBLive: 0, scanMs: 0, scans: 0, fieldProf: { ground: 0, under: 0, surf: 0, rows: 0 } };
  /** 마지막 훑기에서 메시를 뺀 까닭별 (개수, 삼각형) + 상한에 걸린 큰 것 이름 — B1 검수용 */
  skip: Record<string, { n: number; tris: number; names: string[] }> = {};
  /** 마지막 프레임 항목별 주 스레드 ms (높이장·상판·나무·메시 훑기·거친 땅) */
  lastMs = { field: 0, deck: 0, tree: 0, scan: 0, coarse: 0 };
  /** 메시 훑기 한 프레임 몫 ms */
  scanBudgetMs = 0.5;
  private worldDirty = true;
  private coarseJob: Generator<void, void> | null = null;
  private scan: Generator<void, void> | null = null;
  private nextScan = 0;
  private regions = new Map<string, number>();   // 지역 키 → 보낸 서명
  private regionTris = new Map<string, [number, number, number]>();   // 지역 키 → [보낸 삼각형, 원래 삼각형, 메시 수]
  private texAvg = new Map<string, RGB>();
  /** 메시를 모을 반경 (C3 창 반 + 여유) */
  meshRadius = 560;

  constructor(private world: WorldLike, private feeder: GIVoxelFeeder, opts: { budgetMs?: number } = {}) {
    this.budgetMs = opts.budgetMs ?? 0.8;
  }

  /** rebuild: 붙기 전에 지은 칸(건물 기록 없음)의 그림을 버려 월드가 다시 짓게 함 (한 번, 순간이동과 같은 비용) */
  attach(rebuild = true) {
    giWorldBus.active = true;
    giWorldBus.onBuilt = (_w, st) => this.onBuilt(st as ChunkLike);
    giWorldBus.onDropped = (key) => this.onDropped(key);
    const drop = (this.world as unknown as { dropGroup?: (st: unknown) => void }).dropGroup;
    for (const st of this.world.states?.values() ?? []) {
      if (!st.group) continue;
      if (rebuild && drop && !st.group.userData.giBuildings) drop.call(this.world, st);
      else this.onBuilt(st);
    }
  }
  detach() {
    giWorldBus.active = false; giWorldBus.onBuilt = null; giWorldBus.onDropped = null;
  }

  private onBuilt(st: ChunkLike) {
    if (!st.group) return;
    const old = this.recs.get(st.key);
    const recsB = (st.group.userData.giBuildings as GIBuildingRec[] | undefined) ?? [];
    const prisms = recsB.map((b) => this.prism(b)).filter((p): p is GIPrism => !!p);
    const crowns = this.crownsOf(st);
    // 땅이 바뀌었으면 옛 높이장 버림 (지형 벽돌 다시)
    const keep = old?.field && old.gsig === this.groundSig(st);
    const rec: Rec = { key: st.key, st, prisms, crowns, field: keep ? old!.field : null, gsig: keep ? old!.gsig : undefined, fieldJob: null, fieldWait: performance.now(), treeCount: (crowns as { sig?: number }).sig ?? crowns.length, version: (old?.version ?? 0) + 1 };
    this.recs.set(st.key, rec);
    this.send(rec);
    this.stats.chunks = this.recs.size;
    this.worldDirty = true;
  }
  private onDropped(key: string) {
    if (!this.recs.delete(key)) return;
    this.worldDirty = true;
    this.feeder.deleteSource('c:' + key);
    this.stats.chunks = this.recs.size;
  }

  private prism(b: GIBuildingRec): GIPrism | null {
    if (b.pts.length < 6 || !(b.y1 > b.y0 + 0.3)) return null;
    // 외관 셰이더 건물: render-core 복셀 알베도 API (외관 갈래·틴트·재질 → 선형 알베도 + 유리 몫). 외관 없는 건물은 틴트 그대로
    let wall: RGB, g: number;
    if (b.mat || b.fac != null) {
      const hex = (b.col as THREE.Color).getHex ? (b.col as THREE.Color).getHex() : new THREE.Color(b.col.r, b.col.g, b.col.b).getHex();
      const va = voxelAlbedoForFacade(b.fac as never, hex, b.mat);
      g = va.glassRatio;
      wall = [0, 1, 2].map((k) => va.albedo[k] * (1 - g) + GLASS_WALL[k] * g) as RGB;
    } else {
      g = GLASS_BY_FAC[0] ?? 0.2;
      wall = [0, 1, 2].map((k) => (k === 0 ? b.col.r : k === 1 ? b.col.g : b.col.b) * (1 - g) + GLASS_WALL[k] * g) as RGB;
    }
    const rc = b.roofCol ? ROOF_LIN[b.roofCol] : null;
    const roof: RGB = rc ?? ([0, 1, 2].map((k) => FACADE_TEX.wallConcrete[k] * 0.9) as RGB);
    // 박공·모임지붕: 처마~용마루 부피의 반을 꽉 찬 것으로 (평균 높이)
    const y1 = b.ridge > b.y1 ? (b.y1 + b.ridge) / 2 : b.y1;
    return { ring: Float32Array.from(b.pts), holes: b.holes?.map((h) => Float32Array.from(h)), y0: b.y0, y1, wall, roof, flags: 0, glass: g };
  }

  /** 칸 그룹 안 treeField 무리 (userData.fieldTrees) → 수관 타원체 */
  private crownsOf(st: ChunkLike): GICrown[] {
    const out: GICrown[] = [];
    let boxed = 0;
    st.group?.traverse((o) => {
      const ud = o.userData;
      const trees = ud?.fieldTrees as { x: number; y: number; z: number; h: number; cw: number }[] | undefined;
      if (!trees) return;
      const box = ud!.crownBox as { cy: number; hy: number; hx: number; H0: number; C0: number } | undefined;
      if (box) boxed++;
      for (const t of trees) {
        if (!(t.h > 1 && t.cw > 0.5)) continue;
        // 자산 수관 상자가 읽혔으면 그 비율, 아니면 일반형 (수관 중심 0.62 h, 반높이 0.36 h)
        const sy = box ? t.h / box.H0 : 0, sxz = box ? t.cw / box.C0 : 0;
        const cy = box ? t.y + box.cy * sy : t.y + 0.62 * t.h, ry = box ? box.hy * sy : 0.36 * t.h, rx = box ? box.hx * sxz : t.cw / 2;
        out.push({ x: t.x, y: cy, z: t.z, rx, ry, rz: rx, sigma: LEAF_SIGMA, alb: LEAF_ALBEDO });
      }
    });
    (out as GICrown[] & { sig?: number }).sig = out.length + boxed * 1e6;
    return out;
  }

  private send(rec: Rec) {
    const src: GIChunkSource = {
      key: 'c:' + rec.key, bounds: [rec.st.i * CHUNK, rec.st.j * CHUNK, (rec.st.i + 1) * CHUNK, (rec.st.j + 1) * CHUNK],
      prisms: rec.prisms, fields: rec.field ? [rec.field] : [], decks: [], crowns: rec.crowns, emitters: [], version: rec.version,
    };
    this.feeder.setSource(src);
    this.stats.prisms = [...this.recs.values()].reduce((s, r) => s + r.prisms.length, 0);
    this.stats.crowns = [...this.recs.values()].reduce((s, r) => s + r.crowns.length, 0);
  }

  /** 매 프레임 (카메라 위치) */
  update(cx: number, cz: number) {
    const t0 = performance.now();
    // 1) 높이장: 거리장이 생긴 칸(또는 3 초 기다린 칸)부터, 시간을 잘라
    let job: Rec | null = null, best = Infinity;
    for (const r of this.recs.values()) {
      if (r.field && !r.fieldJob) continue;
      if (!r.fieldJob && !r.st.surfField && t0 - r.fieldWait < 3000) continue;
      const d = Math.hypot((r.st.i + 0.5) * CHUNK - cx, (r.st.j + 0.5) * CHUNK - cz);
      if (d < best) { best = d; job = r; }
    }
    if (job) {
      job.fieldJob ??= this.buildField(job.st);
      // 순간이동·첫 채움 동안(로딩 가림, ledger.rebuilding)만 큰 몫 8 ms. 주행 중 들어오는 칸은 0.8 ms (가까운 칸부터 — 위 고르기)
      //  (2026-12-14: C0 창 안 칸에도 8 ms 를 줬더니 주 스레드 p95 11–12 ms → 되돌림)
      const budget = this.feeder.ledger.rebuilding ? this.rebuildBudgetMs : this.budgetMs;
      while (performance.now() - t0 < budget) {
        const n = job.fieldJob.next();
        if (n.done) { job.field = n.value; job.fieldJob = null; job.gsig = this.groundSig(job.st); job.version++; this.send(job); break; }
      }
      this.stats.fieldMs += performance.now() - t0;
    }
    const t1 = performance.now(); this.lastMs.field = t1 - t0;
    // 2) HD 상판 칸
    const hd = this.world.hd?.group.children ?? [];
    const live = new Set<string>();
    for (const c of hd) {
      const tris = c.userData.deckTris as Float32Array | undefined;
      if (!tris || !tris.length) continue;
      live.add(c.uuid);
      if (this.decks.has(c.uuid)) continue;
      const deck: GIDeck = { tris, thickness: DECK_THICK, top: DECK_TOP, under: DECK_UNDER };
      const key = 'hd:' + c.uuid;
      this.feeder.setSource({ key, bounds: [0, 0, 0, 0], prisms: [], fields: [], decks: [deck], crowns: [], emitters: [], version: 1 });
      this.decks.set(c.uuid, key);
    }
    for (const [u, key] of this.decks) if (!live.has(u)) { this.feeder.deleteSource(key); this.decks.delete(u); }
    this.stats.decks = this.decks.size;
    const t2 = performance.now(); this.lastMs.deck = t2 - t1;
    // 3) 나무 다시 보기 (단지 정원 등 늦게 붙는 무리): 2 초마다 한 바퀴, 프레임당 한 칸
    if (t0 > this.rescanAt) {
      this.rescanAt = t0 + 2000 / Math.max(1, this.recs.size);
      const list = [...this.recs.values()];
      const r = list[Math.floor(t0 / 97) % Math.max(1, list.length)];
      if (r?.st.group) {
        const cr = this.crownsOf(r.st);
        const sig = (cr as { sig?: number }).sig ?? cr.length;
        if (sig !== r.treeCount) { r.crowns = cr; r.treeCount = sig; r.version++; this.send(r); }
      }
    }
    const t3 = performance.now(); this.lastMs.tree = t3 - t2;
    // 3b) 메시 훑기 (해석 꼴이 아닌 GLB·구조물·시설물 → 200 m 지역 묶음): 칸이 지어지거나 빠졌을 때(giWorldBus) 또는 15 초마다, 시간 잘라 프레임당 scanBudgetMs
    if (!this.scan && (this.worldDirty ? t0 > this.nextScan - 4000 : t0 > this.nextScan + 10000)) { this.worldDirty = false; this.scan = this.meshScan(cx, cz); }
    if (this.scan) {
      while (performance.now() - t3 < this.scanBudgetMs) { if (this.scan.next().done) { this.scan = null; this.nextScan = performance.now() + 5000; this.stats.scans++; break; } }
      this.stats.scanMs += performance.now() - t3;
    }
    const t4 = performance.now(); this.lastMs.scan = t4 - t3;
    // 4) 거친 땅 (C2·C3 창: 칸 자료가 닿지 않는 먼 곳까지 땅을 막음 — 하늘이 땅 밑으로 새지 않게): 128 m 움직이면 다시, 줄 단위로 시간 잘라
    const T = this.world.terrain;
    if (T && !this.coarseJob && (!this.coarseAt || Math.hypot(cx - this.coarseAt[0], cz - this.coarseAt[1]) > 128)) {
      this.coarseAt = [cx, cz];
      this.coarseJob = this.buildCoarse(cx, cz);
    }
    if (this.coarseJob) { while (performance.now() - t4 < 0.3) { if (this.coarseJob.next().done) { this.coarseJob = null; break; } } }
    this.lastMs.coarse = performance.now() - t4;
  }

  /** 텍스처 평균 (선형) — 작은 캔버스에 그려 평균. 못 그리는 것(KTX2 등)은 null */
  private avgOf(t: THREE.Texture | null | undefined): RGB | null {
    if (!t) return null;
    const hit = this.texAvg.get(t.uuid); if (hit) return hit;
    const img = t.image as CanvasImageSource & { width?: number; height?: number } | undefined;
    if (!img || !(img as { width?: number }).width) return null;
    try {
      const c = new OffscreenCanvas(16, 16), g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0, 16, 16);
      const d = g.getImageData(0, 0, 16, 16).data, a: RGB = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) a[k] += srgbToLin(d[i + k] / 255);
      for (let k = 0; k < 3; k++) a[k] /= 256;
      this.texAvg.set(t.uuid, a); return a;
    } catch { return null; }
  }

  /** 칸 땅 서명: 9 점 높이 (cm) 해시 */
  private groundSig(st: ChunkLike) {
    const T = this.world.terrain; if (!T) return 0;
    let h = 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) h = (h * 31 + Math.round(T.at((st.i + 0.1 + a * 0.4) * CHUNK, (st.j + 0.1 + b * 0.4) * CHUNK) * 100)) | 0;
    return h;
  }
  /** 땅 판이 바뀜 (public/seoul-ground/index.json version, 미리보기 채널 바꿈): 모든 높이장·거친 땅 다시. 서명 검사로 칸마다 자동으로도 잡힘 */
  invalidateGround() {
    for (const r of this.recs.values()) { r.field = null; r.fieldJob = null; r.gsig = undefined; r.fieldWait = 0; }
    this.coarseAt = null;
  }
  /** 아직 높이장이 없는 칸 수 (수렴 측정). r 을 주면 (cx, cz) 에서 칸 중심 거리 r 안만 */
  fieldsPending(cx?: number, cz?: number, r = Infinity) {
    let n = 0;
    for (const q of this.recs.values()) if (!q.field && (cx === undefined || Math.hypot((q.st.i + 0.5) * CHUNK - cx, (q.st.j + 0.5) * CHUNK - (cz ?? 0)) < r + CHUNK * 0.71)) n++;
    return n;
  }

  private *buildCoarse(cx: number, cz: number): Generator<void, void> {
    const T = this.world.terrain!;
    const step = 8, n = 161, x0 = Math.floor(cx / step) * step - 80 * step, z0 = Math.floor(cz / step) * step - 80 * step;
    const h = new Float32Array(n * n);
    for (let k = 0; k < n; k++) { for (let i = 0; i < n; i++) h[k * n + i] = T.at(x0 + i * step, z0 + k * step); if (k % 8 === 7) yield; }
    this.feeder.setSource({ key: 'coarse', bounds: [0, 0, 0, 0], prisms: [], decks: [], crowns: [], emitters: [], version: 1,
      fields: [{ x0, z0, step, nx: n, nz: n, h, priority: 0 }] });
  }

  /** 월드의 래스터 대상 메시를 200 m 지역으로 모아, 바뀐 지역만 삼각형으로 보냄 (해석 꼴·나무·상판·하늘·투명·선·점 빼고) */
  private *meshScan(cx: number, cz: number): Generator<void, void> {
    const t0 = performance.now();
    const W0 = this.world, R = this.meshRadius, RS = 200;
    const skipMats = new Set<THREE.Material>(Object.values(W0.smats ?? {}));
    for (const st of W0.states?.values() ?? []) {
      const ud = st.group?.userData as { mats?: Record<string, THREE.Material>; own?: { mats?: THREE.Material[] } } | undefined;
      for (const m of Object.values(ud?.mats ?? {})) skipMats.add(m);
      for (const m of ud?.own?.mats ?? []) skipMats.add(m);
    }
    const reg = new Map<string, { sig: number; list: THREE.Mesh[] }>();
    const stack: THREE.Object3D[] = [W0.group];
    let n = 0;
    const sph = new THREE.Sphere();
    const skip: Record<string, { n: number; tris: number; names: string[] }> = {};
    const nameOf = (o: THREE.Object3D) => { let q: THREE.Object3D | null = o, path = ''; for (let d = 0; q && d < 3; d++, q = q.parent) if (q.name) path = q.name + (path ? '/' + path : ''); return path || o.type; };
    const triCount = (m: THREE.Mesh) => { const g = m.geometry, c = g.getIndex() ? g.getIndex()!.count : g.getAttribute('position')?.count ?? 0; return Math.floor(c / 3) * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1); };
    const why = (r: string, m: THREE.Mesh) => { const e = skip[r] ??= { n: 0, tris: 0, names: [] }; e.n++; e.tris += triCount(m); if (e.names.length < 12) { const nm = nameOf(m); if (!e.names.includes(nm)) e.names.push(nm); } };
    while (stack.length) {
      const o = stack.pop()!;
      if (!o.visible) continue;
      if (o.userData.fieldTrees) continue;   // 수관은 해석 꼴
      for (const c of o.children) stack.push(c);
      const m = o as THREE.Mesh;
      if (!m.isMesh || (o as THREE.Sprite).isSprite) continue;
      if (o.name === 'land-earth') { why('땅(높이장이 가짐)', m); continue; }
      if (o.name === 'hd-deck') { why('HD 상판(상판 꼴이 가짐)', m); continue; }
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
      if (!mat) continue;
      if (skipMats.has(mat)) { why('해석 건물 재질(프리즘이 가짐)', m); continue; }
      if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial && !(mat as unknown as THREE.MeshLambertMaterial).isMeshLambertMaterial && !(mat as unknown as THREE.MeshPhongMaterial).isMeshPhongMaterial && !(mat as unknown as THREE.MeshBasicMaterial).isMeshBasicMaterial) { why('재질 종류(셰이더·선·점)', m); continue; }
      if (mat.transparent && !mat.alphaTest) { why('투명(유리·물·안개)', m); continue; }
      if (mat.polygonOffset) { why('노면 무늬(polygonOffset)', m); continue; }
      if (mat.userData?.leaf) { why('잎 재질(수관이 가짐)', m); continue; }
      const g = m.geometry; if (!g?.getAttribute('position')) continue;
      if (!g.boundingSphere) g.computeBoundingSphere();
      sph.copy(g.boundingSphere!).applyMatrix4(m.matrixWorld);
      const im = m as THREE.InstancedMesh;
      if (!im.isInstancedMesh && sph.radius < 0.3) { why('0.3 m 미만', m); continue; }
      if (!im.isInstancedMesh && sph.radius > 3000) { why('하늘·배경 (반경 3 km 넘음)', m); continue; }
      if (Math.max(Math.abs(sph.center.x - cx), Math.abs(sph.center.z - cz)) > R + sph.radius) continue;
      const key = `${Math.floor(sph.center.x / RS)},${Math.floor(sph.center.z / RS)}`;
      let r = reg.get(key); if (!r) reg.set(key, (r = { sig: 0, list: [] }));
      r.list.push(m);
      r.sig = (r.sig * 31 + hashStr(m.uuid) + (im.isInstancedMesh ? im.count * 7 : 0) + hashStr(g.uuid)) | 0;
      if (++n % 300 === 0) yield;
    }
    // 바뀐 지역만 다시 보냄. 삼각형은 0.2 m 격자로 접어 쪼그라든 것을 버림 (칸 ≥ 1 m 에서 모양 그대로, 촘촘한 장식 메시가 크게 줆)
    let totalRaw = 0, total = 0, count = 0;
    // 가까운 지역부터 (전체 상한에 걸리면 먼 것이 빠짐). 2026-12-14: 상한 150만 × 지역 36 × 워커 사본으로 페이지가 메모리로 죽음 →
    //  거리별 접기 격자·지역 상한 + 전체 상한 (워커마다 사본이므로 전체 × 워커 수가 메모리)
    const regD = (key: string) => { const [a, b] = key.split(',').map(Number); return Math.hypot((a + 0.5) * RS - cx, (b + 0.5) * RS - cz); };
    const order = [...reg.entries()].sort((a, b) => regD(a[0]) - regD(b[0]));
    let budgetLeft = MESH_TOTAL_CAP, fresh = 0;
    for (const [key, r] of order) {
      const dist = regD(key), q = dist < 150 ? 0.2 : dist < 320 ? 0.5 : 1.0;
      const regionCap = Math.min(budgetLeft, dist < 150 ? MESH_REGION_CAP : MESH_REGION_CAP / 3);
      if (this.regions.get(key) === r.sig) { const k = this.regionTris.get(key); if (k) { total += k[0]; totalRaw += k[1]; count += k[2]; budgetLeft -= k[0]; } continue; }
      // 메모리 감시 (오케스트레이터 2026-12-14): 페이지 힙 1.5 GB 또는 워커로 넘긴 메시 버퍼 합이 상한을 넘으면 새 지역을 멈춤. 한 훑기에 새 지역 6 개까지
      const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
      this.stats.maxHeapMB = Math.max(this.stats.maxHeapMB, Math.round(heap / 1e6));
      if (heap > 1.5e9 || this.feeder.stats.meshBytesLive > MESH_BYTES_CAP || fresh >= 6) { for (const m of r.list) why(heap > 1.5e9 ? '메모리(힙 1.5 GB)' : fresh >= 6 ? '이번 훑기 몫 다 씀(다음 훑기)' : '메모리(넘긴 버퍼 상한)', m); this.worldDirty = true; continue; }
      fresh++;
      const meshes: GIMesh[] = [];
      let tris = 0, raw = 0;
      // 큰 것부터 (상한에 걸려도 빛을 많이 가리는 것이 남게)
      r.list.sort((a, b) => (b.geometry.boundingSphere!.radius * b.matrixWorld.getMaxScaleOnAxis()) - (a.geometry.boundingSphere!.radius * a.matrixWorld.getMaxScaleOnAxis()));
      for (const m of r.list) {
        if (tris > regionCap) { this.stats.meshSkipped++; why(regionCap < (dist < 150 ? MESH_REGION_CAP : MESH_REGION_CAP / 3) ? '전체 상한' : '지역 상한', m); continue; }
        const tc = triCount(m);
        if (tc > 1_500_000) { why('메시 하나 150만 삼각형 넘음 (인스턴스 포함)', m); continue; }   // 한 번에 펼치면 주 스레드가 멈춤
        raw += tc;
        const t = yield* trianglesOfSteps(m, q);
        if (!t.length) continue;
        tris += t.length / 9;
        const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
        // render-core 복셀 알베도 API (재질 객체 키, 정점색 평균 포함; 텍스처 평균은 PBR 표 → 이미지 → 기본색)
        const va = voxelAlbedo(mat, m);
        const gl = va.glassRatio;
        const alb: RGB = [0, 1, 2].map((k) => va.albedo[k] * (1 - gl) + GLASS_WALL[k] * gl) as RGB;
        const cut = va.leaf !== undefined;   // 오림 재질 (울타리·잎 카드): 광학 두께
        const fill: 0 | 1 | 2 = cut || mat.side === THREE.DoubleSide ? 0 : (m as THREE.InstancedMesh).isInstancedMesh ? 1 : 2;
        meshes.push({ tris: t, alb: alb.map((v) => Math.min(0.9, Math.max(0.02, v))) as RGB, flags: gl > 0.5 ? VF.GLASS : 0, fill, leafAlpha: cut ? va.leaf : undefined });
        yield;
      }
      yield* this.feeder.setSourceSteps({ key: 'm:' + key, bounds: [0, 0, 0, 0], prisms: [], fields: [], decks: [], crowns: [], emitters: [], meshes, version: 1 });
      this.regions.set(key, r.sig); this.regionTris.set(key, [tris, raw, meshes.length]);
      total += tris; totalRaw += raw; count += meshes.length; budgetLeft -= tris;
    }
    for (const key of [...this.regions.keys()]) if (!reg.has(key)) { this.feeder.deleteSource('m:' + key); this.regions.delete(key); this.regionTris.delete(key); }
    this.stats.meshRegions = this.regions.size;
    this.stats.meshTris = total; this.stats.meshTrisRaw = totalRaw; this.stats.meshCount = count; this.stats.meshMBLive = Math.round(this.feeder.stats.meshBytesLive / 1e6);
    this.skip = skip;
    this.stats.scanMs += 0; void t0;
  }

  /** 알파 오림 텍스처의 덮임 평균 (알파 > 0.5 비율) */
  private alphaOf(t: THREE.Texture | null | undefined): number {
    if (!t) return 0.5;
    const key = 'a:' + t.uuid, hit = this.texAvg.get(key); if (hit) return hit[0];
    const img = t.image as CanvasImageSource & { width?: number } | undefined;
    if (!img || !img.width) return 0.5;
    try {
      const c = new OffscreenCanvas(32, 32), g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0, 32, 32);
      const d = g.getImageData(0, 0, 32, 32).data; let a = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 127) a++;
      const v = a / 1024; this.texAvg.set(key, [v, v, v]); return v;
    } catch { return 0.5; }
  }

  /** 칸 높이장 1 m (+2 m 둘레): 땅 높이(지하차도 열린 곳은 낮춤, 터널은 빈 굴) + 표면 종류. 시간을 잘라 돎 (yield = 한 줄) */
  private *buildField(st: ChunkLike): Generator<void, GIHeightField> {
    const step = 1, pad = 2, n = CHUNK / step + 1 + pad * 2;
    const x0 = st.i * CHUNK - pad * step, z0 = st.j * CHUNK - pad * step;
    const h = new Float32Array(n * n), cls = new Uint8Array(n * n);
    const cavF = new Float32Array(n * n).fill(NaN), cavC = new Float32Array(n * n).fill(NaN);
    let cav = false;
    const T = this.world.terrain!, surf = this.world.sampleSurf?.bind(this.world);
    // 면 자료 (물·공원·숲·광장) → 1 m 격자에 칠함 (짝-홀)
    const areaCls = new Uint8Array(n * n);
    for (const [kind, rings] of st.raw?.a ?? []) {
      const c = WATER_KINDS.has(kind) ? GROUND_CLASS.WATER : FOREST_KINDS.has(kind) ? GROUND_CLASS.FOREST : GRASS_KINDS.has(kind) ? GROUND_CLASS.GRASS : PLAZA_KINDS.has(kind) ? GROUND_CLASS.PLAZA : -1;
      if (c < 0) continue;
      fillRings(rings, x0, z0, step, n, areaCls, c + 1);
    }
    yield;
    // 측정 (청크마다 한 줄): 땅 높이 · 지하차도 판단 · 표면 종류 각각의 한 줄 시간 (µs/표본) — 높이장 비용 나누기
    {
      const z = z0 + (n >> 1) * step, pf = this.stats.fieldProf;
      let t = performance.now(); for (let i = 0; i < n; i++) T.at(x0 + i * step, z);
      const a = performance.now(); for (let i = 0; i < n; i++) { const x = x0 + i * step; underpassDepth(x, z, false); underpassDepth(x, z, true); }
      const b = performance.now(); if (surf) for (let i = 0; i < n; i++) surf(x0 + i * step, z);
      const c = performance.now();
      pf.ground += (a - t) * 1000 / n; pf.under += (b - a) * 1000 / n; pf.surf += (c - b) * 1000 / n; pf.rows++;
      t = c;
    }
    for (let k = 0; k < n; k++) {
      const z = z0 + k * step;
      for (let i = 0; i < n; i++) {
        const x = x0 + i * step, o = k * n + i;
        const g = T.at(x, z);
        // seoulWorld.groundAt 과 같은 판단 (replica.underpassDepth 는 terrain-core 공간 색인, 2026-12-14 — 표본당 브라우저 ~94 → ~6 µs)
        const gy = T.real3d ? g : undefined, open = underpassDepth(x, z, false, gy), tun = underpassDepth(x, z, true, gy);
        h[o] = open != null && open > 0.15 ? g - open : g;
        if (tun != null && tun > 0.8 && (open == null || open <= 0.15)) {
          const fl = g - tun, ce = Math.min(fl + TUNNEL_CLEAR, g - 0.8);
          if (ce > fl + 2) { cavF[o] = fl; cavC[o] = ce; cav = true; }
        }
        let c: number = areaCls[o] ? areaCls[o] - 1 : GROUND_CLASS.EARTH;
        const sf = surf ? surf(x, z) : null;
        if (sf) { if (sf.d < 0) c = GROUND_CLASS.ROAD; else if (sf.d <= 3.5 && (sf.w === undefined || sf.w >= -0.05)) c = GROUND_CLASS.WALK; }
        if (open != null && open > 0.15) c = GROUND_CLASS.ROAD;
        cls[o] = c;
      }
      yield;
    }
    return { x0, z0, step, nx: n, nz: n, h, cls, cavFloor: cav ? cavF : undefined, cavCeil: cav ? cavC : undefined, priority: 1 };
  }
}

/** 고리들(첫째 외곽, 나머지 구멍; 짝-홀) 을 격자 칸 중심 기준으로 칠함 */
function fillRings(rings: number[][], x0: number, z0: number, step: number, n: number, out: Uint8Array, v: number) {
  const xs: number[] = [];
  for (let k = 0; k < n; k++) {
    const z = z0 + k * step;
    xs.length = 0;
    for (const r of rings) {
      const m = r.length >> 1;
      for (let a = 0, b = m - 1; a < m; b = a++) {
        const za = r[a * 2 + 1], zb = r[b * 2 + 1];
        if ((za > z) !== (zb > z)) xs.push(r[a * 2] + ((z - za) / (zb - za)) * (r[b * 2] - r[a * 2]));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((p, q) => p - q);
    for (let e = 0; e + 1 < xs.length; e += 2) {
      const i0 = Math.max(0, Math.ceil((xs[e] - x0) / step)), i1 = Math.min(n - 1, Math.floor((xs[e + 1] - x0) / step));
      for (let i = i0; i <= i1; i++) out[k * n + i] = v;
    }
  }
}

function hashStr(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h | 0; }

/** 메시(인스턴스 포함)의 세계 좌표 삼각형 */
function trianglesOf(m: THREE.Mesh, q = 0): Float32Array { const g = trianglesOfSteps(m, q); let r = g.next(); while (!r.done) r = g.next(); return r.value; }
/** 시간 나눔 판: 5 천 삼각형마다 yield (큰 메시 하나 펼치기가 한 프레임에 몇 ms — 롯데 주행 훑기 p95 2.3 ms) */
function* trianglesOfSteps(m: THREE.Mesh, q = 0): Generator<void, Float32Array> {
  const g = m.geometry, pos = g.getAttribute('position') as THREE.BufferAttribute, idx = g.getIndex();
  const cnt = idx ? idx.count : pos.count;
  const im = m as THREE.InstancedMesh;
  const inst = im.isInstancedMesh ? im.count : 1;
  const out = new Float32Array(Math.floor(cnt / 3) * 9 * inst);
  const mw = new THREE.Matrix4(), mi = new THREE.Matrix4(), v = new THREE.Vector3();
  const iq = q > 0 ? 1 / q : 0;
  let o = 0;
  for (let k = 0; k < inst; k++) {
    if (k && k % 64 === 0) yield;
    if (im.isInstancedMesh) { im.getMatrixAt(k, mi); mw.multiplyMatrices(m.matrixWorld, mi); } else mw.copy(m.matrixWorld);
    for (let t = 0; t + 2 < cnt; t += 3) {
      if (t && t % 15000 === 0) yield;
      for (let c = 0; c < 3; c++) {
        v.fromBufferAttribute(pos, idx ? idx.getX(t + c) : t + c).applyMatrix4(mw);
        if (iq) { v.x = Math.round(v.x * iq) * q; v.y = Math.round(v.y * iq) * q; v.z = Math.round(v.z * iq) * q; }
        out[o + c * 3] = v.x; out[o + c * 3 + 1] = v.y; out[o + c * 3 + 2] = v.z;
      }
      // 접힌 삼각형 (두 꼭짓점이 같은 격자점) 버림
      if (iq && ((out[o] === out[o + 3] && out[o + 1] === out[o + 4] && out[o + 2] === out[o + 5]) || (out[o] === out[o + 6] && out[o + 1] === out[o + 7] && out[o + 2] === out[o + 8]) || (out[o + 3] === out[o + 6] && out[o + 4] === out[o + 7] && out[o + 5] === out[o + 8]))) continue;
      o += 9;
    }
  }
  return o === out.length ? out : out.slice(0, o);
}
