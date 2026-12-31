import fs from 'node:fs';
import {forgetPlanRanges} from './planEvidence.js';
import {answerQuestion, questionSnapshot, subscribeQuestions} from './questions.js';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {memoryEngineVersion} from './memoryDecisions.js';
import {livePlanVersion} from './agentPlan.js';
import {clipStatus,closeClip} from './visualEmbedding.js';
import {photoIndexJobs} from './photoIndex.js';
import { execFile } from 'node:child_process';
import express from 'express';
import cors from 'cors';
import multer from 'multer';

import {
  ROOT_DIR,
  DATA_DIR,
  MEDIA_DIR,
  getPublicSettings,
  validPlanCheckTokens,
  loadSettings,
  saveSettings,
  loadSessions,
  saveSessions,
  mutateSessions,
  bumpSessionRev,
  mergeSessionMessages,
  loadGallery,
  deleteGalleryItem,
  resolveApiKey,
} from './config.js';
import { DEFAULT_PERSISTENT_LIMITS, pendingJobs } from './persistentStore.js';
import { reloadMemory } from './rtMind.js';
import {
  fetchModels,
  fetchImageStyles,
  fetchCharacters,
  fetchRateLimits,
  venicePostJson,
  venicePostBinary,
  detectImageExt,
  saveMediaBuffer,
  parseDocumentBuffer,
  transcribeAudioBuffer,
  cloneVoiceBuffer,
} from './venice.js';
import {
  browseDirectory,
  getDirectoryTree,
  readWorkspaceFile,
  writeWorkspaceFile,
  deleteWorkspaceFile,
  createWorkspaceDirectory,
  renameWorkspaceEntry,
  assertInsideWorkspace,
  getGitStatus,
  runPowerShellCommand,
} from './workspace.js';
import {indexStatus} from './memoryVectors.js';
import {recallMemories} from './memoryRecall.js';
import {memoryAnnotations,memoryFeedback} from './memoryStore.js';
import {vectorStatus} from './memorySemantic.js';
import {archiveSession,hybridArchive,restoreSession,autoArchive,removeArchive,copyArchive,briefArchive,scheduleBrief} from './conversationArchive.js';
import { suggestNext, suggestEnabled } from './suggestNext.js';
import { forgetTurns } from './turnWire.js';
import { runChatOrAgentStream, abortRun, resolveApproval, estimateRequestContext } from './agent.js';
import { idleLimit, untilAborted } from './runGuard.js';
import {
  beginExternalRun,
  adoptRestoredSessions,
  anySessionBusy,
  bootstrapRegistry,
  recoverAfterRestart,
  flushRuntimeState,
  steerSession,
  configureRuntime,
  detachExternalRun,
  enqueueMessage as runtimeEnqueue,
  getLedger,
  getRuntimeState,
  isRuntimeRunning,
  isSessionBusy,
  overlayLiveTurn,
  isSessionDeleted,
  noteSessionDeleted,
  noteSessionSaved,
  renameSession,
  spawnChildSession,
  stopSession as runtimeStop,
  cancelMessage,
  takeBack,
  subscribeRuntimeEvents,
  noticeToLiveTurn,
} from './runtime.js';

// Background session runtime uses the same agent loop as browser runs
configureRuntime({ runStream: runChatOrAgentStream, abortRun });
import { browserManager, UPLOADS_DIR } from './browser.js';
import {
  listPushDevices,
  notePushPresence,
  notifyPush,
  pushPublicKey,
  removePushDevice,
  savePushSubscription,
  sendTestPush,
} from './push.js';
import {
  priorVersions,
  saveMemory,
  deleteMemory,
  togglePinMemory,
  discoverWorkspaceInstructions,
  writeWorkspaceInstructionDoc,
  saveModularSkill,
  readSkillByIdentifier,
  migrateLegacyGlobalMemory,
} from './memory.js';
import { listCheckpointsSummary, recoverCheckpoints, rollbackCheckpoint, unfinishedCheckpoints } from './checkpoints.js';
import { checkMediaJob, dismissMediaJob, listMediaJobs, resumeMediaJobs, trackMediaJob } from './mediaJobs.js';
import { processManager, backgroundStopNotice } from './processes.js';
import { mcpHub } from './mcp.js';
import { knowledgeVault } from './vault.js';
import {
  captureDesktopScreen,
  listMonitors,
  listActiveWindows,
  readDesktopClipboard,
  writeDesktopClipboard,
  openDesktopTarget,
  desktopMove,
  desktopClick,
  desktopDrag,
  desktopScroll,
  desktopType,
  desktopHotkey,
  focusDesktopWindow,
  desktopHub,
} from './desktop.js';
import { characterRoutes } from './character.js';
import { APK_FILE, commandTime, mobileHub } from './mobile.js';
import { mobileChat } from './mobileChat.js';
import { automationScheduler, headlessRunGuards, runCollector } from './scheduler.js';
import {
  getDetailedGitStatus,
  getFileGitDiff,
  stageGitFiles,
  unstageGitFiles,
  discardGitFile,
  commitGitChanges,
  pushGitChanges,
  pullGitChanges,
  checkoutGitBranch,
  stashGitChanges,
  generateAiCommitMessage,
} from './git.js';
import { terminalManager } from './terminal.js';
import { getUsageAnalytics, clearUsageAnalytics, pickSmartModel, dailyBudgetStatus } from './analytics.js';
import { createBackupZip, restoreBackupZip } from './backup.js';
import { runDeepResearch, listResearchReports, deleteResearchReport } from './research.js';
import { loadHooks, saveHook, toggleHook, deleteHook, runHooksForEvent } from './hooks.js';
import { registerRealtimeRoutes } from './realtime.js';
import { getScriptingRuntimes } from './scriptingRuntimes.js';
import {
  testExternalNotification,
  dispatchExternalNotification,
  telegramBridge,
  outcomeLabel,
  resultOutcome,
} from './notifier.js';

const PORT = Number(process.env.PORT) || 3847;
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.use(cors({ origin: true }));
// Lightweight gzip compression for JSON payloads >= 2 KB (never touches SSE or binary streams)
app.use((req, res, next) => {
  if (!/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) return next();
  const origJson = res.json.bind(res);
  res.json = (body) => {
    let text;
    try { text = JSON.stringify(body); } catch { return origJson(body); }
    const buf = Buffer.from(text, 'utf8');
    if (buf.length < 2048 || res.headersSent) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Length', String(buf.length));
      return res.end(buf);
    }
    zlib.gzip(buf, { level: 4 }, (err, gz) => {
      if (err || res.headersSent) return origJson(body);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(gz.length));
      res.end(gz);
    });
    return res;
  };
  next();
});
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ extended: true, limit: '100mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 60 * 1024 * 1024 }, // 60MB max upload
});

// Serve saved local media
app.use('/media', express.static(MEDIA_DIR));

function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

// 실시간 VRM 캐릭터 대화 (/api/rt/*)
registerRealtimeRoutes(app, upload);

// =========================================================================
// HEALTH & SETTINGS
// =========================================================================
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: 'Venice Studio', host: HOST, port: PORT, chatProtocolVersion: 2, chatQualityVersion: 6, agentRuntimeVersion: 4, customToolVersion: 1,
    streamGuardVersion: 1, modelIdleMs:idleLimit(),turnInputVersion:2,evidenceRecoveryVersion:1,livePlanVersion,proToolsVersion:1,projectScaleVersion:1,memoryEngineVersion,visualMemoryVersion:2,
    visualMemory:{...clipStatus(),indexing:photoIndexJobs(),sources:['web','commons','openverse','nasa','nature']},semanticMemory:{...vectorStatus(),...indexStatus()} });
});

// How this server can be reached securely. Pages opened over plain HTTP from another device are not
// a secure context (no app install, notifications, mic/camera): point them to Tailscale HTTPS.
let accessInfoCache = null;
function runTailscale(args) {
  const exe = process.platform === 'win32' && fs.existsSync('C:/Program Files/Tailscale/tailscale.exe')
    ? 'C:/Program Files/Tailscale/tailscale.exe'
    : 'tailscale';
  return new Promise((resolve) => {
    execFile(exe, args, { timeout: 4000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err ? null : stdout));
  });
}
app.get('/api/access-info', asyncRoute(async (_req, res) => {
  if (!accessInfoCache || Date.now() - accessInfoCache.at > 60_000) {
    const [status, serve] = await Promise.all([runTailscale(['status', '--json']), runTailscale(['serve', 'status', '--json'])]);
    let dns = '';
    let certEnabled = false;
    let httpsUrl = null;
    try {
      const j = JSON.parse(status || '{}');
      dns = String(j?.Self?.DNSName || '').replace(/\.$/, '');
      certEnabled = Array.isArray(j?.CertDomains) && j.CertDomains.length > 0;
    } catch {}
    try {
      // `tailscale serve` config: Web keys look like "host.tailnet.ts.net:443"
      const web = JSON.parse(serve || '{}')?.Web || {};
      const key = dns ? Object.keys(web).find((k) => k.split(':')[0] === dns) : null;
      if (key) {
        const port = key.split(':')[1];
        httpsUrl = `https://${dns}${port && port !== '443' ? `:${port}` : ''}/`;
      }
    } catch {}
    accessInfoCache = { at: Date.now(), data: { tailscaleDns: dns || null, certEnabled, httpsUrl } };
  }
  res.json(accessInfoCache.data);
}));

app.get('/api/settings', (_req, res) => {
  res.json(getPublicSettings());
});

app.post('/api/settings', asyncRoute(async (req, res) => {
  const patch = {};
  const allowed = [
    'apiKey',
    'baseUrl',
    'defaultChatModel',
    'defaultAgentModel',
    'defaultImageModel',
    'defaultEditModel',
    'defaultVideoModel',
    'defaultTtsModel',
    'defaultAsrModel',
    'defaultMusicModel',
    'workspacePath',
    'workspacePaths',
    'browserMode',
    'browserCdpUrl',
    'browserHeadless',
    'browserAdblock',
    'browserAdblockAllow',
    'pushEnabled',
    'pushEvents',
    'askUserEnabled','askUserAuto','askUserSeconds','askUserAdaptive','askUserContinue',
    'askUserFreeText','askUserRecommend','askUserMultiple','askUserAutonomous','askUserFrequency',
    'pushPreview',
    'pushContact',
    'pushAllowedHosts',
    'permissionMode',
    'includeVeniceSystemPrompt',
    'defaultWebSearch',
    'activeChatPromptId',
    'activeAgentPromptId',
    'chatSystemPrompt',
    'agentSystemPrompt',
    'customPrompts',
    'notificationsEnabled',
    'autoVoiceTts',
    'autoInjectMemory',
    'memoryProfile',
    'vaultFolders',
    'desktopControlEnabled',
    'hooksEnabled',
    'smartRouterEnabled',
    'dailyBudgetUsd',
    'dailyBudgetEnforced',
    'compactBrief',
    'compactModel',
    'compactKeepTokens',
    'agentStepLimit',
    'persistentStepLimit',
    'planCheckTokens',
    'autoCompactTokens',
    'suggestEnabled',
    'suggestModel',
    'orchestrationMaxSpawnsPerTurn',
    'orchestrationMaxDescendants',
    'orchestrationMaxHops',
    'telegramBotToken',
    'telegramChatId',
    'telegramNotifyOnComplete',
    'telegramPollingEnabled',
    'discordWebhookUrl',
    'discordNotifyOnComplete',
  ];
  for (const key of allowed) {
    if (req.body[key] !== undefined) patch[key] = req.body[key];
  }
  for(const [key,value] of Object.entries(patch)){
    if(!key.startsWith('askUser'))continue;
    const valid=key==='askUserSeconds' ? Number.isInteger(value)&&value>=5&&value<=3600 :
      key==='askUserFrequency' ? ['normal','rare','proactive'].includes(value) : typeof value==='boolean';
    if(!valid)return res.status(400).json({error:'질문 설정을 확인해 주세요. 대기시간은 5~3600초입니다.'});
  }
  if(patch.memoryProfile!==undefined&&patch.memoryProfile!==false&&
    (typeof patch.memoryProfile!=='string'||!patch.memoryProfile.trim()||patch.memoryProfile.length>128))
    return res.status(400).json({error:'메모리 프로필은 1~128자 또는 false를 사용하세요.'});
  for (const key of ['orchestrationMaxSpawnsPerTurn', 'orchestrationMaxDescendants', 'orchestrationMaxHops']) {
    if (patch[key] === undefined) continue;
    const n = Number(patch[key]);
    if (!Number.isInteger(n) || n < 1 || n > 1000) return res.status(400).json({ error: `${key}는 1~1000 사이의 정수입니다.` });
    patch[key] = n;
  }
  if (patch.autoCompactTokens === null || patch.autoCompactTokens === '') patch.autoCompactTokens = null; // the model's limit
  else if (patch.autoCompactTokens !== undefined) {
    const n = Number(patch.autoCompactTokens);
    if (!Number.isInteger(n) || (n !== 0 && (n < 10000 || n > 10000000))) return res.status(400).json({ error: '자동 압축 기준은 0(끄기) 또는 10,000~10,000,000 토큰입니다.' });
    patch.autoCompactTokens = n;
  }
  for (const [key, max, label] of [['agentStepLimit', 999, '에이전트 단계 한도'], ['persistentStepLimit', 9999, 'Persistent 단계 한도']]) {
    if (patch[key] === undefined) continue;
    const n = Number(patch[key]);
    if (!Number.isInteger(n) || n < 0 || n > max) return res.status(400).json({ error: `${label}는 0~${max} 사이의 정수입니다 (0은 무제한).` });
    patch[key] = n;
  }
  if (patch.planCheckTokens !== undefined && !validPlanCheckTokens(patch.planCheckTokens)) {
    return res.status(400).json({ error: '플랜 검증 한도는 0(무제한) 또는 1,500~50,000 사이의 정수입니다.' });
  }
  if (patch.dailyBudgetUsd !== undefined) {
    const n = Number(patch.dailyBudgetUsd);
    if (!Number.isFinite(n) || n < 0) return res.status(400).json({ error: '하루 예산은 0 이상이어야 합니다 (0은 사용 안 함).' });
    patch.dailyBudgetUsd = n;
  }
  if (patch.dailyBudgetEnforced !== undefined) patch.dailyBudgetEnforced = patch.dailyBudgetEnforced === true;
  // /compact: model summary on/off, its model ('' = automatic cheap model), kept recent tokens (0 = default)
  if (patch.compactBrief !== undefined) patch.compactBrief = patch.compactBrief !== false;
  if (patch.compactModel !== undefined) patch.compactModel = typeof patch.compactModel === 'string' ? patch.compactModel.trim().slice(0, 160) : '';
  if (patch.suggestEnabled !== undefined) patch.suggestEnabled = patch.suggestEnabled !== false;
  if (patch.suggestModel !== undefined) patch.suggestModel = typeof patch.suggestModel === 'string' ? patch.suggestModel.trim().slice(0, 160) : '';
  if (patch.compactKeepTokens !== undefined) {
    const n = Number(patch.compactKeepTokens);
    if (!Number.isInteger(n) || (n !== 0 && (n < 1000 || n > 200000))) return res.status(400).json({ error: '압축 뒤 남길 토큰은 0(기본) 또는 1000~200000입니다.' });
    patch.compactKeepTokens = n;
  }
  await saveSettings(patch);
  res.json(getPublicSettings());
}));

