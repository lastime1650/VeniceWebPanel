// Next-message suggestion: when a turn ends, the composer shows (faded, not typed) the message this user
// would most usefully send next; Tab or ">" puts it in the input box, never sends it. One helper-model call
// per finished turn (settings.suggestModel: '' = low-cost model, '@session' = the session's model, or an id).
// The prompt aims at progress, not small talk: answer the agent's open question, fix what failed, take the
// next concrete step, in the user's own language and style, within the user's stated limits.
import fs from 'node:fs';
import path from 'node:path';
import { venicePostJson } from './venice.js';
import { loadSettings, DATA_DIR, writeJsonAtomic } from './config.js';
import { recordUsageEvent, dailyBudgetStatus } from './analytics.js';
import { pickHelperModel } from './compactBrief.js';
import { workState, stateText } from './archiveState.js';
import { isDecision } from './memoryDecisions.js';

const SYSTEM = `You write the USER's next message in an ongoing session between the user and an AI assistant (often a coding agent working in a project folder).
It is shown as a faded suggestion in the user's input box; the user accepts it with one key, so it must be the message they would actually want to send now.

Choose by this priority:
1. The assistant's last reply asks the user something (a question, a choice between options, an approval, missing information): answer it the way THIS user most likely would, judging from their earlier choices, preferences and restrictions. Commit to one answer.
2. The last turn failed, stopped, was cut off, ended "unverified", or left an error or failing check: ask for the specific fix or verification of that exact problem.
3. Work remains (open plan steps, "남은 일"/next steps the assistant listed, pending items, an unfinished part of the user's goal): request the single most valuable next step, named concretely.
4. The work is complete: ask for the most useful follow-up this user is likely to want (verify end to end, an edge case, the next feature of their stated goal, a short report) — never a thank-you.

Rules:
- Write AS THE USER, never as the assistant: the user's language (reply in Korean if the user writes Korean), the user's tone and typical length (match their recent messages; terse imperative is common), no greetings, no thanks, no apologies.
- Be specific: use the exact file names, features, numbers, step names and options from the conversation. Avoid vague messages like "계속해줘" or "continue"; if continuing is right, say what to continue ("남은 3단계(로그아웃 API) 이어서 해줘").
- Respect the user's rules and restrictions (things they said not to do, to postpone, or to do only when they ask). Never ask again for what is already done or was refused.
- Never suggest destructive or outward-facing actions (deleting data, git push, deploy, sending messages, payments, security changes the user postponed) unless the user has been explicitly asking for exactly that.
- One message, one or two sentences, ideally under 80 characters for Korean (15 words for English), never over 200 characters. No quotes, no labels, no lists, no markdown, no emoji.
- If no message would clearly help, output exactly: NONE
Output only the message text.`;

const clip = (t, n) => {
  t = String(t || '').replace(/\s+\n/g, '\n').trim();
  return t.length <= n ? t : t.slice(0, Math.floor(n * 0.45)) + ' … ' + t.slice(-Math.floor(n * 0.5));
};
const userText = (m) => (typeof m?.content === 'string' ? m.content : '');
const isRealUser = (m) => m?.role === 'user' && (!m.origin || m.origin === 'user');

/** The context the helper model reads: goal, the user's rules and style, the recent turns, the state of the work. */
export function suggestionContext(session, { maxChars = 16000 } = {}) {
  const msgs = Array.isArray(session?.messages) ? session.messages : [];
  const users = msgs.filter(isRealUser);
  const parts = [];
  const goal = users[0] ? userText(users[0]) : '';
  if (session.archive?.brief?.text) parts.push('Summary of earlier, archived turns:\n' + clip(session.archive.brief.text, 2400));
  if (goal) parts.push('The user\'s first request in this session:\n' + clip(goal, 700));

  // Restrictions and decisions the user stated (verbatim, newest last)
  const rules = [];
  for (const m of msgs) {
    if (isRealUser(m) && isDecision(userText(m))) rules.push(clip(userText(m), 220));
    for (const d of m.directives || []) if ((!d.origin || d.origin === 'user') && isDecision(d.text || '')) rules.push(clip(d.text, 220));
  }
  if (rules.length) parts.push('The user\'s stated rules and decisions (latest wins):\n' + rules.slice(-10).map((r) => '- ' + r).join('\n'));

  // How this user writes
  const style = users.slice(-6).map((m) => '- ' + clip(userText(m), 240)).filter((l) => l.length > 2);
  if (style.length) parts.push('The user\'s recent messages (match this style and language):\n' + style.join('\n'));

  // Recent turns, the last one in most detail
  const recent = msgs.slice(-10);
  const lines = [];
  recent.forEach((m, i) => {
    const last = i === recent.length - 1;
    if (m.role === 'user') {
      lines.push(`${m.origin && m.origin !== 'user' ? 'REPORT' : 'USER'}: ${clip(userText(m), last ? 900 : 500)}`);
      return;
    }
    for (const d of m.directives || []) lines.push(`${d.origin && d.origin !== 'user' ? 'REPORT' : 'USER (during the turn)'}: ${clip(d.text, 300)}`);
    const tools = Array.isArray(m.tools) ? m.tools : [];
    const failed = tools.filter((t) => t.status === 'error');
    const toolNote = tools.length ? ` [ran ${tools.length} tool calls${failed.length ? `, ${failed.length} failed: ${failed.slice(-3).map((t) => t.name + ' → ' + String(t.output || '').split('\n')[0].slice(0, 120)).join('; ')}` : ''}]` : '';
    const outcome = m.outcome && m.outcome !== 'completed' ? ` [turn outcome: ${m.outcome}${m.error?.message ? ' — ' + String(m.error.message).slice(0, 160) : ''}]` : '';
    lines.push(`ASSISTANT${toolNote}${outcome}: ${clip(m.content, last ? 3200 : 700)}`);
  });
  parts.push('Recent conversation (oldest first):\n' + lines.join('\n\n'));

  const plan = session.plan;
  if (plan && Array.isArray(plan.steps) && plan.steps.length) {
    parts.push(`The assistant's plan "${clip(plan.title || '', 80)}"${plan.readyForApproval ? ' (waiting for the user\'s approval)' : ''}:\n` +
      plan.steps.map((s, i) => `${i + 1}. [${s.status || 'pending'}] ${clip(s.title || s.text || '', 140)}`).join('\n'));
  }
  const state = stateText(workState(msgs.slice(-24)));
  if (state) parts.push('Work state recorded from the recent tool runs:\n' + clip(state, 2400));

  let text = parts.join('\n\n');
  if (text.length > maxChars) text = text.slice(0, Math.floor(maxChars * 0.3)) + '\n…\n' + text.slice(-Math.floor(maxChars * 0.68));
  return text;
}

