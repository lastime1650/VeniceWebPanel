// 목소리 결 모델을 화면 스레드 밖에서 (한 번에 150ms 넘게 걸려 3D 화면이 끊기지 않게)
import * as ort from 'onnxruntime-web/wasm';

ort.env.wasm.wasmPaths = { wasm: '/ort/ort-wasm-simd-threaded.wasm' } as any;
ort.env.wasm.numThreads = 1;

let session: ort.InferenceSession | null = null;
const WIN = 48000;

self.onmessage = async (e: MessageEvent) => {
  const { id, op, url, audio } = e.data || {};
  try {
    if (op === 'load') {
      session = await ort.InferenceSession.create(url, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      (self as any).postMessage({ id, ok: true });
      return;
    }
    if (op === 'run' && session) {
      const w = new Float32Array(WIN);
      w.set((audio as Float32Array).subarray(0, WIN));
      const out = await session.run({ waveform: new ort.Tensor('float32', w, [1, WIN]) });
      const c = out[Object.keys(out)[0]].data as Float32Array;
      (self as any).postMessage({ id, ok: true, cos: Array.from(c) });
      return;
    }
    (self as any).postMessage({ id, ok: false, error: 'not loaded' });
  } catch (err: any) {
    (self as any).postMessage({ id, ok: false, error: String(err?.message || err) });
  }
};
