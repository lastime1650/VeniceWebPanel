// 사용자가 말을 마친 순간(LLM 대답 전, 0.1초 안)에 보이는 즉각적인 공감 반응.
// 사람은 상대 말을 다 듣자마자 표정이 먼저 반응하고, 대답은 그 뒤에 나온다.
import type { Emotion, Gesture } from './behavior';
import type { ClipKind } from './backchannels';

export interface InstantReaction {
  emotion: Emotion | null;
  intensity: number;
  gesture: Gesture;
  /** 대답이 늦어질 때 채울 필러 종류 (질문 등 생각이 필요한 경우) */
  filler: ClipKind | null;
  /** 말이 끝나자마자 소리로 내는 즉각 반응 ("아이고", "헐", "오~") */
  vocal: ClipKind | null;
  vocalProb: number;
}

const SAD = /(혼났|슬퍼|슬프|우울|힘들|아파|아팠|울었|울고|울어|짜증|속상|망했|떨어졌|헤어졌|죽겠|피곤|지쳤|외로|무서|걱정|불안|싫어|최악|다쳤|잃어버)/;
const HAPPY = /(좋아|좋았|신나|행복|합격|붙었|대박|최고|재밌|재미있|맛있|사랑|축하|성공|이겼|월급|선물|여행)/;
const SURPRISE = /(갑자기|놀랐|충격|미쳤|어떻게 이런|믿기지|헐)/;
const ANGRY = /(빡쳐|화나|열받|어이없|억울)/;

export function reactToUserText(text: string): InstantReaction {
  const question = /[?？]\s*$/.test(text) || /(뭐|어떻게|왜|언제|어디|누구|몇|어때|할까|볼까|있어\?|알아)/.test(text);
  if (SAD.test(text)) return { emotion: 'sad', intensity: 0.45, gesture: 'smallNod', filler: null, vocal: 'sympathy', vocalProb: 0.85 };
  if (ANGRY.test(text)) return { emotion: 'sad', intensity: 0.35, gesture: 'nod', filler: null, vocal: 'sympathy', vocalProb: 0.7 };
  if (SURPRISE.test(text)) return { emotion: 'surprised', intensity: 0.45, gesture: 'ack', filler: null, vocal: 'surprise', vocalProb: 0.8 };
  if (HAPPY.test(text)) return { emotion: 'happy', intensity: 0.5, gesture: 'ack', filler: null, vocal: 'positive', vocalProb: 0.8 };
  if (question) return { emotion: null, intensity: 0, gesture: 'think', filler: 'think', vocal: null, vocalProb: 0 };
  return { emotion: null, intensity: 0, gesture: 'ack', filler: null, vocal: 'listen', vocalProb: 0.35 };
}
