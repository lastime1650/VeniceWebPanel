import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, DURABLE, loadSettings, readJsonDurable, writeJsonAtomic } from './config.js';
import { fetchModels } from './venice.js';
import { summarizeAgents } from './agentMetrics.js';

const USAGE_LOG_PATH = path.join(DATA_DIR, 'usage-log.json');
let pendingChange = Promise.resolve();
function changeLog(change) {
  // Serialize the read as well as the write so two completions cannot lose a row.
  const update = pendingChange.then(() => writeJsonAtomic(USAGE_LOG_PATH, change(readUsageLog()), DURABLE));
  pendingChange = update.catch(() => {});
  return update;
}

// The daily budget is checked before every model request: re-parse the log only when it changed.
let logCache = { stamp: '', rows: [] };
function readUsageLog() {
  const st = fs.statSync(USAGE_LOG_PATH, { throwIfNoEntry: false });
  if (!st) return [];
  const stamp = `${st.size}:${st.mtimeMs}`;
  if (stamp !== logCache.stamp) logCache = { stamp, rows: readJsonDurable(USAGE_LOG_PATH, [], Array.isArray) };
  return logCache.rows.slice();
}
// For showing and for the budget: a file that is locked right now must not end a run
function loadUsageLog() {
  try {
    return readUsageLog();
  } catch (err) {
    console.error('[analytics]', err.message);
    return logCache.rows.slice();
  }
}

