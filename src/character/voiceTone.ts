// 상대 목소리에서 느껴지는 것 — 사람은 말 내용과 함께 목소리로 기분을 안다 ("괜찮아"라고 해도 목소리가 작고 처지면 안 괜찮다)
//  이 사람의 평소 목소리(높이·세기·빠르기)를 대화하며 익히고, 이번 발화가 평소와 어떻게 다른지를 말로 바꿔 캐릭터에게 준다.
//  평소와 비슷하면 아무 말도 하지 않는다 (매번 목소리 얘기가 붙으면 오히려 부자연스러움).
import type { VoiceStats } from './turnManager';
import { vocalSounds } from './soundSense';

const hangul = (t: string) => (t.match(/[가-힣]/g) || []).length;
const FILLER = /(^|\s)(음+|어+|그+|저기|그러니까|뭐랄까|아니 그게)(\s|$|[.,…])/g;

export class VoiceTone {
  private base: { pitch: number; rms: number; rate: number; n: number } | null = null;

  /** 이번 발화의 목소리 → 짧은 묘사 ('' = 평소와 비슷) */
  describe(v: VoiceStats | undefined, text: string, learn = true): string {
    if (!v || (v.speechMs < 500 && !vocalSounds(v.tags).length)) return '';
    const syl = hangul(text);
    const rate = syl >= 4 && v.spanMs > 300 ? syl / (v.spanMs / 1000) : 0; // 초당 음절 (너무 짧은 말은 빠르기를 알 수 없음)
    const b = this.base;
    const parts: string[] = [];
    if (b && b.n >= 2) {
      if (v.rms > 0 && b.rms > 0) { const r = v.rms / b.rms; if (r < 0.55) parts.push('평소보다 목소리가 작음'); else if (r > 1.7) parts.push('평소보다 목소리가 큼'); }
      if (v.pitch > 0 && b.pitch > 0) { const r = v.pitch / b.pitch; if (r > 1.12) parts.push('평소보다 톤이 높음'); else if (r < 0.9) parts.push('평소보다 톤이 낮고 가라앉음'); }
      if (rate > 0 && b.rate > 0) { const r = rate / b.rate; if (r > 1.25) parts.push('빠르게 말함'); else if (r < 0.75) parts.push('느리게 말함'); }
    }
    if (v.pitchLo > 0 && v.pitchHi > 0) {
      const range = v.pitchHi / v.pitchLo;
      if (range > 1.7 && v.speechMs > 900) parts.push('억양이 크게 오르내림');
      else if (range < 1.12 && v.speechMs > 1500) parts.push('억양이 단조로움');
    }
    const fillers = (text.match(FILLER) || []).length;
    if (v.pauses >= 2 || fillers >= 2) parts.push('머뭇거리며 말을 고름');
    // 감정 모델이 본 목소리 결 (분명할 때만) · 말에 섞인 소리 (웃음·한숨 …)
    if (v.mood?.phrase) parts.push(v.mood.phrase);
    for (const snd of vocalSounds(v.tags)) parts.push(`${snd} 소리가 섞임`);
    // 평소 목소리는 보통 길이의 말로만 익힘 ("응"·기침·웃음소리만 있는 말은 평소 목소리가 아님)
    if (learn && v.speechMs >= 800 && syl >= 3) this.learn(v, rate);
    return parts.join(', ');
  }

  private learn(v: VoiceStats, rate: number) {
    const b = this.base ?? { pitch: 0, rms: 0, rate: 0, n: 0 };
    const k = b.n < 3 ? 1 / (b.n + 1) : 0.2; // 처음 몇 번은 평균, 그 뒤로는 천천히 따라감
    if (v.pitch > 0) b.pitch = b.pitch ? b.pitch + (v.pitch - b.pitch) * k : v.pitch;
    if (v.rms > 0) b.rms = b.rms ? b.rms + (v.rms - b.rms) * k : v.rms;
    if (rate > 0) b.rate = b.rate ? b.rate + (rate - b.rate) * k : rate;
    b.n++;
    this.base = b;
  }
}
