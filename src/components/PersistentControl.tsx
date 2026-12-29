import { useEffect, useState } from 'react';
import type { PersistentDefaults, PersistentLimits, RuntimeSessionView } from '../types';
import { PERSISTENT_DEFAULT_LIMITS } from '../api';

const stages: Record<string, string> = {
  working: '진행 중', waiting: '조건 대기', retry: '재시도 대기', diagnosing: '대안 검토',
  review: '독립 검수', approval: '승인 대기', resuming: '복구 중',
};
const conditions: Record<string, string> = {
  file_exists: '파일 생성', file_changed: '파일 변경', process_exit: '프로세스 종료',
  timer: '지정 시간', user_input: '사용자 입력',
};

/** Persistent runs execute with no time, token, or cost limits. */
export function effectivePersistentLimits(_limits?: PersistentLimits, _defaults: PersistentDefaults = PERSISTENT_DEFAULT_LIMITS): PersistentLimits {
  return {};
}

export function PersistentControl({ live }: {
  live?: RuntimeSessionView['persistent'];
  limits?: PersistentLimits;
  defaults?: PersistentDefaults;
  disabled?: boolean;
  onSave?: (value: PersistentLimits) => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!live?.id) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live?.id]);
  const duration = (ms: number) => Math.max(0, Math.ceil(ms / 1000)).toLocaleString() + '초';
  return (
    <div className="mb-1.5 text-[11.5px] text-slate-300">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1.5">
        <span className="text-emerald-300 font-medium">∞ {live ? stages[live.stage] || '진행 중' : 'Persistent'}</span>
        {live ? (
          <>
            {live.stage === 'waiting' && <span>{conditions[live.condition || '']}</span>}
            {live.wakeAt && <span>최대 {duration(live.wakeAt - now)} 후 재개</span>}
            <span className="tabular-nums">
              {duration(now - live.started)} · {live.tokens.toLocaleString()}t
              {live.usd != null && ' · 약 $' + live.usd.toFixed(4)} · 검수 {live.reviews}회
            </span>
          </>
        ) : null}
        <span className="text-slate-400">무제한</span>
      </div>
    </div>
  );
}
