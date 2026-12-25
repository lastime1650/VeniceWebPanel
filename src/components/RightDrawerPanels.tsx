import React, { useCallback, useEffect, useState } from 'react';
import {
  RotateCcw,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Play,
  Square,
  Trash2,
  Server,
  Bug,
  CheckCircle2,
  History,
} from 'lucide-react';
import { api } from '../api';
import type { BackgroundProcessInfo, CheckpointSummary } from '../types';
import { DiffBlock } from './MarkdownRenderer';
import { useContextMenu } from './ContextMenu';
// 글래스 UI 판: 새로고침·롤백·실행·AI 디버깅 = 유리 버튼, 입력 = GlassInput, 폴더 선택 = GlassSelect (목록·로그는 평범한 줄)
import { GlassButton } from './liquid-glass/glass-button';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassSelect } from './liquid-glass/glass-select';

// =========================================================================
// 1. AGENT CHECKPOINTS & UNIFIED DIFF ROLLBACK PANEL
// =========================================================================
export const CheckpointsPanel: React.FC<{
  sessionId: string | null;
  refreshTrigger: number;
  onRolledBack: () => void;
}> = ({ sessionId, refreshTrigger, onRolledBack }) => {
  const { showToast, askConfirm } = useContextMenu();
  const [checkpoints, setCheckpoints] = useState<CheckpointSummary[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [rollingId, setRollingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!sessionId) {
      setCheckpoints([]);
      return;
    }
    try {
      const list = await api.getCheckpoints(sessionId);
      setCheckpoints(list);
      if (list.length > 0 && !expandedId) setExpandedId(list[0].id);
    } catch {}
  }, [sessionId]);

  useEffect(() => {
    load();
  }, [load, refreshTrigger]);

  const handleRollback = async (cp: CheckpointSummary) => {
    if (!sessionId) return;
    const ok = await askConfirm({
      title: '체크포인트 롤백',
      message: `"${cp.label}" 턴 직전 상태로 복원할까요?\n이 시점부터 추적한 변경을 되돌립니다. 별도 변경이 있으면 중단합니다. 셸이 만든 변경 중 추적되지 않은 파일은 그대로 남습니다.`,
      confirmText: '롤백 실행',
      danger: true,
    });
    if (!ok) return;
    setRollingId(cp.id);
    try {
      const res = await api.rollbackCheckpoint(sessionId, cp.id);
      await load();
      if (res.restoredFiles.length) onRolledBack();
      if (!res.complete || res.conflicts?.length) {
        const reason = res.conflicts?.slice(0, 3).join(' · ') || '복원 결과를 확인할 수 없습니다.';
        showToast(`복원 중단 · ${res.restoredFiles.length}개 처리 · ${reason}`, 'error');
        return;
      }
      showToast(`추적한 항목 ${res.restoredFiles.length}개를 복원했습니다.`, 'success');
    } catch (err: any) {
      showToast(`롤백 실패: ${err.message}`, 'error');
    } finally {
      setRollingId(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#090b10]">
      <div className="px-3 py-2 border-b border-white/[0.07] bg-[#0e111b] flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-200 flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-indigo-400" />
          Checkpoints ({checkpoints.length})
        </span>
        <GlassButton
          size="sm"
          aria-label="새로고침"
          title="새로고침"
          icon={<RefreshCw />}
          className="w-8 !px-0"
          onClick={() => {
            void load();
          }}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
        {!sessionId || checkpoints.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 px-4 leading-relaxed">
            에이전트가 파일을 생성·수정·삭제할 때마다 턴 직전 스냅샷이 자동으로 저장됩니다. 문제가 생기면 버튼 하나로 원클릭 롤백할 수 있습니다.
          </div>
        ) : (
          checkpoints.map((cp) => {
            const isOpen = expandedId === cp.id;
            return (
              <div
                key={cp.id}
                className="rounded-2xl bg-[#11141e] border border-white/[0.09] overflow-hidden"
              >
                <div className="p-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : cp.id)}
                    aria-expanded={isOpen}
                    className="flex items-start gap-1.5 min-w-0 flex-1 text-left cursor-pointer -m-1 p-1 rounded-xl hover:bg-[#292a33]/45 transition-colors"
                  >
                    {isOpen ? (
                      <ChevronDown aria-hidden className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                    ) : (
                      <ChevronRight aria-hidden className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100 truncate">{cp.label}</div>
                      <div className="text-[10px] font-mono text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                        <span>{cp.fileCount}개 항목</span>
                        {cp.legacy && !cp.restoredAt && <span className="text-amber-300">이전 형식 · 변경 후 해시가 없어 확인만 가능</span>}
                        {cp.incompleteShell && <span className="text-amber-300">셸 변경은 추적한 파일만 복원</span>}
                        <span>{new Date(cp.createdAt).toLocaleTimeString()}</span>
                        {cp.restoredAt && (
                          <span className="text-emerald-400 inline-flex items-center gap-0.5">
                            <CheckCircle2 className="w-2.5 h-2.5" /> 복원됨
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    disabled={!!rollingId || !!cp.legacy || !!cp.restoredAt}
                    onClick={() => {
                      void handleRollback(cp);
                    }}
                    iconPosition="start"
                    icon={<RotateCcw />}
                    className="bg-[#483416] text-amber-100"
                  >
                    {rollingId === cp.id ? '...' : '롤백'}
                  </GlassButton>
                </div>

                {isOpen && (
                  <div className="border-t border-white/[0.06] p-2 space-y-2 bg-[#0a0c12]">
                    {cp.files.map((f, i) => (
                      <div key={i} className="space-y-1">
                        <div className="flex items-center justify-between gap-1 text-[11px] font-mono">
                          <span className="text-sky-300 truncate flex items-center gap-1">
                            <FileCode2 className="w-3 h-3 shrink-0" />
                            [{f.workspaceName}] {f.relativePath}
                          </span>
                          <span className="text-[10px] text-slate-500 shrink-0">
                            {!f.existed ? 'created' : !f.afterExists ? 'deleted' : 'modified'}
                          </span>
                        </div>
                        {f.diff && <DiffBlock diff={f.diff} />}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

// =========================================================================
// 2. BACKGROUND PROCESS / DEV SERVER MANAGER PANEL (Live SSE Logs)
// =========================================================================
export const ProcessesPanel: React.FC<{
  workspaces: string[];
  defaultWorkspace: string;
  onSendPrompt?: (prompt: string) => void;
}> = ({ workspaces, defaultWorkspace, onSendPrompt }) => {
  const { showToast } = useContextMenu();
  const [processes, setProcesses] = useState<BackgroundProcessInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [logs, setLogs] = useState<Array<{ time: string; stream: 'stdout' | 'stderr'; text: string }>>([]);
  const [nameInput, setNameInput] = useState('');
  const [cmdInput, setCmdInput] = useState('');
  const [targetWs, setTargetWs] = useState(defaultWorkspace);

  useEffect(() => {
    setTargetWs(defaultWorkspace);
  }, [defaultWorkspace]);

  // Real-time SSE subscription for processes + logs
  useEffect(() => {
    const es = new EventSource('/api/processes/stream');
    es.addEventListener('list', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as { processes: BackgroundProcessInfo[] };
        setProcesses(data.processes || []);
      } catch {}
    });
    es.addEventListener('log', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          id: string;
          entry: { time: string; stream: 'stdout' | 'stderr'; text: string };
        };
        setSelectedId((curr) => {
          if (curr === data.id) {
            setLogs((prev) => [...prev.slice(-240), data.entry]);
          }
          return curr;
        });
      } catch {}
    });
    return () => es.close();
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setLogs([]);
      return;
    }
    api
      .getProcessLogs(selectedId, 180)
      .then((res) => setLogs(res.logs || []))
      .catch(() => {});
  }, [selectedId]);

  const selectedProc = processes.find((p) => p.id === selectedId) || null;

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdInput.trim()) return;
    try {
      const res = await api.startProcess({
        name: nameInput.trim() || cmdInput.trim().slice(0, 28),
        command: cmdInput.trim(),
        workspace: targetWs,
      });
      setNameInput('');
      setCmdInput('');
      setSelectedId(res.process.id);
      showToast(`백그라운드 서버 "${res.process.name}" 시작됨`, 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#090b10]">
      {/* Start New Background Server Form */}
      <form onSubmit={handleStart} className="p-3 border-b border-white/[0.07] bg-[#0e111b] space-y-2.5 shrink-0">
        <div className="flex items-center gap-1.5">
          <Server className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="text-[11px] font-semibold text-slate-200">백그라운드 서버 · 프로세스 실행</span>
        </div>
        <GlassInput
          size="sm"
          value={nameInput}
          onValueChange={(v: string) => setNameInput(v)}
          placeholder="이름 (예: Vite Dev)"
          aria-label="프로세스 이름"
          clearLabel="지우기"
          className="w-full"
        />
        {workspaces.length > 1 && (
          <GlassSelect
            label={<span className="sr-only">작업 폴더</span>}
            value={targetWs}
            onValueChange={(v) => {
              if (v) setTargetWs(v);
            }}
            options={workspaces.map((ws) => ({
              value: ws,
              label: <span className="font-mono text-[13px] text-sky-300 truncate">{ws.split(/[\\/]/).filter(Boolean).pop() || ws}</span>,
            }))}
            className="w-full !gap-0"
          />
        )}
        <div className="flex items-center gap-2">
          <GlassInput
            size="sm"
            value={cmdInput}
            onValueChange={(v: string) => setCmdInput(v)}
            placeholder="예: npm.cmd run dev / python -m http.server 8000"
            aria-label="실행할 명령"
            clearLabel="지우기"
            inputClassName="font-mono"
            className="w-auto min-w-0 !flex-1"
          />
          <GlassButton
            type="submit"
            size="sm"
            material="tinted"
            disabled={!cmdInput.trim()}
            iconPosition="start"
            icon={<Play />}
            className="bg-emerald-600 text-white"
          >
            실행
          </GlassButton>
        </div>
      </form>

      {/* Process List */}
      <div className="max-h-44 overflow-y-auto p-2 space-y-1.5 border-b border-white/[0.07] shrink-0">
        {processes.length === 0 ? (
          <div className="py-4 text-center text-[11px] text-slate-500">
            실행 중인 백그라운드 프로세스가 없습니다.
          </div>
        ) : (
          processes.map((p) => (
            <div
              key={p.id}
              onClick={() => setSelectedId(p.id)}
              className={`p-2 rounded-xl border cursor-pointer transition flex items-center justify-between gap-2 ${
                selectedId === p.id
                  ? 'bg-indigo-500/18 border-indigo-400/35'
                  : 'bg-[#11141e] border-white/[0.07] hover:bg-[#33353d]/45'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      p.status === 'running'
                        ? 'bg-emerald-400 animate-pulse'
                        : p.status === 'error'
                        ? 'bg-rose-400'
                        : 'bg-slate-500'
                    }`}
                  />
                  <span className="sr-only">
                    {p.status === 'running' ? '실행 중' : p.status === 'error' ? '오류' : p.status === 'exited' ? `종료됨${p.exitCode != null ? ` (코드 ${p.exitCode})` : ''}` : '중지됨'}:
                  </span>
                  <span className="text-xs font-medium text-slate-100 truncate">{p.name}</span>
                  <span className="text-[10px] font-mono text-slate-500">[{p.workspaceName}]</span>
                </div>
                <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">{p.command}</div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {p.status === 'running' ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      api.stopProcess(p.id).catch(() => {});
                    }}
                    className="inline-flex items-center justify-center min-w-6 min-h-6 p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 cursor-pointer"
                    title="중지"
                    aria-label={`${p.name} 중지`}
                  >
                    <Square aria-hidden className="w-3 h-3 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const res = await api.restartProcess(p.id).catch(() => null);
                      if (res?.process) setSelectedId(res.process.id);
                    }}
                    className="p-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 cursor-pointer"
                    title="재시작"
                    aria-label="재시작"
                  >
                    <RefreshCw className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    api.removeProcess(p.id).catch(() => {});
                    if (selectedId === p.id) setSelectedId(null);
                  }}
                  className="p-1.5 rounded-lg hover:bg-[#383a42]/45 text-slate-500 hover:text-rose-300 cursor-pointer"
                  title="목록에서 삭제"
                  aria-label="목록에서 삭제"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Live Tail Log Viewer */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="px-3 py-1.5 min-h-[44px] border-b border-white/[0.06] bg-[#0b0e17] flex items-center justify-between gap-2 text-[10.5px]">
          <span className="font-mono text-slate-400 truncate">
            {selectedProc ? `LIVE LOG: ${selectedProc.name} (PID ${selectedProc.pid ?? '-'})` : '프로세스를 선택하면 실시간 로그가 표시됩니다'}
          </span>
          {selectedProc && onSendPrompt && logs.length > 0 && (
            <GlassButton
              size="sm"
              material="tinted"
              iconPosition="start"
              icon={<Bug />}
              className="bg-[#282a5a] text-indigo-100"
              onClick={() => {
                const dump = logs
                  .slice(-45)
                  .map((l) => `[${l.stream}] ${l.text}`)
                  .join('\n');
                onSendPrompt(
                  `백그라운드 프로세스 "${selectedProc.name}" (\`${selectedProc.command}\`)의 실시간 로그를 분석하고 에러가 있으면 수정해줘:\n\`\`\`\n${dump}\n\`\`\``
                );
              }}
            >
              AI 디버깅
            </GlassButton>
          )}
        </div>
        <div className="flex-1 overflow-y-auto p-2.5 font-mono text-[11px] space-y-0.5 bg-[#06070b]">
          {logs.length === 0 ? (
            <div className="text-slate-600 py-4 text-center">로그 출력 대기 중...</div>
          ) : (
            logs.map((l, i) => (
              <div
                key={i}
                className={
                  l.stream === 'stderr' ? 'text-rose-300 whitespace-pre-wrap break-all' : 'text-slate-300 whitespace-pre-wrap break-all'
                }
              >
                {l.text}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
