// 승인 카드 미리보기: 승인하면 무엇이 실행되는지 도구별로 전부 보여 준다.
// - 삭제: 경로 목록·항목 수·크기 / 업로드: 보낼 사이트와 파일 / 데스크톱: 좌표·키·입력할 글자
// - browser_eval 의 코드, run_powershell·bg_start 의 명령 전체, memory_save·skill_save 의 내용, MCP 서버 이름과 인수
// - 서버가 승인 요청에 덧붙인 미리보기 필드(delete_file 의 paths·entries·bytes, browser_upload 의 files·destination)
// 390 px 화면에서도 줄바꿈되고, 긴 내용은 칸 안에서 스크롤되며, 길게 눌러 선택하거나 복사 버튼으로 복사할 수 있다.
// "자세히"를 펼치면 서버가 보낸 인수 전체가 JSON 으로 나온다(알 수 없는 도구는 처음부터 JSON).
import React, { useMemo, useState } from 'react';
import { ChevronDown, Copy } from 'lucide-react';
import type { ToolEventItem } from '../types';
import { useContextMenu } from './ContextMenu';

type Tone = 'danger' | 'warn' | 'info';

interface Field {
  label: string;
  value: string;
  mono?: boolean;
  strong?: boolean;
}
interface Block {
  label: string;
  text: string;
  code?: boolean;
}
interface ListBlock {
  label: string;
  items: string[];
  /** Real total when the server sent only the first items */
  total?: number;
}
interface Preview {
  headline: string;
  tone: Tone;
  fields: Field[];
  blocks: Block[];
  lists: ListBlock[];
  notes: string[];
}

/** Tools the server asks approval for in at least one permission mode (server/agent.js toolNeedsApproval). */
const GATED = new Set([
  'run_tests', 'delete_file', 'apply_edits', 'init_agents_md', 'skill_save', 'memory_save', 'memory_delete',
  'tool_register', 'tool_disable', 'tool_rollback', 'tool_delete',
  'run_powershell', 'bg_start', 'desktop_open_app', 'desktop_click', 'desktop_drag', 'desktop_type', 'desktop_hotkey',
  'mobile_tap', 'mobile_swipe', 'mobile_type', 'mobile_key', 'mobile_open_app', 'mobile_steps', 'mobile_shell',
  'mobile_files', 'mobile_download', 'mobile_upload', 'mobile_clipboard', 'mobile_notifications', 'mobile_info',
  'desktop_scroll', 'desktop_focus_window', 'browser_upload', 'write_file', 'edit_file', 'browser_eval', 'desktop_clipboard_write',
]);

export function isGatedTool(name: string, args?: Record<string, any>): boolean {
  if (GATED.has(name) || name.startsWith('mcp__')) return true;
  return name === 'browser_downloads' && args?.action === 'copy_to_workspace';
}

const RAW_LIMIT = 200_000;

function text(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v, null, 2) ?? String(v);
  } catch {
    return String(v);
  }
}
function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
function list(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : text(x)));
  return typeof v === 'string' && v ? [v] : [];
}
function yes(v: unknown) {
  return v === true || v === 'true';
}
function sizeText(bytes: number) {
  if (bytes < 1024) return `${bytes.toLocaleString()} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let n = bytes / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n >= 100 ? 0 : 1)} ${units[i]} (${bytes.toLocaleString()} B)`;
}
function point(x: unknown, y: unknown) {
  return `(${num(x) ?? '?'}, ${num(y) ?? '?'})`;
}
function monitor(v: unknown) {
  const n = num(v);
  // monitor_index is 0-based on the server
  return n == null || n === 0 ? '0번 (주 모니터)' : `${n}번 (${n + 1}번째 모니터)`;
}
function chars(s: string) {
  return `${s.length.toLocaleString()}자`;
}
const BUTTON: Record<string, string> = { left: '왼쪽', right: '오른쪽', middle: '가운데' };

