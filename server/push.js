// Web Push for Venice Studio, without third-party packages.
//   RFC 8030 (Web Push protocol), RFC 8291 + RFC 8188 (aes128gcm payload encryption),
//   RFC 8292 (VAPID). Works with every browser push service: FCM (Chrome, Android browsers,
//   Brave, Samsung Internet, Opera), Mozilla autopush (Firefox), Apple (Safari on macOS and
//   iOS / iPadOS home-screen apps) and WNS (Edge on Windows).
// The payload is end-to-end encrypted for the receiving browser: push services see only ciphertext.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, loadSettings } from './config.js';

const PUSH_DIR = path.join(DATA_DIR, 'push');
const VAPID_FILE = path.join(PUSH_DIR, 'vapid.json'); // private key: never printed or sent anywhere
const DEVICES_FILE = path.join(PUSH_DIR, 'devices.json');
// The VAPID "sub" contact (RFC 8292). Apple requires a syntactically valid mailto: or https: URL;
// a placeholder keeps the user's own address out of requests to the push services.
const DEFAULT_CONTACT = 'mailto:webpush@example.com';

// Push services of the browsers we know. A subscription that points anywhere else is refused, so a
// page can never make this server POST to a local or private address. More hosts: settings
// pushAllowedHosts (host suffixes).
const PUSH_HOSTS = [
  'fcm.googleapis.com', // Chrome, Edge outside Windows, Brave, Samsung Internet, Opera, Vivaldi
  'android.googleapis.com', // older Chrome subscriptions
  'push.services.mozilla.com', // Firefox (updates.push.services.mozilla.com)
  'push.apple.com', // Safari (web.push.apple.com)
  'notify.windows.com', // Edge on Windows (WNS)
];

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s || ''), 'base64url');

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// ---------- VAPID keys ----------
let vapid = null;
function vapidKeys() {
  if (vapid) return vapid;
  try {
    const saved = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
    const privateKey = crypto.createPrivateKey({ key: saved.privateJwk, format: 'jwk' });
    vapid = { publicKey: saved.publicKey, privateKey };
    return vapid;
  } catch {}
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const raw = Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)]); // uncompressed P-256 point
  writeAtomic(VAPID_FILE, JSON.stringify({ publicKey: b64u(raw), privateJwk: privateKey.export({ format: 'jwk' }), createdAt: new Date().toISOString() }));
  vapid = { publicKey: b64u(raw), privateKey };
  return vapid;
}

export function pushPublicKey() {
  return vapidKeys().publicKey;
}

function contact() {
  try {
    const c = String(loadSettings().pushContact || '').trim();
    if (/^(mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/[^\s]+)$/i.test(c)) return c;
  } catch {}
  return DEFAULT_CONTACT;
}

const jwtCache = new Map(); // audience -> { token, exp }
function vapidHeader(endpoint) {
  const aud = new URL(endpoint).origin;
  const now = Math.floor(Date.now() / 1000);
  let hit = jwtCache.get(aud);
  if (!hit || hit.exp - now < 3600) {
    const exp = now + 12 * 3600; // Apple and FCM accept at most 24 h
    const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    const body = b64u(JSON.stringify({ aud, exp, sub: contact() }));
    const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: vapidKeys().privateKey, dsaEncoding: 'ieee-p1363' });
    hit = { token: `${head}.${body}.${b64u(sig)}`, exp };
    jwtCache.set(aud, hit);
  }
  return `vapid t=${hit.token}, k=${vapidKeys().publicKey}`;
}

// ---------- aes128gcm payload encryption (RFC 8291) ----------
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

export function encryptPayload(plaintext, p256dh, auth, { salt = crypto.randomBytes(16), asKeys = null } = {}) {
  const uaPublic = unb64u(p256dh);
  const authSecret = unb64u(auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('구독 키(p256dh)가 올바르지 않습니다.');
  if (authSecret.length < 16) throw new Error('구독 키(auth)가 올바르지 않습니다.');
  const ecdh = crypto.createECDH('prime256v1');
  if (asKeys) ecdh.setPrivateKey(asKeys.privateKey);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(); // 65 bytes, uncompressed
  const shared = ecdh.computeSecret(uaPublic);
  // HKDF with SHA-256; every output is <= 32 bytes, so HKDF-Expand is a single HMAC block.
  const prkKey = hmac(authSecret, shared);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]);
  const ikm = hmac(prkKey, keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const data = Buffer.concat([Buffer.from(plaintext), Buffer.from([2])]); // 0x02: last record, no padding
  const sealed = Buffer.concat([cipher.update(data), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, sealed]);
}

