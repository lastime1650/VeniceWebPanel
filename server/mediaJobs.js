// Video and music orders. Venice charges when one is queued and keeps the result only for a while, so the server
// itself follows each order until the file is in the gallery. It used to be the open page's job: switching the
// tab or closing the browser lost the order, and with it the paid result.
import path from 'node:path';
import { DATA_DIR, loadGallery, readJsonDurable, updateJson } from './config.js';
import { providerTransient, saveMediaBuffer, venicePostJson, venicePostMixed } from './venice.js';

const JOBS_PATH = path.join(DATA_DIR, 'media-jobs.json');
const POLL_MS = Number(process.env.VENICE_MEDIA_POLL_MS) || 5000;
const GIVE_UP_MS = 24 * 60 * 60_000;
const KEEP_FINISHED_MS = 24 * 60 * 60_000; // how long a page that was closed can still learn the outcome
const REFUSALS = 3; // clear refusals (unknown order, bad request) in a row before an order counts as failed
const API = { video: '/video', music: '/audio' };

const FAILED = new Set(['FAILED', 'ERROR', 'CANCELLED', 'CANCELED']);
const finished = (job) => job.status === 'COMPLETED' || job.status === 'FAILED';
const checks = new Map(); // queue_id -> check in progress
const live = new Map(); // queue_id -> { status, elapsed, eta, refusals, nextAt, waits }: not worth a disk write
let timer = null;

const readJobs = () => readJsonDurable(JOBS_PATH, [], Array.isArray);
const change = (id, patch) => updateJson(JOBS_PATH, [], (list) => list.map((j) => (j.queue_id === id ? { ...j, ...patch } : j)));

export function listMediaJobs(kind) {
  return readJobs().filter((j) => !kind || j.kind === kind).map(({ download_url: _private, ...j }) => {
    const now = live.get(j.queue_id);
    return finished(j) || !now ? j : { ...j, status: now.status || j.status, elapsed: now.elapsed, eta: now.eta };
  });
}

export async function trackMediaJob({ kind, queue_id, model, prompt = '', download_url }) {
  if (!API[kind] || !queue_id) throw new Error('Unknown media job.');
  await updateJson(JOBS_PATH, [], (list) => {
    if (list.some((j) => j.queue_id === queue_id)) return list;
    return [{ queue_id, kind, model, prompt: String(prompt || '').slice(0, 4000), status: 'QUEUED', download_url, createdAt: new Date().toISOString() },
      ...list.filter((j) => !finished(j) || Date.now() - Date.parse(j.finishedAt) < KEEP_FINISHED_MS)];
  });
  schedule();
}

/** The page has shown the outcome. An order still being made stays: it is paid for. */
export async function dismissMediaJob(queue_id) {
  await updateJson(JOBS_PATH, [], (list) => list.filter((j) => j.queue_id !== queue_id || !finished(j)));
}

function audioExt(contentType = '', url = '') {
  const from = `${contentType} ${url}`.toLowerCase();
  if (from.includes('flac')) return 'flac';
  if (from.includes('wav')) return 'wav';
  if (/ogg|opus/.test(from)) return 'ogg';
  if (from.includes('aac')) return 'aac';
  return 'mp3';
}

async function store(job, buffer, contentType, url) {
  if (!buffer.length) throw new Error('받은 파일이 비어 있습니다.');
  const meta = { action: job.kind, model: job.model, prompt: job.prompt, queue_id: job.queue_id };
  const item = job.kind === 'video'
    ? await saveMediaBuffer('video', buffer, 'mp4', meta)
    : await saveMediaBuffer('audio', buffer, audioExt(contentType, url), meta);
  return done(job, item);
}

async function done(job, item) {
  await change(job.queue_id, { status: 'COMPLETED', item, finishedAt: new Date().toISOString() });
  // Only now may Venice delete its copy
  venicePostJson(`${API[job.kind]}/complete`, { queue_id: job.queue_id, model: job.model }).catch(() => {});
  return { status: 'COMPLETED', item };
}

