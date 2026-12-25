// 캐릭터 자신의 하루 (VRM Full-Duplex) — "오늘 뭐 했어?"에 매번 지어내지 않고, 하루 안에서·여러 날에 걸쳐 일관되게
//  · 하루 일정: 날짜가 바뀌면 한 번 (싼 모델 1회) — 하루 전체 시간표 + 오늘 기분 + 소소한 일 하나
//      지난 며칠의 하루·요즘 이어지는 일(알바, 시험, 친구와의 일 …)을 이어받아 만든다 → 어제 얘기가 오늘로 이어짐
//  · 프롬프트엔 "지금 시각 이전 것만 이미 한 일"로 넣는다 (상황 맵의 시각이 있으면 그 시각 기준)
//  · data/rt-memory/<id>.life.json  { days: [...최근 7일], ongoing: [...] }
//  이건 캐릭터 자신의 삶이다 (배경 LLM이 캐릭터 행동을 정하는 게 아님 — 말할 거리·일관성만)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.js';
import { scopedId, scopedDir } from './rtScope.js';
import { streamChatCompletion } from './venice.js';

const dir = () => scopedDir(); // 기본 data/rt-memory (공개 베타는 기기별 범위, rtScope.js)
const cache = new Map();
const making = new Map();
const failedAt = new Map(); // 실패하면 10분 동안 다시 시도하지 않음 (대답할 때마다 다시 부르지 않게)

const idOf = (persona) => scopedId(persona);
const fileOf = (id) => path.join(dir(), `${id}.life.json`);
const dateKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function load(persona) {
  const id = idOf(persona);
  if (cache.has(id)) return cache.get(id);
  let life = { days: [], ongoing: [] };
  try { life = { ...life, ...JSON.parse(fs.readFileSync(fileOf(id), 'utf8')) }; } catch { /* 처음 */ }
  cache.set(id, life);
  return life;
}

