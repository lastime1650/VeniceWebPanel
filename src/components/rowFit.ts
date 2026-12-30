// Arranges the desktop header. Everything basic stands in one row when that has room for it; otherwise the folder
// and permission controls take a second row. Room that is left goes to the settings used most, and what is not in
// sight then is named in the settings button. Unfolding never moves these rows, it only adds the rest below.
//
// Marks in the row: data-basic (may take the second row), data-fit="key" (an optional control), data-short (gives way
// to a data-fit="names" text), data-label="flag|plain|always" with data-of="key" (text in the settings button),
// data-name (its plain name), data-keep (gives way first: the model name), data-aside (never part of the measured row).
import { useLayoutEffect, useState, type RefObject } from 'react';

export interface RowWidths {
  /** Room in the row */
  room: number;
  /** First row without all of the below, the model button at its smallest */
  base: number;
  /** What the model button would like on top of that */
  wish: number;
  /** The basic controls that may take a second row */
  second: number;
  /** What each optional control adds, by key */
  items: Record<string, number>;
  /** Texts for controls that are not in sight. Flags replace the plain ones, "always" stays.
   *  Plain ones only use what the controls leave. */
  labels: { key: string; kind: 'flag' | 'plain' | 'always'; width: number }[];
  /** The settings button's name, shown instead of labels */
  name: number;
}

export interface RowFit {
  rows: 1 | 2;
  /** Optional controls in sight while folded */
  keys: string[];
  /** Texts of the settings button: 0 only its name, 1 flags and "always", 2 also the plain ones */
  labels: 0 | 1 | 2;
}

/** Pure, so it can be tested. The order says who gets the room first; a smaller one may still use what is left. */
export function pickFit(w: RowWidths, order: readonly string[]): RowFit {
  const sum = (keys: string[]) => keys.reduce((n, k) => n + w.items[k], 0);
  const button = (keys: string[], level: RowFit['labels']) => {
    const out = w.labels.filter((l) => !keys.includes(l.key));
    const flags = out.some((l) => l.kind === 'flag');
    const shown = level === 0 ? [] : out.filter((l) => l.kind !== 'plain' || (level === 2 && !flags));
    return shown.reduce((n, l) => n + l.width, 0) || w.name;
  };
  const rows = w.base + w.second + button([], 0) <= w.room ? 1 : 2;
  const first = (keys: string[], level: RowFit['labels']) =>
    w.base + w.wish + button(keys, level) + (rows === 1 ? w.second + sum(keys) : 0) <= w.room;
  const spare = first([], 1) ? 1 : 0;
  let keys: string[] = [];
  for (const key of order) {
    if (w.items[key] === undefined) continue;
    const next = [...keys, key];
    if (rows === 1 ? first(next, spare) : w.second + sum(next) <= w.room) keys = next;
  }
  return { rows, keys, labels: first(keys, 2) ? 2 : first(keys, 1) ? 1 : 0 };
}

/** The model button is squeezed to this before the row breaks in two ... */
const SMALLEST = 190;
/** ... and gets this much before any optional control does */
const WISH = 300;

function readWidths(row: HTMLElement): RowWidths {
  const width = (el: Element) => el.getBoundingClientRect().width;
  const gapOf = (el: Element | null) => (el ? parseFloat(getComputedStyle(el).columnGap) || 0 : 0);
  const all = (selector: string) => [...row.querySelectorAll<HTMLElement>(selector)];
  // One pixel for rounding: a row that is a hair too wide would break
  const room = row.clientWidth - 1;
  // Everything at its own width for one reading; put back before the browser paints
  row.setAttribute('data-measure', '');
  try {
    // An element and the gap beside it; nothing when it is empty (the model has no such setting)
    const taken = (el: Element) => {
      const own = width(el);
      return own ? own + gapOf(el.parentElement) : 0;
    };
    const total = (selector: string) => all(selector).reduce((n, el) => n + taken(el), 0);
    const items: Record<string, number> = {};
    let inRow = 0;
    all('[data-fit]').forEach((el) => {
      const key = el.dataset.fit!;
      // "names": long texts that take the place of short ones, inside one control
      const w = key === 'names' ? width(el) : taken(el);
      if (!w) return;
      if (key !== 'names') inRow += w;
      items[key] = (items[key] ?? 0) + w;
    });
    const names = items.names ?? 0;
    if (names) items.names = names - all('[data-short]').reduce((n, el) => n + width(el), 0);
    const labels = all('[data-label]').map((el) => ({
      key: el.dataset.of ?? '', kind: el.dataset.label as 'flag' | 'plain' | 'always', width: taken(el),
    }));
    const name = total('[data-name]');
    const second = total('[data-basic]');
    const keep = row.querySelector('[data-keep]');
    const model = keep ? width(keep) : 0;
    const smallest = Math.min(model, SMALLEST);
    return {
      room, items, labels, name, second: second - names,
      base: width(row) - inRow - labels.reduce((n, l) => n + l.width, 0) - name - second - (model - smallest),
      wish: Math.min(model, WISH) - smallest,
    };
  } finally {
    row.removeAttribute('data-measure');
  }
}

const NOTHING: RowFit = { rows: 1, keys: [], labels: 0 };

/** How to arrange the row. `content` names everything that changes the width of something in it. */
export function useRowFit(ref: RefObject<HTMLElement | null>, on: boolean, order: readonly string[], content: string): RowFit {
  const [fit, setFit] = useState(NOTHING);
  const orderKey = order.join(' ');
  useLayoutEffect(() => {
    const apply = (next: RowFit) => setFit((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    const row = ref.current;
    if (!on || !row) return apply(NOTHING);
    const measure = () => apply(pickFit(readWidths(row), orderKey.split(' ')));
    measure();
    let last = row.clientWidth;
    const observer = new ResizeObserver(() => {
      if (row.clientWidth === last) return;
      last = row.clientWidth;
      measure();
    });
    observer.observe(row);
    // Text gets its real width with its font, which can come any time later (index.html does not wait for it)
    document.fonts?.addEventListener('loadingdone', measure);
    return () => {
      document.fonts?.removeEventListener('loadingdone', measure);
      observer.disconnect();
    };
  }, [ref, on, orderKey, content]);
  return fit;
}
