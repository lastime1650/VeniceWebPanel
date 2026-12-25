// 맞장구·필러 음성 클립 저장소: 캐릭터와 같은 목소리로 미리 합성해 두고 0.1초 안에 재생한다.
// - LLM·TTS를 거치지 않으므로 사람이 듣는 중에 내는 "응", "음…" 타이밍을 맞출 수 있다
// - 브라우저 Cache Storage에 저장해 다음 실행부터는 다시 합성하지 않는다 (비용·분당 60건 한도 절약)

export type ClipKind = 'listen' | 'agree' | 'surprise' | 'sympathy' | 'positive' | 'think' | 'unclear';

const CLIPS: Record<ClipKind, string[]> = {
  listen: ['응.', '음.', '응응.', '어어.', '아~'],
  agree: ['맞아.', '그치.'],
  surprise: ['헐.', '진짜?'],
  sympathy: ['아이고.', '에구.', '아이고, 어떡해.'],
  positive: ['오~', '우와.', '오, 진짜?'],
  think: ['음…', '아…', '흠…'],
  unclear: ['응? 뭐라고?', '어? 다시 말해 줄래?'],
};

// 로컬 Qwen은 감정 연기 지시를 받음 (맞장구 종류별 말투)
const QWEN_STYLE: Record<ClipKind, { tags?: string[]; cues?: string[] }> = {
  listen: { tags: ['relaxed'] }, agree: { tags: ['happy'] }, surprise: { tags: ['surprised'] }, sympathy: { tags: ['worried'] },
  positive: { tags: ['excited'] }, think: { cues: ['머뭇'] }, unclear: { tags: ['curious'] },
};
const KIND_OF = new Map(Object.entries(CLIPS).flatMap(([k, ts]) => ts.map((t) => [t, k as ClipKind] as const)));

const CACHE = 'rt-backchannel-v1';
const RATE = 24000;
/** 캐릭터가 스스로 낸 짧은 소리 목록 (다음 실행 때 캐시에서 미리 불러옴) */
const EXTRA_KEY = 'rt.bcExtra';
/** 비교용: 끝 문장부호·공백·물결 제거 */
const norm = (t: string) => t.replace(/[\s.!?~…,]+/g, '').trim();

export class BackchannelBank {
  private clips = new Map<string, Int16Array>();
  private voice = '';
  private engine = 'xai';
  private failed = 0;
  private loading: Promise<void> | null = null;
  /** 캐릭터가 말하는 중이 아닌지. 로컬 Qwen은 한 번에 하나씩 합성하므로, 말하는 동안에는 새 맞장구 합성을 미룬다 */
  idle?: () => boolean;
  private lastText = '';

  get ready() {
    return this.clips.size > 0;
  }

  /** 목소리(엔진)가 바뀌면 다시 준비. 캐시에 있으면 네트워크 호출 없음. 지난번에 실패한 게 있으면 다시 시도 */
  load(voice: string, engine: 'xai' | 'qwen' = 'xai') {
    if (voice === this.voice && engine === this.engine && this.loading && !this.failed) return this.loading;
    this.voice = voice;
    this.engine = engine;
    this.failed = 0;
    this.clips.clear();
    const qwen = engine === 'qwen';
    this.loading = (async () => {
      // 기본 맞장구 + 지난번에 캐릭터가 스스로 낸 짧은 소리들 (캐시에 있으므로 바로)
      let extra: string[] = [];
      try { extra = JSON.parse(localStorage.getItem(EXTRA_KEY) || '[]'); } catch { /* 무시 */ }
      const texts = [...Object.values(CLIPS).flat(), ...extra.filter((t) => !KIND_OF.has(t))];
      // 처음 합성할 때는 4개씩 동시에 (분당 60건 한도 안에서 빠르게)
      const worker = async () => { for (let t = texts.shift(); t; t = texts.shift()) await this.fetchClip(t, voice, engine); };
      // 로컬 Qwen은 한 번에 하나씩만 합성함 → 한 줄로 (대화 문장이 맞장구 뒤에 오래 줄 서지 않게)
      await Promise.all(qwen ? [worker()] : [worker(), worker(), worker(), worker()]);
    })();
    return this.loading;
  }

