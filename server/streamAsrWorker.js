// 로컬 스트리밍 음성 인식 작업 스레드 (VRM Full-Duplex).
//  · sherpa-onnx 스트리밍 Zipformer(한국어) — 들어오는 소리를 0.1~0.2초 단위로 받아 바로바로 받아쓴다
//  · 본 서버의 이벤트 루프를 막지 않도록 별도 스레드에서 디코딩
//  · 발화 하나 = 스트림 하나 (id). 사용자가 멈칫했다 이어 말해도 같은 스트림에 계속 넣는다
import { parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const RATE = 16000;
const FRAME_SEC = 0.04; // 모델 출력 프레임 (4배 서브샘플링 후 40ms)
const TAIL_PAD = 0.64; // 마무리할 때 덧붙이는 무음 (chunk-16 × 40ms)

let rec = null;
/** 소리 분류 (CED, AudioSet 527종): 사용자 목소리에 섞인 웃음·한숨·기침, 상대 쪽 주변 소리 — 모델이 있으면 */
let tagger = null;
const TAG_WIN = RATE * 2.5; // 분류할 길이 (최근 2.5초)
const TAG_EVERY = RATE; // 말하는 중엔 1초마다
const streams = new Map(); // id → { s, fed, at }

function pick(dir, re) {
  const f = fs.readdirSync(dir).filter((n) => re.test(n)).sort();
  // int8이 있으면 int8 (속도 1.8배, 정확도 거의 같음)
  return f.find((n) => /int8/.test(n)) || f[0];
}

function load() {
  const t0 = Date.now();
  const sherpa = require('sherpa-onnx-node');
  const dir = workerData.modelDir;
  // 받아쓰기 모델과 소리 분류 모델은 따로 — 하나만 있어도 그 기능은 동작
  let enc = null;
  if (dir) {
  enc = pick(dir, /^encoder.*\.onnx$/);
  const dec = pick(dir, /^decoder.*\.onnx$/), join = pick(dir, /^joiner.*\.onnx$/);
  if (!enc || !dec || !join || !fs.existsSync(path.join(dir, 'tokens.txt'))) throw new Error(`모델 파일이 없음: ${dir}`);
  rec = new sherpa.OnlineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: path.join(dir, enc), decoder: path.join(dir, dec), joiner: path.join(dir, join) },
      tokens: path.join(dir, 'tokens.txt'),
      numThreads: workerData.threads || 2,
      provider: 'cpu',
      debug: 0,
    },
    decodingMethod: 'greedy_search',
    enableEndpoint: false, // 말 끝 판단은 클라이언트(턴 관리자)가 억양·뜻까지 보고 한다
  });
  // 첫 디코딩은 느리므로 미리 한 번 (무음 1초)
  const s = rec.createStream();
  s.acceptWaveform({ samples: new Float32Array(RATE), sampleRate: RATE });
  while (rec.isReady(s)) rec.decode(s);
  }
  // 소리 분류 모델 (없어도 받아쓰기는 그대로)
  let tagModel = null;
  try {
    const td = workerData.tagDir;
    if (td && fs.existsSync(path.join(td, 'class_labels_indices.csv'))) {
      const m = pick(td, /^model.*.onnx$/);
      if (m) {
        tagger = new sherpa.AudioTagging({ model: { ced: path.join(td, m), numThreads: 1, debug: false }, labels: path.join(td, 'class_labels_indices.csv'), topK: 10 });
        tagModel = path.basename(td);
      }
    }
  } catch { tagger = null; }
  if (!rec && !tagger) throw new Error('받아쓰기·소리 분류 모델이 모두 없음');
  return { loadMs: Date.now() - t0, model: rec ? path.basename(dir) : null, encoder: enc, tagModel };
}

function result(e) {
  const r = rec.getResult(e.s);
  const text = (r.text || '').replace(/\s+/g, ' ').trim();
  // 토큰 평균 확률(기하평균) — 낮으면 잘못 들었을 가능성 (클라우드 받아쓰기로 다시 확인)
  let lp = 0, n = 0;
  (r.tokens || []).forEach((t, i) => { if (t.trim() && r.ys_probs?.[i] != null) { lp += r.ys_probs[i]; n++; } });
  const ts = r.timestamps || [];
  return {
    text,
    conf: n ? +Math.exp(lp / n).toFixed(3) : 0,
    // 마지막 글자 이후 이미 디코딩된 무음 길이(초): 이 값이 충분하면 마지막 단어까지 다 받아쓴 것
    tail: +((r.num_trailing_blanks || 0) * FRAME_SEC).toFixed(2),
    lastAt: ts.length ? +ts[ts.length - 1].toFixed(2) : null,
    audio: +(e.fed / RATE).toFixed(2),
  };
}

function toFloat(pcm) {
  const i16 = new Int16Array(pcm);
  const f = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) f[i] = i16[i] / 32768;
  return f;
}

