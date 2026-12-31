// 실행 결과 표시 (shared contract C1·C7): 메시지·세션 목록·백그라운드 현황에 같은 글자 배지를 쓴다.
// 색만으로 구분하지 않도록 언제나 글자(완료 / 검증됨 / 검증 보류 / 대기 / 일시정지 / 실패 / 중지 / 잘림)를 함께 보인다.
// 오류는 제공자 원문(예: "Venice API (503): Service Unavailable") 대신 오류 코드별 쉬운 한국어와 다음 할 일로 바꾼다.
import React, { useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BadgeCheck,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  CirclePause,
  Clock,
  Hourglass,
  ListTodo,
  Loader2,
  Scissors,
  Square,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { AgentPlanState, ChatMessage, RunErrorInfo, RunOutcome, RuntimeSessionView } from '../types';
import { planHasUnfinished } from './TaskPlanDock';

// ---------------------------------------------------------------------------
// Outcome badges
// ---------------------------------------------------------------------------
export type OutcomeKey =
  | RunOutcome
  | 'verified'
  | 'pending-user'
  | 'pending-plan'
  | 'pending-rejected'
  | 'running'
  | 'queued'
  | 'interrupted'
  | 'ended';

interface OutcomeMeta {
  label: string;
  /** What the label means, for the title attribute and screen readers */
  hint: string;
  cls: string;
  Icon: LucideIcon;
  spin?: boolean;
}

export const OUTCOME_META: Record<OutcomeKey, OutcomeMeta> = {
  verified: {
    label: '검증됨',
    hint: '서버가 실행 결과를 확인했습니다.',
    cls: 'text-emerald-200 bg-emerald-500/15 border-emerald-400/35',
    Icon: BadgeCheck,
  },
  completed: {
    label: '응답 완료',
    hint: '이번 응답을 마쳤습니다. 이전 작업 계획은 별도로 표시됩니다.',
    cls: 'text-emerald-200/90 bg-emerald-500/10 border-emerald-400/20',
    Icon: CheckCircle2,
  },
  unverified: {
    label: '검증 보류',
    hint: '요청한 결과를 확인하지 못했습니다. 응답에 표시된 검증 사유를 확인하세요.',
    cls: 'text-amber-200 bg-amber-500/15 border-amber-400/35',
    Icon: CircleAlert,
  },
  pending: {
    label: '대기',
    hint: '작업이 끝나지 않았습니다.',
    cls: 'text-sky-200 bg-sky-500/12 border-sky-400/25',
    Icon: Clock,
  },
  'pending-user': {
    label: '사용자 확인 대기',
    hint: '승인이나 계획 승인을 기다립니다.',
    cls: 'text-amber-200 bg-amber-500/15 border-amber-400/35',
    Icon: Hourglass,
  },
  'pending-plan': {
    label: '진행 중 계획 남음',
    hint: '계획의 남은 단계가 있습니다. "계속"이라고 보내면 이어서 진행합니다.',
    cls: 'text-sky-200 bg-sky-500/12 border-sky-400/25',
    Icon: ListTodo,
  },
  'pending-rejected': {
    label: '거부 후 대기',
    hint: '도구 실행을 거부해 다음 지시를 기다립니다.',
    cls: 'text-slate-200 bg-slate-500/15 border-slate-400/25',
    Icon: Ban,
  },
  paused: {
    label: '일시정지',
    hint: '한도나 반복 실패로 자동 실행을 멈췄습니다. 계획과 기록은 남아 있습니다.',
    cls: 'text-orange-200 bg-orange-500/15 border-orange-400/35',
    Icon: CirclePause,
  },
  failed: {
    label: '실패',
    hint: '오류로 응답을 마치지 못했습니다.',
    cls: 'text-rose-200 bg-rose-500/15 border-rose-400/35',
    Icon: XCircle,
  },
  stopped: {
    label: '중지',
    hint: '사용자가 실행을 중지했습니다.',
    cls: 'text-slate-300 bg-slate-500/15 border-slate-400/25',
    Icon: Square,
  },
  truncated: {
    label: '잘림',
    hint: '응답이 길이 한도에서 잘렸습니다. "계속"이라고 보내면 이어서 씁니다.',
    cls: 'text-amber-200 bg-amber-500/12 border-amber-400/30',
    Icon: Scissors,
  },
  running: {
    label: '실행 중',
    hint: '지금 실행 중입니다.',
    cls: 'text-sky-200 bg-sky-500/12 border-sky-400/25',
    Icon: Loader2,
    spin: true,
  },
  queued: {
    label: '대기열',
    hint: '앞선 실행이 끝나면 시작합니다.',
    cls: 'text-amber-200 bg-amber-500/12 border-amber-400/25',
    Icon: Clock,
  },
  interrupted: {
    label: '중단됨',
    hint: '서버가 다시 시작되어 실행이 끊겼습니다.',
    cls: 'text-rose-200 bg-rose-500/15 border-rose-400/35',
    Icon: XCircle,
  },
  ended: {
    label: '종료됨',
    hint: '실행이 끝났습니다. 이 서버는 결과(검증 여부)를 기록하지 않았습니다.',
    cls: 'text-slate-300 bg-slate-500/12 border-slate-400/20',
    Icon: Square,
  },
};

export type PendingKind = 'approval' | 'plan' | 'rejected';

/** Why a 'pending' turn is pending: only a real approval / plan approval waits for the user. */
export function pendingKindOf(
  msg: Pick<ChatMessage, 'tools'>,
  plan?: AgentPlanState | null,
  /** approvalsLive=false: the run is over, so an unanswered tool approval can no longer be answered */
  opts: { approvalsLive?: boolean; expired?: ReadonlySet<string> } = {}
): PendingKind | undefined {
  const live = opts.approvalsLive !== false;
  if (live && msg.tools?.some((t) => t.status === 'approval' && !(t.approvalId && opts.expired?.has(t.approvalId)))) return 'approval';
  if (plan?.readyForApproval) return 'approval';
  if (planHasUnfinished(plan)) return 'plan';
  if (msg.tools?.some((t) => t.status === 'rejected')) return 'rejected';
  return undefined;
}

function pendingKey(kind?: PendingKind): OutcomeKey {
  return kind === 'approval' ? 'pending-user' : kind === 'plan' ? 'pending-plan' : kind === 'rejected' ? 'pending-rejected' : 'pending';
}

/** Badge for a saved (or just finished) assistant message. */
export function messageOutcomeKey(msg: Pick<ChatMessage, 'outcome' | 'verified' | 'error'>, pending?: PendingKind): OutcomeKey | null {
  const o = msg.outcome;
  if (o === 'completed') return msg.verified ? 'verified' : 'completed';
  if (o === 'pending') return pendingKey(pending);
  if (o) return o;
  if (msg.error) return 'failed';
  return null;
}

/** Badge for a session in the list / background popover (registry entry). */
export function runtimeOutcomeKey(v: RuntimeSessionView | null | undefined, plan?: AgentPlanState | null): OutcomeKey | null {
  if (!v) return null;
  if (v.status === 'running') return v.waitingFor === 'approval' ? 'pending-user' : 'running';
  if (v.status === 'queued') return 'queued';
  if (v.status === 'interrupted') return 'interrupted';
  if (v.status === 'stopped') return 'stopped';
  // The registry status may carry the outcome itself ('unverified', 'pending', 'paused', 'truncated')
  const outcome: RunOutcome | undefined =
    v.outcome ||
    (v.status === 'unverified' || v.status === 'pending' || v.status === 'paused' || v.status === 'truncated' ? v.status : undefined);
  if (outcome) {
    if (outcome === 'completed') return v.verified ? 'verified' : 'completed';
    if (outcome === 'pending') {
      return pendingKey(plan?.readyForApproval ? 'approval' : planHasUnfinished(plan) ? 'plan' : undefined);
    }
    return outcome;
  }
  if (v.status === 'error') return 'failed';
  // A finished run on a server that does not record outcomes: no green "완료" without evidence
  if (v.status === 'done') return 'ended';
  return null;
}

export const OutcomeBadge: React.FC<{
  kind: OutcomeKey;
  /** Icon with a screen-reader label only (tight rows) */
  iconOnly?: boolean;
  size?: 'xs' | 'sm';
  className?: string;
}> = ({ kind, iconOnly = false, size = 'sm', className = '' }) => {
  const m = OUTCOME_META[kind];
  const Icon = m.Icon;
  if (iconOnly) {
    return (
      <span className={`inline-flex shrink-0 ${className}`} title={`${m.label} · ${m.hint}`}>
        <Icon aria-hidden className={`w-3 h-3 ${m.spin ? 'animate-spin' : ''} ${m.cls.split(' ')[0]}`} />
        <span className="sr-only">{m.label}</span>
      </span>
    );
  }
  return (
    <span
      title={m.hint}
      className={`inline-flex items-center gap-1 shrink-0 rounded-md border font-medium whitespace-nowrap ${
        size === 'xs' ? 'px-1 py-px text-[9.5px]' : 'px-1.5 py-0.5 text-[10.5px]'
      } ${m.cls} ${className}`}
    >
      <Icon aria-hidden className={`${size === 'xs' ? 'w-2.5 h-2.5' : 'w-3 h-3'} ${m.spin ? 'animate-spin' : ''}`} />
      {m.label}
    </span>
  );
};

// ---------------------------------------------------------------------------
// Errors (shared contract C7) and retry notices
// ---------------------------------------------------------------------------
export type ErrorAction = 'retry' | 'continue' | 'compact' | 'budget' | 'reload' | 'settings';

export interface ErrorView {
  title: string;
  detail: string;
  action?: ErrorAction;
}

const PAUSE_CODES = new Set(['AGENT_PAUSED', 'STEP_LIMIT']);

/** Outcome of a turn that ended with an error event, when the server sent no outcome. */
export function outcomeForError(code?: string): RunOutcome {
  return PAUSE_CODES.has(String(code || '').toUpperCase()) ? 'paused' : 'failed';
}

function statusFrom(text: string): number | undefined {
  // Only the provider's status: 'Stream error (n)' / 'HTTP n' are the studio server's own answers (studioStatusFrom)
  const m = text.match(/\bVenice API \((\d{3})\)/);
  return m ? Number(m[1]) : undefined;
}

/** HTTP status of the studio server (or the proxy in front of it) when it answered before streaming. */
function studioStatusFrom(text: string): number | undefined {
  const m = text.match(/^Stream error \((\d{3})\)$/) || text.match(/^HTTP (\d{3})\b/);
  return m ? Number(m[1]) : undefined;
}

function studioView(status: number): ErrorView {
  if (status === 502 || status === 503 || status === 504) {
    return {
      title: `스튜디오 서버가 응답하지 않아요 (${status})`,
      detail: 'PC의 서버가 켜져 있는지, 다시 시작하는 중은 아닌지 확인한 뒤 다시 시도하세요.',
      action: 'retry',
    };
  }
  return {
    title: `스튜디오 서버가 요청을 처리하지 못했어요 (${status})`,
    detail: '잠시 뒤 다시 시도하세요. 계속되면 아래 원문을 확인하세요.',
    action: 'retry',
  };
}

function providerView(status: number, exhausted: boolean): ErrorView {
  const tried = exhausted ? '자동으로 여러 번 다시 시도했지만 실패했어요. ' : '';
  if (status === 429) {
    return {
      title: `모델 서버가 요청이 많다며 거절했어요 (${status})`,
      detail: `${tried}1~2분 뒤 다시 시도하거나 다른 모델을 고르세요.`,
      action: 'retry',
    };
  }
  if (status === 401 || status === 403) {
    return {
      title: `API 키를 확인해 주세요 (${status})`,
      detail: '설정에서 Venice API 키가 맞는지, 이 모델을 쓸 권한이 있는지 확인한 뒤 다시 시도하세요.',
      action: 'settings',
    };
  }
  if (status === 402) {
    return { title: 'Venice 계정 잔액이 부족해요 (402)', detail: '계정의 크레딧을 확인한 뒤 다시 시도하세요.', action: 'retry' };
  }
  if (status === 404) {
    return { title: '선택한 모델을 찾을 수 없어요 (404)', detail: '모델 목록에서 다른 모델을 고른 뒤 다시 시도하세요.', action: 'retry' };
  }
  if (status === 408 || status === 504) {
    return {
      title: `모델 서버 응답이 너무 늦어요 (${status})`,
      detail: `${tried}잠시 뒤 다시 시도하거나 다른 모델을 고르세요.`,
      action: 'retry',
    };
  }
  if (status === 413) {
    return {
      title: '보낼 내용이 너무 커요 (413)',
      detail: '첨부 파일을 줄이거나 대화를 압축한 뒤 다시 보내세요.',
      action: 'compact',
    };
  }
  if (status === 400 || status === 422) {
    return {
      title: `모델이 요청 형식을 받지 않았어요 (${status})`,
      detail: '첨부 형식이나 모델 설정(추론 강도, 최대 토큰)을 바꾸거나 다른 모델로 다시 시도하세요.',
      action: 'retry',
    };
  }
  if (status >= 500) {
    return {
      title: `모델 서버가 일시적으로 응답하지 않아요 (${status})`,
      detail: `${tried}잠시 뒤 다시 시도하거나 다른 모델을 고르세요.`,
      action: 'retry',
    };
  }
  return { title: `모델 서버 오류 (${status})`, detail: `${tried}잠시 뒤 다시 시도하세요.`, action: 'retry' };
}

function usd(n: unknown) {
  const v = Number(n);
  return Number.isFinite(v) ? `$${v.toFixed(v < 1 ? 4 : 2)}` : '';
}

/** Plain Korean title + next step for an error event / saved message error. */
export function describeAgentError(e: Partial<RunErrorInfo> & Record<string, any>): ErrorView {
  const code = String(e.code || '').toUpperCase();
  const raw = String(e.message || '').trim();
  const status = Number(e.status) || statusFrom(raw);
  switch (code) {
    case 'PROVIDER_RETRY_EXHAUSTED': {
      const v: ErrorView = status ? providerView(status, true) : {
        title: '모델 서버 연결이 계속 끊겼어요',
        detail: '자동으로 여러 번 다시 시도했지만 실패했어요. 잠시 뒤 다시 시도하거나 다른 모델을 고르세요.',
        action: 'retry',
      };
      // The provider said how long to wait (Retry-After)
      const wait = Number(e.retryAfterMs);
      if (!(wait > 0)) return v;
      const waitText = wait < 90_000 ? `${Math.ceil(wait / 1000)}초` : `${Math.ceil(wait / 60_000)}분`;
      return { ...v, detail: `${v.detail} 모델 서버가 알려 준 대기 시간은 약 ${waitText}예요.` };
    }
    case 'DAILY_BUDGET': {
      const spent = usd(e.spentUsd);
      const limit = usd(e.limitUsd);
      return {
        title: '오늘 사용 예산을 다 썼어요',
        detail: `${spent && limit ? `오늘 ${spent} / 한도 ${limit}. ` : ''}서버가 새 모델 요청을 받지 않아요. 설정에서 일일 예산을 늘리거나 내일 다시 시도하세요.`,
        action: 'budget',
      };
    }
    case 'CHAT_STREAM_INVALID':
      return { title: '응답 전송이 중단되었어요', detail: raw, action: 'retry' };
    case 'CHAT_ATTACHMENT_INCOMPLETE':
      return { title: '첨부 본문이 온전하지 않아요', detail: raw };
    case 'CONTEXT_PROTECTED':
      return {
        title: '보낼 내용이 모델의 입력 한도를 넘어요',
        detail: raw?.startsWith('첨부 본문') ? raw : '원문을 지키려고 요청을 보내지 않았어요. 대화를 압축하거나, 첨부를 줄이거나, 문맥이 더 큰 모델을 고른 뒤 다시 보내세요.',
        action: 'compact',
      };
    case 'AGENT_PAUSED':
      return {
        title: '에이전트가 작업을 멈췄어요',
        detail: `${raw ? raw.replace(/\s+/g, ' ') + ' ' : ''}이어서 하려면 ‘이어서 진행’을 누르세요.`,
        action: 'continue',
      };
    case 'STEP_LIMIT':
      return {
        title: '한 번에 실행할 수 있는 단계 수에 도달했어요',
        detail: '지금까지의 계획과 기록은 남아 있어요. ‘이어서 진행’을 누르면 남은 작업을 계속합니다.',
        action: 'continue',
      };
    case 'STALE_ARCHIVE':
      return {
        title: '다른 기기에서 대화 보관 상태가 바뀌었어요',
        detail: '이 요청은 보내지 않았어요. 세션을 다시 불러온 뒤 다시 보내세요.',
        action: 'reload',
      };
    case 'DUPLICATE_RUN':
      return { title: '같은 요청이 이미 실행 중이에요', detail: '잠시 뒤 세션을 다시 불러와 결과를 확인하세요.', action: 'reload' };
    case 'VENICE_STREAM_STALLED':
      return {
        title: '모델 응답이 멈췄어요',
        detail: '응답이 한동안 오지 않아 연결을 끊었어요. 다시 시도하거나 다른 모델을 고르세요.',
        action: 'retry',
      };
    case 'NETWORK':
      return {
        title: '스튜디오 서버에 연결하지 못했어요',
        detail: 'PC의 서버가 켜져 있는지, 네트워크가 연결됐는지 확인한 뒤 다시 시도하세요.',
        action: 'retry',
      };
  }
  if (status) return providerView(status, false);
  const studio = studioStatusFrom(raw);
  if (studio) return studioView(studio);
  if (/failed to fetch|networkerror|network error|fetch failed|load failed|econnrefused|econnreset/i.test(raw)) {
    return describeAgentError({ code: 'NETWORK', message: raw });
  }
  if (/VENICE_API_KEY|API 키/i.test(raw)) {
    return { title: 'API 키가 설정되지 않았어요', detail: '설정에서 Venice API 키를 입력한 뒤 다시 시도하세요.', action: 'settings' };
  }
  if (/입력 한도|문맥 한도|context[_ ]length/i.test(raw)) return describeAgentError({ code: 'CONTEXT_PROTECTED' });
  return {
    title: '응답을 마치지 못했어요',
    detail: '잠시 뒤 다시 시도하세요. 계속되면 아래 원문을 확인하세요.',
    action: 'retry',
  };
}

/** One line for plain-text places (banners, toasts): provider originals become Korean. */
export function friendlyErrorText(text: string): string {
  const raw = String(text || '').trim();
  if (!raw) return '';
  if (!/Venice API \(\d{3}\)|Stream error \(\d{3}\)|^HTTP \d{3}\b|failed to fetch|networkerror|fetch failed/i.test(raw)) return raw;
  const v = describeAgentError({ message: raw });
  return `${v.title} — ${v.detail}`;
}

/** Text for a retry notice the server sends while it retries the provider (event 'notice' / 'retry'). */
export function retryNoticeText(data: any): string {
  if (!data || typeof data !== 'object') return '';
  const direct = typeof data.text === 'string' ? data.text : typeof data.message === 'string' ? data.message : '';
  if (direct && data.kind !== 'retry' && data.type !== 'retry' && data.attempt == null) return direct.replace(/^[>\s]+/, '').trim();
  const status = Number(data.status) || 0;
  const attempt = Number(data.attempt) || 0;
  const max = Number(data.maxAttempts ?? data.max ?? data.attempts) || 0;
  const waitMs = Number(data.delayMs ?? data.waitMs ?? data.retryInMs) || 0;
  const reason = status === 429 ? '요청이 많아 거절됨 (429)' : status >= 500 ? `모델 서버 오류 (${status})` : status ? `오류 (${status})` : '연결 끊김';
  const count = attempt ? (max ? ` ${attempt}/${max}번째` : ` ${attempt}번째`) : '';
  const wait = waitMs >= 1000 ? ` · ${Math.round(waitMs / 1000)}초 뒤` : '';
  return `모델 응답 문제: ${reason} — 자동으로${count} 다시 시도합니다${wait}.`;
}

const ACTION_LABEL: Record<ErrorAction, string> = {
  retry: '다시 시도',
  continue: '이어서 진행',
  compact: '대화 압축',
  budget: '사용량 보기',
  reload: '다시 불러오기',
  settings: '다시 시도',
};

/** Buttons for a next step: retry resends the last user message. */
function actionsFor(action?: ErrorAction): ErrorAction[] {
  switch (action) {
    case 'continue':
      return ['continue'];
    case 'budget':
      return ['budget'];
    case 'reload':
      return ['reload'];
    case 'compact':
      return ['compact', 'retry'];
    default:
      return ['retry'];
  }
}

/**
 * Error line of a failed assistant turn. `onAction` is present only for the latest turn
 * (older failures just explain what happened).
 */
export const RunErrorNotice: React.FC<{
  error: RunErrorInfo;
  /** Announce it (an error that just happened on this page) */
  alert?: boolean;
  onAction?: (action: ErrorAction) => void;
}> = ({ error, alert = false, onAction }) => {
  const [showRaw, setShowRaw] = useState(false);
  const view = describeAgentError(error);
  const raw = String(error.message || '').trim();
  const actions: ErrorAction[] = onAction ? actionsFor(view.action) : [];
  return (
    <div
      role={alert ? 'alert' : undefined}
      className="rounded-xl border border-rose-500/30 bg-rose-500/[0.09] px-3 py-2.5 text-xs text-rose-100 space-y-1.5"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle aria-hidden className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-semibold text-rose-100 break-words">{view.title}</div>
          <div className="text-rose-100/80 break-words leading-relaxed">{view.detail}</div>
        </div>
      </div>
      {(actions.length > 0 || raw) && (
        <div className="flex flex-wrap items-center gap-2 pl-6">
          {actions.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => onAction?.(a)}
              className="min-h-7 px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/35 text-[11.5px] font-semibold text-white cursor-pointer transition-colors"
            >
              {ACTION_LABEL[a]}
            </button>
          ))}
          {raw && (
            <button
              type="button"
              aria-expanded={showRaw}
              onClick={() => setShowRaw((v) => !v)}
              className="min-h-7 inline-flex items-center gap-1 px-1.5 text-[11px] text-rose-200/80 hover:text-white underline underline-offset-2 cursor-pointer"
            >
              원문 {showRaw ? '접기' : '보기'}
              <ChevronDown aria-hidden className={`w-3 h-3 transition-transform ${showRaw ? '' : '-rotate-90'}`} />
            </button>
          )}
        </div>
      )}
      {showRaw && raw && (
        <pre className="ml-6 p-2 rounded-lg bg-black/30 border border-white/10 font-mono text-[10.5px] text-rose-100/80 whitespace-pre-wrap [overflow-wrap:anywhere] select-text max-h-40 overflow-auto m-0">
          {[error.code, error.status, raw].filter(Boolean).join(' · ')}
        </pre>
      )}
    </div>
  );
};
