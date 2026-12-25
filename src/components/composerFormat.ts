// 작성창 서식 입력: 목록(-, *, +), 번호(1. 1)), 체크(- [ ]), 인용(>), 코드 블록(```), JSON 들여쓰기,
// 굵게·기울임·코드·취소선 단축키, 선택한 글자에 주소를 붙이면 링크. 모두 순수 함수이고, 결과는
// "어느 구간을 무엇으로 바꾸고 커서를 어디에 둘지"(Edit)라서 화면은 그 구간만 바꿔 되돌리기(Ctrl+Z)를 지킨다.
//
// Enter 규칙 (데스크톱·모바일 같음):
// - 목록·인용 줄: 다음 항목을 잇는다 (번호는 +1, 뒤 번호도 밀어 준다). 빈 항목에서 Enter = 목록 끝 (표시만 지움).
// - 코드 블록 안: 줄바꿈 + 들여쓰기 유지. 여는 ``` 줄에서 Enter = 닫는 ``` 도 만들어 준다.
// - JSON(입력이 { 나 [ 로 시작하고 괄호가 덜 닫힘): 줄바꿈 + 들여쓰기.
// - 그 밖에는 null → 화면이 평소대로 전송한다. Ctrl/Cmd+Enter 는 언제나 전송, Shift+Enter 는 언제나 줄바꿈.

export interface Edit {
  /** Replace value[from, to) with `insert`, then put the caret at `caret` (absolute, in the new value). */
  from: number;
  to: number;
  insert: string;
  caret: number;
  /** Optional selection end after the edit (for wrapping a selection) */
  caretEnd?: number;
}

export type FormatMode = 'list' | 'quote' | 'code' | 'json' | null;

export function applyEdit(value: string, e: Edit): string {
  return value.slice(0, e.from) + e.insert + value.slice(e.to);
}

interface Line { start: number; end: number; text: string }
function lineAt(value: string, pos: number): Line {
  const start = value.lastIndexOf('\n', pos - 1) + 1;
  let end = value.indexOf('\n', pos);
  if (end < 0) end = value.length;
  return { start, end, text: value.slice(start, end) };
}

interface Marker {
  indent: string;
  kind: 'bullet' | 'ordered' | 'task' | 'quote';
  /** The marker text as typed, with its trailing space ("- ", "3. ", "- [x] ", "> ") */
  marker: string;
  bullet?: string;
  number?: number;
  delim?: string;
  content: string;
}
const TASK = /^(\s*)([-*+]) \[( |x|X)\] (.*)$/;
const BULLET = /^(\s*)([-*+]) (.*)$/;
// Up to three digits: "2026. 12. 20" is a date, not item 2026
const ORDERED = /^(\s*)(\d{1,3})([.)]) (.*)$/;
const QUOTE = /^(\s*)((?:> ?)+)(.*)$/;
export function parseMarker(line: string): Marker | null {
  let m = TASK.exec(line);
  if (m) return { indent: m[1], kind: 'task', marker: `${m[2]} [${m[3]}] `, bullet: m[2], content: m[4] };
  m = BULLET.exec(line);
  // "---" / "***" are rules, not bullets: a bullet needs its space right after the marker
  if (m) return { indent: m[1], kind: 'bullet', marker: `${m[2]} `, bullet: m[2], content: m[3] };
  m = ORDERED.exec(line);
  if (m) return { indent: m[1], kind: 'ordered', marker: `${m[2]}${m[3]} `, number: Number(m[2]), delim: m[3], content: m[4] };
  m = QUOTE.exec(line);
  if (m && m[2].includes('>')) {
    const q = m[2].replace(/ $/, '') + ' ';
    return { indent: m[1], kind: 'quote', marker: q, content: m[3] };
  }
  return null;
}
function nextMarker(mk: Marker): string {
  if (mk.kind === 'ordered') return `${(mk.number || 0) + 1}${mk.delim} `;
  if (mk.kind === 'task') return `${mk.bullet} [ ] `;
  return mk.marker;
}

