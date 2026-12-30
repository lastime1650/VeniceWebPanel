// 모션 라이브러리 (실행 시): 변환해 둔 수천 개 클립(public/motions/lib/*.bin)과 목록(catalog.json)
//  · 클립은 필요할 때만 받아 둠 (한 번 받으면 캐시)
//  · 좌우 반전: 폰을 든 손으로 하는 한 손 동작은 거울처럼 뒤집어 반대 손으로
//  · 이름 찾기: 캐릭터 LLM이 쓴 한국어 이름("물 마시기", "살사 춤")을 가장 가까운 동작으로
import * as THREE from 'three';

export interface ClipHeader {
  v: number; fps: number; frames: number; bones: string[];
  loop?: boolean; cycle?: boolean; speed?: number; vel?: [number, number]; stance?: number[]; hipH: number;
  travel?: number; low?: number; hands?: 'none' | 'left' | 'right' | 'both';
  /** 주기 클립의 걸음 종류 (walk·back·side·run·backrun·siderun) — 옆걸음은 모두 왼쪽으로 가게 변환됨 */
  gait?: string;
}
export interface LibClip { file: string; h: ClipHeader; root: Float32Array; q: Int16Array; dur: number }
/** 목록의 동작 하나 (같은 동작의 여러 테이크 = clips) */
export interface ActionEntry {
  ko: string; al: string[]; en: string; cat: string; clips: string[];
  kind: 'action' | 'gait' | 'idle'; style?: string; full?: boolean;
  /** 100STYLE 걸음걸이: walk/back/side/run/backrun/siderun/idle → 클립 */
  gaits?: Record<string, string>;
}
export interface Catalog { entries: ActionEntry[]; clips: Record<string, [number, number, string, number, number]> } // [길이, 반복, 손, 이동거리, 낮춤]

const LR = (b: string) => (b.startsWith('left') ? 'right' + b.slice(4) : b.startsWith('right') ? 'left' + b.slice(5) : b);

let catalogP: Promise<Catalog> | null = null;
export function loadCatalog() {
  if (!catalogP) catalogP = fetch('/motions/lib/catalog.json').then((r) => { if (!r.ok) throw new Error(`catalog ${r.status}`); return r.json(); });
  catalogP.catch(() => window.setTimeout(() => { catalogP = null; }, 15000));
  return catalogP;
}

const cache = new Map<string, Promise<LibClip>>();
export function loadLibClip(file0: string) {
  const file = file0.endsWith('.bin') ? file0 : `${file0}.bin`;
  let p = cache.get(file);
  if (!p) {
    p = fetch(`/motions/lib/${file}`).then((r) => { if (!r.ok) throw new Error(`clip ${file} ${r.status}`); return r.arrayBuffer(); }).then((buf) => {
      const len = new DataView(buf).getUint32(0, true);
      const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as ClipHeader;
      const off = 4 + len;
      const root = new Float32Array(buf, off, h.frames * 4);
      const q = new Int16Array(buf, off + h.frames * 16, h.frames * h.bones.length * 4);
      return { file, h, root, q, dur: h.frames / h.fps };
    });
    cache.set(file, p);
    const mine = p;
    mine.catch(() => window.setTimeout(() => { if (cache.get(file) === mine) cache.delete(file); }, 15000));
    if (cache.size > 160) cache.delete(cache.keys().next().value!); // 오래된 것부터 버림
  }
  return p;
}

const qa = new THREE.Quaternion();
const cr = (p0: number, p1: number, p2: number, p3: number, u: number) =>
  0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u);
/**
 * 네 키프레임 사이를 Catmull-Rom 곡선으로 (out에 씀). 모션캡처는 30fps라 그냥 선형 보간하면 화면(60~120fps)에서
 * 키프레임마다 속도가 툭툭 바뀌어 미세하게 덜컥거림 → 속도까지 이어지는 곡선으로. 네 회전은 같은 반구로 맞춘 뒤 성분별 보간·정규화
 */
