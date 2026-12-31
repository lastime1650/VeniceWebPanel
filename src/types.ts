export type StudioTab = 'chat' | 'agent' | 'character' | 'arena' | 'hub' | 'image' | 'video' | 'audio' | 'settings';
export type PermissionMode = 'ask' | 'auto-edits' | 'full-auto';

export interface ModelCapabilities {
  optimizedForCode?: boolean;
  supportsVision?: boolean;
  supportsMultipleImages?: boolean;
  maxImages?: number;
  supportsVideoInput?: boolean;
  supportsAudioInput?: boolean;
  supportsFunctionCalling?: boolean;
  supportsReasoning?: boolean;
  supportsReasoningEffort?: boolean;
  reasoningEffortOptions?: string[];
  defaultReasoningEffort?: string;
  supportsResponseSchema?: boolean;
  supportsWebSearch?: boolean;
  supportsXSearch?: boolean;
  supportsE2EE?: boolean;
  supportsTeeAttestation?: boolean;
}

export interface VeniceModel {
  id: string;
  type: string;
  model_spec?: {
    name?: string;
    description?: string;
    privacy?: string;
    offline?: boolean;
    betaModel?: boolean;
    availableContextTokens?: number;
    maxCompletionTokens?: number;
    traits?: string[];
    voices?: string[];
    pricing?: {
      input?: { usd?: number; diem?: number };
      output?: { usd?: number; diem?: number };
      generation?: { usd?: number; diem?: number };
    };
    capabilities?: ModelCapabilities;
    constraints?: Record<string, any>;
  };
}

export interface Attachment {
  id: string;
  kind: 'image' | 'video' | 'audio' | 'document' | 'code' | 'file';
  name: string;
  mimeType: string;
  size?: number;
  dataUrl?: string;
  url?: string;
  base64?: string;
  audioFormat?: string;
  extractedText?: string;
  extractedChars?: number;
}

export interface ToolEventItem {
  id: string;
  name: string;
  args: Record<string, any>;
  status: 'running' | 'approval' | 'done' | 'error' | 'rejected';
  approvalId?: string;
  output?: string;
  diff?: string;
  media?: Array<{ kind: 'image' | 'video' | 'audio'; url: string; prompt?: string }>;
  meta?: Record<string, any>;
}

export interface PersistentLimits { minutes?: number; tokens?: number; usd?: number }
/** Limits the server applies to a Persistent run when the session sets none (shared contract C6). */
export interface PersistentDefaults { minutes: number; tokens: number; usd?: number }

/** How a run ended (shared contract C1). `truncated` = the model stopped at its output length limit. */
export type RunOutcome = 'completed' | 'unverified' | 'pending' | 'paused' | 'failed' | 'stopped' | 'truncated';

/** Error of a turn, kept on the assistant message so it survives a reload (codes: shared contract C7). */
export interface RunErrorInfo {
  code?: string;
  /** Provider HTTP status, e.g. 503 for PROVIDER_RETRY_EXHAUSTED */
  status?: number;
  message: string;
  at?: string;
  /** DAILY_BUDGET: today's spend and the limit, when the server sends them */
  spentUsd?: number;
  limitUsd?: number;
  /** PROVIDER_RETRY_EXHAUSTED: how long the provider asked to wait (Retry-After), when known */
  retryAfterMs?: number;
}

/** GET /api/analytics/budget (shared contract C4) */
export interface BudgetStatus {
  limitUsd: number | null;
  spentUsd: number;
  /** true only when the automatic stop is on (settings.dailyBudgetEnforced) and today's cost reached the budget */
  exceeded: boolean;
  /** today's cost reached the budget (display) */
  over?: boolean;
  /** settings.dailyBudgetEnforced: new model requests stop once over the budget */
  enforced?: boolean;
}

export interface PhotoReference {
  id: string;
  base64: string;
  width: number;
  height: number;
  origin: 'upload' | 'commons' | 'web' | 'openverse' | 'nature' | 'nasa';
  verified: 'vision' | 'source' | 'upload' | 'similarity';
  match?: 'image' | 'hybrid';
  subject: string;
  title: string;
  caption: string;
  source?: string;
  creator?: string;
  license?: string;
  recalled?: boolean;
  seq?: number;
}