app.get('/api/rate-limits', asyncRoute(async (_req, res) => {
  const data = await fetchRateLimits();
  res.json(data);
}));

// =========================================================================
// VENICE CATALOG (Models / Image Styles / Characters)
// =========================================================================
app.get('/api/models', asyncRoute(async (req, res) => {
  const type = String(req.query.type || 'all');
  const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const list = await fetchModels(type, refresh);
  res.json({ data: list });
}));

app.get('/api/image/styles', asyncRoute(async (req, res) => {
  const refresh = req.query.refresh === '1';
  const styles = await fetchImageStyles(refresh);
  res.json({ data: styles });
}));

app.get('/api/characters', asyncRoute(async (req, res) => {
  const refresh = req.query.refresh === '1';
  const chars = await fetchCharacters(refresh);
  res.json({ data: chars });
}));

// =========================================================================
// SESSIONS CRUD (Local persistence)
// =========================================================================
// Turns a browser started that are still running on the server are overlaid live (fresh after a reload)
app.get('/api/sessions', (_req, res) => {
  res.json({ data: loadSessions().map(overlayLiveTurn) });
});

app.get('/api/sessions/:id', (req, res) => {
  const s = loadSessions().find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: 'Session not found.' });
  res.json({ session: overlayLiveTurn(s) });
});

app.post('/api/sessions', asyncRoute(async (req, res) => {
  const session = req.body;
  if (!session || !session.id) {
    return res.status(400).json({ error: 'Session id is required.' });
  }
  if (isRuntimeRunning(session.id)) {
    return res.status(409).json({ error: '이 세션은 백그라운드에서 실행 중이라 지금은 덮어쓸 수 없습니다.' });
  }
  let previousTitle;
  let isNew = false;
  let merged = false;
  // `rev` (C3): the stored revision this page copy is based on. Pages that do not send it keep the
  // older runtimeRev protection below.
  const clientRev = Number.isSafeInteger(session.rev) && session.rev >= 0 ? session.rev : null;
  const updated = await mutateSessions((sessions) => {
    const idx = sessions.findIndex((s) => s.id === session.id);
    const stored = idx >= 0 ? sessions[idx] : null;
    previousTitle = stored?.title;
    isNew = !stored;
    if (!stored && isSessionDeleted(session.id)) throw Object.assign(Error('삭제된 세션이라 저장하지 않았습니다.'), { status: 410 });
    if(stored&&(stored.memoryRev||0)!==(session.memoryRev||0))
      throw Object.assign(Error('보관 상태가 바뀌었습니다. 세션을 다시 불러오세요.'),{status:409});
    const next = { ...session, updatedAt: new Date().toISOString() };
    // Server-owned per-session settings (changed only by POST /api/sessions/:id/prefs): a copy saved at the
    // end of a turn was taken when the turn started and must not undo a choice made during it
    if (stored) {
      for (const k of ['reasoningEffort', 'webSearch', 'autoCompactTokens']) {
        if (stored[k] === undefined) delete next[k];
        else next[k] = stored[k];
      }
    }
    // A rename made after the revision this copy is based on wins over the title in the copy
    delete next.titleRev;
    if (stored?.titleRev) {
      next.titleRev = stored.titleRev;
      if ((clientRev ?? 0) < stored.titleRev) next.title = stored.title;
    }
    delete next.archive;
    // Server-owned: the cost of compaction summaries (conversationArchive.js attachBrief)
    delete next.compactUsage;
    if (stored?.compactUsage) next.compactUsage = stored.compactUsage;
    if(stored?.archive){
      next.archive=stored.archive;
      next.workspacePath=stored.workspacePath;
      next.mode=stored.mode;
    }else if(isNew&&session.archive){
      const from=sessions.find(s=>s.id===req.query.forkOf);
      if(!from?.archive||from.archive.id!==session.archive.id)throw Object.assign(Error('원본 보관 기록을 확인할 수 없습니다.'),{status:409});
      copyArchive(from,next);
    }
    // A compacted session never takes archived messages back: a page copy that still holds them (older than
    // the first message the server kept) drops them, wherever they sit in that copy
    if (stored?.archive && Array.isArray(session.messages) && stored.messages?.length) {
      const keptIds = new Set(stored.messages.map((m) => m?.id));
      const firstKept = session.messages.findIndex((m) => keptIds.has(m?.id));
      if (firstKept > 0) {
        session.messages = session.messages.filter((m, i) => i >= firstKept || keptIds.has(m?.id));
        if (next.messages) next.messages = session.messages;
      }
      if (firstKept >= 0) {
        // Also those the copy put after the kept ones but that are older than the first kept message
        const firstAt = Date.parse(stored.messages[0]?.createdAt || '') || 0;
        if (firstAt) session.messages = session.messages.filter((m) => keptIds.has(m?.id) || !(Date.parse(m?.createdAt || '') < firstAt));
        next.messages = session.messages;
      }
    }
    const storedRev = Number.isSafeInteger(stored?.rev) ? stored.rev : 0;
    if (stored && clientRev !== null && clientRev < storedRev) {
      // This page copy predates another write (another device, the server's turn mirror, a background
      // run): merge it instead of overwriting, so no turn is lost.
      merged = true;
      const union = mergeSessionMessages(stored.messages, session.messages);
      next.messages = union.messages;
      next.runtimeRev = Math.max(stored.runtimeRev || 0, session.runtimeRev || 0);
      // The stored plan is newer when the page had not seen some stored messages
      if (stored.plan !== undefined && (union.clientLacked || session.plan === undefined)) next.plan = stored.plan;
    } else if (stored && clientRev === null && (stored.runtimeRev || 0) > (session.runtimeRev || 0)) {
      // The browser copy may predate background (runtime) writes: keep runtime-added messages
      // it does not know about instead of silently dropping them.
      const known = new Set((session.messages || []).map((m) => m.id));
      const missing = (stored.messages || []).filter((m) => m.serverAdded && !known.has(m.id));
      if (missing.length) next.messages = [...(session.messages || []), ...missing];
      next.runtimeRev = stored.runtimeRev;
      if (stored.plan !== undefined && session.plan === undefined) next.plan = stored.plan;
    }
    for (const k of ['parentId', 'rootId', 'depth', 'kind', 'runConfig', 'workspaceMigratedFrom']) {
      if (stored && stored[k] !== undefined && next[k] === undefined) next[k] = stored[k];
    }
    // One workspace folder per session. A copy still carrying the old multi-folder list (a page opened
    // before the migration) must not undo the folder this session was bound to.
    if (stored?.workspacePath && Array.isArray(session.workspacePaths) && session.workspacePaths.length > 1) {
      next.workspacePath = stored.workspacePath;
    }
    if (next.workspacePath) next.workspacePaths = [next.workspacePath];
    // Every stored write increments rev (also when the page claims a newer one than stored)
    next.rev = Math.max(storedRev, clientRev ?? 0);
    bumpSessionRev(next);
    // A browser-started turn still running server-side is authoritative over any copy being saved
    const result = overlayLiveTurn(next);
    if(req.query.roll==='1'&&!isSessionBusy(session.id)&&autoArchive(result))scheduleBrief(result.id);
    if (idx >= 0) sessions[idx] = result;
    else sessions.unshift(result);
    return result;
  });
  noteSessionSaved(updated, { previousTitle, isNew });
  // The full stored session comes back; `merged` tells the page to adopt it instead of its own copy
  res.json(merged ? { ok: true, session: updated, merged: true } : { ok: true, session: updated });
}));

// Next-message suggestion for the composer (suggestNext.js). lastId = the page's last message: when the
// stored session is behind it (the page's final save is still on its way) the answer is pending.
app.post('/api/sessions/:id/suggest', asyncRoute(async (req, res) => {
  if (!suggestEnabled()) return res.json({ suggestion: '', disabled: true });
  const s = loadSessions().find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: '세션을 찾을 수 없습니다.' });
  if (isSessionBusy(s.id)) return res.json({ suggestion: '', busy: true });
  const last = s.messages?.at(-1);
  const lastId = typeof req.body?.lastId === 'string' ? req.body.lastId : '';
  if (lastId && last?.id !== lastId) return res.json({ suggestion: '', pending: !s.messages?.some((m) => m.id === lastId) });
  if (!resolveApiKey().key) return res.json({ suggestion: '' });
  res.json(await suggestNext(s));
}));

// Per-session settings on their own: Think (reasoning effort) and web search. Safe while a turn runs:
// only these fields change, so no message is touched. Does not reorder the session list (updatedAt kept).
app.post('/api/sessions/:id/prefs', asyncRoute(async (req, res) => {
  const body = req.body || {};
  const patch = {};
  if (body.reasoningEffort !== undefined) {
    const v = String(body.reasoningEffort || '').trim();
    if (v && !/^[a-z0-9_-]{1,24}$/i.test(v)) return res.status(400).json({ error: 'Think 값을 확인하세요.' });
    patch.reasoningEffort = v || undefined;
  }
  if (body.webSearch !== undefined) {
    if (!['off', 'auto', 'on'].includes(body.webSearch)) return res.status(400).json({ error: '웹 검색 값을 확인하세요.' });
    patch.webSearch = body.webSearch;
  }
  // Automatic compaction threshold of this session (/compact <N>): tokens, 0 = off, null = the default
  if (body.autoCompactTokens !== undefined) {
    // Changed only between turns: the running turn ends with the threshold it started with
    if (isSessionBusy(req.params.id)) return res.status(409).json({ error: '대화가 끝난 뒤 자동 압축 기준을 바꿀 수 있어요.' });
    if (body.autoCompactTokens === null) patch.autoCompactTokens = undefined;
    else {
      const n = Number(body.autoCompactTokens);
      if (!Number.isInteger(n) || (n !== 0 && (n < 10000 || n > 10000000))) return res.status(400).json({ error: '자동 압축 기준은 0(끄기) 또는 10,000~10,000,000 토큰입니다.' });
      patch.autoCompactTokens = n;
    }
  }
  if (!Object.keys(patch).length) return res.status(400).json({ error: '바꿀 설정이 없습니다.' });
  const rev = await mutateSessions((list) => {
    const s = list.find((x) => x.id === req.params.id);
    if (!s) throw Object.assign(Error('세션을 찾을 수 없습니다.'), { status: 404 });
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete s[k];
      else s[k] = v;
    }
    bumpSessionRev(s);
    return s.rev;
  });
  res.json({ ok: true, rev });
}));

app.post('/api/sessions/:id/memory/:operation',asyncRoute(async(req,res)=>{
  const {operation,id}=req.params;
  if(operation==='search'){
    const session=loadSessions().find(x=>x.id===id);
    if(!session)return res.status(404).json({error:'세션을 찾을 수 없습니다.'});
    return res.json({data:await hybridArchive(session,String(req.body?.query||''),24)});
  }
  if(!['compact','restore'].includes(operation))return res.sendStatus(404);
  const session=await mutateSessions(list=>{
    const s=list.find(x=>x.id===id);
    if(!s)throw Object.assign(Error('먼저 세션을 저장하세요.'),{status:404});
    const expected=req.body||{};
    if(isSessionBusy(id)||(s.memoryRev||0)!==expected.memoryRev||(s.runtimeRev||0)!==expected.runtimeRev||
      s.messages.length!==expected.length||s.messages.at(-1)?.id!==expected.lastId){
      throw Object.assign(Error('세션이 실행 중이거나 변경되었습니다. 새로고침 후 다시 시도하세요.'),{status:409});
    }
    if(operation==='restore')restoreSession(s);
    else archiveSession(s);
    s.updatedAt=new Date().toISOString();
    bumpSessionRev(s);
    return s;
  });
  if(operation!=='compact')return res.json({session});
  // A structured summary by a cheap model (compactBrief.js), focused on `focus` when the user gave one.
  // On failure the work state and the extract carry the archived part, as before.
  const focus=String(req.body?.focus||'').trim().slice(0,600);
  const brief=resolveApiKey().key?await briefArchive(id,{focus,timeoutMs:90000}):{ok:false,reason:'no api key'};
  res.json({session:loadSessions().find(x=>x.id===id)||session,brief});
}));

