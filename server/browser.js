import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import { spawn, execFile } from 'node:child_process';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { chromium } from 'playwright-core';
import { DATA_DIR, loadSettings } from './config.js';
import { adblockDecision, adblockInfo } from './adblock.js';
import { parseDocumentBuffer } from './venice.js';

const MANAGED_PROFILE_DIR = path.join(DATA_DIR, 'browser-profile');
const CDP_PROFILE_DIR = path.join(DATA_DIR, 'browser-cdp-profile');
export const DOWNLOADS_DIR = path.join(DATA_DIR, 'browser-downloads');
// In-progress downloads (same volume as DOWNLOADS_DIR, so finishing is a rename, never a copy).
const PARTIAL_DIR = path.join(DOWNLOADS_DIR, '.partial');
// Files the user picks on the phone for a page's file chooser.
export const UPLOADS_DIR = path.join(DATA_DIR, 'browser-uploads');

// CDP ports that belong to other tools on this PC and must never be attached to or launched on.
// 9333 = the Naver capture Edge (scripts/seoul/naver-tab.mjs).
const RESERVED_CDP_PORTS = new Set([9333]);

// Port of a CDP address exactly as Playwright will read it (WHATWG URL), so '?', '#' or '\'
// after the port cannot slip a reserved port past the check.
function cdpPortOf(cdpUrl) {
  let u;
  try {
    u = new URL(String(cdpUrl || '').trim());
  } catch {
    throw new Error(`CDP 주소를 읽을 수 없습니다: ${String(cdpUrl || '').slice(0, 80)}`);
  }
  if (!/^(https?|wss?):$/.test(u.protocol)) throw new Error(`CDP 주소는 http(s):// 또는 ws(s):// 로 시작해야 합니다 (${u.protocol}).`);
  if (u.port) return Number(u.port);
  return u.protocol === 'https:' || u.protocol === 'wss:' ? 443 : 80;
}

function assertCdpPortAllowed(port) {
  if (RESERVED_CDP_PORTS.has(Number(port))) {
    throw new Error(`CDP 포트 ${port}는 다른 도구(네이버 촬영 Edge) 전용이라 연결하지 않습니다.`);
  }
}

const LOCAL_APP_DATA = process.env.LOCALAPPDATA || '';
const PROGRAM_FILES = process.env.ProgramFiles || 'C:\\Program Files';
const PROGRAM_FILES_X86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
const underLocal = (...parts) => (LOCAL_APP_DATA ? path.join(LOCAL_APP_DATA, ...parts) : '');

