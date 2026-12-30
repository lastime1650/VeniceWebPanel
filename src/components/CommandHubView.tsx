// 글래스 UI 판 (src/glass/ 겹침층): 허브 화면. 구역 바꾸기 = GlassTabs (렌즈가 오감), 주 동작 = 색 유리 버튼,
// select = GlassSelect, 한 줄 입력 = GlassInput, 고정(Pin) = Checkbox, 예약 작업 켜고 끄기 = Switch, Cron 프리셋 = GlassTabs,
// '매일 시각' = GlassPopover 안의 GlassDateReel(시각). 메모리 카드·실행 기록·검색 결과 같은 촘촘한 목록은 평범한 버튼(부드러운 hover)
import React, { useCallback, useEffect, useState } from 'react';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassSelect } from './liquid-glass/glass-select';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassDateReel } from './liquid-glass/glass-date-reel';
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from './liquid-glass/glass-popover';
import { Switch } from './liquid-glass/controls/Switch';
import { Checkbox } from './liquid-glass/controls/Checkbox';
import {
  Brain,
  Plug,
  BookOpen,
  Clock,
  Monitor,
  Smartphone,
  Plus,
  Trash2,
  Pin,
  Search,
  RefreshCw,
  Save,
  Play,
  Power,
  PowerOff,
  FolderPlus,
  FileText,
  Sparkles,
  Camera,
  Clipboard,
  ClipboardPaste,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  Wrench,
  BarChart3,
  Eye,
} from 'lucide-react';
import {
  WindowsComputerUseSection,
  DeepResearchSection,
  AgentHooksSection,
  AnalyticsBackupSection,
} from './HubExtensions';
import { MobileControl } from './MobileControl';
import { api } from '../api';
import type {
  Attachment,
  DesktopWindowInfo,
  McpServerInfo,
  MemoryItem,
  PublicSettings,
  ScheduleJob,
  ScheduleRun,
  VaultSearchHit,
  VaultStatusInfo,
  VeniceModel,
  WorkspaceDocsDiscovery,
} from '../types';
import { FolderBrowserModal } from './FolderBrowserModal';
import { useContextMenu } from './ContextMenu';
import { MarkdownRenderer } from './MarkdownRenderer';
import { scheduleRunView, SCHEDULE_TONE_CLASS } from './scheduleStatus';

export type HubSection = 'memory' | 'research' | 'desktop' | 'mobile' | 'mcp' | 'vault' | 'hooks' | 'cron' | 'analytics';

interface CommandHubViewProps {
  settings: PublicSettings;
  onSettingsChange?: (settings:PublicSettings)=>void;
  textModels: VeniceModel[];
  initialSection?: HubSection;
  onSendToChat: (payload: { mode?: 'chat' | 'agent'; prompt?: string; attachment?: Attachment }) => void;
}

const MEMORY_CATEGORIES = [
  { id: 'all', label: '전체' },
  { id: 'preference', label: '선호/규칙' },
  { id: 'architecture', label: '아키텍처' },
  { id: 'convention', label: '컨벤션' },
  { id: 'bugfix', label: '버그/해법' },
  { id: 'workflow', label: '워크플로우' },
  { id: 'fact', label: '사실/지식' },
  { id: 'skill', label: '스킬' },
] as const;

/** 보이지 않는 이름표: 자리표시만 쓰던 줄에서 GlassSelect 가 48 px 한 줄로 서게 (이름은 화면 읽기 프로그램용) */
const srLabel = (text: string) => <span className="sr-only">{text}</span>;
/** 주 동작 색 유리 (indigo 그라데이션 버튼의 단색판) */
const PRIMARY = 'bg-indigo-500 text-white';
/** 젖빛 여러 줄 입력 (textarea 는 그대로 두고 모양만) */
const FROSTED_TEXTAREA =
  'w-full rounded-2xl bg-[#23252e]/45 border border-white/10 focus:border-[#3291FF]/60 text-xs text-slate-100 outline-none placeholder:text-slate-500 transition-colors';
/** 촘촘한 목록 안의 작은 아이콘 버튼 (유리 대신 부드러운 hover) */
const ROW_ICON_BTN = 'p-1.5 rounded-xl hover:bg-[#33353d]/45 cursor-pointer transition-colors';

const CRON_PRESETS = [
  { label: '매 30분', cron: '*/30 * * * *' },
  { label: '매시간 정각', cron: '0 * * * *' },
  { label: '매일 오전 9시', cron: '0 9 * * *' },
  { label: '매일 자정', cron: '0 0 * * *' },
  { label: '매주 월 9시', cron: '0 9 * * 1' },
];

