import React, { useEffect, useRef, useState } from 'react';
import {
  KeyRound,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  FolderOpen,
  Shield,
  Sparkles,
  Activity,
  Copy,
  Save,
  Plus,
  X,
  Star,
  Globe,
  Plug,
  Droplets,
} from 'lucide-react';
import { api } from '../api';
import type { PublicSettings, VeniceModel } from '../types';
import { FolderBrowserModal } from './FolderBrowserModal';
import { PushSettings } from './PushSettings';
import { MobileSettings } from './MobileSettings';
import { useContextMenu } from './ContextMenu';
// 글래스 UI 판 (src/glass/ 겹침층): 켜고 끄기 = Switch (라벨 + 설명), 고르기 = GlassSelect, 입력 = GlassInput,
// 동작 = GlassButton (저장 = 색 유리), 테스트 두 개 = 한 몸의 GlassButtonGroup, 끝에 '글래스 UI' 설정
import { GlassButton } from './liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from './liquid-glass/glass-button-group';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassSelect } from './liquid-glass/glass-select';
import { Switch } from './liquid-glass/controls/Switch';
import { motionForced, setMotionMode } from '../glass/motion';
import { glassPrefs } from '../glass/prefs';

interface SettingsViewProps {
  settings: PublicSettings;
  textModels: VeniceModel[];
  onSettingsChange: (next: PublicSettings) => void;
  onRefreshCatalog: () => void;
}

/** A typed step limit as a whole number in 0..max (0 = no limit); empty or invalid text keeps the default. */
/**
 * Settings field for the global automatic compaction limit, typed in K (1K = 1000 tokens): empty = the
 * model's limit (null), 0 = off, else 10K-10,000K. Each session uses min(this, its model's limit).
 */
function compactThresholdOf(text: string): number | null {
  const k = Math.floor(Number(String(text).replace(/,/g, '').replace(/k$/i, '').trim()));
  if (String(text).trim() === '' || !Number.isFinite(k)) return null;
  if (k <= 0) return 0;
  return Math.min(10000, Math.max(10, k)) * 1000;
}