/**
 * One block of an assistant turn in the order it happened (src/components/messageTimeline.ts).
 * text / reasoning: the [from, to) range of message.content / message.reasoning; tools: ids in message.tools.
 */
export type MessagePart =
  | { type: 'text'; from: number; to: number }
  | { type: 'reasoning'; from: number; to: number }
  | { type: 'tools'; ids: string[] }
  /** Messages delivered into the running turn (message.directives ids): user steering, session reports */
  | { type: 'inputs'; ids: string[] };

export interface ReviewMemorySummary {
  key: string;
  sequence: number;
  link: 'new' | 'related' | 'return' | 'continue' | 'restored' | 'ambiguous' | 'plan';
  instructions: number;
  preferences: number;
  files: number;
  open: number;
  addressed: number;
  invalidated: number;
  tests: number;
  storage: 'pending' | 'saved' | 'retry';
}

export interface ChatMessage {
  /** While a turn runs: what its requests carry, measured (server mirror; gone when the turn ends) */
  liveContext?: { steps: number; firstStep: number; lastStep: number };
  photos?: PhotoReference[];
  photoStatus?: string;
  directives?: { id: string; text: string; at: number; origin?: string; attachmentNames?: string[]; reply?: string }[];
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  thinkingMs?: number;
  attachments?: Attachment[];
  tools?: ToolEventItem[];
  /** Order of reasoning, tool calls and text as they happened (agent turns). Older messages have none. */
  parts?: MessagePart[];
  citations?: Array<{ title?: string; url?: string }>;
  usage?: MessageUsage;
  /** Who produced a user-role message: the user, a parent orchestrator, or a runtime event. */
  origin?: 'user' | 'parent' | 'event';
  from?: string;
  fromName?: string;
  /** Written by the background runtime (server), not the browser. */
  serverAdded?: boolean;
  /** Assistant turns: how the run ended, whether the server verified it, and the model that answered. */
  outcome?: RunOutcome;
  chatWarning?: string;
  chatReconciled?: boolean;
  reviewMemory?: ReviewMemorySummary;
  verified?: boolean;
  model?: string;
  error?: RunErrorInfo;
  createdAt: string;
}

// prompt_tokens/completion_tokens are summed over every agent step (billing).
// The *_prompt_tokens fields are per-step context-window occupancy reported by the API.
export interface MessageUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  steps?: number;
  first_prompt_tokens?: number;
  last_prompt_tokens?: number;
  peak_prompt_tokens?: number;
  /** Heuristic estimate of the first step's prompt, for calibrating the context ring. */
  estimated_prompt_tokens?: number;
  /** Model that produced these tokens (the smart router may pick a different one per turn). */
  model?: string;
}

export interface ContextBreakdownItem {
  label: string;
  detail?: string;
  tokens: number;
  children?: ContextBreakdownItem[];
}

export interface ContextBreakdownCategory {
  key: 'system' | 'preset' | 'memory' | 'tools' | 'mcp' | 'messages' | string;
  label: string;
  detail?: string;
  tokens: number;
  items: ContextBreakdownItem[];
}

export interface ContextBreakdown {
  window?: { changed:boolean; before?:number; total:number; budget:number; archived:boolean };
  version: number;
  mode: 'chat' | 'agent';
  estimator: string;
  categories: ContextBreakdownCategory[];
  estimatedTotal: number;
}

