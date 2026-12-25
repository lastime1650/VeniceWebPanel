// 캐릭터가 하는 말의 내용에 맞춰 몸짓을 계획한다 (음절 타임라인으로 정확한 단어 시점에)
//  LLM이 괄호로 몸짓을 직접 넣었으면 그게 우선이고, 여기서는 빈 곳만 채운다.
//  "나도/내가" → 자기 가슴, "너는/네가" → 손바닥 내밀기, "아니/글쎄" → 고개 젓기, "모르겠어" → 양손 펼치기/으쓱,
//  "ㅋㅋ/웃기다" → 웃음, "민망/부끄" → 머리 긁적·수줍음, "축하/대박" → 손뼉, "진짜/엄청" 강조 → 손 박자,
//  질문 끝 → 고개 갸웃 + 눈썹 올림, 평서문 끝 → 작은 끄덕
import type { Emotion, Gesture } from './behavior';
import type { SyllableSeg } from './koreanVisemes';

export interface PlannedAction {
  at: number; // 문장 음성 시작 기준 초
  gesture?: Gesture;
  emotion?: { name: Emotion; intensity: number; hold: number };
}

const ARM = new Set<Gesture>(['selfPoint', 'offer', 'openBoth', 'chin', 'headScratch', 'mouthCover', 'clap', 'wave', 'beatL', 'beatR', 'beatBoth', 'shrug', 'yawn']);

const RULES: { re: RegExp; gestures: Gesture[]; prob: number }[] = [
  { re: /(ㅋㅋ|하하|웃기|웃겨|빵 터)/, gestures: ['laugh', 'mouthCover'], prob: 0.75 },
  { re: /(민망|부끄|쑥스|창피)/, gestures: ['headScratch', 'shy'], prob: 0.7 },
  { re: /(축하|잘됐|대박|최고|멋지)/, gestures: ['clap'], prob: 0.45 },
  { re: /(모르겠|글쎄|어쩔 수|그냥 뭐)/, gestures: ['openBoth', 'shrug'], prob: 0.6 },
  { re: /(고마워|감동|진심|솔직히)/, gestures: ['selfPoint'], prob: 0.5 },
  { re: /(나도|나는|내가|난 |저도|저는|제가|내 생각)/, gestures: ['selfPoint'], prob: 0.45 },
  { re: /(너는|너도|네가|니가|넌 |너 |당신|너한테)/, gestures: ['offer'], prob: 0.4 },
  { re: /(아니|아냐|별로|안 돼|싫어)/, gestures: ['shake'], prob: 0.65 },
  { re: /(그러니까|말하자면|있잖아)/, gestures: ['openBoth', 'beatBoth'], prob: 0.45 },
  { re: /(진짜|정말|엄청|완전|너무|되게)/, gestures: ['beatR', 'beatL', 'beatBoth'], prob: 0.4 },
  { re: /(음…|음\.\.\.|어디 보자|생각해 보면|글쎄다)/, gestures: ['chin', 'think'], prob: 0.8 },
];

export function planSpeechGestures(say: string, segs: SyllableSeg[], opts: { llmGestures?: Gesture[] } = {}): PlannedAction[] {
  if (!segs.length) return [];
  const llm = opts.llmGestures || [];
  const out: PlannedAction[] = [];
  const timeAt = (charIndex: number) => (segs.find((s) => s.wordStart >= charIndex) ?? segs[segs.length - 1]).t0;
  let armUsed = llm.some((g) => ARM.has(g)) ? 1 : 0;
  const skipRules = llm.length >= 2;

  if (!llm.length && /^(응|어|맞아|그래|그치|당연|물론|좋아)/.test(say) && Math.random() < 0.7) out.push({ at: segs[0].t0, gesture: 'nod' });

  if (!skipRules) {
    for (const r of RULES) {
      const m = r.re.exec(say);
      if (!m || Math.random() > r.prob) continue;
      const g = r.gestures[Math.floor(Math.random() * r.gestures.length)];
      if (llm.includes(g)) continue;
      if (ARM.has(g)) { if (armUsed >= 1) continue; armUsed++; }
      out.push({ at: Math.max(0, timeAt(m.index) - 0.12), gesture: g });
      if (out.length >= 2) break;
    }
  }

  const last = segs[segs.length - 1];
  if (/[?？]\s*$/.test(say)) {
    // 질문: 끝에서 눈썹 올리고 고개 살짝 갸웃 → 상대 대답을 기다리는 얼굴
    out.push({ at: Math.max(0, last.t0 - 0.15), emotion: { name: 'surprised', intensity: 0.18, hold: 0.7 } });
    if (!llm.includes('tilt') && Math.random() < 0.6) out.push({ at: Math.max(0, last.t0 - 0.1), gesture: Math.random() < 0.3 ? 'leanIn' : 'tilt' });
  } else if (Math.random() < 0.35) {
    out.push({ at: Math.max(0, last.t1 - 0.25), gesture: 'smallNod' });
  }

  // 0.35초 안에 몰린 동작은 하나만
  out.sort((a, b) => a.at - b.at);
  return out.filter((a, i) => i === 0 || a.at - out[i - 1].at > 0.35 || !a.gesture || !out[i - 1].gesture);
}