// Calendar day on this PC (the user's local day), not the UTC day of the ISO timestamp.
function localDayKey(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const rowDay = (e) => localDayKey(e?.ts || e?.date);

/**
 * Daily cost budget from today's recorded usage on the local calendar day. settings.dailyBudgetUsd > 0 sets
 * the budget (`over` once spent reaches it). Stopping is opt-in: `exceeded` (the agent loop and research
 * refuse new model requests on it) is true only when settings.dailyBudgetEnforced is also true.
 * @returns {{limitUsd: number|null, spentUsd: number, over: boolean, enforced: boolean, exceeded: boolean}}
 */
export function dailyBudgetStatus(now = new Date()) {
  const settings = loadSettings();
  const raw = Number(settings.dailyBudgetUsd);
  const limitUsd = Number.isFinite(raw) && raw > 0 ? raw : null;
  const enforced = limitUsd !== null && settings.dailyBudgetEnforced === true;
  const today = localDayKey(now);
  let spent = 0;
  for (const e of loadUsageLog()) {
    if (rowDay(e) === today) spent += Number(e.estimatedUsd) || 0;
  }
  const spentUsd = Math.round(spent * 1_000_000) / 1_000_000;
  const over = limitUsd !== null && spentUsd >= limitUsd;
  return { limitUsd, spentUsd, over, enforced, exceeded: enforced && over };
}

/**
 * Estimated USD for usage that is not in the log yet (a run still going). Usage is logged when a run
 * settles, so the agent loop adds this to dailyBudgetStatus().spentUsd before each request.
 */
export async function estimateModelUsd(model, promptTokens = 0, completionTokens = 0) {
  const pTok = Math.max(0, Number(promptTokens) || 0);
  const cTok = Math.max(0, Number(completionTokens) || 0);
  if (!model || pTok + cTok === 0) return 0;
  try {
    const models = await fetchModels('text', false);
    const m = models.find((x) => x.id === model);
    return m?.model_spec ? estimateCostUsd(m.model_spec, pTok, cTok) : 0;
  } catch {
    return 0;
  }
}

function estimateCostUsd(modelSpec, promptTokens, completionTokens) {
  const inPrice = Number(modelSpec?.pricing?.input?.usd || 0);
  const outPrice = Number(modelSpec?.pricing?.output?.usd || 0);
  if (!inPrice && !outPrice) return 0;
  return (promptTokens / 1_000_000) * inPrice + (completionTokens / 1_000_000) * outPrice;
}

export async function recordUsageEvent({
  model,
  mode = 'chat',
  promptTokens = 0,
  completionTokens = 0,
  totalTokens = 0,
  sessionId = '',
  agent,
}) {
  const pTok = Math.max(0, Number(promptTokens) || 0);
  const cTok = Math.max(0, Number(completionTokens) || 0);
  const tTok = Math.max(pTok + cTok, Number(totalTokens) || 0);
  if (tTok === 0 && !agent) return null;

  let estimatedUsd = 0;
  if (tTok > 0) try {
    const models = await fetchModels('text', false);
    const m = models.find((x) => x.id === model);
    if (m?.model_spec) {
      estimatedUsd = estimateCostUsd(m.model_spec, pTok, cTok);
    }
  } catch {}

  const now = new Date();
  const entry = {
    ts: now.toISOString(),
    date: now.toISOString().slice(0, 10),
    model: String(model || 'unknown'),
    mode: String(mode || 'chat'),
    promptTokens: pTok,
    completionTokens: cTok,
    totalTokens: tTok,
    estimatedUsd: Math.round(estimatedUsd * 1_000_000) / 1_000_000,
    sessionId: String(sessionId || ''),
    ...(agent ? {agent} : {}),
  };

  await changeLog(log => [...log,entry].slice(-2500));
  return entry;
}

export function getUsageAnalytics(days = 14) {
  const settings = loadSettings();
  const budget = dailyBudgetStatus();
  // Display scale for the budget bar; enforcement uses `budget` (null limit = no budget)
  const dailyBudgetUsd = budget.limitUsd ?? Math.max(0.1, Number(settings.dailyBudgetUsd) || 5);
  const log = loadUsageLog();
  // Days are local calendar days, the same ones the budget is enforced on
  const todayKey = localDayKey(new Date());

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - Math.max(1, Math.min(90, Number(days) || 14)) + 1);
  const cutoffKey = localDayKey(cutoff);

  const period = log.filter((e) => rowDay(e) >= cutoffKey).map((e) => ({ ...e, date: rowDay(e) }));
  const filtered = period.filter(e=>e.totalTokens>0);

  let todayUsd = 0;
  let todayTokens = 0;
  let todayCalls = 0;
  let totalUsd = 0;
  let totalTokens = 0;
  const byDayMap = new Map();
  const byModelMap = new Map();
  const byModeMap = new Map();

  for (const e of filtered) {
    totalUsd += e.estimatedUsd || 0;
    totalTokens += e.totalTokens || 0;
    if (e.date === todayKey) {
      todayUsd += e.estimatedUsd || 0;
      todayTokens += e.totalTokens || 0;
      todayCalls += 1;
    }

    const d = byDayMap.get(e.date) || { date: e.date, tokens: 0, usd: 0, calls: 0 };
    d.tokens += e.totalTokens || 0;
    d.usd += e.estimatedUsd || 0;
    d.calls += 1;
    byDayMap.set(e.date, d);

    const m = byModelMap.get(e.model) || { model: e.model, promptTokens: 0, completionTokens: 0, tokens: 0, usd: 0, calls: 0 };
    m.promptTokens += e.promptTokens || 0;
    m.completionTokens += e.completionTokens || 0;
    m.tokens += e.totalTokens || 0;
    m.usd += e.estimatedUsd || 0;
    m.calls += 1;
    byModelMap.set(e.model, m);

    const md = byModeMap.get(e.mode) || { mode: e.mode, tokens: 0, usd: 0, calls: 0 };
    md.tokens += e.totalTokens || 0;
    md.usd += e.estimatedUsd || 0;
    md.calls += 1;
    byModeMap.set(e.mode, md);
  }

  return {
    days: Number(days) || 14,
    todayDate: todayKey,
    todayUsd: Math.round(todayUsd * 10000) / 10000,
    todayTokens,
    todayCalls,
    dailyBudgetUsd,
    budgetPercent: Math.min(999, Math.round((todayUsd / dailyBudgetUsd) * 100)),
    overBudget: budget.over,
    budget,
    totalUsd: Math.round(totalUsd * 10000) / 10000,
    totalTokens,
    totalCalls: filtered.length,
    agent: summarizeAgents(period),
    byDay: [...byDayMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    byModel: [...byModelMap.values()].sort((a, b) => b.usd - a.usd || b.tokens - a.tokens),
    byMode: [...byModeMap.values()].sort((a, b) => b.tokens - a.tokens),
  };
}

export async function clearUsageAnalytics() {
  await changeLog(()=>[]);
  return { cleared: true };
}

// =========================================================================
// SMART MODEL ROUTER (Zero-latency task & capability matching)
// =========================================================================
export async function pickSmartModel({ prompt = '', attachments = [], mode = 'chat', fallbackModel = '', signal }) {
  let models = [];
  try {
    models = (await fetchModels('text', false,signal)).filter((m) => !m.model_spec?.offline);
  } catch {
    return { modelId: fallbackModel, reason: '모델 카탈로그 조회 불가 — 기본 모델 유지', tier: 'fallback' };
  }
  if (models.length === 0) {
    return { modelId: fallbackModel, reason: '활성 모델 없음 — 기본 모델 유지', tier: 'fallback' };
  }

  const text = String(prompt || '').trim();
  const atts = Array.isArray(attachments) ? attachments : [];
  const hasVideo = atts.some((a) => a.kind === 'video');
  const hasRawAudio = atts.some((a) => a.kind === 'audio' && !a.extractedText);
  const hasImage = atts.some((a) => a.kind === 'image');

  const isComplex =
    text.length > 350 ||
    /\b(architect|refactor|debug|security|exploit|audit|proof|theorem|algorithm|optimize|compare|deep|kernel|memory|driver)\b/i.test(text) ||
    /(아키텍처|리팩터링|리팩토링|디버깅|원인\s*분석|최적화|설계|증명|심층|보안|취약점|비교\s*분석|전체\s*구현)/.test(text);

  const isSimple =
    mode === 'chat' &&
    !hasVideo &&
    !hasRawAudio &&
    !hasImage &&
    !isComplex &&
    text.length > 0 &&
    text.length < 130;

  // 1. Video input required
  if (hasVideo) {
    const m = models.find((x) => x.model_spec?.capabilities?.supportsVideoInput);
    if (m) return { modelId: m.id, reason: '영상 첨부 감지 -> Video 지원 모델 자동 선택', tier: 'multimodal' };
  }

  // 2. Native audio input required
  if (hasRawAudio) {
    const m = models.find((x) => x.model_spec?.capabilities?.supportsAudioInput);
    if (m) return { modelId: m.id, reason: '오디오 첨부 감지 -> Audio 지원 모델 자동 선택', tier: 'multimodal' };
  }

  // 3. Vision input
  if (hasImage) {
    const pool = models.filter(
      (x) =>
        x.model_spec?.capabilities?.supportsVision &&
        (mode !== 'agent' || x.model_spec?.capabilities?.supportsFunctionCalling)
    );
    const preferred =
      pool.find((x) => /gemini|claude|gpt|qwen/i.test(x.id)) || pool[0];
    if (preferred) {
      return { modelId: preferred.id, reason: '이미지(Vision) 입력 감지 -> Vision 최상위 모델 선택', tier: 'vision' };
    }
  }

  // 4. Agent mode -> Best tool-calling + code model
  if (mode === 'agent') {
    const toolModels = models.filter((x) => x.model_spec?.capabilities?.supportsFunctionCalling);
    const ranked = [...toolModels].sort((a, b) => {
      const score = (m) =>
        (m.model_spec?.capabilities?.optimizedForCode ? 4 : 0) +
        (m.model_spec?.capabilities?.supportsReasoning ? 3 : 0) +
        (m.model_spec?.capabilities?.supportsVision ? 2 : 0) +
        (/neon|claude|opus|sonnet|pro|coder/i.test(m.id) ? 2 : 0);
      return score(b) - score(a);
    });
    if (ranked[0]) {
      return {
        modelId: ranked[0].id,
        reason: isComplex
          ? '복합 에이전트 작업 -> 최상위 코딩·추론·도구 모델 선택'
          : '에이전트 도구 호출 최적화 모델 자동 선택',
        tier: 'agent-pro',
      };
    }
  }

  // 5. Simple fast chat -> Cost-effective fast model
  if (isSimple) {
    const fast = models
      .filter((x) => /flash|mini|small|lite|fast|haiku|uncensored/i.test(x.id))
      .sort((a, b) => (a.model_spec?.pricing?.input?.usd ?? 9) - (b.model_spec?.pricing?.input?.usd ?? 9));
    if (fast[0]) {
      return { modelId: fast[0].id, reason: '간단한 질의 -> 고속·저비용 모델 자동 선택', tier: 'fast' };
    }
  }

  // 6. Complex reasoning chat -> Strongest reasoning flagship
  if (isComplex) {
    const strong = models
      .filter((x) => x.model_spec?.capabilities?.supportsReasoning || /opus|sonnet|pro|r1|reasoning|max|large/i.test(x.id))
      .sort((a, b) => (b.model_spec?.availableContextTokens || 0) - (a.model_spec?.availableContextTokens || 0));
    if (strong[0]) {
      return { modelId: strong[0].id, reason: '고난도 추론/분석 요청 -> 최상위 추론 모델 자동 선택', tier: 'frontier' };
    }
  }

  return { modelId: fallbackModel || models[0].id, reason: '기본 모델 유지', tier: 'default' };
}
