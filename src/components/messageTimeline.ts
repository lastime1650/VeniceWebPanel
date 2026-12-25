// 에이전트 응답을 일어난 순서대로 보여 주기 위한 기록(message.parts)과 그 해석.
// 한 턴의 추론·도구 호출·응답이 각각 한 덩어리로 모이면, 긴 대화에서 응답을 한참 올려야
// 그 응답을 만든 추론·도구를 볼 수 있다. parts는 스트림 사건이 온 순서를 그대로 남긴다:
// text / reasoning 은 message.content / message.reasoning 의 [from, to) 구간, tools 는 message.tools 의 id 목록,
// inputs 는 실행 중에 전달된 메시지(message.directives: 추가 지시·다른 세션의 보고)의 id 목록.
// 서버 미러(server/runtime.js, applyTurnEvent)도 같은 규칙으로 만든다.
import type { ChatMessage, MessagePart, ToolEventItem } from '../types';

/** Extends the last part when it is the same kind and continues it, else starts a new one. Mutates `parts`. */
export function pushRangePart(parts: MessagePart[], type: 'text' | 'reasoning', from: number, to: number): void {
  if (!(to > from)) return;
  const last = parts[parts.length - 1];
  if (last && last.type === type && last.to === from) {
    last.to = to;
    return;
  }
  parts.push({ type, from, to });
}

/** Adds a tool call; consecutive calls share one group. Mutates `parts`. */
export function pushToolPart(parts: MessagePart[], id: string): void {
  if (!id) return;
  for (const p of parts) if (p.type === 'tools' && p.ids.includes(id)) return;
  const last = parts[parts.length - 1];
  if (last && last.type === 'tools') last.ids.push(id);
  else parts.push({ type: 'tools', ids: [id] });
}

/** Records messages delivered into the turn at this point; consecutive ones share one part. Mutates `parts`. */
export function pushInputPart(parts: MessagePart[], id: string): void {
  if (!id) return;
  for (const p of parts) if (p.type === 'inputs' && p.ids.includes(id)) return;
  const last = parts[parts.length - 1];
  if (last && last.type === 'inputs') last.ids.push(id);
  else parts.push({ type: 'inputs', ids: [id] });
}

type Anchor = { kind: 'start' } | { kind: 'range'; type: 'text' | 'reasoning'; from: number; to: number } | { kind: 'tools'; id: string };
const anchorOf = (p: MessagePart | undefined): Anchor =>
  !p ? { kind: 'start' }
    : p.type === 'tools' ? { kind: 'tools', id: p.ids[p.ids.length - 1] }
    : p.type === 'inputs' ? { kind: 'start' }
    : { kind: 'range', type: p.type, from: p.from, to: p.to };

/**
 * Keeps delivered messages where they arrived when a newer copy of the turn does not record their place
 * (a snapshot from a server that does not write inputs parts, a stored copy): each stays right after the
 * part it followed in `prev` — splitting a text range or tool group that kept growing past that point —
 * and a message seen for the first time stays after the last part of `next`, the moment it was seen.
 */
