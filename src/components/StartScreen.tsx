// The page can be there before the server: start-venice-studio.bat, a pinned app window or a restored tab open it
// while the server still starts (the browser keeps a copy of the page, public/sw.js). This waits for the server and
// then loads the page again by itself, since the kept copy may be older than what the server has.
import React, { useEffect, useRef, useState } from 'react';
import { CircleAlert, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type { PublicSettings } from '../types';
import { GlassButton } from './liquid-glass/glass-button';

export interface ServerStart {
  /** opening: no answer yet. waiting: no server there yet. failed: it answers, but gives no settings. ready: loading the page again */
  phase: 'opening' | 'waiting' | 'failed' | 'ready';
  since: number;
  message: string;
}

const RELOADED_KEY = 'venice.reloadedAt';
/** The address the page was opened with (App takes a notification's ?open=… out of it right away) */
const OPENED_WITH = window.location.search;

/** An answer of the Venice server is always JSON. Anything else is no server yet, or a proxy in front of one that still starts. */
async function readSettings(): Promise<{ settings?: PublicSettings; error?: string }> {
  try {
    const res = await fetch('/api/settings', { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    const data = await res.json();
    return res.ok ? { settings: data } : { error: data?.error || `HTTP ${res.status}` };
  } catch {
    return {};
  }
}

/** False when the page was loaded again just now: then it goes on as it is instead of reloading over and over. */
function reloadOnce(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY) || 0) < 20_000) return false;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.history.replaceState(null, '', window.location.pathname + OPENED_WITH);
  window.location.reload();
  return true;
}

/** Asks for the settings until the server gives them. `waited`: the server was not there at first and the page was not reloaded. */
export function useServerStart(onSettings: (settings: PublicSettings, waited: boolean) => void) {
  const [start, setStart] = useState<ServerStart>(() => ({ phase: 'opening', since: Date.now(), message: '' }));
  const take = useRef(onSettings);
  take.current = onSettings;
  const ask = useRef<() => void>(() => {});
  useEffect(() => {
    let over = false;
    let asking = false;
    let waited = false;
    let timer: number | undefined;
    const show = (phase: ServerStart['phase'], message = '') =>
      setStart((s) => (s.phase === phase && s.message === message ? s : { ...s, phase, message }));
    const run = async () => {
      if (over || asking) return;
      asking = true;
      window.clearTimeout(timer);
      const { settings, error } = await readSettings();
      asking = false;
      if (over) return;
      if (settings) {
        over = true;
        if (waited && reloadOnce()) return show('ready');
        return take.current(settings, waited);
      }
      if (!error) waited = true;
      show(error ? 'failed' : 'waiting', error);
      timer = window.setTimeout(run, error ? 3000 : 500);
    };
    const onShown = () => {
      if (document.visibilityState === 'visible') void run();
    };
    ask.current = () => void run();
    document.addEventListener('visibilitychange', onShown);
    window.addEventListener('online', ask.current);
    const { current: online } = ask;
    void run();
    return () => {
      over = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShown);
      window.removeEventListener('online', online);
    };
  }, []);
  return { start, askNow: () => ask.current() };
}

const LONG_WAIT_S = 30;

export const StartScreen: React.FC<{ start: ServerStart; onAskNow: () => void }> = ({ start, onAskNow }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - start.since) / 1000));
  const late = start.phase === 'waiting' && seconds >= LONG_WAIT_S;
  const failed = start.phase === 'failed';
  const title = {
    opening: 'Venice Studio를 여는 중이에요',
    waiting: '서버를 시작하는 중이에요',
    failed: '서버에서 설정을 읽지 못했어요',
    ready: '준비됐어요. 화면을 여는 중이에요',
  }[start.phase];
  return (
    <div className="h-full w-full flex items-center justify-center p-6">
      {/* Usually over before anyone could read it: it comes in late, unless there is something to say */}
      <div className={`max-w-sm flex flex-col items-center gap-5 text-center ${start.phase === 'opening' ? 'ag-start-late' : ''}`}>
        <div className="w-16 h-16 rounded-[22px] bg-gradient-to-br from-indigo-500 via-violet-500 to-sky-400 p-px shadow-xl shadow-indigo-950/60">
          <div className="w-full h-full rounded-[21px] bg-[#0c0f18]/85 flex items-center justify-center">
            {failed ? <CircleAlert className="w-7 h-7 text-rose-300" /> : <Sparkles className="w-7 h-7 text-indigo-200" />}
          </div>
        </div>
        <div role="status" className="space-y-1.5">
          <p className="text-base font-semibold text-slate-100">{title}</p>
          {start.phase === 'waiting' && (
            <p className="text-sm text-slate-300 leading-relaxed">준비되면 자동으로 열려요. 새로고침하지 않아도 돼요.</p>
          )}
          {failed && <p className="text-sm text-slate-300 leading-relaxed break-words">{start.message}</p>}
          {failed && <p className="text-[13px] text-slate-400 leading-relaxed">잠시 뒤에 자동으로 다시 확인해요.</p>}
        </div>
        {!failed && (
          <div className="flex items-center gap-2 text-[13px] text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-300" />
            {start.phase === 'waiting' && seconds >= 3 ? `${seconds}초 지남` : null}
          </div>
        )}
        {late && (
          <p className="text-[13px] text-slate-400 leading-relaxed">
            평소보다 오래 걸리고 있어요. PC에서 <code className="text-indigo-200">start-venice-studio.bat</code> 창이 열려 있고 오류가 없는지 확인해 주세요.
          </p>
        )}
        {(late || failed) && (
          <GlassButton icon={<RefreshCw />} iconPosition="start" onClick={onAskNow}>
            지금 다시 확인
          </GlassButton>
        )}
      </div>
    </div>
  );
};