export interface ChatSession {
  memoryRev?: number;
  /** Archived older turns (/compact). brief: structured summary by a low-cost model, when one was made. */
  archive?: { id:string; total:number; size:number; summary:string; at:string; usage?:MessageUsage; brief?: { model: string; at: string; text: string };
    /** Last message when this archive was made: no request has run since while it is still the last one with usage */
    lastId?: string | null };
  /** Cost of compaction summaries, per model (server-owned, kept across restores) */
  compactUsage?: { calls: number; byModel: Record<string, { prompt_tokens: number; completion_tokens: number; total_tokens: number }> };
  id: string;
  title: string;
  mode: 'chat' | 'agent';
  model: string;
  /** Only an explicit selection overrides the default for this session. */
  webSearch?: PublicSettings['defaultWebSearch'];
  workspacePath?: string;
  workspacePaths?: string[];
  messages: ChatMessage[];
  /** Live task plan of the agent (pinned above the composer). */
  plan?: AgentPlanState | null;
  /** Opt-in for this session's agent turns. */
  persistentMode?: boolean;
  persistentLimits?: PersistentLimits;
  /** Think (reasoning effort) chosen in this session; absent = the model's default */
  /** This session's automatic compaction threshold in tokens (/compact <N>); 0 = off, unset = the setting */
  autoCompactTokens?: number;
  reasoningEffort?: string;
  /** Orchestration: parent session (UUID) and tree info for child sessions / background agents. */
  parentId?: string | null;
  rootId?: string;
  depth?: number;
  kind?: 'session' | 'agent';
  runtimeRev?: number;
  /** Stored revision (shared contract C3): sent back with every save so the server can merge a stale copy. */
  rev?: number;
  createdAt: string;
  updatedAt: string;
}

// Newer servers name a finished turn's registry status after its outcome: 'done' only for completed,
// 'error' for failed, and 'unverified' / 'pending' / 'paused' / 'truncated' for the others (shared contract C1)
export type RuntimeStatus =
  | 'idle'
  | 'queued'
  | 'running'
  | 'done'
  | 'error'
  | 'stopped'
  | 'interrupted'
  | 'deleted'
  | 'unverified'
  | 'pending'
  | 'paused'
  | 'truncated';

/** A sent message that no model request has read yet */
export interface WaitingMessage {
  id: string;
  /** Start of the text (120 characters) */
  preview: string;
  at?: number;
  /** Number of attached files */
  files?: number;
}

/** A waiting message that was cancelled or whose turn was stopped: it goes back to the input box */
export interface TakenBack {
  id: string;
  text: string;
  attachments: Attachment[];
}

export interface RuntimeSessionView {
  id: string;
  name: string;
  kind: 'session' | 'agent';
  parentId: string | null;
  rootId: string;
  depth: number;
  status: RuntimeStatus;
  /** Set while a turn started from a browser page runs; `detached` once that page went away */
  external?: { detached: boolean; mode?: 'chat' | 'agent' };
  turnInput?: {
    runId: string;
    stage?: 'tool' | 'approval' | 'question';
    pending: (WaitingMessage & { origin: string; answering?: boolean })[];
  };
  persistent?: {
    id: string;
    stage: string;
    tokens: number;
    usd?: number;
    started: number;
    reviews: number;
    wakeAt?: number;
    condition?: string;
  };
  queue: number;
  /** The user's messages in that queue (each waits for its own turn) */
  waiting?: WaitingMessage[];
  /** Set while a runtime run is parked, e.g. 'approval' or 'retry' */
  waitingFor?: string;
  /** Result of the last finished run (shared contract C1) */
  outcome?: RunOutcome;
  verified?: boolean;
  runningSince: string | null;
  lastReport: string;
  lastError: string;
  updatedAt: string | null;
  createdAt: string | null;
  runCount: number;
  unreadReports: number;
}

export interface SessionLedgerEntry {
  seq: number;
  at: string;
  event: 'created' | 'spawned' | 'renamed' | 'deleted' | 'imported';
  sessionId: string;
  name?: string;
  oldName?: string;
  newName?: string;
  parentId?: string | null;
  kind?: string;
  by: 'user' | 'agent' | 'system';
}

export interface GalleryItem {
  id: string;
  kind: 'image' | 'video' | 'audio';
  action?: string;
  url: string;
  localPath?: string;
  filename?: string;
  model?: string;
  voice?: string;
  prompt?: string;
  enhancedPrompt?: string;
  aspect_ratio?: string;
  style_preset?: string;
  bytes?: number;
  createdAt: string;
}

export interface SystemPromptPreset {
  id: string;
  name: string;
  shortName: string;
  badge: string;
  description: string;
  recommendedFor: 'both' | 'chat' | 'agent';
  suggestedTemp?: number;
  suggestedMaxTokens?: number;
  prompt: string;
  isCustom?: boolean;
}