export function quatCR(arr: ArrayLike<number>, o0: number, o1: number, o2: number, o3: number, u: number, scale: number, out: THREE.Quaternion) {
  const s1 = 1;
  const d = (o: number) => (arr[o] * arr[o1] + arr[o + 1] * arr[o1 + 1] + arr[o + 2] * arr[o1 + 2] + arr[o + 3] * arr[o1 + 3] < 0 ? -1 : 1);
  const s0 = d(o0), s2 = d(o2), s3 = d(o3);
  out.set(
    cr(arr[o0] * s0, arr[o1] * s1, arr[o2] * s2, arr[o3] * s3, u) * scale,
    cr(arr[o0 + 1] * s0, arr[o1 + 1] * s1, arr[o2 + 1] * s2, arr[o3 + 1] * s3, u) * scale,
    cr(arr[o0 + 2] * s0, arr[o1 + 2] * s1, arr[o2 + 2] * s2, arr[o3 + 2] * s3, u) * scale,
    cr(arr[o0 + 3] * s0, arr[o1 + 3] * s1, arr[o2 + 3] * s2, arr[o3 + 3] * s3, u) * scale,
  ).normalize();
  return out;
}
/**
 * 시각 t(초)의 자세: 뼈별 국소 회전을 out에, 루트(바닥 위 위치·엉덩이 높이·방향)를 돌려줌
 * mirror: 좌우 반전 (왼쪽↔오른쪽 뼈, 회전의 y·z 부호, 루트 x·방향 부호)
 */
export function sampleLib(c: LibClip, t: number, mirror: boolean, out: Map<string, THREE.Quaternion>) {
  const n = c.h.frames, B = c.h.bones.length;
  const loop = !!(c.h.loop || c.h.cycle);
  let f = t * c.h.fps;
  if (loop) f = ((f % n) + n) % n; else f = Math.min(n - 1, Math.max(0, f));
  const i0 = Math.floor(f), u = f - i0;
  const at = (i: number) => (loop ? ((i % n) + n) % n : Math.min(n - 1, Math.max(0, i)));
  const im = at(i0 - 1), i1 = at(i0 + 1), i2 = at(i0 + 2);
  const S = 1 / 32767;
  for (let b = 0; b < B; b++) {
    quatCR(c.q, (im * B + b) * 4, (i0 * B + b) * 4, (i1 * B + b) * 4, (i2 * B + b) * 4, u, S, qa);
    let name = c.h.bones[b];
    if (mirror) { name = LR(name); qa.set(qa.x, -qa.y, -qa.z, qa.w); }
    let q = out.get(name);
    if (!q) { q = new THREE.Quaternion(); out.set(name, q); }
    q.copy(qa);
  }
  const r = c.root;
  // 루트도 곡선으로 — 단, 반복 클립이 처음으로 되돌아가는 구간(이동 거리가 되감김)은 선형
  const mono = im <= i0 && i0 <= i1 && i1 <= i2;
  const v = (k: number) => (mono && k !== 3 ? cr(r[im * 4 + k], r[i0 * 4 + k], r[i1 * 4 + k], r[i2 * 4 + k], u) : r[i0 * 4 + k] + (r[i1 * 4 + k] - r[i0 * 4 + k]) * u);
  return { x: mirror ? -v(0) : v(0), z: v(1), h: v(2), yaw: mirror ? -v(3) : v(3) };
}

