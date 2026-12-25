/**
 * 도로 노선 (고속국도 E · 일반국도 N · 국가지원지방도 S · 지방도 L · 도시고속도로 U · 서울특별시도 C) — OSM 노선 관계에서 뽑은 선 (scripts/seoul/extract-routes.mjs)
 *  · 칸(200m)마다 노선 선 → 지도 길 조각마다 "이 길은 국도 3호선" 을 붙임 (선이 길을 따라 가까이 지나가면)
 *  · 노선번호 그림: Commons 의 한국 노선표지 도안 (public/road-signs/route/<망><번호>.png, 이 PC 안에서만)
 */
type Flat = number[];
export type RouteTag = string; // 'N3', 'E1', 'U88' …
interface RoutesFile { chunk: number; nets: Record<string, string[]>; c: Record<string, (string | number)[][]> }

let data: RoutesFile | null = null;
let loading: Promise<void> | null = null;
const shields = new Map<RouteTag, HTMLImageElement>();
let shieldsLeft = 0;

export function loadRoutes() {
  if (!loading) {
    loading = fetch('/road-signs/routes.json').then((r) => (r.ok ? r.json() : null)).then(async (j: RoutesFile | null) => {
      data = j;
      const idx: Record<string, string> = await fetch('/road-signs/route/index.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
      const keys = Object.keys(idx);
      shieldsLeft = keys.length;
      for (const k of keys) {
        const img = new Image();
        img.onload = img.onerror = () => { shieldsLeft--; };
        img.src = `/road-signs/route/${k}.png`;
        shields.set(k, img);
      }
    }).catch(() => { data = null; });
  }
  return loading;
}
/** 노선 자료와 노선번호 그림이 다 읽혔나 */
export const routesReady = () => !!data && shieldsLeft <= 0;
export const shieldImage = (t: RouteTag) => { const im = shields.get(t); return im && im.complete && im.naturalWidth ? im : null; };
/** 표지에 쓰는 순서: 고속국도 > 일반국도 > 도시고속도로 > 국지도 > 지방도, 번호 작은 것 먼저 */
const RANK: Record<string, number> = { E: 0, N: 1, U: 2, C: 3, S: 4, L: 5 };
export const sortRoutes = (a: RouteTag[]) => [...new Set(a)].sort((x, y) => RANK[x[0]] - RANK[y[0]] || parseInt(x.slice(1)) - parseInt(y.slice(1)));

/** 이 칸(과 둘레) 노선 선 */
function linesNear(cx: number, cz: number) {
  const out: { tag: RouteTag; p: Flat }[] = [];
  if (!data) return out;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    for (const r of data.c[`${cx + a},${cz + b}`] || []) out.push({ tag: `${r[0]}${r[1]}`, p: r.slice(3) as number[] });
  }
  return out;
}
/** 점에서 노선 선까지 거리 — 길 방향(dx,dz)과 나란한(|cos| > 0.7) 선 조각만 (교차로에서 가로지르는 길에 노선이 잘못 붙지 않게) */
const segDist = (x: number, z: number, p: Flat, dx: number, dz: number) => {
  let bd = 1e9;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], vx = p[i + 2] - ax, vz = p[i + 3] - az, L2 = vx * vx + vz * vz;
    if (L2 < 1e-6 || Math.abs((vx * dx + vz * dz) / Math.sqrt(L2)) < 0.7) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
    const d = Math.hypot(x - ax - vx * t, z - az - vz * t); if (d < bd) bd = d;
  }
  return bd;
};
/**
 * 길 조각마다 노선: 조각 위 점 몇 개가 모두 노선 선에서 (폭/2 + 6m) 안이면 그 노선
 * roads: [종류, 폭, 선, …] (칸 자료 그대로), cx·cz: 칸 번호
 */
export function matchRoadRoutes(roads: [string, number, Flat, ...unknown[]][], cx: number, cz: number): RouteTag[][] {
  const lines = linesNear(cx, cz);
  const byTag = new Map<RouteTag, Flat[]>();
  for (const l of lines) { let a = byTag.get(l.tag); if (!a) byTag.set(l.tag, (a = [])); a.push(l.p); }
  return roads.map(([kind, w, p]) => {
    if (!lines.length || !/^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$/.test(kind)) return [];
    // 조각 위 점 (끝은 빼고 4~6개)
    let total = 0; for (let i = 0; i + 3 < p.length; i += 2) total += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    if (total < 4) return [];
    const n = Math.min(6, Math.max(3, Math.floor(total / 15))), samples: [number, number, number, number][] = [];
    for (let k = 1; k <= n; k++) {
      const s = (total * k) / (n + 1); let acc = 0;
      for (let i = 0; i + 3 < p.length; i += 2) { const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); if (acc + L >= s) { const t = (s - acc) / (L || 1); samples.push([p[i] + (p[i + 2] - p[i]) * t, p[i + 1] + (p[i + 3] - p[i + 1]) * t, (p[i + 2] - p[i]) / (L || 1), (p[i + 3] - p[i + 1]) / (L || 1)]); break; } acc += L; }
    }
    const tol = w / 2 + 6, tags = new Set<RouteTag>();
    for (const [tag, ps] of byTag) if (samples.every(([x, z, dx, dz]) => ps.some((pp) => segDist(x, z, pp, dx, dz) < tol))) tags.add(tag);
    return sortRoutes([...tags]);
  });
}