function clampSteps(text: string, max: number, fallback: number): number {
  const n = Number(String(text).trim());
  if (String(text).trim() === '' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(0, Math.floor(n)));
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  textModels,
  onSettingsChange,
  onRefreshCatalog,
}) => {
  const { openContextMenu, copyText } = useContextMenu();
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [defaultChatModel, setDefaultChatModel] = useState(settings.defaultChatModel);
  const [defaultAgentModel, setDefaultAgentModel] = useState(settings.defaultAgentModel);
  const [workspacePath, setWorkspacePath] = useState(settings.workspacePath);
  const [permissionMode, setPermissionMode] = useState(settings.permissionMode);
  const [includeVenicePrompt, setIncludeVenicePrompt] = useState(settings.includeVeniceSystemPrompt);
  const [browserMode, setBrowserMode] = useState<'managed' | 'cdp'>(settings.browserMode || 'cdp');
  const [browserCdpUrl, setBrowserCdpUrl] = useState(settings.browserCdpUrl || 'http://127.0.0.1:9222');
  const [browserHeadless, setBrowserHeadless] = useState<boolean>(settings.browserHeadless === true);
  const [browserAdblock, setBrowserAdblock] = useState<boolean>(settings.browserAdblock !== false);
  const [autoInjectMemory, setAutoInjectMemory] = useState<boolean>(settings.autoInjectMemory !== false);
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(settings.notificationsEnabled !== false);
  const [autoVoiceTts, setAutoVoiceTts] = useState<boolean>(Boolean(settings.autoVoiceTts));
  const [desktopControlEnabled, setDesktopControlEnabled] = useState<boolean>(settings.desktopControlEnabled !== false);
  const [hooksEnabled, setHooksEnabled] = useState<boolean>(settings.hooksEnabled !== false);
  const [smartRouterEnabled, setSmartRouterEnabled] = useState<boolean>(Boolean(settings.smartRouterEnabled));
  const [dailyBudgetUsd, setDailyBudgetUsd] = useState<number>(settings.dailyBudgetUsd ?? 5);
  const [dailyBudgetEnforced, setDailyBudgetEnforced] = useState<boolean>(settings.dailyBudgetEnforced === true);
  const [compactBrief, setCompactBrief] = useState<boolean>(settings.compactBrief !== false);
  const [compactModel, setCompactModel] = useState<string>(settings.compactModel || '');
  const [suggestEnabled, setSuggestEnabled] = useState<boolean>(settings.suggestEnabled !== false);
  // Step limits as typed (numbers are clamped on save): 0 = no limit
  const [agentStepText, setAgentStepText] = useState(String(settings.agentStepLimit ?? 512));
  const [autoCompactText, setAutoCompactText] = useState(settings.autoCompactTokens == null ? '' : String(Math.round(settings.autoCompactTokens / 1000)));
  const [persistentStepText, setPersistentStepText] = useState(String(settings.persistentStepLimit ?? 0));
  const [suggestModel, setSuggestModel] = useState<string>(settings.suggestModel || '');
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState(settings.telegramChatId || '');
  const [telegramNotifyOnComplete, setTelegramNotifyOnComplete] = useState<boolean>(Boolean(settings.telegramNotifyOnComplete));
  const [telegramPollingEnabled, setTelegramPollingEnabled] = useState<boolean>(Boolean(settings.telegramPollingEnabled));
  const [discordWebhookUrl, setDiscordWebhookUrl] = useState('');
  const [discordNotifyOnComplete, setDiscordNotifyOnComplete] = useState<boolean>(Boolean(settings.discordNotifyOnComplete));
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [rateLimits, setRateLimits] = useState<any>(null);
  const [loadingLimits, setLoadingLimits] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  // 예산 칸의 글자 그대로 (숫자로 바꿔 되쓰면 '1.' 같은 입력 중 글자가 지워짐) — 값은 dailyBudgetUsd 에 그대로 들어감
  const [budgetText, setBudgetText] = useState(String(settings.dailyBudgetUsd ?? 5));
  // 글래스 UI: 성능 최적화 모드 / 화면 전환 물결 (이 브라우저의 localStorage)
  const [liteGlass, setLiteGlass] = useState(() => glassPrefs.lite());
  const [sweepOn, setSweepOn] = useState(() => glassPrefs.sweep());

  // A setting changed elsewhere is taken over; what is being edited here stays. `null` = take everything over (saved).
  const seen = useRef<PublicSettings | null>(settings);
  useEffect(() => {
    const was = seen.current;
    seen.current = settings;
    const moved = (key: keyof PublicSettings) => !was || JSON.stringify(was[key]) !== JSON.stringify(settings[key]);
    if (moved('defaultChatModel')) setDefaultChatModel(settings.defaultChatModel);
    if (moved('defaultAgentModel')) setDefaultAgentModel(settings.defaultAgentModel);
    if (moved('workspacePath')) setWorkspacePath(settings.workspacePath);
    if (moved('permissionMode')) setPermissionMode(settings.permissionMode);
    if (moved('includeVeniceSystemPrompt')) setIncludeVenicePrompt(settings.includeVeniceSystemPrompt);
    if (moved('browserMode')) setBrowserMode(settings.browserMode || 'cdp');
    if (moved('browserCdpUrl')) setBrowserCdpUrl(settings.browserCdpUrl || 'http://127.0.0.1:9222');
    if (moved('browserHeadless')) setBrowserHeadless(settings.browserHeadless === true);
    if (moved('browserAdblock')) setBrowserAdblock(settings.browserAdblock !== false);
    if (moved('autoInjectMemory')) setAutoInjectMemory(settings.autoInjectMemory !== false);
    if (moved('notificationsEnabled')) setNotificationsEnabled(settings.notificationsEnabled !== false);
    if (moved('autoVoiceTts')) setAutoVoiceTts(Boolean(settings.autoVoiceTts));
    if (moved('desktopControlEnabled')) setDesktopControlEnabled(settings.desktopControlEnabled !== false);
    if (moved('hooksEnabled')) setHooksEnabled(settings.hooksEnabled !== false);
    if (moved('smartRouterEnabled')) setSmartRouterEnabled(Boolean(settings.smartRouterEnabled));
    if (moved('dailyBudgetUsd')) setDailyBudgetUsd(settings.dailyBudgetUsd ?? 5);
    if (moved('dailyBudgetEnforced')) setDailyBudgetEnforced(settings.dailyBudgetEnforced === true);
    if (moved('compactBrief')) setCompactBrief(settings.compactBrief !== false);
    if (moved('compactModel')) setCompactModel(settings.compactModel || '');
    if (moved('suggestEnabled')) setSuggestEnabled(settings.suggestEnabled !== false);
    if (moved('agentStepLimit')) setAgentStepText(String(settings.agentStepLimit ?? 512));
    if (moved('autoCompactTokens')) setAutoCompactText(settings.autoCompactTokens == null ? '' : String(Math.round(settings.autoCompactTokens / 1000)));
    if (moved('persistentStepLimit')) setPersistentStepText(String(settings.persistentStepLimit ?? 0));
    if (moved('suggestModel')) setSuggestModel(settings.suggestModel || '');
    if (moved('telegramChatId')) setTelegramChatId(settings.telegramChatId || '');
    if (moved('telegramNotifyOnComplete')) setTelegramNotifyOnComplete(Boolean(settings.telegramNotifyOnComplete));
    if (moved('telegramPollingEnabled')) setTelegramPollingEnabled(Boolean(settings.telegramPollingEnabled));
    if (moved('discordNotifyOnComplete')) setDiscordNotifyOnComplete(Boolean(settings.discordNotifyOnComplete));
    if (moved('dailyBudgetUsd')) setBudgetText(String(settings.dailyBudgetUsd ?? 5));
  }, [settings]);

  const dedupePaths = (paths: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of paths) {
      const p = String(raw || '').trim();
      if (!p) continue;
      const key = p.replace(/[\\/]+$/, '').toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(p);
      }
    }
    return out;
  };

  const handleSave = async () => {
    setSaving(true);
    setSavedMsg('');
    try {
      // Exactly one workspace folder
      const folder = workspacePath.trim();
      const patch: Record<string, any> = {
        defaultChatModel,
        defaultAgentModel,
        workspacePath: folder,
        workspacePaths: [folder],
        permissionMode,
        includeVeniceSystemPrompt: includeVenicePrompt,
        browserMode,
        browserCdpUrl: browserCdpUrl.trim() || 'http://127.0.0.1:9222',
        browserHeadless,
        browserAdblock,
        autoInjectMemory,
        notificationsEnabled,
        autoVoiceTts,
        desktopControlEnabled,
        hooksEnabled,
        smartRouterEnabled,
        dailyBudgetUsd: Math.max(0.1, Number(dailyBudgetUsd) || 5),
        dailyBudgetEnforced,
        compactBrief,
        compactModel,
        suggestEnabled,
        suggestModel,
        agentStepLimit: clampSteps(agentStepText, 999, 512),
        autoCompactTokens: compactThresholdOf(autoCompactText),
        persistentStepLimit: clampSteps(persistentStepText, 9999, 0),
        telegramChatId: telegramChatId.trim(),
        telegramNotifyOnComplete,
        telegramPollingEnabled,
        discordNotifyOnComplete,
      };
      // Only what differs from the stored settings: another screen or device may have changed the rest meanwhile
      for (const key of Object.keys(patch)) {
        if (JSON.stringify(patch[key]) === JSON.stringify((settings as Record<string, any>)[key])) delete patch[key];
      }
      if (apiKeyInput.trim()) patch.apiKey = apiKeyInput.trim();
      if (telegramBotToken.trim()) patch.telegramBotToken = telegramBotToken.trim();
      if (discordWebhookUrl.trim()) patch.discordWebhookUrl = discordWebhookUrl.trim();
      const updated = await api.saveSettings(patch);
      seen.current = null;
      onSettingsChange(updated);
      setApiKeyInput('');
      setTelegramBotToken('');
      setDiscordWebhookUrl('');
      setSavedMsg('설정이 로컬 data/settings.json에 저장되었습니다.');
      onRefreshCatalog();
    } catch (err: any) {
      setSavedMsg(`오류: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveApiKey = async () => {
    const trimmed = apiKeyInput.trim();
    if (!trimmed) return;
    setSaving(true);
    setSavedMsg('');
    try {
      const updated = await api.saveSettings({ apiKey: trimmed });
      onSettingsChange(updated);
      setApiKeyInput('');
      setSavedMsg('API 키가 로컬 data/settings.json에 저장되었습니다.');
      onRefreshCatalog();
    } catch (err: any) {
      setSavedMsg(`오류: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleClearOverrideKey = async () => {
    const updated = await api.saveSettings({ apiKey: '' });
    onSettingsChange(updated);
    setSavedMsg('수동 API 키를 비웠습니다. (claude.json / 환경변수 자동 감지로 복귀)');
  };

  const checkRateLimits = async () => {
    setLoadingLimits(true);
    setSavedMsg('');
    try {
      const trimmed = apiKeyInput.trim();
      if (trimmed) {
        const updated = await api.saveSettings({ apiKey: trimmed });
        onSettingsChange(updated);
        setApiKeyInput('');
        setSavedMsg('API 키를 저장한 뒤 연결을 테스트했습니다.');
        onRefreshCatalog();
      }
      const data = await api.getRateLimits();
      setRateLimits(data);
    } catch (err: any) {
      setRateLimits({ error: err.message });
    } finally {
      setLoadingLimits(false);
    }
  };

  const permissionOptions = [
    { value: 'ask', label: 'Ask Approval (파일 쓰기·명령어마다 승인)' },
    { value: 'auto-edits', label: 'Auto Edits (파일 수정 자동, PowerShell만 승인)' },
    { value: 'full-auto', label: 'Full Auto (모든 도구 자동 실행)' },
  ];
  const browserModeOptions = [
    { value: 'cdp', label: '내장 브라우저 (Edge · 영구 프로필 · 권장)' },
    { value: 'managed', label: 'Playwright 내장 (자동화 표시가 남아 Cloudflare에 잘 걸림)' },

  ];

  return (
    <div
      onContextMenu={(e) =>
        openContextMenu(e, {
          title: 'Venice Studio 설정',
          subtitle: workspacePath,
          items: [
            { label: '설정 저장', icon: Save, disabled: saving, onSelect: handleSave },
            { label: '연결 테스트 & 한도 조회', icon: Activity, disabled: loadingLimits, onSelect: checkRateLimits },
            { label: '모델 카탈로그 새로고침', icon: RefreshCw, onSelect: onRefreshCatalog },
            { type: 'separator' },
            { label: '워크스페이스 경로 복사', icon: Copy, onSelect: () => copyText(workspacePath, '워크스페이스 경로를 복사했습니다.') },
          ],
        })
      }
      className="h-full w-full overflow-y-auto bg-[#0a0b0f] p-4 sm:p-6 md:p-10 pb-8"
    >
      <div className="max-w-3xl mx-auto space-y-5 sm:space-y-6">
        <div>
          <h2 className="text-lg sm:text-xl font-bold ag-gradient-text">Venice Studio Settings</h2>
          <p className="text-xs text-slate-400 mt-1">
            모든 설정, 대화 기록, 생성된 미디어는 오직 이 Windows PC의 로컬 폴더에만 저장됩니다 (Zero-Log Local Workbench).
          </p>
        </div>

        {/* API Key Section */}
        <section className="p-4 sm:p-5 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-indigo-400" />
              <h3 className="text-sm font-semibold text-slate-100">Venice API Key</h3>
            </div>
            {settings.apiKeyConfigured ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] sm:text-xs text-emerald-300 max-w-full truncate">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">연결됨 ({settings.apiKeySource}: {settings.apiKeyMasked})</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
                <AlertCircle className="w-3.5 h-3.5" /> 미설정
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex-1 min-w-0">
              <GlassInput
                type="password"
                value={apiKeyInput}
                onValueChange={(v: string) => setApiKeyInput(v)}
                placeholder="새 Venice API Key 입력 (비워두면 기존 자동 감지 키 유지)"
                aria-label="새 Venice API Key"
                clearLabel="지우기"
                className="w-full"
                inputClassName={INPUT_MONO}
              />
            </div>
            <GlassButton
              material="tinted"
              icon={<Save />}
              iconPosition="start"
              onClick={handleSaveApiKey}
              disabled={saving || !apiKeyInput.trim()}
              className="bg-indigo-500 text-white shrink-0"
            >
              {saving ? '저장 중...' : 'API 키 저장'}
            </GlassButton>
            {settings.apiKeySource === 'settings.json' && (
              <GlassButton onClick={handleClearOverrideKey}>자동감지로 복귀</GlassButton>
            )}
          </div>

          {savedMsg && (
            <p className={`text-xs ${savedMsg.startsWith('오류:') ? 'text-rose-300' : 'text-emerald-300'}`}>
              {savedMsg}
            </p>
          )}

          <div className="flex items-center flex-wrap gap-2 pt-1">
            <GlassButton
              icon={<Activity className="text-sky-300" />}
              iconPosition="start"
              onClick={checkRateLimits}
              disabled={loadingLimits}
            >
              {loadingLimits ? '조회 중...' : '연결 테스트 & 한도(Rate Limits) 조회'}
            </GlassButton>
            <GlassButton icon={<RefreshCw className="text-indigo-300" />} iconPosition="start" onClick={onRefreshCatalog}>
              모델 카탈로그 새로고침
            </GlassButton>
          </div>

          {rateLimits && (
            <pre className="p-3 rounded-xl bg-[#080a0f] border border-white/[0.07] font-mono text-[11px] text-slate-300 overflow-auto max-h-52 m-0">
              {JSON.stringify(rateLimits, null, 2)}
            </pre>
          )}
        </section>

        {/* Defaults & Windows Workspace */}
        <section className="p-4 sm:p-5 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-100">기본 모델 &amp; Windows 에이전트 설정</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <GlassSelect
              label="기본 Chat 모델"
              value={defaultChatModel}
              onValueChange={(v) => v && setDefaultChatModel(v)}
              placeholder="모델 선택"
              options={textModels.map((m) => ({ value: m.id, label: m.model_spec?.name || m.id }))}
              className={SELECT_CLS}
            />
            <GlassSelect
              label="기본 Agent Code 모델"
              value={defaultAgentModel}
              onValueChange={(v) => v && setDefaultAgentModel(v)}
              placeholder="모델 선택"
              options={textModels
                .filter((m) => m.model_spec?.capabilities?.supportsFunctionCalling)
                .map((m) => ({ value: m.id, label: m.model_spec?.name || m.id }))}
              className={SELECT_CLS}
            />
          </div>

          <div className="space-y-2">
            <label className="block pl-1 text-[11px] text-slate-400">
              작업 폴더 (한 번에 하나 · 메모리는 이 폴더의 .venice\memory.sqlite 에 저장되고 이 폴더에서만 쓰입니다)
            </label>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex-1 min-w-0">
                <GlassInput
                  value={workspacePath}
                  onValueChange={(v: string) => setWorkspacePath(v)}
                  placeholder="작업 폴더 경로 직접 입력 (예: C:\Project)"
                  aria-label="작업 폴더 경로"
                  clearLabel="지우기"
                  className="w-full"
                  inputClassName={INPUT_MONO}
                />
              </div>
              <GlassButton icon={<FolderOpen className="text-amber-300" />} iconPosition="start" onClick={() => setFolderOpen(true)}>
                폴더 선택
              </GlassButton>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <GlassSelect
              label="Agent 도구 승인 정책"
              value={permissionMode}
              onValueChange={(v) => v && setPermissionMode(v as any)}
              options={permissionOptions}
              className={SELECT_CLS}
            />
            <SettingSwitch
              className="self-end"
              label="Venice 기본 시스템 프롬프트 포함"
              checked={includeVenicePrompt}
              onChange={setIncludeVenicePrompt}
            />
          </div>

          {/* Hybrid Browser Control Settings */}
          <div className="pt-3 border-t border-white/[0.07] space-y-3">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-sky-400" />
              <h4 className="text-xs font-semibold text-slate-200">하이브리드 라이브 브라우저 제어 기본값</h4>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <GlassSelect
                label="기본 브라우저 연결 방식"
                value={browserMode}
                onValueChange={(v) => v && setBrowserMode(v as 'managed' | 'cdp')}
                options={browserModeOptions}
                className={SELECT_CLS}
              />
              <div className="flex flex-col gap-1.5 justify-end">
                <label className="pl-1 text-[11px] text-slate-400 flex items-center gap-1">
                  <Plug className="w-3 h-3 text-sky-400" /> CDP Endpoint URL
                </label>
                <GlassInput
                  value={browserCdpUrl}
                  onValueChange={(v: string) => setBrowserCdpUrl(v)}
                  placeholder="http://127.0.0.1:9222"
                  aria-label="CDP Endpoint URL"
                  clearLabel="지우기"
                  className="w-full"
                  inputClassName={INPUT_MONO}
                />
              </div>
            </div>
            <SettingSwitch
              label="내장 브라우저 광고·추적기 차단"
              description="EasyList·EasyPrivacy 규칙. 사이트별 예외는 브라우저 패널의 광고 배지에서"
              checked={browserAdblock}
              onChange={setBrowserAdblock}
            />
            <SettingSwitch
              label="내장 브라우저 백그라운드(Headless) 실행"
              description="Playwright 모드에만 적용. 화면 없는 실행은 Cloudflare 사람 확인에 잘 걸립니다"
              checked={browserHeadless}
              onChange={setBrowserHeadless}
            />
          </div>

          {/* Persistent Memory, Notifications & Voice Defaults */}
          <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
            <SettingSwitch
              label="영구 메모리 · AGENTS.md / CLAUDE.md / SKILLS.md 자동 주입"
              checked={autoInjectMemory}
              onChange={setAutoInjectMemory}
            />
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <SettingSwitch
                className="flex-1 min-w-0"
                label="장기 작업·예약 완료 브라우저 알림"
                checked={notificationsEnabled}
                onChange={setNotificationsEnabled}
              />
              <GlassButton
                onClick={async () => {
                  if (typeof Notification !== 'undefined') {
                    const perm = await Notification.requestPermission();
                    setSavedMsg(`브라우저 알림 권한 상태: ${perm}`);
                  } else {
                    setSavedMsg('이 브라우저에서는 Notification API를 지원하지 않습니다.');
                  }
                }}
              >
                알림 권한 허용
              </GlassButton>
            </div>
            <SettingSwitch
              label="음성 대화 모드 시 AI 응답 자동 읽어주기"
              description="Kokoro TTS"
              checked={autoVoiceTts}
              onChange={setAutoVoiceTts}
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <SettingSwitch
                label="AI Windows 디스플레이 직접 제어"
                description="Computer Use"
                checked={desktopControlEnabled}
                onChange={setDesktopControlEnabled}
              />
              <SettingSwitch
                label="자동 검증 Hooks 활성화"
                description="파일 수정·커밋 시 자동 검사"
                checked={hooksEnabled}
                onChange={setHooksEnabled}
              />
              <SettingSwitch
                label="스마트 모델 자동 라우터 기본 활성화"
                checked={smartRouterEnabled}
                onChange={setSmartRouterEnabled}
              />
              <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-[#1e2029]/45 border border-white/[0.08]">
                <span className="text-[12.5px] font-medium text-slate-200">일일 비용 예산 경고 (USD)</span>
                <GlassInput
                  size="sm"
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={budgetText}
                  onValueChange={(v: string) => {
                    setBudgetText(v);
                    setDailyBudgetUsd(Number(v));
                  }}
                  clearable={false}
                  aria-label="일일 비용 예산 경고 (USD)"
                  className="w-24"
                  inputClassName="font-mono text-right text-emerald-300"
                />
              </div>
              {([
                ['에이전트 단계 한도', '한 번 실행에서 모델 요청 횟수. 닿으면 진행 요약 후 일시 중지 · 0~999, 0은 무제한 (기본 512)', agentStepText, setAgentStepText, 999],
                ['Persistent 단계 한도', 'Persistent 실행 한 번에서 모델 요청 횟수. 닿으면 진행 요약 후 일시 중지 · 0~9999, 0은 무제한 (기본 0)', persistentStepText, setPersistentStepText, 9999],
                ['전역 자동 압축 컨텍스트 한도 (K)', '1K = 1,000토큰 · 세션마다 이 값과 고른 모델의 상한 중 작은 값을 써요 (모델을 바꾸면 바로 다시 맞춤) · 비우면 모델 상한, 0은 끄기 · 세션별 값은 채팅창 컨텍스트 창에서', autoCompactText, setAutoCompactText, 10000],
              ] as const).map(([label, hint, text, setText, max]) => (
                <div key={label} className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-[#1e2029]/45 border border-white/[0.08]">
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium text-slate-200">{label}</span>
                    <span className="block text-[11px] text-slate-400">
                      {hint}
                      {max === 10000
                        ? text.trim() === '' ? ' · 지금: 모델 상한' : Number(text) === 0 ? ' · 지금: 끄기' : ` · 지금: ${Number(text).toLocaleString()}K (모델이 더 작으면 그 상한)`
                        : Number(text) === 0 && text.trim() !== '' ? ' · 지금: 무제한' : ''}
                    </span>
                  </span>
                  <GlassInput
                    size="sm"
                    type="number"
                    step="1"
                    min="0"
                    max={String(max)}
                    value={text}
                    onValueChange={(v: string) => setText(v)}
                    clearable={false}
                    aria-label={label}
                    className="w-24 shrink-0"
                    inputClassName="font-mono text-right text-emerald-300"
                  />
                </div>
              ))}
              <SettingSwitch
                label="예산 초과 시 자동 중지"
                description="켜면 오늘 비용이 위 예산에 닿을 때 에이전트·리서치의 새 모델 요청을 멈춥니다. 끄면 경고만 표시합니다."
                checked={dailyBudgetEnforced}
                onChange={setDailyBudgetEnforced}
              />
              <SettingSwitch
                label="압축할 때 요약 만들기"
                description="/compact와 자동 압축 때 모델이 목표·결정·바꾼 파일·남은 일을 요약합니다. 끄면 작업 기록과 발췌만 씁니다."
                checked={compactBrief}
                onChange={setCompactBrief}
              />
              {compactBrief && (
                <GlassSelect
                  label="압축 요약 모델"
                  value={compactModel || '@auto'}
                  onValueChange={(v) => v && setCompactModel(v === '@auto' ? '' : v)}
                  options={[
                    { value: '@auto', label: '자동 · 세션 모델 (품질 우선, 길면 나눠 읽기 · 권장)' },
                    { value: '@session', label: '세션에서 고른 모델' },
                    ...textModels.map((m) => ({ value: m.id, label: m.model_spec?.name || m.id })),
                    ...(compactModel && compactModel !== '@session' && !textModels.some((m) => m.id === compactModel)
                      ? [{ value: compactModel, label: compactModel }] : []),
                  ]}
                  className={SELECT_CLS}
                />
              )}
              <SettingSwitch
                label="다음 메시지 추천"
                description="응답이 끝나면 입력칸에 다음에 보낼 만한 메시지를 흐리게 보여 줍니다. Tab(폰은 > 버튼)을 누르면 입력칸에 들어가고, 전송은 직접 합니다."
                checked={suggestEnabled}
                onChange={setSuggestEnabled}
              />
              {suggestEnabled && (
                <GlassSelect
                  label="추천 메시지 모델"
                  value={suggestModel || '@auto'}
                  onValueChange={(v) => v && setSuggestModel(v === '@auto' ? '' : v)}
                  options={[
                    { value: '@auto', label: '자동 · 저렴한 모델 (권장)' },
                    { value: '@session', label: '세션에서 고른 모델' },
                    ...textModels.map((m) => ({ value: m.id, label: m.model_spec?.name || m.id })),
                    ...(suggestModel && suggestModel !== '@session' && !textModels.some((m) => m.id === suggestModel)
                      ? [{ value: suggestModel, label: suggestModel }] : []),
                  ]}
                  className={SELECT_CLS}
                />
              )}
            </div>
          </div>

          {/* Telegram Bot & Discord Webhook External Push */}
          <div className="pt-3 border-t border-white/[0.07] space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h4 className="text-xs font-semibold text-slate-200">외부 모바일 푸시 알림 (Telegram 봇 · Discord Webhook)</h4>
              <GlassButtonGroup size="sm" material="clear" aria-label="외부 푸시 알림 테스트">
                <GlassButtonGroupItem
                  onClick={async () => {
                    try {
                      await api.testExternalNotification('telegram');
                      setSavedMsg('Telegram 테스트 메시지를 전송했습니다!');
                    } catch (err: any) {
                      setSavedMsg(`Telegram 테스트 실패: ${err.message}`);
                    }
                  }}
                  className="text-sky-200"
                >
                  Telegram 테스트
                </GlassButtonGroupItem>
                <GlassButtonGroupSeparator />
                <GlassButtonGroupItem
                  onClick={async () => {
                    try {
                      await api.testExternalNotification('discord');
                      setSavedMsg('Discord 테스트 알림을 전송했습니다!');
                    } catch (err: any) {
                      setSavedMsg(`Discord 테스트 실패: ${err.message}`);
                    }
                  }}
                  className="text-indigo-200"
                >
                  Discord 테스트
                </GlassButtonGroupItem>
              </GlassButtonGroup>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <GlassInput
                type="password"
                value={telegramBotToken}
                onValueChange={(v: string) => setTelegramBotToken(v)}
                placeholder={settings.telegramTokenMasked ? `저장됨 (${settings.telegramTokenMasked})` : 'Telegram Bot Token (@BotFather)'}
                aria-label="Telegram Bot Token"
                clearLabel="지우기"
                className="w-full"
                inputClassName={INPUT_MONO}
              />
              <GlassInput
                value={telegramChatId}
                onValueChange={(v: string) => setTelegramChatId(v)}
                placeholder="Telegram Chat ID (본인 ID만 허용)"
                aria-label="Telegram Chat ID"
                clearLabel="지우기"
                className="w-full"
                inputClassName={INPUT_MONO}
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <SettingSwitch
                label="작업/Cron 완료 시 Telegram 푸시"
                checked={telegramNotifyOnComplete}
                onChange={setTelegramNotifyOnComplete}
              />
              <SettingSwitch
                label="Telegram 원격 명령 수신"
                description="/screen, 프롬프트"
                checked={telegramPollingEnabled}
                onChange={setTelegramPollingEnabled}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-center">
              <GlassInput
                type="password"
                value={discordWebhookUrl}
                onValueChange={(v: string) => setDiscordWebhookUrl(v)}
                placeholder={settings.discordWebhookMasked ? `저장됨 (${settings.discordWebhookMasked})` : 'Discord Webhook URL'}
                aria-label="Discord Webhook URL"
                clearLabel="지우기"
                className="w-full"
                inputClassName={INPUT_MONO}
              />
              <SettingSwitch
                label="작업/Cron 완료 시 Discord 푸시"
                checked={discordNotifyOnComplete}
                onChange={setDiscordNotifyOnComplete}
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2">
            <span className="text-xs text-emerald-300 break-words">{savedMsg}</span>
            <GlassButton
              material="tinted"
              icon={<Save />}
              iconPosition="start"
              disabled={saving}
              onClick={handleSave}
              className="bg-indigo-500 text-white w-full sm:w-auto"
            >
              {saving ? '저장 중...' : '설정 저장'}
            </GlassButton>
          </div>
        </section>

        <MobileSettings />

        <PushSettings />

        {/* Windows App (PWA) Tip */}
        <section className="p-4 rounded-2xl bg-indigo-500/[0.07] border border-indigo-400/25 text-xs text-slate-300 space-y-1">
          <div className="font-semibold text-indigo-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" /> Windows 단독 앱처럼 쓰기 팁
          </div>
          <p className="text-slate-400 leading-relaxed">
            Edge 또는 Chrome 주소창 오른쪽의 <strong>&quot;앱 설치&quot;</strong> 아이콘을 누르면 Venice Studio를 Windows 작업표시줄에 독립 데스크톱 앱으로 고정할 수 있습니다. 서버 실행은 프로젝트 폴더의 <code className="text-indigo-200">start-venice-studio.bat</code>를 더블클릭하면 됩니다.
          </p>
        </section>

        {/* 글래스 UI (이 브라우저에만 — localStorage, 바로 적용) */}
        <section className="p-4 sm:p-5 rounded-2xl bg-[#11141e] border border-white/[0.08] space-y-3">
          <div className="flex items-center gap-2">
            <Droplets className="w-4 h-4 text-sky-300" />
            <h3 className="text-sm font-semibold text-slate-100">글래스 UI</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <SettingSwitch
              label="성능 최적화 모드 (저사양 PC·모바일 권장)"
              description="WebGL Liquid Glass 셰이더와 중첩 블러를 꺼서 CPU·GPU·메모리를 크게 절약합니다 (변경 시 새로고침)"
              checked={liteGlass}
              onChange={(on) => {
                glassPrefs.setLite(on);
                setLiteGlass(on);
                location.reload();
              }}
            />
            {/* 바꾸면 페이지를 다시 불러옴 (motion.ts) */}
            <SettingSwitch
              label="움직임 효과 항상 켜기"
              description="성능 최적화 모드가 꺼져 있을 때 유리 애니메이션을 항상 켭니다"
              checked={motionForced()}
              onChange={(on) => setMotionMode(on ? 'force' : 'os')}
            />
            <SettingSwitch
              label="화면 전환 물결"
              checked={sweepOn}
              onChange={(on) => {
                glassPrefs.setSweep(on);
                setSweepOn(on);
              }}
            />
          </div>
        </section>
      </div>

      <FolderBrowserModal
        open={folderOpen}
        currentWorkspace={workspacePath}
        recentWorkspaces={settings.recentWorkspaces || []}
        title="작업 폴더 선택 (한 번에 하나의 폴더)"
        confirmLabel="이 폴더 선택"
        onClose={() => setFolderOpen(false)}
        onSelect={(p) => {
          setWorkspacePath(p);
          setFolderOpen(false);
        }}
      />
    </div>
  );
};

/** 입력 글자: 폰은 16 px (iOS 확대 방지), 넓은 화면은 작은 고정폭 */
const INPUT_MONO = 'font-mono sm:text-xs';

/** GlassSelect 의 라벨을 원래 설정 화면의 작은 회색 라벨로 */
const SELECT_CLS =
  'w-full !gap-1.5 [&>:first-child]:pl-1 [&>:first-child]:!text-[11px] [&>:first-child]:!font-normal [&>:first-child]:!text-slate-400 [&_button]:!text-[13px]';

/** Switch 한 줄: 라벨은 앞 가장자리, 스위치는 뒤 가장자리 (어두운 판 위에서 읽히는 글자색) */
const SWITCH_ROW =
  '[&>div]:flex [&>div]:w-full [&>div]:justify-between [&>div]:gap-4 [&_label]:min-w-0 [&_label>span]:!text-[12.5px] [&_label>span]:!text-slate-200 [&_label>span+span]:!text-[11px] [&_label>span+span]:!font-normal [&_label>span+span]:!text-slate-400';

const SettingSwitch: React.FC<{
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  className?: string;
}> = ({ label, description, checked, onChange, className = '' }) => (
  <div className={`px-3.5 py-2.5 rounded-xl bg-[#1e2029]/45 border border-white/[0.08] ${SWITCH_ROW} ${className}`}>
    <Switch labelSide="left" label={label} description={description} checked={checked} onChange={onChange} />
  </div>
);
