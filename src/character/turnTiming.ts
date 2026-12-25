// 사람 같은 대답 간격 — "빠를수록 좋다"가 아니라 "사람처럼".
//  대화 연구(여러 언어의 질문-대답 간격): 가장 흔한 간격은 0~0.3초, 평균 약 0.2초.
//  · 가벼운 맞받기·신난 대화: 더 짧음 (겹치기도 함)
//  · 질문에 대한 대답: 짧음 (0.2~0.3초)
//  · 무거운 얘기(슬픔·걱정·고백): 바로 받아치면 오히려 가볍게 들림 → 잠깐 말을 고름 (0.7~1.2초)
//  · 상대가 길게 말했으면 조금 더 (다 듣고 정리하는 시간)
//  매번 같은 간격이면 기계 같으므로 로그정규분포에서 뽑는다.
import type { Heard } from './conversation';
import type { VoiceStats } from './turnManager';

const gauss = () => {
  let u = 0, v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

export interface GapContext {
  heard?: Heard | null;
  text: string;
  voice?: VoiceStats;
  /** 들으면서 이해한 게 없을 때 (글 채팅·너무 빨리 끝남): 단어로 짐작한 감정 */
  guess?: string | null;
}

export type GapKind = 'heavy' | 'question' | 'lively' | 'normal';

export function gapKind({ heard, text, guess }: GapContext): GapKind {
  const feel = heard?.feel || (guess === 'sad' ? 'sad' : guess === 'happy' ? 'happy' : guess === 'surprised' ? 'surprised' : '');
  const inten = heard ? heard.intensity : guess ? 0.6 : 0;
  if (/sad|worried|touched|hurt|lonely|scared|슬|걱정|속상|미안/.test(feel) && inten >= 0.45) return 'heavy';
  if (heard?.turn === 'question' || /[?？]\s*$/.test(text)) return 'question';
  if (/happy|excited|amused|surprised|신|웃|놀/.test(feel) && inten >= 0.5) return 'lively';
  return 'normal';
}

/** 사용자 말이 끝난 뒤 캐릭터가 첫 소리를 내기까지의 목표 간격 (ms). 실제 시스템 지연이 더 길면 그게 그대로 간격이 됨 */
export function replyGap(c: GapContext): { ms: number; kind: GapKind } {
  const kind = gapKind(c);
  const median = kind === 'heavy' ? 850 : kind === 'question' ? 260 : kind === 'lively' ? 170 : 320;
  const sigma = kind === 'heavy' ? 0.28 : 0.4;
  let ms = median * Math.exp(sigma * gauss());
  if ((c.voice?.spanMs ?? 0) > 8000) ms += 120;
  return { ms: Math.round(Math.min(1600, Math.max(60, ms))), kind };
}
