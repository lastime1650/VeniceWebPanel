// P1 이식용 자동 노출 (지금 WebGL photoreal 의 화면 측광 aeMeter.ts + autoExposure 와 같은 셈):
//  본 그림(선형 HDR, 톤 매핑 전)을 32×16 칸 로그 밝기로 줄여 0.5 초마다 비동기로 읽고, 가운데·아래 가중 평균 → 목표 배율 → 로그 공간 비대칭 따라가기.
//  P2 에서 post/AutoExposure.ts (256칸 log2 히스토그램 컴퓨트, SPEC §9) 로 바뀜. 그때 이 파일은 지움.
import * as THREE from 'three/webgpu';
import { Fn, uv, vec2, vec3, vec4, float, log, max, dot } from 'three/tsl';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TextureNode = any;
import { registry } from '../core/ResourceRegistry';

export const METER_W = 32, METER_H = 16;

export class LegacyMeterExposure {
  /** Photoreal.ae / aeVid 와 같은 값 (2026-12-10·11 맞춤) */
  ae = { on: true, base: 1.27, key: 0.3, alpha: 0.31, min: 1, max: 1.25, value: 1, measured: 0, every: 0.5 };
  vid = { min: 0.8, max: 12, tauUp: 1.6, tauDown: 0.7, knee: 4, alphaDark: 0.72 };
  frameK = 0.43;
  /** 고정 노출 (A/B·기준선 비교용): null 이 아니면 그 값 */
  fixed: number | null = null;
  private rt: THREE.RenderTarget;
  private quad: THREE.QuadMesh;
  private mat: THREE.NodeMaterial;
  private buf = new Uint16Array(METER_W * METER_H * 4);
  private reading = false; private at = -1; private target = 1; private prevT: number | null = null; private first = true;
  private pos = new THREE.Vector3(1e9, 0, 0); private tmp = new THREE.Vector3();

  constructor(src: TextureNode) {
    this.rt = registry.track('exposure', 'renderTarget', new THREE.RenderTarget(METER_W, METER_H, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }));
    this.mat = registry.track('exposure', 'material', new THREE.NodeMaterial());
    this.mat.fragmentNode = Fn(() => {
      const cell = vec2(1 / METER_W, 1 / METER_H), o = uv().sub(cell.mul(0.5));
      let s = float(0) as unknown as ReturnType<typeof float>;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
        const c = src.sample(o.add(cell.mul(vec2(i + 0.5, j + 0.5)).mul(0.25))).rgb;
        s = s.add(log(max(1e-4, dot(c, vec3(0.2126, 0.7152, 0.0722))))) as typeof s;
      }
      return vec4(s.div(16), 0, 0, 1);
    })();
    this.mat.depthTest = false; this.mat.depthWrite = false;
    this.quad = new THREE.QuadMesh(this.mat);
  }

  /** 프레임마다 (그리기 뒤): 측광 판 그리고, 0.5 초마다 읽기. 돌려주는 값 = 다음 프레임에 곱할 노출 배율 */
  update(r: THREE.WebGPURenderer, camera: THREE.Camera, t: number, exposureNow: number): number {
    const a = this.ae;
    if (this.fixed != null) { a.value = this.fixed; return a.value; }
    if (!a.on) { a.value = 1; return 1; }
    camera.getWorldPosition(this.tmp);
    const jump = this.tmp.distanceTo(this.pos) > 20; this.pos.copy(this.tmp);
    if (!this.reading && (t - this.at >= a.every || jump)) {
      this.at = t; this.reading = true;
      const prev = r.getRenderTarget(); r.setRenderTarget(this.rt); this.quad.render(r); r.setRenderTarget(prev);
      const snap = this.first || jump;
      r.readRenderTargetPixelsAsync(this.rt, 0, 0, METER_W, METER_H).then((data) => {
        const d = data as unknown as Uint16Array; if (d && d.length >= this.buf.length) this.buf.set(d.subarray(0, this.buf.length));
        const [s, n] = sum(this.buf); if (n > 0) this.finish(s, n, exposureNow);
        if (snap) { a.value = this.target; this.first = false; }
      }).catch(() => { /* 장치 잃음 등 */ }).finally(() => { this.reading = false; });
    }
    const dt = Math.min(0.1, Math.max(0, t - (this.prevT ?? t))); this.prevT = t;
    if (a.value > 0 && this.target > 0) { const tau = this.target > a.value ? this.vid.tauUp : this.vid.tauDown; a.value *= Math.pow(this.target / a.value, Math.min(1, dt / tau)); }
    return a.value;
  }

  private finish(s: number, n: number, ex: number) {
    const a = this.ae, v = this.vid; a.measured = Math.exp(s / n);
    const x = (a.key * this.frameK) / Math.max(1e-4, a.measured * ex), K = v.knee;
    const m = x <= K ? Math.pow(x, a.alpha) : Math.pow(K, a.alpha) * Math.pow(x / K, v.alphaDark);
    this.target = a.base * THREE.MathUtils.clamp(m, v.min, v.max);
  }

  /** 다음 측정을 바로 그 값으로 (순간이동·찍기 전) */
  snap() { this.first = true; this.at = -1; }

  dispose() { registry.release(this.rt); registry.release(this.mat); }
}

/** 32×16 로그 밝기 → [가중 합, 가중치 합] (aeMeter.ts MeterPass.sum 과 같은 무게). WebGPU 읽기는 위가 0 줄 → y 뒤집음 */
function sum(buf: Uint16Array): [number, number] {
  let s = 0, n = 0;
  for (let yy = 0; yy < METER_H; yy++) for (let x = 0; x < METER_W; x++) {
    const v = THREE.DataUtils.fromHalfFloat(buf[(yy * METER_W + x) * 4]);
    if (!Number.isFinite(v)) continue;
    const y = METER_H - 1 - yy;   // 0 = 맨 아래 줄 (WebGL 과 같은 무게 자리)
    const u = (x + 0.5) / METER_W - 0.5, w = (y + 0.5) / METER_H - 0.38, k = Math.exp(-(u * u) / (2 * 0.32 * 0.32) - (w * w) / (2 * 0.25 * 0.25));
    s += v * k; n += k;
  }
  return [s, n];
}
