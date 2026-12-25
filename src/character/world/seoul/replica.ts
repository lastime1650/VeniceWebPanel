// 복제 구역 (public/replica/<구역>.json): 거리뷰로 옮겨 지은 곳
//  · 구역 안에서는 규칙으로 깐 시설(가로등 간격, 가로수 간격, 방호울타리, 교통표지, 도로명판, 볼라드)을 끄고
//    사진에 보이는 것만 spec 대로 세운다 (CLAUDE.md "Seoul map = a replica")
//  · 횡단보도·신호(OSM 실제 점)와 실제 도로안내표지(국토부 자료)는 그대로 둠
import { setCuts } from './cuts';

export type DropKind = 'lamps' | 'streetTrees' | 'fences' | 'regSigns' | 'plates' | 'bollards' | 'signals' | 'tactile';
export interface ReplicaIsland { id: string; kind: 'planted' | 'paved'; ring: number[][]; walks?: number[][]; walkWidth?: number; rail?: boolean; hull?: boolean; objects?: ReplicaObject[]; source?: string; note?: string }
export interface ReplicaObject { kind: string; x: number; z: number; [k: string]: unknown }
export interface ReplicaArea {
  area: string; name?: string;
  center: { lat: number; lon: number }; radius: number;
  /** 규칙 시설(drop)을 끄는 반경 — 거리뷰 지점에서 보이는 둘레까지 (기본 = radius) */
  dropRadius?: number;
  /** 넓은 복제 보도 원 (seoulWorld 보도 판·턱, 2026-12-12 길 감사). 없으면 radius */
  walkRadius?: number;
  drop: DropKind[];
  islands: ReplicaIsland[];
  paving: Record<string, unknown>;
  objects: ReplicaObject[];
  /** 지하차도 (rv-underpass.mjs): 선 점 = [x, z, 깊이, 반폭] */
  underpass?: { name: string; depth: number; tunnel: number[][]; ramps: { line: number[][]; length: number; minDepth?: number }[] }[];
  /** 지도 길 폭 고치기: 이 선 위에 다 놓인 길 조각은 폭 w */
  widthFix?: { w: number; line: number[][]; off?: number }[];
  /** 도로안내표지 자리 고침 (자료 좌표가 틀린 것: 거리뷰로 찾은 자리) */
  signFix?: { id: string; x: number; z: number; pole?: [number, number]; faceBearing?: number }[];
  /** 가로수 자료(서울시 OA-23040) 나무의 높이 고침: 자료 자리 [x, z] 1.5 m 안 나무를 사진에서 잰 꼭대기 높이 h·수관 폭 cw 로 (자리는 자료 그대로) */
  treeFix?: { x: number; z: number; h: number; cw?: number; src?: string }[];
  /** 노면 표시 (yangjae.roads.json — replicaMarks.ts 가 그림) */
  markings?: Record<string, unknown>[];
  /** 건물 (yangjae.buildings.json — 건물 세션이 정함) */
  buildings?: Record<string, unknown>[];
  /** 지도 좌표 (load 때 채움) */
  cx: number; cz: number;
}

const AREAS = ['yangjae'];
let areas: ReplicaArea[] = [];
let ready: Promise<void> | null = null;
let underSegs: { a: number[]; b: number[]; tunnel: boolean }[] = [];
/** underpassDepth 공간 색인 (2026-12-14 terrain-core, 오케스트레이터 배정: 표본마다 모든 구간을 돌던 것 → 칸의 후보만).
 *  구간이 맞을 수 있는 곳 = 구간에서 반폭(두 끝 중 큰 값) 안 → 그 테두리 상자가 닿는 UNDER_CELL 칸마다 구간 번호를 오름차순으로 넣음.
 *  같은 순서로 같은 식을 돌므로 결과는 옛 전체 순회와 비트 단위로 같음 (scripts/seoul/terrain/underpass-index-test.mjs) */
const UNDER_CELL = 16;
let underCells = new Map<number, number[]>();
const underKey = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);
function buildUnderIndex() {
  underCells = new Map();
  underSegs.forEach((s, k) => {
    const e = Math.max(s.a[3], s.b[3]) + 0.01;
    if (!Number.isFinite(e)) return;   // 반폭이 없으면 d < 반폭 이 늘 거짓 → 어디서도 안 맞음
    const ix0 = Math.floor((Math.min(s.a[0], s.b[0]) - e) / UNDER_CELL), ix1 = Math.floor((Math.max(s.a[0], s.b[0]) + e) / UNDER_CELL);
    const iz0 = Math.floor((Math.min(s.a[1], s.b[1]) - e) / UNDER_CELL), iz1 = Math.floor((Math.max(s.a[1], s.b[1]) + e) / UNDER_CELL);
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
      const key = underKey(ix, iz), l = underCells.get(key);
      if (l) l.push(k); else underCells.set(key, [k]);
    }
  });
}

