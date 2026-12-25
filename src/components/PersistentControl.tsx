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
const fields = [['minutes', '시간(분)'], ['tokens', '총 토큰'], ['usd', '예상 비용(USD)']] as const;

/** The limits a run really gets: the session's own, else the server defaults (shared contract C6). */
export function effectivePersistentLimits(limits: PersistentLimits | undefined, defaults: PersistentDefaults = PERSISTENT_DEFAULT_LIMITS): PersistentLimits {
  const own = limits || {};
  return {
    minutes: own.minutes || defaults.minutes,
    tokens: own.tokens || defaults.tokens,
    ...(own.usd || defaults.usd ? { usd: own.usd || defaults.usd } : {}),
  };
}

export function PersistentControl({ live, limits, defaults = PERSISTENT_DEFAULT_LIMITS, disabled, onSave }: {
  live?: RuntimeSessionView['persistent'];
  /** Limits set on this session (empty = server defaults) */
  limits: PersistentLimits;
  defaults?: PersistentDefaults;
  disabled: boolean;
  onSave: (value: PersistentLimits) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!live?.id) return;
    setEditing(false);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live?.id]);
  const duration = (ms: number) => Math.max(0, Math.ceil(ms / 1000)).toLocaleString() + '초';
  const effective = effectivePersistentLimits(limits, defaults);
  const isDefault = (key: 'minutes' | 'tokens' | 'usd') => !limits[key] && Boolean(effective[key]);
  const configured = [
    effective.minutes && `${effective.minutes.toLocaleString()}분${isDefault('minutes') ? ' (기본)' : ''}`,
    effective.tokens && `${effective.tokens.toLocaleString()}t${isDefault('tokens') ? ' (기본)' : ''}`,
    effective.usd && `$${effective.usd}${isDefault('usd') ? ' (기본)' : ''}`,
  ].filter(Boolean).join(' · ');
  const defaultText = [
    `${defaults.minutes.toLocaleString()}분`,
    `${defaults.tokens.toLocaleString()} 토큰`,
    defaults.usd ? `$${defaults.usd}` : '',
  ].filter(Boolean).join(' · ');
  return (
    <div className="mb-1.5 text-[11.5px] text-slate-300">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1.5">
        <span className="text-emerald-300 font-medium">∞ {live ? stages[live.stage] || '진행 중' : 'Persistent'}</span>
        {live ? (
          <>
            {live.stage === 'waiting' && <span>{conditions[live.condition || '']}</span>}
            {live.wakeAt && <span>최대 {duration(live.wakeAt - now)} 후 재개</span>}
            <span className="tabular-nums">
              {duration(now - live.started)}
              {effective.minutes ? ` / ${effective.minutes.toLocaleString()}분` : ''} · {live.tokens.toLocaleString()}
              {effective.tokens ? ` / ${effective.tokens.toLocaleString()}` : ''}t
              {live.usd != null && ' · 약 $' + live.usd.toFixed(4)}
              {live.usd != null && effective.usd ? ` / $${effective.usd}` : ''} · 검수 {live.reviews}회
            </span>
          </>
        ) : null}
        <span className="text-slate-400">
          <span className="sr-only">실행 한도 </span>
          {configured}
        </span>
        {!disabled && <button type="button" className="ml-auto min-h-6 text-slate-300 hover:text-white underline underline-offset-4"
          onClick={() => setEditing(!editing)} aria-expanded={editing}>{editing ? '닫기' : '실행 한도'}</button>}
      </div>
      {editing && !disabled && <form className="mt-2 rounded-xl border border-white/10 bg-slate-900 p-3"
        onSubmit={e => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const value = Object.fromEntries(fields.map(([key]) => [key, Number(form.get(key)) || undefined]));
          onSave(value);
          setEditing(false);
        }}>
        <div className="flex items-end gap-2 flex-wrap">
          {fields.map(([key, label]) => (
            <label className="flex-1 min-w-20" key={key}>{label}
              <input type="number" name={key} min="0" step={key === 'tokens' ? 1 : 'any'}
                placeholder={key === 'usd' ? (defaults.usd ? `기본 ${defaults.usd}` : '제한 없음') : `기본 ${defaults[key].toLocaleString()}`}
                defaultValue={limits[key] ?? (key === 'usd' ? defaults.usd : defaults[key])}
                className="w-full mt-1 rounded-lg bg-white/5 border border-white/10 text-sm text-white px-2 py-1" />
            </label>
          ))}
          <button type="submit" className="px-3 py-2 rounded-lg bg-emerald-700 text-white">저장</button>
        </div>
        <div className="text-slate-400 mt-2">
          빈칸이나 0이면 기본 한도({defaultText})를 씁니다.{!defaults.usd && ' 비용은 비워 두면 따로 제한하지 않습니다.'} 실행별로 모델 호출 전후에 확인하며 한 번의 호출로 한도를 넘을 수 있습니다. 비용은 모델 단가에 따른 추정치입니다.
        </div>
      </form>}
    </div>
  );
}
