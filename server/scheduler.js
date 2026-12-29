import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, loadSettings, writeJsonAtomic } from './config.js';
import { DEFAULT_PERSISTENT_LIMITS } from './persistentStore.js';
import { linkedUsage } from './agentMetrics.js';

// Scheduled runs get the Persistent default limits: the time limit is enforced here (abort), the token
// limit by the executor before each model request (index.js scheduledRunGuards).
export function scheduleLimits(job) {
  const pick = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return {
    minutes: pick(job?.limits?.minutes, DEFAULT_PERSISTENT_LIMITS.minutes),
    tokens: pick(job?.limits?.tokens, DEFAULT_PERSISTENT_LIMITS.tokens),
  };
}
const OUTCOMES = new Set(['completed', 'unverified', 'pending', 'paused', 'failed', 'stopped', 'truncated']);
// `status` stays 'done' | 'error' for the common cases; other outcomes keep their own name.
const statusOf = (outcome) => (outcome === 'completed' ? 'done' : outcome === 'failed' ? 'error' : outcome);

/**
 * Limits for a run without a session (cron schedule, Telegram): `signal` aborts at the time limit (or
 * when `outerSignal` aborts), and `account` (passed as runChatOrAgentStream's parentAccount) refuses the
 * next model request once the token limit is used up. `reason` names the limit that stopped the run.
 */
export function headlessRunGuards(limits = DEFAULT_PERSISTENT_LIMITS, outerSignal) {
  const minutes = Number(limits?.minutes) > 0 ? Number(limits.minutes) : DEFAULT_PERSISTENT_LIMITS.minutes;
  const tokens = Number(limits?.tokens) > 0 ? Number(limits.tokens) : DEFAULT_PERSISTENT_LIMITS.tokens;
  const control = new AbortController();
  let reason = '';
  const stop = (why) => {
    if (control.signal.aborted) return;
    reason = why;
    control.abort();
  };
  const timeText = `한도: 실행 시간 한도(${minutes}분)에 도달해 중지했습니다.`;
  const timer = !outerSignal && minutes > 0 ? setTimeout(() => stop(timeText), minutes * 60_000) : null;
  timer?.unref?.();
  const onOuter = () => stop(outerSignal?.reason?.message || timeText);
  if (outerSignal?.aborted) onOuter();
  else outerSignal?.addEventListener('abort', onOuter, { once: true });
  const usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  const account = linkedUsage({
    usage,
    limited: tokens > 0,
    save() {},
    check() {
      if (tokens > 0 && usage.total_tokens >= tokens) {
        reason = `한도: 토큰 한도(${tokens.toLocaleString()})에 도달해 실행을 멈췄습니다.`;
        throw new Error(reason);
      }
    },
  });
  return {
    signal: control.signal,
    account,
    usage,
    limits: { minutes, tokens },
    get reason() { return reason; },
    dispose() {
      if (timer) clearTimeout(timer);
      outerSignal?.removeEventListener('abort', onOuter);
    },
  };
}

/** Collect a run's text, error and outcome (done event `outcome`, contract C1) from its events. */
export function runCollector() {
  const result = { text: '', error: '', outcome: undefined, verified: undefined };
  const sendEvent = (ev, data) => {
    if (ev === 'delta') result.text += data?.text || '';
    else if (ev === 'error') {
      result.error = data?.message || 'Run failed';
      result.errorCode = typeof data?.code === 'string' ? data.code : undefined;
      // The event's own outcome first ('paused' for budget or guard pauses); older agents only send a code
      result.outcome = OUTCOMES.has(data?.outcome) ? data.outcome
        : ['AGENT_PAUSED', 'STEP_LIMIT'].includes(data?.code) ? 'paused' : 'failed';
    } else if (ev === 'done') {
      if (data?.aborted) result.outcome ||= 'stopped';
      else if (typeof data?.outcome === 'string' && OUTCOMES.has(data.outcome)) result.outcome = data.outcome;
      else result.outcome ||= 'completed';
      if (typeof data?.verified === 'boolean') result.verified = data.verified;
    }
  };
  return { result, sendEvent };
}

const SCHEDULES_PATH = path.join(DATA_DIR, 'schedules.json');
const SCHEDULE_RUNS_PATH = path.join(DATA_DIR, 'schedule-runs.json');

function matchCronField(expr, value) {
  const raw = String(expr || '*').trim();
  if (raw === '*') return true;
  for (const part of raw.split(',')) {
    const seg = part.trim();
    if (!seg) continue;
    if (seg.startsWith('*/')) {
      const step = Number(seg.slice(2));
      if (Number.isInteger(step) && step > 0 && value % step === 0) return true;
    } else if (seg.includes('-')) {
      const [aStr, bStr] = seg.split('-');
      const a = Number(aStr);
      const b = Number(bStr);
      if (Number.isInteger(a) && Number.isInteger(b) && value >= a && value <= b) return true;
    } else {
      const num = Number(seg);
      if (Number.isInteger(num) && num === value) return true;
    }
  }
  return false;
}

export function matchesCronExpression(cronExpr, date = new Date()) {
  const fields = String(cronExpr || '').trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const [min, hour, dom, mon, dow] = fields;
  return (
    matchCronField(min, date.getMinutes()) &&
    matchCronField(hour, date.getHours()) &&
    matchCronField(dom, date.getDate()) &&
    matchCronField(mon, date.getMonth() + 1) &&
    matchCronField(dow, date.getDay())
  );
}

