// 글래스 UI 판 (src/glass/ 겹침층): 백그라운드 현황 = 버튼이 펼쳐지는 GlassPopover, 이름 장부 = GlassDialog (+ 범위 GlassTabs),
// 대기열 배너의 중지 = 붉은 유리 버튼. 목록 줄들은 촘촘한 목록이라 평범한 버튼(부드러운 hover)
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { GlassPopover, GlassPopoverContent, GlassPopoverTrigger } from './liquid-glass/glass-popover';
import { GlassDialog, GlassDialogContent, GlassDialogTitle } from './liquid-glass/glass-dialog';
import {
  Bot,
  ChevronDown,
  Copy,
  GitBranch,
  History,
  Inbox,
  Layers3,
  Loader2,
  Square,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { AgentPlanState, ChatMessage, ChatSession, RuntimeSessionView, SessionLedgerEntry, ToolEventItem } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';
import { keepInputPlaces } from './messageTimeline';
import { OUTCOME_META, OutcomeBadge, runtimeOutcomeKey } from './AgentRunStatus';

// ---------------------------------------------------------------------------
// IDs: every new session is a UUID v4. crypto.randomUUID needs a secure context, which the
// Tailscale plain-HTTP address is not, so fall back to getRandomValues (allowed everywhere).
// ---------------------------------------------------------------------------
export function newSessionId(): string {
  const c: Crypto | undefined = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof (c as any).randomUUID === 'function') {
    try {
      return (c as any).randomUUID();
    } catch {}
  }
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const shortId = (id: string) => String(id || '').slice(0, 8);

/** Identifies this page to the server: the page streaming a turn is not sent snapshots of it. */
export const RUNTIME_CLIENT_ID = newSessionId();

export const isRuntimeActive = (v?: RuntimeSessionView | null) => Boolean(v && (v.status === 'running' || v.status === 'queued'));

// ---------------------------------------------------------------------------
// Runtime event subscription (SSE). EventSource reconnects by itself; a fresh `state` snapshot is
// sent on every (re)connect, so the map is replaced rather than patched then.
// ---------------------------------------------------------------------------
export interface RuntimeSnapshotEvent {
  sessionId: string;
  userMessage: ChatMessage;
  message: ChatMessage;
  plan?: any;
  final?: boolean;
}

export function useSessionRuntime(handlers: {
  onSnapshot: (e: RuntimeSnapshotEvent) => void;
  onSessionSaved: (sessionId: string) => void;
  onSessionCreated: (session: ChatSession) => void;
  onReport?: (e: { parentId: string; from: string; name: string; text: string }) => void;
  /** Events may have been missed (reconnect, page back from the background): reload what is shown */
  onResync?: () => void;
}) {
  const [runtime, setRuntime] = useState<Record<string, RuntimeSessionView>>({});
  const [connected, setConnected] = useState(false);
  // A full `state` snapshot arrived at least once: an absent entry then really means "not running"
  const [ready, setReady] = useState(false);
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    let es: EventSource | null = null;
    let closed = false;
    let stateCount = 0;
    const parse = (ev: MessageEvent) => {
      try {
        return JSON.parse(ev.data);
      } catch {
        return null;
      }
    };
    const open = () => {
      if (closed) return;
      es = new EventSource(`/api/runtime/events?client=${encodeURIComponent(RUNTIME_CLIENT_ID)}`);
      es.onopen = () => setConnected(true);
      es.onerror = () => setConnected(false);
      es.addEventListener('state', (ev) => {
        const d = parse(ev as MessageEvent);
        if (!d?.sessions) return;
        const map: Record<string, RuntimeSessionView> = {};
        for (const v of d.sessions as RuntimeSessionView[]) if (v) map[v.id] = v;
        setRuntime(map);
        setReady(true);
        // Every reconnect starts with a fresh state: snapshots / saves sent meanwhile were missed
        if (stateCount++ > 0) ref.current.onResync?.();
      });
      es.addEventListener('status', (ev) => {
        const v = parse(ev as MessageEvent) as RuntimeSessionView | null;
        if (v?.id) setRuntime((prev) => ({ ...prev, [v.id]: v }));
      });
      es.addEventListener('snapshot', (ev) => {
        const d = parse(ev as MessageEvent);
        if (d?.sessionId) ref.current.onSnapshot(d);
      });
      es.addEventListener('session_saved', (ev) => {
        const d = parse(ev as MessageEvent);
        if (d?.sessionId) ref.current.onSessionSaved(d.sessionId);
      });
      es.addEventListener('session_created', (ev) => {
        const d = parse(ev as MessageEvent);
        if (d?.session?.id) ref.current.onSessionCreated(d.session);
      });
      es.addEventListener('report', (ev) => {
        const d = parse(ev as MessageEvent);
        if (d?.parentId) ref.current.onReport?.(d);
      });
    };
    open();
    // Mobile browsers suspend background pages: the stream may be dead (CLOSED) or just stale.
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || closed) return;
      if (!es || es.readyState === EventSource.CLOSED) {
        es?.close();
        stateCount = Math.max(stateCount, 1); // the reopened stream's state counts as a resync
        open();
      } else {
        ref.current.onResync?.();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onVisible);
    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onVisible);
      es?.close();
    };
  }, []);

  // A suspended EventSource can miss the last status after a stop request.
  const refreshRuntime = async (id: string) => {
    const { sessions } = await api.getRuntimeState();
    const next = sessions.find(s => s.id === id);
    setRuntime(prev => {
      const copy = { ...prev };
      if (next) copy[id] = next;
      else delete copy[id];
      return copy;
    });
    return next;
  };
  return { runtime, connected, ready, refreshRuntime };
}

