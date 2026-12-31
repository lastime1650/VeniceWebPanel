// =========================================================================
// Session Runtime — background session execution & orchestration
// -------------------------------------------------------------------------
// - Runs agent turns server-side, detached from any browser connection.
// - Parent sessions spawn child sessions / background agents (unbounded count),
//   each tracked by a UUID + name pair; every naming event goes to an append-only ledger.
// - Child results are delivered back to the parent (session_wait, or an automatic
//   continuation turn when the parent is idle), like Claude Code side sessions.
// The LLM runner is injected (configureRuntime) to avoid a circular import with agent.js.
// =========================================================================
import crypto from 'node:crypto';
import {memoryEngineVersion} from './memoryDecisions.js';
import {livePlanVersion} from './agentPlan.js';
import { openJob, pendingJobs, dropJob, DEFAULT_PERSISTENT_LIMITS } from './persistentStore.js';
import fs from 'node:fs';
import path from 'node:path';
import {autoArchive,scheduleBrief} from './conversationArchive.js';
import { DATA_DIR, bumpSessionRev, loadSessions, loadSettings, mutateSessions, readJsonDurable, writeJsonAtomic } from './config.js';
import { notifyPush } from './push.js';

const REGISTRY_PATH = path.join(DATA_DIR, 'session-registry.json');
const LEDGER_PATH = path.join(DATA_DIR, 'session-ledger.json');
// Queued messages, queued child tasks and pending mid-turn inputs (restored after a restart)
const QUEUE_PATH = path.join(DATA_DIR, 'runtime-queue.json');

export const MAX_ORCHESTRATION_DEPTH = 4;
const DEFAULT_MAX_CONCURRENT = 4;
const MAX_AUTO_CONTINUES = 12;
const SNAPSHOT_THROTTLE_MS = 500;
const PERSIST_THROTTLE_MS = 10_000; // background runs and detached browser turns
const ATTACHED_PERSIST_MS = 15_000; // browser turns whose page is still attached
const CLIENT_SAVE_GRACE_MS = 4000;
const REPORT_LIMIT = 12_000; // stored per report
const EVENT_REPORT_BUDGET = 30_000; // all reports in one automatic parent turn
const EVENT_REPORT_MIN = 3_000;
const QUEUE_ATTACHMENT_LIMIT = 8 * 1024 * 1024; // serialized attachments kept per queued message
// Orchestration cost caps (settings, see config.js). A refusal is an Error whose message starts with "한도:".
const CAP_DEFAULTS = { spawnsPerTurn: 6, descendants: 12, hops: 8 };
export const RESTART_NOTICE = '서버가 다시 시작되어 이 응답이 중단됐어요';
const SAVE_FAILED = '저장 실패';

/** Outcomes of a finished turn (done event `outcome`, shared contract C1). */
export const OUTCOMES = new Set(['completed', 'unverified', 'pending', 'paused', 'failed', 'stopped', 'truncated']);
// Registry status of a finished turn: 'done' only for completed. Other outcomes keep their own name.
const STATUS_FOR_OUTCOME = { completed: 'done', failed: 'error', stopped: 'stopped', unverified: 'unverified',
  pending: 'pending', paused: 'paused', truncated: 'truncated' };
const STATUS_TEXT = { unverified: '검증 보류', pending: '미완료', paused: '일시정지', truncated: '잘림',
  error: '실패', stopped: '중지됨', interrupted: '중단됨' };
export function statusForOutcome(outcome) {
  return STATUS_FOR_OUTCOME[outcome] || 'done';
}
/** Human-readable status for reports: 'done' stays 'done'; others become e.g. "검증 보류 (unverified)". */
export function statusText(status) {
  const label = STATUS_TEXT[status];
  return label ? `${label} (${status})` : status;
}

/** Cut a report to `max` chars with an explicit marker telling the reader how to get the rest. */
function clipReport(text, max, sessionId) {
  const s = String(text || '');
  if (s.length <= max) return s;
  return `${s.slice(0, max)}\n\n…(보고가 길어 ${s.length.toLocaleString()}자 중 ${max.toLocaleString()}자만 포함 — 전체는 session_read("${sessionId}")로 확인)`;
}

const OPEN_STEP = new Set(['pending', 'in_progress']);

let deps = { runStream: null, abortRun: null };
export function configureRuntime(next) {
  deps = { ...deps, ...next };
}

// ---------- persistent registry & ledger ----------
// Both are flushed to disk and keep a `.bak` of the previous version. A corrupt file is moved aside and
// the backup is used, so a damaged file never silently turns into an empty registry (config.js).
const registry = readJsonDurable(REGISTRY_PATH, { sessions: {} },
  (d) => d && typeof d === 'object' && !Array.isArray(d), 'session-registry.json');
if (!registry.sessions || typeof registry.sessions !== 'object') registry.sessions = {};
const ledger = readJsonDurable(LEDGER_PATH, [], Array.isArray, 'session-ledger.json');
const savedQueue = readJsonDurable(QUEUE_PATH, null, (d) => d && typeof d === 'object' && d.version === 1,
  'runtime-queue.json');

// A restart kills in-flight runs: mark them so nobody waits forever. Turns that were running keep their
// `activeTurn` until recoverAfterRestart() has written the interruption into the stored conversation.
// `bootCut`: sessions busy at the restart without a recorded turn (registry from before turns were tracked).
const bootCut = new Set();
for (const e of Object.values(registry.sessions)) {
  if (e.status === 'running' || e.status === 'queued') {
    if (!e.activeTurn) bootCut.add(e.id);
    e.status = 'interrupted';
    e.lastError = '서버 재시작으로 실행이 중단되었습니다.';
  }
}

const STATE_WRITE = { flush: true, backup: true };
let registryTimer = null;
let registryWrite = null;
function writeRegistryNow() {
  if (registryTimer) {
    clearTimeout(registryTimer);
    registryTimer = null;
  }
  registryWrite = writeJsonAtomic(REGISTRY_PATH, registry, STATE_WRITE);
  return registryWrite;
}
function persistRegistry(delay = 300) {
  if (registryTimer) return;
  registryTimer = setTimeout(() => {
    registryTimer = null;
    writeRegistryNow().catch((err) => {
      // writeJsonAtomic already retried. Keep the in-memory state and try again a little later.
      console.error('[runtime] registry write failed:', err.message);
      persistRegistry(5000);
    });
  }, delay);
}
/**
 * Write the registry now at the end of a run. If it still fails after the retries, the run must not
 * look finished: its entry turns to status 'error' with lastError "저장 실패" (kept trying later).
 */
function flushRegistryOrFlag(entry) {
  writeRegistryNow().catch((err) => {
    console.error('[runtime] registry write failed:', err.message);
    if (entry && entry.status !== 'deleted') {
      entry.status = 'error';
      entry.lastError = SAVE_FAILED;
      emitStatus(entry.id);
    }
    persistRegistry(5000);
  });
}
let ledgerTimer = null;
function writeLedgerNow() {
  if (ledgerTimer) {
    clearTimeout(ledgerTimer);
    ledgerTimer = null;
  }
  return writeJsonAtomic(LEDGER_PATH, ledger, STATE_WRITE);
}
function persistLedger() {
  if (ledgerTimer) return;
  ledgerTimer = setTimeout(() => {
    ledgerTimer = null;
    writeLedgerNow().catch((err) => console.error('[runtime] ledger write failed:', err.message));
  }, 300);
}

export function newSessionId() {
  return crypto.randomUUID();
}

function nowIso() {
  return new Date().toISOString();
}

function shortId(id) {
  return String(id || '').slice(0, 8);
}

// ---------- in-memory run state ----------
const runs = new Map(); // sessionId -> run state
const queues = new Map(); // sessionId -> [{ id, text, attachments, origin, from, enqueuedAt, hop }]
const externalBusy = new Set(); // sessions streamed by a browser (/api/chat/stream)
const awaitingClientSave = new Map(); // sessionId -> timer (browser save pending after its run)
const waiters = new Set(); // { ids:Set, mode, resolve }
const subscribers = new Map(); // SSE response -> client id of that browser page (or null)
const pendingStarts = []; // new session IDs and suspended runs ready to resume, FIFO
const waitDependencies = new Map();
// Browser-driven turns mirrored on the server (see "browser-driven runs" below)
const externalRuns = new Map(); // sessionId -> mirror state
let activeCount = 0;

function maxConcurrent() {
  const v = Number(loadSettings().orchestratorMaxConcurrent);
  return Number.isFinite(v) && v >= 1 ? Math.min(32, Math.floor(v)) : DEFAULT_MAX_CONCURRENT;
}

function capSettings() {
  const s = loadSettings();
  const pick = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 1 ? Math.min(1000, Math.floor(Number(v))) : d);
  return {
    spawnsPerTurn: pick(s.orchestrationMaxSpawnsPerTurn, CAP_DEFAULTS.spawnsPerTurn),
    descendants: pick(s.orchestrationMaxDescendants, CAP_DEFAULTS.descendants),
    hops: pick(s.orchestrationMaxHops, CAP_DEFAULTS.hops),
  };
}

// ---------- durable queues (data/runtime-queue.json) ----------
// Queued messages (including the first task of a child session) and pending mid-turn inputs of
// non-Persistent turns are written atomically on every change and restored by recoverAfterRestart().
// Persistent turns keep their inputs in their own job file (persistentStore.js).
const durableAttachments = new WeakMap(); // queue item -> what is written for its attachments
function durableAttachmentFields(item) {
  if (!item.attachments?.length) return {};
  let form = durableAttachments.get(item);
  if (!form) {
    let size = Infinity;
    try {
      size = JSON.stringify(item.attachments).length;
    } catch {}
    form = size <= QUEUE_ATTACHMENT_LIMIT
      ? { attachments: item.attachments }
      : { attachments: lightAttachments(item.attachments),
          attachmentsDropped: item.attachments.map((a) => String(a?.name || 'attachment').slice(0, 120)) };
    durableAttachments.set(item, form);
  }
  return form;
}
function queueSnapshot() {
  const snap = { version: 1, queues: {}, inputs: {} };
  const durable = (it) => ({ ...it, ...durableAttachmentFields(it) });
  // A message taken from the queue stays saved until its turn is in the stored conversation
  for (const run of runs.values()) {
    if (!run.recorded && run.item && !run.item.restored) snap.queues[run.sessionId] = [durable(run.item)];
  }
  for (const [sessionId, q] of queues) {
    const items = q.filter((it) => !it.restored).map(durable);
    if (items.length) snap.queues[sessionId] = [...(snap.queues[sessionId] || []), ...items];
  }
  for (const turn of [...runs.values(), ...externalRuns.values()]) {
    const input = turn.input;
    if (!input?.data || input === turn.job || turn.finished) continue;
    const pending = input.data.inputs.slice(input.data.state?.consumed || 0);
    if (!pending.length) continue;
    snap.inputs[turn.sessionId] = {
      runId: turn.runId,
      hop: turn.hop || 0,
      items: pending.map(({ id, text, origin, from, at, attachmentNames }) => ({ id, text, origin, from, at, attachmentNames })),
    };
  }
  return snap;
}
// Until recoverAfterRestart() has merged a saved queue file, never overwrite it.
let queueRestored = savedQueue === null;
let queueTimer = null;
let lastQueueText = null;
function writeQueueNow() {
  if (queueTimer) {
    clearTimeout(queueTimer);
    queueTimer = null;
  }
  if (!queueRestored) return Promise.resolve();
  const snap = queueSnapshot();
  const text = JSON.stringify(snap);
  if (text === lastQueueText) return Promise.resolve();
  lastQueueText = text;
  return writeJsonAtomic(QUEUE_PATH, { ...snap, savedAt: nowIso() }, STATE_WRITE).catch((err) => {
    lastQueueText = null;
    console.error('[runtime] queue write failed:', err.message);
    scheduleQueueSave(5000);
  });
}
function scheduleQueueSave(delay = 40) {
  if (queueTimer) return;
  queueTimer = setTimeout(() => {
    queueTimer = null;
    writeQueueNow();
  }, delay);
}

/** Write registry, ledger and queues now (server shutdown, tests). */
export async function flushRuntimeState() {
  await Promise.allSettled([writeRegistryNow(), writeLedgerNow(), writeQueueNow()]);
}

// ---------- events (SSE fan-out) ----------
// `except`: client id that must not receive the event (the page that is streaming the turn itself).
// `data` may be a function so a large payload is only built when someone will receive it.
function broadcast(event, data, { except = null } = {}) {
  let payload = null;
  for (const [res, clientId] of subscribers) {
    if (res.writableEnded || res.destroyed) {
      subscribers.delete(res);
      continue;
    }
    if (except && clientId === except) continue;
    // A phone that stopped reading would pile up snapshots in memory: drop it, its EventSource reconnects and reloads
    if (res.writableLength > 8_000_000) {
      subscribers.delete(res);
      res.destroy();
      continue;
    }
    if (payload === null) payload = `event: ${event}\ndata: ${JSON.stringify(typeof data === 'function' ? data() : data)}\n\n`;
    try {
      res.write(payload);
    } catch {
      subscribers.delete(res);
    }
  }
}

export function subscribeRuntimeEvents(res, clientId = null) {
  subscribers.set(res, clientId ? String(clientId).slice(0, 80) : null);
  res.write(`event: state\ndata: ${JSON.stringify(getRuntimeState())}\n\n`);
  const ping = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {}
  }, 25_000);
  res.on('close', () => {
    clearInterval(ping);
    subscribers.delete(res);
  });
}

