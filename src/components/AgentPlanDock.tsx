// 글래스 UI 판: TaskPlanDock 과 같은 모양의 작업 계획 판에 접근성을 더한 판.
// - 단계마다 상태 글자(완료·진행 중·대기·건너뜀·취소됨)를 화면 읽기 프로그램에 알린다 (아이콘은 장식).
// - 머리줄 상태: 계획 승인을 기다릴 때만 '사용자 확인 대기', 실행이 멈춘 채 단계가 남았으면 '진행 중 계획 남음'.
// 계획 도우미 함수(planIsFinished 등)는 TaskPlanDock 의 것을 그대로 쓴다.
import React, { useEffect, useRef } from 'react';
import { CheckCircle2, ChevronDown, MinusCircle, X, XCircle } from 'lucide-react';
import { InvestigationProgress } from './InvestigationProgress';
import type { AgentPlanState, PlanStep } from '../types';
import { GlassButton } from './liquid-glass/glass-button';
import { planIsFinished, PlanSummary } from './TaskPlanDock';

interface Props {
  plan: AgentPlanState;
  streaming: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onDismiss: () => void;
  /** Present only when the plan awaits approval (Plan Mode). */
  onApprove?: () => void;
}

export const PLAN_STEP_LABEL: Record<PlanStep['status'], string> = {
  pending: '대기',
  in_progress: '진행 중',
  done: '완료',
  skipped: '건너뜀',
  cancelled: '취소됨',
};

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
      return <CheckCircle2 aria-hidden className="w-[15px] h-[15px] shrink-0 text-emerald-400/90" />;
    case 'cancelled':
      return <XCircle aria-hidden className="w-[15px] h-[15px] shrink-0 text-rose-400/85" />;
    case 'skipped':
      return <MinusCircle aria-hidden className="w-[15px] h-[15px] shrink-0 text-slate-500" />;
    default:
      return <PendingIcon />;
  }
}

/** Header state of a plan: only a plan approval waits for the user. */
export function planStateLabel(plan: AgentPlanState, streaming: boolean): { label: string; short: string; cls: string } {
  const cancelled = plan.steps.some((s) => s.status === 'cancelled');
  if (plan.readyForApproval) return { label: '사용자 확인 대기', short: '확인 대기', cls: 'text-amber-300 bg-amber-500/12 border-amber-400/25' };
  if (cancelled) return { label: '중단됨', short: '중단됨', cls: 'text-rose-300 bg-rose-500/12 border-rose-400/25' };
  if (plan.provisionalFrom != null) return { label: '임시 계획', short: '임시', cls: 'text-sky-300 bg-sky-400/10 border-sky-400/25' };
  if (plan.steps.length && plan.steps.every(s=>s.status==='skipped')) return {label:'전체 건너뜀', short:'건너뜀', cls:'text-slate-300 bg-white/5 border-white/10'};
  if (planIsFinished(plan)) return { label: '완료', short: '완료', cls: 'text-emerald-300 bg-emerald-500/12 border-emerald-400/25' };
  if (streaming) return { label: '진행 중', short: '진행 중', cls: 'text-sky-300 bg-sky-500/12 border-sky-400/25' };
  return { label: '진행 중 계획 남음', short: '계획 남음', cls: 'text-slate-200 bg-[#292a33]/45 border-white/10' };
}

export const AgentPlanDock: React.FC<Props> = ({ plan, streaming, collapsed, onToggleCollapsed, onDismiss, onApprove }) => {
  const listRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLLIElement>(null);

  const total = plan.steps.length;
  const done = plan.steps.filter((s) => s.status === 'done').length;
  const skipped = plan.steps.filter((s) => s.status === 'skipped').length;
  const cancelled = plan.steps.filter((s) => s.status === 'cancelled').length;
  const current = plan.steps.find((s) => s.status === 'in_progress') || null;
  const finished = planIsFinished(plan);
  const progress = total > 0 ? (done / total) * 100 : 0;
  const state = planStateLabel(plan, streaming);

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
            aria-hidden
            className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${collapsed ? '-rotate-90' : ''}`}
          />
          {collapsed && current ? (
            <span className="flex items-center gap-2 min-w-0">
              <StepIcon status="in_progress" streaming={streaming} />
              <span className="truncate text-[12.5px] font-semibold text-slate-100">
                <span className="sr-only">진행 중인 단계: </span>
                {current.title}
              </span>
            </span>
          ) : (
            <span className="truncate text-[12.5px] font-semibold text-slate-100">{plan.title || '작업 계획'}</span>
          )}
          <span className="shrink-0 font-mono text-[10.5px] text-slate-400 tabular-nums">
            <span className="sr-only">완료 단계 </span>
            {done}/{total}{skipped > 0 && <span className="ml-1">· 건너뜀 {skipped}</span>}
          </span>
          <span className={`shrink-0 px-1.5 py-px rounded-md border text-[10px] font-medium ${state.cls}`} title={state.label}>
            {/* Phones show the short form (room for the plan title); screen readers always get the full label */}
            <span aria-hidden className="xs:hidden">{state.short}</span>
            <span className="sr-only xs:not-sr-only">{state.label}</span>
          </span>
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

      {/* Progress bar (the count above carries the same information as text) */}
      <div className="h-[2px] bg-[#292a33]/45" aria-hidden>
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
        <div className="min-h-0 overflow-hidden" aria-hidden={collapsed || undefined}>
          <InvestigationProgress value={plan.investigation} />
          <PlanSummary summary={plan.summary} finished={finished} />
          <div ref={listRef} className="relative max-h-[min(34vh,260px)] overflow-y-auto overscroll-contain px-2.5 py-1.5">
            <ol className="m-0 p-0 list-none" aria-label="계획 단계">
              {plan.steps.map((st, idx) => {
                const isCurrent = st.status === 'in_progress';
                const muted = st.status === 'done' || st.status === 'skipped' || st.status === 'cancelled';
                return (
                  <li
                    key={st.id || idx}
                    ref={isCurrent ? currentRef : undefined}
                    aria-current={isCurrent ? 'step' : undefined}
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
                      <span className="sr-only">
                        {idx + 1}단계 {PLAN_STEP_LABEL[st.status]}:{' '}
                      </span>
                      {st.title}
                    </span>
                  </li>
                );
              })}
            </ol>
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
