// 작업 백그라운드: 세션이 아니라 명령으로 띄운 병렬 작업(에이전트의 bg_start, 개발 서버 패널)을 조회하고 중지한다.
// 서버 목록은 /api/processes/stream(SSE)으로 늘 최신이다. 사용자가 멈춘 작업은 그 작업을 띄운 세션의
// 모델에게 알려진다: 실행 중인 턴이면 바로 그 턴에, 아니면 다음 턴 첫 요청에 (server/processes.js).
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Square, TerminalSquare } from 'lucide-react';
import { GlassPopover, GlassPopoverContent, GlassPopoverTrigger } from './liquid-glass/glass-popover';
import { api } from '../api';
import type { BackgroundProcessInfo } from '../types';

type Log = NonNullable<BackgroundProcessInfo['logs']>[number];

const STATUS: Record<BackgroundProcessInfo['status'], { label: string; cls: string }> = {
  running: { label: '실행 중', cls: 'text-sky-300' },
  stopped: { label: '중지됨', cls: 'text-slate-400' },
  exited: { label: '완료', cls: 'text-emerald-300' },
  error: { label: '오류로 끝남', cls: 'text-rose-300' },
};

function elapsed(p: BackgroundProcessInfo, now: number): string {
  const start = Date.parse(p.startedAt);
  const end = p.endedAt ? Date.parse(p.endedAt) : now;
  if (!Number.isFinite(start)) return '';
  const s = Math.max(0, Math.round((end - start) / 1000));
  if (s < 60) return `${s}초`;
  if (s < 3600) return `${Math.floor(s / 60)}분 ${s % 60}초`;
  return `${Math.floor(s / 3600)}시간 ${Math.floor((s % 3600) / 60)}분`;
}

/** Live list of command tasks from the server (shared by the button and its panel). */
export function useCommandTasks(): { tasks: BackgroundProcessInfo[]; connected: boolean } {
  const [tasks, setTasks] = useState<BackgroundProcessInfo[]>([]);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const es = new EventSource('/api/processes/stream');
    es.addEventListener('list', (evt) => {
      try {
        setTasks((JSON.parse((evt as MessageEvent).data) as { processes: BackgroundProcessInfo[] }).processes || []);
        setConnected(true);
      } catch {}
    });
    es.onerror = () => setConnected(false);
    return () => es.close();
  }, []);
  return { tasks, connected };
}

