import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Terminal,
  Plus,
  Square,
  Eraser,
  Bug,
  Send,
  Trash2,
  CornerDownLeft,
} from 'lucide-react';
import { api } from '../api';
import type { TerminalSessionInfo } from '../types';
import { useContextMenu } from './ContextMenu';
// 글래스 UI 판: 세션 고르기 = 렌즈가 오가는 GlassTabs, 도구·빠른 명령 = 유리 버튼 묶음, 입력 = GlassInput (출력은 평범한 글)
import { GlassButton } from './liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem } from './liquid-glass/glass-button-group';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassSelect } from './liquid-glass/glass-select';
import { GlassTabs } from './liquid-glass/glass-tabs';

interface StreamingTerminalPanelProps {
  workspaces: string[];
  defaultWorkspace: string;
  onSendPrompt?: (prompt: string) => void;
}

const ANSI_COLORS: Record<number, string> = {
  30: 'text-slate-500',
  31: 'text-rose-400',
  32: 'text-emerald-400',
  33: 'text-amber-300',
  34: 'text-sky-400',
  35: 'text-fuchsia-400',
  36: 'text-cyan-300',
  37: 'text-slate-100',
  90: 'text-slate-500',
  91: 'text-rose-300',
  92: 'text-emerald-300',
  93: 'text-amber-200',
  94: 'text-sky-300',
  95: 'text-violet-300',
  96: 'text-cyan-200',
  97: 'text-white',
};

