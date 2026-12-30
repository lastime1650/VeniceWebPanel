// 받아쓴 한국어 문장의 끝말로 "말이 끝났는지" 힌트를 준다 (Smart Turn 억양 판단 보조).
// 0단계 시험에서 Smart Turn이 틀린 유형("그게 그러니까", "영화 보고")을 잡기 위한 규칙.

export type EndingHint = 'complete' | 'incomplete' | 'unknown';

const FILLER_END = /(^|\s)(음+|어+|으+|그+|저기|저|그러니까|근데|그런데|그래서|그리고|그니까|아니|막|약간|뭐|그게|있잖아|있지|그러면|그럼|일단|아무튼)$/;
// 연결어미·조사로 끝남 → 말이 이어질 가능성 높음
const CONNECTIVE_END = /(고|서|는데|은데|인데|던데|ㄴ데|니까|으니까|면서|으면서|거든|지만|려고|으려고|다가|든지|자마자|도록|어서|아서|해서|고서|구요|고요|랑|이랑|하고|에서|에게|한테|부터|까지|처럼|보다|으로|로|와|과|을|를|이|가|은|는|도|만|의|에)$/;
// 종결어미 → 끝났을 가능성 높음
const FINAL_END = /(라|워|봐|줘|돼|써|와|요|죠|다|까|니|냐|네|래|자|지|야|어|아|여|군|구나|걸|게|대|해|함|임|음|ㅋ|ㅎ)$/;

// 종결어미와 끝 글자가 같은 연결어미·조사 ("비가 오니까", "집에 가자마자", "친구에게", "그게 아니라") → FINAL_END보다 먼저 본다
//  "-ㅂ니까"(합니까·먹습니까)는 묻는 말의 끝, "왔나 보다"·"왔나보다"는 혼잣말의 끝이라 제외
const LONG_CONNECTIVE = /(자마자|에게|아니라|느라|[^나가까]보다)$/;
const becauseEnd = (w: string) => {
  if (!/니까$/.test(w)) return false;
  const prev = w.charCodeAt(w.length - 3) - 0xac00; // '니까' 앞 글자의 받침이 ㅂ(17)이면 "-ㅂ니까"
  return !(prev >= 0 && prev < 11172 && prev % 28 === 17);
};

export function koreanEndingHint(raw: string): EndingHint {
  const text = raw.trim();
  if (!text) return 'unknown';
  // 문장부호가 가장 강한 신호 (ASR이 억양을 보고 붙임)
  if (/[?!？！]\s*$/.test(text)) return 'complete';
  if (/(,|…|\.\.\.|-)\s*$/.test(text)) return 'incomplete';
  const t = text.replace(/[.。\s]+$/, '');
  if (FILLER_END.test(t)) return 'incomplete';
  const last = t.split(/\s+/).pop() || '';
  if (LONG_CONNECTIVE.test(last) || becauseEnd(last)) return 'incomplete';
  if (FINAL_END.test(last) && !/(서|고)$/.test(last)) return 'complete';
  if (CONNECTIVE_END.test(last)) return 'incomplete';
  return 'unknown';
}

// 캐릭터가 말하는 중 사용자의 짧은 소리가 "맞장구"인지 (끊지 말고 계속 말해야 함)
const BACKCHANNEL = /^(응+|웅+|엉+|어+|네+|예+|음+|흠+|아+|오+|와+|헐+|대박|진짜|정말|그치|그쵸|그렇지|그렇구나|그래|그래그래|맞아|맞아요|맞지|아하|오호|오케이|ㅇㅇ|ㅋ+|하하+|헤+|흐+|우와|아이고)$/;

const BACKCHANNEL_WORDS = ['대박', '진짜', '정말', '그치', '그쵸', '그렇지', '그렇구나', '그래', '맞아', '맞아요', '맞지', '아하', '오호', '오케이', '우와', '아이고'];

/**
 * allowPartialLast: 말하는 도중에 받아쓴 경우 마지막 단어가 잘려 있을 수 있음("헐 대" ← "헐 대박")
 */
export function isBackchannel(raw: string, opts: { allowPartialLast?: boolean } = {}): boolean {
  const words = raw.split(/[\s.,!?~…'"]+/).filter(Boolean);
  if (!words.length) return true; // 의미 없는 소리
  if (words.join('').length > 10 || words.length > 3) return false;
  // "헐 대박", "아 진짜", "응응 맞아"처럼 맞장구 말만으로 이루어졌으면 맞장구
  return words.every((w, i) =>
    BACKCHANNEL.test(w) || /^(응|어|네|음|아|오)+$/.test(w) ||
    (opts.allowPartialLast && i === words.length - 1 && BACKCHANNEL_WORDS.some((b) => b.startsWith(w))));
}
