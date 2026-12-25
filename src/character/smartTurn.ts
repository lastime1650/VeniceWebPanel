// 말 끝 판정: Smart Turn v3.2 (pipecat-ai, BSD-2) 브라우저 실행
import * as ort from 'onnxruntime-web/wasm';
import { createSession } from './vad';
import { TurnFeatureBuffer, N_MELS, N_FRAMES } from './smartTurnFeatures';

export class SmartTurn {
  private buf = new TurnFeatureBuffer();
  private constructor(private session: ort.InferenceSession) {}

  static async create(url = '/models/smart-turn-v3.2-cpu.onnx') {
    return new SmartTurn(await createSession(url));
  }

  reset() { this.buf.reset(); }

  /** 16kHz 샘플 추가 (발화 시작~현재) */
  push(samples: Float32Array) { this.buf.push(samples); }

  /** 말이 끝났을 확률 0~1 */
  async predict(): Promise<number> {
    const out = await this.session.run({ input_features: new ort.Tensor('float32', this.buf.build(), [1, N_MELS, N_FRAMES]) });
    return (out.logits.data as Float32Array)[0];
  }
}
