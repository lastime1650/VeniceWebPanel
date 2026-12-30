// 글래스 UI 판 (src/glass/ 겹침층): 허브 확장 패널. 주 동작 = 색 유리 버튼, 모드·모니터·깊이 고르기 = GlassTabs,
// select = GlassSelect, 켜고 끄기 = Switch, 선택 항목 = Checkbox, 한 줄 입력 = GlassInput, 심층 리서치 시작 = GlassActionButton (화면당 하나),
// 사용량 숫자 칸 = GlassCard, LIVE = GlassBadge. 창 목록·리포트 목록·검색 결과 같은 촘촘한 목록은 평범한 버튼(부드러운 hover)
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Monitor,
  Camera,
  Sparkles,
  Loader2,
  Radio,
  Square,
  ShieldAlert,
  ShieldCheck,
  MousePointer,
  MousePointerClick,
  Keyboard,
  Clipboard,
  ClipboardPaste,
  RefreshCw,
  ExternalLink,
  Search,
  Globe,
  Download,
  Trash2,
  BookOpen,
  Wrench,
  Plus,
  Play,
  BarChart3,
  Archive,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Grid,
  Focus,
  ArrowUp,
  ArrowDown,
  Maximize2,
} from 'lucide-react';
import { api, streamDeepResearch } from '../api';
import { usePageShown } from '../liveEvents';
import type {
  AgentHookConfig,
  AgentRunStats,
  Attachment,
  BudgetStatus,
  DesktopCursorState,
  DesktopMonitorInfo,
  DesktopWindowInfo,
  PublicSettings,
  ResearchReport,
  UsageAnalyticsSummary,
  VeniceModel,
} from '../types';
import { OutcomeBadge, type OutcomeKey } from './AgentRunStatus';
import { MarkdownRenderer } from './MarkdownRenderer';
import { useContextMenu } from './ContextMenu';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassActionButton } from './liquid-glass/glass-action-button';
import { GlassButtonGroup, GlassButtonGroupItem } from './liquid-glass/glass-button-group';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { GlassSelect } from './liquid-glass/glass-select';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassBadge } from './liquid-glass/glass-badge';
import { GlassCard } from './liquid-glass/glass-card';
import { Switch } from './liquid-glass/controls/Switch';
import { Checkbox } from './liquid-glass/controls/Checkbox';

/** 보이지 않는 이름표: 자리표시만 쓰던 줄에서 GlassSelect 가 48 px 한 줄로 서게 (이름은 화면 읽기 프로그램용) */
/** A button's work: a failure is shown instead of being lost. */
const attempt = async (work: () => Promise<unknown>, showToast: ReturnType<typeof useContextMenu>['showToast']) => {
  try {
    await work();
  } catch (err: any) {
    showToast(err?.message || '요청을 처리하지 못했습니다.', 'error');
  }
};

const srLabel = (text: string) => <span className="sr-only">{text}</span>;
/** 주 동작 색 유리 (indigo 그라데이션 버튼의 단색판) */
const PRIMARY = 'bg-indigo-500 text-white';
/** 젖빛 여러 줄 입력 (textarea 는 그대로 두고 모양만) */
const FROSTED_TEXTAREA =
  'w-full rounded-2xl bg-[#23252e]/45 border border-white/10 focus:border-[#3291FF]/60 text-xs text-slate-100 outline-none placeholder:text-slate-500 transition-colors';
/** 버튼 무리 (흰 유리 대신 어두운 화면에 맞춘 옅은 색 유리) */
const GROUP_TINT = 'bg-[#383a42]/45 text-slate-200';