function jsonSize(v: unknown): number {
  try {
    return JSON.stringify(v ?? null).length;
  } catch {
    return 0;
  }
}

/** The server clips diffs in live snapshots ("…" at the end): a clipped copy of a longer diff we already have. */
function isClippedOf(next?: string, prev?: string): boolean {
  if (typeof next !== 'string' || typeof prev !== 'string' || prev.length <= next.length) return false;
  const body = next.replace(/\n?…$/, '');
  return body.length < next.length && prev.startsWith(body);
}

/**
 * Tools of a snapshot merged over the page's copy. A tool waiting for approval never loses its
 * longer diff or arguments to a shorter (clipped) copy: they are what the user is approving.
 */
export function mergeSnapshotTools(prev: ToolEventItem[] | undefined, next: ToolEventItem[] | undefined): ToolEventItem[] | undefined {
  if (!next || !prev?.length) return next;
  const byId = new Map(prev.map((t) => [t.id, t]));
  return next.map((t) => {
    const old = byId.get(t.id);
    if (!old) return t;
    const approval = t.status === 'approval' || old.status === 'approval';
    const keepDiff = (approval && (old.diff?.length || 0) > (t.diff?.length || 0)) || isClippedOf(t.diff, old.diff);
    const keepArgs = approval && jsonSize(old.args) > jsonSize(t.args);
    if (!keepDiff && !keepArgs) return t;
    return { ...t, ...(keepDiff ? { diff: old.diff } : {}), ...(keepArgs ? { args: old.args } : {}) };
  });
}

/** Merge a live runtime snapshot (user turn + streaming assistant message) into a session. */
export function applyRuntimeSnapshot(session: ChatSession, e: RuntimeSnapshotEvent): ChatSession {
  let messages = session.messages || [];
  if (e.userMessage && !messages.some((m) => m.id === e.userMessage.id)) {
    const idx = messages.findIndex((m) => m.id === e.message?.id);
    messages = idx >= 0 ? [...messages.slice(0, idx), e.userMessage, ...messages.slice(idx)] : [...messages, e.userMessage];
  }
  if (e.message) {
    messages = messages.some((m) => m.id === e.message.id)
      ? messages.map((m) => {
          if (m.id !== e.message.id) return m;
          const merged = { ...m, ...e.message };
          if ('tools' in e.message) merged.tools = mergeSnapshotTools(m.tools, e.message.tools);
          // Messages delivered during the turn stay where this page saw them arrive
          if (merged.directives?.length) merged.parts = keepInputPlaces(m.parts, merged.parts, merged.directives);
          return merged;
        })
      : [...messages, e.message];
  }
  return { ...session, messages, plan: e.plan !== undefined ? e.plan : session.plan };
}

// ---------------------------------------------------------------------------
// Session tree (parent -> children), used by the sidebar list
// ---------------------------------------------------------------------------
export interface SessionTreeRow {
  session: ChatSession;
  level: number;
  childCount: number;
  collapsed: boolean;
  isLastChild: boolean;
}