/**
 * What a live turn waits for: a parked wait ('approval', 'retry', 'condition'), a tool approval card, or a plan
 * that became ready for approval in this turn. Page-started turns report it too (other devices watch them).
 */
function waitingOf(run, ext) {
  const parked = run?.parked || ext?.waitingFor;
  const st = (run || ext)?.st;
  const toolApproval = st?.assistant?.tools?.some((t) => t?.status === 'approval');
  if (parked) return { waitingFor: parked, approvalKind: parked === 'approval' ? 'tool' : undefined };
  if (toolApproval) return { waitingFor: 'approval', approvalKind: 'tool' };
  if (st?.planAwaitsApproval && !st.done) return { waitingFor: 'approval', approvalKind: 'plan' };
  return {};
}

// A message the user typed that waits for its own turn. A saved Persistent run being resumed is not one.
const typedByUser = (item) => item.origin === 'user' && !item.restored;
function waitingMessages(id) {
  const items = (queues.get(id) || []).filter(typedByUser);
  return items.length ? items.map((it) => ({ id: it.id, preview: String(it.text || '').slice(0, 120),
    files: it.attachments?.length || undefined, at: Date.parse(it.enqueuedAt) || undefined })) : undefined;
}

function entryView(e) {
  if (!e) return null;
  const run = runs.get(e.id);
  const ext = externalRuns.get(e.id);
  const waiting = run || ext ? waitingOf(run, ext) : {};
  return {
    id: e.id,
    name: e.name,
    kind: e.kind || 'session',
    parentId: e.parentId || null,
    rootId: e.rootId || e.id,
    depth: e.depth || 0,
    status: run || ext ? 'running' : e.status || 'idle',
    // Result of the last finished turn (shared contract C1). `status` is 'done' only for 'completed'.
    outcome: e.outcome || undefined,
    verified: typeof e.verified === 'boolean' ? e.verified : undefined,
    // A turn started by a browser: `detached` once that browser went away and the server carries on
    external: ext ? { detached: ext.detached, mode: ext.mode } : undefined,
    queue: (queues.get(e.id) || []).length,
    waiting: waitingMessages(e.id),
    turnInput: (run||ext)?.input?.accepting ? {
      runId:(run||ext).runId, pending:(run||ext).input.waitingInputs, stage:(run||ext).input.stage,
    } : undefined,
    persistent: (run || ext)?.job?.view,
    waitingFor: waiting.waitingFor,
    approvalKind: waiting.approvalKind,
    runningSince: run?.startedAt || ext?.startedAt || null,
    lastReport: e.lastReport ? String(e.lastReport).slice(0, 600) : '',
    lastError: e.lastError || '',
    updatedAt: e.updatedAt || e.createdAt || null,
    createdAt: e.createdAt || null,
    runCount: e.runCount || 0,
    unreadReports: (e.inbox || []).filter((r) => !r.delivered).length,
  };
}

function emitStatus(id) {
  const v = entryView(registry.sessions[id]);
  if (v) broadcast('status', v);
}

export function getRuntimeState() {
  return {
    persistentVersion: 2,
    agentRuntimeVersion: 4, proToolsVersion: 1, projectScaleVersion: 1, memoryEngineVersion,
    streamGuardVersion: 1,
    turnInputVersion: 2, evidenceRecoveryVersion: 1, livePlanVersion,
    customToolVersion: 1,
    maxConcurrent: maxConcurrent(),
    active: activeCount,
    parked: [...runs.values()].filter(r=>r.parked).length,
    // Cost caps in force and the limits a Persistent run gets when none are set (C6, C8)
    orchestrationLimits: capSettings(),
    persistentDefaults: DEFAULT_PERSISTENT_LIMITS,
    sessions: Object.values(registry.sessions).map(entryView),
  };
}

// ---------- registry / ledger operations ----------
function appendLedger(entry) {
  const rec = { seq: ledger.length + 1, at: nowIso(), ...entry };
  ledger.push(rec);
  persistLedger();
  broadcast('ledger', rec);
  return rec;
}

export function getLedger({ sessionId } = {}) {
  return sessionId ? ledger.filter((l) => l.sessionId === sessionId) : ledger.slice(-500);
}

function ensureEntry(id, fields = {}) {
  let e = registry.sessions[id];
  if (!e) {
    e = registry.sessions[id] = {
      id,
      name: fields.name || '새 세션',
      kind: fields.kind || 'session',
      parentId: fields.parentId || null,
      rootId: fields.rootId || id,
      depth: fields.depth || 0,
      status: 'idle',
      createdAt: nowIso(),
      updatedAt: nowIso(),
      runCount: 0,
      inbox: [],
      autoContinues: 0,
    };
  }
  return e;
}

/** Called for every browser save: registers new sessions and records renames in the ledger. */
export function noteSessionSaved(session, { previousTitle, isNew }) {
  if (!session?.id) return;
  const e = ensureEntry(session.id, {
    name: session.title,
    kind: session.kind,
    parentId: session.parentId,
    rootId: session.rootId,
    depth: session.depth,
  });
  if (isNew) {
    appendLedger({ event: 'created', sessionId: session.id, name: session.title, parentId: session.parentId || null, by: 'user' });
  } else if (previousTitle !== undefined && previousTitle !== session.title) {
    appendLedger({ event: 'renamed', sessionId: session.id, oldName: previousTitle, newName: session.title, by: 'user' });
  }
  e.name = session.title;
  e.updatedAt = nowIso();
  // The server could not store this turn, but the page has just saved it: the turn is not lost.
  if (e.status === 'error' && e.lastError === SAVE_FAILED && e.saveFailedMessageId &&
      session.messages?.some((m) => m?.id === e.saveFailedMessageId)) {
    e.status = queues.get(session.id)?.length ? 'queued' : statusForOutcome(e.outcome);
    e.lastError = '';
    delete e.saveFailedMessageId;
  }
  persistRegistry();
  emitStatus(session.id);
  // A browser run of this session just finished and its save arrived -> safe to continue.
  if (awaitingClientSave.has(session.id)) {
    clearTimeout(awaitingClientSave.get(session.id));
    awaitingClientSave.delete(session.id);
    afterSessionIdle(session.id);
  }
}

export function noteSessionDeleted(id) {
  const e = registry.sessions[id];
  if (!e) return;
  stopSession(id, { reason: 'deleted' });
  appendLedger({ event: 'deleted', sessionId: id, name: e.name, by: 'user' });
  e.status = 'deleted';
  delete e.approaches;
  e.deletedAt = nowIso();
  persistRegistry();
  emitStatus(id);
}

/** A deleted session: a page that still holds a copy must not store it again. */
export function isSessionDeleted(id) {
  return registry.sessions[id]?.status === 'deleted';
}

/** True while any session runs or has work queued (a backup restore has to wait). */
export function anySessionBusy() {
  return runs.size > 0 || externalBusy.size > 0 || externalRuns.size > 0 || awaitingClientSave.size > 0 ||
    [...queues.values()].some((q) => q.length > 0);
}

/** Sessions that came back with a restored backup: one deleted since then is usable again. */
export function adoptRestoredSessions() {
  for (const s of loadSessions()) {
    const e = registry.sessions[s?.id];
    if (!e) continue;
    e.name = s.title || e.name;
    if (e.status !== 'deleted') continue;
    e.status = 'idle';
    delete e.deletedAt;
  }
  bootstrapRegistry();
  persistRegistry();
  broadcast('state', () => getRuntimeState());
}

/** Bring legacy sessions (created before the registry existed) under tracking, once. */
export function bootstrapRegistry() {
  let added = 0;
  for (const s of loadSessions()) {
    if (!s?.id || registry.sessions[s.id]) continue;
    ensureEntry(s.id, { name: s.title, kind: s.kind, parentId: s.parentId, rootId: s.rootId, depth: s.depth });
    appendLedger({ event: 'imported', sessionId: s.id, name: s.title, by: 'system' });
    added++;
  }
  if (added) persistRegistry();
  return added;
}

export async function renameSession(id, newName, by = 'user') {
  const name = String(newName || '').trim().slice(0, 120);
  if (!name) throw new Error('새 이름이 비어 있습니다.');
  let oldName = '';
  const updated = await mutateSessions((list) => {
    const s = list.find((x) => x.id === id);
    if (!s) throw new Error(`세션을 찾을 수 없습니다: ${id}`);
    oldName = s.title;
    s.title = name;
    s.updatedAt = nowIso();
    s.runtimeRev = (s.runtimeRev || 0) + 1;
    bumpSessionRev(s);
    // A copy saved from an older revision (a turn that was running meanwhile) keeps this name
    s.titleRev = s.rev;
    return { ...s };
  });
  const e = ensureEntry(id, { name });
  e.name = name;
  e.updatedAt = nowIso();
  persistRegistry();
  if (oldName !== name) appendLedger({ event: 'renamed', sessionId: id, oldName, newName: name, by });
  emitStatus(id);
  broadcast('session_saved', { sessionId: id, runtimeRev: updated.runtimeRev });
  return { id, oldName, name };
}

/**
 * Resolve a session reference: full UUID, an id prefix (>= 6 chars), the current name, or a
 * previous name from the ledger. Names are matched within the caller's tree first.
 */
export function resolveSessionRef(ref, { scopeRootId } = {}) {
  const raw = String(ref || '').trim();
  if (!raw) throw new Error('세션 지정이 비어 있습니다 (id 또는 이름).');
  const live = Object.values(registry.sessions).filter((e) => e.status !== 'deleted');
  const exact = live.find((e) => e.id === raw);
  if (exact) return exact.id;
  if (raw.length >= 6) {
    const pref = live.filter((e) => e.id.startsWith(raw));
    if (pref.length === 1) return pref[0].id;
  }
  const lower = raw.toLowerCase();
  const pick = (cands, label) => {
    if (cands.length === 0) return null;
    const scoped = scopeRootId ? cands.filter((e) => (e.rootId || e.id) === scopeRootId) : [];
    const pool = scoped.length ? scoped : cands;
    if (pool.length === 1) return pool[0].id;
    throw new Error(
      `"${raw}"(${label})에 해당하는 세션이 여러 개입니다. id로 지정하세요: ` +
        pool.map((e) => `${e.name} (${e.id})`).join(', ')
    );
  };
  const byName = pick(live.filter((e) => String(e.name).toLowerCase() === lower), '현재 이름');
  if (byName) return byName;
  const pastIds = new Set(
    ledger
      .filter((l) => l.event === 'renamed' && String(l.oldName || '').toLowerCase() === lower)
      .map((l) => l.sessionId)
  );
  const byOld = pick(live.filter((e) => pastIds.has(e.id)), '이전 이름');
  if (byOld) return byOld;
  throw new Error(`세션을 찾을 수 없습니다: "${raw}"`);
}

export function getEntry(id) {
  return registry.sessions[id] || null;
}

// Keep only short strategy summaries when a task pauses for the user.
// Never transfer a previous session's plan or its permissions to the next run.
export function preserveApproaches(id, state) {
  const entry = registry.sessions[id];
  if (!entry || entry.status === 'deleted') return;
  if (state.plan?.steps?.some(s => OPEN_STEP.has(s.status)) && state.strategies.length) {
    entry.approaches = { createdAt: state.plan.createdAt, attempts: state.strategies.slice(-12) };
  } else delete entry.approaches;
  persistRegistry();
}

/** Remember how a (browser-driven) session runs, so the runtime can continue it the same way. */
export function recordOwnRunConfig(sessionId, config, nameHint) {
  if (!sessionId || !config) return;
  const e = ensureEntry(sessionId, { name: nameHint });
  e.ownRunConfig = {
    photoMode: config.photoMode,
    model: config.model,
    systemPrompt: config.systemPrompt || '',
    permissionMode: config.permissionMode,
    modelCapabilities: config.modelCapabilities || {},
    workspacePath: config.workspacePath,
    workspacePaths: config.workspacePath ? [config.workspacePath] : undefined,
    temperature: config.temperature,
    reasoningEffort: config.reasoningEffort,
    maxTokens: config.maxTokens,
    veniceParameters: config.veniceParameters,
  };
  persistRegistry();
}

export function listChildren(parentId, { recursive = false } = {}) {
  const out = [];
  const walk = (pid) => {
    for (const e of Object.values(registry.sessions)) {
      if (e.parentId === pid && e.status !== 'deleted') {
        out.push(e);
        if (recursive) walk(e.id);
      }
    }
  };
  walk(parentId);
  return out;
}

export function isSessionBusy(id) {
  return runs.has(id) || externalBusy.has(id);
}

export function isRuntimeRunning(id) {
  return runs.has(id);
}

// ---------- orchestration cost caps ----------
// The live turn of a session (background run or browser-driven turn), if any.
function currentTurn(sessionId) {
  return runs.get(sessionId) || externalRuns.get(sessionId) || null;
}
// Session-to-session messages since the last user message: a user turn is hop 0, a message sent by a
// session is its turn's hop + 1, and the turn it starts carries that hop (shared contract C8).
function hopOf(sessionId) {
  return sessionId ? currentTurn(sessionId)?.hop || 0 : 0;
}
function assertHop(hop) {
  const { hops } = capSettings();
  if (hop > hops) {
    throw new Error(`한도: 사용자 메시지 없이 세션끼리 주고받은 메시지가 ${hops}회를 넘었습니다. ` +
      '같은 작업을 반복하지 말고 지금까지의 결과를 사용자에게 보고하세요. 사용자가 새 메시지를 보내면 다시 이어갈 수 있습니다.');
  }
}
function isLive(e) {
  return runs.has(e.id) || externalRuns.has(e.id) || externalBusy.has(e.id) || (queues.get(e.id) || []).length > 0 ||
    e.status === 'queued' || e.status === 'running';
}
const spawnsInFlight = new Map(); // rootId -> spawns between their cap check and their first queued task
/**
 * Spawn caps of an agent-driven spawn: per turn of the parent, and live descendants under one root.
 * Reserves the slots at once (concurrent spawns cannot both pass); returns the release function.
 */