// Partial update (rename) — recorded in the session name ledger
app.patch('/api/sessions/:id', asyncRoute(async (req, res) => {
  if (typeof req.body?.title !== 'string') return res.status(400).json({ error: 'title is required.' });
  const r = await renameSession(req.params.id, req.body.title, 'user');
  res.json({ ok: true, ...r });
}));

app.delete('/api/sessions/:id', asyncRoute(async (req, res) => {
  noteSessionDeleted(req.params.id);
  await mutateSessions((sessions) => {
    const idx = sessions.findIndex((s) => s.id === req.params.id);
    if (idx >= 0) sessions.splice(idx, 1);
  });
  removeArchive(req.params.id);
  forgetPlanRanges(req.params.id);
  forgetTurns(req.params.id);
  res.json({ ok: true });
}));

app.get('/api/session-ledger', (req, res) => {
  res.json({ data: getLedger({ sessionId: req.query.sessionId ? String(req.query.sessionId) : undefined }) });
});

// =========================================================================
// SESSION RUNTIME (background runs & orchestration)
// =========================================================================
app.get('/api/runtime/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  // `client` = the page's id, so the page streaming a turn is not sent snapshots of that same turn
  subscribeRuntimeEvents(res, req.query.client ? String(req.query.client) : null);
  // `with=processes,schedules`: the same connection also carries those lists. Browsers allow six HTTP/1.1
  // connections per server for all tabs together, so a page keeps one permanent stream instead of three.
  const extra = String(req.query.with || '').split(',');
  const send = (event, data) => {
    if (res.writableEnded || res.destroyed) return;
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch {}
  };
  const unsubs = [];
  if (extra.includes('questions')) unsubs.push(subscribeQuestions(data=>send('questions',data)));
  if (extra.includes('processes')) unsubs.push(processManager.subscribe((event, data) => send(`proc_${event}`, data)));
  if (extra.includes('schedules')) unsubs.push(automationScheduler.subscribe(send));
  res.on('close', () => { for (const unsub of unsubs) unsub(); });
});

app.get('/api/runtime/state', (_req, res) => {
  res.json(getRuntimeState());
});

app.get('/api/agent/questions', (_req,res)=>res.set('Cache-Control','no-store').json(questionSnapshot()));
app.post('/api/agent/questions/:id', (req,res)=>{
  try { res.json(answerQuestion(req.params.id,req.body)); }
  catch(err){ res.status(err.status||500).json({error:err.status?err.message:'답변을 처리하지 못했습니다.'}); }
});

// Run a turn of this session in the background (survives closing the browser)
app.post('/api/runtime/sessions/:id/messages', asyncRoute(async (req, res) => {
  const id = req.params.id;
  if (!isSessionBusy(id)&&!loadSessions().some((s) => s.id === id)) return res.status(404).json({ error: '먼저 세션을 저장하세요.' });
  try {
    const r = runtimeEnqueue(id, {
    text: req.body?.text,
    attachments: Array.isArray(req.body?.attachments) ? req.body.attachments : undefined,
    origin: 'user',
    delivery:req.body?.delivery,runId:req.body?.runId,queuedId:req.body?.queuedId,approvePlan:req.body?.approvePlan,
    config: req.body?.config && typeof req.body.config === 'object' ? req.body.config : undefined,
  });
    res.json({ ok: true, ...r });
  }catch(error){res.status(409).json({error:error.message})}
}));

// Take back a message no model request has read yet: its text and files return to the page
app.delete('/api/runtime/sessions/:id/messages/:messageId', (req, res) => {
  try {
    res.json({ ok: true, ...cancelMessage(req.params.id, req.params.messageId) });
  } catch (err) {
    res.status(409).json({ error: err.message });
  }
});

app.post('/api/runtime/sessions/:id/steer', (req, res) => {
  try {
    steerSession(req.params.id, req.body?.assistantId, req.body?.text);
    res.json({ ok: true });
  } catch (err) {
    res.status(409).json({ error: err.message });
  }
});

app.post('/api/runtime/sessions/:id/stop', (req, res) => {
  res.json({ ok: true, ...runtimeStop(req.params.id, { reason: 'user' }) });
});

// User-initiated child session / background agent from the UI
app.post('/api/runtime/spawn', asyncRoute(async (req, res) => {
  const child = await spawnChildSession({
    parentId: req.body?.parentId || null,
    name: req.body?.name,
    task: req.body?.task,
    kind: req.body?.kind === 'agent' ? 'agent' : 'session',
    toolProfile: req.body?.kind === 'agent' && req.body?.access !== 'full' ? 'readonly' : undefined,
    config: req.body?.config && typeof req.body.config === 'object' ? req.body.config : {},
    by: 'user',
  });
  res.json({ ok: true, child });
}));

// =========================================================================
// MULTIMODAL UPLOAD PRE-PROCESSOR (Image / Video / Audio / PDF / Code)
// =========================================================================
const AUDIO_EXT_FORMATS = new Set(['wav', 'mp3', 'aiff', 'aac', 'ogg', 'flac', 'm4a']);
const DOC_EXTS = new Set(['pdf', 'docx', 'pptx', 'xlsx', 'epub']);
const TEXT_EXTS = new Set([
  'txt', 'md', 'json', 'yaml', 'yml', 'toml', 'xml', 'csv', 'tsv', 'log', 'ini', 'env',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'cs',
  'c', 'h', 'cpp', 'hpp', 'cc', 'html', 'htm', 'css', 'scss', 'sql', 'sh', 'ps1', 'bat', 'cmd',
  'dockerfile', 'gitignore', 'vue', 'svelte', 'php', 'swift', 'lua', 'r',
]);

app.post('/api/upload/process', upload.single('file'), asyncRoute(async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'No file uploaded.' });

  const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
  const ext = (path.extname(originalName).slice(1) || '').toLowerCase();
  const mime = (file.mimetype || 'application/octet-stream').toLowerCase();
  const autoTranscribe = req.body.autoTranscribe === 'true';

  // 1. Image
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
    const safeMime = mime.startsWith('image/') ? mime : `image/${ext === 'jpg' ? 'jpeg' : ext}`;
    return res.json({
      id: crypto.randomUUID(),
      kind: 'image',
      name: originalName,
      mimeType: safeMime,
      size: file.size,
      dataUrl: `data:${safeMime};base64,${file.buffer.toString('base64')}`,
    });
  }

  // 2. Video
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv'].includes(ext)) {
    const safeMime = mime.startsWith('video/') ? mime : ext === 'mov' ? 'video/quicktime' : `video/${ext}`;
    return res.json({
      id: crypto.randomUUID(),
      kind: 'video',
      name: originalName,
      mimeType: safeMime,
      size: file.size,
      dataUrl: `data:${safeMime};base64,${file.buffer.toString('base64')}`,
    });
  }

  // 3. Audio
  if (mime.startsWith('audio/') || AUDIO_EXT_FORMATS.has(ext)) {
    const audioFormat = AUDIO_EXT_FORMATS.has(ext) ? ext : 'mp3';
    let extractedText = '';
    if (autoTranscribe) {
      try {
        const tr = await transcribeAudioBuffer(file.buffer, originalName, mime);
        extractedText = tr?.text || '';
      } catch (err) {
        extractedText = `[ASR transcription failed: ${err.message}]`;
      }
    }
    return res.json({
      id: crypto.randomUUID(),
      kind: 'audio',
      name: originalName,
      mimeType: mime,
      size: file.size,
      audioFormat,
      base64: file.buffer.toString('base64'),
      dataUrl: `data:${mime || 'audio/mpeg'};base64,${file.buffer.toString('base64')}`,
      extractedText,
    });
  }

  // 4. Office / PDF docs -> Venice zero-retention text parser
  if (DOC_EXTS.has(ext) || mime === 'application/pdf') {
    let extractedText = '';
    try {
      extractedText = await parseDocumentBuffer(file.buffer, originalName, mime);
    } catch (err) {
      return res.status(422).json({ error: `${originalName} 문서에서 텍스트를 추출하지 못했습니다. ${err.message}` });
    }
    if (typeof extractedText !== 'string' || !extractedText.trim()) {
      return res.status(422).json({error: `${originalName} 문서에서 읽을 수 있는 본문을 찾지 못했습니다.`});
    }
    return res.json({
      id: crypto.randomUUID(),
      kind: 'document',
      name: originalName,
      mimeType: mime,
      size: file.size,
      extractedText,
      extractedChars: extractedText.length,
      dataUrl: `data:${mime};base64,${file.buffer.toString('base64')}`,
    });
  }

  // 5. Text / Code files
  if (mime.startsWith('text/') || TEXT_EXTS.has(ext) || !file.buffer.subarray(0, 1024).includes(0)) {
    const text = file.buffer.toString('utf8');
    return res.json({
      id: crypto.randomUUID(),
      kind: 'code',
      name: originalName,
      mimeType: mime || 'text/plain',
      size: file.size,
      extractedText: text,
      extractedChars: text.length,
    });
  }

  // 6. Generic fallback file block
  return res.json({
    id: crypto.randomUUID(),
    kind: 'file',
    name: originalName,
    mimeType: mime,
    size: file.size,
    dataUrl: `data:${mime};base64,${file.buffer.toString('base64')}`,
  });
}));

// =========================================================================
// CHAT & AGENT CODE SSE STREAMING
// =========================================================================
// Cover the entire HTTP turn, including routing before the agent loop starts.
// An abort may overtake a large chat request still uploading in the browser.
const httpTurns = new Map();
const earlyStops = new Map();
app.post('/api/chat/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const runId = req.body?.runId || `run_${crypto.randomBytes(6).toString('hex')}`;
  const writeEvent = (event, data) => {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {}
  };

  writeEvent('run_started', { runId });

  const streamSessionId = req.body?.sessionId || null;
  const early = earlyStops.get(runId);
  if (early && early.until>Date.now() && early.sessionId===streamSessionId) {
    earlyStops.delete(runId);
    writeEvent('done',{aborted:true});
    return res.end();
  }
  if (httpTurns.has(runId)) {
    writeEvent('error',{code:'DUPLICATE_RUN',message:'이미 사용 중인 실행 ID입니다.'});
    return res.end();
  }
  // Busy = a runtime (background) run, or another page's turn that is still running server-side
  if (streamSessionId && isSessionBusy(streamSessionId)) {
    writeEvent('error', { code: 'RUNTIME_BUSY', message: '이 세션은 다른 곳에서 실행 중입니다. 메시지를 대기열로 보냅니다.' });
    writeEvent('done', { aborted: true });
    return res.end();
  }
  if(streamSessionId){
    const saved=loadSessions().find(s=>s.id===streamSessionId);
    if(saved&&(saved.memoryRev||0)!==(req.body?.memoryRev||0)){
      writeEvent('error',{code:'STALE_ARCHIVE',message:'보관 구간이 바뀌어 이전 요청을 보내지 않았습니다. 세션을 다시 불러오세요.'});
      writeEvent('done',{aborted:true});
      return res.end();
    }
  }
  const reqMode = req.body?.mode === 'agent' ? 'agent' : 'chat';
  const control = new AbortController();
  // Session turns are mirrored server-side so they survive the browser going away (see runtime.js)
  const ext = streamSessionId
    ? beginExternalRun({
        sessionId: streamSessionId,
        cancel: () => control.abort(),
        runId,
        clientId: req.body?.clientId,
        mode: reqMode,
        turn: req.body?.turn,
        persistentMode: req.body?.persistentMode === true && !req.body?.planMode,
        carriedPlan: reqMode === 'agent' ? req.body?.currentPlan || null : null,
        model: req.body?.model,
      })
    : null;
  httpTurns.set(runId,{sessionId:streamSessionId,control});
  const sendEvent = (event, data) => {
    ext?.onEvent(event, data);
    writeEvent(event, data);
  };
  // Heartbeat: lets the page tell a stalled connection (mobile suspend, network switch) from a quiet tool
  const heartbeat = setInterval(() => writeEvent('ping', { t: Date.now() }), 10_000);

  res.on('close', () => {
    if (res.writableEnded) return;
    // A mirrored session turn keeps running without the page; anything else stops with it
    if (ext?.durable) ext.detach();
    else control.abort();
  });

  try {
    const settings = loadSettings();
    let targetModel = req.body?.model || (reqMode === 'agent' ? settings.defaultAgentModel : settings.defaultChatModel);
    let capabilities = req.body?.modelCapabilities || {};
    const reqMsgs = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const useSmartRouter = req.body?.smartRouter === true || (settings.smartRouterEnabled && req.body?.smartRouter !== false);
    if (useSmartRouter) {
      const lastU = [...reqMsgs].reverse().find((m) => m.role === 'user');
      const routed = await untilAborted(pickSmartModel({
        prompt: typeof lastU?.content === 'string' ? lastU.content : '',
        attachments: lastU?.attachments || [],
        mode: reqMode,
        fallbackModel: targetModel,
        signal:control.signal,
      }),control.signal);
      if (routed?.modelId) {
        if (targetModel !== routed.modelId) {
          const models = await fetchModels('text', false, control.signal).catch(() => []);
          const spec = models.find(m => m.id === routed.modelId)?.model_spec;
          capabilities = spec ? { ...spec.capabilities, availableContextTokens: spec.availableContextTokens, maxCompletionTokens: spec.maxCompletionTokens }
            : { ...capabilities, supportsVision: false };
        }
        targetModel = routed.modelId;
        sendEvent('routed_model', routed);
      }
    }
    ext?.setModel?.(targetModel);
    control.signal.throwIfAborted();
    await runChatOrAgentStream({
      runId,
      parentSignal: control.signal,
      sessionId: req.body?.sessionId || undefined,
      mode: reqMode,
      model: targetModel,
      messages: reqMsgs,
      workspacePath: req.body?.workspacePath || settings.workspacePath,
      workspacePaths: Array.isArray(req.body?.workspacePaths) && req.body.workspacePaths.length > 0
        ? req.body.workspacePaths
        : settings.workspacePaths,
      permissionMode: req.body?.permissionMode || settings.permissionMode || 'ask',
      planMode: Boolean(req.body?.planMode),
      persistentMode: reqMode === 'agent' && req.body?.persistentMode === true,
      toolLoading: req.body?.toolLoading === 'all' ? 'all' : req.body?.toolLoading === 'adaptive' ? 'adaptive' : undefined,
      persistentJob: ext?.job,
      turnInput: ext?.input,
      persistentLimits: req.body?.persistentLimits,
      temperature: req.body?.temperature,
      maxTokens: req.body?.maxTokens,
      reasoningEffort: req.body?.reasoningEffort,
      veniceParameters: req.body?.veniceParameters || {},
      systemPrompt: req.body?.systemPrompt,
      modelCapabilities: capabilities,
      photoMode: req.body?.photoMode,
      currentPlan: reqMode === 'agent' ? req.body?.currentPlan || null : null,
      sendEvent,
    });
  } catch (err) {
    if(control.signal.aborted)sendEvent('done',{aborted:true});
    else sendEvent('error', { message: err?.message || 'Unexpected stream error' });
  } finally {
    clearInterval(heartbeat);
    httpTurns.delete(runId);
    if (ext) await ext.finish().catch((err) => console.error('[chat] turn mirror finish failed:', err?.message));
    if (!res.writableEnded) res.end();
  }
});

