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

export const DEFAULT_PLAN_CHECK_TOKENS = 6144;
export const validPlanCheckTokens = n => Number.isInteger(n) && (n === 0 || (n >= 1500 && n <= 50000));

const DEFAULT_SETTINGS = {
  apiKey: '',
  baseUrl: 'https://api.venice.ai/api/v1',
  defaultChatModel: 'deepseek-v4-1-flash-1214-unrestricted',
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
  pushEvents: { approval: true, question: true, plan: true, handoff: true, done: true, error: true, schedule: true },
  askUserEnabled: true, askUserAuto: true, askUserSeconds: 90, askUserAdaptive: true,
  askUserContinue: true, askUserFreeText: true, askUserRecommend: true,
  askUserMultiple: true, askUserAutonomous: false, askUserFrequency: 'normal',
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
  persistentStepLimit: 0, // model requests per Persistent run (1-9999; 0 = no limit)
  planCheckTokens: DEFAULT_PLAN_CHECK_TOKENS, // per preflight or recovery, 0 = provider default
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

// Windows refuses to open, rename or delete a file while an indexer or antivirus holds it, usually for a few
// milliseconds. For the synchronous paths only, so the waits stay short.
const LOCKED = new Set(['EPERM', 'EBUSY', 'EACCES']);
const LOCK_WAITS_MS = [10, 30, 80];
const sleeper = new Int32Array(new SharedArrayBuffer(4));
export function whenUnlocked(action) {
  for (let i = 0; ; i++) {
    try {
      return action();
    } catch (err) {
      if (!LOCKED.has(err.code) || i >= LOCK_WAITS_MS.length) throw err;
      Atomics.wait(sleeper, 0, 0, LOCK_WAITS_MS[i]);
    }
  }
}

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
  const done = () => { if (writeQueues.get(filePath) === next) writeQueues.delete(filePath); };
  next.then(done, done);
  return next;
}

/** Options for files the user would miss: on disk before the rename, and the previous version kept as `.bak`. */
export const DURABLE = Object.freeze({ flush: true, backup: true });

/** Synchronous counterpart (small files kept in memory): temp file, `.bak` of the previous version, rename. */
export function writeJsonSync(filePath, data, { indent, mode } = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${++tempSeq}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, indent), { mode, flush: true });
    if (fs.existsSync(filePath)) whenUnlocked(() => fs.copyFileSync(filePath, `${filePath}.bak`));
    whenUnlocked(() => fs.renameSync(tmp, filePath));
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch {}
  }
}

/** Remove a state file together with the copies kept beside it (the user asked to forget its content). */
export function removeJsonFile(filePath) {
  const name = path.basename(filePath);
  let copies = [];
  try { copies = fs.readdirSync(path.dirname(filePath)).filter((f) => f === `${name}.bak` || f.startsWith(`${name}.corrupt-`)); } catch {}
  for (const f of [name, ...copies]) {
    try { whenUnlocked(() => fs.unlinkSync(path.join(path.dirname(filePath), f))); } catch {}
  }
}

const isObject = (d) => Boolean(d) && typeof d === 'object' && !Array.isArray(d);
const parseJson = (text) => JSON.parse(text.replace(/^\uFEFF/, ''));
const backupSeen = new Set();

/**
 * Read a JSON state file. A missing file gives the fallback. A file that cannot be parsed (or fails `valid`)
 * is moved aside to `<file>.corrupt-<time>` so the next write cannot destroy it, and `<file>.bak` takes its
 * place. Only when both are unusable does the fallback apply, and that is logged loudly; with `required` the
 * file then stays where it is and this throws.
 * A file that exists but cannot be opened (locked, no permission) also throws: treating it as empty would let
 * the next save replace everything in it.
 */
