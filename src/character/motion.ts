// 모션캡처 걷기 반복 구간 재생 (bench/bvh2vrm.mjs로 변환한 JSON)
// 데이터 출처: Bandai Namco Research Motion Dataset (CC BY-NC 4.0, 비상업적 이용·출처 표시)
import * as THREE from 'three';
import { loadLibClip, quatCR } from './actionLib';

export type WalkStyle = 'normal' | 'happy' | 'feminine' | 'tired';
/** 이동 모션 파일 이름 (public/motions/<이름>.json) */
export type GaitClip = `walk_${WalkStyle}` | 'run_feminine' | 'back_feminine' | `lib:${string}`;

interface ClipJson { fps: number; frames: number; speed: number; vel?: number[]; hipHeight: number; stance?: number[]; tracks: Record<string, number[]>; hips: number[]; gait?: string }

export class MotionClip {
  readonly bones: string[];
  constructor(private d: ClipJson) { this.bones = Object.keys(d.tracks); }
  get duration() { return this.d.frames / this.d.fps; }
  /** 모션의 원래 걷는 속도 (m/s, 원본 배우 키 기준) */
  get speed() { return this.d.speed; }
  get hipHeight() { return this.d.hipHeight; }
  /** 몸 기준 이동 방향·속도 (m/s): 앞(+)·뒤(−). 옆으로 새는 작은 값은 배우의 흔들림이라 버림 */
  //  걸음 종류(gait)가 적힌 클립은 그대로: 옆걸음은 옆 성분만, 앞뒤 걸음은 앞뒤 성분만
  get forward() { const v = this.d.vel; if (!v) return this.d.speed; if (this.d.gait) return /side/.test(this.d.gait) ? 0 : v[1]; return Math.abs(v[1]) < Math.abs(v[0]) * 0.5 ? 0 : Math.sign(v[1]) * Math.hypot(v[0], v[1]); }
  /** 옆걸음 클립이면 옆(왼쪽+) 이동 속도 */
  get side() { const v = this.d.vel; if (!v) return 0; if (this.d.gait) return /side/.test(this.d.gait) ? v[0] : 0; return Math.abs(v[1]) < Math.abs(v[0]) * 0.5 ? v[0] : 0; }
  /** 발이 몸 바로 아래 디딘 위상들 (0 = 왼발, 약 0.5 = 오른발) — 여기서 멈추면 다음 발이 옆에 놓이며 자연스럽게 섬 */
  get stance() { return this.d.stance ?? [0, 0.5]; }

  /** phase(0~1)에서 본별 회전과 엉덩이 오프셋을 out에 씀 */
  sample(phase: number, out: Map<string, THREE.Quaternion>, hips: THREE.Vector3) {
    const n = this.d.frames;
    const f = ((phase % 1) + 1) % 1 * n;
    const i0 = Math.floor(f) % n, t = f - Math.floor(f);
    // 30fps 키프레임 사이를 곡선(Catmull-Rom)으로 — 선형이면 키프레임마다 속도가 툭 바뀌어 걸음이 미세하게 덜컥거림 (한 주기 반복이라 앞뒤가 이어짐)
    const im = (i0 - 1 + n) % n, i1 = (i0 + 1) % n, i2 = (i0 + 2) % n;
    for (const b of this.bones) {
      const tr = this.d.tracks[b];
      let q = out.get(b);
      if (!q) { q = new THREE.Quaternion(); out.set(b, q); }
      quatCR(tr, im * 4, i0 * 4, i1 * 4, i2 * 4, t, 1, q);
    }
    const h = this.d.hips;
    const c = (k: number) => {
      const p0 = h[im * 3 + k], p1 = h[i0 * 3 + k], p2 = h[i1 * 3 + k], p3 = h[i2 * 3 + k];
      return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
    };
    hips.set(c(0), c(1), c(2));
  }
}

const cache = new Map<string, Promise<MotionClip>>();
/**
 * name: 'walk_feminine' 같은 기존 걷기 파일, 또는 'lib:style100/Proud_FW' 같은 라이브러리 걸음 주기 ('|m'을 붙이면 좌우 반전)
 */
export function loadClip(name: GaitClip) {
  let p = cache.get(name);
  if (!p) {
    if (name.startsWith('lib:')) {
      const [file, flag] = name.slice(4).split('|');
      const mirror = flag === 'm';
      p = loadLibClip(file.endsWith('.bin') ? file : `${file}.bin`).then((c) => {
        const B = c.h.bones.length, n = c.h.frames, S = 1 / 32767;
        const LR = (b: string) => (b.startsWith('left') ? 'right' + b.slice(4) : b.startsWith('right') ? 'left' + b.slice(5) : b);
        const tracks: Record<string, number[]> = {};
        c.h.bones.forEach((b0, bi) => {
          const arr: number[] = [];
          for (let f = 0; f < n; f++) { const o = (f * B + bi) * 4; arr.push(c.q[o] * S, (mirror ? -1 : 1) * c.q[o + 1] * S, (mirror ? -1 : 1) * c.q[o + 2] * S, c.q[o + 3] * S); }
          tracks[mirror ? LR(b0) : b0] = arr;
        });
        const hips: number[] = [];
        for (let f = 0; f < n; f++) hips.push((mirror ? -1 : 1) * c.root[f * 4], c.root[f * 4 + 2] - c.h.hipH, c.root[f * 4 + 1]);
        const vel = c.h.vel ? [mirror ? -c.h.vel[0] : c.h.vel[0], c.h.vel[1]] : undefined;
        // 반전하면 오른발이 먼저 → 위상 0을 오른발 디딤으로 옮겨 다른 걸음과 맞춤
        return new MotionClip({ fps: c.h.fps, frames: n, speed: c.h.speed ?? 0, vel, hipHeight: c.h.hipH, stance: c.h.stance, tracks, hips, gait: c.h.gait });
      });
    } else {
      p = fetch(`/motions/${name}.json`).then((r) => { if (!r.ok) throw new Error(`motion ${name}: HTTP ${r.status}`); return r.json(); }).then((d) => new MotionClip(d));
    }
    cache.set(name, p);
    // 실패는 잠깐만 기억 (15초 뒤 다시 시도 — 한 번 못 받았다고 이번 접속 내내 못 걷지 않게)
    p.catch(() => window.setTimeout(() => cache.delete(name), 15000));
  }
  return p;
}
export const loadWalk = (style: WalkStyle) => loadClip(`walk_${style}`);
