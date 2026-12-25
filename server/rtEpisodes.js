// 장면 기억 (VRM Full-Duplex) — "그때 네가 그랬잖아"
//  요약 기억(memoryText)은 사실·관계·최근 이야기만 담는다. 사람은 그에 더해, 지금 상대 말을 듣는 순간
//  관련된 지난 장면이 "떠오른다". 그걸 흉내 낸다.
//  · 장면: 기억 정리(/api/rt/memory/update) 때 LLM이 이번 대화에서 기억할 장면 0~2개를 함께 적음
//      data/rt-memory/<id>.episodes.json  [{ at, text, emb? }]  (최대 400개, 오래되고 비슷한 것부터 정리)
//  · 떠올리기: 상대가 말하는 동안(/api/rt/listen) 그 말로 미리 찾아 둠 → 대답(/api/rt/chat) 때 지연 없이 사용
//      임베딩(Venice text-embedding-multilingual-e5, 거의 무료)이 있으면 의미로, 없으면 글자 두 자 묶음 겹침으로
//  · 지금 통화에서 나온 장면은 이미 대화 기록에 있으므로 떠올리지 않음 (지난 통화의 장면만)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.js';
import { scopedId, scopedDir } from './rtScope.js';
import { getBaseUrl, getAuthHeaders } from './venice.js';

const dir = () => scopedDir(); // 기본 data/rt-memory (공개 베타는 기기별 범위, rtScope.js)
const EMB_MODEL = process.env.VFD_EMBED_MODEL || 'text-embedding-multilingual-e5-large-instruct';
const MAX = 400;
const cache = new Map(); // id → episodes[]
const pending = new Map(); // id → { text, at, promise<results> }

const idOf = (persona) => scopedId(persona);
const fileOf = (id) => path.join(dir(), `${id}.episodes.json`);

function load(persona) {
  const id = idOf(persona);
  if (cache.has(id)) return cache.get(id);
  let list = [];
  try { list = JSON.parse(fs.readFileSync(fileOf(id), 'utf8')); } catch { /* 처음 */ }
  cache.set(id, list);
  return list;
}

