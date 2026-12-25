// 상대 카메라 보기 (VRM Full-Duplex) — 캐릭터가 영상통화 상대의 화면을 "본다"
//  사용자가 설정에서 켰을 때만 (사진이 AI로 전송됨 — 기본은 꺼짐, 표정 값만 쓰는 기존 기능은 그대로 브라우저 안에서)
//  · 평소: 1초마다 아주 작은 흑백 썸네일(16×12)로 화면 변화만 봄 (전송 없음)
//      → 크게 바뀌었으면(8초 이상 지남) 또는 50초가 지났으면 384px 사진 한 장을 싼 비전 모델로
//  · 상대가 "이거 봐", "보여?" 같은 말을 하면 바로 한 장 (대답이 그걸 보고 나옴)
//  · 결과는 캐릭터의 지각: 대답·듣기·속마음 프롬프트에 "[상대 화면] …"으로 들어감
//  · 눈에 띄는 변화(새 물건, 장소가 바뀜 …)면 onNotable → 공백일 때 캐릭터가 먼저 "어? 그거 뭐야?"
export interface Sight {
  see: string;
  person: string;
  holding: string;
  place: string;
  change: string;
  notable: boolean;
  at: number;
  ms: number;
}

const THUMB_W = 16, THUMB_H = 12;
/** "이거 봐", "보여?", "어때 보여" … — 상대가 화면을 보여 주려는 말 */
export const SHOW_RE = /(이거|요거|저거|여기|이것|얘|쟤)\s*(좀\s*)?(봐|보여|어때)|보여\??\s*$|보이(지|니|냐|나)|봐\s*봐|보여\s*줄게|봐\s*바|어때\s*보여|뭔지\s*알아/;

export class UserSight {
  latest: Sight | null = null;
  enabled = false;
  onNotable?: (s: Sight) => void;
  private thumb: Float32Array | null = null;
  private lastLook = 0;
  private inflight: Promise<Sight | null> | null = null;
  private canvas = document.createElement('canvas');
  private muteNotableUntil = 0;

  constructor(private video: () => HTMLVideoElement | null, private persona: () => string) {}

  private ready() {
    const v = this.video();
    return v && v.readyState >= 2 && v.videoWidth > 0 ? v : null;
  }

  /** 1초마다 부름 (통화 중일 때만): 화면이 크게 바뀌었거나 오래됐으면 한 번 봄 */
  tick(busyTalking: boolean, live = true) {
    if (!this.enabled || !live || this.inflight || document.hidden) return;
    const v = this.ready();
    if (!v) return;
    const now = performance.now();
    const t = this.thumbnail(v);
    let diff = 1;
    if (this.thumb) {
      let s = 0;
      for (let i = 0; i < t.length; i++) s += Math.abs(t[i] - this.thumb[i]);
      diff = s / t.length;
    }
    const since = now - this.lastLook;
    // 바뀐 정도 0.08 ≈ 화면의 상당 부분이 달라짐 (사람이 움직이는 정도로는 0.02~0.05)
    // 화면이 바뀌어서 보는 건 25초에 한 번까지 (카메라를 들고 움직이면 계속 바뀜 → 사진을 연달아 보내지 않게)
    if ((diff > 0.08 && since > 25000) || since > (busyTalking ? 50000 : 70000)) this.look();
  }

  /** 지금 화면을 봄 (ask: 상대가 보여 주며 한 말) */
  look(ask = ''): Promise<Sight | null> {
    if (!this.enabled) return Promise.resolve(null);
    // 상대가 보여 주려는 것: 이미 돌던 평소 확인은 그 말을 모르므로 끝난 뒤 새로 봄 (그 사이 "눈에 띔" 혼잣말은 막음)
    if (ask) this.muteNotableUntil = performance.now() + 10000;
    if (this.inflight) return ask ? this.inflight.then(() => this.look(ask)) : this.inflight;
    const v = this.ready();
    if (!v) return Promise.resolve(null);
    this.lastLook = performance.now();
    this.thumb = this.thumbnail(v);
    const w = 384, h = Math.round((384 * v.videoHeight) / v.videoWidth);
    this.canvas.width = w;
    this.canvas.height = h;
    const g = this.canvas.getContext('2d')!;
    // 셀카 화면은 거울처럼 보이지만 실제 사진은 뒤집지 않음 (글씨가 바로 읽히게)
    g.drawImage(v, 0, 0, w, h);
    const image = this.canvas.toDataURL('image/jpeg', 0.7);
    const prev = this.latest ? [this.latest.see, this.latest.person, this.latest.holding].filter(Boolean).join(' / ') : '';
    const p = fetch('/api/rt/see', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image, ask, prev, persona: this.persona().slice(0, 400) }),
    }).then(async (r) => {
      if (!r.ok) return null;
      const d = await r.json();
      const s: Sight = { ...d, at: performance.now() };
      const first = !this.latest;
      this.latest = s;
      if (s.notable && !first && !ask && performance.now() > this.muteNotableUntil) this.onNotable?.(s);
      return s;
    }).catch(() => null).finally(() => { this.inflight = null; });
    this.inflight = p;
    return p;
  }

  /** 카메라가 꺼짐·기능을 끔: 마지막에 본 것을 잊음 (꺼진 화면을 계속 "보고 있다"고 하지 않게) */
  forget() {
    this.latest = null;
    this.thumb = null;
  }

  /** LLM에 줄 지각 문장 (오래된 건 오래됐다고) */
  describe(): string {
    const s = this.latest;
    if (!this.enabled || !s) return '';
    if (!this.ready()) { this.forget(); return ''; } // 카메라가 꺼졌음
    const age = Math.round((performance.now() - s.at) / 1000);
    const parts = [s.see, s.person && `상대: ${s.person}`, s.holding && `손에: ${s.holding}`, s.place && `장소: ${s.place}`, s.change && `달라진 점: ${s.change}`].filter(Boolean);
    return `[상대 카메라에 보이는 것 (${age < 5 ? '방금' : `${age}초 전`})] ${parts.join(' · ')}`;
  }

  private thumbnail(v: HTMLVideoElement): Float32Array {
    const c = document.createElement('canvas');
    c.width = THUMB_W;
    c.height = THUMB_H;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(v, 0, 0, THUMB_W, THUMB_H);
    const d = g.getImageData(0, 0, THUMB_W, THUMB_H).data;
    const out = new Float32Array(THUMB_W * THUMB_H);
    for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
    return out;
  }
}
