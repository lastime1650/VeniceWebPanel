// 클립맵 장부 (SPEC §6.2 갱신) — 캐스케이드마다 카메라를 따라 도는 벽돌 창, 토로이달 주소, 벽돌 단위 더럽힘·우선순위·낡은 결과 거르기, 순간이동 전체 재구성.
//  three·GPU 에 기대지 않음 (시험: scripts/render/gi-tests/ledger.test.ts). GPU 쪽(VoxelSceneClipmap)은 take() 로 일감을, complete() 로 올릴 자리를 받음.
//
//  · 세계 고정 벽돌 좌표 b (캐스케이드 복셀 / 8). 창 = origin ≤ b < origin + nb.
//  · 토로이달 자리: slot = ((b mod nb) + nb) mod nb — 창이 한 벽돌 움직이면 들어온 판(slab)만 새로 채우고 나머지는 그대로.
//  · 텍셀 = slot × 8 + 칸 (셰이더도 같은 식: texel = (voxel mod dims))
import { BRICK, type VscConfig } from '../voxel/format.ts';
import type { Rect } from '../voxel/primitives.ts';

export interface BrickJob {
  cascade: number; cell: number;
  bx: number; by: number; bz: number;
  /** 토로이달 자리 (벽돌 단위) */
  sx: number; sy: number; sz: number;
  /** 이 벽돌이 더럽혀진 판 — 끝났을 때 아직 같은지 봄 */
  version: number;
}
export type CompleteResult = 'upload' | 'upload-stale' | 'discard';

interface Casc {
  cell: number; nb: [number, number, number]; origin: [number, number, number];
  /** 자리마다: 지금 맡은 벽돌 좌표 */
  bx: Int32Array; by: Int32Array; bz: Int32Array;
  /** 자리마다: 더럽힘 판, 끝난 판, 보낸 판 (-1 = 안 보냄) */
  ver: Uint32Array; done: Uint32Array; sent: Int32Array;
  /** 마지막 더럽힌 시각 (ms, 0 = 새 자리 → 바로), 이 자리 벽돌을 한 번이라도 지었는지 */
  dirtyAt: Float64Array; built: Uint8Array;
}

export interface LedgerOpts {
  /** 카메라가 창 아래에서 차지하는 높이 비율 (0.5 = 가운데). 땅속은 거의 꽉 차서 위를 더 봄 */
  yBias?: number;
  /** 창을 옮기기 전 허용하는 중심 어긋남 (벽돌) — 경계에서 떨림 방지 */
  hysteresis?: number;
  /** 더럽혀진 벽돌을 이만큼(ms) 조용할 때까지 미룸 — 늦게 오는 자료(메시·상판·나무)가 막 지은 벽돌을 다시 짓게 하지 않게. 0 = 바로 (시험 기본) */
  settleMs?: number;
}

export class ClipmapLedger {
  readonly cascades: Casc[];
  private yBias: number; private hyst: number;
  /** 순간이동 뒤 전체 재구성 중 (로딩 가림 동안) */
  rebuilding = true;
  private cam: [number, number, number] = [0, 0, 0];
  private started = false;
  /** dirtied = 더럽힘 횟수(겹친 영역 포함, 같은 벽돌 여러 번), redone = 이미 지은 벽돌을 다시 지은 일감 수, deferred = 미룸으로 건넌 횟수 */
  stats = { dirtied: 0, taken: 0, uploaded: 0, discarded: 0, teleports: 0, redone: 0, deferred: 0 };
  settleMs: number;

  constructor(cfg: VscConfig, opts: LedgerOpts = {}) {
    this.yBias = opts.yBias ?? 0.35;
    this.hyst = opts.hysteresis ?? 0.75;
    this.settleMs = opts.settleMs ?? 0;
    this.cascades = cfg.cascades.map((c) => {
      const nb: [number, number, number] = [c.dims[0] / BRICK, c.dims[1] / BRICK, c.dims[2] / BRICK];
      if (!nb.every((n) => Number.isInteger(n) && n > 0)) throw new Error(`dims ${c.dims} not multiple of ${BRICK}`);
      const N = nb[0] * nb[1] * nb[2];
      return { cell: c.cell, nb, origin: [0, 0, 0] as [number, number, number], bx: new Int32Array(N), by: new Int32Array(N), bz: new Int32Array(N),
        ver: new Uint32Array(N), done: new Uint32Array(N), sent: new Int32Array(N).fill(-1), dirtyAt: new Float64Array(N), built: new Uint8Array(N) };
    });
  }

