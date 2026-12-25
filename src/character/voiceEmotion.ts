// 목소리 결 (VRM Full-Duplex) — 브라우저 안에서 (소리는 밖으로 나가지 않음), 화면 스레드 밖 작업자에서
//  모델: emotion2vec-web-distill (emotion2vec+ large를 9.7MB로 증류, FunASR 모델 라이선스)
//  3초 창 → 18가지 표정 축 코사인 → softmax(x/T)
//  한국어 감정 연기 샘플로 재 보니: 힘이 들어간 목소리 ↔ 가라앉은 목소리(각성도)는 꽤 맞지만,
//  신남 ↔ 화남·긴장(긍정·부정)은 자주 헷갈림 ("대박 신나"를 '화남'으로).
//  그래서 감정 이름이 아니라 "목소리 결" 세 가지로만, 분명할 때만 쓴다. 긍정·부정은 말 내용으로 LLM이 판단.
const POSES = ['calm', 'content', 'warm', 'happy', 'amused', 'excited', 'surprised', 'smug', 'confused', 'skeptical', 'annoyed', 'disgusted', 'afraid', 'angry', 'tense', 'sad', 'weary', 'bored'];
type Group = 'high' | 'low' | 'calm';
const GROUP: Record<string, Group> = {
  happy: 'high', amused: 'high', excited: 'high', surprised: 'high',
  annoyed: 'high', disgusted: 'high', afraid: 'high', angry: 'high', tense: 'high', skeptical: 'high',
  sad: 'low', weary: 'low', bored: 'low',
  calm: 'calm', content: 'calm', warm: 'calm', smug: 'calm', confused: 'calm',
};
const PHRASE: Record<Group, string> = { high: '목소리에 힘이 들어가 있음 (들뜸이나 흥분·긴장)', low: '목소리가 가라앉고 처짐', calm: '' };
const WIN = 48000;

export interface VoiceMood { group: Group; p: number; top: string; phrase: string }

export class VoiceEmotion {
  private T = 0.0375;
  private seq = 0;
  private waiting = new Map<number, (v: any) => void>();
  private constructor(private worker: Worker) {
    worker.onmessage = (e) => {
      const r = this.waiting.get(e.data?.id);
      if (r) { this.waiting.delete(e.data.id); r(e.data); }
    };
  }

  private ask(msg: object, timeoutMs = 3000): Promise<any> {
    const id = ++this.seq;
    return new Promise((res) => {
      this.waiting.set(id, res);
      this.worker.postMessage({ ...msg, id });
      setTimeout(() => { if (this.waiting.delete(id)) res({ ok: false, error: 'timeout' }); }, timeoutMs);
    });
  }

  static async create(base = '/models/emotion/') {
    const worker = new Worker(new URL('./voiceEmotion.worker.ts', import.meta.url), { type: 'module' });
    const ve = new VoiceEmotion(worker);
    // 처음 불러오기는 모델 내려받기·컴파일이 있어 느린 기기에선 수십 초 걸릴 수 있음
    const r = await ve.ask({ op: 'load', url: `${base}distill-student-v4.fused.onnx` }, 45000);
    if (!r.ok) { worker.terminate(); throw new Error(r.error || 'load failed'); }
    try {
      const meta = await (await fetch(`${base}distill-student-v4.fused-meta.json`)).json();
      const t = Number(meta?.output?.temperature ?? meta?.temperature);
      if (t > 0 && t < 1) ve.T = t;
    } catch { /* 기본값 */ }
    return ve;
  }

  /** 작업 스레드 정리 (화면을 떠날 때) */
  dispose() {
    for (const r of this.waiting.values()) r({ ok: false, error: 'disposed' });
    this.waiting.clear();
    this.worker.terminate();
  }

  private async window(a: Float32Array): Promise<Float32Array | null> {
    const r = await this.ask({ op: 'run', audio: a.slice(0, WIN) });
    if (!r.ok) return null;
    const c: number[] = r.cos;
    const mx = Math.max(...c);
    const p = new Float32Array(c.length);
    let s = 0;
    for (let i = 0; i < c.length; i++) { p[i] = Math.exp((c[i] - mx) / this.T); s += p[i]; }
    for (let i = 0; i < c.length; i++) p[i] /= s;
    return p;
  }

  /** 한 발화(16kHz, 턴 관리자가 최근 6초까지 줌)의 목소리 결. 1초 미만이면 null. 4.5초보다 길면 끝 3초 + 그 앞 3초 평균 */
  async analyze(audio: Float32Array): Promise<VoiceMood | null> {
    if (audio.length < 16000) return null;
    const wins = [audio.subarray(Math.max(0, audio.length - WIN))];
    if (audio.length > WIN * 1.5) wins.push(audio.subarray(0, WIN));
    const ps = (await Promise.all(wins.map((w) => this.window(w)))).filter(Boolean) as Float32Array[];
    if (!ps.length) return null;
    const avg = new Float32Array(POSES.length);
    for (const p of ps) for (let i = 0; i < p.length; i++) avg[i] += p[i] / ps.length;
    const g: Record<Group, number> = { high: 0, low: 0, calm: 0 };
    let top = 0;
    for (let i = 0; i < POSES.length; i++) { g[GROUP[POSES[i]]] += avg[i]; if (avg[i] > avg[top]) top = i; }
    const best = (Object.keys(g) as Group[]).reduce((a, b) => (g[a] >= g[b] ? a : b));
    return { group: best, p: +g[best].toFixed(2), top: POSES[top], phrase: g[best] >= 0.6 ? PHRASE[best] : '' };
  }
}
