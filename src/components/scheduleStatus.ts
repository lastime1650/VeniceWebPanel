// 예약 실행 결과 표시. 서버 scheduler.js는 status를 'done' | 'error'로 두고,
// 그 밖의 결과(검증 보류·일시정지·잘림·중지·대기)는 결과 이름을 그대로 status에 남긴다.
// 'done' 말고는 모두 오류로 보이던 화면이 검증 보류를 빨간 오류로 보이지 않게 한다.
import type { ScheduleRun } from '../types';

export type ScheduleTone = 'success' | 'warn' | 'error' | 'muted';

const VIEW: Record<string, { label: string; tone: ScheduleTone }> = {
  done: { label: '완료', tone: 'success' },
  completed: { label: '완료', tone: 'success' },
  unverified: { label: '검증 보류', tone: 'warn' },
  pending: { label: '대기', tone: 'warn' },
  paused: { label: '일시정지', tone: 'warn' },
  truncated: { label: '잘림', tone: 'warn' },
  stopped: { label: '중지', tone: 'muted' },
  error: { label: '오류', tone: 'error' },
  failed: { label: '오류', tone: 'error' },
};

/** Label and tone of a schedule run. `verified` turns a plain completion into 검증됨. */
export function scheduleRunView(run: { status?: ScheduleRun['status'] | string; outcome?: string; verified?: boolean }): { label: string; tone: ScheduleTone } {
  const key = String(run.outcome || run.status || '');
  const view = VIEW[key] || (key ? { label: key, tone: 'muted' as const } : { label: '알 수 없음', tone: 'muted' as const });
  if (view.tone === 'success' && run.verified) return { label: '검증됨', tone: 'success' };
  return view;
}

export const SCHEDULE_TONE_CLASS: Record<ScheduleTone, string> = {
  success: 'text-emerald-400',
  warn: 'text-amber-300',
  error: 'text-rose-400',
  muted: 'text-slate-400',
};

/** Toast kind for the in-app toast (it knows success / error / info). */
export function scheduleToastKind(tone: ScheduleTone): 'success' | 'error' | 'info' {
  return tone === 'success' ? 'success' : tone === 'error' ? 'error' : 'info';
}
