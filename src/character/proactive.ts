// 먼저 말 걸기 연출가 — 캐릭터가 대답만 하는 게 아니라 대화를 함께 이끌게 한다.
//  · 통화가 연결되면 먼저 인사
//  · 공백이 생기면: 하던 얘기 잇기 / 질문을 쉽게 바꾸기 / 자기 얘기 / 새 화제 / 주변에 눈에 띈 것 / 안부
//  · 기다리는 시간은 고정이 아니다 (정해진 타이머처럼 느껴지지 않게):
//     - 이 사용자가 평소 얼마 만에 대답을 시작하는지 배워서 그 몇 배만큼 기다림 (빨리 답하는 사람이면 짧게)
//     - 방금 질문했는지, 몇 번째 말 걸기인지, 캐릭터 기분(들뜨면 빨리·처지면 느리게)
//     - 사람의 반응 시간처럼 로그정규 분포로 흔들림
//  · 말 걸기 전 공백에도 몸은 살아 있다: 고개 갸웃·기대하는 눈빛·딴 데 보기, 가끔 "음…" (LLM 없이)
//  · 글 채팅(핸즈프리 아님): 글을 쓰기 시작하면 바로 기다림 (쓰는 중엔 말 걸지 않음)
//  · 연속 4번 말을 걸어도 반응이 없으면 더는 재촉하지 않고 기다림 (사용자가 말하면 초기화)

export type ProactiveKind =
  | 'opening' | 'follow_up' | 'self_disclosure' | 'new_topic' | 'check_in' | 'unanswered_question' | 'surroundings'
  /** 말 없이 몸짓만 (공백을 채우는 작은 반응) */
  | 'beat';

export interface ProactiveState {
  busy: boolean;          // LLM 생성 중
  speaking: boolean;      // 캐릭터 소리 재생 중
  userSpeaking: boolean;  // 사용자 말하는 중·끝 판정 대기 중·글 쓰는 중
  lastAssistant: string;  // 캐릭터의 마지막 말
  hasHistory: boolean;
  /** 글 채팅 (사용자가 글로 답함) */
  text?: boolean;
  /** 캐릭터 기분의 들뜬 정도: -1(처짐) ~ +1(들뜸) */
  mood?: number;
  /** 주변 상황(길거리 등)이 있어 그 얘기를 꺼낼 수 있음 */
  hasSituation?: boolean;
}

export interface ProactiveAction {
  kind: ProactiveKind;
  silentSec: number;
  /** 대화 기록에 남길 상황 표시 (LLM이 사용자 '말'로 착각하지 않도록 괄호) */
  marker: string;
  /** LLM에게 줄 지시 */
  directive: string;
  /** beat: 몸짓 이름 */
  gesture?: string;
  /** beat: 작게 내는 소리 (맞장구 클립 종류) */
  vocal?: 'think';
}

let clockOverride: (() => string) | null = null;
/** 상황(맵) 속 시각을 쓰게 함 (null이면 실제 시각) */
export function setClockDesc(fn: (() => string) | null) { clockOverride = fn; }

function timeDesc() {
  if (clockOverride) return clockOverride();
  const d = new Date();
  const h = d.getHours();
  const part = h < 5 ? '새벽' : h < 11 ? '아침' : h < 14 ? '점심 무렵' : h < 18 ? '오후' : h < 22 ? '저녁' : '밤';
  return `${d.toLocaleDateString('ko-KR', { weekday: 'long' })} ${part} ${h % 12 || 12}시 ${d.getMinutes()}분`;
}

// 사람은 몇 초 조용하다고 "왜 말이 없어?"라고 하지 않는다 — 그냥 대화를 이어간다
const CALM = '조용하다·말이 없다·대답이 없다·놀랐냐는 얘기는 절대 꺼내지 말고, 원래 대화하던 사람처럼 자연스럽게.';

