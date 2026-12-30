// What the settings page is built from: groups of rows, each with its text on the left and its control on the right.
import React, { type ReactNode } from 'react';
import { GlassInput, type GlassInputProps } from '../liquid-glass/glass-input';
import { Switch } from '../liquid-glass/controls/Switch';

/** Said beside groups whose switches do not wait for the save button */
export const APPLIES_NOW = '바로 적용돼요';

export const SettingGroup: React.FC<{ title: string; note?: string; children: ReactNode }> = ({ title, note, children }) => (
  <section className="space-y-2">
    <div className="flex items-baseline justify-between gap-3 px-1">
      <h4 className="text-[13px] font-semibold text-slate-300">{title}</h4>
      {note && <span className="text-xs text-slate-400">{note}</span>}
    </div>
    <div className="rounded-2xl bg-[#11141e] border border-white/[0.08] divide-y divide-white/[0.06]">{children}</div>
  </section>
);

export interface SettingRowProps {
  /** Of the control: a press on the label goes to it. Without one the label is plain text. */
  id?: string;
  label: ReactNode;
  hint?: ReactNode;
  /** line: the control stays beside the label. wide: on the right when there is room, else below. full: always below */
  shape?: 'line' | 'wide' | 'full';
  changed?: boolean;
  onUndo?: () => void;
  control?: ReactNode;
  /** Under all of it: a result, a remark */
  below?: ReactNode;
}

// Row, control and hint. Three cells of a grid: with little room the hint gets the whole width below the first two
const SHAPES = {
  line: ['grid-cols-[minmax(0,1fr)_auto] gap-x-4', 'col-start-2 row-start-1', 'col-span-2 @min-[600px]:col-span-1'],
  wide: ['@min-[600px]:grid-cols-[minmax(0,1fr)_300px] gap-x-6', 'mt-3 @min-[600px]:mt-0 @min-[600px]:col-start-2 @min-[600px]:row-start-1', ''],
  full: ['', 'mt-3', ''],
} as const;

export const SettingRow: React.FC<SettingRowProps> = ({ id, label, hint, shape = 'line', changed, onUndo, control, below }) => {
  const [row, box, note] = SHAPES[control ? shape : 'full'];
  // Beside a control that is higher than the text, label and hint stay together in the middle
  const pair = Boolean(control && hint) && shape !== 'full';
  const Name = id ? 'label' : 'span';
  return (
    <div className="px-4 @min-[600px]:px-5 py-3.5">
      <div className={`grid items-center ${row}`}>
        <div className={`min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${pair ? '@min-[600px]:self-end' : ''}`}>
          <Name {...(id ? { htmlFor: id } : {})} className={`text-[15px] leading-snug font-medium text-slate-100 ${id ? 'cursor-pointer' : ''}`}>
            {label}
          </Name>
          {changed && (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-amber-300">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden />
              <button type="button" onClick={onUndo} aria-label={`${typeof label === 'string' ? label : ''} 변경 되돌리기`} className="cursor-pointer underline-offset-2 hover:underline">
                되돌리기
              </button>
            </span>
          )}
        </div>
        {hint && <div className={`mt-1 text-[13px] leading-relaxed text-pretty text-slate-400 ${pair ? '@min-[600px]:self-start' : ''} ${note}`}>{hint}</div>}
        {control && <div className={`min-w-0 ${box} ${pair ? '@min-[600px]:row-end-3' : ''}`}>{control}</div>}
      </div>
      {below && <div className="mt-3">{below}</div>}
    </div>
  );
};

export const Toggle: React.FC<{ id: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }> = ({ id, on, onChange, disabled }) => (
  <Switch id={id} label="" checked={on} onChange={onChange} disabled={disabled} />
);

/** A text field over the whole width of its place. `code`: paths, addresses and keys in the fixed-width font */
export const TextField: React.FC<GlassInputProps & { code?: boolean }> = ({ code, className = '', inputClassName = '', ...rest }) => (
  <GlassInput clearLabel="지우기" className={`w-full ${className}`} inputClassName={`${code ? 'font-mono sm:!text-[13px]' : ''} ${inputClassName}`} {...rest} />
);

/** A number with its unit, and under it what it means right now */
export const NumberField: React.FC<{
  id: string;
  value: string;
  onChange: (text: string) => void;
  onBlur?: () => void;
  unit: string;
  step?: string;
  max?: number;
  placeholder?: string;
  means: string;
}> = ({ id, value, onChange, onBlur, unit, step = '1', max, placeholder, means }) => (
  <div className="w-36 flex flex-col items-end gap-1">
    <GlassInput
      id={id}
      type="number"
      inputMode={step === '1' ? 'numeric' : 'decimal'}
      min="0"
      max={max}
      step={step}
      value={value}
      onValueChange={onChange}
      onBlur={onBlur}
      placeholder={placeholder}
      clearable={false}
      end={<span className="text-[13px] text-slate-400">{unit}</span>}
      className="w-full"
      inputClassName="font-mono text-right"
    />
    <span className="pr-1 text-xs text-slate-400 text-right">{means}</span>
  </div>
);

/** One of a few, each with a line about what it does */
export function Choice<T extends string>({ name, label, value, options, onChange }: {
  name: string;
  label: string;
  value: T;
  options: { value: T; label: string; hint: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2">
      {options.map((o) => (
        <label
          key={o.value}
          className={`flex items-start gap-3 px-3.5 py-3 rounded-xl border cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#3291FF] ${
            o.value === value ? 'border-indigo-400/60 bg-indigo-500/15' : 'border-white/[0.09] hover:bg-white/[0.04]'
          }`}
        >
          <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} className="sr-only" />
          <span
            aria-hidden
            className={`mt-0.5 w-[18px] h-[18px] shrink-0 rounded-full border-2 flex items-center justify-center ${o.value === value ? 'border-indigo-300' : 'border-slate-500'}`}
          >
            {o.value === value && <span className="w-2 h-2 rounded-full bg-indigo-200" />}
          </span>
          <span className="min-w-0">
            <span className="block text-[14px] leading-snug font-medium text-slate-100">{o.label}</span>
            <span className="block mt-0.5 text-[13px] leading-relaxed text-slate-400">{o.hint}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/** What a button of a row did */
export interface Outcome {
  ok: boolean;
  text: string;
}
export const OutcomeLine: React.FC<{ outcome?: Outcome | null }> = ({ outcome }) =>
  outcome ? (
    <p role="status" className={`text-[13px] leading-relaxed break-words ${outcome.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
      {outcome.text}
    </p>
  ) : null;
