// 서울 전역 맨땅 높이 (기본 땅): public/seoul-ground/<tx>_<tz>.bin (1 km 타일, 격자 간격은 index.json step — 지금 5 m) + index.json
//  · 굽기 scripts/seoul/terrain/dtm.py: 국토지리정보원 1:5,000 등고선·표고점 TIN, 도로 밑은 정밀도로지도 노면 Z 로 맞춤,
//    등고선 밖·물은 Copernicus GLO-30 맨땅(scripts/seoul/terrain-bake.py) + 치우침 보정. 원본을 바꿔도 이 타일 형식만 지키면 됨.
//  · y = 고도 − datum (datum = 양재 복제 핵심 밑 맨땅 가운데값 → 복제 핵심 y=0 과 턱 없음)
//  · 복제 구역 땅 격자(public/backdrop/<구역>.ground.*)는 핵심(격자가 핵심 높이로 평평한 덩어리)만 씀: 핵심 + 40 m 는 핵심 높이,
//    그 밖 200 m 동안 이 땅으로 부드럽게 이어짐 (예전 격자의 바깥은 건물 메움이 깨져 있어 쓰지 않음)
//  · 끄기: localStorage rt.seoul.ground = '0' 또는 ?terrain=0 (예전처럼 평평). 예전 열쇠 rt.seoul.terrain 은 maplab 이 늘 '0' 을 써 둬서 안 읽음
export interface GroundIndex {
  version: number; datum: number; tile: number; step: number; n: number; bounds: [number, number, number, number];
  replicas: { area: string; off: number }[]; tiles: Record<string, [number, string, number, number]>;
}
export interface GroundTile { ox: number; oz: number; n: number; step: number; h: Float32Array }

export function groundOn(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('terrain');
    if (q != null) return q !== '0';
    return localStorage.getItem('rt.seoul.ground') !== '0';
  } catch { return true; }
}

/** 복제 구역 핵심부도 실제 땅 (평면 덮어쓰기 없음) — 스위치 ?ground=3d 또는 localStorage rt.seoul.ground3d = '1' (메인 승인 2026-12-11, 검증 뒤 기본 켬 예정).
 *  끔(기본): 예전처럼 핵심 + 40 m 는 핵심 높이(0), 200 m 동안 이 땅으로 이어짐 (joinCore). */
export function ground3d(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('ground');
    if (q != null) return q === '3d';
    return localStorage.getItem('rt.seoul.ground3d') === '1';
  } catch { return false; }
}

/** 미리보기 채널 (지형 세션, 2026-12-14): ?groundv=<이름> → /seoul-ground-<이름>/ 을 읽음 (예: core, river). 없거나 이상하면 /seoul-ground/ (기본, 공개판) */
export function groundBase(): string {
  try {
    const v = new URLSearchParams(location.search).get('groundv');
    if (v && /^[a-z0-9-]{1,24}$/.test(v)) return `/seoul-ground-${v}/`;
  } catch { /* 주소 없음 (워커 등) */ }
  return '/seoul-ground/';
}
let indexP: Promise<GroundIndex | null> | null = null;
let step = 10;
export function groundIndex(): Promise<GroundIndex | null> {
  indexP ??= fetch(`${groundBase()}index.json`).then((r) => (r.ok ? r.json() : null)).then((ix: GroundIndex | null) => { if (ix?.step) step = ix.step; return ix; }).catch(() => null);
  return indexP;
}
/** 땅 자료 격자 간격 (m) — 땅 그물·면 나누기를 여기에 맞춤 (index 를 읽기 전엔 10) */
export const groundStep = () => step;

