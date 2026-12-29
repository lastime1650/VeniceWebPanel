import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const MEDIA_IMAGES_DIR = path.join(MEDIA_DIR, 'images');
export const MEDIA_VIDEOS_DIR = path.join(MEDIA_DIR, 'videos');
export const MEDIA_AUDIO_DIR = path.join(MEDIA_DIR, 'audio');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
const SESSIONS_PATH = path.join(DATA_DIR, 'sessions.json');
const GALLERY_PATH = path.join(DATA_DIR, 'gallery.json');

export function ensureDataDirs() {
  for (const dir of [
    DATA_DIR,
    MEDIA_DIR,
    MEDIA_IMAGES_DIR,
    MEDIA_VIDEOS_DIR,
    MEDIA_AUDIO_DIR,
    UPLOADS_DIR,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

ensureDataDirs();

const DEFAULT_SETTINGS = {
  apiKey: '',
  baseUrl: 'https://api.venice.ai/api/v1',
  defaultChatModel: 'venice-uncensored-1-2',
  defaultAgentModel: 'gemini-4-neon',
  defaultImageModel: 'seedream-v5-5',
  defaultEditModel: 'qwen-edit-uncensored',
  defaultVideoModel: 'gemini-omni-flash-1-1-text-to-video',
  defaultTtsModel: 'tts-kokoro',
  defaultAsrModel: 'openai/whisper-large-v3',
  defaultMusicModel: 'ace-step-15',
  workspacePath: process.cwd(),
  workspacePaths: [process.cwd()],
  recentWorkspaces: [process.cwd()],
  browserMode: 'cdp', // 'cdp' (own visible Edge, launched and attached over CDP) | 'managed' (Playwright)
  browserCdpUrl: 'http://127.0.0.1:9222',
  browserHeadless: false, // managed mode only
  // Web Push (server/push.js): which events reach the user's devices, and whether the text shows
  pushEnabled: true,
  pushEvents: { approval: true, plan: true, handoff: true, done: true, error: true, schedule: true },
  pushPreview: true,
  browserAdblock: true, // agent browser: block ads/trackers (EasyList + EasyPrivacy in data/adblock)
  browserAdblockAllow: [], // sites where blocking is off
  permissionMode: 'ask', // 'ask' | 'auto-edits' | 'full-auto'
  includeVeniceSystemPrompt: false,
  defaultWebSearch: 'on',
  activeChatPromptId: 'ultra-quality',
  activeAgentPromptId: 'frontier-agent-max',
  chatSystemPrompt: '',
  agentSystemPrompt: '',
  customPrompts: [],
  notificationsEnabled: true,
  autoVoiceTts: false,
  autoInjectMemory: true,
  memoryProfile: 'local',
  vaultFolders: [],
  desktopControlEnabled: true,
  hooksEnabled: true,
  smartRouterEnabled: false,
  dailyBudgetUsd: 5, // daily cost budget shown in analytics; 0 = none
  dailyBudgetEnforced: false, // true: stop new model requests once today's cost reaches dailyBudgetUsd
  compactBrief: true, // /compact and the automatic archive also write a structured summary with a cheap model
  compactModel: '', // model for that summary; '' = the first available low-cost model (compactBrief.js)
  autoCompactTokens: null, // automatic /compact at this many context tokens; null = the model's usable limit, 0 = never (per session: token menu or /compact <N>)
  agentStepLimit: 512, // model requests per agent run before it pauses (1-999; 0 = no limit)
  persistentStepLimit: 0, // model requests per Persistent run (1-9999; 0 = no limit, the time/token limits still apply)
  compactKeepTokens: 0, // recent tokens kept after /compact; 0 = 12k (manual) / 24k (automatic)
  suggestEnabled: true, // after a turn, the composer shows a faded next-message suggestion (Tab / ">" fills it in)
  suggestModel: '', // model for it; '' = first live low-cost model, '@session' = the session's model (suggestNext.js)
  // Orchestration cost caps (runtime.js). A refused spawn or message fails with an Error starting with "한도:".
  orchestrationMaxSpawnsPerTurn: 6, // children one session may spawn within one turn
  orchestrationMaxDescendants: 12, // live (running or queued) descendants under one root session
  orchestrationMaxHops: 8, // session-to-session messages in one chain without a user message
  telegramBotToken: '',
  telegramChatId: '',
  telegramNotifyOnComplete: false,
  telegramPollingEnabled: false,
  discordWebhookUrl: '',
  discordNotifyOnComplete: false,
};

// Serialized atomic JSON file writes to prevent concurrent corruption.
// A failed attempt (Windows often refuses a rename while an indexer or antivirus holds the file) is
// retried after 100, 300 and 900 ms; every attempt removes its own temp file, so a failure never leaves
// litter behind. The last error is thrown to the caller.
// Options: flush (fsync the data before the rename; always on for sessions.json),
//          backup (copy the current file to `<file>.bak` before replacing it, see readJsonDurable).
const WRITE_RETRY_DELAYS_MS = [100, 300, 900];
const writeQueues = new Map();
let tempSeq = 0;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function writeOnce(filePath, text, { flush, backup }) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${++tempSeq}.tmp`;
  try {
    await fsp.writeFile(tmp, text, { encoding: 'utf8', flush });
    if (backup) {
      // Keep the previous good version. Never let a missing file stop the write.
      await fsp.copyFile(filePath, `${filePath}.bak`).catch((err) => {
        if (err.code !== 'ENOENT') throw err;
      });
    }
    await fsp.rename(tmp, filePath);
  } catch (err) {
    await fsp.unlink(tmp).catch(() => {});
    throw err;
  }
}
export function writeJsonAtomic(filePath, data, options = {}) {
  const flush = options.flush ?? filePath === SESSIONS_PATH;
  const backup = Boolean(options.backup);
  const compact = options.compact ?? filePath === SESSIONS_PATH;
  const prev = writeQueues.get(filePath) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      const text = compact ? JSON.stringify(data) : JSON.stringify(data, null, 2);
      for (let attempt = 0; ; attempt++) {
        try {
          return await writeOnce(filePath, text, { flush, backup });
        } catch (err) {
          if (attempt >= WRITE_RETRY_DELAYS_MS.length) throw err;
          await pause(WRITE_RETRY_DELAYS_MS[attempt]);
        }
      }
    });
  writeQueues.set(filePath, next);
  return next;
}

/**
 * Read a JSON state file written with `backup: true`. A file that cannot be parsed (or fails `valid`) is
 * moved aside to `<file>.corrupt-<time>` so the next write cannot destroy it, and `<file>.bak` is used
 * instead. Only when both are unusable does the caller's fallback apply, and that is logged loudly.
 */
export function readJsonDurable(filePath, fallback, valid = () => true, label = path.basename(filePath)) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!valid(data)) throw new Error('unexpected content');
    return data;
  } catch (err) {
    const aside = `${filePath}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    console.error(`[state] ${label} is unreadable (${err.message}); keeping it as ${path.basename(aside)}`);
    try {
      fs.renameSync(filePath, aside);
    } catch (moveErr) {
      console.error(`[state] could not move ${label} aside:`, moveErr.message);
    }
    try {
      const data = JSON.parse(fs.readFileSync(`${filePath}.bak`, 'utf8'));
      if (valid(data)) {
        console.error(`[state] ${label} restored from ${path.basename(filePath)}.bak`);
        return data;
      }
    } catch {}
    console.error(`[state] no usable backup for ${label}; starting empty (broken copy kept at ${path.basename(aside)})`);
    return fallback;
  }
}

/** Every stored write of a session increments its integer `rev` (see POST /api/sessions). */
export function bumpSessionRev(session) {
  const current = Number.isSafeInteger(session?.rev) && session.rev > 0 ? session.rev : 0;
  session.rev = current + 1;
  return session.rev;
}

// Merge a stale page copy into the stored session (shared contract C3). Union by message id: the stored
// order is kept and messages only the page has are appended in the page's order. For the same id the
// stored copy wins when it is final (has an outcome) or holds more (longer content, more tools); fields
// only the page copy has are kept either way.
function sameMessageWinner(stored, client) {
  const len = (m) => (typeof m?.content === 'string' ? m.content.length : 0);
  const tools = (m) => (Array.isArray(m?.tools) ? m.tools.length : 0);
  const storedWins = Boolean(stored?.outcome || stored?.final) || len(stored) > len(client) ||
    (len(stored) === len(client) && tools(stored) > tools(client));
  return storedWins ? { ...client, ...stored } : client;
}
/** @returns {{messages: object[], clientLacked: boolean}} clientLacked: the page copy missed a stored message */
export function mergeSessionMessages(storedMessages, clientMessages) {
  const stored = Array.isArray(storedMessages) ? storedMessages : [];
  const client = Array.isArray(clientMessages) ? clientMessages : [];
  const byId = new Map(client.filter((m) => m && typeof m.id === 'string').map((m) => [m.id, m]));
  const storedIds = new Set(stored.map((m) => m?.id).filter(Boolean));
  let clientLacked = false;
  const messages = stored.map((m) => {
    const mine = m?.id ? byId.get(m.id) : undefined;
    if (!mine) {
      clientLacked = true;
      return m;
    }
    return sameMessageWinner(m, mine);
  });
  for (const m of client) if (!m?.id || !storedIds.has(m.id)) messages.push(m);
  return { messages, clientLacked };
}

function normalizeUniquePaths(list) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const resolved = path.resolve(raw.trim());
    const key = resolved.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(resolved);
    }
  }
  return out;
}