// ── 이름 찾기
// 낱말마다 조사·어미를 떼고 정리: "물을 마셔봐" → [물, 마시], "물 마시기" → [물, 마시], "요가 해봐" → [요가]
//  · 분명한 조사(을·를·은·는·에서…)는 늘 떼고, 명사 끝과 헷갈리는 한 글자 조사(이·가·도·로·과…)는 세 글자 이상일 때만 (요가·사과·지도 보호)
//  · 마지막 낱말의 어미를 최대 두 번 떼고(뛰어봐 → 뛰), 활용형을 줄기로(마셔 → 마시, 춰 → 추, 던져 → 던지)
//  · "하기"·"해봐"처럼 어미를 떼면 아무것도 안 남는 가벼운 동사와 "좀·한번" 같은 말은 버림
const JOSA_SURE = /(으로|에서|에게|까지|부터|처럼|이랑|랑|을|를|은|는)$/;
const JOSA_SHORT = /(이|가|에|로|와|과|도|의)$/;
const EOMI = /(하면서|하며|해서|해줘|해봐|해볼래|해볼게|해보자|할게|하기|하는|한다|하다|볼래|볼까|보자|줄래|으며|면서|며|봐|줘|고|기|다|해|어|아)$/;
const STEM: [RegExp, string][] = [[/셔$/, '시'], [/춰$/, '추'], [/져$/, '지'], [/려$/, '리'], [/쳐$/, '치'], [/해$/, '하'], [/와$/, '오'], [/워$/, '우']];
const STOP = new Set(['좀', '한번', '한', '번', '같이', '그냥', '막', '살짝', '다시', '나', '너', '우리', '해', '하', '것', '듯']);
function words(s: string) {
  const ws = s.toLowerCase().replace(/\[\[|\]\]|[()\[\].,!?~'"·…-]/g, ' ').split(/\s+/).filter(Boolean);
  const out: string[] = [];
  ws.forEach((w, i) => {
    let x = w.replace(JOSA_SURE, '') || w;
    if (x.length >= 3) x = x.replace(JOSA_SHORT, '');
    if (i === ws.length - 1) {
      for (let k = 0; k < 2; k++) { const y = x.replace(EOMI, ''); if (y === x) break; x = y; }
      for (const [re, to] of STEM) if (re.test(x)) { x = x.replace(re, to); break; }
    }
    if (x && !STOP.has(x)) out.push(x);
  });
  return out;
}
const bigrams = (s: string) => { const out = new Set<string>(); for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2)); if (s.length === 1) out.add(s); return out; };
/** b의 낱말들이 a 안에 연속으로 그대로 들어 있나 */
const wordRun = (a: string[], b: string[]) => { for (let i = 0; i + b.length <= a.length; i++) if (b.every((w, k) => a[i + k] === w)) return true; return false; };
function score(qw: string[], q: string, nw: string[]) {
  const n = nw.join('');
  if (!n) return 0;
  if (n === q) return 10;
  // 포함: 낱말 경계가 맞거나 세 글자 이상 겹칠 때만 ("박수 치기" ⊄ "수 치기")
  if (n.length >= 2 && q.includes(n) && (wordRun(qw, nw) || n.length >= 3)) return 4 + n.length / q.length * 4;
  if (q.length >= 2 && n.includes(q) && (wordRun(nw, qw) || q.length >= 3)) return 3 + q.length / n.length * 4;
  // 한 글자 이름("춤", "절")은 낱말 단위로: "살사 춤"의 '춤'은 맞고, "춤추기"처럼 낱말 머리에 오면 조금 낮게
  if (q.length === 1) {
    if (nw.includes(q)) return 4.6 - nw.length * 0.15;
    if (nw.some((w) => w.startsWith(q))) return 4.2 - nw.length * 0.15;
  }
  const qb = bigrams(q), nb = bigrams(n);
  let inter = 0; for (const g of qb) if (nb.has(g)) inter++;
  return (2 * inter) / (qb.size + nb.size) * 5;
}
export interface ActionHit { e: ActionEntry; score: number; /** 여러 동작을 이어 찍은 촬영에서 몇 번째 동작인지 [i, 전체] */ part?: [number, number]; name: string }
/**
 * 질의와 가장 비슷한 동작 (점수가 낮으면 null)
 * vary: 거의 같은 점수의 후보가 여럿이면 그중 아무거나 ("춤"이면 매번 다른 춤) — 정확히 맞는 이름이 있으면 그것
 */
export function findAction(cat: Catalog, query: string, opts: { kinds?: ActionEntry['kind'][]; min?: number; vary?: boolean } = {}): ActionHit | null {
  const qw = words(query), q = qw.join('');
  if (!q) return null;
  let best: ActionHit | null = null;
  const all: ActionHit[] = [];
  for (const e of cat.entries) {
    if (opts.kinds && !opts.kinds.includes(e.kind)) continue;
    const chain = e.ko.includes(',');
    // 여러 동작을 이어 찍은 촬영(이름에 쉼표): 이름 전체로는 단일 동작보다 크게 뒤로,
    // 첫 동작(예: "팔 벌려 뛰기, 조깅, 스쿼트"의 '팔 벌려 뛰기')과 맞으면 앞부분만 재생 — 촬영 시작이 첫 동작인 것은 확실하지만
    // 그 뒤 동작들의 위치는 길이를 고르게 나눠 짐작할 수밖에 없어 틀리기 쉬움(실험: '스쿼트' 자리에 걷기·돌기) → 첫 동작만
    const bonus = Math.min(e.clips.length, 10) * 0.01;
    const names = [e.ko, ...e.al, e.en];
    for (let k = 0; k < names.length; k++) {
      const s = score(qw, q, words(names[k])) - (k > 0 ? 0.5 : 0) - (chain ? 3 : 0) + bonus;
      if (!best || s > best.score) best = { e, score: s, name: e.ko };
      if (opts.vary) all.push({ e, score: s, name: e.ko });
    }
    if (chain) {
      const parts = e.ko.split(',').map((x) => x.trim()).filter(Boolean);
      if (parts.length > 1) {
        const s = score(qw, q, words(parts[0])) - 1.2 + bonus;
        if (!best || s > best.score) best = { e, score: s, part: [0, parts.length], name: parts[0] };
      }
    }
  }
  if (!best || best.score < (opts.min ?? 2.6)) return null;
  if (opts.vary && best.score < 9.9) {
    const top = best.score;
    const near = new Map<ActionEntry, ActionHit>();
    for (const h of all) if (h.score >= top - 0.3 && !near.has(h.e)) near.set(h.e, h);
    const list = [...near.values()];
    if (list.length > 1) return list[Math.floor(Math.random() * list.length)];
  }
  return best;
}
