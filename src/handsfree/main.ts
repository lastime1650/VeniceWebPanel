// The ears and the voice of the phone's small chat. The app keeps this page in an invisible window, so the talk
// goes on while other apps are used; buttons, captions and the animation belong to the app (Voice.java).
import { LipSync } from '../character/lipSync';
import { MicRecorder } from '../character/micRecorder';
import { PcmPlayer } from '../character/pcmPlayer';
import { SmartTurn } from '../character/smartTurn';
import { streamAsrStatus } from '../character/streamAsr';
import { TurnManager } from '../character/turnManager';
import { SileroVad } from '../character/vad';
import { Speaker } from './speaker';
import { Talk, type Line } from './talk';

interface Native { choice(): string; event(json: string): void; shot(id: string, spokenMs: number): void }
const native: Native | undefined = (window as any).VeniceVoice;
const tell = (o: object) => { native?.event(JSON.stringify(o)); (window as any).__voiceEvent?.(o); };
/** always: the screen goes with every sentence; camera: it is shared now; character: somebody shows the mouth. */
interface Choice { session: string; model: string; effort: string; always: boolean; camera: boolean; voice: string; character: boolean }
const choice = (): Choice => ({ session: '', model: '', effort: '', always: false, camera: false, voice: '', character: false, ...(native ? JSON.parse(native.choice()) : (window as any).__voiceChoice) });

async function api(path: string, body?: object, signal?: AbortSignal) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal } : { signal });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- What the user looks at: the screen, and what the camera saw while they spoke ----------
const shots = new Map<string, (o: object) => void>();
let shotNo = 0, began = 0;
function shot(): Promise<object> {
  const c = choice(), spoken = began ? Math.round(performance.now() - began) : 0;
  began = 0;
  if (!native || !(c.always || c.camera)) return Promise.resolve({});
  const id = String(++shotNo);
  return new Promise((done) => {
    shots.set(id, done);
    setTimeout(() => { if (shots.delete(id)) done({}); }, 5000);
    native.shot(id, spoken);
  });
}

// ---------- The chat ----------
let session = '', watching: AbortController | null = null, model = '', effort = '';
async function watch(id: string, old: boolean) {
  watching?.abort();
  const mine = (watching = new AbortController());
  for (let first = true; !mine.signal.aborted; ) {
    try {
      const r = await fetch(`/api/mobile/chat/${id}?quick=1`, { signal: mine.signal });
      if (r.status === 404) return;
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = '', start = true;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        rest += value;
        for (let i; (i = rest.indexOf('\n')) >= 0; rest = rest.slice(i + 1)) {
          if (!i) continue;
          // After a break the server tells everything again; the readers know what was already said
          talk.update(JSON.parse(rest.slice(0, i)) as Line, first && start && old);
          start = false;
        }
      }
    } catch { if (mine.signal.aborted) return; }
    first = false;
    await pause(700);
  }
}

// ---------- How long this model usually takes ----------
const waits: Record<string, number[]> = (() => { try { return JSON.parse(localStorage.getItem('handsfree.waits') || '{}'); } catch { return {}; } })();
const usual = () => { const a = [...(waits[`${model}|${effort}`] || [])].sort((x, y) => x - y); return a.length > 2 ? Math.round(a[a.length >> 1] / 1000) : 0; };

let ctx: AudioContext, mic: MicRecorder, player: PcmPlayer, bus: AnalyserNode, speaker: Speaker, turn: TurnManager | null = null;
let unclear = 0;
let muted = false, standard = '', wants = choice(), live = false, timers: number[] = [];

const talk: Talk = new Talk(
  { say: (t, k) => speaker.say(t, k), stop: () => speaker.stop(), drop: (k) => speaker.drop(k), chime: () => speaker.chime(), get busy() { return speaker?.busy ?? false; } },
  {
    async send(text, urgent) {
      const picture = await shot(), c = choice();
      model = c.model; effort = c.effort;
      const r = await api('/api/mobile/chat', { ...picture, text, voice: true, urgent, model: c.model, effort: c.effort, ...(session ? { session } : {}) });
      if (r.session !== session) { session = r.session; talk.forget(); void watch(session, false); tell({ session }); }
    },
    halt: () => api(`/api/runtime/sessions/${session}/stop`, {}),
    async approve(approvalId, yes) { const r = await api('/api/agent/approve', { approvalId, decision: yes ? 'approve' : 'reject' }); if (!r.ok) throw new Error(r.message); },
    bridge: async (body) => (await api('/api/mobile/voice/bridge', body)).say || '',
  },
  {
    userSpeaking: () => !!turn?.userSpeaking,
    end: (why) => { tell({ end: why }); stop(); },
    waited(ms) { const k = `${model}|${effort}`; waits[k] = [...(waits[k] || []), ms].slice(-9); try { localStorage.setItem('handsfree.waits', JSON.stringify(waits)); } catch { /* full */ } },
  });

