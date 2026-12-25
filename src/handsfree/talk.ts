// Hands-free talk with the chosen model: what is said aloud, when, and what the user's words mean for the work.
// The model answers; while it thinks or works, a filler voice says only that and what is going on.
// No audio and no network in here, so the timing can be tested with a clock.

export interface ToolView { id: string; name: string; about?: string; status: string; approval?: string }
export interface View { id: string; role: string; text: string; add?: string; tools?: ToolView[]; steps?: number; error?: string; waits?: boolean }
export interface Line { order?: string[]; messages?: View[]; session?: { id?: string; running?: boolean; waiting?: string; error?: string } }
export type Kind = 'answer' | 'filler' | 'notice';
export type Phase = 'listening' | 'hearing' | 'thinking' | 'working' | 'speaking';

export interface Mouth { say(text: string, kind: Kind): void; stop(): void; drop(kind: Kind): void; chime(): void; readonly busy: boolean }
export interface Net {
  send(text: string, urgent: boolean): Promise<void>;
  halt(): Promise<void>;
  approve(id: string, yes: boolean): Promise<void>;
  bridge(body: { kind: 'ack' | 'progress'; text: string; before: string; tools?: ToolView[] }): Promise<string>;
}
export interface Host { userSpeaking(): boolean; end(why: string): void; waited?(ms: number): void }

export const MORE = '나머지는 화면에 적어 뒀어요.';
const LONGEST = 340; // spoken characters of one answer, about 45 seconds

