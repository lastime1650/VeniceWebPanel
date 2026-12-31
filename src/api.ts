import type {
  Attachment,
  BrowserStatus,
  BrowserDownloadItem,
  BudgetStatus,
  ChatSession,
  ContextBreakdown,
  FileTreeNode,
  PersistentDefaults,
  RuntimeSessionView,
  SessionLedgerEntry,
  GalleryItem,
  GitStatusInfo,
  PublicSettings,
  PushConfig,
  PushDevice,
  PushResult,
  TakenBack,
  VeniceCharacter,
  VeniceModel,
} from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data?.error || `HTTP ${res.status}`), { status: res.status });
  }
  return data as T;
}

/** Defaults for Persistent runs: unlimited (0 = no time or token limit). */
export const PERSISTENT_DEFAULT_LIMITS: PersistentDefaults = { minutes: 0, tokens: 0 };

/** Answer to an approval tap (shared contract C2). Older servers answer `{ ok }` or a bare boolean. */
export interface ApprovalAnswer {
  ok: boolean;
  reason?: 'unknown' | 'expired' | string;
}

/** POST /api/sessions answer (shared contract C3): `merged` = the page copy was stale and `session` is the merge. */
export interface SaveSessionAnswer {
  ok: boolean;
  session: ChatSession;
  merged?: boolean;
}

function readDefaults(src: any): PersistentDefaults | null {
  if (!src || typeof src !== 'object') return null;
  const hasMinutes = src.minutes !== undefined && Number.isFinite(Number(src.minutes));
  const hasTokens = src.tokens !== undefined && Number.isFinite(Number(src.tokens));
  if (!hasMinutes && !hasTokens) return null;
  const minutes = hasMinutes ? Math.max(0, Number(src.minutes)) : PERSISTENT_DEFAULT_LIMITS.minutes;
  const tokens = hasTokens ? Math.max(0, Number(src.tokens)) : PERSISTENT_DEFAULT_LIMITS.tokens;
  const usd = Number(src.usd);
  return {
    minutes,
    tokens,
    ...(usd > 0 ? { usd } : {}),
  };
}