export interface PublicSettings {
  apiKeyConfigured: boolean;
  apiKeySource: string;
  apiKeyMasked: string;
  baseUrl: string;
  defaultChatModel: string;
  defaultAgentModel: string;
  defaultImageModel: string;
  defaultEditModel: string;
  defaultVideoModel: string;
  defaultTtsModel: string;
  defaultAsrModel: string;
  defaultMusicModel: string;
  workspacePath: string;
  workspacePaths?: string[];
  recentWorkspaces: string[];
  browserMode?: 'managed' | 'cdp';
  browserCdpUrl?: string;
  browserHeadless?: boolean;
  browserAdblock?: boolean;
  browserAdblockAllow?: string[];
  pushEnabled?: boolean;
  pushEvents?: Partial<Record<PushEventKind, boolean>>;
  pushPreview?: boolean;
  permissionMode: PermissionMode;
  includeVeniceSystemPrompt: boolean;
  defaultWebSearch: 'off' | 'auto' | 'on';
  activeChatPromptId?: string;
  activeAgentPromptId?: string;
  chatSystemPrompt?: string;
  agentSystemPrompt?: string;
  customPrompts?: SystemPromptPreset[];
  notificationsEnabled?: boolean;
  autoVoiceTts?: boolean;
  autoInjectMemory?: boolean;
  memoryProfile?: string | false;
  vaultFolders?: string[];
  desktopControlEnabled?: boolean;
  hooksEnabled?: boolean;
  smartRouterEnabled?: boolean;
  dailyBudgetUsd?: number;
  /** Stop new model requests once today's cost reaches dailyBudgetUsd (default false: display only) */
  dailyBudgetEnforced?: boolean;
  /** /compact also writes a structured summary with a model (default true) */
  compactBrief?: boolean;
  /** Model for that summary: '' = automatic low-cost model, '@session' = the session's model, else a model id */
  compactModel?: string;
  /** Default automatic /compact threshold in context tokens: null/unset = the model's usable limit, 0 = never */
  autoCompactTokens?: number | null;
  /** Model requests per agent run before it pauses: 1-999, 0 = no limit (default 512) */
  agentStepLimit?: number;
  planCheckTokens?: number;
  askUserEnabled?: boolean;
  askUserAuto?: boolean;
  askUserSeconds?: number;
  askUserAdaptive?: boolean;
  askUserContinue?: boolean;
  askUserFreeText?: boolean;
  askUserRecommend?: boolean;
  askUserMultiple?: boolean;
  askUserAutonomous?: boolean;
  askUserFrequency?: 'normal' | 'rare' | 'proactive';
  /** Model requests per Persistent run: 1-9999, 0 = no limit (default 0) */
  persistentStepLimit?: number;
  /** After a turn, show a faded next-message suggestion in the composer (default true) */
  suggestEnabled?: boolean;
  /** Model for it: '' = automatic low-cost model, '@session' = the session's model, else a model id */
  suggestModel?: string;
  telegramChatId?: string;
  telegramNotifyOnComplete?: boolean;
  telegramPollingEnabled?: boolean;
  telegramConfigured?: boolean;
  telegramTokenMasked?: string;
  discordNotifyOnComplete?: boolean;
  discordConfigured?: boolean;
  discordWebhookMasked?: string;
}

export interface FileTreeNode {
  name: string;
  path: string;
  fullPath: string;
  type: 'file' | 'directory';
  size?: number;
  children?: FileTreeNode[];
}

export interface GitStatusInfo {
  isRepo: boolean;
  branch: string | null;
  files: Array<{ code: string; path: string }>;
}

export interface VeniceCharacter {
  slug: string;
  name: string;
  description?: string;
  tags?: string[];
  adult?: boolean;
  photoUrl?: string;
}

export interface BrowserTabInfo {
  index: number;
  title: string;
  url: string;
  active: boolean;
}

export interface BrowserCursorState {
  x: number;
  y: number;
  visible: boolean;
  action: string;
  label: string;
  actor: 'ai' | 'user';
  rect: { x: number; y: number; width: number; height: number } | null;
  clickPulseId: number;
  updatedAt: number;
}

export interface BrowserActionLog {
  id: number;
  time: string;
  actor: 'ai' | 'user';
  action: string;
  label: string;
  x: number;
  y: number;
}