export function loadReplicas(toLocal: (lat: number, lon: number) => { x: number; z: number }) {
  // 구역 spec 은 본 파일 + parts (세션마다 따로 고치는 조각: <구역>.roads.json, <구역>.buildings.json …) — 배열 칸은 이어 붙이고 나머지는 덮음
  const getJ = (u: string) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const withParts = async (a: string) => {
    const main = await getJ(`/replica/${a}.json`);
    if (!main) return null;
    for (const part of (main.parts as string[] | undefined) ?? []) {
      const pj = await getJ(`/replica/${part}`);
      if (!pj) continue;
      for (const [k, v] of Object.entries(pj)) main[k] = Array.isArray(v) && Array.isArray(main[k]) ? [...main[k], ...v] : v;
    }
    return main;
  };
  ready ??= Promise.all(AREAS.map(withParts))
    .then((list) => {
      areas = (list.filter(Boolean) as ReplicaArea[]).map((a) => { const c = toLocal(a.center.lat, a.center.lon); return { ...a, cx: c.x, cz: c.z, islands: a.islands ?? [], objects: a.objects ?? [], drop: a.drop ?? [] }; });
      // 지하차도 진입로 = 땅 구멍
      const rings: [number, number][][] = [];
      for (const a of areas) for (const u of a.underpass ?? []) for (const r of u.ramps) {
        const sides = rampSides(r.line, r.minDepth);
        if (sides.length > 1) rings.push([...sides.map((q) => [q.lx, q.lz] as [number, number]), ...sides.reverse().map((q) => [q.rx, q.rz] as [number, number])]);
      }
      // 지하철 출입구 계단 구멍 (몸체 안쪽)
      for (const a of areas) for (const o of a.objects) if (o.kind === 'subwayExit' && o.style !== 'elevator') rings.push(exitWell(o));
      // 유리 벽 계단 우물 (11번 출구 강남대로 쪽): 고리 그대로 구멍
      for (const a of areas) for (const o of a.objects) if (o.kind === 'glassWell') rings.push((o.ring as number[][]).map(([x, z]) => [x, z] as [number, number]));
      setCuts(rings);
      underSegs = [];
      for (const a of areas) for (const u of a.underpass ?? []) {
        const push = (line: number[][], tunnel: boolean) => { for (let i = 1; i < line.length; i++) underSegs.push({ a: line[i - 1], b: line[i], tunnel }); };
        push(u.tunnel, true);
        for (const r of u.ramps) { const mn = r.minDepth ?? RAMP_MIN; push(r.line.filter((p, i, l) => p[2] >= mn || (i > 0 && l[i - 1][2] >= mn)), false); }
      }
      buildUnderIndex();
    });
  return ready;
}
export const replicaList = () => areas;
export const replicasReady = () => ready ?? Promise.resolve();
export function replicaAt(x: number, z: number): ReplicaArea | null {
  for (const a of areas) if (Math.hypot(x - a.cx, z - a.cz) < a.radius) return a;
  return null;
}
/** 이 자리에서 규칙 시설 kind 를 끄는가 */
/** 자료 가로수 높이 고침 (treeFix) — 없으면 undefined */
export function treeFixAt(x: number, z: number) {
  for (const a of areas) for (const f of a.treeFix ?? []) if (Math.hypot(f.x - x, f.z - z) < 1.5) return f;
  return undefined;
}
export function dropsAt(kind: DropKind, x: number, z: number) {
  for (const a of areas) if (Math.hypot(x - a.cx, z - a.cz) < (a.dropRadius ?? a.radius) && a.drop.includes(kind)) return true;
  return false;
}
/** 칸(사각형)과 겹치는 복제 구역들 */
export function replicasIn(x0: number, z0: number, x1: number, z1: number) {
  return areas.filter((a) => a.cx + a.radius > x0 && a.cx - a.radius < x1 && a.cz + a.radius > z0 && a.cz - a.radius < z1);
}

/** 진입로 선 → 점마다 가운데·방향·양쪽 벽 자리 (깊이 MIN 이상인 데까지, 끝은 깊이 MIN 자리로 보간) */
export const RAMP_MIN = 0.25;
/** minDepth (2026-12-12 길 감사): 지면 높이로 끝나는 진입로는 명세 ramps[i].minDepth (예 0.02) 로 끝 턱을 없앰. 없으면 RAMP_MIN */
export function rampSides(line: number[][], minDepth: number = RAMP_MIN) {
  const out: { x: number; z: number; depth: number; fy?: number; hw: number; nx: number; nz: number; lx: number; lz: number; rx: number; rz: number }[] = [];
  let pts = line;
  const MIN = minDepth;
  const k = pts.findIndex((p) => p[2] < MIN);
  if (k > 0) {
    const a = pts[k - 1], b = pts[k], t = (a[2] - MIN) / (a[2] - b[2] || 1);
    const cut = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, MIN, a[3] + (b[3] - a[3]) * t];
    if (a[4] != null && b[4] != null) cut.push(a[4] + (b[4] - a[4]) * t);   // 절대 바닥 y (floorAbs) 도 같이 자름
    pts = [...pts.slice(0, k), cut];
  }
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q0 = pts[Math.max(0, i - 1)], q1 = pts[Math.min(pts.length - 1, i + 1)];
    let dx = q1[0] - q0[0], dz = q1[1] - q0[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const nx = -dz, nz = dx, hw = p[3];
    out.push({ x: p[0], z: p[1], depth: p[2], fy: p[4], hw, nx, nz, lx: p[0] + nx * hw, lz: p[1] + nz * hw, rx: p[0] - nx * hw, rz: p[1] - nz * hw });
  }
  return out;
}
/** 서버 칸의 길 폭 고치기 (복제 구역 widthFix: 점이 모두 그 선 1m 안이면)
 *  off (m, 선택): 가운데 선을 옆으로 옮김 — 길 방향의 오른쪽이 + (한쪽 연석만 맞출 때: w 를 줄이고 off 로 반대쪽 끝을 그대로) */
