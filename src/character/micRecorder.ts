// 마이크 녹음기: AEC/잡음억제 켠 상태로 원시 PCM을 받아 16kHz WAV로 만든다.
// 2단계(상시 청취·VAD)에서도 같은 프레임 스트림을 재사용할 수 있게 레벨 콜백을 제공한다.

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('mic-tap', Tap);
`;

export class MicRecorder {
  private ctx: AudioContext;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private chunks: Float32Array[] = [];
  private recording = false;
  private ready: Promise<void> | null = null;
  private module: Promise<void> | null = null;
  private idle = 0;
  private opens = 0;
  /** 최근 프레임 RMS (0~1) */
  level = 0;
  onLevel?: (rms: number) => void;
  /** 모든 원시 프레임 (상시 청취 VAD용) */
  onFrame?: (frame: Float32Array) => void;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
  }

  get sampleRate() {
    return this.ctx.sampleRate;
  }

  private addModule() {
    if (!this.module) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      this.module = this.ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      this.module.catch(() => { this.module = null; });
    }
    return this.module;
  }

  async open() {
    window.clearTimeout(this.idle);
    if (this.ready) return this.ready;
    const mine = ++this.opens;
    const opening = (async () => {
      await this.addModule();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      // 권한 창이 떠 있는 사이 닫혔으면 마이크를 켜 두지 않음
      if (mine !== this.opens) { stream.getTracks().forEach((t) => t.stop()); throw new Error('마이크 열기가 취소됐어요.'); }
      this.stream = stream;
      this.source = this.ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.ctx, 'mic-tap');
      this.node.port.onmessage = (e: MessageEvent<Float32Array>) => {
        const f = e.data;
        let s = 0;
        for (let i = 0; i < f.length; i++) s += f[i] * f[i];
        this.level = Math.sqrt(s / f.length);
        this.onLevel?.(this.level);
        this.onFrame?.(f);
        if (this.recording) this.chunks.push(f);
      };
      this.source.connect(this.node);
      // 출력에 연결하지 않으면 일부 브라우저가 process를 멈추므로 무음 게인으로 연결
      const mute = this.ctx.createGain();
      mute.gain.value = 0;
      this.node.connect(mute).connect(this.ctx.destination);
    })();
    this.ready = opening;
    // 실패(권한 거부 등)를 기억해 두지 않음 → 권한을 허용한 뒤 다시 누르면 열림
    opening.catch(() => { if (this.ready === opening) this.close(); });
    return opening;
  }

  async start() {
    await this.open();
    this.chunks = [];
    this.recording = true;
  }

  /** 녹음 종료 → 16kHz mono WAV. 너무 짧으면 null */
  stop(): { wav: Blob; seconds: number } | null {
    this.recording = false;
    const total = this.chunks.reduce((a, c) => a + c.length, 0);
    if (total < this.ctx.sampleRate * 0.25) return null;
    const pcm = new Float32Array(total);
    let o = 0;
    for (const c of this.chunks) { pcm.set(c, o); o += c.length; }
    this.chunks = [];
    const down = resample(pcm, this.ctx.sampleRate, 16000);
    return { wav: encodeWav(down, 16000), seconds: down.length / 16000 };
  }

  /** 한동안 안 쓰면 마이크를 끔 (누르고 말하기 — 바로 다시 누를 수 있으므로 조금 뒤에) */
  closeLater(ms = 20000) {
    window.clearTimeout(this.idle);
    this.idle = window.setTimeout(() => { if (!this.recording && !this.onFrame) this.close(); }, ms);
  }

  close() {
    window.clearTimeout(this.idle);
    this.opens++;
    this.recording = false;
    this.level = 0;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.node?.disconnect();
    this.source?.disconnect();
    this.stream = null;
    this.node = null;
    this.source = null;
    this.ready = null;
  }
}

function resample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    // 구간 평균 (간단한 저역통과 겸 다운샘플)
    const a = Math.floor(i * ratio), b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let j = a; j < b; j++) s += input[j];
    out[i] = s / Math.max(1, b - a);
  }
  return out;
}

export function encodeWav(samples: Float32Array, rate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}
