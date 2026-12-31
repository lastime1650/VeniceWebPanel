// The settings page: categories on the left (a row of chips on a phone), one setting per row, and the save button
// always in sight at the top. Edits stay until they are saved or undone (settings/form.ts); what applies at once
// says so. A new setting: a field in settings/form.ts and a row in `rows` below.
import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Activity,
  AlertCircle,
  AppWindow,
  Bell,
  CheckCircle2,
  Copy,
  FolderOpen,
  Globe,
  KeyRound,
  MessageSquare,
  RefreshCw,
  Save,
  Search,
  Smartphone,
  Sparkles,
  TerminalSquare,
  Undo2,
  Wallet,
} from 'lucide-react';
import { api } from '../api';
import type { PublicSettings, VeniceModel } from '../types';
import { motionForced, setMotionMode } from '../glass/motion';
import { glassPrefs } from '../glass/prefs';
import { useContextMenu } from './ContextMenu';
import { FolderBrowserModal } from './FolderBrowserModal';
import { MobileSettings } from './MobileSettings';
import { PushSettings } from './PushSettings';
import { ConnectionReport } from './settings/ConnectionReport';
import { ModelField, type ModelChoice } from './settings/ModelField';
import {
  changedKeys,
  DEFAULT_PLAN_CHECK_TOKENS,
  planCheckTokens,
  formOf,
  keepDraft,
  keptDraft,
  patchOf,
  problemOf,
  storedOf,
  withEdit,
  without,
  type Draft,
  type FormKey,
  type SettingsForm,
} from './settings/form';
import { APPLIES_NOW, Choice, NumberField, OutcomeLine, SettingGroup, SettingRow, TextField, Toggle, type Outcome, type SettingRowProps } from './settings/parts';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassInput } from './liquid-glass/glass-input';

interface SettingsViewProps {
  settings: PublicSettings;
  textModels: VeniceModel[];
  onSettingsChange: (next: PublicSettings) => void;
  onRefreshCatalog: () => unknown;
}

const TABS = [
  { id: 'connect', label: '연결', about: 'Venice API 키와 연결 상태예요. 설정과 대화 기록, 만든 미디어는 이 PC에만 저장돼요.', icon: KeyRound },
  { id: 'models', label: '모델', about: '새 대화와 에이전트가 처음에 쓰는 모델이에요.', icon: Sparkles },
  { id: 'agent', label: '에이전트', about: '작업 폴더와 승인 방식, 한 번에 얼마나 일할지 정해요.', icon: TerminalSquare },
  { id: 'context', label: '대화', about: '긴 대화를 줄이는 방법과 다음 메시지 추천, 음성이에요.', icon: MessageSquare },
  { id: 'cost', label: '비용', about: '하루에 쓸 금액을 정해요.', icon: Wallet },
  { id: 'browser', label: '브라우저', about: '에이전트가 웹을 볼 때 쓰는 브라우저예요.', icon: Globe },
  { id: 'alerts', label: '알림', about: '작업이 끝나거나 확인이 필요할 때 알려 줘요.', icon: Bell },
  { id: 'phone', label: '휴대폰', about: '에이전트가 볼 수 있는 Android 폰을 연결해요.', icon: Smartphone },
  { id: 'look', label: '화면', about: '이 브라우저에서 보이는 모습이에요.', icon: AppWindow },
] as const;
type TabId = (typeof TABS)[number]['id'];

interface Row extends SettingRowProps {
  tab: TabId;
  group: string;
  name: string;
  /** What else people may type to find it */
  words?: string;
  keys?: FormKey[];
  /** Has groups of its own instead of a row */
  block?: ReactNode;
}

/** Groups whose switches do not wait for the save button */
const NOW = new Set(['화면 효과']);
const KEY_FROM: Record<string, string> = {
  'settings.json': '이 화면에서 저장한 키',
  env: '환경 변수 VENICE_API_KEY',
  'claude.json': 'Claude 설정에서 찾은 키',
};
const SESSION_MODEL: ModelChoice = { value: '@session', label: '세션에서 고른 모델', hint: '대화하던 모델을 그대로 써요' };
const TAB_KEY = 'venice.settingsTab';
const lastTab = (): TabId => {
  try {
    const id = sessionStorage.getItem(TAB_KEY);
    return TABS.find((t) => t.id === id)?.id ?? 'connect';
  } catch {
    return 'connect';
  }
};
const saysWhy = (err: unknown) =>
  err instanceof TypeError ? '서버에 연결하지 못했어요. 잠시 뒤 다시 해 주세요.' : err instanceof Error ? err.message : String(err);