// The page lost its stream (stalled or dropped): hand the turn to the server-side mirror
app.post('/api/chat/detach', (req, res) => {
  res.json({ ok: true, detached: detachExternalRun(String(req.body?.runId || '')) });
});

// Context usage breakdown of the next request (Claude Code style /context). Read-only.
app.post('/api/context/estimate', asyncRoute(async (req, res) => {
  const settings = loadSettings();
  const mode = req.body?.mode === 'agent' ? 'agent' : 'chat';
  const breakdown = await estimateRequestContext({
    permissionMode:req.body?.permissionMode||settings.permissionMode||'ask',
    mode, sessionId:req.body?.sessionId,maxTokens:req.body?.maxTokens,
    messages: Array.isArray(req.body?.messages) ? req.body.messages : [],
    systemPrompt: req.body?.systemPrompt,
    workspacePath: req.body?.workspacePath || settings.workspacePath,
    workspacePaths: Array.isArray(req.body?.workspacePaths) && req.body.workspacePaths.length > 0
      ? req.body.workspacePaths
      : settings.workspacePaths,
    modelCapabilities: req.body?.modelCapabilities || {},
    planMode: mode === 'agent' && Boolean(req.body?.planMode),
    persistentMode: mode === 'agent' && req.body?.persistentMode === true,
    toolLoading: req.body?.toolLoading,
    currentPlan: mode === 'agent' ? req.body?.currentPlan || null : null,
  });
  res.json(breakdown);
}));

app.post('/api/chat/abort', (req, res) => {
  const {runId,sessionId}=req.body||{};
  if (typeof runId!=='string' || !runId || runId.length>180) return res.status(400).json({error:'Invalid runId'});
  const turn=httpTurns.get(runId);
  if (turn) {
    if(sessionId && sessionId!==turn.sessionId)return res.status(409).json({error:'실행 대상 세션이 다릅니다.'});
    const returned=takeBack(turn.sessionId,runId);
    turn.control.abort();
    return res.json({ok:true,aborted:true,returned});
  }
  const aborted=abortRun(runId);
  if (!aborted && typeof sessionId==='string' && sessionId.length<=180) {
    for (const [key,item] of earlyStops) if(item.until<=Date.now())earlyStops.delete(key);
    if (earlyStops.size>=512)earlyStops.delete(earlyStops.keys().next().value);
    earlyStops.set(runId,{sessionId,until:Date.now()+60000});
  }
  res.json({ok:true,aborted});
});

// Old clients replace their only transcript with a summary. Require the reversible endpoint.
app.post('/api/chat/compact',(_req,res)=>res.status(409).json({error:'원문 보호를 위해 새로고침 후 대화 압축을 실행하세요.'}));

// Forwards resolveApproval's result (shared contract C2): { ok: true } or { ok: false, reason } with
// reason 'unknown' (no such pending approval, e.g. after a restart) or 'expired'. A boolean from an
// older agent.js maps to the same shape. Always HTTP 200 so the page can show the reason.
const APPROVAL_FAILURE_TEXT = {
  unknown: '이 승인 요청을 찾을 수 없습니다. 이미 처리됐거나 서버가 다시 시작되어 실행이 끝났습니다.',
  expired: '승인 요청이 만료되었습니다. 필요하면 작업을 다시 요청하세요.',
};
app.post('/api/agent/approve', (req, res) => {
  const { approvalId, decision, note } = req.body || {};
  if (typeof approvalId !== 'string' || !approvalId) {
    return res.json({ ok: false, reason: 'unknown', message: APPROVAL_FAILURE_TEXT.unknown });
  }
  const raw = resolveApproval(approvalId, decision, note);
  const result = raw && typeof raw === 'object'
    ? { ok: raw.ok === true, ...(raw.ok === true ? {} : { reason: raw.reason || 'unknown' }) }
    : raw ? { ok: true } : { ok: false, reason: 'unknown' };
  if (!result.ok) result.message = APPROVAL_FAILURE_TEXT[result.reason] || APPROVAL_FAILURE_TEXT.unknown;
  res.json(result);
});

// =========================================================================
// WINDOWS WORKSPACE & TERMINAL
// =========================================================================
app.get('/api/workspace/browse', asyncRoute(async (req, res) => {
  const dir = req.query.path ? String(req.query.path) : undefined;
  res.json(await browseDirectory(dir));
}));

app.get('/api/workspace/tree', asyncRoute(async (req, res) => {
  const root = String(req.query.workspace || loadSettings().workspacePath);
  const rel = String(req.query.path || '.');
  const depth = Math.min(4, Math.max(1, Number(req.query.depth) || 2));
  const tree = await getDirectoryTree(root, rel, depth, 250);
  res.json({ workspace: root, tree });
}));

app.get('/api/workspace/file', asyncRoute(async (req, res) => {
  const root = String(req.query.workspace || loadSettings().workspacePath);
  const filePath = String(req.query.path || '');
  const startLine = req.query.start ? Number(req.query.start) : 1;
  const endLine = req.query.end ? Number(req.query.end) : 1000;
  res.json(await readWorkspaceFile(root, filePath, startLine, endLine));
}));

app.post('/api/workspace/file', asyncRoute(async (req, res) => {
  const root = req.body.workspace || loadSettings().workspacePath;
  const result = await writeWorkspaceFile(root, req.body.path, req.body.content ?? '');
  res.json(result);
}));

app.post('/api/workspace/mkdir', asyncRoute(async (req, res) => {
  const root = req.body.workspace || loadSettings().workspacePath;
  const result = await createWorkspaceDirectory(root, req.body.path);
  res.json(result);
}));

app.post('/api/workspace/rename', asyncRoute(async (req, res) => {
  const root = req.body.workspace || loadSettings().workspacePath;
  const result = await renameWorkspaceEntry(root, req.body.oldPath, req.body.newPath);
  res.json(result);
}));

app.delete('/api/workspace/entry', asyncRoute(async (req, res) => {
  const root = String(req.query.workspace || req.body?.workspace || loadSettings().workspacePath);
  const targetPath = String(req.query.path || req.body?.path || '');
  assertInsideWorkspace(root, targetPath);
  const result = await deleteWorkspaceFile(root, targetPath);
  res.json(result);
}));

app.get('/api/workspace/git', asyncRoute(async (req, res) => {
  const root = String(req.query.workspace || loadSettings().workspacePath);
  res.json(await getGitStatus(root));
}));

app.get('/api/workspace/git-diff', asyncRoute(async (req, res) => {
  const root = String(req.query.workspace || loadSettings().workspacePath);
  const diffRes = await runPowerShellCommand('git status -sb; Write-Output "--- DIFF ---"; git diff; git diff --cached', root, {
    timeoutMs: 15_000,
  });
  res.json({ workspace: root, diff: diffRes.stdout || diffRes.stderr || '' });
}));

app.post('/api/workspace/terminal', asyncRoute(async (req, res) => {
  const root = req.body.workspace || loadSettings().workspacePath;
  const command = String(req.body.command || '').trim();
  if (!command) return res.status(400).json({ error: 'Command is required.' });
  const result = await runPowerShellCommand(command, root, { timeoutMs: 90_000 });
  res.json(result);
}));

// =========================================================================
// HYBRID BROWSER CONTROL (Built-in Edge/Chrome + External CDP + Live Screencast SSE)
// =========================================================================
app.get('/api/browser/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const writeEvent = (event, data) => {
    if (res.writableEnded || res.destroyed) return;
    // A phone that stops reading (app switched, slow link) gets no backlog of stale frames.
    if (event === 'frame' && res.writableLength > 1_000_000) return;
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {}
  };

  const unsubscribe = browserManager.subscribe(writeEvent);
  const keepAlive = setInterval(() => {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(': ping\n\n');
    } catch {}
  }, 15_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsubscribe();
  });
});

app.get('/api/browser/status', asyncRoute(async (_req, res) => {
  res.json(await browserManager.getStatus());
}));

app.post('/api/browser/connect', asyncRoute(async (req, res) => {
  const settings = loadSettings();
  const mode = req.body?.mode || settings.browserMode || 'cdp';
  const cdpUrl = req.body?.cdpUrl || settings.browserCdpUrl || 'http://127.0.0.1:9222';
  // CDP: attach to the agent's own visible Edge, launching it if it is not running yet.
  const status = mode === 'cdp'
    ? await browserManager.connectOrLaunchCdp(cdpUrl)
    : await browserManager.connect({
        mode,
        cdpUrl,
        headless: req.body?.headless !== undefined ? Boolean(req.body.headless) : settings.browserHeadless === true,
        viewport: req.body?.viewport,
      });
  res.json(status);
}));

// Files the user picks on the phone for the page's file chooser (or a given file input).
// Streamed to disk: no size limit and constant memory, whatever the file size.
const browserUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      try {
        if (!req.uploadDir) {
          req.uploadDir = path.join(UPLOADS_DIR, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
          fs.mkdirSync(req.uploadDir, { recursive: true });
        }
        cb(null, req.uploadDir);
      } catch (err) {
        cb(err);
      }
    },
    filename: (_req, file, cb) => {
      // multer hands over the name as latin1; restore UTF-8 (Korean names) and strip path parts.
      // Browsers send UTF-8; some Windows tools send the Korean code page (CP949), so try that too.
      const raw = Buffer.from(file.originalname || 'upload.bin', 'latin1');
      let name = raw.toString('utf8');
      if (name.includes('\uFFFD')) {
        try {
          name = new TextDecoder('euc-kr', { fatal: true }).decode(raw);
        } catch {
          name = file.originalname || 'upload.bin';
        }
      }
      cb(null, path.basename(name).replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_').slice(0, 160) || 'upload.bin');
    },
  }),
});

app.post('/api/browser/upload', browserUpload.array('files'), asyncRoute(async (req, res) => {
  const files = (req.files || []).map((f) => f.path);
  if (!files.length) return res.status(400).json({ error: '파일이 없습니다.' });
  const ref = req.body?.ref !== undefined && req.body.ref !== '' ? Number(req.body.ref) : undefined;
  const selector = req.body?.selector || undefined;
  const status = browserManager.fileChooser && ref === undefined && !selector
    ? await browserManager.fulfillFileChooser(files)
    : await browserManager.uploadFiles({ ref, selector, files, actor: 'user' });
  res.json(status);
}));

app.post('/api/browser/downloads/cancel', asyncRoute(async (req, res) => {
  res.json(await browserManager.cancelDownload(req.body?.id || req.body?.filename));
}));

// Ad blocking: on/off, or exempt / re-include the current (or a given) site. Saved in settings.
app.post('/api/browser/adblock', asyncRoute(async (req, res) => {
  await saveSettings((cur) => {
  const patchSet = {};
  if (typeof req.body?.enabled === 'boolean') patchSet.browserAdblock = req.body.enabled;
  if (req.body?.site) {
    const site = String(req.body.site).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
    const allow = new Set((cur.browserAdblockAllow || []).map((x) => String(x).toLowerCase()));
    if (req.body.allow) allow.add(site);
    else allow.delete(site);
    patchSet.browserAdblockAllow = [...allow];
  }
  return patchSet;
  });
  const next = loadSettings();
  res.json(browserManager.setAdblock({ enabled: next.browserAdblock !== false, allowSites: next.browserAdblockAllow || [] }));
}));

// Human handoff: the user finished (or gave up on) a verification page / requested step.
// =========================================================================
// WEB PUSH: agent news on the user's phones and computers, with the app closed
// =========================================================================
browserManager.onHandoff = (h) => {
  let host = '';
  try {
    host = h?.url ? new URL(h.url).host : '';
  } catch {}
  notifyPush({
    kind: 'handoff',
    title: '브라우저에서 직접 해 주세요',
    body: h?.kind === 'user' ? h.reason || '에이전트가 기다리고 있어요.' : `${host || '사이트'} · 사람 확인이 필요해요`,
    tag: 'handoff',
    url: '/?panel=browser',
  }).catch(() => {});
};

