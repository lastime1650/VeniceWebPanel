// What Venice says about the key: plan, balance and the limits of the models in use, with the whole answer below it.
import React from 'react';
import { CheckCircle2 } from 'lucide-react';

interface Answer {
  accessPermitted?: boolean;
  apiTier?: { id?: string };
  balances?: Record<string, number | null>;
  keyExpiration?: string | null;
  rateLimits?: { apiModelId?: string; rateLimits?: { amount?: number; type?: string }[] }[];
}

const LIMIT_NAMES: Record<string, string> = { RPM: '분당 요청', RPD: '하루 요청', TPM: '분당 토큰' };
const day = (iso: string) => new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

export const ConnectionReport: React.FC<{ data: unknown; models: string[] }> = ({ data, models }) => {
  const answer = ((data as { data?: Answer })?.data ?? data ?? {}) as Answer;
  const facts: [string, string][] = [];
  if (answer.apiTier?.id) facts.push(['등급', String(answer.apiTier.id)]);
  for (const [name, amount] of Object.entries(answer.balances || {})) {
    if (typeof amount === 'number') facts.push([`잔액 (${name})`, name === 'USD' ? `$${amount.toFixed(2)}` : amount.toLocaleString(undefined, { maximumFractionDigits: 2 })]);
  }
  if (answer.keyExpiration) facts.push(['키 만료일', day(answer.keyExpiration)]);
  for (const id of new Set(models)) {
    const limits = Array.isArray(answer.rateLimits) ? answer.rateLimits.find((m) => m.apiModelId === id)?.rateLimits : undefined;
    if (limits?.length) facts.push([id, limits.map((l) => `${LIMIT_NAMES[l.type || ''] || l.type} ${Number(l.amount).toLocaleString()}`).join(' · ')]);
  }
  const refused = answer.accessPermitted === false;
  return (
    <div className="rounded-xl bg-black/25 border border-white/[0.07] p-4 space-y-3">
      <p role="status" className={`flex items-center gap-2 text-[14px] font-medium ${refused ? 'text-amber-300' : 'text-emerald-300'}`}>
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        {refused ? '키는 맞지만 Venice가 API 사용을 허용하지 않았어요.' : '연결됐어요. 키가 맞아요.'}
      </p>
      {facts.length > 0 && (
        <dl className="grid gap-x-6 gap-y-2 @min-[600px]:grid-cols-[auto_1fr] text-[13.5px]">
          {facts.map(([name, value]) => (
            <React.Fragment key={name}>
              <dt className="text-slate-400 break-words">{name}</dt>
              <dd className="text-slate-100 break-words -mt-1.5 @min-[600px]:mt-0">{value}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      <details>
        <summary className="text-[13px] text-slate-400 cursor-pointer">Venice의 답 전체 보기</summary>
        <pre className="mt-2 max-h-60 overflow-auto rounded-lg bg-black/30 p-3 font-mono text-xs text-slate-300">{JSON.stringify(data, null, 2)}</pre>
      </details>
    </div>
  );
};