// The agent's built-in browser: Microsoft Edge, which ships with Windows (Chrome only if Edge is
// missing). A plain browser process we start ourselves (no Playwright automation flags) with its own
// persistent profile, attached over CDP. Ad blocking, downloads and uploads live in this layer.
const AGENT_ENGINES = {
  edge: {
    label: 'Edge',
    exes: [
      path.join(PROGRAM_FILES_X86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(PROGRAM_FILES, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      underLocal('Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ],
    profile: CDP_PROFILE_DIR,
  },
  chrome: {
    label: 'Chrome',
    exes: [
      path.join(PROGRAM_FILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(PROGRAM_FILES_X86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      underLocal('Google', 'Chrome', 'Application', 'chrome.exe'),
    ],
    profile: path.join(DATA_DIR, 'browser-cdp-profile-chrome'),
  },
};
const ENGINE_ORDER = ['edge', 'chrome'];

// Keep the agent's window painting while it is covered or the screen is locked, so the user can
// still watch and act on it from a phone. A minimized window is always hidden by Chromium; that case
// is handled by restoring the window when a handoff opens. None of these is visible to web pages.
const BACKGROUND_RENDER_FLAGS = [
  '--disable-features=CalculateNativeWinOcclusion',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
];

// Parts of the browser's own UI that Chromium exposes as page targets, such as Edge's download
// flyout (edge://downloads-hub/) that pops up on every download. They are not tabs: the agent must
// never switch to them, list them or act on them.
const BROWSER_UI_PAGE = /^(edge|chrome):\/\/([\w-]+\.top-chrome|[\w-]*(hub|bubble|flyout|drawer|side-panel|sidebar|toolbar))(\/|$)/i;

function isBrowserUiPage(p) {
  try {
    return BROWSER_UI_PAGE.test(p.url());
  } catch {
    return false;
  }
}

function firstExisting(list) {
  for (const p of list) {
    if (!p) continue;
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

// Which installed browser the agent uses: Edge, else Chrome (VENICE_BROWSER_PATH overrides).
export function resolveAgentEngine() {
  const forced = process.env.VENICE_BROWSER_PATH;
  if (forced && fs.existsSync(forced)) {
    const engine = /msedge/i.test(forced) ? 'edge' : 'chrome';
    return { engine, exe: forced, label: AGENT_ENGINES[engine].label, profile: AGENT_ENGINES[engine].profile };
  }
  for (const engine of ENGINE_ORDER) {
    const exe = firstExisting(AGENT_ENGINES[engine].exes);
    if (exe) return { engine, exe, label: AGENT_ENGINES[engine].label, profile: AGENT_ENGINES[engine].profile };
  }
  return null;
}

function freeDiskBytes(dir) {
  try {
    const st = fs.statfsSync(dir);
    return Number(st.bavail) * Number(st.bsize);
  } catch {
    return Infinity;
  }
}

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '?';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

// File name from a Content-Disposition header (RFC 6266 / 5987), or null.
function filenameFromDisposition(cd) {
  if (!cd) return null;
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)?''([^;]+)/.exec(cd);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch {}
  }
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/.exec(cd);
  return plain ? (plain[2] ?? plain[1]).trim() : null;
}

function readDevToolsActivePort(dir) {
  if (!dir) return null;
  try {
    const [port, wsPath] = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split(/\r?\n/);
    const n = Number(port);
    const p = String(wsPath || '').trim();
    if (Number.isInteger(n) && n > 0 && n < 65536 && /^\/devtools\/browser\/[\w-]+$/.test(p)) return { port: n, wsPath: p };
  } catch {}
  return null;
}

function tcpOpen(port, timeoutMs = 700) {
  return new Promise((resolve) => {
    const sock = net.connect({ host: '127.0.0.1', port });
    const done = (ok) => {
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeoutMs, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}

// The agent browser is started on a port we pick (never 0: Chromium marks pages as automated,
// navigator.webdriver = true, when the port is 0). Its endpoint is kept in a state file of ours and
// re-checked through HTTP discovery, whose browser id must match before we attach.
function agentStateFile(engine) {
  return path.join(DATA_DIR, `browser-agent-${engine}.json`);
}

function readAgentState(engine) {
  try {
    return JSON.parse(fs.readFileSync(agentStateFile(engine), 'utf8'));
  } catch {
    return null;
  }
}

function writeAgentState(engine, data) {
  const f = agentStateFile(engine);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(`${f}.tmp`, f);
}

async function discoverWs(port, timeoutMs = 1500) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.webSocketDebuggerUrl === 'string' ? j.webSocketDebuggerUrl : null;
  } catch {
    return null;
  }
}

async function liveAgentEndpoint(engine) {
  const st = readAgentState(engine);
  if (!st?.port || !st?.ws || RESERVED_CDP_PORTS.has(st.port)) return null;
  if (!(await tcpOpen(st.port))) return null;
  return (await discoverWs(st.port)) === st.ws ? st.ws : null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function pickAgentPort() {
  for (let i = 0; i < 5; i++) {
    const p = await freePort();
    if (p !== 9222 && !RESERVED_CDP_PORTS.has(p)) return p;
  }
  throw new Error('에이전트 브라우저용 빈 포트를 찾지 못했습니다.');
}

// Main browser process already running on one of OUR profile folders (started before an upgrade,
// or by hand): its --remote-debugging-port, 0 if it was started on port 0, null without debugging.
function runningProfileProcess(exe, profile) {
  return new Promise((resolve) => {
    const name = path.basename(exe).replace(/'/g, '');
    const ps = `Get-CimInstance Win32_Process -Filter "Name='${name}'" | Where-Object { $_.CommandLine -notlike '*--type=*' } | ForEach-Object { $_.ProcessId.ToString() + '|' + $_.CommandLine }`;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 8000 }, (err, out) => {
      if (err) return resolve(null);
      const want = path.resolve(profile).toLowerCase();
      for (const line of String(out).split(/\r?\n/)) {
        const i = line.indexOf('|');
        if (i < 0) continue;
        const cmd = line.slice(i + 1);
        const dir = /--user-data-dir=(?:"([^"]+)"|(\S+))/.exec(cmd);
        if (!dir || path.resolve(dir[1] || dir[2]).toLowerCase() !== want) continue;
        const port = /--remote-debugging-port=(\d+)/.exec(cmd);
        return resolve({ pid: Number(line.slice(0, i)), port: port ? Number(port[1]) : null });
      }
      resolve(null);
    });
  });
}

// A running browser keeps 'lockfile' in its user-data folder open exclusively.
function profileInUse(dir) {
  const lock = path.join(dir, 'lockfile');
  if (!fs.existsSync(lock)) return false;
  try {
    fs.closeSync(fs.openSync(lock, 'r+'));
    return false;
  } catch (e) {
    return e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES';
  }
}

// Ask a browser we launched ourselves to quit (used only for the agent's own profiles).
function closeBrowserAt(wsUrl) {
  return new Promise((resolve) => {
    if (typeof WebSocket !== 'function') return resolve();
    let ws;
    const t = setTimeout(() => {
      try {
        ws?.close();
      } catch {}
      resolve();
    }, 3000);
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      clearTimeout(t);
      return resolve();
    }
    ws.addEventListener('open', () => {
      try {
        ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
      } catch {}
    });
    const end = () => {
      clearTimeout(t);
      resolve();
    };
    ws.addEventListener('close', end);
    ws.addEventListener('error', end);
  });
}

// Human-verification pages (Cloudflare challenge, CAPTCHA). The agent never solves these.
// Runs in the page; returns { kind, detail, blocking, blocked? } or null.
//  blocking=true : the whole page is a verification interstitial -> stop and hand to the user.
//  blocking=false: a normal page that embeds a CAPTCHA widget (forms) -> note only; the agent
//                  must not touch the widget and hands off if it needs to submit through it.
//  blocked=true  : Cloudflare refused the request outright (WAF page) -> nobody can pass it.
const CHALLENGE_PROBE = `(() => {
  const title = (document.title || '').trim();
  const has = (sel) => { try { return !!document.querySelector(sel); } catch { return false; } };
  const html = document.documentElement ? document.documentElement.innerHTML.slice(0, 200000) : '';
  const loc = String(location.href || '');
  const text = document.body ? String(document.body.innerText || '').slice(0, 4000) : '';
  if (has('#cf-error-details, .cf-error-details') || (/^attention required/i.test(title) && /sorry, you have been blocked|unable to access/i.test(text))) {
    return { kind: 'cf-blocked', detail: title, blocking: false, blocked: true };
  }
  const markers = has('#challenge-form, #challenge-stage, #challenge-running, #cf-challenge-running, #challenge-error-text, #challenge-body-text');
  const interstitial = /^(just a moment|잠시만 기다리십시오|잠시만 기다려 주십시오|un instant|einen moment|un momento)/i.test(title);
  const platform = /\\/cdn-cgi\\/challenge-platform\\//.test(html);
  if (markers || (interstitial && platform)) {
    return { kind: 'cloudflare', detail: title, blocking: true };
  }
  if (/^https?:\\/\\/(www\\.)?google\\.[a-z.]+\\/sorry\\//.test(loc) && (has('#captcha-form, .g-recaptcha') || /recaptcha/.test(html))) {
    return { kind: 'recaptcha', detail: title || 'Google unusual traffic', blocking: true };
  }
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 60 && r.height > 30; };
  const unsolved = (box, name) => {
    const input = box.querySelector('[name="' + name + '"]') || (box.parentElement && box.parentElement.querySelector('[name="' + name + '"]'));
    return !input || !input.value;
  };
  for (const box of document.querySelectorAll('.cf-turnstile')) {
    if (visible(box) && unsolved(box, 'cf-turnstile-response')) return { kind: 'cloudflare', detail: 'Turnstile widget', blocking: false };
  }
  for (const box of document.querySelectorAll('.g-recaptcha')) {
    if (visible(box) && unsolved(box, 'g-recaptcha-response')) return { kind: 'recaptcha', detail: 'reCAPTCHA widget', blocking: false };
  }
  for (const box of document.querySelectorAll('.h-captcha')) {
    if (visible(box) && unsolved(box, 'h-captcha-response')) return { kind: 'hcaptcha', detail: 'hCaptcha widget', blocking: false };
  }
  for (const f of document.querySelectorAll('iframe')) {
    const src = String(f.src || '');
    if (!visible(f)) continue;
    if (/challenges\\.cloudflare\\.com/.test(src)) return { kind: 'cloudflare', detail: 'Turnstile frame', blocking: false };
    if (/\\/recaptcha\\/(api2|enterprise)\\/(anchor|bframe)/.test(src)) return { kind: 'recaptcha', detail: 'reCAPTCHA frame', blocking: false };
    if (/hcaptcha\\.com/.test(src)) return { kind: 'hcaptcha', detail: 'hCaptcha frame', blocking: false };
  }
  return null;
})()`;

const DOC_EXTS = new Set(['pdf', 'docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'rtf', 'odt']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

export function findBrowserExecutable() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.VENICE_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    localAppData ? path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    localAppData ? path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
  ].filter(Boolean);

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function sanitizeDownloadFilename(name) {
  const raw = String(name || 'download.bin').trim();
  const base = path.basename(raw).replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_').slice(0, 140);
  return base || `download-${Date.now()}.bin`;
}

function allocateUniqueDownloadPath(suggestedName, reserved = null) {
  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
  const safe = sanitizeDownloadFilename(suggestedName);
  const ext = path.extname(safe);
  const stem = ext ? safe.slice(0, -ext.length) : safe;
  let candidate = safe;
  let n = 1;
  while (fs.existsSync(path.join(DOWNLOADS_DIR, candidate)) || reserved?.has(candidate.toLowerCase())) {
    candidate = `${stem}-${n}${ext}`;
    n++;
  }
  return { filename: candidate, fullPath: path.join(DOWNLOADS_DIR, candidate) };
}

class HybridBrowserManager {
  constructor() {
    this.mode = null; // 'managed' | 'cdp' | null
    this.cdpUrl = 'http://127.0.0.1:9222';
    this.headless = true;
    this.executablePath = findBrowserExecutable();
    this.browser = null; // only set in 'cdp' mode
    this.context = null;
    this.activePage = null;
    this._ephemeralProfileDir = null;
    this.viewport = { width: 1280, height: 800 };
    this.consoleLogs = [];
    this.networkErrors = [];
    this.downloads = [];
    this.dialogs = [];
    this.dialogPolicy = { action: 'accept', promptText: '' };
    this.attachedPages = new WeakSet();

    // Real-time CDP Screencast & SSE subscribers
    this.subscribers = new Set();
    this.cdpSession = null;
    this.cdpSessionPage = null;
    this.screencastActive = false;
    this.lastFrame = null;
    this.lastFrameEmitAt = 0;
    this.pendingFrameTimer = null;
    this.pendingFramePayload = null;
    this.frameSeq = 0;

    // Real-time AI Virtual Cursor & Action Feed
    this.clickPulseSeq = 0;
    this.actionSeq = 0;
    this.cursor = {
      x: 640,
      y: 360,
      visible: false,
      action: 'idle',
      label: '',
      actor: 'ai', // 'ai' | 'user'
      rect: null, // { x, y, width, height }
      clickPulseId: 0,
      updatedAt: 0,
    };
    this.recentActions = [];

    // Human handoff: set while a verification page (or an explicit agent request) waits for the user.
    // { kind: 'cloudflare'|'recaptcha'|'hcaptcha'|'user', reason, url, title, since }
    this.handoff = null;
    this._handoffPage = null; // the page a verification handoff belongs to
    this._handoffResolvers = new Set();
    this.embeddedCaptcha = null; // last check saw an unsolved CAPTCHA widget inside a normal page
    this.blockedPage = null; // last check saw a Cloudflare "you have been blocked" page

    this.own = false; // true while attached to the agent's own browser (we manage downloads/adblock)
    this.agentEngine = null;
    this._browserSession = null; // browser-level CDP session (downloads)
    this._downloadsByGuid = new Map();
    this._reservedNames = new Set();
    this._downloadWaiters = new Set();
    this.fileChooser = null; // { chooser, page, multiple, accept, since } while a page waits for files
    this.adblock = { enabled: true, allowSites: [] };
    this.onHandoff = null; // set by the server: a person is needed in the browser (push notification)
    this.adblockBlocked = 0;
    this._adblockByPage = new WeakMap();
    this._frameSessions = new Map();

    // Seed downloads list with existing files from DOWNLOADS_DIR so prior downloads remain accessible
    this._loadExistingDownloads();
  }

  _loadExistingDownloads() {
    try {
      if (!fs.existsSync(DOWNLOADS_DIR)) return;
      const entries = fs.readdirSync(DOWNLOADS_DIR, { withFileTypes: true });
      const items = [];
      for (const e of entries) {
        if (!e.isFile()) continue;
        const full = path.join(DOWNLOADS_DIR, e.name);
        try {
          const st = fs.statSync(full);
          items.push({
            id: `dl_disk_${e.name}`,
            filename: e.name,
            suggestedFilename: e.name,
            savedPath: full,
            url: '',
            downloadUrl: `/api/browser/downloads/${encodeURIComponent(e.name)}`,
            bytes: st.size,
            status: 'completed',
            time: st.mtime.toISOString(),
          });
        } catch {}
      }
      items.sort((a, b) => (a.time < b.time ? 1 : -1));
      this.downloads = items.slice(0, 50);
    } catch {}
  }

  _emit(event, data) {
    for (const fn of this.subscribers) {
      try {
        fn(event, data);
      } catch {}
    }
  }

  async _broadcastStatus() {
    try {
      const status = await this.getStatus();
      this._emit('status', status);
    } catch {}
  }

  _updateCursor(patch, { recordAction = false } = {}) {
    const next = {
      ...this.cursor,
      ...patch,
      updatedAt: Date.now(),
    };
    this.cursor = next;
    if (recordAction && next.label) {
      this.recentActions.push({
        id: ++this.actionSeq,
        time: new Date().toISOString(),
        actor: next.actor || 'ai',
        action: next.action || 'idle',
        label: next.label,
        x: Math.round(next.x || 0),
        y: Math.round(next.y || 0),
      });
      if (this.recentActions.length > 25) this.recentActions.shift();
    }
    this._emit('cursor', { ...this.cursor });
    if (this._isConnected() && !this.headless && this.activePage && !this.activePage.isClosed()) {
      // No HUD over the user's own taps or over a page handed to the user (it would cover the checkbox).
      if (next.actor !== 'user' && !this.handoff) this._syncVisibleDomCursor(this.activePage, this.cursor).catch(() => {});
    }
  }

  async _syncVisibleDomCursor(page, cur) {
    if (!page || page.isClosed()) return;
    await page.evaluate((c) => {
      try {
        let root = document.getElementById('__venice_ai_hud__');
        if (!c.visible) {
          if (root) root.style.display = 'none';
          return;
        }
        if (!root) {
          root = document.createElement('div');
          root.id = '__venice_ai_hud__';
          root.style.cssText =
            'position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden;';
          root.innerHTML = `
            <div id="__venice_hud_box__" style="position:fixed;display:none;border:2px solid #38bdf8;background:rgba(56,189,248,0.12);border-radius:6px;box-shadow:0 0 18px rgba(56,189,248,0.45);transition:all 140ms ease-out;"></div>
            <div id="__venice_hud_ripple__" style="position:fixed;display:none;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:9999px;border:2.5px solid #38bdf8;box-shadow:0 0 16px rgba(99,102,241,0.75);opacity:0;transform:scale(0.3);"></div>
            <div id="__venice_hud_ptr__" style="position:fixed;left:0;top:0;transition:transform 90ms linear;will-change:transform;display:flex;align-items:flex-start;gap:4px;">
              <svg width="24" height="24" viewBox="0 0 24 24" style="filter:drop-shadow(0 2px 6px rgba(0,0,0,0.65));">
                <path d="M4 3L20 11L13 13.5L10.5 20.5L4 3Z" fill="#6366f1" stroke="#e0f2fe" stroke-width="1.6" stroke-linejoin="round"/>
              </svg>
              <div id="__venice_hud_badge__" style="margin-top:14px;padding:2px 8px;border-radius:9999px;background:rgba(15,23,42,0.92);border:1px solid rgba(56,189,248,0.55);color:#e0f2fe;font:600 11px/1.3 system-ui,-apple-system,sans-serif;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.45);"></div>
            </div>
          `;
          (document.documentElement || document.body)?.appendChild(root);
        }
        root.style.display = 'block';
        const ptr = document.getElementById('__venice_hud_ptr__');
        const badge = document.getElementById('__venice_hud_badge__');
        const box = document.getElementById('__venice_hud_box__');
        const ripple = document.getElementById('__venice_hud_ripple__');
        if (ptr) {
          ptr.style.transform = `translate3d(${Math.round(c.x)}px, ${Math.round(c.y)}px, 0)`;
        }
        if (badge) {
          badge.textContent = c.label ? `${c.actor === 'user' ? '사용자' : 'AI'} · ${c.label}` : 'AI';
          badge.style.display = c.label ? 'block' : 'none';
        }
        if (box) {
          if (c.rect && c.rect.width > 0 && c.rect.height > 0) {
            box.style.display = 'block';
            box.style.left = `${Math.round(c.rect.x)}px`;
            box.style.top = `${Math.round(c.rect.y)}px`;
            box.style.width = `${Math.round(c.rect.width)}px`;
            box.style.height = `${Math.round(c.rect.height)}px`;
          } else {
            box.style.display = 'none';
          }
        }
        if (ripple && c.clickPulseId && Number(ripple.dataset.pulseId || 0) !== c.clickPulseId) {
          ripple.dataset.pulseId = String(c.clickPulseId);
          ripple.style.display = 'block';
          ripple.style.left = `${Math.round(c.x)}px`;
          ripple.style.top = `${Math.round(c.y)}px`;
          ripple.style.transition = 'none';
          ripple.style.opacity = '0.95';
          ripple.style.transform = 'scale(0.35)';
          void ripple.offsetWidth;
          ripple.style.transition = 'transform 420ms cubic-bezier(0.16,1,0.3,1), opacity 420ms ease-out';
          ripple.style.opacity = '0';
          ripple.style.transform = 'scale(1.65)';
        }
      } catch {}
    }, cur);
  }

  async _setVisibleDomHudHidden(page, hidden) {
    if (!page || page.isClosed()) return;
    await page
      .evaluate((h) => {
        const el = document.getElementById('__venice_ai_hud__');
        if (el) el.style.visibility = h ? 'hidden' : 'visible';
      }, hidden)
      .catch(() => {});
  }

  async _stopScreencast() {
    if (this.pendingFrameTimer) {
      clearTimeout(this.pendingFrameTimer);
      this.pendingFrameTimer = null;
      this.pendingFramePayload = null;
    }
    const prev = this.cdpSession;
    this.cdpSession = null;
    this.cdpSessionPage = null;
    this.screencastActive = false;
    if (prev) {
      try {
        await prev.send('Page.stopScreencast');
      } catch {}
      try {
        await prev.detach();
      } catch {}
    }
  }

  async _pushFallbackFrame(page = this.activePage) {
    if (!page || page.isClosed() || this.subscribers.size === 0) return;
    try {
      const buf = await page.screenshot({ type: 'jpeg', quality: 68 });
      const vp = page.viewportSize() || this.viewport;
      const frame = {
        seq: ++this.frameSeq,
        dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}`,
        width: vp.width,
        height: vp.height,
        timestamp: Date.now(),
        source: 'snapshot',
      };
      this.lastFrame = frame;
      this.lastFrameEmitAt = Date.now();
      this._emit('frame', frame);
    } catch {}
  }

  // One at a time: two at once would start two casts, and only the last one could be stopped again
  _ensureScreencast(forceReattach = false) {
    const run = (this.screencastQueue || Promise.resolve()).then(() => this._attachScreencast(forceReattach));
    this.screencastQueue = run.catch(() => {});
    return run;
  }

  async _attachScreencast(forceReattach = false) {
    if (this.subscribers.size === 0 || !this._isConnected() || !this.activePage || this.activePage.isClosed()) {
      await this._stopScreencast();
      return false;
    }
    if (!forceReattach && this.screencastActive && this.cdpSession && this.cdpSessionPage === this.activePage) {
      return true;
    }

    await this._stopScreencast();
    const targetPage = this.activePage;
    try {
      const session = await this.context.newCDPSession(targetPage);
      this.cdpSession = session;
      this.cdpSessionPage = targetPage;

      session.on('Page.screencastFrame', (payload) => {
        session.send('Page.screencastFrameAck', { sessionId: payload.sessionId }).catch(() => {});
        if (this.subscribers.size === 0) return;

        const vp = targetPage.viewportSize() || this.viewport;
        const frame = {
          seq: ++this.frameSeq,
          dataUrl: `data:image/jpeg;base64,${payload.data}`,
          width: payload.metadata?.deviceWidth || vp.width,
          height: payload.metadata?.deviceHeight || vp.height,
          timestamp: Date.now(),
          source: 'screencast',
        };
        this.lastFrame = frame;

        const now = Date.now();
        const elapsed = now - this.lastFrameEmitAt;
        if (elapsed >= 50) {
          if (this.pendingFrameTimer) {
            clearTimeout(this.pendingFrameTimer);
            this.pendingFrameTimer = null;
            this.pendingFramePayload = null;
          }
          this.lastFrameEmitAt = now;
          this._emit('frame', frame);
        } else {
          this.pendingFramePayload = frame;
          if (!this.pendingFrameTimer) {
            this.pendingFrameTimer = setTimeout(() => {
              this.pendingFrameTimer = null;
              if (this.pendingFramePayload && this.subscribers.size > 0) {
                const latest = this.pendingFramePayload;
                this.pendingFramePayload = null;
                this.lastFrameEmitAt = Date.now();
                this._emit('frame', latest);
              }
            }, 50 - elapsed);
          }
        }
      });

      const vp = targetPage.viewportSize() || this.viewport;
      await session.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 68,
        maxWidth: Math.min(1280, Math.max(390, vp.width || 1280)),
        maxHeight: Math.min(960, Math.max(600, vp.height || 800)),
        everyNthFrame: 1,
      });
      this.screencastActive = true;
      this._pushFallbackFrame(targetPage).catch(() => {});
      return true;
    } catch {
      await this._stopScreencast();
      this._pushFallbackFrame(targetPage).catch(() => {});
      return false;
    }
  }

  subscribe(listener) {
    this.subscribers.add(listener);
    this.getStatus()
      .then((st) => {
        try {
          listener('status', st);
          listener('cursor', { ...this.cursor });
          listener('downloads', { downloads: this.getDownloads() });
          if (this.lastFrame && st.connected) {
            listener('frame', this.lastFrame);
          }
        } catch {}
        if (st.connected) {
          this._ensureScreencast().catch(() => {});
        }
      })
      .catch(() => {});

    return () => {
      this.subscribers.delete(listener);
      if (this.subscribers.size === 0) {
        this._stopScreencast().catch(() => {});
      }
    };
  }

  _resetState() {
    this._stopScreencast().catch(() => {});
    if (this.handoff) this._finishHandoff('disconnected');
    this.own = false;
    this._browserSession = null;
    this._frameSessions.clear();
    this.fileChooser = null;
    this.mode = null;
    this.browser = null;
    this.context = null;
    this.activePage = null;
    this.lastFrame = null;
    this.cursor = {
      ...this.cursor,
      visible: false,
      action: 'idle',
      label: '',
      rect: null,
      updatedAt: Date.now(),
    };
    this._broadcastStatus();
  }

  _isConnected() {
    if (!this.context) return false;
    try {
      const pages = this.context.pages();
      return Array.isArray(pages);
    } catch {
      this._resetState();
      return false;
    }
  }

  _attachPageListeners(page) {
    if (!page || this.attachedPages.has(page)) return;
    this.attachedPages.add(page);

    page.on('console', (msg) => {
      const entry = {
        type: msg.type(),
        text: msg.text().slice(0, 1000),
        url: page.url(),
        time: new Date().toISOString(),
      };
      this.consoleLogs.push(entry);
      if (this.consoleLogs.length > 120) this.consoleLogs.shift();
      if (entry.type === 'error') {
        this._emit('logs', {
          consoleErrorCount: this.consoleLogs.filter((l) => l.type === 'error' || l.type === 'pageerror').length,
          networkErrorCount: this.networkErrors.length,
        });
      }
    });

    page.on('pageerror', (err) => {
      this.consoleLogs.push({
        type: 'pageerror',
        text: String(err?.message || err).slice(0, 1000),
        url: page.url(),
        time: new Date().toISOString(),
      });
      if (this.consoleLogs.length > 120) this.consoleLogs.shift();
      this._emit('logs', {
        consoleErrorCount: this.consoleLogs.filter((l) => l.type === 'error' || l.type === 'pageerror').length,
        networkErrorCount: this.networkErrors.length,
      });
    });

    page.on('requestfailed', (req) => {
      this.networkErrors.push({
        method: req.method(),
        url: req.url().slice(0, 500),
        reason: req.failure()?.errorText || 'failed',
        time: new Date().toISOString(),
      });
      if (this.networkErrors.length > 60) this.networkErrors.shift();
      this._emit('logs', {
        consoleErrorCount: this.consoleLogs.filter((l) => l.type === 'error' || l.type === 'pageerror').length,
        networkErrorCount: this.networkErrors.length,
      });
    });

    page.on('response', (res) => {
      if (res.status() >= 400) {
        this.networkErrors.push({
          method: res.request().method(),
          url: res.url().slice(0, 500),
          status: res.status(),
          reason: `HTTP ${res.status()}`,
          time: new Date().toISOString(),
        });
        if (this.networkErrors.length > 60) this.networkErrors.shift();
        this._emit('logs', {
          consoleErrorCount: this.consoleLogs.filter((l) => l.type === 'error' || l.type === 'pageerror').length,
          networkErrorCount: this.networkErrors.length,
        });
      }
    });

    // Automatic JS Dialog handling (alert / confirm / prompt / beforeunload)
    page.on('dialog', async (dialog) => {
      const policy = this.dialogPolicy || { action: 'accept', promptText: '' };
      const record = {
        id: `dlg_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
        type: dialog.type(),
        message: dialog.message().slice(0, 1000),
        defaultValue: dialog.defaultValue() || '',
        handledAction: policy.action === 'dismiss' ? 'dismiss' : 'accept',
        promptText: policy.promptText || '',
        url: page.url(),
        time: new Date().toISOString(),
      };
      this.dialogs.unshift(record);
      if (this.dialogs.length > 30) this.dialogs.pop();

      try {
        if (policy.action === 'dismiss') {
          await dialog.dismiss();
        } else if (dialog.type() === 'prompt') {
          await dialog.accept(policy.promptText ?? dialog.defaultValue() ?? '');
        } else {
          await dialog.accept();
        }
      } catch {}

      this._updateCursor(
        {
          visible: true,
          action: 'dialog',
          label: `${record.type}: ${record.message.slice(0, 32)} (${record.handledAction})`,
          actor: 'ai',
        },
        { recordAction: true }
      );
      this._emit('dialog', record);
      this._broadcastStatus();
    });

    // Automatic Browser Download capture -> saved to data/browser-downloads for AI & user!
    // Playwright download events fire only in 'managed' mode; the agent's own browser reports
    // downloads through the browser-level CDP session instead (see _onDownloadBegin).
    page.on('download', async (download) => {
      const suggested = download.suggestedFilename() || `download-${Date.now()}.bin`;
      const { filename, fullPath } = allocateUniqueDownloadPath(suggested);
      const id = `dl_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
      const record = {
        id,
        filename,
        suggestedFilename: suggested,
        savedPath: fullPath,
        url: download.url().slice(0, 500),
        downloadUrl: `/api/browser/downloads/${encodeURIComponent(filename)}`,
        bytes: 0,
        status: 'downloading',
        time: new Date().toISOString(),
      };
      this.downloads.unshift(record);
      if (this.downloads.length > 50) this.downloads.pop();
      this._emit('downloads', { downloads: this.getDownloads() });

      try {
        await download.saveAs(fullPath);
        const failReason = await download.failure();
        if (failReason) {
          record.status = 'failed';
          record.error = failReason;
        } else {
          const st = await fsp.stat(fullPath).catch(() => null);
          record.bytes = st?.size || 0;
          record.status = 'completed';
        }
      } catch (err) {
        record.status = 'failed';
        record.error = err?.message || String(err);
      }

      this._updateCursor(
        {
          visible: true,
          action: 'download',
          label:
            record.status === 'completed'
              ? `다운로드 완료: ${record.filename}`
              : `다운로드 실패: ${record.filename}`,
          actor: 'ai',
        },
        { recordAction: true }
      );
      this._emit('downloads', { downloads: this.getDownloads(), latest: record });
      this._broadcastStatus();
    });

    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame() && page === this.activePage) {
        this._broadcastStatus();
      }
    });

    // A page asking for files never opens the native Windows dialog (nobody could answer it from a
    // phone): the chooser is held until the agent (browser_upload) or the user (panel) supplies files.
    page.on('filechooser', async (chooser) => {
      let accept = '';
      try {
        accept = (await chooser.element().getAttribute('accept')) || '';
      } catch {}
      this.fileChooser = { chooser, page, multiple: chooser.isMultiple(), accept, since: new Date().toISOString() };
      this._broadcastStatus();
    });

    if (this.own) this._attachAdblock(page);

    page.on('close', () => {
      if (this._handoffPage === page && this.handoff) this._finishHandoff('closed');
      if (this.fileChooser?.page === page) this.fileChooser = null;
      if (this.activePage === page) {
        try {
          const remaining = this.context?.pages().filter((p) => !p.isClosed()) || [];
          this.activePage = remaining[remaining.length - 1] || null;
        } catch {
          this.activePage = null;
        }
        this._ensureScreencast(true).catch(() => {});
        this._broadcastStatus();
      }
    });
  }

  // Open tabs, without browser UI surfaces.
  _tabs() {
    return this.context.pages().filter((p) => !p.isClosed() && !isBrowserUiPage(p));
  }

  async _ensurePage({ autoConnect = true } = {}) {
    if (!this._isConnected()) {
      if (!autoConnect) return null;
      await this.connectDefault();
    }
    const ctx = this.context;
    if (!ctx) return null;
    const pages = this._tabs();
    if (!this.activePage || this.activePage.isClosed() || isBrowserUiPage(this.activePage)) {
      this.activePage = pages[0] || (await ctx.newPage());
    }
    this._attachPageListeners(this.activePage);
    if (this.own) await this._keepPainting(this.activePage);
    if (this.subscribers.size > 0 && (!this.screencastActive || this.cdpSessionPage !== this.activePage)) {
      await this._ensureScreencast();
    }
    return this.activePage;
  }

  // A minimized window or a background tab is 'hidden': Chromium stops painting it, so clicks
  // (which wait for animation frames), screenshots and the phone's live view would all stall.
  // Before the agent acts, undo a minimize and bring the active tab to the front.
  async _keepPainting(page) {
    if (!page || page.isClosed()) return;
    const now = Date.now();
    if (this._paintCheck?.page === page && now - this._paintCheck.at < 1500) return;
    this._paintCheck = { page, at: now };
    try {
      let s = this._winSessions?.get(page);
      if (!s) {
        s = await this.context.newCDPSession(page);
        (this._winSessions ||= new WeakMap()).set(page, s);
      }
      const { windowId, bounds } = await s.send('Browser.getWindowForTarget');
      if (bounds?.windowState === 'minimized') {
        await s.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
        await sleep(150);
      }
      const hidden = await page.evaluate(() => document.visibilityState === 'hidden').catch(() => false);
      if (hidden) await page.bringToFront().catch(() => {});
    } catch {}
  }

  // The tab the user is looking at: visible and focused first, then visible, then the first one.
  async _pickVisiblePage(pages) {
    const scored = await Promise.all(
      pages.map(async (p, i) => {
        const r = await Promise.race([
          p.evaluate(() => [document.visibilityState === 'visible', document.hasFocus()]).catch(() => null),
          sleep(1500).then(() => null),
        ]);
        return { p, i, score: r ? (r[0] ? 2 : 0) + (r[1] ? 1 : 0) : -1 };
      })
    );
    scored.sort((a, b) => b.score - a.score || a.i - b.i);
    return scored[0]?.p || null;
  }

  // The panel and an agent (or two sessions) may ask at the same moment: the second waits, then finds the first's browser
  _oneConnect(fn) {
    const run = (this.connectQueue || Promise.resolve()).then(fn);
    this.connectQueue = run.catch(() => {});
    return run;
  }
  connect(options) { return this._oneConnect(() => this._connect(options)); }
  connectAgentBrowser(options) { return this._oneConnect(() => this._connectAgentBrowser(options)); }

  async _connect({
    mode = 'managed',
    cdpUrl = 'http://127.0.0.1:9222',
    headless = true,
    viewport,
    own = false,
  } = {}) {
    if (viewport?.width && viewport?.height) {
      this.viewport = { width: Number(viewport.width), height: Number(viewport.height) };
    }

    if (
      this._isConnected() &&
      this.mode === mode &&
      (mode !== 'managed' || this.headless === Boolean(headless)) &&
      (mode !== 'cdp' || (this.cdpUrl === cdpUrl && this.own === own))
    ) {
      await this._ensureScreencast();
      return this.getStatus();
    }

    await this.disconnect();
    this.consoleLogs = [];
    this.networkErrors = [];
    this.recentActions = [];

    if (mode === 'cdp') {
      const targetUrl = String(cdpUrl || 'http://127.0.0.1:9222').trim();
      assertCdpPortAllowed(cdpPortOf(targetUrl));
      let browser;
      try {
        // Our own browser: isLocal (uploads pass file paths, no copy and no size limit) and noDefaults
        // (we route downloads ourselves straight into the downloads folder).
        browser = await chromium.connectOverCDP(targetUrl, { timeout: 8000, isLocal: own, noDefaults: own });
      } catch (err) {
        throw new Error(`CDP 연결 실패 (${targetUrl.replace(/\/devtools\/browser\/.*/, '')}): ${err.message}`);
      }
      this.mode = 'cdp';
      this.cdpUrl = targetUrl;
      this.headless = false;
      this.browser = browser;
      this.own = own;
      browser.on('disconnected', () => {
        if (this.browser === browser) this._resetState();
      });

      const contexts = browser.contexts();
      this.context = contexts[0] || (await browser.newContext({ viewport: this.viewport, acceptDownloads: true }));
      if (own) await this._setupOwnBrowser();
      this.context.on('page', async (p) => {
        if (isBrowserUiPage(p)) return; // e.g. Edge's download flyout
        this._attachPageListeners(p);
        this.activePage = p;
        this._ensureScreencast(true).catch(() => {});
        this._broadcastStatus();
      });
      const existing = this._tabs();
      existing.forEach((p) => this._attachPageListeners(p));
      this.activePage = (await this._pickVisiblePage(existing)) || (await this.context.newPage());
      this._attachPageListeners(this.activePage);
      await this._ensureScreencast(true);
      const st = await this.getStatus();
      this._emit('status', st);
      return st;
    }

    const exe = findBrowserExecutable();
    this.executablePath = exe;
    if (!exe) {
      throw new Error(
        '시스템에서 Edge 또는 Chrome 실행 파일을 찾지 못했습니다. Chrome/Edge를 설치하거나 VENICE_BROWSER_PATH 환경변수를 지정하세요.'
      );
    }
    fs.mkdirSync(MANAGED_PROFILE_DIR, { recursive: true });
    fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });

    const launchOpts = {
      executablePath: exe,
      headless: Boolean(headless),
      viewport: this.viewport,
      acceptDownloads: true,
      downloadsPath: DOWNLOADS_DIR,
      ignoreHTTPSErrors: true,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--no-first-run',
        '--no-default-browser-check',
      ],
    };

    let context;
    this._ephemeralProfileDir = null;
    try {
      context = await chromium.launchPersistentContext(MANAGED_PROFILE_DIR, launchOpts);
    } catch (err) {
      const msg = String(err?.message || err);
      if (/ProcessSingleton|Lock file|exitCode=21|already in use/i.test(msg)) {
        const fallbackProfile = path.join(DATA_DIR, `browser-profile-${process.pid}`);
        fs.mkdirSync(fallbackProfile, { recursive: true });
        this._ephemeralProfileDir = fallbackProfile;
        context = await chromium.launchPersistentContext(fallbackProfile, launchOpts);
      } else {
        throw err;
      }
    }

    this.mode = 'managed';
    this.headless = Boolean(headless);
    this.context = context;
    context.on('close', () => this._resetState());
    context.on('page', (p) => {
      if (isBrowserUiPage(p)) return;
      this._attachPageListeners(p);
      this.activePage = p;
      this._ensureScreencast(true).catch(() => {});
      this._broadcastStatus();
    });

    const existing = this._tabs();
    existing.forEach((p) => this._attachPageListeners(p));
    this.activePage = existing[0] || (await context.newPage());
    this._attachPageListeners(this.activePage);
    await this._ensureScreencast(true);
    const st = await this.getStatus();
    this._emit('status', st);
    return st;
  }

  // Default connection used whenever the agent needs a page and none is connected: the agent's own
  // visible browser ('cdp', default) or the old Playwright-launched one ('managed'). Never the
  // user's browser — that needs an explicit browser_connect.
  async connectDefault() {
    let settings = {};
    try {
      settings = loadSettings() || {};
    } catch {}
    if (settings.browserMode === 'managed') {
      return this.connect({ mode: 'managed', headless: settings.browserHeadless === true });
    }
    return this.connectAgentBrowser();
  }

  // Panel / API entry for "connect": the agent browser unless a custom CDP address was typed.
  async connectOrLaunchCdp(cdpUrl = '', startUrl = 'about:blank') {
    const url = String(cdpUrl || '').trim();
    if (!url || /^https?:\/\/(127\.0\.0\.1|localhost):9222\/?$/i.test(url)) {
      return this.connectAgentBrowser({ startUrl });
    }
    return this.connect({ mode: 'cdp', cdpUrl: url });
  }

  // Older panel button ("Edge 바로 열기"): same as connecting to the agent browser.
  async launchVisibleCdpBrowser(_port = 0, startUrl = 'https://www.google.com') {
    return this.connectAgentBrowser({ startUrl });
  }

  // Start (or reattach to) the agent's own browser on a free port we pick (never 9222, which the
  // browsers' own remote-debugging switch uses). It is found again through our state file plus a
  // browser-id check, so it can never be confused with a browser the user runs.
  async _connectAgentBrowser({ startUrl = '' } = {}) {
    const eng = resolveAgentEngine();
    if (!eng) throw new Error('Edge를 찾지 못했습니다. VENICE_BROWSER_PATH로 브라우저 실행 파일을 지정하세요.');

    if (this._isConnected() && this.mode === 'cdp' && this.own && this.agentEngine === eng.engine) {
      await this._openStartUrl(startUrl);
      return this.getStatus();
    }

    // Engine changed: close the agent window of the other engine (only our own profiles).
    for (const [engine, info] of Object.entries(AGENT_ENGINES)) {
      if (engine === eng.engine) continue;
      const other = await liveAgentEndpoint(engine);
      if (!other) continue;
      if (this.cdpUrl === other && this._isConnected()) await this.disconnect();
      await closeBrowserAt(other);
    }

    let attached = false;
    const live = await liveAgentEndpoint(eng.engine);
    if (live) {
      try {
        await this._connect({ mode: 'cdp', cdpUrl: live, own: true });
        attached = true;
      } catch {}
    }
    if (!attached && profileInUse(eng.profile)) {
      // Our profile is open without a known endpoint: adopt it if it listens on a fixed port, or
      // restart it if it was started on port 0 (pages there report navigator.webdriver = true).
      const proc = await runningProfileProcess(eng.exe, eng.profile);
      if (proc?.port > 0 && !RESERVED_CDP_PORTS.has(proc.port)) {
        const ws = await discoverWs(proc.port);
        if (ws) {
          writeAgentState(eng.engine, { port: proc.port, ws, exe: eng.exe, profile: eng.profile, pid: proc.pid, started: 'adopted' });
          try {
            await this._connect({ mode: 'cdp', cdpUrl: ws, own: true });
            attached = true;
          } catch {}
        }
      } else if (proc?.port === 0) {
        const dap = readDevToolsActivePort(eng.profile);
        if (dap) await closeBrowserAt(`ws://127.0.0.1:${dap.port}${dap.wsPath}`);
        for (let i = 0; i < 20 && profileInUse(eng.profile); i++) await sleep(250);
      }
    }
    if (!attached) {
      if (profileInUse(eng.profile)) {
        throw new Error(
          `에이전트 ${eng.label} 프로필이 디버깅 없이 이미 열려 있습니다(${eng.profile}). 그 ${eng.label} 창을 닫으면 다시 띄웁니다.`
        );
      }
      fs.mkdirSync(eng.profile, { recursive: true });
      const port = await pickAgentPort();
      const child = spawn(
        eng.exe,
        [
          `--remote-debugging-port=${port}`,
          `--user-data-dir=${eng.profile}`,
          '--no-first-run',
          '--no-default-browser-check',
          ...BACKGROUND_RENDER_FLAGS,
          'about:blank',
        ],
        { detached: true, stdio: 'ignore' }
      );
      child.on('error', () => {});
      child.unref();
      let lastErr = null;
      for (let i = 0; i < 50 && !attached; i++) {
        await sleep(300);
        const ws = await discoverWs(port);
        if (!ws) continue;
        writeAgentState(eng.engine, { port, ws, exe: eng.exe, profile: eng.profile, pid: child.pid || null, started: new Date().toISOString() });
        try {
          await this._connect({ mode: 'cdp', cdpUrl: ws, own: true });
          attached = true;
        } catch (err) {
          lastErr = err;
        }
      }
      if (!attached) throw new Error(`에이전트 ${eng.label}를 시작하지 못했습니다${lastErr ? `: ${lastErr.message}` : ''}.`);
    }
    this.agentEngine = eng.engine;
    this.executablePath = eng.exe;
    await this._openStartUrl(startUrl);
    const st = await this.getStatus();
    this._emit('status', st);
    return st;
  }

  // Open a start URL without wiping a tab that is in use: reuse a blank tab, else open a new one.
  async _openStartUrl(startUrl) {
    if (!startUrl || startUrl === 'about:blank' || !this.context) return;
    let page = this.activePage;
    const blank = !page || page.isClosed() || /^(about:blank|chrome:\/\/newtab|edge:\/\/newtab)/i.test(page.url() || 'about:blank');
    if (!blank) {
      page = await this.context.newPage();
      this._attachPageListeners(page);
      this.activePage = page;
    }
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {});
    await this._ensureScreencast(true);
  }

  async disconnect() {
    if (this.handoff) this._finishHandoff('disconnected');
    await this._stopScreencast();
    const prevMode = this.mode;
    const prevContext = this.context;
    const prevBrowser = this.browser;
    this.mode = null;
    this.browser = null;
    this.context = null;
    this.activePage = null;
    this.lastFrame = null;
    this.own = false;
    this._browserSession = null;
    this._frameSessions.clear();
    this.fileChooser = null;
    this.cursor = {
      ...this.cursor,
      visible: false,
      action: 'idle',
      label: '',
      rect: null,
      updatedAt: Date.now(),
    };

    try {
      // For a CDP-attached browser this only drops the connection: the window, tabs and logins
      // stay (Playwright closes the transport, it never sends Browser.close).
      if (prevMode === 'cdp' && prevBrowser) {
        await prevBrowser.close();
      } else if (prevContext) {
        await prevContext.close();
      }
    } catch {}
    if (this._ephemeralProfileDir) {
      const dir = this._ephemeralProfileDir;
      this._ephemeralProfileDir = null;
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
    }
    const st = await this.getStatus();
    this._emit('status', st);
    return st;
  }

  // ---------- Own-browser setup: downloads straight to disk ----------
  async _setupOwnBrowser() {
    try {
      const st = loadSettings() || {};
      this.adblock = {
        enabled: st.browserAdblock !== false,
        allowSites: Array.isArray(st.browserAdblockAllow) ? st.browserAdblockAllow.map((x) => String(x).toLowerCase()) : [],
      };
    } catch {}
    try {
      fs.mkdirSync(PARTIAL_DIR, { recursive: true });
      const s = await this.browser.newBrowserCDPSession();
      this._browserSession = s;
      s.on('Browser.downloadWillBegin', (e) => this._onDownloadBegin(e));
      s.on('Browser.downloadProgress', (e) => this._onDownloadProgress(e));
      // The browser writes <guid>.crdownload and renames it to <guid> when done; we then give it
      // its real name. Nothing is buffered or copied, so there is no size limit beyond the disk.
      await s.send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: PARTIAL_DIR, eventsEnabled: true });
    } catch (err) {
      console.warn('[browser] download tracking unavailable:', err.message);
    }
    this._recoverPartialDownloads();
  }

  _journal(guid) {
    return path.join(PARTIAL_DIR, `${guid}.json`);
  }

  _newDownloadRecord({ id, suggested, url, source }) {
    const { filename, fullPath } = allocateUniqueDownloadPath(suggested || 'download.bin', this._reservedNames);
    this._reservedNames.add(filename.toLowerCase());
    const record = {
      id,
      filename,
      suggestedFilename: suggested || filename,
      savedPath: fullPath,
      url: String(url || '').slice(0, 1000),
      downloadUrl: `/api/browser/downloads/${encodeURIComponent(filename)}`,
      bytes: 0,
      totalBytes: 0,
      status: 'downloading',
      source,
      time: new Date().toISOString(),
    };
    this.downloads = this.downloads.filter((d) => d.id !== id);
    this.downloads.unshift(record);
    if (this.downloads.length > 200) this.downloads.pop();
    return record;
  }

  _emitDownloads(record, force = false) {
    const now = Date.now();
    if (!force && record && now - (record._emittedAt || 0) < 400) return;
    if (record) record._emittedAt = now;
    this._emit('downloads', { downloads: this.getDownloads(), latest: record ? this._publicDownload(record) : undefined });
  }

  _publicDownload(d) {
    const out = {};
    for (const [k, v] of Object.entries(d)) if (!k.startsWith('_')) out[k] = v;
    if (out.totalBytes) out.percent = Math.min(100, Math.round((out.bytes / out.totalBytes) * 100));
    return out;
  }

  _finishDownloadRecord(record, status, error = '') {
    record.status = status;
    if (error) record.error = error;
    this._reservedNames.delete(record.filename.toLowerCase());
    if (status === 'completed') {
      try {
        record.bytes = fs.statSync(record.savedPath).size;
      } catch {}
      if (!record.totalBytes) record.totalBytes = record.bytes;
    }
    this._updateCursor(
      {
        visible: true,
        action: 'download',
        label: status === 'completed' ? `다운로드 완료: ${record.filename}` : `다운로드 ${status === 'canceled' ? '취소' : '실패'}: ${record.filename}`,
        actor: 'ai',
      },
      { recordAction: true }
    );
    this._emitDownloads(record, true);
    for (const fn of [...this._downloadWaiters]) {
      try {
        fn(record);
      } catch {}
    }
  }

  _onDownloadBegin({ guid, url, suggestedFilename }) {
    const record = this._newDownloadRecord({ id: guid, suggested: suggestedFilename, url, source: 'browser' });
    record._partial = path.join(PARTIAL_DIR, guid);
    try {
      fs.writeFileSync(this._journal(guid), JSON.stringify({ guid, filename: record.filename, url: record.url, time: record.time }));
    } catch {}
    this._downloadsByGuid.set(guid, record);
    this._emitDownloads(record, true);
  }

  _onDownloadProgress({ guid, totalBytes, receivedBytes, state }) {
    const record = this._downloadsByGuid.get(guid);
    if (!record) return;
    if (state !== 'canceled' || receivedBytes) record.bytes = receivedBytes || 0;
    record.totalBytes = totalBytes || record.totalBytes || 0;
    if (state === 'inProgress') {
      // Stop before the disk fills: what is left to receive must fit, with 512 MB to spare.
      if (record.totalBytes && !record._diskChecked) {
        record._diskChecked = true;
        const need = record.totalBytes - record.bytes + 512 * 1024 * 1024;
        if (freeDiskBytes(DOWNLOADS_DIR) < need) {
          record._diskFull = true;
          this._browserSession?.send('Browser.cancelDownload', { guid }).catch(() => {});
        }
      }
      this._emitDownloads(record);
      return;
    }
    this._downloadsByGuid.delete(guid);
    const partial = path.join(PARTIAL_DIR, guid);
    if (state === 'completed') {
      try {
        fs.renameSync(partial, record.savedPath);
      } catch (err) {
        try {
          fs.copyFileSync(partial, record.savedPath);
          fs.rmSync(partial, { force: true });
        } catch {
          this._finishDownloadRecord(record, 'failed', `저장 실패: ${err.message}`);
          return;
        }
      }
      try {
        fs.rmSync(this._journal(guid), { force: true });
      } catch {}
      this._finishDownloadRecord(record, 'completed');
    } else {
      for (const f of [partial, `${partial}.crdownload`, this._journal(guid)]) {
        try {
          fs.rmSync(f, { force: true });
        } catch {}
      }
      this._finishDownloadRecord(
        record,
        record._diskFull ? 'failed' : record._userCanceled ? 'canceled' : 'failed',
        record._diskFull ? `디스크 공간 부족 (남은 공간 ${formatBytes(freeDiskBytes(DOWNLOADS_DIR))})` : record._userCanceled ? '' : '다운로드가 중단되었습니다'
      );
    }
  }

  // After a server restart the browser keeps downloading on its own: pick those up again.
  _recoverPartialDownloads() {
    let entries = [];
    try {
      entries = fs.readdirSync(PARTIAL_DIR).filter((f) => f.endsWith('.json'));
    } catch {
      return;
    }
    for (const j of entries) {
      let meta;
      try {
        meta = JSON.parse(fs.readFileSync(path.join(PARTIAL_DIR, j), 'utf8'));
      } catch {
        continue;
      }
      const guid = meta.guid;
      if (!guid) continue;
      const done = path.join(PARTIAL_DIR, guid);
      const inflight = `${done}.crdownload`;
      if (!fs.existsSync(done) && !fs.existsSync(inflight)) {
        try {
          fs.rmSync(path.join(PARTIAL_DIR, j), { force: true });
        } catch {}
        continue;
      }
      // Known from before the reconnect, or seen for the first time after a server restart. Either
      // way the new connection gets no events for it, so watch the file until it is finished.
      let record = this._downloadsByGuid.get(guid);
      if (!record) {
        record = this._newDownloadRecord({ id: guid, suggested: meta.filename, url: meta.url, source: 'browser' });
        this._downloadsByGuid.set(guid, record);
      }
      let lastSize = -1;
      let still = 0;
      const tick = () => {
        if (!this._downloadsByGuid.has(guid)) return; // live events took over
        if (fs.existsSync(done)) return this._onDownloadProgress({ guid, state: 'completed', receivedBytes: fs.statSync(done).size });
        let size = 0;
        try {
          size = fs.statSync(inflight).size;
        } catch {
          return this._onDownloadProgress({ guid, state: 'canceled' });
        }
        record.bytes = size;
        still = size === lastSize ? still + 1 : 0;
        lastSize = size;
        if (still > 60) return this._onDownloadProgress({ guid, state: 'canceled' }); // 2 minutes without progress
        this._emitDownloads(record);
        setTimeout(tick, 2000);
      };
      tick();
    }
  }

  async cancelDownload(idOrName) {
    const d = this.resolveDownloadedFile(idOrName, { any: true });
    if (d.status !== 'downloading') return this._publicDownload(d);
    d._userCanceled = true;
    if (d.source === 'browser') await this._browserSession?.send('Browser.cancelDownload', { guid: d.id }).catch(() => {});
    else d._cancel?.();
    return this._publicDownload(d);
  }

  // Wait for one download (or the newest) to finish. Returns the record (status may still be
  // 'downloading' when the wait timed out).
  async waitForDownload(idOrName, { timeoutMs = 600_000, signal } = {}) {
    const d = idOrName ? this.resolveDownloadedFile(idOrName, { any: true }) : this.downloads.find((x) => x.status === 'downloading');
    if (!d || d.status !== 'downloading') return d ? this._publicDownload(d) : null;
    await new Promise((resolve) => {
      let t = null;
      const done = (rec) => {
        if (rec && rec !== d) return;
        clearTimeout(t);
        this._downloadWaiters.delete(done);
        signal?.removeEventListener?.('abort', onAbort);
        resolve();
      };
      const onAbort = () => done();
      t = setTimeout(() => done(), Math.min(Math.max(1000, Number(timeoutMs) || 600_000), 6 * 3600_000));
      this._downloadWaiters.add(done);
      signal?.addEventListener?.('abort', onAbort, { once: true });
    });
    return this._publicDownload(d);
  }

  // Download a URL to the downloads folder, streaming to disk (no size limit, constant memory).
  // Uses the browser's own cookies, user agent and referrer, so logged-in files work. If a site
  // only serves the file to the browser itself (bot check, TLS), the browser downloads it instead.
  async downloadUrl(rawUrl, { filename = '', signal } = {}) {
    const page = await this._ensurePage();
    const base = /^https?:/.test(page.url()) ? page.url() : undefined;
    let url;
    try {
      url = new URL(String(rawUrl || '').trim(), base).href;
    } catch {
      throw new Error(`다운로드 주소를 읽을 수 없습니다: ${String(rawUrl).slice(0, 120)}`);
    }
    if (!/^https?:/.test(url)) throw new Error('http(s) 주소만 내려받을 수 있습니다.');
    const cookies = await this.context.cookies(url).catch(() => []);
    const ua = await page.evaluate(() => navigator.userAgent).catch(() => '');
    const headers = { accept: '*/*' };
    if (ua) headers['user-agent'] = ua;
    if (base) headers.referer = base;
    if (cookies.length) headers.cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    signal?.addEventListener?.('abort', onAbort, { once: true });
    let res = null;
    try {
      res = await fetch(url, { headers, redirect: 'follow', signal: ac.signal });
    } catch {}
    const type = res?.headers.get('content-type') || '';
    const named = filename || filenameFromDisposition(res?.headers.get('content-disposition'));
    const htmlInstead = /text\/html/i.test(type) && !/\.html?$/i.test(named || new URL(res?.url || url).pathname);
    if (!res || !res.ok || !res.body || htmlInstead) {
      signal?.removeEventListener?.('abort', onAbort);
      try {
        await res?.body?.cancel();
      } catch {}
      return this._downloadViaBrowser(url);
    }
    let suggested = named || decodeURIComponent(path.basename(new URL(res.url || url).pathname)) || 'download.bin';
    if (!path.extname(suggested) && /pdf/i.test(type)) suggested += '.pdf';
    const id = `dl_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const record = this._newDownloadRecord({ id, suggested, url, source: 'direct' });
    record.totalBytes = Number(res.headers.get('content-length')) || 0;
    if (record.totalBytes && freeDiskBytes(DOWNLOADS_DIR) < record.totalBytes + 512 * 1024 * 1024) {
      await res.body.cancel().catch(() => {});
      this._finishDownloadRecord(record, 'failed', `디스크 공간 부족: ${formatBytes(record.totalBytes)} 필요, ${formatBytes(freeDiskBytes(DOWNLOADS_DIR))} 남음`);
      return this._publicDownload(record);
    }
    record._cancel = () => ac.abort();
    const partial = path.join(PARTIAL_DIR, `${id}.part`);
    fs.mkdirSync(PARTIAL_DIR, { recursive: true });
    this._emitDownloads(record, true);
    const counter = new Transform({
      transform: (chunk, _enc, cb) => {
        record.bytes += chunk.length;
        this._emitDownloads(record);
        cb(null, chunk);
      },
    });
    pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(partial))
      .then(() => {
        fs.renameSync(partial, record.savedPath);
        this._finishDownloadRecord(record, 'completed');
      })
      .catch((err) => {
        try {
          fs.rmSync(partial, { force: true });
        } catch {}
        this._finishDownloadRecord(record, record._userCanceled ? 'canceled' : 'failed', record._userCanceled ? '' : err.message);
      })
      .finally(() => signal?.removeEventListener?.('abort', onAbort));
    return this._publicDownload(record);
  }

  // Let the browser itself fetch the URL in a background tab. Works for files the site only gives
  // to a real browser; a URL that renders as a page (HTML, a PDF in the viewer) is reported.
  async _downloadViaBrowser(url) {
    if (!this.own || !this._browserSession) throw new Error('이 주소는 브라우저를 통해서만 받을 수 있는데, 에이전트 브라우저가 아닙니다.');
    const before = new Set(this.downloads.map((d) => d.id));
    const previous = this.activePage; // opening a tab makes it the active one
    const tab = await this.context.newPage();
    try {
      await tab.goto(url, { waitUntil: 'commit', timeout: 30_000 }).catch(() => {});
      for (let i = 0; i < 20; i++) {
        const started = this.downloads.find((d) => !before.has(d.id));
        if (started) return this._publicDownload(started);
        await sleep(250);
      }
      const shown = tab.url();
      throw new Error(`이 주소는 파일이 아니라 페이지로 열립니다(${shown.slice(0, 120)}). browser_open으로 열어 내용을 보거나, 페이지의 다운로드 버튼을 browser_click으로 누르세요.`);
    } finally {
      if (this.activePage === tab && previous && !previous.isClosed()) {
        this.activePage = previous;
        this._ensureScreencast(true).catch(() => {});
      }
      await tab.close().catch(() => {});
      this._broadcastStatus();
    }
  }

  // ---------- File chooser (a page asked for files) ----------
  async fulfillFileChooser(files) {
    const fc = this.fileChooser;
    if (!fc || fc.page.isClosed()) {
      this.fileChooser = null;
      throw new Error('지금 파일을 기다리는 페이지가 없습니다. 업로드 단추를 먼저 누르세요.');
    }
    const list = fc.multiple ? files : files.slice(0, 1);
    await fc.chooser.setFiles(list);
    this.fileChooser = null;
    await sleep(300);
    await this._pushFallbackFrame(fc.page);
    const st = await this.getStatus();
    this._emit('status', st);
    return { ...st, uploadedFiles: list.map((f) => path.basename(f)) };
  }

  // ---------- Ad / tracker blocking (CDP Fetch + token-indexed filter engine) ----------
  _adblockStatus(page) {
    const info = adblockInfo();
    let host = '';
    try {
      host = page && !page.isClosed() ? new URL(page.url()).hostname.toLowerCase() : '';
    } catch {}
    const allowedHere = Boolean(host) && this.adblock.allowSites.some((s) => host === s || host.endsWith('.' + s));
    return {
      available: info.rules > 0,
      enabled: this.adblock.enabled,
      rules: info.rules,
      blockedOnPage: page ? this._adblockByPage.get(page) || 0 : 0,
      blockedTotal: this.adblockBlocked,
      site: host,
      allowedHere,
    };
  }

  _fetchHandler(session, page, frameSession) {
    let mainFrameId = null;
    if (!frameSession) {
      session.send('Page.getFrameTree').then((r) => (mainFrameId = r.frameTree.frame.id)).catch(() => {});
    }
    session.on('Fetch.requestPaused', (e) => {
      let rule = null;
      try {
        if (this.adblock.enabled) {
          const isMainFrame = !frameSession && (mainFrameId ? e.frameId === mainFrameId : e.resourceType === 'Document');
          rule = adblockDecision({ url: e.request.url, resourceType: e.resourceType, pageUrl: page.url(), isMainFrame, allowSites: this.adblock.allowSites });
        }
      } catch {}
      if (rule) {
        this.adblockBlocked += 1;
        this._adblockByPage.set(page, (this._adblockByPage.get(page) || 0) + 1);
        this._scheduleAdblockStatus();
        session.send('Fetch.failRequest', { requestId: e.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
      } else {
        session.send('Fetch.continueRequest', { requestId: e.requestId }).catch(() => {});
      }
    });
    return session.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  }

  _attachAdblock(page) {
    // Frame events can still arrive after disconnect() has cleared this.context
    const context = this.context;
    if (!adblockInfo().rules || !this.adblock.enabled || !context) return;
    context
      .newCDPSession(page)
      .then((s) => this._fetchHandler(s, page, false))
      .catch(() => {});
    // Cross-site iframes run in their own process: their requests need their own session.
    const hookFrame = (frame) => {
      if (frame === page.mainFrame() || frame.isDetached() || this.context !== context) return;
      context
        .newCDPSession(frame)
        .then((s) => {
          const prev = this._frameSessions.get(frame);
          if (prev) prev.detach().catch(() => {});
          this._frameSessions.set(frame, s);
          return this._fetchHandler(s, page, true);
        })
        .catch(() => {}); // same-process frame: covered by the page session
    };
    page.on('frameattached', hookFrame);
    page.on('framenavigated', hookFrame);
    page.on('framedetached', (f) => {
      const prev = this._frameSessions.get(f);
      if (prev) prev.detach().catch(() => {});
      this._frameSessions.delete(f);
    });
    page.on('framenavigated', (f) => {
      if (f === page.mainFrame()) this._adblockByPage.set(page, 0);
    });
  }

  // Push the new count to the panel at most every 700 ms, not once per blocked request.
  _scheduleAdblockStatus() {
    if (this._adblockStatusTimer) return;
    this._adblockStatusTimer = setTimeout(() => {
      this._adblockStatusTimer = null;
      if (this.subscribers.size > 0) this._broadcastStatus();
    }, 700);
  }

  // Turn blocking on/off, or exempt / re-include one site (saved in settings by the caller).
  setAdblock({ enabled, allowSites } = {}) {
    if (typeof enabled === 'boolean') this.adblock.enabled = enabled;
    if (Array.isArray(allowSites)) this.adblock.allowSites = allowSites.map((x) => String(x).toLowerCase());
    this._broadcastStatus();
    return this._adblockStatus(this.activePage);
  }

  // ---------- Human handoff (verification pages and user-only steps) ----------
  // Probe one page: a hit, null (clean) or 'unknown' (no page, closed, or the probe failed, e.g.
  // mid-navigation). 'unknown' never counts as passed.
  async _probe(page) {
    if (!page || page.isClosed()) return 'unknown';
    try {
      return (await page.evaluate(CHALLENGE_PROBE)) || null;
    } catch {
      return 'unknown';
    }
  }

  async detectChallenge(page = this.activePage) {
    const r = await this._probe(page);
    return r === 'unknown' ? null : r;
  }

  async _settle(page, ms = 3000) {
    if (!page || page.isClosed()) return;
    await page.waitForLoadState('domcontentloaded', { timeout: ms }).catch(() => {});
  }

  // Probe twice, one second apart: a clean page right after "Verify" may be a reload that serves
  // another challenge.
  async _cleanTwice(page) {
    if ((await this._probe(page)) !== null) return false;
    await sleep(1000);
    await this._settle(page, 2000);
    return (await this._probe(page)) === null;
  }

  _finishHandoff(reason) {
    this._lastHandoffEnd = reason;
    const had = this.handoff;
    const waiters = [...this._handoffResolvers];
    this._handoffResolvers.clear();
    this.handoff = null;
    this._handoffPage = null;
    for (const fn of waiters) {
      try {
        fn(reason);
      } catch {}
    }
    if (had) this._broadcastStatus();
  }

  async _recordChallenge(page, hit) {
    if (this.handoff?.kind === 'user') return this.handoff;
    if (this.handoff && this._handoffPage === page && this.handoff.kind === hit.kind) return this.handoff;
    let title = '';
    try {
      title = await page.title();
    } catch {}
    this._setVisibleDomHudHidden(page, true).catch(() => {});
    this._surfaceForHandoff(page);
    this.handoff = {
      id: crypto.randomUUID(),
      kind: hit.kind,
      reason: hit.kind === 'cloudflare' ? 'Cloudflare 사람 확인' : `${hit.kind} 사람 확인`,
      url: page.url(),
      title,
      since: new Date().toISOString(),
    };
    this._handoffPage = page;
    this._broadcastStatus();
    try {
      this.onHandoff?.(this.handoff);
    } catch {}
    return this.handoff;
  }

  // A handoff needs a painting page: in the agent's own window, undo a minimize and bring the tab
  // to the front. Never done in the user's browser.
  async _surfaceForHandoff(page) {
    if (!this.own || !page || page.isClosed()) return;
    try {
      const s = await this.context.newCDPSession(page);
      const { windowId, bounds } = await s.send('Browser.getWindowForTarget');
      if (bounds?.windowState === 'minimized') await s.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
      await s.detach().catch(() => {});
    } catch {}
    await page.bringToFront().catch(() => {});
    this._ensureScreencast(true).catch(() => {});
  }

  _noteNonBlocking(hit) {
    this.embeddedCaptcha = hit && !hit.blocking && !hit.blocked ? hit : null;
    this.blockedPage = hit?.blocked ? hit : null;
  }

  // After a navigation or action: give a verification page a few seconds to clear on its own (a
  // normal browser often passes Cloudflare's managed check without input), then hand it to the
  // user. Never touches the widget. Returns the open handoff or null.
  async checkHandoff({ settleMs = 8000 } = {}) {
    const page = this.activePage;
    if (!page || page.isClosed()) return this.handoff;
    await this._settle(page);
    let hit = await this._probe(page);
    const deadline = Date.now() + Math.max(0, settleMs);
    while ((hit === 'unknown' || hit?.blocking) && Date.now() < deadline) {
      await sleep(1000);
      await this._settle(page, 2000);
      hit = await this._probe(page);
    }
    if (hit === 'unknown') return this.handoff;
    this._noteNonBlocking(hit);
    if (hit?.blocking) return this._recordChallenge(page, hit);
    if (this.handoff && this.handoff.kind !== 'user' && this._handoffPage === page && (await this._cleanTwice(page))) {
      this._finishHandoff('passed');
    }
    return this.handoff;
  }

  // Before every page-acting agent tool. Returns the handoff that forbids acting now, or null.
  async guardBeforeAction() {
    if (this.handoff?.kind === 'user') return this.handoff;
    if (!this._isConnected() || !this.activePage || this.activePage.isClosed()) return null;
    const page = this.activePage;
    let hit = await this._probe(page);
    if (hit === 'unknown') {
      await this._settle(page);
      hit = await this._probe(page);
    }
    if (hit === 'unknown') return this._handoffPage === page ? this.handoff : null;
    this._noteNonBlocking(hit);
    if (hit?.blocking) return this._recordChallenge(page, hit);
    if (this.handoff && this._handoffPage === page) {
      if (await this._cleanTwice(page)) this._finishHandoff('passed');
      else return this.handoff;
    }
    return null;
  }

  // Explicit request from the agent (login, 2FA code, payment: anything only the user may do).
  async requestHandoff(reason = '') {
    if (this.handoff) return this.handoff;
    let url = '';
    let title = '';
    try {
      url = this.activePage?.url() || '';
      title = (await this.activePage?.title()) || '';
    } catch {}
    if (this.activePage) this._setVisibleDomHudHidden(this.activePage, true).catch(() => {});
    this._surfaceForHandoff(this.activePage);
    this.handoff = {
      id: crypto.randomUUID(),
      kind: 'user',
      reason: String(reason || '사용자 확인 필요').slice(0, 200),
      url,
      title,
      since: new Date().toISOString(),
    };
    this._handoffPage = this.activePage || null;
    this._broadcastStatus();
    try {
      this.onHandoff?.(this.handoff);
    } catch {}
    return this.handoff;
  }

  // The user asked the waiting agent for more time (panel button): +5 minutes, at most 15 from now.
  extendHandoff() {
    if (this._extendHandoffWait) this._extendHandoffWait(300_000);
    return this.getStatus();
  }

  // The user pressed 완료 in the panel. A requested step ends; a verification page ends only when
  // the page itself is no longer a verification page.
  async resolveHandoff() {
    const h = this.handoff;
    if (!h) return this.getStatus();
    if (h.kind === 'user') {
      this._finishHandoff('user-done');
      return this.getStatus();
    }
    const page = this._handoffPage;
    if (!page || page.isClosed()) {
      this._finishHandoff('closed');
      return this.getStatus();
    }
    if (await this._cleanTwice(page)) this._finishHandoff('passed');
    const st = await this.getStatus();
    return { ...st, handoffStillBlocking: Boolean(this.handoff) };
  }

  // Wait for the user. Returns { cleared, reason, handoff, status } with reason:
  //  'passed'       the verification page is gone (two clean probes)
  //  'user-done'    the user pressed 완료 (requested steps)
  //  'closed'       the verification tab was closed
  //  'disconnected' the browser went away
  //  'withdrawn' | 'timeout' | 'aborted'
  // A requested ('user') step that ends without 완료 is withdrawn, so it cannot block later runs.
  async waitForHandoff({ timeoutMs = 300_000, signal } = {}) {
    let deadline = Date.now() + Math.min(Math.max(5_000, Number(timeoutMs) || 300_000), 900_000);
    const mine = this.handoff;
    let reason = mine ? null : 'passed';
    const showDeadline = () => {
      if (this.handoff === mine && mine) {
        mine.waitUntil = new Date(deadline).toISOString();
        this._broadcastStatus();
      }
    };
    this._extendHandoffWait = (ms) => {
      deadline = Math.min(deadline + ms, Date.now() + 900_000);
      showDeadline();
    };
    showDeadline();
    let clean = 0;
    while (!reason) {
      if (this.handoff !== mine) {
        reason = this._lastHandoffEnd || 'passed';
        break;
      }
      if (signal?.aborted) {
        reason = 'aborted';
        break;
      }
      if (Date.now() >= deadline) {
        reason = 'timeout';
        break;
      }
      if (mine.kind !== 'user') {
        const page = this._handoffPage;
        if (!page || page.isClosed()) {
          this._finishHandoff('closed');
          reason = 'closed';
          break;
        }
        const hit = await this._probe(page);
        clean = hit === null ? clean + 1 : 0;
        if (clean >= 2) {
          this._finishHandoff('passed');
          reason = 'passed';
          break;
        }
      }
      const ended = await new Promise((resolve) => {
        let t = null;
        const done = (why) => {
          clearTimeout(t);
          this._handoffResolvers.delete(done);
          signal?.removeEventListener?.('abort', onAbort);
          resolve(why || null);
        };
        const onAbort = () => done('aborted');
        t = setTimeout(() => done(null), clean ? 1000 : 1500);
        this._handoffResolvers.add(done);
        signal?.addEventListener?.('abort', onAbort, { once: true });
      });
      if (ended) reason = ended;
    }
    this._extendHandoffWait = null;
    if (mine && this.handoff === mine) {
      delete mine.waitUntil;
      this._broadcastStatus();
    }
    if (mine?.kind === 'user' && this.handoff === mine && reason !== 'user-done') this._finishHandoff('withdrawn');
    return { cleared: reason === 'passed' || reason === 'user-done', reason, handoff: this.handoff, status: await this.getStatus() };
  }

  // Refuse agent pointer actions that land on a CAPTCHA / verification widget.
  async _refuseCaptchaPoint(page, x, y, actor) {
    if (actor !== 'ai' || !page || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const hit = await page
      .evaluate(
        ([px, py]) => {
          const el = document.elementFromPoint(px, py);
          if (!el) return null;
          const box = el.closest('.cf-turnstile, .g-recaptcha, .h-captcha, #challenge-stage, #challenge-form, #turnstile-wrapper');
          if (box) return box.id || String(box.className || 'captcha');
          const src = el.tagName === 'IFRAME' ? String(el.src || '') : '';
          if (/challenges\.cloudflare\.com|google\.com\/recaptcha|recaptcha\.net|hcaptcha\.com/.test(src)) return src.slice(0, 80);
          return null;
        },
        [x, y]
      )
      .catch(() => null);
    if (hit) {
      throw new Error(
        'Refused: that point is a CAPTCHA / human-verification widget. Never click, hover, type into or drag it. Tell the user and call browser_wait_for_user.'
      );
    }
  }

  async getStatus() {
    const ctx = this.context;
    const connected = Boolean(ctx) && this._isConnected();
    const downloadCount = this.downloads.filter((d) => d.status === 'completed').length;
    if (!connected || !this.context) {
      return {
        connected: false,
        mode: null,
        cdpUrl: String(this.cdpUrl || '').replace(/\/devtools\/browser\/.*/, ''),
        headless: this.headless,
        executablePath: this.executablePath,
        url: '',
        title: '',
        viewport: this.viewport,
        tabs: [],
        consoleErrorCount: 0,
        networkErrorCount: 0,
        downloadCount,
        dialogCount: this.dialogs.length,
        dialogPolicy: { ...this.dialogPolicy },
        handoff: this.handoff ? { ...this.handoff } : null,
        agentEngine: this.agentEngine,
        adblock: this._adblockStatus(null),
        fileChooser: null,
        screencastActive: false,
        domCursorVisible: false,
        cursor: { ...this.cursor },
        recentActions: [...this.recentActions.slice(-10)],
      };
    }

    let pages = [];
    try {
      pages = this._tabs();
    } catch {
      this._resetState();
      return this.getStatus();
    }
    if (!this.activePage || this.activePage.isClosed() || isBrowserUiPage(this.activePage)) {
      this.activePage = pages[0] || null;
    }

    const tabs = await Promise.all(
      pages.map(async (p, index) => {
        let title = '';
        try {
          title = await p.title();
        } catch {}
        return {
          index,
          title: title || p.url() || 'New Tab',
          url: p.url(),
          active: p === this.activePage,
        };
      })
    );

    let title = '';
    let url = '';
    let vp = this.viewport;
    if (this.activePage) {
      url = this.activePage.url();
      try {
        title = await this.activePage.title();
      } catch {}
      const pageVp = this.activePage.viewportSize();
      if (pageVp) vp = pageVp;
    }

    const consoleErrorCount = this.consoleLogs.filter((l) => l.type === 'error' || l.type === 'pageerror').length;
    return {
      connected: true,
      mode: this.mode,
      cdpUrl: String(this.cdpUrl || '').replace(/\/devtools\/browser\/.*/, ''),
      headless: this.headless,
      executablePath: this.executablePath,
      url,
      title,
      viewport: vp,
      tabs,
      consoleErrorCount,
      networkErrorCount: this.networkErrors.length,
      downloadCount,
      dialogCount: this.dialogs.length,
      dialogPolicy: { ...this.dialogPolicy },
      handoff: this.handoff ? { ...this.handoff } : null,
      agentEngine: this.agentEngine,
      adblock: this._adblockStatus(this.activePage),
      fileChooser: this.fileChooser
        ? { multiple: this.fileChooser.multiple, accept: this.fileChooser.accept, since: this.fileChooser.since }
        : null,
      screencastActive: this.screencastActive,
      domCursorVisible: !this.headless,
      cursor: { ...this.cursor },
      recentActions: [...this.recentActions.slice(-10)],
    };
  }

  // Smooth real-time pointer glide (cubic ease-out arc + real Playwright mouse.move for CSS :hover)
  async _animatePointerTo(page, targetX, targetY, { rect = null, label = '', action = 'move', actor = 'ai' } = {}) {
    const vp = page.viewportSize() || this.viewport;
    const tx = Math.max(2, Math.min((vp.width || 1280) - 2, Math.round(Number(targetX))));
    const ty = Math.max(2, Math.min((vp.height || 800) - 2, Math.round(Number(targetY))));

    if (actor === 'user') {
      this._updateCursor({ x: tx, y: ty, visible: true, action, label, actor, rect });
      await page.mouse.move(tx, ty).catch(() => {});
      return { x: tx, y: ty };
    }

    const sx = this.cursor.visible ? this.cursor.x : Math.round((vp.width || 1280) * 0.5);
    const sy = this.cursor.visible ? this.cursor.y : Math.round((vp.height || 800) * 0.5);
    const dist = Math.hypot(tx - sx, ty - sy);
    const steps = dist < 12 ? 2 : Math.min(12, Math.max(5, Math.round(dist / 70)));

    const arcOffset = Math.min(28, dist * 0.08) * (tx >= sx ? -1 : 1);
    const mx = (sx + tx) / 2;
    const my = (sy + ty) / 2 + arcOffset;

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ease = 1 - Math.pow(1 - t, 3);
      const oneMinus = 1 - ease;
      const cx = Math.round(oneMinus * oneMinus * sx + 2 * oneMinus * ease * mx + ease * ease * tx);
      const cy = Math.round(oneMinus * oneMinus * sy + 2 * oneMinus * ease * my + ease * ease * ty);
      this._updateCursor({
        x: cx,
        y: cy,
        visible: true,
        action: i === steps ? action : 'move',
        label,
        actor,
        rect: i >= Math.ceil(steps * 0.5) ? rect : null,
      });
      await page.mouse.move(cx, cy).catch(() => {});
      await sleep(dist < 12 ? 12 : 20);
    }

    return { x: tx, y: ty };
  }

  // Deep Shadow DOM + same-origin iframe ref metadata resolver
  async _resolveRefInfo(page, ref) {
    const meta = await page.evaluate((r) => {
      const entry = window.__veniceRefs?.[r];
      if (!entry || !entry.el || !entry.el.isConnected) return null;
      const el = entry.el;
      try {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch {}
      // Recompute live offset if inside iframe(s)
      let ox = 0;
      let oy = 0;
      let win = el.ownerDocument?.defaultView;
      while (win && win !== window) {
        const frameEl = win.frameElement;
        if (!frameEl) break;
        const fr = frameEl.getBoundingClientRect();
        ox += fr.left;
        oy += fr.top;
        win = win.parent;
      }
      const rect = el.getBoundingClientRect();
      const tag = el.tagName.toLowerCase();
      const lbl = (
        el.getAttribute('aria-label') ||
        el.innerText ||
        el.getAttribute('placeholder') ||
        el.getAttribute('title') ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 32);
      return {
        inIframe: Boolean(entry.inIframe),
        inShadow: Boolean(entry.inShadow),
        tag,
        desc: lbl ? `[${tag}] ${lbl}` : `<${tag}>`,
        box: {
          x: Math.round(ox + rect.left),
          y: Math.round(oy + rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        },
      };
    }, Number(ref));

    if (!meta) {
      throw new Error(`Element ref [${ref}] not found or detached. Run browser_snapshot again to refresh refs.`);
    }

    let elHandle = null;
    if (!meta.inIframe) {
      const handle = await page.evaluateHandle((r) => window.__veniceRefs?.[r]?.el || null, Number(ref));
      elHandle = handle.asElement();
      if (!elHandle) await handle.dispose().catch(() => {});
    }
    return { ...meta, el: elHandle, ref: Number(ref) };
  }

  async _resolveTargetGeometry(page, { ref, selector, text, x, y }) {
    if (ref !== undefined && ref !== null) {
      const info = await this._resolveRefInfo(page, ref);
      return {
        el: info.el,
        inIframe: info.inIframe,
        inShadow: info.inShadow,
        ref: info.ref,
        box: info.box,
        label: `[${ref}] ${info.desc}${info.inIframe ? ' (iframe)' : info.inShadow ? ' (shadow)' : ''}`,
      };
    }
    if (selector) {
      const loc = page.locator(selector).first();
      await loc.scrollIntoViewIfNeeded().catch(() => {});
      const box = await loc.boundingBox().catch(() => null);
      return { loc, box, label: selector.slice(0, 36) };
    }
    if (text) {
      const loc = page.getByText(text, { exact: false }).first();
      await loc.scrollIntoViewIfNeeded().catch(() => {});
      const box = await loc.boundingBox().catch(() => null);
      return { loc, box, label: `"${String(text).slice(0, 32)}"` };
    }
    if (x !== undefined && y !== undefined) {
      const nx = Number(x);
      const ny = Number(y);
      return {
        box: { x: nx - 12, y: ny - 12, width: 24, height: 24 },
        point: { x: nx, y: ny },
        label: `(${Math.round(nx)}, ${Math.round(ny)})`,
      };
    }
    throw new Error('Provide ref, selector, text, or x/y coordinates.');
  }

  async openUrl(rawUrl, waitMs = 600, { actor = 'ai' } = {}) {
    const page = await this._ensurePage();
    let url = String(rawUrl || '').trim();
    if (!url) throw new Error('URL is required.');
    if (!/^(?:[a-zA-Z][a-zA-Z0-9+.-]*:\/\/|about:|data:|blob:)/i.test(url)) {
      url = /^localhost|^127\.0\.0\.1|^192\.168\.|^10\.|^100\./.test(url) ? `http://${url}` : `https://${url}`;
    }
    this._updateCursor(
      {
        visible: true,
        action: 'navigate',
        label: `이동: ${url.slice(0, 42)}`,
        actor,
        rect: null,
      },
      { recordAction: true }
    );
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    if (waitMs > 0) await sleep(Math.min(5000, waitMs));
    await this._ensureScreencast();
    await this._pushFallbackFrame(page);
    const st = await this.getStatus();
    this._emit('status', st);
    return st;
  }

  async goBack({ actor = 'user' } = {}) {
    const page = await this._ensurePage();
    this._updateCursor({ action: 'navigate', label: '뒤로가기', actor, rect: null }, { recordAction: true });
    await page.goBack({ waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
    await this._pushFallbackFrame(page);
    const st = await this.getStatus();
    this._emit('status', st);
    return st;
  }

  async goForward({ actor = 'user' } = {}) {
    const page = await this._ensurePage();
    this._updateCursor({ action: 'navigate', label: '앞으로가기', actor, rect: null }, { recordAction: true });
    await page.goForward({ waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
    await this._pushFallbackFrame(page);
    const st = await this.getStatus();
    this._emit('status', st);
    return st;
  }

  async reload({ actor = 'user' } = {}) {
    const page = await this._ensurePage();
    this._updateCursor({ action: 'navigate', label: '새로고침', actor, rect: null }, { recordAction: true });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 20_000 });
    await this._pushFallbackFrame(page);
    const st = await this.getStatus();
    this._emit('status', st);
    return st;
  }

  async setViewport(width = 1280, height = 800) {
    const w = Math.min(2560, Math.max(320, Number(width) || 1280));
    const h = Math.min(1600, Math.max(480, Number(height) || 800));
    this.viewport = { width: w, height: h };
    const page = await this._ensurePage();
    await page.setViewportSize(this.viewport);
    await this._ensureScreencast(true);
    const st = await this.getStatus();
    this._emit('status', st);
    return st;
  }

  async manageTabs(action = 'list', { index, url } = {}) {
    await this._ensurePage();
    const pages = this._tabs();

    if (action === 'new') {
      const p = await this.context.newPage();
      this._attachPageListeners(p);
      this.activePage = p;
      if (this.own) await p.bringToFront().catch(() => {});
      if (url) {
        await this.openUrl(url, 400);
      } else {
        await this._ensureScreencast(true);
      }
    } else if (action === 'switch') {
      const idx = Number(index);
      if (Number.isInteger(idx) && pages[idx]) {
        this.activePage = pages[idx];
        await this.activePage.bringToFront().catch(() => {});
        await this._ensureScreencast(true);
      }
    } else if (action === 'close') {
      const idx = index !== undefined ? Number(index) : pages.indexOf(this.activePage);
      if (Number.isInteger(idx) && pages[idx]) {
        await pages[idx].close().catch(() => {});
        const remaining = this._tabs();
        this.activePage = remaining[Math.max(0, idx - 1)] || remaining[0] || (await this.context.newPage());
        this._attachPageListeners(this.activePage);
        await this._ensureScreencast(true);
      }
    }
    const st = await this.getStatus();
    this._emit('status', st);
    return st;
  }

  // Deep DOM + open Shadow DOM + same-origin iframe interactive element snapshot
  async getDomSnapshot({ maxElements = 80, includeText = true } = {}) {
    const page = await this._ensurePage();
    const snap = await page.evaluate(
      ({ maxEl, withText }) => {
        const INTERACTIVE_SEL =
          'a[href], button, input, textarea, select, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"], [contenteditable="true"], summary';
        const refMap = {};
        const elements = [];
        const textChunks = [];
        const seen = new WeakSet();
        let ref = 1;

        function walkRoot(rootNode, ox, oy, inShadow, inIframe, depth) {
          if (!rootNode || depth > 5 || elements.length >= maxEl) return;
          const ownerWin = rootNode.ownerDocument?.defaultView || (rootNode.defaultView ? rootNode.defaultView : window);
          const allNodes = rootNode.querySelectorAll ? rootNode.querySelectorAll('*') : [];

          for (const el of allNodes) {
            if (elements.length >= maxEl) break;
            if (seen.has(el)) continue;
            seen.add(el);

            if (el.id === '__venice_ai_hud__' || el.id === '__venice_som_overlay__') continue;
            if (el.closest?.('#__venice_ai_hud__, #__venice_som_overlay__')) continue;

            const style = ownerWin.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;

            const tag = el.tagName.toLowerCase();

            // Check if interactive
            let isInteractive = false;
            try {
              isInteractive = el.matches(INTERACTIVE_SEL);
            } catch {}

            if (isInteractive) {
              const rect = el.getBoundingClientRect();
              const topLeft = ox + rect.left;
              const topTop = oy + rect.top;
              const topRight = ox + rect.right;
              const topBottom = oy + rect.bottom;

              if (
                rect.width >= 2 &&
                rect.height >= 2 &&
                topBottom >= 0 &&
                topTop <= window.innerHeight + 120 &&
                topRight >= 0 &&
                topLeft <= window.innerWidth + 40
              ) {
                const role = el.getAttribute('role') || '';
                const type = el.getAttribute('type') || '';
                const aria = el.getAttribute('aria-label') || '';
                const placeholder = el.getAttribute('placeholder') || '';
                const href = tag === 'a' ? el.getAttribute('href') || '' : '';
                const val =
                  tag === 'input' || tag === 'textarea' || tag === 'select'
                    ? type === 'password'
                      ? '***'
                      : String(el.value || '').slice(0, 80)
                    : '';
                const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 100);
                const label = aria || text || placeholder || el.getAttribute('title') || el.getAttribute('name') || '';

                refMap[ref] = { el, offsetX: ox, offsetY: oy, inShadow, inIframe };
                elements.push({
                  ref,
                  tag,
                  role: role || undefined,
                  type: type || undefined,
                  label: label || undefined,
                  value: val || undefined,
                  href: href ? href.slice(0, 120) : undefined,
                  inShadow: inShadow || undefined,
                  inIframe: inIframe || undefined,
                  x: Math.round(topLeft + rect.width / 2),
                  y: Math.round(topTop + rect.height / 2),
                  width: Math.round(rect.width),
                  height: Math.round(rect.height),
                });
                ref++;
              }
            }

            // Recurse into open Shadow DOM
            if (el.shadowRoot) {
              walkRoot(el.shadowRoot, ox, oy, true, inIframe, depth + 1);
            }

            // Recurse into accessible same-origin iframes
            if (tag === 'iframe') {
              try {
                const childDoc = el.contentDocument;
                if (childDoc && childDoc.body) {
                  const ir = el.getBoundingClientRect();
                  if (ir.width > 4 && ir.height > 4) {
                    if (withText) {
                      const iframeTxt = (childDoc.body.innerText || '').trim().slice(0, 1200);
                      if (iframeTxt) textChunks.push(`[iframe]: ${iframeTxt}`);
                    }
                    walkRoot(childDoc, ox + ir.left, oy + ir.top, inShadow, true, depth + 1);
                  }
                }
              } catch {
                // Cross-origin iframe (inaccessible by browser security model)
              }
            }
          }
        }

        walkRoot(document, 0, 0, false, false, 0);
        window.__veniceRefs = refMap;

        const mainText = withText
          ? (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 5200)
          : '';
        const combinedText = [mainText, ...textChunks].filter(Boolean).join('\n\n').slice(0, 6200);

        return {
          url: window.location.href,
          title: document.title,
          scrollY: Math.round(window.scrollY),
          scrollHeight: document.documentElement.scrollHeight,
          innerHeight: window.innerHeight,
          elements,
          text: combinedText,
        };
      },
      { maxEl: maxElements, withText: includeText }
    );
    return snap;
  }

  async hover({ ref, selector, text, x, y, actor = 'ai' } = {}) {
    const page = await this._ensurePage();
    const target = await this._resolveTargetGeometry(page, { ref, selector, text, x, y });
    try {
      const cx = target.point ? target.point.x : target.box ? target.box.x + target.box.width / 2 : this.cursor.x;
      const cy = target.point ? target.point.y : target.box ? target.box.y + target.box.height / 2 : this.cursor.y;
      await this._refuseCaptchaPoint(page, cx, cy, actor);
      await this._animatePointerTo(page, cx, cy, {
        rect: target.box,
        label: `Hover ${target.label}`,
        action: 'hover',
        actor,
      });
      this._updateCursor(
        {
          x: cx,
          y: cy,
          visible: true,
          action: 'hover',
          label: `Hover ${target.label}`,
          actor,
          rect: target.box,
        },
        { recordAction: true }
      );
      if (target.el) await target.el.hover({ timeout: 8000 }).catch(() => {});
      else if (target.loc) await target.loc.hover({ timeout: 8000 }).catch(() => {});
      else await page.mouse.move(cx, cy).catch(() => {});
      await sleep(220);
      await this._pushFallbackFrame(page);
      const st = await this.getStatus();
      this._emit('status', st);
      return st;
    } finally {
      if (target.el) await target.el.dispose().catch(() => {});
    }
  }

  async click({ ref, selector, text, x, y, button = 'left', doubleClick = false, actor = 'ai' } = {}) {
    const page = await this._ensurePage({ autoConnect: actor !== 'user' });
    if (!page) return this.getStatus();
    const target = await this._resolveTargetGeometry(page, { ref, selector, text, x, y });
    try {
      const cx = target.point ? target.point.x : target.box ? target.box.x + target.box.width / 2 : this.cursor.x;
      const cy = target.point ? target.point.y : target.box ? target.box.y + target.box.height / 2 : this.cursor.y;
      const actionVerb = doubleClick ? '더블클릭' : '클릭';
      await this._refuseCaptchaPoint(page, cx, cy, actor);

      await this._animatePointerTo(page, cx, cy, {
        rect: target.box,
        label: `${actionVerb} ${target.label}`,
        action: doubleClick ? 'dblclick' : 'click',
        actor,
      });

      this._updateCursor(
        {
          x: cx,
          y: cy,
          visible: true,
          action: doubleClick ? 'dblclick' : 'click',
          label: `${actionVerb} ${target.label}`,
          actor,
          rect: target.box,
          clickPulseId: ++this.clickPulseSeq,
        },
        { recordAction: true }
      );

      if (target.el && !target.inIframe) {
        if (doubleClick) await target.el.dblclick({ button, timeout: 10_000 });
        else await target.el.click({ button, timeout: 10_000 });
      } else if (target.loc) {
        if (doubleClick) await target.loc.dblclick({ button, timeout: 10_000 });
        else await target.loc.click({ button, timeout: 10_000 });
      } else {
        // Coordinate click cleanly handles both x/y clicks AND same-origin iframe elements
        if (doubleClick) await page.mouse.dblclick(cx, cy, { button });
        else await page.mouse.click(cx, cy, { button });
      }

      await sleep(320);
      await this._pushFallbackFrame(page);
      const st = await this.getStatus();
      this._emit('status', st);
      return st;
    } finally {
      if (target.el) await target.el.dispose().catch(() => {});
    }
  }

  async type({ ref, selector, text = '', clear = false, pressEnter = false, actor = 'ai' } = {}) {
    const page = await this._ensurePage({ autoConnect: actor !== 'user' });
    if (!page) return this.getStatus();
    // What the user types through the panel (passwords, 2FA codes, card numbers) is never echoed:
    // not in labels, the action log, the status stream or the page HUD.
    const previewText = actor === 'user' ? `${String(text).length}자` : `"${String(text).slice(0, 26)}"`;

    if (ref !== undefined && ref !== null) {
      const target = await this._resolveTargetGeometry(page, { ref });
      try {
        const cx = target.box ? target.box.x + target.box.width / 2 : this.cursor.x;
        const cy = target.box ? target.box.y + target.box.height / 2 : this.cursor.y;
        await this._animatePointerTo(page, cx, cy, {
          rect: target.box,
          label: `입력 ${target.label}`,
          action: 'type',
          actor,
        });
        this._updateCursor(
          {
            x: cx,
            y: cy,
            visible: true,
            action: 'type',
            label: `입력 ${previewText}`,
            actor,
            rect: target.box,
            clickPulseId: ++this.clickPulseSeq,
          },
          { recordAction: true }
        );
        if (target.el && !target.inIframe) {
          await target.el.click({ timeout: 8000 }).catch(() => {});
        } else {
          await page.mouse.click(cx, cy);
        }
        if (clear) {
          await page.keyboard.press('Control+a');
          await page.keyboard.press('Backspace');
        }
        if (target.el && !target.inIframe) {
          await target.el.type(String(text), { delay: actor === 'ai' ? 20 : 8 });
        } else {
          await page.keyboard.type(String(text), { delay: actor === 'ai' ? 20 : 8 });
        }
      } finally {
        if (target.el) await target.el.dispose().catch(() => {});
      }
    } else if (selector) {
      const target = await this._resolveTargetGeometry(page, { selector });
      const cx = target.box ? target.box.x + target.box.width / 2 : this.cursor.x;
      const cy = target.box ? target.box.y + target.box.height / 2 : this.cursor.y;
      await this._animatePointerTo(page, cx, cy, {
        rect: target.box,
        label: `입력 ${target.label}`,
        action: 'type',
        actor,
      });
      this._updateCursor(
        {
          x: cx,
          y: cy,
          visible: true,
          action: 'type',
          label: `입력 ${previewText}`,
          actor,
          rect: target.box,
          clickPulseId: ++this.clickPulseSeq,
        },
        { recordAction: true }
      );
      await target.loc.click({ timeout: 8000 }).catch(() => {});
      if (clear) {
        await page.keyboard.press('Control+a');
        await page.keyboard.press('Backspace');
      }
      await page.keyboard.type(String(text), { delay: actor === 'ai' ? 20 : 8 });
    } else {
      this._updateCursor(
        {
          visible: true,
          action: 'type',
          label: `입력 ${previewText}`,
          actor,
        },
        { recordAction: true }
      );
      if (clear) {
        await page.keyboard.press('Control+a');
        await page.keyboard.press('Backspace');
      }
      await page.keyboard.type(String(text), { delay: actor === 'ai' ? 20 : 8 });
    }

    if (pressEnter) {
      await page.keyboard.press('Enter');
      await sleep(420);
    } else {
      await sleep(150);
    }
    await this._pushFallbackFrame(page);
    const st = await this.getStatus();
    this._emit('status', st);
    return st;
  }

  async selectOption({ ref, selector, value, label, index, actor = 'ai' } = {}) {
    const page = await this._ensurePage();
    const target = await this._resolveTargetGeometry(page, { ref, selector });
    try {
      const cx = target.box ? target.box.x + target.box.width / 2 : this.cursor.x;
      const cy = target.box ? target.box.y + target.box.height / 2 : this.cursor.y;
      const chosenDesc = label ?? value ?? (index !== undefined ? `#${index}` : '');

      await this._animatePointerTo(page, cx, cy, {
        rect: target.box,
        label: `선택 ${chosenDesc}`,
        action: 'select',
        actor,
      });
      this._updateCursor(
        {
          x: cx,
          y: cy,
          visible: true,
          action: 'select',
          label: `선택 "${chosenDesc}"`,
          actor,
          rect: target.box,
          clickPulseId: ++this.clickPulseSeq,
        },
        { recordAction: true }
      );

      let selectedValues = [];
      if (target.el && !target.inIframe) {
        const opt =
          value !== undefined
            ? { value: String(value) }
            : label !== undefined
            ? { label: String(label) }
            : { index: Number(index) || 0 };
        selectedValues = await target.el.selectOption(opt);
      } else if (target.inIframe && target.ref !== undefined) {
        selectedValues = await page.evaluate(
          ({ r, val, lbl, idx }) => {
            const el = window.__veniceRefs?.[r]?.el;
            if (!el || el.tagName.toLowerCase() !== 'select') throw new Error('Target is not a <select> element.');
            const opts = Array.from(el.options);
            let match = null;
            if (val !== undefined) match = opts.find((o) => o.value === String(val));
            else if (lbl !== undefined) match = opts.find((o) => o.text.trim() === String(lbl).trim());
            else if (idx !== undefined) match = opts[Number(idx)];
            if (!match) throw new Error(`Option not found in <select>.`);
            el.value = match.value;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return [match.value];
          },
          { r: target.ref, val: value, lbl: label, idx: index }
        );
      } else if (target.loc) {
        const opt =
          value !== undefined
            ? { value: String(value) }
            : label !== undefined
            ? { label: String(label) }
            : { index: Number(index) || 0 };
        selectedValues = await target.loc.selectOption(opt);
      }

      await sleep(220);
      await this._pushFallbackFrame(page);
      const st = await this.getStatus();
      this._emit('status', st);
      return { ...st, selectedValues };
    } finally {
      if (target.el) await target.el.dispose().catch(() => {});
    }
  }

  async drag({
    fromRef,
    fromSelector,
    fromX,
    fromY,
    toRef,
    toSelector,
    toX,
    toY,
    steps = 12,
    actor = 'ai',
  } = {}) {
    const page = await this._ensurePage({ autoConnect: actor !== 'user' });
    if (!page) return this.getStatus();
    const src = await this._resolveTargetGeometry(page, {
      ref: fromRef,
      selector: fromSelector,
      x: fromX,
      y: fromY,
    });
    const dst = await this._resolveTargetGeometry(page, {
      ref: toRef,
      selector: toSelector,
      x: toX,
      y: toY,
    });

    try {
      const sx = src.point ? src.point.x : src.box ? src.box.x + src.box.width / 2 : this.cursor.x;
      const sy = src.point ? src.point.y : src.box ? src.box.y + src.box.height / 2 : this.cursor.y;
      const tx = dst.point ? dst.point.x : dst.box ? dst.box.x + dst.box.width / 2 : sx + 120;
      const ty = dst.point ? dst.point.y : dst.box ? dst.box.y + dst.box.height / 2 : sy;
      await this._refuseCaptchaPoint(page, sx, sy, actor);
      await this._refuseCaptchaPoint(page, tx, ty, actor);

      await this._animatePointerTo(page, sx, sy, {
        rect: src.box,
        label: `드래그 시작 ${src.label}`,
        action: 'drag',
        actor,
      });

      this._updateCursor(
        {
          x: sx,
          y: sy,
          visible: true,
          action: 'drag',
          label: `드래그 → ${dst.label}`,
          actor,
          rect: src.box,
          clickPulseId: ++this.clickPulseSeq,
        },
        { recordAction: true }
      );

      await page.mouse.move(sx, sy);
      await page.mouse.down();
      const dragSteps = Math.min(24, Math.max(4, Number(steps) || 12));
      for (let i = 1; i <= dragSteps; i++) {
        const t = i / dragSteps;
        const cx = Math.round(sx + (tx - sx) * t);
        const cy = Math.round(sy + (ty - sy) * t);
        await page.mouse.move(cx, cy);
        this._updateCursor({
          x: cx,
          y: cy,
          visible: true,
          action: 'drag',
          label: `드래그 → ${dst.label}`,
          actor,
          rect: i === dragSteps ? dst.box : null,
        });
        await sleep(actor === 'ai' ? 20 : 8);
      }
      await page.mouse.up();
      this._updateCursor({
        x: tx,
        y: ty,
        visible: true,
        action: 'drag',
        label: `드롭 ${dst.label}`,
        actor,
        rect: dst.box,
        clickPulseId: ++this.clickPulseSeq,
      });

      await sleep(260);
      await this._pushFallbackFrame(page);
      const st = await this.getStatus();
      this._emit('status', st);
      return st;
    } finally {
      if (src.el) await src.el.dispose().catch(() => {});
      if (dst.el) await dst.el.dispose().catch(() => {});
    }
  }

  async uploadFiles({ ref, selector, files = [], actor = 'ai' } = {}) {
    const page = await this._ensurePage();
    const resolvedFiles = (Array.isArray(files) ? files : [files]).filter(Boolean).map((p) => path.resolve(String(p)));
    if (resolvedFiles.length === 0) throw new Error('At least one file path is required for upload.');
    for (const f of resolvedFiles) {
      if (!fs.existsSync(f)) throw new Error(`File not found for upload: ${f}`);
    }

    const fileNames = resolvedFiles.map((f) => path.basename(f)).join(', ');

    if (ref !== undefined && ref !== null) {
      const target = await this._resolveTargetGeometry(page, { ref });
      try {
        const cx = target.box ? target.box.x + target.box.width / 2 : this.cursor.x;
        const cy = target.box ? target.box.y + target.box.height / 2 : this.cursor.y;
        await this._animatePointerTo(page, cx, cy, {
          rect: target.box,
          label: `업로드: ${fileNames.slice(0, 28)}`,
          action: 'upload',
          actor,
        });
        this._updateCursor(
          {
            x: cx,
            y: cy,
            visible: true,
            action: 'upload',
            label: `파일 업로드: ${fileNames.slice(0, 28)}`,
            actor,
            rect: target.box,
            clickPulseId: ++this.clickPulseSeq,
          },
          { recordAction: true }
        );

        if (target.el && !target.inIframe) {
          const isFileInput = await target.el
            .evaluate((n) => n.tagName.toLowerCase() === 'input' && n.type === 'file')
            .catch(() => false);
          if (isFileInput) {
            await target.el.setInputFiles(resolvedFiles);
          } else {
            // Trigger native filechooser via button click
            const [chooser] = await Promise.all([
              page.waitForEvent('filechooser', { timeout: 6000 }),
              target.el.click({ timeout: 6000 }),
            ]);
            await chooser.setFiles(resolvedFiles);
          }
        } else {
          // Iframe button / input -> intercept native filechooser on coordinate click
          const [chooser] = await Promise.all([
            page.waitForEvent('filechooser', { timeout: 6000 }),
            page.mouse.click(cx, cy),
          ]);
          await chooser.setFiles(resolvedFiles);
        }
      } finally {
        if (target.el) await target.el.dispose().catch(() => {});
      }
    } else if (selector) {
      const loc = page.locator(selector).first();
      const box = await loc.boundingBox().catch(() => null);
      if (box) {
        await this._animatePointerTo(page, box.x + box.width / 2, box.y + box.height / 2, {
          rect: box,
          label: `업로드: ${fileNames.slice(0, 28)}`,
          action: 'upload',
          actor,
        });
      }
      this._updateCursor(
        {
          visible: true,
          action: 'upload',
          label: `파일 업로드: ${fileNames.slice(0, 28)}`,
          actor,
          rect: box,
        },
        { recordAction: true }
      );
      await loc.setInputFiles(resolvedFiles);
    } else {
      // Fallback: first <input type="file"> on page (including inside iframes)
      const mainFileInput = page.locator('input[type="file"]').first();
      if ((await mainFileInput.count()) > 0) {
        await mainFileInput.setInputFiles(resolvedFiles);
      } else {
        let uploaded = false;
        for (const frame of page.frames()) {
          const fi = frame.locator('input[type="file"]').first();
          if ((await fi.count().catch(() => 0)) > 0) {
            await fi.setInputFiles(resolvedFiles);
            uploaded = true;
            break;
          }
        }
        if (!uploaded) throw new Error('No <input type="file"> found on page. Pass a ref or selector.');
      }
    }

    await sleep(300);
    await this._pushFallbackFrame(page);
    const st = await this.getStatus();
    this._emit('status', st);
    return { ...st, uploadedFiles: resolvedFiles.map((f) => path.basename(f)) };
  }

  async waitFor({ selector, text, urlIncludes, state = 'visible', expectedValue, networkIdle = false, ms, timeoutMs = 10_000 } = {}) {
    const page = await this._ensurePage();
    const timeout = Math.min(20_000, Math.max(500, Number(timeoutMs) || 10_000));
    const desc = selector
      ? `요소 대기: ${selector}`
      : text
      ? `텍스트 대기: "${text}"`
      : urlIncludes
      ? `URL 대기: ${urlIncludes}`
      : networkIdle
      ? '네트워크 안정화 대기'
      : `${ms || 1000}ms 대기`;

    this._updateCursor({ visible: true, action: 'wait', label: desc.slice(0, 42), actor: 'ai' }, { recordAction: true });

    if (expectedValue !== undefined && (!selector || !['visible','attached'].includes(state) || typeof expectedValue !== 'string')) {
      throw new Error('expected_value requires a visible or attached form selector and a string value.');
    }
    const deadline = Date.now() + timeout;
    const remaining = () => {
      if (this.activePage !== page || page.isClosed()) throw new Error('Active tab changed during the wait.');
      const left = deadline - Date.now();
      if (left <= 0) throw new Error('Browser wait timed out before the requested state was confirmed.');
      return left;
    };
    const timedOnly = !selector && !text && !urlIncludes && !networkIdle;
    if (timedOnly) {
      await sleep(Math.min(15_000, Math.max(100, Number(ms) || 1000)));
    } else {
      const field = selector ? page.locator(selector).first() : null;
      const label = text ? page.getByText(text, { exact:false }).first() : null;
      for (;;) {
        if (urlIncludes) await page.waitForURL(url => url.href.includes(String(urlIncludes)), { waitUntil:'commit', timeout:remaining() });
        if (networkIdle) await page.waitForLoadState('networkidle', { timeout:remaining() });
        if (field) await field.waitFor({ state, timeout:remaining() });
        if (label) await label.waitFor({ state, timeout:remaining() });
        if (field && label) await field.waitFor({ state, timeout:remaining() });
        const valueOk = expectedValue === undefined || await field.inputValue({timeout:remaining()}) === expectedValue;
        if (valueOk && (!urlIncludes || page.url().includes(String(urlIncludes)))) break;
        await sleep(Math.min(80,remaining()));
      }
    }

    await this._pushFallbackFrame(page);
    const st = await this.getStatus();
    if (this.activePage !== page || page.isClosed()) throw new Error('Active tab changed during the wait.');
    this._emit('status', st);
    return { ...st, timedOnly };
  }

  async pressKey(key, { actor = 'ai' } = {}) {
    const page = await this._ensurePage({ autoConnect: actor !== 'user' });
    if (!page) return this.getStatus();
    const k = String(key || 'Enter');
    this._updateCursor(
      { visible: true, action: 'key', label: `키 입력: ${k}`, actor, rect: null },
      { recordAction: true }
    );
    await page.keyboard.press(k);
    await sleep(250);
    await this._pushFallbackFrame(page);
    const st = await this.getStatus();
    this._emit('status', st);
    return st;
  }

  async scroll({ direction = 'down', amount = 600, deltaX = 0, deltaY, actor = 'ai' } = {}) {
    const page = await this._ensurePage({ autoConnect: actor !== 'user' });
    if (!page) return this.getStatus();
    const dirLabel =
      direction === 'top'
        ? '맨 위로'
        : direction === 'bottom'
        ? '맨 아래로'
        : deltaY !== undefined
        ? `${Number(deltaY) < 0 ? '위로' : '아래로'} ${Math.abs(Math.round(Number(deltaY)))}px`
        : direction === 'up'
        ? `위로 ${amount}px`
        : `아래로 ${amount}px`;
    this._updateCursor(
      { visible: true, action: 'scroll', label: `스크롤 ${dirLabel}`, actor, rect: null },
      { recordAction: true }
    );

    const position = () => page.evaluate(() => ({x:window.scrollX, y:window.scrollY}));
    const before = actor === 'ai' ? await position() : null;
    if (direction === 'top') {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await sleep(320);
    } else if (direction === 'bottom') {
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }));
      await sleep(320);
    } else {
      const totalDy =
        deltaY !== undefined ? Number(deltaY) : direction === 'up' ? -Math.abs(Number(amount) || 600) : Math.abs(Number(amount) || 600);
      const ticks = actor === 'ai' ? 4 : 1;
      for (let i = 0; i < ticks; i++) {
        await page.mouse.wheel((Number(deltaX) || 0) / ticks, totalDy / ticks);
        if (ticks > 1) await sleep(55);
      }
      await sleep(actor === 'ai' ? 180 : 60);
    }
    const after = before ? await position() : null;
    await this._pushFallbackFrame(page);
    const st = await this.getStatus();
    if (before && (this.activePage !== page || page.isClosed())) throw new Error('Active tab changed during the scroll.');
    this._emit('status', st);
    return before ? { ...st, scroll:{before,after,moved:before.x!==after.x || before.y!==after.y} } : st;
  }

  async evaluate(expression) {
    const page = await this._ensurePage();
    const res = await page.evaluate((expr) => {
      // eslint-disable-next-line no-eval
      const val = (0, eval)(expr);
      if (val === undefined) return 'undefined';
      try {
        return JSON.stringify(val, null, 2);
      } catch {
        return String(val);
      }
    }, String(expression));
    await this._pushFallbackFrame(page);
    return String(res ?? '').slice(0, 24_000);
  }

  // Injects Set-of-Mark numbered [ref] badges (supporting main DOM, Shadow DOM & same-origin iframes)
  async _injectSetOfMarkOverlay(page, elements) {
    await page.evaluate((els) => {
      document.getElementById('__venice_som_overlay__')?.remove();
      const wrap = document.createElement('div');
      wrap.id = '__venice_som_overlay__';
      wrap.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;overflow:hidden;';
      const palette = ['#38bdf8', '#a855f7', '#10b981', '#f59e0b', '#f43f5e'];
      for (const el of els) {
        const entry = window.__veniceRefs?.[el.ref];
        const refNode = entry?.el;
        const r = refNode?.getBoundingClientRect?.();
        if (!r || r.width < 2 || r.height < 2) continue;
        const ox = entry?.offsetX || 0;
        const oy = entry?.offsetY || 0;
        const color = palette[el.ref % palette.length];
        const box = document.createElement('div');
        box.style.cssText = `position:fixed;left:${Math.round(ox + r.left)}px;top:${Math.round(oy + r.top)}px;width:${Math.round(r.width)}px;height:${Math.round(r.height)}px;border:1.5px solid ${color};background:${color}18;border-radius:4px;box-sizing:border-box;`;
        const tag = document.createElement('span');
        tag.textContent = String(el.ref);
        tag.style.cssText = `position:absolute;left:-2px;top:-14px;padding:0 4px;height:14px;line-height:14px;border-radius:3px;background:${color};color:#05070d;font:700 10px/14px monospace;box-shadow:0 1px 4px rgba(0,0,0,0.6);`;
        box.appendChild(tag);
        wrap.appendChild(box);
      }
      (document.documentElement || document.body)?.appendChild(wrap);
    }, elements);
  }

  async _removeSetOfMarkOverlay(page) {
    await page
      .evaluate(() => {
        document.getElementById('__venice_som_overlay__')?.remove();
      })
      .catch(() => {});
  }

  async screenshot({ fullPage = false, format = 'jpeg', quality = 78, annotate = false, actor = 'ai' } = {}) {
    const page = await this._ensurePage();
    let annotatedCount = 0;

    if (actor === 'ai') {
      this._updateCursor(
        {
          visible: true,
          action: 'screenshot',
          label: annotate ? 'Vision 캡처 (Set-of-Mark)' : 'Vision 스크린샷 캡처',
          actor,
          rect: null,
        },
        { recordAction: true }
      );
    }

    await this._setVisibleDomHudHidden(page, true);
    try {
      if (annotate) {
        const snap = await this.getDomSnapshot({ maxElements: 80, includeText: false });
        annotatedCount = snap.elements.length;
        await this._injectSetOfMarkOverlay(page, snap.elements);
      }

      const isPng = format === 'png';
      const buffer = await page.screenshot({
        fullPage: Boolean(fullPage),
        type: isPng ? 'png' : 'jpeg',
        ...(isPng ? {} : { quality }),
      });

      let visionBuffer = buffer;
      if (isPng) {
        visionBuffer = await page.screenshot({
          fullPage: false,
          type: 'jpeg',
          quality: 74,
        });
      }

      const mimeType = isPng ? 'image/png' : 'image/jpeg';
      const status = await this.getStatus();
      return {
        buffer,
        mimeType,
        dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
        visionDataUrl: `data:image/jpeg;base64,${visionBuffer.toString('base64')}`,
        annotated: Boolean(annotate),
        annotatedCount,
        ...status,
      };
    } finally {
      if (annotate) await this._removeSetOfMarkOverlay(page);
      await this._setVisibleDomHudHidden(page, false);
    }
  }

  getLogs() {
    return {
      consoleLogs: [...this.consoleLogs],
      networkErrors: [...this.networkErrors],
    };
  }

  // ---------- Dialogs Management ----------
  getDialogs() {
    return {
      policy: { ...this.dialogPolicy },
      dialogs: [...this.dialogs],
    };
  }

  configureDialogPolicy({ action = 'accept', promptText = '' } = {}) {
    this.dialogPolicy = {
      action: action === 'dismiss' ? 'dismiss' : 'accept',
      promptText: String(promptText ?? ''),
    };
    this._broadcastStatus();
    return this.getDialogs();
  }

  // ---------- Downloads Management (AI & User Usable!) ----------
  getDownloads() {
    return this.downloads.map((d) => this._publicDownload({ ...d }));
  }

  resolveDownloadedFile(filenameOrId, { any = false } = {}) {
    if (!filenameOrId) {
      const latest = this.downloads.find((d) => d.status === 'completed');
      if (!latest) throw new Error('No completed browser downloads available.');
      return latest;
    }
    const key = String(filenameOrId).trim();
    const found =
      this.downloads.find((d) => d.id === key || d.filename.toLowerCase() === key.toLowerCase()) ||
      this.downloads.find((d) => d.suggestedFilename.toLowerCase() === key.toLowerCase());
    if (found && (any || fs.existsSync(found.savedPath))) {
      if (!any && found.status !== 'completed') throw new Error(`"${found.filename}" is still ${found.status} (${formatBytes(found.bytes)} of ${formatBytes(found.totalBytes)}). Call browser_downloads(action="wait").`);
      return found;
    }

    const direct = path.resolve(DOWNLOADS_DIR, path.basename(key));
    if (direct.toLowerCase().startsWith(path.resolve(DOWNLOADS_DIR).toLowerCase()) && fs.existsSync(direct)) {
      const st = fs.statSync(direct);
      return {
        id: `dl_disk_${path.basename(direct)}`,
        filename: path.basename(direct),
        suggestedFilename: path.basename(direct),
        savedPath: direct,
        downloadUrl: `/api/browser/downloads/${encodeURIComponent(path.basename(direct))}`,
        bytes: st.size,
        status: 'completed',
        time: st.mtime.toISOString(),
      };
    }
    throw new Error(`Downloaded file not found: "${filenameOrId}"`);
  }

  async readDownloadedFile(filenameOrId) {
    const item = this.resolveDownloadedFile(filenameOrId);
    const size = (await fsp.stat(item.savedPath)).size;
    const ext = path.extname(item.filename).slice(1).toLowerCase();
    const tooBig = (limit, what) => ({
      ...item,
      bytes: size,
      kind: 'large',
      text: `[${item.filename}: ${formatBytes(size)} saved at ${item.savedPath}. Larger than the ${formatBytes(limit)} that ${what} reads in one go; copy it to the workspace (copy_to_workspace) and process it with tools there.]`,
    });
    if (IMAGE_EXTS.has(ext) && size > 15 * 1024 * 1024) return tooBig(15 * 1024 * 1024, 'image preview');
    if (DOC_EXTS.has(ext) && size > 150 * 1024 * 1024) return tooBig(150 * 1024 * 1024, 'document extraction');
    let buf;
    if (IMAGE_EXTS.has(ext) || DOC_EXTS.has(ext)) {
      buf = await fsp.readFile(item.savedPath);
    } else {
      // Text / binary: only the head is needed (the reply is cut at 60,000 characters anyway).
      const fh = await fsp.open(item.savedPath, 'r');
      try {
        const head = Buffer.alloc(Math.min(size, 512 * 1024));
        const { bytesRead } = await fh.read(head, 0, head.length, 0);
        buf = head.subarray(0, bytesRead);
      } finally {
        await fh.close();
      }
    }

    if (IMAGE_EXTS.has(ext)) {
      const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
      return {
        ...item,
        kind: 'image',
        mimeType: mime,
        dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
        text: `[Image file: ${item.filename} (${buf.length} bytes)]`,
      };
    }

    if (DOC_EXTS.has(ext)) {
      const mime = ext === 'pdf' ? 'application/pdf' : 'application/octet-stream';
      const extracted = await parseDocumentBuffer(buf, item.filename, mime);
      return {
        ...item,
        kind: 'document',
        text: String(extracted || '').slice(0, 60_000),
      };
    }

    const probe = buf.subarray(0, 4096);
    let control = 0;
    for (const b of probe) if (b < 9 || (b > 13 && b < 32)) control += 1;
    const isBinary = probe.includes(0) || (probe.length > 0 && control / probe.length > 0.1);
    if (isBinary) {
      return {
        ...item,
        kind: 'binary',
        text: `[Binary file: ${item.filename} (${formatBytes(size)}) saved at ${item.savedPath}. Copy it to your workspace or inspect with PowerShell.]`,
      };
    }

    const text = buf.toString('utf8');
    return {
      ...item,
      bytes: size,
      kind: 'text',
      text: text.slice(0, 60_000) + (size > buf.length || text.length > 60_000 ? `\n[… shown the first part of ${formatBytes(size)}; copy to the workspace to read the rest]` : ''),
    };
  }

  async copyDownloadedFileTo(filenameOrId, destFullPath) {
    const item = this.resolveDownloadedFile(filenameOrId);
    await fsp.mkdir(path.dirname(destFullPath), { recursive: true });
    await fsp.copyFile(item.savedPath, destFullPath);
    const st = await fsp.stat(destFullPath);
    return {
      source: item,
      destFullPath,
      bytes: st.size,
    };
  }
}

export const browserManager = new HybridBrowserManager();