const PUSH_EVENT_KEYS = ['approval', 'question', 'plan', 'handoff', 'done', 'error', 'schedule'];
function pushConfig() {
  const st = loadSettings();
  const events = {};
  for (const k of PUSH_EVENT_KEYS) events[k] = st.pushEvents?.[k] !== false;
  return { publicKey: pushPublicKey(), enabled: st.pushEnabled !== false, preview: st.pushPreview !== false, events, devices: listPushDevices() };
}

app.get('/api/push/config', (_req, res) => {
  res.json(pushConfig());
});

app.post('/api/push/subscribe', (req, res) => {
  try {
    const { deviceId, subscription, label, oldEndpoint } = req.body || {};
    const device = savePushSubscription({ deviceId, subscription, label, oldEndpoint });
    res.json({ device, ...pushConfig() });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/push/unsubscribe', (req, res) => {
  removePushDevice(String(req.body?.deviceId || ''));
  res.json(pushConfig());
});

app.post('/api/push/test', asyncRoute(async (req, res) => {
  const results = await sendTestPush(req.body?.deviceId ? String(req.body.deviceId) : null);
  res.json({ results, ...pushConfig() });
}));

// Pages say whether they are on screen, so a device that already shows the app gets no push.
app.post('/api/push/presence', (req, res) => {
  notePushPresence(req.body?.deviceId, req.body || {});
  res.status(204).end();
});

app.post('/api/browser/handoff', asyncRoute(async (req, res) => {
  const action = String(req.body?.action || '');
  if (action === 'check') {
    await browserManager.checkHandoff({ settleMs: 0 });
    return res.json(await browserManager.getStatus());
  }
  // 완료 / 연장 must name the handoff on screen, so a stale tab or a stray script cannot end another.
  const open = browserManager.handoff;
  if (!open || req.body?.id !== open.id) return res.status(409).json({ error: '이미 끝났거나 다른 확인 요청입니다.', status: await browserManager.getStatus() });
  if (action === 'extend') return res.json(await browserManager.extendHandoff());
  if (action === 'done') return res.json(await browserManager.resolveHandoff());
  res.status(400).json({ error: `Unknown handoff action: ${action}` });
}));

app.post('/api/browser/launch-cdp', asyncRoute(async (req, res) => {
  const port = Number(req.body?.port) || 9222;
  const startUrl = req.body?.startUrl || 'https://www.google.com';
  const status = await browserManager.launchVisibleCdpBrowser(port, startUrl);
  res.json(status);
}));

app.post('/api/browser/disconnect', asyncRoute(async (_req, res) => {
  res.json(await browserManager.disconnect());
}));

app.post('/api/browser/navigate', asyncRoute(async (req, res) => {
  const status = await browserManager.openUrl(req.body?.url, Number(req.body?.waitMs ?? 600), {
    actor: req.body?.actor || 'user',
  });
  res.json(status);
}));

app.post('/api/browser/action', asyncRoute(async (req, res) => {
  const { action, ...params } = req.body || {};
  const actor = params.actor || 'user';
  let status;
  switch (action) {
    case 'back':
      status = await browserManager.goBack({ actor });
      break;
    case 'forward':
      status = await browserManager.goForward({ actor });
      break;
    case 'reload':
      status = await browserManager.reload({ actor });
      break;
    case 'hover':
      status = await browserManager.hover({ ...params, actor });
      break;
    case 'click':
      status = await browserManager.click({ ...params, actor });
      break;
    case 'type':
      status = await browserManager.type({ ...params, actor });
      break;
    case 'select':
      status = await browserManager.selectOption({ ...params, actor });
      break;
    case 'drag':
      status = await browserManager.drag({ ...params, actor });
      break;
    case 'wait':
      status = await browserManager.waitFor(params);
      break;
    case 'upload':
      status = await browserManager.uploadFiles({ ...params, actor });
      break;
    case 'press':
      status = await browserManager.pressKey(params.key, { actor });
      break;
    case 'scroll':
      status = await browserManager.scroll({ ...params, actor });
      break;
    case 'viewport':
      status = await browserManager.setViewport(params.width, params.height);
      break;
    case 'newTab':
      status = await browserManager.manageTabs('new', { url: params.url });
      break;
    case 'switchTab':
      status = await browserManager.manageTabs('switch', { index: params.index });
      break;
    case 'closeTab':
      status = await browserManager.manageTabs('close', { index: params.index });
      break;
    default:
      return res.status(400).json({ error: `Unknown browser action: ${action}` });
  }
  res.json(status);
}));

app.get('/api/browser/screenshot', asyncRoute(async (req, res) => {
  const fullPage = req.query.fullPage === '1' || req.query.fullPage === 'true';
  const annotate = req.query.annotate === '1' || req.query.annotate === 'true';
  const format = req.query.format === 'png' ? 'png' : 'jpeg';
  const quality = Math.min(95, Math.max(40, Number(req.query.quality) || 78));
  const shot = await browserManager.screenshot({ fullPage, format, quality, annotate, actor: 'user' });
  res.json({
    dataUrl: shot.dataUrl,
    url: shot.url,
    title: shot.title,
    viewport: shot.viewport,
    tabs: shot.tabs,
    mode: shot.mode,
    headless: shot.headless,
    connected: shot.connected,
    annotated: shot.annotated,
    annotatedCount: shot.annotatedCount,
    consoleErrorCount: shot.consoleErrorCount,
    networkErrorCount: shot.networkErrorCount,
  });
}));

app.get('/api/browser/snapshot', asyncRoute(async (req, res) => {
  const maxElements = Math.min(150, Math.max(10, Number(req.query.maxElements) || 80));
  const includeText = req.query.includeText !== '0' && req.query.includeText !== 'false';
  res.json(await browserManager.getDomSnapshot({ maxElements, includeText }));
}));

app.get('/api/browser/logs', (_req, res) => {
  res.json(browserManager.getLogs());
});

app.get('/api/browser/downloads', (_req, res) => {
  res.json({ downloads: browserManager.getDownloads() });
});

app.get('/api/browser/downloads/:filename', asyncRoute(async (req, res) => {
  const item = browserManager.resolveDownloadedFile(req.params.filename);
  res.download(item.savedPath, item.filename);
}));

app.post('/api/browser/downloads/copy', asyncRoute(async (req, res) => {
  const settings = loadSettings();
  const root = String(req.body?.workspace || settings.workspacePath);
  const item = browserManager.resolveDownloadedFile(req.body?.filename || req.body?.id);
  const relDest = String(req.body?.targetPath || item.filename).trim() || item.filename;
  const safe = assertInsideWorkspace(root, relDest);
  const copied = await browserManager.copyDownloadedFileTo(item.filename, safe.resolved);
  res.json({
    ok: true,
    workspace: root,
    path: safe.relative,
    fullPath: copied.destFullPath,
    bytes: copied.bytes,
  });
}));

app.get('/api/browser/dialogs', (_req, res) => {
  res.json(browserManager.getDialogs());
});

app.post('/api/browser/dialogs/policy', (req, res) => {
  const action = req.body?.action === 'dismiss' ? 'dismiss' : 'accept';
  const promptText = req.body?.promptText ?? '';
  res.json(browserManager.configureDialogPolicy({ action, promptText }));
});

app.post('/api/browser/eval', asyncRoute(async (req, res) => {
  const result = await browserManager.evaluate(req.body?.expression || '');
  res.json({ result });
}));

// =========================================================================
// PERSISTENT MEMORY, AGENTS.md / CLAUDE.md / SKILLS.md & MODULAR SKILLS
// =========================================================================
// Memory is per workspace folder (.venice/memory.sqlite, legacy .venice/memory.json). `workspace` defaults to the current folder.
const memoryWorkspace = (v) => (v ? String(v) : loadSettings().workspacePath);
app.get('/api/memory', asyncRoute(async (req, res) => {
  const workspace=memoryWorkspace(req.query.workspace),profile=loadSettings().memoryProfile;
  const {items,semantic}=await recallMemories({
    workspace,
    category: req.query.category ? String(req.query.category) : undefined,
    query: req.query.query ? String(req.query.query) : undefined,
    pinnedOnly: req.query.pinned === '1',
    offset:req.query.offset,asOf:req.query.as_of,preserveAll:true,profile,
  },200);
  res.json({data:req.query.as_of?items:memoryAnnotations(workspace,items,profile),semantic});
}));

app.post('/api/memory', asyncRoute(async (req, res) => {
  const result = await saveMemory({
    id: req.body?.id,
    workspace: memoryWorkspace(req.body?.workspace),
    category: req.body?.category || 'fact',
    title: req.body?.title,
    content: req.body?.content,
    tags: req.body?.tags || [],
    pinned: req.body?.pinned,
    source: 'user', revision:req.body?.revision,profile:loadSettings().memoryProfile,
  });
  res.json(result);
}));

app.post('/api/memory/:id/feedback',asyncRoute(async (req,res)=>{
  const {revision,signal}=req.body||{};
  if(!Number.isSafeInteger(revision)||!['useful','irrelevant','clear'].includes(signal))
    return res.status(400).json({error:'현재 메모리 버전과 피드백을 확인하세요.'});
  const profile=loadSettings().memoryProfile;
  if(req.body?.profile!==undefined&&req.body.profile!==profile)return res.status(409).json({error:'메모리 프로필이 변경되었습니다. 새로고침하세요.'});
  if(profile===false)return res.status(409).json({error:'개인화가 꺼져 있습니다.'});
  res.json(memoryFeedback({workspace:memoryWorkspace(req.body?.workspace),id:req.params.id,profile,signal,revision}));
}));
app.get('/api/memory/:id/history',(req,res)=>{
  res.json({data:priorVersions(memoryWorkspace(req.query.workspace),req.params.id)});
});

app.post('/api/memory/:id/pin', asyncRoute(async (req, res) => {
  res.json({ item: await togglePinMemory(req.params.id, memoryWorkspace(req.query.workspace || req.body?.workspace),req.query.rev?Number(req.query.rev):undefined,loadSettings().memoryProfile) });
}));

app.delete('/api/memory/:id', asyncRoute(async (req, res) => {
  res.json(await deleteMemory(req.params.id, memoryWorkspace(req.query.workspace),'user',req.query.rev?Number(req.query.rev):undefined));
}));

app.get('/api/memory/docs', (req, res) => {
  const settings = loadSettings();
  const rawList = req.query.workspaces ? String(req.query.workspaces).split('|').filter(Boolean) : settings.workspacePaths;
  // The memory hub edits and saves these files: always the whole file, never the cut model copy
  res.json(discoverWorkspaceInstructions(rawList, { full: true }));
});

app.post('/api/memory/docs', asyncRoute(async (req, res) => {
  const settings = loadSettings();
  const workspace = req.body?.workspace || settings.workspacePath;
  const filename = req.body?.filename || 'AGENTS.md';
  const result = await writeWorkspaceInstructionDoc(workspace, filename, req.body?.content);
  res.json(result);
}));

app.post('/api/memory/skills', asyncRoute(async (req, res) => {
  const settings = loadSettings();
  const result = await saveModularSkill({
    scope: req.body?.scope || 'workspace',
    workspace: req.body?.workspace || settings.workspacePath,
    slug: req.body?.slug,
    name: req.body?.name,
    description: req.body?.description,
    body: req.body?.body,
  });
  res.json(result);
}));

app.get('/api/memory/skills/:name', asyncRoute(async (req, res) => {
  const settings = loadSettings();
  res.json(await readSkillByIdentifier(req.params.name, settings.workspacePaths));
}));

// =========================================================================
// AGENT CHECKPOINTS & 1-CLICK ROLLBACK
// =========================================================================
app.get('/api/checkpoints/:sessionId', (req, res) => {
  res.json({ data: listCheckpointsSummary(req.params.sessionId) });
});

app.post('/api/checkpoints/:sessionId/:checkpointId/rollback', asyncRoute(async (req, res) => {
  res.json(await rollbackCheckpoint(req.params.sessionId, req.params.checkpointId));
}));

// =========================================================================
// BACKGROUND PROCESS MANAGER (Dev Servers & Live SSE Logs)
// =========================================================================
app.get('/api/processes/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const send = (ev, data) => {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {}
  };
  const unsub = processManager.subscribe(send);
  const ka = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) {
      try { res.write(': ping\n\n'); } catch {}
    }
  }, 15_000);
  req.on('close', () => {
    clearInterval(ka);
    unsub();
  });
});

app.get('/api/processes', (_req, res) => {
  res.json({ processes: processManager.list() });
});

app.post('/api/processes/start', asyncRoute(async (req, res) => {
  const settings = loadSettings();
  const proc = processManager.start({
    name: req.body?.name,
    command: req.body?.command,
    cwd: req.body?.workspace || settings.workspacePath,
  });
  res.json({ process: proc });
}));

app.get('/api/processes/:id/logs', asyncRoute(async (req, res) => {
  res.json(processManager.getLogs(req.params.id, Number(req.query.tail) || 150));
}));

app.post('/api/processes/:id/stop', asyncRoute(async (req, res) => {
  const proc = processManager.stop(req.params.id, { by: 'user' });
  // The agent that started the task must know it is gone: into its running turn now, else its next turn
  let notified = false;
  if (proc.ownerSessionId && proc.stoppedBy === 'user') {
    notified = noticeToLiveTurn(proc.ownerSessionId, backgroundStopNotice(proc));
    if (notified) processManager.markUserStopReported(proc.id);
  }
  res.json({ process: proc, notified });
}));

app.post('/api/processes/:id/restart', asyncRoute(async (req, res) => {
  res.json({ process: await processManager.restart(req.params.id) });
}));

app.delete('/api/processes/:id', (req, res) => {
  res.json(processManager.remove(req.params.id));
});

// =========================================================================
// MCP SERVER HUB (Stdio + Streamable HTTP JSON-RPC)
// =========================================================================
app.get('/api/mcp/servers', (_req, res) => {
  res.json({ servers: mcpHub.listServers() });
});

