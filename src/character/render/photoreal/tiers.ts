// 화질 사다리 + 자동 측정 + 30 fps 고정 (사용자 결정 2026-12-10: "데스크탑은 최대, 폰은 몇 개만 빼고, 처음 읽을 때 측정해 30 fps 고정")
//  사다리: 0 = 최대 (데스크탑 시작), 아래로 갈수록 하나씩 뺌 — 덜 아까운 것부터 (순서 고정, 문서화)
//   0 최대: DPR 2 · MSAA 4 · PCSS · GTAO 16 표본 · 그림자 4096 매 프레임 · 렌즈 · 반사 탐침 · 시네마 누적
//   1 − 반사 탐침·시네마, GTAO 법선을 깊이에서 (장면 한 번 덜)
//   2 − 그림자 지도를 두 프레임에 한 번 (움직이는 차 그림자만 한 프레임 늦음)
//   3 − MSAA → FXAA          4 − 그림자 2048
//   5 − PCSS → PCF, GTAO 8 표본·반 해상도, 나무 모양 변형(_v1/_v2) → 기본 모양, 빛번짐 (폰 시작; 나무는 읽을 때 정해짐 — initialQuality())
//   6 − DPR 1.5      7 − DPR 1.25      8 − GTAO 끔      9 − DPR 1, 렌즈 끔
//  PR_V2 (아래, 기본 꺼짐): 2026-12-10 저녁 묶음 — L0 GTAO 깊이 = aoSolid, 조정기 새 길 (index.ts 의 그림자 캐시·합치기 등도 같은 스위치)
//  순서 근거 (2026-12-10, AMD 내장 GPU, 사용자 자리 1605×702, scripts/render/pr-gpuprof.mjs): 이 기기는 그리기 호출 수(본 ~1940 + 그림자 ~720)에 CPU 가 묶임.
//   그림자 격프레임 CPU 40~48 → 27 ms · MSAA 4 끔 GPU −8 ms · 그림자 4096→2048 GPU −9 ms · GTAO ~2.6 ms · 렌즈 ~0.5 ms
//   → 보기에 덜 아깝고 비싼 것(그림자 갱신 빈도·MSAA·그림자 해상도)을 먼저, 흐린 날 대비를 만드는 GTAO·사진 렌즈는 끝까지
//   (예전 순서는 MSAA·그림자 4096 을 L7·L5 까지 지켜 이 기기에서 L9 = GTAO·렌즈 없는 그림으로 내려앉음)
//  측정: 장면이 다 읽힌 뒤 시작 칸부터 칸마다 ~2.5 초 (앞 0.6 초 버림), 평균 ≥ 34 fps 이고 95% 프레임 ≤ 40 ms 인 가장 높은 칸
//  실행: 30 fps 로 그리기 (33.3 ms 마다), 3 초 평균 < 27 → 한 칸 내림, 30 초 안정마다 한 칸 올려 3 초 시험 (실패하면 기다림 두 배)
//  결과는 기기·화면 크기마다 localStorage 'rt.pr.level.<gpu>|<w>x<h>' — 다시 재기: Governor.rebench()
export type PrTier = 'high' | 'normal' | 'phone';
export function defaultTier(): PrTier {
  const q = new URLSearchParams(location.search).get('pr') ?? localStorage.getItem('rt.pr.tier');
  if (q === 'high' || q === 'normal' || q === 'phone') return q;
  return /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || matchMedia('(pointer: coarse)').matches ? 'phone' : 'high';
}

/** 렌더 세션 2026-12-10 저녁 묶음: 그림자 정적 캐시 · 정적 그리기 합치기 · 빈 InstancedMesh 숨김 · GTAO 먼 물체 빼기 · L0 aoSolid · 화면 측광 자동 노출 ·
 *  잎 깊이 선그리기 · 조정기 새 길 (바닥까지 내리고 머묾, 측정 끝물 다시 재기). 관문 전이라 기본 꺼짐 (조정자 2026-12-10: 관문 안 거친 것은 기본 경로에 넣지 말 것).
 *  켜기: 주소에 ?prv2=1 (끄기 ?prv2=0) 또는 localStorage 'rt.pr.v2' = '1'. 관문을 통과하면 기본을 true 로 */
