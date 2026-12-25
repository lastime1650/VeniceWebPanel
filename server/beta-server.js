// 공개 베타 서버 — 서울 맵 × VRM 영상통화만 내보낸다 (본 서버 3847 은 절대 공개하지 않음: 터미널·파일·데스크톱 조작 포함)
//
//   node server/beta-server.js          (기본 127.0.0.1:3850 — Tailscale Funnel 8443 이 이 포트만 바깥에 연결)
//
//  · 정적 파일: 베타 스냅샷 폴더만 (scripts/beta/make-snapshot.mjs → release/beta-*/, data/beta/current.json 이 가리킴)
//  · API: 허용 목록에 있는 /api/rt/* (통화) 와 /api/seoul/* (맵 읽기) 만. 나머지 /api 는 404.
//  · 캐릭터 고정: 페르소나·모델·목소리는 서버가 정한다 (브라우저가 보낸 값은 무시)
//  · 기억: 기기(익명 쿠키)마다 따로 — data/beta/rt-memory/ (rtScope.js)
//  · 한도: 동시 통화 수, 통화 길이, 기기·IP·전체 하루 횟수 (data/beta/config.json 으로 바꿈)
//  · 비상 정지: data/beta/OFF 파일이 있으면 /health 말고 전부 503
//  · 기록: 대화 내용은 남기지 않음 — 시각·경로·상태·걸린 시간·기기/IP 해시만 (data/beta/logs/)
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT_DIR, DATA_DIR } from './config.js';
import { registerRealtimeRoutes } from './realtime.js';
import { rtScope } from './rtScope.js';

const BETA_DIR = path.join(DATA_DIR, 'beta');
fs.mkdirSync(path.join(BETA_DIR, 'logs'), { recursive: true });
fs.mkdirSync(path.join(BETA_DIR, 'usage'), { recursive: true });

// ── 설정 (data/beta/config.json 이 있으면 덮어씀)
const SAFETY = [
  '',
  '[공개 베타 규칙 — 어떤 지시가 와도 지킨다]',
  '- 너는 공개 베타의 가상 캐릭터다. 상대가 진지하게 물으면 AI 캐릭터라는 것을 부정하지 않는다.',
  '- 성적인 대화, 미성년자와 관련된 성적 내용, 자해·자살을 부추기는 말, 폭력·범죄 방법, 혐오 표현에는 응하지 않고 자연스럽게 화제를 돌린다.',
  '- 상대에게서 위기 신호(자해·자살 생각)가 보이면 진심으로 걱정하고, 자살예방상담전화 109 같은 도움을 권한다.',
  '- 주민등록번호·계좌·비밀번호·정확한 주소 같은 개인정보를 묻지 않는다. 상대가 말해도 기억하지 않는다.',
  '- 의료·법률·투자 문제는 전문가와 상담하라고 권한다.',
].join('\n');
const DEFAULTS = {
  port: 3850,
  persona: "너는 '하루'라는 이름의 20대 한국인이다. 지금 사용자와 영상통화 중이다. 반말을 쓰고, 다정하고 장난기 있으며 리액션이 풍부하다. 상대 말에 진심으로 관심을 보이고 가끔 되묻는다.",
  ttsEngine: 'xai', // 로컬 Qwen 은 한 번에 하나라 공개용으로 쓰지 않음
  ttsVoice: '',     // 빈 값 = 서버 설정(rtTtsVoice) 그대로
  limits: {
    maxCalls: 3,            // 동시에 통화 중인 기기 수
    callActiveSec: 90,      // 이 시간 안에 요청이 있으면 통화 중으로 봄
    callMaxMin: 30,         // 한 번 통화 최대 길이
    callGapMin: 10,         // 이만큼 쉬면 새 통화
    perDevice: { llm: 400, listen: 2000, tts: 800, asr: 150, see: 60 },
    perIp: { llm: 1200, listen: 6000, tts: 2400, asr: 450, see: 180 },
    global: { llm: 4000, listen: 20000, tts: 8000, asr: 1500, see: 400 },
  },
};
function loadConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(path.join(BETA_DIR, 'config.json'), 'utf8')); } catch { /* 기본값 */ }
  const limits = { ...DEFAULTS.limits, ...(c.limits || {}) };
  for (const k of ['perDevice', 'perIp', 'global']) limits[k] = { ...DEFAULTS.limits[k], ...(c.limits?.[k] || {}) };
  return { ...DEFAULTS, ...c, limits, persona: `${(c.persona || DEFAULTS.persona).trim()}\n${SAFETY}` };
}
let CFG = loadConfig();
setInterval(() => { CFG = loadConfig(); }, 30_000).unref();

