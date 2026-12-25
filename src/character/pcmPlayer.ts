// 스트리밍 PCM(s16le mono) 재생기. 반드시 WebAudio로 재생해야 브라우저 AEC가 에코를 지운다 (bench/STAGE0_RESULTS.md).
// 청크를 받는 즉시 이어 붙여 스케줄하고, stop()으로 즉시(페이드) 끊을 수 있다(끼어들기용).

export class PcmPlayer {
  readonly ctx: AudioContext;
  readonly analyser: AnalyserNode;
  private gain: GainNode;
  private nextTime = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private generation = 0;

  /**
   * bus: 여러 재생기(대답 음성 + 맞장구)를 하나의 분석기로 모으는 공용 출력 (입모양은 둘 다 따라감).
   * 없으면 자기 분석기를 만들어 스피커에 연결한다.
   */
  constructor(ctx: AudioContext, bus?: AnalyserNode) {
    this.ctx = ctx;
    this.gain = ctx.createGain();
    if (bus) {
      this.analyser = bus;
    } else {
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.15;
      this.analyser.connect(ctx.destination);
    }
    this.gain.connect(this.analyser);
  }

  /** 짧은 클립(맞장구 등)을 이어서 재생. 볼륨 지정 가능 */
  playClip(samples: Int16Array, sampleRate: number, volume = 1): number {
    if (volume === 1) return this.enqueue(samples, sampleRate);
    const prev = this.gain.gain.value;
    const start = this.enqueue(samples, sampleRate);
    this.gain.gain.setValueAtTime(volume, start);
    this.gain.gain.setValueAtTime(prev, this.nextTime);
    return start;
  }

  /** 지금 재생 중이거나 예약된 소리가 남아 있는가 */
  get isPlaying() {
    return this.ctx.currentTime < this.nextTime - 0.01;
  }

  /** 예약된 소리가 끝나는 시각(AudioContext 시간) */
  get endTime() {
    return this.nextTime;
  }

  /** Int16 샘플을 이어서 예약. 실제 시작 시각(ctx 시간)을 돌려준다. */
  enqueue(samples: Int16Array, sampleRate: number): number {
    if (!samples.length) return this.nextTime;
    const buf = this.ctx.createBuffer(1, samples.length, sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < samples.length; i++) ch[i] = samples[i] / 32768;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.gain);
    const start = Math.max(this.ctx.currentTime + 0.03, this.nextTime);
    src.start(start);
    this.nextTime = start + buf.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
    return start;
  }

  /**
   * fetch 응답 본문(PCM 스트림)을 읽어 재생. 첫 소리 예약 시각을 onFirst로 알려준다.
   * 100ms 단위로 모아서 예약해 노드 수를 줄인다.
   */
  async playStream(
    body: ReadableStream<Uint8Array>,
    sampleRate: number,
    onFirst?: (ctxTime: number) => void,
    /** 전부 받은 뒤: 전체 샘플과 첫 소리 시각 (입모양 타임라인 분석용) */
    onComplete?: (samples: Int16Array, startCtxTime: number) => void,
  ) {
    const gen = this.generation;
    const reader = body.getReader();
    const minSamples = Math.round(sampleRate * 0.1);
    let carry: Uint8Array | null = null;
    let pending: Int16Array[] = [];
    let pendingLen = 0;
    let first = true;
    let firstTime = 0;
    const all: Int16Array[] = [];
    const flush = () => {
      if (!pendingLen || gen !== this.generation) return;
      const merged = new Int16Array(pendingLen);
      let o = 0;
      for (const p of pending) { merged.set(p, o); o += p.length; }
      pending = []; pendingLen = 0;
      const t = this.enqueue(merged, sampleRate);
      all.push(merged);
      if (first) { first = false; firstTime = t; onFirst?.(t); }
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (gen !== this.generation) { reader.cancel().catch(() => {}); return; }
        if (done) break;
        let bytes = value;
        if (carry) { const m = new Uint8Array(carry.length + bytes.length); m.set(carry); m.set(bytes, carry.length); bytes = m; carry = null; }
        const even = bytes.length - (bytes.length % 2);
        if (even < bytes.length) carry = bytes.slice(even);
        const aligned = bytes.byteOffset % 2 === 0 ? bytes : bytes.slice();
        const samples = new Int16Array(aligned.buffer, aligned.byteOffset, even / 2);
        pending.push(samples.slice());
        pendingLen += samples.length;
        // 첫 청크는 기다리지 않고 바로 예약 (첫 소리 지연 최소화)
        if (first || pendingLen >= minSamples) flush();
      }
      flush();
      if (onComplete && all.length && gen === this.generation) {
        const total = all.reduce((a, c) => a + c.length, 0);
        const merged = new Int16Array(total);
        let o = 0;
        for (const c of all) { merged.set(c, o); o += c.length; }
        onComplete(merged, firstTime);
      }
    } catch {
      // 중단(abort) 시 조용히 종료
    }
  }

  /** 볼륨을 잠시 낮추기 (사용자가 말을 시작했을 때 사람처럼 주춤) */
  duck(level: number, fadeMs = 90) {
    const now = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setValueAtTime(this.gain.gain.value, now);
    this.gain.gain.linearRampToValueAtTime(level, now + fadeMs / 1000);
  }

  /** 즉시 정지 (짧은 페이드). 진행 중인 playStream도 무효화된다. */
  stop(fadeMs = 60) {
    this.generation++;
    const now = this.ctx.currentTime;
    const end = now + fadeMs / 1000;
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setValueAtTime(this.gain.gain.value, now);
    this.gain.gain.linearRampToValueAtTime(0, end);
    // 오디오 시계로 정확히: 페이드가 끝나는 순간 이전 소리를 멈추고 볼륨을 되돌림 →
    // 곧바로 이어 예약한 소리(사용자 말 끝의 "헐")가 페이드에 먹혀 앞부분이 잘리는 일이 없게, 새 소리는 페이드 뒤부터
    for (const s of this.sources) { try { s.stop(end); } catch {} }
    this.sources.clear();
    this.gain.gain.setValueAtTime(1, end + 0.002);
    this.nextTime = end + 0.004;
  }
}
