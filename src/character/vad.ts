// 브라우저 음성 구간 검출(VAD): Silero VAD v5 (MIT) + onnxruntime-web(wasm)
// 마이크 원시 프레임(보통 48kHz)을 16kHz로 내려 512샘플(32ms) 단위로 말소리 확률을 낸다.
import * as ort from 'onnxruntime-web/wasm';

let ortReady = false;
export function initOrt() {
  if (ortReady) return;
  // 번들 빌드(onnxruntime-web/wasm)는 glue JS를 내장하므로 .wasm 경로만 지정한다.
  // (경로 문자열을 주면 /ort/*.mjs 를 동적 import 하는데, Vite 개발 서버가 public 폴더 JS import를 막는다)
  ort.env.wasm.wasmPaths = { wasm: '/ort/ort-wasm-simd-threaded.wasm' };
  ort.env.wasm.numThreads = 1; // COOP/COEP 없이 동작하도록 단일 스레드
  ortReady = true;
}

export async function createSession(url: string) {
  initOrt();
  return ort.InferenceSession.create(url, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}

/** 임의 입력 샘플레이트 → 16kHz 스트리밍 다운샘플러 (구간 평균) */
export class Resampler16k {
  private ratio: number;
  private carry = new Float32Array(0);
  private t = 0;
  constructor(inRate: number) {
    this.ratio = inRate / 16000;
  }
  process(input: Float32Array): Float32Array {
    const buf = new Float32Array(this.carry.length + input.length);
    buf.set(this.carry);
    buf.set(input, this.carry.length);
    const out: number[] = [];
    let t = this.t;
    while (t + this.ratio <= buf.length) {
      const a = Math.floor(t), b = Math.floor(t + this.ratio);
      let s = 0;
      for (let i = a; i < b; i++) s += buf[i];
      out.push(s / Math.max(1, b - a));
      t += this.ratio;
    }
    const keep = Math.floor(t);
    this.carry = buf.slice(keep);
    this.t = t - keep;
    return Float32Array.from(out);
  }
}

export class SileroVad {
  private state: Float32Array = new Float32Array(2 * 128);
  private context: Float32Array = new Float32Array(64);
  private sr = new ort.Tensor('int64', BigInt64Array.from([16000n]), []);
  private constructor(private session: ort.InferenceSession) {}

  static async create(url = '/models/silero_vad.onnx') {
    return new SileroVad(await createSession(url));
  }

  reset() {
    this.state = new Float32Array(2 * 128);
    this.context = new Float32Array(64);
  }

  /** 16kHz 512샘플 → 말소리 확률 0~1 */
  async process(frame: Float32Array): Promise<number> {
    const x = new Float32Array(64 + 512);
    x.set(this.context);
    x.set(frame, 64);
    const out = await this.session.run({
      input: new ort.Tensor('float32', x, [1, x.length]),
      state: new ort.Tensor('float32', this.state, [2, 1, 128]),
      sr: this.sr,
    });
    this.state = out.stateN.data as Float32Array;
    this.context = x.slice(x.length - 64);
    return (out.output.data as Float32Array)[0];
  }
}
