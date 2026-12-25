// 소리 지각 (VRM Full-Duplex) — 사람은 말 내용뿐 아니라 소리를 듣는다
//  · 상대 목소리에 섞인 소리: 웃음·한숨·울먹임·기침… (서버가 받아쓰기용으로 받는 소리를 1초마다 분류 — 추가 전송 없음)
//  · 상대 쪽 주변 소리: 개 짖음, TV, 빗소리, 초인종… (아무도 말하지 않은 지 2.5초가 지나면 3초마다 최근 2.5초를 서버에서 분류,
//    서버에 분류 모델이 있을 때만, 실패가 이어지면 점점 덜 자주)
//  분류 모델: CED-small (AudioSet 527종, 이 PC에서 실행). 결과는 캐릭터의 지각으로만 쓰인다.

type Kind = 'vocal' | 'ambient';
interface Rule { re: RegExp; label: string; kind: Kind; notable?: boolean; min?: number }

const RULES: Rule[] = [
  // 상대 목소리에 섞인 소리
  { re: /^(Laughter|Giggle|Belly laugh|Chuckle, chortle|Snicker|Baby laughter)$/, label: '웃음', kind: 'vocal', min: 0.3 },
  { re: /^Sigh$/, label: '한숨', kind: 'vocal', min: 0.3 },
  { re: /^(Crying, sobbing|Whimper)$/, label: '울먹임', kind: 'vocal', min: 0.35 },
  { re: /^Cough$/, label: '기침', kind: 'vocal', min: 0.35 },
  { re: /^Sneeze$/, label: '재채기', kind: 'vocal', min: 0.35 },
  { re: /^Gasp$/, label: '헉 하는 숨', kind: 'vocal', min: 0.4 },
  { re: /^Yawn$/, label: '하품', kind: 'vocal', min: 0.35 },
  { re: /^(Screaming|Shout|Yell)$/, label: '소리침', kind: 'vocal', min: 0.4 },
  { re: /^Whispering$/, label: '속삭임', kind: 'vocal', min: 0.4 },
  // 상대 쪽 주변 소리
  { re: /^(Dog|Bark|Yip|Howl|Whimper \(dog\)|Bow-wow)$/, label: '개 짖는 소리', kind: 'ambient', notable: true },
  { re: /^(Cat|Meow|Purr)$/, label: '고양이 소리', kind: 'ambient', notable: true },
  { re: /^Baby cry, infant cry$/, label: '아기 우는 소리', kind: 'ambient', notable: true },
  { re: /^(Doorbell|Ding-dong)$/, label: '초인종 소리', kind: 'ambient', notable: true, min: 0.25 },
  { re: /^Knock$/, label: '노크 소리', kind: 'ambient', notable: true },
  { re: /^(Telephone bell ringing|Ringtone|Telephone)$/, label: '전화 벨소리', kind: 'ambient', notable: true },
  { re: /^Alarm clock$/, label: '알람 소리', kind: 'ambient', notable: true },
  { re: /^(Siren|Police car \(siren\)|Ambulance \(siren\)|Fire engine, fire truck \(siren\)|Civil defense siren)$/, label: '사이렌 소리', kind: 'ambient', notable: true },
  { re: /^(Thunder|Thunderstorm)$/, label: '천둥소리', kind: 'ambient', notable: true },
  { re: /^(Rain|Raindrop|Rain on surface)$/, label: '빗소리', kind: 'ambient' },
  { re: /music|^Music$|^Singing$|^Song$/i, label: '음악 소리', kind: 'ambient', notable: true, min: 0.35 },
  { re: /^Television$/, label: 'TV 소리', kind: 'ambient' },
  { re: /^(Typing|Computer keyboard)$/, label: '키보드 치는 소리', kind: 'ambient' },
  { re: /^Vacuum cleaner$/, label: '청소기 소리', kind: 'ambient', notable: true },
  { re: /^(Dishes, pots, and pans|Cutlery, silverware|Frying \(food\)|Microwave oven|Chopping \(food\))$/, label: '부엌 소리', kind: 'ambient' },
  { re: /^(Water tap, faucet|Sink \(filling or washing\)|Bathtub \(filling or washing\)|Shower)$/, label: '물소리', kind: 'ambient' },
  { re: /^(Crowd|Chatter|Hubbub, speech noise, speech babble)$/, label: '사람들 웅성거리는 소리', kind: 'ambient' },
  { re: /^(Traffic noise, roadway noise|Vehicle|Car passing by|Bus|Motorcycle)$/, label: '차 소리', kind: 'ambient' },
  { re: /^(Bird|Bird vocalization, bird call, bird song|Chirp, tweet)$/, label: '새소리', kind: 'ambient' },
  { re: /^(Wind|Wind noise \(microphone\))$/, label: '바람 소리', kind: 'ambient' },
  { re: /^(Applause|Clapping)$/, label: '박수 소리', kind: 'ambient' },
  { re: /^Snoring$/, label: '코 고는 소리', kind: 'ambient', notable: true },
];

function classify(name: string): Rule | null {
  for (const r of RULES) if (r.re.test(name)) return r;
  return null;
}