const MAGIC = 0x44524753;   // 'SGRD'
async function decode(buf: ArrayBuffer): Promise<GroundTile | null> {
  let raw = buf;
  const b0 = new Uint8Array(buf, 0, 2);
  if (b0[0] === 0x1f && b0[1] === 0x8b) {   // gzip (서버가 이미 풀어 주면 그대로)
    if (typeof DecompressionStream === 'undefined') return null;
    raw = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  const dv = new DataView(raw);
  if (dv.getUint32(0, true) !== MAGIC) return null;
  const n = dv.getUint16(6, true), step = dv.getFloat32(8, true), ox = dv.getInt32(12, true), oz = dv.getInt32(16, true);
  const base = dv.getFloat32(20, true), q = dv.getFloat32(24, true);
  const d = new Int16Array(raw, 32, n * n), h = new Float32Array(n * n);
  let col0 = 0;
  for (let j = 0; j < n; j++) {
    col0 += d[j * n];
    let v = col0;
    h[j * n] = base + v * q;
    for (let i = 1; i < n; i++) { v += d[j * n + i]; h[j * n + i] = base + v * q; }
  }
  return { ox, oz, n, step, h };
}

/** 타일 캐시 (최근 KEEP 장) — 타일 하나 201×201 float = 160 KB (5 m) */
const KEEP = 24;
export class SeoulGround {
  private tiles = new Map<string, GroundTile | null>();
  private pending = new Map<string, Promise<void>>();
  private order: string[] = [];
  private local = new Set<string>();
  private windowKey='';
  // Unrelated requests (old camera, river, a long road or a whole park)
  // may finish in any order, after ensure and before a chunk reaches the CPU.
  // Keep every DEM tile that can support the current detailed neighbourhood.
  protect(x:number,z:number,r:number){
    const T=this.idx?.tile??1000;
    const l=Math.floor((x-r)/T),h=Math.floor((x+r)/T),a=Math.floor((z-r)/T),b=Math.floor((z+r)/T);
    const key=l+':'+h+':'+a+':'+b;
    if(key===this.windowKey)return;
    this.windowKey=key;
    this.local.clear();
    for(let i=l;i<=h;i++)for(let j=a;j<=b;j++)this.local.add(i+'_'+j);
    this.prune();
  }
  private prune(){
    // Maintain a separate LRU allowance for large off-camera source features.
    const max=KEEP+this.local.size;
    while(this.order.length>max){
      const i=this.order.findIndex(k=>!this.local.has(k));
      if(i<0)break;
      const [old]=this.order.splice(i,1);
      if (this.tiles.get(old)===this.last)this.last=null;
      this.tiles.delete(old);
    }
  }
  private idx: GroundIndex | null = null;
  private last: GroundTile | null = null;
  readonly ready: Promise<GroundIndex | null>;
  constructor() { this.ready = groundIndex().then((ix) => (this.idx = ix)); }
  get index() { return this.idx; }
  private key(x: number, z: number) { const T = this.idx?.tile ?? 1000; return `${Math.floor(x / T)}_${Math.floor(z / T)}`; }
  // Reading an existing tile is a real use. A FIFO would evict that tile
  // while fetching the opposite edge of the same cross-boundary request.
  private touch(k: string) {
    if (this.order.at(-1) === k) return;
    const pos=this.order.indexOf(k);
    if(pos>=0)this.order.splice(pos,1);
    this.order.push(k);
    this.prune();
  }
  private load(k: string): Promise<void> {
    let p = this.pending.get(k);
    if (p) return p;
    const ent = this.idx?.tiles[k];
    if (!ent) { this.tiles.set(k, null); return Promise.resolve(); }
    p = fetch(`${groundBase()}${k}.bin?v=${ent[1]}`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? decode(b) : null))
      .then((t) => { if(t){this.tiles.set(k,t); this.touch(k);} })
      .catch(() => { /* a failed transfer may be requested again */ })
      .finally(() => this.pending.delete(k));
    this.pending.set(k, p);
    return p;
  }
  /** 사각형에 드는 타일을 받음 */
  async ensure(x0: number, z0: number, x1: number, z1: number) {
    const ix = await this.ready;
    if (!ix) return;
    const T = ix.tile, jobs: Promise<void>[] = [];
    for (let tx = Math.floor(Math.min(x0, x1) / T); tx <= Math.floor(Math.max(x0, x1) / T); tx++)
      for (let tz = Math.floor(Math.min(z0, z1) / T); tz <= Math.floor(Math.max(z0, z1) / T); tz++) {
        const k = `${tx}_${tz}`;
        if (!this.tiles.has(k)) jobs.push(this.load(k));
        else if(this.tiles.get(k)) this.touch(k);
      }
    await Promise.all(jobs);
  }
  /** 땅 높이 (쌍선형). 타일이 아직 없으면 받기 시작하고 null */
  sample(x: number, z: number): number | null {
    let t = this.last;
    if (!t || x < t.ox || z < t.oz || x > t.ox + (t.n - 1) * t.step || z > t.oz + (t.n - 1) * t.step) {
      if (!this.idx) return null;
      const b = this.idx.bounds;
      if (x < b[0] || z < b[1] || x >= b[2] || z >= b[3]) { x = Math.min(b[2] - 0.01, Math.max(b[0], x)); z = Math.min(b[3] - 0.01, Math.max(b[1], z)); }   // 범위 밖: 가장자리 값
      const k = this.key(x, z), got = this.tiles.get(k);
      if (got === undefined) { void this.load(k); return null; }
      if (!got) return null;
      this.touch(k);
      t = this.last = got;
    }
    const fx = (x - t.ox) / t.step, fz = (z - t.oz) / t.step, L = t.n - 1;
    const i = Math.min(L - 1, Math.max(0, Math.floor(fx))), j = Math.min(L - 1, Math.max(0, Math.floor(fz))), u = fx - i, v = fz - j, k = j * t.n + i, h = t.h;
    const top = h[k] + (h[k + 1] - h[k]) * u, bot = h[k + t.n] + (h[k + t.n + 1] - h[k + t.n]) * u;
    return top + (bot - top) * v;
  }
}