export type PushEventKind = 'approval' | 'question' | 'plan' | 'handoff' | 'done' | 'error' | 'schedule';
export interface QuestionForm {
  id: string; sessionId: string; sessionName: string; created: number; deadline: number | null;
  freeText: boolean; showRecommendation: boolean; background: boolean;
  questions: { question: string; options: string[]; recommendedOption: number; recommendationReason: string; allowMultiple: boolean }[];
}
export interface QuestionSnapshot {
  epoch: string; seq: number; now: number; questions: QuestionForm[];
  closed?: { id: string; source: string };
}
export interface QuestionAnswer { auto?: boolean; indices?: number[]; text?: string }

export interface PushDevice {
  id: string;
  label: string;
  /** Push service host, e.g. fcm.googleapis.com */
  service: string;
  createdAt: string;
  updatedAt?: string;
  lastOkAt: string | null;
  lastError: string;
}

export interface PushConfig {
  publicKey: string;
  enabled: boolean;
  preview: boolean;
  events: Record<PushEventKind, boolean>;
  devices: PushDevice[];
}

export interface PushResult {
  id: string;
  label?: string;
  status?: number;
  ok: boolean;
  gone?: boolean;
  error?: string;
}

export interface BrowserDownloadItem {
  id: string;
  filename: string;
  suggestedFilename: string;
  savedPath: string;
  url: string;
  downloadUrl: string;
  bytes: number;
  totalBytes?: number;
  percent?: number;
  source?: 'browser' | 'direct';
  status: 'downloading' | 'completed' | 'failed' | 'canceled';
  error?: string;
  time: string;
}

export interface BrowserDialogItem {
  id: string;
  type: string;
  message: string;
  defaultValue?: string;
  handledAction: 'accept' | 'dismiss';
  promptText?: string;
  url: string;
  time: string;
}

export interface BrowserStatus {
  connected: boolean;
  mode: 'managed' | 'cdp' | null;
  cdpUrl: string;
  headless: boolean;
  executablePath: string | null;
  url: string;
  title: string;
  viewport: { width: number; height: number };
  tabs: BrowserTabInfo[];
  consoleErrorCount: number;
  networkErrorCount: number;
  downloadCount?: number;
  dialogCount?: number;
  dialogPolicy?: { action: 'accept' | 'dismiss'; promptText?: string };
  screencastActive?: boolean;
  domCursorVisible?: boolean;
  cursor?: BrowserCursorState;
  recentActions?: BrowserActionLog[];
  /** Set while a human-verification page (Cloudflare/CAPTCHA) or a requested user step waits for the user */
  handoff?: BrowserHandoff | null;
  /** Engine of the built-in browser window: 'edge' (or 'chrome' when Edge is missing) */
  agentEngine?: string | null;
  /** Ad/tracker blocking in the built-in browser */
  adblock?: { available: boolean; enabled: boolean; rules: number; blockedOnPage: number; blockedTotal: number; site: string; allowedHere: boolean };
  /** Set while the page has opened a file chooser and waits for files */
  fileChooser?: { multiple: boolean; accept: string; since: string } | null;
  /** Answer to 완료 on a verification page that is still showing */
  handoffStillBlocking?: boolean;
}

export interface BrowserHandoff {
  id: string;
  kind: 'cloudflare' | 'recaptcha' | 'hcaptcha' | 'user';
  reason: string;
  url: string;
  title: string;
  since: string;
  /** When the waiting agent gives up, if it is waiting */
  waitUntil?: string;
}



/** A memory of one workspace folder (stored in <workspace>/.venice/memory.sqlite; no global memory) */
export interface MemoryItem {
  feedback?: 'useful' | 'irrelevant' | null;
  relation?: {status:'current'|'review'|'superseded'|'expired'|'future'; links:{type:string;id:string;revision:number;at:string}[]};
  revision?: number;
  id: string;
  /** Folder the memory belongs to (added by the server when listing; not stored in the file) */
  workspace: string;
  category: 'preference' | 'architecture' | 'convention' | 'bugfix' | 'fact' | 'workflow' | 'skill';
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  source: 'user' | 'agent';
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceInstructionFile {
  workspace: string;
  workspaceName: string;
  filename: string;
  relativePath: string;
  fullPath: string;
  bytes: number;
  updatedAt: string;
  content: string;
  truncated?: boolean;
}

export interface SkillCatalogItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  scope: 'global' | 'workspace';
  workspace: string;
  fullPath: string;
  relativePath: string;
  bytes: number;
  updatedAt: string;
}