const pad2 = (n: number) => String(n).padStart(2, '0');
/** "m h * * *" (매일 그 시각) 이면 "HH:MM" (분은 5분 눈금에 맞춤), 아니면 null */
function cronToDailyTime(cron: string): string | null {
  const m = /^(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+\*$/.exec(cron.trim());
  if (!m) return null;
  const min = Number(m[1]);
  const hour = Number(m[2]);
  if (min > 59 || hour > 23) return null;
  const snapped = Math.min(55, Math.round(min / 5) * 5);
  return `${pad2(hour)}:${pad2(snapped)}`;
}

export const CommandHubView: React.FC<CommandHubViewProps> = ({
  settings,
  onSettingsChange,
  textModels,
  initialSection = 'memory',
  onSendToChat,
}) => {
  const { copyText, showToast, askConfirm } = useContextMenu();
  /** A button's work: a failure is shown instead of being lost. */
  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (err: any) {
      showToast(err?.message || '요청을 처리하지 못했습니다.', 'error');
    }
  };
  const [section, setSection] = useState<HubSection>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // One workspace folder at a time; its memory lives in <folder>/.venice/memory.sqlite (no global memory)
  const workspaces = [settings.workspacePath];
  const memWorkspace = settings.workspacePath;
  const memWorkspaceName = String(memWorkspace || '').split(/[\\/]/).filter(Boolean).pop() || memWorkspace;
  const memFilePath = `${String(memWorkspace || '').replace(/[\\/]+$/, '')}\\.venice\\memory.sqlite`;

  // =========================================================================
  // 1. MEMORY & AGENTS.md / CLAUDE.md / SKILLS.md STATE
  // =========================================================================
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const profile=settings.memoryProfile;
  const [profileDraft,setProfileDraft]=useState(profile||'local');
  const [profileBusy,setProfileBusy]=useState(false);
  const [feedbackBusy,setFeedbackBusy]=useState('');
  const [loadedProfile,setLoadedProfile]=useState<string|false|undefined>();
  const profileReady=loadedProfile===profile;
  useEffect(()=>{setProfileDraft(profile||'local')},[profile]);
  const updateProfile=async(next:string|false)=>{
    if(profileBusy||next==='')return;
    setProfileBusy(true);
    try{
      const result=await api.saveSettings({memoryProfile:next});
      memoryRequest.current++;
      setLoadedProfile(undefined);
      onSettingsChange?.(result);
      showToast(next===false?'검색 개인화를 껐습니다.':'검색 프로필을 적용했습니다.','success');
    }catch(err:any){showToast(err.message,'error')}
    finally{setProfileBusy(false)}
  };
  const [editingMemory,setEditingMemory]=useState<MemoryItem|null>(null);
  const [revisions,setRevisions]=useState<MemoryItem[]>([]);
  const [page,setPage]=useState(0);
  const memoryRequest=React.useRef(0);
  const editMemory=(m?:MemoryItem,current=m)=>{
    setEditingMemory(current||null);setMemTitle(m?.title||'');setMemContent(m?.content||'');
    setMemCatInput(m?.category||'preference');setMemTags(m?.tags.join(', ')||'');setMemPinned(m?.pinned??true);
    if(!current)setRevisions([]);
  };
  useEffect(()=>{editMemory();setMemories([]);setPage(0)},[memWorkspace]);
  const [memQuery, setMemQuery] = useState('');
  const [memCategory, setMemCategory] = useState('all');
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memCatInput, setMemCatInput] = useState<MemoryItem['category']>('preference');
  const [memTags, setMemTags] = useState('');
  const [memPinned, setMemPinned] = useState(true);
  const [memDocs, setMemDocs] = useState<WorkspaceDocsDiscovery | null>(null);
  const [editingDoc, setEditingDoc] = useState<{ workspace: string; filename: string; content: string } | null>(null);
  const [skillFormOpen, setSkillFormOpen] = useState(false);
  const [skillSlug, setSkillSlug] = useState('');
  const [skillName, setSkillName] = useState('');
  const [skillDesc, setSkillDesc] = useState('');
  const [skillBody, setSkillBody] = useState('');
  const [skillScope, setSkillScope] = useState<'workspace' | 'global'>('workspace');

  const loadMemoriesAndDocs = useCallback(async () => {
    const request=++memoryRequest.current;
    try {
      const [mems,docs]=await Promise.all([
        api.getMemories({workspace:memWorkspace,category:memCategory!=='all'?memCategory:undefined,query:memQuery||undefined,offset:page*200}),
        api.getMemoryDocs(workspaces),
      ]);
      if(request!==memoryRequest.current)return;
      if(page&&mems.length===0){setPage(page-1);return}
      setMemories(mems); setMemDocs(docs); setLoadedProfile(profile);
    }catch(err:any){if(request===memoryRequest.current){setMemories([]);showToast(err.message,'error')}}
  }, [memCategory,memQuery,memWorkspace,page,profile]);
  const rateMemory=async (m:MemoryItem,vote:'useful'|'irrelevant')=>{
    if(!profile||!profileReady||feedbackBusy||m.workspace!==memWorkspace)return;
    setFeedbackBusy(m.id);
    try{
      const signal=m.feedback===vote?'clear':vote;
      await api.memoryFeedback(m,signal,profile);
      if(activeScope.current===JSON.stringify([memWorkspace,profile])){
        setMemories(rows=>rows.map(x=>x.id===m.id&&x.revision===m.revision?{...x,feedback:signal==='clear'?null:signal}:x));
        showToast(signal==='clear'?'검색 평가를 취소했습니다.':'다음 검색 순위에 반영합니다.','success');
      }
    }catch(err:any){showToast(err.message,'error')}
    finally{setFeedbackBusy('')}
  };
  const activeScope=React.useRef('');
  activeScope.current=JSON.stringify([memWorkspace,profile]);

  useEffect(()=>{
    if(section!=='memory')return;
    const timer=window.setTimeout(()=>void loadMemoriesAndDocs(),200);
    return ()=>{memoryRequest.current++;window.clearTimeout(timer)};
  },[section,loadMemoriesAndDocs]);

  // =========================================================================
  // 2. MCP SERVER HUB STATE
  // =========================================================================
  const [mcpServers, setMcpServers] = useState<McpServerInfo[]>([]);
  const [mcpName, setMcpName] = useState('');
  const [mcpTransport, setMcpTransport] = useState<'stdio' | 'http'>('stdio');
  const [mcpCommand, setMcpCommand] = useState('npx');
  const [mcpArgs, setMcpArgs] = useState('-y @modelcontextprotocol/server-filesystem C:\\');
  const [mcpUrl, setMcpUrl] = useState('http://127.0.0.1:8080/mcp');
  const [mcpBusyId, setMcpBusyId] = useState<string | null>(null);

  const loadMcp = useCallback(async () => {
    try {
      setMcpServers(await api.getMcpServers());
    } catch {}
  }, []);

  useEffect(() => {
    if (section === 'mcp') loadMcp();
  }, [section, loadMcp]);

  // =========================================================================
  // 3. LOCAL KNOWLEDGE VAULT (RAG) STATE
  // =========================================================================
  const [vaultStatus, setVaultStatus] = useState<VaultStatusInfo | null>(null);
  const [vaultQuery, setVaultQuery] = useState('');
  const [vaultHits, setVaultHits] = useState<VaultSearchHit[]>([]);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultFolderModalOpen, setVaultFolderModalOpen] = useState(false);

  const loadVault = useCallback(async () => {
    try {
      setVaultStatus(await api.getVaultStatus());
    } catch {}
  }, []);

  useEffect(() => {
    if (section === 'vault') loadVault();
  }, [section, loadVault]);

  // =========================================================================
  // 4. CRON AUTOMATION SCHEDULER STATE
  // =========================================================================
  const [jobs, setJobs] = useState<ScheduleJob[]>([]);
  const [runs, setRuns] = useState<ScheduleRun[]>([]);
  const [jobName, setJobName] = useState('');
  const [jobCron, setJobCron] = useState('0 9 * * *');
  const [jobMode, setJobMode] = useState<'agent' | 'chat'>('agent');
  const [jobModel, setJobModel] = useState(settings.defaultAgentModel);
  const [jobPrompt, setJobPrompt] = useState('');
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [selectedRun, setSelectedRun] = useState<ScheduleRun | null>(null);
  // '매일 시각' 팝오버: 시각 바퀴(GlassDateReel)로 고른 값을 "m h * * *" 로 넣음 (적용을 눌렀을 때만)
  const [dailyTimeOpen, setDailyTimeOpen] = useState(false);
  const [dailyTime, setDailyTime] = useState('09:00');

  const loadSchedules = useCallback(async () => {
    try {
      const res = await api.getSchedules();
      setJobs(res.jobs || []);
      setRuns(res.runs || []);
    } catch {}
  }, []);

  useEffect(() => {
    if (section === 'cron') loadSchedules();
  }, [section, loadSchedules]);

  // =========================================================================
  // 5. WINDOWS DESKTOP REMOTE ASSISTANT STATE
  // =========================================================================
  const [desktopShot, setDesktopShot] = useState<{
    dataUrl: string;
    width: number;
    height: number;
    monitorIndex: number;
    monitorCount: number;
    capturedAt: string;
  } | null>(null);
  const [desktopMonitor, setDesktopMonitor] = useState(0);
  const [desktopWindows, setDesktopWindows] = useState<DesktopWindowInfo[]>([]);
  const [desktopClip, setDesktopClip] = useState('');
  const [desktopAppTarget, setDesktopAppTarget] = useState('');
  const [desktopBusy, setDesktopBusy] = useState(false);

  const loadDesktopInfo = useCallback(async () => {
    try {
      const [wins, clip] = await Promise.all([api.getDesktopWindows(), api.readDesktopClipboard()]);
      setDesktopWindows(wins);
      setDesktopClip(clip.text || '');
    } catch {}
  }, []);

  useEffect(() => {
    if (section === 'desktop') loadDesktopInfo();
  }, [section, loadDesktopInfo]);

  const [vaultSourcePreview, setVaultSourcePreview] = useState<{
    filename: string;
    startLine: number;
    endLine: number;
    content: string;
  } | null>(null);

  const tabs: Array<{ id: HubSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'memory', label: '메모리 · 지침', icon: Brain },
    { id: 'research', label: '심층 리서치', icon: Search },
    { id: 'desktop', label: 'Windows 제어', icon: Monitor },
    { id: 'mobile', label: '폰 제어', icon: Smartphone },
    { id: 'mcp', label: 'MCP 허브', icon: Plug },
    { id: 'vault', label: '지식 창고', icon: BookOpen },
    { id: 'hooks', label: '자동 Hooks', icon: Wrench },
    { id: 'cron', label: '예약 자동화', icon: Clock },
    { id: 'analytics', label: '사용량 · 백업', icon: BarChart3 },
  ];

  return (
    <div className="h-full w-full flex flex-col bg-[#0a0b0f] overflow-hidden">
      {/* Top Sub-Navigation: 렌즈가 오가는 가로 GlassTabs (좁으면 옆으로 밀어서) */}
      <header className="px-3 sm:px-6 py-2 border-b border-white/[0.08] bg-[#0d1018] flex items-center overflow-x-auto no-scrollbar shrink-0">
        <GlassTabs
          aria-label="허브 구역"
          value={section}
          onValueChange={(v) => setSection(v)}
          highlightClassName="bg-white/90 dark:bg-indigo-500/45"
          className="shrink-0"
          options={tabs.map((t) => {
            const Icon = t.icon;
            return { value: t.id, label: t.label, icon: <Icon /> };
          })}
        />
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-6">
        <div className="max-w-6xl mx-auto space-y-5">
          {/* =============================================================== */}
          {/* SECTION 1: PERSISTENT MEMORY + AGENTS.md / CLAUDE.md / SKILLS.md */}
          {/* =============================================================== */}
          {section === 'memory' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Persistent Memory Column */}
              <div className="lg:col-span-7 space-y-4">
                <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Brain className="w-4 h-4 text-indigo-400" />
                      <h3 className="text-sm font-semibold text-slate-100">
                        영구 메모리 · {memWorkspaceName} · {page+1}쪽
                      </h3>
                    </div>
                    <GlassButton
                      size="sm"
                      aria-label="새로고침"
                      title="새로고침"
                      icon={<RefreshCw />}
                      className="w-8 !px-0"
                      onClick={loadMemoriesAndDocs}
                    />
                  </div>

                  {profile!==undefined&&onSettingsChange&&(
                    <details className="text-xs text-slate-300 rounded-xl border border-white/[0.08] px-3 py-2">
                      <summary className="cursor-pointer select-none break-all">
                        검색 개인화 <span className="text-indigo-200 ml-1">{profile||'꺼짐'}</span>
                      </summary>
                      <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                        같은 프로필 이름을 쓰면 이전 평가가 이어집니다. 프로필은 이 서버 전체에서 선택되며 작업 폴더의 메모리 원문은 공유합니다.
                      </p>
                      <form className="mt-2 flex gap-2 flex-wrap items-center" onSubmit={e=>{e.preventDefault();void updateProfile(profileDraft.trim())}}>
                        <input type="text" maxLength={128} aria-label="검색 프로필 이름" value={profileDraft}
                          className="flex-1 min-w-24 rounded-lg border border-white/10 bg-black/20 px-2.5 py-2 text-slate-100"
                          onChange={e=>setProfileDraft(e.target.value)} />
                        <button type="submit" disabled={!profileDraft.trim()||profileBusy||!!feedbackBusy||profileDraft.trim()===profile}
                          className="py-2 px-2.5 rounded-lg bg-indigo-400/15 text-indigo-200 disabled:opacity-50">적용</button>
                        {profile&&<button type="button" disabled={profileBusy||!!feedbackBusy} onClick={()=>void updateProfile(false)}
                          className="py-2 px-2 text-slate-300 hover:text-white">개인화 끄기</button>}
                      </form>
                    </details>
                  )}

                  {/* Quick Add Memory Form */}
                  <div className="p-3 rounded-xl bg-[#0a0c12] border border-white/[0.08] space-y-3">
                    <div className="text-[11px] text-slate-400 leading-snug">
                      이 폴더에서만 사용합니다. 첫 저장 때 기존 JSON을 가져오며 원본을 보존합니다.{' '}
                      <span className="font-mono text-slate-300 break-all">{memFilePath}</span>
                    </div>
                    {editingMemory&&<div className="space-y-2 text-xs text-indigo-200">
                      <div className="flex items-center justify-between"><span>기억 수정 · 현재 v{editingMemory.revision}</span>
                        <button type="button" onClick={()=>editMemory()}>수정 취소</button></div>
                      {revisions.length>0&&<details>
                        <summary className="cursor-pointer">이전 버전 불러오기 ({revisions.length})</summary>
                        <div className="max-h-44 overflow-y-auto">
                          {revisions.map(r=><button key={r.revision} type="button" className="block text-left w-full py-2 border-b border-white/10" onClick={()=>editMemory(r,editingMemory)}>
                            v{r.revision} · {new Date(r.updatedAt).toLocaleString()} · {r.title}
                            <div className="truncate text-slate-400">{r.content}</div>
                          </button>)}
                        </div>
                      </details>}
                      <p className="text-slate-400">이전 내용을 불러온 뒤 저장하면 새 버전이 됩니다.</p>
                    </div>}
                    {/* 48 px 줄: 분류 GlassSelect + 고정 Checkbox (저장할 때 함께 쓰이는 선택이라 Switch 가 아닌 Checkbox) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <GlassSelect
                        label={srLabel('메모리 분류')}
                        value={memCatInput}
                        onValueChange={(v) => v && setMemCatInput(v as MemoryItem['category'])}
                        options={MEMORY_CATEGORIES.filter((c) => c.id !== 'all').map((c) => ({ value: c.id, label: c.label }))}
                        className="w-full !gap-0"
                      />
                      <div className="flex items-center h-12 px-1">
                        <Checkbox label="항상 주입 (Pin)" checked={memPinned} onChange={setMemPinned} />
                      </div>
                    </div>

                    <GlassInput
                      aria-label="메모리 제목"
                      value={memTitle}
                      onValueChange={(v) => setMemTitle(v)}
                      placeholder="메모리 제목 (예: 빌드 시 npm.cmd 사용, 한국어 직설 응답 선호)"
                      clearLabel="지우기"
                      className="w-full"
                    />
                    <textarea
                      rows={2}
                      value={memContent}
                      onChange={(e) => setMemContent(e.target.value)}
                      placeholder="영구 기억할 규칙, 사실, 아키텍처, 해결한 버그 원인을 입력하세요..."
                      className={`${FROSTED_TEXTAREA} px-3 py-2 resize-none`}
                    />
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <GlassInput
                          aria-label="태그"
                          value={memTags}
                          onValueChange={(v) => setMemTags(v)}
                          placeholder="태그 (쉼표 구분: windows, build)"
                          clearLabel="지우기"
                          className="w-full"
                        />
                      </div>
                      <GlassButton
                        material="tinted"
                        className={PRIMARY}
                        icon={<Plus />}
                        iconPosition="start"
                        onClick={async () => {
                          if (!memTitle.trim() || !memContent.trim()) return;
                          try {
                            await api.saveMemory({
                              id:editingMemory?.id,revision:editingMemory?.revision,
                              workspace: memWorkspace,
                              category: memCatInput,
                              title: memTitle.trim(),
                              content: memContent.trim(),
                              tags: memTags.split(',').map((t) => t.trim()).filter(Boolean),
                              pinned: memPinned,
                              source: 'user',
                            });
                            editMemory();
                            await loadMemoriesAndDocs();
                            showToast(`"${memWorkspaceName}" 작업 폴더의 메모리로 저장했습니다.`, 'success');
                          } catch (err: any) {
                            showToast(err.message, 'error');
                          }
                        }}
                      >
                        저장
                      </GlassButton>
                    </div>
                  </div>

                  {/* Filter & Search: 48 px 줄 (GlassSelect 가 있어 검색 칸도 lg) */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <GlassInput
                        size="lg"
                        aria-label="메모리 검색"
                        start={<Search />}
                        value={memQuery}
                        onValueChange={(v) => {setPage(0);setMemQuery(v)}}
                        placeholder="메모리 검색..."
                        clearLabel="지우기"
                        className="w-full"
                      />
                    </div>
                    <GlassSelect
                      label={srLabel('분류로 거르기')}
                      value={memCategory}
                      onValueChange={(v) => {if(v){setPage(0);setMemCategory(v)}}}
                      options={MEMORY_CATEGORIES.map((c) => ({ value: c.id, label: c.label }))}
                      className="!w-full sm:!w-44 !gap-0"
                    />
                  </div>

                  {(page>0||memories.length===200)&&<div className="flex justify-between text-xs text-indigo-200">
                    <button disabled={page===0} onClick={()=>setPage(page-1)}>이전</button><span>{page+1}쪽 · {memories.length}개</span>
                    <button disabled={memories.length<200} onClick={()=>setPage(page+1)}>다음</button>
                  </div>}
                  {/* Memory Cards */}
                  <div className="space-y-2 max-h-[460px] overflow-y-auto pr-0.5">
                    {memories.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-500">
                        이 작업 폴더에 저장된 메모리가 없습니다. 위에서 추가하거나 에이전트가 작업 중 기록합니다.
                      </div>
                    ) : (
                      memories.map((m) => (
                        <div
                          key={m.id}
                          className={`p-3 rounded-xl border space-y-1.5 ${
                            m.pinned
                              ? 'bg-indigo-500/[0.08] border-indigo-400/35'
                              : 'bg-[#0a0c12] border-white/[0.08]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-semibold text-slate-100">{m.title}</span>
                                <span className="px-1.5 py-0.2 rounded bg-[#292a33]/45 text-[10px] text-slate-400">
                                  {m.category}
                                </span>
                                <span className="text-[9.5px] text-slate-500">{m.source} · v{m.revision||1}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button type="button" aria-label={m.title+' 수정 및 기록'} className="text-xs text-indigo-200 px-1" onClick={async e=>{
                                const el=e.currentTarget;
                                try{
                                  const data=await api.memoryHistory(m);
                                  if(!el.isConnected)return;
                                  editMemory(m);setRevisions(data.data);
                                  el.closest('section')?.scrollIntoView({block:'start'});
                                }catch(err:any){showToast(err.message,'error')}
                              }}>수정</button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try{await api.togglePinMemory(m.id,memWorkspace,m.revision);
                                    if(editingMemory?.id===m.id)editMemory();
                                    await loadMemoriesAndDocs()
                                  }catch(err:any){showToast(err.message,'error')}
                                }}
                                className={`${ROW_ICON_BTN} ${m.pinned ? 'text-amber-300' : 'text-slate-500'}`}
                                title="고정(항상 주입) 토글"
                                aria-label="고정(항상 주입) 토글"
                                aria-pressed={m.pinned}
                              >
                                <Pin className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => copyText(m.content, '메모리 내용을 복사했습니다.')}
                                className={`${ROW_ICON_BTN} text-slate-400 hover:text-white`}
                                title="복사"
                                aria-label="복사"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok=await askConfirm({title:'메모리 삭제',message:`“${m.title}” 항목과 변경 이력을 삭제할까요?`,confirmText:'삭제',danger:true});
                                  if(!ok)return;
                                  try{await api.deleteMemory(m.id,memWorkspace,m.revision);
                                    if(editingMemory?.id===m.id)editMemory();
                                    await loadMemoriesAndDocs()
                                  }catch(err:any){showToast(err.message,'error')}
                                }}
                                className={`${ROW_ICON_BTN} text-slate-500 hover:bg-rose-500/20! hover:text-rose-300`}
                                title="삭제"
                                aria-label="삭제"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="text-xs text-slate-300 whitespace-pre-wrap break-words leading-relaxed">
                            {m.content}
                          </p>
                          {m.relation&&m.relation.status!=='current'&&(
                            <div className="text-xs text-amber-200">
                              {({review:'다른 기록과 대조 필요',superseded:'후속 정정 있음',expired:'적용 기간 종료',future:'적용 예정'})[m.relation.status]}
                            </div>
                          )}
                          {profile&&m.revision&&(
                            <div role="group" aria-label={m.title+' 검색 평가'} className="flex items-center gap-1.5 flex-wrap text-[11px]">
                              <span className="text-slate-400 mr-0.5">검색 순위</span>
                              {(['useful','irrelevant'] as const).map(v=>{
                                const active=profileReady&&m.feedback===v;
                                const label=v==='useful'?'높이기':'낮추기';
                                return <button key={v} type="button" aria-pressed={active}
                                  aria-label={m.title+' 검색 순위 '+label} title={active?'다시 누르면 평가를 취소합니다.':label}
                                  disabled={!profileReady||!!feedbackBusy||profileBusy} onClick={()=>void rateMemory(m,v)}
                                  className={`px-2 py-1 rounded-md border transition-colors ${active?'bg-indigo-400/20 border-indigo-400/40 text-indigo-100':'border-white/10 text-slate-300 hover:bg-white/10'}`}>
                                  {label}{active?' ✓':''}
                                </button>
                              })}
                              {profileReady&&m.feedback&&<span className="text-slate-400">다시 누르면 취소</span>}
                            </div>
                          )}
                          {m.tags?.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {m.tags.map((tg) => (
                                <span key={tg} className="px-1.5 py-0.2 rounded bg-[#23252e]/45 text-[10px] font-mono text-slate-400">
                                  #{tg}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>

              {/* AGENTS.md / CLAUDE.md / SKILLS.md & Modular Skills Column */}
              <div className="lg:col-span-5 space-y-4">
                <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-sky-400" />
                      <h3 className="text-sm font-semibold text-slate-100">
                        AGENTS.md · CLAUDE.md · SKILLS.md
                      </h3>
                    </div>
                    <GlassButton
                      size="sm"
                      material="tinted"
                      className="bg-[#0e3d58] text-sky-100"
                      icon={<Plus />}
                      iconPosition="start"
                      aria-expanded={skillFormOpen}
                      onClick={() => setSkillFormOpen((v) => !v)}
                    >
                      모듈 스킬
                    </GlassButton>
                  </div>

                  {/* Per-workspace quick AGENTS.md / SKILLS.md initializers */}
                  <div className="space-y-1.5">
                    {workspaces.map((ws) => {
                      const wsName = ws.split(/[\\/]/).filter(Boolean).pop() || ws;
                      const foundDocs = (memDocs?.instructionFiles || []).filter(
                        (f) => f.workspace.toLowerCase() === ws.toLowerCase()
                      );
                      const hasAgents = foundDocs.some((f) => /^agents\.md$/i.test(f.filename));
                      return (
                        <div
                          key={ws}
                          className="p-2.5 rounded-xl bg-[#0a0c12] border border-white/[0.07] space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-xs font-mono font-semibold text-slate-200 truncate">{wsName}</span>
                            <div className="flex items-center gap-2">
                              {!hasAgents && (
                                <GlassButton
                                  size="sm"
                                  material="tinted"
                                  className={PRIMARY}
                                  onClick={() => act(async () => {
                                    const res = await api.saveMemoryDoc({ workspace: ws, filename: 'AGENTS.md' });
                                    setEditingDoc({ workspace: ws, filename: res.filename, content: res.content });
                                    await loadMemoriesAndDocs();
                                    showToast(`${wsName}/AGENTS.md 생성 완료`, 'success');
                                  })}
                                >
                                  + AGENTS.md 생성
                                </GlassButton>
                              )}
                              <GlassButton
                                size="sm"
                                onClick={() => act(async () => {
                                  const res = await api.saveMemoryDoc({ workspace: ws, filename: 'SKILLS.md' });
                                  setEditingDoc({ workspace: ws, filename: res.filename, content: res.content });
                                  await loadMemoriesAndDocs();
                                  showToast(`${wsName}/SKILLS.md 생성/열기 완료`, 'success');
                                })}
                              >
                                + SKILLS.md
                              </GlassButton>
                            </div>
                          </div>
                          {foundDocs.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {foundDocs.map((doc) => (
                                <button
                                  key={doc.fullPath}
                                  type="button"
                                  onClick={() =>
                                    setEditingDoc({
                                      workspace: doc.workspace,
                                      filename: doc.filename,
                                      content: doc.content,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/22 border border-emerald-500/30 text-[11px] font-mono text-emerald-200 cursor-pointer transition-colors"
                                >
                                  <CheckCircle2 className="w-3 h-3" /> {doc.relativePath}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-500">
                              아직 지침 파일이 없습니다. 기본 지침 파일명 <code className="text-indigo-300">AGENTS.md</code>를 생성해 보세요.
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Inline AGENTS.md / SKILLS.md Editor */}
                  {editingDoc && (
                    <div className="p-3 rounded-xl bg-[#090b10] border border-indigo-400/35 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono text-indigo-200 truncate">
                          {editingDoc.workspace.split(/[\\/]/).pop()}/{editingDoc.filename}
                        </span>
                        <div className="flex items-center gap-2">
                          <GlassButton
                            size="sm"
                            material="tinted"
                            className={PRIMARY}
                            icon={<Save />}
                            iconPosition="start"
                            onClick={() => act(async () => {
                              await api.saveMemoryDoc(editingDoc);
                              await loadMemoriesAndDocs();
                              showToast(`${editingDoc.filename} 저장 완료`, 'success');
                            })}
                          >
                            저장
                          </GlassButton>
                          <GlassButton size="sm" onClick={() => setEditingDoc(null)}>
                            닫기
                          </GlassButton>
                        </div>
                      </div>
                      <textarea
                        rows={10}
                        value={editingDoc.content}
                        onChange={(e) => setEditingDoc({ ...editingDoc, content: e.target.value })}
                        spellCheck={false}
                        className={`${FROSTED_TEXTAREA} p-2.5 font-mono !text-[11.5px] resize-y`}
                      />
                    </div>
                  )}

                  {/* Modular Skill Creator */}
                  {skillFormOpen && (
                    <div className="p-3 rounded-xl bg-[#0a0c12] border border-sky-400/30 space-y-3">
                      <div className="text-xs font-semibold text-sky-200">새 모듈형 스킬 (SKILL.md)</div>
                      {/* 48 px 줄: slug(lg) + 범위 GlassSelect */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                        <GlassInput
                          size="lg"
                          aria-label="스킬 slug"
                          value={skillSlug}
                          onValueChange={(v) => setSkillSlug(v)}
                          placeholder="slug (예: deploy-verify)"
                          clearLabel="지우기"
                          className="w-full"
                          inputClassName="font-mono"
                        />
                        <GlassSelect
                          label={srLabel('스킬 범위')}
                          value={skillScope}
                          onValueChange={(v) => v && setSkillScope(v as 'workspace' | 'global')}
                          options={[
                            { value: 'workspace', label: '현재 작업 폴더 (skills/)' },
                            { value: 'global', label: '글로벌 스킬 라이브러리' },
                          ]}
                          className="w-full !gap-0"
                        />
                      </div>
                      <GlassInput
                        aria-label="스킬 이름"
                        value={skillName}
                        onValueChange={(v) => setSkillName(v)}
                        placeholder="스킬 이름"
                        clearLabel="지우기"
                        className="w-full"
                      />
                      <GlassInput
                        aria-label="스킬 설명"
                        value={skillDesc}
                        onValueChange={(v) => setSkillDesc(v)}
                        placeholder="언제 이 스킬을 사용할지 한 줄 설명"
                        clearLabel="지우기"
                        className="w-full"
                      />
                      <textarea
                        rows={4}
                        value={skillBody}
                        onChange={(e) => setSkillBody(e.target.value)}
                        placeholder="단계별 실행 절차와 주의사항을 Markdown으로 작성..."
                        className={`${FROSTED_TEXTAREA} px-3 py-2 font-mono resize-none`}
                      />
                      <GlassButton
                        material="tinted"
                        className={`w-full ${PRIMARY}`}
                        onClick={() => act(async () => {
                          if (!skillSlug.trim() || !skillBody.trim()) return;
                          await api.saveModularSkill({
                            scope: skillScope,
                            workspace: settings.workspacePath,
                            slug: skillSlug.trim(),
                            name: skillName.trim() || skillSlug.trim(),
                            description: skillDesc.trim(),
                            body: skillBody,
                          });
                          setSkillSlug('');
                          setSkillName('');
                          setSkillDesc('');
                          setSkillBody('');
                          setSkillFormOpen(false);
                          await loadMemoriesAndDocs();
                          showToast('모듈형 SKILL.md를 저장했습니다.', 'success');
                        })}
                      >
                        SKILL.md 저장
                      </GlassButton>
                    </div>
                  )}

                  {/* Discovered Modular Skills List */}
                  {(memDocs?.skills || []).length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-[11px] font-semibold text-slate-400">
                        탐지된 모듈형 스킬 ({memDocs?.skills.length})
                      </div>
                      {memDocs?.skills.map((sk) => (
                        <div
                          key={sk.id}
                          className="p-2 rounded-lg bg-[#0a0c12] border border-white/[0.07] text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-sky-200 truncate">{sk.name}</span>
                            <span className="text-[10px] font-mono text-slate-500 shrink-0">{sk.scope}</span>
                          </div>
                          {sk.description && (
                            <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">{sk.description}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* SECTION 2: MCP SERVER HUB                                       */}
          {/* =============================================================== */}
          {section === 'mcp' && (
            <div className="space-y-4">
              <section className="p-4 sm:p-5 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Plug className="w-4 h-4 text-indigo-400" />
                    <h3 className="text-sm font-semibold text-slate-100">MCP (Model Context Protocol) 서버 허브</h3>
                  </div>
                  <GlassButton size="sm" aria-label="새로고침" icon={<RefreshCw />} className="w-8 !px-0" onClick={loadMcp} />
                </div>

                {/* Add Server Form: 48 px 줄 (이름 lg · 전송 방식 GlassSelect · 등록 lg) */}
                <div className="p-3.5 rounded-xl bg-[#0a0c12] border border-white/[0.08] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                    <GlassInput
                      size="lg"
                      aria-label="서버 이름"
                      value={mcpName}
                      onValueChange={(v) => setMcpName(v)}
                      placeholder="서버 이름 (예: filesystem, github)"
                      clearLabel="지우기"
                      className="w-full"
                    />
                    <GlassSelect
                      label={srLabel('전송 방식')}
                      value={mcpTransport}
                      onValueChange={(v) => v && setMcpTransport(v as 'stdio' | 'http')}
                      options={[
                        { value: 'stdio', label: '로컬 Stdio 프로세스' },
                        { value: 'http', label: '원격 Streamable HTTP' },
                      ]}
                      className="w-full !gap-0"
                    />
                    <GlassButton
                      size="lg"
                      material="tinted"
                      className={`w-full ${PRIMARY}`}
                      icon={<Plus />}
                      iconPosition="start"
                      onClick={async () => {
                        if (!mcpName.trim()) return;
                        try {
                          const payload =
                            mcpTransport === 'http'
                              ? { name: mcpName.trim(), transport: 'http', url: mcpUrl.trim(), enabled: true }
                              : {
                                  name: mcpName.trim(),
                                  transport: 'stdio',
                                  command: mcpCommand.trim(),
                                  args: mcpArgs
                                    .trim()
                                    .split(/\s+/)
                                    .filter(Boolean),
                                  enabled: true,
                                };
                          const res = await api.saveMcpServer(payload);
                          setMcpServers(res.servers || []);
                          setMcpName('');
                          showToast('MCP 서버를 등록하고 연결을 시도했습니다.', 'success');
                        } catch (err: any) {
                          showToast(err.message, 'error');
                        }
                      }}
                    >
                      서버 등록 & 연결
                    </GlassButton>
                  </div>

                  {mcpTransport === 'stdio' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <GlassInput
                        aria-label="명령어"
                        value={mcpCommand}
                        onValueChange={(v) => setMcpCommand(v)}
                        placeholder="명령어 (예: node, npx.cmd, python)"
                        clearLabel="지우기"
                        className="w-full"
                        inputClassName="font-mono"
                      />
                      <div className="sm:col-span-2 min-w-0">
                        <GlassInput
                          aria-label="인자"
                          value={mcpArgs}
                          onValueChange={(v) => setMcpArgs(v)}
                          placeholder="인자 (공백 구분)"
                          clearLabel="지우기"
                          className="w-full"
                          inputClassName="font-mono"
                        />
                      </div>
                    </div>
                  ) : (
                    <GlassInput
                      aria-label="서버 URL"
                      value={mcpUrl}
                      onValueChange={(v) => setMcpUrl(v)}
                      placeholder="https://example.com/mcp"
                      clearLabel="지우기"
                      className="w-full"
                      inputClassName="font-mono"
                    />
                  )}
                </div>

                {/* Server Cards */}
                <div className="space-y-2.5">
                  {mcpServers.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500">
                      등록된 MCP 서버가 없습니다. 외부 MCP 서버를 연결하면 에이전트가 자동으로 모든 도구를 사용할 수 있습니다.
                    </div>
                  ) : (
                    mcpServers.map((s) => (
                      <div key={s.id} className="p-3.5 rounded-xl bg-[#0a0c12] border border-white/[0.08] space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                s.status === 'connected'
                                  ? 'bg-emerald-400'
                                  : s.status === 'error'
                                  ? 'bg-rose-400'
                                  : 'bg-slate-500'
                              }`}
                            />
                            <span className="text-xs font-semibold text-slate-100">{s.name}</span>
                            <span className="px-1.5 py-0.2 rounded bg-[#2e3038]/45 text-[10px] font-mono text-slate-400">
                              {s.transport}
                            </span>
                            <span className="text-[10.5px] font-mono text-sky-300">{s.tools.length} tools</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {s.status === 'connected' ? (
                              <GlassButton
                                size="sm"
                                icon={<PowerOff />}
                                iconPosition="start"
                                onClick={() => act(async () => {
                                  const res = await api.disconnectMcpServer(s.id);
                                  setMcpServers(res.servers);
                                })}
                              >
                                해제
                              </GlassButton>
                            ) : (
                              <GlassButton
                                size="sm"
                                material="tinted"
                                className="bg-emerald-600 text-white"
                                icon={mcpBusyId === s.id ? <Loader2 className="animate-spin" /> : <Power />}
                                iconPosition="start"
                                disabled={mcpBusyId === s.id}
                                onClick={async () => {
                                  setMcpBusyId(s.id);
                                  try {
                                    const res = await api.connectMcpServer(s.id);
                                    setMcpServers(res.servers);
                                    showToast(`${s.name} MCP 연결 성공`, 'success');
                                  } catch (err: any) {
                                    await loadMcp();
                                    showToast(`연결 실패: ${err.message}`, 'error');
                                  } finally {
                                    setMcpBusyId(null);
                                  }
                                }}
                              >
                                {mcpBusyId === s.id ? '연결 중...' : '연결'}
                              </GlassButton>
                            )}
                            <GlassButton
                              size="sm"
                              aria-label="서버 삭제"
                              title="서버 삭제"
                              icon={<Trash2 className="text-rose-400" />}
                              className="w-8 !px-0"
                              onClick={() => act(async () => {
                                const res = await api.deleteMcpServer(s.id);
                                setMcpServers(res.servers || []);
                              })}
                            />
                          </div>
                        </div>

                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          {s.transport === 'http' ? s.url : `${s.command} ${(s.args || []).join(' ')}`}
                        </div>
                        {s.error && (
                          <div className="text-[11px] text-rose-300 bg-rose-500/10 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {s.error}
                          </div>
                        )}
                        {s.tools.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {s.tools.map((t) => (
                              <span
                                key={t.agentToolName}
                                title={t.description}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-400/25 text-[10.5px] font-mono text-indigo-200"
                              >
                                <Wrench className="w-2.5 h-2.5" /> {t.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* SECTION 3: LOCAL KNOWLEDGE VAULT (DOCUMENT RAG)                 */}
          {/* =============================================================== */}
          {section === 'vault' && (
            <section className="p-4 sm:p-5 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-emerald-400" /> 로컬 지식 창고 (Document RAG Vault)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    PDF · DOCX · Markdown · 코드 · 노트 폴더를 인덱싱해 두면 에이전트가 <code className="text-sky-300">vault_search</code> 및 <code className="text-sky-300">@vault</code>로 즉시 근거를 찾아 답변합니다.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className={PRIMARY}
                    icon={<FolderPlus />}
                    iconPosition="start"
                    onClick={() => setVaultFolderModalOpen(true)}
                  >
                    문서 폴더 추가
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    disabled={vaultBusy}
                    icon={<RefreshCw className={vaultBusy ? 'animate-spin' : ''} />}
                    iconPosition="start"
                    onClick={() => act(async () => {
                      setVaultBusy(true);
                      try {
                        setVaultStatus(await api.reindexVault());
                        showToast('지식 창고 인덱싱이 완료되었습니다.', 'success');
                      } finally {
                        setVaultBusy(false);
                      }
                    })}
                  >
                    재인덱싱
                  </GlassButton>
                </div>
              </div>

              {/* Folders & Stats */}
              <div className="p-3 rounded-xl bg-[#0a0c12] border border-white/[0.08] space-y-2">
                <div className="flex items-center gap-4 text-xs text-slate-300 flex-wrap">
                  <span>인덱싱된 파일: <strong className="text-emerald-300">{vaultStatus?.fileCount || 0}</strong></span>
                  <span>텍스트 청크: <strong className="text-sky-300">{vaultStatus?.chunkCount || 0}</strong></span>
                  {vaultStatus?.updatedAt && (
                    <span className="text-slate-500 font-mono text-[11px]">
                      업데이트: {new Date(vaultStatus.updatedAt).toLocaleString()}
                    </span>
                  )}
                </div>
                <div className="space-y-1">
                  {(vaultStatus?.folders || []).length === 0 ? (
                    <div className="text-xs text-slate-500">아직 등록된 지식 창고 폴더가 없습니다.</div>
                  ) : (
                    vaultStatus?.folders.map((folder) => (
                      <div
                        key={folder}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[#1e2029]/45 hover:bg-[#33353d]/45 text-xs font-mono text-slate-200 transition-colors"
                      >
                        <span className="truncate">{folder}</span>
                        <button
                          type="button"
                          onClick={() => act(async () => {
                            const next = (vaultStatus?.folders || []).filter((f) => f !== folder);
                            setVaultBusy(true);
                            try {
                              setVaultStatus(await api.setVaultFolders(next));
                            } finally {
                              setVaultBusy(false);
                            }
                          })}
                          className={`${ROW_ICON_BTN} p-1! text-slate-500 hover:bg-rose-500/20! hover:text-rose-300 shrink-0`}
                          title="폴더 빼기"
                          aria-label="폴더 빼기"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Instant Search Tester */}
              <form
                onSubmit={(e) => act(async () => {
                  e.preventDefault();
                  if (!vaultQuery.trim()) return;
                  setVaultHits(await api.searchVault(vaultQuery.trim(), 8));
                })}
                className="flex items-center gap-2"
              >
                <div className="flex-1 min-w-0">
                  <GlassInput
                    aria-label="지식 창고 검색어"
                    start={<Search />}
                    value={vaultQuery}
                    onValueChange={(v) => setVaultQuery(v)}
                    placeholder="지식 창고에서 검색할 키워드 입력..."
                    clearLabel="지우기"
                    className="w-full"
                  />
                </div>
                <GlassButton type="submit" material="tinted" className={PRIMARY}>
                  검색
                </GlassButton>
              </form>

              {vaultHits.length > 0 && (
                <div className="space-y-2">
                  {vaultHits.map((h, i) => (
                    <div key={i} className="p-3 rounded-xl bg-[#0a0c12] border border-white/[0.08] space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-sky-300 truncate">
                            {h.rootName}/{h.relativePath}
                          </span>
                          {h.startLine && (
                            <span className="text-[10px] font-mono text-slate-500 shrink-0">
                              L{h.startLine}-{h.endLine}
                            </span>
                          )}
                          {h.matchType && (
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9.5px] font-mono shrink-0 ${
                                h.matchType === 'hybrid'
                                  ? 'bg-emerald-500/20 text-emerald-200'
                                  : h.matchType === 'semantic'
                                  ? 'bg-violet-500/20 text-violet-200'
                                  : 'bg-sky-500/20 text-sky-200'
                              }`}
                            >
                              {h.matchType}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10.5px] font-mono text-emerald-300">RRF {h.score}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const src = await api.getVaultSource(h.fullPath, h.startLine || 1, h.endLine || 60);
                                setVaultSourcePreview(src);
                              } catch (err: any) {
                                showToast(err.message, 'error');
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#2e3038]/45 hover:bg-[#4e4f56]/45 text-slate-200 text-[11px] cursor-pointer transition-colors"
                          >
                            <Eye className="w-3 h-3" /> 원본
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSendToChat({
                                mode: 'agent',
                                prompt: `로컬 지식 창고 문서(\`${h.relativePath}\` L${h.startLine || 1}-${h.endLine || 1})의 다음 발췌 내용을 바탕으로 분석해줘:\n\n> ${h.excerpt.slice(0, 1200)}`,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 text-[11px] cursor-pointer transition-colors"
                          >
                            <Sparkles className="w-3 h-3" /> AI 질문
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-slate-300 whitespace-pre-wrap line-clamp-4">{h.excerpt}</p>
                    </div>
                  ))}
                  {vaultSourcePreview && (
                    <div className="p-3 rounded-xl bg-[#07090e] border border-indigo-400/35 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-indigo-200 min-w-0 truncate">
                          {vaultSourcePreview.filename} (L{vaultSourcePreview.startLine}–{vaultSourcePreview.endLine})
                        </span>
                        <GlassButton size="sm" onClick={() => setVaultSourcePreview(null)}>
                          닫기
                        </GlassButton>
                      </div>
                      <pre className="text-[11px] font-mono text-slate-300 whitespace-pre-wrap max-h-64 overflow-auto m-0">
                        {vaultSourcePreview.content}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* =============================================================== */}
          {/* SECTION 4: CRON AUTOMATION SCHEDULER                            */}
          {/* =============================================================== */}
          {section === 'cron' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-4">
                <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-400" />
                    <h3 className="text-sm font-semibold text-slate-100">예약 자동화 (Cron 스케줄러)</h3>
                  </div>

                  <div className="p-3 rounded-xl bg-[#0a0c12] border border-white/[0.08] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <GlassInput
                        aria-label="작업 이름"
                        value={jobName}
                        onValueChange={(v) => setJobName(v)}
                        placeholder="작업 이름 (예: 매일 오전 뉴스/이슈 브리핑)"
                        clearLabel="지우기"
                        className="w-full"
                      />
                      <GlassInput
                        aria-label="Cron 식"
                        value={jobCron}
                        onValueChange={(v) => setJobCron(v)}
                        placeholder="Cron 5필드 (예: 0 9 * * *)"
                        clearLabel="지우기"
                        className="w-full"
                        inputClassName="font-mono text-sky-200"
                      />
                    </div>
                    {/* 자주 쓰는 주기: 지금 Cron 식과 같은 프리셋에 렌즈가 머묾 (같은 것이 없으면 아무것도 안 고른 상태) */}
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                      <GlassTabs
                        aria-label="자주 쓰는 주기"
                        size="sm"
                        value={CRON_PRESETS.some((p) => p.cron === jobCron) ? jobCron : null}
                        onValueChange={(v) => setJobCron(v)}
                        highlightClassName="bg-white/90 dark:bg-indigo-500/45"
                        className="shrink-0"
                        options={CRON_PRESETS.map((p) => ({ value: p.cron, label: p.label }))}
                      />
                      {/* 매일 이 시각: 시각 바퀴를 돌려 고르고 '적용'하면 "분 시 * * *" 로 들어감 */}
                      <GlassPopover
                        open={dailyTimeOpen}
                        onOpenChange={(o) => {
                          if (o) setDailyTime(cronToDailyTime(jobCron) || '09:00');
                          setDailyTimeOpen(o);
                        }}
                      >
                        <GlassPopoverTrigger className="!h-9 !px-3.5 !text-[13px]">
                          <Clock />
                          매일 시각
                        </GlassPopoverTrigger>
                        <GlassPopoverContent over="edge" side="bottom" align="end" className="!w-auto min-w-[15rem]">
                          <GlassPopoverTitle>매일 실행할 시각</GlassPopoverTitle>
                          <GlassDateReel
                            mode="time"
                            hourCycle={24}
                            minuteStep={5}
                            aria-label="매일 실행할 시각"
                            value={dailyTime}
                            onValueChange={(v) => {
                              if (v) setDailyTime(v);
                            }}
                            className="self-center"
                          />
                          <div className="flex gap-2 *:flex-1">
                            <GlassPopoverClose>취소</GlassPopoverClose>
                            <GlassPopoverClose
                              variant="solid"
                              onClick={() => {
                                const m = /(\d{1,2}):(\d{2})/.exec(dailyTime);
                                if (!m) return;
                                setJobCron(`${Number(m[2])} ${Number(m[1])} * * *`);
                              }}
                            >
                              적용
                            </GlassPopoverClose>
                          </div>
                        </GlassPopoverContent>
                      </GlassPopover>
                    </div>
                    {/* 48 px 줄: 실행 모드 · 모델 GlassSelect */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <GlassSelect
                        label={srLabel('실행 모드')}
                        value={jobMode}
                        onValueChange={(v) => v && setJobMode(v as 'agent' | 'chat')}
                        options={[
                          { value: 'agent', label: 'Agent 모드 (도구·브라우저 사용)' },
                          { value: 'chat', label: '일반 Chat 모드' },
                        ]}
                        className="w-full !gap-0"
                      />
                      <GlassSelect
                        label={srLabel('모델')}
                        placeholder="모델 선택"
                        value={jobModel || null}
                        onValueChange={(v) => v && setJobModel(v)}
                        options={textModels.map((m) => ({ value: m.id, label: m.model_spec?.name || m.id }))}
                        className="w-full !gap-0"
                      />
                    </div>
                    <textarea
                      rows={3}
                      value={jobPrompt}
                      onChange={(e) => setJobPrompt(e.target.value)}
                      placeholder="자동 실행할 프롬프트 (예: 특정 웹사이트를 열어 최신 항목을 확인하고 요약 리포트를 작성해줘)"
                      className={`${FROSTED_TEXTAREA} px-3 py-2 resize-none`}
                    />
                    <GlassButton
                      material="tinted"
                      className={`w-full ${PRIMARY}`}
                      onClick={async () => {
                        if (!jobName.trim() || !jobPrompt.trim()) return;
                        try {
                          const res = await api.saveSchedule({
                            name: jobName.trim(),
                            cron: jobCron.trim(),
                            mode: jobMode,
                            model: jobModel,
                            workspacePath: settings.workspacePath,
                            prompt: jobPrompt.trim(),
                            enabled: true,
                          });
                          setJobs(res.jobs);
                          setJobName('');
                          setJobPrompt('');
                          showToast('예약 작업을 등록했습니다.', 'success');
                        } catch (err: any) {
                          showToast(err.message, 'error');
                        }
                      }}
                    >
                      예약 작업 등록
                    </GlassButton>
                  </div>

                  {/* Scheduled Jobs */}
                  <div className="space-y-2">
                    {jobs.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-500">등록된 예약 작업이 없습니다.</div>
                    ) : (
                      jobs.map((j) => (
                        <div key={j.id} className="p-3 rounded-xl bg-[#0a0c12] border border-white/[0.08] space-y-1.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-2 h-2 rounded-full ${j.enabled ? 'bg-emerald-400' : 'bg-slate-600'}`}
                              />
                              <span className="text-xs font-semibold text-slate-100 truncate">{j.name}</span>
                              <span className="px-1.5 py-0.2 rounded bg-[#2e3038]/45 font-mono text-[10.5px] text-amber-300">
                                {j.cron}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <GlassButton
                                size="sm"
                                material="tinted"
                                className={PRIMARY}
                                disabled={runningJobId === j.id || j.running}
                                icon={runningJobId === j.id || j.running ? <Loader2 className="animate-spin" /> : <Play />}
                                iconPosition="start"
                                onClick={async () => {
                                  setRunningJobId(j.id);
                                  try {
                                    const res = await api.runScheduleNow(j.id);
                                    setJobs(res.jobs);
                                    setRuns(res.runs);
                                    setSelectedRun(res.run);
                                    showToast(`"${j.name}" 수동 실행 완료`, 'success');
                                  } catch (err: any) {
                                    showToast(err.message, 'error');
                                  } finally {
                                    setRunningJobId(null);
                                  }
                                }}
                              >
                                지금 실행
                              </GlassButton>
                              {/* 예약 켜고 끄기 (같은 api.toggleSchedule) */}
                              <Switch
                                size="sm"
                                label={j.enabled ? '활성' : '일시정지됨'}
                                checked={j.enabled}
                                onChange={() => act(async () => {
                                  const res = await api.toggleSchedule(j.id);
                                  setJobs(res.jobs);
                                })}
                              />
                              <GlassButton
                                size="sm"
                                aria-label="예약 작업 삭제"
                                title="예약 작업 삭제"
                                icon={<Trash2 className="text-rose-400" />}
                                className="w-8 !px-0"
                                onClick={() => act(async () => {
                                  const res = await api.deleteSchedule(j.id);
                                  setJobs(res.jobs);
                                })}
                              />
                            </div>
                          </div>
                          <p className="text-[11.5px] text-slate-400 line-clamp-2">{j.prompt}</p>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>

              {/* Execution History */}
              <div className="lg:col-span-5">
                <section className="p-4 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-100">실행 결과 기록 ({runs.length})</h3>
                    <GlassButton size="sm" aria-label="실행 기록 새로고침" icon={<RefreshCw />} className="w-8 !px-0" onClick={loadSchedules} />
                  </div>
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {runs.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">아직 실행 기록이 없습니다.</div>
                    ) : (
                      runs.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setSelectedRun(r)}
                          className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer ${
                            selectedRun?.id === r.id
                              ? 'bg-indigo-500/18 border-indigo-400/35'
                              : 'bg-[#0a0c12] border-white/[0.07] hover:bg-[#33353d]/45'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-200 truncate">{r.jobName}</span>
                            {(() => {
                              const view = scheduleRunView(r);
                              return <span className={SCHEDULE_TONE_CLASS[view.tone]}>{view.label}</span>;
                            })()}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                            {new Date(r.finishedAt).toLocaleString()} ({r.trigger})
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                  {selectedRun && (
                    <div className="p-3 rounded-xl bg-[#090b10] border border-white/[0.08] max-h-80 overflow-y-auto">
                      {selectedRun.error ? (
                        <div className="text-xs text-rose-300">{selectedRun.error}</div>
                      ) : (
                        <MarkdownRenderer content={selectedRun.output || '(출력 없음)'} />
                      )}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* SECTION 5: WINDOWS COMPUTER USE, RESEARCH, HOOKS, ANALYTICS     */}
          {/* =============================================================== */}
          {section === 'desktop' && <WindowsComputerUseSection onSendToChat={onSendToChat} />}
          {section === 'mobile' && <MobileControl />}
          {section === 'research' && (
            <DeepResearchSection settings={settings} textModels={textModels} onSendToChat={onSendToChat} />
          )}
          {section === 'hooks' && <AgentHooksSection settings={settings} />}
          {section === 'analytics' && <AnalyticsBackupSection />}
        </div>
      </div>

      <FolderBrowserModal
        open={vaultFolderModalOpen}
        currentWorkspace={settings.workspacePath}
        recentWorkspaces={settings.recentWorkspaces || []}
        title="지식 창고(Vault) 문서 폴더 추가"
        confirmLabel="이 폴더 인덱싱 추가"
        onClose={() => setVaultFolderModalOpen(false)}
        onSelect={async (p) => {
          setVaultFolderModalOpen(false);
          setVaultBusy(true);
          try {
            // The list may not have been loaded yet: writing without it would drop the folders already there
            const folders = (vaultStatus ?? (await api.getVaultStatus())).folders || [];
            setVaultStatus(await api.setVaultFolders(folders.includes(p) ? folders : [...folders, p]));
            showToast(`"${p}" 폴더를 지식 창고에 인덱싱했습니다.`, 'success');
          } catch (err: any) {
            showToast(err.message, 'error');
          } finally {
            setVaultBusy(false);
          }
        }}
      />
    </div>
  );
};
