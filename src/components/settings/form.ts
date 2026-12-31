// What the settings page edits: every value as its field shows it (numbers as typed text), how it is stored, and
// which edits are not saved yet. An edit is kept until it is saved or undone, also when the page is left.
import type { PermissionMode, PublicSettings } from '../../types';

export interface SettingsForm {
  apiKey: string;
  defaultChatModel: string;
  defaultAgentModel: string;
  smartRouterEnabled: boolean;
  includeVeniceSystemPrompt: boolean;
  workspacePath: string;
  permissionMode: PermissionMode;
  agentStepLimit: string;
  planCheckTokens: string;
  askUserEnabled: boolean;
  askUserAuto: boolean;
  askUserSeconds: string;
  askUserAdaptive: boolean;
  askUserContinue: boolean;
  askUserFreeText: boolean;
  askUserRecommend: boolean;
  askUserMultiple: boolean;
  askUserAutonomous: boolean;
  askUserFrequency: 'normal' | 'rare' | 'proactive';
  persistentStepLimit: string;
  autoInjectMemory: boolean;
  hooksEnabled: boolean;
  desktopControlEnabled: boolean;
  autoCompactTokens: string;
  compactBrief: boolean;
  compactModel: string;
  suggestEnabled: boolean;
  suggestModel: string;
  autoVoiceTts: boolean;
  dailyBudgetUsd: string;
  dailyBudgetEnforced: boolean;
  browserMode: 'cdp' | 'managed';
  browserCdpUrl: string;
  browserAdblock: boolean;
  browserHeadless: boolean;
  notificationsEnabled: boolean;
  telegramBotToken: string;
  telegramChatId: string;
  telegramNotifyOnComplete: boolean;
  telegramPollingEnabled: boolean;
  discordWebhookUrl: string;
  discordNotifyOnComplete: boolean;
}
export type FormKey = keyof SettingsForm;
export type Draft = Partial<SettingsForm>;

/** Never shown again and never written to the browser's storage: an empty field keeps what is stored on the server */
export const SECRETS = ['apiKey', 'telegramBotToken', 'discordWebhookUrl'] as const satisfies readonly FormKey[];

const CDP_URL = 'http://127.0.0.1:9222';
export const DEFAULT_PLAN_CHECK_TOKENS = 6144;

export function planCheckTokens(text: string): number | null {
  if (!text.trim()) return DEFAULT_PLAN_CHECK_TOKENS;
  const n = Number(text);
  return Number.isInteger(n) && (n === 0 || (n >= 1500 && n <= 50000)) ? n : null;
}

/** Whole number from 0 to max (0 = no limit); empty or invalid text gives the default */
function steps(text: string, max: number, fallback: number): number {
  const n = Number(text.trim());
  if (!text.trim() || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(0, Math.floor(n)));
}

/** Typed in K (1K = 1,000 tokens): empty = the model's own limit (null), 0 = off, else 10K to 10,000K */
function compactTokens(text: string): number | null {
  const k = Math.floor(Number(text.replace(/,/g, '').replace(/k$/i, '').trim()));
  if (!text.trim() || !Number.isFinite(k)) return null;
  return k <= 0 ? 0 : Math.min(10_000, Math.max(10, k)) * 1000;
}

/** US dollars a day: 0 = no budget; empty or invalid text gives the default */
function budget(text: string): number {
  const usd = Number(text.trim());
  if (!text.trim() || !Number.isFinite(usd)) return 5;
  return usd <= 0 ? 0 : Math.max(0.1, usd);
}

interface Field<T> {
  shown: (s: PublicSettings) => T;
  stored?: (value: T) => unknown;
}
type SwitchKey = { [K in FormKey]: SettingsForm[K] extends boolean ? K : never }[FormKey];
/** Switches that are on, or off, as long as nothing is stored */
const onUnless = (key: SwitchKey): Field<boolean> => ({ shown: (s) => s[key] !== false });
const offUnless = (key: SwitchKey): Field<boolean> => ({ shown: (s) => s[key] === true });
const secret: Field<string> = { shown: () => '', stored: (v) => v.trim() };

