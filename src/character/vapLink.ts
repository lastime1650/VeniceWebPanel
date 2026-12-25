// VAP 연결 (VRM Full-Duplex) — 사용자 목소리 + 캐릭터 목소리를 0.2초마다 서버의 VAP 모델로 보내
//  "지금 맞장구 칠 때인가(p_bc)", "끄덕일 때인가(짧게/길게)"를 받는다. 사람 대화에서 배운 듣는 사람의 타이밍.
//  · 사용자 소리: 턴 관리자가 넘겨 주는 16kHz 프레임
//  · 캐릭터 소리: 캐릭터 목소리 버스를 마이크와 같은 작업자 노드로 받아 16kHz로
//  · 둘 다 조용할 때는 소리 대신 "무음 N샘플"만 1초에 한 번 (휴대폰 데이터: 말할 때만 초당 64KB, 조용하면 거의 0)
//  · 서버에 모델이 없거나 준비 안 됐으면 아무것도 하지 않음 (기존 억양·끝말 규칙이 맞장구를 정함)
import { Resampler16k } from './vad';

export interface VapSignal { p_bc: number; nod_s: number; nod_l: number; at: number }

export class VapLink {
  latest: VapSignal | null = null;
  ready = false;
  onUpdate?: (s: VapSignal) => void;
  /** 지금 누가 말하고 있나 (사용자 말하는 중·멈춤 또는 캐릭터 소리) — 아니면 무음 표시만 보냄 */
  active: () => boolean = () => true;
  private id = '';
  private gen = 0;
  private retry = 0;
  private tries = 0;
  private user: Float32Array[] = [];
  private userLen = 0;
  private sys: Float32Array[] = [];
  private sysLen = 0;
  private silent = 0;
  private node: AudioWorkletNode | null = null;
  private mute: GainNode | null = null;
  private res: Resampler16k;
  private timer = 0;
  private inflight = false;

  constructor(private ctx: AudioContext, private bus: AudioNode) {
    this.res = new Resampler16k(ctx.sampleRate);
  }

  /** 마이크를 연 뒤에 (같은 작업자 프로세서 'mic-tap'을 씀). 다시 부르면 이전 것은 정리하고 새 통화로 */
  start() {
    this.stop();
    const gen = ++this.gen;
    this.id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    this.tries = 0;
    void this.connect(gen);
  }

  private async connect(gen: number) {
    const st = await fetch('/api/rt/vap/status').then((r) => (r.ok ? r.json() : { state: 'none' })).catch(() => ({ state: 'none' }));
    if (gen !== this.gen) return;
    // 불러오는 중이면 몇 초 뒤 다시 (최대 1분) — 서버가 이 기능을 모르면(구버전) 그만둠
    if (st.state === 'loading' || st.state === 'off' || st.state === 'error') {
      if (++this.tries <= 20) this.retry = window.setTimeout(() => { if (gen === this.gen) void this.connect(gen); }, 3000);
      return;
    }
    if (st.state !== 'ready' || this.node) return;
    try {
      this.node = new AudioWorkletNode(this.ctx, 'mic-tap');
      this.node.port.onmessage = (e: MessageEvent<Float32Array>) => {
        if (!this.ready) return;
        const f = this.res.process(e.data);
        if (f.length) { this.sys.push(f); this.sysLen += f.length; }
      };
      this.bus.connect(this.node);
      this.mute = this.ctx.createGain();
      this.mute.gain.value = 0;
      this.node.connect(this.mute).connect(this.ctx.destination);
    } catch {
      return;
    }
    this.ready = true;
    this.timer = window.setInterval(() => this.flush(), 200);
  }

  stop() {
    this.gen++;
    this.ready = false;
    window.clearTimeout(this.retry);
    window.clearInterval(this.timer);
    if (this.node) {
      try { this.bus.disconnect(this.node); } catch { /* */ }
      this.node.port.onmessage = null;
      this.node.disconnect();
    }
    this.mute?.disconnect();
    this.node = null;
    this.mute = null;
    this.user = []; this.userLen = 0; this.sys = []; this.sysLen = 0; this.silent = 0;
    this.latest = null;
  }

  /** 사용자 마이크 16kHz 프레임 */
  pushUser(f: Float32Array) {
    if (!this.ready) return;
    this.user.push(f);
    this.userLen += f.length;
  }

  private take(list: Float32Array[], n: number): Float32Array {
    const out = new Float32Array(n);
    let o = 0;
    while (o < n && list.length) {
      const c = list[0];
      const k = Math.min(c.length, n - o);
      out.set(c.subarray(0, k), o);
      o += k;
      if (k === c.length) list.shift(); else list[0] = c.subarray(k);
    }
    return out;
  }

  private post(q: string, body?: ArrayBuffer) {
    this.inflight = true;
    const gen = this.gen;
    fetch(`/api/rt/vap/push?id=${this.id}${q}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body, signal: AbortSignal.timeout(3000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || typeof d.p_bc !== 'number' || gen !== this.gen) return;
        this.latest = { p_bc: d.p_bc, nod_s: d.nod_s, nod_l: d.nod_l, at: performance.now() };
        this.onUpdate?.(this.latest);
      })
      .catch(() => {})
      .finally(() => { this.inflight = false; });
  }

  private flush() {
    if (!this.ready || this.inflight || this.userLen < 1600) return;
    // 1초 넘게 밀렸으면 (서버가 느림·화면이 멈췄었음) 오래된 소리는 버림 — 지금 타이밍이 중요
    if (this.userLen > 16000) { this.take(this.user, this.userLen - 3200); this.userLen = 3200; }
    const n = this.userLen;
    const u = this.take(this.user, n);
    this.userLen -= n;
    // 캐릭터 소리는 사용자 소리와 같은 길이로 (모자라면 무음, 남으면 오래된 쪽을 버림 — 같은 시계라 거의 같음)
    if (this.sysLen > n + 3200) { this.take(this.sys, this.sysLen - n); this.sysLen = n; }
    const s = this.take(this.sys, Math.min(n, this.sysLen));
    this.sysLen = Math.max(0, this.sysLen - s.length);
    if (!this.active()) {
      // 아무도 말하지 않음: 무음 길이만 모아 1초에 한 번
      this.silent += n;
      if (this.silent >= 16000) { const k = this.silent; this.silent = 0; this.post(`&silence=${k}`); }
      return;
    }
    if (this.silent) { const k = this.silent; this.silent = 0; this.post(`&silence=${k}`); this.user.unshift(u); this.userLen += n; return; }
    const pcm = new Int16Array(n * 2);
    for (let i = 0; i < n; i++) {
      pcm[i * 2] = Math.max(-32768, Math.min(32767, u[i] * 32768));
      pcm[i * 2 + 1] = i < s.length ? Math.max(-32768, Math.min(32767, s[i] * 32768)) : 0;
    }
    this.post('', pcm.buffer as ArrayBuffer);
  }
}
