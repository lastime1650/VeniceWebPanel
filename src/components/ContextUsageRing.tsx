import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronRight, Copy, Info, Loader2, Minimize2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { ContextBreakdown, ContextBreakdownItem, ReviewMemorySummary } from '../types';
// 글래스 UI 판: 링 = 유리 버튼, 자세히 = 데스크톱은 버튼이 펼쳐지는 GlassPopover, 폰은 떠오르는 GlassDialog
import { GlassButton } from './liquid-glass/glass-button';
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from './liquid-glass/glass-popover';
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogTitle } from './liquid-glass/glass-dialog';

/**
 * Claude Code style context-usage indicator.
 * - Small progress ring next to the send button.
 * - Hover: "% used · used / limit" tooltip.
 * - Click: translucent panel with a segmented donut and a /context-like per-category breakdown,
 *   including how every number was obtained (heuristic estimate vs API-measured).
 */

export interface ContextRingCalibration {
  /** Heuristic estimate of a past request's first step. */
  estimated: number;
  /** prompt_tokens the API actually reported for that same step. */
  actual: number;
}

export interface ContextRingLastTurn {
  steps: number;
  first: number;
  last: number;
  peak: number;
  billedPrompt: number;
}

export interface ContextRingLive {
  breakdown: ContextBreakdown | null;
  firstStep: number;
  lastStep: number;
  steps: number;
}

interface ReviewContext {
  memory?: ReviewMemorySummary & {required?: boolean; facts?: boolean};
  model: string; phase: 'direct' | 'collect' | 'synthesis'; running: boolean;
  limit: number; input: number; peak: number; total: number; requests: number;
  windows: number; recovered: number; sources: number; estimated: boolean;
}

interface Props {
  breakdown: ContextBreakdown | null;
  /** true while breakdown is a client-only fallback (server endpoint unavailable). */
  fallback: boolean;
  loading: boolean;
  composerTokens: number;
  composerMediaCount: number;
  ctxLimit: number;
  reserveTokens: number;
  modelName: string;
  calibration: ContextRingCalibration | null;
  lastTurn: ContextRingLastTurn | null;
  live: ContextRingLive | null;
  streaming: boolean;
  notes: string[];
  isDesktop: boolean;
  canCompact: boolean;
  compacting: boolean;
  onCompact: () => void;
  onRefresh: () => void;
  onCopy: (text: string) => void;
  /** This session's automatic compaction threshold, chosen here (between turns only) */
  autoCompact?: {
    /** Threshold in force (tokens; 0 = off), already capped to the model */
    applied: number;
    /** The session's own choice: undefined = the default */
    own?: number;
    /** Usable input of the current model (the cap) */
    usable: number;
    choices: number[];
    defaultLabel: string;
    disabled: boolean;
    onChange: (value: number | null) => void;
  };
}

const CAT_COLORS: Record<string, string> = {
  system: '#94a3b8',
  preset: '#818cf8',
  memory: '#f59e0b',
  tools: '#38bdf8',
  mcp: '#34d399',
  messages: '#a78bfa',
  turn: '#f472b6',
  composer: '#e2e8f0',
  reserve: '#475569',
};
const FREE_COLOR = 'rgba(255,255,255,0.07)';

/** A number that glides to its new value (compaction, a new threshold) instead of jumping. */
function useGlide(target: number, ms = 600): number {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now(), a = from.current, b = target;
    if (a === b || typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      from.current = b; setShown(b); return;
    }
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const v = a + (b - a) * (1 - Math.pow(1 - t, 3));
      from.current = v; setShown(v);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return shown;
}