const FIELDS: { [K in FormKey]: Field<SettingsForm[K]> } = {
  apiKey: secret,
  defaultChatModel: { shown: (s) => s.defaultChatModel },
  defaultAgentModel: { shown: (s) => s.defaultAgentModel },
  smartRouterEnabled: offUnless('smartRouterEnabled'),
  includeVeniceSystemPrompt: offUnless('includeVeniceSystemPrompt'),
  workspacePath: { shown: (s) => s.workspacePath, stored: (v) => v.trim() },
  permissionMode: { shown: (s) => s.permissionMode },
  askUserEnabled: onUnless('askUserEnabled'),
  askUserAuto: onUnless('askUserAuto'),
  askUserSeconds: { shown: s=>String(s.askUserSeconds??90), stored: v=>Math.max(5,steps(v,3600,90)) },
  askUserAdaptive: onUnless('askUserAdaptive'),
  askUserContinue: onUnless('askUserContinue'),
  askUserFreeText: onUnless('askUserFreeText'),
  askUserRecommend: onUnless('askUserRecommend'),
  askUserMultiple: onUnless('askUserMultiple'),
  askUserAutonomous: offUnless('askUserAutonomous'),
  askUserFrequency: { shown: s=>s.askUserFrequency??'normal' },
  agentStepLimit: { shown: (s) => String(s.agentStepLimit ?? 512), stored: (v) => steps(v, 999, 512) },
  planCheckTokens: { shown: s => String(s.planCheckTokens ?? DEFAULT_PLAN_CHECK_TOKENS), stored: planCheckTokens },
  persistentStepLimit: { shown: (s) => String(s.persistentStepLimit ?? 0), stored: (v) => steps(v, 9999, 0) },
  autoInjectMemory: onUnless('autoInjectMemory'),
  hooksEnabled: onUnless('hooksEnabled'),
  desktopControlEnabled: onUnless('desktopControlEnabled'),
  autoCompactTokens: {
    shown: (s) => (s.autoCompactTokens == null ? '' : String(Math.round(s.autoCompactTokens / 1000))),
    stored: compactTokens,
  },
  compactBrief: onUnless('compactBrief'),
  compactModel: { shown: (s) => s.compactModel || '' },
  suggestEnabled: onUnless('suggestEnabled'),
  suggestModel: { shown: (s) => s.suggestModel || '' },
  autoVoiceTts: offUnless('autoVoiceTts'),
  dailyBudgetUsd: { shown: (s) => String(s.dailyBudgetUsd ?? 5), stored: budget },
  dailyBudgetEnforced: offUnless('dailyBudgetEnforced'),
  browserMode: { shown: (s) => s.browserMode || 'cdp' },
  browserCdpUrl: { shown: (s) => s.browserCdpUrl || CDP_URL, stored: (v) => v.trim() || CDP_URL },
  browserAdblock: onUnless('browserAdblock'),
  browserHeadless: offUnless('browserHeadless'),
  notificationsEnabled: onUnless('notificationsEnabled'),
  telegramBotToken: secret,
  telegramChatId: { shown: (s) => s.telegramChatId || '', stored: (v) => v.trim() },
  telegramNotifyOnComplete: offUnless('telegramNotifyOnComplete'),
  telegramPollingEnabled: offUnless('telegramPollingEnabled'),
  discordWebhookUrl: secret,
  discordNotifyOnComplete: offUnless('discordNotifyOnComplete'),
};
const KEYS = Object.keys(FIELDS) as FormKey[];

const shownOf = <K extends FormKey>(key: K, settings: PublicSettings): SettingsForm[K] => FIELDS[key].shown(settings);
export function storedOf<K extends FormKey>(key: K, value: SettingsForm[K]): unknown {
  const { stored } = FIELDS[key];
  return stored ? stored(value) : value;
}

/** What the fields show: the edits over the stored settings, so a setting changed elsewhere shows up by itself */
export function formOf(settings: PublicSettings, draft: Draft): SettingsForm {
  return Object.fromEntries(KEYS.map((key) => [key, draft[key] ?? shownOf(key, settings)])) as unknown as SettingsForm;
}

/** Edits that would store something else than what is stored now ("5.0" over 5 is none) */
export function changedKeys(settings: PublicSettings, draft: Draft): FormKey[] {
  return KEYS.filter((key) => {
    const edit = draft[key];
    return edit !== undefined && storedOf(key, edit) !== storedOf(key, shownOf(key, settings));
  });
}

/** The settings request for these edits: only them, another screen or device may have changed the rest meanwhile */
export function patchOf(draft: Draft, keys: readonly FormKey[]): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of keys) {
    const edit = draft[key];
    if (edit !== undefined) patch[key] = storedOf(key, edit);
  }
  // Exactly one workspace folder
  if ('workspacePath' in patch) patch.workspacePaths = [patch.workspacePath];
  return patch;
}

/** Why an edit cannot be saved */
export function problemOf(draft: Draft, keys: readonly FormKey[]): string {
  if (keys.includes('planCheckTokens') && planCheckTokens(draft.planCheckTokens ?? '') === null)
    return '플랜 검증 한도는 0(무제한) 또는 1,500~50,000 사이의 정수로 입력해 주세요.';
  if (keys.includes('workspacePath') && !draft.workspacePath?.trim()) return '작업 폴더를 적어 주세요.';
  return '';
}

/** An edit; one that shows the stored value again is none */
export function withEdit<K extends FormKey>(settings: PublicSettings, draft: Draft, key: K, value: SettingsForm[K]): Draft {
  const { [key]: _former, ...rest } = draft;
  return (value === shownOf(key, settings) ? rest : { ...rest, [key]: value }) as Draft;
}

export function without(draft: Draft, keys: readonly FormKey[]): Draft {
  return Object.fromEntries(Object.entries(draft).filter(([key]) => !keys.includes(key as FormKey))) as Draft;
}

// ---- Kept while the page is away: in memory, and over a reload in the tab's storage (never the secrets) ----
const KEPT = 'venice.settingsDraft';
let kept: Draft | null = null;

export function keptDraft(): Draft {
  if (kept) return kept;
  kept = {};
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEPT) || '{}');
    const none = {} as PublicSettings;
    for (const key of KEYS) {
      if ((SECRETS as readonly FormKey[]).includes(key) || saved?.[key] === undefined) continue;
      const like = shownOf(key, none);
      if (like === undefined || typeof like === typeof saved[key]) Object.assign(kept, { [key]: saved[key] });
    }
  } catch {}
  return kept;
}

export function keepDraft(draft: Draft): void {
  kept = draft;
  try {
    const open = without(draft, SECRETS);
    if (Object.keys(open).length) sessionStorage.setItem(KEPT, JSON.stringify(open));
    else sessionStorage.removeItem(KEPT);
  } catch {}
}