/** 한 발화에서 들린 목소리 소리들 ("웃음", "한숨" …) — 서버 스트림 결과의 tags에서 */
export function vocalSounds(tags: Record<string, number> | undefined): string[] {
  if (!tags) return [];
  const out = new Set<string>();
  for (const [name, p] of Object.entries(tags)) {
    const r = classify(name);
    if (r?.kind === 'vocal' && p >= (r.min ?? 0.3)) out.add(r.label);
  }
  return [...out];
}

/** LLM에 줄 말 앞뒤 표시 ("(웃으면서 말함)") */
export function soundNote(sounds: string[]): string {
  const m: Record<string, string> = {
    '웃음': '웃으면서 말함', '한숨': '한숨 섞인 목소리', '울먹임': '울먹이는 목소리', '기침': '말하다 기침함', '재채기': '재채기함',
    '헉 하는 숨': '헉 하고 숨을 들이켬', '하품': '하품하며 말함', '소리침': '소리를 지름', '속삭임': '속삭이듯 말함',
  };
  return sounds.map((s) => m[s]).filter(Boolean).join(', ');
}

interface Present { label: string; first: number; last: number; p: number; hits: number; notable: boolean }

/** 상대 쪽 주변 소리 — 아무도 말하지 않은 지 2.5초가 지났을 때 3초마다 최근 2.5초를 분류 */
export class AmbientSense {
  enabled = true;
  /** 서버에 소리 분류 모델이 있음 (상태 확인에서 tagModel이 있을 때만 보냄) */
  available = false;
  private quietSince = 0;
  private fails = 0;
  onNotable?: (label: string) => void;
  private ring = new Float32Array(40000);
  private w = 0;
  private filled = 0;
  private lastCheck = 0;
  private inflight = false;
  private present = new Map<string, Present>();
  private noted = new Map<string, number>();

  /** 마이크 16kHz 프레임 (턴 관리자가 넘겨 줌) */
  push(f: Float32Array) {
    for (let i = 0; i < f.length; i++) { this.ring[this.w] = f[i]; this.w = (this.w + 1) % this.ring.length; }
    this.filled = Math.min(this.ring.length, this.filled + f.length);
  }

  /** quiet: 사용자·캐릭터 모두 말하지 않음 (캐릭터 목소리 메아리를 주변 소리로 착각하지 않게) */
  tick(quiet: boolean) {
    const now = performance.now();
    // 오래 안 들린 소리는 잊음
    for (const [k, v] of this.present) if (now - v.last > 25000) this.present.delete(k);
    if (!quiet) { this.quietSince = now; return; }
    // 최근 2.5초 전체가 조용한 동안의 소리여야 함 (말소리 끝·캐릭터 목소리 메아리가 섞이지 않게)
    if (now - this.quietSince < 2500) return;
    // 실패가 이어지면 점점 덜 자주 (3초 → 최대 1분)
    const gap = Math.min(60000, 3000 * 2 ** this.fails);
    if (!this.enabled || !this.available || this.inflight || now - this.lastCheck < gap || this.filled < this.ring.length) return;
    this.lastCheck = now;
    const n = this.ring.length;
    const pcm = new Int16Array(n);
    let e = 0;
    for (let i = 0; i < n; i++) { const x = this.ring[(this.w + i) % n]; e += x * x; pcm[i] = Math.max(-32768, Math.min(32767, x * 32768)); }
    if (Math.sqrt(e / n) < 0.003) return; // 조용함 — 보낼 필요 없음
    this.inflight = true;
    fetch('/api/rt/sasr/tag', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: pcm.buffer as ArrayBuffer, signal: AbortSignal.timeout(5000) })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((d: { events: { name: string; prob: number }[] }) => { this.fails = 0; this.update(d.events || []); })
      .catch(() => { this.fails = Math.min(5, this.fails + 1); })
      .finally(() => { this.inflight = false; });
  }

  private update(events: { name: string; prob: number }[]) {
    const now = performance.now();
    for (const ev of events) {
      const r = classify(ev.name);
      if (r?.kind !== 'ambient' || ev.prob < (r.min ?? 0.3)) continue;
      const cur = this.present.get(r.label) ?? { label: r.label, first: now, last: now, p: 0, hits: 0, notable: !!r.notable };
      cur.last = now; cur.p = Math.max(cur.p * 0.7, ev.prob); cur.hits++;
      this.present.set(r.label, cur);
      // 눈에 띄는 소리가 새로 (두 번 연속 또는 아주 분명하게) 들리면 → 캐릭터가 알아챌 수 있음 (같은 소리는 3분에 한 번)
      if (cur.notable && (cur.hits >= 2 || ev.prob >= 0.55) && now - (this.noted.get(r.label) ?? -1e9) > 180000) {
        this.noted.set(r.label, now);
        this.onNotable?.(r.label);
      }
    }
  }

  /** LLM에 줄 지각 문장 */
  describe(): string {
    const now = performance.now();
    const list = [...this.present.values()].filter((v) => v.hits >= 2 || v.p >= 0.5).sort((a, b) => b.last - a.last);
    if (!list.length) return '';
    return `[상대 쪽에서 들리는 소리] ${list.map((v) => `${v.label}${now - v.last > 8000 ? ' (조금 전)' : ''}`).join(', ')}`;
  }
}