let settingsCache = null;
let settingsCacheMtime = -1;

function cloneSettings(s) {
  return {
    ...s,
    workspacePaths: Array.isArray(s.workspacePaths) ? [...s.workspacePaths] : [],
    recentWorkspaces: Array.isArray(s.recentWorkspaces) ? [...s.recentWorkspaces] : [],
  };
}

export function loadSettings() {
  try {
    const st = fs.statSync(SETTINGS_PATH);
    if (settingsCache && st.mtimeMs === settingsCacheMtime) {
      return cloneSettings(settingsCache);
    }
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
    const merged = { ...DEFAULT_SETTINGS, ...parsed };
    if (merged.defaultChatModel === 'venice-uncensored') {
      merged.defaultChatModel = 'venice-uncensored-1-2';
    }
    // Exactly one workspace folder: `workspacePaths` is kept only as [workspacePath] for older readers
    const primary = path.resolve(merged.workspacePath || process.cwd());
    const formerPaths = normalizeUniquePaths(Array.isArray(parsed.workspacePaths) ? parsed.workspacePaths : []);
    merged.workspacePath = primary;
    merged.workspacePaths = [primary];
    merged.recentWorkspaces = normalizeUniquePaths([primary, ...formerPaths, ...(merged.recentWorkspaces || [])]).slice(0, 15);
    settingsCache = merged;
    settingsCacheMtime = st.mtimeMs;
    return cloneSettings(merged);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      console.error('[config] Failed to read settings.json:', err.message);
    }
  }
  return cloneSettings(DEFAULT_SETTINGS);
}

