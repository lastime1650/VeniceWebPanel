// 복제 구역 시설물에 몸이 부딪히게 (영상통화 무대: 그녀가 걷는 양재 거리) — 2026-12-11
//  복제 구역에서는 규칙 시설(가로수·가로등·펜스 …)을 끄고 명세(objects)로 바꿔 그리므로, 걷기 장애물도 명세에서 만든다.
//  모양: 기둥·나무 = 원(post), 상자·고리·지하철 출구 계단 우물 = 막힌 다각형(solid, 안으로 못 들어감), 난간처럼 긴 것 = 선(wall)
//  치수는 명세 값(w·d·len·ring·line) 그대로, 명세에 없는 굵기만 표준 크기 (가로등 기둥 지름 ~0.3 m 등)
import type { ReplicaArea, ReplicaObject } from './replica';
import { exitWell } from './replica';

type Flat = number[];
export interface Post { x: number; z: number; r: number; name: string }
export interface Solid { pts: Flat; bb: [number, number, number, number]; name: string }
export interface Wall { pts: Flat; bb: [number, number, number, number]; r: number; name: string }
export interface Collide { posts: Post[]; solids: Solid[]; walls: Wall[] }

/** 기둥처럼 한 점에 선 것: 반지름(몸이 닿는 굵기, m) · 이름 */
const POST: Record<string, [number, string]> = {
  lamp: [0.2, '가로등'], pole: [0.2, '기둥'], regSign: [0.12, '표지판 기둥'], signalMast: [0.3, '신호등 기둥'], pedSignal: [0.15, '보행 신호등 기둥'],
  flagPole: [0.12, '깃대'], utilityPole: [0.25, '전봇대'], hydrant: [0.25, '소화전'], mirror: [0.1, '반사경 기둥'], bannerPost: [0.12, '현수막 기둥'],
  fingerPost: [0.12, '안내 기둥'], nameSign: [0.12, '도로명판 기둥'], roadGuide: [0.25, '도로 안내 표지 기둥'], figure: [0.35, '조형물'], tree: [0.45, '나무'],
  shadeUmbrella: [0.15, '그늘막 기둥'],
};
/** 상자: 앞(faceBearing) 방향 깊이 d, 옆 폭 w — 명세에 없으면 [w, d] 기본 */
const BOX: Record<string, [number, number, string]> = {
  cabinet: [1, 0.6, '분전함'], adBooth: [3, 1.6, '광고 부스'], trailer: [4.5, 2, '트레일러'], vendorStall: [3, 2, '노점'], block: [0.7, 0.5, '돌'],
  stoneMonument: [3.8, 0.9, '표지석'], liftTower: [2.3, 2.8, '엘리베이터 탑'], coolingTowers: [9, 4, '냉각탑'], busShelter: [6, 1.6, '버스 정류장 쉘터'],
};
/** 선: 굵기(반지름) · 이름 */
const LINE: Record<string, [number, string]> = { railing: [0.15, '난간'], bikeDocks: [0.35, '자전거 거치대'], railBanner: [0.15, '난간 현수막'], letters: [0.3, '글자 조형물'] };

