// 글래스 UI 판 (src/glass/ 겹침층): 승인 = 초록 유리 버튼, 닫기 = 아이콘 유리 버튼. 단계 목록·접기 머리줄은 촘촘한 목록이라 평범한 줄(부드러운 hover)
import React, { useEffect, useRef } from 'react';
import { CheckCircle2, ChevronDown, MinusCircle, X, XCircle } from 'lucide-react';
import { InvestigationProgress } from './InvestigationProgress';
import type { AgentPlanState, PlanStep } from '../types';
import { GlassButton } from './liquid-glass/glass-button';

/**
 * Claude Code style live task list, pinned between the agent's last response and the composer.
 * - Collapsible (header click). Collapsed view shows the current step.
 * - Open steps become "cancelled" (X) when the user stops the run.
 */

// A progress note may predate a correction or a completed wait. Keep the
// historical note accessible without presenting it as the final result.
export function PlanSummary({ summary, finished }: { summary?: string; finished: boolean }) {
  if (!summary) return null;
  const style = 'px-4 pt-2 text-[11px] leading-snug text-slate-400';
  if (!finished) return <p className={style}>{summary}</p>;
  return (
    <details className={style}>
      <summary className="cursor-pointer">작업 진행 당시의 요약</summary>
      <p className="pt-1">{summary}</p>
    </details>
  );
}

interface Props {
  plan: AgentPlanState;
  streaming: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onDismiss: () => void;
  /** Present only when the plan awaits approval (Plan Mode). */
  onApprove?: () => void;
}