/** True when the caret is inside an unclosed ``` fence (fences counted from the start of the text). */
export function insideFence(value: string, pos: number): boolean {
  const before = value.slice(0, pos);
  const fences = before.split('\n').filter((l) => /^\s*```/.test(l)).length;
  return fences % 2 === 1;
}

/** Bracket depth before `pos`, outside strings — for JSON typed straight into the box. */
function jsonDepth(value: string, pos: number): number {
  let depth = 0, inStr = false, esc = false;
  for (let i = 0; i < pos; i++) {
    const c = value[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth = Math.max(0, depth - 1);
  }
  return depth;
}
const looksJson = (value: string) => /^\s*[[{]/.test(value);

/** What the caret is in, for the hint under the box. */
export function formatMode(value: string, pos: number): FormatMode {
  if (insideFence(value, pos)) return 'code';
  const mk = parseMarker(lineAt(value, pos).text);
  if (mk) return mk.kind === 'quote' ? 'quote' : 'list';
  if (looksJson(value) && jsonDepth(value, pos) > 0) return 'json';
  return null;
}

/** Renumbers the ordered items that follow `afterPos` at the same indent, starting at `startNumber`. */
function renumberFollowing(value: string, afterPos: number, indent: string, startNumber: number): { to: number; text: string } | null {
  let pos = afterPos;
  let n = startNumber;
  const out: string[] = [];
  let changed = false;
  while (pos < value.length) {
    if (value[pos] !== '\n') break;
    const line = lineAt(value, pos + 1);
    const mk = parseMarker(line.text);
    if (!mk || mk.kind !== 'ordered' || mk.indent !== indent) {
      // deeper nested lines stay inside the block; anything else ends it
      if (mk && mk.indent.length > indent.length) { out.push('\n' + line.text); pos = line.end; continue; }
      if (!mk && line.text.startsWith(indent + ' ') && line.text.trim()) { out.push('\n' + line.text); pos = line.end; continue; }
      break;
    }
    const fixed = `${indent}${n}${mk.delim} ${mk.content}`;
    if (fixed !== line.text) changed = true;
    out.push('\n' + fixed);
    n++;
    pos = line.end;
  }
  return changed ? { to: pos, text: out.join('') } : null;
}

/** Enter (and Shift+Enter) in the box. Null = no formatting here: Enter sends, Shift+Enter is a plain newline. */
/**
 * Enter in the message box. Lists, numbers, tasks and quotes continue on Shift+Enter (on a phone, which has
 * no Shift and a send button, on Enter); there plain Enter sends. Code fences and open JSON take Enter and
 * Shift+Enter alike as an indented newline. null = no edit (Enter sends, Shift+Enter is a plain newline).
 */
export function onEnter(value: string, selStart: number, selEnd: number, opts: { shift?: boolean; mobile?: boolean } = {}): Edit | null {
  const line = lineAt(value, selStart);
  const atLineEnd = selEnd === line.end || value.slice(selEnd, line.end).trim() === '';

  // Code fence: an opening ``` line gets its closing fence; inside a fence Enter is a newline with indent
  const fenceOpen = /^\s*```[\w+-]*\s*$/.test(line.text) && !insideFence(value, line.start) && atLineEnd;
  if (fenceOpen) {
    const rest = value.slice(line.end);
    const closed = rest.split('\n').some((l, i) => i > 0 && /^\s*```\s*$/.test(l));
    const indent = /^\s*/.exec(line.text)![0];
    if (!closed) {
      const insert = '\n' + indent + '\n' + indent + '```';
      return { from: selStart, to: selEnd, insert, caret: selStart + 1 + indent.length };
    }
    return { from: selStart, to: selEnd, insert: '\n' + indent, caret: selStart + 1 + indent.length };
  }
  if (insideFence(value, selStart)) {
    const indent = /^\s*/.exec(line.text)![0];
    return { from: selStart, to: selEnd, insert: '\n' + indent, caret: selStart + 1 + indent.length };
  }

  const mk = parseMarker(line.text);
  if (mk) {
    // Desktop: plain Enter sends the message as it is
    if (!opts.shift && !opts.mobile) return null;
    const markerEnd = line.start + mk.indent.length + mk.marker.length;
    // Empty item: the list ends (the marker goes, the line stays)
    if (!mk.content.trim() && atLineEnd && selStart >= markerEnd) {
      return { from: line.start, to: line.end, insert: '', caret: line.start };
    }
    // Caret before or inside the marker: a plain new line (an empty line above the item)
    if (selStart < markerEnd) return { from: selStart, to: selEnd, insert: '\n', caret: selStart + 1 };
    const next = nextMarker(mk);
    let insert = '\n' + mk.indent + next;
    const caret = selStart + insert.length;
    // The text after the caret moves into the new item; following numbers shift by one
    if (mk.kind === 'ordered') {
      const tail = value.slice(selEnd, line.end);
      const re = renumberFollowing(value, line.end, mk.indent, (mk.number || 0) + 2);
      if (re) return { from: selStart, to: re.to, insert: insert + tail + re.text, caret };
    }
    return { from: selStart, to: selEnd, insert, caret };
  }

  if (looksJson(value) && jsonDepth(value, selStart) > 0) {
    const prevIndent = /^\s*/.exec(line.text)![0];
    const before = value.slice(line.start, selStart).trimEnd();
    const opens = /[[{]$/.test(before);
    const indent = prevIndent + (opens ? '  ' : '');
    const after = value.slice(selEnd);
    const closesNext = /^\s*[\]}]/.test(after) && opens;
    if (closesNext) {
      const insert = '\n' + indent + '\n' + prevIndent;
      return { from: selStart, to: selEnd + (/^\s*/.exec(after)![0].length), insert, caret: selStart + 1 + indent.length };
    }
    return { from: selStart, to: selEnd, insert: '\n' + indent, caret: selStart + 1 + indent.length };
  }

  if (opts.shift) {
    // A plain newline keeps an indented line's indent (code pasted without a fence)
    const indent = /^[ \t]*/.exec(line.text)![0];
    if (indent && line.text.trim()) return { from: selStart, to: selEnd, insert: '\n' + indent, caret: selStart + 1 + indent.length };
  }
  return null;
}

