// 캐릭터 입모양(아/이/우/에/오)과 말 에너지
//  · 4단계: 재생 중인 문장의 "음절 타임라인"(koreanVisemes)이 있으면 글자의 모음으로 입모양을 정하고,
//    ㅁ·ㅂ·ㅍ에서 입술을 닫는다. 입을 벌리는 크기는 실제 음량을 따른다.
//  · 타임라인이 없을 때(아직 분석 전 등)는 주파수 대역 비율로 추정하는 1단계 방식으로 대체.
import type { SyllableSeg } from './koreanVisemes';

export type Visemes = { aa: number; ih: number; ou: number; ee: number; oh: number };

interface Timeline { start: number; segs: SyllableSeg[]; end: number; cursor: number }

const KEYS: (keyof Visemes)[] = ['aa', 'ih', 'ou', 'ee', 'oh'];

export class LipSync {
  private analyser: AnalyserNode;
  private time: Float32Array<ArrayBuffer>;
  private freq: Float32Array<ArrayBuffer>;
  private binHz: number;
  private timelines: Timeline[] = [];
  readonly v: Visemes = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
  /** 0~1 말 에너지 (머리 움직임·강세 끄덕임에 사용) */
  energy = 0;
  /** 음절 시작(에너지 상승) 감지 시 true가 되는 1프레임 플래그 */
  onset = false;
  /** 지금 입모양이 글자 기반인지 (디버그) */
  textDriven = false;
  private prevEnergy = 0;
  private onsetCooldown = 0;

  constructor(analyser: AnalyserNode) {
    this.analyser = analyser;
    this.time = new Float32Array(analyser.fftSize);
    this.freq = new Float32Array(analyser.frequencyBinCount);
    this.binHz = analyser.context.sampleRate / analyser.fftSize;
  }

  /** 문장 음성이 ctx 시간 start에 재생되기 시작함을 알림 */
  addTimeline(segs: SyllableSeg[], start: number) {
    if (!segs.length) return;
    this.timelines.push({ start, segs, end: start + segs[segs.length - 1].t1 + 0.15, cursor: 0 });
  }

  clearTimelines() {
    this.timelines = [];
  }

  private band(lo: number, hi: number) {
    const a = Math.floor(lo / this.binHz), b = Math.min(this.freq.length - 1, Math.ceil(hi / this.binHz));
    let s = 0;
    for (let i = a; i <= b; i++) s += Math.pow(10, this.freq[i] / 10);
    return s;
  }

  /** 현재 시각의 음절 (없으면 undefined, 타임라인 구간 안의 쉼이면 null) */
  private currentSyllable(now: number): { seg: SyllableSeg; p: number } | null | undefined {
    this.timelines = this.timelines.filter((t) => t.end > now - 0.5);
    const tl = this.timelines.find((t) => now >= t.start && now <= t.end);
    if (!tl) return undefined;
    const rel = now - tl.start;
    while (tl.cursor < tl.segs.length - 1 && tl.segs[tl.cursor].t1 <= rel) tl.cursor++;
    const seg = tl.segs[tl.cursor];
    if (rel < seg.t0 || rel > seg.t1) return null;
    return { seg, p: (rel - seg.t0) / Math.max(0.01, seg.t1 - seg.t0) };
  }

  update(dt: number) {
    this.analyser.getFloatTimeDomainData(this.time);
    let s = 0;
    for (let i = 0; i < this.time.length; i++) s += this.time[i] * this.time[i];
    const rms = Math.sqrt(s / this.time.length);
    const db = 20 * Math.log10(rms + 1e-7);
    const open = clamp01((db + 48) / 30);

    const target: Visemes = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
    const cur = this.currentSyllable(this.analyser.context.currentTime);
    this.textDriven = !!cur;
    if (cur) {
      // 글자 기반: 모음 모양 × 실제 음량, 양순음에서 입술 닫힘
      const { seg, p } = cur;
      let o = Math.min(1, open * 1.15);
      if (seg.closeStart && p < 0.22) o *= p / 0.22;
      if (seg.closeEnd && p > 0.78) o *= (1 - p) / 0.22;
      for (const k of KEYS) target[k] = (seg.shape[k] || 0) * o;
    } else if (cur === undefined) {
      // 타임라인 없음: 주파수 대역 비율로 추정
      this.analyser.getFloatFrequencyData(this.freq);
      const low = this.band(250, 900), mid = this.band(900, 2200), high = this.band(2200, 4500);
      const tot = low + mid + high + 1e-12;
      const l = low / tot, m = mid / tot, h = high / tot;
      target.aa = open * clamp01(0.35 + m * 1.2 - h * 0.4);
      target.oh = open * clamp01((l - 0.45) * 2.2) * 0.7;
      target.ou = open * clamp01((l - 0.6) * 2.5) * 0.6;
      target.ee = open * clamp01((h - 0.18) * 2.6) * 0.6;
      target.ih = open * clamp01((h - 0.28) * 3) * 0.45;
    }
    // (cur === null: 문장 안의 쉼 → 입 닫힘)

    // 합이 너무 커지지 않게 (입이 찢어지는 현상 방지)
    const sum = target.aa + target.oh + target.ou + target.ee + target.ih;
    const scale = sum > 0.95 ? 0.95 / sum : 1;
    for (const k of KEYS) {
      const tgt = target[k] * scale;
      const rate = tgt > this.v[k] ? 30 : 16; // 빨리 열고 조금 천천히 닫기 (동시조음 효과)
      this.v[k] += (tgt - this.v[k]) * Math.min(1, dt * rate);
    }

    this.prevEnergy = this.energy;
    this.energy += (open - this.energy) * Math.min(1, dt * 12);
    this.onsetCooldown -= dt;
    this.onset = false;
    if (this.onsetCooldown <= 0 && this.energy - this.prevEnergy > 0.04 && this.energy > 0.35) {
      this.onset = true;
      this.onsetCooldown = 0.28;
    }
  }
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