function reserveSpawn(parentEntry) {
  const caps = capSettings();
  const turn = currentTurn(parentEntry.id);
  if (turn && (turn.spawned || 0) >= caps.spawnsPerTurn) {
    throw new Error(`한도: 한 턴에 자식 세션은 ${caps.spawnsPerTurn}개까지 만들 수 있습니다. ` +
      '이미 만든 자식의 보고를 session_wait로 받아 정리한 뒤 다음 턴에 이어가세요.');
  }
  const rootId = parentEntry.rootId || parentEntry.id;
  const live = Object.values(registry.sessions).filter((e) =>
    e.id !== rootId && e.status !== 'deleted' && (e.rootId || e.id) === rootId && isLive(e)).length;
  if (live + (spawnsInFlight.get(rootId) || 0) >= caps.descendants) {
    throw new Error(`한도: 한 작업 트리에서 동시에 실행·대기 중인 하위 세션은 ${caps.descendants}개까지입니다. ` +
      '실행 중인 세션이 끝나기를 기다리거나(session_wait) 필요 없는 세션을 중지한 뒤 다시 시도하세요.');
  }
  if (turn) turn.spawned = (turn.spawned || 0) + 1;
  spawnsInFlight.set(rootId, (spawnsInFlight.get(rootId) || 0) + 1);
  let released = false;
  return (failed) => {
    if (released) return;
    released = true;
    const left = (spawnsInFlight.get(rootId) || 1) - 1;
    if (left > 0) spawnsInFlight.set(rootId, left);
    else spawnsInFlight.delete(rootId);
    if (failed && turn) turn.spawned = Math.max(0, (turn.spawned || 1) - 1);
  };
}

// ---------- browser-run coordination ----------
export function markExternalRun(sessionId, busy) {
  if (!sessionId) return;
  if (busy) {
    externalBusy.add(sessionId);
    const e = registry.sessions[sessionId];
    if (e) {
      e.autoContinues = 0; // a user-driven turn resets the auto-continue budget
      delete e.holdAutoContinue;
      persistRegistry();
    }
    return;
  }
  externalBusy.delete(sessionId);
  // Wait for the browser's session save before the runtime touches this session.
  if (awaitingClientSave.has(sessionId)) clearTimeout(awaitingClientSave.get(sessionId));
  awaitingClientSave.set(
    sessionId,
    setTimeout(() => {
      awaitingClientSave.delete(sessionId);
      afterSessionIdle(sessionId);
    }, CLIENT_SAVE_GRACE_MS)
  );
}

// ---------- spawning & messaging ----------
export async function spawnChildSession({
  parentId,
  name,
  task,
  kind = 'session',
  config = {},
  toolProfile,
  by = 'agent',
}) {
  const text = String(task || '').trim();
  if (!text) throw new Error('자식 세션에 줄 작업 지시(task)가 비어 있습니다.');
  const parentEntry = parentId ? registry.sessions[parentId] || ensureEntry(parentId, { name: config.parentName }) : null;
  const depth = parentEntry ? (parentEntry.depth || 0) + 1 : 0;
  if (depth > MAX_ORCHESTRATION_DEPTH) {
    throw new Error(`오케스트레이션 깊이 한도(${MAX_ORCHESTRATION_DEPTH})를 넘습니다.`);
  }
  // Cost caps for agent-driven fan-out (a user spawning from the UI is not limited here)
  const agentSpawn = by !== 'user';
  const hop = parentId && agentSpawn ? hopOf(parentId) + 1 : 0;
  let release = () => {};
  if (parentEntry && agentSpawn) {
    assertHop(hop);
    release = reserveSpawn(parentEntry);
  }
  try {
    return await createChildSession({ parentId, parentEntry, depth, name, text, kind, config, toolProfile, by, hop });
  } catch (err) {
    release(true);
    throw err;
  } finally {
    release(false);
  }
}

async function createChildSession({ parentId, parentEntry, depth, name, text, kind, config, toolProfile, by, hop }) {
  const id = newSessionId();
  const title = String(name || '').trim().slice(0, 120) || `${kind === 'agent' ? 'Agent' : 'Child'} ${shortId(id)}`;
  const rootId = parentEntry ? parentEntry.rootId || parentEntry.id : id;
  const runConfig = {
    photoMode: parentId ? 'off' : config.photoMode,
    model: config.model || loadSettings().defaultAgentModel,
    systemPrompt: config.systemPrompt || '',
    permissionMode: config.permissionMode || loadSettings().permissionMode || 'ask',
    modelCapabilities: config.modelCapabilities || {},
    workspacePath: config.workspacePath || loadSettings().workspacePath,
    toolProfile: toolProfile || (kind === 'agent' ? 'readonly' : 'full'),
    temperature: config.temperature,
    reasoningEffort: config.reasoningEffort,
    maxTokens: config.maxTokens,
    veniceParameters: config.veniceParameters,
  };
  const session = {
    id,
    title,
    mode: 'agent',
    model: runConfig.model,
    workspacePath: runConfig.workspacePath,
    workspacePaths: [runConfig.workspacePath],
    messages: [],
    parentId: parentId || null,
    rootId,
    depth,
    kind,
    runConfig,
    runtimeRev: 1,
    rev: 1,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  await mutateSessions((list) => {
    list.unshift(session);
  });
  const e = ensureEntry(id, { name: title, kind, parentId, rootId, depth });
  e.spawnedBy = by;
  persistRegistry();
  appendLedger({ event: 'spawned', sessionId: id, name: title, parentId: parentId || null, kind, by });
  broadcast('session_created', { session });
  enqueueMessage(id, { text, origin: parentId ? 'parent' : 'user', from: parentId || null, hop });
  return { id, name: title, kind, depth, status: entryView(registry.sessions[id]).status };
}

// Legacy Persistent clients address the assistant message rather than the run ID.
export function steerSession(sessionId, assistantId, text) {
  const run = runs.get(sessionId) || externalRuns.get(sessionId);
  if (!run?.job || run.stopReason) throw new Error('지금 지시를 받을 수 있는 Persistent 작업이 없습니다.');
  run.job.steer(text, assistantId);
}

// Rejoin the exact saved turn. Never append a synthetic user request. A crash
// in the middle of a mutation or permission prompt needs human reconciliation.
// Returns the sessions it resumed or closed; recoverAfterRestart() handles every other cut turn.
export async function restorePersistentRuns() {
  const handled = new Set();
  const records = pendingJobs();
  if (!records.length) return handled;
  const sessions = loadSessions();
  for (const saved of records) {
    const { sessionId: id, userId, assistantId, config, state } = saved;
    const session = sessions.find(s => s.id === id);
    if (isSessionBusy(id)) continue;
    const [user, answer] = session?.messages?.slice(-2) || [];
    if (!session || session.mode !== 'agent' || registry.sessions[id]?.status === 'deleted' ||
        !user || user.id !== userId || user.role !== 'user' || answer?.id !== assistantId ||
        answer.role !== 'assistant' || !state || !config.workspacePath ||
        path.resolve(session.workspacePath || loadSettings().workspacePath) !== path.resolve(config.workspacePath)) {
      dropJob(id);
      continue;
    }
    const entry = ensureEntry(id, { name: session.title });
    // Files are not in the journal, neither those of the request nor those sent during the run
    const filesLost = state.missingAttachment || saved.inputs?.some((d) => d.attachmentNames?.length);
    const blocked = state.inFlight || state.plan?.readyForApproval || state.rejected || filesLost;
    if (blocked) {
      const note = state.inFlight ? '서버 재시작 시 ' + state.inFlight + ' 실행 또는 승인 여부가 불확실합니다. 중복 실행을 막기 위해 현재 결과를 먼저 확인해 주세요.'
        : filesLost ? '서버 재시작 후 첨부 자료를 복구할 수 없습니다. 자료를 다시 첨부해 주세요.'
        : '사용자의 확인이나 승인이 필요합니다.';
      let partial = '';
      await mutateSessions(list => {
        const s = list.find(x => x.id === id);
        if (s?.messages?.at(-1)?.id !== assistantId) return;
        const a = s.messages.at(-1);
        partial = String(a.content || '').trim();
        a.content = (a.content || '') + '\n\n' + note;
        a.tools = a.tools?.map(t => ['approval','running'].includes(t.status)
          ? { ...t, status: 'error', output: note, approvalId: undefined, meta: { ...(t.meta || {}), interrupted: true } } : t);
        a.outcome = 'failed';
        a.interrupted = true;
        s.plan = state.plan || s.plan;
        s.runtimeRev = (s.runtimeRev || 0) + 1;
        bumpSessionRev(s);
      });
      entry.status = queues.get(id)?.length ? 'queued' : 'interrupted';
      entry.lastError = note;
      entry.outcome = 'failed';
      entry.verified = false;
      reportInterruption(entry, partial, note);
      delete entry.activeTurn;
      dropJob(id);
      handled.add(id);
      emitStatus(id);
      persistRegistry();
      continue;
    }
    entry.status = 'queued';
    // The resumed turn runs first; messages queued behind it before the restart follow.
    queues.set(id, [{ id: crypto.randomUUID(), origin: 'user', text: user.content, persistentMode: true, restored: saved },
      ...(queues.get(id) || [])]);
    handled.add(id);
    pump(id);
  }
  return handled;
}

// ---------- restart recovery ----------
const parentsToContinue = new Set();
const fixInterruptedTool = (note) => (t) => ['running', 'approval'].includes(t?.status)
  ? { ...t, status: 'error', approvalId: undefined, output: t.output ? `${t.output}\n\n${note}` : note,
      meta: { ...(t.meta || {}), interrupted: true } }
  : t;

/** A child's turn ended without a report (restart): tell its parent, like any other child report. */
function reportInterruption(entry, partial, note) {
  if (!entry?.parentId) return;
  const parent = registry.sessions[entry.parentId];
  if (!parent || parent.status === 'deleted') return;
  parent.inbox = parent.inbox || [];
  const text = `${partial ? `${partial}\n\n` : ''}⚠️ ${note}`;
  parent.inbox.push({
    id: crypto.randomUUID(), from: entry.id, name: entry.name, kind: entry.kind || 'session',
    status: 'interrupted', outcome: 'failed', verified: false, interrupted: true,
    text: clipReport(text, REPORT_LIMIT, entry.id), at: nowIso(), delivered: false,
    hop: (entry.activeTurn?.hop || 0) + 1,
  });
  parentsToContinue.add(parent.id);
  persistRegistry();
}

/** Write the interruption of a turn that was cut by a restart into its stored conversation. */
async function interruptTurn(e, { legacy = false } = {}) {
  const turn = e.activeTurn || null;
  const note = `${RESTART_NOTICE}.`;
  let partial = '';
  await mutateSessions((list) => {
    const s = list.find((x) => x.id === e.id);
    if (!s || !Array.isArray(s.messages)) return;
    let a = turn?.assistantId ? s.messages.find((m) => m?.id === turn.assistantId && m.role === 'assistant') : null;
    if (!a && legacy) {
      // Registry from before turns were tracked: only a visibly unfinished last answer is touched.
      const last = s.messages.at(-1);
      if (last?.role === 'assistant' && (!String(last.content || '').trim() ||
          last.tools?.some((t) => ['running', 'approval'].includes(t?.status)))) a = last;
    }
    if (!a || a.interrupted) return;
    partial = String(a.content || '').trim();
    if (!partial) dropTextParts(a);
    a.content = `${partial ? `${a.content}\n\n` : ''}⚠️ ${note}`;
    if (Array.isArray(a.tools)) a.tools = a.tools.map(fixInterruptedTool(note));
    a.outcome = 'failed';
    a.interrupted = true;
    s.runtimeRev = (s.runtimeRev || 0) + 1;
    bumpSessionRev(s);
    s.updatedAt = nowIso();
  });
  e.status = queues.get(e.id)?.length ? 'queued' : 'interrupted';
  e.outcome = 'failed';
  e.verified = false;
  e.lastError = note;
  e.updatedAt = nowIso();
  reportInterruption(e, partial, note);
  delete e.activeTurn;
  persistRegistry();
  emitStatus(e.id);
}

function noteDroppedAttachments(text, names) {
  if (!names?.length) return text;
  return `${text || ''}\n\n[서버 재시작으로 첨부 ${names.length}개를 복구하지 못했습니다: ${names.slice(0, 8).join(', ')}. 필요하면 다시 첨부해 달라고 요청하세요.]`.trim();
}

/**
 * A mid-turn input that its turn never read: a child's report returns to the inbox (nothing to queue then),
 * a message becomes a queue item, so it starts the next turn.
 */
function unreadInput(e, input, hop) {
  if (input.origin === 'event' && input.from) {
    const report = (e.inbox || []).find((r) => r.from === input.from && r.delivered && r.text === input.text);
    if (report) report.delivered = false;
    else (e.inbox ||= []).push({ id: crypto.randomUUID(), from: input.from, name: registry.sessions[input.from]?.name || input.from,
      kind: registry.sessions[input.from]?.kind || 'session', status: statusForOutcome(registry.sessions[input.from]?.outcome),
      outcome: registry.sessions[input.from]?.outcome, text: String(input.text || ''), at: nowIso(),
      delivered: false, hop: hop || 0 });
    return null;
  }
  return { id: typeof input.id === 'string' ? input.id : crypto.randomUUID(), text: String(input.text || ''),
    origin: ['user', 'parent'].includes(input.origin) ? input.origin : 'user', from: input.from || null,
    enqueuedAt: Number.isFinite(input.at) ? new Date(input.at).toISOString() : nowIso(),
    hop: input.origin === 'user' ? 0 : hop || 0 };
}

/**
 * The turn is over (failed, paused, or finished while a message arrived): what it never read starts the next one
 * instead of vanishing. After a stop the user has it back already (see takeBack), and a report must not start
 * the session again by itself.
 */
function requeueUnread(turn) {
  const e = registry.sessions[turn.sessionId];
  const left = turn.input?.withdraw() || [];
  if (!left.length || !e || e.status === 'deleted') return;
  const stopped = Boolean(turn.stopReason || turn.st?.aborted);
  const items = [];
  for (const input of left) {
    const item = unreadInput(e, input, turn.hop);
    if (!item) e.holdAutoContinue ||= stopped;
    else if (!stopped) items.push(input.files?.length ? { ...item, attachments: input.files } : item);
  }
  if (items.length) queues.set(turn.sessionId, [...items, ...(queues.get(turn.sessionId) || [])]);
}

/** Queues and pending mid-turn inputs saved before the restart go back into memory. */
function restoreSavedQueues() {
  if (queueRestored) return;
  queueRestored = true;
  const saved = savedQueue || {};
  const inputs = saved.inputs && typeof saved.inputs === 'object' ? saved.inputs : {};
  const saveQueues = saved.queues && typeof saved.queues === 'object' ? saved.queues : {};
  const ids = new Set([...Object.keys(inputs), ...Object.keys(saveQueues)]);
  if (!ids.size) return;
  let stored = [];
  try {
    stored = loadSessions();
  } catch (err) {
    console.error('[runtime] cannot read sessions to restore queues:', err.message);
  }
  for (const id of ids) {
    const e = registry.sessions[id];
    if (!e || e.status === 'deleted') continue;
    const session = stored.find((s) => s?.id === id);
    if (!session) continue;
    // A queued message whose turn already reached the conversation is not run again
    const started = new Set((session.messages || []).map((m) => m?.queueId).filter(Boolean));
    const items = [];
    // Inputs sent to the interrupted turn come first: they were meant for it.
    const pending = inputs[id];
    for (const input of Array.isArray(pending?.items) ? pending.items : []) {
      if (!input || typeof input !== 'object') continue;
      const item = unreadInput(e, input, pending.hop);
      if (!item) parentsToContinue.add(id);
      else if (item.text.trim() || input.attachmentNames?.length) {
        items.push({ ...item, text: noteDroppedAttachments(item.text, input.attachmentNames), restoredInput: true });
      }
    }
    for (const item of Array.isArray(saveQueues[id]) ? saveQueues[id] : []) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || started.has(item.id)) continue;
      const { attachmentsDropped, ...rest } = item;
      items.push(attachmentsDropped ? { ...rest, text: noteDroppedAttachments(rest.text, attachmentsDropped) } : rest);
    }
    if (!items.length) continue;
    queues.set(id, [...(queues.get(id) || []), ...items]);
    e.status = 'queued';
    e.lastError = '';
  }
}

