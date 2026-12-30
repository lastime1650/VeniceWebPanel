// 이 페이지의 상시 이벤트 연결. 브라우저는 HTTP/1.1 서버 하나에 모든 탭을 합쳐 6개까지만 연결하므로
// 세션 상태·백그라운드 작업·예약 알림을 연결 하나로 받는다. 따로 열면 탭 두 개로 6개가 차서
// 저장·전송 같은 나머지 요청이 전부 멈춘다.
import { useEffect, useState } from 'react';
import { RUNTIME_CLIENT_ID } from './clientId';

type Listener = (data: any) => void;

// `connected` and `resync` come from this module, the others from the server
const SERVER_EVENTS = ['state', 'questions', 'status', 'snapshot', 'session_saved', 'session_created', 'report', 'proc_list', 'proc_log', 'schedule_done'] as const;
export type LiveEvent = (typeof SERVER_EVENTS)[number] | 'connected' | 'resync';

const RETRY_MS = 5000;
const listeners = new Map<LiveEvent, Set<Listener>>();
let source: EventSource | null = null;
let retryTimer: number | undefined;
let closeTimer: number | undefined;
let connected = false;
let stale = false; // the next `state` follows a gap in which events may have been missed
// What a component that mounts later still has to know
let sessions: Map<string, any> | null = null;
let processes: any = null;

function emit(event: LiveEvent, data: any) {
  for (const fn of [...(listeners.get(event) || [])]) {
    try {
      fn(data);
    } catch (err) {
      console.error(`[live] ${event} listener failed:`, err);
    }
  }
}

function setConnected(next: boolean) {
  if (connected === next) return;
  connected = next;
  emit('connected', next);
}

function receive(event: (typeof SERVER_EVENTS)[number], data: any) {
  if (event === 'state') {
    if (!data?.sessions) return;
    sessions = new Map(data.sessions.filter(Boolean).map((v: any) => [v.id, v]));
  } else if (event === 'status') {
    if (data?.id) sessions?.set(data.id, data);
  } else if (event === 'proc_list') {
    processes = data;
  }
  emit(event, data);
  if (event === 'state') {
    if (stale) emit('resync', null);
    stale = true; // any later `state` means the stream was reopened
  }
}

function open() {
  window.clearTimeout(retryTimer);
  source?.close();
  const es = new EventSource(`/api/runtime/events?client=${encodeURIComponent(RUNTIME_CLIENT_ID)}&with=processes,schedules,questions`);
  source = es;
  es.onopen = () => setConnected(true);
  es.onerror = () => {
    setConnected(false);
    // The browser retries a dropped connection itself, but gives up for good after an HTTP error
    if (es.readyState === EventSource.CLOSED && source === es) {
      stale = true;
      window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(open, RETRY_MS);
    }
  };
  for (const event of SERVER_EVENTS) {
    es.addEventListener(event, (ev) => {
      let data: any;
      try {
        data = JSON.parse((ev as MessageEvent).data);
      } catch {
        return;
      }
      receive(event, data);
    });
  }
}

// Mobile browsers suspend background pages: the stream may be dead (CLOSED) or just stale.
function onVisible() {
  if (document.visibilityState !== 'visible' || !source) return;
  if (source.readyState === EventSource.CLOSED) {
    stale = true;
    open();
  } else {
    emit('resync', null);
  }
}

function start() {
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', onVisible);
  open();
}

function stop() {
  document.removeEventListener('visibilitychange', onVisible);
  window.removeEventListener('pageshow', onVisible);
  window.clearTimeout(retryTimer);
  source?.close();
  source = null;
  sessions = null;
  processes = null;
  stale = false;
  setConnected(false);
}

/**
 * Listen to one event of the page's shared stream. A listener for `state`, `proc_list` or `connected` gets the
 * current value right away when there is one. Returns the unsubscribe function.
 */
export function onLive(event: LiveEvent, fn: Listener): () => void {
  let set = listeners.get(event);
  if (!set) listeners.set(event, (set = new Set()));
  set.add(fn);
  window.clearTimeout(closeTimer);
  if (!source) start();
  else if (event === 'state' && sessions) fn({ sessions: [...sessions.values()] });
  else if (event === 'proc_list' && processes) fn(processes);
  else if (event === 'connected' && connected) fn(true);
  return () => {
    set.delete(fn);
    if ([...listeners.values()].some((s) => s.size > 0)) return;
    // Not at once: a remount subscribes again in the same moment
    window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(stop, 1000);
  };
}

/**
 * False once the page has been in the background for a while. Streams that only feed something on screen
 * (browser, desktop, terminal) close then, so a forgotten tab does not hold connections the others need.
 */
export function usePageShown(graceMs = 15_000): boolean {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    let timer: number | undefined;
    const update = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === 'visible') setShown(true);
      else timer = window.setTimeout(() => setShown(false), graceMs);
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [graceMs]);
  return shown;
}