// ---------- devices (one subscription per browser profile) ----------
let devicesCache = null;
function loadDevices() {
  if (devicesCache) return devicesCache;
  try {
    const d = JSON.parse(fs.readFileSync(DEVICES_FILE, 'utf8'));
    devicesCache = Array.isArray(d.devices) ? d.devices : [];
  } catch {
    devicesCache = [];
  }
  return devicesCache;
}

function saveDevices() {
  try {
    writeAtomic(DEVICES_FILE, JSON.stringify({ devices: devicesCache || [] }, null, 2));
  } catch (err) {
    console.warn('[push] could not save devices:', err.message);
  }
}

function hostAllowed(host) {
  let extra = [];
  try {
    extra = Array.isArray(loadSettings().pushAllowedHosts) ? loadSettings().pushAllowedHosts : [];
  } catch {}
  const h = String(host || '').toLowerCase();
  return [...PUSH_HOSTS, ...extra.map((x) => String(x).toLowerCase().replace(/^\.+/, ''))].some((s) => s && (h === s || h.endsWith(`.${s}`)));
}

function publicDevice(d) {
  let service = '';
  try {
    service = new URL(d.endpoint).hostname;
  } catch {}
  return {
    id: d.id,
    label: d.label,
    service,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    lastOkAt: d.lastOkAt || null,
    lastError: d.lastError || '',
  };
}

export function listPushDevices() {
  return loadDevices().map(publicDevice);
}

export function savePushSubscription({ deviceId, subscription, label = '', oldEndpoint = '' }) {
  const endpoint = String(subscription?.endpoint || '');
  const keys = subscription?.keys || {};
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error('구독 주소가 올바르지 않습니다.');
  }
  if (url.protocol !== 'https:') throw new Error('푸시 구독 주소는 https여야 합니다.');
  if (!hostAllowed(url.hostname)) throw new Error(`이 브라우저의 푸시 서버(${url.hostname})는 허용 목록에 없습니다.`);
  if (unb64u(keys.p256dh).length !== 65 || unb64u(keys.auth).length < 16) throw new Error('구독 키가 올바르지 않습니다.');
  const list = loadDevices();
  const now = new Date().toISOString();
  let dev =
    (deviceId && list.find((d) => d.id === deviceId)) ||
    list.find((d) => d.endpoint === endpoint) ||
    (oldEndpoint && list.find((d) => d.endpoint === oldEndpoint));
  if (!dev) {
    dev = { id: String(deviceId || crypto.randomUUID()).slice(0, 80), createdAt: now };
    list.push(dev);
  }
  // A browser keeps one subscription: the same endpoint under another device id is that device.
  devicesCache = list.filter((d) => d === dev || d.endpoint !== endpoint);
  Object.assign(dev, {
    endpoint,
    keys: { p256dh: String(keys.p256dh), auth: String(keys.auth) },
    label: String(label || dev.label || '기기').slice(0, 80),
    updatedAt: now,
    lastError: '',
    failures: 0,
  });
  saveDevices();
  return publicDevice(dev);
}

export function removePushDevice(deviceId) {
  const before = loadDevices().length;
  devicesCache = loadDevices().filter((d) => d.id !== deviceId);
  if (devicesCache.length !== before) saveDevices();
  return before !== devicesCache.length;
}

// ---------- presence: skip a device whose page is on screen ----------
const presence = new Map(); // deviceId -> { visible, active, at }
export function notePushPresence(deviceId, { visible, active } = {}) {
  if (!deviceId) return;
  presence.set(String(deviceId).slice(0, 80), { visible: Boolean(visible), active: Boolean(active), at: Date.now() });
}
const isVisible = (id) => {
  const p = presence.get(id);
  return Boolean(p && p.visible && Date.now() - p.at < 40_000);
};
const isActive = (id) => {
  const p = presence.get(id);
  return Boolean(p && p.visible && p.active && Date.now() - p.at < 40_000);
};

// ---------- delivery ----------
async function deliver(dev, payload, { ttl, urgency, topic }) {
  const body = encryptPayload(JSON.stringify(payload), dev.keys.p256dh, dev.keys.auth);
  const headers = {
    'Content-Type': 'application/octet-stream',
    'Content-Encoding': 'aes128gcm',
    TTL: String(Math.max(0, Math.round(ttl))),
    Urgency: urgency,
    Authorization: vapidHeader(dev.endpoint),
  };
  if (topic) headers.Topic = topic;
  let status = 0;
  let detail = '';
  try {
    const res = await fetch(dev.endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(15_000) });
    status = res.status;
    if (status >= 300) detail = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
  } catch (err) {
    detail = err.name === 'TimeoutError' ? '시간 초과' : err.message;
  }
  const now = new Date().toISOString();
  if (status >= 200 && status < 300) {
    dev.lastOkAt = now;
    dev.lastError = '';
    dev.failures = 0;
  } else if (status === 404 || status === 410) {
    // The browser dropped this subscription (unsubscribed, site data cleared, app removed).
    devicesCache = loadDevices().filter((d) => d !== dev);
  } else {
    dev.failures = (dev.failures || 0) + 1;
    dev.lastError = `${status || '연결 실패'}${detail ? ` ${detail}` : ''}`.slice(0, 200);
    if (dev.failures >= 8) devicesCache = loadDevices().filter((d) => d !== dev);
  }
  return { id: dev.id, label: dev.label, status, ok: status >= 200 && status < 300, gone: status === 404 || status === 410, error: dev.lastError };
}

