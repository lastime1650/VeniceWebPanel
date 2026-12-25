// Web Push on this device: subscribe / unsubscribe, keep the subscription current, and tell the
// server whether the app is on screen here (so this device is not pushed what it already shows).
// Works in every browser with the Push API: Chrome, Edge, Firefox, Samsung Internet, Opera, Brave
// (desktop needs its Google push setting), Safari on macOS, and on iPhone / iPad from the
// home-screen app (iOS 16.4+).
import { api } from './api';

const DEVICE_KEY = 'venice.pushDeviceId';
const WANT_KEY = 'venice.pushWanted';

export function pushDeviceId(): string {
  let id = '';
  try {
    id = localStorage.getItem(DEVICE_KEY) || '';
  } catch {}
  if (!id) {
    id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      localStorage.setItem(DEVICE_KEY, id);
    } catch {}
  }
  return id;
}

export function isIOS(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return (
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua)
    ? 'Android'
    : isIOS()
      ? /iPad/.test(ua) || /Macintosh/.test(ua)
        ? 'iPad'
        : 'iPhone'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/i.test(ua)
          ? 'Mac'
          : /CrOS/.test(ua)
            ? 'ChromeOS'
            : /Linux/i.test(ua)
              ? 'Linux'
              : '기기';
  const browser = (navigator as Navigator & { brave?: unknown }).brave
    ? 'Brave'
    : /SamsungBrowser/i.test(ua)
      ? 'Samsung Internet'
      : /Edg(A|iOS)?\//.test(ua)
        ? 'Edge'
        : /OPR\/|Opera/.test(ua)
          ? 'Opera'
          : /Firefox|FxiOS/.test(ua)
            ? 'Firefox'
            : /CriOS|Chrome\//.test(ua)
              ? 'Chrome'
              : /Safari/.test(ua)
                ? 'Safari'
                : '브라우저';
  return `${os} · ${browser}${isStandalone() ? ' (앱)' : ''}`;
}

export type PushBlock = 'insecure' | 'no-sw' | 'no-push' | 'ios-install' | 'ios-old' | 'denied';

/** Why push cannot work here, or null when it can. */
export function pushBlocked(): PushBlock | null {
  if (!window.isSecureContext) return 'insecure';
  if (!('serviceWorker' in navigator)) return isIOS() ? 'ios-old' : 'no-sw';
  if (!('PushManager' in window) || typeof Notification === 'undefined') {
    // iOS only exposes push to web apps added to the Home Screen.
    if (isIOS()) return isStandalone() ? 'ios-old' : 'ios-install';
    return 'no-push';
  }
  if (Notification.permission === 'denied') return 'denied';
  return null;
}

export const PUSH_BLOCK_TEXT: Record<PushBlock, string> = {
  insecure: '보안 연결(https)에서만 쓸 수 있어요. 휴대폰에서는 https 주소로 열어 주세요.',
  'no-sw': '이 브라우저는 서비스 워커를 지원하지 않아요.',
  'no-push': '이 브라우저는 웹 푸시를 지원하지 않아요. Chrome, Edge, Firefox, Samsung Internet, Safari에서 켤 수 있어요.',
  'ios-install': 'iPhone·iPad는 홈 화면 앱에서만 알림을 받을 수 있어요. Safari 공유 단추 → "홈 화면에 추가" 후, 그 앱에서 다시 켜 주세요.',
  'ios-old': 'iOS 16.4 이상에서 홈 화면 앱으로 열어야 알림을 받을 수 있어요.',
  denied: '이 사이트 알림이 차단돼 있어요. 브라우저의 사이트 설정에서 알림을 "허용"으로 바꾼 뒤 다시 눌러 주세요.',
};