/** Per-tool reading of the arguments: what approving will do. */
export function buildApprovalPreview(name: string, a: Record<string, any>): Preview {
  const p: Preview = { headline: '', tone: 'warn', fields: [], blocks: [], lists: [], notes: [] };
  const field = (label: string, value: unknown, opts: Partial<Field> = {}) => {
    const s = typeof value === 'string' ? value : value == null ? '' : text(value);
    if (s !== '') p.fields.push({ label, value: s, ...opts });
  };
  const block = (label: string, value: unknown, code = true) => {
    const s = text(value);
    if (s !== '') p.blocks.push({ label, text: s, code });
  };

  if (name.startsWith('mcp__')) {
    const [, server = '', ...rest] = name.split('__');
    const tool = rest.join('__');
    p.headline = `MCP 도구 실행 · ${server || '?'} / ${tool || '?'}`;
    field('MCP 서버', server, { mono: true, strong: true });
    field('도구', tool, { mono: true });
    p.blocks.push({ label: '전달할 인수', text: text(a) || '{}', code: true });
    p.notes.push('외부 MCP 서버가 이 인수로 동작합니다. 서버가 하는 일은 그 서버의 설정에 따릅니다.');
    return p;
  }

  switch (name) {
    case 'delete_file': {
      const entries = num(a.entries);
      const bytes = num(a.bytes);
      const paths = list(a.paths);
      p.tone = 'danger';
      p.headline = entries != null ? `${entries.toLocaleString()}개 항목 삭제${bytes != null ? ` · ${sizeText(bytes).split(' (')[0]}` : ''}` : '파일 또는 폴더 삭제';
      field('삭제 경로', a.path, { mono: true, strong: true });
      if (a.workspace) field('작업 폴더', a.workspace, { mono: true });
      if (entries != null) field('삭제될 항목', `${entries.toLocaleString()}개`, { strong: true });
      if (bytes != null) field('크기', sizeText(bytes));
      if (paths.length) p.lists.push({ label: '삭제될 항목', items: paths, total: entries ?? paths.length });
      if (entries == null) p.notes.push('서버가 삭제 범위를 보내지 않았어요. 폴더라면 안의 모든 항목이 함께 삭제됩니다.');
      p.notes.push('체크포인트로 되돌릴 수 있지만, 추적하지 않는 파일은 복원되지 않을 수 있어요.');
      return p;
    }
    case 'browser_upload': {
      const files = list(a.files);
      p.tone = 'danger';
      p.headline = `파일 ${files.length}개를 ${a.destination ? String(a.destination) : '현재 열린 브라우저 페이지'}에 업로드`;
      field('보낼 곳', a.destination || '현재 열린 브라우저 탭 (서버가 주소를 보내지 않음)', { mono: Boolean(a.destination), strong: true });
      if (a.ref != null) field('대상 요소', `ref ${a.ref}`, { mono: true });
      if (a.selector) field('CSS 선택자', a.selector, { mono: true });
      if (files.length) p.lists.push({ label: '올릴 파일', items: files });
      p.notes.push('파일 내용이 위 사이트로 전송됩니다.');
      return p;
    }
    case 'browser_downloads': {
      p.tone = 'warn';
      p.headline = '다운로드한 파일을 작업 폴더로 복사';
      field('파일', a.filename || '가장 최근에 받은 파일', { mono: Boolean(a.filename), strong: true });
      field('저장 위치', a.target_path || a.filename || '원래 파일 이름 그대로', { mono: Boolean(a.target_path || a.filename) });
      return p;
    }
    case 'browser_eval': {
      p.tone = 'danger';
      p.headline = '현재 브라우저 탭에서 JavaScript 실행';
      if (a.url || a.destination) field('실행할 페이지', a.url || a.destination, { mono: true });
      block('실행할 코드', a.script ?? a.expression);
      p.notes.push('페이지의 쿠키·로그인 정보에 접근할 수 있는 코드입니다. 내용을 끝까지 확인하세요.');
      return p;
    }
    case 'mobile_tap': {
      const how = yes(a.long_press) ? '길게 누르기' : yes(a.double_tap) ? '두 번 누르기' : '누르기';
      const at = a.find ? `"${text(a.find)}"` : a.element != null ? `${text(a.element)}번 요소` : `좌표 ${point(a.x, a.y)}`;
      p.headline = `폰에서 ${a.what ? `"${text(a.what)}"` : at} ${how}`;
      field('대상', a.what, { strong: true });
      field('위치', at, { mono: true });
      p.notes.push('연결된 폰의 화면을 실제로 누릅니다.');
      return p;
    }
    case 'mobile_swipe': {
      const way = ({ up: '위쪽', down: '아래쪽', left: '왼쪽', right: '오른쪽' } as Record<string, string>)[text(a.direction)];
      p.headline = way ? `폰 화면을 ${way} 내용으로 넘기기` : `폰 화면 ${point(a.x, a.y)} → ${point(a.to_x, a.to_y)} 밀기`;
      return p;
    }
    case 'mobile_type': {
      const t = text(a.text);
      p.headline = `폰에 ${chars(t)} 입력${yes(a.press_enter) ? ' 후 Enter' : ''}`;
      if (yes(a.clear)) field('기존 글', '지우고 새로 입력', { strong: true });
      p.blocks.push({ label: '입력할 텍스트', text: t, code: false });
      return p;
    }
    case 'mobile_steps': {
      const steps = Array.isArray(a.steps) ? (a.steps as Record<string, unknown>[]) : [];
      const word: Record<string, string> = { open: '열기', tap: '누르기', type: '입력', key: '키', swipe: '넘기기', wait: '기다리기' };
      p.headline = `폰에서 ${steps.length}단계 이어서 실행`;
      p.blocks.push({ label: '순서', code: false, text: steps.map((s, i) => `${i + 1}. ${word[text(s.do)] || text(s.do)}: ${[s.app, s.url, s.find, s.key, s.direction, s.text, s.x != null ? point(s.x, s.y) : null].filter((v) => v != null && v !== '').map(text).join(' · ')}${yes(s.press_enter) ? ' (입력 뒤 Enter)' : ''}`).join('\n') });
      return p;
    }
    case 'mobile_shell': {
      p.headline = '폰에서 명령 실행';
      p.blocks.push({ label: '명령', text: text(a.command), code: true });
      field('폴더', a.cwd, { mono: true });
      return p;
    }
    case 'mobile_files': {
      p.headline = `폰의 파일 ${({ mkdir: '폴더 만들기', move: '옮기기', delete: '지우기' } as Record<string, string>)[text(a.action)] || text(a.action)}: ${text(a.path)}`;
      field('옮길 곳', a.to, { mono: true });
      if (yes(a.recursive)) p.notes.push('폴더 안의 파일까지 모두 지웁니다. 되돌릴 수 없습니다.');
      return p;
    }
    case 'mobile_download': {
      p.headline = `폰에서 가져오기: ${text(a.path)}`;
      field('저장할 곳', a.save_as || '작업 폴더의 downloads', { mono: true });
      return p;
    }
    case 'mobile_upload': {
      p.headline = `폰으로 보내기: ${text(a.file)}`;
      field('폰의 위치', a.path || 'Download', { mono: true });
      if (yes(a.overwrite)) p.notes.push('같은 이름의 파일이 있으면 덮어씁니다.');
      return p;
    }
    case 'mobile_clipboard': {
      p.headline = '폰의 클립보드에 넣기';
      p.blocks.push({ label: '넣을 글', text: text(a.text), code: false });
      return p;
    }
    case 'mobile_notifications': {
      p.headline = `폰 알림 ${text(a.n)}번 ${({ open: '열기', reply: '답장 보내기', press: '버튼 누르기', dismiss: '지우기' } as Record<string, string>)[text(a.action)] || text(a.action)}`;
      if (a.text) p.blocks.push({ label: '보낼 답장', text: text(a.text), code: false });
      field('버튼', a.button);
      return p;
    }
    case 'mobile_info': {
      p.headline = '폰에서 소리 내기';
      return p;
    }
    case 'mobile_key': {
      p.headline = `폰의 ${text(a.key)} 키 누르기`;
      return p;
    }
    case 'mobile_open_app': {
      p.headline = `폰에서 열기: ${text(a.app || a.url)}`;
      return p;
    }
    case 'desktop_click': {
      const how = `${BUTTON[String(a.button || 'left')] || String(a.button)} ${yes(a.double_click) ? '더블클릭' : '클릭'}`;
      p.headline = `화면 좌표 ${point(a.x, a.y)} ${how}`;
      field('좌표 (x, y)', point(a.x, a.y), { mono: true, strong: true });
      field('동작', how);
      field('모니터', monitor(a.monitor_index));
      p.notes.push('실제 마우스가 움직이고 클릭합니다.');
      return p;
    }
    case 'desktop_drag': {
      p.headline = `${point(a.start_x, a.start_y)} → ${point(a.end_x, a.end_y)} 드래그`;
      field('시작 좌표', point(a.start_x, a.start_y), { mono: true, strong: true });
      field('끝 좌표', point(a.end_x, a.end_y), { mono: true, strong: true });
      field('모니터', monitor(a.monitor_index));
      p.notes.push('실제 마우스 버튼을 누른 채 움직입니다.');
      return p;
    }
    case 'desktop_scroll': {
      const dy = num(a.delta_y) ?? -360;
      p.headline = `마우스 휠 ${dy >= 0 ? '위로' : '아래로'} ${Math.abs(dy)}`;
      field('위치', a.x != null || a.y != null ? point(a.x, a.y) : '현재 커서 위치', { mono: a.x != null || a.y != null });
      field('휠 양', `${dy} (${dy >= 0 ? '위로' : '아래로'})`, { mono: true, strong: true });
      field('모니터', monitor(a.monitor_index));
      return p;
    }
    case 'desktop_type': {
      const t = text(a.text);
      p.headline = `포커스된 앱에 ${chars(t)} 입력${yes(a.press_enter) ? ' 후 Enter' : ''}`;
      field('Enter 누름', yes(a.press_enter) ? '예 (입력 뒤 Enter)' : '아니오', { strong: yes(a.press_enter) });
      p.blocks.push({ label: '입력할 텍스트', text: t, code: false });
      p.notes.push('지금 앞에 있는 창에 그대로 입력됩니다.');
      return p;
    }
    case 'desktop_hotkey': {
      p.headline = `키 조합 누르기: ${text(a.keys)}`;
      field('키', a.keys, { mono: true, strong: true });
      p.notes.push('지금 앞에 있는 창에 키 입력이 갑니다.');
      return p;
    }
    case 'desktop_focus_window': {
      p.tone = 'info';
      p.headline = `창을 앞으로: ${text(a.title || (a.pid != null ? `PID ${a.pid}` : '?'))}`;
      field('창 제목·프로세스', a.title, { mono: true, strong: true });
      field('PID', a.pid, { mono: true });
      return p;
    }
    case 'desktop_open_app': {
      const target = text(a.target);
      p.headline = `열기: ${target}`;
      field('대상', target, { mono: true, strong: true });
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) p.notes.push('주소는 기본 브라우저나 연결된 앱으로 열립니다.');
      else p.notes.push('프로그램·파일을 Start-Process 로 엽니다.');
      return p;
    }
    case 'desktop_clipboard_write': {
      const t = text(a.text);
      p.tone = 'info';
      p.headline = `클립보드에 ${chars(t)} 쓰기`;
      p.blocks.push({ label: '클립보드에 넣을 텍스트', text: t, code: false });
      return p;
    }
    case 'run_powershell': {
      const paths = list(a.track_paths);
      p.tone = 'danger';
      p.headline = 'PowerShell 명령 실행 (작업 폴더에서)';
      block('명령', a.command);
      field('시간 제한', `${num(a.timeout_seconds) ?? 60}초`);
      if (paths.length) p.lists.push({ label: '되돌리기용으로 추적할 파일', items: paths });
      return p;
    }
    case 'bg_start': {
      p.tone = 'danger';
      p.headline = `백그라운드 프로세스 시작${a.name ? `: ${text(a.name)}` : ''}`;
      field('이름', a.name);
      block('명령', a.command);
      p.notes.push('끝날 때까지 계속 실행됩니다. 오른쪽 서랍의 프로세스 목록에서 멈출 수 있어요.');
      return p;
    }
    case 'memory_save': {
      const tags = list(a.tags);
      p.tone = yes(a.pinned) ? 'danger' : 'warn';
      p.headline = `이 작업 폴더의 기억에 저장: ${text(a.title)}`;
      field('제목', a.title, { strong: true });
      field('분류', a.category);
      if (tags.length) field('태그', tags.join(', '), { mono: true });
      field('고정', yes(a.pinned) ? '예 · 매 요청에 들어가고 에이전트가 고칠 수 없게 보호됩니다' : '아니오', { strong: yes(a.pinned) });
      p.blocks.push({ label: '저장할 내용', text: text(a.content), code: false });
      return p;
    }
    case 'memory_delete': {
      p.headline = `기억 삭제: ${text(a.id)}`;
      field('메모리 ID', a.id, { mono: true, strong: true });
      return p;
    }
    case 'skill_save': {
      const global = a.scope === 'global';
      p.tone = global ? 'danger' : 'warn';
      p.headline = `스킬 저장: ${text(a.slug)} (${global ? '전역 · 모든 작업 폴더' : '이 작업 폴더'})`;
      field('슬러그', a.slug, { mono: true, strong: true });
      field('이름', a.name);
      field('범위', global ? '전역 (모든 작업 폴더에서 쓰임)' : '이 작업 폴더', { strong: global });
      if (a.description) p.blocks.push({ label: '언제 쓰는지', text: text(a.description), code: false });
      p.blocks.push({ label: '스킬 본문', text: text(a.body), code: false });
      return p;
    }
    case 'init_agents_md': {
      p.headline = `지침 파일 만들기: ${text(a.filename || 'AGENTS.md')}`;
      field('파일', a.filename || 'AGENTS.md', { mono: true, strong: true });
      if (a.content != null && a.content !== '') p.blocks.push({ label: '쓸 내용', text: text(a.content), code: false });
      else p.notes.push('내용을 주지 않아 프로젝트에 맞춘 기본 템플릿을 자동으로 만듭니다.');
      return p;
    }
    case 'write_file': {
      p.headline = `파일 쓰기: ${text(a.path)}`;
      field('경로', a.path, { mono: true, strong: true });
      if (typeof a.content === 'string') field('새 내용 크기', chars(a.content));
      return p;
    }
    case 'edit_file': {
      p.headline = `파일 수정: ${text(a.path)}`;
      field('경로', a.path, { mono: true, strong: true });
      field('모두 바꾸기', yes(a.replace_all) ? '예 (일치하는 곳 전부)' : '아니오 (한 곳)');
      return p;
    }
    case 'apply_edits': {
      const edits = Array.isArray(a.edits) ? a.edits : [];
      p.headline = `파일 ${edits.length}개 한꺼번에 수정`;
      p.lists.push({
        label: '바뀔 파일',
        items: edits.map((e: any) => `${text(e?.path)}${e?.content !== undefined ? ' · 전체 교체' : ' · 부분 수정'}${e?.replace_all ? ' (모두)' : ''}`),
      });
      return p;
    }
    case 'run_tests': {
      const tests = list(a.tests);
      const changed = list(a.changed);
      p.tone = 'danger';
      p.headline = `테스트 실행 (${text(a.runner || 'node')})`;
      field('실행기', a.runner || 'node', { mono: true });
      if (a.timeout_seconds != null) field('시간 제한', `${num(a.timeout_seconds) ?? a.timeout_seconds}초`);
      if (a.config) field('설정', a.config, { mono: true });
      if (tests.length) p.lists.push({ label: '테스트 파일', items: tests });
      if (changed.length) p.lists.push({ label: '바뀐 파일 기준', items: changed });
      p.notes.push('작업 폴더의 코드를 셸 권한으로 실행합니다.');
      return p;
    }
    case 'tool_register':
    case 'tool_disable':
    case 'tool_rollback':
    case 'tool_delete': {
      const what = { tool_register: '사용자 도구 등록·켜기', tool_disable: '사용자 도구 끄기', tool_rollback: '사용자 도구를 이전 버전으로', tool_delete: '사용자 도구 영구 삭제' }[name];
      p.tone = name === 'tool_delete' ? 'danger' : 'warn';
      p.headline = `${what}: ${text(a.name)}${a.version != null ? ` v${text(a.version)}` : ''}`;
      field('도구', a.name, { mono: true, strong: true });
      field('버전', a.version, { mono: true });
      if (name === 'tool_delete') p.notes.push('모든 버전과 기록이 지워지고 되돌릴 수 없습니다.');
      return p;
    }
  }
  p.tone = 'info';
  p.headline = `도구 실행: ${name}`;
  p.blocks.push({ label: '인수', text: text(a) || '{}', code: true });
  return p;
}