let recoveryStarted = false;
/**
 * Called once after the server starts listening (index.js). Restores the saved queues, resumes
 * Persistent turns from their journals, writes an interruption notice into every other turn that the
 * restart cut (and reports it to the parent of a child), then starts the restored work.
 */
export async function recoverAfterRestart() {
  if (recoveryStarted) return;
  recoveryStarted = true;
  restoreSavedQueues();
  let handled = new Set();
  try {
    handled = await restorePersistentRuns();
  } catch (err) {
    console.error('[persistent] restore failed', err.message);
  }
  for (const e of Object.values(registry.sessions)) {
    if (e.status === 'deleted' || handled.has(e.id)) continue;
    // Without a recorded turn, a session whose queued work was restored simply runs it.
    const legacy = !e.activeTurn && bootCut.has(e.id) && !queues.get(e.id)?.length;
    if (!e.activeTurn && !legacy) continue;
    try {
      await interruptTurn(e, { legacy });
    } catch (err) {
      console.error('[runtime] could not record an interrupted turn:', err.message);
    }
  }
  bootCut.clear();
  persistRegistry();
  await writeQueueNow();
  for (const id of [...queues.keys()]) pump(id);
  for (const parentId of parentsToContinue) maybeContinueParent(parentId);
  parentsToContinue.clear();
}

/**
 * A harness notice for the session's running turn (e.g. the user stopped one of its background
 * tasks). Delivered with the next model request; never starts a turn. False when nothing is running.
 */
export function noticeToLiveTurn(sessionId, text, from = '작업 백그라운드') {
  const turn = liveTurn(sessionId);
  if (!turn) return false;
  try {
    turn.input.enqueue({ text, origin: 'system', from });
  } catch {
    return false;
  }
  scheduleQueueSave();
  emitStatus(sessionId);
  return true;
}

function liveTurn(sessionId) {
  const turn=runs.get(sessionId)||externalRuns.get(sessionId);
  if(turn?.input?.accepting&&!turn.stopReason)return turn;
}

/**
 * Mid-turn inputs never replace the model, permissions or plan of an active agent.
 * A message from another session (origin 'parent' or 'event') counts toward the hop cap: refused with
 * "한도:" after orchestrationMaxHops session-to-session messages without a user message.
 */
export function enqueueMessage(sessionId, { text, attachments, origin = 'user', from = null, config,
  delivery='next',runId,queuedId,hop,approvePlan } = {}) {
  // Legacy next/now use the same non-destructive path as steering.
  if(!['steer','now','next'].includes(delivery))throw new Error('전달 방식을 확인하세요.');
  const turn=liveTurn(sessionId);
  if(approvePlan && (origin!=='user'||isSessionBusy(sessionId)||!approvePlan.updatedAt||!approvePlan.createdAt))
    throw new Error('실행 상태가 변경되었습니다. 최신 계획을 확인해 주세요.');
  if((delivery==='steer'&&!runId)||(runId && runId!==turn?.runId)||(!turn&&(queuedId||delivery!=='next'))){
    throw new Error('대상 실행이 변경되었거나 종료되었습니다. 메시지를 다시 확인해 주세요.');
  }
  // A user message starts a new chain; a session's message continues the chain of the sender's turn
  const msgHop = origin === 'user' ? 0 : Number.isInteger(hop) && hop >= 0 ? hop : hopOf(from) + 1;
  if (origin !== 'user' && !queuedId) assertHop(msgHop);
  if(turn){
    if(queuedId){
      if(delivery!=='now'||!runId)throw new Error('대기 중인 메시지를 선택하세요.');
      turn.input.deliver(queuedId);
    }
    const id=queuedId||turn.input.enqueue({text,files:attachments,origin,from});
    if (!queuedId) turn.hop = origin === 'user' ? 0 : Math.max(turn.hop || 0, msgHop);
    if (origin === 'user' || origin === 'parent') delete registry.sessions[sessionId]?.holdAutoContinue;
    scheduleQueueSave();
    return {running:true,queued:turn.input.waitingInputs.length,midTurn:true,id,delivery:'steer',runId:turn.runId};
  }
  const body = String(text || '').trim();
  if (!body && !(attachments && attachments.length)) throw new Error('보낼 메시지가 비어 있습니다.');
  const e = ensureEntry(sessionId);
  if (e.status === 'deleted') throw new Error('삭제된 세션입니다.');
  if (config && typeof config === 'object') e.runConfigOverride = config;
  if (origin === 'user') e.autoContinues = 0;
  // New instructions re-open automatic continuation after a stop
  if (origin === 'user' || origin === 'parent') delete e.holdAutoContinue;
  const q = queues.get(sessionId) || [];
  // Execution modes belong to the queued request. A later send must not opt in
  // earlier requests, automatic parent messages or child sessions.
  q.push({
    id: crypto.randomUUID(), text: body, attachments, origin, from, enqueuedAt: nowIso(), hop: msgHop,
    persistentMode: origin === 'user' && config?.persistentMode === true,
    planMode: origin === 'user' && config?.planMode === true,
    config: origin === 'user' ? structuredClone(config || e.runConfigOverride || {}) : undefined,
    ...(approvePlan ? {approvePlan:{createdAt:approvePlan.createdAt,updatedAt:approvePlan.updatedAt}} : {}),
  });
  queues.set(sessionId, q);
  if (!runs.has(sessionId)) {
    e.status = 'queued';
    e.lastError = '';
  }
  persistRegistry();
  scheduleQueueSave();
  emitStatus(sessionId);
  pump(sessionId);
  return { queued: q.length, running: runs.has(sessionId) };
}

// What goes back to the input box. Files whose content was too large to survive a restart are left out.
const handBack = ({ id, text, files, attachments }) => ({ id, text: text || '',
  attachments: (files || attachments || []).filter((a) => a?.dataUrl || a?.base64 || a?.extractedText || a?.url) });

function dropQueued(sessionId, items) {
  const rest = (queues.get(sessionId) || []).filter((it) => !items.includes(it));
  if (rest.length) return void queues.set(sessionId, rest);
  queues.delete(sessionId);
  const at = pendingStarts.indexOf(sessionId);
  if (at >= 0) pendingStarts.splice(at, 1);
}

/** Take back one message of the user before a model request has read it. Returns its text and files. */
export function cancelMessage(sessionId, id) {
  const [input] = liveTurn(sessionId)?.input.withdraw(id) || [];
  const item = input || (queues.get(sessionId) || []).find((it) => it.id === id && typedByUser(it));
  if (!item) throw new Error('이미 전달된 메시지라 취소할 수 없습니다.');
  if (!input) {
    dropQueued(sessionId, [item]);
    const e = registry.sessions[sessionId];
    if (e?.status === 'queued' && !queues.has(sessionId)) e.status = e.outcome ? statusForOutcome(e.outcome) : 'idle';
    persistRegistry();
    emitStatus(sessionId);
    resolveWaiters();
  }
  scheduleQueueSave();
  return handBack(item);
}

/** The user stops this turn: the messages it has not read go back to the input box instead of being lost. */
export function takeBack(sessionId, runId) {
  const turn = liveTurn(sessionId);
  if (!turn || (runId && turn.runId !== runId)) return [];
  try {
    const left = turn.input.withdraw();
    const e = registry.sessions[sessionId];
    // Reports of child sessions stay unread until the user's next message
    for (const input of left) if (input.origin === 'event' && !unreadInput(e, input, turn.hop)) e.holdAutoContinue = true;
    if (left.length) scheduleQueueSave();
    return left.filter((d) => (d.origin || 'user') === 'user').map(handBack);
  } catch (err) {
    // Never keep a stop from happening
    console.error('[runtime] could not hand the waiting messages back:', err.message);
    return [];
  }
}

/**
 * Stop a session and its whole subtree: every descendant's running turn is aborted and its queue
 * cleared. Stopped sessions are not continued automatically by reports that arrive afterwards
 * (`holdAutoContinue`) until a user or parent message gives them new work.
 */
export function stopSession(sessionId, { reason = 'user' } = {}) {
  const result = stopOne(sessionId, reason);
  let stoppedChildren = 0;
  for (const child of listChildren(sessionId, { recursive: true })) {
    const r = stopOne(child.id, 'parent');
    if (r.stopped || r.clearedQueue) stoppedChildren++;
  }
  scheduleQueueSave();
  return { ...result, stoppedChildren };
}

function stopOne(sessionId, reason) {
  const e = registry.sessions[sessionId];
  if (e && e.status !== 'deleted' && reason !== 'deleted') {
    e.holdAutoContinue = true;
    persistRegistry();
  }
  const queued = queues.get(sessionId) || [];
  const hadQueue = queued.length+(liveTurn(sessionId)?.input.waitingInputs.length||0);
  const returned = reason === 'user' ? [...takeBack(sessionId), ...queued.filter(typedByUser).map(handBack)] : undefined;
  if (queued.some(item => item.restored)) dropJob(sessionId);
  queues.delete(sessionId);
  const idx = pendingStarts.indexOf(sessionId);
  if (idx >= 0) pendingStarts.splice(idx, 1);
  const run = runs.get(sessionId);
  const ext = externalRuns.get(sessionId);
  if (run) {
    run.stopReason = reason;
    run.input?.close();
    deps.abortRun?.(run.runId);
    run.cancelResume?.();
  } else if (ext) {
    // A browser-started turn (possibly detached from a closed browser): stop it the same way
    ext.stopReason = reason;
    ext.input?.close();
    ext.cancel?.();
    deps.abortRun?.(ext.runId);
  } else if (hadQueue) {
    if (e && e.status !== 'deleted') {
      e.status = 'stopped';
      e.outcome = 'stopped';
      if (reason === 'parent') e.lastError = '부모 세션이 중지되어 함께 중지되었습니다.';
      persistRegistry();
      emitStatus(sessionId);
    }
    resolveWaiters();
    pumpPending();
  }
  return { stopped: Boolean(run || ext), clearedQueue: hadQueue, returned };
}