function keyBytes(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob(b64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const cur = sub.options?.applicationServerKey;
  if (!cur) return true; // not exposed (older Safari): assume it matches
  const a = new Uint8Array(cur);
  return a.length === key.length && a.every((v, i) => v === key[i]);
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (!existing) await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

async function subscribeHere(publicKey: string): Promise<PushSubscription> {
  const reg = await registration();
  const key = keyBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe().catch(() => false);
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
  return sub;
}

function explainSubscribeError(err: unknown): string {
  const msg = String((err as Error)?.message || err);
  if ((navigator as Navigator & { brave?: unknown }).brave) {
    return /Android/i.test(navigator.userAgent)
      ? `Brave(Android)가 푸시 구독을 거부했어요: ${msg}. Chrome이나 Samsung Internet에서 켜 주세요.`
      : `Brave가 푸시 구독을 거부했어요. brave://settings/privacy 에서 "푸시 메시지에 Google 서비스 사용"을 켠 뒤 다시 눌러 주세요. (${msg})`;
  }
  return `푸시 구독에 실패했어요: ${msg}`;
}

/** Turn push on for this device. Call it straight from a click (Safari and Firefox require that). */
export async function enablePush(): Promise<{ ok: boolean; message: string }> {
  const blocked = pushBlocked();
  if (blocked && blocked !== 'denied') return { ok: false, message: PUSH_BLOCK_TEXT[blocked] };
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    return { ok: false, message: perm === 'denied' ? PUSH_BLOCK_TEXT.denied : '알림 권한을 허용해야 켤 수 있어요.' };
  }
  try {
    const cfg = await api.getPushConfig();
    const sub = await subscribeHere(cfg.publicKey);
    await api.savePushSubscription({ deviceId: pushDeviceId(), subscription: sub.toJSON(), label: deviceLabel() });
    try {
      localStorage.setItem(WANT_KEY, '1');
    } catch {}
    return { ok: true, message: '이 기기에서 알림을 받아요. "시험 알림"으로 확인해 보세요.' };
  } catch (err) {
    return { ok: false, message: explainSubscribeError(err) };
  }
}

export async function disablePush(): Promise<void> {
  try {
    localStorage.removeItem(WANT_KEY);
  } catch {}
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    await sub?.unsubscribe();
  } catch {}
  await api.removePushDevice(pushDeviceId()).catch(() => {});
}

/** Is this device subscribed (as far as the browser knows)? */
export async function pushActiveHere(): Promise<boolean> {
  if (pushBlocked()) return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    return Boolean(await reg?.pushManager.getSubscription()) && Notification.permission === 'granted';
  } catch {
    return false;
  }
}

/** On app start: keep the server's copy of this device's subscription current (endpoint, key). */
export async function refreshPush(): Promise<void> {
  if (pushBlocked() || Notification.permission !== 'granted') return;
  let wanted = false;
  try {
    wanted = localStorage.getItem(WANT_KEY) === '1';
  } catch {}
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const existing = await reg?.pushManager.getSubscription();
    if (!existing && !wanted) return;
    const cfg = await api.getPushConfig();
    const sub = await subscribeHere(cfg.publicKey);
    await api.savePushSubscription({ deviceId: pushDeviceId(), subscription: sub.toJSON(), label: deviceLabel() });
  } catch {}
}

/** Report whether the app is on screen here (and in use), every 25 s while visible. */
export function startPushPresence(): () => void {
  const id = pushDeviceId();
  let lastInput = 0;
  const mark = () => {
    lastInput = Date.now();
  };
  const send = (visible: boolean) => {
    const body = JSON.stringify({ deviceId: id, visible, active: visible && Date.now() - lastInput < 90_000 });
    try {
      if (!visible && navigator.sendBeacon) {
        navigator.sendBeacon('/api/push/presence', new Blob([body], { type: 'application/json' }));
        return;
      }
      fetch('/api/push/presence', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
    } catch {}
  };
  const tick = () => send(document.visibilityState === 'visible');
  const onHide = () => send(false);
  const events = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;
  events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('pagehide', onHide);
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') tick();
  }, 25_000);
  tick();
  return () => {
    events.forEach((e) => window.removeEventListener(e, mark));
    document.removeEventListener('visibilitychange', tick);
    window.removeEventListener('pagehide', onHide);
    window.clearInterval(timer);
  };
}
