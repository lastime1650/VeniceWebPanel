import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import timers from 'node:timers/promises';
import { untilAborted, modelWatch, idleLimit } from './runGuard.js';
import { chatValidation, logChatValidation, validationMessage } from './veniceProtocol.js';
import {
  loadSettings,
  resolveApiKey,
  MEDIA_IMAGES_DIR,
  MEDIA_VIDEOS_DIR,
  MEDIA_AUDIO_DIR,
  addGalleryItem,
} from './config.js';

const modelCache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;

export function getBaseUrl() {
  return (loadSettings().baseUrl || 'https://api.venice.ai/api/v1').replace(/\/+$/, '');
}

export function getAuthHeaders(extra = {}) {
  const { key } = resolveApiKey();
  if (!key) {
    const err = new Error('VENICE_API_KEY가 설정되지 않았습니다. Settings에서 API 키를 입력해 주세요.');
    err.status = 401;
    throw err;
  }
  return {
    Authorization: `Bearer ${key}`,
    ...extra,
  };
}

async function parseError(res, chat) {
  const text = await res.text().catch(() => '');
  let detail = text;
  let j;
  try {
    j = JSON.parse(text);
    detail = j?.error?.message || j?.message || j?.error || JSON.stringify(j);
  } catch {}
  const info = chat && [400,413,422].includes(res.status) ? chatValidation(res,j,chat) : undefined;
  if (info) {
    if (info.kind === 'invalid_parameters') detail = 'Invalid request parameters';
    else if (info.kind === 'context_length_exceeded') detail = '모델 문맥 한도 초과';
    else if (info.kind === 'payload_too_large') detail = '요청 용량 초과';
    else if (typeof detail !== 'string' || detail === text || detail.startsWith('{')) detail = '요청 형식 확인 필요';
    detail = String(detail).slice(0,280) + ' · ' + validationMessage(info);
  }
  const err = new Error(`Venice API (${res.status}): ${detail || res.statusText}`);
  err.status = res.status;
  if (typeof j?.error?.code === 'string') err.providerCode = j.error.code.slice(0, 80);
  if (res.status === 429 && /\b(?:model|server)\s+(?:is\s+)?(?:currently\s+)?overloaded\b/i.test(detail)) {
    err.modelOverloaded = true;
  }
  const hinted = retryAfterMs(res);
  if (hinted != null) err.retryAfterMs = hinted;
  if (info) err.validation = info;
  return err;
}

function retryAfterMs(res) {
  const value = res.headers?.get?.('retry-after')?.trim();
  if (!value) return null;
  const ms = /^\d+(?:\.\d+)?$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : null;
}

// ---------- Bounded retry policy for agent model requests ----------
// The agent loop retries transient provider failures itself (one policy, with a
// notice per attempt). A stall has its own single idle retry and is not counted.
export const PROVIDER_RETRY_DELAYS_MS = [2000, 5000, 15000, 30000];
export const PROVIDER_RETRY_AFTER_MAX_MS = 60000;
export function providerTransient(err) {
  if (!err || err.name === 'AbortError' || err.validation || err.code === 'VENICE_STREAM_STALLED') return false;
  const status = Number(err.status);
  if (status >= 400) return [429, 500, 502, 503, 504].includes(status);
  const text = [err.message, err.code, err.cause?.code, err.cause?.message].filter(Boolean).join(' ');
  return /fetch failed|ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|EPIPE|EAI_AGAIN|socket hang up|other side closed|\bterminated\b|UND_ERR|network error|Interrupted stream|empty stream body/i.test(text);
}
// Delay before retry number `attempt` (0-based). Honours Retry-After up to the
// cap; a longer hint returns null (give up instead of holding the run).
// Test knob only: VENICE_RETRY_SCALE in (0, 1] shortens every retry wait.
export function retryScale() {
  const scale = Number(process.env.VENICE_RETRY_SCALE);
  return Number.isFinite(scale) && scale > 0 && scale <= 1 ? scale : 1;
}