export const api = {
  getSettings: () => requestJson<PublicSettings>('/api/settings'),
  saveSettings: (patch: Record<string, any>) =>
    requestJson<PublicSettings>('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  getRateLimits: () => requestJson<any>('/api/rate-limits'),

  getModels: async (type = 'all', refresh = false): Promise<VeniceModel[]> => {
    const res = await requestJson<{ data: VeniceModel[] }>(
      `/api/models?type=${encodeURIComponent(type)}${refresh ? '&refresh=1' : ''}`
    );
    return res.data || [];
  },
  getImageStyles: async (): Promise<string[]> => {
    const res = await requestJson<{ data: string[] }>('/api/image/styles');
    return res.data || [];
  },
  getCharacters: async (): Promise<VeniceCharacter[]> => {
    const res = await requestJson<{ data: VeniceCharacter[] }>('/api/characters');
    return res.data || [];
  },

  getSessions: async (): Promise<ChatSession[]> => {
    const res = await requestJson<{ data: ChatSession[] }>('/api/sessions');
    return res.data || [];
  },
  // `session.rev` is the stored revision this copy is based on; the server merges a stale copy (merged: true).
  /** Faded next-message suggestion after a turn (server/suggestNext.js). pending: the server copy is behind the page. */
  suggestNext: (id: string, lastId?: string) =>
    requestJson<{ suggestion: string; model?: string; pending?: boolean; busy?: boolean; disabled?: boolean }>(
      `/api/sessions/${encodeURIComponent(id)}/suggest`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lastId }) }
    ),
  /** Per-session settings saved on their own (safe while a turn runs): Think and web search. */
  saveSessionPrefs: (id: string, prefs: { reasoningEffort?: string; webSearch?: ChatSession['webSearch']; autoCompactTokens?: number | null }) =>
    requestJson<{ ok: boolean; rev?: number }>(`/api/sessions/${encodeURIComponent(id)}/prefs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(prefs),
    }),
  saveSession: (session: ChatSession,options?:{roll?:boolean;forkOf?:string}) =>
    requestJson<SaveSessionAnswer>('/api/sessions'+(options?.roll?'?roll=1':options?.forkOf?'?forkOf='+encodeURIComponent(options.forkOf):''), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(session),
    }),
  deleteSession: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  uploadFile: async (file: File, autoTranscribe = false): Promise<Attachment> => {
    const form = new FormData();
    form.append('file', file);
    if (autoTranscribe) form.append('autoTranscribe', 'true');
    return requestJson<Attachment>('/api/upload/process', { method: 'POST', body: form });
  },

  abortRun: (runId: string, sessionId?: string) =>
    requestJson<{ ok: boolean; aborted: boolean; returned?: TakenBack[] }>('/api/chat/abort', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runId, sessionId }),
      signal: AbortSignal.timeout(4000),
      keepalive: true,
    }),
  // The page lost its stream: the server keeps the turn running and saves it (see runtime.js)
  detachRun: (runId: string, signal?: AbortSignal) =>
    requestJson<{ ok: boolean; detached: boolean }>('/api/chat/detach', {
      method: 'POST',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runId }),
      keepalive: true,
    }),
  getSession: async (id: string): Promise<ChatSession | null> => {
    const res = await fetch(`/api/sessions/${encodeURIComponent(id)}`);
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.session || null;
  },
  renameSession: (id: string, title: string) =>
    requestJson<{ ok: boolean; oldName: string; name: string }>(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    }),
  getSessionLedger: (sessionId?: string) =>
    requestJson<{ data: SessionLedgerEntry[] }>(
      `/api/session-ledger${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`
    ).then((r) => r.data || []),
  questions: () => requestJson<import('./types').QuestionSnapshot>('/api/agent/questions', {cache:'no-store',signal:AbortSignal.timeout(7000)}),
  answerQuestion: (id:string, body:{ sessionId:string; action:'extend'|'answer'|'auto'; deadline?:number|null; answers?:import('./types').QuestionAnswer[] }) =>
    requestJson<import('./types').QuestionSnapshot>('/api/agent/questions/'+encodeURIComponent(id), {
      method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000),
    }),
  getRuntimeState: () =>
    requestJson<{ maxConcurrent: number; active: number; sessions: RuntimeSessionView[] }>('/api/runtime/state', {signal:AbortSignal.timeout(5000)}),
  runtimeEnqueue: (sessionId: string, body: { text: string; attachments?: any[]; config?: Record<string, any>;
    delivery?: 'next' | 'now'; runId?: string; queuedId?: string; approvePlan?: {createdAt?:string; updatedAt?:string} }) =>
    requestJson<{ ok: boolean; queued: number; running: boolean; midTurn?:boolean; id?:string }>(
      `/api/runtime/sessions/${encodeURIComponent(sessionId)}/messages`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    ),
  /** Take back a message that still waits. Fails when a model request has it already. */
  cancelQueued: (sessionId: string, messageId: string) =>
    requestJson<{ ok: boolean } & TakenBack>(
      `/api/runtime/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}`,
      { method: 'DELETE' }
    ),
  runtimeSteer: (sessionId: string, assistantId: string, text: string) =>
    requestJson<{ ok: boolean }>(
      `/api/runtime/sessions/${encodeURIComponent(sessionId)}/steer`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assistantId, text }) }
    ),
  runtimeStop: (sessionId: string) =>
    requestJson<{ ok: boolean; stopped: boolean; clearedQueue: number; returned?: TakenBack[] }>(
      `/api/runtime/sessions/${encodeURIComponent(sessionId)}/stop`,
      { method: 'POST', signal: AbortSignal.timeout(5000) }
    ),
  runtimeSpawn: (body: { parentId?: string | null; name: string; task: string; kind?: 'session' | 'agent'; access?: 'read-only' | 'full'; config?: Record<string, any> }) =>
    requestJson<{ ok: boolean; child: { id: string; name: string; kind: string; depth: number; status: string } }>(
      '/api/runtime/spawn',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    ),
  estimateContext: (body: Record<string, any>, signal?: AbortSignal) =>
    requestJson<ContextBreakdown>('/api/context/estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    }),
  // focus: what the summary should concentrate on (/compact <지시>). brief: whether the model summary was made.
  changeArchive: (session:ChatSession,operation:'compact'|'restore',focus?:string) =>
    requestJson<{session:ChatSession; brief?:{ok:boolean; model?:string; reason?:string}}>(`/api/sessions/${encodeURIComponent(session.id)}/memory/${operation}`,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({memoryRev:session.memoryRev||0,runtimeRev:session.runtimeRev||0,
        length:session.messages.length,lastId:session.messages.at(-1)?.id,focus:focus||undefined}),
    }),
  searchArchive:(id:string,query:string)=>
    requestJson<{data:Array<{seq:number;kind:string;text:string;part:number}>}>(`/api/sessions/${encodeURIComponent(id)}/memory/search`,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query}),
    }),
  // Resolves with { ok: false, reason } when the server no longer knows the request (restart, expiry).
  // Throws only when the server could not be reached or answered something unreadable.
  approveTool: async (approvalId: string, decision: 'approve' | 'reject', note = ''): Promise<ApprovalAnswer> => {
    const res = await fetch('/api/agent/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvalId, decision, note }),
      signal: AbortSignal.timeout(15000),
    });
    const data: any = await res.json().catch(() => undefined);
    if (typeof data === 'boolean') return { ok: data, reason: data ? undefined : 'unknown' };
    if (data && typeof data.ok === 'boolean') {
      return data.ok ? { ok: true } : { ok: false, reason: typeof data.reason === 'string' && data.reason ? data.reason : 'unknown' };
    }
    if (res.status === 404 || res.status === 410) return { ok: false, reason: res.status === 410 ? 'expired' : 'unknown' };
    throw new Error(data?.error || `HTTP ${res.status}`);
  },
  // Today's spend against the daily budget. null when the server has no budget endpoint (older server).
  getBudget: async (): Promise<BudgetStatus | null> => {
    try {
      const d: any = await requestJson<any>('/api/analytics/budget', { signal: AbortSignal.timeout(6000) });
      if (!d || typeof d !== 'object' || typeof d.exceeded !== 'boolean') return null;
      const limit = Number(d.limitUsd);
      return {
        limitUsd: d.limitUsd != null && limit > 0 ? limit : null,
        spentUsd: Number(d.spentUsd) || 0,
        exceeded: d.exceeded,
        // Older servers enforced any budget, so `enforced` defaults to the stop flag itself
        over: typeof d.over === 'boolean' ? d.over : d.exceeded,
        enforced: typeof d.enforced === 'boolean' ? d.enforced : undefined,
      };
    } catch {
      return null;
    }
  },
  // Persistent default limits: a dedicated endpoint, else the runtime state, else the shared constants.
  getPersistentDefaults: async (): Promise<PersistentDefaults & { source: 'server' | 'fallback' }> => {
    try {
      const d: any = await requestJson<any>('/api/persistent/defaults', { signal: AbortSignal.timeout(6000) });
      const found = readDefaults(d?.defaults) || readDefaults(d?.limits) || readDefaults(d);
      if (found) return { ...found, source: 'server' };
    } catch {}
    try {
      const s: any = await requestJson<any>('/api/runtime/state', { signal: AbortSignal.timeout(6000) });
      const found = readDefaults(s?.persistentDefaults) || readDefaults(s?.persistent?.defaults);
      if (found) return { ...found, source: 'server' };
    } catch {}
    return { ...PERSISTENT_DEFAULT_LIMITS, source: 'fallback' };
  },

  browseDirectory: (dirPath?: string) =>
    requestJson<{ current: string; parent: string | null; drives: string[]; folders: Array<{ name: string; path: string }> }>(
      `/api/workspace/browse${dirPath ? `?path=${encodeURIComponent(dirPath)}` : ''}`
    ),
  getTree: (workspace: string, relPath = '.', depth = 2) =>
    requestJson<{ workspace: string; tree: FileTreeNode[] }>(
      `/api/workspace/tree?workspace=${encodeURIComponent(workspace)}&path=${encodeURIComponent(relPath)}&depth=${depth}`
    ),
  readFile: (workspace: string, filePath: string) =>
    requestJson<{ path: string; fullPath: string; binary: boolean; size: number; totalLines: number; content: string }>(
      `/api/workspace/file?workspace=${encodeURIComponent(workspace)}&path=${encodeURIComponent(filePath)}`
    ),
  saveFile: (workspace: string, filePath: string, content: string) =>
    requestJson<{ path: string; bytes: number }>('/api/workspace/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, path: filePath, content }),
    }),
  createFolder: (workspace: string, dirPath: string) =>
    requestJson<{ path: string; fullPath: string; created: boolean }>('/api/workspace/mkdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, path: dirPath }),
    }),
  renameEntry: (workspace: string, oldPath: string, newPath: string) =>
    requestJson<{ oldPath: string; newPath: string; fullPath?: string; renamed: boolean }>('/api/workspace/rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, oldPath, newPath }),
    }),
  deleteEntry: (workspace: string, targetPath: string) =>
    requestJson<{ path: string; deleted: boolean }>(
      `/api/workspace/entry?workspace=${encodeURIComponent(workspace)}&path=${encodeURIComponent(targetPath)}`,
      { method: 'DELETE' }
    ),
  getGitStatus: (workspace: string) =>
    requestJson<GitStatusInfo>(`/api/workspace/git?workspace=${encodeURIComponent(workspace)}`),
  getGitDiff: (workspace: string) =>
    requestJson<{ workspace: string; diff: string }>(`/api/workspace/git-diff?workspace=${encodeURIComponent(workspace)}`),
  runTerminal: (workspace: string, command: string) =>
    requestJson<{ exitCode: number; stdout: string; stderr: string; timedOut: boolean }>('/api/workspace/terminal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, command }),
    }),

  // Image Studio
  generateImage: (payload: Record<string, any>) =>
    requestJson<{ items: GalleryItem[] }>('/api/image/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  editImage: (payload: Record<string, any>) =>
    requestJson<{ item: GalleryItem }>('/api/image/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  upscaleImage: (payload: { imageDataUrl: string; scale: number; creativity: number }) =>
    requestJson<{ item: GalleryItem }>('/api/image/upscale', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  removeBg: (image_url: string) =>
    requestJson<{ item: GalleryItem }>('/api/image/remove-bg', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_url }),
    }),

  // Video Studio
  quoteVideo: (payload: Record<string, any>) =>
    requestJson<any>('/api/video/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  queueVideo: (payload: Record<string, any>) =>
    requestJson<{ queue_id: string; model: string; download_url?: string }>('/api/video/queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getMediaJobs: (kind: import('./types').MediaJob['kind']) =>
    requestJson<{ jobs: import('./types').MediaJob[] }>(`/api/media-jobs?kind=${kind}`).then((d) => d.jobs),
  dismissMediaJob: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/media-jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Audio & Music Studio
  generateTts: (payload: Record<string, any>) =>
    requestJson<{ item: GalleryItem }>('/api/audio/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  transcribeAudio: (file: File, options: { model?: string; language?: string; timestamps?: boolean } = {}) => {
    const form = new FormData();
    form.append('file', file);
    if (options.model) form.append('model', options.model);
    if (options.language) form.append('language', options.language);
    if (options.timestamps) form.append('timestamps', 'true');
    return requestJson<any>('/api/audio/asr', { method: 'POST', body: form });
  },
  cloneVoice: (file: File, model: string) => {
    const form = new FormData();
    form.append('file', file);
    form.append('model', model);
    return requestJson<any>('/api/audio/voice-clone', { method: 'POST', body: form });
  },
  quoteMusic: (payload: Record<string, any>) =>
    requestJson<any>('/api/music/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  queueMusic: (payload: Record<string, any>) =>
    requestJson<{ queue_id: string; model: string }>('/api/music/queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // Hybrid Browser Control
  getBrowserStatus: () => requestJson<BrowserStatus>('/api/browser/status'),
  connectBrowser: (payload: {
    mode: 'managed' | 'cdp';
    cdpUrl?: string;
    headless?: boolean;
    viewport?: { width: number; height: number };
  }) =>
    requestJson<BrowserStatus>('/api/browser/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  resolveBrowserHandoff: (action: 'done' | 'check' | 'extend', id?: string) =>
    requestJson<BrowserStatus>('/api/browser/handoff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, id }),
    }),
  // Files from this device for the page's file chooser (or a file input). Streams with progress.
  uploadBrowserFiles: (files: File[], onProgress?: (sent: number, total: number) => void) =>
    new Promise<BrowserStatus>((resolve, reject) => {
      const form = new FormData();
      for (const f of files) form.append('files', f, f.name);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/browser/upload');
      xhr.upload.onprogress = (e) => onProgress?.(e.loaded, e.total);
      xhr.onload = () => {
        let data: any = {};
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {}
        if (xhr.status >= 200 && xhr.status < 300) resolve(data as BrowserStatus);
        else reject(new Error(data?.error || `HTTP ${xhr.status}`));
      };
      xhr.onerror = () => reject(new Error('업로드 중 연결이 끊겼습니다.'));
      xhr.send(form);
    }),
  // Web Push (server/push.js)
  getPushConfig: () => requestJson<PushConfig>('/api/push/config'),
  savePushSubscription: (payload: { deviceId: string; subscription: PushSubscriptionJSON; label: string }) =>
    requestJson<PushConfig & { device: PushDevice }>('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  removePushDevice: (deviceId: string) =>
    requestJson<PushConfig>('/api/push/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    }),
  sendTestPush: (deviceId?: string) =>
    requestJson<PushConfig & { results: PushResult[] }>('/api/push/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    }),
  cancelBrowserDownload: (id: string) =>
    requestJson<BrowserDownloadItem>('/api/browser/downloads/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    }),
  setBrowserAdblock: (payload: { enabled?: boolean; site?: string; allow?: boolean }) =>
    requestJson<NonNullable<BrowserStatus['adblock']>>('/api/browser/adblock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  launchCdpBrowser: (payload?: { port?: number; startUrl?: string }) =>
    requestJson<BrowserStatus>('/api/browser/launch-cdp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    }),
  disconnectBrowser: () =>
    requestJson<BrowserStatus>('/api/browser/disconnect', { method: 'POST' }),
  navigateBrowser: (url: string, waitMs = 600) =>
    requestJson<BrowserStatus>('/api/browser/navigate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, waitMs }),
    }),
  browserAction: (payload: Record<string, any>) =>
    requestJson<BrowserStatus>('/api/browser/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getBrowserScreenshot: (fullPage = false, format: 'jpeg' | 'png' = 'jpeg', annotate = false) =>
    requestJson<BrowserStatus & { dataUrl: string; annotated?: boolean; annotatedCount?: number }>(
      `/api/browser/screenshot?format=${format}${fullPage ? '&fullPage=1' : ''}${annotate ? '&annotate=1' : ''}`
    ),
  getBrowserSnapshot: () => requestJson<any>('/api/browser/snapshot'),
  getBrowserLogs: () =>
    requestJson<{
      consoleLogs: Array<{ type: string; text: string; url: string; time: string }>;
      networkErrors: Array<{ method: string; url: string; status?: number; reason: string; time: string }>;
    }>('/api/browser/logs'),
  getBrowserDownloads: () =>
    requestJson<{ downloads: import('./types').BrowserDownloadItem[] }>('/api/browser/downloads'),
  copyBrowserDownloadToWorkspace: (payload: { filename: string; workspace?: string; targetPath?: string }) =>
    requestJson<{ ok: boolean; workspace: string; path: string; fullPath: string; bytes: number }>(
      '/api/browser/downloads/copy',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),
  getBrowserDialogs: () =>
    requestJson<{ policy: { action: 'accept' | 'dismiss'; promptText?: string }; dialogs: import('./types').BrowserDialogItem[] }>(
      '/api/browser/dialogs'
    ),
  setBrowserDialogPolicy: (action: 'accept' | 'dismiss', promptText = '') =>
    requestJson<{ policy: { action: 'accept' | 'dismiss'; promptText?: string }; dialogs: import('./types').BrowserDialogItem[] }>(
      '/api/browser/dialogs/policy',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, promptText }),
      }
    ),
  evalBrowserJs: (expression: string) =>
    requestJson<{ result: string }>('/api/browser/eval', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expression }),
    }),

  // Gallery
  getGallery: async (kind?: string): Promise<GalleryItem[]> => {
    const res = await requestJson<{ data: GalleryItem[] }>(
      `/api/gallery${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`
    );
    return res.data || [];
  },
  deleteGalleryItem: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/gallery/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Persistent Memory (per workspace folder: <folder>/.venice/memory.sqlite), AGENTS.md / CLAUDE.md /
  // SKILLS.md & Modular Skills. `workspace` defaults to the current folder on the server.
  getMemories: async (params?: { workspace?: string; category?: string; query?: string; pinned?: boolean; offset?:number }) => {
    const qs = new URLSearchParams();
    if (params?.workspace) qs.set('workspace', params.workspace);
    if (params?.category) qs.set('category', params.category);
    if (params?.query) qs.set('query', params.query);
    if (params?.pinned) qs.set('pinned', '1');
    if (params?.offset) qs.set('offset',String(params.offset));
    const res = await requestJson<{ data: import('./types').MemoryItem[] }>(`/api/memory?${qs.toString()}`);
    return res.data || [];
  },
  saveMemory: (payload: Partial<import('./types').MemoryItem>) =>
    requestJson<{ item: import('./types').MemoryItem; updated: boolean }>('/api/memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  memoryFeedback: (m:import('./types').MemoryItem, signal:'useful'|'irrelevant'|'clear',profile:string) =>
    requestJson<{id:string;revision:number;signal:string}>(`/api/memory/${encodeURIComponent(m.id)}/feedback`, {
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({workspace:m.workspace,revision:m.revision,signal,profile}),
    }),
  memoryHistory: (m:import('./types').MemoryItem)=>
    requestJson<{data:import('./types').MemoryItem[]}>(`/api/memory/${encodeURIComponent(m.id)}/history?workspace=${encodeURIComponent(m.workspace)}`),
  togglePinMemory: (id: string, workspace: string,revision?:number) =>
    requestJson<{ item: import('./types').MemoryItem }>(
      `/api/memory/${encodeURIComponent(id)}/pin?workspace=${encodeURIComponent(workspace)}&rev=${revision||''}`,{method:'POST'}),
  deleteMemory: (id:string,workspace:string,revision?:number)=>
    requestJson<{deleted:boolean}>(`/api/memory/${encodeURIComponent(id)}?workspace=${encodeURIComponent(workspace)}&rev=${revision||''}`,{method:'DELETE'}),
  getMemoryDocs: (workspaces?: string[]) =>
    requestJson<import('./types').WorkspaceDocsDiscovery>(
      `/api/memory/docs${workspaces?.length ? `?workspaces=${encodeURIComponent(workspaces.join('|'))}` : ''}`
    ),
  saveMemoryDoc: (payload: { workspace: string; filename?: string; content?: string }) =>
    requestJson<{ workspace: string; filename: string; fullPath: string; bytes: number; content: string }>(
      '/api/memory/docs',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),
  saveModularSkill: (payload: {
    scope: 'workspace' | 'global';
    workspace?: string;
    slug: string;
    name: string;
    description: string;
    body: string;
  }) =>
    requestJson<{ slug: string; name: string; fullPath: string; bytes: number }>('/api/memory/skills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  readSkillDoc: (name: string) =>
    requestJson<{ content: string; fullPath: string; name?: string; filename?: string }>(
      `/api/memory/skills/${encodeURIComponent(name)}`
    ),

  // Checkpoints & Rollback
  getCheckpoints: async (sessionId: string) => {
    const res = await requestJson<{ data: import('./types').CheckpointSummary[] }>(
      `/api/checkpoints/${encodeURIComponent(sessionId)}`
    );
    return res.data || [];
  },
  rollbackCheckpoint: (sessionId: string, checkpointId: string) =>
    requestJson<{ checkpointId: string; complete?: boolean; conflicts?: string[]; rolledBackTurns: number; restoredFiles: Array<{ path: string; action: string }> }>(
      `/api/checkpoints/${encodeURIComponent(sessionId)}/${encodeURIComponent(checkpointId)}/rollback`,
      { method: 'POST' }
    ),

  // Background Processes / Dev Servers
  getProcesses: async () => {
    const res = await requestJson<{ processes: import('./types').BackgroundProcessInfo[] }>('/api/processes');
    return res.processes || [];
  },
  startProcess: (payload: { name?: string; command: string; workspace?: string }) =>
    requestJson<{ process: import('./types').BackgroundProcessInfo }>('/api/processes/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getProcessLogs: (id: string, tail = 150) =>
    requestJson<import('./types').BackgroundProcessInfo>(`/api/processes/${encodeURIComponent(id)}/logs?tail=${tail}`),
  // notified: the agent that started the task heard about the stop in its running turn
  stopProcess: (id: string) =>
    requestJson<{ process: import('./types').BackgroundProcessInfo; notified?: boolean }>(`/api/processes/${encodeURIComponent(id)}/stop`, {
      method: 'POST',
    }),
  restartProcess: (id: string) =>
    requestJson<{ process: import('./types').BackgroundProcessInfo }>(
      `/api/processes/${encodeURIComponent(id)}/restart`,
      { method: 'POST' }
    ),
  removeProcess: (id: string) =>
    requestJson<{ removed: boolean }>(`/api/processes/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // MCP Server Hub
  getMcpServers: async () => {
    const res = await requestJson<{ servers: import('./types').McpServerInfo[] }>('/api/mcp/servers');
    return res.servers || [];
  },
  saveMcpServer: (payload: Record<string, any>) =>
    requestJson<{ servers: import('./types').McpServerInfo[] }>('/api/mcp/servers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteMcpServer: (id: string) =>
    requestJson<{ servers: import('./types').McpServerInfo[] }>(`/api/mcp/servers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  connectMcpServer: (id: string) =>
    requestJson<{ server: import('./types').McpServerInfo; servers: import('./types').McpServerInfo[] }>(
      `/api/mcp/servers/${encodeURIComponent(id)}/connect`,
      { method: 'POST' }
    ),
  disconnectMcpServer: (id: string) =>
    requestJson<{ servers: import('./types').McpServerInfo[] }>(
      `/api/mcp/servers/${encodeURIComponent(id)}/disconnect`,
      { method: 'POST' }
    ),

  // Local Knowledge Vault (RAG)
  getVaultStatus: () => requestJson<import('./types').VaultStatusInfo>('/api/vault/status'),
  setVaultFolders: (folders: string[]) =>
    requestJson<import('./types').VaultStatusInfo>('/api/vault/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folders }),
    }),
  reindexVault: () => requestJson<import('./types').VaultStatusInfo>('/api/vault/reindex', { method: 'POST' }),
  searchVault: async (q: string, limit = 8) => {
    const res = await requestJson<{ results: import('./types').VaultSearchHit[] }>(
      `/api/vault/search?q=${encodeURIComponent(q)}&limit=${limit}`
    );
    return res.results || [];
  },

  // VeniceWeb Mobile Control (the Android app)
  getMobiles: () => requestJson<import('./types').MobileStatus>('/api/mobile/status'),
  mobileAction: (action: 'select' | 'forget', id: string) =>
    requestJson<import('./types').MobileStatus>(`/api/mobile/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    }),
  mobileCommand: <T,>(id: string, cmd: Record<string, unknown>) =>
    requestJson<T>('/api/mobile/command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, cmd }) }),
  mobileInput: (id: string, events: Record<string, unknown>[]) =>
    requestJson<{ ok: boolean }>('/api/mobile/mirror/input', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, events }) }),
  mobileUpload: (id: string, file: File, folder: string) =>
    requestJson<{ path: string }>(`/api/mobile/push?${new URLSearchParams({ id, name: file.name, path: folder })}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file }),
  mobileScreenshot: (id: string) =>
    requestJson<{ image: string; error: string; screen: { app?: string; count: number; locked?: boolean } }>('/api/mobile/screenshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    }),

  // Windows Desktop Computer Use (Live Stream + Direct Display Control)
  getDesktopMonitors: () =>
    requestJson<{ monitors: import('./types').DesktopMonitorInfo[]; state: import('./types').DesktopControlState }>(
      '/api/desktop/monitors'
    ),
  captureDesktop: (monitor = 0, format: 'jpeg' | 'png' = 'jpeg', grid = false) =>
    requestJson<{
      dataUrl: string;
      width: number;
      height: number;
      captureWidth?: number;
      captureHeight?: number;
      monitorIndex: number;
      monitorCount: number;
      deviceName: string;
      capturedAt: string;
    }>(`/api/desktop/screenshot?monitor=${monitor}&format=${format}${grid ? '&grid=1' : ''}`),
  desktopControl: (payload: Record<string, any>) =>
    requestJson<any>('/api/desktop/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  setDesktopEmergencyStop: (stopped: boolean) =>
    requestJson<import('./types').DesktopControlState>('/api/desktop/emergency-stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stopped }),
    }),
  getVaultSource: (fullPath: string, startLine = 1, endLine = 60) =>
    requestJson<{ fullPath: string; filename: string; startLine: number; endLine: number; totalLines: number; content: string }>(
      `/api/vault/source?path=${encodeURIComponent(fullPath)}&startLine=${startLine}&endLine=${endLine}`
    ),
  getDesktopWindows: async () => {
    const res = await requestJson<{ windows: import('./types').DesktopWindowInfo[] }>('/api/desktop/windows');
    return res.windows || [];
  },
  readDesktopClipboard: () => requestJson<{ text: string }>('/api/desktop/clipboard'),
  writeDesktopClipboard: (text: string) =>
    requestJson<{ ok: boolean; length: number }>('/api/desktop/clipboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    }),
  openDesktopTarget: (target: string) =>
    requestJson<{ ok: boolean; target: string }>('/api/desktop/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target }),
    }),

  // Cron Automation Scheduler
  getSchedules: () =>
    requestJson<{ jobs: import('./types').ScheduleJob[]; runs: import('./types').ScheduleRun[] }>('/api/schedules'),
  saveSchedule: (payload: Record<string, any>) =>
    requestJson<{ jobs: import('./types').ScheduleJob[] }>('/api/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  toggleSchedule: (id: string) =>
    requestJson<{ jobs: import('./types').ScheduleJob[] }>(`/api/schedules/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
    }),
  runScheduleNow: (id: string) =>
    requestJson<{
      run: import('./types').ScheduleRun;
      jobs: import('./types').ScheduleJob[];
      runs: import('./types').ScheduleRun[];
    }>(`/api/schedules/${encodeURIComponent(id)}/run`, { method: 'POST' }),
  deleteSchedule: (id: string) =>
    requestJson<{ jobs: import('./types').ScheduleJob[] }>(`/api/schedules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Git Workflow UI
  getDetailedGitStatus: (workspace: string) =>
    requestJson<import('./types').DetailedGitStatus>(`/api/git/status?workspace=${encodeURIComponent(workspace)}`),
  getGitFileDiff: (workspace: string, filePath = '', staged = false) =>
    requestJson<{ workspace: string; path: string; staged: boolean; diff: string }>(
      `/api/git/diff?workspace=${encodeURIComponent(workspace)}${filePath ? `&path=${encodeURIComponent(filePath)}` : ''}${staged ? '&staged=1' : ''}`
    ),
  stageGitFiles: (workspace: string, files: string[] = []) =>
    requestJson<import('./types').DetailedGitStatus>('/api/git/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, files }),
    }),
  unstageGitFiles: (workspace: string, files: string[] = []) =>
    requestJson<import('./types').DetailedGitStatus>('/api/git/unstage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, files }),
    }),
  discardGitFile: (workspace: string, path: string) =>
    requestJson<import('./types').DetailedGitStatus>('/api/git/discard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, path }),
    }),
  commitGitChanges: (workspace: string, message: string, skipHooks = false) =>
    requestJson<{ output: string; status: import('./types').DetailedGitStatus }>('/api/git/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, message, skipHooks }),
    }),
  pushGitChanges: (workspace: string) =>
    requestJson<{ output: string; status: import('./types').DetailedGitStatus }>('/api/git/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace }),
    }),
  pullGitChanges: (workspace: string) =>
    requestJson<{ output: string; status: import('./types').DetailedGitStatus }>('/api/git/pull', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace }),
    }),
  checkoutGitBranch: (workspace: string, branch: string, createNew = false) =>
    requestJson<{ output: string; status: import('./types').DetailedGitStatus }>('/api/git/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, branch, createNew }),
    }),
  stashGitChanges: (workspace: string, action: 'push' | 'pop' = 'push', message = '') =>
    requestJson<{ output: string; status: import('./types').DetailedGitStatus }>('/api/git/stash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, action, message }),
    }),
  generateAiCommitMessage: (workspace: string, model?: string) =>
    requestJson<{ message: string }>('/api/git/ai-commit-msg', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, model }),
    }),

  // Real-Time Streaming Interactive PowerShell Terminal
  getTerminalSessions: async () => {
    const res = await requestJson<{ sessions: import('./types').TerminalSessionInfo[] }>('/api/terminal/sessions');
    return res.sessions || [];
  },
  createTerminalSession: (workspace: string, name?: string) =>
    requestJson<{ session: import('./types').TerminalSessionInfo }>('/api/terminal/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, name }),
    }),
  sendTerminalInput: (id: string, data: string, appendNewline = true) =>
    requestJson<{ ok: boolean }>(`/api/terminal/sessions/${encodeURIComponent(id)}/input`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data, appendNewline }),
    }),
  interruptTerminal: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/terminal/sessions/${encodeURIComponent(id)}/interrupt`, { method: 'POST' }),
  clearTerminal: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/terminal/sessions/${encodeURIComponent(id)}/clear`, { method: 'POST' }),
  closeTerminalSession: (id: string) =>
    requestJson<{ closed: boolean }>(`/api/terminal/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Deep Research Reports
  getResearchReports: async () => {
    const res = await requestJson<{ reports: import('./types').ResearchReport[] }>('/api/research/reports');
    return res.reports || [];
  },
  deleteResearchReport: (id: string) =>
    requestJson<{ reports: import('./types').ResearchReport[] }>(`/api/research/reports/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Agent Verification Hooks
  getHooks: async () => {
    const res = await requestJson<{ hooks: import('./types').AgentHookConfig[] }>('/api/hooks');
    return res.hooks || [];
  },
  saveHook: (payload: Record<string, any>) =>
    requestJson<{ hooks: import('./types').AgentHookConfig[] }>('/api/hooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  toggleHook: (id: string) =>
    requestJson<{ hooks: import('./types').AgentHookConfig[] }>(`/api/hooks/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
    }),
  deleteHook: (id: string) =>
    requestJson<{ hooks: import('./types').AgentHookConfig[] }>(`/api/hooks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  testHooks: (workspace: string, event = 'post_edit', filePath = 'test.ts') =>
    requestJson<{ ran: number; passed: boolean; results: any[] }>('/api/hooks/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace, event, filePath }),
    }),

  // Analytics & Smart Model Router
  getUsageAnalytics: (days = 14) =>
    requestJson<import('./types').UsageAnalyticsSummary>(`/api/analytics/usage?days=${days}`),
  clearUsageAnalytics: () => requestJson<{ cleared: boolean }>('/api/analytics/usage', { method: 'DELETE' }),
  pickSmartModel: (payload: Record<string, any>) =>
    requestJson<{ modelId: string; reason: string; tier: string }>('/api/router/pick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // External Push Notifications (Telegram / Discord)
  testExternalNotification: (channel: 'telegram' | 'discord') =>
    requestJson<{ ok: boolean; channel: string }>('/api/notifications/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel }),
    }),

  // 1-Click ZIP Backup & Restore
  getBackupExportUrl: (includeSecrets = false) =>
    `/api/backup/export${includeSecrets ? '?includeSecrets=1' : ''}`,
  restoreBackupZip: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return requestJson<{ restored: string[]; skipped: string[] }>('/api/backup/restore', {
      method: 'POST',
      body: form,
    });
  },
};

export async function streamDeepResearch(
  payload: { topic: string; model?: string; depth?: 'quick' | 'standard' | 'deep'; includeVault?: boolean },
  onEvent: (event: string, data: any) => void
): Promise<void> {
  const res = await fetch('/api/research/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Research stream error (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  const dispatch = (block: string) => {
    let ev = 'message';
    const lines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) ev = line.slice(6).trim();
      else if (line.startsWith('data:')) lines.push(line.slice(5).trim());
    }
    if (lines.length) {
      try {
        onEvent(ev, JSON.parse(lines.join('\n')));
      } catch {
        onEvent(ev, { raw: lines.join('\n') });
      }
    }
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      dispatch(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
    }
  }
  const tail = (buffer + decoder.decode()).trim();
  if (tail) dispatch(tail);
}

export async function streamChat(
  payload: Record<string, any>,
  onEvent: (event: string, data: any) => void,
  opts?: { signal?: AbortSignal }
): Promise<void> {
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: opts?.signal,
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    let msg = text;
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
      msg = parsed?.error || parsed?.message || text;
    } catch {}
    // Keep the server's error code (shared contract C7) and the HTTP status for the error line
    throw Object.assign(new Error(msg || `Stream error (${res.status})`), {
      status: res.status,
      ...(typeof parsed?.code === 'string' && parsed.code ? { code: parsed.code } : {}),
      ...(parsed && typeof parsed === 'object' ? { data: parsed } : {}),
    });
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const dispatchBlock = (block: string) => {
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length > 0) {
      const raw = dataLines.join('\n');
      let data: any;
      try {
        data = JSON.parse(raw);
      } catch {
        data = { raw };
      }
      // Outside the try: an error thrown by the handler is not a parse error
      onEvent(eventName, data);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIndex: number;
    while ((sepIndex = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, sepIndex);
      buffer = buffer.slice(sepIndex + 2);
      dispatchBlock(block);
    }
  }
  const trailing = (buffer + decoder.decode()).trim();
  if (trailing) dispatchBlock(trailing);
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function urlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