  static slotIndex(c: Casc, sx: number, sy: number, sz: number) { return (sz * c.nb[1] + sy) * c.nb[0] + sx; }
  static wrap(b: number, n: number) { return ((b % n) + n) % n; }
  slotOf(ci: number, bx: number, by: number, bz: number): [number, number, number] {
    const c = this.cascades[ci];
    return [ClipmapLedger.wrap(bx, c.nb[0]), ClipmapLedger.wrap(by, c.nb[1]), ClipmapLedger.wrap(bz, c.nb[2])];
  }
  /** 벽돌 좌표가 지금 창 안인가 */
  inWindow(ci: number, bx: number, by: number, bz: number) {
    const c = this.cascades[ci], o = c.origin;
    return bx >= o[0] && bx < o[0] + c.nb[0] && by >= o[1] && by < o[1] + c.nb[1] && bz >= o[2] && bz < o[2] + c.nb[2];
  }
  /** 셰이더용: 캐스케이드 창의 세계 최소 좌표 (m) */
  windowMin(ci: number): [number, number, number] {
    const c = this.cascades[ci], B = BRICK * c.cell;
    return [c.origin[0] * B, c.origin[1] * B, c.origin[2] * B];
  }

  private desired(c: Casc, x: number, y: number, z: number): [number, number, number] {
    const B = BRICK * c.cell;
    return [Math.floor(x / B - c.nb[0] / 2 + 0.5), Math.floor(y / B - c.nb[1] * this.yBias + 0.5), Math.floor(z / B - c.nb[2] / 2 + 0.5)];
  }

  /** 자리 하나를 새 벽돌에 맡기고 더럽힘 */
  private assign(c: Casc, bx: number, by: number, bz: number) {
    const i = ClipmapLedger.slotIndex(c, ClipmapLedger.wrap(bx, c.nb[0]), ClipmapLedger.wrap(by, c.nb[1]), ClipmapLedger.wrap(bz, c.nb[2]));
    c.bx[i] = bx; c.by[i] = by; c.bz[i] = bz;
    c.ver[i]++; c.sent[i] = -1; c.dirtyAt[i] = 0; c.built[i] = 0; this.stats.dirtied++;
  }
  private fill(c: Casc) {
    const o = c.origin;
    for (let z = 0; z < c.nb[2]; z++) for (let y = 0; y < c.nb[1]; y++) for (let x = 0; x < c.nb[0]; x++) this.assign(c, o[0] + x, o[1] + y, o[2] + z);
  }

  /** 매 프레임: 카메라 위치로 창을 옮김. 반환: 캐스케이드마다 옮긴 벽돌 수, 순간이동 여부 */
  update(x: number, y: number, z: number): { shifted: number[]; teleport: boolean } {
    this.cam = [x, y, z];
    const shifted = this.cascades.map(() => 0);
    if (!this.started) {
      this.started = true;
      for (const c of this.cascades) { c.origin = this.desired(c, x, y, z); this.fill(c); }
      this.rebuilding = true;
      return { shifted: this.cascades.map((c) => c.nb[0] * c.nb[1] * c.nb[2]), teleport: true };
    }
    // 순간이동: 가장 고운 캐스케이드 창 반 넘게 한 번에 옮겨야 하면 전부 다시
    const c0 = this.cascades[0], d0 = this.desired(c0, x, y, z);
    if (Math.abs(d0[0] - c0.origin[0]) > c0.nb[0] / 2 || Math.abs(d0[2] - c0.origin[2]) > c0.nb[2] / 2 || Math.abs(d0[1] - c0.origin[1]) > c0.nb[1] / 2) {
      this.teleport(x, y, z);
      return { shifted: this.cascades.map((c) => c.nb[0] * c.nb[1] * c.nb[2]), teleport: true };
    }
    this.cascades.forEach((c, ci) => {
      const B = BRICK * c.cell, o = c.origin;
      // 창 중심과 카메라 어긋남 (벽돌) — hysteresis 넘을 때만 옮김
      const want = this.desired(c, x, y, z);
      const ctr = [x / B - c.nb[0] / 2, y / B - c.nb[1] * this.yBias, z / B - c.nb[2] / 2];
      const next: [number, number, number] = [o[0], o[1], o[2]];
      for (let a = 0; a < 3; a++) if (Math.abs(ctr[a] - o[a]) > this.hyst) next[a] = want[a];
      if (next[0] === o[0] && next[1] === o[1] && next[2] === o[2]) return;
      const shift = [next[0] - o[0], next[1] - o[1], next[2] - o[2]];
      if (shift.some((s, a) => Math.abs(s) >= c.nb[a])) { c.origin = next; this.fill(c); shifted[ci] = c.nb[0] * c.nb[1] * c.nb[2]; return; }
      c.origin = next;
      // 새 창의 벽돌 중 옛 창 밖인 것만 (들어온 판)
      let n = 0;
      for (let bz = next[2]; bz < next[2] + c.nb[2]; bz++) for (let by = next[1]; by < next[1] + c.nb[1]; by++) for (let bx = next[0]; bx < next[0] + c.nb[0]; bx++) {
        if (bx >= o[0] && bx < o[0] + c.nb[0] && by >= o[1] && by < o[1] + c.nb[1] && bz >= o[2] && bz < o[2] + c.nb[2]) continue;
        this.assign(c, bx, by, bz); n++;
      }
      shifted[ci] = n;
    });
    return { shifted, teleport: false };
  }