app.post('/api/mcp/servers', asyncRoute(async (req, res) => {
  res.json({ servers: await mcpHub.saveServer(req.body || {}) });
}));

app.delete('/api/mcp/servers/:id', asyncRoute(async (req, res) => {
  res.json({ servers: await mcpHub.deleteServer(req.params.id) });
}));

app.post('/api/mcp/servers/:id/connect', asyncRoute(async (req, res) => {
  const srv = await mcpHub.connectServer(req.params.id);
  res.json({ server: srv, servers: mcpHub.listServers() });
}));

app.post('/api/mcp/servers/:id/disconnect', (req, res) => {
  mcpHub.disconnectServer(req.params.id);
  res.json({ servers: mcpHub.listServers() });
});

// =========================================================================
// LOCAL KNOWLEDGE VAULT (Document Folder RAG)
// =========================================================================
app.get('/api/vault/status', (_req, res) => {
  res.json(knowledgeVault.getStatus());
});

app.post('/api/vault/folders', asyncRoute(async (req, res) => {
  const folders = Array.isArray(req.body?.folders) ? req.body.folders : [];
  await knowledgeVault.setFolders(folders);
  res.json(await knowledgeVault.reindex(folders));
}));

app.post('/api/vault/reindex', asyncRoute(async (_req, res) => {
  res.json(await knowledgeVault.reindex());
}));

app.get('/api/vault/search', (req, res) => {
  const q = String(req.query.q || '');
  const limit = Number(req.query.limit) || 8;
  res.json({ results: knowledgeVault.search(q, limit) });
});

app.get('/api/vault/source', asyncRoute(async (req, res) => {
  const fullPath = String(req.query.path || '');
  const startLine = Number(req.query.startLine) || 1;
  const endLine = Number(req.query.endLine) || 60;
  res.json(await knowledgeVault.readSourceContext(fullPath, startLine, endLine));
}));

// =========================================================================
// ANDROID PHONE (the phone's app keeps /api/mobile/link open)
// =========================================================================
app.post('/api/mobile/link', (req, res) => mobileHub.poll(req.body, req, res));
app.get('/api/mobile/status', (_req, res) => res.json(mobileHub.status()));
app.post('/api/mobile/select', asyncRoute(async (req, res) => res.json(mobileHub.select(String(req.body?.id || '')))));
app.post('/api/mobile/forget', asyncRoute(async (req, res) => res.json(mobileHub.forget(String(req.body?.id || '')))));
app.post('/api/mobile/screenshot', asyncRoute(async (req, res) => {
  const r = await mobileHub.command({ do: 'look', image: true }, { device: String(req.body?.id || '') });
  res.json({ image: r.image ? 'data:image/jpeg;base64,' + r.image : '', error: r.imageError || '', screen: { ...r.screen, elements: undefined, count: r.screen?.elements?.length || 0 } });
}));
app.post('/api/mobile/file/:token', asyncRoute((req, res) => mobileHub.receiveFile(req.params.token, req, res)));
app.get('/api/mobile/file/:token', asyncRoute((req, res) => mobileHub.sendFile(req.params.token, res)));
app.get('/api/mobile/mirror/view', (req, res) => mobileHub.mirrorView(String(req.query.id || ''), res));
app.get('/api/mobile/mirror/events', (req, res) => mobileHub.mirrorEvents(String(req.query.id || ''), res));
app.post('/api/mobile/mirror/up', asyncRoute((req, res) => mobileHub.mirrorUp(String(req.query.id || ''), req, res)));
app.post('/api/mobile/mirror/input', asyncRoute(async (req, res) => res.json(mobileHub.mirrorInput(String(req.body?.id || ''), req.body?.events))));
// Any command, for the control page and scripts/mobile.mjs
app.post('/api/mobile/command', asyncRoute(async (req, res) => {
  const cmd = req.body?.cmd;
  if (!cmd || typeof cmd !== 'object' || ['pull', 'push', 'mirror'].includes(cmd.do)) return res.status(400).json({ error: '명령이 올바르지 않습니다.' });
  res.json(await mobileHub.command(cmd, { device: String(req.body.id || ''), timeoutMs: commandTime(cmd) }));
}));
app.get('/api/mobile/pull', asyncRoute(async (req, res) => {
  const f = await mobileHub.pull(String(req.query.path || ''), { device: String(req.query.id || '') });
  res.download(f.file, f.name, { dotfiles: 'allow' }, () => fs.rm(f.file, { force: true }, () => {}));
}));
app.post('/api/mobile/push', asyncRoute(async (req, res) => {
  const tmp = mobileHub.tmpFile();
  try {
    await pipeline(req, fs.createWriteStream(tmp));
    res.json(await mobileHub.push(tmp, { device: String(req.query.id || ''), name: String(req.query.name || 'file'), to: String(req.query.path || ''), overwrite: req.query.overwrite === '1' }));
  } finally { fs.rm(tmp, { force: true }, () => {}); }
}));
// The small chat that floats over the other apps of the phone
app.get('/api/mobile/chat', asyncRoute(async (_req, res) => res.json(await mobileChat.overview())));
app.get('/api/mobile/chat/:id', (req, res) => mobileChat.watch(req.params.id, res, { quick: req.query.quick === '1' }));
app.post('/api/mobile/voice/bridge', asyncRoute(async (req, res) => res.json(await mobileChat.bridge(req.body))));
app.post('/api/mobile/chat', asyncRoute(async (req, res) => res.json(await mobileChat.send(req.body))));
characterRoutes(app, path.dirname(APK_FILE));
app.get('/api/mobile/app.apk', (_req, res) => {
  if (!fs.existsSync(APK_FILE)) return res.status(404).json({ error: '아직 만들어진 앱이 없습니다.' });
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="VeniceWeb-Mobile-Control.apk"');
  res.sendFile(APK_FILE);
});

// =========================================================================
// WINDOWS DESKTOP COMPUTER USE (LIVE STREAM + DIRECT DISPLAY CONTROL)
// =========================================================================
app.get('/api/desktop/monitors', asyncRoute(async (_req, res) => {
  res.json({ monitors: await listMonitors(), state: desktopHub.getState() });
}));

app.get('/api/desktop/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  const monitor = Number(req.query.monitor) || 0;
  const unsub = desktopHub.subscribe((ev, data) => {
    if (res.writableEnded || res.destroyed) return;
    try { res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); } catch {}
  }, monitor);
  const ka = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) {
      try { res.write(': ping\n\n'); } catch {}
    }
  }, 15_000);
  req.on('close', () => {
    clearInterval(ka);
    unsub();
  });
});

app.get('/api/desktop/screenshot', asyncRoute(async (req, res) => {
  const format = req.query.format === 'png' ? 'png' : 'jpeg';
  const monitorIndex = Number(req.query.monitor) || 0;
  const grid = req.query.grid === '1' || req.query.grid === 'true';
  const maxWidth = Number(req.query.maxWidth) || 1440;
  const shot = await captureDesktopScreen({ format, monitorIndex, grid, maxWidth });
  res.json({
    dataUrl: shot.dataUrl,
    width: shot.width,
    height: shot.height,
    captureWidth: shot.captureWidth,
    captureHeight: shot.captureHeight,
    monitorIndex: shot.monitorIndex,
    monitorCount: shot.monitorCount,
    deviceName: shot.deviceName,
    capturedAt: shot.capturedAt,
  });
}));

app.post('/api/desktop/control', asyncRoute(async (req, res) => {
  const { action, actor = 'user', ...p } = req.body || {};
  if (action === 'click') return res.json(await desktopClick({ ...p, actor }));
  if (action === 'move') return res.json(await desktopMove({ ...p, actor }));
  if (action === 'drag') return res.json(await desktopDrag({ ...p, actor }));
  if (action === 'scroll') return res.json(await desktopScroll({ ...p, actor }));
  if (action === 'type') return res.json(await desktopType({ ...p, actor }));
  if (action === 'hotkey') return res.json(await desktopHotkey({ ...p, actor }));
  if (action === 'focus') return res.json(await focusDesktopWindow({ ...p, actor }));
  res.status(400).json({ error: `Unknown desktop control action: ${action}` });
}));

app.post('/api/desktop/emergency-stop', (req, res) => {
  const stopped = req.body?.stopped !== false;
  res.json(desktopHub.setEmergencyStop(stopped));
});

app.get('/api/desktop/windows', asyncRoute(async (_req, res) => {
  res.json({ windows: await listActiveWindows() });
}));

app.get('/api/desktop/clipboard', asyncRoute(async (_req, res) => {
  res.json(await readDesktopClipboard({ actor: 'user' }));
}));

app.post('/api/desktop/clipboard', asyncRoute(async (req, res) => {
  res.json(await writeDesktopClipboard(req.body?.text ?? '', { actor: 'user' }));
}));

app.post('/api/desktop/open', asyncRoute(async (req, res) => {
  res.json(await openDesktopTarget(req.body?.target, { actor: 'user' }));
}));

// =========================================================================
// GIT WORKFLOW UI & AI COMMIT MESSAGE GENERATOR
// =========================================================================
app.get('/api/git/status', asyncRoute(async (req, res) => {
  const ws = String(req.query.workspace || loadSettings().workspacePath);
  res.json(await getDetailedGitStatus(ws));
}));

app.get('/api/git/diff', asyncRoute(async (req, res) => {
  const ws = String(req.query.workspace || loadSettings().workspacePath);
  const filePath = req.query.path ? String(req.query.path) : '';
  const staged = req.query.staged === '1' || req.query.staged === 'true';
  res.json(await getFileGitDiff(ws, filePath, staged));
}));

app.post('/api/git/stage', asyncRoute(async (req, res) => {
  const ws = String(req.body?.workspace || loadSettings().workspacePath);
  res.json(await stageGitFiles(ws, req.body?.files || []));
}));

app.post('/api/git/unstage', asyncRoute(async (req, res) => {
  const ws = String(req.body?.workspace || loadSettings().workspacePath);
  res.json(await unstageGitFiles(ws, req.body?.files || []));
}));

app.post('/api/git/discard', asyncRoute(async (req, res) => {
  const ws = String(req.body?.workspace || loadSettings().workspacePath);
  res.json(await discardGitFile(ws, req.body?.path));
}));

app.post('/api/git/commit', asyncRoute(async (req, res) => {
  const ws = String(req.body?.workspace || loadSettings().workspacePath);
  const hookRun = await runHooksForEvent('pre_commit', { workspace: ws }).catch(() => ({ passed: true, ran: 0, results: [] }));
  if (hookRun.ran > 0 && !hookRun.passed && !req.body?.skipHooks) {
    return res.status(400).json({
      error: `Pre-commit hook failed: ${hookRun.results.filter((r) => r.exitCode !== 0).map((r) => `${r.name}: ${r.stderr || r.stdout}`).join(' | ').slice(0, 600)}`,
      hooks: hookRun,
    });
  }
  res.json(await commitGitChanges(ws, req.body?.message));
}));

app.post('/api/git/push', asyncRoute(async (req, res) => {
  const ws = String(req.body?.workspace || loadSettings().workspacePath);
  res.json(await pushGitChanges(ws));
}));

app.post('/api/git/pull', asyncRoute(async (req, res) => {
  const ws = String(req.body?.workspace || loadSettings().workspacePath);
  res.json(await pullGitChanges(ws));
}));

app.post('/api/git/checkout', asyncRoute(async (req, res) => {
  const ws = String(req.body?.workspace || loadSettings().workspacePath);
  res.json(await checkoutGitBranch(ws, req.body?.branch, Boolean(req.body?.createNew)));
}));

app.post('/api/git/stash', asyncRoute(async (req, res) => {
  const ws = String(req.body?.workspace || loadSettings().workspacePath);
  res.json(await stashGitChanges(ws, req.body?.action || 'push', req.body?.message || ''));
}));

app.post('/api/git/ai-commit-msg', asyncRoute(async (req, res) => {
  const ws = String(req.body?.workspace || loadSettings().workspacePath);
  res.json(await generateAiCommitMessage(ws, req.body?.model));
}));

// =========================================================================
// REAL-TIME STREAMING INTERACTIVE POWERSHELL TERMINAL
// =========================================================================
app.get('/api/terminal/sessions', (_req, res) => {
  res.json({ sessions: terminalManager.listSessions() });
});

app.post('/api/terminal/sessions', (req, res) => {
  const ws = String(req.body?.workspace || loadSettings().workspacePath);
  const session = terminalManager.createSession({ cwd: ws, name: req.body?.name });
  res.json({ session });
});

app.get('/api/terminal/sessions/:id/stream', (req, res) => {
  if (!terminalManager.getSession(req.params.id)) {
    return res.status(404).json({ error: 'Terminal session not found.' });
  }
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  const unsub = terminalManager.subscribe(req.params.id, (ev, data) => {
    if (res.writableEnded || res.destroyed) return;
    try { res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); } catch {}
  });
  const ka = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) {
      try { res.write(': ping\n\n'); } catch {}
    }
  }, 15_000);
  req.on('close', () => {
    clearInterval(ka);
    unsub();
  });
});

app.post('/api/terminal/sessions/:id/input', asyncRoute(async (req, res) => {
  res.json(terminalManager.writeInput(req.params.id, req.body?.data ?? '', Boolean(req.body?.appendNewline)));
}));

app.post('/api/terminal/sessions/:id/interrupt', asyncRoute(async (req, res) => {
  res.json(terminalManager.interruptSession(req.params.id));
}));

app.post('/api/terminal/sessions/:id/clear', asyncRoute(async (req, res) => {
  res.json(terminalManager.clearBuffer(req.params.id));
}));