// ---------- scheduler ----------
function pump(sessionId) {
  if (runs.has(sessionId) || externalBusy.has(sessionId) || awaitingClientSave.has(sessionId)) return;
  const q = queues.get(sessionId);
  if (!q || q.length === 0) return;
  if (activeCount >= maxConcurrent()) {
    if (!pendingStarts.includes(sessionId)) pendingStarts.push(sessionId);
    return;
  }
  const item = q.shift();
  if (q.length === 0) queues.delete(sessionId);
  scheduleQueueSave();
  startRun(sessionId, item).catch((err) => runCrashed(sessionId, item, err));
}

// startRun reports a failed turn itself. This is for an exception outside that path: without it the session
// stays 'running' for good and its worker slot is never given back.
function runCrashed(sessionId, item, err) {
  console.error('[runtime] run crashed:', err);
  const run = runs.get(sessionId);
  if (run?.item === item) {
    run.input?.close();
    runs.delete(sessionId);
    if (!run.parked) activeCount = Math.max(0, activeCount - 1);
    const e = registry.sessions[sessionId];
    if (e && e.status !== 'deleted') {
      e.status = 'error';
      e.lastError = err?.message || String(err);
      e.updatedAt = nowIso();
      persistRegistry();
    }
    emitStatus(sessionId);
  }
  resolveWaiters();
  pumpPending();
}

function pumpPending() {
  while (pendingStarts.length > 0 && activeCount < maxConcurrent()) {
    const next = pendingStarts.shift();
    if (typeof next === 'string') pump(next);
    else next.resume();
  }
}

// A wait keeps its session and checkpoint, but cannot monopolize a worker.
// Only background runs are counted. Browser streams do not own a slot.
export async function whileWaiting(sessionId, reason, signal, work) {
  const run = runs.get(sessionId);
  if (!run) {
    // A page-started turn owns no worker slot, but other devices should see what it waits for
    const ext = externalRuns.get(sessionId);
    if (!ext || ext.finished || ext.waitingFor || signal?.aborted) return work();
    ext.waitingFor = reason;
    emitStatus(sessionId);
    try {
      return await work();
    } finally {
      if (ext.waitingFor === reason) delete ext.waitingFor;
      if (!ext.finished) emitStatus(sessionId);
    }
  }
  if (run.parked || run.stopReason || signal?.aborted) return work();
  run.parked = reason;
  activeCount--;
  emitStatus(sessionId);
  pumpPending();
  try {
    return await work();
  } finally {
    if (!run.stopReason && !signal?.aborted && runs.get(sessionId) === run) {
      await new Promise(resolve => {
        const ticket = { resume() {
          signal?.removeEventListener('abort',cancel);
          delete run.cancelResume;
          if (!run.stopReason && !signal?.aborted && runs.get(sessionId) === run) {
            delete run.parked;
            activeCount++;
            emitStatus(sessionId);
          }
          resolve();
        }};
        const cancel = () => {
          const i = pendingStarts.indexOf(ticket);
          if (i < 0) return;
          pendingStarts.splice(i,1);
          signal?.removeEventListener('abort',cancel);
          delete run.cancelResume;
          resolve();
        };
        run.cancelResume = cancel;
        signal?.addEventListener('abort',cancel,{once:true});
        pendingStarts.push(ticket);
        pumpPending();
      });
    }
  }
}

function afterSessionIdle(sessionId) {
  pump(sessionId);
  maybeContinueParent(sessionId);
}

// ---------- plan lifecycle (mirrors the browser) ----------
function planHasUnfinished(plan) {
  return Boolean(plan && Array.isArray(plan.steps) && plan.steps.some((s) => s.status !== 'done' && s.status !== 'skipped'));
}
function cancelOpenSteps(plan) {
  if (!plan?.steps?.some((s) => OPEN_STEP.has(s.status))) return plan;
  return {
    ...plan,
    readyForApproval: false,
    cancelledAt: nowIso(),
    updatedAt: nowIso(),
    steps: plan.steps.map((s) => (OPEN_STEP.has(s.status) ? { ...s, status: 'cancelled' } : s)),
  };
}

function lightAttachments(atts) {
  return (atts || []).map((a) => ({
    id: a.id,
    kind: a.kind,
    name: a.name,
    mimeType: a.mimeType,
    size: a.size,
    extractedChars: a.extractedChars,
    // A live camera sends pictures with every sentence: they are seen once and not kept with the chat
    dataUrl: a.kind === 'image' && !a.live && (a.dataUrl?.length || 0) < 350_000 ? a.dataUrl : undefined,
  }));
}