/** 소리 분류 한 번 → [{name, prob}] (확률 0.12 이상) */
function tag(samples) {
  if (!tagger || samples.length < RATE * 0.4) return [];
  const st = tagger.createStream();
  st.acceptWaveform({ samples, sampleRate: RATE });
  return tagger.compute(st).filter((x) => x.prob >= 0.12).map((x) => ({ name: x.name, prob: +x.prob.toFixed(2) }));
}

function feed(e, pcm) {
  if (pcm && pcm.byteLength >= 2) {
    const f = toFloat(pcm);
    e.s.acceptWaveform({ samples: f, sampleRate: RATE });
    e.fed += f.length;
    // 최근 소리 (분류용) — 실제 소리만 (멈춤 때 덧붙인 무음은 넣지 않음)
    if (tagger) {
      const keep = e.recent.length + f.length > TAG_WIN ? e.recent.subarray(e.recent.length + f.length - TAG_WIN) : e.recent;
      const nr = new Float32Array(keep.length + f.length);
      nr.set(keep); nr.set(f, keep.length);
      e.recent = nr;
      e.sinceTag += f.length;
      // 말하는 중 1초마다 최근 2.5초를 분류 → 이번 발화에서 들린 웃음·한숨 등 (최대 확률로 모음)
      if (e.sinceTag >= TAG_EVERY && e.recent.length >= RATE * 0.8) {
        e.sinceTag = 0;
        for (const x of tag(e.recent)) e.tags[x.name] = Math.max(e.tags[x.name] || 0, x.prob);
      }
    }
  }
  while (rec.isReady(e.s)) rec.decode(e.s);
}

function handle(m) {
  const t0 = performance.now();
  if (m.op === 'push' || m.op === 'end') {
    if (!rec) throw new Error('stream asr model missing');
    let e = streams.get(m.id);
    if (!e) {
      if (m.seq > 0) throw new Error('unknown stream'); // 서버 재시작 등으로 앞부분을 잃음 → 클라이언트가 클라우드로
      e = { s: rec.createStream(), fed: 0, at: 0, recent: new Float32Array(0), sinceTag: 0, tags: {} };
      streams.set(m.id, e);
    }
    e.at = Date.now();
    feed(e, m.pcm);
    // 멈춤 시작: 무음을 미리 넣어 마지막 단어를 바로 꺼냄 (실제 시간을 기다리지 않음). 이어 말해도 무음이 조금 길어질 뿐
    // 멈춤 시작: 아직 분류 안 한 마지막 부분도 분류 (말끝의 웃음·한숨)
    if (m.pad > 0 && tagger && e.sinceTag > RATE * 0.3) { e.sinceTag = 0; for (const x of tag(e.recent)) e.tags[x.name] = Math.max(e.tags[x.name] || 0, x.prob); }
    if (m.pad > 0) {
      const n = Math.round(RATE * Math.min(1, m.pad));
      e.s.acceptWaveform({ samples: new Float32Array(n), sampleRate: RATE });
      e.fed += n;
      while (rec.isReady(e.s)) rec.decode(e.s);
    }
    if (m.op === 'end') {
      e.s.acceptWaveform({ samples: new Float32Array(Math.round(RATE * TAIL_PAD)), sampleRate: RATE });
      e.s.inputFinished();
      while (rec.isReady(e.s)) rec.decode(e.s);
      const r = result(e);
      streams.delete(m.id);
      return { ...r, final: true, ms: +(performance.now() - t0).toFixed(1) };
    }
    return { ...result(e), tags: e.tags, ms: +(performance.now() - t0).toFixed(1) };
  }
  // 따로 보낸 짧은 소리 분류 (사용자가 말하지 않을 때 주변 소리)
  if (m.op === 'tag') return { events: m.pcm ? tag(toFloat(m.pcm)) : [], ms: +(performance.now() - t0).toFixed(1) };
  if (m.op === 'drop') { streams.delete(m.id); return { ok: true }; }
  if (m.op === 'stats') return { streams: streams.size };
  throw new Error(`unknown op ${m.op}`);
}

try {
  const info = load();
  parentPort.postMessage({ type: 'ready', ...info });
} catch (err) {
  parentPort.postMessage({ type: 'error', error: err.message });
}

parentPort.on('message', (m) => {
  if (!rec && !tagger) { parentPort.postMessage({ req: m.req, error: 'not ready' }); return; }
  try {
    parentPort.postMessage({ req: m.req, ...handle(m) });
  } catch (err) {
    parentPort.postMessage({ req: m.req, error: err.message });
  }
});

// 버려진 스트림 정리 (페이지가 닫히거나 연결이 끊긴 경우)
setInterval(() => {
  const now = Date.now();
  for (const [id, e] of streams) if (now - e.at > 30000) streams.delete(id);
}, 10000).unref();
