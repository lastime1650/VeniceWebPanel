// 상시 청취 턴 관리자 — "누르고 말하기" 없이 사람처럼 듣고, 말이 끝났는지 판단하고, 끼어들면 멈춘다.
//
//  마이크 → 16kHz → Silero VAD(32ms마다 말소리 확률) + 음높이·세기(운율)
//   ├ 말 시작: 최근 프레임 중 다수가 임계값을 넘으면 (캐릭터가 말하는 중엔 에너지 게이트로 에코 오검출 방지)
//   │    캐릭터가 말하는 중엔 말소리 낌새만 보여도 먼저 볼륨을 살짝 낮춘다(pre-duck)
//   │    → 캐릭터 소리가 줄어 브라우저 에코 제거가 사용자 목소리를 덜 깎는다 ("씹힘" 감소)
//   ├ 잠깐 멈춤(200ms): Smart Turn(억양) + 받아쓰기(ASR)를 동시에 시작
//   │    → 억양상 말이 한참 남았으면 곧바로 '듣고 있다' 신호(맞장구·끄덕임)
//   │    → 끝말 규칙(한국어 어미) + Smart Turn 확률로 "추가로 얼마나 더 기다릴지" 결정
//   │    → 그 사이 다시 말하면 판정 취소 (말을 끊지 않음)
//   └ 캐릭터가 말하는 중 사용자가 말함:
//        즉시 볼륨 낮춤 → 0.9초 넘게 이어지면 끼어들기 확정(캐릭터 정지)
//        짧게 끝나면 받아쓴 내용이 맞장구("응", "헐")인지 보고 → 맞장구면 계속 말함, 아니면 멈추고 대답
//        분명히 말했는데 받아쓰기가 비면 → "응? 뭐라고?" 하고 되묻기 (그냥 무시하지 않음)
import { SileroVad, Resampler16k } from './vad';
import { SmartTurn } from './smartTurn';
import { koreanEndingHint, isBackchannel, type EndingHint } from './koreanTurn';
import { encodeWav } from './micRecorder';
import { transcribe } from './conversation';
import { StreamAsr, type StreamResult } from './streamAsr';
import { vocalSounds } from './soundSense';
import type { VoiceMood } from './voiceEmotion';

/** 받아쓰지 못한 조각 표시 (빈 말 ''과 구별) */
const FAILED = '\u0000';
//
// 로컬 스트리밍 받아쓰기(streaming=true, 서버에 모델이 있을 때):
//   말이 시작되면 소리를 0.16초마다 서버로 → 0.2~0.3초마다 "지금까지 한 말"
//   · 듣는 중 이해: 단어가 늘 때마다 (몇 초마다가 아니라) 캐릭터가 이해
//   · 멈춤: 클라우드 받아쓰기를 기다리지 않고, 스트림이 말 끝 지점까지 디코딩하면 바로 판정
//   · 캐릭터 말 위에 끼어들기: 들리는 즉시 맞장구인지 판단
//   · 못 알아들었거나(빈 결과) 신뢰도가 낮으면, 스트림이 끊기면 → 클라우드 받아쓰기로
const LOW_CONF = 0.4;

const FRAME = 512;
const FRAME_MS = 32;
const PREROLL_FRAMES = 20; // 0.64초: 말 시작 감지 전 부분까지 받아쓰기에 포함

export type UserStartContext = 'idle' | 'busy' | 'speaking';

export interface TurnDecision {
  text: string;
  smartP: number | null;
  hint: EndingHint;
  requiredMs: number;
  waitedMs: number;
  asrMs: number;
  reason: string;
  /** 이번 발화의 목소리 (말투·기분을 알아채는 데) */
  voice?: VoiceStats;
  /** 받아쓰기 출처: 로컬 스트리밍 / 클라우드 */
  asrSrc?: 'local' | 'cloud';
  /** 로컬 받아쓰기 신뢰도 (0~1) */
  conf?: number;
}

/** 한 발화의 목소리 특징 — 사람은 말 내용과 함께 목소리로 상대 기분을 안다 */
export interface VoiceStats {
  /** 말소리가 난 시간 (ms) */
  speechMs: number;
  /** 말 시작부터 끝까지 (멈춤 포함, ms) */
  spanMs: number;
  /** 음높이 중앙값·아래 10%·위 90% (Hz, 0이면 못 잼) */
  pitch: number;
  pitchLo: number;
  pitchHi: number;
  /** 평균 세기 (RMS) */
  rms: number;
  /** 중간에 멈칫한 횟수 (멈췄다 다시 말함) */
  pauses: number;
  /** 이번 발화에서 들린 소리 분류 (AudioSet 이름 → 최대 확률): 웃음·한숨 등 */
  tags?: Record<string, number>;
  /** 목소리 결 (감정 모델) */
  mood?: VoiceMood | null;
}