const KIND_DEFAULTS = {
  approval: { urgency: 'high', ttl: 1800, requireInteraction: true, renotify: true },
  plan: { urgency: 'high', ttl: 3600, requireInteraction: true, renotify: true },
  handoff: { urgency: 'high', ttl: 900, requireInteraction: true, renotify: true },
  error: { urgency: 'normal', ttl: 86_400 },
  done: { urgency: 'normal', ttl: 86_400 },
  schedule: { urgency: 'normal', ttl: 86_400 },
  test: { urgency: 'high', ttl: 300, renotify: true },
};

const recentTags = new Map(); // tag -> time, to drop the same notification sent twice in a row
const sentLog = []; // times of recent pushes, a storm guard

/**
 * Send a notification to every registered device that is not showing the app right now.
 * kind: approval | plan | handoff | done | error | schedule. Never throws; returns per-device results.
 */
export async function notifyPush({ kind = 'done', title, body = '', tag, url = '/', urgency, ttl, onlyDevice = null, force = false }) {
  let settings = {};
  try {
    settings = loadSettings() || {};
  } catch {}
  if (!force && (settings.pushEnabled === false || settings.pushEvents?.[kind] === false)) return [];
  const list = loadDevices();
  if (!list.length) return [];
  const def = KIND_DEFAULTS[kind] || KIND_DEFAULTS.done;
  const now = Date.now();
  // Only an exact repeat is dropped: a new approval in the same session still gets through.
  const key = `${tag || kind}|${title}|${body}`;
  if (!force && now - (recentTags.get(key) || 0) < 20_000) return [];
  recentTags.set(key, now);
  for (const [k, t] of recentTags) if (now - t > 120_000) recentTags.delete(k);
  while (sentLog.length && now - sentLog[0] > 60_000) sentLog.shift();
  if (!force && sentLog.length >= 30) return [];
  sentLog.push(now);

  const someoneActive = list.some((d) => isActive(d.id)) || [...presence.keys()].some((id) => isActive(id));
  const targets = list.filter((d) => {
    if (onlyDevice) return d.id === onlyDevice;
    if (force) return true;
    if (isVisible(d.id)) return false; // that page is on screen: it shows the event itself
    // Someone is using the app right now: only what needs them goes to their other devices.
    if (someoneActive && def.urgency !== 'high') return false;
    return true;
  });
  if (!targets.length) return [];
  const preview = settings.pushPreview !== false || kind === 'test';
  const payload = {
    title: String(title || 'Venice Studio').slice(0, 90),
    body: preview ? String(body || '').replace(/\s+/g, ' ').trim().slice(0, 240) : 'Venice Studio에서 확인해 주세요.',
    tag: String(tag || `venice-${kind}`).slice(0, 120),
    url: String(url || '/').startsWith('/') ? String(url) : '/',
    kind,
    ts: now,
    requireInteraction: Boolean(def.requireInteraction),
    renotify: Boolean(def.renotify),
  };
  const topic = crypto.createHash('sha256').update(payload.tag).digest('base64url').slice(0, 32);
  const results = await Promise.all(
    targets.map((d) => deliver(d, payload, { ttl: ttl ?? def.ttl, urgency: urgency || def.urgency, topic }).catch((err) => ({ id: d.id, ok: false, error: err.message })))
  );
  saveDevices();
  const failed = results.filter((r) => !r.ok && !r.gone);
  if (failed.length) console.warn(`[push] ${kind}: ${failed.length}/${results.length} failed (${failed.map((f) => f.error).join(' | ').slice(0, 200)})`);
  return results;
}

export function sendTestPush(deviceId) {
  return notifyPush({
    kind: 'test',
    title: 'Venice Studio 알림 시험',
    body: '이 알림이 보이면 화면이 꺼져 있어도 에이전트 소식을 받을 수 있어요.',
    tag: `test-${Date.now()}`,
    url: '/',
    onlyDevice: deviceId || null,
    force: true,
  });
}
