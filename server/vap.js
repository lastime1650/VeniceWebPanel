// VAP 맞장구·끄덕임 타이밍 (VRM Full-Duplex) — 파이썬 작업자(server/vap/vap_worker.py)를 띄워 중계
//   POST /api/rt/vap/push?id=<통화id>  본문: 16kHz Int16 2채널 교차 (사용자, 캐릭터), 0.2초 안팎
//     → { p_bc, nod_s, nod_l, ms }  (지금 맞장구 칠 때인가 / 짧은·긴 끄덕임)
//   GET  /api/rt/vap/status  → { state: off|missing|loading|ready|error }
//  모델·파이썬 환경: models/vap (.venv, cpc, hf). 없으면 missing — 기존 규칙(억양·끝말)만으로 맞장구.
//  처음 상태를 물을 때 띄움 (약 5초). 작업자가 죽으면 다음 요청 때 다시 띄움.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import express from 'express';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VAP_DIR = process.env.VFD_VAP_DIR || path.join(ROOT, 'models', 'vap');
const PY = [path.join(VAP_DIR, '.venv', 'Scripts', 'python.exe'), path.join(VAP_DIR, '.venv', 'bin', 'python')].find((p) => fs.existsSync(p));
const SCRIPT = path.join(ROOT, 'server', 'vap', 'vap_worker.py');

const state = { state: 'off', error: null, loadMs: null, model: null };
let proc = null;
let nextReq = 1;
const waiting = new Map();
let lastStart = 0;

function start() {
  if (proc || state.state === 'loading') return;
  if (!PY || !fs.existsSync(path.join(VAP_DIR, 'cpc'))) { state.state = 'missing'; state.error = 'models/vap 없음'; return; }
  if (Date.now() - lastStart < 30000) return; // 계속 죽으면 30초에 한 번만 다시 시도
  lastStart = Date.now();
  state.state = 'loading';
  state.error = null;
  // CPU: torch는 기본으로 모든 코어를 쓴다 (측정: 16스레드 중 7개). 2스레드로도 속도는 거의 같음 (0.1초 분량당 20ms)
  const threads = String(Number(process.env.VFD_VAP_THREADS) || 2);
  const p = spawn(PY, ['-u', SCRIPT], {
    env: { ...process.env, VFD_VAP_DIR: VAP_DIR, PYTHONIOENCODING: 'utf-8', OMP_NUM_THREADS: threads, MKL_NUM_THREADS: threads, VFD_VAP_THREADS: threads },
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  proc = p;
  // 실행 실패(백신 차단 등)·파이프 끊김이 서버 전체를 죽이지 않게
  const fail = (err) => {
    if (proc === p) proc = null;
    for (const [, w] of waiting) { clearTimeout(w.timer); w.reject(new Error(`vap: ${err.message}`)); }
    waiting.clear();
    Object.assign(state, { state: 'error', error: err.message });
  };
  p.on('error', fail);
  p.stdin.on('error', fail);
  readline.createInterface({ input: p.stdout }).on('line', (line) => {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    if (m.type === 'ready') { Object.assign(state, { state: 'ready', loadMs: m.loadMs, model: m.model }); console.log(`[vap] ready (${m.model}, ${m.loadMs}ms)`); return; }
    if (m.type === 'error') { Object.assign(state, { state: 'error', error: m.error }); return; }
    const w = waiting.get(m.req);
    if (!w) return;
    waiting.delete(m.req);
    clearTimeout(w.timer);
    if (m.error) w.reject(new Error(m.error)); else { delete m.req; w.resolve(m); }
  });
  p.stderr.on('data', () => {}); // 라이브러리 로그는 버림
  p.on('exit', (code) => {
    if (proc === p) proc = null;
    for (const [, w] of waiting) { clearTimeout(w.timer); w.reject(new Error('vap worker exited')); }
    waiting.clear();
    // 파이썬이 알려 준 진짜 오류가 있으면 그걸 남김
    if (state.state !== 'missing' && state.state !== 'error') { state.state = 'error'; state.error = `worker exited (${code})`; }
  });
}

function call(msg) {
  if (!proc || state.state !== 'ready') { if (state.state === 'error' || state.state === 'off') start(); return Promise.reject(new Error(`vap ${state.state}`)); }
  return new Promise((resolve, reject) => {
    const req = nextReq++;
    const timer = setTimeout(() => { waiting.delete(req); reject(new Error('timeout')); }, 3000);
    waiting.set(req, { resolve, reject, timer });
    try { proc.stdin.write(`${JSON.stringify({ ...msg, req })}\n`); } catch (err) { waiting.delete(req); clearTimeout(timer); reject(err); }
  });
}

export function vapStatus() {
  if (state.state === 'off' || state.state === 'error') start();
  return { ...state };
}

export function registerVapRoutes(app) {
  const raw = express.raw({ type: 'application/octet-stream', limit: '1mb' });
  app.get('/api/rt/vap/status', (_req, res) => res.json(vapStatus()));
  app.post('/api/rt/vap/push', raw, async (req, res) => {
    const id = String(req.query.id || '').slice(0, 64);
    const b = Buffer.isBuffer(req.body) ? req.body : null;
    // 둘 다 조용할 때는 소리 대신 무음 길이만 (휴대폰 데이터 절약)
    const silence = Math.min(48000, Math.max(0, Number(req.query.silence) || 0));
    if (!id || (!silence && (!b || b.length < 4))) return res.status(400).json({ error: 'id·pcm 필요' });
    try {
      res.json(await call(silence ? { op: 'push', id, silence } : { op: 'push', id, pcm: b.toString('base64') }));
    } catch (err) {
      res.status(503).json({ error: err.message });
    }
  });
}
