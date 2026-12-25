// 히스토그램 자동 노출 (SPEC §9, P2): 선형 HDR 의 log2 휘도 256칸 히스토그램 (컴퓨트, 원자 더하기)
//  → 하위 10%·상위 5% 잘라 평균 log2 휘도 → 목표 노출 = key / 평균 → 비대칭 적응 (어두워짐 τ 2.2 s, 밝아짐 τ 0.8 s).
//  모두 GPU 안 (읽기 지연 없음): 노출 값은 저장 버퍼 1칸 → 그래프가 renderOutput 앞에서 HDR 에 곱함 (renderer.toneMappingExposure = 1).
//  WebGPU 백엔드 전용 (컴퓨트·원자). WebGL2 대체 백엔드는 LegacyMeterExposure 를 씀.
import * as THREE from 'three/webgpu';
import { Fn, uniform, instanceIndex, float, int, uint, vec2, vec3, ivec2, dot, log2, exp2, clamp, max, floor, atomicAdd, atomicStore, atomicLoad, storage, textureLoad, Loop, If, select, exp } from 'three/tsl';
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TextureNode = any;
import { registry } from '../core/ResourceRegistry';

type N = Node;
export const BINS = 256;
/** 측광 표본 격자 (화면을 이만큼으로 고르게 표본) */
const GW = 128, GH = 72;

export class AutoExposure {
  /** EV 범위 (log2 휘도, SPEC §9: −8…+4), 밤은 넓힘 */
  readonly uMinLog = uniform(-8);
  readonly uMaxLog = uniform(4);
  readonly uLowCut = uniform(0.10);
  readonly uHighCut = uniform(0.05);
  /** 장면 기준 (중간 회색 key): 사진 맞춤 전 시작값 0.18 — P2 맞춤에서 근거와 함께 바꿈 */
  readonly uKey = uniform(0.18);
  readonly uTauDark = uniform(2.2);
  readonly uTauBright = uniform(0.8);
  readonly uDt = uniform(1 / 30);
  /** 노출 배율 범위 (밤 aeMin 0.25, aeMax 6 계승) */
  readonly uMinExp = uniform(0.05);
  readonly uMaxExp = uniform(64);
  /** 고정 노출 (A/B): > 0 이면 그 값 */
  readonly uFixed = uniform(0);
  private hist: THREE.StorageBufferAttribute;
  private expo: THREE.StorageBufferAttribute;
  private cClear: N; private cHist: N; private cAvg: N;
  /** 그래프가 HDR 에 곱하는 노출 노드 */
  readonly exposureNode: N;
  private first = true;

  constructor(src: TextureNode) {
    this.hist = registry.track('exposure', 'storageBuffer', new THREE.StorageBufferAttribute(new Uint32Array(BINS), 1));
    this.expo = registry.track('exposure', 'storageBuffer', new THREE.StorageBufferAttribute(new Float32Array(4).fill(1), 1));
    const hist = storage(this.hist, 'uint', BINS).toAtomic();
    const expo = storage(this.expo, 'float', 4);
    this.exposureNode = expo.element(0) as unknown as N;

    this.cClear = Fn(() => { atomicStore(hist.element(instanceIndex), uint(0)); })().compute(BINS) as unknown as N;
    this.cHist = Fn(() => {
      const i = instanceIndex, x = i.mod(GW), y = i.div(GW);
      const size = (src as unknown as { size(l?: number): N }).size?.(0) as unknown as { x: N; y: N } | undefined;
      const sw = size ? float(size.x) : float(1280), shh = size ? float(size.y) : float(720);
      const px = ivec2(int(float(x).add(0.5).div(GW).mul(sw)), int(float(y).add(0.5).div(GH).mul(shh)));
      const c = (textureLoad(src as never, px) as unknown as { rgb: N }).rgb;
      const lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      const t = clamp(log2(max(lum, 1e-6)).sub(this.uMinLog).div(this.uMaxLog.sub(this.uMinLog)), 0, 0.9999);
      atomicAdd(hist.element(uint(floor(t.mul(BINS)))), uint(1));
    })().compute(GW * GH) as unknown as N;
    this.cAvg = Fn(() => {
      const total = float(GW * GH);
      const lo = total.mul(this.uLowCut), hi = total.mul(float(1).sub(this.uHighCut));
      const acc = float(0).toVar(), sum = float(0).toVar(), w = float(0).toVar();
      Loop(BINS, ({ i }: { i: N }) => {
        const n = float(atomicLoad(hist.element(i)));
        // 이 칸이 [lo, hi] 와 겹치는 몫만
        const a = max(acc, lo), b = clamp(acc.add(n), lo, hi);
        const k = max(b.sub(a), 0);
        const center = float(i).add(0.5).div(BINS).mul(this.uMaxLog.sub(this.uMinLog)).add(this.uMinLog);
        sum.addAssign(center.mul(k)); w.addAssign(k); acc.addAssign(n);
      });
      const avgLog = select(w.greaterThan(0), sum.div(w), float(-2));
      const target = clamp(this.uKey.div(exp2(avgLog)), this.uMinExp, this.uMaxExp);
      const cur = expo.element(0);
      // 로그 공간 지수 따라가기: 목표보다 어두우면(노출을 올려야) 밝아짐 τ... 이름은 '화면이' 기준: 노출 내림 = 화면이 어두워짐 τ 2.2 s
      const tau = select(target.lessThan(cur), this.uTauDark, this.uTauBright);
      const k = float(1).sub(exp(this.uDt.negate().div(tau)));
      const next = exp2(log2(max(cur, 1e-6)).add(log2(target).sub(log2(max(cur, 1e-6))).mul(k)));
      expo.element(0).assign(select(this.uFixed.greaterThan(0), this.uFixed, select(expo.element(1).greaterThan(0.5), target, next)));
      expo.element(1).assign(0);   // 1 = 다음 한 번은 바로 목표로 (순간이동·처음)
      expo.element(2).assign(avgLog);
    })().compute(1) as unknown as N;
  }

  /** 순간이동·처음: 다음 측정은 적응 없이 바로 */
  snap() { this.first = true; }

  /** 그리기 뒤 (HDR 출력이 준비된 뒤). dt 초 */
  update(r: THREE.WebGPURenderer, dt: number) {
    this.uDt.value = Math.min(0.25, Math.max(0, dt));
    if (this.first) { (this.expo.array as Float32Array)[1] = 1; this.expo.needsUpdate = true; this.first = false; }
    r.compute(this.cClear as never); r.compute(this.cHist as never); r.compute(this.cAvg as never);
  }

  dispose() { registry.releaseOwner('exposure'); }
}

export const _u = [vec2, If];