export function providerRetryDelay(attempt, err) {
  const factor = retryScale();
  const base = PROVIDER_RETRY_DELAYS_MS[Math.min(attempt, PROVIDER_RETRY_DELAYS_MS.length - 1)];
  const hinted = Number(err?.retryAfterMs);
  if (Number.isFinite(hinted) && hinted > PROVIDER_RETRY_AFTER_MAX_MS) return null;
  return Math.round(Math.max(base, Number.isFinite(hinted) ? hinted : 0) * factor);
}

// Only retry explicit overload rejections before any output. Callers pass
// replayable strings or FormData, never a consumed request stream. The agent
// loop passes overloadRetry:false because it applies its own bounded policy.
async function fetchVenice(url, options, { overloadRetry = true } = {}) {
  const { signal } = options;
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const res = await untilAborted(fetch(url, options), signal);
    if (res.status !== 429 || !overloadRetry) return res;
    const err = await untilAborted(parseError(res), signal);
    if (!err.modelOverloaded || attempt >= 3) throw err;

    const hintedMs = err.retryAfterMs;
    // Don't retry earlier than requested or hold a request indefinitely.
    if (hintedMs > 60000) throw err;
    const waitMs = Math.max(2000 * 2 ** attempt, hintedMs || 0);
    await timers.setTimeout(waitMs, undefined, { signal });
  }
}

export async function veniceGet(endpoint, { auth = true, signal:parent } = {}) {
  const headers = auth ? getAuthHeaders({ Accept: 'application/json' }) : { Accept: 'application/json' };
  const timeout = AbortSignal.timeout(15000);
  const signal = parent ? AbortSignal.any([parent,timeout]) : timeout;
  const res = await fetchVenice(`${getBaseUrl()}${endpoint}`, { headers, signal });
  if (!res.ok) throw await untilAborted(parseError(res),signal);
  return untilAborted(res.json(),signal);
}

// The answer comes in one piece, so nothing renews the deadline: `timeoutMs` is for calls that write a lot.
export async function venicePostJson(endpoint, body, { signal: parent, auth = true, timeoutMs } = {}) {
  const headers = auth
    ? getAuthHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' })
    : { 'Content-Type': 'application/json', Accept: 'application/json' };
  // Research uses non-streaming model calls. Bound both headers and body.
  const watch = endpoint==='/chat/completions' || endpoint.startsWith('/augment/') ? modelWatch(parent, Math.max(idleLimit(), timeoutMs || 0)) : null;
  const signal = watch?.signal ?? parent;
  try {
    signal?.throwIfAborted();
    const res = await fetchVenice(`${getBaseUrl()}${endpoint}`, {
      method: 'POST', headers, body: JSON.stringify(body), signal,
    });
    if (!res.ok) throw await untilAborted(parseError(res),signal);
    return await untilAborted(res.json(),signal);
  } finally {
    watch?.close();
  }
}

export async function venicePostBinary(endpoint, { json, form }, { signal } = {}) {
  const headers = getAuthHeaders();
  let body;
  if (form) {
    body = form;
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const res = await fetchVenice(`${getBaseUrl()}${endpoint}`, {
    method: 'POST',
    headers,
    body,
    signal,
  });
  if (!res.ok) throw await parseError(res);
  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const enhancedPrompt = res.headers.get('x-venice-enhanced-prompt')
    ? decodeURIComponent(res.headers.get('x-venice-enhanced-prompt'))
    : undefined;
  return { buffer, contentType, enhancedPrompt };
}

export async function venicePostMixed(endpoint, json) {
  const res = await fetchVenice(`${getBaseUrl()}${endpoint}`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(json),
  });
  if (!res.ok) throw await parseError(res);
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    return { kind: 'json', data: await res.json(), contentType };
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  return { kind: 'binary', buffer, contentType };
}

export async function fetchModels(type = 'all', forceRefresh = false, signal) {
  const cacheKey = `models:${type}`;
  const cached = modelCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.data;
  }
  const data = await veniceGet(`/models?type=${encodeURIComponent(type)}`, { auth: false, signal });
  const list = Array.isArray(data?.data) ? data.data : [];
  modelCache.set(cacheKey, { at: Date.now(), data: list });
  return list;
}

export async function fetchImageStyles(forceRefresh = false) {
  const cached = modelCache.get('image:styles');
  if (!forceRefresh && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.data;
  }
  const data = await veniceGet('/image/styles', { auth: false });
  const list = Array.isArray(data?.data) ? data.data : [];
  modelCache.set('image:styles', { at: Date.now(), data: list });
  return list;
}

