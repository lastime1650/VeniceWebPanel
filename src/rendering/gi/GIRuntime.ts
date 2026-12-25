// 서울 전역 월드 공간 GI 실행기 (P3): 장면에 붙이는 한 덩어리 — render-core 가 ?renderer=webgpu 에서 만들고 프레임마다 update(camera)
//  흐름: 월드 칸 이벤트 → 해석/메시 꼴(워커) → 클립맵 장부 → 벽돌 올리기(프레임 예산) → SVF 줄(빠른 16 → 전체 128 광선, 광선 예산) → GILight
//  · 세기 배율 없음 (INV-7). 시간·날씨 = setSkySH(), 디버그 = uniform (INV-4). dispose() 로 모든 GPU 자원 반환 (INV-5)
//  · 칸 사다리(SPEC §11): L0–L3 VSC 4단 1 m, L4 3단 2 m, L5–L7 2단, L8–L9 = GIFallback (여기선 끔)
import { W, type N } from './gpu/tsl';
import { GIVoxelFeeder } from './voxel/GIVoxelFeeder';
import { SeoulGIAdapter } from './world/seoulAdapter';
import { VoxelGPU } from './gpu/VoxelGPU';
import { SkyVisibility } from './gpu/SkyVisibility';
import { GIField, GILight, registerGILight } from './gpu/GILight';
import { vscForTier, BRICK } from './voxel/format';
import { SKY, type SH9 } from './sky/skySH';
import { ProbeCascades } from './gpu/ProbeCascades';
import { ProbeScheduler } from './gpu/ProbeScheduler';

/** SPEC §6.6 프레임당 DDGI 광선 예산 (칸별; L7 부터 동결 = 0) */
export const DDGI_RAYS_PER_FRAME = [196e3, 196e3, 98e3, 98e3, 49e3, 12e3, 12e3, 0, 0, 0];

/** SPEC §6.5 프레임당 SVF 광선 예산 (칸별) */
export const SVF_RAYS_PER_FRAME = [128e3, 128e3, 96e3, 96e3, 48e3, 16e3, 16e3, 16e3, 0, 0];
/** 프레임당 벽돌 올리기 상한 */
const UPLOADS_PER_FRAME = [32, 32, 24, 24, 16, 8, 8, 8, 0, 0];
const QUICK = 16, FULL = 128;

interface SvfEntry { cascade: number; sx: number; sy: number; sz: number; bx: number; by: number; bz: number; stage: 0 | 1 | 2; empty: boolean }

export class GIRuntime {
  readonly level: number;
  readonly feeder: GIVoxelFeeder;
  readonly adapter: SeoulGIAdapter;
  readonly gpu: VoxelGPU;
  readonly svf: SkyVisibility;
  readonly field: GIField;
  readonly light: GILight;
  readonly probes: ProbeCascades | null;
  private sched: ProbeScheduler | null;
  private queue = new Map<number, SvfEntry>();   // 자리 키 → 일감
  stats = { uploads: 0, svfQuick: 0, svfFull: 0, frames: 0, lastUpdateMs: 0 };

  constructor(private renderer: N, private scene: N, world: unknown, level = 2) {
    const cfg = vscForTier(level);
    if (!cfg) throw new Error(`GI level ${level}: GIFallback (SPEC §6.12)`);
    this.level = level;
    registerGILight(renderer);
    this.feeder = new GIVoxelFeeder(cfg);
    this.adapter = new SeoulGIAdapter(world as never, this.feeder);
    this.adapter.attach();
    this.gpu = new VoxelGPU(cfg, UPLOADS_PER_FRAME[level]);
    this.svf = new SkyVisibility(this.gpu, 8);
    this.field = new GIField(this.gpu);
    this.field.setSkySH(SKY.cieOvercast());
    this.light = new GILight(this.field);
    scene.add(this.light as never);
    // DDGI (P4): 칸 L0–L6. 광선 수 L0 96, 그 밖 64 (SPEC §6.6)
    if (DDGI_RAYS_PER_FRAME[level] > 0) {
      // 칸 사다리 (SPEC §6.6·§12, 2026-12-14 승인): L0–1 4 캐스케이드, L2–3 3, L4 2 (격자 24×8×24), L5–6 1 (24×8×24, 바깥은 SVF 하늘빛만)
      const grid: [number, number, number] | undefined = level >= 4 ? [24, 8, 24] : undefined;
      this.probes = new ProbeCascades(this.gpu, this.field, { rays: level === 0 ? 96 : 64, maxPerFrame: level >= 5 ? 256 : 2048, cascades: level <= 1 ? 4 : level <= 3 ? 3 : level === 4 ? 2 : 1, grid });
      this.sched = new ProbeScheduler(this.probes);
      this.field.probes = this.probes;
    } else { this.probes = null; this.sched = null; }
  }