export const SettingsView: React.FC<SettingsViewProps> = ({ settings, textModels, onSettingsChange, onRefreshCatalog }) => {
  const { openContextMenu, copyText, showToast, askConfirm } = useContextMenu();
  const [draft, setDraft] = useState<Draft>(keptDraft);
  const [tab, setTab] = useState<TabId>(lastTab);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState<Record<string, Outcome | null>>({});
  const [limits, setLimits] = useState<unknown>(null);
  const [folderOpen, setFolderOpen] = useState(false);
  const [permission, setPermission] = useState(() => (typeof Notification === 'undefined' ? 'none' : Notification.permission));
  const body = useRef<HTMLDivElement>(null);
  const chips = useRef<HTMLElement>(null);

  const form = formOf(settings, draft);
  const changed = changedKeys(settings, draft);

  useEffect(() => keepDraft(draft), [draft]);
  const edit = <K extends FormKey>(key: K, value: SettingsForm[K]) => {
    setSaved(null);
    setDraft((d) => withEdit(settings, d, key, value));
  };
  const undo = (keys: readonly FormKey[]) => {
    setSaved(null);
    setDraft((d) => without(d, keys));
  };

  const save = async (keys: readonly FormKey[] = changed): Promise<boolean> => {
    if (saving || !keys.length) return false;
    const problem = problemOf(draft, keys);
    if (problem) {
      setSaved({ ok: false, text: problem });
      return false;
    }
    setSaving(true);
    setSaved(null);
    try {
      const next = await api.saveSettings(patchOf(draft, keys));
      // Edited again while it was being saved: that edit stays open
      const done = keys.filter((key) => keptDraft()[key] === draft[key]);
      keepDraft(without(keptDraft(), done));
      setDraft((d) => without(d, done));
      onSettingsChange(next);
      setSaved({ ok: true, text: '저장했어요' });
      if (keys.includes('apiKey')) void onRefreshCatalog();
      return true;
    } catch (err) {
      setSaved({ ok: false, text: saysWhy(err) });
      return false;
    } finally {
      setSaving(false);
    }
  };
  const saveNow = useRef(save);
  saveNow.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || (e.code !== 'KeyS' && e.key.toLowerCase() !== 's')) return;
      e.preventDefault();
      void saveNow.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!saved?.ok) return;
    const timer = window.setTimeout(() => setSaved(null), 4000);
    return () => window.clearTimeout(timer);
  }, [saved]);
  // Leaving with edits: they are kept, but nothing has been applied yet
  const open = useRef(0);
  open.current = changed.length;
  useEffect(
    () => () => {
      if (open.current) showToast(`설정 ${open.current}개를 아직 저장하지 않았어요. 설정 화면에 그대로 남아 있어요.`, 'info');
    },
    [showToast]
  );

  const show = (next: TabId) => {
    setTab(next);
    setQuery('');
    try {
      sessionStorage.setItem(TAB_KEY, next);
    } catch {}
    body.current?.scrollTo({ top: 0 });
  };
  useEffect(() => {
    chips.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [tab]);

  /** A button of one row: what came of it is said in that row */
  const run = async (what: string, work: () => Promise<Outcome | null>) => {
    if (busy) return;
    setBusy(what);
    setSaid((s) => ({ ...s, [what]: null }));
    let outcome: Outcome | null;
    try {
      outcome = await work();
    } catch (err) {
      outcome = { ok: false, text: saysWhy(err) };
    }
    setSaid((s) => ({ ...s, [what]: outcome }));
    setBusy('');
  };
  const has = (...keys: FormKey[]) => keys.filter((key) => changed.includes(key));
  /** A test works with what is stored, so edits it depends on are saved first */
  const saveFirst = async (keys: FormKey[]) => {
    if (keys.length && !(await save(keys))) throw new Error('먼저 저장해야 하는데 저장하지 못했어요.');
  };
  const testConnection = () =>
    run('connection', async () => {
      const fresh = has('apiKey').length > 0;
      await saveFirst(has('apiKey'));
      setLimits(null);
      try {
        setLimits(await api.getRateLimits());
      } catch (err) {
        if ((err as { status?: number }).status !== 401 || !(fresh || settings.apiKeyConfigured)) throw err;
        throw new Error(`${fresh ? '키는 저장했지만 ' : ''}Venice가 이 키를 받아 주지 않았어요. 키를 다시 확인해 주세요.`);
      }
      return { ok: true, text: '연결됐어요.' };
    });
  const testChannel = (channel: 'telegram' | 'discord', keys: FormKey[]) =>
    run(channel, async () => {
      await saveFirst(keys);
      await api.testExternalNotification(channel);
      return { ok: true, text: '시험 메시지를 보냈어요.' };
    });
  const dropKey = async () => {
    const sure = await askConfirm({
      title: '저장한 API 키를 지울까요?',
      message: '지운 키는 다시 볼 수 없어요. 환경 변수나 Claude 설정에 키가 있으면 그 키를 쓰고, 없으면 새 키를 넣을 때까지 대화할 수 없어요.',
      confirmText: '지우기',
      danger: true,
    });
    if (!sure) return;
    await run('key', async () => {
      onSettingsChange(await api.saveSettings({ apiKey: '' }));
      return { ok: true, text: '저장한 키를 지웠어요.' };
    });
  };
  const askPermission = () =>
    run('permission', async () => {
      const answer = await Notification.requestPermission();
      setPermission(answer);
      return answer === 'granted' ? { ok: true, text: '이제 알림이 떠요.' } : { ok: false, text: '브라우저가 알림을 허용하지 않았어요.' };
    });

  const agentModels = useMemo(() => textModels.filter((m) => m.model_spec?.capabilities?.supportsFunctionCalling), [textModels]);
  const lite = glassPrefs.lite();
  const compactAt = storedOf('autoCompactTokens', form.autoCompactTokens) as number | null;
  const checkTokens = planCheckTokens(form.planCheckTokens);
  const usd = storedOf('dailyBudgetUsd', form.dailyBudgetUsd) as number;
  const stepsMean = (key: 'agentStepLimit' | 'persistentStepLimit') => {
    const n = storedOf(key, form[key]) as number;
    return n ? `${n.toLocaleString()}번에서 멈춤` : '무제한';
  };

  // One row per setting. The label and the hint are also what the search looks through.
  type Simple = Pick<Row, 'tab' | 'group' | 'name'> & Partial<Row>;
  const toggle = (key: { [K in FormKey]: SettingsForm[K] extends boolean ? K : never }[FormKey], row: Simple): Row => ({
    ...row, label: row.name, id: `set-${key}`, keys: [key],
    control: <Toggle id={`set-${key}`} on={form[key]} onChange={(on) => edit(key, on)} />,
  });
  const number = (key: 'agentStepLimit' | 'persistentStepLimit' | 'autoCompactTokens' | 'dailyBudgetUsd' | 'askUserSeconds', row: Simple, field: { unit: string; means: string; step?: string; max?: number; placeholder?: string }): Row => ({
    ...row, label: row.name, id: `set-${key}`, keys: [key],
    control: <NumberField id={`set-${key}`} value={form[key]} onChange={(text) => edit(key, text)} {...field} />,
  });
  const model = (key: 'defaultChatModel' | 'defaultAgentModel' | 'compactModel' | 'suggestModel', row: Simple, models: VeniceModel[], first?: ModelChoice[]): Row => ({
    ...row, label: row.name, id: `set-${key}`, keys: [key], shape: 'wide',
    control: <ModelField id={`set-${key}`} label={row.name} value={form[key]} onChange={(id) => edit(key, id)} models={models} first={first} />,
  });
  const text = (key: 'apiKey' | 'browserCdpUrl' | 'telegramBotToken' | 'telegramChatId' | 'discordWebhookUrl', row: Simple, placeholder: string, isSecret = false): Row => ({
    shape: 'full', ...row, label: row.name, id: `set-${key}`, keys: [key],
    control: (
      <TextField
        id={`set-${key}`}
        code
        type={isSecret ? 'password' : 'text'}
        autoComplete={isSecret ? 'new-password' : 'off'}
        spellCheck={false}
        value={form[key]}
        onValueChange={(v: string) => edit(key, v)}
        placeholder={placeholder}
      />
    ),
  });

  const rows: (Row | false)[] = [
    // ---- connection
    {
      tab: 'connect', group: 'Venice API 키', name: '연결 상태', label: '연결 상태', words: 'api key 키 venice',
      hint: settings.apiKeyConfigured ? (
        <>
          {KEY_FROM[settings.apiKeySource] || settings.apiKeySource} · <span className="font-mono">{settings.apiKeyMasked}</span>
        </>
      ) : (
        '아직 키가 없어요. 아래에 키를 넣고 저장해 주세요.'
      ),
      control: settings.apiKeyConfigured ? (
        <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-emerald-500/15 text-[13px] font-medium text-emerald-300">
          <CheckCircle2 className="w-4 h-4" /> 키 있음
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-rose-500/15 text-[13px] font-medium text-rose-300">
          <AlertCircle className="w-4 h-4" /> 키 없음
        </span>
      ),
    },
    {
      ...text('apiKey', {
        tab: 'connect', group: 'Venice API 키', name: settings.apiKeyConfigured ? '새 API 키' : 'API 키', words: 'api key 교체 변경 비밀번호',
        hint: settings.apiKeyConfigured
          ? '새 키로 바꿀 때만 넣어요. 비워 두면 지금 키를 그대로 써요.'
          : 'venice.ai의 API 설정에서 만든 키를 넣고 저장해 주세요.',
      }, 'Venice에서 받은 키', true),
      below: (settings.apiKeySource === 'settings.json' || said.key) && (
        <div className="flex flex-wrap items-center gap-3">
          {settings.apiKeySource === 'settings.json' && (
            <GlassButton size="sm" disabled={Boolean(busy)} onClick={dropKey}>저장한 키 지우기</GlassButton>
          )}
          <OutcomeLine outcome={said.key} />
        </div>
      ),
    },
    {
      tab: 'connect', group: '연결 확인', name: '연결 테스트', label: '연결 테스트', words: 'rate limits 한도 잔액 등급 요청',
      hint: '키가 맞는지 확인하고 잔액과 요청 한도를 보여 줘요.',
      control: (
        <GlassButton icon={<Activity />} iconPosition="start" disabled={Boolean(busy)} onClick={testConnection}>
          {busy === 'connection' ? '확인하는 중' : has('apiKey').length ? '저장하고 테스트' : '테스트'}
        </GlassButton>
      ),
      below: said.connection && (said.connection.ok && limits
        ? <ConnectionReport data={limits} models={[settings.defaultChatModel, settings.defaultAgentModel]} />
        : <OutcomeLine outcome={said.connection} />),
    },
    // ---- models
    model('defaultChatModel', { tab: 'models', group: '기본 모델', name: '대화 모델', words: 'chat 채팅 기본', hint: '일반 대화를 새로 시작할 때 써요.' }, textModels),
    model('defaultAgentModel', { tab: 'models', group: '기본 모델', name: '에이전트 모델', words: 'agent code 코드 기본', hint: '에이전트 작업에 써요. 도구를 쓸 수 있는 모델만 보여요.' }, agentModels),
    toggle('smartRouterEnabled', { tab: 'models', group: '기본 모델', name: '스마트 모델 라우터', words: 'smart router 자동 선택 auto route manual', hint: '메시지에 맞는 모델을 자동으로 골라요. 대화 상단의 Manual / Auto Route 버튼과 같은 설정이에요.' }),
    toggle('includeVeniceSystemPrompt', { tab: 'models', group: '기본 모델', name: 'Venice 기본 지시문 넣기', words: 'system prompt 시스템 프롬프트 uncensored', hint: 'Venice가 만든 시스템 프롬프트를 함께 보내요. 끄면 대화 상단의 Direct Uncensored가 켜진 채로 시작해요.' }),
    {
      tab: 'models', group: '모델 목록', name: '모델 목록 새로고침', label: '모델 목록 새로고침', words: 'catalog 카탈로그 갱신',
      hint: `지금 ${textModels.length}개예요. Venice에 새 모델이 나왔을 때 눌러요.`,
      control: <GlassButton icon={<RefreshCw />} iconPosition="start" onClick={() => onRefreshCatalog() as Promise<void>}>새로고침</GlassButton>,
    },
    // ---- agent
    {
      tab: 'agent', group: '작업 방식', name: '작업 폴더', label: '작업 폴더', id: 'set-workspacePath', keys: ['workspacePath'], shape: 'full', words: 'workspace 경로 프로젝트 메모리',
      hint: <>한 번에 하나만 써요. 메모리는 이 폴더의 <code className="font-mono text-slate-300">.venice\memory.sqlite</code>에 저장되고 이 폴더에서만 쓰여요.</>,
      control: (
        <div className="flex flex-col gap-2 @min-[600px]:flex-row">
          <TextField id="set-workspacePath" code className="@min-[600px]:flex-1 min-w-0" spellCheck={false} value={form.workspacePath} onValueChange={(v: string) => edit('workspacePath', v)} placeholder="예: C:\Project" />
          <GlassButton icon={<FolderOpen />} iconPosition="start" onClick={() => setFolderOpen(true)}>폴더 고르기</GlassButton>
        </div>
      ),
    },
    {
      tab: 'agent', group: '작업 방식', name: '도구 승인 방식', label: '도구 승인 방식', keys: ['permissionMode'], shape: 'full', words: 'permission ask auto edits full approval 권한',
      hint: '에이전트가 파일을 고치거나 명령을 실행할 때 언제 물어볼지 정해요.',
      control: (
        <Choice
          name="permissionMode"
          label="도구 승인 방식"
          value={form.permissionMode}
          onChange={(v) => edit('permissionMode', v)}
          options={[
            { value: 'ask', label: 'Ask · 매번 묻기', hint: '파일을 고치거나 명령을 실행하기 전에 항상 물어봐요.' },
            { value: 'auto-edits', label: 'Auto · 파일 수정은 자동', hint: '파일은 알아서 고치고 PowerShell 명령만 물어봐요.' },
            { value: 'full-auto', label: 'Full · 모두 자동', hint: '모든 도구를 묻지 않고 실행해요.' },
          ]}
        />
      ),
    },
    toggle('askUserEnabled',{tab:'agent',group:'사용자 질문',name:'에이전트 질문 폼',words:'ask_user 선택 답변',hint:'작업 방향을 정할 때 모든 기기에 같은 질문을 띄워요. 도구 승인은 별도로 받아요.'}),
    {tab:'agent',group:'사용자 질문',name:'질문 빈도',label:'질문 빈도',keys:['askUserFrequency'],shape:'full',
      control:<Choice name="askUserFrequency" label="질문 빈도" value={form.askUserFrequency} onChange={v=>edit('askUserFrequency',v)}
        options={[
          {value:'rare',label:'최소한으로',hint:'진행이 막히거나 직접 요청한 경우에만 물어요.'},
          {value:'normal',label:'필요한 경우',hint:'결과에 영향을 주는 선택을 확인해요.'},
          {value:'proactive',label:'적극적으로',hint:'설계나 디자인의 중요한 선택지를 먼저 제안해요.'},
        ]}/>},
    toggle('askUserAuto',{tab:'agent',group:'사용자 질문',name:'미응답 시 알아서 하기',hint:'시간이 끝나면 추천안을 선택해요. 끄면 직접 답할 때까지 기다려요.'}),
    number('askUserSeconds',{tab:'agent',group:'사용자 질문',name:'기본 대기시간',hint:'5초부터 3,600초까지 설정할 수 있어요. 질문에서 1분씩 연장할 수 있어요.'},{unit:'초',max:3600,means:storedOf('askUserSeconds',form.askUserSeconds)+'초'}),
    toggle('askUserAdaptive',{tab:'agent',group:'사용자 질문',name:'질문별 시간 조절',hint:'기본 90초일 때 단순 선호는 30초, 설계는 180초처럼 중요도와 제안에 따라 조절해요.'}),
    toggle('askUserContinue',{tab:'agent',group:'사용자 질문',name:'대기 중 독립 작업 진행',hint:'답변과 무관한 파일 읽기와 코드 분석을 먼저 진행할 수 있어요.'}),
    toggle('askUserRecommend',{tab:'agent',group:'사용자 질문',name:'추천안과 이유 표시'}),
    toggle('askUserFreeText',{tab:'agent',group:'사용자 질문',name:'직접 입력 허용'}),
    toggle('askUserMultiple',{tab:'agent',group:'사용자 질문',name:'복수 선택 허용',hint:'여러 답을 함께 적용할 수 있는 질문에만 표시해요.'}),
    toggle('askUserAutonomous',{tab:'agent',group:'사용자 질문',name:'완전 자율 판단',hint:'질문 폼을 띄우지 않고 바로 추천안을 적용해요. 승인 권한은 바뀌지 않아요.'}),
    number('agentStepLimit', { tab: 'agent', group: '실행 한도', name: '에이전트 단계 한도', words: 'step limit 횟수 요청 512', hint: '한 번 실행에서 모델에 요청하는 횟수예요. 닿으면 진행 상황을 요약하고 멈춰요. 0은 무제한이에요.' }, { unit: '번', max: 999, means: stepsMean('agentStepLimit') }),
    number('persistentStepLimit', { tab: 'agent', group: '실행 한도', name: 'Persistent 단계 한도', words: 'step limit 퍼시스턴트 횟수 장기', hint: 'Persistent 실행 한 번의 요청 횟수예요. 닿으면 진행 상황을 요약하고 멈춰요. 0은 무제한이에요.' }, { unit: '번', max: 9999, means: stepsMean('persistentStepLimit') }),
    {
      tab: 'agent', group: '실행 한도', name: '플랜 검증 토큰 한도', label: '플랜 검증 토큰 한도',
      id: 'set-planCheckTokens', keys: ['planCheckTokens'], words: 'Update Plan update_plan 사전 검수 추론 진단 Persistent 무제한 50K',
      hint: '일반·Persistent의 Update Plan 사전 검수와 Persistent 복구 진단에 적용해요. 한 번에 추론과 답변을 합쳐 1,500~50,000토큰까지 쓸 수 있어요. 0은 모델 자체 한도만 적용해요. 본 작업과 최종 검수는 그대로예요.',
      control: (
        <div className="flex flex-col items-end gap-2">
          <NumberField id="set-planCheckTokens" unit="토큰" max={50000} placeholder={String(DEFAULT_PLAN_CHECK_TOKENS)}
            value={form.planCheckTokens} onChange={v => edit('planCheckTokens', v)}
            means={checkTokens === null ? '0 또는 1,500~50,000' : checkTokens === 0 ? '무제한' :
              checkTokens === DEFAULT_PLAN_CHECK_TOKENS ? '기본값 · 6,144' : `회당 최대 ${checkTokens.toLocaleString()}`} />
          <div className="flex gap-2">
            <GlassButton size="sm" onClick={() => edit('planCheckTokens', String(DEFAULT_PLAN_CHECK_TOKENS))}>기본값</GlassButton>
            <GlassButton size="sm" onClick={() => edit('planCheckTokens', '0')}>무제한</GlassButton>
          </div>
        </div>
      ),
    },
    toggle('autoInjectMemory', { tab: 'agent', group: '스스로 하는 일', name: '메모리와 프로젝트 지침 자동으로 읽기', words: 'agents.md claude.md skills.md 영구 메모리 주입 memory', hint: '저장된 메모리와 AGENTS.md, CLAUDE.md, SKILLS.md를 대화에 넣어요.' }),
    toggle('hooksEnabled', { tab: 'agent', group: '스스로 하는 일', name: '고친 뒤 자동 검사', words: 'hooks 훅 검증 커밋', hint: '파일을 고치거나 커밋할 때 정해 둔 검사(Hooks)를 돌려요.' }),
    toggle('desktopControlEnabled', { tab: 'agent', group: '스스로 하는 일', name: 'Windows 화면 직접 조작', words: 'computer use desktop 디스플레이 마우스 키보드 제어', hint: '에이전트가 이 PC의 화면을 보고 마우스와 키보드를 쓸 수 있어요 (Computer Use).' }),
    // ---- conversation
    number('autoCompactTokens', { tab: 'context', group: '긴 대화', name: '자동 압축 기준', words: 'compact context 컨텍스트 한도 토큰 전역', hint: '대화가 이만큼 길어지면 앞부분을 줄여요. 1K는 1,000토큰이고, 모델의 상한이 더 작으면 그 값을 써요. 비우면 모델 상한, 0이면 자동으로 줄이지 않아요.' }, {
      unit: 'K', max: 10_000, placeholder: '모델 상한', means: compactAt === null ? '모델 상한' : compactAt ? `${compactAt.toLocaleString()} 토큰` : '자동 압축 안 함',
    }),
    toggle('compactBrief', { tab: 'context', group: '긴 대화', name: '압축할 때 요약 만들기', words: 'compact summary', hint: '모델이 목표, 결정, 바꾼 파일, 남은 일을 요약해요. 끄면 작업 기록과 발췌만 남겨요.' }),
    form.compactBrief && model('compactModel', { tab: 'context', group: '긴 대화', name: '요약에 쓸 모델', words: 'compact model 압축' }, textModels, [{ value: '', label: '자동 (권장)', hint: '세션 모델로 품질 좋게, 길면 나눠 읽어요' }, SESSION_MODEL]),
    toggle('suggestEnabled', { tab: 'context', group: '추천', name: '다음 메시지 추천', words: 'suggest 자동 완성', hint: '응답이 끝나면 다음에 보낼 만한 메시지를 입력칸에 흐리게 보여 줘요. Tab(폰은 > 버튼)을 누르면 들어가고, 전송은 직접 해요.' }),
    form.suggestEnabled && model('suggestModel', { tab: 'context', group: '추천', name: '추천에 쓸 모델', words: 'suggest model' }, textModels, [{ value: '', label: '자동 (권장)', hint: '저렴한 모델을 골라요' }, SESSION_MODEL]),
    toggle('autoVoiceTts', { tab: 'context', group: '음성', name: '음성 대화에서 응답 읽어 주기', words: 'tts kokoro 자동 읽기 목소리', hint: '음성 대화 모드에서 AI의 답을 소리로 들려줘요 (Kokoro TTS).' }),
    // ---- cost
    number('dailyBudgetUsd', { tab: 'cost', group: '예산', name: '하루 예산', words: 'budget 일일 비용 경고 usd 달러 한도', hint: '오늘 쓴 금액이 여기에 닿으면 알려 줘요. 0이면 예산을 쓰지 않아요.' }, { unit: 'USD', step: '0.5', means: usd ? `하루 $${usd}` : '예산 없음' }),
    toggle('dailyBudgetEnforced', { tab: 'cost', group: '예산', name: '예산에 닿으면 멈추기', words: 'budget 초과 자동 중지 enforced', hint: '에이전트와 리서치가 새 모델 요청을 하지 않아요. 끄면 알려 주기만 해요.' }),
    // ---- browser
    {
      tab: 'browser', group: '연결', name: '브라우저 연결 방식', label: '브라우저 연결 방식', keys: ['browserMode'], shape: 'full', words: 'cdp managed playwright edge',
      control: (
        <Choice
          name="browserMode"
          label="브라우저 연결 방식"
          value={form.browserMode}
          onChange={(v) => edit('browserMode', v)}
          options={[
            { value: 'cdp', label: '내장 브라우저 (권장)', hint: 'Edge를 따로 둔 프로필로 열어요. 로그인한 상태가 남아 있어요.' },
            { value: 'managed', label: 'Playwright', hint: '자동화 표시가 남아 Cloudflare 사람 확인에 잘 걸려요.' },
          ]}
        />
      ),
    },
    text('browserCdpUrl', { tab: 'browser', group: '연결', name: 'CDP 주소', shape: 'wide', words: 'endpoint url 9222 포트', hint: '내장 브라우저에 연결하는 주소예요. 비우면 기본값을 써요.' }, 'http://127.0.0.1:9222'),
    toggle('browserAdblock', { tab: 'browser', group: '페이지', name: '광고와 추적기 막기', words: 'adblock easylist easyprivacy 차단', hint: 'EasyList와 EasyPrivacy 규칙을 써요. 사이트별 예외는 브라우저 패널의 광고 배지에서 정해요.' }),
    toggle('browserHeadless', { tab: 'browser', group: '페이지', name: '창 없이 실행하기', words: 'headless 백그라운드', hint: 'Playwright 방식에서만 적용돼요. Cloudflare 사람 확인에 잘 걸려요.' }),
    // ---- notifications
    toggle('notificationsEnabled', { tab: 'alerts', group: '브라우저 알림', name: '작업이 끝나면 브라우저 알림', words: 'notification 장기 작업 예약 완료', hint: '이 화면이 뒤에 있을 때 긴 작업이나 예약 작업이 끝나면 알려 줘요.' }),
    {
      tab: 'alerts', group: '브라우저 알림', name: '알림 권한', label: '알림 권한', words: 'notification permission 허용 차단',
      hint: { granted: '이 브라우저에서 허용돼 있어요.', denied: '브라우저가 이 사이트의 알림을 막고 있어요. 주소창 왼쪽의 사이트 설정에서 허용으로 바꿔 주세요.', default: '알림을 받으려면 브라우저의 허용이 필요해요.', none: '이 주소에서는 브라우저 알림을 쓸 수 없어요.' }[permission],
      control: permission === 'default' && <GlassButton disabled={Boolean(busy)} onClick={askPermission}>허용하기</GlassButton>,
      below: said.permission && <OutcomeLine outcome={said.permission} />,
    },
    { tab: 'alerts', group: '푸시 알림', name: '푸시 알림', label: '푸시 알림', words: 'push 휴대폰 앱을 닫아도 승인 요청 사람 확인 예약 기기 미리보기', block: <PushSettings key="push" /> },
    text('telegramBotToken', { tab: 'alerts', group: 'Telegram', name: '봇 토큰', words: 'telegram 텔레그램 botfather token', hint: 'Telegram의 @BotFather에서 봇을 만들면 받아요.' }, settings.telegramTokenMasked ? `저장됨 (${settings.telegramTokenMasked})` : '예: 123456789:AA…', true),
    text('telegramChatId', { tab: 'alerts', group: 'Telegram', name: '내 채팅 ID', shape: 'wide', words: 'telegram 텔레그램 chat id', hint: '이 ID에서 온 메시지만 받아요.' }, '예: 123456789'),
    toggle('telegramNotifyOnComplete', { tab: 'alerts', group: 'Telegram', name: '작업이 끝나면 Telegram으로 알림', words: 'telegram 텔레그램 cron 예약 완료 푸시' }),
    toggle('telegramPollingEnabled', { tab: 'alerts', group: 'Telegram', name: 'Telegram으로 명령 받기', words: 'telegram 텔레그램 원격 polling', hint: '봇에게 보낸 글을 작업으로 실행해요. /screen을 보내면 PC 화면을 보내 줘요.' }),
    {
      tab: 'alerts', group: 'Telegram', name: 'Telegram 시험 메시지', label: '시험 메시지', words: 'telegram 텔레그램 test 테스트',
      control: (
        <GlassButton disabled={Boolean(busy)} onClick={() => testChannel('telegram', has('telegramBotToken', 'telegramChatId'))}>
          {busy === 'telegram' ? '보내는 중' : has('telegramBotToken', 'telegramChatId').length ? '저장하고 보내기' : '보내기'}
        </GlassButton>
      ),
      below: said.telegram && <OutcomeLine outcome={said.telegram} />,
    },
    text('discordWebhookUrl', { tab: 'alerts', group: 'Discord', name: '웹훅 주소', words: 'discord 디스코드 webhook url', hint: 'Discord 채널 설정의 연동에서 만들어요.' }, settings.discordWebhookMasked ? `저장됨 (${settings.discordWebhookMasked})` : 'https://discord.com/api/webhooks/…', true),
    toggle('discordNotifyOnComplete', { tab: 'alerts', group: 'Discord', name: '작업이 끝나면 Discord로 알림', words: 'discord 디스코드 cron 예약 완료 푸시' }),
    {
      tab: 'alerts', group: 'Discord', name: 'Discord 시험 메시지', label: '시험 메시지', words: 'discord 디스코드 test 테스트',
      control: (
        <GlassButton disabled={Boolean(busy)} onClick={() => testChannel('discord', has('discordWebhookUrl'))}>
          {busy === 'discord' ? '보내는 중' : has('discordWebhookUrl').length ? '저장하고 보내기' : '보내기'}
        </GlassButton>
      ),
      below: said.discord && <OutcomeLine outcome={said.discord} />,
    },
    // ---- phone
    { tab: 'phone', group: '휴대폰', name: '휴대폰 조작', label: '휴대폰 조작', words: 'veniceweb mobile control android 앱 설치 vrm 캐릭터 핸즈프리', block: <MobileSettings key="phone" /> },
    // ---- looks (this browser only)
    {
      tab: 'look', group: '화면 효과', name: '성능 최적화 모드', label: '성능 최적화 모드', id: 'set-lite', words: 'lite glass 유리 webgl 저사양 블러 메모리',
      hint: '유리 효과와 흐림을 꺼서 CPU, GPU, 메모리를 크게 아껴요. 바꾸면 화면을 다시 불러와요.',
      control: <Toggle id="set-lite" on={lite} onChange={(on) => { glassPrefs.setLite(on); location.reload(); }} />,
    },
    {
      tab: 'look', group: '화면 효과', name: '움직임 효과 항상 켜기', label: '움직임 효과 항상 켜기', id: 'set-motion', words: 'motion animation 애니메이션',
      hint: lite ? '성능 최적화 모드를 끄면 쓸 수 있어요.' : 'Windows의 애니메이션 효과가 꺼져 있어도 유리가 움직여요. 바꾸면 화면을 다시 불러와요.',
      control: <Toggle id="set-motion" on={motionForced()} disabled={lite} onChange={(on) => setMotionMode(on ? 'force' : 'os')} />,
    },
    {
      tab: 'look', group: '화면 효과', name: '화면 전환 물결', label: '화면 전환 물결', id: 'set-sweep', words: 'sweep 전환',
      hint: lite ? '성능 최적화 모드를 끄면 쓸 수 있어요.' : '탭을 옮길 때 색 물결이 지나가요.',
      control: <Toggle id="set-sweep" on={glassPrefs.sweep()} disabled={lite} onChange={(on) => { glassPrefs.setSweep(on); setSaid((s) => ({ ...s })); }} />,
    },
    {
      tab: 'look', group: '앱처럼 쓰기', name: 'Windows 앱처럼 쓰기', label: 'Windows 앱처럼 쓰기', words: 'pwa 설치 작업 표시줄 start-venice-studio.bat 바로가기',
      hint: <>Edge나 Chrome 주소창 오른쪽의 &quot;앱 설치&quot;를 누르면 작업 표시줄에 둘 수 있어요. 서버는 프로젝트 폴더의 <code className="font-mono text-slate-300">start-venice-studio.bat</code>을 더블클릭하면 켜져요.</>,
    },
  ];

  const all = rows.filter((r): r is Row => Boolean(r));
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter((r) => {
    const text = `${r.name} ${typeof r.hint === 'string' ? r.hint : ''} ${r.group} ${TABS.find((t) => t.id === r.tab)?.label} ${r.words || ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const groupsOf = (list: Row[]) => {
    const groups: { title: string; rows: Row[] }[] = [];
    for (const row of list) {
      if (groups.at(-1)?.title !== row.group) groups.push({ title: row.group, rows: [] });
      groups.at(-1)!.rows.push(row);
    }
    return groups.map((g) =>
      g.rows[0].block ? (
        <React.Fragment key={g.title}>{g.rows[0].block}</React.Fragment>
      ) : (
        <SettingGroup key={g.title} title={g.title} note={NOW.has(g.title) ? APPLIES_NOW : undefined}>
          {g.rows.map(({ tab: _tab, group: _group, name, words: _words, keys = [], block: _block, ...row }) => (
            <SettingRow key={name} {...row} changed={has(...keys).length > 0} onUndo={() => undo(keys)} />
          ))}
        </SettingGroup>
      )
    );
  };
  const tabsWithEdits = new Set(all.filter((r) => r.keys && has(...r.keys).length).map((r) => r.tab));
  const page = TABS.find((t) => t.id === tab)!;

  const state: { text: string; tone: string } = saving
    ? { text: '저장하는 중', tone: 'text-slate-300' }
    : saved
      ? { text: saved.ok ? saved.text : `저장하지 못했어요. ${saved.text}`, tone: saved.ok ? 'text-emerald-300' : 'text-rose-300' }
      : changed.length
        ? { text: `저장하지 않은 변경 ${changed.length}개`, tone: 'text-amber-300' }
        : { text: '모두 저장됨', tone: 'text-slate-400' };

  const search = (className: string) => (
    <GlassInput value={query} onValueChange={(v: string) => setQuery(v)} placeholder="설정 찾기" aria-label="설정 찾기" clearLabel="지우기" start={<Search />} className={className} />
  );

  return (
    <div
      onContextMenu={(e) =>
        openContextMenu(e, {
          title: 'Venice Studio 설정',
          subtitle: form.workspacePath,
          items: [
            { label: '설정 저장', icon: Save, shortcut: 'Ctrl+S', disabled: saving || !changed.length, onSelect: () => void save() },
            { label: '연결 테스트', icon: Activity, disabled: Boolean(busy), onSelect: () => { show('connect'); void testConnection(); } },
            { label: '모델 목록 새로고침', icon: RefreshCw, onSelect: () => void onRefreshCatalog() },
            { type: 'separator' },
            { label: '작업 폴더 경로 복사', icon: Copy, onSelect: () => copyText(form.workspacePath, '작업 폴더 경로를 복사했습니다.') },
          ],
        })
      }
      className="@container/page h-full w-full flex flex-col bg-[#0a0b0f]"
    >
      {/* The same gutter as the scrolling part, so that both line up */}
      <div className="shrink-0 border-b border-white/[0.08] overflow-y-hidden [scrollbar-gutter:stable]">
        <div className="mx-auto max-w-[1080px] px-4 @min-[760px]/page:px-6 py-3 flex items-center gap-3">
          <div className="min-w-0 flex-1 @min-[760px]/page:flex @min-[760px]/page:items-baseline @min-[760px]/page:gap-4">
            <h2 className="text-lg @min-[760px]/page:text-xl font-bold text-slate-100">설정</h2>
            <p role="status" className={`text-[13px] leading-snug ${state.tone}`}>{state.text}</p>
          </div>
          <GlassButton icon={<Undo2 />} iconPosition="start" disabled={saving || !changed.length} onClick={() => undo(changed)} aria-label="변경 모두 되돌리기" className="max-[479px]:w-10 max-[479px]:!px-0">
            <span className="max-[479px]:hidden">되돌리기</span>
          </GlassButton>
          <GlassButton
            material="tinted"
            icon={<Save />}
            iconPosition="start"
            disabled={saving || !changed.length}
            onClick={() => void save()}
            title="저장 (Ctrl+S)"
            className="bg-indigo-500 text-white"
          >
            저장
          </GlassButton>
        </div>
        <nav ref={chips} aria-label="설정 분류" className="@min-[760px]/page:hidden flex gap-1.5 overflow-x-auto no-scrollbar px-4 pb-3">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={t.id === tab && !words.length ? 'page' : undefined}
              onClick={() => show(t.id)}
              className={`relative shrink-0 h-9 px-3.5 rounded-full text-[13.5px] font-medium cursor-pointer ${t.id === tab && !words.length ? 'bg-indigo-500/45 text-white' : 'bg-white/[0.07] text-slate-300'}`}
            >
              {t.label}
              {tabsWithEdits.has(t.id) && <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-400" aria-label="저장하지 않은 변경 있음" />}
            </button>
          ))}
        </nav>
      </div>

      <div ref={body} className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable]">
        <div className="mx-auto max-w-[1080px] px-4 @min-[760px]/page:px-6 flex items-start gap-10">
          <nav aria-label="설정 분류" className="hidden @min-[760px]/page:flex w-52 shrink-0 sticky top-0 py-6 flex-col gap-1">
            {search('w-full mb-3')}
            {TABS.map((t) => {
              const here = t.id === tab && !words.length;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-current={here ? 'page' : undefined}
                  onClick={() => show(t.id)}
                  className={`h-10 px-3 rounded-xl flex items-center gap-3 text-[14.5px] text-left font-medium cursor-pointer transition-colors ${here ? 'bg-indigo-500/30 text-white' : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'}`}
                >
                  <t.icon className={`w-[18px] h-[18px] shrink-0 ${here ? 'text-indigo-200' : 'text-slate-400'}`} aria-hidden />
                  <span className="flex-1">{t.label}</span>
                  {tabsWithEdits.has(t.id) && <span className="w-2 h-2 rounded-full bg-amber-400" aria-label="저장하지 않은 변경 있음" />}
                </button>
              );
            })}
          </nav>
          {/* Korean text breaks between words here, not inside them */}
          <main className="@container break-keep [overflow-wrap:anywhere] flex-1 min-w-0 pt-4 @min-[760px]/page:pt-6 pb-12 space-y-7">
            <div className="@min-[760px]/page:hidden">{search('w-full')}</div>
            {words.length ? (
              <>
                <h3 className="px-1 text-lg font-bold text-slate-100">{found.length ? `찾은 설정 ${found.length}개` : '찾는 설정이 없어요'}</h3>
                {!found.length && <p className="!mt-1.5 px-1 text-[14px] text-slate-400">다른 말로 찾아보거나 분류에서 골라 보세요.</p>}
                {TABS.map((t) => {
                  const here = found.filter((r) => r.tab === t.id);
                  return here.length ? (
                    <div key={t.id} className="space-y-4">
                      <button type="button" onClick={() => show(t.id)} className="px-1 inline-flex items-center gap-2 text-[14.5px] font-semibold text-indigo-300 cursor-pointer hover:underline underline-offset-4">
                        <t.icon className="w-4 h-4" aria-hidden /> {t.label}
                      </button>
                      {groupsOf(here)}
                    </div>
                  ) : null;
                })}
              </>
            ) : (
              <>
                <div className="px-1 space-y-1">
                  <h3 className="text-lg font-bold text-slate-100">{page.label}</h3>
                  <p className="text-[14px] leading-relaxed text-slate-400">{page.about}</p>
                </div>
                {groupsOf(all.filter((r) => r.tab === tab))}
              </>
            )}
          </main>
        </div>
      </div>

      <FolderBrowserModal
        open={folderOpen}
        currentWorkspace={form.workspacePath}
        recentWorkspaces={settings.recentWorkspaces || []}
        title="작업 폴더 선택 (한 번에 하나의 폴더)"
        confirmLabel="이 폴더 선택"
        onClose={() => setFolderOpen(false)}
        onSelect={(p) => {
          edit('workspacePath', p);
          setFolderOpen(false);
        }}
      />
    </div>
  );
};