export interface TurnHooks {
  characterSpeaking(): boolean;
  characterBusy(): boolean;
  onUserStart(ctx: UserStartContext): void;
  /** 캐릭터가 말하는 중 말소리 낌새 (true: 낌새 시작, false: 착각이었음) */
  onMaybeSpeech?(on: boolean): void;
  /** 주변 소음(경적·가까운 차)이 나는 중이면 true → 말 시작 판정을 엄격하게 */
  noiseBurst?(): boolean;
  onBargeIn(): void;
  onBackchannel(text: string, info?: { laugh: boolean }): void;
  /** 사용자가 말하다 멈췄지만 억양상 아직 할 말이 남음 → 맞장구 타이밍 */
  onListenCue?(kind: 'pause' | 'waiting'): void;
  onWaiting(): void;
  /** 분명히 말했는데 알아듣지 못함 → 되묻기 */
  onUnclear?(): void;
  onCommit(text: string, tEnd: number, d: TurnDecision): void;
  onDiscard(reason: string, ctx: UserStartContext): void;
  /**
   * 사용자가 아직 말하는 중에 지금까지 한 말 (멈칫할 때마다, 길게 이어 말하면 몇 초마다)
   * → 캐릭터가 들으면서 이해하는 데. final: 말 끝 판정을 기다리는 멈춤에서 받아쓴 것
   */
  onPartial?(text: string, info: { final: boolean; voice: VoiceStats }): void;
  /** 캐릭터가 지금까지 들은 말을 이해한 결과로 본 "말이 끝났나": done(내 차례) / continue(더 할 말 있음) / null(모름) */
  semanticTurn?(text: string): 'done' | 'continue' | null;
  /** 멈춤 중 말이 끝난 것 같음 → 대답을 미리 시작해도 됨 (확정 전, LLM만) */
  onDraft?(text: string, voice: VoiceStats): void;
  /** 말이 이어져서 미리 시작한 대답은 버림 */
  onDraftCancel?(): void;
  /** 마이크 16kHz 프레임 전부 (주변 소리 듣기용) */
  tap?(f: Float32Array): void;
  /** 멈춤마다 이번 발화의 목소리 결 분석 (브라우저 안 감정 모델) */
  analyzeVoice?(audio: Float32Array): Promise<VoiceMood | null>;
}

export interface Prosody {
  /** 0~1 상대 세기 */
  energy: number;
  /** Hz, 무성음이면 0 */
  pitch: number;
  voiced: boolean;
  /** 이번 발화의 평균 음높이 (Hz) */
  meanPitch: number;
}

export interface TurnDebug {
  vad: number;
  inSpeech: boolean;
  speechMs: number;
  silenceMs: number;
  pending: string;
  last: TurnDecision | null;
  log: string[];
  /** 로컬 스트리밍으로 지금 듣고 있는 말 (실시간 자막) */
  hearing: string;
}

export interface UtteranceRecord {
  at: string;
  ctx: UserStartContext;
  speechMs: number;
  maxVad: number;
  meanVad: number;
  meanRms: number;
  text: string | null;
  smartP: number | null;
  hint: EndingHint | null;
  asrMs: number | null;
  outcome: string;
  asrSrc?: 'local' | 'cloud';
  conf?: number;
}

interface Pause {
  token: number;
  tEnd: number;
  smartP: number | null;
  text: string | null;
  asrMs: number;
  hint: EndingHint;
  required: number;
  notified: boolean;
  /** 이번 멈춤에서 받아쓴 구간 (말이 이어지면 앞부분으로 재사용) */
  tail: { promise: Promise<string>; to: number } | null;
  /** 로컬 스트리밍으로 판정 중 */
  stream: boolean;
  /** 말이 멈춘 지점 (스트림 시작 기준 초, 기록용) */
  endSec: number;
  t0: number;
  src?: 'local' | 'cloud';
  conf?: number;
}

const rms = (f: Float32Array) => {
  let s = 0;
  for (let i = 0; i < f.length; i++) s += f[i] * f[i];
  return Math.sqrt(s / f.length);
};

/** 자기상관 기반 음높이 추정 (16kHz, 80~400Hz). 무성음이면 0 */
function estimatePitch(f: Float32Array): number {
  let energy = 0;
  for (let i = 0; i < f.length; i++) energy += f[i] * f[i];
  if (energy < 1e-4) return 0;
  let best = 0, bestLag = 0;
  for (let lag = 40; lag <= 200; lag++) {
    let s = 0;
    for (let i = 0; i + lag < f.length; i++) s += f[i] * f[i + lag];
    const r = s / energy;
    if (r > best) { best = r; bestLag = lag; }
  }
  return best > 0.45 ? 16000 / bestLag : 0;
}

export class TurnManager {
  enabled = true;
  readonly debug: TurnDebug = { vad: 0, inSpeech: false, speechMs: 0, silenceMs: 0, pending: '', last: null, log: [], hearing: '' };
  /** 로컬 스트리밍 받아쓰기 사용 (서버 모델이 준비됐을 때 켬) */
  streaming = false;
  private sasr: StreamAsr | null = null;
  private partialSent = { words: 0, at: 0, text: '' };
  private mood: VoiceMood | null = null;
  /** 긴 발화의 강제 조각 받아쓰기를 마지막으로 한 때 (말한 시간 ms) */
  private forcedAt = 0;
  /** 화면을 떠났거나 핸즈프리를 껐음 — 줄 서 있던 프레임 처리도 멈춤 */
  private disposed = false;
  private moodBusy = false;
  private moodAt = 0;
  private uttId = 0;
  readonly prosody: Prosody = { energy: 0, pitch: 0, voiced: false, meanPitch: 0 };
  /** 최근 발화 기록 (튜닝용 내보내기) */
  readonly records: UtteranceRecord[] = [];
  private res: Resampler16k;
  private queue = new Float32Array(0);
  private chain: Promise<void> = Promise.resolve();
  private preroll: Float32Array[] = [];
  private recent: { p: number; r: number }[] = [];
  private inSpeech = false;
  private maybe = false;
  private maybeFrames = 0;
  private utter: Float32Array[] = [];
  private speechMs = 0;
  private silenceMs = 0;
  private ctx: UserStartContext = 'idle';
  private bargeDone = false;
  private bargeCheck = false;
  private pause: Pause | null = null;
  private token = 0;
  /** 이미 받아쓴 앞부분들 (멈췄다 이어 말한 경우) */
  private segs: { promise: Promise<string>; to: number }[] = [];
  private boundary = 0; // utter 배열에서 아직 안 받아쓴 부분의 시작
  private stat = { maxP: 0, sumP: 0, sumR: 0, n: 0, pitchSum: 0, pitchN: 0 };
  /** 이번 발화의 음높이들 (중앙값·범위용), 멈칫 횟수, 시작 시각, 중간 받아쓰기 시점 */
  private pitches: number[] = [];
  /** 마지막 유성음 음높이들 (끝 억양: 올라가면 묻는 말) */
  private tailPitch: number[] = [];
  private pauses = 0;
  private startedAt = 0;
  private peekAt = 0;
  private peeking = false;

