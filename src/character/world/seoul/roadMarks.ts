/**
 * 차선 정리
 *  1) 일방 두 쪽(왕복 분리 큰길의 양쪽 차로) 폭 맞추기: 서버는 차로 수 표기가 없으면 기본 폭(primary 18m)을 써서
 *     마주 보는 두 쪽이 서로 겹침 → 차선이 엇갈려 엉킴. 두 가운데선 사이 거리만큼으로 줄임 (둘이 가운데선에서 딱 만나게)
 *  2) 교차로 지도: 방향이 다른 찻길이 겹치는 곳(교차로 안)은 차선·중앙선을 그리지 않음 (실제 서울 교차로처럼 상자 안은 비움)
 *     칸마다 0.5m 간격 400×400 R8 텍스처: 255 = 교차로 안, 거기서 3m 멀어지며 0
 */
import * as THREE from 'three';
import { replicaList } from './replica';

type Road = [string, number, number[], number, string | null];
const CARK = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$/;

export function normalizeOneway(roads: Road[]) {
  const ow = roads.filter((r) => CARK.test(r[0]) && (r[3] & 2) && r[1] >= 5);
  const wide = ow.filter((r) => r[1] >= 12);            // 기본 폭(차로 수 표기 없음)으로 넓게 잡힌 쪽만 줄임
  const dirAt = (p: number[], k: number) => { const i = Math.min(k, p.length - 4); const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L]; };
  for (const a of wide) {
    const p = a[2];
    const seps: number[] = [];
    for (let k = 0; k + 3 < p.length; k += 2) {
      const L = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]);
      const n = Math.max(1, Math.floor(L / 5));
      const [dx, dz] = dirAt(p, k);
      for (let s = 0; s < n; s++) {
        const t = (s + 0.5) / n, x = p[k] + (p[k + 2] - p[k]) * t, z = p[k + 1] + (p[k + 3] - p[k + 1]) * t;
        let best = Infinity;
        for (const b of ow) {
          if (b === a) continue;
          const q = b[2];
          for (let i = 0; i + 3 < q.length; i += 2) {
            const vx = q[i + 2] - q[i], vz = q[i + 3] - q[i + 1], L2 = vx * vx + vz * vz || 1;
            const tt = ((x - q[i]) * vx + (z - q[i + 1]) * vz) / L2;
            if (tt < 0 || tt > 1) continue;
            const Lb = Math.sqrt(L2), cos = (dx * vx + dz * vz) / Lb;
            if (cos > -0.8) continue;                                     // 마주 보는 쪽만
            const d = Math.hypot(x - q[i] - vx * tt, z - q[i + 1] - vz * tt);
            if (d < (a[1] + b[1]) / 2 && d < best) best = d;
          }
        }
        if (best < Infinity) seps.push(best);
      }
    }
    if (seps.length >= 2) {
      seps.sort((x, y) => x - y);
      const s = seps[Math.floor(seps.length * 0.3)];
      a[1] = Math.max(7, Math.min(a[1], s));
    }
  }
}

