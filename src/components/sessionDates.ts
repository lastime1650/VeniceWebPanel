// When a conversation was last used, as the list shows it: a heading per period and a short time per row.
const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
/** Whole calendar days between then and now (0 = today); a summer-time change does not shift it */
const daysAgo = (then: Date, now: Date) => Math.round((startOfDay(now) - startOfDay(then)) / DAY);
const two = (n: number) => String(n).padStart(2, '0');

export function periodOf(iso: string | undefined, now = new Date()): string {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return '날짜 없음';
  const days = daysAgo(d, now);
  if (days <= 0) return '오늘';
  if (days === 1) return '어제';
  if (days < 7) return '지난 7일';
  if (days < 30) return '지난 30일';
  return d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}월` : `${d.getFullYear()}년`;
}

export function shortTime(iso: string | undefined, now = new Date()): string {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return '';
  const minutes = Math.floor((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분 전`;
  const days = daysAgo(d, now);
  if (days <= 0) return `${Math.floor(minutes / 60)}시간 전`;
  if (days === 1) return `${two(d.getHours())}:${two(d.getMinutes())}`;
  if (days < 7) return `${'일월화수목금토'[d.getDay()]}요일`;
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}월 ${d.getDate()}일`;
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
}

export function fullTime(iso: string | undefined): string {
  const d = new Date(iso || '');
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ko-KR', { dateStyle: 'long', timeStyle: 'short' });
}