// =========================================================================
// 1. WINDOWS NATIVE COMPUTER USE (LIVE DISPLAY STREAM + DIRECT OS CONTROL)
// =========================================================================
export const WindowsComputerUseSection: React.FC<{
  onSendToChat: (payload: { mode?: 'chat' | 'agent'; prompt?: string; attachment?: Attachment }) => void;
}> = ({ onSendToChat }) => {
  const { copyText, showToast, askConfirm, openMediaViewer } = useContextMenu();
  const act = (work: () => Promise<unknown>) => attempt(work, showToast);
  const [monitors, setMonitors] = useState<DesktopMonitorInfo[]>([]);
  const [monitorIdx, setMonitorIdx] = useState(0);
  const [liveStreaming, setLiveStreaming] = useState(false);
  const [emergencyStopped, setEmergencyStopped] = useState(false);
  const [sessionInfo, setSessionInfo] = useState<{
    windowStation?: string;
    desktopName?: string;
    isInteractiveDefault?: boolean;
  } | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [clickMode, setClickMode] = useState<'left' | 'double' | 'right' | 'drag'>('left');
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number; monitorIndex: number } | null>(null);
  const [frame, setFrame] = useState<{
    dataUrl: string;
    width: number;
    height: number;
    monitorIndex: number;
    monitorCount: number;
    capturedAt: string;
  } | null>(null);
  const [cursor, setCursor] = useState<DesktopCursorState | null>(null);
  const [busy, setBusy] = useState(false);
  const [typeInput, setTypeInput] = useState('');
  const [windows, setWindows] = useState<DesktopWindowInfo[]>([]);
  const [clipText, setClipText] = useState('');
  const [appTarget, setAppTarget] = useState('');
  const imgRef = useRef<HTMLImageElement>(null);

  const loadMeta = useCallback(async () => {
    try {
      const [monRes, wins, clip] = await Promise.all([
        api.getDesktopMonitors(),
        api.getDesktopWindows(),
        api.readDesktopClipboard(),
      ]);
      setMonitors(monRes.monitors || []);
      setEmergencyStopped(Boolean(monRes.state?.emergencyStopped));
      if ((monRes.state as any)?.sessionInfo) setSessionInfo((monRes.state as any).sessionInfo);
      if (monRes.state?.cursor) setCursor(monRes.state.cursor);
      setWindows(wins);
      setClipText(clip.text || '');
    } catch {}
  }, []);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  // Live SSE Display + AI Virtual Cursor Stream
  const pageShown = usePageShown();
  useEffect(() => {
    if (!liveStreaming || !pageShown) return;
    const es = new EventSource(`/api/desktop/stream?monitor=${monitorIdx}`);
    es.addEventListener('frame', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data);
        setFrame({
          dataUrl: data.dataUrl,
          width: data.width,
          height: data.height,
          monitorIndex: data.monitorIndex,
          monitorCount: data.monitorCount,
          capturedAt: new Date(data.ts || Date.now()).toISOString(),
        });
      } catch {}
    });
    es.addEventListener('cursor', (evt) => {
      try {
        setCursor(JSON.parse((evt as MessageEvent).data));
      } catch {}
    });
    es.addEventListener('state', (evt) => {
      try {
        const st = JSON.parse((evt as MessageEvent).data);
        setEmergencyStopped(Boolean(st.emergencyStopped));
      } catch {}
    });
    return () => es.close();
  }, [liveStreaming, monitorIdx, pageShown]);

  const captureOnce = async () => {
    setBusy(true);
    try {
      const shot = await api.captureDesktop(monitorIdx, 'jpeg', showGrid);
      setFrame(shot);
    } catch (err: any) {
      showToast(`화면 캡처 실패: ${err.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleScreenClick = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (!frame || !imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * frame.width);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * frame.height);
    // The monitor in the picture, which is still the previous one right after another was chosen
    const monitorIndex = frame.monitorIndex ?? monitorIdx;

    try {
      if (clickMode === 'drag') {
        if (!dragOrigin || dragOrigin.monitorIndex !== monitorIndex) {
          setDragOrigin({ x, y, monitorIndex });
          showToast(`드래그 시작점 (${x}, ${y}) 지정 — 끝점을 클릭하세요.`, 'info');
          return;
        }
        await api.desktopControl({
          action: 'drag',
          startX: dragOrigin.x,
          startY: dragOrigin.y,
          endX: x,
          endY: y,
          monitorIndex,
          actor: 'user',
        });
        setDragOrigin(null);
        showToast(`드래그 완료 (${dragOrigin.x},${dragOrigin.y}) -> (${x},${y})`, 'success');
      } else {
        await api.desktopControl({
          action: 'click',
          x,
          y,
          button: clickMode === 'right' ? 'right' : 'left',
          doubleClick: clickMode === 'double',
          monitorIndex,
          actor: 'user',
        });
        showToast(`PC 화면 ${clickMode === 'double' ? '더블클릭' : clickMode === 'right' ? '우클릭' : '클릭'} (${x}, ${y})`, 'info');
      }
      if (!liveStreaming) {
        setTimeout(() => captureOnce(), 300);
      }
    } catch (err: any) {
      showToast(`화면 제어 실패: ${err.message}`, 'error');
    }
  };

  const curXPct = cursor && frame?.width ? Math.max(0, Math.min(100, (cursor.x / frame.width) * 100)) : 0;
  const curYPct = cursor && frame?.height ? Math.max(0, Math.min(100, (cursor.y / frame.height) * 100)) : 0;
  const showCursorOverlay = Boolean(cursor?.visible && Date.now() - (cursor.updatedAt || 0) < 12_000);

  const clickModes = [
    { id: 'left', label: '좌클릭', icon: MousePointer },
    { id: 'double', label: '더블클릭', icon: MousePointerClick },
    { id: 'right', label: '우클릭', icon: MousePointer },
    { id: 'drag', label: dragOrigin ? '드래그 끝점 선택' : '드래그', icon: MousePointer },
  ] as const;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-8 space-y-4">
        <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Monitor className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-100">Windows 네이티브 Computer Use</h3>
              {liveStreaming && <GlassBadge dotColor="#fecdd3" className="!bg-rose-600">LIVE</GlassBadge>}
            </div>

            {/* 40 px 줄: 모니터 고르기(GlassTabs) · 스트림 · 캡처 · 그리드 · 긴급 중지 */}
            <div className="flex items-center gap-2 flex-wrap">
              {monitors.length > 1 && (
                <GlassTabs
                  aria-label="모니터"
                  value={String(monitorIdx)}
                  onValueChange={(v) => setMonitorIdx(Number(v))}
                  highlightClassName="bg-white/90 dark:bg-indigo-500/45"
                  options={monitors.map((m) => ({
                    value: String(m.index),
                    'aria-label': `Monitor #${m.index + 1} (${m.width}×${m.height})`,
                    label: (
                      <span className="inline-flex items-baseline gap-1">
                        Monitor #{m.index + 1}
                        <span className="font-mono text-[10px] opacity-60">
                          {m.width}×{m.height}
                        </span>
                      </span>
                    ),
                  }))}
                />
              )}

              <GlassButton
                material="tinted"
                className={liveStreaming ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}
                icon={liveStreaming ? <Square className="fill-current" /> : <Radio />}
                iconPosition="start"
                aria-pressed={liveStreaming}
                onClick={() => setLiveStreaming((v) => !v)}
              >
                {liveStreaming ? '스트림 중지' : '라이브 스트림'}
              </GlassButton>

              <GlassButton
                material="tinted"
                className={PRIMARY}
                disabled={busy}
                icon={busy ? <Loader2 className="animate-spin" /> : <Camera />}
                iconPosition="start"
                onClick={captureOnce}
              >
                화면 캡처
              </GlassButton>

              <GlassButton
                aria-label="좌표 그리드 오버레이"
                aria-pressed={showGrid}
                title="좌표 그리드 오버레이 (캡처 시 200px 눈금 표시)"
                icon={<Grid className={showGrid ? 'text-sky-300' : ''} />}
                className="w-10 !px-0"
                onClick={() => setShowGrid((v) => !v)}
              />

              {/* 늘 색 유리 (색만 바뀌어 유리가 그 색으로 번져 감): 평소 옅은 유리 + 붉은 글씨, 차단 중 붉은 유리 */}
              <GlassButton
                material="tinted"
                className={emergencyStopped ? 'bg-rose-600 text-white' : 'bg-[#21232c] text-rose-300'}
                aria-pressed={emergencyStopped}
                icon={emergencyStopped ? <ShieldAlert /> : <ShieldCheck />}
                iconPosition="start"
                title="AI 데스크톱 조작 즉시 차단 Kill Switch"
                onClick={() => act(async () => {
                  const st = await api.setDesktopEmergencyStop(!emergencyStopped);
                  setEmergencyStopped(st.emergencyStopped);
                  showToast(
                    st.emergencyStopped
                      ? '긴급 중지 활성화 — AI의 Windows 조작이 즉시 차단됩니다.'
                      : 'Windows 원격 제어가 재개되었습니다.',
                    st.emergencyStopped ? 'error' : 'success'
                  );
                })}
              >
                {emergencyStopped ? '차단됨 (재개)' : '긴급 중지'}
              </GlassButton>
            </div>
          </div>

          {/* Isolated Desktop Diagnostic Warning */}
          {sessionInfo?.desktopName && sessionInfo.isInteractiveDefault === false && (
            <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-400/35 text-xs text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                격리된 Windows 데스크톱({sessionInfo.windowStation}\{sessionInfo.desktopName})에서 서버가 실행 중입니다
              </div>
              <p className="text-[11.5px] text-amber-100/85 leading-relaxed">
                에이전트 샌드박스 내부에서 서버가 시작되어 현재 보고 계신 실제 바탕화면(<code className="text-white">WinSta0\Default</code>)에 접근할 수 없어 검은 화면으로 캡처됩니다.
                Windows 탐색기에서 <code className="text-white">C:\VeniceWeb\start-venice-studio.bat</code>를 더블클릭해 직접 실행하시면 기존 서버를 자동 교체하고 현재 화면이 즉시 캡처·제어됩니다.
              </p>
            </div>
          )}

          {/* Direct Pointer Mode & Scroll Strip */}
          <div className="flex items-center justify-between gap-2 flex-wrap px-2.5 py-2 rounded-xl bg-[#0a0c12] border border-white/[0.07] text-[11px]">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-slate-500">터치/클릭 모드:</span>
              {/* 이미 고른 모드를 다시 눌러도 드래그 시작점이 지워지던 동작을 그대로 (탭은 바뀔 때만 알리므로 여기서 받음) */}
              <span
                className="inline-flex"
                onClick={(e) => {
                  const v = (e.target as HTMLElement).closest('[data-value]')?.getAttribute('data-value');
                  if (v && v === clickMode) setDragOrigin(null);
                }}
              >
                <GlassTabs
                  aria-label="터치/클릭 모드"
                  size="sm"
                  value={clickMode}
                  onValueChange={(v) => {
                    setClickMode(v);
                    setDragOrigin(null);
                  }}
                  highlightClassName="bg-white/90 dark:bg-indigo-500/45"
                  options={clickModes.map((m) => {
                    const Icon = m.icon;
                    return { value: m.id, label: m.label, icon: <Icon /> };
                  })}
                />
              </span>
            </div>
            <div className="flex items-center gap-2">
              <GlassButtonGroup aria-label="PC 화면 스크롤" size="sm" className={GROUP_TINT}>
                <GlassButtonGroupItem
                  aria-label="위로 스크롤"
                  title="위로 스크롤"
                  onClick={() => api.desktopControl({ action: 'scroll', deltaY: 360, monitorIndex: monitorIdx, actor: 'user' }).catch(() => {})}
                >
                  <ArrowUp />
                </GlassButtonGroupItem>
                <GlassButtonGroupItem
                  aria-label="아래로 스크롤"
                  title="아래로 스크롤"
                  onClick={() => api.desktopControl({ action: 'scroll', deltaY: -360, monitorIndex: monitorIdx, actor: 'user' }).catch(() => {})}
                >
                  <ArrowDown />
                </GlassButtonGroupItem>
              </GlassButtonGroup>
              {frame && (
                <>
                  <GlassButton
                    size="sm"
                    icon={<Maximize2 />}
                    iconPosition="start"
                    title="캡처 화면 크게 보기 / 복사 / 다운로드"
                    onClick={() =>
                      openMediaViewer({
                        kind: 'image',
                        name: `windows-monitor-${frame.monitorIndex + 1}.jpg`,
                        mimeType: 'image/jpeg',
                        dataUrl: frame.dataUrl,
                        prompt: `Windows Monitor #${frame.monitorIndex + 1} (${frame.width}×${frame.height})`,
                      })
                    }
                  >
                    크게 보기
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-sky-600 text-white"
                    icon={<Sparkles />}
                    iconPosition="start"
                    onClick={() =>
                      onSendToChat({
                        mode: 'agent',
                        attachment: {
                          id: `desk_${Date.now()}`,
                          kind: 'image',
                          name: `windows-monitor-${frame.monitorIndex + 1}.jpg`,
                          mimeType: 'image/jpeg',
                          dataUrl: frame.dataUrl,
                        },
                        prompt: '현재 내 Windows PC 화면을 보고 상태를 분석하거나 필요한 조작을 안내/실행해줘.',
                      })
                    }
                  >
                    AI 비전 분석
                  </GlassButton>
                </>
              )}
            </div>
          </div>

          {/* Interactive Live Screen Viewport */}
          {frame ? (
            <div className="relative rounded-xl overflow-hidden border border-white/12 bg-black select-none">
              <img
                ref={imgRef}
                src={frame.dataUrl}
                alt="Windows Desktop Live"
                onClick={handleScreenClick}
                className="w-full h-auto block cursor-crosshair"
              />
              {showCursorOverlay && cursor && (
                <div
                  className="pointer-events-none absolute z-10 transition-all duration-150"
                  style={{ left: `${curXPct}%`, top: `${curYPct}%` }}
                >
                  <div className="w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sky-300 bg-indigo-500/70 shadow-lg shadow-sky-500/50" />
                  <div
                    className={`mt-1 px-1.5 py-0.5 rounded bg-[#0c1020]/90 border border-sky-400/40 text-[9.5px] font-mono text-sky-200 whitespace-nowrap ${
                      curXPct > 55 ? '-translate-x-full' : ''
                    }`}
                  >
                    {cursor.actor === 'ai' ? 'AI' : 'USER'} · {cursor.label}
                  </div>
                </div>
              )}
              <div className="px-3 py-1.5 bg-[#0a0c12] text-[10.5px] font-mono text-slate-400 flex justify-between gap-2">
                <span>
                  Monitor #{frame.monitorIndex + 1} · {frame.width}×{frame.height} (화면 클릭 시 PC에 직접 입력)
                </span>
                <span>{new Date(frame.capturedAt).toLocaleTimeString()}</span>
              </div>
            </div>
          ) : (
            <div className="py-14 px-4 rounded-xl bg-[#0a0c12] border border-dashed border-white/10 text-center text-xs text-slate-400 space-y-1.5">
              <div>
                <strong>라이브 스트림</strong> 또는 <strong>화면 캡처</strong>를 누르면 Windows 실제 디스플레이를 실시간으로 보고 직접 터치/클릭·타이핑·단축키로 조작할 수 있습니다.
              </div>
              <div className="text-[11px] text-slate-500">
                (실제 디스플레이 캡처·제어는 Windows 세션이 잠금 해제된 데스크톱 상태일 때 정상 동작합니다)
              </div>
            </div>
          )}

          {/* Direct Unicode Typing + Hotkeys */}
          <div className="space-y-3 pt-1">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!typeInput.trim()) return;
                try {
                  await api.desktopControl({ action: 'type', text: typeInput, pressEnter: true, actor: 'user' });
                  setTypeInput('');
                  showToast('PC 활성 창에 텍스트를 입력했습니다.', 'success');
                } catch (err: any) {
                  showToast(err.message, 'error');
                }
              }}
              className="flex items-center gap-2"
            >
              <div className="flex-1 min-w-0">
                <GlassInput
                  aria-label="PC 활성 창에 입력할 텍스트"
                  start={<Keyboard />}
                  value={typeInput}
                  onValueChange={(v) => setTypeInput(v)}
                  placeholder="PC 활성 창에 한글/영문 직접 타이핑 후 Enter..."
                  clearLabel="지우기"
                  className="w-full"
                />
              </div>
              <GlassButton type="submit" material="tinted" className={PRIMARY}>
                입력
              </GlassButton>
            </form>

            {/* 단축키: 창 · 편집 · 키 세 무리 (한 무리 = 한 유리) */}
            <div className="flex items-center gap-2 flex-wrap">
              {[
                { label: '창 단축키', keys: ['Alt+Tab', 'Win+D'] },
                { label: '편집 단축키', keys: ['Ctrl+C', 'Ctrl+V', 'Ctrl+S', 'Ctrl+Z'] },
                { label: '키 보내기', keys: ['Enter', 'Escape', 'F5'] },
              ].map((g) => (
                <GlassButtonGroup key={g.label} aria-label={g.label} size="sm" className={GROUP_TINT}>
                  {g.keys.map((hk) => (
                    <GlassButtonGroupItem
                      key={hk}
                      className="font-mono !text-[11px]"
                      onClick={async () => {
                        try {
                          await api.desktopControl({ action: 'hotkey', keys: hk, actor: 'user' });
                          showToast(`단축키 전송: ${hk}`, 'info');
                        } catch (err: any) {
                          showToast(err.message, 'error');
                        }
                      }}
                    >
                      {hk}
                    </GlassButtonGroupItem>
                  ))}
                </GlassButtonGroup>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Right Column: Clipboard Sync + Active Windows with Focus + App Launch */}
      <div className="lg:col-span-4 space-y-4">
        <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clipboard className="w-4 h-4 text-indigo-400" />
              <h4 className="text-xs font-semibold text-slate-100">PC↔모바일 클립보드</h4>
            </div>
            <GlassButton
              size="sm"
              icon={<ClipboardPaste />}
              iconPosition="start"
              onClick={() => act(async () => {
                const res = await api.readDesktopClipboard();
                setClipText(res.text || '');
                showToast('PC 클립보드를 불러왔습니다.', 'info');
              })}
            >
              PC에서 읽기
            </GlassButton>
          </div>
          <textarea
            rows={3}
            value={clipText}
            onChange={(e) => setClipText(e.target.value)}
            placeholder="PC 클립보드 내용..."
            className={`${FROSTED_TEXTAREA} p-2.5 font-mono resize-none`}
          />
          <div className="flex gap-2">
            <GlassButton
              material="tinted"
              className={`flex-1 ${PRIMARY}`}
              icon={<ClipboardPaste />}
              iconPosition="start"
              onClick={() => act(async () => {
                await api.writeDesktopClipboard(clipText);
                showToast('Windows PC 클립보드에 전송했습니다.', 'success');
              })}
            >
              PC로 전송
            </GlassButton>
            <GlassButton onClick={() => copyText(clipText, '복사했습니다.')}>복사</GlassButton>
          </div>
        </section>

        <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-100">실행 중인 창 ({windows.length})</h4>
            <GlassButton size="sm" aria-label="창 목록 새로고침" icon={<RefreshCw />} className="w-8 !px-0" onClick={loadMeta} />
          </div>
          <div className="max-h-48 overflow-y-auto space-y-1 font-mono text-[11px]">
            {windows.map((w) => (
              <div
                key={w.Id}
                className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-xl bg-[#0a0c12] hover:bg-[#33353d]/45 text-slate-300 transition-colors"
              >
                <span className="truncate" title={w.MainWindowTitle}>
                  <span className="text-indigo-300">{w.ProcessName}</span> — {w.MainWindowTitle}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.desktopControl({ action: 'focus', pid: w.Id, actor: 'user' });
                      showToast(`"${w.ProcessName}" 창을 앞으로 전환했습니다.`, 'success');
                    } catch (err: any) {
                      showToast(err.message, 'error');
                    }
                  }}
                  className="p-1 rounded-lg hover:bg-indigo-500/25 text-slate-400 hover:text-indigo-200 cursor-pointer shrink-0 transition-colors"
                  title="이 창 앞으로 가져오기 (Focus)"
                  aria-label="이 창 앞으로 가져오기"
                >
                  <Focus className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!appTarget.trim()) return;
              const ok = await askConfirm({
                title: 'Windows 프로그램/URL 실행',
                message: `PC에서 "${appTarget.trim()}"을(를) 실행할까요?`,
                confirmText: '실행',
              });
              if (!ok) return;
              try {
                await api.openDesktopTarget(appTarget.trim());
                setAppTarget('');
                showToast('Windows에서 실행했습니다.', 'success');
              } catch (err: any) {
                showToast(err.message, 'error');
              }
            }}
            className="flex items-center gap-2 pt-1"
          >
            <div className="flex-1 min-w-0">
              <GlassInput
                aria-label="실행할 앱/경로/URL"
                value={appTarget}
                onValueChange={(v) => setAppTarget(v)}
                placeholder="앱/경로/URL (예: notepad.exe)"
                clearLabel="지우기"
                className="w-full"
                inputClassName="font-mono"
              />
            </div>
            <GlassButton type="submit" icon={<ExternalLink />} iconPosition="start">
              열기
            </GlassButton>
          </form>
        </section>
      </div>
    </div>
  );
};

