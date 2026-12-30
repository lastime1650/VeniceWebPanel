// The model of one setting: a button with its name that opens a list with a search field. The list of a plain select
// is too long for that (more than 130 models). `first` come before the models: automatic, the session's model.
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { VeniceModel } from '../../types';
import { GlassInput } from '../liquid-glass/glass-input';
import { GlassPopover, GlassPopoverClose, GlassPopoverContent, GlassPopoverTrigger } from '../liquid-glass/glass-popover';

export interface ModelChoice {
  value: string;
  label: string;
  hint: string;
}

const contextOf = (m: VeniceModel) => {
  const tokens = m.model_spec?.availableContextTokens;
  if (!tokens) return '';
  return tokens >= 1_000_000 ? `${Number((tokens / 1_000_000).toFixed(1))}M` : `${Math.round(tokens / 1000)}K`;
};

export const ModelField: React.FC<{
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  models: VeniceModel[];
  first?: ModelChoice[];
}> = ({ id, label, value, onChange, models, first = [] }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const listId = useId();
  // The list follows the arrow keys, not the pointer
  const follow = useRef(true);

  const all = useMemo(() => {
    const rows = models
      .filter((m) => !m.model_spec?.offline || m.id === value)
      .map((m) => {
        const price = m.model_spec?.pricing;
        const side = [contextOf(m), price?.input?.usd !== undefined ? `$${price.input.usd}/$${price.output?.usd ?? '?'}` : ''];
        return { value: m.id, label: m.model_spec?.name || m.id, hint: m.id, side: side.filter(Boolean).join(' · ') };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
    const known = [...first.map((c) => ({ ...c, side: '' })), ...rows];
    // A model that Venice no longer lists stays visible as what is set
    if (value && !known.some((c) => c.value === value)) known.unshift({ value, label: value, hint: '지금 목록에 없는 모델이에요', side: '' });
    return known;
  }, [models, first, value]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? all.filter((c) => words.every((w) => `${c.label} ${c.value} ${c.hint}`.toLowerCase().includes(w))) : all;
  const selected = all.find((c) => c.value === value);

  const toggle = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    setQuery('');
    follow.current = true;
    setAt(Math.max(0, all.findIndex((c) => c.value === value)));
  };
  useEffect(() => {
    if (open && follow.current) document.getElementById(`${listId}-${at}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, at, listId]);

  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      follow.current = true;
      setAt((i) => Math.min(shown.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (shown[at]) pick(shown[at].value);
    }
  };

  return (
    <GlassPopover open={open} onOpenChange={toggle}>
      <GlassPopoverTrigger
        id={id}
        className="!h-10 !w-full !justify-between !pl-4 !pr-3 !text-sm [&>span:last-child]:min-w-0 [&>span:last-child]:flex-1 [&>span:last-child]:!gap-2"
      >
        <span className="min-w-0 flex-1 truncate text-left">{selected?.label || '모델 고르기'}</span>
        <ChevronDown className="shrink-0 opacity-60" />
      </GlassPopoverTrigger>
      {open && <div className="fixed inset-0 z-40 bg-black/55 sm:hidden" onClick={() => setOpen(false)} />}
      <GlassPopoverContent over="edge" side="bottom" align="end" aria-label={label} className="!w-[440px] !max-w-[calc(100vw-1.5rem)] !p-2.5">
        <div className="flex items-center gap-2">
          <GlassInput
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls={listId}
            aria-activedescendant={shown[at] ? `${listId}-${at}` : undefined}
            aria-label={`${label} 검색`}
            value={query}
            onValueChange={(text: string) => {
              setQuery(text);
              setAt(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="이름이나 ID로 찾기"
            clearLabel="지우기"
            start={<Search />}
            className="flex-1 min-w-0"
          />
          <GlassPopoverClose aria-label="닫기" className="sm:hidden w-10 !px-0">
            <X />
          </GlassPopoverClose>
        </div>
        <ul id={listId} role="listbox" aria-label={label} className="@container max-h-[50dvh] sm:max-h-[340px] overflow-y-auto overscroll-contain -mx-1 px-1 space-y-0.5">
          {shown.length === 0 && <li className="p-6 text-center text-[13px] text-slate-400">찾는 모델이 없어요.</li>}
          {shown.map((c, i) => (
            <li
              key={c.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={c.value === value}
              onClick={() => pick(c.value)}
              onPointerMove={() => {
                follow.current = false;
                if (i !== at) setAt(i);
              }}
              className={`flex items-center gap-3 px-3 py-2 rounded-xl cursor-pointer ${i === at ? 'bg-white/[0.09]' : ''}`}
            >
              {/* Narrow: the whole name matters most, the price goes below it instead of the ID */}
              <span className="min-w-0 flex-1">
                <span className={`block break-words @min-[380px]:truncate text-[14px] text-slate-100 ${c.value === value ? 'font-semibold' : 'font-medium'}`}>{c.label}</span>
                <span className={`truncate text-xs text-slate-400 ${c.side ? 'hidden @min-[380px]:block' : 'block'}`}>{c.hint}</span>
                {c.side && <span className="block font-mono text-xs text-slate-400 @min-[380px]:hidden">{c.side}</span>}
              </span>
              {c.side && <span className="hidden @min-[380px]:block shrink-0 font-mono text-xs text-slate-400">{c.side}</span>}
              <Check className={`w-4 h-4 shrink-0 text-indigo-300 ${c.value === value ? '' : 'invisible'}`} aria-hidden />
            </li>
          ))}
        </ul>
      </GlassPopoverContent>
    </GlassPopover>
  );
};