export function keepInputPlaces(prev: MessagePart[] | undefined, next: MessagePart[] | undefined, directives: ChatMessage['directives']): MessagePart[] | undefined {
  const ids = (directives || []).map((d) => d?.id).filter(Boolean) as string[];
  if (!ids.length || !Array.isArray(next)) return next;
  const placed = new Set(next.flatMap((p) => (p.type === 'inputs' ? p.ids : [])));
  const missing = ids.filter((id) => !placed.has(id));
  if (!missing.length) return next;
  // Where each missing message sat in the previous copy: after which part
  const anchors = new Map<string, Anchor>();
  if (Array.isArray(prev)) {
    let before: MessagePart | undefined;
    for (const p of prev) {
      if (p.type === 'inputs') { for (const id of p.ids) anchors.set(id, anchorOf(before)); }
      else before = p;
    }
  }
  const lastReal = [...next].reverse().find((p) => p.type !== 'inputs');
  const groups: Array<{ anchor: Anchor; ids: string[] }> = [];
  for (const id of missing) {
    const anchor = anchors.get(id) || anchorOf(lastReal);
    const g = groups.find((x) => JSON.stringify(x.anchor) === JSON.stringify(anchor));
    if (g) g.ids.push(id);
    else groups.push({ anchor, ids: [id] });
  }
  const out: MessagePart[] = [];
  const take = (pred: (a: Anchor) => boolean) => {
    for (let i = groups.length - 1; i >= 0; i--) {
      if (pred(groups[i].anchor)) {
        out.push({ type: 'inputs', ids: [...groups[i].ids] });
        groups.splice(i, 1);
      }
    }
  };
  take((a) => a.kind === 'start');
  for (const p of next) {
    if (p.type === 'tools') {
      // Split a tool group that grew past the anchored call
      let start = 0;
      p.ids.forEach((id, i) => {
        const g = groups.find((x) => x.anchor.kind === 'tools' && x.anchor.id === id);
        if (g && i < p.ids.length - 1) {
          out.push({ type: 'tools', ids: p.ids.slice(start, i + 1) });
          start = i + 1;
          take((a) => a.kind === 'tools' && a.id === id);
        }
      });
      out.push({ type: 'tools', ids: p.ids.slice(start) });
      take((a) => a.kind === 'tools' && p.ids.includes(a.id));
    } else if (p.type === 'text' || p.type === 'reasoning') {
      // A range that kept growing past anchored ends (a server merging text across deliveries) is split at each
      const inside = (a: Anchor, at: number) => a.kind === 'range' && a.type === p.type && a.from >= p.from && a.to === at;
      const cuts = [...new Set(groups.map((x) => x.anchor)
        .filter((a): a is Extract<Anchor, { kind: 'range' }> => a.kind === 'range' && a.type === p.type && a.from >= p.from && a.to > p.from && a.to < p.to)
        .map((a) => a.to))].sort((x, y) => x - y);
      let from = p.from;
      for (const at of cuts) {
        out.push({ type: p.type, from, to: at });
        take((a) => inside(a, at));
        from = at;
      }
      out.push({ type: p.type, from, to: p.to });
      take((a) => inside(a, p.to));
    } else {
      out.push({ type: 'inputs', ids: [...p.ids] });
    }
  }
  // Anchors that no longer exist (text replaced): at the end, where they were seen last
  for (const g of groups) out.push({ type: 'inputs', ids: [...g.ids] });
  return out;
}

/** keepInputPlaces for every message of a newer session copy, against the copy on screen. */
export function keepSessionInputPlaces<T extends { messages?: ChatMessage[] }>(next: T, prev: T | undefined): T {
  if (!prev?.messages?.length || !next?.messages?.length) return next;
  const old = new Map(prev.messages.map((m) => [m.id, m]));
  let changed = false;
  const messages = next.messages.map((m) => {
    if (m.role !== 'assistant' || !m.directives?.length) return m;
    const parts = keepInputPlaces(old.get(m.id)?.parts, m.parts, m.directives);
    if (parts === m.parts) return m;
    changed = true;
    return { ...m, parts };
  });
  return changed ? { ...next, messages } : next;
}

/** An immutable copy for React state (the stream keeps mutating its own array). */
export function copyParts(parts: MessagePart[]): MessagePart[] {
  return parts.map((p) => (p.type === 'tools' || p.type === 'inputs' ? { type: p.type, ids: [...p.ids] } as MessagePart : { ...p }));
}

export type Directive = NonNullable<ChatMessage['directives']>[number];
export type TimelineBlock =
  | { kind: 'text'; key: string; text: string }
  | { kind: 'reasoning'; key: string; text: string }
  | { kind: 'tools'; key: string; tools: ToolEventItem[] }
  | { kind: 'inputs'; key: string; inputs: Directive[] };

/**
 * The turn's blocks in the order they happened, or null when the message has no usable order record
 * (older messages, or a record that no longer matches the text): those keep the old layout.
 * Every character of content and reasoning and every tool appears exactly once; anything the record
 * does not cover (text the server appended later, tools without a start event) comes at the end.
 */