  /** 순간이동: 모든 캐스케이드를 새 자리에 다시 (로딩 가림 동안 rebuilding = true) */
  teleport(x: number, y: number, z: number) {
    this.cam = [x, y, z];
    this.stats.teleports++;
    for (const c of this.cascades) { c.origin = this.desired(c, x, y, z); this.fill(c); }
    this.rebuilding = true;
  }

  /** 세계 범위(칸 자료가 들어오거나 나감)에 닿는 창 안 벽돌을 모든 캐스케이드에서 더럽힘 */
  markRegionDirty(rect: Rect, ylo = -Infinity, yhi = Infinity): number {
    let n = 0;
    const now = this.settleMs > 0 ? performance.now() : 0;
    this.cascades.forEach((c) => {
      const B = BRICK * c.cell, o = c.origin;
      // 앞치마 한 칸: 이웃 벽돌의 법선도 바뀜
      const pad = c.cell;
      const x0 = Math.max(o[0], Math.floor((rect[0] - pad) / B)), x1 = Math.min(o[0] + c.nb[0] - 1, Math.floor((rect[2] + pad) / B));
      const z0 = Math.max(o[2], Math.floor((rect[1] - pad) / B)), z1 = Math.min(o[2] + c.nb[2] - 1, Math.floor((rect[3] + pad) / B));
      const y0 = Math.max(o[1], Number.isFinite(ylo) ? Math.floor((ylo - pad) / B) : o[1]), y1 = Math.min(o[1] + c.nb[1] - 1, Number.isFinite(yhi) ? Math.floor((yhi + pad) / B) : o[1] + c.nb[1] - 1);
      for (let bz = z0; bz <= z1; bz++) for (let by = y0; by <= y1; by++) for (let bx = x0; bx <= x1; bx++) {
        const i = ClipmapLedger.slotIndex(c, ClipmapLedger.wrap(bx, c.nb[0]), ClipmapLedger.wrap(by, c.nb[1]), ClipmapLedger.wrap(bz, c.nb[2]));
        c.ver[i]++; c.sent[i] = -1; c.dirtyAt[i] = now; n++;
      }
    });
    this.stats.dirtied += n;
    return n;
  }

