// 한국어 문장 + 합성 음성(PCM) → 음절별 입모양 타임라인
//  · 입모양 종류는 글자의 모음에서: ㅏ→아, ㅗ→오, ㅜ→우, ㅣ→이, ㅔ/ㅐ→에, 이중모음은 섞어서
//  · 입술을 다무는 자음(ㅁ·ㅂ·ㅃ·ㅍ)은 음절 처음/끝에서 입을 닫는다
//  · 시간은 실제 음성의 소리 나는 구간에 음절을 배분하고, 음절 경계를 소리 세기가 꺼지는 지점에 맞춘다
// 소리 크기(입 벌림 정도)는 재생 중 실제 음량을 따르므로, 여기서는 "모양"과 "닫힘"만 정한다.
import type { Visemes } from './lipSync';

export interface SyllableSeg {
  t0: number;            // 문장 음성 시작 기준 초
  t1: number;
  shape: Partial<Visemes>;
  closeStart: boolean;   // 양순음 초성 → 시작할 때 입술 닫힘
  closeEnd: boolean;     // 양순음 받침 → 끝날 때 입술 닫힘
  char: string;
  wordStart: number;     // 문장 안 글자 위치 (몸짓 타이밍 계산용)
}

// 중성 21개: ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅘ ㅙ ㅚ ㅛ ㅜ ㅝ ㅞ ㅟ ㅠ ㅡ ㅢ ㅣ
const VOWEL_SHAPES: Partial<Visemes>[] = [
  { aa: 1 }, { ee: 0.9, aa: 0.2 }, { aa: 1 }, { ee: 0.9, aa: 0.2 },
  { aa: 0.55, oh: 0.5 }, { ee: 1 }, { aa: 0.55, oh: 0.5 }, { ee: 1 },
  { oh: 1 }, { ou: 0.35, aa: 0.75 }, { ou: 0.3, ee: 0.75 }, { ou: 0.35, ee: 0.7 },
  { oh: 1 }, { ou: 1 }, { ou: 0.4, oh: 0.65 }, { ou: 0.3, ee: 0.75 },
  { ou: 0.4, ih: 0.7 }, { ou: 1 }, { ih: 0.75, ee: 0.25 }, { ih: 0.85, ee: 0.15 },
  { ih: 0.65, ee: 0.4 },
];
const BILABIAL_CHO = new Set([6, 7, 8, 17]);            // ㅁ ㅂ ㅃ ㅍ
const BILABIAL_JONG = new Set([10, 11, 14, 16, 17, 18, 26]); // ㄻ ㄼ ㄿ ㅁ ㅂ ㅄ ㅍ

interface Syl { char: string; shape: Partial<Visemes>; closeStart: boolean; closeEnd: boolean; weight: number; index: number }

export function textToSyllables(text: string): Syl[] {
  const out: Syl[] = [];
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const c = ch.codePointAt(0)!;
    if (c >= 0xac00 && c <= 0xd7a3) {
      const code = c - 0xac00;
      const jong = code % 28, jung = Math.floor(code / 28) % 21, cho = Math.floor(code / 588);
      out.push({
        char: ch, shape: VOWEL_SHAPES[jung], closeStart: BILABIAL_CHO.has(cho), closeEnd: BILABIAL_JONG.has(jong),
        weight: 1 + (jong ? 0.3 : 0) + (jung === 9 || jung === 10 || jung === 14 || jung === 15 ? 0.2 : 0), index: i,
      });
    } else if (/[a-zA-Z0-9]/.test(ch)) {
      // 영문·숫자는 대략 한 글자 = 반 음절
      out.push({ char: ch, shape: { aa: 0.6, ee: 0.3 }, closeStart: /[bmp]/i.test(ch), closeEnd: false, weight: 0.5, index: i });
    }
  }
  return out;
}

/** 10ms 단위 dB 포락선 */
function envelope(samples: Int16Array, rate: number) {
  const hop = Math.round(rate * 0.01);
  const env: number[] = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + hop; j++) s += samples[j] * samples[j];
    env.push(10 * Math.log10(s / hop / (32768 * 32768) + 1e-10));
  }
  return env;
}