// =========================================================================
// 2. DEEP RESEARCH STUDIO (Multi-Stage Autonomous Parallel Investigation)
// =========================================================================
export const DeepResearchSection: React.FC<{
  settings: PublicSettings;
  textModels: VeniceModel[];
  onSendToChat: (payload: { mode?: 'chat' | 'agent'; prompt?: string }) => void;
}> = ({ settings, textModels, onSendToChat }) => {
  const { showToast } = useContextMenu();
  const act = (work: () => Promise<unknown>) => attempt(work, showToast);
  const [topic, setTopic] = useState('');
  const [depth, setDepth] = useState<'quick' | 'standard' | 'deep'>('standard');
  const [model, setModel] = useState(settings.defaultAgentModel || textModels[0]?.id || '');
  const [includeVault, setIncludeVault] = useState(true);
  const [running, setRunning] = useState(false);
  const [stageText, setStageText] = useState('');
  const [tracks, setTracks] = useState<Array<{ query: string; status: 'pending' | 'running' | 'done'; citations?: number }>>([]);
  const [sources, setSources] = useState<Array<{ title: string; url: string }>>([]);
  const [markdown, setMarkdown] = useState('');
  const [reports, setReports] = useState<ResearchReport[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    try {
      setReports(await api.getResearchReports());
    } catch {}
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  /** 리서치 실행 (이전 startResearch 의 본문). 실패하면 false — 버튼이 실패 표시를 하도록 */
  const runResearch = async (): Promise<boolean> => {
    if (!topic.trim() || running) return true;
    setRunning(true);
    setSelectedReportId(null);
    setStageText('조사 계획 수립 중...');
    setTracks([]);
    setSources([]);
    setMarkdown('');

    let ok = true;
    try {
      await streamDeepResearch({ topic: topic.trim(), model, depth, includeVault }, (ev, data) => {
        if (ev === 'stage') {
          setStageText(`[${data.step}/${data.total}] ${data.title}`);
        } else if (ev === 'plan') {
          setTracks((data.subQueries || []).map((q: string) => ({ query: q, status: 'pending' })));
        } else if (ev === 'subquery_start') {
          setTracks((prev) => prev.map((t, i) => (i === data.index ? { ...t, status: 'running' } : t)));
        } else if (ev === 'subquery_done') {
          setTracks((prev) =>
            prev.map((t, i) => (i === data.index ? { ...t, status: 'done', citations: data.citationCount } : t))
          );
        } else if (ev === 'sources') {
          setSources(data.sources || []);
        } else if (ev === 'delta') {
          setMarkdown((prev) => prev + (data.text || ''));
        } else if (ev === 'done') {
          setStageText('심층 리서치 리포트 완료');
          loadReports();
        } else if (ev === 'error') {
          ok = false;
          showToast(`리서치 오류: ${data.message}`, 'error');
        }
      });
    } catch (err: any) {
      ok = false;
      showToast(`Deep Research 실패: ${err.message}`, 'error');
    } finally {
      setRunning(false);
    }
    return ok;
  };

  const startResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await runResearch();
  };

  const downloadReport = (format: 'md' | 'html') => {
    if (!markdown.trim()) return;
    const content =
      format === 'html'
        ? `<!doctype html><html lang="ko"><head><meta charset="utf-8"/><title>Deep Research Report</title><style>body{max-width:860px;margin:40px auto;padding:0 20px;font-family:system-ui,sans-serif;line-height:1.7;background:#0b0e17;color:#e6e8ef}pre{background:#121622;padding:12px;border-radius:8px;overflow:auto}a{color:#7dd3fc}table{border-collapse:collapse;width:100%}th,td{border:1px solid #334155;padding:8px;text-align:left}</style></head><body><pre style="white-space:pre-wrap;font-family:inherit;background:transparent">${markdown.replace(/</g, '&lt;')}</pre></body></html>`
        : markdown;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `deep-research-${Date.now().toString(36)}.${format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const modelOptions = textModels
    .filter((m) => !m.model_spec?.offline)
    .map((m) => ({ value: m.id, label: m.model_spec?.name || m.id }));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-8 space-y-4">
        <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">Deep Research — 다중 경로 자율 심층 리서치</h3>
          </div>
          <form onSubmit={startResearch} className="space-y-3">
            <textarea
              rows={2}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="심층 조사할 주제를 입력하세요 (예: 2026년 로컬 오픈소스 코딩 LLM 벤치마크·아키텍처·비용 심층 비교)..."
              className={`${FROSTED_TEXTAREA} px-3 py-2 resize-none`}
            />
            {/* 깊이(GlassTabs) + 지식 창고 교차 검증(Checkbox) */}
            <div className="flex items-center gap-3 flex-wrap">
              <GlassTabs
                aria-label="조사 깊이"
                value={depth}
                onValueChange={(v) => setDepth(v)}
                highlightClassName="bg-white/90 dark:bg-indigo-500/45"
                options={[
                  { value: 'quick', label: '빠름 · 3개', 'aria-label': '빠름 (3개 병렬 조사)' },
                  { value: 'standard', label: '표준 · 4개', 'aria-label': '표준 (4개 병렬 조사)' },
                  { value: 'deep', label: '심층 · 5개', 'aria-label': '심층 (5개 병렬 조사)' },
                ]}
              />
              <Checkbox label="지식 창고 교차 검증" checked={includeVault} onChange={setIncludeVault} />
            </div>
            {/* 48 px 줄: 모델 GlassSelect + 이 화면의 한 가지 동작 (GlassActionButton) */}
            <div className="flex items-center gap-2 flex-wrap">
              <GlassSelect
                label={srLabel('리서치 모델')}
                placeholder="모델 선택"
                value={model || null}
                onValueChange={(v) => v && setModel(v)}
                options={modelOptions}
                className="!w-full sm:!w-72 !gap-0 font-mono"
              />
              <GlassActionButton
                size="lg"
                material="tinted"
                className={`ml-auto ${PRIMARY}`}
                disabled={!topic.trim()}
                icon={<Sparkles />}
                pendingLabel="조사 중..."
                successLabel="리포트 완료"
                errorLabel="실패 — 다시 시작"
                resetAfter={1600}
                onAction={async () => {
                  const ok = await runResearch();
                  if (!ok) throw new Error('deep research failed');
                }}
              >
                심층 리서치 시작
              </GlassActionButton>
            </div>
          </form>

          {(stageText || tracks.length > 0) && (
            <div className="p-3 rounded-xl bg-[#0a0c12] border border-white/[0.08] space-y-2">
              <div className="text-xs font-medium text-sky-300 flex items-center gap-1.5">
                {running && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {stageText}
              </div>
              {tracks.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {tracks.map((t, i) => (
                    <div key={i} className="px-2.5 py-1.5 rounded-lg bg-[#1e2029]/45 border border-white/[0.06] text-[11px] flex items-center gap-1.5">
                      {t.status === 'done' ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      ) : t.status === 'running' ? (
                        <Loader2 className="w-3 h-3 text-sky-400 animate-spin shrink-0" />
                      ) : (
                        <Globe className="w-3 h-3 text-slate-500 shrink-0" />
                      )}
                      <span className="truncate flex-1 text-slate-300">{t.query}</span>
                      {t.citations !== undefined && (
                        <span className="font-mono text-[10px] text-sky-300 shrink-0">{t.citations} 출처</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {markdown && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold text-emerald-300">
                  리포트 결과 ({sources.length}개 출처 수집)
                </span>
                <div className="flex items-center gap-2">
                  <GlassButtonGroup aria-label="리포트 내려받기" size="sm" className={GROUP_TINT}>
                    <GlassButtonGroupItem onClick={() => downloadReport('md')}>
                      <Download /> .md
                    </GlassButtonGroupItem>
                    <GlassButtonGroupItem onClick={() => downloadReport('html')}>
                      <Download /> .html
                    </GlassButtonGroupItem>
                  </GlassButtonGroup>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className={PRIMARY}
                    icon={<Sparkles />}
                    iconPosition="start"
                    onClick={() =>
                      onSendToChat({
                        mode: 'agent',
                        prompt: `다음 Deep Research 리포트를 바탕으로 실행 계획이나 코드를 작성해줘:\n\n${markdown.slice(0, 8000)}`,
                      })
                    }
                  >
                    에이전트로 보내기
                  </GlassButton>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[#0a0c12] border border-white/[0.08] max-h-[540px] overflow-y-auto">
                <MarkdownRenderer content={markdown} isStreaming={running} />
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Saved Reports History */}
      <div className="lg:col-span-4 space-y-3">
        <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-indigo-400" /> 저장된 리서치 리포트 ({reports.length})
            </h4>
          </div>
          {reports.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">아직 저장된 Deep Research 리포트가 없습니다.</div>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto">
              {reports.map((r) => (
                <div
                  key={r.id}
                  onClick={() => {
                    setSelectedReportId(r.id);
                    setMarkdown(r.markdown);
                    setSources(r.sources || []);
                    setStageText(`저장된 리포트: ${r.topic}`);
                  }}
                  className={`p-2.5 rounded-xl border cursor-pointer transition space-y-1 ${
                    selectedReportId === r.id
                      ? 'bg-indigo-500/15 border-indigo-400/35'
                      : 'bg-[#0a0c12] border-white/[0.07] hover:bg-[#33353d]/45 hover:border-white/15'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-medium text-slate-100 line-clamp-2">{r.topic}</div>
                    <button
                      type="button"
                      onClick={(e) => act(async () => {
                        e.stopPropagation();
                        const res = await api.deleteResearchReport(r.id);
                        setReports(res.reports || []);
                      })}
                      className="p-1 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-300 cursor-pointer shrink-0 transition-colors"
                      title="리포트 삭제"
                      aria-label="리포트 삭제"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="text-[10px] font-mono text-slate-500">
                    {r.sources?.length || 0} 출처 · {new Date(r.createdAt).toLocaleDateString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

// =========================================================================
// 3. AGENT VERIFICATION HOOKS (Auto Lint / Typecheck / Test on File Edits)
// =========================================================================
export const AgentHooksSection: React.FC<{ settings: PublicSettings }> = ({ settings }) => {
  const { showToast } = useContextMenu();
  const act = (work: () => Promise<unknown>) => attempt(work, showToast);
  const [hooks, setHooks] = useState<AgentHookConfig[]>([]);
  const [name, setName] = useState('');
  const [event, setEvent] = useState<'post_edit' | 'pre_commit' | 'post_turn'>('post_edit');
  const [filePattern, setFilePattern] = useState('*.ts,*.tsx');
  const [workspace, setWorkspace] = useState('');
  const [command, setCommand] = useState('');
  const [testOutput, setTestOutput] = useState<string>('');
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    try {
      setHooks(await api.getHooks());
    } catch {}
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const applyPreset = (preset: 'tsc' | 'vite' | 'py') => {
    if (preset === 'tsc') {
      setName('TypeScript 타입 검사');
      setEvent('post_edit');
      setFilePattern('*.ts,*.tsx');
      setCommand('node .\\node_modules\\typescript\\bin\\tsc --noEmit');
    } else if (preset === 'vite') {
      setName('Vite 프로덕션 빌드 검증');
      setEvent('pre_commit');
      setFilePattern('*');
      setCommand('node .\\node_modules\\vite\\bin\\vite.js build');
    } else {
      setName('Python 문법 검사');
      setEvent('post_edit');
      setFilePattern('*.py');
      setCommand('python -m py_compile $env:VENICE_HOOK_FILE');
    }
  };

  /** GlassSelect 는 빈 문자열 값을 '고른 것 없음'으로 볼 수 있어, '모든 워크스페이스'는 이 표식으로 주고받음 */
  const ALL_WS = '__all_workspaces__';

  return (
    <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Wrench className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-slate-100">자동 검증 Hooks (Claude Code 스타일)</h3>
        </div>
        <GlassButtonGroup aria-label="Hook 프리셋" size="sm" className={GROUP_TINT}>
          <GlassButtonGroupItem onClick={() => applyPreset('tsc')}>
            <span className="text-sky-200">+ TS 검사 프리셋</span>
          </GlassButtonGroupItem>
          <GlassButtonGroupItem onClick={() => applyPreset('vite')}>
            <span className="text-indigo-200">+ Vite 빌드 프리셋</span>
          </GlassButtonGroupItem>
          <GlassButtonGroupItem onClick={() => applyPreset('py')}>
            <span className="text-amber-200">+ Python 프리셋</span>
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>

      <p className="text-xs text-slate-400">
        에이전트가 파일을 수정(<code className="text-indigo-300">post_edit</code>)하거나 Git 커밋(<code className="text-indigo-300">pre_commit</code>)할 때 PowerShell 검증 명령을 자동 실행하고, 실패 시 오류 출력을 에이전트에 즉시 돌려보내 자가 수정을 유도합니다.
      </p>

      <div className="p-3 rounded-xl bg-[#0a0c12] border border-white/[0.08] space-y-3">
        {/* 48 px 줄 (GlassSelect 가 있어 입력도 lg) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 items-center">
          <GlassInput
            size="lg"
            aria-label="Hook 이름"
            value={name}
            onValueChange={(v) => setName(v)}
            placeholder="Hook 이름"
            clearLabel="지우기"
            className="w-full"
          />
          <GlassSelect
            label={srLabel('실행 시점')}
            value={event}
            onValueChange={(v) => v && setEvent(v as 'post_edit' | 'pre_commit' | 'post_turn')}
            options={[
              { value: 'post_edit', label: '파일 수정 직후 (post_edit)' },
              { value: 'pre_commit', label: 'Git 커밋 직전 (pre_commit)' },
              { value: 'post_turn', label: '에이전트 턴 종료 (post_turn)' },
            ]}
            className="w-full !gap-0"
          />
          <GlassInput
            size="lg"
            aria-label="파일 패턴"
            value={filePattern}
            onValueChange={(v) => setFilePattern(v)}
            placeholder="파일 패턴 (예: *.ts,*.tsx)"
            clearLabel="지우기"
            className="w-full"
            inputClassName="font-mono"
          />
          <GlassSelect
            label={srLabel('워크스페이스')}
            value={workspace || ALL_WS}
            onValueChange={(v) => setWorkspace(!v || v === ALL_WS ? '' : v)}
            options={[
              { value: ALL_WS, label: '모든 워크스페이스' },
              ...(settings.workspacePaths || [settings.workspacePath]).map((w) => ({
                value: w,
                label: w.split(/[\\/]/).filter(Boolean).pop() || w,
              })),
            ]}
            className="w-full !gap-0"
          />
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex-1 min-w-0">
            <GlassInput
              aria-label="PowerShell 실행 명령"
              value={command}
              onValueChange={(v) => setCommand(v)}
              placeholder="PowerShell 실행 명령 (예: node .\node_modules\typescript\bin\tsc --noEmit)"
              clearLabel="지우기"
              className="w-full"
              inputClassName="font-mono"
            />
          </div>
          <GlassButton
            material="tinted"
            className={PRIMARY}
            icon={<Plus />}
            iconPosition="start"
            onClick={async () => {
              if (!name.trim() || !command.trim()) return;
              try {
                const res = await api.saveHook({ name: name.trim(), event, filePattern, workspace, command: command.trim(), enabled: true });
                setHooks(res.hooks || []);
                setName('');
                setCommand('');
                showToast('자동 검증 Hook을 등록했습니다.', 'success');
              } catch (err: any) {
                showToast(err.message, 'error');
              }
            }}
          >
            Hook 추가
          </GlassButton>
        </div>
      </div>

      <div className="space-y-2">
        {hooks.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">등록된 자동 검증 Hook이 없습니다. 위 프리셋 버튼으로 바로 추가해 보세요.</div>
        ) : (
          hooks.map((h) => (
            <div key={h.id} className="p-3 rounded-xl bg-[#0a0c12] border border-white/[0.08] flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`w-2 h-2 rounded-full ${h.enabled ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                  <span className="text-xs font-semibold text-slate-100">{h.name}</span>
                  <span className="px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-200 font-mono text-[10px]">{h.event}</span>
                  <span className="px-1.5 py-0.2 rounded bg-[#292a33]/45 text-sky-300 font-mono text-[10px]">{h.filePattern}</span>
                </div>
                <div className="text-[11px] font-mono text-slate-400 truncate">{h.command}</div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <Switch
                  size="sm"
                  label={h.enabled ? '켜짐' : '꺼짐'}
                  checked={h.enabled}
                  onChange={() => act(async () => {
                    const res = await api.toggleHook(h.id);
                    setHooks(res.hooks || []);
                  })}
                />
                <GlassButton
                  size="sm"
                  aria-label="Hook 삭제"
                  icon={<Trash2 className="text-rose-400" />}
                  className="w-8 !px-0"
                  onClick={() => act(async () => {
                    const res = await api.deleteHook(h.id);
                    setHooks(res.hooks || []);
                  })}
                />
              </div>
            </div>
          ))
        )}
      </div>

      {hooks.length > 0 && (
        <div className="pt-3 border-t border-white/[0.07] space-y-2">
          <GlassButton
            material="tinted"
            className="bg-emerald-600 text-white"
            disabled={testing}
            icon={testing ? <Loader2 className="animate-spin" /> : <Play />}
            iconPosition="start"
            onClick={async () => {
              setTesting(true);
              try {
                const res = await api.testHooks(settings.workspacePath, 'post_edit', 'src/App.tsx');
                setTestOutput(JSON.stringify(res, null, 2));
                showToast(`Hook 테스트: ${res.ran}개 실행 (${res.passed ? '모두 통과' : '실패 있음'})`, res.passed ? 'success' : 'error');
              } catch (err: any) {
                setTestOutput(err.message);
              } finally {
                setTesting(false);
              }
            }}
          >
            현재 워크스페이스에서 post_edit Hook 테스트 실행
          </GlassButton>
          {testOutput && (
            <pre className="p-3 rounded-xl bg-[#07090e] border border-white/10 font-mono text-[11px] text-slate-300 max-h-48 overflow-auto">
              {testOutput}
            </pre>
          )}
        </div>
      )}
    </section>
  );
};

// =========================================================================
// 4. USAGE & COST ANALYTICS DASHBOARD + 1-CLICK FULL ZIP BACKUP / RESTORE
// =========================================================================
// Agent run results (server/agentMetrics.js summarizeAgents): text + colour per outcome, never colour alone
const OUTCOME_ROWS: Array<{ key: keyof AgentRunStats; kind: OutcomeKey; bar: string }> = [
  { key: 'completed', kind: 'completed', bar: 'bg-emerald-400/80' },
  { key: 'unverified', kind: 'unverified', bar: 'bg-amber-400/80' },
  { key: 'pending', kind: 'pending', bar: 'bg-sky-400/80' },
  { key: 'paused', kind: 'paused', bar: 'bg-orange-400/80' },
  { key: 'failed', kind: 'failed', bar: 'bg-rose-400/80' },
  { key: 'stopped', kind: 'stopped', bar: 'bg-slate-400/70' },
  { key: 'truncated', kind: 'truncated', bar: 'bg-yellow-300/80' },
];

function msText(ms: number | null | undefined) {
  if (ms == null || !Number.isFinite(ms)) return '-';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}초`;
  return `${(ms / 60_000).toFixed(1)}분`;
}

const AgentOutcomeStats: React.FC<{ stats: AgentRunStats; days: number }> = ({ stats, days }) => {
  const runs = Math.max(0, stats.runs || 0);
  const rows = OUTCOME_ROWS.map((r) => ({ ...r, count: Math.max(0, Number(stats[r.key]) || 0) })).filter(
    (r) => r.count > 0 || r.key !== 'truncated'
  );
  const toolCalls = Number(stats.toolCalls) || 0;
  const toolErrors = Number(stats.toolErrors) || 0;
  const errorRate = toolCalls > 0 ? Math.round((toolErrors / toolCalls) * 100) : 0;
  return (
    <div className="p-3 rounded-xl bg-[#0a0c12] border border-white/[0.08] space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-medium text-slate-300">에이전트 실행 결과 (최근 {days}일 · {runs}회)</div>
        <div className="text-[10.5px] text-slate-500">서버가 실행마다 기록한 결과</div>
      </div>
      {runs === 0 ? (
        <div className="py-3 text-center text-xs text-slate-500">아직 기록된 에이전트 실행이 없습니다.</div>
      ) : (
        <>
          {/* 비율 막대 (아래 줄에 같은 숫자를 글자로 적음) */}
          <div className="flex h-2.5 rounded-full overflow-hidden bg-[#23252e]/45" aria-hidden>
            {rows.map((r) =>
              r.count > 0 ? <div key={r.key} className={r.bar} style={{ width: `${(r.count / runs) * 100}%` }} /> : null
            )}
          </div>
          <ul className="m-0 p-0 list-none grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {rows.map((r) => (
              <li key={r.key} className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-[#11141e] border border-white/[0.06]">
                <OutcomeBadge kind={r.kind} size="xs" />
                <span className="font-mono text-[11px] text-slate-200 tabular-nums">
                  {r.count}
                  <span className="text-slate-500"> · {runs ? Math.round((r.count / runs) * 100) : 0}%</span>
                </span>
              </li>
            ))}
          </ul>
          <dl className="m-0 grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 text-[11px]">
            <div className="flex justify-between gap-2"><dt className="text-slate-500">도구 호출</dt><dd className="m-0 font-mono text-slate-300">{toolCalls.toLocaleString()}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-slate-500">도구 오류</dt><dd className="m-0 font-mono text-slate-300">{toolErrors.toLocaleString()} ({errorRate}%)</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-slate-500">거부</dt><dd className="m-0 font-mono text-slate-300">{(stats.rejected || 0).toLocaleString()}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-slate-500">재시도</dt><dd className="m-0 font-mono text-slate-300">{(stats.retries || 0).toLocaleString()}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-slate-500">검증 확인</dt><dd className="m-0 font-mono text-slate-300">{(stats.verified || 0).toLocaleString()}건</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-slate-500">재개</dt><dd className="m-0 font-mono text-slate-300">{(stats.resumed || 0).toLocaleString()}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-slate-500">시간 중앙값</dt><dd className="m-0 font-mono text-slate-300">{msText(stats.p50Ms)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-slate-500">시간 95%</dt><dd className="m-0 font-mono text-slate-300">{msText(stats.p95Ms)}</dd></div>
          </dl>
        </>
      )}
    </div>
  );
};

export const AnalyticsBackupSection: React.FC = () => {
  const { showToast, askConfirm } = useContextMenu();
  const act = (work: () => Promise<unknown>) => attempt(work, showToast);
  const [data, setData] = useState<UsageAnalyticsSummary | null>(null);
  // GET /api/analytics/budget (shared contract C4); null on servers that do not enforce a budget yet
  const [budget, setBudget] = useState<BudgetStatus | null>(null);
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const zipInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const [usage, b] = await Promise.all([api.getUsageAnalytics(14).catch(() => null), api.getBudget()]);
    if (usage) setData(usage);
    setBudget(b);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const maxDayTokens = Math.max(1, ...(data?.byDay || []).map((d) => d.tokens));
  const budgetPercent = budget?.limitUsd ? Math.min(999, Math.round((budget.spentUsd / budget.limitUsd) * 100)) : null;
  // over = today's cost reached the budget; exceeded = over AND the automatic stop is on (server refuses)
  const overBudget = budget ? Boolean(budget.over ?? budget.exceeded) : Boolean(data?.overBudget);
  const budgetNote = !budget
    ? ''
    : budget.exceeded
      ? '초과 · 새 요청 거절'
      : overBudget
        ? '초과 · 경고만 (자동 중지 꺼짐)'
        : budget.enforced
          ? '여유 있음 · 초과 시 자동 중지'
          : '여유 있음 · 경고만'

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Analytics Dashboard */}
      <div className="lg:col-span-8 space-y-4">
        <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">사용량 · 예상 비용 대시보드 (최근 14일)</h3>
            </div>
            <div className="flex items-center gap-2">
              <GlassButton size="sm" aria-label="새로고침" icon={<RefreshCw />} className="w-8 !px-0" onClick={load} />
              <GlassButton
                size="sm"
                material="tinted"
                className="bg-[#481c2b] text-rose-100"
                onClick={() => act(async () => {
                  const ok = await askConfirm({
                    title: '사용량 기록 초기화',
                    message: '로컬 usage-log.json 통계를 모두 비울까요?',
                    confirmText: '초기화',
                    danger: true,
                  });
                  if (!ok) return;
                  await api.clearUsageAnalytics();
                  load();
                })}
              >
                기록 초기화
              </GlassButton>
            </div>
          </div>

          {/* KPI Cards: 작은 숫자 칸 = GlassCard */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <GlassCard className="p-3 rounded-2xl">
              <div className="text-[10.5px] opacity-65">오늘 예상 비용</div>
              <div className="text-base font-bold font-mono text-emerald-300 mt-0.5">
                ${(data?.todayUsd || 0).toFixed(4)}
              </div>
              <div className="text-[10px] opacity-50">{data?.todayCalls || 0}회 호출</div>
            </GlassCard>
            {budget ? (
              <GlassCard className="p-3 rounded-2xl">
                <div className="text-[10.5px] opacity-65">오늘 예산</div>
                <div className={`text-base font-bold font-mono mt-0.5 ${overBudget ? 'text-rose-400' : 'text-sky-300'}`}>
                  {budget.limitUsd ? `${budgetPercent}%` : '한도 없음'}
                </div>
                <div className="text-[10px] opacity-70">
                  {budget.limitUsd
                    ? `$${budget.spentUsd.toFixed(4)} / $${budget.limitUsd.toFixed(2)} · ${budgetNote}`
                    : `$${budget.spentUsd.toFixed(4)} 사용 · 설정에서 일일 예산을 정할 수 있어요`}
                </div>
              </GlassCard>
            ) : (
              <GlassCard className="p-3 rounded-2xl">
                <div className="text-[10.5px] opacity-65">일일 예산 사용률</div>
                <div className={`text-base font-bold font-mono mt-0.5 ${data?.overBudget ? 'text-rose-400' : 'text-sky-300'}`}>
                  {data?.budgetPercent || 0}%
                </div>
                <div className="text-[10px] opacity-50">한도 ${(data?.dailyBudgetUsd || 5).toFixed(2)} · 표시만 함</div>
              </GlassCard>
            )}
            <GlassCard className="p-3 rounded-2xl">
              <div className="text-[10.5px] opacity-65">14일 누적 비용</div>
              <div className="text-base font-bold font-mono text-indigo-300 mt-0.5">
                ${(data?.totalUsd || 0).toFixed(4)}
              </div>
              <div className="text-[10px] opacity-50">{data?.totalCalls || 0}회 호출</div>
            </GlassCard>
            <GlassCard className="p-3 rounded-2xl">
              <div className="text-[10.5px] opacity-65">14일 누적 토큰</div>
              <div className="text-base font-bold font-mono text-amber-300 mt-0.5">
                {((data?.totalTokens || 0) / 1000).toFixed(1)}K
              </div>
              <div className="text-[10px] opacity-50">오늘 {((data?.todayTokens || 0) / 1000).toFixed(1)}K</div>
            </GlassCard>
          </div>

          {overBudget && (
            <div role="alert" className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle aria-hidden className="w-4 h-4 shrink-0" />
              {budget
                ? `오늘 사용한 예상 비용($${budget.spentUsd.toFixed(4)})이 일일 예산${budget.limitUsd ? `($${budget.limitUsd.toFixed(2)})` : ''}을 넘었어요. ${
                    budget.exceeded
                      ? '서버가 새 모델 요청을 거절합니다. 설정에서 예산을 늘리거나 자동 중지를 끄거나 내일 다시 시도하세요.'
                      : '자동 중지가 꺼져 있어 작업은 계속됩니다. 설정에서 예산이나 자동 중지를 바꿀 수 있어요.'
                  }`
                : `오늘 누적 예상 비용이 설정된 일일 예산($${data?.dailyBudgetUsd})을 초과했습니다. Smart Router를 켜거나 설정에서 예산을 조정하세요.`}
            </div>
          )}

          {data?.agent && <AgentOutcomeStats stats={data.agent} days={data.days || 14} />}

          {/* Daily Bar Chart */}
          <div className="p-3 rounded-xl bg-[#0a0c12] border border-white/[0.08] space-y-2">
            <div className="text-xs font-medium text-slate-300">일별 토큰 추이</div>
            {(data?.byDay || []).length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">아직 기록된 사용량이 없습니다.</div>
            ) : (
              <div className="space-y-1.5">
                {data!.byDay.map((d) => (
                  <div key={d.date} className="flex items-center gap-2 text-[11px] font-mono">
                    <span className="w-20 text-slate-400 shrink-0">{d.date.slice(5)}</span>
                    <div className="flex-1 h-4 rounded bg-[#23252e]/45 overflow-hidden">
                      <div
                        className="h-full rounded bg-gradient-to-r from-indigo-500 to-sky-400"
                        style={{ width: `${Math.max(4, Math.round((d.tokens / maxDayTokens) * 100))}%` }}
                      />
                    </div>
                    <span className="w-24 text-right text-slate-300 shrink-0">
                      {(d.tokens / 1000).toFixed(1)}K · ${d.usd.toFixed(3)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* By Model Table */}
          {(data?.byModel || []).length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-white/[0.08]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0a0c12] text-slate-400 text-[11px]">
                  <tr>
                    <th className="px-3 py-2">모델</th>
                    <th className="px-3 py-2 text-right">호출</th>
                    <th className="px-3 py-2 text-right">토큰</th>
                    <th className="px-3 py-2 text-right">예상 비용</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] font-mono text-[11px]">
                  {data!.byModel.map((m) => (
                    <tr key={m.model} className="hover:bg-[#23252e]/45 transition-colors">
                      <td className="px-3 py-2 text-slate-200">{m.model}</td>
                      <td className="px-3 py-2 text-right text-slate-400">{m.calls}</td>
                      <td className="px-3 py-2 text-right text-sky-300">{m.tokens.toLocaleString()}</td>
                      <td className="px-3 py-2 text-right text-emerald-300">${m.usd.toFixed(4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* 1-Click Full ZIP Backup & Restore */}
      <div className="lg:col-span-4 space-y-4">
        <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
          <div className="flex items-center gap-2">
            <Archive className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-100">원클릭 전체 백업 / 복원 (ZIP)</h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            작업 폴더별 메모리, 캐릭터 기억, 글로벌 스킬, 대화 세션, 체크포인트, 리서치 보고서, MCP 서버, Cron 스케줄, 자동 검증 Hooks, 사용량 기록 및 설정을 하나의 ZIP 파일로 내보내거나 복원합니다.
            갤러리의 이미지·영상·음악 파일(data/media)은 들어가지 않습니다.
          </p>

          {/* 바로 아래 내려받기 링크에 곧장 반영되는 켜고 끄기 → Switch */}
          <div className="flex items-center px-3 py-2.5 rounded-xl bg-[#0a0c12] border border-white/10 [&>div]:w-full [&>div]:justify-between">

            <Switch
              labelSide="left"
              label="API 키·텔레그램 토큰 포함 (주의)"
              checked={includeSecrets}
              onChange={setIncludeSecrets}
              color="#e11d48"
            />
          </div>

          <GlassButton asChild material="tinted" icon={<Download />} iconPosition="start" className={`w-full ${PRIMARY}`}>
            <a href={api.getBackupExportUrl(includeSecrets)} download>
              전체 백업 ZIP 다운로드
            </a>
          </GlassButton>

          <div className="pt-3 border-t border-white/[0.07] space-y-2">
            <input
              ref={zipInputRef}
              type="file"
              accept=".zip"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const ok = await askConfirm({
                  title: '백업 ZIP 복원',
                  message: `"${file.name}" 백업으로 현재 메모리·세션·설정을 바꿀까요? 지금 내용은 data/restore-safety 폴더에 보관합니다.`,
                  confirmText: '복원 실행',
                });
                if (!ok) return;
                setRestoring(true);
                try {
                  const res = await api.restoreBackupZip(file);
                  const left = res.skipped.length ? ` 복원하지 못한 항목: ${res.skipped.join(', ')}` : '';
                  showToast(`${res.restored.length}개 항목을 복원했습니다. 화면을 새로고침합니다.${left}`, 'success');
                  // This page still shows (and would save) what was there before
                  window.setTimeout(() => window.location.reload(), res.skipped.length ? 6000 : 1500);
                } catch (err: any) {
                  showToast(`복원 실패: ${err.message}`, 'error');
                } finally {
                  setRestoring(false);
                }
              }}
            />
            <GlassButton
              className="w-full"
              disabled={restoring}
              icon={restoring ? <Loader2 className="animate-spin" /> : <Upload />}
              iconPosition="start"
              onClick={() => zipInputRef.current?.click()}
            >
              백업 ZIP 파일에서 복원...
            </GlassButton>
          </div>
        </section>
      </div>
    </div>
  );
};
