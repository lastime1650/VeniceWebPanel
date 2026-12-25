import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { useLayoutEffect, useRef } from 'react';
import type { GlassTabsProps } from '../components/liquid-glass/glass-tabs';

const sizes = {
  sm: 'h-7 px-3 text-xs gap-1.5 [&_svg]:size-3.5',
  md: 'h-8 px-3.5 text-[13px] gap-1.5 [&_svg]:size-4',
  lg: 'h-10 px-4 text-sm gap-2 [&_svg]:size-4',
};

// Keep the SDK's radios, keyboard and form handling. Only the translucent
// selection travels, so moving across a long rail never repaints its icons.
export function StudioTabs<T extends string>({
  value, options, onValueChange, name, orientation = 'horizontal', size = 'md',
  highlightClassName = 'bg-white dark:bg-neutral-700', className = '', 'aria-label': label,
}: GlassTabsProps<T>) {
  const pill = useRef<HTMLSpanElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  const press = useRef<{ id: number; start: number; item: HTMLElement } | null>(null);
  const vertical = orientation === 'vertical';
  const corners = /(^|\s)!?rounded-/.test(className) ? '' : vertical ? 'rounded-[24px]' : 'rounded-full';

  useLayoutEffect(() => {
    const old = previous.current;
    const node = pill.current;
    const next = previous.current = node?.parentElement ?? null;
    if (!old?.isConnected || !next || old === next || !node?.animate ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const a = old.getBoundingClientRect();
    const b = next.getBoundingClientRect();
    if (!a.width || !b.width || !a.height || !b.height) return;
    const x = a.left - b.left + (a.width - b.width) / 2;
    const y = a.top - b.top + (a.height - b.height) / 2;
    const animation = node.animate([
      { transform: `translate3d(${x}px,${y}px,0) scale(${a.width / b.width},${a.height / b.height})` },
      { transform: 'translate3d(0,0,0) scale(1)' },
    ], { duration: 220, easing: 'cubic-bezier(.2,.82,.28,1.1)' });
    return () => animation.cancel();
  }, [value, orientation]);

  return (
    <SegmentedControl<T>
      aria-label={label} value={value} name={name} orientation={orientation}
      onValueChange={next => { if (next !== null) onValueChange(next); }}
      data-glass-host=""
      className={`relative isolate inline-flex ${vertical ? 'flex-col items-stretch' : 'items-center'} gap-1 ${corners} bg-black/[0.05] p-1 dark:bg-white/[0.08] ${className}`}
      onPointerDownCapture={e => {
        if (!e.isPrimary || e.button !== 0) return;
        const item = (e.target as Element).closest<HTMLElement>('[role="radio"]');
        press.current = item ? { id: e.pointerId, start: vertical ? e.clientY : e.clientX, item } : null;
      }}
      onPointerMoveCapture={e => {
        const down = press.current;
        if (!down || down.id !== e.pointerId || !e.buttons || e.currentTarget.hasPointerCapture(e.pointerId)) return;
        if (Math.abs((vertical ? e.clientY : e.clientX) - down.start) >= 8) {
          // A drag belongs to the group. A regular tap keeps its native click.
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }}
      onPointerCancel={e => { if (press.current?.id === e.pointerId) press.current = null; }}
      onPointerUpCapture={e => {
        const down = press.current;
        if (!down || down.id !== e.pointerId) return;
        press.current = null;
        if (Math.abs((vertical ? e.clientY : e.clientX) - down.start) < 8) return;
        // Touch can keep dispatching events to the first radio during a drag.
        const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[role="radio"]');
        if (target && target !== down.item && e.currentTarget.contains(target)) {
          target.click();
        }
      }}
    >
      {options.map(option => {
        const selected = option.value === value;
        return (
          <SegmentedControlItem
            key={option.value} value={option.value} data-value={option.value} aria-label={option['aria-label']}
            className={`relative inline-flex cursor-pointer items-center justify-center rounded-full font-semibold whitespace-nowrap transition-colors duration-150 outline-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] [&_svg]:shrink-0 ${sizes[size]} ${selected
              ? 'text-neutral-900 dark:text-white'
              : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'}`}
          >
            {selected && (
              <span ref={pill} aria-hidden data-glass-highlight=""
                className={`absolute inset-0 rounded-full pointer-events-none ${highlightClassName}`}
                style={{ backgroundImage: 'linear-gradient(155deg, #ffffff1c, transparent 55%)', boxShadow: 'inset 0 1px #ffffff30, inset 0 -1px #ffffff0f' }}
              />
            )}
            {option.icon && <span className="relative z-20 flex">{option.icon}</span>}
            {option.label != null && option.label !== '' && <span className="relative z-20">{option.label}</span>}
          </SegmentedControlItem>
        );
      })}
    </SegmentedControl>
  );
}