  setSkySH(sh: SH9) { this.field.setSkySH(sh); }
  /** 해 방향(세계, 해 쪽)과 법선 조도 (DDGI 맞은 점 직접광용 — 장면 DirectionalLight 와 같은 값) */
  setSun(dir: { x: number; y: number; z: number }, irradiance: [number, number, number]) {
    if (!this.probes) return;
    this.probes.sunDir.value.set(dir.x, dir.y, dir.z).normalize();
    this.probes.sunE.value.set(irradiance[0], irradiance[1], irradiance[2]);
  }
  setEnabled(on: boolean) { this.field.enabled.value = on ? 1 : 0; }

  private slotKey(c: number, sx: number, sy: number, sz: number) { const [a, b] = this.gpu.nb; return ((c * this.gpu.nb[2] + sz) * b + sy) * a + sx; }

  update(cam: { position: { x: number; y: number; z: number } }) {
    const t0 = performance.now();
    const p = cam.position;
    this.adapter.update(p.x, p.z);
    this.feeder.update(p.x, p.y, p.z);
    const L = this.feeder.ledger;
    this.gpu.setWindows((c) => L.windowMin(c));
    // 1) 벽돌 올리기
    const ups = this.feeder.drainUploads(this.gpu.maxPerFrame);
    if (ups.length) {
      this.gpu.upload(this.renderer, ups);
      this.stats.uploads += ups.length;
      const [nbx, nby, nbz] = this.gpu.nb;
      for (const u of ups) {
        const j = u.job;
        this.queue.set(this.slotKey(j.cascade, j.sx, j.sy, j.sz), { cascade: j.cascade, sx: j.sx, sy: j.sy, sz: j.sz, bx: j.bx, by: j.by, bz: j.bz, stage: 0, empty: u.brick.kind === 'empty' });
        // 이웃 벽돌의 하늘 보임도 바뀜 → 끝난 것은 전체 판으로 다시
        for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy && !dz) continue;
          const bx = j.bx + dx, by = j.by + dy, bz = j.bz + dz;
          if (!L.inWindow(j.cascade, bx, by, bz)) continue;
          const sx = ((bx % nbx) + nbx) % nbx, sy = ((by % nby) + nby) % nby, sz = ((bz % nbz) + nbz) % nbz;
          const k = this.slotKey(j.cascade, sx, sy, sz), e = this.queue.get(k);
          if (e && e.bx === bx && e.by === by && e.bz === bz && e.stage === 2 && !e.empty) e.stage = 1;
        }
      }
    }
    // 2) SVF: 광선 예산 안에서 — 빠른 판(가까운 것부터) 먼저, 없으면 전체 판
    const budget = SVF_RAYS_PER_FRAME[this.level];
    const todo: SvfEntry[] = [];
    for (const e of this.queue.values()) if (e.stage < 2) todo.push(e);
    if (todo.length && budget > 0) {
      const B = BRICK;
      const dist = (e: SvfEntry) => { const c = this.gpu.cells[e.cascade] * B; return Math.hypot((e.bx + 0.5) * c - p.x, ((e.by + 0.5) * c - p.y) * 2, (e.bz + 0.5) * c - p.z) / c + e.cascade * 1.5; };
      const quick = todo.filter((e) => e.stage === 0);
      if (quick.length) {
        quick.sort((a, b) => dist(a) - dist(b));
        const n = Math.max(1, Math.min(this.svf.maxBricks, Math.floor(budget / (512 * QUICK))));
        const pick = quick.slice(0, n);
        this.svf.run(this.renderer, pick, QUICK);
        for (const e of pick) e.stage = e.empty ? 2 : 1;
        this.stats.svfQuick += pick.length;
      } else {
        todo.sort((a, b) => dist(a) - dist(b));
        const n = Math.max(1, Math.min(this.svf.maxBricks, Math.floor(budget / (512 * FULL))));
        const pick = todo.slice(0, n);
        this.svf.run(this.renderer, pick, FULL);
        for (const e of pick) e.stage = 2;
        this.stats.svfFull += pick.length;
      }
    }
    // 3) DDGI: SVF 가 어느 정도 찬 뒤 (빠른 판 남은 것 없음)
    if (this.probes && this.sched) {
      let quickLeft = 0; for (const e of this.queue.values()) if (e.stage === 0) quickLeft++;
      if (quickLeft === 0) this.probes.run(this.renderer, this.sched.update(p, DDGI_RAYS_PER_FRAME[this.level]));
    }
    this.stats.frames++;
    this.stats.lastUpdateMs = performance.now() - t0;
  }

  progress() {
    let q = 0, f = 0, d = 0;
    for (const e of this.queue.values()) { if (e.stage === 0) q++; else if (e.stage === 1) f++; else d++; }
    return { ...this.feeder.progress(), svfQuickPending: q, svfFullPending: f, svfDone: d, gpuMB: Math.round((this.gpu.bytes() + (this.probes?.bytes() ?? 0)) / 1e6), probeUpdates: this.probes?.stats.probes ?? 0 };
  }

  dispose() {
    this.scene.remove(this.light as never);
    this.adapter.detach();
    this.feeder.dispose();
    this.svf.dispose();
    this.probes?.dispose();
    this.gpu.dispose();
    this.queue.clear();
  }
}

export { W };
