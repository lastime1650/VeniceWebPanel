// 로컬 스트리밍 음성 인식 (VRM Full-Duplex) — 사용자가 말하는 동안 0.2~0.3초마다 "지금까지 한 말"
//
//  클라이언트(턴 관리자)는 말이 시작되면 16kHz PCM(Int16)을 0.1~0.2초 묶음으로 보낸다.
//   POST /api/rt/sasr/push?id=<발화id>&seq=<n>   본문: application/octet-stream (Int16LE)
//     → { text, conf, tail, lastAt, audio, ms }   (지금까지 받아쓴 말, 신뢰도, 마지막 글자 뒤 무음 길이)
//   POST /api/rt/sasr/end?id=..&seq=..            남은 소리 + 마무리 → 최종 받아쓰기
//   POST /api/rt/sasr/drop?id=..                  버림 (잡음·취소)
//   GET  /api/rt/sasr/status                      { state: off|missing|loading|ready|error, ... }
//
//  모델: models/asr/ko-zipformer-174m-c16 (환경변수 VFD_ASR_MODEL_DIR로 바꿈), 스레드 VFD_ASR_THREADS(기본 2)
//  디코딩은 작업 스레드에서 (본 서버 이벤트 루프를 막지 않음)
//  모델은 캐릭터 화면이 처음 상태를 물을 때 불러옴 (약 13초, 메모리 약 400MB). VFD_ASR_PRELOAD=1이면 서버 시작 때
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODEL_DIR = process.env.VFD_ASR_MODEL_DIR || path.join(ROOT, 'models', 'asr', 'ko-zipformer-174m-c16');
const TAG_DIR = process.env.VFD_TAG_MODEL_DIR || path.join(ROOT, 'models', 'audio-tag', 'ced-small');

const state = { state: 'off', error: null, model: null, loadMs: null, tagModel: null };
let lastStart = 0;
let failures = 0;
let worker = null;
let nextReq = 1;
const waiting = new Map();

function start() {
  if (worker || state.state === 'loading') return;
  // 작업 스레드가 죽었으면 다시 띄움 — 단, 계속 실패하면 30초, 1분, 2분 … 최대 30분 간격으로
  if (Date.now() - lastStart < Math.min(30000 * 2 ** Math.max(0, failures - 1), 1_800_000)) return;
  const hasAsr = fs.existsSync(MODEL_DIR), hasTag = fs.existsSync(path.join(TAG_DIR, 'class_labels_indices.csv'));
  if (!hasAsr && !hasTag) { state.state = 'missing'; state.error = `모델 폴더 없음 (${path.relative(ROOT, MODEL_DIR)})`; return; }
  lastStart = Date.now();
  try { import.meta.resolve?.('sherpa-onnx-node'); } catch { state.state = 'missing'; state.error = 'sherpa-onnx-node 미설치'; return; }
  state.state = 'loading';
  state.error = null;
  const w = new Worker(new URL('./streamAsrWorker.js', import.meta.url), {
    workerData: { modelDir: hasAsr ? MODEL_DIR : null, tagDir: TAG_DIR, threads: Number(process.env.VFD_ASR_THREADS) || 2 },
  });
  worker = w;
  w.on('message', (m) => {
    if (m.type === 'ready') {
      failures = 0;
      Object.assign(state, { state: 'ready', model: m.model, loadMs: m.loadMs, tagModel: m.tagModel || null });
      console.log(`[stream-asr] ready (${m.model}, ${m.loadMs}ms)`);
      return;
    }
    if (m.type === 'error') { Object.assign(state, { state: 'error', error: m.error }); console.warn('[stream-asr]', m.error); w.terminate(); return; } // 끝내야 다음에 다시 띄울 수 있음
    const p = waiting.get(m.req);
    if (!p) return;
    waiting.delete(m.req);
    clearTimeout(p.timer);
    if (m.error) p.reject(new Error(m.error));
    else { delete m.req; p.resolve(m); }
  });
  w.on('error', (err) => { Object.assign(state, { state: 'error', error: err.message }); console.warn('[stream-asr] worker error', err.message); });
  w.on('exit', (code) => {
    failures++;
    worker = null;
    for (const [, p] of waiting) { clearTimeout(p.timer); p.reject(new Error('worker exited')); }
    waiting.clear();
    if (state.state === 'ready' || state.state === 'loading') { state.state = 'error'; state.error = `worker exited (${code})`; }
  });
}

function call(msg, transfer = []) {
  if (!worker || state.state !== 'ready') {
    if (state.state === 'error' || state.state === 'off') start();
    return Promise.reject(new Error(`stream asr ${state.state}`));
  }
  return new Promise((resolve, reject) => {
    const req = nextReq++;
    const timer = setTimeout(() => { waiting.delete(req); reject(new Error('timeout')); }, 5000);
    waiting.set(req, { resolve, reject, timer });
    worker.postMessage({ ...msg, req }, transfer);
  });
}

/** 상태 (처음 물어볼 때 모델을 불러오기 시작 — 캐릭터 화면을 열 때. 안 쓰면 메모리를 차지하지 않음) */
export function streamAsrStatus() {
  if (state.state === 'off' || state.state === 'error') start();
  return { ...state };
}

export function registerStreamAsrRoutes(app) {
  if (process.env.VFD_ASR_PRELOAD === '1') start();
  const raw = express.raw({ type: 'application/octet-stream', limit: '4mb' });
  const pcmOf = (req) => {
    const b = Buffer.isBuffer(req.body) ? req.body : null;
    if (!b || b.length < 2) return null;
    const ab = new ArrayBuffer(b.length - (b.length % 2));
    new Uint8Array(ab).set(b.subarray(0, ab.byteLength));
    return ab;
  };
  const idOf = (req) => String(req.query.id || '').slice(0, 64);

  app.get('/api/rt/sasr/status', (_req, res) => res.json(streamAsrStatus()));

  app.post('/api/rt/sasr/push', raw, async (req, res) => {
    const id = idOf(req);
    if (!id) return res.status(400).json({ error: 'id 필요' });
    const pcm = pcmOf(req);
    try {
      res.json(await call({ op: 'push', id, seq: Number(req.query.seq) || 0, pcm, pad: Number(req.query.pad) || 0 }, pcm ? [pcm] : []));
    } catch (err) {
      res.status(503).json({ error: err.message });
    }
  });

  app.post('/api/rt/sasr/end', raw, async (req, res) => {
    const id = idOf(req);
    if (!id) return res.status(400).json({ error: 'id 필요' });
    const pcm = pcmOf(req);
    try {
      res.json(await call({ op: 'end', id, seq: Number(req.query.seq) || 0, pcm }, pcm ? [pcm] : []));
    } catch (err) {
      res.status(503).json({ error: err.message });
    }
  });

  // 짧은 소리 분류 (16kHz Int16, 3초 이하): 사용자가 말하지 않을 때 상대 쪽 주변 소리 (개 짖음, TV, 빗소리 …)
  app.post('/api/rt/sasr/tag', raw, async (req, res) => {
    const pcm = pcmOf(req);
    if (pcm && pcm.byteLength > 16000 * 2 * 3.2) return res.status(413).json({ error: '3초 이하' });
    try {
      res.json(await call({ op: 'tag', pcm }, pcm ? [pcm] : []));
    } catch (err) {
      res.status(503).json({ error: err.message });
    }
  });

  app.post('/api/rt/sasr/drop', async (req, res) => {
    try { await call({ op: 'drop', id: idOf(req) }); } catch {}
    res.json({ ok: true });
  });
}