function renderAnsiText(raw: string): React.ReactNode[] {
  const parts = raw.split(/(\x1b\[[0-9;]*m)/g);
  let colorClass = 'text-slate-200';
  let bold = false;
  const nodes: React.ReactNode[] = [];
  parts.forEach((part, idx) => {
    const m = part.match(/^\x1b\[([0-9;]*)m$/);
    if (m) {
      const codes = m[1].split(';').map((n) => Number(n || 0));
      for (const c of codes) {
        if (c === 0) {
          colorClass = 'text-slate-200';
          bold = false;
        } else if (c === 1) {
          bold = true;
        } else if (ANSI_COLORS[c]) {
          colorClass = ANSI_COLORS[c];
        }
      }
      return;
    }
    if (!part) return;
    nodes.push(
      <span key={idx} className={`${colorClass} ${bold ? 'font-semibold' : ''}`}>
        {part}
      </span>
    );
  });
  return nodes;
}

export const StreamingTerminalPanel: React.FC<StreamingTerminalPanelProps> = ({
  workspaces,
  defaultWorkspace,
  onSendPrompt,
}) => {
  const { showToast } = useContextMenu();
  const [sessions, setSessions] = useState<TerminalSessionInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [targetWs, setTargetWs] = useState(defaultWorkspace);
  const [output, setOutput] = useState('');
  const [alive, setAlive] = useState(false);
  const [cmdInput, setCmdInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const outEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTargetWs(defaultWorkspace);
  }, [defaultWorkspace]);

  const spawnNewSession = async (ws = targetWs) => {
    try {
      const res = await api.createTerminalSession(ws);
      setSessions((prev) => [...prev, res.session]);
      setActiveId(res.session.id);
      setOutput('');
      setAlive(true);
    } catch (err: any) {
      showToast(`터미널 시작 실패: ${err.message}`, 'error');
    }
  };

  useEffect(() => {
    api
      .getTerminalSessions()
      .then((list) => {
        const running = list.filter((s) => s.alive);
        if (running.length > 0) {
          setSessions(running);
          setActiveId(running[0].id);
        } else {
          spawnNewSession(defaultWorkspace);
        }
      })
      .catch(() => {});
  }, []);

  // Subscribe to SSE real-time stream for the active PowerShell session
  useEffect(() => {
    if (!activeId) return;
    setOutput('');
    const es = new EventSource(`/api/terminal/sessions/${encodeURIComponent(activeId)}/stream`);
    es.addEventListener('snapshot', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data);
        setOutput(data.text || '');
        setAlive(Boolean(data.alive));
      } catch {}
    });
    es.addEventListener('data', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data);
        setOutput((prev) => (prev + (data.text || '')).slice(-120_000));
      } catch {}
    });
    es.addEventListener('clear', () => setOutput(''));
    es.addEventListener('exit', () => setAlive(false));
    return () => es.close();
  }, [activeId]);

  useEffect(() => {
    outEndRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [output]);

  const renderedOutput = useMemo(() => renderAnsiText(output), [output]);

  const sendCommand = async (raw: string) => {
    if (!activeId) return;
    const text = raw;
    try {
      await api.sendTerminalInput(activeId, text, true);
      if (text.trim()) {
        setCmdHistory((prev) => [text.trim(), ...prev.filter((x) => x !== text.trim())].slice(0, 40));
        setHistIdx(-1);
      }
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = cmdInput;
    setCmdInput('');
    await sendCommand(val);
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#07090e]">
      {/* Toolbar */}
      <div className="px-2.5 py-2 border-b border-white/[0.08] bg-[#0e111b] flex items-center gap-2 flex-wrap">
        {/* 세션 고르기: 렌즈가 오가는 탭 + 지금 세션 닫기 (세션이 둘 이상일 때) */}
        <div className="flex items-center gap-2 flex-1 min-w-0 overflow-x-auto no-scrollbar">
          {sessions.length > 0 && (
            <GlassTabs
              aria-label="PowerShell 세션"
              size="sm"
              value={activeId}
              onValueChange={(id) => setActiveId(id)}
              options={sessions.map((s, idx) => ({
                value: s.id,
                icon: <span className={`w-1.5 h-1.5 rounded-full ${s.alive ? 'bg-emerald-400' : 'bg-slate-600'}`} />,
                label: <span className="font-mono text-[10.5px]">PS #{idx + 1}</span>,
              }))}
              highlightClassName="bg-white/90 dark:bg-indigo-500/45"
              className="shrink-0"
            />
          )}
          {sessions.length > 1 && activeId && (
            <GlassButton
              size="sm"
              aria-label="현재 세션 닫기"
              title="현재 PowerShell 세션 닫기"
              icon={<Trash2 />}
              className="w-8 !px-0 hover:text-rose-300"
              onClick={() => {
                const s = sessions.find((x) => x.id === activeId);
                if (!s) return;
                void (async () => {
                  await api.closeTerminalSession(s.id).catch(() => {});
                  const rest = sessions.filter((x) => x.id !== s.id);
                  setSessions(rest);
                  if (activeId === s.id) setActiveId(rest[0]?.id || null);
                })();
              }}
            />
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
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
              className="w-40 !gap-0"
            />
          )}
          <GlassButtonGroup size="sm" material="clear" aria-label="터미널 도구">
            <GlassButtonGroupItem
              onClick={() => spawnNewSession(targetWs)}
              aria-label="새 PowerShell 세션"
              title="새 PowerShell 세션 열기"
              className="px-0"
            >
              <Plus />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem
              disabled={!activeId}
              onClick={() => activeId && api.interruptTerminal(activeId).catch(() => {})}
              className="font-mono text-rose-300"
              title="실행 중인 명령 강제 중단 (Ctrl+C)"
            >
              <Square className="fill-current" /> ^C
            </GlassButtonGroupItem>
            <GlassButtonGroupItem
              disabled={!activeId}
              onClick={() => activeId && api.clearTerminal(activeId).catch(() => {})}
              aria-label="화면 지우기"
              title="화면 지우기"
              className="px-0"
            >
              <Eraser />
            </GlassButtonGroupItem>
            {onSendPrompt && output.trim() && (
              <GlassButtonGroupItem
                onClick={() => {
                  const clean = output.replace(/\x1b\[[0-9;]*m/g, '').slice(-5000);
                  onSendPrompt(`실시간 PowerShell 터미널 출력의 오류를 분석하고 해결해줘:\n\`\`\`\n${clean}\n\`\`\``);
                }}
                aria-label="AI 디버깅 요청"
                title="터미널 로그 AI 디버깅 요청"
                className="px-0 text-amber-300"
              >
                <Bug />
              </GlassButtonGroupItem>
            )}
          </GlassButtonGroup>
        </div>
      </div>

      {/* Quick Chips: 한 몸의 유리에 든 빠른 명령 */}
      <div className="px-2.5 py-1.5 border-b border-white/[0.05] bg-[#0a0d15] flex items-center overflow-x-auto no-scrollbar">
        <GlassButtonGroup size="sm" material="clear" aria-label="빠른 명령">
          {['git status', 'Get-ChildItem', 'node -v', 'npm run build'].map((cmd) => (
            <GlassButtonGroupItem
              key={cmd}
              onClick={() => sendCommand(cmd)}
              className="font-mono !text-[11px] font-normal"
            >
              {cmd}
            </GlassButtonGroupItem>
          ))}
        </GlassButtonGroup>
      </div>

      {/* Streaming ANSI Output */}
      <div className="flex-1 overflow-y-auto p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-all select-text">
        {output ? renderedOutput : <span className="text-slate-600">실시간 PowerShell 스트림 연결 중...</span>}
        <div ref={outEndRef} />
      </div>

      {/* Interactive Stdin Input */}
      <form onSubmit={handleSubmit} className="p-2 border-t border-white/[0.08] bg-[#0e111b] flex items-center gap-2">
        <Terminal className={`w-3.5 h-3.5 shrink-0 ${alive ? 'text-emerald-400' : 'text-rose-400'}`} />
        <GlassInput
          size="sm"
          value={cmdInput}
          onValueChange={(v: string) => setCmdInput(v)}
          aria-label="터미널 입력"
          clearLabel="지우기"
          inputClassName="font-mono"
          className="w-auto min-w-0 !flex-1"
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
              e.preventDefault();
              const next = Math.min(cmdHistory.length - 1, histIdx + 1);
              setHistIdx(next);
              setCmdInput(cmdHistory[next]);
            } else if (e.key === 'ArrowDown' && histIdx >= 0) {
              e.preventDefault();
              const next = histIdx - 1;
              setHistIdx(next);
              setCmdInput(next < 0 ? '' : cmdHistory[next]);
            }
          }}
          placeholder={alive ? '실시간 명령 또는 대화형 입력(y/n 등)...' : '세션 종료됨 — + 버튼으로 새로 열기'}
          disabled={!alive}
        />
        <GlassButton
          type="submit"
          size="sm"
          material="tinted"
          disabled={!alive}
          aria-label="전송"
          title="전송 (Enter)"
          icon={cmdInput ? <Send /> : <CornerDownLeft />}
          className="w-8 !px-0 bg-indigo-500 text-white"
        />
      </form>
    </div>
  );
};