export const PR_V2: boolean = (() => {
  try { const q = new URLSearchParams(location.search).get('prv2'); if (q != null) return q === '1'; return localStorage.getItem('rt.pr.v2') === '1'; } catch { return false; }
})();
export interface QualityLevel { dpr: number; samples: number; pcss: boolean; ao: boolean; aoSamples: number; aoScale: number; shadow: number; lens: boolean; probes: boolean; cinema: boolean; treeVariants: boolean; aoFromDepth: boolean; aoSolid: boolean; shadowEvery: number; fxaa: boolean; glare: boolean }
const L0: QualityLevel = { dpr: 2, samples: 4, pcss: true, ao: true, aoSamples: 16, aoScale: 1, shadow: 4096, lens: true, probes: true, cinema: true, treeVariants: true, aoFromDepth: false, aoSolid: PR_V2, shadowEvery: 1, fxaa: false, glare: true };
// L0 의 GTAO 깊이: 법선 판(장면 전체를 법선 재질로 다시 그림, 수관 속 가림이 커서 깊이 법선보다 p12 잎 ΔE 4.3 나음 — 조정자 2026-12-10) 대신
//  aoSolid = 본 깊이 + 알파 시험 물체를 꽉 찬 깊이로 (aoSolid.ts, 그리기 ~300 번 깊이만). 관문 같은 페이지 A/B (ns/np, 2026-12-10): ▲ 없음, p12 잎 7.5 = 7.5,
//  p25 잎 5.7→5.0, p2 잎 +0.7, FLIP ±0.002 / 비용 (사용자 자리, 같은 페이지 3 번씩) GPU 33.6→28.8 ms, CPU 35.7→26.2 ms. PR_V2 일 때만 (조정자 관문 대기)
//  L1 부터는 본 그리기 깊이에서 법선 (aoFromDepth)
const L1: QualityLevel = { ...L0, aoFromDepth: true, probes: false, cinema: false };
const L2: QualityLevel = { ...L1, shadowEvery: 2 };
const L3: QualityLevel = { ...L2, samples: 0, fxaa: true };
const L4: QualityLevel = { ...L3, shadow: 2048 };
const L5: QualityLevel = { ...L4, pcss: false, aoSamples: 8, aoScale: 0.5, treeVariants: false, glare: false };   // 빛번짐(glare.ts)은 폰 칸부터 끔
export const QUALITY_LADDER: QualityLevel[] = [
  L0, L1, L2, L3, L4, L5,
  { ...L5, dpr: 1.5 },
  { ...L5, dpr: 1.25 },
  { ...L5, dpr: 1.25, ao: false },
  { ...L5, dpr: 1, ao: false, lens: false },
];
export const PHONE_START = 5;
const LAST = 'rt.pr.level3.last';   // 사다리 순서를 바꾼 2026-12-10 에 이름을 올림 (예전 값 = 잘못 저장된 L9)
/** 읽는 순간의 화질 칸 (나무 모양 변형처럼 지을 때 한 번 정하는 것용): 이 기기의 마지막 측정 칸, 없으면 폰 = PHONE_START, 데스크탑 = 0 */
export function initialQuality(): QualityLevel {
  const c = Number(localStorage.getItem(LAST));
  const l = localStorage.getItem(LAST) != null && !isNaN(c) ? c : defaultTier() === 'phone' ? PHONE_START : 0;
  return QUALITY_LADDER[Math.max(0, Math.min(QUALITY_LADDER.length - 1, l))];
}

