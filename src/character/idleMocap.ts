// 실제 사람의 "가만히 서 있기" (VRM Full-Duplex) — 듣거나 기다릴 때의 미세한 몸 움직임을 모션캡처에서
//  손으로 만든 흔들림(사인 잡음)은 아무리 섞어도 규칙적으로 보인다. 실제 사람은 숨을 쉬고, 몸통이 미세하게
//  흔들리고 비틀린다. CMU 모션캡처의 "기다리기·서 있기" 촬영들에서 그 움직임만 뽑아 캐릭터의 자세 위에 더한다.
//  · 몸통만 (척추·가슴·윗가슴). 골반의 움직임은 척추로 옮겨 담음 — 골반·다리를 돌리면 발이 미끄러지거나
//    무릎이 반대로 꺾일 수 있음 (다리·짝다리는 behavior.ts의 손으로 만든 체중 이동이 맡음)
//  · 고역 통과: 각 순간의 자세를 "앞뒤 2초 평균 자세"와 비교 → 몸을 돌리거나 자세를 바꾸는 큰 움직임은 빠지고
//    숨·흔들림 같은 미세한 움직임만 남음. 그래도 큰 값은 부드럽게 눌러 줌 (딱 자르지 않음)
//  · 미리 20Hz 표로 계산해 둠 (매 프레임 계산·메모리 할당 없음). 끝에 닿으면 거꾸로 재생 (반복 이음매 없음)
//  · 20~40초마다 다른 촬영으로 2초에 걸쳐 바꿈 (같은 움직임 반복 방지)
//  출처: CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu) — 화면 하단 표기에 이미 포함
import * as THREE from 'three';
import { loadLibClip, sampleLib, type LibClip } from './actionLib';

const CLIPS = ['cmu/137_28', 'cmu/111_28', 'cmu/140_06', 'cmu/141_20', 'cmu/137_23'];
/** 읽는 관절 → 더하는 관절 (골반은 척추로 절반만) */
const READ = ['hips', 'spine', 'chest', 'upperChest'] as const;
const OUT = ['spine', 'chest', 'upperChest'] as const;
const HZ = 20;
const WIN = 2; // 고역 통과 창 (초)
const SOFT = [3.5, 3, 2.5]; // 관절별 부드러운 한계 (도)
const D2R = Math.PI / 180;

interface Src { tab: Float32Array; n: number; t: number; dir: 1 | -1 }

/** 부드러운 한계: 작은 값은 그대로, 큰 값은 L 근처로 서서히 눌림 */
const soft = (v: number, L: number) => L * Math.tanh(v / L);

export class IdleMocap {
  ready = false;
  private srcs: Src[] = [];
  private cur = -1;
  private prev = -1;
  private fade = 1;
  private switchIn = 25;

  async load() {
    const got = await Promise.all(CLIPS.map((f) => loadLibClip(f).catch(() => null)));
    for (const clip of got) {
      if (!clip || clip.dur < 8) continue;
      const tab = this.build(clip);
      const n = tab.length / (OUT.length * 3);
      if (n > HZ * 4) this.srcs.push({ tab, n, t: Math.random() * (n - 1), dir: Math.random() < 0.5 ? 1 : -1 });
    }
    if (this.srcs.length) { this.cur = Math.floor(Math.random() * this.srcs.length); this.ready = true; }
  }