app.delete('/api/terminal/sessions/:id', (req, res) => {
  res.json(terminalManager.closeSession(req.params.id));
});

// =========================================================================
// DEEP RESEARCH STUDIO (Multi-Hop Parallel Web + Vault Report Generator)
// =========================================================================
app.post('/api/research/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const ac = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ac.abort();
  });
  const sendEvent = (ev, data) => {
    if (res.writableEnded || res.destroyed) return;
    try { res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); } catch {}
  };

  try {
    await runDeepResearch({
      topic: req.body?.topic,
      model: req.body?.model,
      depth: req.body?.depth || 'standard',
      includeVault: req.body?.includeVault !== false,
      signal: ac.signal,
      sendEvent,
    });
  } catch (err) {
    if (!ac.signal.aborted) {
      sendEvent('error', { message: err?.message || 'Deep Research failed' });
    }
  } finally {
    if (!res.writableEnded) res.end();
  }
});

app.get('/api/research/reports', (_req, res) => {
  res.json({ reports: listResearchReports() });
});

app.delete('/api/research/reports/:id', asyncRoute(async (req, res) => {
  res.json({ reports: await deleteResearchReport(req.params.id) });
}));

// =========================================================================
// AUTOMATIC VERIFICATION HOOKS (Claude Code-style Event Hooks)
// =========================================================================
app.get('/api/hooks', (_req, res) => {
  res.json({ hooks: loadHooks() });
});

app.post('/api/hooks', asyncRoute(async (req, res) => {
  res.json({ hooks: await saveHook(req.body || {}) });
}));

app.post('/api/hooks/:id/toggle', asyncRoute(async (req, res) => {
  res.json({ hooks: await toggleHook(req.params.id) });
}));

app.delete('/api/hooks/:id', asyncRoute(async (req, res) => {
  res.json({ hooks: await deleteHook(req.params.id) });
}));

app.post('/api/hooks/test', asyncRoute(async (req, res) => {
  const ws = String(req.body?.workspace || loadSettings().workspacePath);
  const event = req.body?.event || 'post_edit';
  const filePath = req.body?.filePath || 'test.ts';
  res.json(await runHooksForEvent(event, { workspace: ws, filePath }));
}));

// =========================================================================
// USAGE & COST ANALYTICS + SMART MODEL ROUTER
// =========================================================================
app.get('/api/analytics/usage', (req, res) => {
  res.json(getUsageAnalytics(Number(req.query.days) || 14));
});

// Daily cost budget (C4): { limitUsd, spentUsd, over, enforced, exceeded }. dailyBudgetUsd > 0 sets it; exceeded
// (runs stop) needs settings.dailyBudgetEnforced as well, so the stored budget alone only warns.
app.get('/api/analytics/budget', (_req, res) => {
  res.json(dailyBudgetStatus());
});

// Limits a Persistent run gets when it has none of its own (C6); scheduled runs use the same values.
app.get('/api/persistent/defaults', (_req, res) => {
  res.json({ limits: DEFAULT_PERSISTENT_LIMITS });
});

app.delete('/api/analytics/usage', asyncRoute(async (_req, res) => {
  res.json(await clearUsageAnalytics());
}));

app.post('/api/router/pick', asyncRoute(async (req, res) => {
  res.json(await pickSmartModel(req.body || {}));
}));

// =========================================================================
// EXTERNAL PUSH NOTIFICATIONS (Telegram Bot / Discord Webhook)
// =========================================================================
app.post('/api/notifications/test', asyncRoute(async (req, res) => {
  res.json(await testExternalNotification(req.body?.channel));
}));

// =========================================================================
// 1-CLICK FULL ZIP BACKUP & RESTORE
// =========================================================================
app.get('/api/backup/export', asyncRoute(async (req, res) => {
  const includeSecrets = req.query.includeSecrets === '1' || req.query.includeSecrets === 'true';
  const zip = await createBackupZip({ includeSecrets });
  res.download(zip.path, zip.filename, (err) => {
    zip.cleanup();
    if (err && !res.headersSent) res.status(500).json({ error: err.message });
  });
}));

// To disk, not memory: a backup grows with the conversations and the 60 MB limit above made large ones unusable
const backupUpload = multer({
  storage: multer.diskStorage({ destination: os.tmpdir(), filename: (_req, _file, cb) => cb(null, `venice-upload-${crypto.randomUUID()}.zip`) }),
  limits: { fileSize: 16 * 1024 ** 3 },
});
let restoring = false;
app.post('/api/backup/restore', backupUpload.single('file'), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'ZIP 백업 파일을 선택해 주세요.' });
  let mine = false;
  try {
    if (restoring || anySessionBusy() || automationScheduler.runningJobs.size > 0) {
      return res.status(409).json({ error: '실행 중이거나 대기 중인 작업이 있습니다. 모두 끝난 뒤 복원해 주세요.' });
    }
    restoring = mine = true;
    const result = await restoreBackupZip(req.file.path);
    automationScheduler.reload();
    mcpHub.reload();
    reloadMemory();
    adoptRestoredSessions();
    res.json(result);
  } finally {
    if (mine) restoring = false;
    fs.promises.rm(req.file.path, { force: true }).catch(() => {});
  }
}));

// =========================================================================
// CRON AUTOMATION SCHEDULER
// =========================================================================
app.get('/api/schedules/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  const unsub = automationScheduler.subscribe((ev, data) => {
    if (res.writableEnded || res.destroyed) return;
    try { res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); } catch {}
  });
  const ka = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) {
      try { res.write(': ping\n\n'); } catch {}
    }
  }, 15_000);
  req.on('close', () => {
    clearInterval(ka);
    unsub();
  });
});

app.get('/api/schedules', (_req, res) => {
  res.json({ jobs: automationScheduler.listJobs(), runs: automationScheduler.listRuns(30) });
});

app.post('/api/schedules', asyncRoute(async (req, res) => {
  res.json({ jobs: await automationScheduler.saveJob(req.body || {}) });
}));

app.post('/api/schedules/:id/toggle', asyncRoute(async (req, res) => {
  res.json({ jobs: await automationScheduler.toggleJob(req.params.id) });
}));

app.post('/api/schedules/:id/run', asyncRoute(async (req, res) => {
  const run = await automationScheduler.runJobNow(req.params.id, 'manual');
  res.json({ run, jobs: automationScheduler.listJobs(), runs: automationScheduler.listRuns(30) });
}));

app.delete('/api/schedules/:id', asyncRoute(async (req, res) => {
  res.json({ jobs: await automationScheduler.deleteJob(req.params.id) });
}));

// =========================================================================
// IMAGE STUDIO (Generate / Edit / Multi-Edit / Upscale / Remove BG)
// =========================================================================
app.post('/api/image/generate', asyncRoute(async (req, res) => {
  const payload = {
    model: req.body.model || loadSettings().defaultImageModel || 'seedream-v5-5',
    prompt: req.body.prompt,
    safe_mode: req.body.safe_mode ?? false,
    return_binary: false,
  };
  const optionalFields = [
    'negative_prompt', 'width', 'height', 'aspect_ratio', 'resolution', 'quality',
    'steps', 'style_preset', 'seed', 'enhance_prompt', 'variants', 'format', 'enable_web_search',
  ];
  for (const f of optionalFields) {
    if (req.body[f] !== undefined && req.body[f] !== '' && req.body[f] !== null) {
      payload[f] = req.body[f];
    }
  }

  const resp = await venicePostJson('/image/generate', payload);
  const rawImages = Array.isArray(resp.images) ? resp.images.filter(Boolean) : [];
  if (rawImages.length === 0) {
    return res.status(502).json({ error: 'Venice returned no images.' });
  }

  const savedItems = [];
  for (const b64 of rawImages) {
    const ext = detectImageExt(b64);
    const entry = await saveMediaBuffer('image', Buffer.from(b64, 'base64'), ext, {
      action: 'generate',
      model: payload.model,
      prompt: payload.prompt,
      aspect_ratio: payload.aspect_ratio,
      style_preset: payload.style_preset,
    });
    savedItems.push(entry);
  }
  res.json({ items: savedItems });
}));

app.post('/api/image/edit', asyncRoute(async (req, res) => {
  const { image, images, prompt, model, aspect_ratio, resolution, quality, safe_mode, enhance_prompt, output_format } = req.body;
  const isMulti = Array.isArray(images) && images.length > 1;
  let result;
  if (isMulti) {
    const body = {
      images,
      prompt,
      ...(model ? { modelId: model } : {}),
      ...(aspect_ratio ? { aspect_ratio } : {}),
      ...(resolution ? { resolution } : {}),
      ...(quality ? { quality } : {}),
      ...(enhance_prompt !== undefined ? { enhance_prompt } : {}),
      ...(output_format ? { output_format } : {}),
    };
    result = await venicePostBinary('/image/multi-edit', { json: body });
  } else {
    const singleImage = image || (Array.isArray(images) ? images[0] : '');
    const body = {
      image: singleImage,
      prompt,
      ...(model ? { model } : {}),
      ...(aspect_ratio ? { aspect_ratio } : {}),
      ...(resolution ? { resolution } : {}),
      safe_mode: safe_mode ?? false,
      ...(enhance_prompt !== undefined ? { enhance_prompt } : {}),
      ...(output_format ? { output_format } : {}),
    };
    result = await venicePostBinary('/image/edit', { json: body });
  }
  const ext = detectImageExt(result.contentType);
  const entry = await saveMediaBuffer('image', result.buffer, ext, {
    action: isMulti ? 'multi-edit' : 'edit',
    model: model || 'default-edit',
    prompt,
    enhancedPrompt: result.enhancedPrompt,
  });
  res.json({ item: entry });
}));

app.post('/api/image/upscale', upload.single('image'), asyncRoute(async (req, res) => {
  let buffer;
  let contentType = 'image/png';
  let filename = 'image.png';

  if (req.file) {
    buffer = req.file.buffer;
    contentType = req.file.mimetype || 'image/png';
    filename = req.file.originalname || 'image.png';
  } else if (req.body.imageDataUrl) {
    const m = String(req.body.imageDataUrl).match(/^data:([^;]+);base64,(.+)$/);
    if (!m) return res.status(400).json({ error: 'Invalid image data URL.' });
    contentType = m[1];
    buffer = Buffer.from(m[2], 'base64');
  } else {
    return res.status(400).json({ error: 'Image file or imageDataUrl is required.' });
  }

  const form = new FormData();
  form.set('image', new Blob([buffer], { type: contentType }), filename);
  if (req.body.scale) form.set('scale', String(req.body.scale));
  if (req.body.creativity !== undefined && req.body.creativity !== '') {
    form.set('creativity', String(req.body.creativity));
  }

  const result = await venicePostBinary('/image/upscale', { form });
  const ext = detectImageExt(result.contentType);
  const entry = await saveMediaBuffer('image', result.buffer, ext, {
    action: 'upscale',
    model: 'upscaler',
    prompt: `Upscale ${req.body.scale || 2}x`,
  });
  res.json({ item: entry });
}));

app.post('/api/image/remove-bg', asyncRoute(async (req, res) => {
  const { image_url } = req.body;
  if (!image_url) return res.status(400).json({ error: 'image_url (or data URL) is required.' });
  const result = await venicePostBinary('/image/background-remove', { json: { image_url } });
  const entry = await saveMediaBuffer('image', result.buffer, 'png', {
    action: 'remove-bg',
    model: 'background-remove',
    prompt: 'Background Removed',
  });
  res.json({ item: entry });
}));

// =========================================================================
// VIDEO STUDIO (Quote / Queue / Retrieve / Complete)
// =========================================================================
// From here on the server fetches the result itself (mediaJobs.js). The order is paid at this point: a failed
// note must not turn into an error answer that makes the user order again.
async function followOrder(kind, resp, body) {
  if (!resp?.queue_id) return;
  await trackMediaJob({ kind, queue_id: resp.queue_id, model: resp.model || body.model, prompt: body.prompt, download_url: resp.download_url })
    .catch((err) => console.error(`[media] could not note ${kind} order ${resp.queue_id}:`, err.message));
}
app.get('/api/media-jobs', (req, res) => {
  res.json({ jobs: listMediaJobs(req.query.kind ? String(req.query.kind) : '') });
});
app.delete('/api/media-jobs/:id', asyncRoute(async (req, res) => {
  await dismissMediaJob(req.params.id);
  res.json({ ok: true });
}));
// Pages from before /api/media-jobs still ask here
const retrieveOrder = (kind) => asyncRoute(async (req, res) => {
  const { queue_id, model, prompt } = req.body || {};
  if (!queue_id) return res.status(400).json({ error: 'queue_id is required.' });
  if (!listMediaJobs(kind).some((j) => j.queue_id === queue_id)) await trackMediaJob({ kind, queue_id, model, prompt });
  res.json(await checkMediaJob(queue_id));
});

app.post('/api/video/quote', asyncRoute(async (req, res) => {
  const resp = await venicePostJson('/video/quote', req.body, { auth: false });
  res.json(resp);
}));

app.post('/api/video/queue', asyncRoute(async (req, res) => {
  const body = { ...req.body };
  for (const k of Object.keys(body)) {
    if (body[k] === '' || body[k] === null || body[k] === undefined) delete body[k];
  }
  const resp = await venicePostJson('/video/queue', body);
  await followOrder('video', resp, body);
  res.json(resp);
}));

app.post('/api/video/retrieve', retrieveOrder('video'));