async function start() {
  if (live) return;
  live = true;
  const say = (loading: string) => tell({ phase: 'loading', text: loading });
  try {
    say('마이크를 켜는 중');
    if (!navigator.mediaDevices) throw new Error('핸즈프리는 https로 시작하는 서버 주소에서만 쓸 수 있어요.');
    ctx = new AudioContext();
    await ctx.resume();
    bus = ctx.createAnalyser();
    bus.fftSize = 512;
    bus.connect(ctx.destination);
    player = new PcmPlayer(ctx, bus);
    speaker = new Speaker(player, () => wants.voice || standard, () => !!turn?.userSpeaking);
    speaker.onError = (m) => tell({ trouble: `목소리를 만들지 못했어요. ${m}`.slice(0, 160) });
    mic = new MicRecorder(ctx);
    await mic.open();
    say('듣기를 준비하는 중');
    const [vad, smart, config] = await Promise.all([SileroVad.create(), SmartTurn.create(), api('/api/rt/config')]);
    if (!live) return;
    standard = config.ttsVoice || '';
    const c = choice();
    session = c.session; model = c.model; effort = c.effort;
    if (session) void watch(session, true);
    const t: TurnManager = turn = new TurnManager(vad, smart, mic.sampleRate, {
      characterSpeaking: () => player.isPlaying,
      characterBusy: () => false,
      onMaybeSpeech: (on) => player.duck(on ? 0.55 : 1, 120),
      onUserStart: (at) => {
        began ||= performance.now();
        if (at === 'speaking') player.duck(0.25);
      },
      onBargeIn: () => { talk.interrupted(); player.duck(1, 30); },
      onBackchannel: () => player.duck(1, 150),
      onWaiting: () => {},
      onUnclear: () => {
        player.duck(1, 30);
        // Once, and only inside a conversation: a room with a television is unclear all the time
        if (unclear || talk.idleMs > 20000) return;
        unclear = 1;
        speaker.say('잘 못 들었어요. 다시 말해 주세요.', 'notice');
      },
      onCommit: (text) => { unclear = 0; player.duck(1, 30); tell({ heard: text }); talk.heard(text).catch((e) => tell({ trouble: e.message })).finally(() => { began = 0; }); },
      onDiscard: (_why, at) => {
        began = 0;
        if (at === 'speaking') player.duck(1, 150);
      },
    });
    mic.onFrame = (f) => { if (!muted) t.feed(f); };
    const ears = async () => {
      const s = await streamAsrStatus();
      if (turn !== t) return;
      t.streaming = s.state === 'ready' && !!s.model;
      timers.push(window.setTimeout(ears, s.state === 'loading' ? 3000 : 20000));
    };
    void ears();
    const level = new Uint8Array(bus.fftSize);
    const lips = new LipSync(bus);
    let shown = '', mouthAt = performance.now();
    timers.push(window.setInterval(() => {
      if (!wants.character) return;
      const now = performance.now();
      lips.update((now - mouthAt) / 1000);
      mouthAt = now;
      if (player.isPlaying || lips.energy > 0.02) tell({ mouth: [lips.v.aa, lips.v.ih, lips.v.ou, lips.v.ee, lips.v.oh, lips.energy].map((x) => Math.round(x * 100) / 100) });
    }, 45));
    timers.push(window.setInterval(() => {
      talk.tick();
      wants = choice();
      const phase = muted && talk.phase === 'listening' ? 'muted' : talk.phase;
      let out = 0;
      if (player.isPlaying) { bus.getByteTimeDomainData(level); for (const v of level) out = Math.max(out, Math.abs(v - 128) / 128); }
      const caption = phase === 'hearing' ? t.debug.hearing : phase === 'speaking' ? speaker.saying : '';
      const wait = phase === 'thinking' ? usual() : 0;
      const state = JSON.stringify([phase, caption, wait]);
      const loud = Math.min(1, phase === 'speaking' ? out * 1.6 : muted ? 0 : mic.level * 9);
      tell(state === shown ? { level: loud } : { phase, caption, wait, level: loud });
      shown = state;
      if (talk.idleMs > 300000) { tell({ end: 'idle' }); stop(); }
    }, 90));
    tell({ ready: true });
  } catch (e: any) {
    const denied = e?.name === 'NotAllowedError' || e?.name === 'NotFoundError';
    tell({ trouble: denied ? '마이크를 쓸 수 없어요. 앱의 마이크 권한을 확인해 주세요.' : `핸즈프리를 켜지 못했어요. ${e?.message || e}`, end: 'error' });
    stop();
  }
}
function stop() {
  live = false;
  for (const t of timers) { clearTimeout(t); clearInterval(t); }
  timers = [];
  watching?.abort();
  turn?.dispose();
  turn = null;
  speaker?.stop();
  if (mic) { mic.onFrame = undefined; mic.close(); }
  void ctx?.close().catch(() => {});
}
/** What the app calls. */
(window as any).handsfree = {
  start, stop,
  mute(on: boolean) { muted = on; },
  /** Lets the chosen voice be heard. */
  sample() { wants = choice(); speaker?.stop(); speaker?.say('안녕하세요. 이 목소리로 말할게요.', 'notice'); },
  /** Stops the voice only. */
  hush() { talk.interrupted(); },
  shot(id: string, o: object | null) { const f = shots.get(id); shots.delete(id); f?.(o || {}); },
  /** Another chat was opened in the window. */
  chat(id: string) { if (id === session) return; speaker?.stop(); session = id; watching?.abort(); talk.leave(); if (id) void watch(id, true); },
};
tell({ loaded: true });