const bbOf = (f: Flat): [number, number, number, number] => {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < f.length; i += 2) { x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]); z0 = Math.min(z0, f[i + 1]); z1 = Math.max(z1, f[i + 1]); }
  return [x0, z0, x1, z1];
};
const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
/** 방위(도, 북 = 0, 시계 방향) → 앞 방향 (x, z) — 지도는 북 = −z */
const fwdOf = (deg: number) => { const b = (deg * Math.PI) / 180; return [Math.sin(b), -Math.cos(b)] as const; };
/** 가운데 (x, z), 앞 방위 쪽 깊이 d, 옆 폭 w 인 상자 → 다각형 */
function box(x: number, z: number, w: number, d: number, bearing: number): Flat {
  const [fx, fz] = fwdOf(bearing), nx = -fz, nz = fx, out: Flat = [];
  for (const [a, c] of [[d / 2, w / 2], [d / 2, -w / 2], [-d / 2, -w / 2], [-d / 2, w / 2]]) out.push(x + fx * a + nx * c, z + fz * a + nz * c);
  return out;
}
/** 다각형을 가운데에서 바깥으로 m 만큼 키움 (벽 두께) */
function grow(f: Flat, m: number): Flat {
  let cx = 0, cz = 0; const n = f.length / 2;
  for (let i = 0; i < f.length; i += 2) { cx += f[i] / n; cz += f[i + 1] / n; }
  const out: Flat = [];
  for (let i = 0; i < f.length; i += 2) { const dx = f[i] - cx, dz = f[i + 1] - cz, L = Math.hypot(dx, dz) || 1; out.push(f[i] + (dx / L) * m, f[i + 1] + (dz / L) * m); }
  return out;
}
const flatOf = (pts: unknown): Flat | null => {
  if (!Array.isArray(pts)) return null;
  const out: Flat = [];
  for (const p of pts) if (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number') out.push(p[0], p[1]);
  return out.length >= 4 ? out : null;
};

function build(objects: ReplicaObject[]): Collide {
  const c: Collide = { posts: [], solids: [], walls: [] };
  const solid = (pts: Flat | null, name: string) => { if (pts && pts.length >= 6) c.solids.push({ pts, bb: bbOf(pts), name }); };
  for (const o of objects) {
    const k = o.kind, x = num(o.x, NaN), z = num(o.z, NaN), has = isFinite(x) && isFinite(z);
    const post = POST[k], bx = BOX[k], ln = LINE[k];
    if (post && has) c.posts.push({ x, z, r: post[0], name: post[1] });
    else if (bx && has) {
      // 쉘터·냉각탑은 길이(len)가 옆 폭, 깊이(depth)가 앞뒤
      const w = num(o.len ?? o.w, bx[0]), d = num(o.depth ?? o.d, bx[1]);
      solid(box(x, z, w, d, num(o.faceBearing ?? o.bearing, 0)), bx[2]);
    } else if (ln) {
      const pts = flatOf(o.line);
      if (pts) c.walls.push({ pts, bb: bbOf(pts), r: ln[0], name: ln[1] });
    } else if (k === 'planter' || k === 'bin') {
      if (has) c.posts.push({ x, z, r: num(o.w, 0.7) / 2, name: k === 'planter' ? '화분' : '쓰레기통' });
    } else if (k === 'crates' && has) c.posts.push({ x, z, r: 1, name: '쌓인 상자' });
    else if (k === 'bollards' || k === 'delineators') {
      for (const p of (o.pts as number[][] | undefined) ?? []) if (Array.isArray(p)) c.posts.push({ x: p[0], z: p[1], r: k === 'bollards' ? 0.12 : 0.08, name: k === 'bollards' ? '볼라드' : '시선 유도봉' });
    } else if (k === 'hedgeBed' || k === 'glassWell') solid(flatOf(o.ring), k === 'hedgeBed' ? '화단' : '계단 유리벽');
    else if (k === 'subwayExit' && has && o.style !== 'elevator' && typeof o.bodyBearing === 'number' && typeof o.len === 'number') {
      // 계단 우물(땅 구멍) + 둘레 벽 0.35 m — 출구 안으로는 걸어 들어가지 않음
      solid(grow(exitWell(o).flat(), 0.35), `지하철 ${o.ref ?? ''}번 출구`.replace(' 번', ''));
    }
  }
  return c;
}

const cache = new WeakMap<ReplicaArea, Collide>();
/** 구역의 부딪힘 모양 (처음 물을 때 한 번 만듦) */
export function collideOf(a: ReplicaArea): Collide {
  let c = cache.get(a);
  if (!c) { c = build(a.objects ?? []); cache.set(a, c); }
  return c;
}

export function inFlat(f: Flat, x: number, z: number) {
  let c = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i], zi = f[i + 1], xj = f[j], zj = f[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
/** 열린 선 위 가장 가까운 점 */
export function nearestOnLine(f: Flat, x: number, z: number) {
  let best = { x, z, d: Infinity };
  for (let i = 2; i < f.length; i += 2) {
    const ax = f[i - 2], az = f[i - 1], dx = f[i] - ax, dz = f[i + 1] - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { x: px, z: pz, d };
  }
  return best;
}
