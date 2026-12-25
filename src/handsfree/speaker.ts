// The voice of the hands-free talk: sentences one after another, the next one already on its way.
import { PcmPlayer } from '../character/pcmPlayer';
import type { Kind, Mouth } from './talk';

interface Item { text: string; kind: Kind; ac: AbortController; got: Promise<Response | null> }
const CACHE = 'handsfree-voice-v1';

export class Speaker implements Mouth {
  onError?: (message: string) => void;
  /** The words being said now. */
  saying = '';
  private queue: Item[] = [];
  private now: Item | null = null;
  /** voice: a name of xAI, or "qwen:name" for the PC's own engine. */
  constructor(readonly player: PcmPlayer, private voice: () => string, private hold: () => boolean) {}

  get busy() { return !!this.now || this.queue.length > 0 || this.player.isPlaying; }

  say(text: string, kind: Kind) {
    const ac = new AbortController();
    const item: Item = { text, kind, ac, got: this.fetch(text, kind, ac.signal).catch((e) => { if (!ac.signal.aborted) this.onError?.(e?.message || String(e)); return null; }) };
    this.queue.push(item);
    void this.run();
  }
  stop() {
    this.drop();
    this.now?.ac.abort();
    this.now = null;
    this.saying = '';
    if (this.player.isPlaying) this.player.stop(180);
  }
  /** Takes back what was not begun. */
  drop(kind?: Kind) {
    this.queue = this.queue.filter((i) => { if (kind && i.kind !== kind) return true; i.ac.abort(); return false; });
  }
  chime() {
    const rate = 24000, n = rate * 0.32, s = new Int16Array(n);
    for (let i = 0; i < n; i++) { const t = i / rate; s[i] = 5200 * Math.exp(-t * 11) * (Math.sin(2 * Math.PI * 660 * t) + (t > 0.09 ? Math.sin(2 * Math.PI * 990 * (t - 0.09)) : 0)); }
    this.player.enqueue(s, rate);
  }

  private async fetch(text: string, kind: Kind, signal: AbortSignal) {
    const chosen = this.voice(), qwen = chosen.startsWith('qwen:');
    // The few fixed phrases are made once and kept
    const key = kind === 'notice' ? `/handsfree/${encodeURIComponent(chosen)}/${encodeURIComponent(text)}` : '';
    const cache = key && 'caches' in window ? await caches.open(CACHE).catch(() => null) : null;
    const hit = await cache?.match(key);
    if (hit) return hit;
    const r = await fetch('/api/rt/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice: (qwen ? chosen.slice(5) : chosen) || undefined, engine: qwen ? 'qwen' : 'xai' }), signal });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `TTS ${r.status}`);
    // The other engine stood in for one that is off: not this voice, so not to be kept as it
    if (cache && !/fallback/.test(r.headers.get('X-TTS-Engine') || '')) {
      const data = await r.arrayBuffer(), headers = { 'X-Sample-Rate': r.headers.get('X-Sample-Rate') || '24000' };
      if (data.byteLength > 2000) void cache.put(key, new Response(data.slice(0), { headers })).catch(() => {});
      return new Response(data, { headers });
    }
    return r;
  }
  private async run() {
    if (this.now) return;
    for (let i = this.queue.shift(); i; i = this.queue.shift()) {
      this.now = i;
      const r = await i.got;
      while (this.now === i && this.hold()) await new Promise((d) => setTimeout(d, 60)); // never into the user's words
      if (this.now !== i) return; // stopped; whoever speaks next started a new round
      if (r?.body) {
        this.saying = i.text;
        await this.player.playStream(r.body, Number(r.headers.get('X-Sample-Rate')) || 24000);
        // Until it is heard out: only then does the next one count as begun
        while (this.now === i && this.player.endTime - this.player.ctx.currentTime > 0.12) await new Promise((d) => setTimeout(d, 40));
        if (this.now !== i) return;
      }
      this.saying = '';
      this.now = null;
    }
  }
}