const TONE_CLS: Record<Tone, string> = {
  danger: 'text-rose-100 bg-rose-500/12 border-rose-400/30',
  warn: 'text-amber-100 bg-amber-500/10 border-amber-400/25',
  info: 'text-sky-100 bg-sky-500/10 border-sky-400/25',
};

const BOX = 'rounded-lg bg-[#080a0f] border border-white/[0.08] select-text';
const WRAP = 'whitespace-pre-wrap [overflow-wrap:anywhere]';

const CopyButton: React.FC<{ value: string; label: string }> = ({ value, label }) => {
  const { copyText } = useContextMenu();
  return (
    <button
      type="button"
      onClick={() => void copyText(value, `${label}을(를) 복사했습니다.`)}
      className="shrink-0 inline-flex items-center gap-1 min-h-6 px-1.5 rounded-md text-[10.5px] text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
      aria-label={`${label} 복사`}
    >
      <Copy aria-hidden className="w-3 h-3" /> 복사
    </button>
  );
};

export const ApprovalPreview: React.FC<{
  tool: ToolEventItem;
  /** 'approval' = waiting for the decision; 'record' = what this call ran with */
  phase: 'approval' | 'record';
}> = ({ tool, phase }) => {
  const [showRaw, setShowRaw] = useState(false);
  const args = tool.args || {};
  const p = useMemo(() => buildApprovalPreview(tool.name, args), [tool.name, args]);
  const raw = useMemo(() => text(args) || '{}', [args]);
  const lead =
    phase === 'approval'
      ? '승인하면'
      : tool.status === 'done'
      ? '실행 내용'
      : tool.status === 'running'
      ? '실행 중'
      : tool.status === 'rejected'
      ? '거부한 요청'
      : tool.status === 'approval'
      ? '만료된 요청'
      : '요청 내용';
  return (
    // 길게 눌러 선택·복사할 수 있게 카드의 사용자 메뉴(우클릭)는 이 안에서 열지 않는다
    <div className="space-y-2 text-[12px] text-slate-200" onContextMenu={(e) => e.stopPropagation()}>
      <div className={`px-2.5 py-1.5 rounded-lg border font-medium break-words ${TONE_CLS[p.tone]}`}>
        <span className="opacity-75">{lead} · </span>
        <span className={`${WRAP}`}>{p.headline}</span>
      </div>

      {p.fields.length > 0 && (
        <dl className={`${BOX} grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1 px-2.5 py-2`}>
          {p.fields.map((f, i) => (
            <React.Fragment key={`${f.label}-${i}`}>
              <dt className="text-[11px] text-slate-500 pt-px">{f.label}</dt>
              <dd className={`m-0 ${WRAP} ${f.mono ? 'font-mono text-[11.5px]' : ''} ${f.strong ? 'text-white font-semibold' : 'text-slate-200'}`}>
                {f.value}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      )}

      {/* What runs (command, code, content) first, then the lists it touches */}
      {p.blocks.map((b, i) => {
        const lines = b.text.split('\n').length;
        return (
          <div key={`${b.label}-${i}`} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                {b.label} · {lines.toLocaleString()}줄 · {b.text.length.toLocaleString()}자
              </span>
              <CopyButton value={b.text} label={b.label} />
            </div>
            {/* Prose (memory, skill, typed text) in a div: the global pre rule would force a monospace font */}
            {React.createElement(
              b.code ? 'pre' : 'div',
              {
                className: `${BOX} m-0 px-2.5 py-2 max-h-[45vh] overflow-auto overscroll-contain ${WRAP} ${
                  b.code ? 'font-mono text-[11.5px] text-sky-200' : 'text-[12px] leading-relaxed text-slate-100'
                }`,
              },
              b.text || '(비어 있음)'
            )}
          </div>
        );
      })}

      {p.lists.map((l, i) => {
        const more = Math.max(0, (l.total ?? l.items.length) - l.items.length);
        const all = l.items.join('\n');
        return (
          <div key={`${l.label}-${i}`} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                {l.label} · {(l.total ?? l.items.length).toLocaleString()}개{more ? ` (앞 ${l.items.length}개 표시)` : ''}
              </span>
              <CopyButton value={all} label={l.label} />
            </div>
            <ul className={`${BOX} m-0 list-none px-2.5 py-1.5 max-h-48 overflow-auto overscroll-contain space-y-0.5`}>
              {l.items.map((item, j) => (
                <li key={j} className={`font-mono text-[11px] text-slate-200 ${WRAP}`}>
                  {item}
                </li>
              ))}
              {more > 0 && <li className="text-[11px] text-slate-500">… 외 {more.toLocaleString()}개</li>}
            </ul>
          </div>
        );
      })}

      {p.notes.map((n, i) => (
        <p key={i} className="m-0 text-[11px] leading-relaxed text-slate-400">
          {n}
        </p>
      ))}

      <div>
        <button
          type="button"
          aria-expanded={showRaw}
          onClick={() => setShowRaw((v) => !v)}
          className="inline-flex items-center gap-1 min-h-7 px-1 text-[11.5px] font-medium text-slate-300 hover:text-white cursor-pointer"
        >
          <ChevronDown aria-hidden className={`w-3.5 h-3.5 transition-transform ${showRaw ? '' : '-rotate-90'}`} />
          자세히 · 전체 인수 (JSON)
        </button>
        {showRaw && (
          <div className="mt-1 space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="font-mono [overflow-wrap:anywhere]">{tool.name}</span>
              <CopyButton value={raw} label="전체 인수" />
            </div>
            <pre className={`${BOX} m-0 px-2.5 py-2 max-h-[50vh] overflow-auto overscroll-contain font-mono text-[11px] text-slate-300 ${WRAP}`}>
              {raw.length > RAW_LIMIT ? `${raw.slice(0, RAW_LIMIT)}\n… (앞 ${RAW_LIMIT.toLocaleString()}자만 표시 · 복사하면 전체)` : raw}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
