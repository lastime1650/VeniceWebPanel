// 로컬 스트리밍 음성 인식 클라이언트 (VRM Full-Duplex)
//  말이 시작되면 16kHz 소리를 0.16초 묶음으로 서버에 보내고, 매번 "지금까지 한 말"을 받는다.
//  · 한 번에 하나만 보냄 (응답이 늦으면 그동안 쌓인 소리를 다음에 한꺼번에) → 순서가 꼬이지 않음
//  · 서버가 이 발화를 모르면(서버 재시작 등) failed → 턴 관리자가 클라우드 받아쓰기로 넘어감
export interface StreamResult {
  text: string;
  /** 토큰 평균 확률 (0~1) — 낮으면 잘못 들었을 수 있음 */
  conf: number;
  /** 마지막 글자 뒤로 이미 디코딩된 무음 (초) */
  tail: number;
  /** 마지막 글자 시각 (스트림 시작 기준 초, 글자가 없으면 null) */
  lastAt: number | null;
  /** 서버가 받은 소리 길이 (초) */
  audio: number;
  final?: boolean;
  /** 이번 발화에서 들린 소리 분류 (AudioSet 이름 → 최대 확률, 서버가 1초마다 분류) */
  tags?: Record<string, number>;
}

export type StreamAsrState = 'off' | 'missing' | 'loading' | 'ready' | 'error';

const BATCH = 2560; // 0.16초

export async function streamAsrStatus(): Promise<{ state: StreamAsrState; error?: string | null; model?: string | null; tagModel?: string | null }> {
  try {
    const r = await fetch('/api/rt/sasr/status');
    if (!r.ok) return { state: 'off' };
    return await r.json();
  } catch {
    return { state: 'off' };
  }
}

const newId = () => `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export class StreamAsr {
  readonly id = newId();
  latest: StreamResult | null = null;
  failed = false;
  /** 보낸(또는 보낼) 소리의 총 샘플 수 — 말 끝 위치를 스트림 시각으로 바꾸는 데 */
  samples = 0;
  private buf: Int16Array[] = [];
  private bufLen = 0;
  private seq = 0;
  private inflight: Promise<void> | null = null;
  private closed = false;
  /** 멈춤 때 넣은 무음 묶음의 seq, 응답이 온 마지막 seq */
  private flushSeq = -1;
  private doneSeq = -1;
  private pendingPad = 0;

  constructor(private onUpdate: (r: StreamResult) => void) {}

  /** 지금까지 받은 소리 길이 (초) */
  get sentSec() {
    return this.samples / 16000;
  }

  /**
   * 멈춤 시작: 무음을 서버에서 바로 덧붙여 마지막 단어까지 즉시 꺼냄 (실제 시간을 기다리면 0.3~0.6초 더 걸림)
   * 사용자가 이어 말하면 그 사이 무음이 조금 길어질 뿐 받아쓰기에는 영향 없음
   */
  flush(pad = 0.5) {
    if (this.closed || this.failed) return;
    this.pendingPad = pad;
    this.flushSeq = Infinity; // 다음에 보내는 묶음이 정해질 때까지
    if (!this.inflight) this.send('push');
  }

  /** 마지막 멈춤의 무음까지 디코딩한 결과가 왔음 */
  get flushed() {
    return this.flushSeq >= 0 && this.flushSeq !== Infinity && this.doneSeq >= this.flushSeq;
  }

  push(f: Float32Array) {
    if (this.closed || this.failed) return;
    const s = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) {
      const x = f[i] * 32768;
      s[i] = x > 32767 ? 32767 : x < -32768 ? -32768 : x;
    }
    this.buf.push(s);
    this.bufLen += s.length;
    this.samples += s.length;
    if (!this.inflight && this.bufLen >= BATCH) this.send('push');
  }

  private take(): Int16Array {
    const out = new Int16Array(this.bufLen);
    let o = 0;
    for (const b of this.buf) { out.set(b, o); o += b.length; }
    this.buf = [];
    this.bufLen = 0;
    return out;
  }

  private send(op: 'push' | 'end'): Promise<void> {
    const body = this.take();
    const seq = this.seq++;
    const pad = op === 'push' ? this.pendingPad : 0;
    if (pad) { this.pendingPad = 0; this.flushSeq = seq; this.samples += Math.round(pad * 16000); }
    const p = fetch(`/api/rt/sasr/${op}?id=${this.id}&seq=${seq}${pad ? `&pad=${pad}` : ''}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: body.buffer as ArrayBuffer,
      keepalive: op === 'end' && body.byteLength < 60000,
      // 응답이 2.5초 넘게 없으면 끊긴 것으로 보고 클라우드로 (멈춘 요청을 영원히 기다리지 않게)
      signal: AbortSignal.timeout(2500),
    }).then(async (r) => {
      if (!r.ok) throw new Error(`stream asr ${r.status}`);
      const res = (await r.json()) as StreamResult;
      if (this.failed) return;
      this.doneSeq = Math.max(this.doneSeq, seq);
      this.latest = res;
      this.onUpdate(res);
    }).catch(() => {
      this.failed = true;
    }).finally(() => {
      if (this.inflight === p) this.inflight = null;
      // 응답을 기다리는 동안 쌓인 소리
      if (!this.closed && !this.failed && !this.inflight && (this.bufLen >= BATCH || this.pendingPad)) this.send('push');
    });
    this.inflight = p;
    return p;
  }

  /** 마무리: 남은 소리를 보내고 최종 받아쓰기 (보통 0.1초 안팎) */
  async end(): Promise<StreamResult | null> {
    if (this.closed) return this.latest;
    this.closed = true;
    while (this.inflight) await this.inflight;
    if (this.failed) return null;
    await this.send('end');
    return this.failed ? null : this.latest;
  }

  /** 버림 (잡음·취소·이미 다른 결과를 씀) */
  drop() {
    if (this.closed) return;
    this.closed = true;
    this.buf = [];
    this.bufLen = 0;
    if (this.seq > 0) fetch(`/api/rt/sasr/drop?id=${this.id}`, { method: 'POST', keepalive: true }).catch(() => {});
  }
}
