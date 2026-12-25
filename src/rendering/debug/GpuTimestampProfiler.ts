// GPU 시간 계측 (SPEC §4 debug/GpuTimestampProfiler, §13 gpuTimings): WebGPU timestamp-query.
//  렌더러를 trackTimestamp: true 로 만들고, 프레임마다 resolveTimestampsAsync('render'|'compute') 결과(ms)를 고리 버퍼에 쌓음.
//  패스별: three 의 질의 풀이 렌더 문맥(uid)별 시간을 갖고 있음 → 이름표(label) 를 붙인 문맥만 따로 셈.
//  기능이 없으면(브라우저 플래그·WebGL2 백엔드) supported = false 이고 cpu 시간만.
import type * as THREE from 'three/webgpu';

const N = 240;

export class GpuTimestampProfiler {
  supported = false;
  private ring = { gpu: new Float32Array(N), compute: new Float32Array(N), cpu: new Float32Array(N) };
  private i = 0; private n = 0; private busy = false;
  /** 마지막 프레임 값 (HUD·측정 도구) */
  last = { gpu: -1, compute: -1, cpu: -1 };
  /** 패스별 (uid → ms), 마지막으로 읽은 것 */
  passes: Record<string, number> = {};

  constructor(private renderer: THREE.WebGPURenderer) {}

  /** init() 뒤에 부름 */
  probe() {
    const be = (this.renderer as unknown as { backend: { trackTimestamp?: boolean; isWebGPUBackend?: boolean } }).backend;
    this.supported = !!be?.trackTimestamp;
  }

  /** 프레임 끝에 (그리기 제출 뒤). 앞 읽기가 안 끝났으면 이번은 건너뜀 → 질의 풀이 넘치지 않음 */
  endFrame(cpuMs: number) {
    const k = this.i; this.i = (this.i + 1) % N; this.n = Math.min(N, this.n + 1);
    this.ring.cpu[k] = cpuMs; this.last.cpu = cpuMs;
    this.ring.gpu[k] = this.last.gpu; this.ring.compute[k] = this.last.compute;
    if (!this.supported || this.busy) return;
    this.busy = true;
    const r = this.renderer as unknown as { resolveTimestampsAsync(t: string): Promise<number | undefined>; backend: { timestampQueryPool?: Record<string, { timestamps?: Map<string | number, number> } | undefined> } };
    Promise.all([r.resolveTimestampsAsync('render'), r.resolveTimestampsAsync('compute')]).then(([g, c]) => {
      if (typeof g === 'number') this.last.gpu = g;
      if (typeof c === 'number') this.last.compute = c;
      const pool = r.backend.timestampQueryPool?.render;
      if (pool?.timestamps) { const p: Record<string, number> = {}; for (const [uid, ms] of pool.timestamps) p[String(uid)] = +ms.toFixed(3); this.passes = p; }
    }).catch(() => { /* 장치 잃음 */ }).finally(() => { this.busy = false; });
  }

  /** 분포 (최근 N 프레임) */
  stats() {
    const q = (a: Float32Array) => { const v = Array.from(a.slice(0, this.n)).filter((x) => x >= 0).sort((x, y) => x - y); if (!v.length) return null; const at = (f: number) => +v[Math.min(v.length - 1, Math.floor(v.length * f))].toFixed(2); return { p50: at(0.5), p95: at(0.95), max: at(1), mean: +(v.reduce((s, x) => s + x, 0) / v.length).toFixed(2) }; };
    return { supported: this.supported, frames: this.n, gpu: q(this.ring.gpu), compute: q(this.ring.compute), cpu: q(this.ring.cpu), passes: this.passes };
  }

  /** JSON 덤프 (§13 gpuTimings) */
  dump() { return JSON.stringify({ at: new Date().toISOString(), ...this.stats() }); }
}
