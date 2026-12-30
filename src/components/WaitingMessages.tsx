import React from 'react';
import { Clock3, Paperclip } from 'lucide-react';
import type { WaitingMessage } from '../types';
import { GlassButton } from './liquid-glass/glass-button';

interface Props {
  items: (WaitingMessage & { origin?: string; immediate?: boolean })[];
  /** When they are read, e.g. "다음 모델 요청 때 전달돼요" */
  hint: string;
  /** Deliver them now instead of waiting */
  onSendNow?: () => void;
  sendNowLabel?: string;
  /** Take one back into the input box */
  onCancel: (id: string) => void;
  /** Being taken back */
  busy: ReadonlySet<string>;
}

/** Sent messages that no model request has read yet, each with a way back into the input box */
export const WaitingMessages: React.FC<Props> = ({ items, hint, onSendNow, sendNowLabel, onCancel, busy }) => {
  const delivering = items.some((d) => d.immediate);
  return (
    <section
      aria-label="대기 중인 메시지"
      className="tap-area mb-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-xs text-sky-100"
    >
      <div className="flex min-h-8 items-center gap-2">
        <Clock3 aria-hidden className="h-3.5 w-3.5 shrink-0 text-sky-300" />
        <p className="min-w-0 flex-1" aria-live="polite">
          <span className="font-semibold">{delivering ? '전달 중' : '대기 중'} {items.length}건</span>
          {!delivering && <span className="text-sky-200/75"> · {hint}</span>}
        </p>
        {onSendNow && (
          <GlassButton
            size="sm"
            material="tinted"
            className="shrink-0 !text-xs bg-sky-600 text-white"
            disabled={delivering}
            title="대기 중인 메시지를 순서대로 지금 전달합니다"
            onClick={onSendNow}
          >
            {sendNowLabel}
          </GlassButton>
        )}
      </div>
      <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto">
        {items.map((d) => (
          <li key={d.id} className="flex min-h-8 items-center gap-2 rounded-lg bg-black/20 py-0.5 pl-2.5 pr-1">
            <span className="min-w-0 flex-1 truncate text-slate-200" title={d.preview}>
              {d.origin && d.origin !== 'user' ? '세션 · ' : ''}
              {d.preview || '첨부 파일'}
            </span>
            {Boolean(d.files) && (
              <span className="inline-flex shrink-0 items-center gap-0.5 text-slate-400" aria-label={`첨부 ${d.files}개`}>
                <Paperclip aria-hidden className="h-3 w-3" />
                {d.files}
              </span>
            )}
            {(d.origin ?? 'user') === 'user' && (
              <button
                type="button"
                disabled={busy.has(d.id)}
                onClick={() => onCancel(d.id)}
                title="보내지 않고 입력창으로 되돌려 고칩니다"
                aria-label={`취소하고 입력창으로 되돌리기: ${d.preview || '첨부 파일'}`}
                className="h-7 shrink-0 cursor-pointer rounded-md border border-white/15 bg-white/[0.06] px-2.5 font-medium text-slate-100 transition-colors hover:border-rose-300/40 hover:bg-rose-500/25 disabled:cursor-default disabled:opacity-50"
              >
                취소
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};