  /** 20Hz 표: [프레임][OUT 관절][x,y,z] (도) — 앞뒤 WIN초 평균 자세 대비 벗어난 정도 */
  private build(c: LibClip): Float32Array {
    const n = Math.floor(c.dur * HZ);
    const m = new Map<string, THREE.Quaternion>();
    // 1) 관절별 쿼터니언 (부호를 이웃과 맞춤)
    const qs = READ.map(() => new Float32Array(n * 4));
    const last = READ.map(() => new THREE.Quaternion());
    for (let f = 0; f < n; f++) {
      sampleLib(c, f / HZ, false, m);
      READ.forEach((b, j) => {
        const q = m.get(b);
        const a = qs[j];
        if (!q) { a[f * 4 + 3] = 1; return; }
        const p = last[j];
        const s = f > 0 && p.x * q.x + p.y * q.y + p.z * q.z + p.w * q.w < 0 ? -1 : 1;
        a[f * 4] = q.x * s; a[f * 4 + 1] = q.y * s; a[f * 4 + 2] = q.z * s; a[f * 4 + 3] = q.w * s;
        p.set(a[f * 4], a[f * 4 + 1], a[f * 4 + 2], a[f * 4 + 3]);
      });
    }
    // 2) 앞뒤 평균 (누적합) → 평균 대비 회전 → 오일러(도)
    const half = Math.round((WIN * HZ) / 2);
    const raw = READ.map(() => new Float32Array(n * 3));
    const mean = new THREE.Quaternion(), q = new THREE.Quaternion(), e = new THREE.Euler();
    READ.forEach((_, j) => {
      const a = qs[j];
      const cs = new Float64Array((n + 1) * 4);
      for (let f = 0; f < n; f++) for (let k = 0; k < 4; k++) cs[(f + 1) * 4 + k] = cs[f * 4 + k] + a[f * 4 + k];
      for (let f = 0; f < n; f++) {
        const lo = Math.max(0, f - half), hi = Math.min(n, f + half + 1);
        mean.set(cs[hi * 4] - cs[lo * 4], cs[hi * 4 + 1] - cs[lo * 4 + 1], cs[hi * 4 + 2] - cs[lo * 4 + 2], cs[hi * 4 + 3] - cs[lo * 4 + 3]).normalize();
        q.set(a[f * 4], a[f * 4 + 1], a[f * 4 + 2], a[f * 4 + 3]);
        q.premultiply(mean.invert());
        e.setFromQuaternion(q, 'XYZ');
        raw[j][f * 3] = e.x / D2R; raw[j][f * 3 + 1] = e.y / D2R; raw[j][f * 3 + 2] = e.z / D2R;
      }
    });
    // 3) 골반은 척추로 절반 → 튀는 프레임 제거(5프레임 중앙값) → 잔떨림 제거(0.25초 평균) → 부드러운 한계
    const out = new Float32Array(n * OUT.length * 3);
    const ch = new Float32Array(n), med = new Float32Array(n), w5 = [0, 0, 0, 0, 0];
    for (let o = 0; o < OUT.length; o++) {
      for (let k = 0; k < 3; k++) {
        for (let f = 0; f < n; f++) ch[f] = raw[o + 1][f * 3 + k] + (o === 0 ? 0.5 * raw[0][f * 3 + k] : 0);
        for (let f = 0; f < n; f++) {
          for (let d = -2; d <= 2; d++) w5[d + 2] = ch[Math.min(n - 1, Math.max(0, f + d))];
          w5.sort((a, b) => a - b);
          med[f] = w5[2];
        }
        for (let f = 0; f < n; f++) {
          let s = 0, c2 = 0;
          for (let d = -2; d <= 2; d++) { const i = f + d; if (i >= 0 && i < n) { s += med[i]; c2++; } }
          out[(f * OUT.length + o) * 3 + k] = soft(s / c2, SOFT[o]);
        }
      }
    }
    return out;
  }

  private deltas(s: Src, w: number, add: (bone: string, x: number, y: number, z: number) => void) {
    const i0 = Math.floor(s.t), u = s.t - i0, i1 = Math.min(s.n - 1, i0 + 1);
    const T = s.tab, B = OUT.length * 3;
    for (let o = 0; o < OUT.length; o++) {
      const a = i0 * B + o * 3, b = i1 * B + o * 3;
      add(OUT[o],
        (T[a] + (T[b] - T[a]) * u) * w,
        (T[a + 1] + (T[b + 1] - T[a + 1]) * u) * w,
        (T[a + 2] + (T[b + 2] - T[a + 2]) * u) * w);
    }
  }

  /** 매 프레임: weight(0~1)만큼 더함 — 걷기·앉기·전신 동작 중엔 0을 주면 됨 */
  apply(dt: number, weight: number, add: (bone: string, x: number, y: number, z: number) => void) {
    if (!this.ready) return;
    // 끝에 닿으면 거꾸로 (숨·흔들림은 거꾸로 재생해도 자연스럽고, 반복 이음매가 없음)
    for (const s of this.srcs) {
      s.t += dt * HZ * s.dir;
      if (s.t >= s.n - 1) { s.t = 2 * (s.n - 1) - s.t; s.dir = -1; }
      if (s.t <= 0) { s.t = -s.t; s.dir = 1; }
      s.t = Math.min(s.n - 1, Math.max(0, s.t));
    }
    this.switchIn -= dt;
    if (this.switchIn <= 0 && this.srcs.length > 1) {
      this.prev = this.cur;
      let n = this.cur;
      while (n === this.cur) n = Math.floor(Math.random() * this.srcs.length);
      this.cur = n;
      this.fade = 0;
      this.switchIn = 20 + Math.random() * 20;
    }
    this.fade = Math.min(1, this.fade + dt / 2);
    if (weight < 0.01) return;
    const k = this.fade * this.fade * (3 - 2 * this.fade);
    this.deltas(this.srcs[this.cur], weight * k, add);
    if (k < 1 && this.prev >= 0) this.deltas(this.srcs[this.prev], weight * (1 - k), add);
  }
}
