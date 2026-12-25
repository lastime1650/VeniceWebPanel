// 거리 환경음 (합성): 도시 웅웅거림, 빗소리, 지나가는 차, 경적
// WebAudio로 내보내므로 브라우저 에코 제거가 마이크에서 걸러 낸다 (캐릭터 목소리 버스와는 분리 → 입모양에 영향 없음)

function noiseBuffer(ctx: AudioContext, seconds: number, brown = false) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
  }
  return buf;
}

export class StreetAmbience {
  private out: GainNode;
  private bed: GainNode;
  private rainGain: GainNode;
  private white: AudioBuffer;
  private sources: AudioScheduledSourceNode[] = [];
  enabled = true;
  /** 경적·가까운 차 소리가 나는 동안 (performance.now 기준) — 말 시작 판정을 잠깐 엄격하게 */
  loudUntil = 0;

  constructor(private ctx: AudioContext, volume = 0.5) {
    this.out = ctx.createGain();
    this.out.gain.value = volume * 0.8;
    this.out.connect(ctx.destination);
    this.white = noiseBuffer(ctx, 2);
    // 도시 웅웅거림: 낮은 갈색 잡음
    const bedSrc = ctx.createBufferSource();
    bedSrc.buffer = noiseBuffer(ctx, 4, true);
    bedSrc.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 380;
    this.bed = ctx.createGain();
    this.bed.gain.value = 0.10;
    bedSrc.connect(lp).connect(this.bed).connect(this.out);
    bedSrc.start();
    // 빗소리: 흰 잡음을 대역 통과 (기본 0)
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = this.white;
    rainSrc.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.5;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(bp).connect(this.rainGain).connect(this.out);
    rainSrc.start();
    this.sources.push(bedSrc, rainSrc);
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.out.gain.setTargetAtTime(on ? 0.4 : 0, this.ctx.currentTime, 0.2);
  }

  /** 비 세기(0~1) */
  setRain(amount: number) {
    this.rainGain.gain.setTargetAtTime(0.16 * amount, this.ctx.currentTime, 0.3);
  }

  /** 옆으로 차가 지나가는 소리 (near: 가까운 차선) */
  carPass(near: boolean, fromLeft: boolean) {
    if (!this.enabled) return;
    if (near) this.loudUntil = Math.max(this.loudUntil, performance.now() + 2000);
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(500, t);
    f.frequency.linearRampToValueAtTime(1600, t + 0.7);
    f.frequency.linearRampToValueAtTime(400, t + 1.8);
    const g = ctx.createGain();
    const peak = near ? 0.22 : 0.1;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.75);
    g.gain.linearRampToValueAtTime(0, t + 1.9);
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(fromLeft ? -0.7 : 0.7, t);
    pan.pan.linearRampToValueAtTime(fromLeft ? 0.7 : -0.7, t + 1.8);
    src.connect(f).connect(g).connect(pan).connect(this.out);
    src.start(t);
    src.stop(t + 2);
  }

  /** 경적: 빵—빵 (짧게 두 번) / long: 빠아앙— (위험할 때 길게) */
  horn(long = false) {
    if (!this.enabled) return;
    this.loudUntil = Math.max(this.loudUntil, performance.now() + (long ? 1900 : 1300));
    const ctx = this.ctx;
    const pattern: readonly (readonly [number, number])[] = long ? [[0, 1.4]] : [[0, 0.22], [0.32, 0.55]];
    for (const [start, len] of pattern) {
      const t = ctx.currentTime + 0.05 + start;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.02);
      g.gain.setValueAtTime(0.16, t + len - 0.04);
      g.gain.linearRampToValueAtTime(0, t + len);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 2200;
      for (const fr of [415, 523]) {
        const o = ctx.createOscillator();
        o.type = 'square'; o.frequency.value = fr;
        o.connect(lp);
        o.start(t); o.stop(t + len);
      }
      lp.connect(g).connect(this.out);
    }
  }

  /** 급브레이크 타이어 소리 (끼이익—) */
  screech(sec = 1.4) {
    if (!this.enabled) return;
    this.loudUntil = Math.max(this.loudUntil, performance.now() + sec * 1000 + 300);
    const ctx = this.ctx, t = ctx.currentTime + 0.02;
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 18;
    bp.frequency.setValueAtTime(2900, t);
    bp.frequency.linearRampToValueAtTime(2300, t + sec);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.06);
    g.gain.setValueAtTime(0.5, t + sec * 0.7);
    g.gain.linearRampToValueAtTime(0, t + sec);
    src.connect(bp).connect(g).connect(this.out);
    src.start(t); src.stop(t + sec + 0.05);
  }

  /** 부딪히는 둔탁한 소리 */
  thud(strength = 1) {
    if (!this.enabled) return;
    this.loudUntil = Math.max(this.loudUntil, performance.now() + 900);
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55 * strength, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + 0.4);
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 900;
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.35 * strength, t);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    src.connect(lp).connect(g2).connect(this.out);
    src.start(t); src.stop(t + 0.2);
  }

  dispose() {
    for (const s of this.sources) { try { s.stop(); } catch { /* 이미 멈춤 */ } }
    this.out.disconnect();
  }
}
