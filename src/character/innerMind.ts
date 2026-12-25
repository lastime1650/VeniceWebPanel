// 속마음 — 캐릭터가 대답만 하는 게 아니라 스스로 생각하고 있게 한다.
//  · 캐릭터가 말을 마칠 때마다 (저가 LLM 1회) "지금 속으로 드는 생각 / 기분 / 다음에 하고 싶은 것 / 이어서 꺼낼 말"을 미리 정해 둔다
//  · 사용자가 조용해지면 연출가가 이 '다음 말'을 LLM 대기 없이 바로 꺼낸다 (TTS만 기다림)
//  · 생각은 다음 대답의 시스템 프롬프트에도 들어가 태도가 이어진다
import type { ChatMsg } from './conversation';
import type { Emotion } from './behavior';

export type Want = 'continue' | 'share' | 'ask' | 'new_topic' | 'wait';
export interface Thought { thought: string; mood: string; emotion: Emotion; want: Want; line: string; ms: number; at: number; version: number }

export class InnerMind {
  current: Thought | null = null;
  onThought?: (t: Thought) => void;
  private ac: AbortController | null = null;
  private version = 0;

  /** 대화가 바뀌었으면 호출 (이전 생각의 '다음 말'은 무효) */
  invalidate() {
    this.version++;
    this.ac?.abort();
    this.ac = null;
    if (this.current) this.current = { ...this.current, line: '' };
  }

  /** 지금 대화를 보고 새로 생각한다 */
  async refresh(history: ChatMsg[], persona: string, model?: string, situation?: string, perceived?: string) {
    this.invalidate();
    const v = this.version;
    const ac = new AbortController();
    this.ac = ac;
    try {
      const r = await fetch('/api/rt/think', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history.slice(-14).map(({ role, content }) => ({ role, content })), persona, model, situation, perceived }),
        signal: ac.signal,
      });
      if (!r.ok || v !== this.version) return;
      const d = await r.json();
      if (v !== this.version) return;
      this.current = { ...d, at: performance.now(), version: v };
      this.onThought?.(this.current!);
    } catch {
      // 생각이 실패해도 대화는 지시문 방식으로 계속된다
    } finally {
      if (this.ac === ac) this.ac = null;
    }
  }

  /** 지금 생각이 최신 대화를 보고 한 것인지 */
  isFresh() {
    return !!this.current && this.current.version === this.version;
  }

  /** 지금 바로 꺼낼 수 있는 다음 말 (대화가 그 뒤로 바뀌지 않았을 때만) */
  readyLine(): string | null {
    const c = this.current;
    if (!c || c.version !== this.version || !c.line || c.want === 'wait') return null;
    return c.line;
  }

  /** 다음 말을 썼으면 비움 */
  consume() {
    if (this.current) this.current = { ...this.current, line: '' };
  }
}