function directiveFor(kind: ProactiveKind, sec: number, hasHistory: boolean): string {
  switch (kind) {
    case 'opening':
      return `사용자가 방금 영상통화에 들어왔다. 지금은 ${timeDesc()}. 네가 먼저 반갑게 말을 건다. ${hasHistory ? '앞서 나눈 이야기가 있으면 자연스럽게 이어서 안부를 묻는다.' : '시간대에 어울리는 인사와 가벼운 질문 하나.'} 1~2문장.`;
    case 'unanswered_question':
      return `네가 한 질문에 사용자가 아직 대답을 안 했다. 질문을 더 쉽고 가볍게 바꾸거나, 네 대답을 먼저 예시로 들려줘라. ${CALM} 1~2문장.`;
    case 'follow_up':
      return `사용자는 듣고 있다. 방금 나눈 이야기에 이어서 네 생각이나 비슷한 경험을 한마디 덧붙여라. 질문은 꼭 필요할 때만 하나. ${CALM} 1~2문장.`;
    case 'self_disclosure':
      return `지금 화제와 이어지는 네 얘기를 꺼내라: 네가 겪은 구체적인 일 하나(오늘 있었던 일, 예전 경험, 요즘 빠진 것)를 실제 있었던 것처럼 짧게. "아 근데 나…" 같은 자연스러운 연결로. ${CALM} 1~2문장.`;
    case 'new_topic':
      return `하던 얘기는 일단락됐다. 지금 시간(${timeDesc()})이나 앞서 사용자가 말했던 것에서 떠올린 새 화제를 "아 맞다" 같은 연결어로 꺼내라. ${CALM} 1~2문장.`;
    case 'surroundings':
      return `지금 네 주변(상황 설명에 있는 보이는 것·들리는 것·날씨·지나가는 사람이나 차) 중 방금 눈에 띈 것 하나를 통화 상대에게 툭 말한다. 원하면 카메라로 비춰 주거나 그쪽으로 다가가도 된다. ${CALM} 1~2문장.`;
    case 'check_in':
      return `사용자가 ${sec}초 넘게 말이 없다. 부담 주지 않게 바쁜지·피곤한지 가볍게 묻거나, 편하게 있어도 된다고 말해라. 한 문장.`;
    case 'beat':
      return '';
  }
}