  constructor(private vad: SileroVad, private st: SmartTurn, inRate: number, private hooks: TurnHooks) {
    this.res = new Resampler16k(inRate);
  }

  /** 사용자가 지금 말하는 중(또는 말 끝 판정 대기 중)인가 */
  get userSpeaking() {
    return this.inSpeech;
  }
  /** 사용자가 말하다 잠깐 멈춘 상태 (끝 판정 대기 중) — 이때만 짧은 맞장구 소리를 내도 말을 덮지 않음 */
  get paused() {
    return !!this.pause && this.ctx !== 'speaking';
  }

  /** 마이크 원시 프레임 입력 (AudioWorklet에서 128샘플씩) */
  feed(frame: Float32Array) {
    if (!this.enabled) return;
    const s = this.res.process(frame);
    const q = new Float32Array(this.queue.length + s.length);
    q.set(this.queue);
    q.set(s, this.queue.length);
    let off = 0;
    while (q.length - off >= FRAME) {
      const f = q.slice(off, off + FRAME);
      off += FRAME;
      this.chain = this.chain.then(() => this.step(f)).catch((e) => this.log(`오류: ${e.message}`));
    }
    this.queue = q.slice(off);
  }

  /** 완전히 멈춤 (핸즈프리 끄기·화면 떠남): 이미 줄 선 프레임도 처리하지 않음 */
  dispose() {
    this.enabled = false;
    this.disposed = true;
    this.reset();
  }

  reset() {
    this.endUtterance();
    this.preroll = [];
    this.recent = [];
    this.vad.reset();
  }

  private log(msg: string) {
    const t = new Date();
    this.debug.log.unshift(`${t.toLocaleTimeString('ko-KR', { hour12: false })} ${msg}`);
    this.debug.log.length = Math.min(this.debug.log.length, 12);
  }

  private record(outcome: string, ps?: Pause | null) {
    const s = this.stat;
    this.records.unshift({
      at: new Date().toISOString(), ctx: this.ctx, speechMs: this.speechMs,
      maxVad: +s.maxP.toFixed(3), meanVad: +(s.sumP / Math.max(1, s.n)).toFixed(3), meanRms: +(s.sumR / Math.max(1, s.n)).toFixed(5),
      text: ps?.text ?? null, smartP: ps?.smartP ?? null, hint: ps ? ps.hint : null, asrMs: ps?.asrMs ?? null, outcome,
      asrSrc: ps?.src, conf: ps?.conf,
    });
    this.records.length = Math.min(this.records.length, 200);
  }

  private updateProsody(f: Float32Array, p: number, r: number) {
    const pitch = p > 0.5 ? estimatePitch(f) : 0;
    this.prosody.voiced = p > 0.5;
    this.prosody.pitch = pitch;
    this.prosody.energy += (Math.min(1, r / 0.08) - this.prosody.energy) * 0.4;
    if (pitch && this.inSpeech) {
      this.stat.pitchSum += pitch;
      this.stat.pitchN++;
      this.prosody.meanPitch = this.stat.pitchSum / this.stat.pitchN;
      if (this.pitches.length < 2000) this.pitches.push(pitch);
      this.tailPitch.push(pitch);
      if (this.tailPitch.length > 10) this.tailPitch.shift();
    }
  }

  /** 지금까지의 목소리 특징 */
  voiceStats(): VoiceStats {
    const ps = [...this.pitches].sort((a, b) => a - b);
    const q = (k: number) => (ps.length >= 5 ? Math.round(ps[Math.floor(k * (ps.length - 1))]) : 0);
    return {
      speechMs: this.speechMs, spanMs: Math.round(performance.now() - this.startedAt - this.silenceMs),
      pitch: q(0.5), pitchLo: q(0.1), pitchHi: q(0.9), rms: +(this.stat.sumR / Math.max(1, this.stat.n)).toFixed(4), pauses: this.pauses,
      tags: this.sasr?.latest?.tags, mood: this.mood,
    };
  }

  /** 캐릭터의 이해가 새로 나왔을 때 말 끝 판정을 다시 (기다리는 중이면) */
  reconsider() {
    if (this.pause && this.pause.text != null && this.ctx !== 'speaking') this.decide();
  }

  /** 길게 이어 말하는 중: 아직 안 받아쓴 부분을 미리 받아써서 지금까지 한 말을 알려 줌 (구간 재사용은 안 함 — 멈출 때 다시 받아씀) */
  private peek() {
    if (this.peeking || this.live) return; // 로컬 스트리밍이면 이미 실시간으로 알고 있음
    this.peekCloud();
  }

  /** 로컬 스트리밍 받아쓰기가 살아 있음 */
  private get live() {
    return !!this.sasr && !this.sasr.failed;
  }