export async function saveSettings(patch) {
  const current = loadSettings();
  const next = { ...current, ...patch };

  // Exactly one workspace folder. An explicit workspacePath wins; otherwise the first entry of a
  // workspacePaths patch (older pages); otherwise the current folder.
  const patchPaths = Array.isArray(patch.workspacePaths) ? normalizeUniquePaths(patch.workspacePaths) : [];
  if (patch.workspacePath && typeof patch.workspacePath === 'string') {
    next.workspacePath = path.resolve(patch.workspacePath);
  } else if (patchPaths.length > 0) {
    next.workspacePath = patchPaths[0];
  } else {
    next.workspacePath = path.resolve(current.workspacePath || process.cwd());
  }
  next.workspacePaths = [next.workspacePath];
  next.recentWorkspaces = normalizeUniquePaths([
    next.workspacePath,
    ...(current.recentWorkspaces || []),
  ]).slice(0, 15);

  await writeJsonAtomic(SETTINGS_PATH, next);
  settingsCache = cloneSettings(next);
  try { settingsCacheMtime = fs.statSync(SETTINGS_PATH).mtimeMs; } catch { settingsCacheMtime = -1; }
  return next;
}

function readClaudeJsonVeniceKey() {
  try {
    const claudePath = path.join(os.homedir(), '.claude.json');
    if (!fs.existsSync(claudePath)) return '';
    const cfg = JSON.parse(fs.readFileSync(claudePath, 'utf8'));
    const key = cfg?.mcpServers?.venice?.env?.VENICE_API_KEY;
    return typeof key === 'string' && key.trim() ? key.trim() : '';
  } catch {
    return '';
  }
}