/** 표준정규 난수 (Box–Muller) */
function gauss() {
  const u = 1 - Math.random(), v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** 가중치로 하나 고르기 */
function pickWeighted<T extends string>(w: Partial<Record<T, number>>): T {
  const entries = Object.entries(w) as [T, number][];
  const total = entries.reduce((s, [, x]) => s + Math.max(0, x), 0);
  let r = Math.random() * total;
  for (const [k, x] of entries) { r -= Math.max(0, x); if (r <= 0) return k; }
  return entries[entries.length - 1][0];
}

interface Plan {
  /** 말을 걸 시각 (공백 시작부터 초) */
  at: number;
  beats: { at: number; gesture: string; vocal?: 'think'; done: boolean }[];
}

export class ProactiveDirector {
  enabled = true;
  /** 시험용으로 바꿀 수 있는 시계 (ms) */
  clock = () => performance.now();
  /** 사용자가 캐릭터 말이 끝난 뒤 대답을 시작하기까지 걸린 시간의 이동 평균 (초) — 모드별로 배움 */
  readonly latency = { text: 4, voice: 1.6 };
  private quietSince = 0;
  private count = 0;          // 사용자 반응 없이 연속으로 먼저 말 건 횟수
  private openingPending = false;
  private openingDelay = 1.2;
  private wasActive = false;
  private lastActiveUser = false;
  private gapOpen = false;    // 캐릭터 말이 끝난 뒤 사용자가 아직 반응을 시작하지 않음
  private gapAt = 0;
  private plan: Plan | null = null;
  private lastKind: ProactiveKind | null = null;
  private beatUntil = 0;      // 공백 몸짓으로 낸 작은 소리는 '캐릭터가 말함'으로 치지 않음

  constructor() { this.quietSince = this.clock(); }

  /** 상황 이벤트(비·경적 등)로 캐릭터가 말했음 → 공백 타이머 초기화 */
  noteEvent() {
    this.quietSince = this.clock();
    this.plan = null;
  }

  /** 사용자가 말을 시작함 → 재촉 횟수 초기화. 인사 전에 사용자가 먼저 말했으면 인사는 생략 */
  noteUser() {
    this.quietSince = this.clock();
    this.count = 0;
    this.openingPending = false;
    this.plan = null;
  }

  /** 공백 몸짓으로 작은 소리("음…")를 냈음: 그 소리가 나는 동안은 '캐릭터가 말함'으로 치지 않음 (공백이 다시 시작되지 않게) */
  beatSound(seconds: number) {
    this.beatUntil = this.clock() + seconds * 1000 + 250;
  }

  /** 화면을 안 보고 있는 동안 (다른 탭 등): 공백 시간을 세지 않음 */
  hold() {
    this.quietSince = this.clock();
    this.plan = null;
    this.gapOpen = false;
  }

  /** 통화 시작 시 먼저 인사하도록 예약 (곧바로가 아니라 0.8~2초 뒤 — 매번 같지 않게) */
  requestOpening() {
    this.openingPending = true;
    this.openingDelay = 0.8 + Math.random() * 1.2;
    this.quietSince = this.clock();
  }

  reset() {
    this.count = 0;
    this.openingPending = false;
    this.plan = null;
    this.quietSince = this.clock();
  }

  /** 이번 공백을 어떻게 보낼지: 말을 걸 시각과 그 전의 작은 몸짓들 */
  private makePlan(s: ProactiveState): Plan {
    const text = !!s.text;
    const plain = s.lastAssistant.replace(/\[[a-zA-Z]+\]|[(（][^)）]*[)）]/g, '').trim();
    const asked = /[?？]\s*$/.test(plain);
    // 이 사용자가 보통 대답을 시작하는 데 걸리는 시간
    const L = text ? clamp(this.latency.text, 2, 12) : clamp(this.latency.voice, 0.7, 4);
    // 그 몇 배를 기다릴지: 질문 뒤엔 더, 말 걸기가 거듭될수록 더
    const k = this.count === 0 ? (asked ? 1.8 : 1.3) : this.count === 1 ? 2.6 : this.count === 2 ? 3.8 : 7;
    const moodMul = 1 - 0.25 * clamp(s.mood ?? 0, -1, 1); // 들뜸 → 빨리, 처짐 → 느긋
    const raw = k * L * moodMul * Math.exp(0.32 * gauss()); // 사람의 반응 시간처럼 오른쪽으로 긴 분포
    const min = (text ? 3 : 1.3) * (1 + 0.5 * this.count); // 거듭될수록 최소 간격도 길게
    const max = this.count === 0 ? (text ? 13 : 6.5) : text ? 30 + this.count * 15 : 12 + this.count * 6;
    // 상한·하한에 딱 붙어 매번 같은 초가 나오지 않게: 상한 근처는 완만하게 눌러 주고, 끝에 조금 흔듦
    const knee = max * 0.7;
    const soft = raw <= knee ? raw : knee + (max - knee) * (1 - Math.exp(-(raw - knee) / (max - knee)));
    const at = Math.max(min, soft) * (0.92 + Math.random() * 0.16);
    // 기다리는 동안의 몸짓: 질문했으면 기대하는 눈빛, 아니면 딴 데 보거나 생각하는 듯
    const beats: Plan['beats'] = [];
    const pool = asked ? ['tilt', 'leanIn', 'smallNod', 'glance'] : ['glance', 'think', 'tilt', 'stretchNeck', 'smallNod'];
    const pickG = () => pool[Math.floor(Math.random() * pool.length)];
    if (at > (text ? 3.5 : 2.4) && Math.random() < 0.75) beats.push({ at: at * (0.3 + Math.random() * 0.3), gesture: pickG(), done: false });
    if (at > 7 && Math.random() < 0.45) {
      // 두 번째는 가끔 작은 소리("음…")와 함께 — 첫 공백에서 질문 직후엔 내지 않음
      const vocal = (this.count > 0 || !asked) && Math.random() < 0.35 ? 'think' as const : undefined;
      beats.push({ at: at * (0.68 + Math.random() * 0.17), gesture: vocal ? 'think' : pickG(), vocal, done: false });
    }
    return { at, beats };
  }

  /** 무슨 말로 공백을 깰지 (같은 방식이 연달아 나오지 않게) */
  private chooseKind(s: ProactiveState, asked: boolean): ProactiveKind {
    const sit = s.hasSituation ? 1 : 0;
    const w: Partial<Record<ProactiveKind, number>> =
      this.count === 0
        ? asked ? { unanswered_question: 0.65, follow_up: 0.1, surroundings: 0.25 * sit } : { follow_up: 0.5, self_disclosure: 0.2, surroundings: 0.3 * sit }
        : this.count < 3 ? { self_disclosure: 0.35, new_topic: 0.35, surroundings: 0.3 * sit }
          : { check_in: 0.55, new_topic: 0.25, surroundings: 0.2 * sit };
    if (this.lastKind && w[this.lastKind] != null) w[this.lastKind] = w[this.lastKind]! * 0.25;
    return pickWeighted(w);
  }

  /** 주기적으로 호출. 지금 먼저 말하거나 몸짓할 차례면 행동을 돌려준다 */
  tick(s: ProactiveState): ProactiveAction | null {
    const now = this.clock();
    const active = s.busy || s.userSpeaking || (s.speaking && now > this.beatUntil);
    if (active) {
      // 캐릭터 말이 끝난 뒤 사용자가 반응을 시작하기까지 걸린 시간 → 이 사람의 속도를 배움
      if (s.userSpeaking && this.gapOpen) {
        const onset = (now - this.gapAt) / 1000;
        const key = s.text ? 'text' : 'voice';
        if (onset > 0.2 && onset < 40) this.latency[key] = this.latency[key] * 0.7 + onset * 0.3;
        this.gapOpen = false;
      }
      this.quietSince = now;
      this.wasActive = true;
      this.lastActiveUser = s.userSpeaking;
      this.plan = null;
      return null;
    }
    if (this.wasActive) {
      this.wasActive = false;
      this.quietSince = now;
      // 캐릭터가 말을 마친 직후부터 사용자의 반응 시간을 잼
      if (!this.lastActiveUser) { this.gapOpen = true; this.gapAt = now; }
    }
    if (!this.enabled) return null;
    const quiet = (now - this.quietSince) / 1000;

    if (this.openingPending) {
      if (quiet < this.openingDelay) return null;
      this.openingPending = false;
      this.quietSince = now;
      return { kind: 'opening', silentSec: 0, marker: '(영상통화 연결됨)', directive: directiveFor('opening', 0, s.hasHistory) };
    }
    if (!s.hasHistory || this.count >= 4) return null;

    if (!this.plan) this.plan = this.makePlan(s);
    for (const b of this.plan.beats) {
      if (!b.done && quiet >= b.at) {
        b.done = true;
        return { kind: 'beat', silentSec: Math.round(quiet), marker: '', directive: '', gesture: b.gesture, vocal: b.vocal };
      }
    }
    if (quiet < this.plan.at) return null;

    const plain = s.lastAssistant.replace(/\[[a-zA-Z]+\]|[(（][^)）]*[)）]/g, '').trim();
    const kind = this.chooseKind(s, /[?？]\s*$/.test(plain));
    this.count++;
    this.lastKind = kind;
    this.quietSince = now;
    this.plan = null;
    const sec = Math.round(quiet);
    // 기록에 남는 상황 표시도 침묵 길이를 강조하지 않는다 (마지막 안부 확인만 시간 포함)
    const marker = kind === 'check_in' ? `(사용자 ${sec}초째 말없이 있음)` : '(대화가 잠깐 멈춤)';
    return { kind, silentSec: sec, marker, directive: directiveFor(kind, sec, s.hasHistory) };
  }
}