export function fixRoadWidths(roads: [string, number, number[], number, string | null][]) {
  const fixes = areas.flatMap((a) => a.widthFix ?? []);
  if (!fixes.length) return;
  for (const r of roads) {
    const p = r[2];
    for (const f of fixes) {
      let ok = true;
      for (let k = 0; k < p.length && ok; k += 2) {
        let m = 1e9;
        for (let i = 0; i + 1 < f.line.length; i++) {
          const [ax, az] = f.line[i], [bx, bz] = f.line[i + 1], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
          const t = Math.max(0, Math.min(1, ((p[k] - ax) * vx + (p[k + 1] - az) * vz) / L2));
          m = Math.min(m, Math.hypot(p[k] - ax - vx * t, p[k + 1] - az - vz * t));
        }
        ok = m < 1.0;
      }
      if (ok) { r[1] = f.w; if (f.off && !shifted.has(p)) { shiftRoad(p, f.off); shifted.add(p); } break; }
    }
  }
}

/** 이미 옮긴 점 배열 (같은 칸 자료가 다시 쓰여도 두 번 옮기지 않게) */
const shifted = new WeakSet<number[]>();
/** 길 점들(x,z 평탄 배열)을 방향의 오른쪽으로 d m 옮김 (꼭짓점은 앞뒤 마디 법선의 평균) — rv-islands.mjs 에 같은 식 */
export function shiftRoad(p: number[], d: number) {
  const n = p.length / 2, q = p.slice();
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    let dx = q[b * 2] - q[a * 2], dz = q[b * 2 + 1] - q[a * 2 + 1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    p[i * 2] = q[i * 2] - dz * d; p[i * 2 + 1] = q[i * 2 + 1] + dx * d;
  }
}

/** 지하차도 바닥 깊이 (그 자리가 진입로 — tunnel=true 면 터널도 — 안이면 지면에서 몇 m 아래, 아니면 null)
 *  groundY (2026-12-12, 길 감사): ground=3d 일 때 부르는 쪽이 그 자리 3D 땅 높이를 줌 → 점에 절대 바닥 y(5번째 값, floorAbs)가 있으면
 *  depth = groundY − 바닥 y (3D 땅이 진입로 파인 곳을 따라 내려가 있어 상대 depth 를 또 빼면 4 m 넘게 깊어지던 것). 안 주면 예전 그대로 */
export function underpassDepth(x: number, z: number, tunnel = false, groundY?: number): number | null {
  let best: number | null = null, bd = 1e9;
  const cand = underCells.get(underKey(Math.floor(x / UNDER_CELL), Math.floor(z / UNDER_CELL)));
  if (!cand) return null;
  for (const k of cand) {
    const s = underSegs[k];
    if (s.tunnel && !tunnel) continue;
    const [ax, az, da, ha] = s.a, [bx, bz, db, hb] = s.b, vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
    const t = ((x - ax) * vx + (z - az) * vz) / L2;
    if (t < -0.05 || t > 1.05) continue;
    const tc = Math.max(0, Math.min(1, t)), d = Math.hypot(x - ax - vx * tc, z - az - vz * tc);
    if (d < ha + (hb - ha) * tc && d < bd) {
      bd = d;
      const fa = s.a[4], fb = s.b[4];
      best = groundY != null && fa != null && fb != null ? groundY - (fa + (fb - fa) * tc) : da + (db - da) * tc;
    }
  }
  return best;
}

/** 출입구 계단 구멍 (사각형): 점에서 bodyBearing 쪽으로 s0~len, 안쪽 폭 2.4m */
export function exitWell(o: ReplicaObject): [number, number][] {
  const b = ((o.bodyBearing as number) * Math.PI) / 180, fx = Math.sin(b), fz = -Math.cos(b), nx = -fz, nz = fx;
  const s0 = o.style === 'line3kiosk' ? 1.7 : 0.4, s1 = (o.len as number) - 0.4, hw = 1.2;
  return [[s0, hw], [s1, hw], [s1, -hw], [s0, -hw]].map(([a, c]) => [o.x + fx * a + nx * c, o.z + fz * a + nz * c] as [number, number]);
}

/** 도로안내표지 자리 고침 (복제 구역 signFix) */
export function signFixOf(id: string) {
  for (const a of areas) for (const f of a.signFix ?? []) if (f.id === id) return f;
  return null;
}