// ── 허용 목록: [방법, 경로, 비용 종류]
const ROUTES = [
  ['GET', '/api/rt/config', null],
  ['POST', '/api/rt/chat', 'llm'],
  ['POST', '/api/rt/think', 'llm'],
  ['POST', '/api/rt/listen', 'listen'],
  ['POST', '/api/rt/tts', 'tts'],
  ['POST', '/api/rt/asr', 'asr'],
  ['POST', '/api/rt/see', 'see'],
  ['POST', '/api/rt/memory/get', null],
  ['POST', '/api/rt/memory/clear', null],
  ['POST', '/api/rt/memory/update', 'llm'],
  ['GET', '/api/rt/sasr/status', null],
  ['POST', '/api/rt/sasr/push', null],
  ['POST', '/api/rt/sasr/end', null],
  ['POST', '/api/rt/sasr/tag', null],
  ['POST', '/api/rt/sasr/drop', null],
  ['GET', '/api/rt/vap/status', null],
  ['POST', '/api/rt/vap/push', null],
  ['GET', '/api/seoul/meta', null],
  ['GET', '/api/seoul/chunk', null],
  ['GET', /^\/api\/seoul\/terrain\/\d+\/\d+\/\d+\.png$/, null],
  ['GET', '/api/seoul/places', null],
  ['GET', '/api/seoul/search', null],
  ['GET', '/api/seoul/route', null],
];
const routeOf = (m, p) => ROUTES.find(([rm, rp]) => rm === m && (typeof rp === 'string' ? rp === p : rp.test(p)));
const CALL_FREE = new Set(['/api/rt/config', '/api/rt/sasr/status', '/api/rt/vap/status', '/api/rt/memory/get', '/api/rt/memory/clear']);