// =========================================================================
// AUDIO & MUSIC STUDIO (TTS / ASR / Voice Clone / Music)
// =========================================================================
app.post('/api/audio/tts', asyncRoute(async (req, res) => {
  const { input, voice, model, speed, response_format = 'mp3', temperature } = req.body;
  const body = {
    model: model || loadSettings().defaultTtsModel || 'tts-kokoro',
    input,
    response_format,
    ...(voice ? { voice } : {}),
    ...(speed ? { speed: Number(speed) } : {}),
    ...(temperature !== undefined ? { temperature: Number(temperature) } : {}),
  };
  const result = await venicePostBinary('/audio/speech', { json: body });
  const entry = await saveMediaBuffer('audio', result.buffer, response_format, {
    action: 'tts',
    model: body.model,
    voice: body.voice,
    prompt: input.slice(0, 200),
  });
  res.json({ item: entry });
}));

app.post('/api/audio/asr', upload.single('file'), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Audio/Video file is required.' });
  const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  const result = await transcribeAudioBuffer(req.file.buffer, originalName, req.file.mimetype, {
    model: req.body.model,
    language: req.body.language || undefined,
    timestamps: req.body.timestamps === 'true',
  });
  res.json(result);
}));

app.post('/api/audio/voice-clone', upload.single('file'), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Sample audio file is required.' });
  const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  const result = await cloneVoiceBuffer(
    req.file.buffer,
    originalName,
    req.file.mimetype,
    req.body.model || 'tts-chatterbox-hd'
  );
  res.json(result);
}));

app.post('/api/music/quote', asyncRoute(async (req, res) => {
  const resp = await venicePostJson('/audio/quote', req.body, { auth: false });
  res.json(resp);
}));

app.post('/api/music/queue', asyncRoute(async (req, res) => {
  const body = { ...req.body };
  for (const k of Object.keys(body)) {
    if (body[k] === '' || body[k] === null || body[k] === undefined) delete body[k];
  }
  const resp = await venicePostJson('/audio/queue', body);
  await followOrder('music', resp, body);
  res.json(resp);
}));

app.post('/api/music/retrieve', retrieveOrder('music'));

// =========================================================================
// LOCAL MEDIA GALLERY
// =========================================================================
app.get('/api/gallery', (req, res) => {
  const kind = req.query.kind ? String(req.query.kind) : '';
  const all = loadGallery();
  res.json({ data: kind ? all.filter((x) => x.kind === kind) : all });
});

app.delete('/api/gallery/:id', asyncRoute(async (req, res) => {
  res.json(await deleteGalleryItem(req.params.id));
}));

// =========================================================================
// PRODUCTION FRONTEND STATIC SERVING
// =========================================================================
const DIST_DIR = path.join(ROOT_DIR, 'dist');
if (fs.existsSync(DIST_DIR)) {
  // Gzip-compressed static cache for JS/CSS/HTML/SVG assets in dist/ (cuts ~2.3MB bundle to ~725KB)
  const gzipAssetCache = new Map();
  const GZIP_EXTS = new Map([
    ['.js', 'application/javascript; charset=utf-8'],
    ['.mjs', 'application/javascript; charset=utf-8'],
    ['.css', 'text/css; charset=utf-8'],
    ['.html', 'text/html; charset=utf-8'],
    ['.svg', 'image/svg+xml'],
    ['.json', 'application/json; charset=utf-8'],
  ]);
  app.use((req, res, next) => {
    if (req.method !== 'GET' || !/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) return next();
    const rel = req.path === '/' ? '/index.html' : req.path;
    const ext = path.extname(rel).toLowerCase();
    const mime = GZIP_EXTS.get(ext);
    if (!mime) return next();
    const filePath = path.resolve(DIST_DIR, '.' + rel);
    if (!filePath.startsWith(DIST_DIR + path.sep)) return next();
    let st;
    try { st = fs.statSync(filePath); } catch { return next(); }
    if (!st.isFile() || st.size < 2048) return next();
    const cached = gzipAssetCache.get(filePath);
    if (cached && cached.mtimeMs === st.mtimeMs) {
      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Cache-Control', rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
      res.setHeader('Content-Length', String(cached.gz.length));
      return res.end(cached.gz);
    }
    fs.readFile(filePath, (err, raw) => {
      if (err) return next();
      zlib.gzip(raw, { level: 5 }, (zerr, gz) => {
        if (zerr) return next();
        if (gzipAssetCache.size > 64) gzipAssetCache.clear();
        gzipAssetCache.set(filePath, { mtimeMs: st.mtimeMs, gz });
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Cache-Control', rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
        res.setHeader('Content-Length', String(gz.length));
        res.end(gz);
      });
    });
  });
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/media')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// Global error handler
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  console.error(`[server] ${status}:`, err.message);
  if (res.headersSent) {
    // An answer that already started must still end, or the page waits for it forever
    if (res.writableEnded || res.destroyed) return;
    if (!String(res.getHeader('Content-Type') || '').startsWith('text/event-stream')) return res.destroy();
    return res.end(`event: error\ndata: ${JSON.stringify({ message: err.message || 'Internal Server Error' })}\n\n`);
  }
  res.status(status).json({ error: err.message || 'Internal Server Error' });
});

function getLanIpv4Addresses() {
  const nets = os.networkInterfaces();
  const addrs = [];
  for (const list of Object.values(nets)) {
    for (const info of list || []) {
      if (info && info.family === 'IPv4' && !info.internal) {
        addrs.push(info.address);
      }
    }
  }
  return addrs;
}

// The old app-wide memory store (data/memory.json) moves into workspace folders once. Global entries go
// to every folder that was open (read from the raw settings file: loadSettings() keeps only one now).
function legacyWorkspaceFolders() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'settings.json'), 'utf8'));
    return [raw.workspacePath, ...(Array.isArray(raw.workspacePaths) ? raw.workspacePaths : [])].filter(Boolean);
  } catch {
    return [loadSettings().workspacePath];
  }
}
// Sessions from the multi-folder era: bind each to the ONE folder it actually worked in (the folder its
// tool calls touched most; no file work -> the folder that was primary). Runs once per session; the
// former list is kept in `workspaceMigratedFrom`.
async function migrateMultiFolderSessions() {
  const norm = (p) => String(p || '').split('\\').join('/').replace(/\/+$/, '').toLowerCase();
  const changes = [];
  await mutateSessions((list) => {
    for (const s of list) {
      if (!Array.isArray(s.workspacePaths) || s.workspacePaths.length < 2) continue;
      const roots = s.workspacePaths.map((r) => ({ root: r, key: norm(r), base: path.win32.basename(String(r)).toLowerCase(), score: 0 }));
      for (const m of s.messages || []) {
        for (const t of m.tools || []) {
          const a = t.args && typeof t.args === 'object' ? t.args : {};
          for (const r of roots) {
            if (a.workspace && (norm(a.workspace) === r.key || String(a.workspace).toLowerCase() === r.base)) r.score += 3;
            for (const v of Object.values(a)) {
              if (typeof v !== 'string') continue;
              const lv = norm(v);
              if (lv === r.key || lv.startsWith(`${r.key}/`) || lv.startsWith(`${r.base}/`)) r.score += 2;
              else if (lv.includes(r.key)) r.score += 1;
            }
          }
        }
      }
      const top = Math.max(...roots.map((r) => r.score));
      const leaders = roots.filter((r) => r.score === top);
      const primary = s.workspacePath || s.workspacePaths[0];
      const chosen = leaders.length === 1 ? leaders[0].root : primary;
      s.workspaceMigratedFrom = s.workspacePaths;
      s.workspacePath = chosen;
      s.workspacePaths = [chosen];
      bumpSessionRev(s);
      changes.push(`${String(s.title || s.id).slice(0, 40)} -> ${path.win32.basename(String(chosen))}`);
    }
  });
  return changes;
}
migrateMultiFolderSessions()
  .then((changes) => {
    if (!changes.length) return;
    console.log(`  ✦ ${changes.length} multi-folder session(s) bound to one workspace folder:`);
    for (const c of changes) console.log(`    - ${c}`);
  })
  .catch((err) => console.error('[sessions] workspace migration failed:', err.message));

migrateLegacyGlobalMemory(legacyWorkspaceFolders())
  .then((r) => {
    if (!r) return;
    if (r.error) return console.error(`[memory] ${r.error}`);
    console.log(`  ✦ Memory moved into workspace folders: ${r.moved.length} moved, ${r.skipped.length} skipped (backup: ${path.basename(r.backup)})`);
    for (const line of [...r.moved, ...r.skipped]) console.log(`    - ${line}`);
  })
  .catch((err) => console.error('[memory] migration failed:', err.message));

const server = app.listen(PORT, HOST, () => {
  // Detect Python / Node / Git once up front so the first agent turn does not wait for it
  getScriptingRuntimes();
  try {
    const imported = bootstrapRegistry();
    // Restores saved queues, resumes Persistent turns and marks every other cut turn interrupted
    const cutCheckpoints = unfinishedCheckpoints();
    recoverAfterRestart()
      .catch(err => console.error('[runtime] restart recovery failed', err.message))
      // Persistent turns that go on keep their own checkpoint; what any other cut turn changed stays undoable
      .then(() => recoverCheckpoints(cutCheckpoints, new Set(pendingJobs().map(j => j.state?.pendingCheckpoint?.id))))
      .then(n => { if (n) console.log(`  ✦ ${n} checkpoint(s) of interrupted turns saved for undo`); })
      .catch(err => console.error('[checkpoints] recovery failed', err.message));
    if (imported) console.log(`  ✦ Session registry: imported ${imported} existing session(s) into the ledger`);
  } catch (err) {
    console.error('[runtime] registry bootstrap failed:', err.message);
  }
  console.log(`\n  ✦ Venice Studio listening on ${HOST}:${PORT}`);
  console.log(`    Local:   http://127.0.0.1:${PORT}`);
  if (HOST === '0.0.0.0' || HOST === '::') {
    for (const ip of getLanIpv4Addresses()) {
      console.log(`    Network: http://${ip}:${PORT}`);
    }
  }
  console.log('');
});

// ---------- runs without a session (cron schedules, Telegram) ----------
// No page can answer an approval there (`headless`: approvals are rejected at once, contract C2), and
// they get the Persistent default limits (C6), see scheduler.js headlessRunGuards.
async function runHeadless({ runId, mode, model, prompt, workspacePath, permissionMode, systemPrompt, limits, signal }) {
  const settings = loadSettings();
  const guard = headlessRunGuards(limits, signal);
  const { result, sendEvent } = runCollector();
  try {
    await runChatOrAgentStream({
      runId,
      mode,
      model,
      messages: [{ role: 'user', content: prompt }],
      workspacePath: workspacePath || settings.workspacePath,
      workspacePaths: settings.workspacePaths,
      permissionMode,
      systemPrompt,
      modelCapabilities: { supportsFunctionCalling: true, supportsVision: true },
      headless: true,
      parentSignal: guard.signal,
      parentAccount: guard.account,
      sendEvent,
    });
  } catch (err) {
    result.error ||= err?.message || String(err);
    result.outcome = 'failed';
  } finally {
    guard.dispose();
  }
  // A stop by a limit is a failure with its reason, not a quiet "stopped"
  if (guard.reason && (result.outcome === 'stopped' || result.outcome === 'failed' || !result.outcome)) {
    result.outcome = 'failed';
    result.error = guard.reason;
  }
  const outcome = resultOutcome(result);
  return { text: result.text, error: result.error || undefined, outcome, verified: result.verified };
}

// Initialize Cron Scheduler executor & auto-connect enabled MCP servers
automationScheduler.setExecutor(async (job, runId, ctx = {}) => {
  const settings = loadSettings();
  const res = await runHeadless({
    runId,
    mode: job.mode === 'chat' ? 'chat' : 'agent',
    model: job.model || settings.defaultAgentModel,
    prompt: job.prompt,
    workspacePath: job.workspacePath,
    permissionMode: 'full-auto',
    systemPrompt: job.mode === 'agent' ? settings.agentSystemPrompt : settings.chatSystemPrompt,
    limits: ctx.limits,
    signal: ctx.signal,
  });
  if (res.text || res.error) {
    const label = outcomeLabel(res.outcome);
    dispatchExternalNotification({
      title: `예약 작업 ${label}: ${job.name}`,
      body: [res.error, res.text.slice(0, 1200)].filter(Boolean).join('\n\n'),
      source: 'Cron',
    }).catch(() => {});
    notifyPush({
      kind: 'schedule',
      title: `예약 작업 ${label}`,
      body: `${job.name} · ${String(res.error || res.text).replace(/\s+/g, ' ').slice(0, 200)}`,
      tag: `schedule-${job.id}`,
      url: '/',
    }).catch(() => {});
  }
  return res;
});
automationScheduler.start();
resumeMediaJobs();

// Wire optional Telegram Bot remote command bridge
telegramBridge.setExecutor(async (prompt) => {
  const settings = loadSettings();
  return runHeadless({
    runId: `tg_${Date.now().toString(36)}`,
    mode: 'agent',
    model: settings.defaultAgentModel,
    prompt,
    permissionMode: 'auto-edits',
    systemPrompt: settings.agentSystemPrompt,
    limits: DEFAULT_PERSISTENT_LIMITS,
  });
});
telegramBridge.start();

mcpHub.connectAllEnabled().catch(() => {});

const gracefulShutdown = async () => {
  // Registry, ledger and queues reach the disk before the process ends (restart recovery reads them)
  await flushRuntimeState().catch(() => {});
  closeClip();
  automationScheduler.stop();
  telegramBridge.stop();
  desktopHub.stopStreamLoop();
  terminalManager.closeAll();
  processManager.stopAll();
  mcpHub.disconnectAll();
  try {
    await browserManager.disconnect();
  } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
};
// Large browser uploads from the phone can take longer than Node's default 5-minute request limit.
server.requestTimeout = 0;
// One forgotten promise must not end every running turn: record it and go on
process.on('unhandledRejection', (reason) => {
  console.error('[server] unhandled rejection:', reason?.stack || reason);
});
process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);