export async function fetchCharacters(forceRefresh = false) {
  const cached = modelCache.get('characters');
  if (!forceRefresh && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.data;
  }
  try {
    const data = await veniceGet('/characters', { auth: true });
    const list = Array.isArray(data?.data) ? data.data : [];
    modelCache.set('characters', { at: Date.now(), data: list });
    return list;
  } catch {
    return [];
  }
}

export async function fetchRateLimits() {
  return veniceGet('/api_keys/rate_limits', { auth: true });
}

export function detectImageExt(mimeOrB64) {
  if (typeof mimeOrB64 === 'string' && mimeOrB64.startsWith('image/')) {
    if (mimeOrB64.includes('webp')) return 'webp';
    if (mimeOrB64.includes('jpeg') || mimeOrB64.includes('jpg')) return 'jpg';
    if (mimeOrB64.includes('gif')) return 'gif';
    return 'png';
  }
  try {
    const bytes = Buffer.from(String(mimeOrB64).slice(0, 16), 'base64');
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'webp';
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
    if (bytes[0] === 0x47 && bytes[1] === 0x49) return 'gif';
  } catch {}
  return 'png';
}

export async function saveMediaBuffer(kind, buffer, ext, meta = {}) {
  const id = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const filename = `${id}.${ext}`;
  const dir =
    kind === 'image' ? MEDIA_IMAGES_DIR : kind === 'video' ? MEDIA_VIDEOS_DIR : MEDIA_AUDIO_DIR;
  const sub = kind === 'image' ? 'images' : kind === 'video' ? 'videos' : 'audio';
  const localPath = path.join(dir, filename);
  await fsp.writeFile(localPath, buffer);
  const url = `/media/${sub}/${filename}`;
  const entry = await addGalleryItem({
    id,
    kind,
    url,
    localPath,
    filename,
    bytes: buffer.length,
    ...meta,
  });
  return entry;
}

// ---------- Chat Streaming Generator ----------
export async function* streamChatCompletion(payload, { signal:parent, strict = false, trace, repair, retryIdle, overloadRetry = true } = {}) {
  for (let attempt=0;;attempt++) {
    parent?.throwIfAborted();
    const watch=modelWatch(parent);
    let started=false;
    try {
      for await(const chunk of readCompletion(payload,{watch,strict,trace,repair,overloadRetry})) {
        const choice=chunk.choices?.[0];
        const d=choice?.delta;
        if (d?.content || d?.reasoning || d?.reasoning_content || d?.reasoning_details?.length ||
            d?.tool_calls?.some(t=>t.id||t.function?.arguments||t.function?.name) || choice?.finish_reason) {
          started=true;
          watch.reset(choice?.finish_reason?Math.min(watch.limit,5000):watch.limit);
        }
        yield chunk;
      }
      return;
    } catch(err) {
      parent?.throwIfAborted();
      if(watch.signal.reason!==watch.error)throw err;
      if(started || attempt || !retryIdle)throw watch.error;
      retryIdle(watch.error);
    } finally {
      watch.close();
    }
  }
}