async function retrieve(job) {
  // The file was saved but the server stopped before the order was marked done
  const had = loadGallery().find((g) => g.queue_id === job.queue_id);
  if (had) return done(job, had);
  const result = await venicePostMixed(`${API[job.kind]}/retrieve`, { queue_id: job.queue_id, model: job.model, delete_media_on_completion: false });
  if (result.kind === 'binary') return store(job, result.buffer, result.contentType, '');
  const data = result.data || {};
  const status = String(data.status || 'PROCESSING').toUpperCase();
  if (FAILED.has(status)) return { ...data, status: 'FAILED', error: String(data.error?.message || data.error || status) };
  if (status !== 'COMPLETED') return { ...data, status };
  const url = data.download_url || data.url || job.download_url;
  if (!url) throw new Error('완료됐지만 내려받을 주소가 없습니다.');
  const file = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) });
  if (!file.ok) throw new Error(`완성된 파일을 내려받지 못했습니다 (${file.status}).`);
  return store(job, Buffer.from(await file.arrayBuffer()), file.headers.get('content-type') || '', url);
}

async function check(job) {
  const state = live.get(job.queue_id) || { refusals: 0, waits: 0 };
  live.set(job.queue_id, state);
  const fail = async (error) => {
    await change(job.queue_id, { status: 'FAILED', error, finishedAt: new Date().toISOString() });
    return { status: 'FAILED', error };
  };
  try {
    const res = await retrieve(job);
    if (res.status === 'FAILED') return await fail(res.error);
    Object.assign(state, { refusals: 0, waits: 0, nextAt: 0, status: res.status,
      elapsed: res.execution_duration ? Math.round(res.execution_duration / 1000) : state.elapsed,
      eta: res.average_execution_time ? Math.round(res.average_execution_time / 1000) : state.eta });
    return res;
  } catch (err) {
    console.error(`[media] ${job.kind} ${job.queue_id}: ${err.message}`);
    state.refusals = [400, 404, 410, 422].includes(err.status) ? state.refusals + 1 : 0;
    if (state.refusals >= REFUSALS) return fail(err.message);
    if (Date.now() - Date.parse(job.createdAt) > GIVE_UP_MS) return fail(`24시간 안에 결과를 받지 못했습니다: ${err.message}`);
    state.waits = Math.min(state.waits + 1, 6);
    state.nextAt = Date.now() + POLL_MS * state.waits;
    state.status = providerTransient(err) ? 'RETRYING' : state.status;
    return { status: state.status || job.status, error: err.message };
  }
}

/** Current state of an order; checks with Venice (once at a time) while it is not finished. */
export async function checkMediaJob(queue_id) {
  const job = readJobs().find((j) => j.queue_id === queue_id);
  if (!job) return null;
  if (finished(job)) return { status: job.status, item: job.item, error: job.error };
  let run = checks.get(queue_id);
  if (!run) {
    run = check(job).finally(() => checks.delete(queue_id));
    checks.set(queue_id, run);
  }
  return run;
}

function schedule() {
  if (timer) return;
  timer = setTimeout(async () => {
    try {
      const open = readJobs().filter((j) => !finished(j));
      for (const id of live.keys()) if (!open.some((j) => j.queue_id === id)) live.delete(id);
      await Promise.all(open.filter((j) => !(live.get(j.queue_id)?.nextAt > Date.now())).map((j) => checkMediaJob(j.queue_id)));
    } catch (err) {
      console.error('[media] job check failed:', err.message);
    }
    timer = null;
    try {
      if (readJobs().some((j) => !finished(j))) schedule();
    } catch {
      schedule();
    }
  }, POLL_MS);
  timer.unref?.();
}

/** Server start: go on with the orders from before. */
export function resumeMediaJobs() {
  if (readJobs().some((j) => !finished(j))) schedule();
}
