// 숨소리 합성 (파일 없이) — 말하기 직전의 짧은 들숨 "흡"
//  흰 소음 → 대역 통과(입·코 공명 1~2.5kHz, 천천히 올라감) → 들숨 모양의 크기 변화
//  매번 조금씩 다르게 (길이·공명·세기) — 같은 소리가 반복되면 바로 기계처럼 들린다
export function inhaleSound(rate = 24000, opts: { dur?: number; gain?: number; deep?: boolean } = {}): Float32Array {
  const dur = opts.dur ?? (opts.deep ? 0.42 : 0.26) * (0.85 + Math.random() * 0.3);
  const n = Math.round(dur * rate);
  const out = new Float32Array(n);
  // 2차 대역 통과 필터 (RBJ biquad), 중심 주파수를 시간에 따라 조금 올림 (입이 열리며 공명이 바뀜)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const f0a = 900 + Math.random() * 400, f0b = f0a * (1.4 + Math.random() * 0.4);
  const Q = 0.9 + Math.random() * 0.5;
  // 저역 성분 (기관 울림) — 아주 약하게
  let lp = 0;
  const gain = (opts.gain ?? 0.09) * (opts.deep ? 1.4 : 1);
  for (let i = 0; i < n; i++) {
    const p = i / n;
    const f0 = f0a + (f0b - f0a) * p;
    const w0 = (2 * Math.PI * f0) / rate;
    const alpha = Math.sin(w0) / (2 * Q);
    const a0 = 1 + alpha;
    const b0 = alpha / a0, b2 = -alpha / a0, a1 = (-2 * Math.cos(w0)) / a0, a2 = (1 - alpha) / a0;
    const x = Math.random() * 2 - 1;
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    lp += (x - lp) * 0.02;
    // 들숨 모양: 빠르게 커졌다가 끝에서 툭 멈춤 (성대가 닫히며 말로 넘어감)
    const env = Math.pow(Math.sin(Math.PI * Math.min(1, p * 1.15) * 0.5), 1.6) * (p > 0.9 ? (1 - p) / 0.1 : 1);
    out[i] = (y * 0.9 + lp * 0.6) * env * gain;
  }
  return out;
}