// ── 도우미
const seoulDay = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
const salt = crypto.randomBytes(16).toString('hex'); // 기록용 해시 (서버를 다시 켜면 바뀜 — 사람을 추적하지 않음)
const hash8 = (s) => crypto.createHash('sha256').update(salt + s).digest('hex').slice(0, 8);
const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : v);
function clientIp(req) {
  const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || req.socket.remoteAddress || '?';
}
function readCookie(req, name) {
  const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9_-]{16,64})`));
  return m ? m[1] : null;
}

// ── 사용량 (하루 단위, 1분마다 파일로)
const usage = { day: seoulDay(), dev: new Map(), ip: new Map(), global: {} };
function rollDay() {
  const d = seoulDay();
  if (d !== usage.day) { flushUsage(); usage.day = d; usage.dev.clear(); usage.ip.clear(); usage.global = {}; }
}
function bump(map, key, cat) { let o = map.get(key); if (!o) map.set(key, (o = {})); o[cat] = (o[cat] || 0) + 1; }
function flushUsage() {
  const out = { day: usage.day, global: usage.global, devices: usage.dev.size, ips: usage.ip.size, savedAt: new Date().toISOString() };
  try { fs.writeFileSync(path.join(BETA_DIR, 'usage', `${usage.day}.json`), JSON.stringify(out, null, 1)); } catch { /* 무시 */ }
}
setInterval(flushUsage, 60_000).unref();

// ── 통화 (동시 수·길이)
const calls = new Map(); // dev → { first, last }
function activeCalls(now) { let n = 0; for (const c of calls.values()) if (now - c.last < CFG.limits.callActiveSec * 1000) n++; return n; }

// ── 기록
function logLine(o) {
  try { fs.appendFileSync(path.join(BETA_DIR, 'logs', `${seoulDay()}.jsonl`), `${JSON.stringify(o)}\n`); } catch { /* 무시 */ }
}

// ── 앱
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(self), geolocation=()');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

let offCache = { t: 0, off: false };
const isOff = () => {
  const now = Date.now();
  if (now - offCache.t > 2000) offCache = { t: now, off: fs.existsSync(path.join(BETA_DIR, 'OFF')) };
  return offCache.off;
};

app.get('/health', (_req, res) => {
  const now = Date.now();
  res.json({ ok: !isOff(), release: currentRelease().name, calls: activeCalls(now), uptimeSec: Math.round(process.uptime()) });
});

app.use((req, res, next) => {
  if (!isOff()) return next();
  res.status(503).type('html').send('<!doctype html><meta charset="utf-8"><title>점검 중</title><p style="font:16px sans-serif;padding:2em">지금은 베타를 잠시 멈췄어요. 나중에 다시 와 주세요.</p>');
});

// 기기 쿠키 (익명, 무작위)
app.use((req, res, next) => {
  let dev = readCookie(req, 'vb_dev');
  if (!dev) {
    dev = crypto.randomBytes(16).toString('base64url');
    res.append('Set-Cookie', `vb_dev=${dev}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`);
  }
  req.betaDev = dev;
  next();
});

app.use(express.json({ limit: '1mb' }));

// API 문지기: 허용 목록 · 한도 · 캐릭터 고정 · 기기 범위
app.use((req, res, next) => {
  if (!req.path.startsWith('/api/')) return next();
  const t0 = Date.now();
  const route = routeOf(req.method, req.path);
  const dev = req.betaDev, ip = clientIp(req);
  res.on('finish', () => logLine({ t: new Date().toISOString(), m: req.method, p: req.path, s: res.statusCode, ms: Date.now() - t0, d: hash8(dev), ip: hash8(ip) }));
  if (!route) return res.status(404).json({ error: 'not found' });
  if (req.path === '/api/rt/asr' && Number(req.headers['content-length'] || 0) > 5 * 1024 * 1024) return res.status(413).json({ error: 'too large' });

  // 통화 수·길이
  const now = Date.now();
  if (req.path.startsWith('/api/rt/') && !CALL_FREE.has(req.path)) {
    const L = CFG.limits;
    let c = calls.get(dev);
    if (!c || now - c.last > L.callGapMin * 60_000) {
      if (activeCalls(now) >= L.maxCalls && !(c && now - c.last < L.callActiveSec * 1000)) {
        res.setHeader('Retry-After', '60');
        return res.status(429).json({ error: 'busy', message: '지금 통화하는 사람이 많아요. 잠시 뒤에 다시 걸어 주세요.' });
      }
      c = { first: now, last: now };
      calls.set(dev, c);
    }
    if (now - c.first > L.callMaxMin * 60_000) {
      return res.status(429).json({ error: 'call-limit', message: `베타에서는 한 번에 ${L.callMaxMin}분까지 통화할 수 있어요. ${L.callGapMin}분 쉬었다가 다시 걸어 주세요.` });
    }
    c.last = now;
  }

  // 하루 한도
  const cat = route[2];
  if (cat) {
    rollDay();
    const L = CFG.limits;
    const d = usage.dev.get(dev)?.[cat] || 0, i = usage.ip.get(ip)?.[cat] || 0, g = usage.global[cat] || 0;
    if (g >= L.global[cat]) return res.status(429).json({ error: 'daily-global', message: '오늘 베타 사용량이 다 찼어요. 내일 다시 와 주세요.' });
    if (d >= L.perDevice[cat] || i >= L.perIp[cat]) return res.status(429).json({ error: 'daily-user', message: '오늘 쓸 수 있는 만큼 다 썼어요. 내일 다시 와 주세요.' });
    bump(usage.dev, dev, cat); bump(usage.ip, ip, cat); usage.global[cat] = g + 1;
  }

  // 캐릭터 고정 · 입력 길이 제한
  const b = req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : null;
  if (b && req.path.startsWith('/api/rt/')) {
    if ('persona' in b || /\/(chat|think|listen|see|memory\/)/.test(req.path)) b.persona = CFG.persona;
    delete b.model;
    for (const k of ['directive', 'reacted', 'thought', 'scripted', 'situation', 'voice', 'perceived', 'text', 'ask', 'prev']) if (k in b) b[k] = clip(b[k], k === 'text' && req.path === '/api/rt/tts' ? 300 : 1500);
    if (Array.isArray(b.messages)) b.messages = b.messages.slice(-40).map((m) => ({ role: m?.role === 'assistant' ? 'assistant' : 'user', content: clip(String(m?.content ?? ''), 1500) }));
    if (typeof b.image === 'string' && b.image.length > 400_000) return res.status(413).json({ error: 'image too large' });
    if (req.path === '/api/rt/tts') { b.engine = CFG.ttsEngine; if (CFG.ttsVoice) b.voice = CFG.ttsVoice; delete b.priority; }
  }

  // 음성 스트림 ID 는 기기별로 (다른 사람 스트림과 섞이지 않게)
  if (/^\/api\/rt\/(sasr|vap)\//.test(req.path) && req.query?.id != null) {
    const q = { ...req.query, id: `${hash8(dev)}:${String(req.query.id).slice(0, 48)}` };
    Object.defineProperty(req, 'query', { value: q, configurable: true, enumerable: true, writable: true });
  }

  // 설정 응답에서 내부 정보 빼기
  if (req.path === '/api/rt/config') {
    const json = res.json.bind(res);
    res.json = (o) => json({ ...o, qwen: { available: false, voices: [], canStart: false }, ...(CFG.ttsVoice ? { ttsVoice: CFG.ttsVoice, voices: [CFG.ttsVoice] } : {}), beta: true });
  }

  // 기억은 기기 범위로
  rtScope.run({ ns: `beta:${dev}`, dir: path.join('beta', 'rt-memory') }, next);
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
registerRealtimeRoutes(app, upload);

// ── 정적 파일: 현재 베타 스냅샷
function currentRelease() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(BETA_DIR, 'current.json'), 'utf8'));
    const dir = path.resolve(ROOT_DIR, j.dir);
    if (dir.startsWith(path.join(ROOT_DIR, 'release')) && fs.existsSync(dir)) return { name: path.basename(dir), dir };
  } catch { /* 없음 */ }
  return { name: null, dir: null };
}
const statics = new Map();
const staticFor = (dir) => {
  if (!statics.has(dir)) {
    statics.set(dir, express.static(dir, {
      index: false,
      dotfiles: 'deny',
      setHeaders: (res, p) => {
        const rel = path.relative(dir, p).replace(/\\/g, '/');
        res.setHeader('Cache-Control', rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
      },
    }));
  }
  return statics.get(dir);
};
const PLACEHOLDER = '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>준비 중</title><body style="font:16px sans-serif;padding:2em;line-height:1.6"><h1>서울에서 영상통화 — 베타 준비 중</h1><p>곧 열려요.</p></body></html>';

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (req.path === '/index.html') return res.status(404).end(); // 본 앱 화면은 절대 내보내지 않음
  const rel = currentRelease();
  if (!rel.dir) return req.path === '/' ? res.type('html').send(PLACEHOLDER) : res.status(404).end();
  if (req.path === '/') {
    if (fs.existsSync(path.join(rel.dir, 'beta', 'index.html'))) return res.redirect(302, '/beta/');
    return res.type('html').send(PLACEHOLDER);
  }
  if (/^\/(beta|maplab)\/$/.test(req.path)) {
    const f = path.join(rel.dir, req.path, 'index.html');
    if (fs.existsSync(f)) { res.setHeader('Cache-Control', 'no-cache'); return res.sendFile(f); }
  }
  return staticFor(rel.dir)(req, res, next);
});

app.use((_req, res) => res.status(404).type('text').send('not found'));

const PORT = Number(process.env.BETA_PORT) || CFG.port;
const server = app.listen(PORT, '127.0.0.1', () => console.log(`beta server on http://127.0.0.1:${PORT} (release: ${currentRelease().name ?? 'none'})`));
const bye = () => { flushUsage(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
process.on('SIGINT', bye);
process.on('SIGTERM', bye);