export interface WorkspaceDocsDiscovery {
  instructionFiles: WorkspaceInstructionFile[];
  skills: SkillCatalogItem[];
  workspacesMissingAgents: Array<{ workspace: string; workspaceName: string }>;
}

export interface CheckpointFileRecord {
  workspace: string;
  workspaceName: string;
  relativePath: string;
  fullPath: string;
  existed: boolean;
  afterExists: boolean;
  actions: string[];
  diff: string;
}

export interface CheckpointSummary {
  legacy?: boolean;
  incompleteShell?: boolean;
  id: string;
  sessionId: string;
  runId: string;
  label: string;
  createdAt: string;
  restoredAt: string | null;
  fileCount: number;
  files: CheckpointFileRecord[];
}

export interface BackgroundProcessInfo {
  id: string;
  name: string;
  command: string;
  cwd: string;
  workspaceName: string;
  pid: number | null;
  status: 'running' | 'stopped' | 'exited' | 'error';
  exitCode: number | null;
  startedAt: string;
  endedAt: string | null;
  logCount: number;
  errorCount: number;
  /** Agent session that started it (bg_start); null for tasks started from the dev-server panel */
  ownerSessionId?: string | null;
  /** Who stopped it: the user (작업 백그라운드 / panel), the agent (bg_stop) or the API */
  stoppedBy?: 'user' | 'agent' | 'api' | null;
  logs?: Array<{ time: string; stream: 'stdout' | 'stderr'; text: string }>;
}

/** A paid video or music order the server follows until its file is in the gallery */
export interface MediaJob {
  queue_id: string;
  kind: 'video' | 'music';
  model: string;
  prompt: string;
  status: string;
  elapsed?: number;
  eta?: number;
  error?: string;
  createdAt: string;
}

export interface McpServerInfo {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  enabled: boolean;
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  status: 'connected' | 'connecting' | 'disconnected' | 'error';
  error?: string;
  tools: Array<{ name: string; agentToolName: string; description: string }>;
}

export interface VaultStatusInfo {
  folders: string[];
  indexing: boolean;
  fileCount: number;
  chunkCount: number;
  hybridRagVersion?: number;
  updatedAt: string | null;
}

export interface VaultSearchHit {
  score: number;
  bm25Score?: number;
  semanticScore?: number;
  matchType?: 'hybrid' | 'keyword' | 'semantic';
  rootName: string;
  filename: string;
  relativePath: string;
  fullPath: string;
  chunkIndex: number;
  startLine?: number;
  endLine?: number;
  excerpt: string;
}

export interface DesktopWindowInfo {
  Id: number;
  ProcessName: string;
  MainWindowTitle: string;
}