  /** 일감 최대 max 개 (우선: 카메라에 가까운 벽돌 — 거리(m)/16 + 캐스케이드 번호 × 2) */
  take(max: number): BrickJob[] {
    const cand: [number, number, number][] = [];   // [score, ci, slot]
    const [cx, cy, cz] = this.cam;
    const quiet = this.settleMs > 0 ? performance.now() - this.settleMs : Infinity;
    this.cascades.forEach((c, ci) => {
      const B = BRICK * c.cell, N = c.ver.length;
      for (let i = 0; i < N; i++) {
        if (c.ver[i] === c.done[i] || c.sent[i] === c.ver[i]) continue;
        // 같은 벽돌의 더럽힘은 판번호 하나로 합쳐짐 (한 프레임 몇 번이든 일감 하나); 막 더럽혀진 것은 조용해질 때까지 미룸
        if (c.dirtyAt[i] > quiet) { this.stats.deferred++; continue; }
        const dx = (c.bx[i] + 0.5) * B - cx, dy = (c.by[i] + 0.5) * B - cy, dz = (c.bz[i] + 0.5) * B - cz;
        // 점수 = 거리(m)/16 + 캐스케이드 × 2 (2026-12-14: 벽돌 단위 거리였을 때 같은 거리면 거친 캐스케이드가 C0 보다 앞서 주행 중 가까운 C0 가 63 % 프레임 밀림)
        cand.push([Math.sqrt(dx * dx + dy * dy * 4 + dz * dz) / 16 + ci * 2, ci, i]);
      }
    });
    // 가까운 max 개: 점수를 정수 칸(64)으로 나눠 앞 칸부터 (전체 정렬 없음 — 후보 8 천 개를 프레임마다 정렬하던 것이 주행 중 주 스레드 몫이었음, 2026-12-14). 마지막 칸만 정렬
    if (cand.length > max) {
      const NBK = 64, cnt = new Int32Array(NBK);
      for (const q of cand) cnt[Math.min(NBK - 1, Math.floor(q[0]))]++;
      let acc = 0, cut = 0;
      for (; cut < NBK; cut++) { if (acc + cnt[cut] >= max) break; acc += cnt[cut]; }
      const keep: [number, number, number][] = [], edge: [number, number, number][] = [];
      for (const q of cand) { const k = Math.min(NBK - 1, Math.floor(q[0])); if (k < cut) keep.push(q); else if (k === cut) edge.push(q); }
      edge.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < edge.length && keep.length < max; i++) keep.push(edge[i]);
      cand.length = 0; for (const q of keep) cand.push(q);
    }
    const jobs: BrickJob[] = [];
    for (const [, ci, i] of cand) {
      const c = this.cascades[ci];
      c.sent[i] = c.ver[i];
      if (c.built[i]) this.stats.redone++;
      const sx = i % c.nb[0], sy = Math.floor(i / c.nb[0]) % c.nb[1], sz = Math.floor(i / (c.nb[0] * c.nb[1]));
      jobs.push({ cascade: ci, cell: c.cell, bx: c.bx[i], by: c.by[i], bz: c.bz[i], sx, sy, sz, version: c.ver[i] });
    }
    this.stats.taken += jobs.length;
    return jobs;
  }

  /** 일감 끝: 'upload' = 올림, 'upload-stale' = 그 자리 벽돌은 같으나 그사이 다시 더럽혀짐 (올리되 다시 함), 'discard' = 창이 지나감 */
  complete(job: BrickJob): CompleteResult {
    const c = this.cascades[job.cascade];
    const i = ClipmapLedger.slotIndex(c, job.sx, job.sy, job.sz);
    if (c.bx[i] !== job.bx || c.by[i] !== job.by || c.bz[i] !== job.bz) { this.stats.discarded++; return 'discard'; }
    this.stats.uploaded++;
    c.built[i] = 1;
    if (c.ver[i] !== job.version) { if (c.sent[i] === job.version) c.sent[i] = -1; return 'upload-stale'; }
    c.done[i] = job.version; c.built[i] = 1;
    if (this.rebuilding && this.pending() === 0) this.rebuilding = false;
    return 'upload';
  }
  /** 일감이 실패하면 다시 줄에 */
  fail(job: BrickJob) {
    const c = this.cascades[job.cascade], i = ClipmapLedger.slotIndex(c, job.sx, job.sy, job.sz);
    if (c.sent[i] === job.version) c.sent[i] = -1;
  }

  /** 아직 끝나지 않은 벽돌 수 (캐스케이드 지정 가능) */
  pending(ci?: number): number {
    let n = 0;
    this.cascades.forEach((c, k) => { if (ci !== undefined && k !== ci) return; for (let i = 0; i < c.ver.length; i++) if (c.ver[i] !== c.done[i]) n++; });
    return n;
  }
  total() { return this.cascades.reduce((s, c) => s + c.ver.length, 0); }
}
