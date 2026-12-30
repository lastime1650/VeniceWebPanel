const CACHE_NAME = 'venice-studio-shell-v4';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(['/', '/manifest.json', '/icon.svg', '/icon-192.png', '/icon-512.png']).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never intercept API calls, SSE streams, media blobs, or cross-origin requests
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/')) return;

  // Cached copy, and the app shell for page navigations (SPA routes)
  const kept = () => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('/') : undefined));

  // Network-first for HTML/JS/CSS so rebuilds are always immediately visible
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        // A proxy (Tailscale HTTPS) answers for a server that is not there yet: the page itself waits for it (StartScreen.tsx)
        if (res.status >= 502 && res.status <= 504) return kept().then((hit) => hit || res);
        return res;
      })
      .catch(kept)
  );
});

// ---------- Web Push: agent news with the app closed (server/push.js) ----------
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Venice Studio';
  const options = {
    body: data.body || '',
    tag: data.tag || 'venice',
    renotify: Boolean(data.renotify && data.tag),
    requireInteraction: Boolean(data.requireInteraction),
    icon: '/icon-192.png',
    badge: '/badge-96.png',
    timestamp: data.ts || Date.now(),
    data: { url: data.url || '/', kind: data.kind || '' },
  };
  // Every push shows a notification (Safari revokes push for sites that stay silent).
  event.waitUntil(self.registration.showNotification(title, options));
});

// Open the session the notification is about: reuse an open window (and tell it where to go),
// otherwise open a new one at the deep link.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      const mine = clients.filter((c) => new URL(c.url).origin === self.location.origin);
      const client = mine.find((c) => c.focused) || mine.find((c) => c.visibilityState === 'visible') || mine[0];
      if (client) {
        try {
          await client.focus();
        } catch {}
        client.postMessage({ type: 'venice-open', url: target.pathname + target.search });
        return;
      }
      return self.clients.openWindow(target.href);
    })
  );
});

// The browser replaced the subscription (expired or rotated): subscribe again with the same key
// and tell the server, which matches the device by the old endpoint.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const cfg = await fetch('/api/push/config').then((r) => r.json());
      const raw = atob(cfg.publicKey.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (cfg.publicKey.length % 4)) % 4));
      const key = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      const sub = event.newSubscription || (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON(), oldEndpoint: event.oldSubscription ? event.oldSubscription.endpoint : '' }),
      });
    })().catch(() => {})
  );
});
