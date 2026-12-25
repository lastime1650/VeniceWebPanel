// DDGI 프로브 일감 고르기 (CPU): 캐스케이드 창을 카메라에 맞춰 옮기고(새 프로브 = 상태 2), 프레임 광선 예산 안에서
//  ① 새로 들어온 프로브 (카메라에 가까운 것부터) ② 나머지는 캐스케이드마다 돌아가며 (C0 몫이 가장 큼: 1/2, 1/4 …)
//  프레임마다 할당 없음에 가깝게 (새것 목록만 정렬, 큰 정렬 없음)
import type { ProbeCascades } from './ProbeCascades';

type PI = [number, number, number];

export class ProbeScheduler {
  private origin: PI[];
  private cursor: number[];
  private fresh: { c: number; pi: PI }[] = [];
  private out: { c: number; pi: PI }[] = [];
  constructor(private pc: ProbeCascades) {
    this.origin = pc.spacing.map(() => [NaN, NaN, NaN] as PI);
    this.cursor = pc.spacing.map(() => 0);
  }
  update(cam: { x: number; y: number; z: number }, budgetRays: number) {
    const pc = this.pc, [px, py, pz] = pc.pd, NP = px * py * pz;
    for (let c = 0; c < pc.C; c++) {
      const S = pc.spacing[c];
      const want: PI = [Math.floor(cam.x / S - px / 2 + 0.5), Math.floor(cam.y / S - py * 0.35 + 0.5), Math.floor(cam.z / S - pz / 2 + 0.5)];
      const o = this.origin[c];
      if (o[0] === want[0] && o[1] === want[1] && o[2] === want[2]) continue;
      for (let z = 0; z < pz; z++) for (let y = 0; y < py; y++) for (let x = 0; x < px; x++) {
        const pi: PI = [want[0] + x, want[1] + y, want[2] + z];
        if (Number.isFinite(o[0]) && pi[0] >= o[0] && pi[0] < o[0] + px && pi[1] >= o[1] && pi[1] < o[1] + py && pi[2] >= o[2] && pi[2] < o[2] + pz) continue;
        pc.setState(c, pi, [0, 0, 0], 2);
        this.fresh.push({ c, pi });
      }
      this.origin[c] = want;
      pc.setWindow(c, want);
    }
    const n = Math.max(1, Math.min(pc.maxPerFrame, Math.floor(budgetRays / pc.rays)));
    const out = this.out; out.length = 0;
    if (this.fresh.length) {
      // 창 밖으로 나간 새것은 버림, 가까운 것부터
      this.fresh = this.fresh.filter(({ c, pi }) => { const o = this.origin[c]; return pi[0] >= o[0] && pi[0] < o[0] + px && pi[1] >= o[1] && pi[1] < o[1] + py && pi[2] >= o[2] && pi[2] < o[2] + pz; });
      const d = ({ c, pi }: { c: number; pi: PI }) => { const S = pc.spacing[c]; return Math.hypot((pi[0] + 0.5) * S - cam.x, (pi[1] + 0.5) * S - cam.y, (pi[2] + 0.5) * S - cam.z) / S + c * 4; };
      if (this.fresh.length > n) this.fresh.sort((a, b) => d(a) - d(b));
      for (const f of this.fresh.splice(0, n)) out.push(f);
    }
    // 돌아가며: C0 1/2, C1 1/4, … (남은 몫은 마지막 캐스케이드)
    let left = n - out.length;
    for (let c = 0; c < pc.C && left > 0; c++) {
      const share = c === pc.C - 1 ? left : Math.ceil(left / 2);
      const o = this.origin[c];
      for (let k = 0; k < share; k++) {
        const i = this.cursor[c]; this.cursor[c] = (i + 1) % NP;
        const x = i % px, y = Math.floor(i / px) % py, z = Math.floor(i / (px * py));
        out.push({ c, pi: [o[0] + x, o[1] + y, o[2] + z] });
      }
      left -= share;
    }
    return out;
  }
  pendingFresh() { return this.fresh.length; }
}
