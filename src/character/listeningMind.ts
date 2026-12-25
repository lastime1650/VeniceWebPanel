// 들으면서 이해하기 — 캐릭터가 상대 말을 다 듣고 나서가 아니라 듣는 동안 이해한다.
//  · 상대가 멈칫할 때마다(또는 길게 말하면 몇 초마다) 지금까지 받아쓴 말을 /api/rt/listen 으로 이해
//  · 한 번에 하나만 요청하고, 그 사이 들어온 새 말은 가장 최근 것만 이어서 (옛 결과는 버림)
//  · 결과(Heard): 요지·상대 기분·내 감정·저절로 나오는 반응·뜻으로 본 말 끝·대답하고 싶은 방향
//    → 듣는 중 표정·고개·짧은 소리, 말 끝 판정, 말이 끝난 뒤 첫 반응과 대답이 모두 이 이해에서 나온다
//  이건 캐릭터 자신의 지각이다 (상황을 바꾸는 배경 연출가가 아님).
import { listenTo, type ChatMsg, type Heard } from './conversation';

export interface ListeningDeps {
  history: () => ChatMsg[];
  persona: () => string;
  thought: () => string | undefined;
  situation: () => string | undefined;
  perceived?: () => string | undefined;
  /** 새 이해가 나옴. live: 상대가 아직 말하는 중(이번 발화가 아직 안 끝남) */
  onHeard: (h: Heard, live: boolean) => void;
}

export class ListeningMind {
  /** 이번 발화에 대한 가장 최근 이해 */
  latest: Heard | null = null;
  private inflight: { text: string; ac: AbortController } | null = null;
  private queued: { text: string; final: boolean; voice: string } | null = null;
  private epoch = 0;
  /** 이번 발화가 이미 대답으로 넘어갔는지 (늦게 온 이해는 '듣는 중' 반응으로 쓰지 않음) */
  private committed = false;

  constructor(private deps: ListeningDeps) {}

  /** 새 발화 시작 (이전 발화의 이해는 버림) */
  reset() {
    this.epoch++;
    this.inflight?.ac.abort();
    this.inflight = null;
    this.queued = null;
    this.latest = null;
    this.committed = false;
  }

  /** 지금까지 들은 말 */
  hear(text: string, final: boolean, voice = '') {
    const t = text.trim();
    if (!t || t === this.latest?.text || t === this.inflight?.text) return;
    if (this.inflight) { this.queued = { text: t, final, voice }; return; }
    this.run(t, final, voice);
  }

  /** 말이 끝나 대답으로 넘어감 — 그 말을 충분히 덮는 이해가 있으면 돌려줌 */
  commit(text: string): Heard | null {
    this.committed = true;
    return this.covering(text);
  }

  /** 이 말을 (거의) 다 들은 뒤의 이해인가 */
  covering(text: string): Heard | null {
    const h = this.latest;
    if (!h) return null;
    const t = text.trim();
    if (h.text === t) return h;
    // 같은 발화의 앞부분까지만 이해한 경우: 남은 부분이 짧으면 인정 (마지막 몇 글자는 뜻을 바꾸지 않는 경우가 많음)
    if (t.startsWith(h.text) && t.length - h.text.length <= Math.max(6, t.length * 0.2)) return h;
    return null;
  }

  /** 지금 이 말에 대해 이해가 진행 중인가 (곧 나옴) */
  pending(text: string) {
    return !!this.inflight && text.trim().startsWith(this.inflight.text.slice(0, Math.max(1, this.inflight.text.length - 6)));
  }

  /** 뜻으로 본 말 끝 (말 끝 판정용) */
  semanticTurn(text: string): 'done' | 'continue' | null {
    const h = this.covering(text);
    if (!h) return null;
    return h.turn === 'continue' ? 'continue' : 'done';
  }

  private run(text: string, final: boolean, voice: string) {
    const epoch = this.epoch;
    const ac = new AbortController();
    this.inflight = { text, ac };
    listenTo({
      text, final, voice, messages: this.deps.history(), persona: this.deps.persona(),
      thought: this.deps.thought(), situation: this.deps.situation()?.slice(0, 300), perceived: this.deps.perceived?.()?.slice(0, 300),
    }, ac.signal).then((h) => {
      if (epoch !== this.epoch) return;
      this.latest = h;
      this.deps.onHeard(h, !this.committed);
    }).catch(() => { /* 못 들은 셈 치고 넘어감 (대답은 그대로 진행) */ }).finally(() => {
      if (epoch !== this.epoch) return;
      this.inflight = null;
      const q = this.queued;
      this.queued = null;
      if (q && q.text !== this.latest?.text) this.run(q.text, q.final, q.voice);
    });
  }
}