function save(persona, life) {
  const id = idOf(persona);
  cache.set(id, life);
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = `${fileOf(id)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(life, null, 1));
  fs.renameSync(tmp, fileOf(id));
}

async function llmJson(payload) {
  let out = '';
  for await (const chunk of streamChatCompletion(payload)) out += chunk.choices?.[0]?.delta?.content || '';
  return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
}

/** 오늘 하루가 없으면 만듦 (백그라운드, 중복 실행 안 함) */
export function ensureDay(persona, model, meFacts = []) {
  if (!persona) return null;
  const life = load(persona);
  const today = dateKey();
  if (life.days.at(-1)?.date === today) return Promise.resolve(life.days.at(-1));
  const id = idOf(persona);
  if (making.has(id)) return making.get(id);
  if (Date.now() - (failedAt.get(id) || 0) < 600000) return Promise.resolve(null);
  const prev = life.days.slice(-3).map((d) => `${d.date}: ${d.summary}${d.small ? ` (${d.small})` : ''}`).join('\n');
  const weekday = new Date().toLocaleDateString('ko-KR', { weekday: 'long' });
  const sys = `${String(persona).slice(0, 900)}

너는 위 캐릭터 자신이다. 오늘(${today}, ${weekday}) 너의 하루를 정한다. 실제 사람처럼 평범하고 구체적인 하루 — 대단한 사건보다 소소한 일상.
요일·성격·요즘 이어지는 일과 맞게. 지난 며칠과 자연스럽게 이어지게 (어제 일의 결과, 이어지는 약속 등).
반드시 JSON 객체 하나만:
{"schedule":[{"time":"HH:MM","what":"한 일 15자 안팎"}],"mood":"오늘 기분과 이유 20자","small":"오늘 있었던 소소한 에피소드 하나 30자","summary":"오늘 하루 한 줄 25자","ongoing":["요즘 내 삶에서 이어지는 일 2~4개, 각 20자"]}
- schedule: 일어나서 잘 때까지 6~9개, 시간순. 영상통화는 일정에 넣지 않는다.
- mood·small은 오전~점심 무렵까지의 일로 쓴다 (통화가 언제 올지 모르니, 저녁 일정의 결과를 미리 말하지 않는다).
- 이미 정해진 너에 대한 사실과 모순되지 않는다.`;
  const user = `${prev ? `[지난 며칠]\n${prev}\n` : ''}${life.ongoing?.length ? `[요즘 이어지는 일]\n${life.ongoing.join('\n')}\n` : ''}${meFacts.length ? `[네가 전에 너 자신에 대해 말한 것]\n${meFacts.join('\n')}\n` : ''}\n오늘 하루 JSON:`;
  const p = llmJson({
    model,
    messages: [{ role: 'system', content: sys }, { role: 'user', content: user }],
    max_tokens: 600,
    temperature: 0.8,
    venice_parameters: { include_venice_system_prompt: false, disable_thinking: true, strip_thinking_response: true },
  }).then((d) => {
    const s = (v, n) => String(v || '').slice(0, n);
    const day = {
      date: today,
      schedule: (Array.isArray(d.schedule) ? d.schedule : []).filter((x) => /^\d{1,2}:\d{2}$/.test(String(x?.time || '').trim())).slice(0, 10).map((x) => ({ time: String(x.time).trim().padStart(5, '0'), what: s(x.what, 40) })),
      mood: s(d.mood, 50), small: s(d.small, 70), summary: s(d.summary, 60),
    };
    const life2 = load(persona);
    life2.days = [...life2.days.filter((x) => x.date !== today), day].slice(-7);
    if (Array.isArray(d.ongoing) && d.ongoing.length) life2.ongoing = d.ongoing.map((x) => s(x, 50)).filter(Boolean).slice(0, 4);
    save(persona, life2);
    return day;
  }).catch(() => { failedAt.set(id, Date.now()); return null; }).finally(() => making.delete(id));
  making.set(id, p);
  return p;
}

/**
 * 프롬프트에 넣을 오늘 하루. nowHHMM: 상황 맵의 시각("오후 3:20" 등)이 있으면 그 시각, 없으면 실제 시각.
 * 지금보다 이른 일정 = 이미 한 일, 늦은 일정 = 이따 할 일
 */
export function lifeText(persona, nowText = '') {
  const life = load(persona);
  const day = life.days.at(-1);
  if (!day || day.date !== dateKey()) return '';
  let mins = new Date().getHours() * 60 + new Date().getMinutes();
  const m = String(nowText).match(/(오전|오후)\s*(\d{1,2})\s*[:시]\s*(\d{1,2})?/);
  // "오후 3:20" 또는 24시간제 "15:20"
  const m24 = !m && String(nowText).match(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/);
  if (m) {
    let h = Number(m[2]) % 12;
    if (m[1] === '오후') h += 12;
    mins = h * 60 + (Number(m[3]) || 0);
  } else if (m24) mins = Number(m24[1]) * 60 + Number(m24[2]);
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const done = day.schedule.filter((x) => toMin(x.time) <= mins).map((x) => `${x.time} ${x.what}`);
  const later = day.schedule.filter((x) => toMin(x.time) > mins).map((x) => `${x.time} ${x.what}`);
  const yesterday = life.days.at(-2);
  const lines = [
    done.length ? `- 오늘 지금까지 한 일: ${done.join(' / ')}` : '',
    later.length ? `- 이따 할 일: ${later.slice(0, 3).join(' / ')}` : '',
    day.mood ? `- 오늘 기분: ${day.mood}` : '',
    day.small ? `- 오늘 있었던 소소한 일: ${day.small}` : '',
    life.ongoing?.length ? `- 요즘 내 삶에서 이어지는 일: ${life.ongoing.join('; ')}` : '',
    yesterday ? `- ${yesterday.date === dateKey(new Date(Date.now() - 86400000)) ? '어제' : '지난번'}(${yesterday.date.slice(5)}): ${yesterday.summary}` : '',
  ].filter(Boolean);
  if (!lines.length) return '';
  return `[너 자신의 오늘 하루 — 너도 네 삶이 있는 사람이다. 물어보거나 흐름에 맞을 때 자연스럽게 꺼내고, 여기 없는 일을 지어내지 않는다. 지금 하고 있는 일은 지금 상황이 우선]\n${lines.join('\n')}`;
}

/** 하루 일정 지우기 ("기억 지우기") */
export function clearLife(persona) {
  const id = idOf(persona);
  cache.set(id, { days: [], ongoing: [] });
  failedAt.delete(id);
  try { fs.unlinkSync(fileOf(id)); } catch { /* 없음 */ }
}

export function lifeDebug(persona) {
  return load(persona);
}
