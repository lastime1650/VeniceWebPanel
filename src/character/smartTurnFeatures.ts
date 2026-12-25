// Smart Turn v3 입력 특징 (Whisper log-mel, chunk_length=8) — 순수 계산 모듈 (onnxruntime 비의존, Node에서도 검증 가능)
// 공식 전처리와 동일: 마지막 8초만 사용, 짧으면 앞쪽을 0으로 채움, 8초 전체를 평균0·분산1 정규화,
// center=True(양끝 reflect 200샘플) STFT n_fft=400 hop=160, Slaney mel 80, log10, (max-8) 클램프, (x+4)/4.
// 프레임 정렬이 오디오 '끝'에 맞춰지므로, 판정 시점에 한 번에 계산한다 (발화 길이에 비례, 3초 ≈ 수십 ms).

const SR = 16000;
const N_FFT = 400;
const HOP = 160;
export const N_MELS = 80;
export const N_FRAMES = 800;
const N_SAMPLES = 8 * SR;
const N_BINS = N_FFT / 2 + 1;

const HANN = new Float32Array(N_FFT).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT)); // periodic
const COS = new Float32Array(N_BINS * N_FFT);
const SIN = new Float32Array(N_BINS * N_FFT);
for (let k = 0; k < N_BINS; k++) for (let n = 0; n < N_FFT; n++) {
  const a = (2 * Math.PI * k * n) / N_FFT;
  COS[k * N_FFT + n] = Math.cos(a);
  SIN[k * N_FFT + n] = Math.sin(a);
}
const MEL = buildMelFilters();

function hzToMel(f: number) {
  return f < 1000 ? (3 * f) / 200 : 15 + Math.log(f / 1000) * (27 / Math.log(6.4));
}
function melToHz(m: number) {
  return m < 15 ? (200 * m) / 3 : 1000 * Math.exp((Math.log(6.4) / 27) * (m - 15));
}
/** Slaney 정규화 삼각 필터 (librosa/transformers와 동일), [mel][bin] */
function buildMelFilters() {
  const mMin = hzToMel(0), mMax = hzToMel(SR / 2);
  const pts = Array.from({ length: N_MELS + 2 }, (_, i) => melToHz(mMin + ((mMax - mMin) * i) / (N_MELS + 1)));
  const fftFreqs = Array.from({ length: N_BINS }, (_, i) => (i * (SR / 2)) / (N_BINS - 1));
  const f = new Float32Array(N_MELS * N_BINS);
  for (let m = 0; m < N_MELS; m++) {
    const lo = pts[m], c = pts[m + 1], hi = pts[m + 2];
    const enorm = 2 / (hi - lo);
    for (let b = 0; b < N_BINS; b++) {
      const down = (fftFreqs[b] - lo) / (c - lo);
      const up = (hi - fftFreqs[b]) / (hi - c);
      f[m * N_BINS + b] = Math.max(0, Math.min(down, up)) * enorm;
    }
  }
  return f;
}

const win = new Float32Array(N_FFT);
const power = new Float32Array(N_BINS);

/** 16kHz 오디오(최대 8초 사용) → 모델 입력 [80 x 800] */
export function computeFeatures(audio: Float32Array): Float32Array {
  const a = audio.length > N_SAMPLES ? audio.subarray(audio.length - N_SAMPLES) : audio;
  const pad = N_SAMPLES - a.length;
  // 평균·분산 (앞쪽 0 패딩 포함 8초 전체)
  let sum = 0, sumSq = 0;
  for (let i = 0; i < a.length; i++) { sum += a[i]; sumSq += a[i] * a[i]; }
  const mean = sum / N_SAMPLES;
  const std = Math.sqrt(Math.max(0, sumSq / N_SAMPLES - mean * mean) + 1e-7);
  const at = (j: number) => {
    // center=True reflect 패딩 + 정규화된 신호 값
    if (j < 0) j = -j;
    else if (j >= N_SAMPLES) j = 2 * N_SAMPLES - 2 - j;
    return ((j >= pad ? a[j - pad] : 0) - mean) / std;
  };
  const feat = new Float32Array(N_MELS * N_FRAMES);
  let max = -Infinity;
  for (let f = 0; f < N_FRAMES; f++) {
    const start = f * HOP - N_FFT / 2;
    // 창 전체가 0 패딩 구간이면 정규화 후에도 상수(DC)뿐이고 멜 필터의 DC 가중치는 0 → 멜 0
    if (start + N_FFT <= pad && start >= 0) {
      for (let m = 0; m < N_MELS; m++) feat[m * N_FRAMES + f] = -10;
      if (-10 > max) max = -10;
      continue;
    }
    for (let n = 0; n < N_FFT; n++) win[n] = at(start + n) * HANN[n];
    for (let k = 0; k < N_BINS; k++) {
      let re = 0, im = 0;
      const base = k * N_FFT;
      for (let n = 0; n < N_FFT; n++) { re += win[n] * COS[base + n]; im -= win[n] * SIN[base + n]; }
      power[k] = re * re + im * im;
    }
    for (let m = 0; m < N_MELS; m++) {
      let s = 0;
      const base = m * N_BINS;
      for (let b = 0; b < N_BINS; b++) s += MEL[base + b] * power[b];
      const v = Math.log10(Math.max(s, 1e-10));
      feat[m * N_FRAMES + f] = v;
      if (v > max) max = v;
    }
  }
  const floor = max - 8;
  for (let i = 0; i < feat.length; i++) feat[i] = (Math.max(feat[i], floor) + 4) / 4;
  return feat;
}

/** 발화 오디오를 모아 두는 버퍼 (최근 8초) */
export class TurnFeatureBuffer {
  private chunks: Float32Array[] = [];
  private length = 0;

  reset() {
    this.chunks = [];
    this.length = 0;
  }

  push(samples: Float32Array) {
    this.chunks.push(samples);
    this.length += samples.length;
    while (this.length - this.chunks[0].length >= N_SAMPLES) this.length -= this.chunks.shift()!.length;
  }

  build(): Float32Array {
    const a = new Float32Array(this.length);
    let o = 0;
    for (const c of this.chunks) { a.set(c, o); o += c.length; }
    return computeFeatures(a);
  }
}
