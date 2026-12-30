import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  GitBranch,
  RefreshCw,
  Plus,
  Minus,
  Check,
  Sparkles,
  Upload,
  Download,
  Archive,
  RotateCcw,
  Loader2,
  GitCommit,
  FileCode2,
} from 'lucide-react';
import { api } from '../api';
import type { DetailedGitStatus } from '../types';
import { DiffBlock } from './MarkdownRenderer';
import { useContextMenu } from './ContextMenu';
// 글래스 UI 판: 도구 버튼 = 유리 버튼/버튼 묶음, 선택 = GlassSelect, 커밋 메시지 = 젖빛 textarea (여러 줄) (파일 목록·Diff 는 평범한 줄)
import { GlassButton } from './liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem } from './liquid-glass/glass-button-group';
import { GlassSelect } from './liquid-glass/glass-select';

interface GitPanelProps {
  workspaces: string[];
  defaultWorkspace: string;
  modelId?: string;
  onChanged?: () => void;
}

export const GitPanel: React.FC<GitPanelProps> = ({
  workspaces,
  defaultWorkspace,
  modelId,
  onChanged,
}) => {
  const { showToast, askConfirm, askInput } = useContextMenu();
  const [targetWs, setTargetWs] = useState(defaultWorkspace);
  const [status, setStatus] = useState<DetailedGitStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedDiff, setSelectedDiff] = useState<{ path: string; staged: boolean; diff: string } | null>(null);
  const [commitMsg, setCommitMsg] = useState('');
  const [generatingMsg, setGeneratingMsg] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setTargetWs(defaultWorkspace);
  }, [defaultWorkspace]);

  // An answer for a folder that is no longer the one shown is dropped
  const wsRef = useRef(targetWs);
  wsRef.current = targetWs;
  const showStatus = (ws: string, st: DetailedGitStatus) => {
    if (wsRef.current === ws) setStatus(st);
  };
  /** One Git action from a button: shows the new state, or says why it did not work. */
  const act = async (work: (ws: string) => Promise<DetailedGitStatus>) => {
    const ws = targetWs;
    try {
      showStatus(ws, await work(ws));
      return true;
    } catch (err: any) {
      showToast(`Git 작업 실패: ${err.message}`, 'error');
      return false;
    }
  };

  const loadStatus = useCallback(async () => {
    if (!targetWs) return;
    setLoading(true);
    try {
      showStatus(targetWs, await api.getDetailedGitStatus(targetWs));
    } catch (err: any) {
      if (wsRef.current === targetWs) showToast(`Git 상태 조회 실패: ${err.message}`, 'error');
    } finally {
      if (wsRef.current === targetWs) setLoading(false);
    }
  }, [targetWs]);

  useEffect(() => {
    // Nothing of the previous folder stays on screen: its buttons would act on this one
    setStatus(null);
    setSelectedDiff(null);
    loadStatus();
  }, [loadStatus]);

  const openDiff = async (filePath: string, staged: boolean) => {
    try {
      const ws = targetWs;
      const res = await api.getGitFileDiff(ws, filePath, staged);
      if (wsRef.current !== ws) return;
      setSelectedDiff({ path: filePath, staged, diff: res.diff || '(변경 Diff 없음)' });
    } catch (err: any) {
      showToast(`Diff 조회 실패: ${err.message}`, 'error');
    }
  };

  const handleAiCommitMsg = async () => {
    setGeneratingMsg(true);
    try {
      const ws = targetWs;
      const res = await api.generateAiCommitMessage(ws, modelId);
      if (wsRef.current !== ws) return;
      setCommitMsg(res.message);
      showToast('AI 커밋 메시지를 생성했습니다.', 'success');
    } catch (err: any) {
      showToast(`생성 실패: ${err.message}`, 'error');
    } finally {
      setGeneratingMsg(false);
    }
  };

  const handleCommit = async () => {
    if (!commitMsg.trim()) return;
    setBusyAction('commit');
    try {
      if ((status?.staged.length || 0) === 0 && ((status?.unstaged.length || 0) + (status?.untracked.length || 0)) > 0) {
        await api.stageGitFiles(targetWs, []);
      }
      const ws = targetWs;
      const message = commitMsg;
      const res = await api.commitGitChanges(ws, message.trim());
      showStatus(ws, res.status);
      setCommitMsg((prev) => (prev === message ? '' : prev));
      setSelectedDiff(null);
      onChanged?.();
      showToast('Git 커밋을 완료했습니다.', 'success');
    } catch (err: any) {
      showToast(`커밋 실패: ${err.message}`, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleNewBranch = async () => {
    const name = await askInput({
      title: '새 Git 브랜치 생성',
      label: '브랜치 이름 (예: feat/new-ui)',
      placeholder: 'feat/...',
      confirmText: '생성 및 전환',
    });
    if (!name) return;
    setBusyAction('branch');
    try {
      const res = await api.checkoutGitBranch(targetWs, name, true);
      showStatus(targetWs, res.status);
      onChanged?.();
      showToast(`"${name}" 브랜치로 전환했습니다.`, 'success');
    } catch (err: any) {
      showToast(`브랜치 생성 실패: ${err.message}`, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#090b10]">
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-white/[0.08] bg-[#0e111b] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
            <GitBranch className="w-3.5 h-3.5 text-emerald-400" /> Git Workflow
          </span>
          <GlassButton
            size="sm"
            aria-label="새로고침"
            title="새로고침"
            icon={<RefreshCw className={loading ? 'animate-spin' : ''} />}
            className="w-8 !px-0"
            onClick={() => {
              void loadStatus();
            }}
          />
        </div>

        {workspaces.length > 1 && (
          <GlassSelect
            label={<span className="sr-only">작업 폴더</span>}
            value={targetWs}
            onValueChange={(v) => {
              if (v) setTargetWs(v);
            }}
            options={workspaces.map((w) => ({
              value: w,
              label: <span className="font-mono text-[13px] text-sky-300 truncate">{w.split(/[\\/]/).filter(Boolean).pop() || w}</span>,
            }))}
            className="w-full !gap-0"
          />
        )}

        {status?.isRepo && (
          <div className="space-y-3">
            <GlassSelect
              label={<span className="sr-only">브랜치</span>}
              placeholder="브랜치"
              value={status.branch || null}
              options={status.branches.map((b) => ({
                value: b.name,
                label: <span className="font-mono text-[13px] text-emerald-300 truncate">{b.name}</span>,
              }))}
              className="w-full !gap-0"
              onValueChange={async (next) => {
                const br = next || '';
                if (!br || br === status.branch) return;
                setBusyAction('branch');
                try {
                  const res = await api.checkoutGitBranch(targetWs, br, false);
                  showStatus(targetWs, res.status);
                  onChanged?.();
                  showToast(`브랜치 "${br}" 전환 완료`, 'success');
                } catch (err: any) {
                  showToast(err.message, 'error');
                } finally {
                  setBusyAction(null);
                }
              }}
            />
            <GlassButtonGroup size="sm" material="clear" aria-label="Git 동작">
              <GlassButtonGroupItem
                onClick={handleNewBranch}
                title="새 브랜치"
              >
                <Plus /> 브랜치
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                disabled={Boolean(busyAction)}
                aria-label="Pull (원격 변경 가져오기)"
                onClick={async () => {
                  setBusyAction('pull');
                  try {
                    const r = await api.pullGitChanges(targetWs);
                    showStatus(targetWs, r.status);
                    onChanged?.();
                    showToast(r.output || 'Pull 완료', 'success');
                  } catch (err: any) {
                    showToast(`Pull 실패: ${err.message}`, 'error');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="px-0"
                title={`Pull (behind ${status.behind})`}
              >
                <Download />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                disabled={Boolean(busyAction)}
                onClick={async () => {
                  setBusyAction('push');
                  try {
                    const r = await api.pushGitChanges(targetWs);
                    showStatus(targetWs, r.status);
                    showToast(r.output || 'Push 완료', 'success');
                  } catch (err: any) {
                    showToast(`Push 실패: ${err.message}`, 'error');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="text-sky-200"
                title={`Push (ahead ${status.ahead})`}
              >
                <Upload /> Push{status.ahead > 0 ? ` (${status.ahead})` : ''}
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                disabled={Boolean(busyAction)}
                aria-label="Stash (변경 임시 저장 / 복원)"
                onClick={async () => {
                  setBusyAction('stash');
                  try {
                    const action = (status.staged.length + status.unstaged.length + status.untracked.length) > 0 ? 'push' : 'pop';
                    const r = await api.stashGitChanges(targetWs, action);
                    showStatus(targetWs, r.status);
                    onChanged?.();
                    showToast(`git stash ${action} 완료`, 'info');
                  } catch (err: any) {
                    showToast(err.message, 'error');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="px-0"
                title="변경사항 Stash 저장 / 복원(Pop)"
              >
                <Archive />
              </GlassButtonGroupItem>
            </GlassButtonGroup>
          </div>
        )}
      </div>

      {!status?.isRepo ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-slate-500">
          <GitBranch className="w-7 h-7 opacity-35 mb-2" />
          {status ? '선택한 작업 폴더는 Git 저장소가 아닙니다.' : loading ? 'Git 상태를 읽는 중...' : 'Git 상태를 읽지 못했습니다. 새로고침을 눌러 주세요.'}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
          {/* Commit Box */}
          <div className="p-3 rounded-2xl bg-[#111522] border border-white/[0.09] space-y-3">
            {/* 여러 줄 커밋 메시지 (본문 포함) — 원본처럼 textarea, 젖빛으로 */}
            <textarea
              rows={2}
              value={commitMsg}
              onChange={(e) => setCommitMsg(e.target.value)}
              placeholder="커밋 메시지를 입력하거나 AI로 자동 생성하세요..."
              aria-label="커밋 메시지"
              className="w-full px-3 py-2 rounded-2xl bg-[#23252e]/45 backdrop-blur-md border border-white/10 focus:border-[#3291FF]/60 text-xs text-slate-100 placeholder:text-slate-500 outline-none resize-y min-h-[44px]"
            />
            <div className="flex items-center gap-2">
              <GlassButton
                disabled={generatingMsg}
                onClick={() => {
                  void handleAiCommitMsg();
                }}
                iconPosition="start"
                icon={generatingMsg ? <Loader2 className="animate-spin" /> : <Sparkles />}
                material="tinted"
                className="flex-1 bg-[#232650] text-indigo-100"
              >
                AI 메시지
              </GlassButton>
              <GlassButton
                disabled={!commitMsg.trim() || busyAction === 'commit'}
                onClick={() => {
                  void handleCommit();
                }}
                iconPosition="start"
                icon={<Check />}
                material="tinted"
                className="flex-1 bg-emerald-600 text-white"
              >
                {busyAction === 'commit' ? '커밋 중...' : 'Commit'}
              </GlassButton>
            </div>
          </div>

          {/* Staged Changes */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-300 px-1 mb-1">
              <span>Staged ({status.staged.length})</span>
              {status.staged.length > 0 && (
                <button
                  type="button"
                  onClick={() => act((ws) => api.unstageGitFiles(ws, []))}
                  className="px-2 py-0.5 rounded-full text-[10px] text-slate-400 hover:text-white hover:bg-[#33353d]/45 cursor-pointer transition-colors"
                >
                  전체 해제
                </button>
              )}
            </div>
            {status.staged.length === 0 ? (
              <div className="text-[11px] text-slate-600 px-1">스테이징된 파일 없음</div>
            ) : (
              <div className="space-y-1">
                {status.staged.map((f) => (
                  <div
                    key={`st-${f.path}`}
                    className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-emerald-500/[0.07] border border-emerald-500/20 hover:bg-emerald-500/[0.12] text-xs transition-colors"
                  >
                    <span className="font-mono text-[10px] text-emerald-300 w-4 shrink-0">{f.code}</span>
                    <button
                      type="button"
                      onClick={() => openDiff(f.path, true)}
                      className="flex-1 text-left font-mono text-[11px] text-slate-200 truncate hover:underline cursor-pointer"
                    >
                      {f.path}
                    </button>
                    <button
                      type="button"
                      onClick={() => act((ws) => api.unstageGitFiles(ws, [f.path]))}
                      className="p-1 rounded-lg hover:bg-[#383a42]/45 text-slate-400 hover:text-white cursor-pointer"
                      title="Unstage"
                      aria-label="스테이징 해제"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Unstaged + Untracked */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-amber-300 px-1 mb-1">
              <span>Changes ({status.unstaged.length + status.untracked.length})</span>
              {status.unstaged.length + status.untracked.length > 0 && (
                <button
                  type="button"
                  onClick={() => act((ws) => api.stageGitFiles(ws, []))}
                  className="px-2 py-0.5 rounded-full text-[10px] text-indigo-300 hover:text-indigo-200 hover:bg-[#33353d]/45 cursor-pointer transition-colors"
                >
                  + 전체 Stage
                </button>
              )}
            </div>
            {status.unstaged.length + status.untracked.length === 0 ? (
              <div className="text-[11px] text-slate-600 px-1">작업 트리가 깨끗합니다.</div>
            ) : (
              <div className="space-y-1">
                {[...status.unstaged, ...status.untracked].map((f) => (
                  <div
                    key={`un-${f.path}`}
                    className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-[#1e2029]/45 border border-white/[0.07] hover:bg-[#33353d]/45 text-xs transition-colors"
                  >
                    <span className="font-mono text-[10px] text-amber-300 w-4 shrink-0">{f.code}</span>
                    <button
                      type="button"
                      onClick={() => openDiff(f.path, false)}
                      className="flex-1 text-left font-mono text-[11px] text-slate-200 truncate hover:underline cursor-pointer"
                    >
                      {f.path}
                    </button>
                    <button
                      type="button"
                      onClick={() => act((ws) => api.stageGitFiles(ws, [f.path]))}
                      className="p-1 rounded-lg hover:bg-emerald-500/20 text-emerald-300 cursor-pointer"
                      title="Stage"
                      aria-label="스테이징"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    {f.code !== '??' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await askConfirm({
                            title: '변경사항 되돌리기',
                            message: `"${f.path}"의 커밋되지 않은 변경사항을 모두 폐기할까요?`,
                            confirmText: '폐기',
                            danger: true,
                          });
                          if (!ok) return;
                          if (await act((ws) => api.discardGitFile(ws, f.path))) onChanged?.();
                        }}
                        className="p-1 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-300 cursor-pointer"
                        title="변경 폐기 (checkout --)"
                        aria-label="변경 폐기"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Inline File Diff */}
          {selectedDiff && (
            <div className="space-y-1">
              <div className="text-[11px] font-mono text-sky-300 flex items-center gap-1.5 px-1">
                <FileCode2 className="w-3 h-3" />
                <span className="truncate">{selectedDiff.path}</span>
                <span className="text-[10px] text-slate-500">({selectedDiff.staged ? 'staged' : 'working'})</span>
              </div>
              <DiffBlock diff={selectedDiff.diff} />
            </div>
          )}

          {/* Recent Commits */}
          {status.recentCommits.length > 0 && (
            <div className="pt-1 border-t border-white/[0.06] space-y-1">
              <div className="text-[10.5px] font-semibold text-slate-400 px-1 flex items-center gap-1">
                <GitCommit className="w-3 h-3" /> 최근 커밋
              </div>
              {status.recentCommits.slice(0, 5).map((c) => (
                <div key={c.hash} className="px-2 py-1 rounded-xl bg-[#191b24]/45 hover:bg-[#2e3038]/45 text-[11px] transition-colors">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] text-indigo-300 shrink-0">{c.hash}</span>
                    <span className="text-slate-200 truncate">{c.subject}</span>
                  </div>
                  <div className="text-[9.5px] text-slate-500">{c.author} · {c.relTime}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
