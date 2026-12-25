// 해석 복셀 공급기 (메인 스레드): 클립맵 장부 + 워커들 + 올릴 줄. GPU 쪽(VoxelSceneClipmap, B4)은 drainUploads() 로 받아 writeTexture.
//  · 렌더 루프 안에서 할당 최소 (일감 배열·메시지는 워커 왕복마다 — 프레임마다가 아님)
//  · 디버그용 CPU 거울(mirror): 캐스케이드마다 알베도·불투명도 RGBA8 전체 — 단면 보기(gi-voxel-slices)에 씀. 기본 꺼짐
import { ClipmapLedger, type BrickJob } from '../clipmap/ClipmapLedger.ts';
import { BRICK, BRICK_VOXELS, type VscConfig, type BrickData } from './format.ts';
import { finalizeSource, type GIChunkSource, type GIMesh, type Rect } from './primitives.ts';
import measured from './gi-albedo.json';

export interface BrickUpload { job: BrickJob; brick: BrickData; stale: boolean }

export interface FeederOpts {
  workers?: number;
  /** 워커마다 한 번에 보낼 벽돌 */
  batch?: number;
  /** 동시에 날아가 있는 벽돌 상한 */
  maxInflight?: number;
  mirror?: boolean;
}

/** 메시 소유 타일 (m) 과 이웃 워커에 같이 보내는 가장자리 띠 (m): 벽돌 중심 기준으로 보내므로 띠 ≥ 가장 큰 벽돌 반 + 앞치마 (C3: 32 + 8) */
// 소유 타일 48 m (2026-12-14: 200 m 였을 때 카메라 C0 창(128 m) 벽돌 2048 개가 워커 한둘에 몰려 C0 준비가 마지막 자료 뒤 17 s — 나머지 워커는 놂)
const OWN_TILE = 48, OWN_MARGIN = 40;

/** 사각형들 중 하나에 xz 상자가 닿는 삼각형만 (새 배열) */
export class GIVoxelFeeder {
  readonly ledger: ClipmapLedger;
  private workers: Worker[] = [];
  private busy: number[] = [];
  private inflight = 0;
  private uploads: BrickUpload[] = [];
  private seq = 0;
  private batch: number; private maxInflight: number;
  private sources = new Map<string, Rect>();
  /** 캐스케이드마다 [dims, RGBA8] (토로이달 자리 그대로) */
  mirror: { dims: [number, number, number]; data: Uint8Array; nf: Uint8Array }[] | null = null;
  stats = { brickMs: 0, bricks: 0, empty: 0, solid: 0, mixed: 0, lastBatchMs: 0, sourcesSent: 0, meshBytesSent: 0, meshBytesLive: 0 };
  /** 워커마다 보낼 일감 줄 (메시를 가진 워커로 벽돌을 보냄) */
  private queue: BrickJob[][] = [];
  /** 메시 묶음 열쇠 → 워커마다 보낸 바이트 (지울 때 셈) */
  private meshBytes = new Map<string, number>();