export interface DesktopMonitorInfo {
  index: number;
  primary: boolean;
  deviceName: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DesktopCursorState {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  action: string;
  label: string;
  actor: 'ai' | 'user';
  clickPulseId: number;
  updatedAt: number;
}

export interface DesktopControlState {
  streaming: boolean;
  subscriberCount: number;
  activeMonitor: number;
  emergencyStopped: boolean;
  screen: { width: number; height: number; left: number; top: number; monitorIndex: number; monitorCount: number };
  cursor: DesktopCursorState;
  actionLog: Array<{ id: number; time: string; actor: string; action: string; label: string; x: number; y: number }>;
}

export interface PlanStep {
  id: string;
  title: string;
  /** cancelled = the user pressed stop while the step was open */
  status: 'pending' | 'in_progress' | 'done' | 'skipped' | 'cancelled';
}

export interface AgentPlanState {
  investigation?: {
    phase: 'inspect' | 'analyze' | 'ready' | 'implement' | 'verify' | 'recheck';
    files: number;
    checks: number;
    cause?: string;
    impact?: string;
    verification?: string;
    targets?: string[];
    reviewed?: boolean;
    failure?: string;
  };
  title: string;
  /** Index of the first temporary row, absent once the agent supplies a full plan. */
  provisionalFrom?: number;
  summary?: string;
  readyForApproval?: boolean;
  goal?: string;
  steps: PlanStep[];
  createdAt?: string;
  updatedAt: string;
  /** Set when the user stopped the run; open steps were marked cancelled. */
  cancelledAt?: string;
}

export interface CanvasVersion {
  id: string;
  label: string;
  content: string;
  createdAt: string;
}

export interface CanvasArtifact {
  id: string;
  title: string;
  kind: 'html' | 'svg' | 'code' | 'markdown';
  language: string;
  versions: CanvasVersion[];
  activeVersionIndex: number;
}

export interface DetailedGitStatus {
  isRepo: boolean;
  workspace: string;
  branch: string | null;
  ahead: number;
  behind: number;
  staged: Array<{ path: string; code: string }>;
  unstaged: Array<{ path: string; code: string }>;
  untracked: Array<{ path: string; code: string }>;
  branches: Array<{ name: string; current: boolean }>;
  recentCommits: Array<{ hash: string; subject: string; relTime: string; author: string }>;
  stashes?: string[];
}

export interface TerminalSessionInfo {
  id: string;
  name: string;
  cwd: string;
  pid: number | null;
  alive: boolean;
  createdAt: string;
}

export interface ResearchReport {
  id: string;
  topic: string;
  model: string;
  depth: string;
  subQueries: string[];
  sources: Array<{ title: string; url: string }>;
  vaultHitCount: number;
  markdown: string;
  createdAt: string;
  finishedAt: string;
}

export interface AgentHookConfig {
  id: string;
  name: string;
  event: 'post_edit' | 'post_turn' | 'pre_commit';
  filePattern: string;
  workspace: string;
  command: string;
  enabled: boolean;
  timeoutMs: number;
  createdAt: string;
}

export interface UsageAnalyticsSummary {
  days: number;
  todayDate: string;
  todayUsd: number;
  todayTokens: number;
  todayCalls: number;
  dailyBudgetUsd: number;
  budgetPercent: number;
  overBudget: boolean;
  totalUsd: number;
  totalTokens: number;
  totalCalls: number;
  byDay: Array<{ date: string; tokens: number; usd: number; calls: number }>;
  byModel: Array<{ model: string; promptTokens: number; completionTokens: number; tokens: number; usd: number; calls: number }>;
  byMode: Array<{ mode: string; tokens: number; usd: number; calls: number }>;
  /** Agent run results over the same period (server/agentMetrics.js summarizeAgents) */
  agent?: AgentRunStats;
}

export interface AgentRunStats {
  version?: number;
  runs: number;
  completed: number;
  unverified: number;
  pending: number;
  paused: number;
  failed: number;
  stopped: number;
  truncated?: number;
  /** Sum of verification checks over the runs (not a run count) */
  verified: number;
  rechecks?: number;
  stale?: number;
  toolCalls: number;
  toolErrors: number;
  rejected: number;
  repairs?: number;
  retries: number;
  resumed?: number;
  inlineTokens?: number;
  researchTokens?: number;
  nestedCalls?: number;
  estimatedRuns?: number;
  p50Ms: number | null;
  p95Ms: number | null;
}

export interface ScheduleJob {
  id: string;
  name: string;
  cron: string;
  mode: 'chat' | 'agent';
  model: string;
  workspacePath: string;
  prompt: string;
  enabled: boolean;
  running?: boolean;
  lastRunAt: string | null;
  lastStatus: string | null;
  createdAt: string;
}

export interface ScheduleRun {
  id: string;
  jobId: string;
  jobName: string;
  trigger: 'cron' | 'manual';
  /** 'done' | 'error', or the outcome name for other results (unverified, paused, truncated, stopped, pending). */
  status: 'done' | 'error' | RunOutcome;
  outcome?: RunOutcome;
  verified?: boolean;
  startedAt: string;
  finishedAt: string;
  output: string;
  error?: string;
}

export interface MobileDevice {
  id: string;
  name: string;
  model: string;
  android: string;
  app: number;
  online: boolean;
  selected: boolean;
  lastSeen: string;
  locked?: boolean;
  off?: boolean;
  /** The phone can send its screen as a picture. */
  canSee?: boolean;
  battery?: number;
}
export interface MobileStatus {
  app: { version: number; name: string; builtAt: string; size: number } | null;
  devices: MobileDevice[];
}