export class Governor {
  level: number;
  state: 'bench' | 'run' = 'bench';
  targetFps = 30;
  /** 실행 상태에서 그린 프레임 수 (시험용) */
  draws = 0;
  /** 마지막으로 잰 그리기 비용 (ms, HUD 용): 그리기 CPU · GPU 질의 중 큰 것 (질의가 없으면 다음 rAF 까지)의 p90 · 평균 */
  costP90 = 0; costMean = 0;
  /** 실제로 그린 빠르기 (fps, 마지막 창) */
  drawnFps = 0;
  private drawAt: number[] = [];
  /** 칸마다 마지막으로 잰 평균 비용 (내려도 안 줄면 더 내리지 않음) */
  private seen: number[] = []; private downFrom = -1; private holdUntil = 0;   // 옛 길 (PR_V2 꺼짐)
  /** GPU 시간 질의 결과 (ms), 없으면 −1 */
  gpuMs = -1;
  private key: string;   // 사다리를 바꾸면 이름을 올림 (예전 칸 번호가 다른 뜻이 됨): level3 = 2026-12-10 순서 바꿈
  private born = 0; private t0 = 0; private times: number[] = []; private last = 0;
  // 30 fps 잠금 (누산기): 예정 시각 next 의 반 틱 안에 들어온 rAF 에서 그림, next += 33.3 ms — 화면 주사율(60·120·144·165 Hz)과 상관없이 평균 30 fps
  //  (예전: 31.3 ms 지난 첫 틱에서 그리고 그 틱으로 다시 맞춤 → 165 Hz 에서 36 ms 간격 = 27.5 fps → 27 미만이면 단계를 내려 L9 까지 내려앉음, 2026-12-10)
  private next = 0; private tick = 16.7;
  private costs: number[] = []; private post = false; private cpuMs = 0; private skip = 0; private quietSince = 0;
  /** 측정 기록 (HUD·시험용) */
  benchLog: string[] = [];
  private stableSince = 0; private upWait = 20000; private trial: { from: number; at: number } | null = null;
  /** 측정: 처음 잰 칸은 읽기 끝물(그리기 합치기·그림자 캐시 첫 그리기·텍스처 올리기)을 먹음 → 아래 칸이 붙으면 처음 칸을 한 번 더 잼 */
  private firstFail = -1; private retest = false;
  // GPU 시간 (EXT_disjoint_timer_query_webgl2 가 있으면): 한 번에 질의 하나
  private tq: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null; private q: WebGLQuery | null = null; private qBusy = false; private qOpen = false;
  onChange: ((level: number) => void) | null = null;
  constructor(gpu: string, phone: boolean, private gl: WebGLRenderingContext | WebGL2RenderingContext | null = null, private start = phone ? PHONE_START : 0) {
    this.key = `rt.pr.level3.${gpu}|${innerWidth}x${innerHeight}`;   // level3: 사다리 순서 바꿈 + 예전 잠금이 잘못 저장한 L9 를 버림
    const c = localStorage.getItem(this.key);
    if (c != null && !isNaN(+c)) { this.level = +c; this.state = 'run'; } else this.level = start;
    try { const g2 = gl as WebGL2RenderingContext | null; if (g2 && 'createQuery' in g2) { this.tq = g2.getExtension('EXT_disjoint_timer_query_webgl2'); if (this.tq) this.q = g2.createQuery(); } } catch { this.tq = null; }
  }
  rebench() { localStorage.removeItem(this.key); this.level = this.start; this.state = 'bench'; this.born = 0; this.t0 = 0; this.quietSince = 0; this.times = []; this.costs = []; this.drawAt = []; this.trial = null; this.benchLog = []; this.firstFail = -1; this.retest = false; this.onChange?.(this.level); }
  private save() { localStorage.setItem(this.key, String(this.level)); localStorage.setItem(LAST, String(this.level)); }
  /** 이 화면에서 실제로 달라지는 설정 (DPR 은 화면 DPR 로 자름: DPR 1 화면에서 L5·L6·L7 은 같음 → 건너뜀) */
  private eff(l: number) { const q = QUALITY_LADDER[l]; return JSON.stringify({ ...q, dpr: Math.min(devicePixelRatio || 1, q.dpr) }); }
  private below(l: number) { for (let k = l + 1; k < QUALITY_LADDER.length; k++) if (this.eff(k) !== this.eff(l)) return k; return l; }
  private above(l: number) { for (let k = l - 1; k >= 0; k--) if (this.eff(k) !== this.eff(l)) { while (k > 0 && this.eff(k - 1) === this.eff(k)) k--; return k; } return l; }
  private set(l: number) { l = Math.max(0, Math.min(QUALITY_LADDER.length - 1, l)); if (l !== this.level) { this.level = l; this.skip = 15; this.costs = []; this.drawAt = []; this.onChange?.(l); } }
  /** 그리기 앞뒤 (Photoreal.render 가 부름) */
  gpuBegin() { const g = this.gl as WebGL2RenderingContext | null; if (!g || !this.tq || !this.q || this.qBusy) return; g.beginQuery(this.tq.TIME_ELAPSED_EXT, this.q); this.qBusy = true; this.qOpen = true; }
  gpuEnd() { const g = this.gl as WebGL2RenderingContext | null; if (!g || !this.tq || !this.qOpen) return; g.endQuery(this.tq.TIME_ELAPSED_EXT); this.qOpen = false; }
  cpuDone(ms: number) { this.cpuMs = ms; }
  private pollGpu() {
    const g = this.gl as WebGL2RenderingContext | null;
    if (!g || !this.tq || !this.q || !this.qBusy || this.qOpen) return;
    if (!g.getQueryParameter(this.q, g.QUERY_RESULT_AVAILABLE)) return;
    const ns = g.getQueryParameter(this.q, g.QUERY_RESULT) as number; this.qBusy = false;
    if (!g.getParameter(this.tq.GPU_DISJOINT_EXT)) this.gpuMs = ns / 1e6;
  }
  /** 프레임마다 (rAF 시각, ms). false = 이번엔 그리지 않음 (30 fps 고정: 화면은 앞 그림 그대로) */
  frame(now: number): boolean {
    const dt = this.last ? now - this.last : 16; this.last = now;
    this.pollGpu();
    // 앞 틱에서 그렸으면: 그 그리기의 비용. GPU 시간 질의가 되면 max(그리기 CPU, GPU) — 아니면 그 틱에서 이번 틱까지(dt, GPU 가 밀리면 브라우저가 rAF 를 늦춤)
    //  dt 는 화면 주사율 단위로 올라감 (60 Hz: 23 ms GPU → 33.3) → 그때 예산은 한 주기 + 반 틱 (2026-12-10: 33.3 > 31 로 L8 → L9 내려가던 것)
    //  세계 짓기(덩이·나무) 같은 주 스레드 끊김은 화질 단계로 못 줄임 → GPU 질의가 되면 비용에 넣지 않음
    const timed = !!this.tq && this.gpuMs >= 0;
    const c = timed ? Math.max(this.cpuMs, this.gpuMs) : Math.max(this.cpuMs, dt);
    if (this.post) { this.post = false; this.cost(c, now, timed); }
    else if (dt > 0 && dt < 60) this.tick += (dt - this.tick) * 0.1;   // 그리지 않은 틱 = 화면 주사율
    if (this.state === 'bench') {
      if (!this.born) this.born = now;
      // 장면이 다 읽힐 때까지 기다림: 150 ms 넘는 프레임(덩이 짓기·셰이더 컴파일)이 2 초 동안 없을 때 (최대 75 초)
      //  (예전: 4 초만 기다려 읽는 중의 끊김으로 모든 단계가 떨어짐 → L9, 2026-12-10 / 40 초: 찬 캐시에서 읽기가 ~37 초라 L0 를 끝물에 재 떨어짐, 같은 날 gov-test)
      if (dt > 150) this.quietSince = now;
      if (!this.quietSince) this.quietSince = now;
      if (!this.t0 && now - this.quietSince < 2000 && now - this.born < (PR_V2 ? 75000 : 40000)) return true;
      if (!this.t0) { this.t0 = now; this.times = []; return true; }
      if (now - this.t0 > 600 && dt < 250) this.times.push(c);   // 단계를 바꾼 직후 0.6 초 (재컴파일) 와 드문 큰 끊김은 빼고
      if (now - this.t0 > 3000 && this.times.length >= 20) {
        const s = [...this.times].sort((a, b) => a - b), med = s[Math.floor(s.length / 2)], p90 = s[Math.floor(s.length * 0.9)];
        // 30 fps 잠금으로 버틸 수 있나: 시간 질의 → 중앙 ≤ 29 ms · p90 ≤ 36 / 없으면 rAF 간격(주사율 단위) → 중앙 ≤ 한 주기 + 반 틱
        const ok = timed ? med <= 29 && p90 <= 36 : med <= 1000 / this.targetFps + this.tick * 0.5 && p90 <= 1000 / this.targetFps + this.tick * 1.5;
        this.benchLog.push(`L${this.level} ${timed ? 'gpu' : 'dt'} med ${med.toFixed(1)} p90 ${p90.toFixed(1)} ${ok ? 'ok' : 'fail'}`);
        if (PR_V2 && !ok && this.firstFail < 0 && !this.retest) this.firstFail = this.level;
        if (PR_V2 && ok && !this.retest && this.firstFail >= 0 && this.above(this.level) === this.firstFail) {
          // 바로 위 칸이 처음 잰 칸이고 떨어졌음: 한 번 더 (이번엔 안정된 장면에서)
          this.retest = true; const pass = this.level; this.set(this.firstFail); this.firstFail = pass; this.t0 = 0; this.quietSince = now - 1500;
        } else if (this.retest && !ok) { this.set(this.firstFail); this.state = 'run'; this.save(); this.stableSince = now; this.next = now; }
        else if (ok || this.below(this.level) === this.level) { this.state = 'run'; this.save(); this.stableSince = now; this.next = now; }
        else { this.set(this.below(this.level)); this.t0 = 0; this.quietSince = now - 1500; }
      }
      return true;
    }
    // 실행: 30 fps 잠금 (누산기)
    const period = 1000 / this.targetFps;
    if (!this.next) this.next = now;
    if (now < this.next - this.tick * 0.5) return false;
    this.next += period; if (this.next <= now) this.next = now + period;   // 크게 밀렸으면 (느린 프레임·탭 숨김) 다시 맞춤
    this.draws++; this.post = true;
    return true;
  }
  private cost(c: number, now: number, timed: boolean) {
    if (this.skip > 0) { this.skip--; return; }   // 단계를 바꾼 직후 (셰이더 컴파일·버퍼 다시 만들기)는 빼고
    this.costs.push(c); this.drawAt.push(now); if (this.costs.length > 60) { this.costs.shift(); this.drawAt.shift(); }
    if (this.costs.length < 45) return;
    const s = [...this.costs].sort((a, b) => a - b), p90 = s[Math.floor(s.length * 0.9)];
    const mean = this.costs.reduce((a, b) => a + b, 0) / this.costs.length;
    const fps = (this.drawAt.length - 1) * 1000 / Math.max(1, this.drawAt[this.drawAt.length - 1] - this.drawAt[0]);
    this.costP90 = p90; this.costMean = mean; this.drawnFps = fps; this.seen[this.level] = mean;
    // 버티나 = 실제로 30 fps 를 그렸나 (그린 시각들). CPU·GPU 는 겹쳐 돌아 max(CPU, GPU) 평균 32 ms 에서도 30.4 fps 를 그림 (2026-12-10, 사용자 자리 L5)
    //  비용(평균·p90)은 올려 볼 여유를 볼 때만: 평균이 예산의 80% 아래이고 큰 끊김이 드물 때
    const period = 1000 / this.targetFps, budget = timed ? period - 2 : period + this.tick * 0.5;
    const over = fps < this.targetFps * 0.95 || p90 > period * 1.6, roomy = fps >= this.targetFps * 0.98 && mean < budget * (PR_V2 ? 0.9 : 0.8) && p90 < period * 1.2;
    if (this.trial) {
      if (now - this.trial.at < 3000) return;
      if (over) { this.set(this.trial.from); this.upWait = Math.min(240000, this.upWait * 2); } else { this.upWait = 20000; this.save(); }
      this.trial = null; this.costs = []; this.drawAt = []; this.stableSince = now; return;
    }
    // 넘침: 한 칸 내림, 바닥이면 거기 머묾. 되돌아오기는 올려 보기 시험(3 초)이 맡음
    //  (예전: 내린 칸이 이득 없으면 되돌려 붙잡음 → 시점이 가로수 줄로 바뀌는 중에 잰 '이득 없음' 때문에 L1·L2 로 돌아가 8 fps 로 30–90 초, 2026-12-10 gov-test walk 두 번.
    //   걸어가며 시점이 바뀌면 칸끼리 평균을 비교할 수 없음. 같은 화면에서 똑같은 칸(DPR 가 화면 배율에 막힌 칸)은 below() 가 이미 건너뜀)
    if (!PR_V2) {
      // 옛 길 (2026-12-10 17:40 합격): 방금 내렸는데 비용이 거의 그대로면 (5% 안 줄어듦) 되돌리고 90 초 그 칸을 지킴
      if (this.downFrom >= 0) {
        const from = this.downFrom; this.downFrom = -1;
        if (this.seen[from] != null && mean > this.seen[from] * 0.95) { this.set(from); this.holdUntil = now + 90000; this.stableSince = now; this.save(); return; }
      }
      if (over && now > this.holdUntil && this.below(this.level) !== this.level) { this.downFrom = this.level; this.set(this.below(this.level)); this.stableSince = now; this.save(); }
      else if (!over && roomy && this.level > 0 && now - this.stableSince > this.upWait) { this.trial = { from: this.level, at: now }; this.set(this.above(this.level)); }
      else if (over && now <= this.holdUntil) this.stableSince = now;
      return;
    }
    if (over) {
      const nx = this.below(this.level);
      if (nx !== this.level) { this.set(nx); this.save(); }
      this.stableSince = now;
    } else {
      // 여유가 아주 많으면(평균 < 예산 60%) 6 초마다 올려 봄 — 가로수 길을 벗어나 L9 에서 L0 로 2 분 안에
      const wait = mean < budget * 0.6 ? Math.min(this.upWait, 6000) : this.upWait;
      if (roomy && this.level > 0 && now - this.stableSince > wait) { this.trial = { from: this.level, at: now }; this.set(this.above(this.level)); }
    }
  }
}