/** Cleans the model's answer into one suggestion, or '' when it is unusable. */
export function cleanSuggestion(raw, session) {
  let t = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/i, '').trim();
  t = t.replace(/^```[a-z]*\s*|\s*```$/gi, '').trim();
  t = t.replace(/^(?:\s*(?:user|사용자|next message|다음 메시지|suggestion|추천)\s*[:：]\s*)+/i, '').trim();
  t = t.replace(/^(?:[-*•>]+\s*|\d{1,2}[.)]\s+)+(?=\S)/, '').trim(); // a list mark, not the number in "1번으로 진행해줘"
  t = t.replace(/^["'“”‘’「『]+|["'“”‘’」』]+$/g, '').trim();
  t = t.replace(/\s*\n+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!t || /^none\.?$/i.test(t)) return '';
  if (t.length > 200) {
    const cut = t.slice(0, 200);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('요 '), cut.lastIndexOf('줘 '), cut.lastIndexOf('해 '));
    t = end > 60 ? cut.slice(0, end + 1).trim() : cut.trim() + '…';
  }
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const recentUser = (session?.messages || []).filter(isRealUser).slice(-3).map((m) => norm(userText(m)));
  if (recentUser.includes(norm(t))) return '';
  return t;
}

// sessionId -> { lastId, suggestion, model, at }. Kept in data/suggest-cache.json too, so a server restart
// shows the same suggestion again without a new model call. Most recently used last; at most CACHE_MAX.
const CACHE_FILE = path.join(DATA_DIR, 'suggest-cache.json');
const CACHE_MAX = 200;
const cache = new Map();
try {
  const saved = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  for (const [id, v] of Object.entries(saved?.entries || {}).slice(-CACHE_MAX)) {
    if (v && typeof v.lastId === 'string' && typeof v.suggestion === 'string') {
      cache.set(id, { lastId: v.lastId, suggestion: v.suggestion.slice(0, 400), model: typeof v.model === 'string' ? v.model : undefined, at: Number(v.at) || 0 });
    }
  }
} catch {
  // no file yet, or unreadable: start empty
}
let saveTimer = null;
function writeCache() {
  return writeJsonAtomic(CACHE_FILE, { version: 1, entries: Object.fromEntries(cache) })
    .catch((e) => console.warn('[suggest] cache not saved:', String(e?.message || e).slice(0, 160)));
}
function saveCache() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; writeCache(); }, 500);
  saveTimer.unref?.();
}
/** Writes a pending cache save now (tests, shutdown). */
export function flushSuggestCache() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  return writeCache();
}
function remember(sessionId, entry) {
  cache.delete(sessionId);
  cache.set(sessionId, entry);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  saveCache();
}
const jobs = new Map(); // sessionId:lastId -> promise

/**
 * The suggestion after the session's last message (an assistant reply). Cached per last message, one
 * call at a time per message. Returns { suggestion, model } — suggestion '' when there is none.
 */
export function suggestNext(session, { timeoutMs = 25000 } = {}) {
  const last = session?.messages?.at(-1);
  if (!last || last.role !== 'assistant' || !String(last.content || '').trim()) return Promise.resolve({ suggestion: '' });
  const hit = cache.get(session.id);
  if (hit?.lastId === last.id) return Promise.resolve({ suggestion: hit.suggestion, model: hit.model, cached: true });
  const key = session.id + ':' + last.id;
  if (jobs.has(key)) return jobs.get(key);
  const job = (async () => {
    try {
      if (dailyBudgetStatus().exceeded) return { suggestion: '' };
      const model = await pickHelperModel('suggestModel', session.model);
      if (!model) return { suggestion: '' };
      const res = await venicePostJson('/chat/completions', {
        model, temperature: 0.35, max_tokens: 220,
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: suggestionContext(session) + '\n\nWrite the user\'s next message now.' }],
        venice_parameters: { include_venice_system_prompt: false, disable_thinking: true, strip_thinking_response: true },
      }, { signal: AbortSignal.timeout(timeoutMs) });
      const u = res?.usage || {};
      recordUsageEvent({ model, mode: 'suggest', promptTokens: u.prompt_tokens, completionTokens: u.completion_tokens, totalTokens: u.total_tokens, sessionId: session.id }).catch(() => {});
      const suggestion = cleanSuggestion(res?.choices?.[0]?.message?.content, session);
      remember(session.id, { lastId: last.id, suggestion, model, at: Date.now() });
      return { suggestion, model };
    } catch (e) {
      console.warn('[suggest] no suggestion:', String(e?.message || e).slice(0, 160));
      return { suggestion: '', error: true };
    } finally {
      jobs.delete(key);
    }
  })();
  jobs.set(key, job);
  return job;
}

export const suggestEnabled = () => loadSettings().suggestEnabled !== false;