  /** 로컬 스트리밍 결과가 올 때마다 (0.16초 묶음마다) */
  private onStream(sasr: StreamAsr, r: StreamResult) {
    if (sasr !== this.sasr || !this.inSpeech) return;
    this.debug.hearing = r.text;
    const text = r.text.trim();
    // 캐릭터가 말하는 중 사용자가 말함: 들리는 즉시 맞장구인지 판단 (0.55초 이상 말했을 때)
    if (this.ctx === 'speaking' && !this.bargeDone) {
      const laughing = vocalSounds(r.tags).includes('웃음') && text.replace(/\s/g, '').length <= 8;
      if (this.bargeCheck && text && !laughing && !isBackchannel(text, { allowPartialLast: true })) this.confirmBarge(`실시간: "${text}"`);
      if (this.pause?.stream) this.trySettle();
      return;
    }
    if (this.pause?.stream) { this.trySettle(); return; }
    if (this.pause) return;
    // 듣는 중 이해: 말이 늘어날 때마다 — 단, LLM 호출을 아끼려고 3단어 이상 늘었거나 1.5초가 지났을 때만 (첫 이해는 2단어부터)
    //  (멈출 때는 위의 멈춤 판정에서 항상 최종 이해를 요청)
    const words = text ? text.split(' ').length : 0;
    const now = performance.now();
    const grown = words - this.partialSent.words;
    if (words >= 2 && grown > 0 && (grown >= 3 || now - this.partialSent.at >= 1500)) {
      this.partialSent = { words, at: now, text };
      this.hooks.onPartial?.(text, { final: false, voice: this.voiceStats() });
    }
  }

  /**
   * 멈춤 중: 스트림이 말이 멈춘 지점까지 디코딩했으면 그 결과로 판정 (force: 기다릴 만큼 기다림)
   * 판정 뒤에 늦게 붙은 글자가 있으면 고쳐서 다시 판정
   */
  private trySettle(force = false) {
    const ps = this.pause, s = this.sasr;
    if (!ps?.stream || !s) return;
    if (s.failed) { this.fallbackCloud(ps, '스트림 끊김'); return; }
    const r = s.latest;
    if (!r) { if (force) this.fallbackCloud(ps, '스트림 응답 없음'); return; }
    if (ps.text == null) {
      if (!force && !s.flushed) return;
      // 강제(0.9초 침묵)인데 아직 무음 덧붙인 결과가 안 옴 (휴대폰 망이 느림 등):
      //  끝말이 분명히 끝난 문장이 아니면 덜 받아쓴 말로 판정하지 않고 1.8초까지 기다렸다가 클라우드로
      if (force && !s.flushed && koreanEndingHint(r.text) !== 'complete') {
        if (this.silenceMs >= 1800) this.fallbackCloud(ps, '스트림 지연');
        return;
      }
      const text = r.text.trim();
      const laughing = vocalSounds(r.tags).includes('웃음');
      if (!text && laughing) {
        // 말 없이 웃기만 함: 캐릭터가 말하는 중이면 맞장구(웃음)로, 아니면 "상대가 웃음"이라는 상황으로
        if (this.ctx === 'speaking' && !this.bargeDone) { this.log('웃음 → 맞장구'); this.record('맞장구(웃음)', ps); this.endUtterance(); this.hooks.onBackchannel('(웃음)', { laugh: true }); return; }
        this.applyText(ps, '(상대가 소리 내어 웃음)', 'local', r.conf);
        return;
      }
      if (!text) {
        // 말소리는 분명했는데 비었으면 클라우드로 한 번 더 (짧은 잡음이면 그냥 무시)
        //  "응", "네", "흥" 같은 한 마디는 0.6초가 안 되므로 말소리 확률이 분명하면 짧아도 확인
        if (this.speechMs >= 600 || this.ctx === 'speaking' || this.stat.maxP >= 0.7) this.fallbackCloud(ps, '로컬 받아쓰기 빔');
        else this.unclearOrDiscard('받아쓴 내용 없음');
        return;
      }
      if (r.conf < LOW_CONF && this.ctx !== 'speaking') { this.fallbackCloud(ps, `로컬 신뢰도 낮음 ${r.conf}`); return; }
      this.applyText(ps, text, 'local', r.conf);
    } else if (ps.src === 'local' && r.text.trim() !== ps.text.replace(/\?$/, '') && r.text.trim().startsWith(ps.text.replace(/\?$/, ''))) {
      // 판정 뒤에 늦게 나온 마지막 글자
      this.applyText(ps, r.text.trim(), 'local', r.conf);
    }
  }