  constructor(readonly cfg: VscConfig, opts: FeederOpts = {}) {
    this.ledger = new ClipmapLedger(cfg, { settleMs: 200 });
    const n = opts.workers ?? Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
    this.batch = opts.batch ?? 16;   // 2026-12-14: 8 → 16 (주행 50 km/h 에서 벽돌 600/s 로 모자람, 워커 벽돌당 ~0.6 ms)
    this.maxInflight = opts.maxInflight ?? n * this.batch * 2;
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./voxelWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (ev) => this.onResult(i, ev.data);
      w.onerror = (e) => console.warn('gi voxel worker', e.message);
      w.postMessage({ t: 'albedo', json: measured });
      this.workers.push(w); this.busy.push(0); this.queue.push([]);
    }
    if (opts.mirror) this.mirror = cfg.cascades.map((c) => ({ dims: c.dims, data: new Uint8Array(c.dims[0] * c.dims[1] * c.dims[2] * 4), nf: new Uint8Array(c.dims[0] * c.dims[1] * c.dims[2] * 4) }));
  }

  /** 벽돌 중심이 속한 소유 타일(48 m)의 워커 — 메시는 그 워커와(가장자리 40 m 띠만) 이웃 타일 워커에만 감 */
  ownerOf(x: number, z: number) {
    const n = this.workers.length; if (n <= 1) return 0;
    const a = Math.floor(x / OWN_TILE), b = Math.floor(z / OWN_TILE);
    return (((a * 73856093) ^ (b * 19349663)) >>> 0) % n;
  }

  /** 칸 꼴 넣기·바꾸기 → 워커에 보내고 닿는 벽돌을 더럽힘.
   *  해석 꼴(작음)은 모든 워커에 복사, 메시(큼)는 소유 워커에 넘김(transfer) + 이웃 소유 타일 워커에 가장자리 띠만 — 워커마다 전체 사본을 두던 것(2026-12-14 페이지 메모리로 죽음)을 없앰 */
  setSource(src: GIChunkSource) { const g = this.setSourceSteps(src); while (!g.next().done) { /* 한 번에 */ } }
  /** 시간 나눔 판 (어댑터 메시 훑기가 yield* 로 씀): 범위 계산·삼각형 나누기 사이에 2 만 삼각형마다 yield (2026-12-14: 지역 하나 나누기가 한 프레임에 몇 ms) */
  *setSourceSteps(src: GIChunkSource): Generator<void, void> {
    // 범위는 여기서 셈 (전에는 워커 안에서만 셈 → 여기 bounds 가 [0,0,0,0] 이라 메시·상판·거친 땅이 들어와도 이미 지은 벽돌을 다시 짓지 않았음)
    finalizeSource(src);
    yield;
    const meshes = src.meshes ?? [];
    const old = this.sources.get(src.key);
    if (old) this.ledger.markRegionDirty(old);
    this.dropMeshBytes(src.key);
    if (!meshes.length || this.workers.length <= 1) {
      for (const w of this.workers) w.postMessage({ t: 'set', src });
      if (meshes.length) this.addMeshBytes(src.key, meshes.reduce((a, m) => a + m.tris.byteLength, 0) * this.workers.length);
    } else {
      const base: GIChunkSource = { ...src, meshes: [] };
      // 타일 돌기는 가장 큰 창 안으로 자름 (반경 수 km 메시 하나로 수억 번 돌아 주 스레드가 몇 분 멈춤 — 2026-12-14 단면 실행)
      const W = this.outerRect(), sb = src.bounds, M = OWN_MARGIN;
      const b: Rect = [Math.max(sb[0], W[0]), Math.max(sb[1], W[1]), Math.min(sb[2], W[2]), Math.min(sb[3], W[3])];
      // 삼각형마다: 상자(+띠 M)가 닿는 소유 타일들의 워커에 (한 번 돎, 보통 타일 1–4 개)
      let bytes = 0;
      const nW = this.workers.length, parts: GIMesh[][] = this.workers.map(() => []), tr: ArrayBuffer[][] = this.workers.map(() => []);
      for (const m of meshes) {
        const t = m.tris, outs = this.workers.map(() => new Float32Array(t.length)), o = new Int32Array(nW);
        const hit = new Uint8Array(nW);
        for (let i = 0; i + 8 < t.length; i += 9) {
          if (i && i % 180000 === 0) yield;
          const x0 = Math.min(t[i], t[i + 3], t[i + 6]), x1 = Math.max(t[i], t[i + 3], t[i + 6]), z0 = Math.min(t[i + 2], t[i + 5], t[i + 8]), z1 = Math.max(t[i + 2], t[i + 5], t[i + 8]);
          if (x1 < b[0] - M || x0 > b[2] + M || z1 < b[1] - M || z0 > b[3] + M) continue;
          hit.fill(0);
          const a0 = Math.floor((Math.max(x0, b[0] - M) - M) / OWN_TILE), a1 = Math.floor((Math.min(x1, b[2] + M) + M) / OWN_TILE);
          const c0 = Math.floor((Math.max(z0, b[1] - M) - M) / OWN_TILE), c1 = Math.floor((Math.min(z1, b[3] + M) + M) / OWN_TILE);
          for (let ta = a0; ta <= a1; ta++) for (let tc = c0; tc <= c1; tc++) hit[this.ownerOf((ta + 0.5) * OWN_TILE, (tc + 0.5) * OWN_TILE)] = 1;
          for (let w = 0; w < nW; w++) if (hit[w]) { outs[w].set(t.subarray(i, i + 9), o[w]); o[w] += 9; }
        }
        for (let w = 0; w < nW; w++) if (o[w]) { const tt = o[w] === t.length ? outs[w] : outs[w].slice(0, o[w]); parts[w].push({ ...m, tris: tt, box: undefined, bins: undefined, ny: undefined }); tr[w].push(tt.buffer as ArrayBuffer); bytes += tt.byteLength; }
      }
      this.workers.forEach((w, wi) => { w.postMessage({ t: 'set', src: { ...base, meshes: parts[wi] } }, tr[wi]); });
      this.addMeshBytes(src.key, bytes);
    }
    this.sources.set(src.key, src.bounds);
    this.ledger.markRegionDirty(src.bounds);
    this.stats.sourcesSent++;
    // 도착 기록 (준비 시간 = 창 안 마지막 월드 자료 도착부터, SPEC §14.3) — 측정 도구가 읽고 비움
    if (this.arrivals.length < 4096) this.arrivals.push(src.bounds);
  }
  /** 가장 거친 캐스케이드 창 (xz, m) */
  private outerRect(): Rect {
    const ci = this.cfg.cascades.length - 1, o = this.ledger.windowMin(ci), c = this.cfg.cascades[ci];
    return [o[0], o[2], o[0] + c.dims[0] * c.cell, o[2] + c.dims[2] * c.cell];
  }
  private addMeshBytes(key: string, n: number) { if (!n) return; this.meshBytes.set(key, n); this.stats.meshBytesSent += n; this.stats.meshBytesLive += n; }
  private dropMeshBytes(key: string) { const n = this.meshBytes.get(key); if (n) { this.stats.meshBytesLive -= n; this.meshBytes.delete(key); } }
  deleteSource(key: string) {
    const b = this.sources.get(key);
    if (!b) return;
    for (const w of this.workers) w.postMessage({ t: 'del', key });
    this.sources.delete(key);
    this.dropMeshBytes(key);
    this.ledger.markRegionDirty(b);
  }
  hasSource(key: string) { return this.sources.has(key); }
  /** 이번 측정 뒤 도착한 원천 영역 (xz Rect) */
  readonly arrivals: Rect[] = [];

  /** 매 프레임: 장부에서 일감을 꺼내 벽돌 중심의 소유 워커 줄에 넣고, 쉬는 워커에 묶음으로 보냄 */
  update(x: number, y: number, z: number) {
    this.ledger.update(x, y, z);
    const n = this.workers.length;
    let queued = 0; for (const q of this.queue) queued += q.length;
    if (this.inflight + queued < this.maxInflight) {
      for (const job of this.ledger.take(this.maxInflight - this.inflight - queued)) {
        const B = BRICK * job.cell;
        this.queue[n > 1 ? this.ownerOf((job.bx + 0.5) * B, (job.bz + 0.5) * B) : 0].push(job);
      }
    }
    for (let i = 0; i < n; i++) {
      if (this.busy[i] >= 2 || !this.queue[i].length) continue;
      const jobs = this.queue[i].splice(0, this.batch);
      this.busy[i]++; this.inflight += jobs.length;
      this.workers[i].postMessage({ t: 'jobs', id: ++this.seq, jobs });
    }
  }

  private onResult(wi: number, m: { t: string; out: { job: BrickJob; brick: BrickData }[]; ms: number }) {
    if (m.t !== 'bricks') return;
    this.busy[wi]--; this.inflight -= m.out.length;
    this.stats.lastBatchMs = m.ms; this.stats.brickMs += m.ms; this.stats.bricks += m.out.length;
    for (const { job, brick } of m.out) {
      this.stats[brick.kind]++;
      const r = this.ledger.complete(job);
      if (r === 'discard') continue;
      if (this.mirror) this.writeMirror(job, brick);
      this.uploads.push({ job, brick, stale: r === 'upload-stale' });
    }
  }

  /** GPU 쪽이 프레임마다 최대 n 개 가져감 (프레임 예산 나눔) */
  drainUploads(n: number): BrickUpload[] { return this.uploads.splice(0, n); }
  get queued() { return this.uploads.length; }

  private writeMirror(job: BrickJob, b: BrickData) {
    const M = this.mirror![job.cascade], [dx, dy] = M.dims;
    for (let z = 0; z < BRICK; z++) for (let y = 0; y < BRICK; y++) for (let x = 0; x < BRICK; x++) {
      const v = (z * BRICK + y) * BRICK + x;
      const t = (((job.sz * BRICK + z) * dy + job.sy * BRICK + y) * dx + job.sx * BRICK + x) * 4;
      for (let c = 0; c < 4; c++) {
        M.data[t + c] = b.kind === 'empty' ? 0 : b.kind === 'solid' ? b.fill![c] : b.albedoOpacity![v * 4 + c];
        M.nf[t + c] = b.kind === 'empty' ? 0 : b.kind === 'solid' ? b.fill![4 + c] : b.normalFlags![v * 4 + c];
      }
    }
  }

  progress() { return { pending: this.ledger.pending(), total: this.ledger.total(), inflight: this.inflight + this.queue.reduce((a, q) => a + q.length, 0), queued: this.uploads.length, rebuilding: this.ledger.rebuilding, sources: this.sources.size }; }

  dispose() { for (const w of this.workers) w.terminate(); this.workers = []; this.uploads = []; this.mirror = null; }
}

export { BRICK_VOXELS };
