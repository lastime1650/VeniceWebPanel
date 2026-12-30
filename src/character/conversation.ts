// 대화 파이프라인: (음성→글) → LLM 문장 스트림 → 문장마다 즉시 TTS 요청(선행) → 순서대로 이어 재생
// 각 문장이 실제로 들리기 시작하는 순간에 감정·제스처 이벤트를 발생시킨다.
import type { PcmPlayer } from './pcmPlayer';
import type { Emotion, Gesture } from './behavior';

export interface QwenVoice { name: string; language?: string; gender?: string; description?: string }
export type TtsEngine = 'xai' | 'qwen';
export interface RtConfig {
  llmModel: string; ttsModel: string; ttsVoice: string; asrModel: string; sampleRate: number; voices: string[];
  /** 이 PC의 로컬 Qwen TTS (감정 연기). 서버가 옛 버전이면 없음 */
  qwen?: { available: boolean; voices: QwenVoice[]; voice: string; canStart: boolean };
}
export interface SentenceEvent {
  index: number; raw: string; say: string; emotion: Emotion | null; intensity?: number | null; gestures: Gesture[]; cues: string[]; ms: number;
  /** LLM이 문장 속에 넣은 연출: at = say 안의 글자 위치 (그 단어를 말할 때) */
  actions?: SentenceAction[];
}
/** gesture: 몸짓 이름 또는 상황 속 행동 이름 (camRear, umbrellaOpen 등) */
/** cue: 괄호 지문 원문 (몸 이동 해석용), cmd: [[명령]] (몸 움직이기) */
export interface SentenceAction { at: number; gesture?: Gesture | string; emotion?: Emotion; intensity?: number; cue?: string; cmd?: string }
export interface TurnMetrics {
  asrMs?: number; firstTokenMs?: number; firstSentenceMs?: number; firstAudioMs?: number;
  /** 사용자가 멈칫한 사이 미리 시작해 둔 대답을 이어 받았는지 */
  drafted?: boolean;
}
/** synthetic: 사용자가 실제로 한 말이 아니라 상황 표시(침묵·통화 연결 등) */
export interface ChatMsg { role: 'user' | 'assistant'; content: string; synthetic?: boolean }

export interface RespondOptions {
  /** 먼저 말 걸기 등 지금 할 일 지시 (시스템 프롬프트에 추가) */
  directive?: string;
  /** 캐릭터의 지금 속마음 (태도에 반영) */
  thought?: string;
  /** 미리 생각해 둔 대사 — LLM 없이 바로 말함 */
  scripted?: string;
  /** 사용자 말이 끝나자마자 이미 소리로 낸 짧은 반응 ("아이고") → 같은 감탄사 반복 방지 */
  reacted?: string;
  /** userText가 실제 발화가 아닌 상황 표시인지 */
  synthetic?: boolean;
  /** 상대 말을 들으면서 이미 이해한 것 (대답이 이 이해에서 이어지게) */
  heard?: Heard | null;
  /** 상대 목소리에서 느껴지는 것 (작고 느림, 머뭇거림 …) */
  voice?: string;
  /** 첫 소리를 이 시각(performance.now) 전에는 내지 않음 — 사람 같은 대답 간격 (무거운 얘기엔 잠깐 말을 고름) */
  notBefore?: number;
  /** 대답 앞에 먼저 내는 짧은 반응 소리 ("헐", "아이고") — notBefore에 맞춰 대답보다 먼저 재생 */
  lead?: { samples: Int16Array; rate: number; onStart?: (ctxStart: number) => void };
}

/** 캐릭터가 상대 말을 들으면서 이해한 것 (/api/rt/listen) */
export interface Heard {
  /** 이 이해가 바탕으로 한 상대 말 */
  text: string;
  gist: string;
  /** 상대 기분·의도 */
  user: string;
  /** 들은 캐릭터의 감정 */
  feel: string;
  emotion: Emotion;
  intensity: number;
  react: string;
  gesture: Gesture | null;
  /** 저절로 튀어나오는 짧은 소리 ("헐", "아이고") — 없으면 "" */
  say: string;
  /** 뜻으로 본 말 끝: 이어지는 중 / 할 말 다 함 / 나한테 묻는 말 */
  turn: 'continue' | 'done' | 'question';
  /** 대답하고 싶은 방향 (속마음) */
  plan: string;
  ms: number;
}