/** Written text to speech: no marks, addresses or citations. */
export function plain(s: string): string {
  const t = s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[\^?\d+(?:\s*,\s*\d+)*\]/g, '').replace(/https?:\/\/\S+/g, '').replace(/[*_`~]+/g, '').replace(/[#|<>]+/g, ' ')
    .replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, '').replace(/\s+/g, ' ').replace(/\s+([.,!?])/g, '$1').trim();
  return /[\p{L}\p{N}]/u.test(t) ? t : '';
}

/** Follows one growing answer and gives out the sentences to be read, each once. */
export class Reader {
  /** What stands on the screen only. */
  details = '';
  private seen = '';
  private buf = '';
  private fresh = true;
  private fence = false;
  private silent = false;
  private said = 0;

  skip(text: string) { this.seen = text; this.buf = ''; this.silent = true; }
  /** A new part of the turn begins: read again. */
  open() { this.silent = false; this.fresh = true; this.fence = false; this.buf = ''; this.said = 0; }

  push(text: string, end = false): string[] {
    if (text.startsWith(this.seen)) this.buf += text.slice(this.seen.length);
    else { // rewritten: go on after what both have
      let i = 0;
      while (i < text.length && text[i] === this.seen[i]) i++;
      this.buf = this.seen.length - i > 40 ? '' : text.slice(i);
    }
    this.seen = text;
    const out: string[] = [];
    for (;;) {
      if (!this.buf) break;
      if (this.silent) { this.details += this.buf; this.buf = ''; break; }
      if (this.fresh) {
        const nl = this.buf.indexOf('\n');
        const line = nl < 0 ? this.buf : this.buf.slice(0, nl);
        const whole = nl >= 0 || end;
        if (!line.trim()) { if (nl < 0) break; this.buf = this.buf.slice(nl + 1); continue; }
        // A mark at the start of a line decides what the line is: wait until it is clear
        if (!whole && (this.fence || /^\s*(`{1,3}|-{1,}|\||[*_]{1,3}|#+|\d+[.)]?|>)?\s*$/.test(line) || /^\s*(```|\|)/.test(line))) break;
        const rest = () => { this.buf = nl < 0 ? '' : this.buf.slice(nl + 1); };
        if (/^\s*```/.test(line)) { this.fence = !this.fence; this.details += line + '\n'; rest(); continue; }
        if (this.fence || /^\s*\|/.test(line)) { this.details += line + '\n'; rest(); continue; }
        if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { this.silent = true; rest(); continue; }
        this.buf = this.buf.replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/, '');
        this.fresh = false;
      }
      const m = /^([^\n]*?[.!?…。？！]+["'”’)\]*]*)(\s|$)/.exec(this.buf);
      const nl = this.buf.indexOf('\n');
      let cut = -1;
      if (m && (m[2] || end) && !/\d\.$/.test(m[1])) cut = m[1].length;
      if (nl >= 0 && (cut < 0 || nl < cut)) cut = nl;
      if (cut < 0 && this.buf.length > 70) { const c = this.buf.lastIndexOf(', ', 70); if (c > 20) cut = c + 1; }
      if (cut < 0 && end) cut = this.buf.length;
      if (cut < 0) break;
      const s = plain(this.buf.slice(0, cut));
      this.buf = this.buf.slice(cut).replace(/^[ \t]+/, '');
      if (this.buf.startsWith('\n')) { this.buf = this.buf.slice(1); this.fresh = true; }
      if (!s) continue;
      if (this.said && this.said + s.length > LONGEST) { this.silent = true; this.details += s + ' '; out.push(MORE); continue; }
      this.said += s.length;
      out.push(s);
    }
    return out;
  }
}

export type Meaning = 'stop' | 'end' | 'more' | 'fix' | 'say';
const bare = (s: string) => s.replace(/[\s.,!?~…]+/g, '');
export function meaning(text: string): Meaning {
  const t = bare(text);
  if (/^(이제|그럼|야|자)?(핸즈프리|마이크|음성대화|대화)(를|는|좀)?(꺼|끄|종료|그만|끝)(줘|자|내|내줘|해|해줘|요|줘요|할게|할게요|낼게|기|주세요)?$/.test(t)) return 'end';
  if (/^(이제|야|잠깐|아니)?(그만|멈춰|중지|중단|스톱|스탑|취소|그만둬|그만해|그만하자|작업중지|작업멈춰)(해|해줘|줘|요|하세요|해요|주세요)?$/.test(t)) return 'stop';
  if (/^(응|네|어)?(나머지|계속|더|마저|자세히|이어서)+(도|를|는|좀)?(읽어|말해|들려|설명해|얘기해)(줘|주세요|줘요|봐)?$/.test(t)) return 'more';
  if (/^(아니|아냐|아니야|잠깐|잠깐만|그게아니라|그거말고|그말이아니라)/.test(t)) return 'fix';
  return 'say';
}
/** Yes or no to a question the voice has just asked; null when it is something else. */
export function consent(text: string): boolean | null {
  const t = bare(text);
  if (t.length > 14) return null;
  if (/(거부|안돼|안되|하지마|하지말|아니|싫|취소|멈춰|그만|노노|^노$)/.test(t)) return false;
  return /^(응|네|예|어|좋아|그래|오케이|ok|허용|허락|승인|진행|해)*(해|해도돼|할게|해줘|하세요|해주세요|합니다|할게요|요)*$/i.test(t) && /(허용|허락|승인|진행|응|네|예|그래|좋아|오케이|ok|해도돼|해줘)/i.test(t) ? true : null;
}

interface Turn { at: number; text: string; before: string; spoke: boolean; filler: string; steps: number; told: number; toldSteps: number }

export class Talk {
  running = false;
  private views = new Map<string, View>();
  private order: string[] = [];
  private readers = new Map<string, Reader>();
  private turn: Turn | null = null;
  private quiet: number; // since when nothing was said by anyone
  private asked = new Set<string>();
  private answered = new Set<string>();
  private asking = '';
  private barged = 0; // when the user talked over the voice
  private sending = 0;
  private trouble = '';

  private mouth: Mouth;
  private net: Net;
  private host: Host;
  private now: () => number;

  constructor(mouth: Mouth, net: Net, host: Host, now: () => number = () => performance.now()) { this.mouth = mouth; this.net = net; this.host = host; this.now = now; this.quiet = now(); }

  get phase(): Phase {
    if (this.host.userSpeaking()) return 'hearing';
    if (this.mouth.busy) return 'speaking';
    if (!this.turn && !this.running) return 'listening';
    return this.lastAnswer()?.tools?.length ? 'working' : 'thinking';
  }
  get question() { return this.asking; }
  /** The time since somebody spoke or work went on. */
  get idleMs() { return this.turn || this.running || this.sending ? 0 : this.now() - this.quiet; }

  private last() { return this.views.get(this.order[this.order.length - 1]); }
  private lastAnswer() {
    for (let i = this.order.length - 1; i >= 0; i--) { const v = this.views.get(this.order[i]); if (v?.role === 'assistant') return v; if (v && !v.waits) return undefined; }
    return undefined;
  }
  private lastId() { for (let i = this.order.length - 1; i >= 0; i--) if (this.views.get(this.order[i])?.role === 'assistant') return this.order[i]; return ''; }

  /** The chat that is open when the talk begins: nothing old is read aloud. */
  forget() { this.views.clear(); this.order = []; this.readers.clear(); this.running = false; }
  /** Another chat: what was asked in this one is no longer waited for. */
  leave() { this.forget(); this.turn = null; this.asking = ''; this.barged = 0; }
  update(line: Line, old = false) {
    for (const m of line.messages || []) this.views.set(m.id, m.add === undefined ? m : { ...m, text: (this.views.get(m.id)?.text || '') + m.add });
    if (line.order) this.order = line.order;
    if (line.session) { this.running = Boolean(line.session.running); this.trouble = line.session.error || ''; }
    for (const id of this.order) {
      const v = this.views.get(id);
      if (v?.role !== 'assistant') continue;
      let r = this.readers.get(id);
      if (!r) { r = new Reader(); this.readers.set(id, r); if (old) { r.skip(v.text); if (this.running && v === this.last()) r.open(); } }
      if (old) continue;
      const live = v === this.lastAnswer();
      if (live && this.turn && (v.steps || 0) > this.turn.steps) {
        this.speak(r.push(v.text, true)); // what was said before the tool
        this.turn.steps = v.steps || 0;
        if (!this.barged) r.open();
      } else this.speak(r.push(v.text, live && !this.running));
    }
    this.approvals();
    if (!old) this.settle();
  }
  private settle() {
    const end = this.last();
    if (this.turn && !this.running && !this.sending && end?.role === 'assistant' && end.id !== this.turn.before) this.finish(end);
  }
  private speak(sentences: string[]) {
    for (const s of sentences) {
      const t = this.turn;
      if (t && !t.spoke) {
        t.spoke = true;
        const ms = this.now() - t.at;
        this.host.waited?.(ms);
        this.mouth.drop('filler');
        if (ms > 20000) this.mouth.chime();
      }
      this.mouth.say(s, 'answer');
      this.quiet = this.now();
    }
  }
  private finish(m: View) {
    const t = this.turn!;
    this.turn = null;
    this.asking = '';
    this.quiet = this.now();
    if (m.error || this.trouble) this.mouth.say('작업 중에 오류가 났어요. 화면을 확인해 주세요.', 'notice');
    else if (!t.spoke && !this.barged) this.mouth.say(m.text.trim() ? '답을 화면에 적어 뒀어요.' : '끝났어요.', 'notice');
  }
  private approvals() {
    let open = '';
    for (const v of this.views.values()) for (const t of v.tools || []) if (t.approval && t.status === 'approval' && !this.answered.has(t.approval)) {
      open = t.approval;
      if (this.asked.has(open)) continue;
      this.asked.add(open);
      this.mouth.say(`${t.name}, 해도 될까요? 허용이나 거부라고 말해 주세요.`, 'notice');
    }
    this.asking = open;
  }

  // ---------- The user speaks ----------
  /** Talking over the voice: it stops, the work goes on. */
  interrupted() {
    this.mouth.stop();
    this.barged = this.now() || 1;
    for (const [id, r] of this.readers) r.skip(this.views.get(id)?.text || '');
  }
  async heard(text: string) {
    text = text.trim();
    this.quiet = this.now();
    if (!text) return;
    if (this.asking) {
      const yes = consent(text);
      if (yes !== null) {
        const id = this.asking;
        this.asking = '';
        this.unmute();
        this.answered.add(id);
        await this.net.approve(id, yes).catch(() => this.mouth.say('전달하지 못했어요. 화면의 버튼을 눌러 주세요.', 'notice'));
        return;
      }
    }
    const what = meaning(text);
    if (what === 'end') return this.host.end('user');
    if (what === 'stop') {
      const busy = this.running || this.turn;
      this.mouth.stop();
      for (const [id, r] of this.readers) r.skip(this.views.get(id)?.text || '');
      this.turn = null;
      this.barged = this.now() || 1;
      if (!busy) return;
      await this.net.halt().then(() => this.mouth.say('멈췄어요.', 'notice'), () => this.mouth.say('멈추지 못했어요. 화면에서 멈춰 주세요.', 'notice'));
      return;
    }
    if (what === 'more' && !this.running) {
      const r = this.readers.get(this.lastId());
      const lines = (r?.details || '').replace(/```[\s\S]*?(```|$)/g, '').split('\n').filter((l) => !/^\s*\|/.test(l)).flatMap((l) => l.match(/[^.!?…]+[.!?…]*\s*/g) || []).map((l) => plain(l.replace(/^\s*(#+|[-*+]|\d+[.)])\s+/, ''))).filter(Boolean);
      if (r && lines.length) {
        r.details = '';
        let n = 0;
        for (const l of lines) { if ((n += l.length) > 1200) break; this.mouth.say(l, 'answer'); }
        return;
      }
    }
    const t = this.turn;
    // Goes on talking right after the voice took the floor, or corrects: the model must not finish the old thought first
    const urgent = (this.running || !!t) && (what === 'fix' || !!this.barged || (!!t && !t.spoke && !t.steps && this.now() - t.at < 4000));
    this.mouth.stop();
    this.unmute();
    const before = this.lastId();
    const next: Turn = this.turn = { at: this.now(), text, before: t ? t.before : this.running ? '' : before, spoke: false, filler: '', steps: t || this.running ? this.lastAnswer()?.steps || 0 : 0, told: 0, toldSteps: 0 };
    this.sending++;
    void this.net.bridge({ kind: 'ack', text, before: plain(this.views.get(before)?.text || '').slice(0, 160) }).then((s) => { if (this.turn === next && !next.spoke) next.filler = s; }, () => {});
    try { await this.net.send(text, urgent); } catch (e: any) {
      if (this.turn === next) this.turn = null;
      this.mouth.say('보내지 못했어요. 연결을 확인하고 다시 말해 주세요.', 'notice');
      throw e;
    } finally { this.sending--; }
  }

  private unmute() {
    this.barged = 0;
    for (const r of this.readers.values()) r.open();
  }

  // ---------- Waiting ----------
  /** Several times a second. */
  tick() {
    const now = this.now(), t = this.turn;
    if (this.mouth.busy || this.host.userSpeaking()) { this.quiet = now; return; }
    this.settle();
    // Talked over, but nothing was said after all: later news is read again
    if (this.barged && this.running && now - this.barged > 6000) this.unmute();
    if (this.turn !== t || !t || this.asking) return;
    if (t.filler && !t.spoke) {
      if (now - t.at < 900) return;
      this.mouth.say(t.filler, 'filler');
      t.filler = '';
      this.quiet = now;
      return;
    }
    if (now - this.quiet < [8000, 18000, 35000][t.told] || (t.told > 2 && now - this.quiet < 60000)) return;
    const v = this.lastAnswer(), tools = v?.tools || [];
    this.quiet = now;
    const fresh = tools.length > 0 && (v?.steps || 0) > t.toldSteps;
    t.told++;
    if (!fresh) { this.mouth.say(t.told % 2 ? '아직 생각하고 있어요.' : '조금 더 걸릴 것 같아요. 끝나면 바로 말할게요.', 'filler'); return; }
    t.toldSteps = v?.steps || 0;
    const last = tools[tools.length - 1];
    void this.net.bridge({ kind: 'progress', text: t.text, before: '', tools }).catch(() => '').then((s) => {
      if (this.turn !== t || this.mouth.busy || this.host.userSpeaking() || this.asking) return;
      this.mouth.say(s || `${last.name} 작업을 하고 있어요.`, 'filler');
      this.quiet = this.now();
    });
  }
}