async function* readCompletion(payload,{watch,strict,trace,repair,overloadRetry}) {
  const {signal}=watch;
  // A validation repair has its own budget, independent of overload retries.
  let res;
  for (let attempt = 0; ; attempt++) {
    const body = JSON.stringify({ ...payload, stream: true });
    signal.throwIfAborted();
    res = await fetchVenice(`${getBaseUrl()}/chat/completions`, {
      method: 'POST',
      headers: getAuthHeaders({
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      }),
      body, signal,
    }, { overloadRetry });
    if (res.ok) break;
    const err = await untilAborted(parseError(res, payload),signal);
    if (!err.validation) throw err;
    const action = !attempt && !signal?.aborted && !err.validation.inferenceId && repair?.(err.validation);
    await logChatValidation(err.validation, res.status, JSON.parse(body), Buffer.byteLength(body), trace, action);
    if (!action || body === JSON.stringify({ ...payload, stream: true })) throw err;
    signal?.throwIfAborted();
  }
  if (!res.body) throw new Error('Venice returned an empty stream body.');

  let finished = false;
  const invalidChat = () => Object.assign(new Error('응답 스트림이 손상되었거나 정상 종료 신호가 없습니다. 부분 응답은 완료로 처리하지 않았습니다.'), {code:'CHAT_STREAM_INVALID'});
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', {fatal:strict==='chat'});
  let buffer = '';
  const parseChunk = data => {
    if (!data) return;
    let parsed;
    try { parsed = JSON.parse(data); }
    catch {
      if (strict==='chat') throw invalidChat();
      if (strict) throw new Error('Malformed data in model stream. Incomplete tool response discarded.');
      return;
    }
    if (parsed?.error) {
      const err = new Error('The model returned an error in the stream. Incomplete response discarded.');
      const status = Number(parsed.error.status ?? parsed.error.code);
      if (Number.isInteger(status) && status >= 400 && status < 600) err.status = status;
      throw err;
    }
    if (parsed?.choices?.[0]?.finish_reason) finished = true;
    return parsed;
  };

  try {
    while (true) {
      let part;
      try {
        part = await untilAborted(reader.read(), signal);
      } catch(err) {
        if (finished && signal.reason===watch.error) return;
        throw err;
      }
      const { done, value } = part;
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':')) continue;
        if (!line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (dataStr === '[DONE]') {
          if (strict==='chat' && !finished) throw invalidChat();
          return;
        }
        const parsed = parseChunk(dataStr);
        if (parsed) yield parsed;
      }
    }
    // Flush any remaining buffered SSE line after stream EOF
    const tail = (buffer + decoder.decode()).trim();
    if (tail.startsWith('data:')) {
      const dataStr = tail.slice(5).trim();
      if (dataStr === '[DONE]') {
        if (strict==='chat' && !finished) throw invalidChat();
        return;
      }
      const parsed = parseChunk(dataStr);
      if (parsed) yield parsed;
    }
    if (strict==='chat' && !finished) throw invalidChat();
    if (strict && !finished) throw new Error('Interrupted stream before completion');
  } finally {
    reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

// ---------- Document Text Parser (PDF / DOCX / XLSX / PPTX / EPUB) ----------
export async function parseDocumentBuffer(buffer, filename, mimeType) {
  const form = new FormData();
  form.set('file', new Blob([buffer], { type: mimeType || 'application/octet-stream' }), filename || 'document');
  const res = await fetchVenice(`${getBaseUrl()}/augment/text-parser`, {
    method: 'POST',
    headers: getAuthHeaders({ Accept: 'application/json' }),
    body: form,
  });
  if (!res.ok) throw await parseError(res);
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const j = await res.json();
    return j.text || j.markdown || j.content || JSON.stringify(j, null, 2);
  }
  return res.text();
}

// ---------- ASR Transcription ----------
export async function transcribeAudioBuffer(buffer, filename, mimeType, options = {}) {
  const form = new FormData();
  form.set('file', new Blob([buffer], { type: mimeType || 'audio/mpeg' }), filename || 'audio.mp3');
  form.set('model', options.model || loadSettings().defaultAsrModel || 'openai/whisper-large-v3');
  if (options.language) form.set('language', options.language);
  if (options.timestamps) form.set('timestamps', 'true');
  const res = await fetchVenice(`${getBaseUrl()}/audio/transcriptions`, {
    method: 'POST',
    headers: getAuthHeaders({ Accept: 'application/json' }),
    body: form,
  });
  if (!res.ok) throw await parseError(res);
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return res.json();
  }
  return { text: await res.text() };
}

// ---------- Voice Clone ----------
export async function cloneVoiceBuffer(buffer, filename, mimeType, model = 'tts-chatterbox-hd') {
  const form = new FormData();
  form.set('file', new Blob([buffer], { type: mimeType || 'audio/mpeg' }), filename || 'sample.mp3');
  if (model) form.set('model', model);
  const res = await fetchVenice(`${getBaseUrl()}/audio/voices`, {
    method: 'POST',
    headers: getAuthHeaders({ Accept: 'application/json' }),
    body: form,
  });
  if (!res.ok) throw await parseError(res);
  return res.json();
}