/** 들으면서 이해하기: 상대가 지금까지 한 말 → 캐릭터의 이해 (빠르고 싼 모델 한 번) */
export async function listenTo(body: { text: string; final: boolean; messages: ChatMsg[]; persona: string; voice?: string; thought?: string; situation?: string; perceived?: string }, signal?: AbortSignal): Promise<Heard> {
  const r = await fetch('/api/rt/listen', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ ...body, messages: body.messages.slice(-8).map(({ role, content }) => ({ role, content })) }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error || `listen HTTP ${r.status}`);
  return { ...d, text: body.text } as Heard;
}

/** 대화를 기억에 합침 (서버가 캐릭터별로 저장). keepalive: 창을 닫는 중에도 보내지게 */
export function rememberConversation(persona: string, messages: ChatMsg[], keepalive = false) {
  const msgs = messages.filter((m) => !m.synthetic).slice(-30).map(({ role, content }) => ({ role, content }));
  if (!msgs.length) return Promise.resolve();
  return fetch('/api/rt/memory/update', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive,
    body: JSON.stringify({ persona, messages: msgs }),
  }).then(() => undefined).catch(() => undefined);
}

export interface ConversationEvents {
  /**
   * 문장을 소리 내기 직전: 문장 첫머리의 몸 명령을 먼저 내리고, 그 명령이 앞 일 뒤에 줄 섰으면 시작될 때까지 기다림
   * ("[[sit 벤치]] [[do 물 마시기]] 하, 시원하다!"는 벤치에 앉아 마실 때 말함). alive()가 false면 기다림을 그만둠
   */
  beforeSentence?: (s: SentenceEvent, alive: () => boolean) => Promise<void> | void;
  /** 로컬 Qwen을 골랐는데 엔진이 응답하지 않아 서버가 Venice 목소리로 대신 말함 */
  onTtsFallback?: () => void;
  onSentenceStart: (s: SentenceEvent) => void;
  /** 문장 음성을 전부 받았을 때 (입모양 타임라인·몸짓 타이밍 분석용). start = 재생 시작 ctx 시각 */
  onSentenceAudio: (s: SentenceEvent, samples: Int16Array, rate: number, start: number) => void;
  onAssistantText: (text: string, final: boolean) => void;
  onMetrics: (m: TurnMetrics) => void;
  onError: (msg: string) => void;
  onTurnEnd: () => void;
  /** 대답 글이 다 나왔을 때 (음성은 아직 재생 중일 수 있음) — 다음 생각을 미리 시작하는 용도 */
  onReplyText?: (historyWithReply: ChatMsg[]) => void;
  /** 진행 중이던 대답이 끊김 (입모양 예약 등 정리) */
  onInterrupt?: () => void;
  /** 말을 시작하기 직전 숨 들이쉬기 (몸·소리). ms = 들숨 길이 — 첫 문장은 들숨이 끝날 때 시작 */
  onInhale?: (ms: number, deep: boolean) => void;
}

/** 로컬 Qwen에 줄 연기 정보: 감정 태그·세기·괄호 지문, 뛰는 중인지 (서버가 영어 연기 지시로 바꿈) */
function ttsStyle(s: SentenceEvent, body?: string) {
  const tags = [...s.raw.matchAll(/\[([a-zA-Z]+)\]/g)].map((m) => m[1].toLowerCase());
  const running = body === 'running' || (s.actions ?? []).some((a) => a.cmd && /^(run|뛰기)(\s|$)/.test(a.cmd));
  return { emotion: s.emotion, intensity: s.intensity, tags, cues: s.cues, body: running ? 'running' : undefined };
}