export function fmtTokens(n: number): string {
  const v = Math.max(0, Math.round(n));
  if (v < 1000) return String(v);
  if (v < 100_000) return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  if (v < 1_000_000) return `${Math.round(v / 1000)}k`;
  return `${(v / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
}

function pctOf(n: number, total: number): string {
  if (total <= 0) return '—';
  const p = (n / total) * 100;
  if (p > 0 && p < 0.1) return '<0.1%';
  if (p > 99.9 && p < 100) return '>99.9%';
  return `${p.toFixed(p < 10 || p >= 99.5 ? 1 : 0).replace(/\.0$/, '')}%`;
}

function levelColor(pct: number): string {
  if (pct >= 90) return '#fb7185';
  if (pct >= 70) return '#fbbf24';
  return '#cbd5e1';
}

interface Segment {
  key: string;
  label: string;
  detail?: string;
  tokens: number;
  color: string;
  items: ContextBreakdownItem[];
  measured?: boolean;
}

type ReviewDetailsProps = {review: ReviewContext | null; memory?: ReviewMemorySummary};
const memoryLinks: Record<ReviewMemorySummary['link'],string> = {
  new:'새 작업', related:'관련 작업 연결', return:'이전 작업 복귀', continue:'직전 작업 계속',
  plan:'계획 연결', restored:'실행 복원', ambiguous:'연결 불명확 · 별도 보관',
};

function ReviewContextDetails({review,memory}: ReviewDetailsProps) {
  const used=review?.memory;
  return (
    <section aria-label="검증 모델 전용" className="min-w-0 rounded-xl border border-teal-300/15 bg-teal-300/[.045] p-3 text-xs text-slate-300 space-y-2 tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-teal-200 font-semibold">검증 모델 전용</span>
        <span className="text-[11px] text-slate-400">{review?.running ? '검수 중' : review ? '최근 측정값' : '사전 검수 대기'}</span>
      </div>
      {review ? <>
        <div className="break-all text-[11px] text-slate-400">{review.model}</div>
        <div className="flex flex-wrap justify-between gap-1">
          <span>{review.phase === 'collect' ? '근거 분할' : review.phase === 'synthesis' ? '종합 판정' : '원문 검수'} · {review.estimated ? '입력 추정' : '입력'}</span>
          <span>{review.input.toLocaleString()} / {review.limit > 0 ? review.limit.toLocaleString() : '한도 미제공'} 토큰</span>
        </div>
        {review.limit > 0 && <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-teal-300 motion-safe:transition-all" style={{width: Math.min(100,100 * review.input / review.limit)+'%'}} />
        </div>}
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
          <span>소스 {review.sources}개</span><span>이전 범위 복원 {review.recovered}개</span>
          <span>요청 {review.requests}회</span>
          {review.windows > 0 && <span>분할 검수 {review.windows}건</span>}
        </div>
        {review.requests > 1 && <div className="text-[11px] text-slate-400">최대 입력 {fmtTokens(review.peak)} · 누적 입력 {fmtTokens(review.total)} 토큰</div>}
      </> : <p className="text-slate-400 leading-relaxed">이 작업에서 Update Plan이 검증 모델을 호출하면 입력 토큰과 조사 근거가 표시됩니다.</p>}
      {memory && <div className="space-y-2 border-t border-teal-200/10 pt-3 leading-relaxed">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="font-semibold text-teal-200">작업별 장기 메모리</span>
          <span className="text-[11px] text-slate-300">{memoryLinks[memory.link]}</span>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
          {([['요청·정정',memory.instructions],['질문 응답',memory.preferences],['참조 파일',memory.files],
            ['테스트 기록',memory.tests],['미해결 검수',memory.open],['해결 기록',memory.addressed],
            ['무효화된 검수',memory.invalidated]] as const).map(([title,count])=>
            <div key={title} className="flex flex-wrap justify-between gap-x-1">
              <dt className="text-slate-400">{title}</dt>
              <dd className={title==='미해결 검수' && count>0 ? 'text-amber-200' : ''}>{count}</dd>
            </div>)}
        </dl>
        {used && used.required!==undefined && <p className="break-words text-[11px] text-teal-100">
          최근 사전 검수 입력 · {[used.required && '필수 이력',used.facts && '참고 기록'].filter(Boolean).join(' · ') || '추가 이력 없음'}
        </p>}
        <p className="text-[11px] text-slate-400">보관 중인 기록 수입니다. 과거 검수 결과는 현재 작업의 통과 근거로 쓰지 않습니다.</p>
        {memory.storage==='retry' && <p role="status" className="text-[11px] text-amber-200">저장 오류로 일부 기록이 다음 작업에 이어지지 않을 수 있습니다.</p>}
      </div>}
    </section>
  );
}

/** The review meter is visible even before the first preflight or with a collapsed plan. */
export function ReviewContextButton({review,memory,isDesktop}: ReviewDetailsProps & {isDesktop: boolean}) {
  const [open,setOpen]=useState(false);
  const pct=review && review.limit>0 ? Math.min(100,100*review.input/review.limit) : null;
  const value=review ? (review.estimated?'≈':'')+(review.limit>0 ? pctOf(review.input,review.limit) : fmtTokens(review.input)+' 토큰') : '대기';
  const label='검증 컨텍스트';
  const face=<>
    {review?.running ? <Loader2 aria-hidden className="size-3.5 motion-safe:animate-spin" /> : <ShieldCheck aria-hidden className="size-3.5" />}
    <span>{label}</span>
    {pct!==null && <span aria-hidden className="hidden sm:block w-12 h-1 rounded-full bg-teal-100/15 overflow-hidden">
      <span className="block h-full bg-teal-300 rounded-full motion-safe:transition-all" style={{width:pct+'%'}} />
    </span>}
    <span className="text-[11px] tabular-nums text-teal-100">{value}</span>
    <ChevronRight aria-hidden className="size-3 opacity-70" />
  </>;
  const style='!h-8 !px-2.5 !gap-1.5 !text-[11.5px] !font-medium !text-teal-200 !bg-teal-400/10 !border-teal-300/20 hover:!bg-teal-400/20 [&_svg]:!size-3.5';
  const details=<div className="max-h-[65dvh] overflow-y-auto overscroll-contain">
    <ReviewContextDetails review={review} memory={memory}/>
    <p className="mt-2 px-1 text-[11px] leading-relaxed text-slate-400">Update Plan 사전 검수의 입력 사용량입니다. 작업 모델의 대화 컨텍스트와 별도로 계산합니다.</p>
  </div>;
  return isDesktop ? (
    <GlassPopover open={open} onOpenChange={setOpen}>
      <GlassPopoverTrigger aria-label={label} className={style}>{face}</GlassPopoverTrigger>
      <GlassPopoverContent side="top" align="end" over="edge" aria-label={label} className="!w-[376px] !p-3">
        <div className="flex items-center justify-between">
          <GlassPopoverTitle>{label}</GlassPopoverTitle>
          <GlassPopoverClose aria-label="검증 컨텍스트 닫기" className="!size-8 !px-0"><X className="size-4"/></GlassPopoverClose>
        </div>
        {details}
      </GlassPopoverContent>
    </GlassPopover>
  ) : <>
    <button type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}
      className={'inline-flex cursor-pointer items-center justify-center rounded-full border whitespace-nowrap '+style}>{face}</button>
    <GlassDialog open={open} onOpenChange={setOpen}>
      <GlassDialogContent aria-label={label} className="!w-[min(26rem,calc(100%-1rem))] !gap-2 !p-3">
        <div className="flex items-center justify-between">
          <GlassDialogTitle>{label}</GlassDialogTitle>
          <GlassDialogClose aria-label="검증 컨텍스트 닫기" className="!size-8 !px-0"><X className="size-4"/></GlassDialogClose>
        </div>
        {details}
      </GlassDialogContent>
    </GlassDialog>
  </>;
}

export const ContextUsageRing: React.FC<Props> = (props) => {
  const {
    breakdown,
    fallback,
    loading,
    composerTokens,
    composerMediaCount,
    ctxLimit,
    reserveTokens,
    modelName,
    calibration,
    lastTurn,
    live,
    streaming,
    notes,
    isDesktop,
    canCompact,
    compacting,
    onCompact,
    onRefresh,
    onCopy,
  } = props;

  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  // 링 버튼을 감싼 자리 (바깥 누름 판정용) — 팝오버/다이얼로그 위치는 글래스 쪽이 스스로 잡음
  const btnRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // During a run, the server's own breakdown + the per-step API numbers are authoritative.
  const liveActive = streaming && live && (live.breakdown || live.lastStep > 0);
  const baseBreakdown = (liveActive && live?.breakdown) || breakdown;

  // Calibration: scale heuristic estimates by actual/estimated from a measured request.
  const ratio = useMemo(() => {
    if (liveActive && live && live.breakdown && live.firstStep > 0 && live.breakdown.estimatedTotal > 0) {
      return Math.min(3, Math.max(0.5, live.firstStep / live.breakdown.estimatedTotal));
    }
    if (calibration && calibration.estimated > 0 && calibration.actual > 0) {
      return Math.min(3, Math.max(0.5, calibration.actual / calibration.estimated));
    }
    return 1;
  }, [liveActive, live, calibration]);

  const segments: Segment[] = useMemo(() => {
    const segs: Segment[] = [];
    for (const c of baseBreakdown?.categories || []) {
      if (c.tokens <= 0 && c.key !== 'messages') continue;
      segs.push({
        key: c.key,
        label: c.label,
        detail: c.detail,
        tokens: Math.round(c.tokens * ratio),
        color: CAT_COLORS[c.key] || '#64748b',
        items: c.items.map((it) => ({
          ...it,
          tokens: Math.round(it.tokens * ratio),
          children: it.children?.map((ch) => ({ ...ch, tokens: Math.round(ch.tokens * ratio) })),
        })),
      });
    }
    if (liveActive && live && live.lastStep > 0) {
      const estSum = segs.reduce((s, x) => s + x.tokens, 0);
      const extra = live.lastStep - estSum;
      if (extra > 0) {
        segs.push({
          key: 'turn',
          label: '이번 턴 도구 결과',
          detail: '실측 − 추정. 도구 출력·스크린샷 등 (턴 종료 후 다음 요청엔 미포함)',
          tokens: extra,
          color: CAT_COLORS.turn,
          items: [],
          measured: true,
        });
      }
    } else if (composerTokens > 0) {
      segs.push({
        key: 'composer',
        label: '입력 중 (전송 전)',
        detail:
          composerMediaCount > 0
            ? `입력창 텍스트 + 첨부 (미디어 ${composerMediaCount}개 × ~1000 가정)`
            : '입력창 텍스트 + 첨부 추출 텍스트',
        tokens: Math.round(composerTokens * ratio),
        color: CAT_COLORS.composer,
        items: [],
      });
    }
    return segs;
  }, [baseBreakdown, ratio, liveActive, live, composerTokens, composerMediaCount]);

  const used = useMemo(() => {
    const sum = segments.reduce((s, x) => s + x.tokens, 0);
    if (liveActive && live && live.lastStep > 0) return Math.max(sum, live.lastStep);
    return sum;
  }, [segments, liveActive, live]);

  const hasLimit = ctxLimit > 0;
  const reserve = hasLimit ? Math.min(reserveTokens, Math.max(0, ctxLimit - used)) : 0;
  const free = hasLimit ? Math.max(0, ctxLimit - used - reserve) : 0;
  const pctTarget = hasLimit ? Math.min(100, (used / ctxLimit) * 100) : 0;
  // Numbers glide to new values: a compaction shrinks them smoothly while the panel is open
  const pct = useGlide(pctTarget);
  const usedShown = useGlide(used);
  const pctLabel = hasLimit ? `${pct < 1 && pct > 0 ? pct.toFixed(1) : Math.round(pct)}%` : '—';
  // Automatic compaction deadline as a share of the window (1 = none inside the window)
  const deadlineTarget = hasLimit && props.autoCompact && props.autoCompact.applied > 0 ? Math.min(1, props.autoCompact.applied / ctxLimit) : 1;
  const deadline = useGlide(deadlineTarget, 500);
  const ringColor = levelColor(pct);
  const denominator = hasLimit ? ctxLimit : Math.max(1, used);

  // ---------- dismissal ----------
  // (위치는 GlassPopover 가 버튼에서 펼쳐지며 잡음. Esc·바깥 누름은 글래스 쪽도 닫지만 원래대로 여기서도 닫음)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open, isDesktop]);

  const toggleExpand = (k: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const summaryText = () => {
    const lines = [
      `Context Usage — ${modelName}`,
      `${used.toLocaleString()} / ${hasLimit ? ctxLimit.toLocaleString() : '?'} tokens (${pctLabel})`,
      '',
      ...segments.map((s) => `${s.label}: ${s.tokens.toLocaleString()} (${pctOf(s.tokens, denominator)})`),
      ...(reserve > 0 ? [`응답 예약 (max_tokens): ${reserve.toLocaleString()}`] : []),
      ...(hasLimit ? [`여유 공간: ${free.toLocaleString()} (${pctOf(free, denominator)})`] : []),
      '',
      `보정 계수: ×${ratio.toFixed(2)}`,
    ];
    if (lastTurn) {
      lines.push(
        `직전 턴: ${lastTurn.steps}스텝 · 첫 요청 ${lastTurn.first.toLocaleString()} · 최대 ${lastTurn.peak.toLocaleString()} · 과금 입력 누적 ${lastTurn.billedPrompt.toLocaleString()}`
      );
    }
    return lines.join('\n');
  };

  // ---------- small ring (button) ----------
  const R = 7;
  const C = 2 * Math.PI * R;
  const smallRing = (
    <svg width="18" height="18" viewBox="0 0 18 18" className="block -rotate-90" aria-hidden>
      <circle cx="9" cy="9" r={R} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="2.2" />
      <circle
        cx="9"
        cy="9"
        r={R}
        fill="none"
        stroke={ringColor}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray={`${hasLimit ? Math.max(pct > 0 ? 1.2 : 0, (pct / 100) * C) : 0} ${C}`}
        style={{ transition: 'stroke-dasharray 420ms ease, stroke 300ms ease' }}
      />
    </svg>
  );

  // ---------- big segmented donut ----------
  const BR = 50;
  const BC = 2 * Math.PI * BR;
  let acc = 0;
  const donutSegs = [
    ...segments.map((s) => ({ key: s.key, tokens: s.tokens, color: s.color })),
    ...(reserve > 0 ? [{ key: 'reserve', tokens: reserve, color: CAT_COLORS.reserve }] : []),
  ].filter((s) => s.tokens > 0);
  const bigDonut = (
    <div className="relative w-[132px] h-[132px] shrink-0">
      <svg width="132" height="132" viewBox="0 0 132 132" className="-rotate-90">
        <defs>
          <pattern id="ctx-deadline-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="5" height="5" fill="rgba(244,63,94,0.16)" />
            <line x1="0" y1="0" x2="0" y2="5" stroke="rgba(251,113,133,0.85)" strokeWidth="2" />
          </pattern>
        </defs>
        <circle cx="66" cy="66" r={BR} fill="none" stroke={FREE_COLOR} strokeWidth="14" />
        {/* Past the automatic compaction threshold: red hatching up to the window's end (the deadline) */}
        {deadline < 0.999 && (
          <>
            <circle cx="66" cy="66" r={BR} fill="none" stroke="url(#ctx-deadline-hatch)" strokeWidth="14"
              strokeDasharray={`${(1 - deadline) * BC} ${BC}`} strokeDashoffset={-deadline * BC} />
            <circle cx="66" cy="66" r={BR} fill="none" stroke="rgb(251,113,133)" strokeWidth="18"
              strokeDasharray={`1.4 ${BC}`} strokeDashoffset={-(deadline * BC - 0.7)}>
              <title>자동 압축 기준</title>
            </circle>
          </>
        )}
        {donutSegs.map((s) => {
          const frac = s.tokens / denominator;
          const len = Math.max(0, frac * BC);
          const gap = donutSegs.length > 1 && len > 3 ? 1.5 : 0;
          const el = (
            <circle
              key={s.key}
              cx="66"
              cy="66"
              r={BR}
              fill="none"
              stroke={s.color}
              strokeWidth={hoverKey === s.key ? 17 : 14}
              strokeDasharray={`${Math.max(len - gap, frac > 0 ? 0.8 : 0)} ${BC}`}
              strokeDashoffset={-acc * BC}
              opacity={hoverKey && hoverKey !== s.key ? 0.35 : 1}
              style={{ transition: 'stroke-width 150ms ease, opacity 150ms ease, stroke-dasharray 600ms ease, stroke-dashoffset 600ms ease' }}
              onMouseEnter={() => setHoverKey(s.key)}
              onMouseLeave={() => setHoverKey(null)}
            />
          );
          acc += frac;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <span className="text-[22px] font-semibold tabular-nums leading-none" style={{ color: ringColor }}>
          {hasLimit ? pctLabel : fmtTokens(used)}
        </span>
        <span className="mt-1 text-[10px] text-slate-400">{hasLimit ? '사용됨' : '토큰'}</span>
      </div>
    </div>
  );

  const renderItems = (items: ContextBreakdownItem[], parentKey: string, depth: number): React.ReactNode => {
    const limit = 14;
    const showAll = expanded.has(`${parentKey}::all`);
    const shown = showAll ? items : items.slice(0, limit);
    return (
      <div className={depth === 0 ? 'mt-1 mb-1.5 ml-[18px] border-l border-white/[0.08] pl-2.5' : 'ml-3'}>
        {shown.map((it, i) => {
          const k = `${parentKey}/${i}`;
          const hasKids = (it.children?.length || 0) > 0;
          const isOpen = expanded.has(k);
          return (
            <div key={k}>
              <button
                type="button"
                onClick={() => hasKids && toggleExpand(k)}
                className={`w-full flex items-center gap-1.5 py-[3px] px-1 rounded-lg text-left text-[11px] ${
                  hasKids ? 'cursor-pointer hover:text-slate-200 hover:bg-[#292a33]/45' : 'cursor-default'
                } text-slate-400`}
                title={it.detail || it.label}
              >
                {hasKids ? (
                  <ChevronRight className={`w-3 h-3 shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                ) : (
                  <span className="w-3 shrink-0" />
                )}
                <span className="truncate flex-1 min-w-0 font-mono text-[10.5px]">{it.label}</span>
                <span className="tabular-nums text-slate-500 shrink-0">{fmtTokens(it.tokens)}</span>
              </button>
              {hasKids && isOpen && renderItems(it.children!, k, depth + 1)}
            </div>
          );
        })}
        {items.length > limit && (
          <button
            type="button"
            onClick={() => toggleExpand(`${parentKey}::all`)}
            className="ml-[18px] mt-0.5 px-2 py-0.5 rounded-full text-[10.5px] text-indigo-300 hover:text-indigo-200 hover:bg-[#2e3038]/45 cursor-pointer"
          >
            {showAll ? '접기' : `외 ${items.length - limit}개 더 보기`}
          </button>
        )}
      </div>
    );
  };

  const legendRow = (
    key: string,
    color: string,
    label: string,
    tokens: number,
    detail: string | undefined,
    items: ContextBreakdownItem[],
    opts: { measured?: boolean; striped?: boolean } = {}
  ) => {
    const isOpen = expanded.has(key);
    const expandable = items.length > 0;
    return (
      <div key={key}>
        <button
          type="button"
          onClick={() => expandable && toggleExpand(key)}
          onMouseEnter={() => setHoverKey(key)}
          onMouseLeave={() => setHoverKey(null)}
          className={`w-full flex items-center gap-2 px-2 py-1 rounded-xl text-left transition ${
            hoverKey === key ? 'bg-[#33353d]/45' : ''
          } ${expandable ? 'cursor-pointer' : 'cursor-default'}`}
          title={detail}
        >
          <span
            className="w-2.5 h-2.5 rounded-[3px] shrink-0"
            style={{
              background: opts.striped
                ? `repeating-linear-gradient(45deg, ${color} 0 2px, transparent 2px 4px)`
                : color,
              border: key === 'free' ? '1px solid rgba(255,255,255,0.18)' : undefined,
            }}
          />
          <span className="flex-1 min-w-0">
            <span className="flex items-center gap-1 text-[12px] text-slate-200 truncate">
              {label}
              {opts.measured && (
                <span className="px-1 rounded bg-pink-500/15 text-[9px] text-pink-300 font-medium">실측</span>
              )}
              {expandable && (
                <ChevronRight className={`w-3 h-3 text-slate-500 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
              )}
            </span>
          </span>
          <span className="tabular-nums text-[11.5px] text-slate-300 shrink-0">{fmtTokens(tokens)}</span>
          <span className="tabular-nums text-[10.5px] text-slate-500 w-[42px] text-right shrink-0">
            {pctOf(tokens, denominator)}
          </span>
        </button>
        {expandable && isOpen && renderItems(items, key, 0)}
      </div>
    );
  };

  const calibrationLine = (() => {
    if (liveActive && live && live.firstStep > 0 && live.breakdown) {
      return `이번 요청 실측 보정 ×${ratio.toFixed(2)} (추정 ${fmtTokens(live.breakdown.estimatedTotal)} → API ${fmtTokens(live.firstStep)})`;
    }
    if (calibration) {
      return `실측 보정 ×${ratio.toFixed(2)} (직전 요청 추정 ${fmtTokens(calibration.estimated)} → API ${fmtTokens(calibration.actual)})`;
    }
    return '아직 실측 데이터 없음 — 첫 응답 후 API prompt_tokens로 자동 보정';
  })();

  const panelBody = (
    <div className="flex flex-col max-h-[min(78vh,640px)]">
      {/* Header */}
      <div className="flex items-start gap-2 px-4 pt-3.5 pb-2.5 border-b border-white/[0.07]">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-100">
            컨텍스트 사용량
            {(loading || (streaming && liveActive)) && (
              <span className="inline-flex items-center gap-1 text-[10px] font-normal text-slate-400">
                <Loader2 className="w-3 h-3 animate-spin" />
                {streaming ? '실시간' : '계산 중'}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 truncate">{modelName}</div>
          <div className="mt-1.5 text-[12px] text-slate-300 tabular-nums">
            <span className="font-semibold text-slate-100">{used.toLocaleString()}</span>
            {' / '}
            {hasLimit ? ctxLimit.toLocaleString() : '한도 정보 없음'} 토큰
            {hasLimit && <span className="ml-1.5" style={{ color: ringColor }}>({pctLabel})</span>}
          </div>
        </div>
        {/* 유리판 안의 버튼: 판의 결을 따르는 부드러운 알약 (키트의 quiet 버튼과 같은 모양) */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            aria-label="다시 계산"
            className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#383a42]/45 text-slate-300 hover:text-slate-100 hover:bg-[#585a61]/45 cursor-pointer transition-colors"
            title="다시 계산"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {isDesktop ? (
            <GlassPopoverClose
              onClick={() => setOpen(false)}
              aria-label="닫기"
              className="!h-8 !w-8 !px-0 text-slate-300"
              title="닫기 (Esc)"
            >
              <X className="w-3.5 h-3.5" />
            </GlassPopoverClose>
          ) : (
            <GlassDialogClose
              onClick={() => setOpen(false)}
              aria-label="닫기"
              className="!h-8 !w-8 !px-0 text-slate-300"
              title="닫기 (Esc)"
            >
              <X className="w-3.5 h-3.5" />
            </GlassDialogClose>
          )}
        </div>
      </div>

      <div className="overflow-y-auto overscroll-contain px-3 py-3 space-y-3">
        {breakdown?.window?.changed&&<div className="text-xs text-indigo-200 px-2 py-1">
          이전 대화에서 관련 내용을 선별했습니다. 전체 약 {breakdown.window.before?.toLocaleString()} → 전송 약 {breakdown.window.total.toLocaleString()} 토큰
        </div>}
        {hasLimit && pct >= 80 && (
          <div className="flex items-start gap-2 px-2.5 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25 text-[11px] text-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" />
            <span>
              컨텍스트가 {pctLabel} 찼습니다. /compact로 원문을 보관하고 최근 대화만 남길 수 있습니다.
            </span>
          </div>
        )}
        {fallback && (
          <div className="flex items-start gap-2 px-2.5 py-2 rounded-xl bg-sky-500/10 border border-sky-400/20 text-[11px] text-sky-200">
            <Info className="w-3.5 h-3.5 mt-px shrink-0" />
            <span>
              서버 분석 API에 연결하지 못해 브라우저에서 추정했습니다. 시스템 프롬프트·도구·메모리는 빠져 있습니다.
              start-venice-studio.bat으로 서버를 다시 시작하면 전체 분석이 표시됩니다.
            </span>
          </div>
        )}

        {/* Donut + legend */}
        <div className="flex gap-3 items-center">
          {bigDonut}
          <div className="flex-1 min-w-0 space-y-1 text-[11px] text-slate-400">
            <div className="flex justify-between">
              <span>사용</span>
              <span className="tabular-nums text-slate-200">{fmtTokens(Math.round(usedShown))}</span>
            </div>
            {reserve > 0 && (
              <div className="flex justify-between">
                <span>응답 예약</span>
                <span className="tabular-nums text-slate-300">{fmtTokens(reserve)}</span>
              </div>
            )}
            {hasLimit && (
              <div className="flex justify-between">
                <span>여유</span>
                <span className="tabular-nums text-slate-300">{fmtTokens(free)}</span>
              </div>
            )}
            {hasLimit && (
              <div className="flex justify-between">
                <span>한도</span>
                <span className="tabular-nums text-slate-300">{fmtTokens(ctxLimit)}</span>
              </div>
            )}
            {lastTurn && !streaming && (
              <div className="flex justify-between">
                <span>직전 턴 최대</span>
                <span className="tabular-nums text-slate-300">{fmtTokens(lastTurn.peak)}</span>
              </div>
            )}
            {props.autoCompact && (() => {
              const a = props.autoCompact!;
              const own = a.own;
              const custom = own !== undefined && own > 0 && !a.choices.includes(own);
              return (
                <div className="pt-1 space-y-0.5">
                  <label className="flex items-center justify-between gap-2">
                    <span>자동 압축 기준</span>
                    <select
                      value={own === undefined ? 'default' : String(own)}
                      disabled={a.disabled}
                      onChange={(e) => a.onChange(e.target.value === 'default' ? null : Number(e.target.value))}
                      aria-label="이 세션의 자동 압축 기준"
                      className="max-w-[11rem] rounded-lg border border-white/15 bg-[#151826] px-2 py-1 text-[12px] text-slate-100 tabular-nums outline-none disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <option value="default">{a.defaultLabel}</option>
                      {a.choices.map((n) => (
                        <option key={n} value={n}>{fmtTokens(n)}</option>
                      ))}
                      {custom && <option value={own}>{fmtTokens(own!)} (직접 지정)</option>}
                      <option value="0">끄기 (직접 /compact만)</option>
                    </select>
                  </label>
                  <div className="text-[10.5px] text-slate-500">
                    {a.disabled
                      ? '응답이 끝난 뒤 바꿀 수 있어요'
                      : a.applied > 0
                      ? `문맥이 ${fmtTokens(a.applied)}에 닿으면 턴이 끝날 때 압축${own !== undefined && own > a.usable && a.usable > 0 ? ' · 모델 상한에 맞춤' : ''}`
                      : '자동 압축 꺼짐'}
                  </div>
                </div>
              );
            })()}
            {liveActive && live && (
              <div className="flex justify-between">
                <span>현재 스텝</span>
                <span className="tabular-nums text-pink-300">
                  #{live.steps} · {fmtTokens(live.lastStep)}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Category breakdown */}
        <div>
          <div className="px-1.5 pb-1 text-[10px] uppercase tracking-wider text-slate-500">카테고리별</div>
          {segments.map((s) => legendRow(s.key, s.color, s.label, s.tokens, s.detail, s.items, { measured: s.measured }))}
          {reserve > 0 &&
            legendRow('reserve', CAT_COLORS.reserve, '응답 예약 (max_tokens)', reserve, '출력용으로 남겨두는 토큰', [], {
              striped: true,
            })}
          {hasLimit && legendRow('free', FREE_COLOR, '여유 공간', free, undefined, [])}
        </div>

        {/* Transparency: how the numbers were obtained */}
        <div className="rounded-xl bg-[#1e2029]/45 border border-white/[0.06] px-3 py-2.5 space-y-1.5 text-[10.5px] leading-relaxed text-slate-400">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">측정 근거</div>
          <div>
            • 카테고리 값은 문자 기반 추정입니다 (한글·한자 ≈1.7자/토큰, 그 외 ≈3.9자/토큰, 도구는 JSON 스키마 전체
            길이).
          </div>
          <div>• {calibrationLine}</div>
          {lastTurn && (
            <div>
              • 직전 턴 API 실측: {lastTurn.steps}스텝 · 첫 요청 {lastTurn.first.toLocaleString()} · 최대{' '}
              {lastTurn.peak.toLocaleString()} 토큰 (도구 결과 포함). 과금 입력 누적{' '}
              {lastTurn.billedPrompt.toLocaleString()} 토큰은 스텝마다 다시 보낸 양의 합이라 점유율과 다릅니다.
            </div>
          )}
          {!liveActive && (
            <div>• 링은 다음 전송 시 보낼 양(시스템 + 도구 + 대화 기록 + 입력 중 내용)을 보여줍니다.</div>
          )}
          {notes.map((n, i) => (
            <div key={i}>• {n}</div>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 px-3 py-2.5 border-t border-white/[0.07]">
        <button
          type="button"
          onClick={() => {
            onCompact();
            setOpen(false);
          }}
          disabled={!canCompact || compacting || streaming}
          className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-[12px] font-semibold text-amber-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
          title={canCompact ? '원문 보관과 최근 대화 유지 (/compact)' : '최소 4개 메시지부터 압축할 수 있습니다.'}
        >
          {compacting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Minimize2 className="w-3.5 h-3.5" />}
          /compact
        </button>
        <button
          type="button"
          onClick={() => onCopy(summaryText())}
          className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-[#383a42]/45 hover:bg-[#585a61]/45 text-[12px] font-semibold text-slate-200 cursor-pointer transition-colors"
        >
          <Copy className="w-3.5 h-3.5" /> 요약 복사
        </button>
      </div>
    </div>
  );

  const ringLabel = hasLimit ? `컨텍스트 ${pctLabel} 사용됨` : '컨텍스트 사용량';

  return (
    <div
      ref={btnRef}
      className="relative inline-flex"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {isDesktop ? (
        // 데스크톱: 링 버튼이 그 자리에서 위로 펼쳐져 패널이 됨 (닫으면 버튼으로 접혀 돌아감)
        <GlassPopover
          open={open}
          onOpenChange={(o: boolean) => {
            setHover(false);
            setOpen(o);
          }}
        >
          <GlassPopoverTrigger aria-label={ringLabel} className="!h-8 !w-8 !px-0">
            {smallRing}
          </GlassPopoverTrigger>
          <GlassPopoverContent
            over="edge"
            side="top"
            align="end"
            aria-label="컨텍스트 사용량"
            className="!w-[392px] max-w-[calc(100vw-16px)] !p-0 !text-[13px]"
          >
            <GlassPopoverTitle className="sr-only">컨텍스트 사용량</GlassPopoverTitle>
            <div ref={panelRef}>{panelBody}</div>
          </GlassPopoverContent>
        </GlassPopover>
      ) : (
        <>
          <GlassButton
            size="sm"
            icon={smallRing}
            className="w-8 !px-0"
            onClick={() => {
              setHover(false);
              setOpen((v) => !v);
            }}
            aria-label={ringLabel}
            aria-expanded={open}
          />
          {/* 폰: 유리판이 떠오름 (원래의 아래 시트 자리) */}
          <GlassDialog open={open} onOpenChange={(o: boolean) => setOpen(o)}>
            <GlassDialogContent
              aria-label="컨텍스트 사용량"
              className="!w-[min(26rem,calc(100%-1rem))] !gap-0 !p-0 !text-[13px]"
            >
              <GlassDialogTitle className="sr-only">컨텍스트 사용량</GlassDialogTitle>
              <div ref={panelRef}>{panelBody}</div>
            </GlassDialogContent>
          </GlassDialog>
        </>
      )}
      {hover && !open && isDesktop && (
        <div className="absolute bottom-full right-0 mb-2 z-[96] pointer-events-none whitespace-nowrap rounded-xl border border-white/10 bg-[#0c0f17]/90 backdrop-blur-md px-2.5 py-1.5 shadow-xl ag-ctx-tip">
          <div className="text-[11.5px] font-medium text-slate-100">
            {hasLimit ? `컨텍스트 ${pctLabel} 사용됨` : `컨텍스트 ${fmtTokens(used)} 토큰`}
          </div>
          <div className="text-[10.5px] text-slate-400 tabular-nums">
            {fmtTokens(used)} / {hasLimit ? fmtTokens(ctxLimit) : '?'} 토큰
            {hasLimit && ` · 남은 ${fmtTokens(free)}`}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">클릭하여 자세히 보기</div>
        </div>
      )}
    </div>
  );
};