export const CommandTasksButton: React.FC<{
  /** Name of the session that started a task, when the page knows it */
  sessionName: (id: string) => string | undefined;
  activeSessionId?: string | null;
  onToast: (text: string, kind: 'success' | 'error' | 'info') => void;
}> = ({ sessionName, activeSessionId, onToast }) => {
  const { tasks, connected } = useCommandTasks();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [logs, setLogs] = useState<Record<string, Log[]>>({});
  const [stopping, setStopping] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const running = tasks.filter((t) => t.status === 'running');

  // Elapsed times tick while the panel is open
  useEffect(() => {
    if (!open) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [open]);

  // Tasks of the session on screen first, then the newest
  const ordered = useMemo(
    () => [...tasks].sort((a, b) =>
      Number(b.status === 'running') - Number(a.status === 'running') ||
      Number(b.ownerSessionId === activeSessionId) - Number(a.ownerSessionId === activeSessionId) ||
      String(b.startedAt).localeCompare(String(a.startedAt))),
    [tasks, activeSessionId]
  );

  const loadLogs = async (id: string) => {
    try {
      const info = await api.getProcessLogs(id, 40);
      setLogs((prev) => ({ ...prev, [id]: info.logs || [] }));
    } catch (err: any) {
      onToast(err?.message || '로그를 불러오지 못했습니다.', 'error');
    }
  };
  const toggle = (id: string) => {
    const next = expanded === id ? null : id;
    setExpanded(next);
    if (next) void loadLogs(next);
  };
  const stop = async (p: BackgroundProcessInfo) => {
    setStopping(p.id);
    try {
      const res = await api.stopProcess(p.id);
      const owner = p.ownerSessionId ? sessionName(p.ownerSessionId) || p.ownerSessionId.slice(0, 8) : '';
      onToast(
        !p.ownerSessionId ? `"${p.name}"을(를) 중지했어요.`
          : res.notified ? `"${p.name}"을(를) 중지하고, 실행 중인 "${owner}" 세션에 바로 알렸어요.`
          : `"${p.name}"을(를) 중지했어요. "${owner}" 세션은 다음 요청 때 알게 돼요.`,
        'success'
      );
    } catch (err: any) {
      onToast(err?.message || '작업을 중지하지 못했습니다.', 'error');
    } finally {
      setStopping(null);
    }
  };

  return (
    <GlassPopover open={open} onOpenChange={(o) => setOpen(o)}>
      <GlassPopoverTrigger
        className="!h-8 !px-3 !gap-1.5 !text-[11.5px] font-semibold"
        title={connected ? '작업 백그라운드 · 명령으로 띄운 병렬 작업 조회·중지' : '작업 목록 연결 끊김 (재연결 중)'}
      >
        {running.length > 0 ? <Loader2 className="animate-spin text-amber-300" /> : <TerminalSquare />}
        {`작업 백그라운드${running.length > 0 ? ` ${running.length}` : ''}`}
        {!connected && <span className="w-1.5 h-1.5 rounded-full bg-rose-400" title="연결 끊김" />}
      </GlassPopoverTrigger>
      <GlassPopoverContent over="edge" side="bottom" align="end" aria-label="작업 백그라운드"
        className="!w-[400px] max-w-[calc(100vw-16px)] !p-2 !text-[13px]">
        <div className="max-h-[min(70vh,560px)] overflow-y-auto overscroll-contain">
          <div className="flex items-center justify-between px-2 pt-1 pb-1">
            <span className="text-[12px] font-semibold">작업 백그라운드</span>
            <span className="text-[10.5px] opacity-55">실행 {running.length} · 전체 {tasks.length}</span>
          </div>
          <p className="px-2 pb-2 text-[10.5px] opacity-55">
            명령으로 띄운 병렬 작업이에요. 중지하면 그 작업을 띄운 세션의 모델에게 알려요.
          </p>
          {tasks.length === 0 && (
            <div className="px-2 py-6 text-center text-[11.5px] opacity-55">실행 중이거나 최근에 끝난 작업이 없습니다.</div>
          )}
          {ordered.map((p) => {
            const st = STATUS[p.status] || STATUS.stopped;
            const owner = p.ownerSessionId ? sessionName(p.ownerSessionId) || p.ownerSessionId.slice(0, 8) : '';
            const mine = p.ownerSessionId && p.ownerSessionId === activeSessionId;
            const isOpen = expanded === p.id;
            return (
              <div key={p.id} className={`rounded-xl px-2 py-1.5 ${mine ? 'bg-indigo-500/[0.07]' : ''} hover:bg-[#33353d]/45 transition-colors`}>
                <div className="flex items-start gap-2">
                  <button type="button" onClick={() => toggle(p.id)} aria-expanded={isOpen}
                    aria-label={`${p.name} 로그 ${isOpen ? '접기' : '펼치기'}`}
                    className="mt-0.5 min-w-6 min-h-6 inline-flex items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer">
                    {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate text-[12px] text-slate-100">{p.name}</span>
                      <span className={`shrink-0 text-[10.5px] ${st.cls}`}>{st.label}{p.stoppedBy === 'user' ? ' (내가 중지)' : p.stoppedBy === 'agent' ? ' (모델이 중지)' : ''}</span>
                    </div>
                    <div className="truncate font-mono text-[10.5px] text-slate-400" title={p.command}>{p.command}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px] opacity-60">
                      <span>{elapsed(p, now)}</span>
                      {owner ? <span>세션 {owner}</span> : <span>직접 실행</span>}
                      {p.workspaceName ? <span>{p.workspaceName}</span> : null}
                      {p.errorCount > 0 ? <span className="text-rose-300">오류 줄 {p.errorCount}</span> : null}
                      {p.status !== 'running' && p.exitCode !== null ? <span>종료 코드 {p.exitCode}</span> : null}
                    </div>
                  </div>
                  {p.status === 'running' && (
                    <button type="button" onClick={() => void stop(p)} disabled={stopping === p.id}
                      className="inline-flex items-center gap-1 min-h-6 px-2 py-0.5 rounded-lg text-[10.5px] font-semibold text-rose-300 hover:bg-rose-500/15 cursor-pointer disabled:opacity-50 transition-colors"
                      aria-label={`${p.name} 중지`}>
                      {stopping === p.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Square className="w-3 h-3" />}
                      중지
                    </button>
                  )}
                </div>
                {isOpen && (
                  <pre className="mt-1.5 ml-8 max-h-48 overflow-auto rounded-lg bg-black/40 p-2 font-mono text-[10.5px] leading-snug whitespace-pre-wrap break-all text-slate-300">
                    {(logs[p.id] || []).length
                      ? (logs[p.id] || []).map((l) => (l.stream === 'stderr' ? '! ' : '') + l.text).join('\n')
                      : '(출력 없음)'}
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      </GlassPopoverContent>
    </GlassPopover>
  );
};