export function readJsonDurable(filePath, fallback, valid = () => true, label = path.basename(filePath), { required = false } = {}) {
  const bak = `${filePath}.bak`;
  let text;
  try {
    text = whenUnlocked(() => fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw new Error(`${label} 파일을 열 수 없습니다 (${err.code || err.message}). 내용을 지키기 위해 저장하지 않았습니다.`, { cause: err });
  }
  try {
    const data = parseJson(text);
    if (!valid(data)) throw new Error('unexpected content');
    // Files from before backups were kept get one now, not only at their next change
    if (!backupSeen.has(filePath)) {
      backupSeen.add(filePath);
      try { fs.copyFileSync(filePath, bak, fs.constants.COPYFILE_EXCL); } catch {}
    }
    return data;
  } catch (err) {
    let saved;
    try {
      const data = parseJson(whenUnlocked(() => fs.readFileSync(bak, 'utf8')));
      if (valid(data)) saved = data;
    } catch {}
    if (saved === undefined && required) throw err;
    const aside = `${filePath}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    console.error(`[state] ${label} is unreadable (${err.message}); keeping it as ${path.basename(aside)}`);
    try {
      whenUnlocked(() => fs.renameSync(filePath, aside));
    } catch (moveErr) {
      console.error(`[state] could not move ${label} aside:`, moveErr.message);
    }
    if (saved === undefined) {
      console.error(`[state] no usable backup for ${label}; starting empty (broken copy kept at ${path.basename(aside)})`);
      return fallback;
    }
    // Back in place at once: a file read again on every use would otherwise look missing next time
    try { whenUnlocked(() => fs.copyFileSync(bak, filePath)); } catch {}
    console.error(`[state] ${label} restored from ${path.basename(bak)}`);
    return saved;
  }
}

// One change at a time per file, reading included: two saves that both start from the old list lose one of them.
const updateQueues = new Map();
/** `change(data)` returns the new content. Resolves with it once it is stored. */
export function updateJson(filePath, empty, change, valid = Array.isArray) {
  const run = (updateQueues.get(filePath) || Promise.resolve()).then(async () => {
    const next = await change(readJsonDurable(filePath, empty, valid));
    await writeJsonAtomic(filePath, next, DURABLE);
    return next;
  });
  const settled = run.catch(() => {});
  updateQueues.set(filePath, settled);
  settled.then(() => { if (updateQueues.get(filePath) === settled) updateQueues.delete(filePath); });
  return run;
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

/** Throws when settings.json exists but cannot be read, so that nobody saves over it. */
function readSettings() {
  let st;
  try {
    st = fs.statSync(SETTINGS_PATH);
  } catch (err) {
    if (err.code === 'ENOENT') return cloneSettings(DEFAULT_SETTINGS);
    throw err;
  }
  if (settingsCache && st.mtimeMs === settingsCacheMtime) {
    return cloneSettings(settingsCache);
  }
  const parsed = readJsonDurable(SETTINGS_PATH, {}, isObject);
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
}

export function loadSettings() {
  try {
    return readSettings();
  } catch (err) {
    console.error('[config] Failed to read settings.json:', err.message);
    return cloneSettings(settingsCache || DEFAULT_SETTINGS);
  }
}

let settingsLock = Promise.resolve();
/** `patch`: the changed fields, or a function that builds them from the current settings (lists). */
export function saveSettings(patch) {
  const run = settingsLock.then(() => applySettings(patch));
  settingsLock = run.catch(() => {});
  return run;
}

async function applySettings(change) {
  const current = readSettings();
  const patch = typeof change === 'function' ? change(current) : change;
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
    ...(patch.recentWorkspaces || []),
    ...(current.recentWorkspaces || []),
  ]).slice(0, 15);

  await writeJsonAtomic(SETTINGS_PATH, next, { flush: true });
  // The backup is the same version, not the previous one: a key the user just removed does not stay in it
  await writeJsonAtomic(`${SETTINGS_PATH}.bak`, next, { flush: true }).catch((err) => console.error('[config] settings backup failed:', err.message));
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
    const data = readJsonDurable(SESSIONS_PATH, [], Array.isArray, 'sessions.json', { required: true });
    sessionsCache = data;
    sessionsCacheMtime = st.mtimeMs;
    return structuredClone(data);
  } catch (err) {
    throw Error('대화 저장소를 읽을 수 없습니다. 원본 보호를 위해 쓰기를 중단합니다.',{cause:err});
  }
}

// Live turns save every few seconds, so sessions.json.bak is not renewed with each of them: a minute after a
// save it becomes a copy of the file as it is then. The last turn of a day is in it too.
const SESSIONS_BACKUP_MS = Number(process.env.VENICE_SESSIONS_BACKUP_MS) || 60_000;
let sessionsBackupTimer = null;
function backupSessionsLater() {
  if (sessionsBackupTimer) return;
  sessionsBackupTimer = setTimeout(() => {
    sessionsBackupTimer = null;
    sessionsLock = sessionsLock.catch(() => {}).then(async () => {
      loadSessions(); // throws when the file is damaged: never copy that over the good version
      const tmp = `${SESSIONS_PATH}.bak.${process.pid}.tmp`;
      try {
        await fsp.copyFile(SESSIONS_PATH, tmp);
        await fsp.rename(tmp, `${SESSIONS_PATH}.bak`);
      } finally {
        await fsp.unlink(tmp).catch(() => {});
      }
    }).catch((err) => {
      console.error('[config] sessions backup failed:', err.message);
      backupSessionsLater();
    });
  }, SESSIONS_BACKUP_MS);
  sessionsBackupTimer.unref();
}

export async function saveSessions(sessions, options = {}) {
  await writeJsonAtomic(SESSIONS_PATH, sessions, { compact: true, ...options });
  backupSessionsLater();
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
  return readJsonDurable(GALLERY_PATH, [], Array.isArray);
}

export async function addGalleryItem(item) {
  const entry = {
    id: item.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    ...item,
  };
  await updateJson(GALLERY_PATH, [], (list) => [entry, ...list].slice(0, 300));
  return entry;
}

export async function deleteGalleryItem(id) {
  let target;
  await updateJson(GALLERY_PATH, [], (list) => {
    target = list.find((item) => item.id === id);
    return list.filter((item) => item.id !== id);
  });
  if (target?.localPath && target.localPath.startsWith(MEDIA_DIR) && fs.existsSync(target.localPath)) {
    try {
      await fsp.unlink(target.localPath);
    } catch {}
  }
  return { deleted: Boolean(target) };
}
