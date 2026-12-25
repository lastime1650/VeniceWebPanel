// 하늘 복사휘도 → SH L2 (9계수, 실수 SH, three SphericalHarmonics3 / getShIrradianceAt 과 같은 기저·순서)
//  E_sky(n) = SH 조도(n) × (SVF 가시성 비) — SPEC §6.5. 하늘은 지평선 위만 (아래는 0: 땅 되튐은 DDGI 몫, §6.1 이중 계산 금지)
//  three 에 기대지 않음 (Node 시험: scripts/render/gi-tests/sky.test.ts)

export type SH9 = Float32Array;   // 9 × rgb = 27

/** 실수 SH 기저 (three SphericalHarmonics3.getBasisAt 과 같은 순서) */
export function shBasis(x: number, y: number, z: number, out = new Float64Array(9)) {
  out[0] = 0.282095;
  out[1] = 0.488603 * y; out[2] = 0.488603 * z; out[3] = 0.488603 * x;
  out[4] = 1.092548 * x * y; out[5] = 1.092548 * y * z; out[6] = 0.315392 * (3 * z * z - 1); out[7] = 1.092548 * x * z; out[8] = 0.546274 * (x * x - y * y);
  return out;
}

/** 조도 (three getShIrradianceAt 과 같은 상수) */
export function shIrradiance(sh: ArrayLike<number>, x: number, y: number, z: number): [number, number, number] {
  const c = (k: number, ch: number) => sh[k * 3 + ch];
  const out: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    out[ch] = c(0, ch) * 0.886227
      + c(1, ch) * 2.0 * 0.511664 * y + c(2, ch) * 2.0 * 0.511664 * z + c(3, ch) * 2.0 * 0.511664 * x
      + c(4, ch) * 2.0 * 0.429043 * x * y + c(5, ch) * 2.0 * 0.429043 * y * z + c(6, ch) * (0.743125 * z * z - 0.247708)
      + c(7, ch) * 2.0 * 0.429043 * x * z + c(8, ch) * 0.429043 * (x * x - y * y);
  }
  return out;
}

/** 방향 함수 → SH (구 위 고른 표본 n 개, 피보나치) */
export function projectSH(L: (x: number, y: number, z: number) => [number, number, number], n = 16384): SH9 {
  const acc = new Float64Array(27), b = new Float64Array(9);
  const ga = Math.PI * (3 - Math.sqrt(5)), w = (4 * Math.PI) / n;
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * ga;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const v = L(x, y, z);
    shBasis(x, y, z, b);
    for (let k = 0; k < 9; k++) for (let ch = 0; ch < 3; ch++) acc[k * 3 + ch] += v[ch] * b[k] * w;
  }
  return Float32Array.from(acc);
}

/** three 좌표(Y 위) 기준. 참조 단위(log-gi.md): 수평 조도 E_h = π */
export const SKY = {
  /** 균일 하늘 1, 지평선 위만 */
  uniformUpper: () => projectSH((_x, y) => (y > 0 ? [1, 1, 1] : [0, 0, 0])),
  /** CIE 표준 흐린 하늘 L = Lz(1+2cosθ)/3, Lz = 9/7 → E_h = π */
  cieOvercast: (Lz = 9 / 7) => projectSH((_x, y) => { const v = y > 0 ? (Lz * (1 + 2 * y)) / 3 : 0; return [v, v, v]; }),
};

/** 지평선 위 하늘만 있는 '탁 트인' 상태에서, 법선 n 면의 코사인 가중 하늘 보임 (SVF 부호화의 기준값): 0.5 + 0.5 n.y */
export const openVisibility = (ny: number) => 0.5 + 0.5 * ny;

/** 원뿔 보정 S (GILight.skyIrradiance 와 같은 식, CPU 기준).
 *  하늘을 높이각만의 함수 L(θ) = a + b·cosθ (위 반구만) 로 보고, a·b 는 SH 0·1 차 모멘트에서 정확히 풂 (지평선 계단의 SH 울림이 없음 — CIE 흐림은 이 꼴 그대로).
 *  보이는 하늘 = 천정 둘레 원뿔 (보이는 코사인 몫 1 − c² = ratio). S = 원뿔 안 코사인 무게 평균 / 반구 평균. GPU 는 보이는 방향 평균 높이가 높을 때만 이 값을 씀 (지평선 띠는 1) */
export function coneSkyScale(sh: ArrayLike<number>, _bx: number, by: number, _bz: number, ratio: number): [number, number, number] {
  const c = Math.sqrt(Math.min(0.98, Math.max(0, 1 - ratio)));
  const g = (1 - c * c * c) / Math.max(0.02, 1 - c * c);
  const out: [number, number, number] = [1, 1, 1];
  for (let ch = 0; ch < 3; ch++) {
    const M0 = sh[ch] / (0.282095 * 2 * Math.PI), M1 = sh[3 + ch] / (0.488603 * 2 * Math.PI);
    const b = 12 * (M1 - M0 / 2) * Math.max(0, by), a = M0 - b / 2;
    const hemi = a + (2 * b) / 3, cone = a + ((2 * b) / 3) * g;
    out[ch] = hemi > 1e-5 ? Math.min(2, Math.max(0.5, cone / hemi)) : 1;
  }
  return out;
}
