/**
 * "/compact <N>": the automatic compaction threshold of this session, like Claude Code.
 * Returns a token count (0 = off), null (back to the default), or undefined when the argument is not a
 * threshold (then it is the focus of a manual compaction: "/compact 인증 위주로").
 * Accepts 700000, 700,000, 700k, 0.7m, 70만, 1.5백만, off/끄기, auto/기본.
 */
export const AUTO_COMPACT_MIN = 10_000;
export const AUTO_COMPACT_MAX = 10_000_000;
/** The model's usable input (window minus the 10% margin and the output reserve), as the server counts it. */
export const usableContext = (window: number) => (window > 0 ? Math.floor(window * 0.9) - Math.min(8192, Math.floor(window * 0.15)) : 0);

export function parseCompactThreshold(arg: string | undefined): number | null | undefined {
  // A space is allowed only between the number and its unit ("70 만"); "2026. 12" stays text
  const t = String(arg ?? '').trim().toLowerCase().replace(/(\d)\s+(?=[a-z가-힣])/g, '$1');
  if (!t) return undefined;
  if (/^(off|끄기|끔|없음|none|0)$/.test(t)) return 0;
  if (/^(auto|default|기본|기본값|reset)$/.test(t)) return null;
  const m = /^(\d+(?:[.,]\d+)*)(k|천|m|만|백만)?(토큰|tokens?)?$/.exec(t);
  if (!m) return undefined;
  const num = m[2] ? Number(m[1].replace(/,/g, '')) : Number(m[1].replace(/[.,](?=\d{3}(\D|$))/g, ''));
  if (!Number.isFinite(num)) return undefined;
  const scale = { k: 1e3, 천: 1e3, m: 1e6, 만: 1e4, 백만: 1e6 }[m[2] as 'k'] ?? 1;
  return Math.round(num * scale);
}

/** Whether a parsed threshold can be stored (0 = off, or 10k-10M tokens). */
export const validCompactThreshold = (n: number) => n === 0 || (Number.isInteger(n) && n >= AUTO_COMPACT_MIN && n <= AUTO_COMPACT_MAX);

/**
 * The threshold that applies: the session's, else the settings', else the model's usable limit; always
 * capped at that limit. 0 = automatic compaction off.
 */
export function effectiveCompactThreshold(own: number | null | undefined, global: number | null | undefined, window: number): number {
  const usable = usableContext(window);
  const raw = own !== undefined && own !== null ? own : global !== undefined && global !== null ? global : usable;
  if (!(raw > 0)) return 0;
  return usable > 0 ? Math.min(raw, usable) : raw;
}

/** Choices for the token menu, below the model's usable limit (which is offered on its own as the default). */
export function compactThresholdChoices(window: number): number[] {
  const usable = usableContext(window);
  const steps = [50_000, 100_000, 150_000, 200_000, 300_000, 400_000, 500_000, 600_000, 700_000, 1_000_000, 1_500_000, 2_000_000, 3_000_000, 5_000_000];
  return steps.filter((n) => (usable > 0 ? n < usable : n <= 1_000_000));
}

/** "70만", "1.2백만" style label for a token count. */
export function tokenLabel(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(2)}백만`;
  if (n >= 10_000) return `${+(n / 10_000).toFixed(1)}만`;
  return n.toLocaleString();
}