  /**
   * 그 말 그대로의 클립 ("헐", "어머", "진짜?") — 끝 문장부호·공백은 무시하고 찾음. 없으면 null
   * (캐릭터가 들으면서 저절로 낸 소리를 그대로 내기 위해)
   */
  get(text: string): { text: string; samples: Int16Array; rate: number } | null {
    const key = norm(text);
    if (!key) return null;
    for (const [t, s] of this.clips) if (norm(t) === key) return { text: t, samples: s, rate: RATE };
    return null;
  }

  /**
   * 아직 없는 짧은 소리는 지금 합성해 둠 (같은 목소리, 브라우저 캐시) → 곧 말이 끝났을 때·다음번엔 바로 재생.
   * 캐릭터가 이해한 대로 내는 소리가 정해진 몇 개 클립에 갇히지 않게. 합성한 말은 다음 실행 때도 미리 불러옴
   */
  ensure(text: string) {
    const t = text.trim();
    if (!t || t.length > 10 || this.get(t) || this.pending.has(norm(t))) return;
    const spoken = /[?!~….]$/.test(t) ? t : `${t}.`;
    this.pending.add(norm(t));
    const voice = this.voice, engine = this.engine;
    this.fetchClip(spoken, voice, engine).then((ok) => {
      this.pending.delete(norm(t));
      if (!ok) return;
      try {
        const extra: string[] = JSON.parse(localStorage.getItem(EXTRA_KEY) || '[]');
        if (!extra.includes(spoken)) { extra.push(spoken); localStorage.setItem(EXTRA_KEY, JSON.stringify(extra.slice(-60))); }
      } catch { /* 무시 */ }
    });
  }
  private pending = new Set<string>();

  /** 한 클립 받기 (캐시 → 없으면 합성). 성공하면 true */
  private async fetchClip(text: string, voice: string, engine: string): Promise<boolean> {
    if (this.voice !== voice || this.engine !== engine) return false; // 도중에 목소리 변경
    const qwen = engine === 'qwen';
    const key = `/rt-bc/${qwen ? 'qwen/' : ''}${encodeURIComponent(voice)}/${encodeURIComponent(text)}`;
    try {
      const cache = 'caches' in window ? await caches.open(CACHE) : null;
      let buf: ArrayBuffer | null = null;
      const hit = await cache?.match(key);
      if (hit) buf = await hit.arrayBuffer();
      else {
        if (qwen) while (this.idle && !this.idle() && this.voice === voice && this.engine === engine) await new Promise((r) => setTimeout(r, 400));
        if (this.voice !== voice || this.engine !== engine) return false;
        const r = await fetch('/api/rt/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice: voice || undefined, engine, priority: 'low', style: qwen ? QWEN_STYLE[KIND_OF.get(text) ?? 'listen'] : undefined }),
        });
        // 로컬 Qwen이 꺼져 Venice 목소리로 대신 온 것은 쓰지 않음 (목소리가 섞이지 않게, 나중에 다시 시도)
        if (!r.ok || (qwen && r.headers.get('X-TTS-Engine') !== 'qwen')) { this.failed++; return false; }
        buf = await r.arrayBuffer();
        await cache?.put(key, new Response(buf.slice(0), { headers: { 'Content-Type': 'audio/pcm' } }));
      }
      if (this.voice !== voice || this.engine !== engine) return false;
      if (buf && buf.byteLength > 200) { this.clips.set(text, trimSilence(new Int16Array(buf.slice(0, buf.byteLength - (buf.byteLength % 2))))); return true; }
      return false;
    } catch {
      this.failed++; // 한두 개 실패해도 나머지로 동작
      return false;
    }
  }

  /** 종류별로 무작위(직전과 다른 것) 클립 */
  pick(kind: ClipKind): { text: string; samples: Int16Array; rate: number } | null {
    const options = CLIPS[kind].filter((t) => this.clips.has(t));
    if (!options.length) return null;
    const pool = options.length > 1 ? options.filter((t) => t !== this.lastText) : options;
    const text = pool[Math.floor(Math.random() * pool.length)];
    this.lastText = text;
    return { text, samples: this.clips.get(text)!, rate: RATE };
  }
}

/** 앞뒤 무음 제거 (맞장구는 즉시 들려야 함) */
function trimSilence(s: Int16Array): Int16Array {
  const thr = 300;
  let a = 0, b = s.length - 1;
  while (a < b && Math.abs(s[a]) < thr) a++;
  while (b > a && Math.abs(s[b]) < thr) b--;
  const pad = Math.round(RATE * 0.02);
  return s.slice(Math.max(0, a - pad), Math.min(s.length, b + pad));
}