/** Tab / Shift+Tab: indent or outdent list lines (all selected lines), or two spaces inside code / JSON. */
export function onTab(value: string, selStart: number, selEnd: number, opts: { shift?: boolean } = {}): Edit | null {
  const first = lineAt(value, selStart);
  const last = lineAt(value, Math.max(selStart, selEnd - (selEnd > selStart && value[selEnd - 1] === '\n' ? 1 : 0)));
  const inCode = insideFence(value, selStart) || (looksJson(value) && jsonDepth(value, selStart) > 0);
  const lines = value.slice(first.start, last.end).split('\n');
  const anyList = lines.some((l) => parseMarker(l));
  if (!anyList && !inCode) return null;
  if (!anyList && inCode && selStart === selEnd && !opts.shift) {
    return { from: selStart, to: selEnd, insert: '  ', caret: selStart + 2 };
  }
  let delta0 = 0;
  const changed = lines.map((l, i) => {
    if (!opts.shift) {
      if (i === 0) delta0 = 2;
      return '  ' + l;
    }
    const cut = l.startsWith('  ') ? 2 : l.startsWith(' ') || l.startsWith('\t') ? 1 : 0;
    if (i === 0) delta0 = -cut;
    return l.slice(cut);
  });
  const insert = changed.join('\n');
  const total = insert.length - (last.end - first.start);
  const caret = Math.max(first.start, selStart + delta0);
  return { from: first.start, to: last.end, insert, caret, caretEnd: selEnd === selStart ? undefined : selEnd + total };
}

/** Typing "}" or "]" on a whitespace-only line in JSON or code pulls the line back one level. */
export function onCloser(value: string, selStart: number, selEnd: number, ch: string): Edit | null {
  if (ch !== '}' && ch !== ']') return null;
  if (!(looksJson(value) || insideFence(value, selStart))) return null;
  const line = lineAt(value, selStart);
  const before = value.slice(line.start, selStart);
  if (selStart !== selEnd || !/^ {2,}$/.test(before)) return null;
  const indent = before.slice(2);
  return { from: line.start, to: selStart, insert: indent + ch, caret: line.start + indent.length + 1 };
}

/** Ctrl/Cmd+B, I, E, Shift+X: wrap the selection (or toggle the same wrap off). */
export function wrapSelection(value: string, selStart: number, selEnd: number, mark: '**' | '*' | '`' | '~~'): Edit {
  const sel = value.slice(selStart, selEnd);
  const outer = value.slice(selStart - mark.length, selStart) === mark && value.slice(selEnd, selEnd + mark.length) === mark;
  if (outer && sel) {
    return { from: selStart - mark.length, to: selEnd + mark.length, insert: sel, caret: selStart - mark.length, caretEnd: selEnd - mark.length };
  }
  if (sel.startsWith(mark) && sel.endsWith(mark) && sel.length >= mark.length * 2) {
    const inner = sel.slice(mark.length, sel.length - mark.length);
    return { from: selStart, to: selEnd, insert: inner, caret: selStart, caretEnd: selStart + inner.length };
  }
  return { from: selStart, to: selEnd, insert: mark + sel + mark, caret: selStart + mark.length, caretEnd: selStart + mark.length + sel.length };
}

/** Pasting a single URL over selected text makes a markdown link. */
export function pasteLink(value: string, selStart: number, selEnd: number, pasted: string): Edit | null {
  const url = pasted.trim();
  if (selStart === selEnd || !/^https?:\/\/\S+$/i.test(url)) return null;
  const label = value.slice(selStart, selEnd);
  if (/\n/.test(label) || /^https?:\/\//i.test(label)) return null;
  const insert = `[${label}](${url})`;
  return { from: selStart, to: selEnd, insert, caret: selStart + insert.length };
}

/**
 * How a sent message is drawn: a message that is only JSON becomes a JSON code block (pretty-printed),
 * everything else is markdown as typed. The text sent to the model is never changed.
 */
export function displayMarkdown(text: string): string {
  const t = String(text || '');
  const trimmed = t.trim();
  if (/^[[{]/.test(trimmed) && /[\]}]$/.test(trimmed)) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') return '```json\n' + JSON.stringify(parsed, null, 2) + '\n```';
    } catch { /* not JSON: shown as typed */ }
  }
  return t;
}

export const FORMAT_HINT: Record<Exclude<FormatMode, null>, string> = {
  list: '목록 · Shift+Enter 다음 항목 (폰은 Enter) · 빈 항목에서 한 번 더 누르면 끝 · Tab 들여쓰기 · Enter 전송',
  quote: '인용 · Shift+Enter 다음 줄 (폰은 Enter) · 빈 줄에서 한 번 더 누르면 끝 · Enter 전송',
  code: '코드 블록 · Enter 줄바꿈 · ``` 로 닫기 · Ctrl+Enter 전송',
  json: 'JSON · Enter 줄바꿈과 들여쓰기 · 괄호를 모두 닫으면 Enter로 전송 · Ctrl+Enter 전송',
};