  /**
   * 끝 억양이 올라갔나 — 한국어는 "밥 먹었어"/"밥 먹었어?"처럼 억양만으로 묻는 말이 되는 경우가 많다.
   * 로컬 받아쓰기는 문장부호가 없으므로 이걸로 물음표를 붙인다 (캐릭터가 질문인 줄 알고, 말 끝 판정도 빨라짐)
   */
  private endRise(): { ratio: number; slope: number } | null {
    const tp = this.tailPitch;
    if (tp.length < 7 || this.pitches.length < 12) return null;
    const sorted = [...this.pitches].sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1];
    // 옥타브 오검출(두 배·절반)은 빼고, 끝 4프레임·그 앞 4프레임의 중앙값으로
    const ok = tp.filter((x) => x > med * 0.6 && x < med * 1.7);
    if (ok.length < 7) return null;
    const md = (a: number[]) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
    const last = md(ok.slice(-4)), prev = md(ok.slice(-8, -4));
    return { ratio: +(last / med).toFixed(2), slope: +(last / prev).toFixed(2) };
  }

  private applyText(ps: Pause, text: string, src: 'local' | 'cloud', conf?: number) {
    if (ps.text == null) ps.asrMs = Math.round(performance.now() - ps.t0);
    // ("그래서 내가 갔는데↗"처럼 이어지는 말끝도 억양이 오르므로, 이어지는 어미면 물음표를 붙이지 않음)
    if (src === 'local' && !/[?!.~]$/.test(text) && koreanEndingHint(text) !== 'incomplete') {
      const rise = this.endRise();
      if (rise && rise.ratio >= 1.12 && rise.slope >= 1.06) { text += '?'; this.log(`끝 억양 올라감 (${rise.ratio}, ${rise.slope}) → 묻는 말`); }
    }
    ps.text = text;
    ps.src = src;
    ps.conf = conf;
    ps.hint = koreanEndingHint(text);
    if (this.ctx !== 'speaking' || this.bargeDone) this.hooks.onPartial?.(text, { final: true, voice: this.voiceStats() });
    this.decide();
  }

  /** 로컬 스트리밍으로 안 될 때: 이번 발화 전체를 클라우드로 받아씀 */
  private fallbackCloud(ps: Pause, why: string) {
    if (!ps.stream) return;
    ps.stream = false;
    this.log(`클라우드 받아쓰기로 (${why})`);
    this.cloudTranscribe(ps, this.sasr?.latest?.text.trim() || '');
  }

  /** 앞부분 받아쓰기로 재사용할 조각을 더함. 실패한 조각은 버리고 경계를 되돌려, 그 소리를 다음 받아쓰기에 다시 넣음 (3초어치 말이 조용히 사라지지 않게) */
  private addSeg(result: Promise<string>, to: number) {
    const segs = this.segs;
    const seg = { promise: result.catch(() => {
      const i = segs.indexOf(seg);
      if (segs === this.segs && i >= 0) {
        segs.splice(i);
        this.boundary = segs.at(-1)?.to ?? 0;
        this.log('중간 받아쓰기 실패 → 그 부분을 다시 받아씀');
      }
      return FAILED;
    }), to };
    segs.push(seg);
    this.boundary = to;
    return seg.promise;
  }

  private peekCloud() {
    this.peeking = true;
    this.peekAt = this.speechMs;
    const token = this.token;
    const part = this.utter.slice(this.boundary);
    const total = part.reduce((a, c) => a + c.length, 0);
    const audio = new Float32Array(total);
    let o = 0;
    for (const c of part) { audio.set(c, o); o += c.length; }
    const prevSegs = this.segs.map((x) => x.promise);
    // 이 조각은 다시 받아쓰지 않음 (긴 말을 3초마다 처음부터 다시 올리면 3.4MB까지 커졌음)
    const segP = this.addSeg(transcribe(encodeWav(audio, 16000)).then((x) => x.text || ''), this.utter.length);
    segP.then(async (text) => {
      const prev = await Promise.all(prevSegs);
      if (token !== this.token || !this.inSpeech || text === FAILED || prev.includes(FAILED)) return;
      const all = [...prev, text].map((x) => x.trim()).filter(Boolean).join(' ');
      if (all) this.hooks.onPartial?.(all, { final: false, voice: this.voiceStats() });
    }).finally(() => { this.peeking = false; });
  }

  private async step(f: Float32Array) {
    if (this.disposed) return;
    this.hooks.tap?.(f);
    const p = await this.vad.process(f);
    if (this.disposed) return;
    const r = rms(f);
    this.debug.vad = p;
    this.updateProsody(f, p, r);
    const speaking = this.hooks.characterSpeaking();

    if (!this.inSpeech) {
      this.preroll.push(f);
      if (this.preroll.length > PREROLL_FRAMES) this.preroll.shift();
      this.recent.push({ p, r });
      if (this.recent.length > 8) this.recent.shift();
      const noisy = !!this.hooks.noiseBurst?.();
      if (speaking) {
        // 에코 제거가 사용자 목소리도 깎으므로: 연속이 아니라 "최근 6프레임 중 4개" + 약한 에너지 게이트
        // 경적 같은 소음이 나는 동안엔 "6개 중 5개, 확률 0.6 이상"으로 엄격하게, 미리 볼륨 낮추기도 안 함
        const last = this.recent.slice(-6);
        const hits = last.filter((x) => x.p > (noisy ? 0.6 : 0.45) && x.r > 0.0012).length;
        const hint = !noisy && this.recent.slice(-3).filter((x) => x.p > 0.35 && x.r > 0.001).length >= 2;
        if (hint && !this.maybe) { this.maybe = true; this.maybeFrames = 0; this.hooks.onMaybeSpeech?.(true); }
        if (this.maybe && ++this.maybeFrames > 14 && hits < 2) { this.maybe = false; this.hooks.onMaybeSpeech?.(false); }
        if (hits >= (noisy ? 5 : 4)) this.begin('speaking', hits);
      } else {
        if (this.maybe) { this.maybe = false; this.hooks.onMaybeSpeech?.(false); }
        const hits = this.recent.slice(-4).filter((x) => x.p > (noisy ? 0.65 : 0.5)).length;
        if (hits >= (noisy ? 4 : 3)) this.begin(this.hooks.characterBusy() ? 'busy' : 'idle', hits);
      }
      return;
    }

    this.utter.push(f);
    this.st.push(f);
    this.sasr?.push(f);
    this.stat.maxP = Math.max(this.stat.maxP, p);
    this.stat.sumP += p; this.stat.sumR += r; this.stat.n++;
    // 캐릭터가 말하는 중엔 에코 제거로 확률이 낮게 나오므로 말소리 판정 기준을 낮춘다
    const voicedThr = this.ctx === 'speaking' && !this.bargeDone ? 0.25 : 0.35;
    if (p > voicedThr) {
      this.speechMs += FRAME_MS;
      if (this.pause) {
        // 멈춤 동안 받아쓴 부분이 충분히 길면 앞부분으로 재사용 → 다음엔 새로 말한 부분만 받아씀
        // (로컬 스트리밍이면 스트림 하나가 발화 전체를 계속 받아쓰므로 필요 없음)
        const t = this.pause.tail;
        if (t && !this.live && (t.to - this.boundary) * FRAME_MS >= 800) {
          this.addSeg(t.promise, t.to);
          this.log(`말이 이어짐 → 끝 판정 취소 (앞부분 ${this.segs.length}개 받아쓰기 재사용)`);
        } else this.log('말이 이어짐 → 끝 판정 취소');
        this.pause = null;
        this.pauses++;
        this.peekAt = this.speechMs;
        this.hooks.onDraftCancel?.();
      }
      this.silenceMs = 0;
    } else {
      this.silenceMs += FRAME_MS;
    }
    this.debug.speechMs = this.speechMs;
    this.debug.silenceMs = this.silenceMs;

    // 캐릭터가 말하는 중 사용자 말이 길어지면: 0.55초에 지금까지를 받아써서 맞장구인지 확인
    //   맞장구("헐 대박", "아 진짜?")면 계속 말하고, 아니면 바로 멈춤. 1.4초를 넘기면 무조건 멈춤.
    if (this.ctx === 'speaking' && !this.bargeDone) {
      if (this.speechMs >= 1400) this.confirmBarge('1.4초 이상 말함');
      else if (this.speechMs >= 550 && !this.bargeCheck) this.startBargeCheck();
    }
    if (!this.pause && this.silenceMs >= 200) this.beginPause();
    // 스트림이 늦으면 (서버가 바쁨 등) 0.9초 침묵에서 있는 그대로 판정
    if (this.pause?.stream && this.pause.text == null && this.silenceMs >= 900) this.trySettle(true);
    if (this.pause) this.checkCommit();
    // 쉬지 않고 25초 넘게 말하면 (클라우드 받아쓰기만) 그때까지를 한 조각 받아써 둠 — 25초마다 한 번만
    //  (예전엔 이어 말할 때마다 매 프레임 다시 시작돼 받아쓰기 요청이 초당 수십 번 나갔음. 로컬 스트리밍은 필요 없음)
    if (!this.pause && !this.live && this.speechMs - this.forcedAt >= 25000) { this.forcedAt = this.speechMs; this.beginPause(); }
    // 멈칫 없이 길게 말하면 3초마다 지금까지 한 말을 받아써서 캐릭터가 들으면서 이해하게 (캐릭터 말 위에 끼어드는 중엔 안 함)
    if (!this.pause && this.ctx !== 'speaking' && this.speechMs - this.peekAt >= 3000) this.peek();
    if (!this.pause && this.speechMs - this.moodAt >= 2000) this.analyzeMood();
  }

  private confirmBarge(why: string) {
    if (this.bargeDone) return;
    this.bargeDone = true;
    this.log(`끼어들기 확정 (${why})`);
    this.hooks.onBargeIn();
  }

  private startBargeCheck() {
    this.bargeCheck = true;
    if (this.live) {
      // 로컬 스트리밍: 지금까지 들린 말로 바로 판단 (이후 결과가 올 때마다 onStream에서 계속)
      const text = this.sasr?.latest?.text.trim();
      if (text && !isBackchannel(text, { allowPartialLast: true })) this.confirmBarge(`실시간: "${text}"`);
      return;
    }
    const token = this.token;
    const total = this.utter.reduce((a, c) => a + c.length, 0);
    const audio = new Float32Array(total);
    let o = 0;
    for (const c of this.utter) { audio.set(c, o); o += c.length; }
    transcribe(encodeWav(audio, 16000)).then(({ text }) => {
      if (token !== this.token || !this.inSpeech || this.bargeDone) return;
      if (text && isBackchannel(text, { allowPartialLast: true })) this.log(`중간 확인: "${text}" 맞장구 → 계속 말함`);
      else this.confirmBarge(`중간 확인: "${text || '(알아듣기 어려움)'}"`);
    }).catch(() => { if (token === this.token && this.inSpeech) this.confirmBarge('중간 확인 실패'); });
  }

  private begin(ctx: UserStartContext, hits: number) {
    this.bargeCheck = false;
    this.inSpeech = true;
    this.maybe = false;
    this.debug.inSpeech = true;
    this.ctx = ctx;
    this.bargeDone = false;
    this.speechMs = hits * FRAME_MS;
    this.silenceMs = 0;
    this.utter = [...this.preroll];
    this.preroll = [];
    this.recent = [];
    this.stat = { maxP: 0, sumP: 0, sumR: 0, n: 0, pitchSum: 0, pitchN: 0 };
    this.pitches = [];
    this.tailPitch = [];
    this.pauses = 0;
    this.startedAt = performance.now() - this.speechMs; // 말 시작 (감지되기까지 걸린 프레임만큼 앞)
    this.peekAt = 0;
    this.segs = [];
    this.boundary = 0;
    this.st.reset();
    for (const f of this.utter) this.st.push(f);
    this.pause = null;
    this.sasr?.drop();
    this.sasr = null;
    this.partialSent = { words: 0, at: 0, text: '' };
    this.debug.hearing = '';
    this.mood = null;
    this.moodAt = 0;
    this.forcedAt = 0;
    this.uttId++;
    if (this.streaming) {
      const s = new StreamAsr((r) => this.onStream(s, r));
      this.sasr = s;
      for (const f of this.utter) s.push(f);
    }
    this.log(`말 시작 (캐릭터: ${ctx === 'speaking' ? '말하는 중' : ctx === 'busy' ? '생각 중' : '대기'})`);
    this.hooks.onUserStart(ctx);
  }

  private beginPause() {
    const token = ++this.token;
    const tEnd = performance.now() - this.silenceMs;
    if (this.speechMs < 250 && this.ctx !== 'speaking') {
      this.discard('너무 짧은 소리 (기침·잡음)');
      return;
    }
    const live = this.live;
    const pause: Pause = {
      token, tEnd, smartP: null, text: null, asrMs: 0, hint: 'unknown', required: Infinity, notified: false, tail: null,
      stream: live, endSec: live ? Math.max(0, this.sasr!.sentSec - this.silenceMs / 1000) : 0, t0: performance.now(),
    };
    this.pause = pause;
    this.debug.pending = live ? '억양·실시간 받아쓰기 확인 중' : '억양·받아쓰기 분석 중';

    this.st.predict().then((sp) => {
      if (this.pause?.token !== token) return;
      pause.smartP = sp;
      // 억양상 말이 한참 남았음 → 받아쓰기를 기다리지 않고 바로 '듣고 있어' 신호
      if (sp < 0.5 && this.speechMs >= 900 && this.ctx !== 'speaking') this.hooks.onListenCue?.('pause');
      this.decide();
    }).catch((e) => this.log(`Smart Turn 오류: ${e.message}`));

    if (live) this.sasr!.flush();
    else this.cloudTranscribe(pause);
    // 목소리 결 (끝 판정 대기와 겹쳐서 — 말하는 중에도 2초마다 해 두므로 보통 이미 있음)
    this.analyzeMood();
  }

  /** 이번 발화(최근 6초)의 목소리 결을 작업자에서 분석 (한 번에 하나) */
  private analyzeMood() {
    if (!this.hooks.analyzeVoice || this.moodBusy || this.speechMs < 900) return;
    this.moodBusy = true;
    this.moodAt = this.speechMs;
    const id = this.uttId;
    const part = this.utter.slice(-Math.ceil((6 * 16000) / FRAME));
    const audio = new Float32Array(part.reduce((a, c) => a + c.length, 0));
    let o = 0;
    for (const c of part) { audio.set(c, o); o += c.length; }
    this.hooks.analyzeVoice(audio).then((m) => { if (id === this.uttId && m) this.mood = m; }).catch(() => {}).finally(() => { this.moodBusy = false; });
  }

  /** 클라우드 받아쓰기로 이번 멈춤의 말을 확정 (아직 안 받아쓴 부분만, 앞부분은 재사용) */
  private cloudTranscribe(pause: Pause, fallbackText = '') {
    const token = pause.token;
    const part = this.utter.slice(this.boundary);
    const total = part.reduce((a, c) => a + c.length, 0);
    const audio = new Float32Array(total);
    let o = 0;
    for (const c of part) { audio.set(c, o); o += c.length; }
    const prevSegs = this.segs.map((x) => x.promise);
    const t0 = performance.now();
    const tailPromise = transcribe(encodeWav(audio, 16000)).then((r) => r.text || '');
    pause.tail = { promise: tailPromise, to: this.utter.length };
    tailPromise.then(async (tail) => {
      const asrMs = Math.round(performance.now() - t0);
      const prev = await Promise.all(prevSegs);
      if (this.pause?.token !== token) return;
      // 앞부분 받아쓰기가 하나라도 실패했으면 되돌려진 경계부터 한 번에 다시
      if (prev.includes(FAILED)) { this.cloudTranscribe(pause, fallbackText); return; }
      pause.text = [...prev, tail].map((x) => x.trim()).filter(Boolean).join(' ');
      // 로컬이 신뢰도 낮게나마 받아쓴 게 있는데 클라우드가 비었으면 로컬 것을 씀
      if (!pause.text && fallbackText) { pause.text = fallbackText; pause.src = 'local'; } else pause.src = 'cloud';
      pause.asrMs = pause.stream === false && pause.endSec ? Math.round(performance.now() - pause.t0) : asrMs;
      pause.hint = koreanEndingHint(tail.trim() ? tail : pause.text);
      // 캐릭터가 들으면서 이해하도록 (캐릭터 말 위에 짧게 맞장구친 것은 제외 — 그건 아래에서 맞장구로 처리)
      if (pause.text.trim() && (this.ctx !== 'speaking' || this.bargeDone)) this.hooks.onPartial?.(pause.text, { final: true, voice: this.voiceStats() });
      this.decide();
    }).catch((e) => {
      if (this.pause?.token !== token) return;
      this.log(`받아쓰기 실패: ${e.message}`);
      if (fallbackText) { this.applyText(pause, fallbackText, 'local'); return; }
      this.unclearOrDiscard('ASR 오류');
    });
  }

  /** 충분히 말했는데 내용을 못 알아들었으면 되묻고, 아니면 조용히 무시 */
  private unclearOrDiscard(reason: string) {
    if (this.speechMs >= 600 || this.bargeDone) {
      this.log(`말은 했는데 알아듣지 못함 (${reason}, ${this.speechMs}ms) → 되묻기`);
      this.record('되묻기', this.pause);
      if (this.ctx === 'speaking' && !this.bargeDone) this.hooks.onBargeIn();
      this.endUtterance();
      this.hooks.onUnclear?.();
    } else {
      this.discard(reason);
    }
  }

  /** 받아쓰기 결과 + 억양 확률 + 끝말로 "말 끝 이후 얼마나 더 기다릴지" 결정 */
  private decide() {
    const ps = this.pause;
    if (!ps || ps.text == null) return;
    if (!ps.text.trim()) { this.unclearOrDiscard('받아쓴 내용 없음'); return; }

    if (this.ctx === 'speaking' && !this.bargeDone) {
      // 캐릭터 말에 웃으며 짧게 반응한 것도 맞장구 ("ㅋㅋ 진짜", "하하 아 웃겨")
      const laughBc = vocalSounds(this.sasr?.latest?.tags).includes('웃음') && ps.text.replace(/\s/g, '').length <= 8;
      if (isBackchannel(ps.text) || laughBc) {
        this.log(`맞장구 "${ps.text}" → 캐릭터 계속 말함`);
        this.record('맞장구', ps);
        const text = ps.text;
        this.endUtterance();
        this.hooks.onBackchannel(text, { laugh: laughBc });
        return;
      }
      this.bargeDone = true;
      this.log(`짧지만 의미 있는 말 "${ps.text}" → 끼어들기`);
      this.hooks.onBargeIn();
      ps.required = 0;
      this.checkCommit('짧은 끼어들기');
      return;
    }

    const sp = ps.smartP ?? 0.5;
    let required: number;
    if (ps.hint === 'incomplete') required = sp > 0.95 ? 900 : 1500;
    // 끝말은 끝났는데 억양은 분명히 이어질 것 같으면 ("아 그랬구나…↘ 많이…") 조금 더
    else if (ps.hint === 'complete') required = sp >= 0.3 ? 0 : sp < 0.1 ? 900 : 600;
    // 끝말이 애매하면 억양이 끝난 것 같아도 0.45초는 기다림 — 로컬 받아쓰기로 판정이 빨라진 뒤
    //  "헐 진짜 … 대박"처럼 말 중간의 짧은 숨 고르기에서 끊어 버리지 않도록 (예전엔 클라우드 받아쓰기 지연이 이 역할을 했음)
    else required = sp >= 0.6 ? 450 : sp >= 0.3 ? 800 : 1300;
    // 사람은 소리뿐 아니라 뜻으로도 상대 말이 끝났는지 안다: 캐릭터가 이해한 바로는
    //  "나한테 묻는 말/할 말 다 함"이면 덜 기다리고, "얘기가 아직 진행 중"이면 더 기다림
    const sem = this.hooks.semanticTurn?.(ps.text) ?? null;
    if (sem === 'done') required = Math.min(required, ps.hint === 'incomplete' ? 700 : 250);
    // (어미가 분명히 끝난 말 — "~했어?", "~다." — 은 뜻 판단이 '이어짐'이어도 더 끌지 않음: 질문에 늦게 대답하는 것이 더 어색함)
    else if (sem === 'continue' && ps.hint !== 'complete') required = Math.max(required, 1100);
    ps.required = required;
    this.debug.pending = `억양 ${sp.toFixed(2)} · 끝말 ${ps.hint}${sem ? ` · 뜻 ${sem}` : ''} → ${required}ms 대기`;
    // 끝난 것 같으면 기다리는 동안 대답을 미리 시작 (기다림과 LLM 시간이 겹쳐 첫 소리가 빨라짐)
    if (ps.hint === 'complete' || sem === 'done' || (ps.smartP ?? 0) >= 0.6) this.hooks.onDraft?.(ps.text, this.voiceStats());
    if (required >= 900 && !ps.notified) {
      ps.notified = true;
      this.log(`말이 이어질 것 같음 (억양 ${sp.toFixed(2)}, "${ps.text.slice(-12)}") → 기다림`);
      this.hooks.onWaiting();
      this.hooks.onListenCue?.('waiting');
    }
    this.checkCommit();
  }

  private checkCommit(reason?: string) {
    const ps = this.pause;
    if (!ps || ps.text == null) return;
    const silence = this.silenceMs;
    if (silence < ps.required && silence < 2500) return;
    const d: TurnDecision = {
      text: ps.text, smartP: ps.smartP, hint: ps.hint, requiredMs: ps.required, waitedMs: silence, asrMs: ps.asrMs,
      reason: reason || (silence >= 2500 ? '최대 대기 초과' : '말 끝 판정'),
      voice: this.voiceStats(), asrSrc: ps.src, conf: ps.conf,
    };
    this.debug.last = d;
    this.log(`턴 넘김 "${d.text}" (억양 ${d.smartP?.toFixed(2) ?? '-'}, ${d.hint}, 침묵 ${d.waitedMs}ms)`);
    this.record(this.ctx === 'speaking' ? '끼어들기 후 대답' : '대답', ps);
    const tEnd = ps.tEnd;
    this.endUtterance();
    this.hooks.onCommit(d.text, tEnd, d);
  }

  private discard(reason: string) {
    this.hooks.onDraftCancel?.();
    const ctx = this.ctx;
    this.log(`무시: ${reason}`);
    this.record(`무시: ${reason}`, this.pause);
    this.endUtterance();
    this.hooks.onDiscard(reason, ctx);
  }

  private endUtterance() {
    this.inSpeech = false;
    this.debug.inSpeech = false;
    this.pause = null;
    this.token++;
    this.sasr?.drop();
    this.sasr = null;
    this.utter = [];
    this.speechMs = 0;
    this.silenceMs = 0;
    this.debug.pending = '';
  }
}
