// 칸별 해석 꼴 보관소 + 벽돌 범위 질의 (워커 안에서 씀). three 에 기대지 않음.
import type { GIChunkSource, GIPrism, GIHeightField, GIDeck, GICrown, GIEmitter, GIMesh, Rect } from './primitives.ts';
import { finalizeSource } from './primitives.ts';

/** 한 벽돌(앞치마 포함)에 닿는 꼴 (복셀화가 이 목록만 봄) */
export interface BrickCandidates {
  prisms: GIPrism[];
  fields: GIHeightField[];
  /** 상판: 삼각형 시작 번호 목록과 함께 */
  decks: { deck: GIDeck; tris: Int32Array }[];
  crowns: GICrown[];
  emitters: GIEmitter[];
  /** 메시: 범위에 닿는 삼각형 시작 번호 */
  meshes: { mesh: GIMesh; tris: Int32Array }[];
  /** 속 채우기: 이 기둥 범위 위아래 전부의 눕은 삼각형 (|법선 y| > 0.02) — y 로 거르지 않음 */
  fills: { mesh: GIMesh; tris: Int32Array }[];
}

const BIN = 4;
const binKey = (i: number, k: number) => (i + 32768) * 65536 + (k + 32768);
/** 삼각형마다 단위 법선 y (감는 방향 기준) */
function nyOf(m: GIMesh) {
  if (m.ny) return m.ny;
  const t = m.tris, n = Math.floor(t.length / 9), out = new Float32Array(n);
  let up = 0, dn = 0;
  for (let k = 0; k < n; k++) {
    const i = k * 9, ux = t[i + 3] - t[i], uy = t[i + 4] - t[i + 1], uz = t[i + 5] - t[i + 2], vx = t[i + 6] - t[i], vy = t[i + 7] - t[i + 1], vz = t[i + 8] - t[i + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    out[k] = l > 1e-12 ? ny / l : 0;
    if (ny > 0) up += ny; else dn -= ny;   // 투영 넓이 ×2
  }
  // 바닥 없는 꼴 채우기(2)는 아래를 보는 면이 거의 없을 때만 (위의 15 % 미만) — 다리 상판처럼 밑면이 있는데 일부가 열린 꼴을 강바닥까지 채우지 않게
  if (m.fill === 2 && dn > 0.15 * up) m.fill = 1;
  return (m.ny = out);
}
function binsOf(m: GIMesh) {
  if (m.bins) return m.bins;
  const bins = new Map<number, number[]>(), t = m.tris;
  for (let i = 0; i + 8 < t.length; i += 9) {
    const x0 = Math.floor(Math.min(t[i], t[i + 3], t[i + 6]) / BIN), x1 = Math.floor(Math.max(t[i], t[i + 3], t[i + 6]) / BIN);
    const z0 = Math.floor(Math.min(t[i + 2], t[i + 5], t[i + 8]) / BIN), z1 = Math.floor(Math.max(t[i + 2], t[i + 5], t[i + 8]) / BIN);
    for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) { const k = binKey(a, b); let l = bins.get(k); if (!l) bins.set(k, (l = [])); l.push(i); }
  }
  return (m.bins = bins);
}

const over = (a: Rect, b: Rect) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

export class SourceStore {
  private map = new Map<string, GIChunkSource>();
  /** 칸 내용이 바뀌면 오름 (벽돌 결과가 낡았는지 보는 데) */
  generation = 0;

  set(src: GIChunkSource) { finalizeSource(src); this.map.set(src.key, src); this.generation++; return src.bounds; }
  delete(key: string) { const s = this.map.get(key); if (!s) return null; this.map.delete(key); this.generation++; return s.bounds; }
  has(key: string) { return this.map.has(key); }
  get size() { return this.map.size; }
  keys() { return [...this.map.keys()]; }

