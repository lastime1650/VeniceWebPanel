// 실제 횡단보도 길 (OSM footway=crossing / crossing=*) — scripts/seoul/crossings-tiles.mjs → public/seoul-crossings
//  furniture.ts 가 찻길과 만나는 점마다 횡단보도·정지선을 그리고, roadMarks.ts 가 교차로 상자(차선 안 그림)를 잡는 데 씀
export interface CrossWay { sig: boolean; pts: number[] }
let index: Promise<{ tile: number; set: Set<string> } | null> | null = null;
const cache = new Map<string, Promise<number[][] | null>>();
const loadIndex = () => (index ??= fetch('/seoul-crossings/index.json').then((r) => (r.ok ? r.json() : null)).then((j) => (j ? { tile: j.tile, set: new Set<string>(j.tiles) } : null)).catch(() => null));
const tile = (k: string) => { let p = cache.get(k); if (!p) { p = fetch(`/seoul-crossings/${k}.json`).then((r) => (r.ok ? r.json() : null)).then((j) => j?.w ?? null).catch(() => null); cache.set(k, p); } return p; };
/** 사각형(여유 포함)과 겹치는 횡단보도 길 */
export async function crossingsIn(x0: number, z0: number, x1: number, z1: number): Promise<CrossWay[]> {
  const ix = await loadIndex();
  if (!ix) return [];
  const T = ix.tile, out: CrossWay[] = [];
  for (let i = Math.floor((x0 - 60) / T); i <= Math.floor((x1 + 60) / T); i++) for (let j = Math.floor((z0 - 60) / T); j <= Math.floor((z1 + 60) / T); j++) {
    const k = `${i}_${j}`; if (!ix.set.has(k)) continue;
    const w = await tile(k); if (!w) continue;
    for (const a of w) {
      const pts = a.slice(1);
      let hit = false;
      for (let n = 0; n < pts.length && !hit; n += 2) hit = pts[n] > x0 - 30 && pts[n] < x1 + 30 && pts[n + 1] > z0 - 30 && pts[n + 1] < z1 + 30;
      if (hit) out.push({ sig: a[0] === 1, pts });
    }
  }
  return out;
}
