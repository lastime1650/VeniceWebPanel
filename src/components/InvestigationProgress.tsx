import React from 'react';
import type { AgentPlanState } from '../types';

type Progress = NonNullable<AgentPlanState['investigation']>;
const phases = ['범위 조사','원인·영향','작업','검증'];
const position = { inspect:0, recheck:0, analyze:1, ready:1, implement:2, verify:3 };
export function InvestigationProgress({ value }: { value?: Progress }) {
  if (!value || !Object.hasOwn(position, value.phase)) return null;
  const current = position[value.phase];
  const warning = value.phase === 'recheck';
  const labels = warning ? ['재조사', ...phases.slice(1)] : phases;
  return (
    <div className="mx-4 mt-2 min-w-0 text-[11px] leading-snug text-slate-400">
      <div className="grid grid-cols-4 gap-1" aria-label="작업 흐름">
        {labels.map((label,i) => (
          <span key={label} aria-current={i===current ? 'step' : undefined}
            className={'min-w-0 border-t-2 pt-1 text-center ' + (
              i===current ? warning ? 'border-amber-400 text-amber-300' : 'border-sky-400 text-sky-200' :
              i<current ? 'border-emerald-400/60 text-emerald-300' : 'border-slate-500/25'
            )}>{label}</span>
        ))}
      </div>
      <details className="mt-1 min-w-0">
        <summary className="cursor-pointer break-words" aria-live="polite">
          {warning ? '재조사 필요' : value.phase==='ready' ? '조사 근거 확인' : labels[current]}
          {' · 파일 '+value.files+'개 · 관련 조사 '+value.checks+'건'}{value.reviewed && ' · 사전 검수 통과'}
        </summary>
        <div className="mt-1 max-h-28 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">
          {value.failure && <p className="text-amber-300">{value.failure}</p>}
          {value.targets?.length ? <p>대상 · {value.targets.join(', ')}</p> : null}
          {value.cause && <p>원인·설계 · {value.cause}</p>}
          {value.impact && <p>영향 · {value.impact}</p>}
          {value.verification && <p>확인 방법 · {value.verification}</p>}
          {!value.cause && !value.failure && <p>관련 파일과 호출 경로를 확인하고 있습니다.</p>}
        </div>
      </details>
    </div>
  );
}