// Compact record of the tools a past assistant turn really executed (sent with history)
function toolTrace(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined;
  return tools.map((t) => {
    const a = t.args || {};
    let key = a.name || a.session || a.path || a.role || a.pattern || a.query || a.command || a.url || '';
    if (!key) {
      try {
        key = JSON.stringify(a);
      } catch {
        key = '';
      }
    }
    const m = t.meta || {};
    const failed = m.timedOut || m.aborted || (m.exitCode != null && m.exitCode !== 0) ||
      m.asserted === false || m.testPassed === false || m.fileVerified === false || m.hooksPassed === false || m.diagnostics > 0;
    const result = m.timedOut ? 'timeout' : m.exitCode != null ? 'exit=' + m.exitCode :
      m.asserted != null ? 'assert=' + m.asserted : m.fileVerified ? 'saved' : '';
    if (t.name === 'apply_edits') key = m.files?.map((f)=>f.path).join(', ') || 'batch';
    if (t.name === 'run_tests') key = m.tests?.join(', ') || 'tests';
    const status = failed ? 'error' : t.status;
    // Why it failed travels with the trace, so a later turn does not repeat it unchanged
    const error = status === 'error' || status === 'rejected' ? failureExcerpt(t.output) : '';
    return { name: t.name, args: (result + ' ' + String(key)).trim().slice(0, 90), status, ...(error ? { error } : {}) };
  });
}
/** The telling lines of a failed tool output (error lines first), at most 400 characters. */
export function failureExcerpt(output) {
  const lines = String(output || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  const telling = lines.filter((l) => /error|fail|exception|denied|not found|cannot|unable|invalid|refused|timed? ?out|오류|실패|거부|없습니다|찾을 수/i.test(l) && !/^\[(CWD|Rollback)/.test(l));
  const pick = (telling.length ? telling : lines.filter((l) => !/^\[(CWD|Rollback)/.test(l))).slice(0, 4).join(' | ');
  return pick.length > 400 ? pick.slice(0, 397) + '…' : pick;
}

// Live snapshots go out several times a second: keep them small. The full message is persisted
// and the browser refetches it once the turn is saved. A tool waiting for approval is never trimmed:
// the approval card on another device must show exactly what would run (args and the full diff).
const SNAPSHOT_OUTPUT_LIMIT = 4000;
const clipSnapshotText = (v) =>
  typeof v === 'string' && v.length > SNAPSHOT_OUTPUT_LIMIT ? `${v.slice(0, SNAPSHOT_OUTPUT_LIMIT)}\n…` : v;
function lightAssistant(m) {
  return {
    ...m,
    tools: (m.tools || []).map((t) => (t.status === 'approval' ? t : {
      ...t,
      output: clipSnapshotText(t.output),
      diff: clipSnapshotText(t.diff),
    })),
  };
}
function lightUserMessage(m) {
  return { ...m, attachments: m.attachments?.map((a) => ({ ...a, dataUrl: undefined })) };
}

function orchestrationText(session, entry) {
  const lines = [];
  const parent = session.parentId ? registry.sessions[session.parentId] : null;
  if (parent) {
    lines.push(
      '',
      `## YOU ARE A CHILD SESSION ("${session.title}", id ${session.id})`,
      `- Your orchestrator is the parent session "${parent.name}" (id ${parent.id}). Messages marked as coming from the parent are its instructions.`,
      '- Work autonomously on the brief. Your FINAL answer of each turn is delivered to the parent automatically as your report: make it a complete, self-contained result (findings, changed files, verification, open issues).',
      '- For long work, send short progress notes with `session_report`. Do not ask the user questions; if blocked, explain the blocker in your final report.'
    );
  }
  if (entry?.kind === 'agent') {
    lines.push('- You are a background agent: stay strictly within the brief and finish with the report.');
  }
  return lines.join('\n');
}

// ---------- turn reducer (runtime runs and mirrored browser runs share it) ----------
// message.parts: the order reasoning, tool calls and text arrived in, so the page can draw the turn
// in that order (src/components/messageTimeline.ts uses the same rules). Text / reasoning parts are
// [from, to) ranges of content / reasoning; consecutive tool calls share one { type: 'tools', ids } part.
function pushRangePart(a, type, from, to) {
  if (!(to > from)) return;
  if (!Array.isArray(a.parts)) a.parts = [];
  const last = a.parts[a.parts.length - 1];
  if (last && last.type === type && last.to === from) last.to = to;
  else a.parts.push({ type, from, to });
}
function pushToolPart(a, id) {
  if (!id) return;
  if (!Array.isArray(a.parts)) a.parts = [];
  if (a.parts.some((p) => p.type === 'tools' && p.ids?.includes(id))) return;
  const last = a.parts[a.parts.length - 1];
  if (last && last.type === 'tools') last.ids.push(id);
  else a.parts.push({ type: 'tools', ids: [id] });
}
/** Messages delivered into the running turn (directives) at this point; consecutive ones share one part. */
function pushInputPart(a, id) {
  if (!id) return;
  if (!Array.isArray(a.parts)) a.parts = [];
  if (a.parts.some((p) => p.type === 'inputs' && p.ids?.includes(id))) return;
  const last = a.parts[a.parts.length - 1];
  if (last && last.type === 'inputs') last.ids.push(id);
  else a.parts.push({ type: 'inputs', ids: [id] });
}
/** The text was replaced, not extended: its ranges no longer apply (the page then shows it after the tools). */
function dropTextParts(a) {
  if (Array.isArray(a.parts)) a.parts = a.parts.filter((p) => p.type !== 'text');
}
const FORCE_SNAPSHOT_EVENTS = new Set(['photos', 'tool_start', 'tool_result', 'tool_progress', 'plan_update', 'approval_required','persistent_input']);

function newTurnState(assistant, carriedPlan) {
  return {
    assistant,
    latestPlan: carriedPlan || null,
    aborted: false,
    errorMessage: '',
    pausedMessage: '', // error event with outcome 'paused' (or code AGENT_PAUSED): the run paused itself
    errorInfo: null, // the error event's fields (message.error)
    planAwaitsApproval: false, // the plan turned ready for approval during this turn
    reasoningStartedAt: null,
    done: false,
    outcome: null, // done event outcome (C1)
    verified: undefined,
    model: undefined, // done event usage.model, or the usage event's model
  };
}

// Error codes that mean the run paused itself (also when the error event carries no outcome)
const PAUSE_CODES = new Set(['AGENT_PAUSED', 'STEP_LIMIT']);
/** What an error event carries, kept on the assistant message as `message.error` (missing fields omitted). */
function errorInfoFrom(data) {
  const info = {};
  if (typeof data?.code === 'string' && data.code) info.code = data.code.slice(0, 80);
  if (Number.isInteger(data?.status)) info.status = data.status;
  info.message = String(data?.message || 'Unknown error').slice(0, 4000);
  for (const k of ['spentUsd', 'limitUsd', 'retryAfterMs']) if (Number.isFinite(data?.[k])) info[k] = data[k];
  info.at = nowIso();
  return info;
}

/** Final outcome of a turn from its events. A done event without an outcome (older agents) counts as completed. */
function turnOutcome(st) {
  if (st.aborted) return 'stopped';
  if (st.pausedMessage) return 'paused';
  if (st.errorMessage) return 'failed';
  if (st.outcome && OUTCOMES.has(st.outcome)) return st.outcome;
  return 'completed';
}
/** Write the result fields on the assistant message record (message.outcome / verified / model). */
function stampOutcome(st, fallbackModel) {
  const a = st.assistant;
  a.outcome = turnOutcome(st);
  if (typeof st.verified === 'boolean') a.verified = st.verified;
  else if (a.outcome !== 'completed') a.verified = false;
  const model = st.model || fallbackModel;
  if (model) a.model = String(model);
  return a.outcome;
}

/** Apply one stream event to the turn. Returns false for events that do not change the message. */
function applyTurnEvent(st, event, data) {
  const a = st.assistant;
  switch (event) {
    case 'delta': {
      if (st.reasoningStartedAt && a.thinkingMs === undefined) a.thinkingMs = Date.now() - st.reasoningStartedAt;
      const from = a.content.length;
      a.content += data?.text || '';
      pushRangePart(a, 'text', from, a.content.length);
      return true;
    }
    case 'reasoning': {
      if (!st.reasoningStartedAt) st.reasoningStartedAt = Date.now();
      const from = a.reasoning.length;
      a.reasoning += data?.text || '';
      pushRangePart(a, 'reasoning', from, a.reasoning.length);
      return true;
    }
    case 'tool_start':
      a.tools.push({ id: data.id, name: data.name, args: data.args || {}, status: 'running' });
      pushToolPart(a, data.id);
      return true;
    case 'approval_required':
      // Keep what the approval is about: the (preview-augmented) args and the full diff
      a.tools = a.tools.map((t) => (t.id === data.toolCallId ? {
        ...t, status: 'approval', approvalId: data.approvalId, diff: data.diff,
        args: data.args && typeof data.args === 'object' ? data.args : t.args, name: data.name || t.name,
      } : t));
      return true;
    case 'tool_result':
      a.tools = a.tools.map((t) =>
        t.id === data.id
          ? { ...t, status: data.status || 'done', output: data.output, diff: data.diff ?? t.diff, media: data.media, meta: data.meta, approvalId: undefined }
          : t
      );
      return true;
    case 'tool_progress':
      // A running call's facts for its card (e.g. which sessions session_wait covers)
      if (!data?.id || !data.meta) return false;
      a.tools = (a.tools || []).map((t) => (t.id === data.id ? { ...t, meta: { ...(t.meta || {}), ...data.meta } } : t));
      return true;
    case 'persistent_input':
      a.directives = data.inputs;
      for (const d of data.inputs || []) pushInputPart(a, d?.id);
      return true;
    case 'photos':
      a.photos = data.photos;
      a.photoStatus = data.status;
      return true;
    case 'citations':
      a.citations = data?.citations || [];
      return true;
    case 'usage':
      a.usage = data;
      if (data?.model) st.model = data.model;
      return true;
    case 'plan_update': {
      const wasReady = Boolean(st.latestPlan?.readyForApproval);
      st.latestPlan = data?.cleared ? null : data;
      if (!st.latestPlan?.readyForApproval) st.planAwaitsApproval = false;
      else if (!wasReady) st.planAwaitsApproval = true;
      return true;
    }
    case 'context_step': {
      // What this turn's requests actually carry (tool outputs included), for pages that do not stream it
      const t = Number(data?.prompt_tokens) || 0;
      if (!t) return false;
      const c = a.liveContext || { steps: 0, firstStep: t, lastStep: t };
      a.liveContext = { steps: c.steps + 1, firstStep: c.firstStep || t, lastStep: t };
      return true;
    }
    case 'done':
      st.done = true;
      delete a.liveContext;
      if (data?.chatWarning) a.chatWarning = String(data.chatWarning);
      if (data?.chatReconciled) a.chatReconciled = true;
      if (data?.aborted) st.aborted = true;
      if (typeof data?.outcome === 'string') st.outcome = data.outcome;
      if (typeof data?.verified === 'boolean') st.verified = data.verified;
      else if (data?.unverified === true) st.verified = false;
      if (data?.usage?.model) st.model = data.usage.model;
      return true;
    case 'error':
      st.errorInfo = errorInfoFrom(data);
      if (data?.outcome === 'paused' || (!data?.outcome && PAUSE_CODES.has(data?.code))) st.pausedMessage = data?.message || '일시정지됨';
      else st.errorMessage = data?.message || 'Unknown error';
      return true;
    default:
      return false;
  }
}

/** An untouched plan survives questions and errors. Only stopping actual work cancels its steps. */
function settleTurnState(st, { errorIntoContent = false } = {}) {
  const a = st.assistant;
  const problem = st.errorMessage || st.pausedMessage;
  if (st.aborted || problem) {
    a.tools = (a.tools||[]).map(t=>['running','approval'].includes(t.status)
      ? {...t,status:st.aborted?'rejected':'error',approvalId:undefined,output:st.aborted?'사용자가 실행을 중지했습니다.':problem} : t);
  }
  if (st.aborted && st.latestPlan) st.latestPlan = cancelOpenSteps(st.latestPlan);
  // The error as structured data (code, status, message, spentUsd, limitUsd, retryAfterMs); the text stays below
  if (problem && !st.aborted) a.error = st.errorInfo || { message: problem, at: nowIso() };
  if (st.reasoningStartedAt && a.thinkingMs === undefined) a.thinkingMs = Date.now() - st.reasoningStartedAt;
  if (errorIntoContent && !a.content.trim()) {
    if (st.errorMessage || st.pausedMessage) dropTextParts(a);
    if (st.errorMessage) a.content = `⚠️ 실행 오류: ${st.errorMessage}`;
    else if (st.pausedMessage) a.content = `⚠️ ${st.pausedMessage}`;
  }
}

/** The error text a finished turn leaves on its registry entry. */
function turnError(st) {
  return st.errorMessage || st.pausedMessage || (st.aborted ? '중지됨' : '');
}

function assistantRecord(a) {
  const out = { ...a, tools: a.tools?.length ? a.tools : undefined };
  if (!out.reasoning) delete out.reasoning;
  return out;
}

// ---------- browser-driven runs (POST /api/chat/stream) ----------
// The browser streams its own turn, but the server mirrors it: if the browser goes away mid-turn
// (mobile app killed or suspended, tab closed, network lost) the run keeps going, its progress is
// written into the session and broadcast like a background run, so a reopened page shows it live.
const SESSION_META_KEYS = ['id', 'title', 'mode', 'model', 'persistentMode', 'workspacePath', 'workspacePaths', 'parentId', 'rootId', 'depth', 'kind', 'createdAt'];

function turnUserMessage(m) {
  if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !m.id) return null;
  return {
    id: m.id,
    role: 'user',
    content: typeof m.content === 'string' ? m.content : '',
    attachments: Array.isArray(m.attachments) && m.attachments.length ? lightAttachments(m.attachments) : undefined,
    createdAt: m.createdAt || nowIso(),
  };
}

/**
 * Register a browser-driven turn. `turn` = { session: meta, userMessage, assistantId } from the page;
 * without it (older pages) the run is only marked busy and still ends when the browser disconnects.
 */
export function beginExternalRun({ sessionId, runId, clientId, mode, turn, carriedPlan, persistentMode, cancel, model }) {
  const userMsg = turnUserMessage(turn?.userMessage);
  const assistantId = typeof turn?.assistantId === 'string' && turn.assistantId ? turn.assistantId : null;
  const e = ensureEntry(sessionId, { name: turn?.session?.title });
  e.autoContinues = 0; // a user-driven turn resets the auto-continue budget
  delete e.holdAutoContinue;
  if (userMsg && assistantId) {
    // Recorded so a restart can mark exactly this turn as interrupted (recoverAfterRestart)
    e.status = 'running';
    e.lastError = '';
    e.activeTurn = { kind: 'external', runId, userId: userMsg.id, assistantId, startedAt: nowIso(), hop: 0 };
    writeRegistryNow().catch(() => persistRegistry(1000));
  } else persistRegistry();
  if (awaitingClientSave.has(sessionId)) {
    clearTimeout(awaitingClientSave.get(sessionId));
    awaitingClientSave.delete(sessionId);
  }
  externalBusy.add(sessionId);
  const meta = {};
  if (turn?.session && typeof turn.session === 'object') {
    for (const k of SESSION_META_KEYS) if (turn.session[k] !== undefined) meta[k] = turn.session[k];
  }
  const runMode = mode === 'chat' ? 'chat' : 'agent';
  const assistant = { id: assistantId || `msg_${crypto.randomUUID()}`, role: 'assistant', content: '', reasoning: '', tools: [], createdAt: nowIso() };
  const ext = {
    runId,
    cancel,
    sessionId,
    clientId: clientId ? String(clientId).slice(0, 80) : null,
    mode: runMode,
    startedAt: nowIso(),
    durable: Boolean(userMsg && assistantId),
    detached: false,
    finished: false,
    stopReason: null,
    userMsg,
    st: newTurnState(assistant, runMode === 'agent' ? carriedPlan : null),
    meta: meta.id === sessionId ? meta : null,
    snapshotTimer: null,
    lastSnapshot: 0,
    persistTimer: null,
    // The page saves the start of its turn itself: the first server copy follows one interval later
    lastPersist: Date.now(),
    persisted: false,
    hop: 0, // a browser turn is a user turn
    model: model || undefined,
  };
  if (ext.durable && runMode === 'agent' && persistentMode) {
    ext.job = openJob({ sessionId, userId: userMsg.id, assistantId, onStatus: () => emitStatus(sessionId) });
  }
  if(runMode==='agent')ext.input=ext.job||openJob({assistantId:assistant.id,onStatus:()=>{emitStatus(sessionId);scheduleQueueSave()}});
  externalRuns.set(sessionId, ext);
  // Record the turn on disk soon even if no event arrives (the page's own save may not land)
  if (ext.durable) schedulePersistExternal(ext);
  emitStatus(sessionId);
  return {
    durable: ext.durable,
    job: ext.job,
    input: ext.input,
    onEvent: (event, data) => externalEvent(ext, event, data),
    detach: () => detachExternal(ext),
    finish: () => finishExternal(ext),
    // The model may change after routing (smart router); stored on the message as `model`
    setModel: (m) => { if (m) ext.model = String(m); },
  };
}

// The mirrored turn is written about every 5 s while its page is attached (2.5 s once detached), so a
// server restart never loses a normal turn; at boot an unfinished one is marked interrupted.
function schedulePersistExternal(ext) {
  if (ext.persistTimer || ext.finished) return;
  const interval = ext.detached ? PERSIST_THROTTLE_MS : ATTACHED_PERSIST_MS;
  ext.persistTimer = setTimeout(() => {
    ext.persistTimer = null;
    if (ext.finished) return;
    persistExternal(ext).catch((err) => console.error('[runtime] turn mirror write failed:', err.message));
  }, Math.max(0, interval - (Date.now() - ext.lastPersist)));
  ext.persistTimer.unref?.();
}

function externalSnapshot(ext, final = false) {
  const a = ext.st.assistant;
  return {
    sessionId: ext.sessionId,
    userMessage: lightUserMessage(ext.userMsg),
    message: final ? assistantRecord(a) : lightAssistant(a),
    plan: ext.mode === 'agent' ? ext.st.latestPlan : undefined,
    final: final || undefined,
  };
}

function sendExternalSnapshot(ext) {
  ext.snapshotTimer = null;
  ext.lastSnapshot = Date.now();
  // The page streaming the turn already has every event; everybody else gets snapshots.
  broadcast('snapshot', () => externalSnapshot(ext), { except: ext.detached ? null : ext.clientId });
}

// Events that can change what a live turn waits for (entryView.waitingFor)
const WAITING_EVENTS = new Set(['approval_required', 'tool_result', 'plan_update']);
function externalEvent(ext, event, data) {
  if (!ext.durable || ext.finished) return;
  if (!applyTurnEvent(ext.st, event, data)) return;
  if (WAITING_EVENTS.has(event)) emitStatus(ext.sessionId);
  if (FORCE_SNAPSHOT_EVENTS.has(event)) {
    if (ext.snapshotTimer) clearTimeout(ext.snapshotTimer);
    sendExternalSnapshot(ext);
  } else if (!ext.snapshotTimer) {
    ext.snapshotTimer = setTimeout(() => sendExternalSnapshot(ext), Math.max(0, SNAPSHOT_THROTTLE_MS - (Date.now() - ext.lastSnapshot)));
  }
  // Attached or not, the server keeps its own copy of the turn (see schedulePersistExternal)
  schedulePersistExternal(ext);
}

/** Write the mirrored turn into the stored session (restoring the turn if a stale copy dropped it). */
async function persistExternal(ext, { final = false } = {}) {
  if (!ext.durable) return null;
  if (ext.stopReason === 'deleted' || registry.sessions[ext.sessionId]?.status === 'deleted') return null;
  ext.lastPersist = Date.now();
  const live = assistantRecord(ext.st.assistant);
  let created = null;
  const r = await mutateSessions((list) => {
    let s = list.find((x) => x.id === ext.sessionId);
    if (!s) {
      if (!ext.meta) return null;
      s = { ...ext.meta, messages: [], createdAt: ext.meta.createdAt || nowIso() };
      list.unshift(s);
      created = s.title || '새 세션';
    }
    const msgs = Array.isArray(s.messages) ? [...s.messages] : [];
    const aIdx = msgs.findIndex((m) => m?.id === live.id);
    if (aIdx >= 0) {
      // Never let an intermediate snapshot shorten what is stored (the page may have saved more)
      const stored = msgs[aIdx];
      if (final || !stored?.outcome) msgs[aIdx] = { ...stored, ...live };
    } else {
      if (!msgs.some((m) => m?.id === ext.userMsg.id)) msgs.push({ ...ext.userMsg, serverAdded: true });
      msgs.push({ ...live, serverAdded: true });
      s.runtimeRev = (s.runtimeRev || 0) + 1;
    }
    s.messages = msgs;
    if (ext.mode === 'agent') s.plan = ext.st.latestPlan;
    // runtimeRev (older pages): only a detached turn is a server-side write the page does not know
    // about. `rev` counts every write; a page that saves afterwards with an older rev is merged.
    if (final && ext.detached) { s.runtimeRev = (s.runtimeRev || 0) + 1; if (autoArchive(s)) scheduleBrief(s.id); }
    bumpSessionRev(s);
    s.updatedAt = nowIso();
    return { runtimeRev: s.runtimeRev || 0, rev: s.rev };
  }, { flush: final });
  ext.persisted = true;
  if (created) appendLedger({ event: 'created', sessionId: ext.sessionId, name: created, parentId: ext.meta?.parentId || null, by: 'user' });
  return r;
}

// A run that stopped on an error (or paused for the user) is worth a phone notification; one the user
// stopped is not. Child sessions report to their parent instead.
function pushRunError(sessionId, mode, message) {
  const entry = registry.sessions[sessionId];
  if (!message || entry?.parentId) return;
  const name = String(entry?.name || '세션').replace(/\s+/g, ' ').slice(0, 60);
  notifyPush({
    kind: 'error',
    title: '작업이 멈췄어요',
    body: `${name} · ${String(message).replace(/\s+/g, ' ').slice(0, 180)}`,
    tag: `run-${sessionId}`,
    url: `/?open=${encodeURIComponent(sessionId)}&mode=${mode === 'chat' ? 'chat' : 'agent'}`,
  }).catch(() => {});
}

function detachExternal(ext) {
  if (!ext.durable || ext.detached || ext.finished) return;
  ext.detached = true;
  if (ext.snapshotTimer) clearTimeout(ext.snapshotTimer);
  emitStatus(ext.sessionId);
  sendExternalSnapshot(ext); // the page that left may still be alive (network drop) and now needs these
  persistExternal(ext).catch(() => {});
}

/** The page said its stream is gone (or the server noticed the disconnect). */
export function detachExternalRun(runId) {
  for (const ext of externalRuns.values()) {
    if (ext.runId === runId) {
      detachExternal(ext);
      return true;
    }
  }
  return false;
}

async function finishExternal(ext) {
  if (ext.finished) return;
  ext.finished = true;
  if (ext.snapshotTimer) clearTimeout(ext.snapshotTimer);
  if (ext.persistTimer) clearTimeout(ext.persistTimer);
  const { sessionId } = ext;
  let saved = null;
  let saveFailed = false;
  if (ext.stopReason) ext.st.aborted = true;
  // Without the turn mirror (older pages) nothing is known about the result except a stop
  const outcome = ext.durable ? turnOutcome(ext.st) : ext.st.aborted ? 'stopped' : undefined;
  if (ext.durable) {
    // Nobody may be looking at an error banner: keep the reason in the message when detached
    settleTurnState(ext.st, { errorIntoContent: ext.detached });
    stampOutcome(ext.st, ext.model);
    // Always written: a half-open connection can look attached while the page is long gone.
    saved = await persistExternal(ext, { final: true }).catch((err) => {
      console.error('[runtime] final turn save failed:', err.message);
      saveFailed = true;
      return null;
    });
  }
  ext.input?.close();
  requeueUnread(ext);
  externalRuns.delete(sessionId);
  externalBusy.delete(sessionId);
  scheduleQueueSave();
  const entry=registry.sessions[sessionId];
  if (entry && entry.status!=='deleted') {
    delete entry.activeTurn;
    if (outcome) entry.outcome = outcome;
    else delete entry.outcome;
    if (ext.durable) entry.verified = ext.st.assistant.verified === true;
    else delete entry.verified;
    entry.updatedAt = nowIso();
    if (saveFailed) {
      // The page may still save this turn itself (noteSessionSaved clears the error then)
      entry.status = 'error';
      entry.lastError = SAVE_FAILED;
      entry.saveFailedMessageId = ext.st.assistant.id;
      pushRunError(sessionId, ext.mode, SAVE_FAILED);
    } else if (!queues.get(sessionId)?.length) {
      entry.status = statusForOutcome(outcome);
      entry.lastError = turnError(ext.st);
      if (entry.status === 'error' || entry.status === 'paused') pushRunError(sessionId, ext.mode, turnError(ext.st));
    } else entry.status = 'queued';
    flushRegistryOrFlag(entry);
  }
  if (ext.durable) {
    const except = ext.detached ? null : ext.clientId;
    broadcast('snapshot', () => externalSnapshot(ext, true), { except });
    if (saved) broadcast('session_saved', { sessionId, runtimeRev: saved.runtimeRev, rev: saved.rev }, { except });
  }
  emitStatus(sessionId);
  resolveWaiters();
  if (ext.detached && ext.durable) {
    afterSessionIdle(sessionId); // no browser save is coming
    return;
  }
  // Wait for the browser's session save before the runtime touches this session.
  if (awaitingClientSave.has(sessionId)) clearTimeout(awaitingClientSave.get(sessionId));
  awaitingClientSave.set(
    sessionId,
    setTimeout(() => {
      awaitingClientSave.delete(sessionId);
      afterSessionIdle(sessionId);
    }, CLIENT_SAVE_GRACE_MS)
  );
}

/** Stored session + the live state of a browser-started turn that is still running. */
export function overlayLiveTurn(session) {
  const ext = session?.id ? externalRuns.get(session.id) : null;
  if (!ext || !ext.durable || ext.finished) return session;
  const msgs = Array.isArray(session.messages) ? [...session.messages] : [];
  const live = assistantRecord(ext.st.assistant);
  const aIdx = msgs.findIndex((m) => m?.id === live.id);
  if (aIdx >= 0) {
    msgs[aIdx] = { ...msgs[aIdx], ...live };
  } else {
    if (!msgs.some((m) => m?.id === ext.userMsg.id)) msgs.push(ext.userMsg);
    msgs.push(live);
  }
  return ext.mode === 'agent' ? { ...session, messages: msgs, plan: ext.st.latestPlan } : { ...session, messages: msgs };
}

/** The answer a background run is writing now, for a viewer that joins in the middle (the store lags behind). */
export function liveAnswer(sessionId) {
  const a = runs.get(sessionId)?.st?.assistant;
  return a ? lightAssistant(a) : null;
}

// ---------- run execution ----------
async function startRun(sessionId, item) {
  if (!deps.runStream) throw new Error('runtime not configured');
  activeCount++;
  const e = ensureEntry(sessionId);
  const runId = `rt_${crypto.randomBytes(6).toString('hex')}`;
  // `item` stays in the saved queue until the turn is recorded in the session (`recorded`)
  const run = { runId, sessionId, startedAt: nowIso(), origin: item.origin, stopReason: null,
    hop: item.origin === 'user' ? 0 : item.hop || 0, item, recorded: false };
  runs.set(sessionId, run);
  e.status = 'running';
  e.lastError = '';
  e.runCount = (e.runCount || 0) + 1;
  if (item.origin === 'event') e.autoContinues = (e.autoContinues || 0) + 1;
  persistRegistry();
  emitStatus(sessionId);

  const userMsg = {
    id: `msg_${crypto.randomUUID()}`,
    role: 'user',
    content: item.text,
    attachments: item.attachments?.length ? lightAttachments(item.attachments) : undefined,
    origin: item.origin,
    from: item.from || undefined,
    fromName: item.from ? registry.sessions[item.from]?.name : undefined,
    // The queued message this turn came from: a restart never queues it a second time
    queueId: item.restored ? undefined : item.id,
    serverAdded: true,
    createdAt: nowIso(),
  };
  const assistant = {
    id: `msg_${crypto.randomUUID()}`,
    role: 'assistant',
    content: '',
    reasoning: '',
    tools: [],
    serverAdded: true,
    createdAt: nowIso(),
  };

  const restored = item.restored;
  // Append the turn and read the session config under the sessions lock.
  let session;
  try {
    session = await mutateSessions((list) => {
      const s = list.find((x) => x.id === sessionId);
      if (!s) throw new Error(`세션이 저장소에 없습니다: ${sessionId}`);
      if(item.approvePlan && !restored) {
        const version=item.approvePlan;
        if(!s.plan?.readyForApproval || s.plan.createdAt!==version.createdAt || s.plan.updatedAt!==version.updatedAt)
          throw new Error('승인할 계획이 변경되었습니다. 최신 계획을 확인해 주세요.');
        s.plan={...s.plan,readyForApproval:false};
      }
      if (restored) {
        if (s.messages?.at(-1)?.id !== restored.assistantId || s.messages.at(-2)?.id !== restored.userId) throw new Error('복원 대상 대화가 변경되었습니다.');
        Object.assign(userMsg, s.messages.at(-2));
        Object.assign(assistant, s.messages.at(-1));
        assistant.content = assistant.content || '';
        assistant.reasoning = assistant.reasoning || '';
        assistant.tools = (assistant.tools || []).filter(t => !['running','approval'].includes(t.status));
        // The browser may not have saved a streamed tool event before the crash.
        // Reconstruct short receipts without retaining credentials or full command arguments.
        for (const fact of restored.state.evidence || []) {
          if (!fact.callId || assistant.tools.some(t => t.id === fact.callId)) continue;
          assistant.tools.push({ id: fact.callId, name: fact.tool, args: {}, status: fact.good ? 'done' : 'error',
            output: fact.result, meta: { restored: true, exitCode: fact.exit } });
        }
        if (restored.state.excerpt && !assistant.content.endsWith(restored.state.excerpt)) {
          const fragment = restored.state.excerpt;
          if (fragment.startsWith(assistant.content)) assistant.content = fragment;
        }
        assistant.directives = restored.inputs.slice(0,restored.state.consumed||0);
        s.plan = restored.state.plan;
        s.messages[s.messages.length - 1] = assistant;
      } else {
        s.messages = [...(s.messages || []), userMsg, assistant];
      }
      s.updatedAt = nowIso();
      s.runtimeRev = (s.runtimeRev || 0) + 1;
      bumpSessionRev(s);
      return JSON.parse(JSON.stringify(s));
    });
  } catch (err) {
    runs.delete(sessionId);
    activeCount--;
    e.status = 'error';
    if (err?.code) {
      // The store could not be written (after retries): keep the message queued instead of losing it
      e.lastError = SAVE_FAILED;
      if (!restored) queues.set(sessionId, [item, ...(queues.get(sessionId) || [])]);
    } else e.lastError = err.message;
    persistRegistry();
    scheduleQueueSave();
    emitStatus(sessionId);
    resolveWaiters();
    pumpPending();
    return;
  }
  // The turn is in the stored conversation now: record it for restart recovery (interrupt notice)
  run.recorded = true;
  e.activeTurn = { kind: 'runtime', runId, userId: userMsg.id, assistantId: assistant.id, startedAt: run.startedAt, hop: run.hop };
  writeRegistryNow().catch(() => persistRegistry(1000));
  scheduleQueueSave();
  broadcast('session_saved', { sessionId, runtimeRev: session.runtimeRev, rev: session.rev });

  const settings = loadSettings();
  // Precedence: config recorded from this session's last browser run < its own runConfig < latest override
  const cfg = restored?.config ?? { ...(e.ownRunConfig || {}), ...(session.runConfig || {}), ...(item.config || e.runConfigOverride || {}) };
  const model = cfg.model || session.model || settings.defaultAgentModel;
  // A session is bound to the one workspace folder it was created in (its memory lives there)
  const workspacePath = session.workspacePath || cfg.workspacePath || settings.workspacePath;
  const workspacePaths = [workspacePath];

  // Chat sessions run as chat (no tools / plan); everything else as an agent turn
  const runMode = session.mode === 'chat' ? 'chat' : 'agent';
  // Plan carried from the previous turn (same lifecycle as the browser)
  const prevPlan = runMode === 'agent' ? session.plan || null : null;
  const carriedPlan = restored ? prevPlan : planHasUnfinished(prevPlan) ? prevPlan : null;
  if (item.persistentMode && !item.planMode && runMode === 'agent' && !run.stopReason) {
    run.job = openJob({ sessionId, userId: userMsg.id, assistantId: assistant.id, restored, onStatus: () => emitStatus(sessionId) });
  }
  if(runMode==='agent'&&!run.stopReason){
    run.input=run.job||openJob({assistantId:assistant.id,onStatus:()=>{emitStatus(sessionId);scheduleQueueSave()}});
    emitStatus(sessionId);
  }
  const st = newTurnState(assistant, carriedPlan);
  run.st = st; // entryView reads what the turn waits for

  // History for the model: user/assistant text, attachments only on the newest user message
  const history = session.messages.filter((m) => m.id !== assistant.id);
  const payloadMessages = history.map((m, idx) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    attachments: idx === history.length - 1 ? item.attachments || m.attachments : undefined,
    toolTrace: m.role === 'assistant' ? toolTrace(m.tools) : undefined,
    directives: m.directives,
  }));

  let lastSnapshot = 0;
  let snapshotTimer = null;
  let lastPersist = Date.now();
  let persistTimer = null;
  const snapshot = (force = false) => {
    const send = () => {
      lastSnapshot = Date.now();
      snapshotTimer = null;
      broadcast('snapshot', () => ({ sessionId, userMessage: lightUserMessage(userMsg), message: lightAssistant(assistant), plan: st.latestPlan }));
    };
    if (force) {
      if (snapshotTimer) clearTimeout(snapshotTimer);
      send();
      return;
    }
    if (snapshotTimer) return;
    const wait = Math.max(0, SNAPSHOT_THROTTLE_MS - (Date.now() - lastSnapshot));
    snapshotTimer = setTimeout(send, wait);
  };
  let finishing = false;
  const persistLive = async () => {
    persistTimer = null;
    if (finishing) return;
    lastPersist = Date.now();
    await mutateSessions((list) => {
      const s = list.find((x) => x.id === sessionId);
      if (!s) return;
      s.messages = (s.messages || []).map((m) => (m.id === assistant.id ? { ...assistant, tools: assistant.tools?.length ? assistant.tools : undefined } : m));
      s.plan = st.latestPlan;
      s.updatedAt = nowIso();
      bumpSessionRev(s);
    }, { flush: false }).catch((err) => console.error('[runtime] live turn write failed:', err.message));
  };
  const schedulePersist = () => {
    if (persistTimer) return;
    persistTimer = setTimeout(persistLive, Math.max(0, PERSIST_THROTTLE_MS - (Date.now() - lastPersist)));
  };

  const sendEvent = (event, data) => {
    if (!applyTurnEvent(st, event, data)) return;
    if (WAITING_EVENTS.has(event)) emitStatus(sessionId);
    snapshot(FORCE_SNAPSHOT_EVENTS.has(event));
    schedulePersist();
  };

  try {
    if (!run.stopReason) await deps.runStream({
      runId,
      sessionId,
      mode: runMode,
      model,
      messages: payloadMessages,
      workspacePath,
      workspacePaths,
      permissionMode: cfg.permissionMode || settings.permissionMode || 'ask',
      temperature: typeof cfg.temperature === 'number' ? cfg.temperature : undefined,
      reasoningEffort: cfg.reasoningEffort || undefined,
      maxTokens: typeof cfg.maxTokens === 'number' && cfg.maxTokens > 0 ? cfg.maxTokens : undefined,
      veniceParameters: cfg.veniceParameters && typeof cfg.veniceParameters === 'object' ? cfg.veniceParameters : {},
      systemPrompt: cfg.systemPrompt || undefined,
      modelCapabilities: cfg.modelCapabilities || {},
      photoMode: item.origin === 'user' ? cfg.photoMode : 'off',
      persistentMode: item.persistentMode,
      toolLoading: cfg.toolLoading,
      persistentJob: run.job,
      turnInput: run.input,
      persistentLimits: cfg.persistentLimits || cfg.limits,
      planMode: item.planMode,
      currentPlan: carriedPlan,
      toolProfile: cfg.toolProfile || 'full',
      orchestration:
        runMode === 'agent'
          ? {
              sessionId,
              name: session.title,
              depth: session.depth || e.depth || 0,
              parentId: session.parentId || null,
              rootId: session.rootId || e.rootId || sessionId,
              kind: e.kind || 'session',
              extraSystemText: orchestrationText(session, e),
            }
          : undefined,
      sendEvent,
    });
  } catch (err) {
    st.errorMessage = err?.message || String(err);
  }

  finishing = true;
  run.input?.close();
  if (snapshotTimer) clearTimeout(snapshotTimer);
  if (persistTimer) clearTimeout(persistTimer);
  if (run.stopReason) st.aborted = true;

  settleTurnState(st, { errorIntoContent: true });
  const outcome = stampOutcome(st, model);
  const { errorMessage } = st;
  if (!assistant.reasoning) delete assistant.reasoning;
  if (!assistant.tools.length) delete assistant.tools;

  let saveFailed = false;
  const final = await mutateSessions((list) => {
    const s = list.find((x) => x.id === sessionId);
    if (!s) return null;
    s.messages = (s.messages || []).map((m) => (m.id === assistant.id ? { ...assistant } : m));
    s.plan = st.latestPlan;
    if (autoArchive(s)) scheduleBrief(s.id);
    s.updatedAt = nowIso();
    s.runtimeRev = (s.runtimeRev || 0) + 1;
    bumpSessionRev(s);
    return { runtimeRev: s.runtimeRev, rev: s.rev, title: s.title };
  }).catch((err) => {
    console.error('[runtime] final turn save failed:', err.message);
    saveFailed = true;
    return null;
  });

  requeueUnread(run);
  runs.delete(sessionId);
  if (!run.parked) activeCount = Math.max(0, activeCount - 1);

  const report = assistant.content.trim();
  // The turn's own status ('done' only for completed); the entry may still turn to 'queued' below
  const turnStatus = run.stopReason === 'deleted' ? 'deleted' : saveFailed ? 'error' : statusForOutcome(outcome);
  e.lastReport = clipReport(report, REPORT_LIMIT, sessionId);
  e.lastReportAt = nowIso();
  e.status = turnStatus;
  e.outcome = outcome;
  e.verified = assistant.verified === true;
  e.lastError = saveFailed ? SAVE_FAILED : turnError(st);
  e.updatedAt = nowIso();
  delete e.activeTurn;
  if ((turnStatus === 'error' || turnStatus === 'paused') && !session.parentId) pushRunError(sessionId, runMode, e.lastError);
  if (queues.get(sessionId)?.length && e.status !== 'deleted') e.status = 'queued';
  flushRegistryOrFlag(e);
  scheduleQueueSave();
  broadcast('snapshot', { sessionId, userMessage: lightUserMessage(userMsg), message: assistant, plan: st.latestPlan, final: true });
  if (final) broadcast('session_saved', { sessionId, runtimeRev: final.runtimeRev, rev: final.rev });
  emitStatus(sessionId);

  // Deliver the report to the parent (inbox) unless the parent is driving this run synchronously.
  if (session.parentId && e.status !== 'deleted') {
    const parent = ensureEntry(session.parentId);
    parent.inbox = parent.inbox || [];
    parent.inbox.push({
      id: crypto.randomUUID(),
      from: sessionId,
      name: e.name,
      kind: e.kind || 'session',
      status: turnStatus,
      outcome,
      verified: e.verified,
      text: clipReport(report, REPORT_LIMIT, sessionId) || (e.lastError ? `오류: ${e.lastError}` : '(응답 없음)'),
      at: nowIso(),
      delivered: false,
      // The report is a message from this session to its parent (hop cap, C8)
      hop: (run.hop || 0) + 1,
      ...(run.stopReason === 'parent' ? { parentStopped: true } : {}),
    });
    persistRegistry();
    emitStatus(session.parentId);
  }

  resolveWaiters();
  pumpPending();
  afterSessionIdle(sessionId);
  if (session.parentId) maybeContinueParent(session.parentId);
}