export function resolveApiKey() {
  const settings = loadSettings();
  if (settings.apiKey && settings.apiKey.trim()) {
    return { key: settings.apiKey.trim(), source: 'settings.json' };
  }
  if (process.env.VENICE_API_KEY && process.env.VENICE_API_KEY.trim()) {
    return { key: process.env.VENICE_API_KEY.trim(), source: 'env' };
  }
  const claudeKey = readClaudeJsonVeniceKey();
  if (claudeKey) {
    return { key: claudeKey, source: 'claude.json' };
  }
  return { key: '', source: 'none' };
}

export function maskApiKey(key) {
  if (!key) return '';
  if (key.length <= 12) return '••••••';
  return `${key.slice(0, 8)}••••••••${key.slice(-4)}`;
}

export function getPublicSettings() {
  const settings = loadSettings();
  const { key, source } = resolveApiKey();
  const {
    apiKey: _hidden,
    telegramBotToken,
    discordWebhookUrl,
    ...rest
  } = settings;
  return {
    ...rest,
    apiKeyConfigured: Boolean(key),
    apiKeySource: source,
    apiKeyMasked: maskApiKey(key),
    telegramConfigured: Boolean(telegramBotToken && settings.telegramChatId),
    telegramTokenMasked: maskApiKey(telegramBotToken || ''),
    discordConfigured: Boolean(discordWebhookUrl),
    discordWebhookMasked: discordWebhookUrl
      ? `${discordWebhookUrl.slice(0, 34)}••••${discordWebhookUrl.slice(-6)}`
      : '',
  };
}

// ---------- Sessions persistence ----------
let sessionsCache = null;
let sessionsCacheMtime = -1;

export function loadSessions() {
  try {
    let st;
    try { st = fs.statSync(SESSIONS_PATH); } catch (e) { if (e?.code === 'ENOENT') return []; throw e; }
    if (sessionsCache && st.mtimeMs === sessionsCacheMtime) {
      return structuredClone(sessionsCache);
    }
    const data = JSON.parse(fs.readFileSync(SESSIONS_PATH, 'utf8'));
    if(!Array.isArray(data))throw Error('Invalid session list');
    sessionsCache = data;
    sessionsCacheMtime = st.mtimeMs;
    return structuredClone(data);
  } catch (err) {
    throw Error('대화 저장소를 읽을 수 없습니다. 원본 보호를 위해 쓰기를 중단합니다.',{cause:err});
  }
}

export async function saveSessions(sessions, options = {}) {
  await writeJsonAtomic(SESSIONS_PATH, sessions, { compact: true, ...options });
  sessionsCache = structuredClone(sessions);
  try { sessionsCacheMtime = fs.statSync(SESSIONS_PATH).mtimeMs; } catch { sessionsCacheMtime = -1; }
}

// Serialize every read-modify-write of sessions.json. The browser (POST /api/sessions) and the
// background runtime both mutate it; without this, interleaved async writes lose updates.
let sessionsLock = Promise.resolve();
/** Resolves once the session writes queued so far are done (writes nothing itself). */
export function sessionWritesSettled() {
  return sessionsLock.catch(() => {}).then(() => {});
}

export function mutateSessions(mutator, options = {}) {
  const run = sessionsLock.catch(() => {}).then(async () => {
    const list = loadSessions();
    const result = await mutator(list);
    await saveSessions(list, options);
    return result;
  });
  sessionsLock = run.catch(() => {});
  return run;
}

// ---------- Media Gallery persistence ----------
export function loadGallery() {
  try {
    if (fs.existsSync(GALLERY_PATH)) {
      const data = JSON.parse(fs.readFileSync(GALLERY_PATH, 'utf8'));
      return Array.isArray(data) ? data : [];
    }
  } catch (err) {
    console.error('[config] Failed to read gallery.json:', err.message);
  }
  return [];
}

export async function addGalleryItem(item) {
  const list = loadGallery();
  const entry = {
    id: item.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    ...item,
  };
  list.unshift(entry);
  const trimmed = list.slice(0, 300);
  await writeJsonAtomic(GALLERY_PATH, trimmed);
  return entry;
}

export async function deleteGalleryItem(id) {
  const list = loadGallery();
  const target = list.find((item) => item.id === id);
  const next = list.filter((item) => item.id !== id);
  await writeJsonAtomic(GALLERY_PATH, next);
  if (target?.localPath && target.localPath.startsWith(MEDIA_DIR) && fs.existsSync(target.localPath)) {
    try {
      await fsp.unlink(target.localPath);
    } catch {}
  }
  return { deleted: Boolean(target) };
}