export async function fetchRtConfig(): Promise<RtConfig> {
  const r = await fetch('/api/rt/config');
  if (!r.ok) throw new Error(`실시간 대화 서버 응답 없음 (HTTP ${r.status}). 서버를 재시작했는지 확인하세요.`);
  return r.json();
}

export async function transcribe(wav: Blob): Promise<{ text: string; ms: number }> {
  const form = new FormData();
  form.append('file', wav, 'speech.wav');
  form.append('language', 'ko');
  const r = await fetch('/api/rt/asr', { method: 'POST', body: form, signal: AbortSignal.timeout(10000) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error || `ASR HTTP ${r.status}`);
  return data;
}

/**
 * /api/rt/chat 응답(SSE)을 바로 읽기 시작해 이벤트를 쌓아 두는 흐름 — 나중에 붙어서 처음부터 꺼내 읽을 수 있다
 * (사용자가 멈칫한 사이에 대답을 미리 시작해 두었다가, 말이 끝났다고 확정되면 그대로 이어 받기 위해)
 */
class ChatStream {
  private q: { event: string; data: any }[] = [];
  private finished = false;
  private err: unknown = null;
  private wake: (() => void) | null = null;
  constructor(readonly ac: AbortController, body: object) { void this.run(body); }
  private async run(body: object) {
    try {
      const res = await fetch('/api/rt/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: this.ac.signal });
      if (!res.ok || !res.body) throw new Error(`LLM HTTP ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const event = block.match(/^event: (.+)$/m)?.[1];
          const dataStr = block.match(/^data: (.+)$/m)?.[1];
          if (!event || !dataStr) continue;
          this.q.push({ event, data: JSON.parse(dataStr) });
          this.wake?.();
        }
      }
    } catch (e) {
      this.err = e;
    } finally {
      this.finished = true;
      this.wake?.();
    }
  }
  async *events(): AsyncGenerator<{ event: string; data: any }> {
    for (;;) {
      if (this.q.length) { yield this.q.shift()!; continue; }
      if (this.finished) { if (this.err) throw this.err; return; }
      await new Promise<void>((r) => { this.wake = r; });
      this.wake = null;
    }
  }
}

// 즉시 반응으로 이미 소리 낸 감탄사를 대답 첫머리에서 또 하지 않게 (서버 stripLeadInterjection과 같은 규칙)
const LEAD_INTERJECTION = /^(?:(?:(?:헐|헉|아이고|아이구|에구|에휴|오+|우와|와+|응+|음+|흠+|아+|어+)(?:[\s,.!?…~]+|$))|(?:(?:진짜|정말|대박|어떡해|어떻게|맞아|그치|그렇구나)(?:[\s]*[,.!?…~]+[\s]*|$)))+/;
function stripLead(s: SentenceEvent): SentenceEvent {
  const m = s.say.match(LEAD_INTERJECTION);
  if (!m) return s;
  const cut = m[0].length;
  const say = s.say.slice(cut).trim();
  const rm = s.raw.match(/^((?:\s*(?:\[[a-zA-Z]+\]|[(（][^)）]*[)）]))*\s*)([\s\S]*)$/);
  const raw = rm ? `${rm[1]}${rm[2].replace(LEAD_INTERJECTION, '')}`.trim() : s.raw;
  return { ...s, say, raw, actions: s.actions?.map((a) => ({ ...a, at: Math.max(0, a.at - cut) })) };
}

export class Conversation {
  history: ChatMsg[] = [];
  /** 사용자가 멈칫한 사이 미리 시작해 둔 대답 (말이 끝났다고 확정되면 이어 받음) */
  private draft: { text: string; histLen: number; stream: ChatStream } | null = null;
  persona = '';
  voice?: string;
  /** 목소리 엔진: Venice xAI(기본) 또는 로컬 Qwen (문장마다 감정 연기 지시) */
  engine: TtsEngine = 'xai';
  /** 지금 몸 상태 (뛰는 중이면 숨찬 목소리) */
  ttsBody?: () => string | undefined;
  model?: string;
  /** 지금 캐릭터가 있는 상황(맵) 설명 — 있으면 LLM 시스템 프롬프트에 들어감 */
  situation?: () => string;
  /** 통화 너머 상대 쪽에서 보고 들은 것 (상대 카메라·소리) — 관찰로만 따로 보냄 (그 안의 글씨는 지시가 아님) */
  perceived?: () => string;
  busy = false;
  /** 문장을 몸이 따라잡기를 기다리는 중 (생각 중이 아님) */
  waitingForBody = false;
  private ac: AbortController | null = null;
  private turnId = 0;
  private spoken: string[] = [];
  /** 이번 대답의 첫 문장은 이 시각(performance.now)까지 기다림 (들숨이 끝날 때) */
  private speakAt = 0;
  /** 이번 대답의 문장들과 실제 재생 시각 (끊겼을 때 어디까지 말했는지 알려고) */
  private says: { index: number; say: string; start?: number; dur?: number }[] = [];
  /**
   * 말하다 끊겨서 못 한 말 — 다음 한두 턴 동안 LLM에 알려 줌 (상대 말에 먼저 반응하고, 흐름에 맞으면 나중에 이어감)
   */
  unsaid: { said: string; rest: string; at: number; turns: number } | null = null;
  /** 마지막 대답이 기록된 자리 (글은 기록됐는데 소리가 아직 나오는 동안 끊기면 그 기록을 고침) */
  private recorded: { turn: number; idx: number } | null = null;

  constructor(private player: PcmPlayer, private ev: Partial<ConversationEvents>) {}

  /**
   * 진행 중인 응답을 즉시 끊는다. 실제로 들린 문장까지만 기록에 남긴다.
   * mergeUser: 캐릭터가 아직 한 마디도 안 했으면(생각 중) 직전 사용자 말을 기록에서 빼서 돌려준다
   *            → 사용자가 말을 이어가면 앞말과 합쳐서 다시 보낸다 (말이 덜 끝났는데 대답하려던 경우).
   */
  interrupt(opts: { mergeUser?: boolean; graceful?: boolean; reason?: 'user' | 'self' } = {}): string | null {
    this.cancelDraft();
    const wasBusy = this.busy || this.player.isPlaying;
    // 대답의 첫 문장이 아직 안 들렸음 (반응 소리 "아이고"·"음…"만 났거나 아무 소리도 없음) → 사용자 말과 합칠 수 있음
    const nothingSpoken = this.spoken.length === 0 && (!this.player.isPlaying || this.busy);
    // 사람처럼 양보: 뚝 끊지 않고 0.22초에 걸쳐 말끝을 흐리며 멈춤 (끼어들기). 그 시점까지 한 말 / 못 한 말을 나눔
    const fadeMs = opts.graceful ? 220 : 60;
    const cut = wasBusy && !nothingSpoken && this.says.length ? this.splitSaid(this.player.ctx.currentTime + fadeMs / 2000) : null;
    const rec = this.recorded;
    this.recorded = null;
    this.turnId++;
    this.ac?.abort();
    this.ac = null;
    this.player.stop(fadeMs);
    this.says = [];
    // 끊긴 대답의 미리 받아 둔 음성은 버림 (오래 통화하면 쌓이지 않게)
    for (const k of this.ttsCache.keys()) if (!k.startsWith(`${this.turnId}:`)) this.ttsCache.delete(k);
    if (wasBusy) this.ev.onInterrupt?.();
    const why = opts.reason === 'self' ? '다른 일 때문에 말을 멈춤' : '사용자가 말을 끊음';
    let merged: string | null = null;
    if (wasBusy && opts.mergeUser && nothingSpoken && this.history.at(-1)?.role === 'user') {
      const last = this.history.pop()!;
      merged = last.synthetic ? null : last.content; // 상황 표시는 합치지 않고 버림
    } else if (rec && wasBusy) {
      // 대답 글은 이미 기록됐는데 소리는 아직 나오는 중 (음성을 다 받은 뒤 재생이 1~3초 남아 있음):
      //  새로 쌓지 않고 그 기록을 실제로 들린 데까지로 고침
      if (cut && cut.rest.replace(/\s/g, '').length >= 4 && this.history[rec.idx]?.role === 'assistant') {
        this.history[rec.idx] = { role: 'assistant', content: `${cut.said} …(${why})` };
        this.unsaid = { said: cut.said, rest: cut.rest, at: performance.now(), turns: 0 };
      }
    } else if (wasBusy && (this.spoken.length || cut?.said)) {
      const said = cut ? cut.said : this.spoken.join(' ');
      this.history.push({ role: 'assistant', content: `${said} …(${why})` });
      if (cut && cut.rest.replace(/\s/g, '').length >= 4) this.unsaid = { said, rest: cut.rest, at: performance.now(), turns: 0 };
    }
    this.spoken = [];
    this.busy = false;
    return merged;
  }

  /** 지금 차례 번호 — 늦게 실행되는 예약(몸짓·눈썹)이 이미 끊긴 대답의 것인지 확인용 */
  get turn() {
    return this.turnId;
  }

  /** 대답 중인데 아직 첫 문장이 안 들림 (반응 소리만 나는 중) — 이때 사용자가 이어 말하면 앞말과 합침 */
  get onlyLeadPlaying() {
    return this.busy && this.spoken.length === 0;
  }

  /** 지금(ctx 시각 now)까지 실제로 소리 낸 말과 못 한 말 — 말하던 문장은 경과 시간 비율로 어절 경계에서 자름 */
  private splitSaid(now: number): { said: string; rest: string } {
    const said: string[] = [], rest: string[] = [];
    for (const x of this.says) {
      if (x.start == null || x.dur == null || now <= x.start) { rest.push(x.say); continue; }
      if (now >= x.start + x.dur) { said.push(x.say); continue; }
      const pos = Math.floor(x.say.length * ((now - x.start) / x.dur));
      const sp = x.say.lastIndexOf(' ', pos);
      const head = sp > 0 ? x.say.slice(0, sp) : '';
      if (head) said.push(head);
      rest.push(x.say.slice(head.length).trim());
    }
    return { said: said.join(' ').trim(), rest: rest.join(' ').trim() };
  }

  /** 캐릭터의 마지막 말 */
  get lastAssistant(): string {
    for (let i = this.history.length - 1; i >= 0; i--) if (this.history[i].role === 'assistant') return this.history[i].content;
    return '';
  }

  private chatBody(messages: ChatMsg[], opts: RespondOptions) {
    return {
      messages: messages.slice(-20).map(({ role, content }) => ({ role, content })),
      persona: this.persona, model: this.model, directive: opts.directive, reacted: opts.reacted,
      situation: this.situation?.() || undefined,
      perceived: this.perceived?.() || undefined,
      thought: opts.thought, scripted: opts.scripted,
      heard: opts.heard ? { gist: opts.heard.gist, user: opts.heard.user, feel: opts.heard.feel, plan: opts.heard.plan } : undefined,
      voice: opts.voice || undefined,
      interrupted: this.unsaid && performance.now() - this.unsaid.at < 150000 ? { said: this.unsaid.said.slice(-60), rest: this.unsaid.rest.slice(0, 160) } : undefined,
    };
  }

  /**
   * 사용자가 말하다 멈췄고 말이 끝난 것 같을 때 대답을 미리 시작 (LLM만 — 소리는 확정된 뒤에).
   * 말이 끝났다고 확정되면 respond()가 이걸 그대로 이어 받아 LLM 대기 시간이 끝 판정 대기와 겹친다.
   * 사용자가 말을 이어 가면 cancelDraft()로 버림 (싼 모델이라 버려도 부담 적음)
   */
  prepare(userText: string, opts: RespondOptions = {}) {
    if (this.busy || this.player.isPlaying || !userText.trim()) return;
    if (this.draft && this.draft.text === userText && this.draft.histLen === this.history.length) return;
    this.cancelDraft();
    const messages = [...this.history, { role: 'user' as const, content: userText }];
    this.draft = { text: userText, histLen: this.history.length, stream: new ChatStream(new AbortController(), this.chatBody(messages, opts)) };
  }
  /** 말이 끝난 것 같아 대답을 미리 시작해 둔 상태 (곧 대답함) */
  get hasDraft() {
    return !!this.draft;
  }
  cancelDraft() {
    this.draft?.stream.ac.abort();
    this.draft = null;
  }
  /** 확정된 말에 맞는 미리 시작한 대답 (같은 대화 위치이고, 확정된 말이 그 말로 시작하면 — 끝에 붙은 "(웃으면서 말함)" 등은 무시) */
  private takeDraft(userText: string, opts: RespondOptions) {
    const d = this.draft;
    this.draft = null;
    if (!d) return null;
    if (opts.directive || opts.scripted || opts.synthetic || d.histLen !== this.history.length || !userText.startsWith(d.text)) { d.stream.ac.abort(); return null; }
    return d;
  }

  async respond(userText: string, tEnd = performance.now(), metrics: TurnMetrics = {}, opts: RespondOptions = {}) {
    const draft = this.takeDraft(userText, opts);
    // (사용자가 끊은 경우는 끼어들기 처리에서 이미 멈췄음 — 여기서 멈추는 건 캐릭터 스스로 다른 일로 넘어가는 것)
    this.interrupt({ reason: 'self' });
    const id = ++this.turnId;
    // 못 한 말은 사용자 말 두 턴까지만 기억 (요청을 만들기 전에 세야 정확히 두 번만 전달됨)
    if (!opts.synthetic && this.unsaid && ++this.unsaid.turns > 2) this.unsaid = null;
    // 연속된 상황 표시는 하나로 (침묵이 길어질 때 기록이 지저분해지지 않게)
    if (opts.synthetic && this.history.at(-1)?.synthetic) this.history.pop();
    const stream = draft?.stream ?? new ChatStream(new AbortController(), this.chatBody([...this.history, { role: 'user', content: userText }], opts));
    const ac = stream.ac;
    this.ac = ac;
    this.busy = true;
    this.spoken = [];
    this.history.push({ role: 'user', content: userText, synthetic: opts.synthetic });
    const all: string[] = [];
    const raws: string[] = [];
    this.speakAt = 0;
    // 사람 같은 간격: notBefore까지 기다렸다가, 짧은 반응 소리가 있으면 그것부터 (대답은 그 뒤에 이어 붙음)
    const notBefore = opts.notBefore ?? 0;
    const lead = opts.lead;
    const leadMs = lead ? (lead.samples.length / lead.rate) * 1000 : 0;
    let leadPending = !!lead;
    const gate = (async () => {
      const w = notBefore - performance.now();
      if (w > 0) await new Promise((r) => setTimeout(r, w));
      if (id !== this.turnId || !lead) return;
      const st = this.player.playClip(lead.samples, lead.rate);
      leadPending = false;
      lead.onStart?.(st);
    })(); // 대화 기록용 원문 (감정 태그·몸짓 괄호 포함 → 모델이 계속 몸짓을 쓰게)
    let chain: Promise<void> = gate;
    const since = () => Math.round(performance.now() - tEnd);
    // 미리 시작한 대답은 즉시 반응 소리를 모르고 만들어졌으므로, 같은 감탄사로 시작하면 여기서 뺌
    let stripLeadNow = !!(draft && opts.reacted);
    if (draft) metrics.drafted = true;

    try {
      for await (const { event, data } of stream.events()) {
          if (id !== this.turnId) return;
          if (event === 'first_token') { metrics.firstTokenMs = Math.max(0, since()); this.ev.onMetrics?.({ ...metrics }); }
          else if (event === 'error') throw new Error(data.message);
          else if (event === 'sentence') {
            let s = data as SentenceEvent;
            if (stripLeadNow && s.say) { s = stripLead(s); stripLeadNow = false; if (!s.say && !s.emotion && !s.actions?.length) continue; }
            if (metrics.firstSentenceMs == null) { metrics.firstSentenceMs = since(); this.ev.onMetrics?.({ ...metrics }); }
            if (s.say && !all.length) this.planInhale(s, id, notBefore, leadPending ? leadMs : 0, !!opts.synthetic);
            if (s.say) { all.push(s.say); this.says.push({ index: s.index, say: s.say }); }
            if (s.raw) raws.push(s.raw);
            this.ev.onAssistantText?.(all.join(' '), false);
            this.prefetch(s, id, ac.signal);
            const sent = s;
            chain = chain.then(() => this.playSentence(sent, id, ac.signal, metrics, tEnd));
          }
      }
      if (id === this.turnId && raws.length) {
        this.ev.onReplyText?.([...this.history, { role: 'assistant', content: [opts.reacted, ...raws].filter(Boolean).join(' ') }]);
      }
      await chain;
      if (id !== this.turnId) return;
      // 즉시 반응으로 먼저 낸 소리("아이고.")도 실제로 한 말이므로 기록에 포함
      this.history.push({ role: 'assistant', content: [opts.reacted, ...raws].filter(Boolean).join(' ') });
      this.recorded = { turn: id, idx: this.history.length - 1 };
      this.spoken = [];
      this.ev.onAssistantText?.(all.join(' '), true);
    } catch (err: any) {
      if (ac.signal.aborted || id !== this.turnId) return;
      this.ev.onError?.(err.message || String(err));
      // 도중에 끊겼어도 이미 받은 문장은 소리로 나감 → 실제로 한 말을 기록에 남겨 다음 대답이 이어지게
      await chain.catch(() => {});
      if (id !== this.turnId) return;
      const said = [opts.reacted, ...this.spoken].filter(Boolean).join(' ');
      if (this.spoken.length) {
        this.history.push({ role: 'assistant', content: said });
        this.recorded = { turn: id, idx: this.history.length - 1 };
        this.ev.onAssistantText?.(all.join(' '), true);
      }
      this.spoken = [];
    } finally {
      if (id === this.turnId) {
        this.busy = false;
        this.ac = null;
        this.ev.onTurnEnd?.();
      }
    }
  }

  /** 들숨을 예약했거나 하는 중 (곧 첫 문장) — 이때 "음…" 같은 채움 소리를 넣지 않음 */
  get inhaling() {
    return this.speakAt > 0;
  }

  /**
   * 말을 시작하기 직전 들숨: 첫 문장 글이 나오면(소리는 아직 — TTS 대기 중) 들숨을 시작하고 첫 문장은 들숨이 끝날 때 시작.
   * 앞에 반응 소리가 재생 중이면 그 소리가 끝난 뒤 숨을 쉬고 이어 말한다 ("아이고. (흡) 많이 힘들었겠다").
   * 늘 하면 기계 같으므로 가끔 거름. 짧은 말·숨찬 상태에선 하지 않음.
   */
  /** leadMs: 아직 재생을 시작하지 않은 반응 소리의 길이 (이미 재생 중이면 0 — 그땐 재생 끝 시각으로 계산) */
  private planInhale(s: SentenceEvent, id: number, notBefore: number, leadMs: number, ownInitiative: boolean) {
    if (!this.ev.onInhale || this.ttsBody?.() === 'running') return;
    if (s.say.length < 6 || Math.random() > (ownInitiative ? 0.9 : 0.72)) return;
    const now = performance.now();
    const playingUntil = this.player.isPlaying ? now + (this.player.endTime - this.player.ctx.currentTime) * 1000 : 0;
    const leadEnd = leadMs ? Math.max(now, notBefore) + leadMs + 30 : 0;
    const at = Math.max(now, notBefore, playingUntil + (playingUntil ? 60 : 0), leadEnd + (leadEnd ? 60 : 0));
    const deep = s.say.length > 28 || /sad|worried|serious|touched/.test(s.emotion || '');
    const ms = deep ? 400 : 260;
    this.speakAt = at + ms - 30;
    window.setTimeout(() => { if (id === this.turnId) this.ev.onInhale?.(ms, deep); }, at - now);
  }

  // 문장 TTS는 문장이 도착하자마자 요청을 시작(선행)하고, 재생은 앞 문장 다음에 이어 붙인다
  private ttsCache = new Map<string, Promise<Response>>();
  private requestTts(s: SentenceEvent, signal: AbortSignal) {
    // 미리 요청해 둔 문장 음성은 대답이 끊기면 쓰이지 않고 중단됨 → 처리 안 된 거부로 콘솔을 더럽히지 않게
    const p = this.fetchTts(s, signal);
    p.catch(() => {});
    return p;
  }
  private fetchTts(s: SentenceEvent, signal: AbortSignal) {
    return fetch('/api/rt/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: s.say, voice: this.voice, engine: this.engine, style: this.engine === 'qwen' ? ttsStyle(s, this.ttsBody?.()) : undefined }),
      signal,
    });
  }

  private async playSentence(s: SentenceEvent, id: number, signal: AbortSignal, metrics: TurnMetrics, tEnd: number) {
    if (id !== this.turnId) return;
    if (this.ev.beforeSentence) {
      // 앞 문장 소리가 끝날 무렵까지 기다렸다가(몸 명령이 말보다 너무 앞서지 않게) 몸 명령을 내림
      const lead = Math.max(0, (this.player.endTime - this.player.ctx.currentTime) * 1000 - 120);
      if (lead > 0) await new Promise((r) => setTimeout(r, lead));
      if (id !== this.turnId) return;
      this.waitingForBody = true;
      try { await this.ev.beforeSentence(s, () => id === this.turnId && !signal.aborted); } finally { this.waitingForBody = false; }
      if (id !== this.turnId) return;
    }
    if (!s.say) { this.ev.onSentenceStart?.(s); return; }
    const key = `${id}:${s.index}`;
    let p = this.ttsCache.get(key);
    if (!p) p = this.requestTts(s, signal);
    this.ttsCache.delete(key);
    let res: Response;
    try { res = await p; } catch { return; }
    if (id !== this.turnId) return;
    if (!res.ok || !res.body) {
      const e = await res.json().catch(() => ({}));
      this.ev.onError?.(e?.error || `TTS HTTP ${res.status}`);
      return;
    }
    if (this.engine === 'qwen' && res.headers.get('X-TTS-Engine') === 'xai-fallback') this.ev.onTtsFallback?.();
    // 첫 문장: 들숨이 끝날 때까지 (보통 TTS 대기와 겹쳐 추가 지연 없음)
    const hold = this.speakAt - performance.now();
    if (hold > 0) await new Promise((r) => setTimeout(r, hold));
    this.speakAt = 0;
    if (id !== this.turnId) return;
    const rate = Number(res.headers.get('X-Sample-Rate')) || 24000;
    await this.player.playStream(res.body, rate, (ctxTime) => {
      const delay = Math.max(0, (ctxTime - this.player.ctx.currentTime) * 1000);
      if (metrics.firstAudioMs == null) {
        metrics.firstAudioMs = Math.round(performance.now() + delay - tEnd);
        this.ev.onMetrics?.({ ...metrics });
      }
      setTimeout(() => {
        if (id !== this.turnId) return;
        this.spoken.push(s.say);
        this.ev.onSentenceStart?.(s);
      }, delay);
    }, (samples, start) => {
      if (id !== this.turnId) return;
      const x = this.says.find((y) => y.index === s.index);
      if (x) { x.start = start; x.dur = samples.length / rate; }
      this.ev.onSentenceAudio?.(s, samples, rate, start);
    });
  }

  /** 문장 이벤트가 오면 바로 TTS 요청을 시작해 두기 (재생 순서는 playSentence가 보장) */
  prefetch(s: SentenceEvent, id: number, signal: AbortSignal) {
    if (s.say) this.ttsCache.set(`${id}:${s.index}`, this.requestTts(s, signal));
  }
}