class AutomationScheduler {
  constructor() {
    this.jobs = this._loadJson(SCHEDULES_PATH, []);
    this.runs = this._loadJson(SCHEDULE_RUNS_PATH, []);
    this.runningJobs = new Set();
    this.lastMinuteKey = '';
    this.timer = null;
    this.executor = null; // Injected from index.js (calls runChatOrAgentStream)
    this.subscribers = new Set();
  }

  _loadJson(filePath, fallback) {
    try {
      if (fs.existsSync(filePath)) {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        return Array.isArray(data) ? data : fallback;
      }
    } catch {}
    return fallback;
  }

  _emit(event, data) {
    for (const fn of this.subscribers) {
      try {
        fn(event, data);
      } catch {}
    }
  }

  subscribe(listener) {
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  }

  setExecutor(fn) {
    this.executor = fn;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this._tick(), 20_000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  _tick() {
    const now = new Date();
    const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
    if (minuteKey === this.lastMinuteKey) return;
    this.lastMinuteKey = minuteKey;

    for (const job of this.jobs) {
      if (!job.enabled || this.runningJobs.has(job.id)) continue;
      if (matchesCronExpression(job.cron, now)) {
        this.runJobNow(job.id, 'cron').catch(() => {});
      }
    }
  }

  listJobs() {
    return this.jobs.map((j) => ({
      ...j,
      running: this.runningJobs.has(j.id),
    }));
  }

  listRuns(limit = 30) {
    return this.runs.slice(0, limit);
  }

  async saveJob(payload) {
    const name = String(payload.name || '').trim();
    const cron = String(payload.cron || '').trim();
    const prompt = String(payload.prompt || '').trim();
    if (!name || !prompt) throw new Error('Job name and prompt are required.');
    if (cron.split(/\s+/).length !== 5) {
      throw new Error('Cron expression must have 5 fields (e.g. "0 9 * * *" or "*/30 * * * *").');
    }

    const settings = loadSettings();
    const id = payload.id || `cron_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const entry = {
      id,
      name,
      cron,
      mode: payload.mode === 'chat' ? 'chat' : 'agent',
      model: payload.model || (payload.mode === 'chat' ? settings.defaultChatModel : settings.defaultAgentModel),
      workspacePath: payload.workspacePath || settings.workspacePath,
      prompt,
      enabled: payload.enabled !== false,
      lastRunAt: payload.lastRunAt || null,
      lastStatus: payload.lastStatus || null,
      createdAt: payload.createdAt || new Date().toISOString(),
    };

    const idx = this.jobs.findIndex((j) => j.id === id);
    if (idx >= 0) this.jobs[idx] = { ...this.jobs[idx], ...entry };
    else this.jobs.unshift(entry);
    await writeJsonAtomic(SCHEDULES_PATH, this.jobs);
    return this.listJobs();
  }

  async toggleJob(id) {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) throw new Error(`Schedule not found: ${id}`);
    job.enabled = !job.enabled;
    await writeJsonAtomic(SCHEDULES_PATH, this.jobs);
    return this.listJobs();
  }

  async deleteJob(id) {
    this.jobs = this.jobs.filter((j) => j.id !== id);
    await writeJsonAtomic(SCHEDULES_PATH, this.jobs);
    return this.listJobs();
  }

  async runJobNow(id, trigger = 'manual') {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) throw new Error(`Schedule not found: ${id}`);
    if (!this.executor) throw new Error('Scheduler executor not initialized.');
    if (this.runningJobs.has(id)) throw new Error(`Schedule "${job.name}" is already running.`);

    this.runningJobs.add(id);
    const runId = `crun_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const startedAt = new Date().toISOString();
    this._emit('schedule_started', { jobId: id, name: job.name, runId, trigger });

    let output = '';
    let outcome = 'completed';
    let verified;
    let errorMsg = '';
    const limits = scheduleLimits(job);
    const control = new AbortController();
    const timeLimit = `한도: 예약 작업 실행 시간 한도(${limits.minutes}분)에 도달해 중지했습니다.`;
    const timer = limits.minutes > 0 ? setTimeout(() => control.abort(new Error(timeLimit)), limits.minutes * 60_000) : null;
    timer?.unref?.();

    try {
      const res = await this.executor(job, runId, { signal: control.signal, limits });
      output = String(res?.text || '').slice(0, 24_000);
      verified = res?.verified;
      outcome = OUTCOMES.has(res?.outcome) ? res.outcome : res?.error ? 'failed' : 'completed';
      if (res?.error) errorMsg = res.error;
      if (control.signal.aborted && !errorMsg) errorMsg = timeLimit;
      if (control.signal.aborted && outcome === 'stopped') outcome = 'failed';
    } catch (err) {
      outcome = 'failed';
      errorMsg = err?.message || String(err);
    } finally {
      if (timer) clearTimeout(timer);
      this.runningJobs.delete(id);
    }
    const status = statusOf(outcome);

    const finishedAt = new Date().toISOString();
    job.lastRunAt = finishedAt;
    job.lastStatus = status;
    job.lastOutcome = outcome;
    await writeJsonAtomic(SCHEDULES_PATH, this.jobs);

    const runRecord = {
      id: runId,
      jobId: job.id,
      jobName: job.name,
      trigger,
      status,
      outcome,
      verified,
      limits,
      startedAt,
      finishedAt,
      output,
      error: errorMsg || undefined,
    };
    this.runs.unshift(runRecord);
    this.runs = this.runs.slice(0, 60);
    await writeJsonAtomic(SCHEDULE_RUNS_PATH, this.runs);

    this._emit('schedule_done', runRecord);
    return runRecord;
  }
}

export const automationScheduler = new AutomationScheduler();