/** 소리 나는 구간들 (minGap 프레임 미만의 틈은 메움) */
function voicedRegions(env: number[], thr: number, minGap: number): [number, number][] {
  const regions: [number, number][] = [];
  let start = -1, gap = 0;
  for (let i = 0; i < env.length; i++) {
    if (env[i] > thr) {
      if (start < 0) start = i;
      gap = 0;
    } else if (start >= 0 && ++gap >= minGap) {
      regions.push([start, i - gap + 1]);
      start = -1; gap = 0;
    }
  }
  if (start >= 0) regions.push([start, env.length - gap]);
  return regions.filter(([s, e]) => e - s >= 3);
}

/** 음절들을 소리 구간들에 가중치 비율로 배치하고, 경계를 에너지 골짜기로 당긴다 */
function place(syls: Syl[], regions: [number, number][], env: number[]): SyllableSeg[] {
  const voiced = regions.reduce((a, [s, e]) => a + (e - s), 0);
  const totalW = syls.reduce((a, s) => a + s.weight, 0);
  // 비율 → (구간, 프레임). 경계가 구간 끝에 걸리면 다음 구간 시작으로
  const toFrame = (frac: number, preferNext: boolean) => {
    let need = frac * voiced;
    for (let r = 0; r < regions.length; r++) {
      const [s, e] = regions[r];
      if (need < e - s || (need === e - s && !preferNext) || r === regions.length - 1) return { f: s + Math.min(need, e - s), r };
      need -= e - s;
    }
    return { f: regions[regions.length - 1][1], r: regions.length - 1 };
  };
  const segs: SyllableSeg[] = [];
  let acc = 0;
  let prev = toFrame(0, true);
  for (let i = 0; i < syls.length; i++) {
    acc += syls[i].weight;
    let end = toFrame(acc / totalW, false);
    if (end.r !== prev.r) end = { f: regions[prev.r][1], r: prev.r }; // 음절은 한 구간 안에서 끝남
    else if (i < syls.length - 1) {
      const lo = Math.max(Math.ceil(prev.f + 4), Math.floor(end.f - 6)), hi = Math.min(regions[end.r][1] - 2, Math.ceil(end.f + 6));
      let best = end.f, bestV = Infinity;
      for (let f = lo; f <= hi; f++) if (env[f] < bestV) { bestV = env[f]; best = f; }
      end = { f: best, r: end.r };
    }
    const s = syls[i];
    segs.push({ t0: prev.f * 0.01, t1: Math.max(prev.f + 3, end.f) * 0.01, shape: s.shape, closeStart: s.closeStart, closeEnd: s.closeEnd, char: s.char, wordStart: s.index });
    // 다음 음절 시작: 같은 구간이면 이어서, 구간 끝이면 다음 구간 시작
    const next = toFrame(acc / totalW, true);
    prev = end.f >= regions[end.r][1] - 1 && next.r > end.r ? { f: regions[next.r][0], r: next.r } : end;
  }
  return segs;
}

/** 문장 텍스트와 그 음성으로 음절 타임라인을 만든다 */
export function alignSyllables(text: string, samples: Int16Array, rate: number): SyllableSeg[] {
  const syls = textToSyllables(text);
  if (!syls.length || !samples.length) return [];
  const env = envelope(samples, rate);
  const max = Math.max(...env);
  const thr = Math.max(max - 30, -55);
  // 구(句) 단위 소리 구간: 150ms 이상 쉬면 다른 구
  const regions = voicedRegions(env, thr, 15);
  if (!regions.length) return [];

  // 문장부호로 나눈 구 개수가 소리 구간 개수와 같으면 구마다 자기 구간에 배치 (가장 정확)
  const chars = [...text];
  const phrases: Syl[][] = [[]];
  for (let i = 0; i < syls.length; i++) {
    if (i > 0 && chars.slice(syls[i - 1].index + 1, syls[i].index).some((c) => /[.!?,…~]/.test(c))) phrases.push([]);
    phrases[phrases.length - 1].push(syls[i]);
  }
  if (phrases.length === regions.length) return phrases.flatMap((p, k) => place(p, [regions[k]], env));
  // 안 맞으면 전체에 배치 (짧은 틈 메운 구간 기준)
  return place(syls, regions, env);
}