// ---------- waiting & reports ----------
function isSettled(id) {
  const e = registry.sessions[id];
  if (externalBusy.has(id) || externalRuns.has(id)) return false;
  if (!e) return true;
  if (runs.has(id)) return false;
  // A message kept queued after a failed save waits for the next message or a restart: not 'busy'
  if ((queues.get(id) || []).length && !(e.status === 'error' && e.lastError === SAVE_FAILED)) return false;
  return e.status !== 'running' && e.status !== 'queued';
}

function resolveWaiters() {
  for (const w of [...waiters]) {
    const ids = [...w.ids];
    const settled = ids.filter(isSettled);
    if ((w.mode === 'any' && settled.length > 0) || settled.length === ids.length) {
      waiters.delete(w);
      w.resolve(false);
    }
  }
}

// `status` is the text the parent model sees in session_wait results: 'done' only for a completed turn,
// otherwise e.g. "검증 보류 (unverified)" or "일시정지 (paused)". `statusCode` keeps the machine value.
function reportFor(id) {
  const e = registry.sessions[id];
  const running = runs.has(id) || externalRuns.has(id);
  const code = running ? 'running' : e?.status || 'unknown';
  return {
    id,
    name: e?.name || '(unknown)',
    kind: e?.kind || 'session',
    status: statusText(code),
    statusCode: code,
    outcome: running ? undefined : e?.outcome,
    verified: running ? undefined : e?.verified,
    report: e?.lastReport || '',
    error: e?.lastError || '',
  };
}