export function buildSessionTree(
  sessions: ChatSession[],
  collapsedIds: Set<string>,
  flat: boolean
): SessionTreeRow[] {
  if (flat) return sessions.map((s) => ({ session: s, level: 0, childCount: 0, collapsed: false, isLastChild: false }));
  const ids = new Set(sessions.map((s) => s.id));
  const kids = new Map<string, ChatSession[]>();
  for (const s of sessions) {
    if (s.parentId && ids.has(s.parentId) && s.parentId !== s.id) {
      const list = kids.get(s.parentId) || [];
      list.push(s);
      kids.set(s.parentId, list);
    }
  }
  for (const list of kids.values()) list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const rows: SessionTreeRow[] = [];
  const seen = new Set<string>();
  const walk = (s: ChatSession, level: number, isLast: boolean) => {
    if (seen.has(s.id)) return;
    seen.add(s.id);
    const children = kids.get(s.id) || [];
    const collapsed = collapsedIds.has(s.id);
    rows.push({ session: s, level, childCount: children.length, collapsed, isLastChild: isLast });
    if (!collapsed) children.forEach((c, i) => walk(c, level + 1, i === children.length - 1));
  };
  for (const s of sessions) {
    if (!s.parentId || !ids.has(s.parentId)) walk(s, 0, false);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Small status glyph used in lists. The run result (outcome) decides it, not just "not an error":
// an unverified, pending or failed run never shows the green check. `labelled` adds the result as
// screen-reader text (leave it off where a visible OutcomeBadge follows).
// ---------------------------------------------------------------------------
export const RuntimeStatusIcon: React.FC<{
  view?: RuntimeSessionView | null;
  plan?: AgentPlanState | null;
  className?: string;
  labelled?: boolean;
}> = ({ view, plan, className = '', labelled = true }) => {
  const kind = runtimeOutcomeKey(view, plan);
  if (!kind) return null;
  const m = OUTCOME_META[kind];
  const Icon = m.Icon;
  return (
    <span className="inline-flex shrink-0" title={m.label}>
      <Icon aria-hidden className={`w-3 h-3 shrink-0 ${m.cls.split(' ')[0]} ${m.spin ? 'animate-spin' : ''} ${className}`} />
      {labelled && <span className="sr-only">{m.label}</span>}
    </span>
  );
};

/** Text badge of a session's runtime state / last run result (session tree, popover, breadcrumb). */
export const RuntimeOutcomeBadge: React.FC<{ view?: RuntimeSessionView | null; plan?: AgentPlanState | null; className?: string }> = ({
  view,
  plan,
  className = '',
}) => {
  const kind = runtimeOutcomeKey(view, plan);
  return kind ? <OutcomeBadge kind={kind} size="xs" className={className} /> : null;
};

export const KindIcon: React.FC<{ session: ChatSession; className?: string }> = ({ session, className = '' }) => {
  if (session.kind === 'agent') return <Bot className={`w-3 h-3 shrink-0 text-violet-300 ${className}`} aria-label="백그라운드 에이전트" />;
  if (session.parentId) return <GitBranch className={`w-3 h-3 shrink-0 text-indigo-300 ${className}`} aria-label="자식 세션" />;
  return null;
};

// ---------------------------------------------------------------------------
// Header button + popover listing background work (running / queued / recent)
// ---------------------------------------------------------------------------
export const BackgroundTasksButton: React.FC<{
  runtime: Record<string, RuntimeSessionView>;
  connected: boolean;
  canOpen: (id: string) => boolean;
  onOpen: (id: string) => void;
  onStop: (id: string) => void;
  /** The session's stored plan: tells a plan approval ("사용자 확인 대기") from leftover steps */
  planOf?: (id: string) => AgentPlanState | null | undefined;
}> = ({ runtime, connected, canOpen, onOpen, onStop, planOf }) => {
  const [open, setOpen] = useState(false);
  // (자리 잡기·바깥 누름·Escape 닫기는 GlassPopover(UI SDK)가 맡음 — 예전의 위치 계산·mousedown/keydown 감시는 필요 없음)

  // A turn a page is streaming right now is foreground work; it shows here once that page went away
  const all = useMemo(
    () => Object.values(runtime).filter((v) => v && v.status !== 'deleted' && !(v.external && !v.external.detached)),
    [runtime]
  );
  const running = all.filter((v) => v.status === 'running');
  const queued = all.filter((v) => v.status === 'queued');
  const recent = all
    .filter((v) => (v.parentId || v.kind === 'agent' || v.runCount > 0) && !isRuntimeActive(v) && v.status !== 'idle')
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, 12);
  const activeCount = running.length + queued.length;

  const row = (v: RuntimeSessionView) => {
    const plan = planOf?.(v.id);
    const extra = [
      v.queue ? `대기열 ${v.queue}` : '',
      v.lastError && v.status !== 'done' ? v.lastError : '',
      !v.lastError && v.lastReport && !isRuntimeActive(v) ? plainExcerpt(v.lastReport) : '',
    ].filter(Boolean).join(' · ');
    return (
      <div key={v.id} className="group flex items-start gap-2 px-2 py-1.5 rounded-xl hover:bg-[#33353d]/45 transition-colors">
        <span className="mt-0.5">
          <RuntimeStatusIcon view={v} plan={plan} labelled={false} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            {v.kind === 'agent' ? (
              <Bot aria-hidden className="w-3 h-3 text-violet-300 shrink-0" />
            ) : v.parentId ? (
              <GitBranch aria-hidden className="w-3 h-3 text-indigo-300 shrink-0" />
            ) : null}
            <span className="truncate text-[12px] text-slate-100">{v.name}</span>
            <span className="shrink-0 font-mono text-[9.5px] text-slate-500">{shortId(v.id)}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 min-w-0 text-[10.5px]">
            {v.external?.detached ? (
              <span className="truncate opacity-70">연결 끊긴 응답 · 서버에서 계속 생성 중</span>
            ) : (
              <RuntimeOutcomeBadge view={v} plan={plan} />
            )}
            {extra && <span className="truncate opacity-60">{extra}</span>}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {canOpen(v.id) && (
            <button
              type="button"
              onClick={() => {
                onOpen(v.id);
                setOpen(false);
              }}
              className="min-h-6 px-2 py-0.5 rounded-lg text-[10.5px] font-semibold text-indigo-300 hover:bg-indigo-500/20 cursor-pointer transition-colors"
              aria-label={`${v.name} 열기`}
            >
              열기
            </button>
          )}
          {isRuntimeActive(v) && (
            <button
              type="button"
              onClick={() => onStop(v.id)}
              className="inline-flex items-center justify-center min-w-6 min-h-6 p-1 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer transition-colors"
              title="중지"
              aria-label={`${v.name} 중지`}
            >
              <Square aria-hidden className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  // 머리줄 버튼이 그 자리에서 아래로 펼쳐져 현황판이 됨 (GlassPopover, 가장자리에서 자라남). 닫힐 땐 버튼으로 되돌아감
  return (
    <GlassPopover open={open} onOpenChange={(o) => setOpen(o)}>
      <GlassPopoverTrigger
        className="!h-8 !px-3 !gap-1.5 !text-[11.5px] font-semibold"
        title={connected ? '세션 백그라운드 · 서버에서 도는 세션·에이전트 현황' : '세션 백그라운드 연결 끊김 (재연결 중)'}
      >
        {activeCount > 0 ? <Loader2 className="animate-spin text-sky-300" /> : <Layers3 />}
        {`세션 백그라운드${activeCount > 0 ? ` ${activeCount}` : ''}`}
        {!connected && <span className="w-1.5 h-1.5 rounded-full bg-rose-400" title="연결 끊김" />}
      </GlassPopoverTrigger>
      <GlassPopoverContent
        over="edge"
        side="bottom"
        align="end"
        aria-label="세션 백그라운드"
        className="!w-[360px] max-w-[calc(100vw-16px)] !p-2 !text-[13px]"
      >
        {/* 펼쳐진 판 안의 한 덩어리 (팝오버의 gap 이 줄 사이에 끼지 않게) */}
        <div className="max-h-[min(70vh,520px)] overflow-y-auto overscroll-contain">
          <div className="flex items-center justify-between px-2 pt-1 pb-2">
            <span className="text-[12px] font-semibold">세션 백그라운드</span>
            <span className="text-[10.5px] opacity-55">
              실행 {running.length} · 대기 {queued.length}
            </span>
          </div>
          {activeCount === 0 && recent.length === 0 && (
            <div className="px-2 py-6 text-center text-[11.5px] opacity-55">
              실행 중인 백그라운드 세션이나 에이전트가 없습니다.
            </div>
          )}
          {running.length > 0 && <div className="px-2 pt-1 pb-0.5 text-[10px] uppercase tracking-wider opacity-50">실행 중</div>}
          {running.map(row)}
          {queued.length > 0 && <div className="px-2 pt-2 pb-0.5 text-[10px] uppercase tracking-wider opacity-50">대기 중</div>}
          {queued.map(row)}
          {recent.length > 0 && <div className="px-2 pt-2 pb-0.5 text-[10px] uppercase tracking-wider opacity-50">최근</div>}
          {recent.map(row)}
        </div>
      </GlassPopoverContent>
    </GlassPopover>
  );
};

// ---------------------------------------------------------------------------
// Name ledger viewer (UUID <-> name history)
// ---------------------------------------------------------------------------
const LEDGER_LABEL: Record<string, string> = {
  created: '생성',
  spawned: '자식 생성',
  renamed: '이름 변경',
  deleted: '삭제',
  imported: '장부 등록',
};

export const SessionLedgerModal: React.FC<{
  session: ChatSession | null;
  nameOf: (id: string) => string | undefined;
  onClose: () => void;
  onCopy: (text: string, label?: string) => void;
}> = ({ session, nameOf, onClose, onCopy }) => {
  const [scope, setScope] = useState<'session' | 'all'>(session ? 'session' : 'all');
  const [entries, setEntries] = useState<SessionLedgerEntry[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setEntries(null);
    setError('');
    api
      .getSessionLedger(scope === 'session' && session ? session.id : undefined)
      .then((list) => setEntries([...list].reverse()))
      .catch((err) => setError(err.message || '불러오기 실패'));
  }, [scope, session?.id]);

  // 유리판이 내려가는 움직임을 보이려고, 닫기는 먼저 open 만 끄고 다 내려간 뒤(onOpenChangeComplete) onClose 를 부름
  const [open, setOpen] = useState(true);
  const closedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const finishClose = () => {
    if (closedRef.current) return;
    closedRef.current = true;
    onCloseRef.current();
  };
  const requestClose = () => setOpen(false);
  // 움직임이 끝났다는 알림이 오지 않는 경우(움직임 줄이기 등)를 위한 안전장치
  useEffect(() => {
    if (open) return;
    const t = window.setTimeout(finishClose, 450);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && requestClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const scopeOptions = [
    ...(session ? [{ value: 'session' as const, label: '이 세션' }] : []),
    { value: 'all' as const, label: '전체 장부 (최근 500)' },
  ];

  return (
    <GlassDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) requestClose();
      }}
      onOpenChangeComplete={(o) => {
        if (!o) finishClose();
      }}
    >
      <GlassDialogContent className="!w-[min(620px,calc(100%-2rem))] !max-h-[82vh] !gap-3">
        <div className="flex items-start gap-3">
          <History className="w-4 h-4 mt-1 text-indigo-300 shrink-0" />
          <div className="flex-1 min-w-0">
            <GlassDialogTitle className="!text-[15px]">세션 이름 장부</GlassDialogTitle>
            {session && (
              <div className="mt-1 flex items-center gap-1.5 text-[11px] opacity-70 min-w-0">
                <span className="truncate">{session.title}</span>
                <button
                  type="button"
                  onClick={() => onCopy(session.id, `UUID(${session.id}) 복사됨`)}
                  className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-current/10 hover:bg-current/15 font-mono text-[10px] cursor-pointer transition-colors"
                  title="UUID 복사"
                >
                  {session.id} <Copy className="w-2.5 h-2.5" />
                </button>
              </div>
            )}
          </div>
          <GlassButton size="sm" aria-label="닫기" icon={<X />} className="w-8 !px-0" onClick={requestClose} />
        </div>
        <GlassTabs
          aria-label="장부 범위"
          size="sm"
          value={scope}
          onValueChange={(v) => setScope(v)}
          options={scopeOptions}
          highlightClassName="bg-white/90 dark:bg-indigo-500/45"
          className="self-start"
        />
        {/* 길게 내려가는 부분만 스크롤 (유리판 자체는 스크롤 상자가 아님) */}
        <div className="min-h-0 flex-1 overflow-y-auto -mx-2.5 pb-1">
          {error && <div className="px-3 py-4 text-[12px] text-rose-400">{error}</div>}
          {!entries && !error && (
            <div className="px-3 py-6 flex items-center gap-2 text-[12px] opacity-60">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> 불러오는 중
            </div>
          )}
          {entries && entries.length === 0 && <div className="px-3 py-6 text-[12px] opacity-55">기록이 없습니다.</div>}
          {entries?.map((e) => (
            <div key={e.seq} className="flex items-start gap-3 px-2.5 py-2 rounded-xl hover:bg-[#33353d]/45 transition-colors">
              <span className="shrink-0 w-[54px] text-[10.5px] opacity-50 tabular-nums">#{e.seq}</span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap text-[12px]">
                  <span className="px-1.5 py-px rounded-md bg-current/10 text-[10.5px]">{LEDGER_LABEL[e.event] || e.event}</span>
                  {e.event === 'renamed' ? (
                    <span>
                      <span className="opacity-50 line-through">{e.oldName}</span> → {e.newName}
                    </span>
                  ) : (
                    <span>{e.name}</span>
                  )}
                  {e.kind === 'agent' && <span className="text-[10px] text-violet-300">agent</span>}
                </div>
                <div className="mt-0.5 text-[10.5px] opacity-55 flex flex-wrap gap-x-2">
                  <span className="font-mono">{e.sessionId}</span>
                  {e.parentId && <span>부모: {nameOf(e.parentId) || shortId(e.parentId)}</span>}
                  <span>{e.by === 'agent' ? '에이전트' : e.by === 'user' ? '사용자' : '시스템'}</span>
                  <span>{new Date(e.at).toLocaleString()}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </GlassDialogContent>
    </GlassDialog>
  );
};

// ---------------------------------------------------------------------------
// Composer banner while the active session runs in the background
// ---------------------------------------------------------------------------
export const RuntimeComposerBanner: React.FC<{ view: RuntimeSessionView; onStop: () => void }> = ({ view, onStop }) => (
  <div className="mb-2 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sky-500/10 border border-sky-400/25 text-[11.5px] text-sky-100">
    <span className="flex items-center gap-2 min-w-0">
      <RuntimeStatusIcon view={view} />
      <span className="truncate">
        {view.status !== 'running'
          ? '백그라운드 대기열에 있음'
          : view.waitingFor === 'approval'
          ? '사용자 확인 대기 · 위의 승인 카드에서 승인하거나 거부하세요'
          : view.external
          ? view.external.detached
            ? '연결이 끊긴 응답을 서버에서 계속 생성 중'
            : '다른 창(기기)에서 응답 생성 중'
          : '백그라운드에서 실행 중'}
        {view.queue ? ` · 대기 ${view.queue}건` : ''} · {view.turnInput ? '대기열 메시지는 다음 모델 요청에 반영됩니다' : '보낸 메시지는 대기열에 추가됩니다'}
      </span>
    </span>
    <GlassButton
      size="sm"
      material="tinted"
      className="bg-rose-600 text-white"
      icon={<Square className="fill-current" />}
      iconPosition="start"
      onClick={onStop}
    >
      중지
    </GlassButton>
  </div>
);

// ---------------------------------------------------------------------------
// Messages that came from the runtime (orchestrator events / parent instructions)
// ---------------------------------------------------------------------------
export const OrchestratorEventCard: React.FC<{ msg: ChatMessage }> = ({ msg }) => {
  const [open, setOpen] = useState(false);
  const count = (msg.content.match(/^### /gm) || []).length;
  return (
    <div className="flex justify-center">
      <div className="w-full max-w-[92%] rounded-2xl border border-amber-400/20 bg-amber-500/[0.06]">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="w-full flex items-center gap-2 px-3.5 py-2.5 text-left cursor-pointer rounded-2xl hover:bg-amber-400/[0.07] transition-colors"
          aria-expanded={open}
        >
          <Inbox className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span className="flex-1 text-[12px] font-medium text-amber-100">
            자식 세션 보고 도착{count ? ` · ${count}건` : ''} <span className="font-normal text-amber-200/60">(자동 알림)</span>
          </span>
          <ChevronDown className={`w-3.5 h-3.5 text-amber-200/70 transition-transform ${open ? '' : '-rotate-90'}`} />
        </button>
        {open && (
          <div className="px-3.5 pb-3 text-[12.5px] text-slate-200 border-t border-amber-400/10 pt-2">
            <MarkdownRenderer content={msg.content.replace(/^\[[^\]]+\]\n/, '')} />
          </div>
        )}
      </div>
    </div>
  );
};

/** Resolves a session UUID to its CURRENT name (names can change after a message was written). */
export const SessionNameContext = createContext<(id: string) => string | undefined>(() => undefined);
/** Live runtime state of a session (for tool cards that wait on sessions). */
export const SessionStatusContext = createContext<(id: string) => RuntimeSessionView | undefined>(() => undefined);

type SessionRef = { id: string; name?: string };
type WaitedSession = SessionRef & { status?: string; outcome?: string | null; error?: string | null };
const SETTLED = new Set(['done', 'error', 'stopped', 'idle', 'unverified', 'paused', 'failed', 'truncated', 'pending', 'deleted']);
const STATE_TEXT: Record<string, { label: string; cls: string }> = {
  running: { label: '실행 중', cls: 'text-sky-300' },
  queued: { label: '대기 중', cls: 'text-slate-300' },
  done: { label: '완료', cls: 'text-emerald-300' },
  idle: { label: '완료', cls: 'text-emerald-300' },
  error: { label: '실패', cls: 'text-rose-300' },
  failed: { label: '실패', cls: 'text-rose-300' },
  stopped: { label: '중지됨', cls: 'text-slate-400' },
  unverified: { label: '검증 보류', cls: 'text-amber-300' },
  paused: { label: '일시정지', cls: 'text-amber-300' },
  pending: { label: '확인 대기', cls: 'text-amber-300' },
  truncated: { label: '잘림', cls: 'text-amber-300' },
  deleted: { label: '삭제됨', cls: 'text-slate-500' },
};
const DELIVERY_TEXT: Record<string, string> = {
  'mid-turn': '실행 중인 턴의 다음 요청에 반영',
  queued: '대기열에 추가 (지금 작업 뒤에 실행)',
  started: '바로 실행 시작',
};

/**
 * What a session tool did, in words, on its card: who sent a message to whom (session_send), which sessions a
 * wait covers and how — all of them or the first to finish — with each one's live state (session_wait).
 */
export const SessionToolSummary: React.FC<{ tool: ToolEventItem }> = ({ tool }) => {
  const nameOf = useContext(SessionNameContext);
  const viewOf = useContext(SessionStatusContext);
  const label = (s?: SessionRef | null, fallback = '') => (s ? (nameOf(s.id) || s.name || shortId(s.id)) : fallback);
  const live = tool.status === 'running';
  const stateOf = (s: WaitedSession) => {
    const v = viewOf(s.id);
    // While waiting, the live runtime state; after it, the state the wait returned. A card from before the
    // server recorded results (no meta) shows the session's current state, or nothing when it is unknown
    const code = live ? (v ? (v.status === 'done' && v.outcome ? v.outcome === 'completed' ? 'done' : v.outcome : v.status) : s.status || 'running') : s.status || v?.status || '';
    return { code: String(code || ''), meta: STATE_TEXT[String(code)] || { label: String(code || ''), cls: 'text-slate-300' } };
  };

  if (tool.name === 'session_send') {
    const info = tool.meta?.sessionSend as { to?: SessionRef; from?: SessionRef | null; delivery?: string; wait?: boolean; reply?: WaitedSession; waitTimedOut?: boolean } | undefined;
    const to = info?.to ? label(info.to) : String(tool.args?.session || '');
    const from = label(info?.from, '이 세션');
    const message = plainExcerpt(String(tool.args?.message || ''), 140);
    return (
      <div className="px-3 pb-2 -mt-0.5 text-[11px] text-slate-300 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1">
          <span className="opacity-60">보냄</span>
          <span className="font-medium text-slate-100">{from}</span>
          <span aria-hidden className="opacity-60">→</span>
          <span className="sr-only">에서</span>
          <span className="font-medium text-indigo-200">{to || '(대상 확인 중)'}</span>
          {info?.to && <span className="font-mono text-[10px] opacity-50">{shortId(info.to.id)}</span>}
          {info?.delivery && <span className="opacity-60">· {DELIVERY_TEXT[info.delivery] || info.delivery}</span>}
        </div>
        {message && <div className="truncate opacity-70" title={String(tool.args?.message || '')}>“{message}”</div>}
        {(info?.wait || tool.args?.wait) && (
          <div className="opacity-80">
            {live ? `${to}의 답을 기다리는 중…` : info?.reply ? `${to}: ${stateOf(info.reply).meta.label}${info.waitTimedOut ? ' (기다리다 시간 초과)' : ''}` : ''}
          </div>
        )}
      </div>
    );
  }

  if (tool.name === 'session_wait') {
    const info = tool.meta?.sessionWait as { mode?: 'all' | 'any'; defaulted?: boolean; sessions?: WaitedSession[]; waitTimedOut?: boolean } | undefined;
    const mode = info?.mode || (tool.args?.mode === 'any' ? 'any' : 'all');
    const refs: WaitedSession[] = info?.sessions || (Array.isArray(tool.args?.sessions) ? tool.args.sessions.map((r: string) => ({ id: r, name: r })) : []);
    const states = refs.map((s) => ({ s, st: stateOf(s) }));
    const finished = states.filter((x) => SETTLED.has(x.st.code)).length;
    const allKnown = states.every((x) => x.st.code);
    const scope = info?.defaulted || (!info && !refs.length) ? '아직 일하는 직속 자식 세션 전체' : `세션 ${refs.length}개`;
    return (
      <div className="px-3 pb-2 -mt-0.5 text-[11px] text-slate-300 space-y-1">
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-medium text-slate-100">{mode === 'any' ? '하나라도 끝나면 계속' : '모두 끝날 때까지 기다림'}</span>
          <span className="opacity-60">· {scope}</span>
          {refs.length > 0 && allKnown && <span className="opacity-80">· 완료 {finished}/{refs.length}</span>}
          {info?.waitTimedOut && <span className="text-rose-300">· 시간 초과</span>}
        </div>
        {refs.length === 0 && live && <div className="opacity-60">기다릴 세션을 확인하는 중…</div>}
        {refs.length === 0 && !live && info && <div className="opacity-60">기다릴 세션이 없었어요.</div>}
        {states.length > 0 && (
          <ul className="space-y-0.5">
            {states.map(({ s, st }) => (
              <li key={s.id} className="flex items-center gap-1.5 min-w-0">
                <GitBranch aria-hidden className="w-3 h-3 shrink-0 text-indigo-300/80" />
                <span className="truncate text-slate-200">{label(s)}</span>
                <span className="shrink-0 font-mono text-[10px] opacity-50">{shortId(s.id)}</span>
                {st.code && <span className={`shrink-0 ${st.meta.cls}`}>{st.meta.label}</span>}
                {s.error && !live && <span className="truncate opacity-60">· {plainExcerpt(s.error, 60)}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (tool.name === 'session_spawn') {
    const child = tool.meta?.childSession as (SessionRef & { depth?: number }) | undefined;
    const name = child ? label(child) : String(tool.args?.name || '');
    return (
      <div className="px-3 pb-2 -mt-0.5 text-[11px] text-slate-300 flex flex-wrap items-center gap-1">
        <span className="opacity-60">자식 세션</span>
        <span className="font-medium text-indigo-200">{name || '(이름 확인 중)'}</span>
        {child && <span className="font-mono text-[10px] opacity-50">{shortId(child.id)}</span>}
        {tool.args?.wait && <span className="opacity-60">· 끝날 때까지 기다림</span>}
      </div>
    );
  }
  return null;
};

export const SESSION_TOOL_NAMES = new Set(['session_send', 'session_wait', 'session_spawn']);

export const ParentInstructionLabel: React.FC<{ msg: ChatMessage }> = ({ msg }) => {
  const nameOf = useContext(SessionNameContext);
  const name = (msg.from && nameOf(msg.from)) || msg.fromName;
  return (
    <div className="flex items-center gap-1.5 text-[10.5px] text-indigo-200/80">
      <GitBranch className="w-3 h-3" />
      오케스트레이터 지시{name ? ` · ${name}` : ''}
    </div>
  );
};

/** One-line plain-text excerpt of a markdown report. */
export function plainExcerpt(text: string, max = 80): string {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[`*_#>|]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