const N = 400, RES = 0.5, FADE = 3;
/** 칸(x0,z0 ~ +200) 교차로 지도. roads = 둘레 칸 길까지 (가장자리 교차로를 놓치지 않게) */
export function junctionMask(roads: Road[], x0: number, z0: number, crossWays: { pts: number[] }[] = []) {
  const ang = new Float32Array(N * N).fill(NaN);
  const jun = new Uint8Array(N * N);
  for (const [kind, w, p] of roads) {
    if (!CARK.test(kind) || w < 5) continue;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3];
      const vx = bx - ax, vz = bz - az, L = Math.hypot(vx, vz); if (L < 0.05) continue;
      const ux = vx / L, uz = vz / L, hw = w / 2 + 0.3;
      const a = Math.atan2(uz, ux);
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - hw - x0) / RES)), i1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + hw - x0) / RES));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - hw - z0) / RES)), j1 = Math.min(N - 1, Math.ceil((Math.max(az, bz) + hw - z0) / RES));
      for (let j = j0; j <= j1; j++) {
        const z = z0 + (j + 0.5) * RES;
        for (let i = i0; i <= i1; i++) {
          const x = x0 + (i + 0.5) * RES;
          const t = (x - ax) * ux + (z - az) * uz;
          if (t < -0.5 || t > L + 0.5) continue;
          if (Math.abs((x - ax) * uz - (z - az) * ux) > hw) continue;
          const o = j * N + i, a0 = ang[o];
          if (Number.isNaN(a0)) ang[o] = a;
          else if (Math.abs(Math.cos(a - a0)) < 0.86) jun[o] = 1;          // 30° 넘게 다른 길이 겹침 = 교차로
        }
      }
    }
  }
  // 교차점: 서로 다른 길(30° 넘게 꺾임)의 선분이 엇갈리는 곳, 길 조각 끝이 다른 길 위에 놓인 곳(T자) → 두 길 폭의 큰 쪽 반지름 원
  const car = roads.filter((r) => CARK.test(r[0]) && r[1] >= 5);
  const segs: { ax: number; az: number; bx: number; bz: number; w: number; r: number; ux: number; uz: number; L: number }[] = [];
  car.forEach((rd, ri) => { const p = rd[2]; for (let k = 0; k + 3 < p.length; k += 2) { const vx = p[k + 2] - p[k], vz = p[k + 3] - p[k + 1], L = Math.hypot(vx, vz); if (L > 0.05) segs.push({ ax: p[k], az: p[k + 1], bx: p[k + 2], bz: p[k + 3], w: rd[1], r: ri, ux: vx / L, uz: vz / L, L }); } });
  const pts: [number, number, number][] = [];
  const near = (s: typeof segs[number]) => s.ax > x0 - 40 && s.ax < x0 + 240 && s.az > z0 - 40 && s.az < z0 + 240 || s.bx > x0 - 40 && s.bx < x0 + 240 && s.bz > z0 - 40 && s.bz < z0 + 240;
  const S = segs.filter(near);
  for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
    const a = S[i], c = S[j];
    if (a.r === c.r || Math.abs(a.ux * c.ux + a.uz * c.uz) > 0.86) continue;
    // 선분 교차
    const den = a.ux * c.uz - a.uz * c.ux;
    const t = ((c.ax - a.ax) * c.uz - (c.az - a.az) * c.ux) / den, u = ((c.ax - a.ax) * a.uz - (c.az - a.az) * a.ux) / den;
    const R = Math.max(a.w, c.w) / 2 + 1.5;
    if (t > -a.w / 2 && t < a.L + a.w / 2 && u > -c.w / 2 && u < c.L + c.w / 2) {
      // 끝을 넘어 이어지는 교차는 끝이 상대 길 폭 안일 때만 (T자)
      const ex = a.ax + a.ux * t, ez = a.az + a.uz * t;
      const inA = t >= 0 && t <= a.L, inC = u >= 0 && u <= c.L;
      if (inA && inC) pts.push([ex, ez, R]);
      else if ((inA || t > -c.w / 2 && t < a.L + c.w / 2) && (inC || u > -a.w / 2 && u < c.L + a.w / 2)) pts.push([ex, ez, R]);
    }
  }
  for (const [px, pz, R] of pts) {
    const i0 = Math.max(0, Math.floor((px - R - x0) / RES)), i1 = Math.min(N - 1, Math.ceil((px + R - x0) / RES));
    const j0 = Math.max(0, Math.floor((pz - R - z0) / RES)), j1 = Math.min(N - 1, Math.ceil((pz + R - z0) / RES));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(x0 + (i + 0.5) * RES - px, z0 + (j + 0.5) * RES - pz) < R) jun[j * N + i] = 1;
  }
  // 교차로 상자: 증거 점(겹침 칸·교차점·횡단보도 길 위 찻길 점)을 20m 안끼리 묶어 볼록 껍질로 채움
  //  (실제 교차로는 네 변 횡단보도 안쪽 전체가 차선 없는 상자) — 너무 큰 무리(15000m² 넘음)는 껍질 대신 점만
  const ev: [number, number][] = [];
  for (let j = 0; j < N; j += 4) for (let i = 0; i < N; i += 4) if (jun[j * N + i]) ev.push([x0 + (i + 0.5) * RES, z0 + (j + 0.5) * RES]);
  for (const [px, pz] of pts) ev.push([px, pz]);
  const onCar = (x: number, z: number) => S.some((s) => { const t = (x - s.ax) * s.ux + (z - s.az) * s.uz; return t > -1 && t < s.L + 1 && Math.abs((x - s.ax) * s.uz - (z - s.az) * s.ux) < s.w / 2; });
  for (const cw of crossWays) for (let k = 0; k + 3 < cw.pts.length; k += 2) {
    const ax = cw.pts[k], az = cw.pts[k + 1], bx = cw.pts[k + 2], bz = cw.pts[k + 3], L = Math.hypot(bx - ax, bz - az);
    for (let s = 0; s <= L; s += 2) { const x = ax + (bx - ax) * (s / (L || 1)), z = az + (bz - az) * (s / (L || 1)); if (x > x0 - 30 && x < x0 + 230 && z > z0 - 30 && z < z0 + 230 && onCar(x, z)) ev.push([x, z]); }
  }
  const parent = ev.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const cell = new Map<string, number[]>();
  ev.forEach(([x, z], i) => { const k = `${Math.floor(x / 20)},${Math.floor(z / 20)}`; (cell.get(k) ?? cell.set(k, []).get(k)!).push(i); });
  ev.forEach(([x, z], i) => {
    const cx = Math.floor(x / 20), cz = Math.floor(z / 20);
    for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (const j of cell.get(`${cx + a},${cz + c}`) ?? []) if (j > i && Math.hypot(ev[j][0] - x, ev[j][1] - z) < 20) parent[find(j)] = find(i);
  });
  const groups = new Map<number, [number, number][]>();
  ev.forEach((p, i) => { const r = find(i); (groups.get(r) ?? groups.set(r, []).get(r)!).push(p); });
  for (const g of groups.values()) {
    if (g.length < 3) continue;
    const h = hull(g);
    let area = 0; for (let i = 0, j = h.length - 1; i < h.length; j = i++) area += (h[j][0] + h[i][0]) * (h[j][1] - h[i][1]); area = Math.abs(area / 2);
    if (area < 20 || area > 15000) continue;
    const xs = h.map((p) => p[0]), zs = h.map((p) => p[1]);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - x0) / RES)), i1 = Math.min(N - 1, Math.ceil((Math.max(...xs) - x0) / RES));
    const j0 = Math.max(0, Math.floor((Math.min(...zs) - z0) / RES)), j1 = Math.min(N - 1, Math.ceil((Math.max(...zs) - z0) / RES));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = x0 + (i + 0.5) * RES, z = z0 + (j + 0.5) * RES;
      let inside = true;
      for (let a = 0, b = h.length - 1; a < h.length; b = a++) if ((h[a][0] - h[b][0]) * (z - h[b][1]) - (h[a][1] - h[b][1]) * (x - h[b][0]) < 0) { inside = false; break; }
      if (inside) jun[j * N + i] = 1;
    }
  }
  // 복제 구역 안: 규칙 차선 없음 — 거리뷰에서 옮긴 표시만 (replicaMarks.ts)
  for (const a of replicaList()) {
    const i0 = Math.max(0, Math.floor((a.cx - a.radius - x0) / RES)), i1 = Math.min(N - 1, Math.ceil((a.cx + a.radius - x0) / RES));
    const j0 = Math.max(0, Math.floor((a.cz - a.radius - z0) / RES)), j1 = Math.min(N - 1, Math.ceil((a.cz + a.radius - z0) / RES));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(x0 + (i + 0.5) * RES - a.cx, z0 + (j + 0.5) * RES - a.cz) < a.radius) jun[j * N + i] = 1;
  }
  // 2026-12-10 (사용자 지적 L11): 복제 차선 모형은 원 밖으로도 이어짐 (교차로·차로 변경점까지) — 그 차선 선 둘레 3.5 m (차로 폭 ≈ 3.2 m 라 찻길 전체)
  //  에서도 규칙 차선을 지움. 두 차선 체계가 겹쳐 보이지 않게 (원 밖은 복제 선이 끝난 뒤부터 규칙 차선)
  const BUF = 3.5;
  for (const a of replicaList()) for (const m of (a.markings ?? []) as { t?: string; c?: string; pts?: number[][] }[]) {
    if (m.t !== 'line' || !m.pts || !['w', 'y', 'b', 'B'].includes(m.c ?? '')) continue;
    for (let k = 1; k < m.pts.length; k++) {
      const [ax, az] = m.pts[k - 1], [bx, bz] = m.pts[k];
      if (Math.hypot((ax + bx) / 2 - a.cx, (az + bz) / 2 - a.cz) < a.radius - BUF) continue;   // 원 안은 이미 지움
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - BUF - x0) / RES)), i1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + BUF - x0) / RES));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - BUF - z0) / RES)), j1 = Math.min(N - 1, Math.ceil((Math.max(az, bz) + BUF - z0) / RES));
      if (i0 > i1 || j0 > j1) continue;
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = x0 + (i + 0.5) * RES, z = z0 + (j + 0.5) * RES, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
        if (Math.hypot(x - ax - vx * t, z - az - vz * t) < BUF) jun[j * N + i] = 1;
      }
    }
  }
  // 교차로에서 멀어지는 거리 (2-pass chamfer, 칸 단위) → 0..FADE m 동안 255 → 0
  const INF = 1e6, d = new Float32Array(N * N);
  for (let o = 0; o < N * N; o++) d[o] = jun[o] ? 0 : INF;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = j * N + i; let v = d[o];
    if (i > 0) v = Math.min(v, d[o - 1] + 1); if (j > 0) v = Math.min(v, d[o - N] + 1);
    if (i > 0 && j > 0) v = Math.min(v, d[o - N - 1] + 1.414); if (i < N - 1 && j > 0) v = Math.min(v, d[o - N + 1] + 1.414);
    d[o] = v;
  }
  for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) {
    const o = j * N + i; let v = d[o];
    if (i < N - 1) v = Math.min(v, d[o + 1] + 1); if (j < N - 1) v = Math.min(v, d[o + N] + 1);
    if (i < N - 1 && j < N - 1) v = Math.min(v, d[o + N + 1] + 1.414); if (i > 0 && j < N - 1) v = Math.min(v, d[o + N - 1] + 1.414);
    d[o] = v;
  }
  const px = new Uint8Array(N * N);
  for (let o = 0; o < N * N; o++) px[o] = Math.round(255 * Math.max(0, 1 - (d[o] * RES) / FADE));
  const tex = new THREE.DataTexture(px, N, N, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
}
export const JMASK = { N, RES };

/** 볼록 껍질 (반시계, monotone chain) */
function hull(p: [number, number][]) {
  p = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
