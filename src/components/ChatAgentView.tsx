import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ConversationMemory } from './ConversationMemory';
import { PersistentControl, effectivePersistentLimits } from './PersistentControl';
import { CommandTasksButton } from './CommandTasks';
import { ErrorBoundary } from './ErrorBoundary';
import { compactThresholdChoices, effectiveCompactThreshold, parseCompactThreshold, tokenLabel, usableContext, validCompactThreshold } from './compactThreshold';
import { FORMAT_HINT, applyEdit, displayMarkdown, formatMode, onCloser, onEnter, onTab, pasteLink, wrapSelection, type Edit } from './composerFormat';
import { buildTimeline, copyParts, keepSessionInputPlaces, pushInputPart, pushRangePart, pushToolPart, toolGroupSummary, type Directive, type TimelineBlock } from './messageTimeline';
import type { BudgetStatus, MessagePart, PersistentDefaults, PersistentLimits, RunErrorInfo, RunOutcome } from '../types';
import { ApprovalPreview, isGatedTool } from './ApprovalPreview';
import {
  OutcomeBadge,
  RunErrorNotice,
  friendlyErrorText,
  messageOutcomeKey,
  outcomeForError,
  pendingKindOf,
  retryNoticeText,
  runtimeOutcomeKey,
  type ErrorAction,
  type PendingKind,
} from './AgentRunStatus';
import { AgentPlanDock } from './AgentPlanDock';
import { draftKeyOf, useComposerDraft } from './composerDraft';
import { WaitingMessages } from './WaitingMessages';
import { fullTime, periodOf, shortTime } from './sessionDates';
import { useRowFit } from './rowFit';
import { useScreenRoom } from '../viewport';
import { useBackCloses } from '../useBackCloses';
import {
  Plus,
  Trash2,
  Paperclip,
  Send,
  Square,
  FolderOpen,
  Folder,
  FileCode2,
  FileText,
  Film,
  Mic,
  Image as ImageIcon,
  Terminal,
  GitBranch,
  ShieldAlert,
  ShieldCheck,
  Zap,
  Globe,
  Flame,
  Brain,
  ChevronRight,
  ChevronDown,
  Check,
  X,
  Wrench,
  Sparkles,
  Copy,
  RefreshCw,
  SlidersHorizontal,
  PanelLeft,
  PanelRight,
  Link2,
  Eye,
  AlertTriangle,
  Loader2,
  Save,
  UserCheck,
  ScrollText,
  MoreHorizontal,
  MoreVertical,
  Pencil,
  CopyPlus,
  Download,
  FilePlus2,
  FolderPlus,
  RotateCcw,
  GitFork,
  Volume2,
  Wand2,
  ClipboardPaste,
  Scissors,
  Play,
  ArrowDown,
  ArrowUp,
  Bug,
  Code2,
  Languages,
  Eraser,
  FileCode,
  Coins,
  Clock,
  Star,
  History,
  Server,
  Minimize2,
  Maximize2,
  Search,
  ClipboardList,
  Infinity as InfinityIcon,
  Layers,
  CheckCircle2,
  Circle,
  Cpu,
  Bot,
  Hash,
} from 'lucide-react';
// 글래스 UI 판 (src/glass/ 겹침층): 컨트롤만 Liquid Glass (작성창 전송·도구, 머리줄 도구 모음·모드 탭, 서랍 탭, 파라미터 팝오버),
// 판(사이드바·서랍·작성창 틀)은 평범한 반투명 판, 촘촘한 목록(세션·파일 트리·메시지 액션)은 부드러운 둥근 hover 의 평범한 버튼
import { GlassButton } from './liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem } from './liquid-glass/glass-button-group';
import { StudioTabs } from '../glass/StudioTabs';
import { GlassInput } from './liquid-glass/glass-input';
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuRadioGroup,
  GlassMenuRadioItem,
  GlassMenuTrigger,
} from './liquid-glass/glass-menu';
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from './liquid-glass/glass-popover';
import { RangeSlider } from './liquid-glass/controls/RangeSlider';
import { Switch } from './liquid-glass/controls/Switch';
import { api, PERSISTENT_DEFAULT_LIMITS, streamChat, urlToDataUrl, type SaveSessionAnswer } from '../api';
import type { ChatIncomingPayload } from '../App';
import type {
  Attachment,
  AgentPlanState,
  CanvasArtifact,
  ChatMessage,
  ChatSession,
  ContextBreakdown,
  FileTreeNode,
  GitStatusInfo,
  PermissionMode,
  PublicSettings,
  SystemPromptPreset,
  TakenBack,
  ToolEventItem,
  VeniceCharacter,
  VeniceModel,
} from '../types';
import { BUILTIN_PROMPT_PRESETS, estimateTokens, frontierPromptForRequest, resolvePresetText } from '../data/promptPresets';
import { ULTRA_TEMPERATURE } from '../../server/ultraPrompt.js';
import { citationUrl, DiffBlock, MarkdownRenderer } from './MarkdownRenderer';
import { ContextUsageRing, ReviewContextButton, fmtTokens, type ContextRingLive } from './ContextUsageRing';
import { cancelOpenPlanSteps, planHasUnfinished, planIsFinished } from './TaskPlanDock';
import {
  BackgroundTasksButton,
  KindIcon,
  OrchestratorEventCard,
  ParentInstructionLabel,
  RuntimeComposerBanner,
  RuntimeOutcomeBadge,
  SessionLedgerModal,
  SessionNameContext,
  SessionStatusContext,
  SessionToolSummary,
  SESSION_TOOL_NAMES,
  applyRuntimeSnapshot,
  buildSessionTree,
  isRuntimeActive,
  RUNTIME_CLIENT_ID,
  newSessionId,
  shortId,
  useSessionRuntime,
} from './SessionOrchestration';
import { ModelPicker } from './ModelPicker';
import { FolderBrowserModal } from './FolderBrowserModal';
import { SystemPromptModal } from './SystemPromptModal';
import { BrowserPanel } from './BrowserPanel';
import { CheckpointsPanel, ProcessesPanel } from './RightDrawerPanels';
import { CanvasPanel } from './CanvasPanel';
import { GitPanel } from './GitPanel';
import { StreamingTerminalPanel, type TerminalRequest } from './StreamingTerminalPanel';
import { VoiceModeBar } from './VoiceModeBar';
import {
  MentionPalette,
  SLASH_COMMANDS,
  SPECIAL_MENTIONS,
  type PaletteOption,
} from './MentionPalette';
import type { HubSection } from './CommandHubView';
import {
  safeReadClipboard,
  useContextMenu,
  type ContextMenuItem,
} from './ContextMenu';
import {
  MediaInteractiveWrapper,
  attachmentToMediaItem,
  extractFilenameFromUrl,
  formatFileSize,
  type MediaPreviewItem,
} from './MediaViewer';

interface ChatAgentViewProps {
  mode: 'chat' | 'agent';
  textModels: VeniceModel[];
  characters: VeniceCharacter[];
  settings: PublicSettings;
  onSettingsChange: (next: PublicSettings) => void;
  onGalleryUpdated: () => void;
  incomingPayload?: ChatIncomingPayload | null;
  onConsumeIncoming?: () => void;
  onSendToAudioTts?: (text: string) => void;
  onSendToImagePrompt?: (prompt: string) => void;
  onOpenHub?: (section: HubSection) => void;
  onOpenArena?: () => void;
  onNotifyComplete?: (title: string, body: string, tag?: string) => void;
}

const TOOL_LABELS: Record<string, string> = {
  session_spawn: '자식 세션 만들기',
  session_send: '세션에 메시지 보내기',
  session_wait: '세션 기다리기',
  session_status: '세션 상태 보기',
  session_read: '세션 대화 읽기',
  session_stop: '세션 중지',
  session_rename: '세션 이름 바꾸기',
  session_report: '부모 세션에 보고',
  read_file: 'Read File',
  write_file: 'Write File',
  edit_file: 'Edit File',
  delete_file: 'Delete File',
  list_directory: 'List Directory',
  search_files: 'Find Files',
  grep_search: 'Grep Search',
  run_powershell: 'PowerShell',
  web_search: 'Venice Web Search',
  web_scrape: 'Web Scrape',
  generate_image: 'Generate Image',
  browser_open: 'Browser Open',
  browser_snapshot: 'Browser Snapshot',
  browser_hover: 'Browser Hover',
  browser_click: 'Browser Click',
  browser_type: 'Browser Type',
  browser_select: 'Browser Select',
  browser_drag: 'Browser Drag',
  browser_wait: 'Browser Wait',
  browser_upload: 'Browser Upload',
  browser_press_key: 'Browser Key',
  browser_scroll: 'Browser Scroll',
  browser_screenshot: 'Browser Screenshot',
  browser_downloads: 'Browser Downloads',
  browser_dialog: 'Browser Dialog',
  browser_wait_for_user: 'Browser Handoff',
  browser_download: 'Browser Download',
  browser_read: 'Browser Read Text',
  browser_adblock: 'Browser Ad Block',
  browser_eval: 'Browser Eval JS',
  browser_logs: 'Browser Logs',
  browser_tabs: 'Browser Tabs',
  memory_save: 'Save Memory',
  memory_search: 'Search Memory',
  memory_list: 'List Memories',
  memory_delete: 'Delete Memory',
  init_agents_md: 'Init AGENTS.md',
  skill_save: 'Save Skill',
  skill_read: 'Read Skill',
  bg_start: 'Start Background Server',
  bg_logs: 'Background Logs',
  bg_stop: 'Stop Background Server',
  bg_list: 'List Background Servers',
  vault_search: 'Search Knowledge Vault',
  desktop_screenshot: 'Desktop Screenshot',
  desktop_windows: 'Desktop Windows',
  desktop_clipboard_read: 'Read Clipboard',
  desktop_clipboard_write: 'Write Clipboard',
  desktop_open_app: 'Open Desktop App',
  desktop_click: 'Desktop Click',
  desktop_move: 'Desktop Move',
  desktop_drag: 'Desktop Drag',
  desktop_scroll: 'Desktop Scroll',
  desktop_type: 'Desktop Type',
  desktop_hotkey: 'Desktop Hotkey',
  desktop_focus_window: 'Focus Window',
  mobile_devices: 'Mobile Devices',
  mobile_screen: 'Mobile Screen',
  mobile_camera: 'Mobile Camera',
  mobile_tap: 'Mobile Tap',
  mobile_swipe: 'Mobile Swipe',
  mobile_type: 'Mobile Type',
  mobile_key: 'Mobile Key',
  mobile_open_app: 'Open Mobile App',
  mobile_install_app: 'Mobile App Download',
  mobile_wait: 'Mobile Wait',
  mobile_steps: 'Mobile Steps',
  mobile_shell: 'Mobile Shell',
  mobile_files: 'Mobile Files',
  mobile_download: 'Mobile Download',
  mobile_upload: 'Mobile Upload',
  mobile_clipboard: 'Mobile Clipboard',
  mobile_notifications: 'Mobile Notifications',
  mobile_info: 'Mobile Info',
  update_plan: 'Update Plan',
  ask_user: '사용자 질문',
  deep_research: 'Deep Research',
  run_subagent: 'Run Subagent',
  run_parallel_subagents: 'Parallel Subagents',
};

function normalizeWsKey(p: string) {
  return String(p || '').trim().replace(/[\\/]+$/, '').toLowerCase();
}

function dedupeWsPaths(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const p = String(raw || '').trim();
    if (!p) continue;
    const key = normalizeWsKey(p);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(p);
    }
  }
  return out;
}

function wsBasename(p: string): string {
  return String(p || '').split(/[\\/]/).filter(Boolean).pop() || p;
}

// Compact record of tools a past assistant turn executed (mirrors server/runtime.js toolTrace)
function toolTraceOf(tools?: ToolEventItem[]) {
  if (!tools || tools.length === 0) return undefined;
  return tools.map((t) => {
    const a: Record<string, any> = t.args || {};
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
    if (t.name === 'apply_edits') key = m.files?.map((f: any)=>f.path).join(', ') || 'batch';
    if (t.name === 'run_tests') key = m.tests?.join(', ') || 'tests';
    const status = failed ? 'error' : t.status;
    // Why it failed travels with the trace, so a later turn does not repeat it unchanged
    const error = status === 'error' || status === 'rejected' ? failureExcerpt(t.output) : '';
    return { name: t.name, args: (result + ' ' + String(key)).trim().slice(0, 90), status, ...(error ? { error } : {}) };
  });
}
/** The telling lines of a failed tool output (error lines first), at most 400 characters (same rule as the server). */
function failureExcerpt(output?: string): string {
  const lines = String(output || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  const telling = lines.filter((l) => /error|fail|exception|denied|not found|cannot|unable|invalid|refused|timed? ?out|오류|실패|거부|없습니다|찾을 수/i.test(l) && !/^\[(CWD|Rollback)/.test(l));
  const pick = (telling.length ? telling : lines.filter((l) => !/^\[(CWD|Rollback)/.test(l))).slice(0, 4).join(' | ');
  return pick.length > 400 ? pick.slice(0, 397) + '…' : pick;
}

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// Extracted documents are sent as text. Keep the preview locally, not in the JSON request.
function requestAttachments(atts?: Attachment[]) {
  return atts?.map(a => a.kind === 'document' && a.extractedText ? { ...a, dataUrl: undefined } : a);
}

// Attachments as stored in sessions.json: no raw base64 except small image previews
function storedAttachments(atts?: Attachment[]): Attachment[] | undefined {
  return atts?.map((a) => ({
    id: a.id,
    kind: a.kind,
    name: a.name,
    mimeType: a.mimeType,
    size: a.size,
    extractedChars: a.extractedChars,
    dataUrl: a.kind === 'image' && (a.dataUrl?.length || 0) < 350_000 ? a.dataUrl : undefined,
  }));
}

// The stored copy drops big attachment data. When the server copy replaces the page copy (refetch,
// merged save), keep what this page still holds in memory so retries and previews keep the media.
function keepLocalMedia(fresh: ChatSession, local?: ChatSession | null): ChatSession {
  if (!local?.messages?.length || !fresh.messages?.length) return fresh;
  const byId = new Map(local.messages.map((m) => [m.id, m]));
  let changed = false;
  const messages = fresh.messages.map((m) => {
    const l = byId.get(m.id);
    if (!l?.attachments?.length || !m.attachments?.length) return m;
    const own = new Map(l.attachments.map((a) => [a.id, a]));
    let touched = false;
    const attachments = m.attachments.map((a) => {
      const x = own.get(a.id);
      if (!x) return a;
      const extra = (!a.dataUrl && x.dataUrl) || (!a.base64 && x.base64) || (!a.extractedText && x.extractedText) || (!a.url && x.url);
      if (!extra) return a;
      touched = true;
      return { ...a, dataUrl: a.dataUrl || x.dataUrl, base64: a.base64 || x.base64, extractedText: a.extractedText || x.extractedText, url: a.url || x.url };
    });
    if (!touched) return m;
    changed = true;
    return { ...m, attachments };
  });
  return changed ? { ...fresh, messages } : fresh;
}

/** Result of an approval tap: delivered, no longer valid on the server, or not delivered. */
type ApprovalOutcome = 'ok' | 'expired' | 'error';

// A browser turn whose stream went silent this long (server heartbeats every 10 s) is treated as
// lost: the page lets go and follows the turn the server keeps running.
// ---------- 글래스 컨트롤 모양 (한 줄 = 한 size; 유리 버튼 사이 8px 이상) ----------
/** 평평한 판 위의 유리 버튼: 엷은 흰빛을 칠한 유리 (맑은 유리는 휠 것이 없어 회색 알약으로만 보임) */
const GLASS_QUIET = 'bg-[#262a36] text-slate-100';
/** Who gets the free room of the header first */
const HEADER_ORDER = ['persistent', 'think', 'web', 'plan', 'character', 'names', 'prompt', 'uncensored', 'photos', 'router'];
/** Web and thinking of a chat header: always in sight */
const HEADER_CHAT = 'contents lg:inline-flex lg:shrink-0 lg:order-3 lg:empty:hidden';
/** Buttons of a list row: always there for fingers; with a mouse they take room (from the title) only while pointed at or focused */
const ROW_ACTION =
  'inline-flex items-center justify-center min-h-6 rounded-lg overflow-hidden pointer-coarse:min-w-10 pointer-coarse:min-h-10 pointer-coarse:p-1 ' +
  'pointer-fine:w-0 pointer-fine:opacity-0 pointer-fine:group-hover:w-6 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:w-6 pointer-fine:focus-visible:opacity-100';
/** 아이콘만 있는 sm(32px) 유리 버튼 */
const GLASS_ICON_SM = 'w-8 !px-0';
/** 켜진 토글의 유리 색 (원래 칩의 색 그대로, 조금 더 진하게) */
const GLASS_ON = {
  indigo: 'bg-[#34377b] text-indigo-50',
  amber: 'bg-[#765013] text-amber-50',
  emerald: 'bg-[#0f5443] text-emerald-50',
  sky: 'bg-[#0e4c6d] text-sky-50',
  violet: 'bg-[#46327d] text-violet-50',
} as const;
/** 오른쪽 서랍 도구 모음에서 열린 패널 표시 (유리 몸 안의 옅은 알약) */
const GROUP_ITEM_ON = {
  indigo: 'bg-indigo-500/35 text-white',
  sky: 'bg-sky-500/35 text-white',
  emerald: 'bg-emerald-500/35 text-white',
  violet: 'bg-violet-500/35 text-white',
} as const;
/** 캐릭터 "없음" 을 메뉴 라디오 값으로 (빈 문자열 값 대신) */
const NO_CHARACTER = '__none__';

const STREAM_STALL_MS = 35_000;
const ACTIVE_SESSION_KEY = (m: string) => `venice.activeSession.${m}`;

function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```[^\n]*\n?/g, '').replace(/```$/g, ''))
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/^>\s?/gm, '')
    .trim();
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sessionToMarkdown(session: ChatSession): string {
  const lines: string[] = [
    `# ${session.title}`,
    `- Mode: ${session.mode}`,
    `- Model: ${session.model}`,
    `- Updated: ${session.updatedAt}`,
    '',
    '---',
    '',
  ];
  for (const m of session.messages) {
    lines.push(m.role === 'user' ? '## User' : '## Assistant');
    if (m.reasoning) {
      lines.push('<details><summary>Thinking</summary>\n\n' + m.reasoning + '\n\n</details>\n');
    }
    if (m.content) lines.push(m.content);
    lines.push('');
  }
  return lines.join('\n');
}

// Keep event props stable on completed messages while handlers use the current
// session, permissions and editor state, even after changing tabs.
function useMessageAction<Args extends unknown[], Result>(fn: (...args: Args) => Result) {
  const latest = useRef(fn);
  React.useLayoutEffect(() => { latest.current = fn; }, [fn]);
  return React.useCallback((...args: Args) => latest.current(...args), []);
}

export const ChatAgentView: React.FC<ChatAgentViewProps> = ({
  mode,
  textModels,
  characters,
  settings,
  onSettingsChange,
  onGalleryUpdated,
  incomingPayload,
  onConsumeIncoming,
  onSendToAudioTts,
  onSendToImagePrompt,
  onOpenHub,
  onOpenArena,
  onNotifyComplete,
}) => {
  const {
    openContextMenu,
    openMediaViewer,
    openMediaContextMenu,
    copyText,
    showToast,
    askInput,
    askConfirm,
  } = useContextMenu();
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  // Latest rendered copy, for work that finishes after an await (final saves)
  const sessionsRef = useRef<ChatSession[]>(sessions);
  sessionsRef.current = sessions;
  // Stored revision (shared contract C3) of every session as the server last reported it. Every save
  // sends it back, so the server can tell a stale page copy and merge instead of dropping other turns.
  const revsRef = useRef<Record<string, number>>({});
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const activeIdRef = useRef(activeSessionId);
  activeIdRef.current = activeSessionId;
  // Approval requests the server said it no longer knows (restart / expiry): shown as 만료됨
  const [expiredApprovals, setExpiredApprovals] = useState<ReadonlySet<string>>(() => new Set());
  // Assistant message whose error happened on this page just now (announced with role="alert")
  const [liveErrorId, setLiveErrorId] = useState<string | null>(null);
  // Daily budget (GET /api/analytics/budget, shared contract C4); null = no budget endpoint / not loaded
  const [budget, setBudget] = useState<BudgetStatus | null>(null);
  // Persistent limits the server applies when a session sets none (shared contract C6)
  const [persistentDefaults, setPersistentDefaults] = useState<PersistentDefaults>(PERSISTENT_DEFAULT_LIMITS);
  const [modelId, setModelId] = useState<string>(
    mode === 'agent' ? settings.defaultAgentModel : settings.defaultChatModel
  );
  const [workspacePath, setWorkspacePath] = useState<string>(settings.workspacePath);
  // Exactly one workspace folder; kept as a one-element list for code that walks folder roots
  const workspacePaths = useMemo(() => [workspacePath], [workspacePath]);
  const [permissionMode, setPermissionMode] = useState<PermissionMode>(settings.permissionMode || 'ask');

  // Chat Venice options
  const [uncensoredDirect, setUncensoredDirect] = useState<boolean>(!settings.includeVeniceSystemPrompt);
  const [draftWebSearch, setDraftWebSearch] = useState<PublicSettings['defaultWebSearch']>();
  const [webCitations, setWebCitations] = useState<boolean>(true);
  const [photoMode, setPhotoMode] = useState<'off' | 'auto' | 'local'>(() => {
    const pref = localStorage.getItem('venice.photoMode');
    return pref === 'local' || pref === 'off' ? pref : 'auto';
  });
  const [webScraping, setWebScraping] = useState<boolean>(false);
  const [reasoningEffort, setReasoningEffort] = useState<string>('');
  const [characterSlug, setCharacterSlug] = useState<string>('');
  const [activePromptId, setActivePromptId] = useState<string>(
    mode === 'agent'
      ? settings.activeAgentPromptId || 'frontier-agent-max'
      : settings.activeChatPromptId || 'ultra-quality'
  );
  const [systemPrompt, setSystemPrompt] = useState<string>(() => {
    const savedText = mode === 'agent' ? settings.agentSystemPrompt : settings.chatSystemPrompt;
    const presetId =
      mode === 'agent'
        ? settings.activeAgentPromptId || 'frontier-agent-max'
        : settings.activeChatPromptId || 'ultra-quality';
    const all = [...BUILTIN_PROMPT_PRESETS, ...(settings.customPrompts || [])];
    return resolvePresetText(presetId, savedText, all.find((p) => p.id === presetId)?.prompt || '');
  });
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [temperature, setTemperature] = useState<number>(() =>
    mode === 'chat' && activePromptId === 'ultra-quality' ? ULTRA_TEMPERATURE : 0.7);
  const [maxTokens, setMaxTokens] = useState<number>(0);
  const [showParams, setShowParams] = useState(false);

  // Composer state
  // Typed but not sent: kept per conversation
  const draftKey = draftKeyOf(activeSessionId, mode);
  const { input, setInput, attachments, setAttachments, insertDraft, carryDraft, carryTyped, clearSent, attachTo, putBack, forgetDraft } =
    useComposerDraft<Attachment>(draftKey);
  const [uploading, setUploading] = useState(false);
  const uploadsRef = useRef(0);
  const bgSendBusy = useRef(false);
  const [dragOver, setDragOver] = useState(false);
  const [showUrlModal, setShowUrlModal] = useState(false);
  const [videoUrlInput, setVideoUrlInput] = useState('');

  // Streaming state
  const [streaming, setStreaming] = useState(false);
  // The session the local stream belongs to: other sessions stay usable while it runs (parallel sessions)
  const [streamingSid, setStreamingSid] = useState<string | null>(null);
  useEffect(() => {
    if (!streaming) setStreamingSid(null);
  }, [streaming]);
  const localTurn = useRef<{runId:string; sessionId:string; stream:AbortController; handoff:AbortController} | null>(null);
  const [streamError, setStreamError] = useState('');
  const [activeBrowserAction, setActiveBrowserAction] = useState<string | null>(null);

  // Panels (responsive default: closed on mobile/tablet < 1024px)
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [leftOpen, setLeftOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [leftTab, setLeftTab] = useState<'sessions' | 'files'>(mode === 'agent' ? 'files' : 'sessions');
  const [rightOpen, setRightOpen] = useState(false);
  const [rightTab, setRightTab] = useState<
    'inspector' | 'terminal' | 'git' | 'browser' | 'canvas' | 'checkpoints' | 'processes'
  >('inspector');
  // Phone back button closes an open drawer
  useBackCloses(!isDesktop && (leftOpen || (rightOpen && (mode === 'agent' || rightTab === 'canvas'))), () => {
    setLeftOpen(false);
    setRightOpen(false);
  });
  // Keyboard open or a low window (phone on its side): the conversation gets the room
  const room = useScreenRoom();
  const cramped = !isDesktop && (room.keyboard || room.low);
  const [touchInput] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches);
  /** The less used session settings are folded behind one button. A desktop keeps them open if left open. */
  const [headerMore, setHeaderMore] = useState(() => {
    try {
      return window.innerWidth >= 1024 && localStorage.getItem('venice.headerMore') === '1';
    } catch {
      return false;
    }
  });
  const toggleHeaderMore = () => {
    const next = !headerMore;
    setHeaderMore(next);
    if (!isDesktop) return;
    try {
      localStorage.setItem('venice.headerMore', next ? '1' : '0');
    } catch {}
  };
  useEffect(() => {
    if (room.keyboard || !isDesktop) setHeaderMore(false);
  }, [room.keyboard, isDesktop]);
  const [planPeek, setPlanPeek] = useState<string | null>(null);
  const [planMode, setPlanMode] = useState(false);
  const promptForRequest = (planning: boolean) =>
    mode === 'agent' && activePromptId === 'frontier-agent-max'
      ? frontierPromptForRequest(systemPrompt, permissionMode, planning)
      : systemPrompt;
  const contextPrompt = promptForRequest(planMode);
  const [planCollapsed, setPlanCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('venice.planDock.collapsed') === '1';
    } catch {
      return false;
    }
  });
  const userAbortRef = useRef(false);
  const [smartRouter, setSmartRouter] = useState<boolean>(Boolean(settings.smartRouterEnabled));
  const [lastRouteNotice, setLastRouteNotice] = useState<string>('');
  const [agentNotice, setAgentNotice] = useState('');
  const [canvasArtifact, setCanvasArtifact] = useState<CanvasArtifact | null>(null);
  const [checkpointRefreshTick, setCheckpointRefreshTick] = useState(0);
  const [sessionSearch, setSessionSearch] = useState('');
  // Orchestration: collapsed parents in the session tree, ledger viewer, background send toggle
  const [collapsedTree, setCollapsedTree] = useState<Set<string>>(() => new Set());
  const [ledgerTarget, setLedgerTarget] = useState<ChatSession | 'all' | null>(null);
  const [bgMode, setBgMode] = useState(false);
  const [draftPersistent, setDraftPersistent] = useState(false);
  const [draftLimits, setDraftLimits] = useState<PersistentLimits>({});
  const steeringQueue = useRef(new Map<string, { text: string; attachments: Attachment[] }[]>());
  const localStreamingIdRef = useRef<string | null>(null);
  // runId of a turn whose stream broke while offline: the server is told once we are back
  const pendingDetachRef = useRef<string | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [autoVoiceTts, setAutoVoiceTts] = useState<boolean>(Boolean(settings.autoVoiceTts));
  const [compacting, setCompacting] = useState(false);
  // Context usage ring: server breakdown of the next request + live per-step API numbers during a run
  const [ctxEstimate, setCtxEstimate] = useState<ContextBreakdown | null>(null);
  const [ctxFallback, setCtxFallback] = useState(false);
  const [ctxLoading, setCtxLoading] = useState(false);
  const [ctxRefreshTick, setCtxRefreshTick] = useState(0);
  const [liveCtx, setLiveCtx] = useState<ContextRingLive | null>(null);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [paletteDismissedInput, setPaletteDismissedInput] = useState<string | null>(null);
  const [folderModalOpen, setFolderModalOpen] = useState(false);

  // Track desktop vs mobile/tablet breakpoints cleanly
  useEffect(() => {
    const onResize = () => {
      const nextDesktop = window.innerWidth >= 1024;
      setIsDesktop((prev) => {
        if (prev && !nextDesktop) {
          setLeftOpen(false);
        }
        return nextDesktop;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Workspace Explorer & Git (one folder)
  const [workspaceTrees, setWorkspaceTrees] = useState<Record<string, FileTreeNode[]>>({});
  const [workspaceGits, setWorkspaceGits] = useState<Record<string, GitStatusInfo>>({});
  const [collapsedRoots, setCollapsedRoots] = useState<Record<string, boolean>>({});
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [openFile, setOpenFile] = useState<{ workspace: string; path: string; content: string; dirty: boolean } | null>(null);
  const openFileRef = useRef(openFile);
  openFileRef.current = openFile;
  const [savingFile, setSavingFile] = useState(false);

  // A command (or just a folder) for the terminal panel, which takes it once it is on screen
  const [terminalRequest, setTerminalRequest] = useState<TerminalRequest | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastTimelineId = useRef<string | undefined>(undefined);
  const timelineRef = useRef<HTMLDivElement>(null);
  const timelineContentRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const programmaticScrollRef = useRef(false);
  const programmaticScrollTimerRef = useRef<number | undefined>(undefined);
  const touchStartYRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inspectorRef = useRef<HTMLTextAreaElement>(null);

  const lastModeRef = useRef<string | null>(null);
  const openedByPayload = useRef(false);
  /** Sessions deleted on this page: nothing that is still running may show or save them again */
  const deletedIds = useRef<Set<string>>(new Set());

  // Consume cross-studio incoming payloads (e.g. from right-click menus in other tabs)
  useEffect(() => {
    if (!incomingPayload) return;
    // The mode switch that comes with this payload must not pick another session over the one opened here
    const switching = lastModeRef.current !== mode;
    if (incomingPayload.newSession) {
      createNewSession();
      openedByPayload.current = switching;
    }
    if (incomingPayload.attachment || incomingPayload.prompt) {
      insertDraft({ text: incomingPayload.prompt, files: incomingPayload.attachment ? [incomingPayload.attachment] : undefined });
    }
    if (incomingPayload.prompt) {
      setTimeout(() => textareaRef.current?.focus(), 60);
    }
    // From a notification: open that session (fetching the list if it is not loaded yet) and/or a panel.
    if (incomingPayload.openSessionId) {
      const id = incomingPayload.openSessionId;
      const select = (session?: ChatSession) => {
        if (!session) return;
        setActiveSessionId(session.id);
        if (session.model) setModelId(session.model);
      };
      const target = sessions.find((s) => s.id === id);
      openedByPayload.current = switching;
      if (target) select(target);
      else
        api
          .getSessions()
          .then((list) => {
            adoptList(list);
            select(list.find((s) => s.id === id));
          })
          .catch(() => {});
    }
    if (incomingPayload.openPanel === 'browser') {
      setRightTab('browser');
      setRightOpen(true);
    }
    onConsumeIncoming?.();
  }, [incomingPayload?.id]);

  // ---------- Session revisions (shared contract C3) ----------
  const noteRev = (s?: Partial<ChatSession> | null) => {
    if (!s?.id || typeof s.rev !== 'number') return;
    const known = revsRef.current[s.id];
    if (known === undefined || s.rev > known) revsRef.current[s.id] = s.rev;
  };
  // A small write on its own route (settings) answers with the new revision only. It is taken over just when
  // nothing else was stored in between: otherwise the next save must still be merged, not overwrite that.
  const noteOwnWrite = (id: string, rev?: number) => {
    const known = revsRef.current[id];
    if (typeof rev !== 'number' || known === undefined || rev <= known) return;
    if (rev === known + 1) revsRef.current[id] = rev;
    else refetchSession(id);
  };
  // The stored list arrives. What was started here while it was on its way stays: conversations it does not
  // know yet, the one that is being answered, and copies that are not older than its own.
  const adoptList = (list: ChatSession[]) => {
    const mine = new Set(
      list.filter((s) => localStreamingIdRef.current === s.id || (revsRef.current[s.id] ?? -1) >= (s.rev ?? 0)).map((s) => s.id)
    );
    for (const s of list) noteRev(s);
    setSessions((prev) => {
      const here = new Map(prev.map((s) => [s.id, s]));
      const stored = new Set(list.map((s) => s.id));
      return [
        ...prev.filter((s) => !stored.has(s.id)),
        ...list.filter((s) => !deletedIds.current.has(s.id)).map((s) => (mine.has(s.id) && here.get(s.id)) || s),
      ];
    });
  };
  // The server's merged copy replaces the page's. Messages of this page's own turn (keepLocal), and
  // everything while this page streams the session, are newer here than in the stored copy: keep
  // those and add only what the server knew besides (another device's turns).
  const adoptServerCopy = (stored: ChatSession, keepLocal: readonly string[] = []) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== stored.id) return s;
        const streaming = localStreamingIdRef.current === stored.id;
        const own = new Set(keepLocal);
        // A stored copy that does not record where mid-turn messages arrived keeps the places shown here
        stored = keepSessionInputPlaces(stored, s);
        if (!streaming && own.size === 0) return keepLocalMedia(stored, s);
        const mine = (id: string) => streaming || own.has(id);
        const live = new Map(s.messages.map((m) => [m.id, m]));
        const messages = stored.messages.map((m) => (mine(m.id) ? live.get(m.id) ?? m : m));
        const seen = new Set(messages.map((m) => m.id));
        // A stored copy that was just compacted lacks the archived messages on purpose: only this turn's
        // own messages come back, never the archived ones (they used to reappear at the end)
        const compacted = (stored.memoryRev || 0) !== (s.memoryRev || 0) || stored.archive?.id !== s.archive?.id;
        for (const m of s.messages) if (!seen.has(m.id) && (compacted ? own.has(m.id) : mine(m.id))) messages.push(m);
        return keepLocalMedia({ ...stored, messages, plan: s.plan }, s);
      })
    );
  };
  /** Every session save goes through here: sends the known revision, keeps the answered one. */
  const persistSession = async (
    session: ChatSession,
    options?: { roll?: boolean; forkOf?: string; keepLocal?: readonly string[] }
  ): Promise<SaveSessionAnswer> => {
    const known = revsRef.current[session.id];
    // A copy taken before the page adopted newer content from the server (a dialog was open, a turn was
    // running) goes with its own revision: with the latest one the server would let it overwrite that content.
    const shown = sessionsRef.current.find((s) => s.id === session.id);
    const outdated = known !== undefined && shown?.rev !== undefined && shown.rev !== session.rev;
    const rev = outdated ? Math.min(session.rev ?? 0, known) : known ?? session.rev;
    const res = await api.saveSession(rev === undefined ? session : { ...session, rev }, {
      roll: options?.roll,
      forkOf: options?.forkOf,
    });
    const stored = res?.session;
    if (stored?.id) {
      // A later save of this page already answered with a newer revision: this answer is stale
      const latest = revsRef.current[stored.id];
      const stale = typeof stored.rev === 'number' && latest !== undefined && stored.rev < latest;
      noteRev(stored);
      if (res.merged && !stale) adoptServerCopy(stored, options?.keepLocal);
    }
    return res;
  };

  // Load sessions on mount and reopen the session that was open last (a reload or a mobile browser
  // that was killed in the background comes back to the same conversation, running turn included)
  useEffect(() => {
    api.getSessions().then((list) => {
      adoptList(list);
      // On a slow connection a conversation may have been started, or the mode changed, before the list came
      if (activeIdRef.current) return;
      const now = lastModeRef.current ?? mode;
      let last: ChatSession | undefined;
      try {
        const saved = localStorage.getItem(ACTIVE_SESSION_KEY(now));
        last = saved ? list.find((s) => s.id === saved && s.mode === now) : undefined;
      } catch {}
      if (last) {
        carryTyped();
        setActiveSessionId(last.id);
        if (last.model) setModelId(last.model);
      }
    }).catch(() => {});
    api.getPersistentDefaults().then(({ minutes, tokens, usd }) => setPersistentDefaults({ minutes, tokens, ...(usd ? { usd } : {}) }));
  }, []);

  // Background runtime: live status of every session, streaming snapshots of server-run turns,
  // and refreshes when the server (runtime / orchestration) changed a stored session.
  const refetchSession = (id: string) => {
    if (localStreamingIdRef.current === id) return; // the browser owns this session right now
    api
      .getSession(id)
      .then((fresh) => {
        if (!fresh || localStreamingIdRef.current === id || deletedIds.current.has(id)) return;
        // A save of this page answered with a newer revision meanwhile: this read is already stale
        const known = revsRef.current[id];
        if (typeof fresh.rev === 'number' && known !== undefined && fresh.rev < known) return;
        noteRev(fresh);
        setSessions((prev) =>
          prev.some((s) => s.id === id) ? prev.map((s) => (s.id === id ? keepLocalMedia(keepSessionInputPlaces(fresh, s), s) : s)) : [fresh, ...prev]
        );
      })
      .catch(() => {});
  };
  const refreshBudget = () => {
    api.getBudget().then(setBudget).catch(() => {});
  };
  // A clipped approval diff in a live snapshot is fetched in full once (the user must see what they approve)
  const fullApprovalFetched = useRef<Set<string>>(new Set());
  const { runtime, connected: runtimeConnected, ready: runtimeReady, refreshRuntime } = useSessionRuntime({
    onSnapshot: (e) => {
      if (localStreamingIdRef.current === e.sessionId) return;
      setSessions((prev) => prev.map((s) => (s.id === e.sessionId ? applyRuntimeSnapshot(s, e) : s)));
      const clipped = e.message?.tools?.find(
        (t) => t.status === 'approval' && t.approvalId && typeof t.diff === 'string' && /\n?…$/.test(t.diff)
      );
      if (clipped?.approvalId && !fullApprovalFetched.current.has(clipped.approvalId) && e.sessionId === activeSessionId) {
        fullApprovalFetched.current.add(clipped.approvalId);
        refetchSession(e.sessionId);
      }
    },
    onSessionSaved: refetchSession,
    onSessionCreated: (session) => {
      noteRev(session);
      setSessions((prev) => (prev.some((s) => s.id === session.id) ? prev : [session, ...prev]));
    },
    onReport: (e) => showToast(`"${e.name}" 진행 보고: ${e.text.slice(0, 80)}`, 'info'),
    // Back from the background / reconnected: events were missed, reload the open session
    onResync: () => {
      const lost = pendingDetachRef.current;
      if (lost) {
        api
          .detachRun(lost)
          .then(() => {
            if (pendingDetachRef.current === lost) pendingDetachRef.current = null;
          })
          .catch(() => {});
      }
      if (activeSessionId) refetchSession(activeSessionId);
      refreshBudget();
    },
  });

  // Opening a session shows the server's copy, not one this page kept from earlier (another device
  // may have added turns since). A session this page is streaming is skipped inside refetchSession.
  useEffect(() => {
    setLiveErrorId(null);
    if (activeSessionId) refetchSession(activeSessionId);
  }, [activeSessionId]);
  useEffect(() => {
    refreshBudget();
  }, []);


  // Sync workspacePath & permissionMode if updated in Settings
  useEffect(() => {
    if (settings.workspacePath && settings.workspacePath !== workspacePath) {
      setWorkspacePath(settings.workspacePath);
    }
    if (settings.permissionMode && settings.permissionMode !== permissionMode) {
      setPermissionMode(settings.permissionMode);
    }
    setAutoVoiceTts(Boolean(settings.autoVoiceTts));
    setSmartRouter(Boolean(settings.smartRouterEnabled));
  }, [settings.workspacePath, settings.permissionMode, settings.autoVoiceTts, settings.smartRouterEnabled]);

  // Sync default model, system prompt, & sidebar tab when switching Chat <-> Agent
  useEffect(() => {
    setLeftTab(mode === 'agent' ? 'files' : 'sessions');
    setStreamError('');
    const nextPresetId =
      mode === 'agent'
        ? settings.activeAgentPromptId || 'frontier-agent-max'
        : settings.activeChatPromptId || 'ultra-quality';
    const savedText = mode === 'agent' ? settings.agentSystemPrompt : settings.chatSystemPrompt;
    const all = [...BUILTIN_PROMPT_PRESETS, ...(settings.customPrompts || [])];
    setActivePromptId(nextPresetId);
    if (lastModeRef.current !== mode) setTemperature(mode === 'chat' && nextPresetId === 'ultra-quality' ? ULTRA_TEMPERATURE : 0.7);
    setSystemPrompt(resolvePresetText(nextPresetId, savedText, all.find((p) => p.id === nextPresetId)?.prompt || ''));

    lastModeRef.current = mode;
    const opened = openedByPayload.current;
    openedByPayload.current = false;
    const filtered = sessions.filter((s) => s.mode === mode);
    if (opened) {
      // The session was chosen by what opened this mode
    } else if (filtered.length > 0 && (!activeSessionId || !filtered.some((s) => s.id === activeSessionId))) {
      // Back to the conversation that was open in this mode, else the latest one
      let saved: string | null = null;
      try { saved = localStorage.getItem(ACTIVE_SESSION_KEY(mode)); } catch {}
      const next = filtered.find((s) => s.id === saved) ?? filtered[0];
      setActiveSessionId(next.id);
      if (next.model) setModelId(next.model);
    } else if (filtered.length === 0) {
      setActiveSessionId(null);
      setModelId(mode === 'agent' ? settings.defaultAgentModel : settings.defaultChatModel);
    }
  }, [mode]);

  // Ensure valid selected model once models load
  useEffect(() => {
    if (textModels.length === 0) return;
    if (!textModels.some((m) => m.id === modelId)) {
      const preferred =
        mode === 'agent'
          ? textModels.find((m) => m.id === 'gemini-4-neon') ||
            textModels.find((m) => m.model_spec?.capabilities?.supportsFunctionCalling)
          : textModels.find((m) => m.id === settings.defaultChatModel)
            || textModels.find((m) => m.id === 'deepseek-v4-1-flash-1214-unrestricted')
            || textModels.find((m) => m.id.includes('uncensored')) || textModels[0];
      if (preferred) setModelId(preferred.id);
    }
  }, [textModels, mode, modelId]);

  const activeModel = useMemo(
    () => textModels.find((m) => m.id === modelId) || textModels[0],
    [textModels, modelId]
  );
  const modelCaps = activeModel?.model_spec?.capabilities || {};


  // Load the workspace tree & git status in Agent mode
  const refreshSingleWorkspace = async (wp: string) => {
    if (!wp) return;
    try {
      const [treeRes, gitRes] = await Promise.all([
        api.getTree(wp, '.', 2),
        api.getGitStatus(wp),
      ]);
      setWorkspaceTrees((prev) => ({ ...prev, [wp]: treeRes.tree }));
      setWorkspaceGits((prev) => ({ ...prev, [wp]: gitRes }));
    } catch {}
  };

  const refreshAllWorkspaces = async (paths = workspacePaths) => {
    const list = paths.filter(Boolean);
    if (list.length === 0) return;
    await Promise.all(list.map((wp) => refreshSingleWorkspace(wp)));
  };

  useEffect(() => {
    if (mode === 'agent' && workspacePaths.length > 0) {
      refreshAllWorkspaces(workspacePaths);
    }
  }, [mode, workspacePaths.join('|')]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || null,
    [sessions, activeSessionId]
  );
  // The local stream belongs to the session on screen (a stream in another session doesn't lock this one)
  const streamingHere = streaming && streamingSid === (activeSession?.id ?? null);
  const webSearch = (activeSession ? activeSession.webSearch : draftWebSearch) ?? settings.defaultWebSearch ?? 'on';
  const effectivePhotoMode = webSearch === 'off' && photoMode === 'auto' ? 'local' : photoMode;
  // ---------- next-message suggestion (faded in the empty box; Tab or ">" types it in, never sends) ----------
  // One per session and last reply (key "sessionId:messageId"), so another session's suggestion never replaces it
  const [suggestions, setSuggestions] = useState<Record<string, { text: string; model?: string }>>({});
  const suggestRequested = useRef<Set<string>>(new Set());
  const lastMessage = activeSession?.messages[activeSession.messages.length - 1];
  const suggestKey =
    activeSession && lastMessage?.role === 'assistant' && String(lastMessage.content || '').trim() &&
    !streamingHere && !isRuntimeActive(runtime[activeSession.id]) && settings.suggestEnabled !== false
      ? `${activeSession.id}:${lastMessage.id}`
      : '';
  useEffect(() => {
    if (!suggestKey || suggestions[suggestKey] || suggestRequested.current.has(suggestKey)) return;
    const [sid, lastId] = [suggestKey.slice(0, suggestKey.indexOf(':')), suggestKey.slice(suggestKey.indexOf(':') + 1)];
    suggestRequested.current.add(suggestKey);
    let cancelled = false;
    let finished = false;
    (async () => {
      // The page's final save may still be on its way: the server answers "pending" until it has the message
      for (let attempt = 0; attempt < 4 && !cancelled; attempt++) {
        try {
          const r = await api.suggestNext(sid, lastId);
          if (cancelled) return;
          if (r.pending) { await new Promise((res) => setTimeout(res, 1500)); continue; }
          finished = true;
          if (r.suggestion) {
            setSuggestions((prev) => {
              const next = { ...prev, [suggestKey]: { text: r.suggestion, model: r.model } };
              const keys = Object.keys(next);
              for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete next[k];
              return next;
            });
          }
          return;
        } catch {
          // Server unreachable: ask again the next time this session is shown
          suggestRequested.current.delete(suggestKey);
          finished = true;
          return;
        }
      }
      finished = true;
    })();
    return () => {
      cancelled = true;
      // Asked again when this session is opened again (the server keeps its answer)
      if (!finished) suggestRequested.current.delete(suggestKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestKey]);
  // Formatted typing (lists, numbers, code, JSON): replace just the edited range so Ctrl+Z still works
  const [composerCaret, setComposerCaret] = useState(0);
  const applyComposerEdit = (edit: Edit) => {
    const t = textareaRef.current;
    if (!t) return;
    const before = t.value;
    const expected = applyEdit(before, edit);
    t.focus();
    t.setSelectionRange(edit.from, edit.to);
    let ok = false;
    try {
      ok = edit.insert ? document.execCommand('insertText', false, edit.insert) : edit.from === edit.to || document.execCommand('delete');
    } catch {
      ok = false;
    }
    if (!ok || t.value !== expected) setInput(expected);
    const place = () => {
      const el = textareaRef.current;
      if (el) el.setSelectionRange(edit.caret, edit.caretEnd ?? edit.caret);
      setComposerCaret(edit.caret);
    };
    if (ok && t.value === expected) place();
    else requestAnimationFrame(() => requestAnimationFrame(place));
  };
  const composerMode = formatMode(input, Math.min(composerCaret, input.length));

  /**
   * Saves a per-session setting on its own route, also while a turn runs (a whole-session save then
   * would race the turn). A server from before that route falls back to the whole-session save.
   */
  const saveSessionPref = async (session: ChatSession, prefs: { reasoningEffort?: string; webSearch?: ChatSession['webSearch']; autoCompactTokens?: number | null }, what: string) => {
    try {
      noteOwnWrite(session.id, (await api.saveSessionPrefs(session.id, prefs)).rev);
    } catch (err: any) {
      // An older server without the route, or a session the server has not stored yet: whole-session save
      if (/404|not found|Cannot POST|찾을 수 없/i.test(String(err?.message || err)) && !streamingHere && !isRuntimeActive(runtime[session.id])) {
        await persistSession({ ...session, ...prefs, autoCompactTokens: prefs.autoCompactTokens === undefined ? session.autoCompactTokens : prefs.autoCompactTokens ?? undefined }).catch(() => showToast(`이 세션의 ${what} 설정을 저장하지 못했습니다.`, 'error'));
        return;
      }
      showToast(`이 세션의 ${what} 설정을 저장하지 못했습니다.`, 'error');
    }
  };
  /**
   * This session's automatic compaction threshold (token menu, "/compact 700000"): tokens, 0 = off, null =
   * the default (settings, else the model's usable limit). Only between turns: the server refuses it during one.
   */
  const setCompactThreshold = async (threshold: number | null): Promise<boolean> => {
    if (!activeSession) { showToast('세션을 먼저 시작한 뒤 자동 압축 기준을 정할 수 있어요.', 'error'); return false; }
    if (streamingHere || isRuntimeActive(runtime[activeSession.id])) {
      showToast('대화가 끝난 뒤 자동 압축 기준을 바꿀 수 있어요.', 'error');
      return false;
    }
    const before = activeSession.autoCompactTokens;
    const put = (v: number | null | undefined) => setSessions((prev) => prev.map((s) => {
      if (s.id !== activeSession.id) return s;
      const next = { ...s };
      if (v === null || v === undefined) delete next.autoCompactTokens;
      else next.autoCompactTokens = v;
      return next;
    }));
    put(threshold);
    try {
      noteOwnWrite(activeSession.id, (await api.saveSessionPrefs(activeSession.id, { autoCompactTokens: threshold })).rev);
    } catch (err: any) {
      put(before);
      showToast(String(err?.message || err).includes('대화가 끝난 뒤') ? '대화가 끝난 뒤 자동 압축 기준을 바꿀 수 있어요.' : '자동 압축 기준을 저장하지 못했어요.', 'error');
      return false;
    }
    const window = activeModel?.model_spec?.availableContextTokens || 0;
    const usable = usableContext(window);
    const applied = effectiveCompactThreshold(threshold, settings.autoCompactTokens, window);
    showToast(
      threshold === 0 ? '이 세션은 자동 압축을 하지 않아요. 직접 /compact 할 때만 압축해요.'
        : applied > 0 ? `이 세션은 문맥이 ${tokenLabel(applied)} 토큰에 닿으면 턴이 끝날 때 자동으로 압축해요${
            threshold !== null && usable > 0 && threshold > usable ? ' (모델 상한에 맞춤)' : threshold === null ? ' (기본값)' : ''}.`
        : '이 세션은 자동 압축 기준을 기본값으로 따라요.',
      'success'
    );
    return true;
  };
  const setWebSearch = (value: PublicSettings['defaultWebSearch']) => {
    if (!activeSession) { setDraftWebSearch(value); return; }
    setSessions(prev => prev.map(s => s.id === activeSession.id ? { ...s, webSearch: value } : s));
    void saveSessionPref(activeSession, { webSearch: value }, '웹 검색');
  };

  // Think (reasoning effort) belongs to each session: opening a session restores its own choice.
  // A new chat, or a model that does not offer the stored value, starts at the model's default.
  useEffect(() => {
    const options = modelCaps.supportsReasoningEffort ? modelCaps.reasoningEffortOptions || [] : [];
    if (!options.length) { setReasoningEffort(''); return; }
    const stored = activeSession?.reasoningEffort;
    setReasoningEffort(stored && options.includes(stored) ? stored : modelCaps.defaultReasoningEffort || options[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession?.id, activeModel?.id]);
  const chooseReasoningEffort = (value: string) => {
    setReasoningEffort(value);
    if (!activeSession) return;
    setSessions(prev => prev.map(s => s.id === activeSession.id ? { ...s, reasoningEffort: value } : s));
    void saveSessionPref(activeSession, { reasoningEffort: value }, 'Think');
  };

  // Remember the open session per mode (restored on the next load)
  useEffect(() => {
    if (!activeSession || activeSession.mode !== mode) return;
    try {
      localStorage.setItem(ACTIVE_SESSION_KEY(mode), activeSession.id);
    } catch {}
  }, [activeSession?.id, mode]);

  // A session is bound to the one folder it was created in (its files and memory live there):
  // opening it opens that folder.
  useEffect(() => {
    if (mode !== 'agent' || !activeSession?.workspacePath) return;
    if (normalizeWsKey(activeSession.workspacePath) === normalizeWsKey(workspacePath)) return;
    const target = activeSession.workspacePath;
    changeWorkspaceFolder(target).then((ok) => {
      if (ok) showToast(`이 세션의 작업 폴더 "${wsBasename(target)}"(으)로 전환했습니다.`, 'info');
    });
  }, [activeSession?.id, mode]);

  // Live task plan belongs to the session: switching sessions shows that session's plan (or none).
  const activePlan: AgentPlanState | null = mode === 'agent' ? activeSession?.plan || null : null;
  const agentRunning = mode === 'agent' && (streamingHere || runtime[activeSession?.id || '']?.status === 'running');
  const persistentMode = mode === 'agent' && (activeSession ? activeSession.persistentMode === true : draftPersistent);
  // Limits set on this session (or the draft); empty fields fall back to the server defaults
  const persistentLimits = (activeSession ? activeSession.persistentLimits : draftLimits) || {};
  // What a run gets and what requests carry: never "no limits" (shared contract C6)
  const runLimits = effectivePersistentLimits(persistentLimits, persistentDefaults);
  const livePersistent = mode === 'agent' && activeSession ? runtime[activeSession.id]?.persistent : undefined;
  const turnInput = agentRunning && activeSession ? runtime[activeSession.id]?.turnInput : undefined;
  // The faded suggestion shows only in an empty, idle box (suggestion state is kept above)
  const currentSuggestion = suggestKey ? suggestions[suggestKey] : undefined;
  const suggestionText =
    currentSuggestion && !input && attachments.length === 0 && !turnInput && !compacting ? currentSuggestion.text : '';
  const acceptSuggestion = () => {
    if (!suggestionText) return;
    setInput(suggestionText);
    requestAnimationFrame(() => {
      const t = textareaRef.current;
      if (!t) return;
      t.focus();
      t.setSelectionRange(suggestionText.length, suggestionText.length);
    });
  };
  const pendingInputs = turnInput?.pending ?? [];
  // Messages that wait for their own turn, behind the running one or for a free slot
  const waitingTurns = (activeSession && runtime[activeSession.id]?.waiting) || [];
  const draftReady = Boolean(input.trim() || attachments.length);
  const canSteer = Boolean(turnInput || livePersistent);
  const deliveryHint = turnInput?.stage === 'approval' ? '승인 카드에서 선택한 뒤 새 지시를 확인합니다'
    : turnInput?.stage === 'question' ? '질문 카드에 답하면 새 지시를 확인합니다'
    : turnInput?.stage === 'tool' ? '진행 중인 작업을 마친 뒤 반영합니다'
    : '현재 작업을 이어가며 순서대로 반영합니다';
  const saveLimits = (value: PersistentLimits) => {
    if (!activeSession) { setDraftLimits(value); return; }
    const updated = { ...activeSession, persistentLimits: value };
    setSessions(prev => prev.map(s => s.id === updated.id ? updated : s));
    persistSession(updated).catch(() => showToast('실행 한도를 저장하지 못했습니다.', 'error'));
  };
  const togglePersistent = () => {
    const next = !persistentMode;
    if (activeSession) {
      const updated = { ...activeSession, persistentMode: next };
      setSessions((prev) => prev.map((s) => s.id === updated.id ? { ...s, persistentMode: next } : s));
      persistSession(updated).catch(() => showToast('이 세션의 Persistent 설정을 저장하지 못했습니다.', 'error'));
    } else {
      setDraftPersistent(next);
    }
    showToast(next
      ? 'Persistent 켜짐 · 한도 없이(무제한) 계획을 검증할 때까지 자동으로 이어갑니다. 추가 호출 비용이 발생할 수 있습니다.'
      : 'Persistent 꺼짐 · 일반 에이전트 모드로 돌아갑니다.', 'info');
  };
  const setSessionPlan = (sessionId: string, plan: AgentPlanState | null, persist = false) => {
    setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, plan } : s)));
    if (persist) {
      const target = sessionsRef.current.find((s) => s.id === sessionId);
      if (target) persistSession({ ...target, plan }).catch(() => {});
    }
  };
  const headerFlags = [
    ...(mode === 'agent' && planMode ? [{ key: 'plan', label: 'Plan', dot: 'bg-amber-400', text: 'text-amber-300' }] : []),
    ...(mode === 'agent' && persistentMode ? [{ key: 'persistent', label: 'Persistent', dot: 'bg-emerald-400', text: 'text-emerald-300' }] : []),
    ...(mode === 'agent' && Object.entries(runtime).some(([id, r]) => id !== activeSession?.id && isRuntimeActive(r))
      ? [{ key: 'running', label: '백그라운드 실행 중', dot: 'bg-sky-400', text: 'text-sky-300' }] : []),
  ];
  const headerSummary = mode !== 'agent' ? [] : [
    ...(modelCaps.supportsWebSearch ? [{ key: 'web', label: `Web ${webSearch}` }] : []),
    ...(modelCaps.supportsReasoningEffort && reasoningEffort ? [{ key: 'think', label: reasoningEffort }] : []),
  ];
  // Little room, or a finished plan on a phone: the plan is one line until it is opened
  const planDone = !!activePlan && planIsFinished(activePlan);
  const planFolds = cramped || (!isDesktop && planDone);
  const planPeekKey = `${activeSession?.id}:${cramped}`;
  const togglePlanCollapsed = () =>
    setPlanCollapsed((v) => {
      try {
        localStorage.setItem('venice.planDock.collapsed', v ? '0' : '1');
      } catch {}
      return !v;
    });

  // Price of the model that produced a message: the smart router may answer each turn with another
  // model, so a turn is billed at message.model / usage.model, not at the model selected right now.
  const pricingById = useMemo(() => {
    const map = new Map<string, NonNullable<NonNullable<VeniceModel['model_spec']>['pricing']>>();
    for (const m of textModels) if (m.model_spec?.pricing) map.set(m.id, m.model_spec.pricing);
    return map;
  }, [textModels]);
  const messageModelOf = (m: ChatMessage) => m.model || m.usage?.model || activeSession?.model || modelId;

  // Real-time Session Token & Estimated Cost Meter
  const {reviewContext,reviewMemory} = useMemo(() => {
    let memory: ChatMessage['reviewMemory'];
    if (mode !== 'agent') return {reviewContext:null,reviewMemory:memory};
    const messages = activeSession?.messages || [];
    for (let i=messages.length-1; i>=0; i--) {
      const current=messages[i].reviewMemory;
      if(memory && current && current.key!==memory.key) break;
      memory ??= current;
      const tools = messages[i].tools || [];
      for (let j=tools.length-1; j>=0; j--) {
        const tool = tools[j];
        if(tool.name!=='update_plan')continue;
        const ctx = tool.meta?.reviewContext;
        const snapshot: ChatMessage['reviewMemory']=tool.meta?.reviewMemory ?? ctx?.memory;
        if(memory && snapshot && memory.key!==snapshot.key)return {reviewContext:null,reviewMemory:memory};
        if(snapshot && (!memory || snapshot.sequence>memory.sequence))memory=snapshot;
        if(ctx && Number.isFinite(ctx.input) && (!memory || ctx.memory?.key===memory.key))
          return {reviewContext:{...ctx,running:tool.status==='running' && ctx.running},reviewMemory:memory};
      }
    }
    return {reviewContext:null,reviewMemory:memory};
  }, [activeSession?.messages, mode]);
  const sessionMetrics = useMemo(() => {
    const msgs = activeSession?.messages || [];
    const archived = activeSession?.archive?.usage;
    let promptTokens = archived?.prompt_tokens||0;
    let completionTokens = archived?.completion_tokens||0;
    let totalTokens = archived?.total_tokens||0;
    let lastPromptTokens = 0;
    let estimatedUsd: number | null = null;
    const models = new Set<string>();
    const bill = (model: string, prompt: number, completion: number) => {
      const price = pricingById.get(model);
      if (!price || (price.input?.usd === undefined && price.output?.usd === undefined)) return;
      models.add(model);
      estimatedUsd = (estimatedUsd ?? 0) + (prompt / 1_000_000) * (price.input?.usd || 0) + (completion / 1_000_000) * (price.output?.usd || 0);
    };
    // Archived turns kept no per-message model: the session's model is the best record of them
    if (archived) bill(archived.model || activeSession?.model || modelId, archived.prompt_tokens || 0, archived.completion_tokens || 0);
    // Compaction summaries are spent money too: in the total, and shown on their own
    let compactTokens = 0;
    let compactUsd: number | null = null;
    for (const [model, u] of Object.entries(activeSession?.compactUsage?.byModel || {})) {
      promptTokens += u.prompt_tokens || 0;
      completionTokens += u.completion_tokens || 0;
      totalTokens += u.total_tokens || 0;
      compactTokens += u.total_tokens || 0;
      // estimatedUsd changes inside bill(): read it through a cast, not the narrowed local type
      const before = estimatedUsd as number | null;
      bill(model, u.prompt_tokens || 0, u.completion_tokens || 0);
      const after = estimatedUsd as number | null;
      if (after !== before) compactUsd = (compactUsd ?? 0) + ((after ?? 0) - (before ?? 0));
    }
    let lastUsageIndex = -1;
    msgs.forEach((m, i) => { if (m.usage) lastUsageIndex = i; });
    for (const m of msgs) {
      if (m.usage) {
        promptTokens += m.usage.prompt_tokens || 0;
        completionTokens += m.usage.completion_tokens || 0;
        totalTokens += m.usage.total_tokens || (m.usage.prompt_tokens || 0) + (m.usage.completion_tokens || 0);
        // prompt_tokens is summed over agent steps; last_prompt_tokens is the real window occupancy
        const occ = m.usage.last_prompt_tokens || m.usage.prompt_tokens;
        if (occ) lastPromptTokens = occ;
        bill(messageModelOf(m), m.usage.prompt_tokens || 0, m.usage.completion_tokens || 0);
      }
    }
    // One model throughout: show its unit price; several: the total is a sum over their own prices
    const single = models.size === 1 ? pricingById.get([...models][0]) : undefined;
    const priceIn = models.size > 1 ? undefined : single?.input?.usd ?? activeModel?.model_spec?.pricing?.input?.usd;
    const priceOut = models.size > 1 ? undefined : single?.output?.usd ?? activeModel?.model_spec?.pricing?.output?.usd;
    const ctxLimit = activeModel?.model_spec?.availableContextTokens || 0;
    // After /compact and before the next request, the last measured request still holds the old history:
    // show the estimate of the next request instead (it includes the archive summary and work state).
    const compactAt = activeSession?.archive?.lastId ? msgs.findIndex((m) => m.id === activeSession.archive?.lastId) : -1;
    const afterCompact = compactAt >= 0 && lastUsageIndex <= compactAt && !streaming && (ctxEstimate?.estimatedTotal || 0) > 0;
    const beforeCompactTokens = afterCompact ? lastPromptTokens : 0;
    if (afterCompact) lastPromptTokens = ctxEstimate!.estimatedTotal;
    const ctxPercent = ctxLimit > 0 && lastPromptTokens > 0 ? Math.min(100, Math.round((lastPromptTokens / ctxLimit) * 100)) : 0;
    return {
      afterCompact,
      beforeCompactTokens,
      compactTokens,
      compactUsd: compactUsd as number | null,
      promptTokens,
      completionTokens,
      totalTokens,
      lastPromptTokens,
      estimatedUsd: estimatedUsd as number | null,
      ctxLimit,
      ctxPercent,
      priceIn,
      priceOut,
      modelCount: models.size,
    };
  }, [activeSession, activeModel, pricingById, modelId, ctxEstimate, streaming]);

  // ---------- Context usage ring data ----------
  const ctxHistoryKey = useMemo(() => {
    const msgs = activeSession?.messages || [];
    const last = msgs[msgs.length - 1];
    // The archive id too: an automatic compaction re-measures at once (the open panel shrinks smoothly)
    return `${activeSession?.id || 'none'}:${msgs.length}:${last?.id || ''}:${last?.content?.length || 0}:${activeSession?.archive?.id || ''}:${activeSession?.archive?.brief?.at || ''}`;
  }, [activeSession]);

  useEffect(() => {
    if (streaming) return;
    const ac = new AbortController();
    const history = (activeSession?.messages || [])
      .map(m=>({id:m.id,role:m.role,content:m.content,directives:m.directives,toolTrace:m.role==='assistant'?toolTraceOf(m.tools):undefined}));
    // Client-only fallback (no system runtime / tools / memory) when the server endpoint is unavailable
    const clientFallback = (): ContextBreakdown => {
      let userT = 0;
      let asstT = 0;
      let uN = 0;
      let aN = 0;
      for (const m of history) {
        const t = estimateTokens(m.content || '');
        if (m.role === 'user') {
          userT += t;
          uN++;
        } else {
          asstT += t;
          aN++;
        }
      }
      const cats: ContextBreakdown['categories'] = [];
      const pt = contextPrompt.trim() ? estimateTokens(contextPrompt.trim()) : 0;
      if (pt > 0) cats.push({ key: 'preset', label: '프롬프트 프리셋', tokens: pt, items: [] });
      cats.push({
        key: 'messages',
        label: '메시지',
        tokens: userT + asstT,
        items: [
          { label: `사용자 메시지 (${uN})`, tokens: userT },
          { label: `어시스턴트 응답 (${aN})`, tokens: asstT },
        ],
      });
      return { version: 1, mode, estimator: 'client-fallback', categories: cats, estimatedTotal: pt + userT + asstT };
    };
    const timer = window.setTimeout(async () => {
      setCtxLoading(true);
      try {
        const res = await api.estimateContext(
          {
            mode,
            messages: history,sessionId:activeSession?.id,maxTokens:maxTokens>0?maxTokens:undefined,
            systemPrompt: contextPrompt || undefined,
            workspacePath: mode === 'agent' ? activeSession?.workspacePath || workspacePath : undefined,
            workspacePaths: mode === 'agent' ? [activeSession?.workspacePath || workspacePath] : undefined,
            planMode: mode === 'agent' && planMode,
            persistentMode: persistentMode && !planMode,
            modelCapabilities: {...modelCaps,availableContextTokens:activeModel?.model_spec?.availableContextTokens},
            currentPlan: mode === 'agent' && planHasUnfinished(activePlan) ? activePlan : undefined,
          },
          ac.signal
        );
        if (!ac.signal.aborted && res && Array.isArray(res.categories)) {
          setCtxEstimate(res);
          setCtxFallback(false);
        }
      } catch {
        if (!ac.signal.aborted) {
          setCtxEstimate(clientFallback());
          setCtxFallback(true);
        }
      } finally {
        if (!ac.signal.aborted) setCtxLoading(false);
      }
    }, 350);
    return () => {
      ac.abort();
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ctxHistoryKey,
    streaming,
    mode,
    contextPrompt,
    workspacePath,
    workspacePaths.join('|'),
    planMode,
    persistentMode,
    modelCaps.supportsFunctionCalling,
    modelCaps.supportsVision,
    ctxRefreshTick, maxTokens, activeModel?.model_spec?.availableContextTokens,
    activePlan?.updatedAt,
  ]);

  // Pending composer content (not yet sent), estimated client-side so typing stays instant
  const composerCtx = useMemo(() => {
    let tokens = estimateTokens(input);
    let media = 0;
    for (const a of attachments) {
      if (a.extractedText) tokens += estimateTokens(a.extractedText) + 12;
      else if (a.kind === 'image' || a.kind === 'video' || a.kind === 'audio' || a.dataUrl) media++;
    }
    return { tokens: tokens + media * 1000, media };
  }, [input, attachments]);

  // Calibration (estimate vs API-measured first step) and last-turn measurements from the latest reply
  // A turn running on another device or on the server: its measured context, from the live snapshot,
  // so every device shows the same "이번 턴 도구 결과 (실측)"
  const remoteLiveCtx: ContextRingLive | null = (() => {
    if (streamingHere || !activeSession || !isRuntimeActive(runtime[activeSession.id])) return null;
    const lc = [...activeSession.messages].reverse().find((m) => m.role === 'assistant')?.liveContext;
    return lc && lc.lastStep > 0 ? { breakdown: null, firstStep: lc.firstStep, lastStep: lc.lastStep, steps: lc.steps } : null;
  })();
  const ctxMeasured = useMemo(() => {
    const msgs = activeSession?.messages || [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const u = msgs[i].usage;
      if (msgs[i].role !== 'assistant' || !u) continue;
      if (!u.first_prompt_tokens) return { calibration: null, lastTurn: null };
      return {
        calibration:
          u.estimated_prompt_tokens && u.estimated_prompt_tokens > 0
            ? { estimated: u.estimated_prompt_tokens, actual: u.first_prompt_tokens }
            : null,
        lastTurn: {
          steps: u.steps || 1,
          first: u.first_prompt_tokens,
          last: u.last_prompt_tokens || u.first_prompt_tokens,
          peak: u.peak_prompt_tokens || u.last_prompt_tokens || u.first_prompt_tokens,
          billedPrompt: u.prompt_tokens || 0,
        },
      };
    }
    return { calibration: null, lastTurn: null };
  }, [activeSession]);

  // Ctrl+K search conversations · Ctrl+Shift+O new one · Ctrl+\ sidebar. Only while this screen is the one shown.
  const shortcutRef = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcutRef.current = (e) => {
    if (e.defaultPrevented || e.isComposing || e.altKey || !(e.ctrlKey || e.metaKey) || !timelineRef.current?.offsetParent) return;
    const search = !e.shiftKey && e.code === 'KeyK';
    const fresh = e.shiftKey && e.code === 'KeyO';
    const sidebar = !e.shiftKey && (e.code === 'Backslash' || e.code === 'IntlBackslash');
    if (!search && !fresh && !sidebar) return;
    e.preventDefault();
    // A dialog waits for its answer first
    if (document.querySelector('[role="alertdialog"], [role="dialog"][aria-modal="true"]')) return;
    if (sidebar) setLeftOpen((v) => !v);
    else if (search) {
      setLeftOpen(true);
      setLeftTab('sessions');
      window.setTimeout(() => {
        const field = document.querySelector<HTMLInputElement>('input[aria-label="세션 검색"]');
        field?.focus();
        field?.select();
      }, 60);
    } else {
      createNewSession();
      window.setTimeout(() => textareaRef.current?.focus(), 60);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => shortcutRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const totalModeSessions = useMemo(
    () => sessions.filter((s) => s.mode === mode).length,
    [sessions, mode]
  );

  const visibleSessions = useMemo(() => {
    // Last used first, so the periods in the list follow each other
    const byMode = sessions
      .filter((s) => s.mode === mode)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return byMode;
    return byMode.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.model.toLowerCase().includes(q) ||
        s.messages.some((m) => m.content?.toLowerCase().includes(q))
    );
  }, [sessions, mode, sessionSearch]);

  // Parent -> children tree (flat while searching so every match is visible)
  const sessionTreeRows = useMemo(
    () => buildSessionTree(visibleSessions, collapsedTree, Boolean(sessionSearch.trim())),
    [visibleSessions, collapsedTree, sessionSearch]
  );

  const lastAssistantText = useMemo(() => {
    const msgs = activeSession?.messages || [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'assistant' && msgs[i].content?.trim()) {
        return msgs[i].content;
      }
    }
    return '';
  }, [activeSession?.messages]);

  // Flatten loaded workspace files for @ mention autocomplete
  const flatWorkspaceFiles = useMemo(() => {
    const list: Array<{ workspace: string; path: string; name: string }> = [];
    const walk = (ws: string, nodes: FileTreeNode[]) => {
      for (const n of nodes) {
        if (n.type === 'file') {
          list.push({ workspace: ws, path: n.path, name: n.name });
        } else if (n.children) {
          walk(ws, n.children);
        }
        if (list.length >= 250) return;
      }
    };
    for (const ws of workspacePaths) {
      walk(ws, workspaceTrees[ws] || []);
    }
    return list;
  }, [workspacePaths, workspaceTrees]);

  // @ Mentions & / Slash Commands autocomplete options
  const paletteOptions = useMemo<PaletteOption[]>(() => {
    if (paletteDismissedInput === input) return [];
    const trimmedStart = input.trimStart();
    if (trimmedStart.startsWith('/') && !trimmedStart.includes('\n') && !trimmedStart.includes(' ')) {
      const q = trimmedStart.slice(1).toLowerCase();
      return SLASH_COMMANDS.filter(
        (cmd) => cmd.label.toLowerCase().includes(q) || cmd.subtitle.toLowerCase().includes(q)
      );
    }
    const atMatch = input.match(/(?:^|\s)@([^\s@]*)$/);
    if (atMatch) {
      const q = (atMatch[1] || '').toLowerCase();
      const specials = SPECIAL_MENTIONS.filter(
        (s) => !q || s.label.toLowerCase().includes(q) || s.subtitle.toLowerCase().includes(q)
      );
      const fileOpts: PaletteOption[] =
        mode === 'agent'
          ? flatWorkspaceFiles
              .filter(
                (f) => !q || f.path.toLowerCase().includes(q) || f.name.toLowerCase().includes(q)
              )
              .slice(0, 10)
              .map((f) => ({
                id: `file:${f.workspace}:${f.path}`,
                trigger: '@' as const,
                label: `@${workspacePaths.length > 1 ? `${wsBasename(f.workspace)}/${f.path}` : f.path}`,
                subtitle: `${wsBasename(f.workspace)} 워크스페이스 파일 첨부`,
                kind: 'file' as const,
                workspace: f.workspace,
                path: f.path,
              }))
          : [];
      return [...specials, ...fileOpts].slice(0, 12);
    }
    return [];
  }, [input, paletteDismissedInput, mode, flatWorkspaceFiles, workspacePaths.length]);

  useEffect(() => {
    setPaletteIndex(0);
  }, [input, paletteOptions.length]);

  const isNearBottom = useCallback((pane: HTMLDivElement) => {
    return pane.scrollHeight - pane.scrollTop - pane.clientHeight <= 48;
  }, []);

  const scrollTimelineToBottom = useCallback((smooth = false) => {
    const pane = timelineRef.current;
    if (!pane) return;
    programmaticScrollRef.current = true;
    if (smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      pane.scrollTo({ top: pane.scrollHeight, behavior: 'smooth' });
    } else {
      pane.scrollTop = pane.scrollHeight;
    }
    window.clearTimeout(programmaticScrollTimerRef.current);
    programmaticScrollTimerRef.current = window.setTimeout(() => {
      programmaticScrollRef.current = false;
    }, smooth ? 450 : 60);
  }, []);

  // Reading further up: offer the way back to the end
  const [farFromEnd, setFarFromEnd] = useState(false);
  const measureEnd = useCallback(() => {
    const pane = timelineRef.current;
    if (pane) setFarFromEnd(!stickToBottomRef.current && pane.scrollHeight - pane.scrollTop - pane.clientHeight > 320);
  }, []);
  const handleTimelineScroll = useCallback(() => {
    const pane = timelineRef.current;
    if (!pane) return;
    measureEnd();
    if (programmaticScrollRef.current) return;
    stickToBottomRef.current = isNearBottom(pane);
  }, [isNearBottom, measureEnd]);

  const handleTimelineWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY < 0) {
      stickToBottomRef.current = false;
      programmaticScrollRef.current = false;
    } else if (e.deltaY > 0 && timelineRef.current && isNearBottom(timelineRef.current)) {
      stickToBottomRef.current = true;
    }
  }, [isNearBottom]);

  const handleTimelineTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  }, []);

  const handleTimelineTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const prevY = touchStartYRef.current;
    const curY = e.touches[0]?.clientY;
    if (prevY == null || curY == null) return;
    // Finger moving down = scrolling up to read earlier messages
    if (curY - prevY > 6) {
      stickToBottomRef.current = false;
      programmaticScrollRef.current = false;
    }
    touchStartYRef.current = curY;
  }, []);

  const handleTimelineTouchEnd = useCallback(() => {
    touchStartYRef.current = null;
    if (timelineRef.current && isNearBottom(timelineRef.current)) {
      stickToBottomRef.current = true;
    }
  }, [isNearBottom]);

  // Real-time auto-follow whenever streamed tokens, tool output, or layout resize grows the timeline
  useEffect(() => {
    const pane = timelineRef.current;
    const content = timelineContentRef.current;
    if (!pane || !content) return;
    let rafId = 0;
    const follow = () => {
      measureEnd();
      if (!stickToBottomRef.current) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (stickToBottomRef.current) scrollTimelineToBottom(false);
      });
    };
    const ro = new ResizeObserver(follow);
    ro.observe(content);
    ro.observe(pane);
    return () => {
      ro.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [activeSession?.id, scrollTimelineToBottom, measureEnd]);

  useEffect(() => {
    const pane = timelineRef.current;
    if (!pane) return;
    // Scroll just the transcript. A new session opens at the latest entry
    // without animating through its history or scrolling the whole shell.
    const sessionChanged = lastTimelineId.current !== activeSession?.id;
    lastTimelineId.current = activeSession?.id;
    const lastMsg = activeSession?.messages[activeSession.messages.length - 1];
    if (sessionChanged) {
      stickToBottomRef.current = true;
      scrollTimelineToBottom(false);
    } else if (lastMsg?.role === 'user') {
      stickToBottomRef.current = true;
      scrollTimelineToBottom(true);
    } else if (stickToBottomRef.current) {
      scrollTimelineToBottom(false);
    }
  }, [activeSession?.id, activeSession?.messages.length, streaming, scrollTimelineToBottom]);

  const createNewSession = () => {
    const newSession: ChatSession = {
      id: newSessionId(),
      title: mode === 'agent' ? 'New Agent Task' : 'New Conversation',
      mode,
      model: modelId,
      workspacePath: mode === 'agent' ? workspacePath : undefined,
      workspacePaths: mode === 'agent' ? workspacePaths : undefined,
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setSessions((prev) => [newSession, ...prev]);
    setDraftWebSearch(undefined);
    setActiveSessionId(newSession.id);
    setStreamError('');
    persistSession(newSession).catch(() => {});
  };

  const deleteSession = async (s: ChatSession) => {
    const running = localStreamingIdRef.current === s.id || isRuntimeActive(runtime[s.id]);
    const ok = await askConfirm({
      title: '세션 삭제',
      message: `"${s.title}" 세션을 삭제할까요?${running ? '\n실행 중인 작업도 함께 멈춥니다.' : ''}`,
      confirmText: '삭제',
      danger: true,
    });
    if (!ok) return;
    deletedIds.current.add(s.id);
    try {
      await api.deleteSession(s.id);
    } catch (err: any) {
      deletedIds.current.delete(s.id);
      showToast(`세션을 삭제하지 못했습니다: ${err?.message || '오류'}`, 'error');
      return;
    }
    forgetDraft(s.id);
    // A turn this page is streaming ends here, and is not saved again
    const turn = localTurn.current;
    if (turn?.sessionId === s.id) {
      userAbortRef.current = true;
      turn.stream.abort();
      turn.handoff.abort();
    }
    setSessions((prev) => prev.filter((x) => x.id !== s.id));
    setActiveSessionId((cur) => (cur === s.id ? null : cur));
    showToast('세션을 삭제했습니다.', 'info');
  };
  const handleDeleteSession = (s: ChatSession, e: React.MouseEvent) => {
    e.stopPropagation();
    void deleteSession(s);
  };

  // ---------- One workspace folder at a time; every session is bound to its own folder ----------
  // Switch the open folder (explorer, terminal, agent runs, memory). Returns false when the folder
  // cannot be opened (e.g. a session's folder was moved or deleted).
  const changeWorkspaceFolder = async (newPath: string): Promise<boolean> => {
    if (!newPath) return false;
    if (normalizeWsKey(newPath) === normalizeWsKey(workspacePath)) return true;
    const reachable = await api
      .getTree(newPath, '.', 1)
      .then(() => true)
      .catch(() => false);
    if (!reachable) {
      showToast(`작업 폴더를 열 수 없습니다: ${newPath}`, 'error');
      return false;
    }
    setWorkspacePath(newPath);
    // The open file goes with its folder, unless it has edits that are not saved yet (it still saves to its own folder)
    setOpenFile((prev) => (prev && !prev.dirty && normalizeWsKey(prev.workspace) !== normalizeWsKey(newPath) ? null : prev));
    const updated = await api.saveSettings({ workspacePath: newPath, workspacePaths: [newPath] }).catch(() => null);
    if (updated) onSettingsChange(updated);
    refreshSingleWorkspace(newPath);
    return true;
  };

  // The user picked another folder. A conversation from the previous folder does not move along:
  // an empty session is re-bound, a session with history is closed so the next message starts a new
  // session in the new folder.
  const handleFolderModalSelect = async (selectedPath: string) => {
    setFolderModalOpen(false);
    const sameFolder = normalizeWsKey(selectedPath) === normalizeWsKey(workspacePath);
    if (!(await changeWorkspaceFolder(selectedPath))) return;
    let note = '';
    if (mode === 'agent' && activeSession && normalizeWsKey(activeSession.workspacePath || '') !== normalizeWsKey(selectedPath)) {
      if (activeSession.messages.length === 0) {
        const rebound: ChatSession = { ...activeSession, workspacePath: selectedPath, workspacePaths: [selectedPath] };
        setSessions((prev) => prev.map((x) => (x.id === rebound.id ? rebound : x)));
        persistSession(rebound).catch(() => {});
      } else {
        carryDraft();
        setActiveSessionId(null);
        note = ' 이전 세션은 원래 폴더에 남고, 다음 메시지부터 새 세션이 시작됩니다.';
      }
    }
    showToast(
      sameFolder ? `이미 "${wsBasename(selectedPath)}" 폴더가 열려 있습니다.` : `작업 폴더를 "${wsBasename(selectedPath)}"(으)로 바꿨습니다.${note}`,
      sameFolder ? 'info' : 'success'
    );
  };

  const activePromptLabel = useMemo(() => {
    if (!systemPrompt.trim()) return 'None';
    const all = [...BUILTIN_PROMPT_PRESETS, ...(settings.customPrompts || [])];
    const found = all.find((p) => p.id === activePromptId);
    if (found) return found.shortName;
    return 'Custom';
  }, [activePromptId, systemPrompt, settings.customPrompts]);

  const activePromptTokens = useMemo(() => estimateTokens(contextPrompt), [contextPrompt]);

  // ---------- Desktop header: whatever room is left shows the settings used most, unfolded the rest stands below ----------
  const headerRowRef = useRef<HTMLDivElement>(null);
  const headerCost = sessionMetrics.estimatedUsd !== null && sessionMetrics.totalTokens > 0
    ? `~$${sessionMetrics.estimatedUsd.toFixed(sessionMetrics.estimatedUsd < 0.01 ? 4 : 2)}`
    : '';
  const headerFit = useRowFit(headerRowRef, isDesktop, HEADER_ORDER, [
    mode, rightOpen, activeModel?.model_spec?.name, modelId, workspacePath, planMode, persistentMode, webSearch, reasoningEffort,
    headerFlags.length, headerCost.length, activePromptLabel, activePromptTokens, uncensoredDirect, effectivePhotoMode, smartRouter, characterSlug, characters.length,
    modelCaps.supportsWebSearch, modelCaps.supportsReasoningEffort,
  ].join('|'));
  // Places in the desktop row: 0 sidebar and model · 1 right group and 2 its line end (two rows) · 3 basic controls ·
  // 4-6 optional ones that fit · 10 right group (one row) · 11 divider · 12 the rest, unfolded
  const headerRest = !headerMore ? 'hidden' : isDesktop ? 'inline-flex shrink-0 my-0.5 order-12 empty:hidden' : 'contents';
  const fitClass = (key: string, order: string) =>
    isDesktop && headerFit.keys.includes(key) ? `inline-flex shrink-0 ${order}` : headerRest;
  const flagsOut = headerFlags.filter((f) => !headerFit.keys.includes(f.key));
  const summaryOut = flagsOut.length || headerFit.labels < 2 ? [] : headerSummary.filter((x) => !headerFit.keys.includes(x.key));
  const headerNamed = headerFit.labels > 0 && (flagsOut.length > 0 || summaryOut.length > 0 || headerCost !== '');

  const handleApplySystemPrompt = async ({
    presetId,
    prompt,
    applyRecommendedParams,
  }: {
    presetId: string;
    prompt: string;
    applyRecommendedParams?: { temperature?: number; maxTokens?: number };
  }) => {
    setActivePromptId(presetId);
    setSystemPrompt(prompt);
    if (applyRecommendedParams) {
      if (applyRecommendedParams.temperature !== undefined) {
        setTemperature(applyRecommendedParams.temperature);
      }
      if (applyRecommendedParams.maxTokens !== undefined) {
        setMaxTokens(applyRecommendedParams.maxTokens);
      }
    }
    const patch =
      mode === 'agent'
        ? { activeAgentPromptId: presetId, agentSystemPrompt: prompt }
        : { activeChatPromptId: presetId, chatSystemPrompt: prompt };
    const updated = await api.saveSettings(patch).catch(() => null);
    if (updated) onSettingsChange(updated);
    else showToast('시스템 프롬프트 설정을 저장하지 못했습니다.', 'error');
  };

  const handleSaveCustomPresets = async (nextCustom: SystemPromptPreset[]) => {
    const updated = await api.saveSettings({ customPrompts: nextCustom }).catch(() => null);
    if (updated) onSettingsChange(updated);
    else showToast('프롬프트 프리셋을 저장하지 못했습니다.', 'error');
  };

  const handleFilesSelected = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    const where = draftKey;
    uploadsRef.current++;
    setUploading(true);
    setStreamError('');
    try {
      const shouldAutoTranscribe = !modelCaps.supportsAudioInput;
      for (const file of list) {
        const att = await api.uploadFile(file, shouldAutoTranscribe);
        attachTo(where, att);
      }
    } catch (err: any) {
      setStreamError(`파일 업로드 실패: ${err.message}`);
    } finally {
      uploadsRef.current--;
      setUploading(uploadsRef.current > 0);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      handleFilesSelected(files);
    }
  };

  const attachWorkspaceFile = async (wsRoot: string, relPath: string) => {
    try {
      const data = await api.readFile(wsRoot, relPath);
      if (data.binary) {
        setStreamError(`${relPath}는 바이너리 파일이라 텍스트로 첨부할 수 없습니다.`);
        return;
      }
      const displayName = workspacePaths.length > 1 ? `[${wsBasename(wsRoot)}] ${relPath}` : relPath;
      setAttachments((prev) => [
        ...prev,
        {
          id: uid(),
          kind: 'code',
          name: displayName,
          mimeType: 'text/plain',
          size: data.size,
          extractedText: data.content,
        },
      ]);
    } catch (err: any) {
      setStreamError(err.message);
    }
  };

  /** The inspector's file has edits that are not saved: ask before they are thrown away. */
  const mayCloseFile = async () =>
    !openFileRef.current?.dirty ||
    askConfirm({
      title: '저장하지 않은 편집',
      message: `"${openFileRef.current.path}"에 저장하지 않은 내용이 있습니다. 버리고 계속할까요?`,
      confirmText: '버리고 계속',
      danger: true,
    });

  const openFileInInspector = async (wsRoot: string, relPath: string) => {
    if (!(await mayCloseFile())) return;
    try {
      const data = await api.readFile(wsRoot, relPath);
      setOpenFile({ workspace: wsRoot, path: data.path, content: data.content, dirty: false });
      setRightTab('inspector');
      if (!isDesktop) setLeftOpen(false);
      setRightOpen(true);
    } catch (err: any) {
      setStreamError(err.message);
    }
  };

  const handleSaveInspectorFile = async () => {
    if (!openFile) return;
    setSavingFile(true);
    try {
      await api.saveFile(openFile.workspace, openFile.path, openFile.content);
      // Typed on while it was being saved: that part is still unsaved
      setOpenFile((prev) =>
        prev && prev.workspace === openFile.workspace && prev.path === openFile.path
          ? { ...prev, dirty: prev.content !== openFile.content }
          : prev
      );
      refreshSingleWorkspace(openFile.workspace);
    } catch (err: any) {
      setStreamError(err.message);
    } finally {
      setSavingFile(false);
    }
  };

  // Detect incompatible attachments vs current model
  const attachmentWarnings = useMemo(() => {
    const warnings: Array<{ kind: 'image' | 'video' | 'audio'; label: string; suggestedModel?: VeniceModel }> = [];
    if (attachments.some((a) => a.kind === 'image') && !modelCaps.supportsVision) {
      const sug = textModels.find((m) => m.model_spec?.capabilities?.supportsVision && !m.model_spec?.offline);
      warnings.push({ kind: 'image', label: '현재 모델은 이미지(Vision)를 지원하지 않습니다.', suggestedModel: sug });
    }
    if (attachments.some((a) => a.kind === 'video') && !modelCaps.supportsVideoInput) {
      const sug = textModels.find((m) => m.model_spec?.capabilities?.supportsVideoInput && !m.model_spec?.offline);
      warnings.push({ kind: 'video', label: '현재 모델은 영상 입력을 지원하지 않습니다.', suggestedModel: sug });
    }
    if (attachments.some((a) => a.kind === 'audio' && !a.extractedText) && !modelCaps.supportsAudioInput) {
      const sug = textModels.find((m) => m.model_spec?.capabilities?.supportsAudioInput && !m.model_spec?.offline);
      warnings.push({ kind: 'audio', label: '현재 모델은 직접 오디오 입력을 지원하지 않습니다.', suggestedModel: sug });
    }
    return warnings;
  }, [attachments, modelCaps, textModels]);

  const updateSessionMessages = (sessionId: string, updater: (msgs: ChatMessage[]) => ChatMessage[]) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, messages: updater(s.messages), updatedAt: new Date().toISOString() } : s))
    );
  };

  // Venice options exactly as a browser run sends them (character only applies to chat mode)
  const currentVeniceParameters = () => ({
    include_venice_system_prompt: !uncensoredDirect,
    enable_web_search: modelCaps.supportsWebSearch ? webSearch : 'off',
    enable_web_citations: webCitations,
    enable_web_scraping: webScraping,
  });

  // Send this turn to the server runtime: it keeps running if the browser closes, and is queued
  // behind an in-progress background turn of the same session.
  const handleSendBackground = async (
    text: string,
    activeAttachments: Attachment[],
    keepAttachments: boolean,
    clearInput: boolean,
    effectivePlanMode: boolean,
    /** Regenerate / retry: the conversation is cut back to these messages before the new turn */
    baseMessages?: ChatMessage[],
    approving = false
  ) => {
    let target = activeSession;
    const before = baseMessages && activeSession ? activeSession : null;
    try {
      if (before) {
        const cut: ChatSession = { ...before, messages: baseMessages! };
        target = cut;
        setSessions((prev) => prev.map((s) => (s.id === cut.id ? { ...s, messages: baseMessages! } : s)));
      }
      if (!target) {
        target = {
          id: newSessionId(),
          title: (text || activeAttachments[0]?.name || 'Background Task').slice(0, 46),
          mode,
          webSearch: draftWebSearch,
          persistentMode,
          persistentLimits,
          model: modelId,
          workspacePath,
          workspacePaths,
          messages: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setSessions((prev) => [target!, ...prev]);
        carryDraft();
        setActiveSessionId(target.id);
        setDraftWebSearch(undefined);
        setDraftPersistent(false);
        setDraftLimits({});
        await persistSession(target);
      } else if (!isRuntimeActive(runtime[target.id])) {
        // First turn: title the session from the message, like a normal send does
        if (target.messages.length === 0 && /^New (Agent Task|Conversation|Chat)$/.test(target.title)) {
          const titled: ChatSession = { ...target, title: (text || activeAttachments[0]?.name || target.title).slice(0, 46) };
          target = titled;
          setSessions((prev) => prev.map((s) => (s.id === titled.id ? { ...s, title: titled.title } : s)));
        }
        // Make sure the server has the latest browser copy before the runtime appends to it
        await persistSession(target);
      }
      const r = await api.runtimeEnqueue(target.id, {
        text,
        ...(approving && target.plan?.readyForApproval ? {approvePlan:{
          createdAt:target.plan.createdAt, updatedAt:target.plan.updatedAt
        }} : {}),
        attachments: activeAttachments.length ? requestAttachments(activeAttachments) : undefined,
        config: {
          model: modelId,
          systemPrompt: promptForRequest(effectivePlanMode),
          permissionMode,
          persistentMode: persistentMode && !effectivePlanMode,
          persistentLimits: runLimits,
          planMode: mode === 'agent' && effectivePlanMode,
          modelCapabilities: { ...modelCaps, availableContextTokens: activeModel?.model_spec?.availableContextTokens, maxCompletionTokens: activeModel?.model_spec?.maxCompletionTokens },
          photoMode: effectivePhotoMode,
          // A session runs in the folder it is bound to
          workspacePath: target.workspacePath || workspacePath,
          workspacePaths: [target.workspacePath || workspacePath],
          temperature,
          reasoningEffort: reasoningEffort || undefined,
          maxTokens: maxTokens > 0 ? maxTokens : undefined,
          veniceParameters: {
            ...currentVeniceParameters(),
            ...(mode === 'chat' && characterSlug ? { character_slug: characterSlug } : {}),
          },
        },
      });
      // What was typed or attached while this was on its way belongs to the next message
      clearSent(target.id, clearInput ? text : null, keepAttachments ? [] : activeAttachments);
      showToast(
        r.midTurn ? '진행 중인 작업에 메시지를 보냈습니다.' : r.queued > 0 ? `대기열에 넣었어요 (${r.queued}번째). 앞선 작업이 끝나면 실행해요.` : '백그라운드에서 실행을 시작했습니다. 창을 닫아도 계속됩니다.',
        'success'
      );
    } catch (err: any) {
      setStreamError(`백그라운드 실행 실패: ${friendlyErrorText(err.message)}`);
      if (before) {
        // Nothing was started: the answer that was to be replaced comes back
        setSessions((prev) => prev.map((s) => (s.id === before.id ? { ...s, messages: before.messages } : s)));
        await persistSession(before).catch(() => {});
      }
    }
  };

  // Messages that were sent but never read return to the input box of their conversation, ready to be edited
  const returnToComposer = (sid: string, back?: TakenBack[]) => {
    if (!back?.length) return;
    const text = back.map((m) => m.text).filter((t) => t.trim()).join('\n\n');
    if (!putBack(sid, text, back.flatMap((m) => m.attachments))) return;
    setTimeout(() => {
      const t = textareaRef.current;
      if (!t) return;
      t.focus();
      t.setSelectionRange(text.length, text.length);
    }, 40);
  };
  const [cancelling, setCancelling] = useState<ReadonlySet<string>>(new Set());
  const cancelWaiting = async (sid: string, id: string) => {
    if (cancelling.has(id)) return;
    setCancelling((prev) => new Set(prev).add(id));
    try {
      returnToComposer(sid, [await api.cancelQueued(sid, id)]);
    } catch (err: any) {
      // 404 without a message: this server was started before cancelling existed
      const old = err?.message === 'HTTP 404';
      showToast(old ? '서버를 다시 실행하면 취소할 수 있어요. 지금 실행 중인 서버에는 아직 없는 기능이에요.'
        : err instanceof TypeError ? '서버에 연결하지 못해 취소하지 못했어요. 연결되면 다시 눌러 주세요.'
        : err?.message || '취소하지 못했습니다.', old ? 'error' : 'info');
    } finally {
      setCancelling((prev) => new Set([...prev].filter((x) => x !== id)));
      if (!runtimeConnected) void refreshRuntime(sid).catch(() => {});
    }
  };

  const handleSend = async (
    overrideText?: string,
    opts?: { baseMessages?: ChatMessage[]; attachmentsOverride?: Attachment[]; planModeOverride?: boolean }
  ) => {
    if(compacting)return;
    const activeAttachments = opts?.attachmentsOverride ?? attachments;
    const text = (overrideText ?? input).trim();
    const compactCommand = /^\/compact(?:\s+([\s\S]+))?$/i.exec(text);
    if (compactCommand && activeAttachments.length === 0) {
      // "/compact 700000" (70만, 700k, off, auto): this session's automatic compaction threshold, nothing is compacted now
      const threshold = parseCompactThreshold(compactCommand[1]);
      if (threshold !== undefined) {
        if (threshold !== null && !validCompactThreshold(threshold)) {
          showToast('자동 압축 기준은 0(끄기) 또는 1만~1,000만 토큰이에요. 예: /compact 700000, /compact 70만, /compact off', 'error');
          return;
        }
        if (await setCompactThreshold(threshold) && overrideText === undefined) clearSent(draftKey, text, []);
        return;
      }
      if (overrideText === undefined) setInput('');
      await handleCompactSession(compactCommand[1]?.trim());
      return;
    }
    if (uploading && overrideText === undefined && !opts?.attachmentsOverride) {
      showToast('파일을 올리는 중이에요. 끝나면 보내 주세요.', 'info');
      return;
    }
    if (!text && activeAttachments.length === 0) return;
    if (opts?.baseMessages && activeSession && (turnInput || livePersistent || isRuntimeActive(runtime[activeSession.id]))) {
      showToast('이 세션이 실행 중이에요. 끝나거나 멈춘 뒤 다시 생성할 수 있어요.', 'info');
      return;
    }
    const effectivePlanMode = opts?.planModeOverride ?? planMode;
    if (activeSession && (turnInput || livePersistent)) {
      if (!turnInput && activeAttachments.length) {
        showToast('실행 중에는 텍스트 지시만 전송할 수 있습니다. 첨부 파일은 입력창에 유지됩니다.', 'info');
        return;
      }
      const sid = activeSession.id;
      const key = JSON.stringify([sid, turnInput?.runId ?? livePersistent?.id]);
      const pending = steeringQueue.current.get(key);
      const message = { text, attachments: activeAttachments };
      // Clear only this submission. The user can type and send the next one
      // while the previous HTTP response is still in flight.
      clearSent(sid, overrideText === undefined ? text : null, opts?.attachmentsOverride ? [] : activeAttachments);
      if (pending) {
        pending.push(message);
        return;
      }
      const batch = [message];
      steeringQueue.current.set(key, batch);
      setStreamError('');
      try {
        while (batch.length) {
          const head = batch[0];
          if (turnInput) {
            await api.runtimeEnqueue(sid, {
              text: head.text, runId: turnInput.runId, delivery: 'steer',
              attachments: head.attachments.length ? head.attachments : undefined,
            });
          } else if (livePersistent) {
            await api.runtimeSteer(sid, livePersistent.id, head.text);
          }
          batch.shift();
        }
      } catch(err:any) {
        // Do not send a correction out of order or retry it on another run.
        putBack(sid, batch.map(m=>m.text).filter(Boolean).join('\n\n'), batch.flatMap(m=>m.attachments));
        const reason = err.message || '메시지를 전달하지 못했습니다.';
        if (activeIdRef.current === sid) setStreamError(reason);
        else showToast(reason, 'error');
      } finally {
        steeringQueue.current.delete(key);
        if (!runtimeConnected) void refreshRuntime(sid).catch(()=>{});
      }
      return;
    }
    // A local stream runs in another session: send this one through the server runtime, in parallel
    const sendInBackground = async () => {
      // Pressed twice: the first one is still on its way
      if (bgSendBusy.current) return;
      bgSendBusy.current = true;
      try {
        await handleSendBackground(text, activeAttachments, Boolean(opts?.attachmentsOverride), overrideText === undefined, effectivePlanMode, opts?.baseMessages, opts?.planModeOverride === false);
      } finally {
        bgSendBusy.current = false;
      }
    };
    if (streaming && streamingSid !== (activeSession?.id ?? null)) {
      setStreamError('');
      await sendInBackground();
      return;
    }
    if (streaming) return;

    setStreamError('');
    // Background route: the user chose background, or the session is busy server-side (a runtime
    // run, or a turn another page started that is still running) -> the message is queued
    if ((mode === 'agent' && bgMode) || (activeSession && isRuntimeActive(runtime[activeSession.id]))) {
      await sendInBackground();
      return;
    }
    let targetSession = activeSession;
    if (!targetSession) {
      targetSession = {
        id: newSessionId(),
        title: (text || activeAttachments[0]?.name || 'New Chat').slice(0, 46),
        mode,
        webSearch: draftWebSearch,
        persistentMode,
        persistentLimits,
        model: modelId,
        reasoningEffort: reasoningEffort || undefined,
        workspacePath: mode === 'agent' ? workspacePath : undefined,
        workspacePaths: mode === 'agent' ? workspacePaths : undefined,
        messages: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setSessions((prev) => [targetSession!, ...prev]);
      carryDraft();
      setActiveSessionId(targetSession.id);
      setDraftWebSearch(undefined);
      setDraftPersistent(false);
        setDraftLimits({});
    }

    const sessionId = targetSession.id;
    const sessionFolder = mode === 'agent' ? targetSession.workspacePath || workspacePath : undefined;

    // Task plan lifecycle: a finished plan is cleared when a new turn starts; an unfinished one
    // (open or cancelled steps) is carried to the server so the agent can continue or clear it.
    const prevPlan = mode === 'agent' ? targetSession.plan || null : null;
    const carriedPlan = prevPlan && planHasUnfinished(prevPlan)
      ? opts?.planModeOverride === false ? { ...prevPlan, readyForApproval: false } : prevPlan
      : null;
    let latestPlan: AgentPlanState | null = carriedPlan;
    let runFailed = false;
    let runAborted = false;
    let runVerified = false;
    let memorySnapshot: ChatMessage['reviewMemory'];
    let runUnverified = false;
    let runtimeBusy = false;
    // Result of the turn as the server reported it (shared contract C1) and its error (C7)
    let doneOutcome: RunOutcome | undefined;
    let runError: RunErrorInfo | undefined;
    // The smart router may answer with another model than the one selected
    let turnModel = modelId;
    userAbortRef.current = false;
    localStreamingIdRef.current = sessionId;
    setLiveErrorId(null);

    const userMsg: ChatMessage = {
      id: `msg_${uid()}`,
      role: 'user',
      content: text,
      attachments: activeAttachments.length > 0 ? [...activeAttachments] : undefined,
      createdAt: new Date().toISOString(),
    };
    const assistantMsgId = `msg_${uid()}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      reasoning: '',
      tools: [],
      createdAt: new Date().toISOString(),
    };

    const baseMsgs = opts?.baseMessages ?? targetSession.messages;
    const nextMessages = [...baseMsgs, userMsg];
    const nextTitle =
      baseMsgs.length === 0 ? (text || activeAttachments[0]?.name || 'New Chat').slice(0, 46) : targetSession.title;

    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? { ...s, title: nextTitle, model: modelId, plan: carriedPlan, messages: [...nextMessages, assistantPlaceholder] }
          : s
      )
    );
    if (overrideText === undefined) setInput('');
    if (!opts?.attachmentsOverride) setAttachments([]);
    setLiveCtx(null);
    setStreaming(true);
    setStreamingSid(sessionId);

    const runId = `run_${uid()}`;

    // Strip heavy base64 data from older historical turns while keeping the latest turn's attachments intact
    const payloadMessages = nextMessages.map((m, idx) => ({
      // The id lets the server add this turn's stored tool results to later requests
      id: m.id,
      role: m.role,
      content: m.content,
      attachments: idx === nextMessages.length - 1 ? requestAttachments(m.attachments) : undefined,
      // What past assistant turns really executed (keeps the model from imitating tool-less claims)
      toolTrace: m.role === 'assistant' ? toolTraceOf(m.tools) : undefined,
      directives: m.directives,
    }));

    let latestContent = '';
    let chatWarning: string | undefined;
    let chatReconciled: boolean | undefined;
    let latestReasoning = '';
    let reasoningStartedAt: number | null = null;
    let latestThinkingMs: number | undefined = undefined;
    let latestTools: ToolEventItem[] = [];
    // The order reasoning, tool calls and text arrived in (messageTimeline.ts): drawn in that order
    const latestParts: MessagePart[] = [];
    let latestPhotos: ChatMessage['photos'];
    let latestPhotoStatus: string | undefined;
    let latestCitations: Array<{ title?: string; url?: string }> = [];
    let latestUsage: ChatMessage['usage'] = undefined;
    let directives: ChatMessage['directives'];
    let workspaceMutated = false;

    // Network chunks can outpace painting. Keep the full text synchronously,
    // then publish snapshots throttled (~80ms) to cut React/Markdown CPU cost on low-power devices.
    // Never delay tool events (publishText flushes immediately when invoked directly).
    let textFrame: number | null = null;
    const publishText = () => {
      if (textFrame === null) return;
      window.clearTimeout(textFrame);
      textFrame = null;
      const content = latestContent;
      const reasoning = latestReasoning;
      const thinkingMs = latestThinkingMs ?? (reasoningStartedAt === null ? undefined : Date.now() - reasoningStartedAt);
      const parts = copyParts(latestParts);
      updateSessionMessages(sessionId, msgs => msgs.map(m => m.id === assistantMsgId
        ? { ...m, content, reasoning: reasoning || m.reasoning, thinkingMs: thinkingMs ?? m.thinkingMs, parts }
        : m));
    };
    const scheduleText = () => {
      if (textFrame === null) textFrame = window.setTimeout(publishText, 80);
    };

    // Save the turn's start right away: if this page dies mid-turn (mobile browser killed in the
    // background) the server already has the question, and its mirror of the run fills in the answer.
    const storedNextMessages: ChatMessage[] = nextMessages.map((m) => ({ ...m, attachments: storedAttachments(m.attachments) }));
    // Resolves with the server's answer: a merged copy (another device's turns) is the base of the final save
    const turnStartSaved: Promise<SaveSessionAnswer | null> = persistSession({
      ...targetSession,
      title: nextTitle,
      model: modelId,
      messages: [...storedNextMessages, { ...assistantPlaceholder, tools: undefined }],
      plan: mode === 'agent' ? carriedPlan : targetSession.plan,
      updatedAt: new Date().toISOString(),
    }, { keepLocal: [userMsg.id, assistantMsgId] }).catch(() => null);

    // Stream health: the server heartbeats every 10 s. A stream that goes silent while the page is
    // visible (connection died during a mobile suspend / network switch) is dropped here, and the
    // turn the server keeps running is followed through the runtime stream instead.
    const streamAbort = new AbortController();
    const handoff = new AbortController();
    localTurn.current = {runId,sessionId,stream:streamAbort,handoff};
    let lastActivity = Date.now();
    let gotRunStarted = false;
    let gotTerminal = false;
    let streamFailed = false;
    let streamFailure = '';
    // Back from the background: a live stream delivers its buffered data / next heartbeat at once,
    // so a short silence after the resume already means the connection died meanwhile.
    const onPageVisible = () => {
      if (document.visibilityState === 'visible') lastActivity = Date.now() - (STREAM_STALL_MS - 15_000);
    };
    document.addEventListener('visibilitychange', onPageVisible);
    const stallWatch = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastActivity > STREAM_STALL_MS) streamAbort.abort();
    }, 5000);

    try {
      setLastRouteNotice('');
      setAgentNotice('');
      await streamChat(
        {
          runId,
          sessionId,
          memoryRev:targetSession.memoryRev||0,
          clientId: RUNTIME_CLIENT_ID,
          // What the server needs to keep and save this turn if the page goes away
          turn: {
            session: {
              id: sessionId,
              title: nextTitle,
              mode,
              persistentMode,
              persistentLimits,
              model: modelId,
              workspacePath: sessionFolder,
              workspacePaths: sessionFolder ? [sessionFolder] : undefined,
              parentId: targetSession.parentId,
              rootId: targetSession.rootId,
              depth: targetSession.depth,
              kind: targetSession.kind,
              createdAt: targetSession.createdAt,
            },
            userMessage: {
              ...userMsg,
              attachments: userMsg.attachments?.map((a) => ({ id: a.id, kind: a.kind, name: a.name, mimeType: a.mimeType, size: a.size })),
            },
            assistantId: assistantMsgId,
          },
          mode,
          model: modelId,
          messages: payloadMessages,
          // A session runs in the folder it is bound to (its memory lives there)
          workspacePath: sessionFolder,
          workspacePaths: sessionFolder ? [sessionFolder] : undefined,
          permissionMode,
          planMode: mode === 'agent' && effectivePlanMode,
          persistentMode: persistentMode && !effectivePlanMode,
          // Session limits filled with the server defaults: a Persistent run is never unbounded
          persistentLimits: runLimits,
          smartRouter,
          temperature,
          maxTokens: maxTokens > 0 ? maxTokens : undefined,
          reasoningEffort: reasoningEffort || undefined,
          systemPrompt: promptForRequest(effectivePlanMode) || undefined,
          modelCapabilities: { ...modelCaps, availableContextTokens: activeModel?.model_spec?.availableContextTokens, maxCompletionTokens: activeModel?.model_spec?.maxCompletionTokens },
          photoMode: effectivePhotoMode,
          currentPlan: mode === 'agent' ? carriedPlan || undefined : undefined,
          veniceParameters: {
            ...currentVeniceParameters(),
            character_slug: characterSlug || undefined,
          },
        },
        (event, data) => {
          if (userAbortRef.current) return;
          lastActivity = Date.now();
          if (event === 'ping') return;
          if (event === 'model_stall') {
            showToast(`모델 응답이 ${Math.round(data.timeoutMs / 1000)}초간 없어 다시 요청합니다. 중지할 수 있습니다.`, 'info');
            return;
          }
          if (event === 'run_started') gotRunStarted = true;
          if (event === 'done' || (event === 'error' && data?.code !== 'RUNTIME_BUSY')) gotTerminal = true;
          if (event === 'delta') {
            if (reasoningStartedAt !== null && latestThinkingMs === undefined) {
              latestThinkingMs = Date.now() - reasoningStartedAt;
            }
            const from = latestContent.length;
            latestContent += data.text || '';
            pushRangePart(latestParts, 'text', from, latestContent.length);
            scheduleText();
          } else if (event === 'reasoning') {
            if (reasoningStartedAt === null) reasoningStartedAt = Date.now();
            const from = latestReasoning.length;
            latestReasoning += data.text || '';
            pushRangePart(latestParts, 'reasoning', from, latestReasoning.length);
            scheduleText();
          } else if (event === 'tool_start') {
            if (mode === 'agent' && String(data.name || '').startsWith('browser_')) {
              setActiveBrowserAction(TOOL_LABELS[data.name] || data.name);
              if (data.name === 'browser_wait_for_user') {
                // The agent needs the user's hands: open the browser panel on every screen size.
                setRightTab('browser');
                setRightOpen(true);
                onNotifyComplete?.('브라우저에서 직접 해 주세요', '에이전트가 사람 확인이나 로그인을 기다리고 있어요.', 'handoff');
              } else if (isDesktop) {
                setRightTab('browser');
                setRightOpen(true);
              }
            }
            const item: ToolEventItem = {
              id: data.id,
              name: data.name,
              args: data.args || {},
              status: 'running',
            };
            latestTools = [...latestTools, item];
            pushToolPart(latestParts, data.id);
            const parts = copyParts(latestParts);
            updateSessionMessages(sessionId, (msgs) =>
              msgs.map((m) => (m.id === assistantMsgId ? { ...m, tools: [...latestTools], parts } : m))
            );
          } else if (event === 'approval_required') {
            // data.args = the model's arguments plus the server's preview fields (e.g. delete_file
            // paths / entries / bytes, browser_upload files / destination): the card shows all of it
            latestTools = latestTools.map((t) =>
              t.id === data.toolCallId
                ? {
                    ...t,
                    status: 'approval',
                    approvalId: data.approvalId,
                    diff: data.diff,
                    args: data.args && typeof data.args === 'object' ? { ...t.args, ...data.args } : t.args,
                  }
                : t
            );
            updateSessionMessages(sessionId, (msgs) =>
              msgs.map((m) => (m.id === assistantMsgId ? { ...m, tools: [...latestTools] } : m))
            );
          } else if (event === 'tool_progress') {
            latestTools = latestTools.map((t) => (t.id === data.id ? { ...t, meta: { ...(t.meta || {}), ...(data.meta || {}) } } : t));
            updateSessionMessages(sessionId, (msgs) =>
              msgs.map((m) => (m.id === assistantMsgId ? { ...m, tools: [...latestTools] } : m))
            );
          } else if (event === 'tool_result') {
            if (data.meta?.fileChanged) workspaceMutated = true;
            if (data.media?.length) onGalleryUpdated();
            // The model offers the phone app: this browser downloads it
            if (data.meta?.download === '/api/mobile/app.apk') {
              const a = document.createElement('a');
              a.href = data.meta.download;
              a.download = 'VeniceWeb-Mobile-Control.apk';
              document.body.append(a);
              a.click();
              a.remove();
            }
            latestTools = latestTools.map((t) =>
              t.id === data.id
                ? {
                    ...t,
                    status: data.status || 'done',
                    output: data.output,
                    diff: data.diff ?? t.diff,
                    media: data.media,
                    meta: data.meta,
                    approvalId: undefined,
                  }
                : t
            );
            updateSessionMessages(sessionId, (msgs) =>
              msgs.map((m) => (m.id === assistantMsgId ? { ...m, tools: [...latestTools] } : m))
            );
          } else if (event === 'review_memory') {
            memorySnapshot=data;
            updateSessionMessages(sessionId,msgs=>msgs.map(m=>m.id===assistantMsgId?{...m,reviewMemory:data}:m));
          } else if (event === 'photos') {
            latestPhotos = data.photos || [];
            latestPhotoStatus = data.status;
            updateSessionMessages(sessionId, (msgs) =>
              msgs.map((m) => m.id === assistantMsgId ? { ...m, photos: latestPhotos, photoStatus: latestPhotoStatus } : m)
            );
          } else if (event === 'citations') {
            latestCitations = data.citations || [];
            updateSessionMessages(sessionId, (msgs) =>
              msgs.map((m) => (m.id === assistantMsgId ? { ...m, citations: latestCitations } : m))
            );
          } else if (event === 'usage') {
            latestUsage = data;
            if (typeof data?.model === 'string' && data.model) turnModel = data.model;
            updateSessionMessages(sessionId, (msgs) =>
              msgs.map((m) => (m.id === assistantMsgId ? { ...m, usage: latestUsage } : m))
            );
          } else if (event === 'notice' || event === 'retry' || event === 'provider_retry' || event === 'model_retry') {
            // The server retries a failing provider call (5xx / 429 / dropped stream) and says so
            const notice = retryNoticeText(data);
            if (notice) setAgentNotice(notice);
          } else if (event === 'context') {
            setLiveCtx({ breakdown: data as ContextBreakdown, firstStep: 0, lastStep: 0, steps: 0 });
          } else if (event === 'context_step') {
            setAgentNotice('');
            const pt = Number(data?.prompt_tokens) || 0;
            setLiveCtx((prev) => {
              const base = prev || { breakdown: null, firstStep: 0, lastStep: 0, steps: 0 };
              return { ...base, firstStep: base.firstStep || pt, lastStep: pt, steps: base.steps + 1 };
            });
          } else if (event === 'checkpoint') {
            setCheckpointRefreshTick((n) => n + 1);
          } else if (event === 'plan_update') {
            latestPlan = data?.cleared ? null : (data as AgentPlanState);
            setSessionPlan(sessionId, latestPlan);
          } else if (event === 'persistent_input') {
            directives = data.inputs;
            // The messages appear where they arrived in the turn, below what was already written
            for (const d of directives || []) pushInputPart(latestParts, d.id);
            const parts = copyParts(latestParts);
            updateSessionMessages(sessionId, msgs => msgs.map(m => m.id === assistantMsgId ? { ...m, directives, parts } : m));
          } else if (event === 'evidence_recovery') {
            setAgentNotice(data.action || '검수에 필요한 근거를 추가로 확인합니다.');
          } else if (event === 'agent_continue') {
            setAgentNotice(data.reason === 'review' ? 'Persistent · 계획과 검증 결과를 대조합니다.'
              : data.reason === 'plan' ? `Persistent · 남은 ${data.remaining}단계를 이어서 진행합니다.`
              : `${data.steps}회 호출 후 남은 작업을 이어서 진행합니다.`);
          } else if (event === 'done') {
            chatWarning = data?.chatWarning;
            chatReconciled = data?.chatReconciled;
            if (data?.aborted) runAborted = true;
            runVerified = !!data?.verified;
            if (typeof data?.outcome === 'string' && data.outcome) doneOutcome = data.outcome as RunOutcome;
            if (typeof data?.usage?.model === 'string' && data.usage.model) turnModel = data.usage.model;
            runUnverified = !!data?.unverified || data?.outcome === 'pending' || data?.outcome === 'unverified'
              || (!data?.outcome && latestTools.some(t => t.status === 'error' || t.meta?.timedOut || t.meta?.exitCode));
          } else if (event === 'routed_model') {
            if (data?.modelId) {
              turnModel = data.modelId;
              setModelId(data.modelId);
              setLastRouteNotice(`${data.modelId} (${data.reason || data.tier})`);
            }
          } else if (event === 'hook_result') {
            showToast(
              `자동 검증 Hook (${data.filePath}): ${data.passed ? '통과' : '오류 발견 — AI 자동 수정 유도'}`,
              data.passed ? 'success' : 'error'
            );
          } else if (event === 'error') {
            runFailed = true;
            if (data?.code === 'RUNTIME_BUSY') runtimeBusy = true;
            else {
              // Kept on the message (saved with it): shown in plain Korean with a next step, survives a reload
              const info: RunErrorInfo = {
                code: typeof data?.code === 'string' ? data.code : undefined,
                status: Number(data?.status) || undefined,
                message: String(data?.message || 'Stream failed'),
                at: new Date().toISOString(),
                ...(data?.spentUsd != null && Number.isFinite(Number(data.spentUsd)) ? { spentUsd: Number(data.spentUsd) } : {}),
                ...(Number(data?.limitUsd) > 0 ? { limitUsd: Number(data.limitUsd) } : {}),
                ...(Number(data?.retryAfterMs) > 0 ? { retryAfterMs: Number(data.retryAfterMs) } : {}),
              };
              runError = info;
              if (typeof data?.outcome === 'string' && data.outcome) doneOutcome = data.outcome as RunOutcome;
              if (String(info.code).toUpperCase() === 'DAILY_BUDGET') {
                setBudget((prev) => ({
                  limitUsd: info.limitUsd ?? prev?.limitUsd ?? null,
                  spentUsd: info.spentUsd ?? prev?.spentUsd ?? 0,
                  exceeded: true,
                }));
              }
              updateSessionMessages(sessionId, (msgs) => msgs.map((m) => (m.id === assistantMsgId ? { ...m, error: info } : m)));
              setLiveErrorId(assistantMsgId);
            }
          }
        },
        { signal: streamAbort.signal }
      );
      if (gotRunStarted && !gotTerminal && !runtimeBusy && !userAbortRef.current) {
        streamFailed = true;
        streamFailure = '종료 신호 전에 응답 연결이 끊겼습니다';
      }
    } catch (err: any) {
      // Broken mid-turn (not a server error, not the user's stop): the server may still be running it
      runFailed = true;
      if (userAbortRef.current) {
        runAborted = true;
      } else if (gotRunStarted && !gotTerminal) {
        streamFailed = true;
        streamFailure = streamAbort.signal.aborted ? '응답 스트림이 멈췄습니다' : err?.message || 'network error';
      } else {
        // The request never got going (server unreachable, HTTP error before streaming)
        const message = String(err?.message || 'network error');
        const extra = err?.data && typeof err.data === 'object' ? err.data : {};
        const info: RunErrorInfo = {
          code:
            typeof err?.code === 'string' && err.code
              ? err.code
              : /failed to fetch|networkerror|network error|fetch failed|load failed/i.test(message)
              ? 'NETWORK'
              : undefined,
          // An HTTP error of the studio server itself is not a provider status: only the server's own field counts
          ...(Number(extra.status) > 0 ? { status: Number(extra.status) } : {}),
          message,
          at: new Date().toISOString(),
          ...(Number.isFinite(Number(extra.spentUsd)) && extra.spentUsd != null ? { spentUsd: Number(extra.spentUsd) } : {}),
          ...(Number(extra.limitUsd) > 0 ? { limitUsd: Number(extra.limitUsd) } : {}),
        };
        if (typeof extra.outcome === 'string' && extra.outcome) doneOutcome = extra.outcome as RunOutcome;
        if (String(info.code).toUpperCase() === 'DAILY_BUDGET') {
          setBudget((prev) => ({ limitUsd: info.limitUsd ?? prev?.limitUsd ?? null, spentUsd: info.spentUsd ?? prev?.spentUsd ?? 0, exceeded: true }));
        }
        runError = info;
        updateSessionMessages(sessionId, (msgs) => msgs.map((m) => (m.id === assistantMsgId ? { ...m, error: info } : m)));
        setLiveErrorId(assistantMsgId);
      }
    } finally {
      publishText();
      document.removeEventListener('visibilitychange', onPageVisible);
      window.clearInterval(stallWatch);
      if (streamFailed) {
        // Ask the server to carry on without this page (it also notices the disconnect by itself).
        // An answer means it keeps / kept the turn and saves it: follow it like a background turn.
        const handed = await api.detachRun(runId,handoff.signal).catch(() => null);
        if (userAbortRef.current) {
          streamFailed = false;
          runAborted = true;
        } else if (handed) {
          pendingDetachRef.current = null;
          userAbortRef.current = false;
          localStreamingIdRef.current = null;
          setStreaming(false);
          setLiveCtx(null);
          localTurn.current = null;
          setActiveBrowserAction(null);
          refetchSession(sessionId);
          showToast('연결이 끊겼습니다. 서버에서 계속 실행 중인 응답을 이어서 표시합니다.', 'info');
          return;
        }
        // Server unreachable (offline): tell it once we are back, and keep what arrived so far
        if (!userAbortRef.current) {
          pendingDetachRef.current = runId;
          setStreamError(`연결 끊김: ${streamFailure} — 다시 연결되면 서버에서 이어진 결과를 불러옵니다.`);
        }
      }
      if (runtimeBusy) {
        const userCancelled = userAbortRef.current;
        // The session started a background (runtime) turn a moment ago: undo the optimistic
        // messages and hand this message to the runtime queue instead of losing it.
        updateSessionMessages(sessionId, (msgs) => msgs.filter((m) => m.id !== userMsg.id && m.id !== assistantMsgId));
        // The turn start was already saved: take it out of the server copy too (the queued run
        // re-adds the message itself), then show the server's version
        turnStartSaved.then(async () => {
          const fresh = await api.getSession(sessionId).catch(() => null);
          noteRev(fresh);
          if (fresh?.messages.some((m) => m.id === userMsg.id || m.id === assistantMsgId)) {
            await persistSession({ ...fresh, messages: fresh.messages.filter((m) => m.id !== userMsg.id && m.id !== assistantMsgId) })
              .catch(() => {});
          }
          refetchSession(sessionId);
        });
        userAbortRef.current = false;
        localStreamingIdRef.current = null;
        setStreaming(false);
        setLiveCtx(null);
        localTurn.current = null;
        refetchSession(sessionId);
        if (!userCancelled) handleSendBackground(text, activeAttachments, true, false, effectivePlanMode);
        return;
      }
      runAborted ||= userAbortRef.current;
      if (runAborted || runFailed) {
        latestTools = latestTools.map(t=>t.status==='running'||t.status==='approval'
          ? {...t,status:runAborted?'rejected':'error',approvalId:undefined,output:runAborted?'사용자가 중지했습니다.':'응답이 종료되었습니다.'} : t);
        updateSessionMessages(sessionId,msgs=>msgs.map(m=>m.id===assistantMsgId?{...m,tools:latestTools}:m));
      }
      if (mode === 'agent' && !streamFailed) {
        if (runAborted && latestPlan) {
          // User pressed stop: open steps become X (cancelled)
          latestPlan = cancelOpenPlanSteps(latestPlan);
        }
        setSessionPlan(sessionId, latestPlan);
      }
      userAbortRef.current = false;
      localStreamingIdRef.current = null;
      setStreaming(false);
      setLiveCtx(null);
      localTurn.current = null;
      setActiveBrowserAction(null);
      if (workspaceMutated) refreshAllWorkspaces(workspacePaths);
      if (deletedIds.current.has(sessionId)) return;

      if (reasoningStartedAt !== null && latestThinkingMs === undefined) {
        latestThinkingMs = Date.now() - reasoningStartedAt;
      }

      // How the turn ended (shared contract C1): the server's word, else what this page saw
      const finalOutcome: RunOutcome | undefined =
        doneOutcome ?? (runAborted ? 'stopped' : runError ? outcomeForError(runError.code) : undefined);
      const resultFields: Pick<ChatMessage, 'outcome' | 'verified' | 'model' | 'error' | 'chatWarning' | 'chatReconciled' | 'reviewMemory'> = {
        ...(memorySnapshot?{reviewMemory:memorySnapshot}:{}),
        chatWarning, chatReconciled,
        outcome: finalOutcome,
        verified: runVerified || undefined,
        model: turnModel || undefined,
        error: runError,
      };
      updateSessionMessages(sessionId, (msgs) => msgs.map((m) => (m.id === assistantMsgId ? { ...m, ...resultFields } : m)));

      // Save lightweight session snapshot (omit raw huge base64 blobs from persisted json)
      const assistantRecord: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: latestContent,
        reasoning: latestReasoning || undefined,
        thinkingMs: latestThinkingMs,
        tools: latestTools.length ? latestTools : undefined,
        parts: latestParts.length ? copyParts(latestParts) : undefined,
        photos: latestPhotos,
        photoStatus: latestPhotoStatus,
        citations: latestCitations.length ? latestCitations : undefined,
        usage: latestUsage,
        directives,
        ...resultFields,
        createdAt: new Date().toISOString(),
      };
      // After the turn-start save: if the server merged another device's turns into it, those turns
      // stay in the final copy (it is sent with the fresh revision, so nothing would merge them back).
      const start = await Promise.race([
        turnStartSaved,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 8000)),
      ]);
      const mergedStart = start?.merged ? start.session?.messages : undefined;
      let finalMessages: ChatMessage[] = [...storedNextMessages, assistantRecord];
      if (mergedStart?.some((m) => m.id === userMsg.id)) {
        const ours = new Map(storedNextMessages.map((m) => [m.id, m]));
        finalMessages = mergedStart.map((m) => (m.id === assistantMsgId ? assistantRecord : ours.get(m.id) ?? m));
        if (!mergedStart.some((m) => m.id === assistantMsgId)) finalMessages.push(assistantRecord);
      }
      // Changed while the turn ran (a rename, the Persistent switch): the session as it is now, not as it started
      const shownNow = sessionsRef.current.find((s) => s.id === sessionId);
      persistSession({
        ...targetSession,
        ...(shownNow ? { persistentMode: shownNow.persistentMode, persistentLimits: shownNow.persistentLimits } : {}),
        title: shownNow?.title ?? nextTitle,
        model: modelId,
        messages: finalMessages,
        plan: mode === 'agent' ? latestPlan : targetSession.plan,
        updatedAt: new Date().toISOString(),
      },{roll:true, keepLocal: [userMsg.id, assistantMsgId]})
        .then(({session, merged})=>{
          if(!merged&&session.archive&&session.memoryRev!==targetSession?.memoryRev){
            setSessions(prev=>prev.map(s=>s.id===sessionId&&s.messages.at(-1)?.id===assistantMsgId?session:s));
          }
        }).catch((err)=>showToast(friendlyErrorText(err.message)||'대화를 저장하지 못했습니다.','error'));
      refreshBudget();

      // A finished reply can coexist with an earlier unfinished checklist.
      // Only infer the turn's outcome from that checklist on older servers.
      if (!runFailed && !runAborted && !runUnverified
          && (finalOutcome === 'completed' || (!finalOutcome && !latestPlan?.readyForApproval && !planHasUnfinished(latestPlan)))
          && !latestTools.some((t) => t.status === 'rejected') && (latestContent || latestTools.length > 0)) {
        onNotifyComplete?.(
          mode === 'agent' ? (runVerified ? 'Venice Agent 검증 완료' : 'Venice Agent 응답 완료') : 'Venice 응답 완료',
          (latestContent || `${latestTools.length}개 도구 실행 완료`).replace(/\s+/g, ' ').slice(0, 120),
          `run-${sessionId}`
        );
      }
    }
  };

  const changeArchive = async (operation:'compact'|'restore',focus?:string) => {
    if(!activeSession||compacting)return;
    if(streamingHere){showToast('실행 중에는 압축할 수 없어요. 끝난 뒤 다시 시도해 주세요.','info');return;}
    if(operation==='compact'&&activeSession.messages.length<4){
      showToast('대화를 두 차례 이상 주고받으면 압축할 수 있습니다.','info');return;
    }
    setCompacting(true);
    if(operation==='compact')showToast('오래된 대화를 보관하고 요약을 만드는 중이에요…','info');
    try{
      const {session,brief}=await api.changeArchive(activeSession,operation,focus);
      noteRev(session);
      setSessions(prev=>prev.map(s=>s.id===session.id?session:s));
      if(operation==='restore')showToast('이전 구간을 복원했습니다.','success');
      else if(brief?.ok)showToast(`원문을 보관하고 요약을 만들었어요 (${brief.model}).`,'success');
      else showToast('원문을 보관했어요. 요약 모델을 쓰지 못해 작업 기록과 발췌로 이어 갑니다.','success');
    }catch(err:any){showToast(err.message||'세션을 변경할 수 없습니다.','error')}
    finally{setCompacting(false)}
  };
  const handleCompactSession=(focus?:string)=>changeArchive('compact',focus);

  const handleSelectPaletteOption = async (opt: PaletteOption) => {
    setPaletteDismissedInput(null);
    if (opt.trigger === '/') {
      setInput('');
      switch (opt.kind) {
        case 'slash-compact':
          await handleCompactSession();
          return;
        case 'slash-review': {
          try {
            const diffRes = await api.getGitDiff(workspacePath);
            if (diffRes.diff?.trim()) {
              setAttachments((prev) => [
                ...prev,
                {
                  id: uid(),
                  kind: 'code',
                  name: `git-diff-${wsBasename(workspacePath)}.patch`,
                  mimeType: 'text/plain',
                  size: diffRes.diff.length,
                  extractedText: diffRes.diff,
                },
              ]);
            }
          } catch {}
          queuePromptText(
            '현재 워크스페이스의 Git 변경사항을 정밀 코드 리뷰하고, 잠재적 버그·보안 취약점·회귀 위험 및 개선안을 제시해줘.',
            false
          );
          return;
        }
        case 'slash-fix':
          queuePromptText(
            '최근 터미널 출력이나 브라우저 콘솔/네트워크 오류의 근본 원인을 조사하고 최소 변경으로 안전하게 수정해줘.',
            false
          );
          return;
        case 'slash-init-agents':
          if (mode === 'agent') {
            handleSend(
              '현재 워크스페이스 구조를 분석한 뒤 `init_agents_md` 도구로 프로젝트 맞춤형 기본 지침 파일 `AGENTS.md`를 생성/갱신해줘.'
            );
          } else {
            try {
              const doc = await api.saveMemoryDoc({ workspace: workspacePath, filename: 'AGENTS.md' });
              showToast(`${doc.filename} 생성 완료 (${doc.fullPath})`, 'success');
            } catch (err: any) {
              showToast(`AGENTS.md 생성 실패: ${err.message}`, 'error');
            }
          }
          return;
        case 'slash-memory':
          onOpenHub?.('memory');
          return;
        case 'slash-arena':
          onOpenArena?.();
          return;
        case 'slash-voice':
          setVoiceOpen((v) => !v);
          return;
        case 'slash-clear':
          createNewSession();
          showToast('새 세션을 시작했습니다.', 'info');
          return;
        case 'slash-plan':
          setPlanMode((v) => {
            const next = !v;
            showToast(next ? 'Plan 모드 활성화 (읽기 전용 분석 후 승인 실행)' : '일반 실행 모드로 전환했습니다.', 'info');
            return next;
          });
          return;
        case 'slash-git':
          setRightTab('git');
          setRightOpen(true);
          return;
        case 'slash-canvas':
          setRightTab('canvas');
          setRightOpen(true);
          return;
        case 'slash-research':
          onOpenHub?.('research');
          return;
        default:
          return;
      }
    }

    // '@' Mention — strip trailing @query token
    const stripped = input.replace(/(?:^|\s)@[^\s@]*$/, (m) => (m.startsWith(' ') ? ' ' : ''));
    if (opt.kind === 'file' && opt.workspace && opt.path) {
      setInput(`${stripped}\`${opt.path}\` `);
      await attachWorkspaceFile(opt.workspace, opt.path);
      showToast(`"${opt.path}" 첨부됨`, 'success');
    } else if (opt.kind === 'git-diff') {
      setInput(stripped);
      try {
        const res = await api.getGitDiff(workspacePath);
        const content = res.diff?.trim() || '(커밋되지 않은 Git 변경사항이 없습니다)';
        setAttachments((prev) => [
          ...prev,
          {
            id: uid(),
            kind: 'code',
            name: `git-diff (${wsBasename(workspacePath)})`,
            mimeType: 'text/plain',
            size: content.length,
            extractedText: content,
          },
        ]);
        showToast('Git Diff 컨텍스트를 첨부했습니다.', 'success');
      } catch (err: any) {
        showToast(`Git Diff 조회 실패: ${err.message}`, 'error');
      }
    } else if (opt.kind === 'browser') {
      setInput(stripped);
      try {
        const shot = await api.getBrowserScreenshot(false, 'jpeg', false);
        setAttachments((prev) => [
          ...prev,
          {
            id: uid(),
            kind: 'image',
            name: `browser-${Date.now().toString(36)}.jpg`,
            mimeType: 'image/jpeg',
            dataUrl: shot.dataUrl,
          },
        ]);
        showToast('라이브 브라우저 스크린샷(Vision)을 첨부했습니다.', 'success');
      } catch (err: any) {
        showToast(`브라우저 캡처 실패 (먼저 브라우저 연결 필요): ${err.message}`, 'error');
      }
    } else if (opt.kind === 'downloads') {
      setInput(stripped);
      try {
        const dl = await api.getBrowserDownloads();
        const summary =
          dl.downloads.length > 0
            ? dl.downloads
                .slice(0, 10)
                .map((d) => `- ${d.filename} (${Math.round((d.bytes || 0) / 1024)}KB, ${d.status})`)
                .join('\n')
            : '(최근 브라우저 다운로드 없음)';
        setAttachments((prev) => [
          ...prev,
          {
            id: uid(),
            kind: 'code',
            name: 'browser-downloads.txt',
            mimeType: 'text/plain',
            size: summary.length,
            extractedText: `최근 브라우저 다운로드 목록:\n${summary}`,
          },
        ]);
        showToast('브라우저 다운로드 목록을 첨부했습니다.', 'success');
      } catch (err: any) {
        showToast(`다운로드 목록 조회 실패: ${err.message}`, 'error');
      }
    } else if (opt.kind === 'memory') {
      setInput(`${stripped}[영구 메모리(@memory) 참조] `);
    } else if (opt.kind === 'vault') {
      setInput(`${stripped}[로컬 지식 창고(@vault, vault_search 도구)를 검색해서 근거 기반으로 답변해줘] `);
    }
    setTimeout(() => textareaRef.current?.focus(), 30);
  };

  const openCodeInCanvas = (code: string, lang = 'markdown', title?: string) => {
    const lower = lang.toLowerCase();
    const kind: CanvasArtifact['kind'] =
      lower === 'html' || lower === 'htm'
        ? 'html'
        : lower === 'svg'
        ? 'svg'
        : lower === 'markdown' || lower === 'md'
        ? 'markdown'
        : 'code';
    const nextTitle = title || (kind === 'html' ? 'HTML Web App' : kind === 'svg' ? 'SVG Graphic' : kind === 'markdown' ? 'Markdown Document' : `${lang || 'Code'} Artifact`);

    setCanvasArtifact((prev) => {
      if (prev && prev.kind === kind && prev.title === nextTitle) {
        const last = prev.versions[prev.versions.length - 1];
        if (last && last.content === code) {
          return { ...prev, activeVersionIndex: prev.versions.length - 1 };
        }
        const vNum = prev.versions.length + 1;
        const nextVersions = [
          ...prev.versions,
          { id: `v_${uid()}`, label: `v${vNum}`, content: code, createdAt: new Date().toISOString() },
        ];
        return { ...prev, versions: nextVersions, activeVersionIndex: nextVersions.length - 1 };
      }
      return {
        id: `canvas_${uid()}`,
        title: nextTitle,
        kind,
        language: lang || 'text',
        versions: [{ id: `v_${uid()}`, label: 'v1', content: code, createdAt: new Date().toISOString() }],
        activeVersionIndex: 0,
      };
    });
    setRightTab('canvas');
    setRightOpen(true);
  };

  // User-initiated child session / background agent under session `parent`
  const handleManualSpawn = async (parent: ChatSession, kind: 'session' | 'agent') => {
    const name = await askInput({
      title: kind === 'agent' ? '백그라운드 에이전트 이름' : '자식 세션 이름',
      placeholder: kind === 'agent' ? '예: 보안 감사관' : '예: API 리팩터링',
      confirmText: '다음',
    });
    if (!name) return;
    const task = await askInput({
      title: `"${name}" 작업 지시`,
      placeholder: '목표, 대상 파일/영역, 완료 기준, 보고할 내용을 구체적으로 적으세요',
      confirmText: kind === 'agent' ? '에이전트 실행' : '자식 세션 시작',
      multiline: true,
    });
    if (!task) return;
    try {
      await persistSession(parent).catch(() => {});
      const r = await api.runtimeSpawn({
        parentId: parent.id,
        name,
        task,
        kind,
        config: {
          model: parent.model || modelId,
          systemPrompt: promptForRequest(false),
          permissionMode,
          modelCapabilities: modelCaps,
          // Children work in their parent's folder
          workspacePath: parent.workspacePath || workspacePath,
          workspacePaths: [parent.workspacePath || workspacePath],
          temperature,
          reasoningEffort: reasoningEffort || undefined,
          maxTokens: maxTokens > 0 ? maxTokens : undefined,
          veniceParameters: currentVeniceParameters(),
        },
      });
      setCollapsedTree((prev) => {
        const next = new Set(prev);
        next.delete(parent.id);
        return next;
      });
      showToast(`${kind === 'agent' ? '백그라운드 에이전트' : '자식 세션'} "${r.child.name}" 시작 (${shortId(r.child.id)})`, 'success');
    } catch (err: any) {
      showToast(`생성 실패: ${err.message}`, 'error');
    }
  };

  const handleRuntimeStop = async (id: string) => {
    try {
      const r = await api.runtimeStop(id);
      returnToComposer(id, r.returned);
      // The text back in the input box says it (a note at the bottom would cover the send button)
      if (!r.returned?.length) showToast(r.stopped ? '서버에 중지를 요청했습니다.' : r.clearedQueue ? `대기열 ${r.clearedQueue}건을 비웠습니다.` : '이미 종료된 작업입니다.', 'info');
      window.setTimeout(()=>void refreshRuntime(id).catch(()=>{}),350);
    } catch (err: any) {
      showToast(`중지 실패: ${err.message}`, 'error');
    }
  };

  const handleAbort = async () => {
    const turn = localTurn.current;
    if (!turn || userAbortRef.current) return;
    userAbortRef.current = true;
    const {runId,sessionId,stream,handoff} = turn;
    const request = api.abortRun(runId,sessionId);
    stream.abort();
    handoff.abort();
    try {
      // Always retry the exact same run ID. A newer message may already be running.
      const result = await request.catch(()=>api.abortRun(runId,sessionId));
      returnToComposer(sessionId, result.returned);
      if (!result.returned?.length) showToast(result.aborted ? '중지 요청을 처리했습니다.' : '해당 실행이 서버에 없어 상태를 다시 확인합니다.', 'info');
    } catch {
      showToast('화면의 응답 대기를 종료했습니다. 서버 중지는 확인되지 않았습니다. 연결 후 실행 상태를 확인하세요.', 'error');
    } finally {
      window.setTimeout(()=>void refreshRuntime(sessionId).catch(()=>{}),350);
    }
  };

  // Approve / reject (shared contract C2). 'expired' = the server no longer knows the request: the
  // card says 만료됨 and the session is reloaded; 'error' = not delivered, the buttons can be pressed again.
  const handleApproval = async (approvalId: string, decision: 'approve' | 'reject', note = ''): Promise<ApprovalOutcome> => {
    try {
      const r = await api.approveTool(approvalId, decision, note);
      if (r.ok) return 'ok';
      setExpiredApprovals((prev) => new Set(prev).add(approvalId));
      showToast('이 승인 요청은 더 이상 유효하지 않아요 — 서버가 다시 시작됐거나 시간이 지났어요', 'error');
      if (activeSessionId) {
        refetchSession(activeSessionId);
        void refreshRuntime(activeSessionId).catch(() => {});
      }
      return 'expired';
    } catch {
      showToast('승인 응답을 보내지 못했어요. 연결을 확인한 뒤 다시 눌러 주세요.', 'error');
      return 'error';
    }
  };

  // Next step of a failed turn (shown on its error line): 다시 시도 resends the last user message
  const handleErrorAction = (msgId: string, action: ErrorAction) => {
    if (!activeSession || streamingHere) return;
    switch (action) {
      case 'continue':
        handleSend('중단된 작업을 이어서 계속 진행해줘.');
        return;
      case 'compact':
        void handleCompactSession();
        return;
      case 'budget':
        onOpenHub?.('analytics');
        return;
      case 'reload':
        setStreamError('');
        refetchSession(activeSession.id);
        return;
      default: {
        const idx = activeSession.messages.findIndex((m) => m.id === msgId);
        if (idx > 0) {
          handleRegenerateAssistantMessage(msgId);
          return;
        }
        const lastUser = [...activeSession.messages].reverse().find((m) => m.role === 'user' && m.origin !== 'event');
        if (lastUser) {
          const at = activeSession.messages.indexOf(lastUser);
          handleSend(lastUser.content, { baseMessages: activeSession.messages.slice(0, at), attachmentsOverride: lastUser.attachments || [] });
        }
      }
    }
  };

  /** Shows the terminal panel in this folder, with a command filled in or (run) started. */
  const openTerminal = (req: Omit<TerminalRequest, 'id'>) => {
    setTerminalRequest({ ...req, id: uid() });
    setRightTab('terminal');
    if (!isDesktop) setLeftOpen(false);
    setRightOpen(true);
  };

  // =========================================================================
  // RICH CONTEXT MENU ACTION HELPERS
  // =========================================================================
  const queuePromptText = (text: string, autoSend = false) => {
    if (autoSend && !streamingHere) {
      handleSend(text);
    } else {
      setInput((prev) => (prev.trim() ? `${prev}\n\n${text}` : text));
      setTimeout(() => textareaRef.current?.focus(), 40);
    }
  };

  const handleCreateFileInDir = async (wsRoot: string, baseDirRel = '') => {
    const wsLabel = wsBasename(wsRoot);
    const label = baseDirRel
      ? `[${wsLabel}] "${baseDirRel}" 안에 만들 파일명`
      : `[${wsLabel}] 루트에 만들 파일명`;
    const name = await askInput({
      title: '새 파일 만들기',
      label,
      placeholder: '예: utils/helper.ts',
      confirmText: '생성',
    });
    if (!name) return;
    const relPath = baseDirRel ? `${baseDirRel.replace(/\/+$/, '')}/${name.replace(/^\/+/, '')}` : name.replace(/^\/+/, '');
    try {
      await api.saveFile(wsRoot, relPath, '');
      await refreshSingleWorkspace(wsRoot);
      await openFileInInspector(wsRoot, relPath);
      showToast(`파일 "${relPath}" 생성 완료`, 'success');
    } catch (err: any) {
      showToast(`파일 생성 실패: ${err.message}`, 'error');
    }
  };

  const handleCreateFolderInDir = async (wsRoot: string, baseDirRel = '') => {
    const wsLabel = wsBasename(wsRoot);
    const label = baseDirRel
      ? `[${wsLabel}] "${baseDirRel}" 안에 만들 폴더명`
      : `[${wsLabel}] 루트에 만들 폴더명`;
    const name = await askInput({
      title: '새 폴더 만들기',
      label,
      placeholder: '예: components',
      confirmText: '생성',
    });
    if (!name) return;
    const relPath = baseDirRel ? `${baseDirRel.replace(/\/+$/, '')}/${name.replace(/^\/+/, '')}` : name.replace(/^\/+/, '');
    try {
      await api.createFolder(wsRoot, relPath);
      await refreshSingleWorkspace(wsRoot);
      if (baseDirRel) setExpandedDirs((prev) => ({ ...prev, [`${wsRoot}::${baseDirRel}`]: true }));
      showToast(`폴더 "${relPath}" 생성 완료`, 'success');
    } catch (err: any) {
      showToast(`폴더 생성 실패: ${err.message}`, 'error');
    }
  };

  const handleRenameWorkspaceNode = async (wsRoot: string, node: FileTreeNode) => {
    const nextPath = await askInput({
      title: node.type === 'directory' ? '폴더 이름 변경' : '파일 이름 변경',
      label: `[${wsBasename(wsRoot)}] 새 경로 (상대 경로)`,
      defaultValue: node.path,
      confirmText: '변경',
    });
    if (!nextPath || nextPath === node.path) return;
    try {
      await api.renameEntry(wsRoot, node.path, nextPath);
      // The open file, or the folder it is in
      setOpenFile((prev) =>
        prev && normalizeWsKey(prev.workspace) === normalizeWsKey(wsRoot) && (prev.path === node.path || prev.path.startsWith(`${node.path}/`))
          ? { ...prev, path: nextPath + prev.path.slice(node.path.length) }
          : prev
      );
      await refreshSingleWorkspace(wsRoot);
      showToast(`"${nextPath}"로 변경했습니다.`, 'success');
    } catch (err: any) {
      showToast(`이름 변경 실패: ${err.message}`, 'error');
    }
  };

  const handleDeleteWorkspaceNode = async (wsRoot: string, node: FileTreeNode) => {
    const ok = await askConfirm({
      title: node.type === 'directory' ? '폴더 삭제' : '파일 삭제',
      message: `정말 [${wsBasename(wsRoot)}] "${node.path}"을(를) 영구 삭제할까요?\n이 작업은 되돌릴 수 없습니다.`,
      confirmText: '삭제',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteEntry(wsRoot, node.path);
      if (
        openFile &&
        normalizeWsKey(openFile.workspace) === normalizeWsKey(wsRoot) &&
        (openFile.path === node.path || openFile.path.startsWith(`${node.path}/`))
      ) {
        setOpenFile(null);
      }
      await refreshSingleWorkspace(wsRoot);
      showToast(`"${node.path}" 삭제 완료`, 'info');
    } catch (err: any) {
      showToast(`삭제 실패: ${err.message}`, 'error');
    }
  };

  const handleFileContextMenu = (e: React.MouseEvent, wsRoot: string, node: FileTreeNode) => {
    const displayRef = workspacePaths.length > 1 ? `${wsBasename(wsRoot)}/${node.path}` : node.path;
    openContextMenu(e, {
      title: node.name,
      subtitle: displayRef,
      items: [
        {
          label: '인스펙터에서 열기 / 편집',
          icon: Eye,
          onSelect: () => openFileInInspector(wsRoot, node.path),
        },
        {
          label: '프롬프트에 파일 첨부',
          icon: Plus,
          onSelect: async () => {
            await attachWorkspaceFile(wsRoot, node.path);
            showToast(`"${node.name}" 첨부됨`, 'success');
          },
        },
        {
          label: 'AI에게 이 파일 작업 요청',
          icon: Sparkles,
          children: [
            {
              label: '코드 리뷰 요청',
              icon: Code2,
              onSelect: async () => {
                await attachWorkspaceFile(wsRoot, node.path);
                if (!isDesktop) setLeftOpen(false);
                queuePromptText(`\`${displayRef}\` 파일을 꼼꼼하게 코드 리뷰하고 개선점을 제안해줘.`);
              },
            },
            {
              label: '버그 · 잠재 오류 점검',
              icon: Bug,
              onSelect: async () => {
                await attachWorkspaceFile(wsRoot, node.path);
                if (!isDesktop) setLeftOpen(false);
                queuePromptText(`\`${displayRef}\` 파일에서 버그, 예외 누락, 보안 위험을 찾아 수정안을 제시해줘.`);
              },
            },
            {
              label: '구조 · 동작 상세 설명',
              icon: FileText,
              onSelect: async () => {
                await attachWorkspaceFile(wsRoot, node.path);
                if (!isDesktop) setLeftOpen(false);
                queuePromptText(`\`${displayRef}\` 파일의 역할과 핵심 로직을 알기 쉽게 설명해줘.`);
              },
            },
            {
              label: '유닛 테스트 작성',
              icon: Wrench,
              onSelect: async () => {
                await attachWorkspaceFile(wsRoot, node.path);
                if (!isDesktop) setLeftOpen(false);
                queuePromptText(`\`${displayRef}\` 파일의 핵심 동작과 엣지 케이스를 검증하는 테스트 코드를 작성해줘.`);
              },
            },
          ],
        },
        { type: 'separator' },
        {
          label: '상대 경로 복사',
          icon: Copy,
          onSelect: () => copyText(displayRef, '상대 경로를 복사했습니다.'),
        },
        {
          label: '전체 경로 복사',
          icon: Copy,
          onSelect: () => copyText(node.fullPath, '전체 경로를 복사했습니다.'),
        },
        { type: 'separator' },
        {
          label: '이름 변경',
          icon: Pencil,
          onSelect: () => handleRenameWorkspaceNode(wsRoot, node),
        },
        {
          label: '파일 삭제',
          icon: Trash2,
          danger: true,
          onSelect: () => handleDeleteWorkspaceNode(wsRoot, node),
        },
      ],
    });
  };

  const handleDirContextMenu = (
    e: React.MouseEvent,
    wsRoot: string,
    node: FileTreeNode,
    isExpanded: boolean
  ) => {
    const displayRef = workspacePaths.length > 1 ? `${wsBasename(wsRoot)}/${node.path}` : node.path;
    openContextMenu(e, {
      title: node.name,
      subtitle: displayRef,
      items: [
        {
          label: isExpanded ? '폴더 접기' : '폴더 펼치기',
          icon: isExpanded ? ChevronDown : ChevronRight,
          onSelect: () => handleToggleDir(wsRoot, node),
        },
        {
          label: '여기에 새 파일 만들기',
          icon: FilePlus2,
          onSelect: () => handleCreateFileInDir(wsRoot, node.path),
        },
        {
          label: '여기에 새 폴더 만들기',
          icon: FolderPlus,
          onSelect: () => handleCreateFolderInDir(wsRoot, node.path),
        },
        { type: 'separator' },
        {
          label: 'AI에게 폴더 구조 분석 요청',
          icon: Sparkles,
          onSelect: () => {
            if (!isDesktop) setLeftOpen(false);
            queuePromptText(`워크스페이스의 \`${displayRef}\` 폴더 구조와 역할을 분석해줘.`);
          },
        },
        {
          label: '이 폴더를 작업 폴더로 열기',
          icon: FolderOpen,
          onSelect: () => handleFolderModalSelect(node.fullPath),
        },
        { type: 'separator' },
        {
          label: '상대 경로 복사',
          icon: Copy,
          onSelect: () => copyText(displayRef, '폴더 경로를 복사했습니다.'),
        },
        {
          label: '전체 경로 복사',
          icon: Copy,
          onSelect: () => copyText(node.fullPath, '전체 경로를 복사했습니다.'),
        },
        { type: 'separator' },
        {
          label: '이름 변경',
          icon: Pencil,
          onSelect: () => handleRenameWorkspaceNode(wsRoot, node),
        },
        {
          label: '폴더 삭제',
          icon: Trash2,
          danger: true,
          onSelect: () => handleDeleteWorkspaceNode(wsRoot, node),
        },
      ],
    });
  };

  const handleWorkspaceRootContextMenu = (e: React.MouseEvent, wsRoot: string) => {
    const name = wsBasename(wsRoot);
    openContextMenu(e, {
      title: name,
      subtitle: wsRoot,
      items: [
        { label: '루트에 새 파일 만들기', icon: FilePlus2, onSelect: () => handleCreateFileInDir(wsRoot, '') },
        { label: '루트에 새 폴더 만들기', icon: FolderPlus, onSelect: () => handleCreateFolderInDir(wsRoot, '') },
        {
          label: '이 폴더에서 PowerShell 열기',
          icon: Terminal,
          onSelect: () => {
            openTerminal({ workspace: wsRoot });
          },
        },
        { type: 'separator' },
        {
          label: 'AI에게 프로젝트 구조 분석 요청',
          icon: Sparkles,
          onSelect: () => {
            if (!isDesktop) setLeftOpen(false);
            queuePromptText(`작업 폴더 \`${name}\` (${wsRoot})의 전체 구조와 핵심 아키텍처를 분석해줘.`);
          },
        },
        {
          label: '트리 · Git 새로고침',
          icon: RefreshCw,
          onSelect: async () => {
            await refreshSingleWorkspace(wsRoot);
            showToast(`"${name}" 새로고침 완료`, 'success');
          },
        },
        {
          label: '전체 경로 복사',
          icon: Copy,
          onSelect: () => copyText(wsRoot, '폴더 경로를 복사했습니다.'),
        },
        { type: 'separator' },
        {
          label: '다른 작업 폴더 열기...',
          icon: FolderOpen,
          onSelect: () => setFolderModalOpen(true),
        },
      ],
    });
  };

  const handleWorkspaceBlankContextMenu = (e: React.MouseEvent) => {
    openContextMenu(e, {
      title: `Workspace · ${wsBasename(workspacePath)}`,
      subtitle: workspacePath,
      items: [
        {
          label: '작업 폴더 변경...',
          icon: FolderOpen,
          onSelect: () => setFolderModalOpen(true),
        },
        { type: 'separator' },
        { label: '루트에 새 파일 만들기', icon: FilePlus2, onSelect: () => handleCreateFileInDir(workspacePath, '') },
        { label: '루트에 새 폴더 만들기', icon: FolderPlus, onSelect: () => handleCreateFolderInDir(workspacePath, '') },
        {
          label: '새로고침',
          icon: RefreshCw,
          onSelect: async () => {
            await refreshAllWorkspaces(workspacePaths);
            showToast('작업 폴더를 새로고침했습니다.', 'success');
          },
        },
        {
          label: '경로 복사',
          icon: Copy,
          onSelect: () => copyText(workspacePath, '워크스페이스 경로를 복사했습니다.'),
        },
      ],
    });
  };

  const handleWorkspacePillMenu = (e: React.MouseEvent) => {
    const items: ContextMenuItem[] = [
      { type: 'header', label: `작업 폴더 · ${wsBasename(workspacePath)}` },
      {
        label: '작업 폴더 변경...',
        icon: FolderOpen,
        onSelect: () => setFolderModalOpen(true),
      },
      {
        label: '좌측 파일 탐색기 열기',
        icon: PanelLeft,
        onSelect: () => {
          setLeftTab('files');
          setLeftOpen(true);
        },
      },
    ];
    openContextMenu(e, {
      title: `작업 폴더 · ${wsBasename(workspacePath)}`,
      subtitle: workspacePath,
      items,
    });
  };

  const handleSessionContextMenu = (e: React.MouseEvent, s: ChatSession) => {
    openContextMenu(e, {
      title: s.title,
      subtitle: `${s.messages.length}개 메시지 · ${s.model}`,
      items: [
        {
          label: '세션 열기',
          icon: Eye,
          checked: s.id === activeSessionId,
          onSelect: () => {
            // Already open: reload it (another device may have added turns)
            if (s.id === activeSessionId) refetchSession(s.id);
            setActiveSessionId(s.id);
            setStreamError('');
            if (s.model) setModelId(s.model);
            if (!isDesktop) setLeftOpen(false);
          },
        },
        {
          label: '세션 이름 변경',
          icon: Pencil,
          onSelect: async () => {
            const nextTitle = await askInput({
              title: '세션 이름 변경',
              defaultValue: s.title,
              placeholder: '새 세션 이름',
              confirmText: '저장',
            });
            if (!nextTitle || nextTitle === s.title) return;
            setSessions((prev) => prev.map((item) => (item.id === s.id ? { ...item, title: nextTitle } : item)));
            try {
              // PATCH keeps the UUID and records old -> new name in the session ledger
              await api.renameSession(s.id, nextTitle);
              showToast('세션 이름을 변경했습니다 (장부에 기록됨).', 'success');
            } catch (err: any) {
              try {
                // Session not stored on the server yet: save it whole (the ledger records it as created)
                if (!/404|not found|찾을 수 없/i.test(String(err?.message || err))) throw err;
                await persistSession({ ...s, title: nextTitle });
                showToast('세션 이름을 변경했습니다.', 'success');
              } catch (e: any) {
                setSessions((prev) => prev.map((item) => (item.id === s.id && item.title === nextTitle ? { ...item, title: s.title } : item)));
                showToast(`세션 이름을 바꾸지 못했습니다: ${e?.message || '오류'}`, 'error');
              }
            }
          },
        },
        {
          label: 'UUID 복사',
          icon: Hash,
          onSelect: () => copyText(s.id, `UUID(${s.id}) 복사됨`),
        },
        {
          label: '이름 변경 기록 (장부)',
          icon: History,
          onSelect: () => setLedgerTarget(s),
        },
        ...(s.mode === 'agent'
          ? [
              { type: 'separator' as const },
              {
                label: '자식 세션 만들기 (오케스트레이션)',
                icon: GitBranch,
                onSelect: () => handleManualSpawn(s, 'session'),
              },
              {
                label: '백그라운드 에이전트 실행 (읽기 전용)',
                icon: Bot,
                onSelect: () => handleManualSpawn(s, 'agent'),
              },
              ...(isRuntimeActive(runtime[s.id])
                ? [
                    {
                      label: '백그라운드 실행 중지',
                      icon: Square,
                      danger: true,
                      onSelect: () => handleRuntimeStop(s.id),
                    },
                  ]
                : []),
            ]
          : []),
        {
          label: '세션 복제',
          icon: CopyPlus,
          onSelect: async () => {
            const dup: ChatSession = {
              ...s,
              id: newSessionId(),
              title: `${s.title} (복사본)`,
              // A new session: the source's stored revision does not apply to it
              rev: undefined,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            try{await persistSession(dup,{forkOf:s.id})}catch(e:any){showToast(e.message,'error');return}
            setSessions((prev) => [dup, ...prev]);
            setActiveSessionId(dup.id);
            showToast('세션을 복제했습니다.', 'success');
          },
        },
        { type: 'separator' },
        {
          label: 'Markdown(.md) 내보내기',
          icon: Download,
          onSelect: () => {
            const safeName = s.title.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 48) || 'session';
            downloadTextFile(`${safeName}.md`, sessionToMarkdown(s), 'text/markdown;charset=utf-8');
            showToast('Markdown 파일로 내보냈습니다.', 'success');
          },
        },
        {
          label: 'JSON 내보내기',
          icon: Download,
          onSelect: () => {
            const safeName = s.title.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 48) || 'session';
            downloadTextFile(`${safeName}.json`, JSON.stringify(s, null, 2), 'application/json;charset=utf-8');
            showToast('JSON 파일로 내보냈습니다.', 'success');
          },
        },
        {
          label: '사용 모델 ID 복사',
          icon: Copy,
          onSelect: () => copyText(s.model, `모델 ID(${s.model}) 복사됨`),
        },
        { type: 'separator' },
        {
          label: '세션 삭제',
          icon: Trash2,
          danger: true,
          onSelect: () => deleteSession(s),
        },
      ],
    });
  };

  const handleBranchFromMessage = async (msgId: string) => {
    if (!activeSession) return;
    const idx = activeSession.messages.findIndex((m) => m.id === msgId);
    if (idx < 0) return;
    const branched: ChatSession = {
      ...activeSession,
      id: newSessionId(),
      title: `${activeSession.title} (분기)`,
      messages: activeSession.messages.slice(0, idx + 1),
      rev: undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    try{await persistSession(branched,{forkOf:activeSession.id})}catch(e:any){showToast(e.message,'error');return}
    setSessions((prev) => [branched, ...prev]);
    setActiveSessionId(branched.id);
    showToast('선택한 시점에서 새 세션으로 분기했습니다.', 'success');
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!activeSession || streamingHere) return;
    const nextMsgs = activeSession.messages.filter((m) => m.id !== msgId);
    const updated: ChatSession = {
      ...activeSession,
      messages: nextMsgs,
      updatedAt: new Date().toISOString(),
    };
    setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    try {
      await persistSession(updated);
      showToast('메시지를 삭제했습니다.', 'info');
    } catch (err: any) {
      refetchSession(updated.id);
      showToast(`메시지를 삭제하지 못했습니다: ${err?.message || '오류'}`, 'error');
    }
  };

  const handleRegenerateAssistantMessage = (msgId: string) => {
    if (!activeSession || streamingHere) return;
    const idx = activeSession.messages.findIndex((m) => m.id === msgId);
    if (idx <= 0) return;
    let userIdx = idx - 1;
    while (userIdx >= 0 && activeSession.messages[userIdx].role !== 'user') {
      userIdx--;
    }
    if (userIdx < 0) return;
    const targetUserMsg = activeSession.messages[userIdx];
    const priorMsgs = activeSession.messages.slice(0, userIdx);
    handleSend(targetUserMsg.content, {
      baseMessages: priorMsgs,
      attachmentsOverride: targetUserMsg.attachments || [],
    });
  };

  const handleCodeContextMenu = (e: React.MouseEvent, code: string, lang: string) => {
    const items: ContextMenuItem[] = [
      {
        label: '코드 전체 복사',
        icon: Copy,
        shortcut: 'Ctrl+C',
        onSelect: () => copyText(code, `${lang} 코드를 복사했습니다.`),
      },
      {
        label: 'AI 코드 작업 요청',
        icon: Sparkles,
        children: [
          {
            label: '이 코드 상세 설명',
            icon: FileText,
            onSelect: () => queuePromptText(`다음 ${lang} 코드의 동작을 단계별로 설명해줘:\n\`\`\`${lang}\n${code}\n\`\`\``),
          },
          {
            label: '리팩터링 · 최적화',
            icon: Code2,
            onSelect: () => queuePromptText(`다음 ${lang} 코드를 더 깔끔하고 안전하게 리팩터링해줘:\n\`\`\`${lang}\n${code}\n\`\`\``),
          },
          {
            label: '버그 · 보안 취약점 점검',
            icon: Bug,
            onSelect: () => queuePromptText(`다음 ${lang} 코드의 잠재적 버그나 보안 이슈를 점검해줘:\n\`\`\`${lang}\n${code}\n\`\`\``),
          },
          {
            label: '유닛 테스트 작성',
            icon: Wrench,
            onSelect: () => queuePromptText(`다음 ${lang} 코드에 대한 유닛 테스트를 작성해줘:\n\`\`\`${lang}\n${code}\n\`\`\``),
          },
        ],
      },
    ];

    if (mode === 'agent') {
      items.push(
        { type: 'separator' },
        {
          label: '워크스페이스에 새 파일로 저장...',
          icon: FilePlus2,
          onSelect: async () => {
            const extGuess =
              lang === 'typescript' || lang === 'ts'
                ? 'ts'
                : lang === 'tsx'
                ? 'tsx'
                : lang === 'javascript' || lang === 'js'
                ? 'js'
                : lang === 'python' || lang === 'py'
                ? 'py'
                : lang === 'json'
                ? 'json'
                : lang === 'css'
                ? 'css'
                : lang === 'html'
                ? 'html'
                : 'txt';
            const relPath = await askInput({
              title: '코드 블록을 새 파일로 저장',
              label: '저장할 상대 경로',
              defaultValue: `snippet.${extGuess}`,
              confirmText: '저장',
            });
            if (!relPath) return;
            try {
              await api.saveFile(workspacePath, relPath, code);
              await refreshSingleWorkspace(workspacePath);
              await openFileInInspector(workspacePath, relPath);
              showToast(`"${relPath}"에 저장했습니다.`, 'success');
            } catch (err: any) {
              showToast(`저장 실패: ${err.message}`, 'error');
            }
          },
        }
      );

      if (openFile) {
        items.push({
          label: `열린 파일(${openFile.path.split('/').pop()})에 적용`,
          icon: FileCode,
          onSelect: async () => {
            const ok = await askConfirm({
              title: '열린 파일에 코드 덮어쓰기',
              message: `인스펙터에 열려 있는 "${openFile.path}"의 내용을 이 코드 블록으로 교체할까요? (저장 전까지 디스크에 기록되지 않습니다)`,
              confirmText: '교체',
            });
            if (!ok) return;
            setOpenFile((prev) => (prev ? { ...prev, content: code, dirty: true } : null));
            setRightTab('inspector');
            setRightOpen(true);
            showToast('인스펙터 편집기에 적용했습니다. 저장 버튼을 눌러 반영하세요.', 'info');
          },
        });
      }

      items.push(
        {
          label: 'PowerShell 터미널 입력창으로 보내기',
          icon: Terminal,
          onSelect: () => {
            openTerminal({ workspace: workspacePath, command: code.trim() });
            showToast('PowerShell 입력창에 명령어를 넣었습니다.', 'info');
          },
        },
        {
          label: 'PowerShell에서 바로 실행...',
          icon: Play,
          onSelect: async () => {
            const singleCmd = code.trim();
            const ok = await askConfirm({
              title: 'PowerShell 명령 실행',
              message: `워크스페이스(${workspacePath})에서 아래 명령을 실행할까요?\n\n${singleCmd.slice(0, 400)}`,
              confirmText: '실행',
            });
            if (!ok) return;
            openTerminal({ workspace: workspacePath, command: singleCmd, run: true });
          },
        }
      );
    }

    openContextMenu(e, {
      title: `코드 블록 (${lang})`,
      subtitle: `${code.split('\n').length} lines · ${code.length} chars`,
      items,
    });
  };

  const handleMessageContextMenu = (e: React.MouseEvent, msg: ChatMessage) => {
    const selectedText = window.getSelection()?.toString().trim() || '';
    const items: ContextMenuItem[] = [];

    if (selectedText) {
      items.push(
        { type: 'header', label: `선택한 텍스트 (${selectedText.length}자)` },
        {
          label: '선택 텍스트 복사',
          icon: Copy,
          onSelect: () => copyText(selectedText, '선택한 텍스트를 복사했습니다.'),
        },
        {
          label: '선택 텍스트로 추가 질문',
          icon: Sparkles,
          onSelect: () => queuePromptText(`다음 부분에 대해 자세히 설명해줘:\n\n> ${selectedText.replace(/\n/g, '\n> ')}`),
        },
        {
          label: '선택 텍스트 한국어 번역',
          icon: Languages,
          onSelect: () => queuePromptText(`다음 내용을 자연스러운 한국어로 번역해줘:\n\n${selectedText}`, true),
        },
        ...(onSendToAudioTts
          ? [
              {
                label: '선택 텍스트 음성(TTS) 생성',
                icon: Volume2,
                onSelect: () => onSendToAudioTts(selectedText),
              },
            ]
          : []),
        { type: 'separator' }
      );
    }

    if (msg.role === 'user') {
      items.push(
        {
          label: '메시지 복사',
          icon: Copy,
          disabled: !msg.content,
          onSelect: () => copyText(msg.content, '메시지를 복사했습니다.'),
        },
        {
          label: '입력창에 다시 불러오기 (수정)',
          icon: Pencil,
          disabled: !msg.content,
          onSelect: () => {
            setInput(msg.content);
            textareaRef.current?.focus();
          },
        },
        {
          label: '같은 내용 다시 전송',
          icon: RotateCcw,
          disabled: streamingHere || !msg.content,
          onSelect: () => handleSend(msg.content),
        },
        { type: 'separator' },
        {
          label: '여기서부터 대화 분기 (새 세션)',
          icon: GitFork,
          onSelect: () => handleBranchFromMessage(msg.id),
        },
        {
          label: '이 메시지 삭제',
          icon: Trash2,
          danger: true,
          disabled: streamingHere,
          onSelect: () => handleDeleteMessage(msg.id),
        }
      );
    } else {
      items.push(
        {
          label: '전체 마크다운 복사',
          icon: Copy,
          disabled: !msg.content,
          onSelect: () => copyText(msg.content, '마크다운 응답을 복사했습니다.'),
        },
        {
          label: '순수 텍스트만 복사',
          icon: FileText,
          disabled: !msg.content,
          onSelect: () => copyText(stripMarkdown(msg.content), '순수 텍스트를 복사했습니다.'),
        },
        {
          label: '응답 다시 생성 (Regenerate)',
          icon: RotateCcw,
          disabled: streamingHere,
          onSelect: () => handleRegenerateAssistantMessage(msg.id),
        },
        {
          label: '후속 요청 빠른 실행',
          icon: Sparkles,
          disabled: streamingHere || !msg.content,
          children: [
            {
              label: '이어서 계속 작성해줘',
              icon: Play,
              onSelect: () => handleSend('앞선 답변에서 끊긴 부분부터 자연스럽게 이어서 작성해줘.'),
            },
            {
              label: '핵심만 5줄로 요약해줘',
              icon: FileText,
              onSelect: () => handleSend('방금 답변을 핵심만 5줄 이내 불릿 포인트로 요약해줘.'),
            },
            {
              label: '예시와 함께 더 자세히 설명해줘',
              icon: Code2,
              onSelect: () => handleSend('방금 답변의 핵심 개념을 실전 예시와 함께 더 자세히 설명해줘.'),
            },
            {
              label: '자연스러운 한국어로 정리해줘',
              icon: Languages,
              onSelect: () => handleSend('방금 답변을 깔끔한 한국어로 다시 정리해줘.'),
            },
          ],
        },
        { type: 'separator' },
        ...(onSendToAudioTts && msg.content
          ? [
              {
                label: '이 응답으로 음성(TTS) 생성',
                icon: Volume2,
                onSelect: () => onSendToAudioTts(stripMarkdown(msg.content).slice(0, 4000)),
              },
            ]
          : []),
        ...(onSendToImagePrompt && msg.content
          ? [
              {
                label: '이미지 프롬프트로 보내기',
                icon: Wand2,
                onSelect: () => onSendToImagePrompt(stripMarkdown(msg.content).slice(0, 800)),
              },
            ]
          : []),
        ...(msg.reasoning
          ? [
              {
                label: '사고 과정(Thinking) 복사',
                icon: Brain,
                onSelect: () => copyText(msg.reasoning || '', 'Thinking 내용을 복사했습니다.'),
              },
            ]
          : []),
        { type: 'separator' },
        {
          label: '여기서부터 대화 분기 (새 세션)',
          icon: GitFork,
          onSelect: () => handleBranchFromMessage(msg.id),
        },
        {
          label: '이 메시지 삭제',
          icon: Trash2,
          danger: true,
          disabled: streamingHere,
          onSelect: () => handleDeleteMessage(msg.id),
        }
      );
    }

    openContextMenu(e, {
      title: msg.role === 'user' ? '사용자 메시지' : 'Venice AI 응답',
      subtitle: msg.usage?.total_tokens ? `${msg.usage.total_tokens} tokens` : undefined,
      items,
    });
  };

  const handleToolContextMenu = (e: React.MouseEvent, tool: ToolEventItem) => {
    const filePath = tool.args?.path ? String(tool.args.path) : '';
    const cmd = tool.args?.command ? String(tool.args.command) : '';
    const requestedWs = tool.args?.workspace ? String(tool.args.workspace) : '';
    const resolvedToolWs =
      (requestedWs &&
        workspacePaths.find(
          (p) =>
            normalizeWsKey(p) === normalizeWsKey(requestedWs) ||
            wsBasename(p).toLowerCase() === requestedWs.trim().toLowerCase()
        )) ||
      workspacePath;
    const isBrowserTool = tool.name.startsWith('browser_');
    const items: ContextMenuItem[] = [
      ...(isBrowserTool && mode === 'agent'
        ? [
            {
              label: '라이브 브라우저 패널 열기',
              icon: Globe,
              onSelect: () => {
                setRightTab('browser');
                setRightOpen(true);
              },
            },
            { type: 'separator' as const },
          ]
        : []),
      ...(tool.output
        ? [
            {
              label: '도구 출력(Output) 복사',
              icon: Copy,
              onSelect: () => copyText(tool.output || '', '도구 출력을 복사했습니다.'),
            },
          ]
        : []),
      ...(tool.diff
        ? [
            {
              label: 'Diff 패치 복사',
              icon: Copy,
              onSelect: () => copyText(tool.diff || '', 'Diff 내용을 복사했습니다.'),
            },
          ]
        : []),
      ...(filePath && mode === 'agent'
        ? [
            { type: 'separator' as const },
            {
              label: `파일 열기 (${filePath.split('/').pop()})`,
              icon: Eye,
              onSelect: () => openFileInInspector(resolvedToolWs, filePath),
            },
            {
              label: '파일 프롬프트에 첨부',
              icon: Plus,
              onSelect: () => attachWorkspaceFile(resolvedToolWs, filePath),
            },
          ]
        : []),
      ...(cmd
        ? [
            { type: 'separator' as const },
            {
              label: '실행 명령어 복사',
              icon: Copy,
              onSelect: () => copyText(cmd, '명령어를 복사했습니다.'),
            },
            {
              label: 'PowerShell 입력창에 채우기',
              icon: Terminal,
              onSelect: () => {
                openTerminal({ workspace: resolvedToolWs, command: cmd });
              },
            },
          ]
        : []),
      { type: 'separator' },
      {
        label: '도구 인자(JSON) 복사',
        icon: FileCode2,
        onSelect: () => copyText(JSON.stringify(tool.args, null, 2), '도구 인자 JSON을 복사했습니다.'),
      },
    ];

    openContextMenu(e, {
      title: TOOL_LABELS[tool.name] || tool.name,
      subtitle: filePath || cmd || tool.status,
      items,
    });
  };

  const handleComposerContextMenu = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const sel = ta.value.slice(start, end);

    openContextMenu(e, {
      title: '프롬프트 입력창',
      items: [
        {
          label: sel ? '선택 영역 복사' : '전체 복사',
          icon: Copy,
          shortcut: 'Ctrl+C',
          disabled: !ta.value,
          onSelect: () => copyText(sel || ta.value, '텍스트를 복사했습니다.'),
        },
        {
          label: '잘라내기',
          icon: Scissors,
          shortcut: 'Ctrl+X',
          disabled: !sel,
          onSelect: async () => {
            await copyText(sel, '잘라내어 복사했습니다.');
            setInput(ta.value.slice(0, start) + ta.value.slice(end));
          },
        },
        {
          label: '클립보드 붙여넣기',
          icon: ClipboardPaste,
          shortcut: 'Ctrl+V',
          onSelect: async () => {
            const clip = await safeReadClipboard();
            if (!clip) {
              showToast('클립보드에서 텍스트를 읽을 수 없습니다.', 'error');
              return;
            }
            setInput(ta.value.slice(0, start) + clip + ta.value.slice(end));
          },
        },
        { type: 'separator' },
        {
          label: '빠른 프롬프트 삽입',
          icon: Sparkles,
          children: [
            {
              label: '코드 리뷰 & 회귀 점검',
              icon: Code2,
              onSelect: () => queuePromptText('변경된 코드를 검토하고 잠재적 버그와 회귀 이슈를 철저히 점검해줘.'),
            },
            {
              label: '모바일 반응형 점검',
              icon: Eye,
              onSelect: () => queuePromptText('모바일 브라우저(375px~430px)에서 레이아웃 깨짐이나 오버플로우가 없는지 점검하고 수정해줘.'),
            },
            {
              label: '에러 원인 분석 & 수정',
              icon: Bug,
              onSelect: () => queuePromptText('아래 오류의 근본 원인을 파악하고 최소 변경으로 안전하게 수정해줘:\n\n'),
            },
            {
              label: '핵심 요약 & 액션 아이템',
              icon: FileText,
              onSelect: () => queuePromptText('위 내용을 핵심 요약과 실행 가능한 액션 아이템으로 정리해줘.'),
            },
          ],
        },
        {
          label: '파일 첨부...',
          icon: Paperclip,
          onSelect: () => fileInputRef.current?.click(),
        },
        {
          label: '시스템 프롬프트 관리...',
          icon: ScrollText,
          onSelect: () => setPromptModalOpen(true),
        },
        { type: 'separator' },
        {
          label: canSteer ? '메시지 전달' : '전송',
          icon: Send,
          shortcut: 'Enter',
          disabled: (streamingHere && !canSteer) || !draftReady,
          onSelect: () => handleSend(),
        },
        {
          label: '입력창 비우기',
          icon: Eraser,
          danger: true,
          disabled: !input,
          onSelect: () => setInput(''),
        },
      ],
    });
  };

  const handleInspectorContextMenu = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    if (!openFile) return;
    const ta = e.currentTarget;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const sel = ta.value.slice(start, end);

    openContextMenu(e, {
      title: openFile.path.split('/').pop() || openFile.path,
      subtitle: openFile.dirty ? `${openFile.path} (수정됨)` : openFile.path,
      items: [
        {
          label: sel ? '선택 코드 복사' : '파일 전체 복사',
          icon: Copy,
          shortcut: 'Ctrl+C',
          onSelect: () => copyText(sel || openFile.content, '코드를 복사했습니다.'),
        },
        {
          label: '잘라내기',
          icon: Scissors,
          disabled: !sel,
          onSelect: async () => {
            await copyText(sel, '잘라내어 복사했습니다.');
            setOpenFile((prev) =>
              prev ? { ...prev, content: ta.value.slice(0, start) + ta.value.slice(end), dirty: true } : null
            );
          },
        },
        {
          label: '붙여넣기',
          icon: ClipboardPaste,
          onSelect: async () => {
            const clip = await safeReadClipboard();
            if (!clip) {
              showToast('클립보드에서 텍스트를 읽을 수 없습니다.', 'error');
              return;
            }
            setOpenFile((prev) =>
              prev ? { ...prev, content: ta.value.slice(0, start) + clip + ta.value.slice(end), dirty: true } : null
            );
          },
        },
        { type: 'separator' },
        {
          label: '파일 저장',
          icon: Save,
          shortcut: 'Ctrl+S',
          disabled: !openFile.dirty || savingFile,
          onSelect: handleSaveInspectorFile,
        },
        ...(sel
          ? [
              {
                label: '선택 코드 AI에게 설명/수정 요청',
                icon: Sparkles,
                onSelect: () => {
                  if (!isDesktop) setRightOpen(false);
                  queuePromptText(`\`${openFile.path}\`의 아래 코드를 분석하고 개선안을 제안해줘:\n\`\`\`\n${sel}\n\`\`\``);
                },
              },
            ]
          : []),
        {
          label: '현재 파일 프롬프트에 첨부',
          icon: Plus,
          onSelect: async () => {
            await attachWorkspaceFile(openFile.workspace, openFile.path);
            showToast(`"${openFile.path}" 첨부됨`, 'success');
          },
        },
        {
          label: '파일 경로 복사',
          icon: Copy,
          onSelect: () => copyText(openFile.path, '파일 경로를 복사했습니다.'),
        },
        { type: 'separator' },
        {
          label: '파일 닫기',
          icon: X,
          onSelect: async () => {
            if (await mayCloseFile()) setOpenFile(null);
          },
        },
      ],
    });
  };

  const handleTimelineContextMenu = (e: React.MouseEvent) => {
    const selectedText = window.getSelection()?.toString().trim() || '';
    const items: ContextMenuItem[] = [];

    if (selectedText) {
      items.push(
        {
          label: '선택 텍스트 복사',
          icon: Copy,
          onSelect: () => copyText(selectedText, '선택한 텍스트를 복사했습니다.'),
        },
        {
          label: '선택 텍스트로 AI에게 질문',
          icon: Sparkles,
          onSelect: () => queuePromptText(`다음 내용에 대해 설명해줘:\n\n> ${selectedText.replace(/\n/g, '\n> ')}`),
        },
        { type: 'separator' }
      );
    }

    items.push(
      {
        label: mode === 'agent' ? '새 에이전트 세션' : '새 대화 시작',
        icon: Plus,
        onSelect: createNewSession,
      },
      {
        label: '시스템 프롬프트 설정...',
        icon: ScrollText,
        onSelect: () => setPromptModalOpen(true),
      },
      {
        label: '고급 파라미터 토글',
        icon: SlidersHorizontal,
        onSelect: () => setShowParams((v) => !v),
      },
      ...(activeSession && activeSession.messages.length > 0
        ? [
            { type: 'separator' as const },
            {
              label: '현재 대화 Markdown 내보내기',
              icon: Download,
              onSelect: () => {
                const safeName = activeSession.title.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 48) || 'chat';
                downloadTextFile(`${safeName}.md`, sessionToMarkdown(activeSession), 'text/markdown;charset=utf-8');
                showToast('대화를 Markdown 파일로 저장했습니다.', 'success');
              },
            },
          ]
        : []),
      { type: 'separator' },
      {
        label: '맨 위로 스크롤',
        icon: ArrowUp,
        onSelect: () => {
          stickToBottomRef.current = false;
          timelineRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        },
      },
      {
        label: '맨 아래로 스크롤',
        icon: ArrowDown,
        onSelect: () => {
          stickToBottomRef.current = true;
          scrollTimelineToBottom(true);
        },
      }
    );

    openContextMenu(e, {
      title: mode === 'agent' ? 'Agent 타임라인' : '대화 타임라인',
      subtitle: activeSession?.title,
      items,
    });
  };

  const spliceTreeChildren = (
    nodes: FileTreeNode[],
    targetPath: string,
    children: FileTreeNode[]
  ): FileTreeNode[] =>
    nodes.map((n) => {
      if (n.path === targetPath) return { ...n, children };
      if (n.children) return { ...n, children: spliceTreeChildren(n.children, targetPath, children) };
      return n;
    });

  const handleToggleDir = async (wsRoot: string, node: FileTreeNode) => {
    const dirKey = `${wsRoot}::${node.path}`;
    const nextExpanded = !expandedDirs[dirKey];
    setExpandedDirs((prev) => ({ ...prev, [dirKey]: nextExpanded }));
    if (nextExpanded && node.children === undefined) {
      try {
        const res = await api.getTree(wsRoot, node.path, 2);
        setWorkspaceTrees((prev) => ({
          ...prev,
          [wsRoot]: spliceTreeChildren(prev[wsRoot] || [], node.path, res.tree),
        }));
      } catch {}
    }
  };

  const renderFileTree = (wsRoot: string, nodes: FileTreeNode[], depth = 0) =>
    nodes.map((node) => {
      const dirKey = `${wsRoot}::${node.path}`;
      const isExpanded = Boolean(expandedDirs[dirKey]);
      if (node.type === 'directory') {
        return (
          <div key={dirKey}>
            <div
              onContextMenu={(e) => handleDirContextMenu(e, wsRoot, node, isExpanded)}
              className="group flex items-center gap-1 rounded-xl hover:bg-[#33353d]/45 pr-1"
            >
              <button
                type="button"
                onClick={() => handleToggleDir(wsRoot, node)}
                className="flex-1 min-w-0 flex items-center gap-1.5 py-1.5 sm:py-1 px-2 text-left text-xs text-slate-300 cursor-pointer"
                style={{ paddingLeft: `${depth * 12 + 8}px` }}
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                )}
                <Folder className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
                <span className="truncate">{node.name}</span>
              </button>
              <button
                type="button"
                title="폴더 메뉴"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDirContextMenu(e, wsRoot, node, isExpanded);
                }}
                className="opacity-100 md:opacity-0 md:group-hover:opacity-100 p-1 rounded-lg hover:bg-[#33353d]/45 text-slate-400 hover:text-white cursor-pointer shrink-0"
              >
                <MoreVertical className="w-3 h-3" />
              </button>
            </div>
            {isExpanded && node.children && renderFileTree(wsRoot, node.children, depth + 1)}
          </div>
        );
      }
      return (
        <div
          key={dirKey}
          onContextMenu={(e) => handleFileContextMenu(e, wsRoot, node)}
          className="group flex items-center gap-1 py-1.5 sm:py-1 pr-1 rounded-xl hover:bg-[#33353d]/45 text-xs text-slate-300"
          style={{ paddingLeft: `${depth * 12 + 22}px` }}
        >
          <button
            type="button"
            onClick={() => openFileInInspector(wsRoot, node.path)}
            className="flex items-center gap-1.5 flex-1 min-w-0 text-left cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5 text-sky-400/80 shrink-0" />
            <span className="truncate">{node.name}</span>
          </button>
          <button
            type="button"
            title="프롬프트에 첨부"
            onClick={() => attachWorkspaceFile(wsRoot, node.path)}
            className="opacity-100 md:opacity-0 md:group-hover:opacity-100 p-1 rounded-lg hover:bg-indigo-500/25 text-indigo-300 cursor-pointer shrink-0"
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="파일 메뉴"
            onClick={(e) => {
              e.stopPropagation();
              handleFileContextMenu(e, wsRoot, node);
            }}
            className="opacity-100 md:opacity-0 md:group-hover:opacity-100 p-1 rounded-lg hover:bg-[#33353d]/45 text-slate-400 hover:text-white cursor-pointer shrink-0"
          >
            <MoreVertical className="w-3 h-3" />
          </button>
        </div>
      );
    });

  const messageActions = {
    onApprove: useMessageAction(handleApproval),
    onErrorAction: useMessageAction(handleErrorAction),
    onMessageContextMenu: useMessageAction(handleMessageContextMenu),
    onCodeContextMenu: useMessageAction(handleCodeContextMenu),
    onToolContextMenu: useMessageAction(handleToolContextMenu),
    onOpenInCanvas: useMessageAction(openCodeInCanvas),
    onAttachMediaUrl: useMessageAction(async (url: string, kind: 'image' | 'video' | 'audio', name?: string) => {
      try {
        const dataUrl = await urlToDataUrl(url);
        const mimeMatch = dataUrl.match(/^data:([^;]+);/i);
        setAttachments((prev) => [
          ...prev,
          {
            id: uid(),
            kind,
            name: name || extractFilenameFromUrl(url, 'media'),
            mimeType: mimeMatch ? mimeMatch[1] : kind === 'video' ? 'video/mp4' : kind === 'audio' ? 'audio/mpeg' : 'image/png',
            dataUrl,
            url,
          },
        ]);
        showToast('입력창에 첨부했습니다.', 'success');
        setTimeout(() => textareaRef.current?.focus(), 60);
      } catch (err: any) {
        showToast(`첨부 실패: ${err?.message || '오류'}`, 'error');
      }
    }),
  };

  // Temperature, length and Venice parameters: beside the panel buttons on a phone, among the unfolded settings on a desktop.
  // 버튼 아래 가장자리에서 펼쳐짐 (머리줄이 화면 맨 위라 가운데 펼침은 위로 넘침)
  const paramsPopover = (
    <GlassPopover open={showParams} onOpenChange={(o) => setShowParams(o)} from="top">
      <GlassPopoverTrigger
        aria-label="고급 파라미터 / 시스템 프롬프트"
        title="고급 파라미터 / 시스템 프롬프트"
        className={isDesktop ? '!h-8 !px-3.5 !text-xs' : '!h-8 !w-8 !px-0'}
      >
        <SlidersHorizontal />
        {isDesktop && '파라미터'}
      </GlassPopoverTrigger>
      {/* 스크롤 틀을 두지 않음: 슬라이더·스위치의 렌즈가 제 칸 밖으로 부풀어 오를 때 잘리지 않게 */}
      <GlassPopoverContent over="edge" side="bottom" align={isDesktop ? 'center' : 'end'} className="w-80">
        <div className="flex items-center justify-between gap-2">
          <GlassPopoverTitle className="!text-sm">Model &amp; Venice Parameters</GlassPopoverTitle>
          <GlassPopoverClose aria-label="닫기" className="!h-8 !w-8 !px-0">
            <X />
          </GlassPopoverClose>
        </div>
        {/* 소수 눈금이라 슬라이더 자체 값 표시(반올림 정수) 대신 오른쪽 위에 실제 값 */}
        <div className="relative px-1 [&_label]:!text-slate-200">
          <RangeSlider
            label={mode === 'chat' && activePromptId === 'ultra-quality'
              ? `Temperature · Ultra 권장 ${ULTRA_TEMPERATURE}` : 'Temperature'}
            size="sm"
            theme="dark"
            showValue={false}
            min={0}
            max={1.5}
            step={0.05}
            value={temperature}
            onChange={(v) => setTemperature(Math.round(v * 100) / 100)}
            color="#6366f1"
          />
          <span className="pointer-events-none absolute right-2 top-0 text-[13px] font-mono text-indigo-300 tabular-nums">
            {temperature}
          </span>
        </div>
        <div className="space-y-1.5">
          <label className="block px-1 text-[11px] text-slate-400" htmlFor="venice-max-tokens">
            Max Completion Tokens (0 = auto)
          </label>
          <GlassInput
            id="venice-max-tokens"
            size="sm"
            type="number"
            min={0}
            max={65536}
            value={String(maxTokens)}
            onValueChange={(v: string) => setMaxTokens(Number(v))}
            clearable={false}
            className="w-full"
            inputClassName="font-mono"
          />
        </div>
        {/* 켜고 끄는 설정 → Switch (이름은 왼쪽 끝, 스위치는 오른쪽 끝) */}
        <div className="flex flex-col gap-2.5 px-1 [&>div]:!flex [&>div]:w-full [&>div]:justify-between [&_label>span]:!text-slate-200">
          <Switch
            label="Web Search Citations"
            labelSide="left"
            size="sm"
            theme="dark"
            color="#6366f1"
            checked={webCitations}
            onChange={setWebCitations}
          />
          <Switch
            label="Scrape URLs in Prompt"
            labelSide="left"
            size="sm"
            theme="dark"
            color="#6366f1"
            checked={webScraping}
            onChange={setWebScraping}
          />
        </div>
        <div>
          <div className="flex items-center justify-between px-1">
            <label className="text-[11px] text-slate-400" htmlFor="venice-param-system-prompt">
              System Prompt ({activePromptLabel})
            </label>
            <button
              type="button"
              onClick={() => {
                setShowParams(false);
                setPromptModalOpen(true);
              }}
              className="text-[11px] text-indigo-300 hover:underline cursor-pointer"
            >
              프리셋/편집기 열기 →
            </button>
          </div>
          <textarea
            id="venice-param-system-prompt"
            rows={3}
            value={systemPrompt}
            onChange={(e) => {
              setSystemPrompt(e.target.value);
              setActivePromptId('custom-edited');
            }}
            placeholder="추가 지침을 입력하세요..."
            className="w-full mt-1 px-3 py-2 rounded-2xl bg-[#23252e]/45 border border-white/10 focus:border-[#3291FF]/60 text-xs font-mono text-slate-200 placeholder:text-slate-500 outline-none resize-none"
          />
        </div>
      </GlassPopoverContent>
    </GlassPopover>
  );

  return (
    <div
      className="flex h-full w-full overflow-hidden relative"
      onDragOver={(e) => {
        // Only files: dragging selected text into the message box stays the browser's
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => {
        setDragOver(false);
        if (!e.dataTransfer.files?.length) return;
        e.preventDefault();
        handleFilesSelected(e.dataTransfer.files);
      }}
    >
      {/* Drag-and-drop Overlay */}
      {dragOver && (
        <div
          className="fixed inset-0 z-50 bg-[#0a0b0f]/85 backdrop-blur-md flex items-center justify-center p-8"
          onDragLeave={() => setDragOver(false)}
        >
          <div className="border-2 border-dashed border-indigo-400/70 rounded-3xl px-14 py-12 text-center bg-indigo-500/10">
            <Sparkles className="w-10 h-10 text-indigo-300 mx-auto mb-3" />
            <p className="text-base font-semibold text-white">파일을 여기에 놓으세요</p>
            <p className="text-xs text-slate-400 mt-1">이미지 · 영상 · 오디오 · PDF/DOCX · 코드 파일 모두 모델에 맞게 자동 처리됩니다</p>
          </div>
        </div>
      )}

      {/* Left Sidebar (Slide-over drawer on mobile/tablet, docked on desktop lg+) */}
      {leftOpen && (
        <>
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs z-30 lg:hidden"
            onClick={() => setLeftOpen(false)}
          />
          {/* Below md the phone tab bar (App.tsx, bottom 54 px + safe area) sits above this drawer's layer: keep its last button clear of it */}
          <aside className="floating-panel fixed inset-y-0 left-0 z-40 w-[85vw] max-w-[300px] lg:static lg:z-auto lg:w-[272px] shrink-0 bg-[#0d0f16] border-r border-white/[0.07] flex flex-col h-full shadow-2xl lg:shadow-none max-md:pb-[calc(4rem+env(safe-area-inset-bottom,0px))]">
            <div className="p-2.5 border-b border-white/[0.07] flex items-center gap-2">
              {mode === 'agent' ? (
                <StudioTabs
                  aria-label="사이드바 보기"
                  size="sm"
                  value={leftTab}
                  onValueChange={(next) => setLeftTab(next)}
                  options={[
                    { value: 'files', label: 'Workspace' },
                    { value: 'sessions', label: `Sessions (${totalModeSessions})` },
                  ]}
                  highlightClassName="bg-white/90 dark:bg-indigo-500/45"
                  className="flex-1 min-w-0 [&_[role=radio]]:flex-1"
                />
              ) : (
                <GlassButton
                  size="sm"
                  material="tinted"
                  onClick={() => {
                    createNewSession();
                    if (!isDesktop) setLeftOpen(false);
                  }}
                  iconPosition="start"
                  icon={<Plus className="text-indigo-300" />}
                  title="새 대화 시작 (Ctrl+Shift+O)"
                  className={`${GLASS_QUIET} !text-xs flex-1`}
                >
                  새 대화 시작
                </GlassButton>
              )}
              <GlassButton
                size="sm"
                material="tinted"
                onClick={() => setLeftOpen(false)}
                aria-label="닫기"
                title="닫기"
                icon={<X />}
                className={`${GLASS_QUIET} ${GLASS_ICON_SM} lg:!hidden`}
              />
            </div>

            {leftTab === 'files' && mode === 'agent' ? (
              <div className="flex-1 flex flex-col overflow-hidden">
                {/* Workspace Header (one folder at a time) */}
                <div className="px-2.5 py-2 border-b border-white/[0.06] flex items-center justify-between gap-1.5 bg-[#0f121b]">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 truncate">
                    Workspace
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <GlassButton
                      size="sm"
                      material="tinted"
                      onClick={() => setFolderModalOpen(true)}
                      title="작업 폴더 변경 (한 번에 하나의 폴더)"
                      iconPosition="start"
                      icon={<FolderOpen />}
                      className={`${GLASS_ON.indigo} !text-xs`}
                    >
                      폴더 변경
                    </GlassButton>
                    <GlassButton
                      size="sm"
                      material="tinted"
                      onClick={() => {
                        void refreshAllWorkspaces(workspacePaths);
                      }}
                      aria-label="새로고침"
                      title="새로고침"
                      icon={<RefreshCw />}
                      className={`${GLASS_QUIET} ${GLASS_ICON_SM}`}
                    />
                  </div>
                </div>

                {/* Workspace folder section */}
                <div
                  onContextMenu={handleWorkspaceBlankContextMenu}
                  className="flex-1 overflow-y-auto p-1.5 space-y-2"
                >
                  {workspacePaths.map((wsRoot) => {
                    const isPrimary = normalizeWsKey(wsRoot) === normalizeWsKey(workspacePath);
                    const isCollapsed = Boolean(collapsedRoots[wsRoot]);
                    const treeNodes = workspaceTrees[wsRoot] || [];
                    const wsGit = workspaceGits[wsRoot];
                    const name = wsBasename(wsRoot);

                    return (
                      <div
                        key={wsRoot}
                        className={`rounded-xl border overflow-hidden ${
                          isPrimary
                            ? 'bg-[#191b24]/45 border-indigo-400/25'
                            : 'bg-[#161822]/45 border-white/[0.07]'
                        }`}
                      >
                        <div
                          onContextMenu={(e) => {
                            e.stopPropagation();
                            handleWorkspaceRootContextMenu(e, wsRoot);
                          }}
                          className="group flex items-center gap-1 px-1.5 py-1.5 bg-[#1e2029]/45 border-b border-white/[0.05]"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedRoots((prev) => ({ ...prev, [wsRoot]: !prev[wsRoot] }))
                            }
                            className="flex items-center gap-1 flex-1 min-w-0 text-left cursor-pointer"
                            title={wsRoot}
                          >
                            {isCollapsed ? (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            )}
                            <FolderOpen
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isPrimary ? 'text-indigo-400' : 'text-amber-400/80'
                              }`}
                            />
                            <span className="text-xs font-mono font-medium text-slate-200 truncate">
                              {name}
                            </span>
                            {isPrimary && (
                              <span className="px-1 py-0.2 rounded bg-indigo-500/25 text-indigo-200 text-[9.5px] font-semibold shrink-0">
                                기본
                              </span>
                            )}
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCreateFileInDir(wsRoot, '')}
                              className="p-1 rounded-lg hover:bg-[#33353d]/45 text-slate-400 hover:text-white cursor-pointer"
                              title="루트에 새 파일"
                            >
                              <FilePlus2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCreateFolderInDir(wsRoot, '')}
                              className="p-1 rounded-lg hover:bg-[#33353d]/45 text-slate-400 hover:text-white cursor-pointer"
                              title="루트에 새 폴더"
                            >
                              <FolderPlus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleWorkspaceRootContextMenu(e, wsRoot);
                              }}
                              className="p-1 rounded-lg hover:bg-[#33353d]/45 text-slate-400 hover:text-white cursor-pointer"
                              title="워크스페이스 메뉴"
                            >
                              <MoreVertical className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {!isCollapsed && (
                          <>
                            {wsGit?.isRepo && (
                              <div className="px-2.5 py-1 border-b border-white/[0.05] bg-black/20 flex items-center justify-between text-[10.5px]">
                                <span className="inline-flex items-center gap-1 text-emerald-300 font-mono truncate">
                                  <GitBranch className="w-2.5 h-2.5 shrink-0" /> {wsGit.branch}
                                </span>
                                <span className="text-slate-400 font-mono shrink-0">
                                  {wsGit.files.length} changed
                                </span>
                              </div>
                            )}
                            <div className="p-1">
                              {treeNodes.length === 0 ? (
                                <div className="px-2 py-2 text-[11px] text-slate-500">비어 있거나 로딩 중...</div>
                              ) : (
                                renderFileTree(wsRoot, treeNodes)
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="p-2 border-t border-white/[0.06]">
                  <GlassButton
                    size="sm"
                    material="tinted"
                    onClick={() => {
                      createNewSession();
                      if (!isDesktop) setLeftOpen(false);
                    }}
                    iconPosition="start"
                    icon={<Plus className="text-indigo-300" />}
                    title="새 에이전트 세션 (Ctrl+Shift+O)"
                    className={`${GLASS_QUIET} !text-xs w-full`}
                  >
                    새 에이전트 세션
                  </GlassButton>
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                <button
                type="button"
                onClick={() => {
                  setRightTab('canvas');
                  setRightOpen((v) => (rightTab === 'canvas' ? !v : true));
                }}
                className={`${mode === 'agent' ? 'hidden sm:inline-flex' : 'inline-flex'} p-1.5 rounded-xl border transition cursor-pointer ${
                  rightOpen && rightTab === 'canvas'
                    ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
                    : 'border-transparent hover:bg-[#33353d]/45 text-slate-400'
                }`}
                title="Canvas / Artifacts 대형 분할 뷰"
                aria-label="Canvas / Artifacts 대형 분할 뷰"
              >
                <Layers className="w-4 h-4" />
              </button>

              {mode === 'agent' && (
                  <GlassButton
                    size="sm"
                    material="tinted"
                    onClick={() => {
                      createNewSession();
                      if (!isDesktop) setLeftOpen(false);
                    }}
                    iconPosition="start"
                    icon={<Plus className="text-indigo-300" />}
                    title="새 에이전트 세션 (Ctrl+Shift+O)"
                    className={`${GLASS_QUIET} !text-xs w-full !mb-2`}
                  >
                    새 에이전트 세션
                  </GlassButton>
                )}
                {/* 목록 위 검색 칸: 유리 입력 칸 (지우기 = 칸 끝에서 떨어져 나오는 방울) */}
                <div className="mb-2">
                  <GlassInput
                    size="sm"
                    value={sessionSearch}
                    onValueChange={(v: string) => setSessionSearch(v)}
                    placeholder={isDesktop ? '세션 검색 (Ctrl+K)' : '세션 제목 · 내용 검색...'}
                    aria-label="세션 검색"
                    clearLabel="지우기"
                    start={<Search className="text-slate-500" />}
                    className="w-full"
                  />
                </div>
                {visibleSessions.length === 0 ? (
                  <div className="text-center py-10 text-xs text-slate-500">
                    {sessionSearch.trim() ? '검색 결과가 없습니다.' : '저장된 대화가 없습니다.'}
                  </div>
                ) : (
                  sessionTreeRows.map(({ session: s, level, childCount, collapsed }, row) => {
                    const rv = runtime[s.id];
                    const period = level === 0 && !sessionSearch.trim() ? periodOf(s.updatedAt) : null;
                    const above = period ? sessionTreeRows.slice(0, row).reverse().find((r) => r.level === 0) : undefined;
                    const startsPeriod = period !== null && (!above || periodOf(above.session.updatedAt) !== period);
                    const isChild = level > 0;
                    // The run result as text: always for child sessions / agents and running work, and for a
                    // top-level session whenever its last run did not simply complete (검증 보류, 실패 …)
                    const resultKey = runtimeOutcomeKey(rv, s.plan);
                    const showResult = Boolean(
                      rv &&
                        (isRuntimeActive(rv) || isChild || s.kind === 'agent' ||
                          (resultKey && resultKey !== 'completed' && resultKey !== 'verified' && resultKey !== 'ended'))
                    );
                    return (
                    <React.Fragment key={s.id}>
                    {startsPeriod && (
                      <h3 className={`px-2.5 pb-1 text-[11px] font-semibold text-slate-400 ${row === 0 ? 'pt-1' : 'pt-3'}`}>{period}</h3>
                    )}
                    <div
                      onClick={() => {
                        if (s.id === activeSessionId) refetchSession(s.id);
                        setActiveSessionId(s.id);
                        setStreamError('');
                        if (s.model) setModelId(s.model);
                        if (!isDesktop) setLeftOpen(false);
                      }}
                      onContextMenu={(e) => handleSessionContextMenu(e, s)}
                      style={level > 0 ? { marginLeft: Math.min(level, 6) * 12 } : undefined}
                      className={`group relative flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl cursor-pointer transition ${
                        s.id === activeSessionId
                          ? 'bg-indigo-500/18 border border-indigo-400/30 text-white'
                          : 'hover:bg-[#33353d]/45 text-slate-300 border border-transparent'
                      }`}
                      title={`${s.title}
UUID: ${s.id}`}
                    >
                      {isChild && (
                        <span className="pointer-events-none absolute -left-[7px] top-0 bottom-1/2 w-[7px] border-l border-b border-white/15 rounded-bl-md" />
                      )}
                      {childCount > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCollapsedTree((prev) => {
                              const next = new Set(prev);
                              if (next.has(s.id)) next.delete(s.id);
                              else next.add(s.id);
                              return next;
                            });
                          }}
                          className="shrink-0 -ml-1 inline-flex items-center justify-center min-w-6 min-h-6 rounded-lg hover:bg-[#33353d]/45 text-slate-400 cursor-pointer"
                          title={collapsed ? `자식 ${childCount}개 펼치기` : '자식 접기'}
                          aria-label={collapsed ? `자식 세션 ${childCount}개 펼치기` : '자식 세션 접기'}
                          aria-expanded={!collapsed}
                        >
                          <ChevronDown aria-hidden className={`w-3 h-3 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
                        </button>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <KindIcon session={s} />
                          <span className="text-[13px] font-medium truncate">{s.title}</span>
                          {rv && rv.unreadReports > 0 && (
                            <span className="shrink-0 px-1 rounded bg-amber-500/20 text-[9.5px] text-amber-200 tabular-nums" title="읽지 않은 자식 보고">
                              {rv.unreadReports}
                              <span className="sr-only">건 읽지 않은 자식 보고</span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                          {showResult && <RuntimeOutcomeBadge view={rv} plan={s.plan} />}
                          <time dateTime={s.updatedAt} title={fullTime(s.updatedAt)} className="shrink-0 text-[11px] text-slate-400">
                            {shortTime(s.updatedAt)}
                          </time>
                          <span className="text-[11px] font-mono text-slate-500 truncate">
                            {isChild || s.kind === 'agent' ? `${shortId(s.id)} · ${s.model}` : s.model}
                            {childCount > 0 ? ` · 자식 ${childCount}` : ''}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {isRuntimeActive(rv) && (
                          <button
                            type="button"
                            title="백그라운드 실행 중지"
                            aria-label={`${s.title} 실행 중지`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRuntimeStop(s.id);
                            }}
                            className="inline-flex items-center justify-center min-w-6 min-h-6 p-1 rounded-lg hover:bg-rose-500/20 text-rose-300 cursor-pointer"
                          >
                            <Square aria-hidden className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="세션 메뉴"
                          aria-label={`${s.title} 메뉴`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSessionContextMenu(e, s);
                          }}
                          className={`${ROW_ACTION} hover:bg-[#33353d]/45 text-slate-400 hover:text-white cursor-pointer`}
                        >
                          <MoreVertical aria-hidden className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="삭제"
                          aria-label={`${s.title} 삭제`}
                          onClick={(e) => handleDeleteSession(s, e)}
                          className={`${ROW_ACTION} hover:bg-rose-500/20 text-slate-500 hover:text-rose-300 cursor-pointer`}
                        >
                          <Trash2 aria-hidden className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    </React.Fragment>
                    );
                  })
                )}
              </div>
            )}
          </aside>
        </>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-[#0a0b0f]">
        {/* Top Header (Compact 2-row swipeable on mobile, single fluid wrap on desktop) */}
        <header className="@container tap-area px-2.5 sm:px-4 py-2 border-b border-white/[0.07] bg-[#0d1018]/90 backdrop-blur-md z-20 shrink-0">
          {/* Desktop: one row, or two when the window is small (rowFit.ts); unfolding adds the rest below a line */}
          <div ref={headerRowRef} className="flex flex-col lg:flex-row lg:items-center gap-2 lg:gap-y-1 lg:flex-wrap">
          {isDesktop && headerFit.rows === 2 && <div data-aside aria-hidden className="order-2 basis-full" />}
          {isDesktop && headerMore && <div data-aside aria-hidden className="order-11 basis-full border-t border-white/[0.08]" />}
          {/* Primary Bar: Sidebar toggle + ModelPicker + Right Action Icons */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 w-full lg:w-auto lg:contents">
            <GlassButton
              size="sm"
              material="tinted"
              onClick={() => setLeftOpen((v) => !v)}
              aria-label="사이드바 토글"
              aria-pressed={leftOpen}
              title="사이드바 열기/닫기 (Ctrl+\)"
              icon={<PanelLeft />}
              className={`${GLASS_QUIET} ${GLASS_ICON_SM}`}
            />

            <ModelPicker models={textModels} selectedId={modelId} onSelect={setModelId} mode={mode} />

            {/* Action buttons positioned at top-right on mobile AND right end on desktop:
                파라미터 = 그 자리에서 펼쳐지는 유리 팝오버, 오른쪽 서랍 토글 = 유리 하나를 나눠 쓰는 버튼 묶음 (열린 패널은 몸 안의 옅은 알약) */}
            <div className={`ml-auto flex items-center gap-2 relative shrink-0 ${headerFit.rows === 2 ? 'lg:order-1' : 'lg:order-10'}`}>
              <GlassButton
                size="sm"
                material="tinted"
                onClick={toggleHeaderMore}
                aria-expanded={headerMore}
                aria-label={`대화 설정 ${headerMore ? '접기' : '펼치기'}${headerFlags.length ? ` (켜짐: ${headerFlags.map((f) => f.label).join(', ')})` : ''}`}
                title="대화 설정: 모델 라우팅, 프롬프트, 사진, 웹 검색, 추론 강도, 백그라운드, 사용량"
                iconPosition="start"
                icon={<MoreHorizontal />}
                className={`${headerMore ? GLASS_ON.indigo : GLASS_QUIET} max-lg:w-8 max-lg:!px-0 !text-xs`}
              >
                {/* What is set, readable without unfolding (desktop) */}
                <span className="hidden lg:inline-flex items-center gap-2 font-medium">
                  <span data-name className={!headerMore && headerNamed ? 'hidden' : ''}>{headerMore ? '접기' : '설정'}</span>
                  {/* Only what has no control of its own in the row */}
                  {headerFlags.map((f) => <span key={f.key} data-label="flag" data-of={f.key} className={`${!headerMore && headerNamed && flagsOut.includes(f) ? '' : 'hidden'} ${f.text}`}>{f.key === 'running' ? '실행 중' : f.label}</span>)}
                  {headerSummary.map((x) => <span key={x.key} data-label="plain" data-of={x.key} className={!headerMore && headerNamed && summaryOut.includes(x) ? '' : 'hidden'}>{x.label}</span>)}
                  {headerCost && <span data-label="always" className={`${!headerMore && headerNamed ? '' : 'hidden'} font-mono text-emerald-300`}>{headerCost}</span>}
                </span>
              </GlassButton>
              {flagsOut.length > 0 && !headerMore && !headerNamed && (
                <span aria-hidden data-aside className="absolute left-6 -top-0.5 z-10 flex gap-0.5 pointer-events-none">
                  {flagsOut.map((f) => <span key={f.label} className={`w-2 h-2 rounded-full ring-2 ring-[#0d1018] ${f.dot}`} />)}
                </span>
              )}
              {!isDesktop && paramsPopover}

              {/* Beside an open panel its own tabs do this job: hidden when the row gets narrow */}
              <GlassButtonGroup size="sm" aria-label="오른쪽 패널" className={`${GLASS_QUIET} ${rightOpen ? 'lg:!hidden lg:@min-[860px]:!inline-flex' : ''}`}>
                <GlassButtonGroupItem
                  onClick={() => {
                    setRightTab('canvas');
                    setRightOpen((v) => (rightTab === 'canvas' ? !v : true));
                  }}
                  aria-label="Canvas / Artifacts 대형 분할 뷰"
                  aria-pressed={rightOpen && rightTab === 'canvas'}
                  title="Canvas / Artifacts 대형 분할 뷰"
                  className={`!px-0 ${mode === 'agent' ? 'max-sm:!hidden' : ''} ${
                    rightOpen && rightTab === 'canvas' ? GROUP_ITEM_ON.indigo : ''
                  }`}
                >
                  <Layers />
                </GlassButtonGroupItem>

                {mode === 'agent' && (
                  <>
                    <GlassButtonGroupItem
                      onClick={() => {
                        setRightTab('browser');
                        setRightOpen((v) => (rightTab === 'browser' ? !v : true));
                      }}
                      aria-label="하이브리드 라이브 브라우저 제어"
                      aria-pressed={rightOpen && rightTab === 'browser'}
                      title="하이브리드 라이브 브라우저 제어 (내장 / CDP)"
                      className={`!px-0 max-sm:!hidden ${rightOpen && rightTab === 'browser' ? GROUP_ITEM_ON.sky : ''}`}
                    >
                      <Globe />
                    </GlassButtonGroupItem>
                    <GlassButtonGroupItem
                      onClick={() => {
                        setRightTab('terminal');
                        setRightOpen((v) => (rightTab === 'terminal' ? !v : true));
                      }}
                      aria-label="Windows PowerShell 터미널"
                      aria-pressed={rightOpen && rightTab === 'terminal'}
                      title="Windows PowerShell 터미널"
                      className={`!px-0 max-sm:!hidden ${rightOpen && rightTab === 'terminal' ? GROUP_ITEM_ON.indigo : ''}`}
                    >
                      <Terminal />
                    </GlassButtonGroupItem>
                    <GlassButtonGroupItem
                      onClick={() => {
                        setRightTab('git');
                        setRightOpen((v) => (rightTab === 'git' ? !v : true));
                      }}
                      aria-label="Git 워크플로우"
                      aria-pressed={rightOpen && rightTab === 'git'}
                      title="Git 워크플로우 (Stage · AI 커밋 · Push · Branch)"
                      className={`!px-0 max-sm:!hidden ${rightOpen && rightTab === 'git' ? GROUP_ITEM_ON.emerald : ''}`}
                    >
                      <GitBranch />
                    </GlassButtonGroupItem>
                    <GlassButtonGroupItem
                      onClick={() => {
                        setRightTab('checkpoints');
                        setRightOpen((v) => (rightTab === 'checkpoints' ? !v : true));
                      }}
                      aria-label="체크포인트 · Diff 원클릭 롤백"
                      aria-pressed={rightOpen && rightTab === 'checkpoints'}
                      title="체크포인트 · Diff 원클릭 롤백"
                      className={`!px-0 max-sm:!hidden ${rightOpen && rightTab === 'checkpoints' ? GROUP_ITEM_ON.emerald : ''}`}
                    >
                      <History />
                    </GlassButtonGroupItem>
                    <GlassButtonGroupItem
                      onClick={() => {
                        setRightTab('processes');
                        setRightOpen((v) => (rightTab === 'processes' ? !v : true));
                      }}
                      aria-label="백그라운드 개발 서버 & 라이브 로그"
                      aria-pressed={rightOpen && rightTab === 'processes'}
                      title="백그라운드 개발 서버 & 라이브 로그"
                      className={`!px-0 max-sm:!hidden ${rightOpen && rightTab === 'processes' ? GROUP_ITEM_ON.violet : ''}`}
                    >
                      <Server />
                    </GlassButtonGroupItem>
                    <GlassButtonGroupItem
                      onClick={() => {
                        setRightTab('inspector');
                        setRightOpen((v) => (rightTab === 'inspector' ? !v : true));
                      }}
                      aria-label="파일 인스펙터 패널 토글"
                      aria-pressed={rightOpen && rightTab === 'inspector'}
                      title="파일 인스펙터 패널 토글"
                      className={`!px-0 ${rightOpen && rightTab === 'inspector' ? GROUP_ITEM_ON.indigo : ''}`}
                    >
                      <PanelRight />
                    </GlassButtonGroupItem>
                  </>
                )}
              </GlassButtonGroup>
            </div>
          </div>

          {/* Second row. Below lg it shows the folder and permission mode (chat: web and thinking); "대화 설정" unfolds the rest,
              which wraps instead of running off the side. With the keyboard open or a low window only the unfolded row shows. */}
          {/* 줄의 컨트롤: 유리 버튼 sm(32px) · 하나만 고르는 모드는 StudioTabs sm · 값 고르기는 유리 버튼 묶음에서 자라는 GlassMenu. */}
          <div
            className={`items-center gap-2 w-full lg:w-auto lg:contents py-1 lg:py-0 ${
              headerMore ? `flex flex-wrap gap-y-3 pb-2 overflow-y-auto ${cramped ? 'max-h-[30dvh]' : 'max-h-[45dvh]'}` : cramped ? 'hidden' : 'flex min-w-0'
            }`}
          >
            {/* Agent Mode Controls */}
            {mode === 'agent' && (
              <>
                <div data-basic className="contents lg:flex lg:items-center lg:gap-2 lg:min-w-0 lg:order-3">
                <GlassButton
                  size="sm"
                  material="tinted"
                  onClick={handleWorkspacePillMenu}
                  onContextMenu={handleWorkspacePillMenu}
                  title={`작업 폴더: ${workspacePath}`}
                  iconPosition="start"
                  icon={<FolderOpen className="text-amber-400" />}
                  className={`${GLASS_QUIET} !text-xs font-mono !shrink min-w-0 max-w-[200px]`}
                >
                  <span className="truncate min-w-0">{wsBasename(workspacePath)}</span>
                </GlassButton>

                <StudioTabs
                  aria-label="권한 모드"
                  size="sm"
                  value={permissionMode}
                  onValueChange={(next) => {
                    const was = permissionMode;
                    setPermissionMode(next);
                    api.saveSettings({ permissionMode: next }).then(onSettingsChange).catch(() => {
                      setPermissionMode(was);
                      showToast('권한 모드를 저장하지 못했습니다.', 'error');
                    });
                  }}
                  options={(
                    [
                      { id: 'ask', label: 'Ask', fullLabel: 'Ask Approval', icon: ShieldAlert },
                      { id: 'auto-edits', label: 'Auto', fullLabel: 'Auto Edits', icon: ShieldCheck },
                      { id: 'full-auto', label: 'Full', fullLabel: 'Full Auto', icon: Zap },
                    ] as const
                  ).map((pm) => {
                    const Icon = pm.icon;
                    return {
                      value: pm.id,
                      'aria-label': pm.fullLabel,
                      icon: <Icon />,
                      label: (
                        <>
                          <span data-short className={headerFit.keys.includes('names') ? 'hidden' : ''}>{pm.label}</span>
                          <span data-fit="names" className={headerFit.keys.includes('names') ? '' : 'hidden'}>{pm.fullLabel}</span>
                        </>
                      ),
                    };
                  })}
                  highlightClassName={
                    permissionMode === 'full-auto' ? 'bg-white/90 dark:bg-amber-500/50' : 'bg-white/90 dark:bg-indigo-500/45'
                  }
                  className="shrink-0"
                />
                </div>
                <div data-fit="plan" className={fitClass('plan', 'order-4')}>
                <GlassButton
                  size="sm"
                  material="tinted"
                  onClick={() => {
                    const next = !planMode;
                    setPlanMode(next);
                    showToast(
                      next ? 'Plan 모드 활성화 — 파일 수정 없이 분석 및 계획 수립만 수행합니다.' : '일반 실행 모드로 전환했습니다.',
                      'info'
                    );
                  }}
                  aria-pressed={planMode}
                  title="Plan 모드 (/plan): 먼저 읽기 전용으로 코드베이스 분석 후 계획 승인 게이트 실행"
                  iconPosition="start"
                  icon={<ClipboardList />}
                  className={`${planMode ? GLASS_ON.amber : GLASS_QUIET} !text-xs`}
                >
                  {planMode ? 'Plan Only' : 'Plan'}
                </GlassButton>
                </div>
                <div data-fit="persistent" className={fitClass('persistent', 'order-4')}>
                <GlassButton
                  size="sm"
                  material="tinted"
                  onClick={togglePersistent}
                  aria-label="Persistent"
                  aria-pressed={persistentMode}
                  disabled={agentRunning || planMode || modelCaps.supportsFunctionCalling === false}
                  title={planMode ? '계획 승인 후 실행할 때 적용됩니다.'
                    : agentRunning ? '현재 실행을 중지하거나 마친 뒤 변경할 수 있습니다.'
                    : modelCaps.supportsFunctionCalling === false ? '도구 호출을 지원하는 모델에서 사용할 수 있습니다.'
                    : '이 세션에서 계획을 완료하고 검증할 때까지 자동으로 이어갑니다. 호출 비용이 늘어날 수 있습니다.'}
                  iconPosition="start"
                  icon={<InfinityIcon />}
                  className={`${persistentMode ? GLASS_ON.emerald : GLASS_QUIET} !text-xs shrink-0`}
                >
                  Persistent{persistentMode ? ' · ON' : ''}
                </GlassButton>
                </div>
              </>
            )}

            <div data-fit="router" className={fitClass('router', 'order-6')}>
            {/* Smart Model Router Pill */}
            <GlassButton
              size="sm"
              material="tinted"
              onClick={() => {
                const next = !smartRouter;
                setSmartRouter(next);
                api.saveSettings({ smartRouterEnabled: next }).then(onSettingsChange).catch(() => {});
                showToast(next ? '스마트 모델 자동 라우터 켜짐' : '스마트 모델 자동 라우터 꺼짐', 'info');
              }}
              aria-pressed={smartRouter}
              title="작업 난이도와 첨부파일(비전·영상·코딩)에 따라 최적 모델을 자동 선택"
              iconPosition="start"
              icon={<Cpu />}
              className={`${smartRouter ? GLASS_ON.violet : GLASS_QUIET} !text-xs`}
            >
              {smartRouter ? 'Auto Route' : 'Manual'}
            </GlassButton>
            </div>
            <div data-fit="prompt" className={fitClass('prompt', 'order-5')}>

            {/* System Prompt Preset Pill */}
            <GlassButton
              size="sm"
              material="tinted"
              onClick={() => setPromptModalOpen(true)}
              title="시스템 프롬프트 프리셋 선택 및 수동 편집"
              iconPosition="start"
              icon={<ScrollText />}
              className={`${
                systemPrompt.trim()
                  ? activePromptId === 'token-saver'
                    ? GLASS_ON.emerald
                    : GLASS_ON.indigo
                  : GLASS_QUIET
              } !text-xs`}
            >
              <span>Prompt: {activePromptLabel}</span>
              {activePromptTokens > 0 && (
                <span className="font-mono text-[10px] opacity-75">~{activePromptTokens}t</span>
              )}
            </GlassButton>
            </div>
            <div data-fit="uncensored" className={fitClass('uncensored', 'order-6')}>
            {/* Uncensored / Web Search / Reasoning / Character controls */}
            <GlassButton
              size="sm"
              material="tinted"
              onClick={() => setUncensoredDirect((v) => !v)}
              aria-pressed={uncensoredDirect}
              title="Venice 기본 시스템 프롬프트를 끄고 완전 무검열/직접 제어 모드로 실행"
              iconPosition="start"
              icon={<Flame />}
              className={`${uncensoredDirect ? GLASS_ON.emerald : GLASS_QUIET} !text-xs`}
            >
              {uncensoredDirect ? 'Direct Uncensored' : 'Venice Prompt'}
            </GlassButton>
            </div>
            <div data-fit="photos" className={fitClass('photos', 'order-6')}>

            <GlassButton
              size="sm" material="tinted" iconPosition="start" icon={<ImageIcon />}
              className={`${effectivePhotoMode !== 'off' ? GLASS_ON.emerald : GLASS_QUIET} !text-xs whitespace-nowrap`}
              title="자동은 짧은 주제어로 일반 웹과 공개 자료실에서 사진을 찾습니다. 웹을 끄면 대화 사진만 사용합니다. 대화 사진은 이 대화의 사진을 로컬에서 비교합니다. 사진을 첨부하고 ‘이전에 비슷한 사진 찾아줘’로 검색할 수 있습니다. 비전 입력 비용이 발생할 수 있습니다. 끔은 새 검색과 기억을 중지합니다."
              onClick={() => {
                const next = effectivePhotoMode === 'auto' ? 'local' : effectivePhotoMode === 'local' ? 'off' : 'auto';
                setPhotoMode(next);
                localStorage.setItem('venice.photoMode', next);
              }}
            >
              {effectivePhotoMode === 'off' ? '사진 끔' : effectivePhotoMode === 'local' ? '대화 사진' : '사진 자동'}
            </GlassButton>

            </div>

            {/* A chat always shows web and thinking; an agent header shows them when there is room */}
            <div data-fit={mode === 'agent' ? 'web' : undefined} data-basic={mode === 'agent' ? undefined : ''} className={mode === 'agent' ? fitClass('web', 'order-3') : HEADER_CHAT}>
            {/* 웹 검색 off / auto / on: 셋 중 하나 → StudioTabs (예전: 누를 때마다 돌아가는 버튼) */}
            {modelCaps.supportsWebSearch && (
              <div
                className={`shrink-0 inline-flex items-center gap-1.5 text-xs font-medium ${
                  webSearch !== 'off' ? 'text-sky-300' : 'text-slate-400'
                }`}
                title={mode === 'chat' && activePromptId === 'ultra-quality'
                  ? 'Ultra는 검색 금지 요청을 우선하며, 제공 자료만으로 처리할 수 있는 작업은 검색을 생략합니다.'
                  : 'Venice 프라이빗 웹 검색'}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Web</span>
                <StudioTabs
                  aria-label="Venice 프라이빗 웹 검색"
                  size="sm"
                  value={webSearch}
                  onValueChange={(next) => setWebSearch(next)}
                  options={[
                    { value: 'off', label: 'off' },
                    { value: 'auto', label: 'auto' },
                    { value: 'on', label: 'on' },
                  ]}
                  highlightClassName={webSearch !== 'off' ? 'bg-white/90 dark:bg-sky-500/45' : 'bg-white/90 dark:bg-white/20'}
                />
              </div>
            )}

            </div>
            <div data-fit={mode === 'agent' ? 'think' : undefined} data-basic={mode === 'agent' ? undefined : ''} className={mode === 'agent' ? fitClass('think', 'order-3') : HEADER_CHAT}>
            {/* 추론 강도: 고르는 값 → 유리 버튼 묶음이 자라 메뉴가 되는 GlassMenu (라디오) */}
            {modelCaps.supportsReasoningEffort && modelCaps.reasoningEffortOptions && (
              <GlassMenu>
                <GlassButtonGroup size="sm" className={`${GLASS_QUIET} shrink-0`}>
                  <GlassMenuTrigger asChild>
                    <GlassButtonGroupItem title="Reasoning Effort" className="!text-xs text-indigo-200">
                      <Brain />
                      Think: {reasoningEffort || modelCaps.reasoningEffortOptions[0]}
                      <ChevronDown className="opacity-60" />
                    </GlassButtonGroupItem>
                  </GlassMenuTrigger>
                </GlassButtonGroup>
                <GlassMenuContent align="start">
                  <div className="max-h-[60vh] overflow-y-auto">
                    <GlassMenuRadioGroup value={reasoningEffort} onValueChange={(v) => chooseReasoningEffort(String(v))}>
                      {modelCaps.reasoningEffortOptions.map((opt) => (
                        <GlassMenuRadioItem key={opt} value={opt}>
                          Think: {opt}
                        </GlassMenuRadioItem>
                      ))}
                    </GlassMenuRadioGroup>
                  </div>
                </GlassMenuContent>
              </GlassMenu>
            )}

            </div>

            <div data-fit={mode === 'chat' ? 'character' : undefined} data-aside={mode === 'chat' ? undefined : ''} className={mode === 'chat' ? fitClass('character', 'order-4') : 'hidden'}>
            {/* Venice 캐릭터: 같은 방식의 GlassMenu (목록이 길면 메뉴 안에서 스크롤) */}
            {mode === 'chat' && characters.length > 0 && (
              <GlassMenu>
                <GlassButtonGroup size="sm" className={`${GLASS_QUIET} shrink-0`}>
                  <GlassMenuTrigger asChild>
                    <GlassButtonGroupItem title="Venice Character" className="!text-xs max-w-[175px]">
                      <UserCheck />
                      <span className="truncate min-w-0">
                        {characterSlug
                          ? characters.find((ch) => ch.slug === characterSlug)?.name || characterSlug
                          : 'Character: None'}
                      </span>
                      <ChevronDown className="opacity-60" />
                    </GlassButtonGroupItem>
                  </GlassMenuTrigger>
                </GlassButtonGroup>
                <GlassMenuContent align="start" className="max-w-[80vw]">
                  <div className="max-h-[60vh] overflow-y-auto">
                    <GlassMenuRadioGroup
                      value={characterSlug || NO_CHARACTER}
                      onValueChange={(v) => setCharacterSlug(v === NO_CHARACTER ? '' : String(v))}
                    >
                      <GlassMenuRadioItem value={NO_CHARACTER}>Character: None</GlassMenuRadioItem>
                      {characters.map((ch) => (
                        <GlassMenuRadioItem key={ch.slug} value={ch.slug}>
                          <span className="truncate">{ch.name}</span>
                        </GlassMenuRadioItem>
                      ))}
                    </GlassMenuRadioGroup>
                  </div>
                </GlassMenuContent>
              </GlassMenu>
            )}

            </div>
            {isDesktop && <div data-aside className={headerRest}>{paramsPopover}</div>}
            <div data-aside className={headerRest}>
            {/* 작업 백그라운드: command tasks (bg_start, dev-server panel), listed and stopped here */}
            {mode === 'agent' && (
              <CommandTasksButton
                sessionName={(id) => sessions.find((x) => x.id === id)?.title}
                activeSessionId={activeSession?.id}
                onToast={showToast}
              />
            )}

            </div>
            <div data-aside className={headerRest}>
            {/* 세션 백그라운드: background sessions / agents (runtime) */}
            {mode === 'agent' && (
              <BackgroundTasksButton
                runtime={runtime}
                connected={runtimeConnected}
                canOpen={(id) => sessions.some((x) => x.id === id && x.mode === mode)}
                onOpen={(id) => {
                  setActiveSessionId(id);
                  setStreamError('');
                  const t = sessions.find((x) => x.id === id);
                  if (t?.model) setModelId(t.model);
                }}
                onStop={handleRuntimeStop}
                planOf={(id) => sessions.find((x) => x.id === id)?.plan}
              />
            )}

            </div>
            <div data-aside className={headerRest}>
            {/* Session Token & Estimated Cost Meter */}
            {sessionMetrics.totalTokens > 0 && (
              <GlassButton
                size="sm"
                material="tinted"
                onClick={(e) => {
                  const summary = [
                    `Model: ${activeModel?.model_spec?.name || modelId}`,
                    `Input Tokens: ${sessionMetrics.promptTokens.toLocaleString()}`,
                    `Output Tokens: ${sessionMetrics.completionTokens.toLocaleString()}`,
                    `Total Tokens: ${sessionMetrics.totalTokens.toLocaleString()}`,
                    sessionMetrics.estimatedUsd !== null
                      ? `Estimated Cost: $${sessionMetrics.estimatedUsd.toFixed(4)}`
                      : null,
                    sessionMetrics.ctxLimit > 0
                      ? `Context Fill: ${sessionMetrics.ctxPercent}% (${sessionMetrics.lastPromptTokens.toLocaleString()} / ${sessionMetrics.ctxLimit.toLocaleString()})`
                      : null,
                  ]
                    .filter(Boolean)
                    .join('\n');
                  openContextMenu(e, {
                    title: '세션 토큰 · 예상 비용',
                    subtitle: `${sessionMetrics.totalTokens.toLocaleString()} tokens`,
                    items: [
                      {
                        type: 'header',
                        label: `입력 ${sessionMetrics.promptTokens.toLocaleString()} · 출력 ${sessionMetrics.completionTokens.toLocaleString()}`,
                      },
                      ...(sessionMetrics.estimatedUsd !== null
                        ? [
                            {
                              type: 'header' as const,
                              label: sessionMetrics.modelCount > 1
                                ? `예상 비용: ~$${sessionMetrics.estimatedUsd.toFixed(4)} (턴마다 답한 모델 ${sessionMetrics.modelCount}개의 단가로 합산)`
                                : `예상 비용: ~$${sessionMetrics.estimatedUsd.toFixed(4)} ($${sessionMetrics.priceIn ?? 0}/$${sessionMetrics.priceOut ?? 0} per 1M)`,
                            },
                          ]
                        : []),
                      ...(sessionMetrics.ctxLimit > 0
                        ? [
                            {
                              type: 'header' as const,
                              label: `컨텍스트 점유율: ${sessionMetrics.ctxPercent}%`,
                            },
                          ]
                        : []),
                      // Automatic compaction threshold of this session, between turns only
                      ...(() => {
                        if (!activeSession) return [];
                        const window = sessionMetrics.ctxLimit || activeModel?.model_spec?.availableContextTokens || 0;
                        const own = activeSession.autoCompactTokens;
                        const usable = usableContext(window);
                        const defaultValue = effectiveCompactThreshold(undefined, settings.autoCompactTokens, window);
                        const applied = effectiveCompactThreshold(own, settings.autoCompactTokens, window);
                        const busy = streamingHere || isRuntimeActive(runtime[activeSession.id]);
                        const defaultLabel = settings.autoCompactTokens !== undefined && settings.autoCompactTokens !== null
                          ? `기본값 (설정) · ${defaultValue > 0 ? tokenLabel(defaultValue) : '꺼짐'}`
                          : `모델 상한 (기본) · ${usable > 0 ? tokenLabel(usable) : '모델 정보 없음'}`;
                        return [{
                          label: busy ? '자동 압축 기준 (대화가 끝난 뒤 변경)' : '자동 압축 기준',
                          badge: applied > 0 ? tokenLabel(applied) : '꺼짐',
                          disabled: busy,
                          children: [
                            { type: 'header' as const, label: '문맥이 이만큼 차면 턴이 끝날 때 압축 · 이 세션만' },
                            { label: defaultLabel, checked: own === undefined, onSelect: () => void setCompactThreshold(null) },
                            ...compactThresholdChoices(window).map((n) => ({
                              label: `${tokenLabel(n)} 토큰`,
                              checked: own === n,
                              onSelect: () => void setCompactThreshold(n),
                            })),
                            ...(own !== undefined && own > 0 && !compactThresholdChoices(window).includes(own)
                              ? [{ label: `${tokenLabel(own)} 토큰 (직접 지정${usable > 0 && own > usable ? ' · 모델 상한으로 적용' : ''})`, checked: true, onSelect: () => {} }]
                              : []),
                            { label: '끄기 (직접 /compact 할 때만)', checked: own === 0, onSelect: () => void setCompactThreshold(0) },
                          ],
                        }];
                      })(),
                      { type: 'separator' },
                      {
                        label: '사용량 요약 복사',
                        icon: Copy,
                        onSelect: () => copyText(summary, '토큰/비용 요약을 복사했습니다.'),
                      },
                    ],
                  });
                }}
                onContextMenu={(e) => {
                  const summary = `Total: ${sessionMetrics.totalTokens} tokens${
                    sessionMetrics.estimatedUsd !== null ? ` (~$${sessionMetrics.estimatedUsd.toFixed(4)})` : ''
                  }`;
                  openContextMenu(e, {
                    title: '세션 사용량',
                    subtitle: summary,
                    items: [
                      {
                        label: '사용량 요약 복사',
                        icon: Copy,
                        onSelect: () => copyText(summary, '사용량 요약을 복사했습니다.'),
                      },
                    ],
                  });
                }}
                title={`지금까지 쓴 양 · 입력 ${sessionMetrics.promptTokens.toLocaleString()} / 출력 ${sessionMetrics.completionTokens.toLocaleString()} 토큰${
                  sessionMetrics.estimatedUsd !== null ? ` · 예상 $${sessionMetrics.estimatedUsd.toFixed(4)}` : ''
                }${sessionMetrics.compactTokens > 0 ? ` (압축 요약 ${sessionMetrics.compactTokens.toLocaleString()} 토큰${
                  sessionMetrics.compactUsd !== null ? ` · $${sessionMetrics.compactUsd.toFixed(4)}` : ''} 포함)` : ''
                }${sessionMetrics.afterCompact ? `\n압축 뒤 다음 요청 약 ${sessionMetrics.lastPromptTokens.toLocaleString()} 토큰 (압축 전 ${sessionMetrics.beforeCompactTokens.toLocaleString()})` : ''}${(() => {
                  const t = effectiveCompactThreshold(activeSession?.autoCompactTokens, settings.autoCompactTokens, sessionMetrics.ctxLimit);
                  const whose = activeSession?.autoCompactTokens !== undefined ? '이 세션' : '기본값';
                  return t > 0 ? `\n자동 압축: 문맥 ${tokenLabel(t)} 토큰에서 (${whose} · /compact 700000 으로 변경)` : `\n자동 압축 꺼짐 (${whose})`;
                })()}`}
                iconPosition="start"
                icon={<Coins className="text-amber-300" />}
                className={`!text-xs font-mono ${sessionMetrics.ctxPercent >= 80 ? GLASS_ON.amber : GLASS_QUIET}`}
              >
                <span>
                  {sessionMetrics.totalTokens >= 1000
                    ? `${(sessionMetrics.totalTokens / 1000).toFixed(1)}K`
                    : sessionMetrics.totalTokens}
                  t
                </span>
                {sessionMetrics.estimatedUsd !== null && (
                  <span className="text-emerald-300">
                    ~${sessionMetrics.estimatedUsd < 0.01 ? sessionMetrics.estimatedUsd.toFixed(4) : sessionMetrics.estimatedUsd.toFixed(3)}
                  </span>
                )}
                {sessionMetrics.ctxPercent > 0 && (
                  <span className={`text-[10px] ${sessionMetrics.afterCompact ? 'text-sky-300' : 'text-slate-400'}`}>
                    {sessionMetrics.afterCompact ? '↓' : ''}{sessionMetrics.ctxPercent}%
                  </span>
                )}
              </GlassButton>
            )}
            </div>
          </div>
          </div>
        </header>

        {/* Child session breadcrumb: parent orchestrator + this session's UUID */}
        {mode === 'agent' && activeSession && (activeSession.parentId || activeSession.kind === 'agent') && (
          <div className="px-3 sm:px-4 md:px-8 pt-2 shrink-0">
            <div className="max-w-4xl mx-auto flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-500/[0.08] border border-indigo-400/20 text-[11px] text-indigo-100 min-w-0">
              <KindIcon session={activeSession} />
              <span className="shrink-0 text-indigo-200/70">{activeSession.kind === 'agent' ? '백그라운드 에이전트' : '자식 세션'}</span>
              {activeSession.parentId && (
                <>
                  <span className="text-indigo-200/40">·</span>
                  <span className="shrink-0 text-indigo-200/70">부모</span>
                  {sessions.some((x) => x.id === activeSession.parentId) ? (
                    <button
                      type="button"
                      onClick={() => setActiveSessionId(activeSession.parentId!)}
                      className="truncate underline decoration-indigo-300/40 hover:text-white cursor-pointer"
                    >
                      {sessions.find((x) => x.id === activeSession.parentId)?.title}
                    </button>
                  ) : (
                    <span className="truncate font-mono text-indigo-200/60">{shortId(activeSession.parentId)} (삭제됨)</span>
                  )}
                </>
              )}
              <span className="ml-auto flex items-center gap-1.5 shrink-0">
                <RuntimeOutcomeBadge view={runtime[activeSession.id]} plan={activeSession.plan} />
                <button
                  type="button"
                  onClick={() => copyText(activeSession.id, `UUID(${activeSession.id}) 복사됨`)}
                  className="font-mono text-[10px] text-indigo-200/70 hover:text-white cursor-pointer"
                  title="UUID 복사"
                >
                  {shortId(activeSession.id)}
                </button>
                <button
                  type="button"
                  onClick={() => setLedgerTarget(activeSession)}
                  className="p-0.5 rounded-lg hover:bg-[#33353d]/45 text-indigo-200/70 hover:text-white cursor-pointer"
                  title="이름 변경 기록"
                >
                  <History className="w-3 h-3" />
                </button>
              </span>
            </div>
          </div>
        )}
        {ledgerTarget && (
          <SessionLedgerModal
            session={ledgerTarget === 'all' ? null : ledgerTarget}
            nameOf={(id) => sessions.find((x) => x.id === id)?.title || runtime[id]?.name}
            onClose={() => setLedgerTarget(null)}
            onCopy={(t, label) => copyText(t, label)}
          />
        )}

        {/* Smart Router notice (the task plan lives in the dock above the composer) */}
        {lastRouteNotice && (
          <div className="px-3 sm:px-4 md:px-8 pt-2 shrink-0">
            <div className="max-w-4xl mx-auto px-3 py-1 rounded-xl bg-violet-500/12 border border-violet-400/25 text-[11px] text-violet-200 flex items-center justify-between gap-2">
              <span className="truncate flex items-center gap-1.5">
                <Cpu className="w-3 h-3 shrink-0" /> Smart Router: {lastRouteNotice}
              </span>
              <button
                type="button"
                onClick={() => setLastRouteNotice('')}
                aria-label="닫기"
                className="p-0.5 rounded-lg hover:bg-[#33353d]/45 text-violet-300/70 hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Chat / Agent Timeline */}
        <SessionNameContext.Provider value={(id) => sessions.find((x) => x.id === id)?.title || runtime[id]?.name}>
        <SessionStatusContext.Provider value={(id) => runtime[id]}>
        <div className="relative flex-1 min-h-0 flex flex-col">
        {farFromEnd && (
          <button
            type="button"
            onClick={() => {
              // A long way is a jump, a short one glides
              const pane = timelineRef.current;
              const far = !!pane && pane.scrollHeight - pane.scrollTop - pane.clientHeight > pane.clientHeight * 1.5;
              stickToBottomRef.current = true;
              setFarFromEnd(false);
              scrollTimelineToBottom(!far);
            }}
            title="맨 아래로"
            aria-label="맨 아래로"
            className="tap absolute bottom-3 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-white/15 bg-[#2a2f45] text-xs font-medium text-slate-100 shadow-lg shadow-black/50 hover:bg-[#363c57] cursor-pointer"
          >
            <ArrowDown className="w-3.5 h-3.5" /> {streamingHere ? '답변 작성 중 · 맨 아래로' : '맨 아래로'}
          </button>
        )}
        <div
          ref={timelineRef}
          data-chat-transcript=""
          onContextMenu={handleTimelineContextMenu}
          onScroll={handleTimelineScroll}
          onWheel={handleTimelineWheel}
          onTouchStart={handleTimelineTouchStart}
          onTouchMove={handleTimelineTouchMove}
          onTouchEnd={handleTimelineTouchEnd}
          className="flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain px-3 sm:px-4 md:px-8 py-4 sm:py-6"
        >
          {/* History scrolls inside its own pane. Keep it out of toolbar reflections. */}
          <div ref={timelineContentRef} data-glass-skip="" className="max-w-4xl mx-auto space-y-5 sm:space-y-6">
            {activeSession?.archive&&<ConversationMemory key={activeSession.id+activeSession.archive.id}
              session={activeSession} disabled={streamingHere||compacting} onRestore={()=>void changeArchive('restore')}/>}
            {!activeSession || activeSession.messages.length === 0 ? (
              <div className="py-6 sm:py-16 text-center space-y-4 sm:space-y-5">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl mx-auto bg-gradient-to-br from-indigo-500/25 via-violet-500/20 to-sky-500/25 border border-indigo-400/30 flex items-center justify-center shadow-lg shadow-indigo-950/50">
                  {mode === 'agent' ? (
                    <Terminal className="w-6 h-6 sm:w-7 sm:h-7 text-indigo-300" />
                  ) : (
                    <Sparkles className="w-6 h-6 sm:w-7 sm:h-7 text-indigo-300" />
                  )}
                </div>
                <div className="px-2">
                  <h2 className="text-xl sm:text-2xl font-bold ag-gradient-text">
                    {mode === 'agent' ? 'Venice Agent Code — Windows' : 'Venice Private Chat'}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-400 mt-1.5 max-w-lg mx-auto break-words">
                    {mode === 'agent'
                      ? workspacePaths.length > 1
                        ? `${workspacePaths.length}개의 작업 폴더(${workspacePaths.map(wsBasename).join(', ')})를 동시에 탐색·수정하고, PowerShell 및 라이브 브라우저를 직접 제어합니다.`
                        : `Claude Code / Antigravity처럼 Windows 워크스페이스(${workspacePath})의 파일을 읽고 수정하며 PowerShell과 라이브 브라우저를 직접 제어합니다.`
                      : '무검열 · 노로그 Venice 모델로 대화하고, 이미지·영상·오디오·PDF를 모델에 맞게 바로 분석하세요.'}
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-2xl mx-auto pt-1 text-left">
                  {(mode === 'agent'
                    ? [
                        { title: '프로젝트 구조 분석', prompt: '현재 워크스페이스의 폴더 구조와 핵심 아키텍처를 분석해줘.' },
                        { title: '버그 점검 & 리팩터링', prompt: '현재 프로젝트에서 잠재적인 버그나 개선할 코드를 찾아 제안해줘.' },
                        { title: 'Git 변경사항 리뷰', prompt: 'PowerShell로 git status와 최근 diff를 확인해서 코드 리뷰해줘.' },
                        { title: '스크린샷 기반 UI 수정', prompt: '첨부할 화면을 보고 UI/레이아웃 문제를 파악해서 직접 코드를 고쳐줘.' },
                      ]
                    : [
                        { title: '무검열 크리에이티브 작성', prompt: '제한 없이 깊이 있는 다크 SF 시나리오 초안을 써줘.' },
                        { title: '실시간 프라이빗 리서치', prompt: '최신 오픈소스 LLM 코딩 모델 동향을 웹 검색해서 비교 정리해줘.' },
                        { title: '이미지 / 영상 멀티모달 분석', prompt: '이미지나 영상을 드래그해서 올리면 장면을 상세하게 분석해줘.' },
                        { title: '문서(PDF/DOCX) 요약', prompt: 'PDF나 워드 문서를 올리면 핵심 내용과 액션 아이템을 구조화해줘.' },
                      ]
                  ).map((card) => (
                    <button
                      key={card.title}
                      type="button"
                      onClick={() => {
                        setInput(card.prompt);
                        textareaRef.current?.focus();
                      }}
                      onContextMenu={(e) =>
                        openContextMenu(e, {
                          title: card.title,
                          items: [
                            {
                              label: '입력창에 채우기',
                              icon: Pencil,
                              onSelect: () => {
                                setInput(card.prompt);
                                textareaRef.current?.focus();
                              },
                            },
                            {
                              label: canSteer ? '메시지 전달' : '전송',
                              icon: Send,
                              disabled: streamingHere && !canSteer,
                              onSelect: () => handleSend(card.prompt),
                            },
                            {
                              label: '프롬프트 복사',
                              icon: Copy,
                              onSelect: () => copyText(card.prompt, '프롬프트를 복사했습니다.'),
                            },
                          ],
                        })
                      }
                      className="p-3.5 rounded-2xl bg-[#11141e] hover:bg-[#171c2a] border border-white/[0.08] hover:border-indigo-500/40 transition cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-slate-100">{card.title}</div>
                      <div className="text-[11.5px] text-slate-400 mt-1 line-clamp-2">{card.prompt}</div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              (() => {
                const msgs = activeSession.messages;
                const lastId = msgs[msgs.length - 1]?.id;
                const lastAssistantId = [...msgs].reverse().find((m) => m.role === 'assistant')?.id;
                const sessionLive = streamingHere || isRuntimeActive(runtime[activeSession.id]);
                // Until the runtime state arrived nobody can tell a dead approval from a waiting one
                const approvalsLive = sessionLive || !(runtimeReady && runtimeConnected);
                return msgs.map((msg) => (
                  <ErrorBoundary
                    key={msg.id}
                    resetKey={msg}
                    fallback={(error) => (
                      <div role="alert" className="my-2 p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/12 text-xs text-rose-300 space-y-2">
                        <div>이 메시지를 표시하지 못했습니다: {error.message}</div>
                        <pre className="whitespace-pre-wrap break-words text-slate-300 max-h-80 overflow-auto">{String(msg.content ?? '')}</pre>
                      </div>
                    )}
                  >
                  <MessageBubble
                    msg={msg}
                    isStreaming={
                      (streamingHere || runtime[activeSession.id]?.status === 'running') && msg.id === lastId
                    }
                    modelPricing={msg.role === 'assistant' ? pricingById.get(messageModelOf(msg)) : undefined}
                    showCompleted={mode === 'agent'}
                    pendingKind={
                      msg.outcome === 'pending'
                        ? pendingKindOf(msg, msg.id === lastAssistantId ? activePlan : null, { approvalsLive, expired: expiredApprovals })
                        : undefined
                    }
                    canAct={msg.id === lastAssistantId && !sessionLive}
                    latest={msg.id === lastAssistantId}
                    liveAlert={liveErrorId === msg.id}
                    approvalsLive={approvalsLive}
                    expiredApprovals={expiredApprovals}
                    {...messageActions}
                  />
                  </ErrorBoundary>
                ));
              })()
            )}
            {streamError && (
              <div role="alert" className="p-3.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
                <AlertTriangle aria-hidden className="w-4 h-4 shrink-0" />
                <span className="break-words min-w-0 flex-1">{friendlyErrorText(streamError)}</span>
                <button
                  type="button"
                  onClick={() => setStreamError('')}
                  aria-label="오류 메시지 닫기"
                  className="shrink-0 inline-flex items-center justify-center min-w-6 min-h-6 rounded-lg hover:bg-rose-500/20 text-rose-200 cursor-pointer"
                >
                  <X aria-hidden className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <div aria-hidden />
          </div>
        </div>
        </div>
        </SessionStatusContext.Provider>
        </SessionNameContext.Provider>

        {/* Composer */}
        <div className="px-2.5 sm:px-4 md:px-8 pb-2.5 sm:pb-4 pt-1.5 sm:pt-2 bg-gradient-to-t from-[#0a0b0f] via-[#0a0b0f] to-transparent shrink-0">
          <div className="max-w-4xl mx-auto">
            {/* Daily budget reached: the server refuses new model requests (DAILY_BUDGET) */}
            {budget?.exceeded && (
              <div
                role="status"
                className="mb-2 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-100"
              >
                <span className="flex items-start gap-2 min-w-0">
                  <AlertTriangle aria-hidden className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-300" />
                  <span className="break-words">
                    오늘 예산을 넘었어요
                    {budget.limitUsd ? ` ($${budget.spentUsd.toFixed(budget.spentUsd < 1 ? 4 : 2)} / $${budget.limitUsd.toFixed(2)})` : ''} — 새 요청은
                    서버가 거절합니다. 설정에서 일일 예산을 늘리거나 내일 다시 시도하세요.
                  </span>
                </span>
                {onOpenHub && (
                  <button
                    type="button"
                    onClick={() => onOpenHub('analytics')}
                    className="shrink-0 min-h-7 px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/35 text-[11.5px] font-semibold text-white cursor-pointer"
                  >
                    사용량 보기
                  </button>
                )}
              </div>
            )}
            {streamingHere && agentNotice && <div role="status" className="mb-2 text-xs text-sky-100">{agentNotice}</div>}
            {activeSession && pendingInputs.length > 0 && (
              <WaitingMessages
                items={pendingInputs}
                midTurn
                hint={deliveryHint}
                onCancel={(id) => void cancelWaiting(activeSession.id, id)}
                busy={cancelling}
              />
            )}
            {activeSession && waitingTurns.length > 0 && (
              <WaitingMessages
                items={waitingTurns}
                hint="앞선 작업이 끝나면 실행"
                onCancel={(id) => void cancelWaiting(activeSession.id, id)}
                busy={cancelling}
              />
            )}
            {mode === 'agent' && (
              <div className="mb-1.5 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1">
                {(persistentMode || livePersistent) && !planMode && (
                  <div className="min-w-0 [&>div]:!mb-0">
                    <PersistentControl key={activeSession?.id || 'draft'} live={livePersistent} limits={persistentLimits}
                      defaults={persistentDefaults} onSave={saveLimits} disabled={agentRunning} />
                  </div>
                )}
                <div className="ml-auto inline-flex shrink-0">
                  <ReviewContextButton key={activeSession?.id || 'draft'} review={reviewContext} memory={reviewMemory} isDesktop={isDesktop}/>
                </div>
              </div>
            )}
            {/* Live task plan, pinned between the last response and the input (agent mode) */}
            {mode === 'agent' && activePlan && activeSession && !(cramped && planDone) && (
              <AgentPlanDock
                plan={activePlan}
                streaming={streamingHere || runtime[activeSession.id]?.status === 'running'}
                collapsed={planFolds ? planPeek !== planPeekKey : planCollapsed}
                onToggleCollapsed={planFolds ? () => setPlanPeek((k) => (k === planPeekKey ? null : planPeekKey)) : togglePlanCollapsed}
                onDismiss={() => setSessionPlan(activeSession.id, null, true)}
                onApprove={
                  (planMode || activePlan.readyForApproval) && !planIsFinished(activePlan)
                    ? () => {
                        setPlanMode(false);
                        handleSend(
                          '제시한 구현 계획을 승인합니다. 1단계부터 순서대로 실행하고, update_plan으로 진행 상황을 갱신하면서 검증까지 완료해줘.',
                          { planModeOverride: false }
                        );
                      }
                    : undefined
                }
              />
            )}
            {/* This session is busy server-side (background run, or a turn another page started): sends are queued */}
            {activeSession && isRuntimeActive(runtime[activeSession.id]) && !(streaming && localStreamingIdRef.current === activeSession.id) && (
              <RuntimeComposerBanner view={runtime[activeSession.id]} onStop={() => handleRuntimeStop(activeSession.id)} />
            )}
            {/* Live AI Browser Control Pill (especially helpful on Mobile or when right drawer is closed) */}
            {mode === 'agent' && activeBrowserAction && (!rightOpen || rightTab !== 'browser') && (
              <div className="mb-2 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sky-500/15 border border-sky-400/35 text-xs text-sky-200">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-sky-400 animate-ping shrink-0" />
                  <span className="truncate font-medium">AI 브라우저 실시간 제어 중: {activeBrowserAction}</span>
                </span>
                <GlassButton
                  size="sm"
                  material="tinted"
                  onClick={() => {
                    setRightTab('browser');
                    setRightOpen(true);
                  }}
                  className={`${GLASS_ON.sky} !text-xs shrink-0`}
                >
                  라이브 화면 보기 →
                </GlassButton>
              </div>
            )}

            {/* Compatibility Warnings with 1-click Auto Switch */}
            {attachmentWarnings.length > 0 && (
              <div className="mb-2 space-y-1.5">
                {attachmentWarnings.map((w, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/12 border border-amber-500/30 text-xs text-amber-200"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span className="break-words">{w.label}</span>
                    </span>
                    {w.suggestedModel && (
                      <GlassButton
                        size="sm"
                        material="tinted"
                        onClick={() => setModelId(w.suggestedModel!.id)}
                        className={`${GLASS_ON.amber} !text-xs shrink-0`}
                      >
                        {w.suggestedModel.model_spec?.name || w.suggestedModel.id}로 전환
                      </GlassButton>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* @ Mentions & / Slash Commands Autocomplete Palette */}
            <MentionPalette
              options={paletteOptions}
              selectedIndex={paletteIndex}
              onSelect={handleSelectPaletteOption}
            />

            {/* Hands-Free Voice Mode (Whisper ASR + Kokoro TTS) */}
            <VoiceModeBar
              open={voiceOpen}
              autoTts={autoVoiceTts}
              onToggleAutoTts={() => {
                const next = !autoVoiceTts;
                setAutoVoiceTts(next);
                api.saveSettings({ autoVoiceTts: next }).then(onSettingsChange).catch(() => {});
              }}
              onTranscribed={(txt) => handleSend(txt)}
              onClose={() => setVoiceOpen(false)}
              lastAssistantText={lastAssistantText}
              isStreaming={streamingHere}
              ttsModel={settings.defaultTtsModel}
            />

            {/* 작성창 틀: 젖빛 판 (overflow 를 자르지 않음 — 유리 버튼의 그림자가 틀 끝에서 잘리지 않게) */}
            <div className="rounded-2xl bg-[#23252e]/45 backdrop-blur-xl backdrop-saturate-150 border border-white/10 focus-within:border-[#3291FF]/60 shadow-xl shadow-black/40 transition">
              {/* Attachment Chips */}
              {attachments.length > 0 && (
                <div className="px-3 pt-2.5 flex flex-wrap gap-2">
                  {attachments.map((att) => {
                    const mediaItem = attachmentToMediaItem(att);
                    const sizeText = formatFileSize(att.size);
                    return (
                      <MediaInteractiveWrapper
                        key={att.id}
                        title="클릭하여 크게 보기 · 우클릭/길게 눌러 복사·다운로드 메뉴"
                        onOpen={() => openMediaViewer(mediaItem, { onOpenInCanvas: openCodeInCanvas })}
                        onContextAction={(pos, evt) =>
                          openMediaContextMenu(evt || pos, mediaItem, {
                            onOpenInCanvas: openCodeInCanvas,
                            extraItems: [
                              {
                                label: '첨부 제거',
                                icon: Trash2,
                                danger: true,
                                onSelect: () => setAttachments((prev) => prev.filter((a) => a.id !== att.id)),
                              },
                            ],
                          })
                        }
                        className="group relative flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#191e2e] hover:bg-[#1f263b] border border-white/10 hover:border-indigo-400/40 text-xs text-slate-200 max-w-full sm:max-w-[270px] cursor-pointer transition"
                      >
                        {att.kind === 'image' && (att.dataUrl || att.url) ? (
                          <img
                            src={att.dataUrl || att.url}
                            alt={att.name}
                            draggable={false}
                            className="w-8 h-8 rounded-lg object-cover shrink-0 border border-white/10"
                          />
                        ) : att.kind === 'video' ? (
                          <Film className="w-4 h-4 text-violet-400 shrink-0" />
                        ) : att.kind === 'audio' ? (
                          <Mic className="w-4 h-4 text-amber-400 shrink-0" />
                        ) : att.kind === 'document' ? (
                          <FileText className="w-4 h-4 text-rose-400 shrink-0" />
                        ) : (
                          <FileCode2 className="w-4 h-4 text-sky-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-[11.5px] font-medium">{att.name}</div>
                          <div className="text-[10px] text-slate-400 flex items-center gap-1">
                            <span>{att.kind === 'audio' && att.extractedText ? 'ASR 변환됨' : mediaItem.kind}</span>
                            {sizeText && <span>· {sizeText}</span>}
                            {att.extractedChars != null && <span>· {att.extractedChars.toLocaleString()}자</span>}
                          </div>
                        </div>
                        <button
                          type="button"
                          data-no-media-trigger="true"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAttachments((prev) => prev.filter((a) => a.id !== att.id));
                          }}
                          className="p-0.5 rounded-full hover:bg-[#5e5f66]/45 text-slate-400 hover:text-white cursor-pointer shrink-0"
                          title="첨부 제거"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </MediaInteractiveWrapper>
                    );
                  })}
                </div>
              )}

              <div className="relative">
              <textarea
                ref={textareaRef}
                rows={2}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  setComposerCaret(e.target.selectionStart ?? e.target.value.length);
                  if (paletteDismissedInput !== null) setPaletteDismissedInput(null);
                }}
                onSelect={(e) => setComposerCaret(e.currentTarget.selectionStart ?? 0)}
                onPaste={(e) => {
                  // A single URL pasted over selected text becomes a markdown link
                  const pasted = e.clipboardData?.getData('text/plain') || '';
                  const t = e.currentTarget;
                  const link = pasted && !Array.from(e.clipboardData?.items || []).some((i) => i.kind === 'file')
                    ? pasteLink(t.value, t.selectionStart, t.selectionEnd, pasted) : null;
                  if (link) {
                    e.preventDefault();
                    applyComposerEdit(link);
                    return;
                  }
                  handlePaste(e);
                }}
                onContextMenu={handleComposerContextMenu}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode===229) return;
                  if (paletteOptions.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setPaletteIndex((i) => (i + 1) % paletteOptions.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setPaletteIndex((i) => (i - 1 + paletteOptions.length) % paletteOptions.length);
                      return;
                    }
                    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                      e.preventDefault();
                      handleSelectPaletteOption(paletteOptions[paletteIndex] || paletteOptions[0]);
                      return;
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setPaletteDismissedInput(input);
                      return;
                    }
                  }
                  const el = e.currentTarget;
                  const [selStart, selEnd] = [el.selectionStart, el.selectionEnd];
                  // Tab in the empty box types the faded suggestion in (it is never sent by itself)
                  if (e.key === 'Tab' && !e.shiftKey && suggestionText) {
                    e.preventDefault();
                    acceptSuggestion();
                    return;
                  }
                  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
                    const k = e.key.toLowerCase();
                    const mark = !e.shiftKey && k === 'b' ? '**' : !e.shiftKey && k === 'i' ? '*' : !e.shiftKey && k === 'e' ? '`' : e.shiftKey && k === 'x' ? '~~' : null;
                    if (mark) {
                      e.preventDefault();
                      applyComposerEdit(wrapSelection(el.value, selStart, selEnd, mark));
                      return;
                    }
                    // Ctrl/Cmd+Enter always sends, also inside a list, code block or JSON
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSend();
                      return;
                    }
                  }
                  if (e.key === 'Tab') {
                    const edit = onTab(el.value, selStart, selEnd, { shift: e.shiftKey });
                    if (edit) {
                      e.preventDefault();
                      applyComposerEdit(edit);
                    }
                    return;
                  }
                  if (e.key === '}' || e.key === ']') {
                    const edit = onCloser(el.value, selStart, selEnd, e.key);
                    if (edit) {
                      e.preventDefault();
                      applyComposerEdit(edit);
                      return;
                    }
                  }
                  if (e.key === 'Enter') {
                    // Lists, numbers and quotes continue on Shift+Enter (phone: Enter); code blocks and open JSON
                    // take Enter as an indented newline; otherwise Enter sends
                    const touch = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
                    const edit = onEnter(el.value, selStart, selEnd, { shift: e.shiftKey, mobile: touch });
                    if (edit) {
                      e.preventDefault();
                      applyComposerEdit(edit);
                      return;
                    }
                    // Phone keyboards have no Shift+Enter: Enter is a new line there, the button sends
                    if (!e.shiftKey && !touch) {
                      e.preventDefault();
                      handleSend();
                    }
                  }
                }}
                enterKeyHint={touchInput ? 'enter' : 'send'}
                placeholder={
                  suggestionText ||
                  (canSteer ? '진행 중인 작업에 질문하거나 지시를 추가하세요…' : mode === 'agent'
                    ? isDesktop ? '에이전트에게 지시하세요... (@파일/@git-diff/@browser · /compact /review /init-agents)' : '에이전트에게 지시하세요… (@ 파일, / 명령)'
                    : !isDesktop ? '무엇이든 물어보세요… (@ 참조, / 명령)' : 'Venice AI에게 무엇이든 물어보세요... (@memory @vault · /compact /arena /voice)')
                }
                aria-description={suggestionText ? `추천 메시지: ${suggestionText}. ${isDesktop ? 'Tab' : '오른쪽 버튼'}으로 입력` : undefined}
                className={`w-full px-3.5 sm:px-4 pt-2.5 sm:pt-3 pb-1.5 sm:pb-2 bg-transparent text-base lg:text-sm text-slate-100 outline-none resize-none [field-sizing:content] ${
                  cramped ? 'min-h-10 max-h-24' : 'min-h-[3.9rem] lg:min-h-[3.75rem] max-h-44'
                } ${
                  suggestionText ? 'pr-14 placeholder:text-slate-400/70' : 'placeholder:text-slate-500'
                }`}
              />
              {suggestionText && (
                isDesktop ? (
                  <button
                    type="button"
                    onClick={acceptSuggestion}
                    title={`추천 메시지 입력 (Tab)${currentSuggestion?.model ? ` · ${currentSuggestion.model}` : ''}`}
                    aria-label="추천 메시지를 입력칸에 넣기"
                    className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10.5px] text-slate-300 hover:bg-white/[0.12] cursor-pointer"
                  >
                    Tab
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={acceptSuggestion}
                    aria-label="추천 메시지를 입력칸에 넣기"
                    className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full border border-indigo-300/30 bg-indigo-500/20 text-indigo-100 active:bg-indigo-500/40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )
              )}
              </div>
              {composerMode && (
                <div className="px-3.5 sm:px-4 -mt-0.5 pb-1 text-[10.5px] text-slate-500" aria-live="polite">
                  {FORMAT_HINT[composerMode]}
                </div>
              )}

              {/* Composer Toolbar */}
              {/* 작성창 도구 줄: 32px(sm) 유리 버튼 한 줄, 8px 간격. 켜진 토글은 그 색의 유리 */}
              <div className="@container tap-area px-2.5 sm:px-3 pb-2.5 pt-1 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) handleFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <GlassButton
                    size="sm"
                    material="tinted"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    aria-label="파일 첨부"
                    title="이미지, 영상, 오디오, PDF, 코드 파일 업로드"
                    iconPosition="start"
                    icon={uploading ? <Loader2 className="animate-spin" /> : <Paperclip />}
                    className={`${GLASS_QUIET} !text-xs`}
                  >
                    <span className="hidden xs:inline sm:inline">파일 첨부</span>
                    <span className="xs:hidden sm:hidden">첨부</span>
                  </GlassButton>

                  <GlassButton
                    size="sm"
                    material="tinted"
                    onClick={() => setVoiceOpen((v) => !v)}
                    aria-pressed={voiceOpen}
                    aria-label="음성 모드"
                    title="핸즈프리 음성 모드 (Whisper ASR + TTS 자동 읽기)"
                    iconPosition="start"
                    icon={<Mic />}
                    className={`${voiceOpen ? GLASS_ON.emerald : GLASS_QUIET} !text-xs max-xs:w-8 max-xs:!px-0`}
                  >
                    <span className="hidden xs:inline sm:inline">음성</span>
                  </GlassButton>

                  {mode === 'agent' && (
                    <GlassButton
                      size="sm"
                      material="tinted"
                      onClick={() => setBgMode((v) => !v)}
                      aria-pressed={bgMode}
                      aria-label="백그라운드 실행"
                      title="서버에서 실행해 창을 닫아도 계속됩니다. 실행 중인 작업에 메시지를 전달할 수 있습니다."
                      iconPosition="start"
                      icon={<Layers />}
                      className={`${bgMode ? GLASS_ON.sky : GLASS_QUIET} !text-xs max-2xl:w-8 max-2xl:!px-0`}
                    >
                      <span className="hidden 2xl:inline">백그라운드</span>
                    </GlassButton>
                  )}

                  {(activeSession?.messages.length || 0) >= 4 && (
                    <GlassButton
                      size="sm"
                      material="tinted"
                      onClick={() => {
                        void handleCompactSession();
                      }}
                      disabled={compacting || streamingHere}
                      aria-label="대화 압축"
                      title="원문 보관과 최근 대화 유지 (/compact)"
                      iconPosition="start"
                      icon={compacting ? <Loader2 className="animate-spin" /> : <Minimize2 />}
                      className={`${GLASS_ON.amber} !text-xs max-sm:w-8 max-sm:!px-0`}
                    >
                      <span className="hidden sm:inline">압축</span>
                    </GlassButton>
                  )}

                  {modelCaps.supportsVideoInput && (
                    <GlassButton
                      size="sm"
                      material="tinted"
                      onClick={() => setShowUrlModal((v) => !v)}
                      aria-pressed={showUrlModal}
                      title="YouTube 또는 공개 영상 URL 첨부"
                      iconPosition="start"
                      icon={<Link2 />}
                      className={`${showUrlModal ? GLASS_ON.violet : 'bg-[#271f46] text-violet-100'} !text-xs`}
                    >
                      영상 URL
                    </GlassButton>
                  )}

                  {/* Active Model Capability Strip */}
                  <div className={`hidden ${cramped ? '' : '@min-[620px]:flex'} items-center gap-1.5 ml-1 text-[10.5px] text-slate-500`}>
                    <span className={modelCaps.supportsVision ? 'text-sky-400' : 'opacity-40'}>
                      <ImageIcon className="w-3 h-3 inline mr-0.5" />사진
                    </span>
                    <span className={modelCaps.supportsVideoInput ? 'text-violet-400' : 'opacity-40'}>
                      <Film className="w-3 h-3 inline mr-0.5" />영상
                    </span>
                    <span className={modelCaps.supportsAudioInput ? 'text-amber-400' : 'opacity-40'}>
                      <Mic className="w-3 h-3 inline mr-0.5" />음성
                    </span>
                    <button
                type="button"
                onClick={() => {
                  setRightTab('canvas');
                  setRightOpen((v) => (rightTab === 'canvas' ? !v : true));
                }}
                className={`${mode === 'agent' ? 'hidden sm:inline-flex' : 'inline-flex'} p-1.5 rounded-xl border transition cursor-pointer ${
                  rightOpen && rightTab === 'canvas'
                    ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
                    : 'border-transparent hover:bg-[#33353d]/45 text-slate-400'
                }`}
                title="Canvas / Artifacts 대형 분할 뷰"
                aria-label="Canvas / Artifacts 대형 분할 뷰"
              >
                <Layers className="w-4 h-4" />
              </button>

              {mode === 'agent' && (
                      <span className={modelCaps.supportsFunctionCalling ? 'text-emerald-400' : 'text-rose-400'}>
                        <Wrench className="w-3 h-3 inline mr-0.5" />
                        {modelCaps.supportsFunctionCalling ? 'Agent Tools' : 'No Tools'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end lg:ml-auto">
                  <ContextUsageRing
                    breakdown={ctxEstimate}
                    fallback={ctxFallback}
                    loading={ctxLoading}
                    composerTokens={composerCtx.tokens}
                    composerMediaCount={composerCtx.media}
                    ctxLimit={sessionMetrics.ctxLimit}
                    reserveTokens={maxTokens > 0 ? maxTokens : 0}
                    modelName={activeModel?.model_spec?.name || modelId}
                    calibration={ctxMeasured.calibration}
                    lastTurn={ctxMeasured.lastTurn}
                    live={streamingHere ? liveCtx : remoteLiveCtx}
                    streaming={streamingHere || Boolean(remoteLiveCtx)}
                    notes={[
                      ...(mode === 'chat' && !uncensoredDirect
                        ? ['Venice 기본 시스템 프롬프트는 Venice 서버에서 덧붙여 추정치에는 없고, 실측 보정 계수에만 반영됩니다.']
                        : []),
                      ...(modelCaps.supportsWebSearch && webSearch !== 'off'
                        ? ['웹 검색 결과는 응답 시점에 Venice가 주입하므로 미리 계산되지 않습니다.']
                        : []),
                      ...(mode === 'chat' && characterSlug
                        ? ['선택한 Venice 캐릭터의 프롬프트는 Venice 서버에서 추가됩니다.']
                        : []),
                      ...(sessionMetrics.ctxLimit <= 0
                        ? ['이 모델은 컨텍스트 한도(availableContextTokens)를 제공하지 않아 퍼센트를 계산할 수 없습니다.']
                        : []),
                    ]}
                    isDesktop={isDesktop}
                    canCompact={(activeSession?.messages.length || 0) >= 4}
                    autoCompact={activeSession ? (() => {
                      const window = sessionMetrics.ctxLimit || activeModel?.model_spec?.availableContextTokens || 0;
                      const usable = usableContext(window);
                      const global = settings.autoCompactTokens;
                      const globalSet = global !== undefined && global !== null;
                      const defaultValue = effectiveCompactThreshold(undefined, global, window);
                      return {
                        applied: effectiveCompactThreshold(activeSession.autoCompactTokens, global, window),
                        own: activeSession.autoCompactTokens,
                        usable,
                        choices: compactThresholdChoices(window),
                        defaultLabel: globalSet
                          ? `기본값 · ${defaultValue > 0 ? fmtTokens(defaultValue) : '꺼짐'}${global! > usable && usable > 0 ? ' (모델 상한)' : ''}`
                          : `모델 상한 · ${usable > 0 ? fmtTokens(usable) : '정보 없음'}`,
                        disabled: streamingHere || isRuntimeActive(runtime[activeSession.id]),
                        onChange: (v: number | null) => void setCompactThreshold(v),
                      };
                    })() : undefined}
                    compacting={compacting}
                    onCompact={handleCompactSession}
                    onRefresh={() => setCtxRefreshTick((n) => n + 1)}
                    onCopy={(t) => copyText(t, '컨텍스트 사용량 요약을 복사했습니다.')}
                  />
                  {/* 전송 = 이 화면의 주 동작: 칠한 유리 (전송 중엔 같은 자리의 빨간 중지 유리).
                      onClick 은 Promise 를 돌려주지 않음 — 돌려주면 유리 버튼이 응답이 끝날 때까지 '대기' 상태로 잠김 */}
                  {streamingHere && canSteer && (
                    <GlassButton size="sm" material="tinted" onClick={()=>{void handleSend()}}
                      title="현재 작업을 유지하며 질문이나 지시를 전달합니다" icon={<Send />} iconPosition="start"
                      disabled={!draftReady || (!turnInput && attachments.length > 0)}
                      className="bg-indigo-500 text-white !text-xs">메시지 전달</GlassButton>
                  )}
                  {streamingHere ? (
                    <GlassButton
                      size="sm"
                      material="tinted"
                      onClick={() => {
                        void handleAbort();
                      }}
                      iconPosition="start"
                      icon={<Square className="fill-current" />}
                      className="bg-rose-600 text-white !text-xs"
                    >
                      중지
                    </GlassButton>
                  ) : (
                    <GlassButton
                      size="sm"
                      material="tinted"
                      onClick={() => {
                        void handleSend();
                      }}
                      disabled={!input.trim() && attachments.length === 0}
                      iconPosition="start"
                      icon={
                        !canSteer && ((mode === 'agent' && bgMode) || (activeSession && isRuntimeActive(runtime[activeSession.id]))) ? (
                          <Layers />
                        ) : (
                          <Send />
                        )
                      }
                      className="bg-indigo-500 text-white !text-xs"
                    >
                      {canSteer ? '메시지 전달' : activeSession && isRuntimeActive(runtime[activeSession.id]) ? '작업 예약' : '전송'}
                    </GlassButton>
                  )}
                </div>
              </div>

              {showUrlModal && (
                <div className="px-3 pb-3 flex items-center gap-2 border-t border-white/[0.06] pt-2.5">
                  <GlassInput
                    size="sm"
                    value={videoUrlInput}
                    onValueChange={(v: string) => setVideoUrlInput(v)}
                    placeholder="https://youtube.com/watch?v=... 또는 MP4 URL 입력"
                    aria-label="영상 URL"
                    clearLabel="지우기"
                    className="w-full flex-1 min-w-0"
                  />
                  <GlassButton
                    size="sm"
                    material="tinted"
                    onClick={() => {
                      const u = videoUrlInput.trim();
                      if (u) {
                        setAttachments((prev) => [
                          ...prev,
                          { id: uid(), kind: 'video', name: u.slice(0, 48), mimeType: 'video/mp4', url: u },
                        ]);
                        setVideoUrlInput('');
                        setShowUrlModal(false);
                      }
                    }}
                    className={`${GLASS_ON.violet} !text-xs shrink-0`}
                  >
                    추가
                  </GlassButton>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Right Drawer: Files, Streaming PS, Git, Browser, Canvas, Diff, Servers */}
      {(mode === 'agent' || rightTab === 'canvas') && rightOpen && (
        <>
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs z-30 lg:hidden"
            onClick={() => setRightOpen(false)}
          />
          <aside
            className={`floating-panel fixed inset-0 sm:inset-y-0 sm:left-auto sm:right-0 z-40 lg:static lg:z-auto shrink-0 bg-[#0d0f16] border-l border-white/[0.07] flex flex-col h-full shadow-2xl lg:shadow-none max-md:pb-[calc(4rem+env(safe-area-inset-bottom,0px))] ${
              rightTab === 'browser' || rightTab === 'canvas'
                ? 'sm:w-[500px] lg:w-[520px]'
                : 'sm:w-[456px] lg:w-[456px]'
            }`}
          >
            {/* 서랍 패널 고르기: 하나만 고르는 탭 → 렌즈가 오가는 StudioTabs (좁으면 옆으로 밀어서) */}
            <div className="p-2 border-b border-white/[0.07] flex items-center gap-2">
              <div className="flex-1 min-w-0 flex items-center overflow-x-auto no-scrollbar py-0.5">
                <StudioTabs
                  aria-label="오른쪽 패널"
                  size="sm"
                  value={rightTab}
                  onValueChange={(next) => setRightTab(next)}
                  options={[
                    ...(mode === 'agent'
                      ? ([
                          { value: 'inspector', label: 'Files' },
                          { value: 'terminal', label: 'PS' },
                          { value: 'git', label: 'Git', icon: <GitBranch /> },
                          { value: 'browser', label: 'Browser', icon: <Globe /> },
                        ] as const)
                      : []),
                    { value: 'canvas', label: 'Canvas', icon: <Layers /> },
                    ...(mode === 'agent'
                      ? ([
                          { value: 'checkpoints', label: 'Diff', icon: <History /> },
                          { value: 'processes', label: 'Servers', icon: <Server /> },
                        ] as const)
                      : []),
                  ]}
                  highlightClassName={
                    rightTab === 'git' || rightTab === 'checkpoints'
                      ? 'bg-white/90 dark:bg-emerald-500/40'
                      : rightTab === 'browser'
                      ? 'bg-white/90 dark:bg-sky-500/40'
                      : rightTab === 'processes'
                      ? 'bg-white/90 dark:bg-violet-500/45'
                      : 'bg-white/90 dark:bg-indigo-500/45'
                  }
                  className="shrink-0"
                />
              </div>
              <GlassButton
                size="sm"
                material="tinted"
                onClick={() => setRightOpen(false)}
                aria-label="닫기"
                title="닫기"
                icon={<X />}
                className={`${GLASS_QUIET} ${GLASS_ICON_SM}`}
              />
            </div>

            {rightTab === 'inspector' ? (
              openFile ? (
                <div className="flex-1 flex flex-col overflow-hidden">
                  <div className="px-3 py-2 border-b border-white/[0.07] flex items-center justify-between gap-2 bg-[#11141e]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {workspacePaths.length > 1 && (
                        <span
                          className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-200 text-[10px] font-mono shrink-0"
                          title={openFile.workspace}
                        >
                          {wsBasename(openFile.workspace)}
                        </span>
                      )}
                      <span className="text-xs font-mono text-sky-300 truncate">{openFile.path}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <GlassButton
                        size="sm"
                        material="tinted"
                        onClick={() => {
                          void attachWorkspaceFile(openFile.workspace, openFile.path);
                        }}
                        className={`${GLASS_QUIET} !text-xs`}
                      >
                        + 첨부
                      </GlassButton>
                      <GlassButton
                        size="sm"
                        material="tinted"
                        disabled={!openFile.dirty || savingFile}
                        onClick={() => {
                          void handleSaveInspectorFile();
                        }}
                        iconPosition="start"
                        icon={<Save />}
                        className="bg-indigo-500 text-white !text-xs"
                      >
                        저장
                      </GlassButton>
                    </div>
                  </div>
                  <textarea
                    ref={inspectorRef}
                    value={openFile.content}
                    onChange={(e) => setOpenFile((prev) => (prev ? { ...prev, content: e.target.value, dirty: true } : null))}
                    onContextMenu={handleInspectorContextMenu}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                        e.preventDefault();
                        if (openFile.dirty && !savingFile) handleSaveInspectorFile();
                      }
                    }}
                    spellCheck={false}
                    className="flex-1 w-full p-3 bg-[#090b10] font-mono text-[12px] leading-relaxed text-slate-200 outline-none resize-none"
                  />
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-slate-500">
                  <Eye className="w-7 h-7 mb-2 opacity-40" />
                  좌측 Workspace 트리에서 파일을 클릭하면 여기에서 바로 보거나 편집할 수 있습니다.
                </div>
              )
            ) : rightTab === 'browser' ? (
              <BrowserPanel
                defaultMode={settings.browserMode}
                defaultCdpUrl={settings.browserCdpUrl}
                defaultHeadless={settings.browserHeadless}
                activeWorkspace={workspacePath}
                onWorkspaceFileAdded={() => refreshSingleWorkspace(workspacePath)}
                onAttachScreenshot={(att, suggestedPrompt) => {
                  setAttachments((prev) => [...prev, att]);
                  if (suggestedPrompt) {
                    setInput((prev) => (prev.trim() ? `${prev}\n\n${suggestedPrompt}` : suggestedPrompt));
                  }
                  if (!isDesktop) setRightOpen(false);
                  setTimeout(() => textareaRef.current?.focus(), 60);
                }}
                onSendPrompt={(promptText) => {
                  if (!isDesktop) setRightOpen(false);
                  queuePromptText(promptText);
                }}
              />
            ) : rightTab === 'canvas' ? (
              <CanvasPanel
                artifact={canvasArtifact}
                workspacePath={mode === 'agent' ? workspacePath : undefined}
                onUpdateArtifact={setCanvasArtifact}
                onSavedToWorkspace={() => refreshSingleWorkspace(workspacePath)}
                onRequestInlineEdit={(promptText) => {
                  if (!isDesktop) setRightOpen(false);
                  handleSend(promptText);
                }}
              />
            ) : rightTab === 'git' ? (
              <GitPanel
                workspaces={workspacePaths}
                defaultWorkspace={workspacePath}
                modelId={modelId}
                onChanged={() => refreshAllWorkspaces(workspacePaths)}
              />
            ) : rightTab === 'checkpoints' ? (
              <CheckpointsPanel
                sessionId={activeSessionId}
                refreshTrigger={checkpointRefreshTick}
                onRolledBack={() => refreshAllWorkspaces(workspacePaths)}
              />
            ) : rightTab === 'processes' ? (
              <ProcessesPanel
                workspaces={workspacePaths}
                defaultWorkspace={workspacePath}
                onSendPrompt={(promptText) => {
                  if (!isDesktop) setRightOpen(false);
                  queuePromptText(promptText);
                }}
              />
            ) : (
              <StreamingTerminalPanel
                workspaces={workspacePaths}
                defaultWorkspace={workspacePath}
                request={terminalRequest}
                onRequestTaken={() => setTerminalRequest(null)}
                onSendPrompt={(promptText) => {
                  if (!isDesktop) setRightOpen(false);
                  queuePromptText(promptText);
                }}
              />
            )}
          </aside>
        </>
      )}

      <FolderBrowserModal
        open={folderModalOpen}
        currentWorkspace={workspacePath}
        recentWorkspaces={settings.recentWorkspaces || []}
        title="작업 폴더 선택 (한 번에 하나의 폴더)"
        confirmLabel="이 폴더 열기"
        onClose={() => setFolderModalOpen(false)}
        onSelect={handleFolderModalSelect}
      />

      <SystemPromptModal
        open={promptModalOpen}
        mode={mode}
        activePresetId={activePromptId}
        currentPrompt={systemPrompt}
        customPresets={settings.customPrompts || []}
        workspacePath={mode === 'agent' ? workspacePath : undefined}
        onClose={() => setPromptModalOpen(false)}
        onApply={handleApplySystemPrompt}
        onSaveCustomPresets={handleSaveCustomPresets}
      />
    </div>
  );
};

interface MessageBubbleProps {
  msg: ChatMessage;
  isStreaming: boolean;
  /** Pricing of the model that produced this message (message.model / usage.model) */
  modelPricing?: { input?: { usd?: number }; output?: { usd?: number } };
  /** Show the 완료 badge too (agent sessions); chat replies only show unusual results */
  showCompleted?: boolean;
  /** Why a pending turn is pending (approval / plan / rejected) */
  pendingKind?: PendingKind;
  /** Latest turn and nothing running: its error line offers the next step */
  canAct?: boolean;
  /** The session's newest assistant message: its tool diffs open by default, older turns fold them */
  latest?: boolean;
  /** The error just happened on this page: announce it */
  liveAlert?: boolean;
  /** The session is running (or its state is unknown): approval cards may still be answered */
  approvalsLive?: boolean;
  expiredApprovals?: ReadonlySet<string>;
  onApprove: (approvalId: string, decision: 'approve' | 'reject', note?: string) => Promise<ApprovalOutcome>;
  onErrorAction: (msgId: string, action: ErrorAction) => void;
  onMessageContextMenu: (e: React.MouseEvent, msg: ChatMessage) => void;
  onCodeContextMenu: (e: React.MouseEvent, code: string, lang: string) => void;
  onToolContextMenu: (e: React.MouseEvent, tool: ToolEventItem) => void;
  onOpenInCanvas?: (code: string, lang: string, title?: string) => void;
  onAttachMediaUrl?: (url: string, kind: 'image' | 'video' | 'audio', name?: string) => void;
}

const MessageBubble = React.memo(function MessageBubble({
  msg,
  isStreaming,
  modelPricing,
  showCompleted = true,
  pendingKind,
  canAct = false,
  latest = false,
  liveAlert = false,
  approvalsLive = true,
  expiredApprovals,
  onApprove,
  onErrorAction,
  onMessageContextMenu,
  onCodeContextMenu,
  onToolContextMenu,
  onOpenInCanvas,
  onAttachMediaUrl,
}: MessageBubbleProps) {
  const { copyText, openMediaViewer, openMediaContextMenu } = useContextMenu();
  const isActivelyThinking = Boolean(isStreaming && msg.reasoning && !msg.content);
  const [thinkOpen, setThinkOpen] = useState(isActivelyThinking);
  const [userToggledThink, setUserToggledThink] = useState(false);
  const [liveThinkMs, setLiveThinkMs] = useState<number>(msg.thinkingMs || 0);
  const [copied, setCopied] = useState(false);

  // Auto-open while actively thinking, auto-collapse once final answer streams (unless user manually toggled)
  useEffect(() => {
    if (userToggledThink) return;
    if (isActivelyThinking) {
      setThinkOpen(true);
    } else if (msg.content) {
      setThinkOpen(false);
    }
  }, [isActivelyThinking, Boolean(msg.content), userToggledThink]);

  // Smooth live elapsed timer while thinking
  useEffect(() => {
    if (!isActivelyThinking) {
      if (msg.thinkingMs !== undefined) setLiveThinkMs(msg.thinkingMs);
      return;
    }
    const base = msg.thinkingMs || 0;
    const started = Date.now() - base;
    const id = window.setInterval(() => {
      setLiveThinkMs(Date.now() - started);
    }, 100);
    return () => window.clearInterval(id);
  }, [isActivelyThinking, msg.thinkingMs]);

  const msgCostUsd = useMemo(() => {
    if (!msg.usage || (!modelPricing?.input?.usd && !modelPricing?.output?.usd)) return null;
    return (
      ((msg.usage.prompt_tokens || 0) / 1_000_000) * (modelPricing?.input?.usd || 0) +
      ((msg.usage.completion_tokens || 0) / 1_000_000) * (modelPricing?.output?.usd || 0)
    );
  }, [msg.usage, modelPricing]);

  // Reasoning, tool calls and text in the order they happened (message.parts). Null: the old layout.
  const timeline = useMemo<TimelineBlock[] | null>(
    () => (msg.role === 'assistant' ? buildTimeline(msg) : null),
    [msg.role, msg.parts, msg.content, msg.reasoning, msg.tools, msg.directives]
  );

  // Result badge (shared contract C1) and the turn's error, kept on the message (C7). A detached
  // run on an older server wrote its error into the text instead: show that one the same way.
  const legacyError: RunErrorInfo | null =
    msg.role === 'assistant' && !msg.error && /^⚠️ 실행 오류: /.test(msg.content || '')
      ? { message: msg.content.replace(/^⚠️ 실행 오류: /, '').trim() }
      : null;
  const runError = msg.error || legacyError;
  const outcomeKey = msg.role === 'assistant' ? messageOutcomeKey({ ...msg, error: runError || undefined }, pendingKind) : null;
  const showOutcome = Boolean(outcomeKey && (showCompleted || (outcomeKey !== 'completed' && outcomeKey !== 'verified')));

  if (msg.role === 'user' && msg.origin === 'event') {
    return <OrchestratorEventCard msg={msg} />;
  }

  if (msg.role === 'user') {
    return (
      <div className="flex justify-end group">
        <div
          onContextMenu={(e) => onMessageContextMenu(e, msg)}
          className={`relative max-w-[92%] sm:max-w-[85%] rounded-2xl rounded-tr-sm px-3.5 sm:px-4 py-2.5 sm:py-3 space-y-2.5 ${
            msg.origin === 'parent' ? 'bg-[#161b2e] border border-indigo-300/30 border-dashed' : 'bg-[#181d2c] border border-indigo-400/20'
          }`}
        >
          {msg.origin === 'parent' && <ParentInstructionLabel msg={msg} />}
          {msg.attachments && msg.attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {msg.attachments.map((att) => {
                const mediaItem = attachmentToMediaItem(att);
                const src = att.dataUrl || att.url;
                const sizeText = formatFileSize(att.size);

                if (att.kind === 'image' && src) {
                  return (
                    <MediaInteractiveWrapper
                      key={att.id}
                      title="클릭하여 크게 보기 · 우클릭/길게 눌러 복사·다운로드"
                      onOpen={() => openMediaViewer(mediaItem, { onOpenInCanvas })}
                      onContextAction={(pos, evt) =>
                        openMediaContextMenu(evt || pos, mediaItem, { onOpenInCanvas })
                      }
                      className="relative group/att inline-block max-w-full cursor-zoom-in rounded-xl overflow-hidden border border-white/10 hover:border-indigo-400/50 transition"
                    >
                      <img
                        src={src}
                        alt={att.name}
                        draggable={false}
                        className="max-h-48 max-w-full object-cover block"
                      />
                      <span className="pointer-events-none absolute bottom-1.5 right-1.5 p-1 rounded-lg bg-black/65 backdrop-blur-xs text-slate-200 opacity-80 sm:opacity-0 sm:group-hover/att:opacity-100 transition">
                        <Maximize2 className="w-3 h-3" />
                      </span>
                    </MediaInteractiveWrapper>
                  );
                }

                if (att.kind === 'video' && src) {
                  return (
                    <MediaInteractiveWrapper
                      key={att.id}
                      title="클릭하여 크게 보기 · 우클릭/길게 눌러 메뉴"
                      onOpen={() => openMediaViewer(mediaItem, { onOpenInCanvas })}
                      onContextAction={(pos, evt) =>
                        openMediaContextMenu(evt || pos, mediaItem, { onOpenInCanvas })
                      }
                      className="relative group/att inline-block max-w-full rounded-xl overflow-hidden border border-white/10 hover:border-violet-400/50 transition cursor-pointer"
                    >
                      <video
                        src={src}
                        controls
                        className="max-h-48 max-w-full block bg-black"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openMediaViewer(mediaItem, { onOpenInCanvas });
                        }}
                        className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-black/70 hover:bg-black/90 text-[10.5px] text-slate-100 cursor-pointer"
                        title="전체 화면으로 보기"
                      >
                        <Maximize2 className="w-3 h-3" /> 크게 보기
                      </button>
                    </MediaInteractiveWrapper>
                  );
                }

                return (
                  <MediaInteractiveWrapper
                    key={att.id}
                    title="클릭하여 크게 보기 · 우클릭/길게 눌러 복사·다운로드"
                    onOpen={() => openMediaViewer(mediaItem, { onOpenInCanvas })}
                    onContextAction={(pos, evt) =>
                      openMediaContextMenu(evt || pos, mediaItem, { onOpenInCanvas })
                    }
                    className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#2e3038]/45 hover:bg-[#4e4f56]/45 border border-white/10 hover:border-indigo-400/45 text-xs text-slate-200 max-w-full cursor-pointer transition"
                  >
                    {att.kind === 'audio' ? (
                      <Mic className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : mediaItem.kind === 'pdf' || att.kind === 'document' ? (
                      <FileText className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    ) : att.kind === 'code' ? (
                      <FileCode2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    ) : (
                      <Paperclip className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate max-w-[180px] sm:max-w-[220px] font-medium text-[11.5px]">
                        {att.name}
                      </div>
                      <div className="text-[10px] text-slate-400 flex items-center gap-1">
                        <span className="uppercase">{mediaItem.kind}</span>
                        {sizeText && <span>· {sizeText}</span>}
                      </div>
                    </div>
                    <Maximize2 className="w-3 h-3 text-slate-400 shrink-0" />
                  </MediaInteractiveWrapper>
                );
              })}
            </div>
          )}
          {msg.content && (
            <div className="text-sm text-slate-100 break-words leading-relaxed">
              {/* Lists, numbers, quotes, code and JSON as typed (markdown); raw HTML and images stay text */}
              <MarkdownRenderer content={displayMarkdown(msg.content)} referencesOnly />
            </div>
          )}
          <div className="flex justify-end gap-3 pt-0.5">
            {msg.content && onOpenInCanvas && (
              <button
                type="button"
                onClick={() => onOpenInCanvas(msg.content, 'markdown', 'Response Canvas')}
                className="tap opacity-70 md:opacity-0 md:group-hover:opacity-100 inline-flex items-center gap-1 text-[10.5px] text-slate-400 hover:text-indigo-300 cursor-pointer transition"
                title="이 메시지를 Canvas 분할 뷰에서 열기"
              >
                <Layers className="w-3 h-3" /> Canvas
              </button>
            )}
            <button
              type="button"
              onClick={(e) => onMessageContextMenu(e, msg)}
              className="tap opacity-70 md:opacity-0 md:group-hover:opacity-100 inline-flex items-center gap-1 text-[10.5px] text-slate-400 hover:text-slate-200 cursor-pointer transition"
              title="메시지 액션 메뉴 (우클릭)"
            >
              <MoreVertical className="w-3 h-3" /> 메뉴
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      onContextMenu={(e) => onMessageContextMenu(e, msg)}
      className="flex gap-2 sm:gap-3 items-start group"
    >
      <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-xl bg-gradient-to-br from-indigo-500/30 to-sky-500/30 border border-indigo-400/30 flex items-center justify-center shrink-0 mt-0.5">
        <Sparkles className={`w-3 h-3 sm:w-3.5 sm:h-3.5 text-indigo-300 ${isStreaming ? 'animate-pulse' : ''}`} />
      </div>

      <div className="flex-1 min-w-0 space-y-3">
        {timeline ? (
          <>
            {/* The turn in the order it happened: each answer sits right below the reasoning and tools behind it */}
            {timeline.length === 0 && isStreaming && (
              <div className="flex items-center gap-2 text-xs text-slate-400 py-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                Venice 응답 생성 중...
              </div>
            )}
            {timeline.map((block, i) => {
              const live = Boolean(isStreaming) && i === timeline.length - 1;
              if (block.kind === 'reasoning') return <ReasoningBlock key={block.key} text={block.text} live={live} />;
              if (block.kind === 'inputs') return <DeliveredInputs key={block.key} inputs={block.inputs} />;
              if (block.kind === 'tools') {
                return (
                  <ToolGroup
                    key={block.key}
                    tools={block.tools}
                    live={live}
                    compact={!live && !latest}
                    approvalsLive={approvalsLive}
                    expiredApprovals={expiredApprovals}
                    onApprove={onApprove}
                    onToolContextMenu={onToolContextMenu}
                    onAttachMediaUrl={onAttachMediaUrl}
                  />
                );
              }
              if (legacyError) return null;
              return (
                <MarkdownRenderer
                  key={block.key}
                  content={block.text}
                  citations={msg.citations}
                  referencesOnly={!!(isStreaming || msg.photos || msg.photoStatus)}
                  isStreaming={live}
                  onCodeContextMenu={onCodeContextMenu}
                  onOpenInCanvas={onOpenInCanvas}
                />
              );
            })}
          </>
        ) : (
          <>
          {/* Reasoning Accordion (Enhanced live timer + auto-expand/collapse + Markdown) */}
          {msg.reasoning && (
            <div className="rounded-xl bg-[#10131d] border border-indigo-500/25 overflow-hidden">
              <div className="flex items-center hover:bg-[#1e2029]/45 transition">
                <button
                  type="button"
                  onClick={() => {
                    setUserToggledThink(true);
                    setThinkOpen((v) => !v);
                  }}
                  aria-expanded={thinkOpen}
                  className="flex-1 min-w-0 px-3 py-2 flex items-center gap-2 text-xs text-indigo-300 cursor-pointer"
                >
                  <Brain className={`w-3.5 h-3.5 shrink-0 ${isActivelyThinking ? 'animate-pulse text-sky-300' : ''}`} />
                  <span className="font-medium truncate">
                    {isActivelyThinking
                      ? 'Thinking...'
                      : liveThinkMs > 0
                      ? `Thought for ${(liveThinkMs / 1000).toFixed(1)}s`
                      : 'Thinking Process'}
                  </span>
                  {isActivelyThinking && liveThinkMs > 0 && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/20 text-[10px] font-mono text-sky-300 shrink-0">
                      <Clock className="w-2.5 h-2.5" /> {(liveThinkMs / 1000).toFixed(1)}s
                    </span>
                  )}
                  <span className="text-[10px] font-mono text-slate-500 ml-auto shrink-0">
                    {msg.reasoning.length.toLocaleString()} chars
                  </span>
                  {thinkOpen ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    copyText(msg.reasoning || '', '추론 과정을 복사했습니다.');
                  }}
                  className="px-2 py-2 text-slate-500 hover:text-indigo-200 cursor-pointer shrink-0"
                  title="추론 내용 복사"
                >
                  <Copy className="w-3 h-3" />
                </button>
              </div>
              {thinkOpen && (
                <div className="px-3.5 pb-3 pt-2 text-xs text-slate-400 border-t border-white/[0.06] max-h-80 overflow-y-auto bg-[#0b0e17]/70">
                  <MarkdownRenderer content={msg.reasoning} isStreaming={isActivelyThinking} className="text-xs text-slate-300/90" />
                </div>
              )}
            </div>
          )}

          {/* Agent Tool Execution Cards (finished lists of three or more fold into one line) */}
          {msg.tools && msg.tools.length > 0 && (
            <ToolGroup
              tools={msg.tools}
              live={Boolean(isStreaming)}
              compact={!isStreaming && !latest}
              approvalsLive={approvalsLive}
              expiredApprovals={expiredApprovals}
              onApprove={onApprove}
              onToolContextMenu={onToolContextMenu}
              onAttachMediaUrl={onAttachMediaUrl}
            />
          )}

          {/* Assistant Markdown Content */}
          {msg.content && !legacyError ? (
            <MarkdownRenderer
              content={msg.content}
              citations={msg.citations}
              referencesOnly={!!(isStreaming || msg.photos || msg.photoStatus)}
              isStreaming={isStreaming}
              onCodeContextMenu={onCodeContextMenu}
              onOpenInCanvas={onOpenInCanvas}
            />
          ) : isStreaming && (!msg.tools || msg.tools.length === 0) && !msg.reasoning ? (
            <div className="flex items-center gap-2 text-xs text-slate-400 py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
              Venice 응답 생성 중...
            </div>
          ) : null}
          {/* Messages delivered during this turn (no order record): below what the turn wrote */}
          {msg.directives?.length ? <DeliveredInputs inputs={msg.directives} /> : null}
          </>
        )}

        {/* Why the turn failed, in plain Korean, with the next step (saved with the message) */}
        {runError && !isStreaming && (
          <RunErrorNotice
            error={runError}
            alert={liveAlert}
            onAction={canAct ? (action) => onErrorAction(msg.id, action) : undefined}
          />
        )}

        {msg.photos && msg.photos.length > 0 && (
          <div className="flex flex-wrap gap-3 pt-2" aria-label="사진 자료">
            {msg.photos.slice(0, 2).map(p => {
              if (!/^\/9j\/[A-Za-z0-9+/]+=*$/.test(p.base64) || p.base64.length > 65536) return null;
              const dataUrl = 'data:image/jpeg;base64,' + p.base64;
              const image = { kind: 'image' as const, dataUrl, name: p.title + '.jpg', mimeType: 'image/jpeg' };
              let source: string | undefined;
              let publisher = '';
              if (p.source && p.origin !== 'upload') {
                try {
                  const link = new URL(p.source);
                  if (/^https?:$/.test(link.protocol) && !link.username && !link.password && !link.port &&
                      /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(link.hostname) && !/\.(local|internal|localhost|lan|home|arpa|invalid)$/i.test(link.hostname)) {
                    source = link.href;
                    publisher = link.hostname.replace(/^www\./, '');
                  }
                } catch { /* Ignore malformed historical links. */ }
              }
              const originLabel = { upload: '내 첨부', commons: 'Wikimedia Commons', nasa: 'NASA', nature: 'iNaturalist',
                openverse: 'Openverse · ' + publisher, web: publisher || '웹 이미지' }[p.origin];
              return (
                <figure key={p.id} className="w-full max-w-[21rem] overflow-hidden rounded-2xl border border-slate-400/20 bg-slate-400/5">
                  <button type="button" className="block w-full cursor-zoom-in bg-black/10" onClick={() => openMediaViewer(image)}
                    onContextMenu={(e) => { e.preventDefault(); openMediaContextMenu(e, image); }}>
                    <img src={dataUrl} alt={p.caption || p.title} loading="lazy" className="w-full h-52 object-contain" />
                  </button>
                  <figcaption className="space-y-1 px-3 py-2.5 text-xs leading-relaxed break-words">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {p.recalled && `이 대화 #${p.seq} · `}
                      {originLabel}
                      {p.match === 'image' ? ' · 이미지 유사 검색' : p.match === 'hybrid' ? ' · 시각 기억' : ''}
                      {p.verified === 'vision' ? ' · 비전 확인' : p.verified === 'similarity' ? ' · 유사 후보' : p.verified === 'source' ? ' · 출처 확인' : ''}
                    </div>
                    <div>{p.caption || p.title}</div>
                    {source && <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      <a href={source} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{p.origin === 'web' ? '출처 페이지 ↗' : '원본 및 이용 조건 ↗'}</a>
                      {p.creator && ' · ' + p.creator}{p.license && ' · ' + p.license}
                    </div>}
                  </figcaption>
                </figure>
              );
            })}
          </div>
        )}
        {msg.photoStatus && (
          <div role="status" className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <ImageIcon className="w-3.5 h-3.5 shrink-0" />
            {msg.photoStatus === 'not_found' ? '이 대화에서 맞는 사진을 찾지 못했습니다.'
              : msg.photoStatus === 'local' ? '현재 이 대화의 사진만 사용합니다.'
              : msg.photoStatus === 'visual_unavailable' ? '첨부 사진이나 로컬 이미지 검색 모델을 확인할 수 없습니다.'
              : msg.photoStatus === 'budget' ? '모델 입력 한도 때문에 사진을 제외했습니다.'
              : msg.photoStatus === 'unverified' ? '모델이 적합하다고 확인한 사진이 없습니다.'
              : '출처와 파일을 확인할 수 있는 사진을 찾지 못했습니다.'}
          </div>
        )}

        {/* Web Search Citations */}
        {msg.citations && msg.citations.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {msg.citations.map((c, idx) => (
              <a
                key={idx}
                href={citationUrl(c)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/25 text-[11px] text-sky-300 max-w-full sm:max-w-[260px] truncate"
              >
                <Globe className="w-3 h-3 shrink-0" />
                <span className="truncate">{idx + 1}. {c.title || c.url}</span>
              </a>
            ))}
          </div>
        )}

        {msg.chatReconciled && !isStreaming && (
          <p className="m-0 text-xs text-slate-500">서버가 요청과 원자료를 대조해 응답을 보정했습니다.</p>
        )}
        {msg.chatWarning && !isStreaming && (
          <p role="status" className="m-0 text-xs text-amber-600 dark:text-amber-200">{msg.chatWarning}</p>
        )}
        {outcomeKey === 'truncated' && !msg.chatWarning && !isStreaming && (
          <p className="m-0 text-[11.5px] text-amber-200/90">응답이 길이 한도에서 잘렸어요. ‘계속’이라고 보내면 이어서 씁니다.</p>
        )}

        {/* Footer metadata */}
        {!isStreaming && (msg.content || msg.usage || showOutcome) && (
          <div className="flex items-center flex-wrap gap-3 text-[11px] text-slate-500 pt-0.5">
            {showOutcome && outcomeKey && <OutcomeBadge kind={outcomeKey} />}
            {msg.content && (
              <button
                type="button"
                onClick={() => {
                  copyText(msg.content, '응답을 복사했습니다.');
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1200);
                }}
                className="tap inline-flex items-center gap-1 hover:text-slate-300 cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            )}
            {msg.content && onOpenInCanvas && (
              <button
                type="button"
                onClick={() => onOpenInCanvas(msg.content, 'markdown', 'Response Canvas')}
                className="tap inline-flex items-center gap-1 hover:text-indigo-300 cursor-pointer"
                title="이 응답을 Canvas 분할 뷰에서 열기"
              >
                <Layers className="w-3 h-3" /> Canvas
              </button>
            )}
            <button
              type="button"
              onClick={(e) => onMessageContextMenu(e, msg)}
              className="tap inline-flex items-center gap-1 hover:text-slate-300 cursor-pointer"
              title="더 많은 액션 (우클릭)"
            >
              <MoreVertical className="w-3 h-3" /> 액션
            </button>
            {msg.usage?.total_tokens ? (
              <span className="font-mono" title={msg.model || msg.usage.model ? `답한 모델: ${msg.model || msg.usage.model}` : undefined}>
                {msg.usage.prompt_tokens} in · {msg.usage.completion_tokens} out
                {msgCostUsd !== null ? ` · ~$${msgCostUsd < 0.01 ? msgCostUsd.toFixed(4) : msgCostUsd.toFixed(3)}` : ''}
              </span>
            ) : null}
            {(msg.model || msg.usage?.model) && (
              <span className="font-mono truncate max-w-[12rem]">
                <span className="sr-only">답한 모델 </span>
                {msg.model || msg.usage?.model}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

/** First line of a reasoning stretch, shown while it is folded. */
function reasoningPreview(text: string): string {
  const line = text.trim().split(/\r?\n/).find((l) => l.trim()) || '';
  return line.replace(/^[#>*\-\s]+/, '').slice(0, 140);
}

/** One stretch of reasoning in the turn's timeline: open while it streams, folded once the turn moves on. */
/** Messages delivered into a running turn: user steering, another session's message, a child's report. */
const DeliveredInputs: React.FC<{ inputs: Directive[] }> = ({ inputs }) => {
  const nameOf = useContext(SessionNameContext);
  // Who it came from: the sending session's current name for session messages and reports
  const sender = (d: Directive) => {
    const from = (d as Directive & { from?: string }).from;
    if (!from || d.origin === 'system') return from && d.origin === 'system' ? from : '';
    return nameOf(from) || shortId(from);
  };
  return (
    <div className="space-y-2">
      {inputs.map((d) => (
        <div key={d.id} className="space-y-2">
          <div className="ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-xl border border-emerald-400/20 bg-emerald-950/30 px-3 py-2 text-sm">
            <span className="text-emerald-300 text-xs mr-2">
              {d.origin === 'event' ? '세션 보고' : d.origin === 'parent' ? '세션 메시지' : d.origin === 'system' ? '알림' : '전달됨'}
              {sender(d) ? ` · ${d.origin === 'event' || d.origin === 'parent' ? '보낸 세션 ' : ''}${sender(d)}` : ''}
            </span>
            {d.text}
            {d.attachmentNames?.length ? <span className="ml-1.5 text-xs">{d.attachmentNames.join(', ')}</span> : null}
          </div>
          {d.reply && <div role="status" className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-100">{d.reply}</div>}
        </div>
      ))}
    </div>
  );
};

const ReasoningBlock: React.FC<{ text: string; live: boolean }> = ({ text, live }) => {
  const { copyText } = useContextMenu();
  const [open, setOpen] = useState(live);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched) setOpen(live);
  }, [live, touched]);
  return (
    <div className="rounded-xl bg-[#10131d] border border-indigo-500/25 overflow-hidden">
      <div className="flex items-center hover:bg-[#1e2029]/45 transition">
        <button
          type="button"
          onClick={() => {
            setTouched(true);
            setOpen((v) => !v);
          }}
          aria-expanded={open}
          className="flex-1 min-w-0 px-3 py-1.5 min-h-[32px] flex items-center gap-2 text-xs text-indigo-300 cursor-pointer"
        >
          <Brain aria-hidden className={`w-3.5 h-3.5 shrink-0 ${live ? 'animate-pulse text-sky-300' : ''}`} />
          <span className="font-medium shrink-0">{live ? '추론 중…' : '추론'}</span>
          {!open && <span className="truncate text-slate-500">{reasoningPreview(text)}</span>}
          <span className="text-[10px] font-mono text-slate-500 ml-auto shrink-0">{text.length.toLocaleString()}자</span>
          {open ? <ChevronDown aria-hidden className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight aria-hidden className="w-3.5 h-3.5 shrink-0" />}
        </button>
        <button
          type="button"
          onClick={() => copyText(text, '추론 내용을 복사했습니다.')}
          className="px-2 py-1.5 min-h-[32px] text-slate-500 hover:text-indigo-200 cursor-pointer shrink-0"
          title="추론 내용 복사"
          aria-label="추론 내용 복사"
        >
          <Copy aria-hidden className="w-3 h-3" />
        </button>
      </div>
      {open && (
        <div className="px-3.5 pb-3 pt-2 text-xs text-slate-400 border-t border-white/[0.06] max-h-80 overflow-y-auto bg-[#0b0e17]/70">
          <MarkdownRenderer content={text} isStreaming={live} className="text-xs text-slate-300/90" />
        </div>
      )}
    </div>
  );
};

/**
 * Tool calls made back to back. While they run, or when an approval waits, every card shows; a
 * finished group of three or more folds into one line (names, count, errors) that opens on a tap.
 */
const ToolGroup: React.FC<{
  tools: ToolEventItem[];
  live: boolean;
  /** Cards start with their diffs folded */
  compact: boolean;
  approvalsLive: boolean;
  expiredApprovals?: ReadonlySet<string>;
  onApprove: (approvalId: string, decision: 'approve' | 'reject', note?: string) => Promise<ApprovalOutcome>;
  onToolContextMenu: (e: React.MouseEvent, tool: ToolEventItem) => void;
  onAttachMediaUrl?: (url: string, kind: 'image' | 'video' | 'audio', name?: string) => void;
}> = ({ tools, live, compact, approvalsLive, expiredApprovals, onApprove, onToolContextMenu, onAttachMediaUrl }) => {
  const [open, setOpen] = useState(false);
  const busy = tools.some((t) => t.status === 'running' || t.status === 'approval');
  const foldable = tools.length >= 3 && !busy && !live;
  const failed = tools.filter((t) => t.status === 'error' || t.status === 'rejected').length;
  const cards = tools.map((tool) => (
    <ToolCard
      key={tool.id}
      tool={tool}
      compact={compact}
      expired={tool.status === 'approval' && (!approvalsLive || Boolean(tool.approvalId && expiredApprovals?.has(tool.approvalId)))}
      onApprove={onApprove}
      onToolContextMenu={onToolContextMenu}
      onAttachMediaUrl={onAttachMediaUrl}
    />
  ));
  if (!foldable) return <div className="space-y-2">{cards}</div>;
  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0f1219]/80 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full min-h-[36px] px-3 py-2 flex items-center gap-2 text-xs text-slate-300 hover:bg-[#1e2029]/45 cursor-pointer text-left"
      >
        <Wrench aria-hidden className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
        <span className="font-medium shrink-0">도구 {tools.length}개</span>
        <span className="truncate text-slate-500">{toolGroupSummary(tools, (n) => TOOL_LABELS[n] || n)}</span>
        <span className={`ml-auto shrink-0 text-[10.5px] ${failed ? 'text-rose-300' : 'text-emerald-300/90'}`}>
          {failed ? `오류 ${failed}` : '모두 완료'}
        </span>
        {open ? <ChevronDown aria-hidden className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight aria-hidden className="w-3.5 h-3.5 shrink-0" />}
      </button>
      {open && <div className="space-y-2 p-2 border-t border-white/[0.06]">{cards}</div>}
    </div>
  );
};

const TOOL_STATUS_TEXT: Record<ToolEventItem['status'], string> = {
  running: '실행 중',
  approval: '승인 필요',
  done: '완료',
  error: '오류',
  rejected: '거부됨',
};

const ToolCard: React.FC<{
  tool: ToolEventItem;
  /** The server no longer knows this approval (restart / expiry, or the run already ended) */
  expired?: boolean;
  onApprove: (approvalId: string, decision: 'approve' | 'reject', note?: string) => Promise<ApprovalOutcome>;
  onToolContextMenu: (e: React.MouseEvent, tool: ToolEventItem) => void;
  onAttachMediaUrl?: (url: string, kind: 'image' | 'video' | 'audio', name?: string) => void;
  /** Start with the diff folded (finished, older turns); an approval card always opens */
  compact?: boolean;
}> = ({ tool, expired = false, onApprove, onToolContextMenu, onAttachMediaUrl, compact = false }) => {
  const { openMediaViewer, openMediaContextMenu } = useContextMenu();
  const [expanded, setExpanded] = useState(tool.status === 'approval' || (!compact && Boolean(tool.diff)));
  // Approval taps: `pending` while the request is on its way, `sent` once the server accepted it
  // (until the run moves the tool on), plus an optional reason for a rejection
  const [pending, setPending] = useState<null | 'approve' | 'reject'>(null);
  const [sent, setSent] = useState<null | 'approve' | 'reject'>(null);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (tool.status === 'approval') setExpanded(true);
  }, [tool.status]);
  useEffect(() => {
    setPending(null);
    setSent(null);
    setReasonOpen(false);
    setReason('');
  }, [tool.approvalId, tool.status]);

  const decide = async (decision: 'approve' | 'reject') => {
    if (!tool.approvalId || pending || sent || expired) return;
    setPending(decision);
    const result = await onApprove(tool.approvalId, decision, decision === 'reject' ? reason.trim().slice(0, 2000) : '');
    setPending(null);
    if (result === 'ok') setSent(decision);
  };
  const awaiting = tool.status === 'approval';
  const statusText = tool.meta?.deferred ? '실행 보류' : awaiting && expired ? '만료됨' : TOOL_STATUS_TEXT[tool.status] || tool.status;

  const summary =
    tool.args?.path ||
    tool.args?.command ||
    tool.args?.pattern ||
    tool.args?.query ||
    tool.args?.url ||
    tool.args?.text ||
    tool.args?.selector ||
    (tool.args?.ref ? `ref:${tool.args.ref}` : '') ||
    tool.args?.expression ||
    tool.args?.prompt ||
    tool.args?.title ||
    tool.args?.name ||
    tool.args?.task ||
    tool.args?.target ||
    '';
  const wsBadge = tool.args?.workspace ? wsBasename(String(tool.args.workspace)) : '';

  return (
    <div
      onContextMenu={(e) => onToolContextMenu(e, tool)}
      className={`rounded-xl border overflow-hidden ${
        awaiting && !expired
          ? 'bg-amber-500/[0.07] border-amber-500/40'
          : (awaiting && expired) || tool.meta?.deferred
          ? 'bg-slate-500/[0.06] border-slate-400/30'
          : tool.status === 'error' || tool.status === 'rejected'
          ? 'bg-rose-500/[0.06] border-rose-500/30'
          : 'bg-[#10141f] border-white/[0.09]'
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full px-3 py-2 flex items-center gap-2 text-xs text-left hover:bg-[#1e2029]/45 cursor-pointer"
      >
        {tool.name.startsWith('browser_') ? (
          <Globe aria-hidden className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        ) : tool.name.startsWith('memory_') || tool.name.startsWith('skill_') || tool.name === 'init_agents_md' ? (
          <Brain aria-hidden className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        ) : tool.name.startsWith('bg_') ? (
          <Server aria-hidden className="w-3.5 h-3.5 text-violet-400 shrink-0" />
        ) : tool.name.startsWith('mcp__') ? (
          <Sparkles aria-hidden className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        ) : (
          <Wrench aria-hidden className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
        )}
        <span className="font-semibold text-slate-200 shrink-0">{TOOL_LABELS[tool.name] || tool.name}</span>
        {tool.name === 'update_plan' && tool.status === 'running' && tool.meta?.planReviewing &&
          <span className="text-[11px] text-sky-300">{tool.meta.reviewContext?.phase === 'collect'
            ? '근거 분할 검수 중' : tool.meta.reviewContext?.phase === 'synthesis' ? '종합 검수 중' : '모델 사전 검수 중'}</span>}
        {wsBadge && (
          <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-200 font-mono text-[10px] shrink-0">
            {wsBadge}
          </span>
        )}
        {tool.meta?.paged && <span className="text-[10px] text-amber-300">긴 결과 · 구간 조회</span>}
        {tool.meta?.interruptedByUser && <span className="text-[10px] text-amber-300">이전 요청 중단</span>}
        {tool.meta?.timedOut ? <span className="text-[10px] text-rose-300">시간 초과</span>
          : tool.meta?.exitCode != null && <span className="text-[10px] text-slate-400">종료 {tool.meta.exitCode}</span>}
        {tool.meta?.visionAttached && (
          <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/30 text-sky-200 text-[10px] font-medium shrink-0">
            Vision 피드백{tool.meta?.annotated ? ' · SoM' : ''}
          </span>
        )}
        {summary && <span className="font-mono text-[11px] text-slate-400 truncate flex-1 min-w-0">{String(summary)}</span>}
        <span className="shrink-0 ml-auto">
          {tool.status === 'running' && <Loader2 aria-hidden className="w-3.5 h-3.5 text-sky-400 animate-spin" />}
          {awaiting && !expired && (
            <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10.5px] font-semibold">
              승인 필요
            </span>
          )}
          {awaiting && expired && (
            <span className="px-2 py-0.5 rounded-md bg-slate-500/25 text-slate-200 text-[10.5px] font-semibold">
              만료됨
            </span>
          )}
          {tool.status === 'done' && <Check aria-hidden className="w-3.5 h-3.5 text-emerald-400" />}
          {!tool.meta?.deferred && (tool.status === 'error' || tool.status === 'rejected') && <X aria-hidden className="w-3.5 h-3.5 text-rose-400" />}
          {!awaiting && <span className={tool.meta?.deferred ? 'text-[11px] text-slate-300' : 'sr-only'}>{statusText}</span>}
        </span>
        {expanded ? (
          <ChevronDown aria-hidden className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        ) : (
          <ChevronRight aria-hidden className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        )}
      </button>

      {SESSION_TOOL_NAMES.has(tool.name) && <SessionToolSummary tool={tool} />}
      {expanded && (
        <div className="px-3 pb-3 pt-1.5 border-t border-white/[0.06] space-y-2.5">
          {tool.name === 'update_plan' && typeof tool.meta?.planElapsedMs === 'number' && (
            <div className="text-xs text-slate-400 tabular-nums">
              전체 {tool.meta.planElapsedMs.toLocaleString()}ms · {typeof tool.meta.planReviewMs === 'number'
                ? `모델 사전 검수 ${tool.meta.planReviewMs.toLocaleString()}ms 포함` : '모델 호출 없음'}
              {tool.meta.reviewContext && <p className="mt-1 break-words">검증 모델 전용 · 입력 {tool.meta.reviewContext.estimated ? '약 ' : ''}
                {fmtTokens(tool.meta.reviewContext.input)} 토큰 · {tool.meta.reviewContext.requests}회 요청</p>}
            </div>
          )}
          {/* What approving does / did, per tool, in full (paths, targets, coordinates, code, content) */}
          {(awaiting || isGatedTool(tool.name, tool.args)) && (
            <ApprovalPreview tool={tool} phase={awaiting && !expired ? 'approval' : 'record'} />
          )}
          {tool.diff && <DiffBlock diff={tool.diff} />}
          {awaiting && expired && (
            <p className="m-0 text-[11.5px] text-slate-300">
              이 승인 요청은 더 이상 유효하지 않아요 — 서버가 다시 시작됐거나 시간이 지났어요. 필요하면 같은 작업을 다시 요청하세요.
            </p>
          )}
          {awaiting && !expired && tool.approvalId && (
            <div className="space-y-2 pt-1" aria-busy={pending ? true : undefined}>
              {sent ? (
                <p role="status" className="m-0 flex items-center gap-1.5 text-[11.5px] text-slate-200">
                  <Loader2 aria-hidden className="w-3.5 h-3.5 animate-spin text-sky-300" />
                  {sent === 'approve' ? '승인했어요 · 실행을 기다리는 중…' : '거부를 전달했어요 · 에이전트가 다음 단계를 정하는 중…'}
                </p>
              ) : (
                <>
                  <div className="tap-area flex flex-wrap items-center gap-2 gap-y-3">
                    {/* 승인 = 이 카드의 주 동작 (칠한 초록 유리), 거부 = 빨간 유리 */}
                    <GlassButton
                      size="sm"
                      material="tinted"
                      disabled={Boolean(pending)}
                      onClick={() => decide('approve')}
                      iconPosition="start"
                      icon={pending === 'approve' ? <Loader2 className="animate-spin" /> : <UserCheck />}
                      className="bg-emerald-600 text-white !text-xs"
                    >
                      {pending === 'approve' ? '보내는 중…' : '승인 및 실행'}
                    </GlassButton>
                    <GlassButton
                      size="sm"
                      material="tinted"
                      disabled={Boolean(pending)}
                      onClick={() => decide('reject')}
                      iconPosition="start"
                      icon={pending === 'reject' ? <Loader2 className="animate-spin" /> : <X />}
                      className="bg-rose-600 text-white !text-xs"
                    >
                      {pending === 'reject' ? '보내는 중…' : reason.trim() ? '사유와 함께 거부' : '거부'}
                    </GlassButton>
                    <button
                      type="button"
                      aria-expanded={reasonOpen}
                      onClick={() => setReasonOpen((v) => !v)}
                      disabled={Boolean(pending)}
                      className="min-h-7 px-1 text-[11.5px] text-slate-300 hover:text-white underline underline-offset-2 cursor-pointer disabled:opacity-50"
                    >
                      {reasonOpen ? '사유 닫기' : '거부 사유 적기'}
                    </button>
                  </div>
                  {reasonOpen && (
                    <label className="block text-[11px] text-slate-400">
                      거부 사유 (선택) — 에이전트에게 그대로 전달됩니다
                      <textarea
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        rows={2}
                        maxLength={2000}
                        placeholder="예: 이 폴더는 지우지 말고 build 폴더만 정리해 주세요"
                        className="mt-1 w-full rounded-lg bg-[#080a0f] border border-white/10 focus:border-rose-400/50 text-[12px] text-slate-100 placeholder:text-slate-600 px-2.5 py-1.5 outline-none resize-y"
                      />
                    </label>
                  )}
                </>
              )}
            </div>
          )}
          {tool.output && (
            <pre className="p-2.5 rounded-lg bg-[#080a0f] border border-white/[0.07] font-mono text-[11px] text-slate-300 overflow-auto max-h-56 whitespace-pre-wrap break-all m-0">
              {tool.output}
            </pre>
          )}
          {tool.media && tool.media.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {tool.media.map((m, i) => {
                const mediaKind = m.kind || 'image';
                const mediaName = extractFilenameFromUrl(
                  m.url,
                  m.prompt || TOOL_LABELS[tool.name] || `media-${i + 1}`
                );
                const mediaItem: MediaPreviewItem = {
                  kind: mediaKind,
                  name: mediaName,
                  url: m.url,
                  prompt: m.prompt || TOOL_LABELS[tool.name] || tool.name,
                };
                const extraItems: ContextMenuItem[] = onAttachMediaUrl
                  ? [
                      {
                        label: '입력창에 다시 첨부',
                        icon: Paperclip,
                        onSelect: () => onAttachMediaUrl(m.url, mediaKind, mediaName),
                      },
                    ]
                  : [];

                if (mediaKind === 'video') {
                  return (
                    <MediaInteractiveWrapper
                      key={i}
                      title="클릭하여 크게 보기 · 우클릭/길게 눌러 복사·다운로드"
                      onOpen={() => openMediaViewer(mediaItem)}
                      onContextAction={(pos, evt) =>
                        openMediaContextMenu(evt || pos, mediaItem, { extraItems })
                      }
                      className="relative group/media inline-block max-w-full rounded-xl overflow-hidden border border-white/10 hover:border-violet-400/50 transition cursor-pointer"
                    >
                      <video src={m.url} controls className="max-h-60 max-w-full block bg-black" />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openMediaViewer(mediaItem);
                        }}
                        className="absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-black/70 hover:bg-black/90 text-[10.5px] text-slate-100 cursor-pointer"
                      >
                        <Maximize2 className="w-3 h-3" /> 크게 보기
                      </button>
                    </MediaInteractiveWrapper>
                  );
                }

                if (mediaKind === 'audio') {
                  return (
                    <MediaInteractiveWrapper
                      key={i}
                      title="클릭하여 크게 보기 · 우클릭/길게 눌러 복사·다운로드"
                      onOpen={() => openMediaViewer(mediaItem)}
                      onContextAction={(pos, evt) =>
                        openMediaContextMenu(evt || pos, mediaItem, { extraItems })
                      }
                      className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#2e3038]/45 hover:bg-[#4e4f56]/45 border border-white/10 hover:border-amber-400/45 text-xs text-slate-200 cursor-pointer transition"
                    >
                      <Mic className="w-4 h-4 text-amber-400 shrink-0" />
                      <span className="truncate max-w-[200px]">{mediaName}</span>
                      <Maximize2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </MediaInteractiveWrapper>
                  );
                }

                return (
                  <MediaInteractiveWrapper
                    key={i}
                    title="좌클릭/터치로 크게 보기 · 우클릭/길게 눌러 복사·다운로드"
                    onOpen={() => openMediaViewer(mediaItem)}
                    onContextAction={(pos, evt) =>
                      openMediaContextMenu(evt || pos, mediaItem, { extraItems })
                    }
                    className="relative group/media inline-block max-w-full cursor-zoom-in rounded-xl overflow-hidden border border-white/10 hover:border-sky-400/50 transition"
                  >
                    <img
                      src={m.url}
                      alt={m.prompt || TOOL_LABELS[tool.name] || 'Generated'}
                      draggable={false}
                      className="max-h-60 max-w-full block object-contain bg-[#090b10]"
                    />
                    <span className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-black/70 backdrop-blur-xs border border-white/10 text-[10.5px] text-slate-100 opacity-85 sm:opacity-0 sm:group-hover/media:opacity-100 transition">
                      <Maximize2 className="w-3 h-3" /> 크게 보기
                    </span>
                  </MediaInteractiveWrapper>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