const SpinnerIcon: React.FC<{ active: boolean }> = ({ active }) => (
  <svg viewBox="0 0 16 16" className={`w-[15px] h-[15px] shrink-0 ${active ? 'animate-spin' : ''}`} aria-hidden>
    <circle cx="8" cy="8" r="6" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1.8" />
    <path d="M8 2 a6 6 0 0 1 6 6" fill="none" stroke="#e2e8f0" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

const PendingIcon = () => (
  <svg viewBox="0 0 16 16" className="w-[15px] h-[15px] shrink-0" aria-hidden>
    <circle cx="8" cy="8" r="6" fill="none" stroke="#64748b" strokeWidth="1.5" strokeDasharray="2.4 2.2" />
  </svg>
);

function StepIcon({ status, streaming }: { status: PlanStep['status']; streaming: boolean }) {
  switch (status) {
    case 'in_progress':
      return <SpinnerIcon active={streaming} />;
    case 'done':
      return <CheckCircle2 className="w-[15px] h-[15px] shrink-0 text-emerald-400/90" />;
    case 'cancelled':
      return <XCircle className="w-[15px] h-[15px] shrink-0 text-rose-400/85" />;
    case 'skipped':
      return <MinusCircle className="w-[15px] h-[15px] shrink-0 text-slate-500" />;
    default:
      return <PendingIcon />;
  }
}

export function planIsFinished(plan: AgentPlanState | null | undefined): boolean {
  return Boolean(plan && plan.steps.length > 0 && plan.steps.every((s) => s.status === 'done' || s.status === 'skipped'));
}

export function planHasUnfinished(plan: AgentPlanState | null | undefined): boolean {
  return Boolean(plan && plan.steps.some((s) => s.status !== 'done' && s.status !== 'skipped'));
}

/** Mark every open step cancelled (user pressed stop). */
export function cancelOpenPlanSteps(plan: AgentPlanState): AgentPlanState {
  if (!plan.steps.some((s) => s.status === 'pending' || s.status === 'in_progress')) return plan;
  return {
    ...plan,
    readyForApproval: false,
    cancelledAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    steps: plan.steps.map((s) =>
      s.status === 'pending' || s.status === 'in_progress' ? { ...s, status: 'cancelled' as const } : s
    ),
  };
}

export const TaskPlanDock: React.FC<Props> = ({ plan, streaming, collapsed, onToggleCollapsed, onDismiss, onApprove }) => {
  const listRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLDivElement>(null);

  const total = plan.steps.length;
  const done = plan.steps.filter((s) => s.status === 'done').length;
  const skipped = plan.steps.filter((s) => s.status === 'skipped').length;
  const cancelled = plan.steps.filter((s) => s.status === 'cancelled').length;
  const current = plan.steps.find((s) => s.status === 'in_progress') || null;
  const finished = planIsFinished(plan);
  const progress = total > 0 ? (done / total) * 100 : 0;

  // 상태 낱말은 '승인 대기'·'진행 중'처럼 띄어 쓴 두 낱말이 섞여 있어 GlassBadge(한 낱말) 대신 평범한 알약
  const state: { label: string; cls: string } = plan.readyForApproval
    ? { label: '승인 대기', cls: 'text-amber-300 bg-amber-500/12 border-amber-400/25' }
    : cancelled > 0
    ? { label: '중단됨', cls: 'text-rose-300 bg-rose-500/12 border-rose-400/25' }
    : plan.provisionalFrom != null
    ? { label: '임시 계획', cls: 'text-sky-300 bg-sky-400/10 border-sky-400/25' }
    : total > 0 && skipped === total
    ? { label: '전체 건너뜀', cls: 'text-slate-300 bg-white/5 border-white/10' }
    : finished
    ? { label: '완료', cls: 'text-emerald-300 bg-emerald-500/12 border-emerald-400/25' }
    : streaming
    ? { label: '진행 중', cls: 'text-sky-300 bg-sky-500/12 border-sky-400/25' }
    : { label: '대기', cls: 'text-slate-300 bg-[#292a33]/45 border-white/10' };

  // Keep the current step in view inside the scrollable list.
  useEffect(() => {
    if (collapsed || !currentRef.current || !listRef.current) return;
    const list = listRef.current;
    const el = currentRef.current;
    const top = el.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + el.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTo({ top: Math.max(0, top - list.clientHeight / 2 + el.offsetHeight / 2), behavior: 'smooth' });
    }
  }, [current?.id, collapsed]);

  return (
    <div
      className="mb-2 rounded-2xl border border-white/[0.09] bg-[#12151d]/95 backdrop-blur-md shadow-[0_8px_30px_-12px_rgba(0,0,0,0.7)] overflow-hidden ag-plan-dock"
      role="region"
      aria-label="작업 계획"
    >
      {/* Header: 32 px 줄 (유리 버튼 sm) */}
      <div className="flex items-center gap-2 pl-2 pr-1.5 py-1.5">
        <button
          type="button"
          onClick={onToggleCollapsed}
          className="flex-1 min-w-0 flex items-center gap-2 px-1.5 py-1 rounded-xl hover:bg-[#33353d]/45 text-left cursor-pointer transition-colors"
          aria-expanded={!collapsed}
          title={collapsed ? '작업 계획 펼치기' : '작업 계획 접기'}
        >
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${collapsed ? '-rotate-90' : ''}`}
          />
          {collapsed && current ? (
            <span className="flex items-center gap-2 min-w-0">
              <StepIcon status="in_progress" streaming={streaming} />
              <span className="truncate text-[12.5px] font-semibold text-slate-100">{current.title}</span>
            </span>
          ) : (
            <span className="truncate text-[12.5px] font-semibold text-slate-100">{plan.title || '작업 계획'}</span>
          )}
          <span className="shrink-0 font-mono text-[10.5px] text-slate-400 tabular-nums">
            {done}/{total}{skipped > 0 && <span className="ml-1">· 건너뜀 {skipped}</span>}
          </span>
          <span className={`shrink-0 px-1.5 py-px rounded-md border text-[10px] font-medium ${state.cls}`}>{state.label}</span>
        </button>
        {onApprove && !streaming && (
          <GlassButton
            size="sm"
            material="tinted"
            className="bg-emerald-600 text-white"
            icon={<CheckCircle2 />}
            iconPosition="start"
            onClick={onApprove}
          >
            승인 후 실행
          </GlassButton>
        )}
        {!streaming && (
          <GlassButton
            size="sm"
            aria-label="작업 계획 닫기"
            title="작업 계획 닫기"
            icon={<X />}
            className="w-8 !px-0"
            onClick={onDismiss}
          />
        )}
      </div>

      {/* Progress bar */}
      <div className="h-[2px] bg-[#292a33]/45">
        <div
          className={`h-full transition-[width] duration-500 ease-out ${
            cancelled > 0 ? 'bg-rose-400/60' : finished ? 'bg-emerald-400/70' : 'bg-sky-400/70'
          }`}
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Steps */}
      <div
        className={`grid transition-[grid-template-rows] duration-200 ease-out ${
          collapsed ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]'
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <InvestigationProgress value={plan.investigation} />
          <PlanSummary summary={plan.summary} finished={finished} />
          <div ref={listRef} className="relative max-h-[min(34vh,260px)] overflow-y-auto overscroll-contain px-2.5 py-1.5">
            {plan.steps.map((st, idx) => {
              const isCurrent = st.status === 'in_progress';
              const muted = st.status === 'done' || st.status === 'skipped' || st.status === 'cancelled';
              return (
                <div
                  key={st.id || idx}
                  ref={isCurrent ? currentRef : undefined}
                  className={`flex items-start gap-2.5 px-1.5 py-[5px] rounded-xl ${isCurrent ? 'bg-[#292a33]/45' : ''}`}
                >
                  <span className="mt-[1px]">
                    <StepIcon status={st.status} streaming={streaming} />
                  </span>
                  <span
                    className={`min-w-0 break-words text-[12.5px] leading-[1.45] ${
                      isCurrent
                        ? 'font-semibold text-slate-50'
                        : muted
                        ? `text-slate-500 ${st.status !== 'done' ? 'line-through decoration-slate-600' : ''}`
                        : 'text-slate-300'
                    }`}
                  >
                    {st.title}
                  </span>
                </div>
              );
            })}
          </div>
          {cancelled > 0 && !streaming && (
            <div className="px-4 pb-2 text-[10.5px] text-rose-300/80">
              사용자가 중단해 남은 {cancelled}개 단계를 취소했습니다. "계속"이라고 보내면 이어서 진행합니다.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