function save(persona, list) {
  const id = idOf(persona);
  cache.set(id, list);
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = `${fileOf(id)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list));
  fs.renameSync(tmp, fileOf(id));
}

/** 글자 두 자 묶음 (공백·문장부호 제외) — 한국어는 형태소 분석 없이도 꽤 잘 맞음 ("부산", "면접", "강아지") */
function bigrams(s) {
  const t = String(s).replace(/[^가-힣a-zA-Z0-9]/g, '');
  const out = new Set();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}
function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / Math.sqrt(a.size * b.size);
}
const cos = (a, b) => {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return d / (Math.sqrt(na * nb) || 1);
};

async function embed(texts, query = false) {
  const input = texts.map((t) => (query ? `Instruct: Given something a friend just said in conversation, retrieve related memories of past conversations\nQuery: ${t}` : String(t)));
  const r = await fetch(`${getBaseUrl()}/embeddings`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ model: EMB_MODEL, input, encoding_format: 'float' }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`embeddings HTTP ${r.status}`);
  const d = await r.json();
  // 저장 공간을 줄이려고 소수 4자리로
  return d.data.map((x) => x.embedding.map((v) => Math.round(v * 1e4) / 1e4));
}

/** 새 장면 추가 (기억 정리 때). 비슷한 장면이 최근에 있으면 건너뜀. 임베딩은 뒤에서 */
export function addEpisodes(persona, texts) {
  if (!persona || !texts?.length) return;
  const list = load(persona);
  const recent = list.slice(-12).map((e) => bigrams(e.text));
  const fresh = [];
  for (const raw of texts) {
    const text = String(raw || '').trim().slice(0, 140);
    if (text.length < 8) continue;
    const g = bigrams(text);
    if (recent.some((r) => overlap(g, r) > 0.55)) continue;
    const e = { at: Date.now(), text };
    list.push(e);
    fresh.push(e);
    recent.push(g);
  }
  if (!fresh.length) return;
  while (list.length > MAX) list.splice(Math.floor(Math.random() * list.length * 0.5), 1); // 오래된 쪽에서 하나씩
  save(persona, list);
  embed(fresh.map((e) => e.text)).then((vs) => {
    fresh.forEach((e, i) => { e.emb = vs[i]; });
    save(persona, list);
  }).catch(() => { /* 임베딩 없이도 글자 겹침으로 떠올림 */ });
}

/** 장면 기억 전부 지우기 ("기억 지우기") */
export function clearEpisodes(persona) {
  const id = idOf(persona);
  cache.set(id, []);
  pending.delete(id);
  try { fs.unlinkSync(fileOf(id)); } catch { /* 없음 */ }
}

/** 날짜 차이를 달력 기준으로 (어제 밤 11시 일은 오늘 아침에 "어제") */
export function daysAgoLabel(at) {
  const d0 = new Date(at), d1 = new Date();
  const day = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const d = Math.round((day(d1) - day(d0)) / 86400000);
  return d <= 0 ? '오늘 아까' : d === 1 ? '어제' : d === 2 ? '그저께' : d < 7 ? `${d}일 전` : d < 30 ? `${Math.round(d / 7)}주 전` : `${Math.round(d / 30)}달 전`;
}

/** 최근 장면 몇 개 (기억 정리 프롬프트에 "이미 적은 장면"으로) */
export function recentEpisodes(persona, n = 4) {
  return load(persona).slice(-n).map((e) => e.text);
}

/**
 * 상대 말로 관련된 지난 장면 찾기. sessionStart 이후(이번 통화) 장면은 제외.
 * 결과: [{ text, at, score }] 상위 k개 (관련 없으면 빈 배열)
 */
async function search(persona, text, sessionStart, k) {
  const list = load(persona).filter((e) => e.at < sessionStart);
  if (!list.length) return [];
  const g = bigrams(text);
  let qv = null;
  if (list.some((e) => e.emb)) { try { qv = (await embed([text], true))[0]; } catch { qv = null; } }
  const scored = list.map((e) => {
    const lex = overlap(g, bigrams(e.text));
    const sem = qv && e.emb ? cos(qv, e.emb) : null;
    // e5 코사인은 관련 없어도 0.7대라서 0.8부터를 관련 있음으로 봄
    const score = sem != null ? Math.max((sem - 0.8) * 5, lex) : lex;
    return { text: e.text, at: e.at, score };
  }).filter((x) => x.score >= 0.25);
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k);
}

/** 상대가 말하는 중: 미리 떠올려 둠 (대답 때 기다리지 않게) */
export function prefetchRecall(persona, text, sessionStart) {
  if (!persona || String(text).trim().length < 4) return;
  const id = idOf(persona);
  const p = pending.get(id);
  if (p && p.text === text) return;
  pending.set(id, { text: String(text), at: Date.now(), promise: search(persona, text, sessionStart, 3).catch(() => []) });
}

/**
 * 대답할 때: 이 말에 대해 떠올린 장면들 → 프롬프트 문장. 미리 찾아 둔 게 같은 말이면 그걸 (최대 waitMs 기다림),
 * 없으면 글자 겹침으로만 바로 찾음
 */
export async function recallText(persona, userText, sessionStart, waitMs = 120) {
  if (!persona || !String(userText).trim()) return '';
  const id = idOf(persona);
  const p = pending.get(id);
  const t = String(userText).trim();
  let res = null;
  if (p && Date.now() - p.at < 20000 && (t.startsWith(p.text.trim().slice(0, Math.max(4, p.text.trim().length - 8))) || p.text.startsWith(t))) {
    res = await Promise.race([p.promise, new Promise((r) => setTimeout(() => r(null), waitMs))]);
  }
  // 미리 찾은 결과가 비었으면(그땐 범위가 달랐을 수 있음) 글자 겹침으로 한 번 더
  if (!res || !res.length) {
    const list = load(persona).filter((e) => e.at < sessionStart);
    const g = bigrams(t);
    res = list.map((e) => ({ text: e.text, at: e.at, score: overlap(g, bigrams(e.text)) })).filter((x) => x.score >= 0.3).sort((a, b) => b.score - a.score).slice(0, 2);
  }
  if (!res.length) return '';
  const when = daysAgoLabel;
  return `[이 말을 들으니 떠오른 지난 장면 — 정말 관련 있을 때만 "그때 ~했잖아"처럼 자연스럽게, 아니면 무시. 장면에 없는 내용은 지어내지 않는다]\n${res.map((x) => `- (${when(x.at)}) ${x.text}`).join('\n')}`;
}