/** Block until the given sessions finish (all/any) or timeout; returns their latest reports. */
export async function waitForSessions(ids, { mode = 'all', timeoutMs = 600_000, signal, consumerId } = {}) {
  const set = new Set(ids);
  const settledNow = [...set].filter(isSettled);
  let timedOut = false;
  if (!((mode === 'any' && settledNow.length > 0) || settledNow.length === set.size)) {
    const unsettled = [...set].filter(id => !isSettled(id));
    if (consumerId) {
      const reachesSelf = (id,seen=new Set()) => {
        if (id === consumerId) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        const edge = waitDependencies.get(id);
        if (!edge) return false;
        const check = child => reachesSelf(child,new Set(seen));
        return edge.any ? edge.ids.every(check) : edge.ids.some(check);
      };
      const cycles = unsettled.filter(id=>reachesSelf(id));
      if (cycles.length && (mode !== 'any' || cycles.length === unsettled.length)) {
        throw new Error('세션 간 순환 대기입니다. 해당 세션을 기다리지 말고 다른 작업부터 진행하세요.');
      }
      waitDependencies.set(consumerId,{ids:unsettled,any:mode==='any'});
    }
    try {
      timedOut = await whileWaiting(consumerId,'sessions',signal,()=>new Promise(resolve => {
        if (signal?.aborted) return resolve(true);
        const w = { ids:set, mode, resolve: value => {
          waiters.delete(w);
          clearTimeout(timer);
          signal?.removeEventListener('abort',abort);
          if (consumerId) waitDependencies.delete(consumerId);
          resolve(value);
        }};
        const abort = () => w.resolve(true);
        const timer = setTimeout(abort,Math.max(1000,timeoutMs));
        waiters.add(w);
        signal?.addEventListener('abort',abort,{once:true});
        resolveWaiters();
      }));
    } finally {
      if (consumerId) waitDependencies.delete(consumerId);
    }
  }
  const reports = [...set].map(reportFor);
  // The waiting parent consumed these reports: don't auto-continue it with them again.
  // After Stop the caller drops the reports, so they still have to arrive.
  if (consumerId && !signal?.aborted) markInboxDelivered(consumerId, reports.filter((r) => isSettled(r.id)).map((r) => r.id));
  return { timedOut, reports };
}

function markInboxDelivered(parentId, fromIds) {
  const p = registry.sessions[parentId];
  if (!p?.inbox?.length) return;
  const set = new Set(fromIds);
  let changed = false;
  for (const r of p.inbox) {
    if (!r.delivered && set.has(r.from)) {
      r.delivered = true;
      changed = true;
    }
  }
  if (changed) {
    persistRegistry();
    emitStatus(parentId);
  }
}

export function pushReportToParent(childId, text) {
  const child = registry.sessions[childId];
  if (!child?.parentId) throw new Error('이 세션에는 부모(오케스트레이터) 세션이 없습니다.');
  const parent = ensureEntry(child.parentId);
  parent.inbox = parent.inbox || [];
  // Progress notes are informational: they do not trigger an automatic parent turn on their own.
  parent.inbox.push({
    id: crypto.randomUUID(),
    from: childId,
    name: child.name,
    kind: child.kind || 'session',
    status: 'progress',
    text: clipReport(text, REPORT_LIMIT, childId),
    at: nowIso(),
    delivered: false,
    progress: true,
    hop: hopOf(childId) + 1,
  });
  persistRegistry();
  emitStatus(child.parentId);
  broadcast('report', { parentId: child.parentId, from: childId, name: child.name, text: String(text || '').slice(0, 600) });
  forwardReports(parent);
  return { deliveredTo: child.parentId };
}

/** Undelivered inbox items for a session (used to show/refresh the parent). */
export function readInbox(parentId, { markDelivered = false } = {}) {
  const p = registry.sessions[parentId];
  const items = (p?.inbox || []).filter((r) => !r.delivered);
  if (markDelivered && items.length) markInboxDelivered(parentId, items.map((r) => r.from));
  return items;
}

/**
 * Like Claude Code's side-session events: once none of a parent's children is still working and the
 * parent is idle, continue the parent with the children's reports.
 */
function maybeContinueParent(parentId) {
  // Defer: a session_wait consumer resolved in this tick marks reports delivered first.
  setTimeout(() => continueParentNow(parentId), 60);
}

function forwardReports(parent) {
  const turn=liveTurn(parent.id);
  if(!turn)return;
  const waiting=waitDependencies.get(parent.id);
  const { hops } = capSettings();
  for(const report of parent.inbox||[]){
    if(report.delivered||waiting?.ids.includes(report.from))continue;
    // Past the hop cap a report stays in the inbox for the user instead of extending the chain
    if ((report.hop || 0) > hops) continue;
    try{
      turn.input.enqueue({origin:'event',from:report.from,text:report.text});
      report.delivered=true;
      turn.hop = Math.max(turn.hop || 0, report.hop || 0);
    }catch{break} // Keep an unaccepted report in the inbox.
  }
  persistRegistry();
  scheduleQueueSave();
  emitStatus(parent.id);
}
function continueParentNow(parentId) {
  const p = registry.sessions[parentId];
  if (!p || p.status === 'deleted') return;
  if(liveTurn(parentId))return forwardReports(p);
  if (runs.has(parentId) || externalBusy.has(parentId) || awaitingClientSave.has(parentId)) return;
  if ((queues.get(parentId) || []).length) return;
  // A stopped session is not restarted by reports that arrive after the stop
  if (p.holdAutoContinue) return;
  const pending = (p.inbox || []).filter((r) => !r.delivered && !r.progress && !r.parentStopped);
  if (pending.length === 0) return;
  const stillWorking = listChildren(parentId).some((c) => runs.has(c.id) || externalRuns.has(c.id) ||
    (queues.get(c.id) || []).length || c.status === 'queued');
  if (stillWorking) return;
  if ((p.autoContinues || 0) >= MAX_AUTO_CONTINUES) return;
  if (!loadSessions().some((s) => s.id === parentId)) return;
  // The automatic turn continues the chain of the reports it carries (hop cap, C8)
  const hop = Math.max(...pending.map((r) => r.hop || 0));
  try {
    assertHop(hop);
  } catch (err) {
    p.lastError = err.message; // the reports stay unread for the user
    persistRegistry();
    emitStatus(parentId);
    return;
  }

  const progress = (p.inbox || []).filter((r) => !r.delivered && r.progress);
  const all = [...progress, ...pending];
  for (const r of all) r.delivered = true;
  persistRegistry();

  const perReport = Math.max(EVENT_REPORT_MIN, Math.floor(EVENT_REPORT_BUDGET / Math.max(1, all.length)));
  const body = all
    .map(
      (r) =>
        `### ${r.kind === 'agent' ? '백그라운드 에이전트' : '자식 세션'} "${registry.sessions[r.from]?.name || r.name}" (${r.from}) — ${statusText(r.status)}\n${clipReport(r.text, perReport, r.from)}`
    )
    .join('\n\n');
  const text =
    '[자식 세션 보고 — 자동 알림, 사용자가 쓴 메시지가 아님]\n' +
    `${all.length}건의 보고가 도착했습니다. 이 보고를 검토해 사용자가 요청한 작업의 다음 단계를 진행하세요. ` +
    '추가 지시가 필요하면 session_send로 자식에게 보내고, 모든 작업이 끝났으면 결과를 종합해 사용자에게 보고하세요.\n\n' +
    body;
  enqueueMessage(parentId, { text, origin: 'event', hop });
}