  /** rect (x,z) 와 [ylo, yhi] 에 닿는 꼴 */
  query(rect: Rect, ylo: number, yhi: number): BrickCandidates {
    const out: BrickCandidates = { prisms: [], fields: [], decks: [], crowns: [], emitters: [], meshes: [], fills: [] };
    for (const s of this.map.values()) {
      if (!over(s.bounds, rect)) continue;
      for (const p of s.prisms) if (p.y1 >= ylo && p.y0 <= yhi && over(p.bbox!, rect)) out.prisms.push(p);
      // 높이장은 y 로 거르지 않음 (그 아래가 다 흙)
      for (const f of s.fields) if (over(f.bbox!, rect)) out.fields.push(f);
      for (const d of s.decks) {
        if (!over(d.bbox!, rect)) continue;
        const t = d.tris, hit: number[] = [];
        for (let i = 0; i + 8 < t.length; i += 9) {
          const x0 = Math.min(t[i], t[i + 3], t[i + 6]), x1 = Math.max(t[i], t[i + 3], t[i + 6]);
          const z0 = Math.min(t[i + 2], t[i + 5], t[i + 8]), z1 = Math.max(t[i + 2], t[i + 5], t[i + 8]);
          const y0 = Math.min(t[i + 1], t[i + 4], t[i + 7]) - d.thickness, y1 = Math.max(t[i + 1], t[i + 4], t[i + 7]);
          if (x0 <= rect[2] && x1 >= rect[0] && z0 <= rect[3] && z1 >= rect[1] && y1 >= ylo && y0 <= yhi) hit.push(i);
        }
        if (hit.length) out.decks.push({ deck: d, tris: Int32Array.from(hit) });
      }
      for (const c of s.crowns) if (c.x + c.rx >= rect[0] && c.x - c.rx <= rect[2] && c.z + c.rz >= rect[1] && c.z - c.rz <= rect[3] && c.y + c.ry >= ylo && c.y - c.ry <= yhi) out.crowns.push(c);
      for (const m of s.meshes ?? []) {
        const b = m.box!;
        if (b[3] < rect[0] || b[0] > rect[2] || b[5] < rect[1] || b[2] > rect[3] || b[4] < ylo || b[1] > yhi) continue;
        const bins = binsOf(m), seen = new Set<number>(), t = m.tris;
        for (let a = Math.floor(rect[0] / BIN); a <= Math.floor(rect[2] / BIN); a++) for (let c = Math.floor(rect[1] / BIN); c <= Math.floor(rect[3] / BIN); c++) {
          for (const i of bins.get(binKey(a, c)) ?? []) {
            if (seen.has(i)) continue;
            const y0 = Math.min(t[i + 1], t[i + 4], t[i + 7]), y1 = Math.max(t[i + 1], t[i + 4], t[i + 7]);
            if (y1 < ylo || y0 > yhi) continue;
            seen.add(i);
          }
        }
        if (seen.size) out.meshes.push({ mesh: m, tris: Int32Array.from(seen) });
        if (m.fill) {
          const ny = nyOf(m), f: number[] = [], fs = new Set<number>();
          for (let a = Math.floor(rect[0] / BIN); a <= Math.floor(rect[2] / BIN); a++) for (let c = Math.floor(rect[1] / BIN); c <= Math.floor(rect[3] / BIN); c++) {
            for (const i of bins.get(binKey(a, c)) ?? []) if (!fs.has(i) && Math.abs(ny[i / 9]) > 0.02) { fs.add(i); f.push(i); }
          }
          if (f.length) out.fills.push({ mesh: m, tris: Int32Array.from(f) });
        }
      }
      for (const e of s.emitters) if (e.max[0] >= rect[0] && e.min[0] <= rect[2] && e.max[2] >= rect[1] && e.min[2] <= rect[3] && e.max[1] >= ylo && e.min[1] <= yhi) out.emitters.push(e);
    }
    // 높이장: 우선순위 높은 것부터 (겹치면 앞의 것이 이김)
    out.fields.sort((a, b) => b.priority - a.priority);
    return out;
  }
}