/**
 * 복제 구역 땅 격자의 핵심: 격자 값이 핵심 높이(off 근처)로 평평한 덩어리 — 핵심까지 거리(m)와 가장 가까운 핵심 값.
 * 이음: 핵심 + 40 m 는 핵심 값, 40 → 240 m 동안 맨땅으로 (smoothstep)
 */
export interface ReplicaCore { x0: number; z0: number; step: number; n: number; dist: Float32Array; val: Float32Array }
export function replicaCore(g: { x0: number; z0: number; step: number; n: number; h: Float32Array }, off: number): ReplicaCore | null {
  const { n, h } = g, N = n * n;
  const flat = new Uint8Array(N);
  for (let k = 0; k < N; k++) flat[k] = Math.abs(h[k]) < 0.05 ? 1 : 0;
  // 홀로 0 을 지나는 칸은 빼고 (8 이웃 중 5 이상이 평평한 칸만)
  const core = new Uint8Array(N);
  let cnt = 0;
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const k = j * n + i;
    if (!flat[k]) continue;
    const s = flat[k - 1] + flat[k + 1] + flat[k - n] + flat[k + n] + flat[k - n - 1] + flat[k - n + 1] + flat[k + n - 1] + flat[k + n + 1];
    if (s >= 5) { core[k] = 1; cnt++; }
  }
  if (cnt < 20) return null;
  // 두 번 훑는 chamfer 거리 (가까운 핵심 칸의 값도 함께)
  const INF = 1e9, dist = new Float32Array(N), val = new Float32Array(N);
  for (let k = 0; k < N; k++) { dist[k] = core[k] ? 0 : INF; val[k] = core[k] ? h[k] + off : off; }
  const D1 = g.step, D2 = g.step * Math.SQRT2;
  const relax = (k: number, q: number, w: number) => { if (dist[q] + w < dist[k]) { dist[k] = dist[q] + w; val[k] = val[q]; } };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    if (i > 0) relax(k, k - 1, D1);
    if (j > 0) { relax(k, k - n, D1); if (i > 0) relax(k, k - n - 1, D2); if (i < n - 1) relax(k, k - n + 1, D2); }
  }
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) {
    const k = j * n + i;
    if (i < n - 1) relax(k, k + 1, D1);
    if (j < n - 1) { relax(k, k + n, D1); if (i < n - 1) relax(k, k + n + 1, D2); if (i > 0) relax(k, k + n - 1, D2); }
  }
  return { x0: g.x0, z0: g.z0, step: g.step, n, dist, val };
}
const JOIN_IN = 40, JOIN_LEN = 200;
/** 복제 핵심과 맨땅 잇기: 핵심 영향 밖이면 null */
export function joinCore(c: ReplicaCore, x: number, z: number, ground: number): number | null {
  const fx = (x - c.x0) / c.step, fz = (z - c.z0) / c.step, L = c.n - 1;
  if (fx < 0 || fz < 0 || fx > L || fz > L) return null;
  const i = Math.min(L - 1, Math.floor(fx)), j = Math.min(L - 1, Math.floor(fz)), u = fx - i, v = fz - j, k = j * c.n + i, d = c.dist;
  const dd = (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + c.n] * (1 - u) + d[k + c.n + 1] * u) * v;
  if (dd >= JOIN_IN + JOIN_LEN) return null;
  const cv = (c.val[k] * (1 - u) + c.val[k + 1] * u) * (1 - v) + (c.val[k + c.n] * (1 - u) + c.val[k + c.n + 1] * u) * v;
  const t = Math.min(1, Math.max(0, (dd - JOIN_IN) / JOIN_LEN)), s = t * t * (3 - 2 * t);
  return cv + (ground - cv) * s;
}