export function buildTimeline(msg: Pick<ChatMessage, 'parts' | 'content' | 'reasoning' | 'tools' | 'directives'>): TimelineBlock[] | null {
  const parts = msg.parts;
  if (!Array.isArray(parts) || parts.length === 0) return null;
  const content = msg.content || '';
  const reasoning = msg.reasoning || '';
  const tools = Array.isArray(msg.tools) ? msg.tools : [];
  const byId = new Map(tools.map((t) => [t.id, t]));
  const used = new Set<string>();
  const directives = Array.isArray(msg.directives) ? msg.directives : [];
  const inputById = new Map(directives.map((d) => [d.id, d]));
  const usedInputs = new Set<string>();
  let textEnd = 0;
  let reasonEnd = 0;
  const blocks: TimelineBlock[] = [];
  const push = (b: TimelineBlock) => {
    const last = blocks[blocks.length - 1];
    if (last && last.kind === b.kind) {
      if (last.kind === 'tools' && b.kind === 'tools') last.tools.push(...b.tools);
      else if (last.kind === 'inputs' && b.kind === 'inputs') last.inputs.push(...b.inputs);
      else if ((last.kind === 'text' || last.kind === 'reasoning') && (b.kind === 'text' || b.kind === 'reasoning')) last.text += b.text;
      return;
    }
    blocks.push(b);
  };
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i] as MessagePart | undefined;
    if (!p || typeof p !== 'object') return null;
    if (p.type === 'text' || p.type === 'reasoning') {
      const source = p.type === 'text' ? content : reasoning;
      const end = p.type === 'text' ? textEnd : reasonEnd;
      if (!Number.isInteger(p.from) || !Number.isInteger(p.to) || p.from < end || p.to < p.from || p.to > source.length) return null;
      // A gap before `from` (text written without its own event) stays with this block
      const text = source.slice(end, p.to);
      if (p.type === 'text') textEnd = p.to;
      else reasonEnd = p.to;
      if (text.trim()) push({ kind: p.type, key: `${p.type}-${i}`, text });
    } else if (p.type === 'tools' && Array.isArray(p.ids)) {
      const list: ToolEventItem[] = [];
      for (const id of p.ids) {
        const t = byId.get(id);
        if (t && !used.has(t.id)) {
          used.add(t.id);
          list.push(t);
        }
      }
      if (list.length) push({ kind: 'tools', key: `tools-${i}`, tools: list });
    } else if (p.type === 'inputs' && Array.isArray(p.ids)) {
      const list: Directive[] = [];
      for (const id of p.ids) {
        const d = inputById.get(id);
        if (d && !usedInputs.has(d.id)) {
          usedInputs.add(d.id);
          list.push(d);
        }
      }
      if (list.length) push({ kind: 'inputs', key: `inputs-${i}`, inputs: list });
    } else {
      return null;
    }
  }
  const reasonTail = reasoning.slice(reasonEnd);
  if (reasonTail.trim()) push({ kind: 'reasoning', key: 'reasoning-tail', text: reasonTail });
  const textTail = content.slice(textEnd);
  if (textTail.trim()) push({ kind: 'text', key: 'text-tail', text: textTail });
  // Tools with no start event in the record (e.g. receipts restored after a restart): their place is
  // unknown, so they go just before the final answer, which stays last
  const unplaced = tools.filter((t) => !used.has(t.id));
  if (unplaced.length) {
    const last = blocks[blocks.length - 1];
    if (last && last.kind === 'text') {
      const before = blocks[blocks.length - 2];
      if (before && before.kind === 'tools') before.tools.push(...unplaced);
      else blocks.splice(blocks.length - 1, 0, { kind: 'tools', key: 'tools-tail', tools: unplaced });
    } else {
      push({ kind: 'tools', key: 'tools-tail', tools: unplaced });
    }
  }
  // Delivered messages without a place in the record (turns recorded before inputs were tracked):
  // they arrived during the turn, so they go before the final answer that followed them
  const lostInputs = directives.filter((d) => d && !usedInputs.has(d.id));
  if (lostInputs.length) {
    const last = blocks[blocks.length - 1];
    if (last && last.kind === 'text') blocks.splice(blocks.length - 1, 0, { kind: 'inputs', key: 'inputs-tail', inputs: lostInputs });
    else push({ kind: 'inputs', key: 'inputs-tail', inputs: lostInputs });
  }
  return blocks;
}

/** One-line summary of a finished tool group: "읽기 ×3 · 파일 쓰기" (labels by tool name). */
export function toolGroupSummary(tools: ToolEventItem[], label: (name: string) => string, max = 3): string {
  const counts = new Map<string, number>();
  for (const t of tools) counts.set(t.name, (counts.get(t.name) || 0) + 1);
  const names = [...counts.entries()].map(([name, n]) => (n > 1 ? `${label(name)} ×${n}` : label(name)));
  return names.length > max ? `${names.slice(0, max).join(' · ')} 외 ${names.length - max}종` : names.join(' · ');
}
