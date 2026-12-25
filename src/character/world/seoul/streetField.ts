/**
 * 칸(200m)의 "찻길까지 거리" 지도 (1m 간격 201×201): 연석 있는 찻길(폭 6m 이상) 전체를 하나로 합친 모양.
 *  d < 0 찻길 안, 0 ≤ d < SW 인도, d ≥ SW 그 밖 (건물 쪽 땅).
 *  · 길끼리 만나는 곳은 부드러운 최솟값(smin, 반지름 K)으로 → 교차로 모서리 연석이 둥글게 (실제 서울 교차로처럼)
 *  · 같은 길의 조각끼리는 그냥 최솟값 (이음매가 부풀지 않게)
 *  이 지도로: 아스팔트 바닥(d<0만), 인도 판(0~SW, 15cm 위), 연석 세로 면(d=0 등고선), 인도 바깥 턱(d=SW)
 */
import * as THREE from 'three';

export const SF_N = 201;        // 한 변 표본 수 (1m)
export const SF_SIZE = 200;
export const SW = 3.4;          // 인도 폭 (m)
const K = 3.0;                  // 교차로 모서리 둥글기
const REACH = 11;               // 이보다 멀면 계산 안 함 (복제 구역 넓은 보도 WIDE 9.5m 까지 매끈하게)
const LO = -6, HI = 10;         // 저장 범위

export interface FieldRoad { pts: number[]; w: number; id: number }
export interface StreetField { x0: number; z0: number; d: Float32Array; tex: THREE.DataTexture; w?: Float32Array }

const smin = (a: number, b: number) => { const h = Math.max(K - Math.abs(a - b), 0) / K; return Math.min(a, b) - h * h * K * 0.25; };

/** 다각형까지 부호 거리 (안 < 0) */
function polySd(poly: number[][], x: number, z: number) {
  let m = Infinity, inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j], [bx, bz] = poly[i], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
    m = Math.min(m, Math.hypot(x - ax - vx * t, z - az - vz * t));
    if ((az > z) !== (bz > z) && x < ax + ((z - az) / (bz - az)) * vx) inside = !inside;
  }
  return inside ? -m : m;
}

/**
 * raised: 복제 구역 raised 다각형 (인도로 되돌릴 곳, 아래 참고).
 * fills: 복제 구역 roadFill 다각형 ([[x,z],…], 지도 좌표) — 길 조각이 없어도 찻길 바닥인 곳 (교차로 한가운데 등).
 *  길 거리와 smin 으로 합쳐서 연석·인도 판 없이 아스팔트가 덮음.
 */
export function streetField(roads: FieldRoad[], x0: number, z0: number, fills: number[][][] = [], raised: number[][][] = []): StreetField {
  const N = SF_N, step = SF_SIZE / (N - 1);
  // 10m 칸마다 가까운 조각 목록
  const B = 20, bs = SF_SIZE / B;
  const buckets: number[][] = Array.from({ length: B * B }, () => []);
  const segs: number[] = []; // ax, az, bx, bz, hw, id
  for (const r of roads) {
    const p = r.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const k = segs.length / 6;
      segs.push(p[i], p[i + 1], p[i + 2], p[i + 3], r.w / 2, r.id);
      const reach = r.w / 2 + REACH;
      const bx0 = Math.max(0, Math.floor((Math.min(p[i], p[i + 2]) - reach - x0) / bs)), bx1 = Math.min(B - 1, Math.floor((Math.max(p[i], p[i + 2]) + reach - x0) / bs));
      const bz0 = Math.max(0, Math.floor((Math.min(p[i + 1], p[i + 3]) - reach - z0) / bs)), bz1 = Math.min(B - 1, Math.floor((Math.max(p[i + 1], p[i + 3]) + reach - z0) / bs));
      for (let a = bz0; a <= bz1; a++) for (let b = bx0; b <= bx1; b++) buckets[a * B + b].push(k);
    }
  }
  // 같은 길끼리 모이게 (id 순)
  for (const bk of buckets) bk.sort((a, b) => segs[a * 6 + 5] - segs[b * 6 + 5]);
  const d = new Float32Array(N * N);
  for (let j = 0; j < N; j++) {
    const z = z0 + j * step, bj = Math.min(B - 1, Math.floor((z - z0) / bs));
    for (let i = 0; i < N; i++) {
      const x = x0 + i * step, bi = Math.min(B - 1, Math.floor((x - x0) / bs));
      const list = buckets[bj * B + bi];
      if (!list.length) { d[j * N + i] = HI; continue; }
      let total = HI, cur = HI, curId = -1;
      for (const k of list) {
        const o = k * 6, ax = segs[o], az = segs[o + 1], vx = segs[o + 2] - ax, vz = segs[o + 3] - az;
        const L2 = vx * vx + vz * vz;
        const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)) : 0;
        const dist = Math.hypot(x - ax - vx * t, z - az - vz * t) - segs[o + 4];
        const id = segs[o + 5];
        if (id !== curId) { if (curId >= 0) total = smin(total, cur); cur = dist; curId = id; } else if (dist < cur) cur = dist;
      }
      if (curId >= 0) total = smin(total, cur);
      d[j * N + i] = Math.max(LO, Math.min(HI, total));
    }
  }
  for (const poly of fills) {
    if (poly.length < 3) continue;
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const [x, z] of poly) { mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mnz = Math.min(mnz, z); mxz = Math.max(mxz, z); }
    const i0 = Math.max(0, Math.floor((mnx - REACH - x0) / step)), i1 = Math.min(N - 1, Math.ceil((mxx + REACH - x0) / step));
    const j0 = Math.max(0, Math.floor((mnz - REACH - z0) / step)), j1 = Math.min(N - 1, Math.ceil((mxz + REACH - z0) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * N + i;
      d[k] = Math.max(LO, Math.min(HI, smin(d[k], polySd(poly, x0 + i * step, z0 + j * step))));
    }
  }
  // raised: 복제 구역 '인도 다각형' — 길 폭 자료가 넓어 연석이 사진보다 바깥에 생기는 곳에서, 사진에서 잰 연석선 안쪽을 인도로 되돌림
  //  (d = max(d, −sd): 다각형 안은 인도, 가장자리가 새 연석선). 길 하나 전체 폭을 바꾸면 다른 곳이 틀어지는 경우에만 씀
  for (const poly of raised) {
    if (poly.length < 3) continue;
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const [x, z] of poly) { mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mnz = Math.min(mnz, z); mxz = Math.max(mxz, z); }
    const i0 = Math.max(0, Math.floor((mnx - REACH - x0) / step)), i1 = Math.min(N - 1, Math.ceil((mxx + REACH - x0) / step));
    const j0 = Math.max(0, Math.floor((mnz - REACH - z0) / step)), j1 = Math.min(N - 1, Math.ceil((mxz + REACH - z0) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * N + i;
      d[k] = Math.max(LO, Math.min(HI, Math.max(d[k], -polySd(poly, x0 + i * step, z0 + j * step))));
    }
  }
  const px = new Uint8Array(N * N);
  for (let k = 0; k < N * N; k++) px[k] = Math.round(((d[k] - LO) / (HI - LO)) * 255);
  const tex = new THREE.DataTexture(px, N, N, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return { x0, z0, d, tex };
}

/** 셰이더용: 거리 읽기 (월드 xz → d) */
export const FIELD_GLSL = /* glsl */ `
uniform sampler2D uField;
uniform vec2 uFieldO;
float fieldD(vec2 wxz) {
  vec2 uv = ((wxz - uFieldO) / ${SF_SIZE.toFixed(1)} * ${(SF_N - 1).toFixed(1)} + 0.5) / ${SF_N.toFixed(1)};
  return texture2D(uField, uv).r * ${(HI - LO).toFixed(1)} + ${LO.toFixed(1)};
}
`;

/** roads=hd 의 RG 거리 지도용 (hdRoads.mergeHdField): x = 찻길 거리 d (R, fieldD 와 같음), y = 보도 부호거리 (G, 보도 안 +, 범위 W_LO..W_HI = hdRoads.ts 와 같아야 함).
 *  한 번 읽어 두 값 (표본 수 그대로). R 텍스처 칸에서는 쓰지 않음 (sidewalkMaterial 이 RG 일 때만 넣음) */
export const W_LO = -4, W_HI = 4;
export const FIELD_W_GLSL = /* glsl */ `
vec2 fieldDW(vec2 wxz) {
  vec2 uv = ((wxz - uFieldO) / ${SF_SIZE.toFixed(1)} * ${(SF_N - 1).toFixed(1)} + 0.5) / ${SF_N.toFixed(1)};
  vec2 t = texture2D(uField, uv).rg;
  return vec2(t.x * ${(HI - LO).toFixed(1)} + ${LO.toFixed(1)}, t.y * ${(W_HI - W_LO).toFixed(1)} + ${W_LO.toFixed(1)});
}
`;

/**
 * 등고선 d = iso 를 따라 세로 면 (marching squares): y 는 지형 + [lo, hi], 면은 toward = -1 이면 d가 작아지는 쪽(찻길 쪽)을 봄
 */
export function contourWalls(f: StreetField, iso: number, H: (x: number, z: number) => number, lo: number, hi: number, toward: -1 | 1,
  keep?: (x: number, z: number) => boolean) {
  const N = SF_N, step = SF_SIZE / (N - 1), d = f.d;
  const pos: number[] = [], nor: number[] = [], cv: number[] = [];
  const P = (i: number, j: number) => d[j * N + i] - iso;
  const lerp = (i0: number, j0: number, i1: number, j1: number): [number, number] => {
    const a = P(i0, j0), b = P(i1, j1), t = a / (a - b);
    return [f.x0 + (i0 + (i1 - i0) * t) * step, f.z0 + (j0 + (j1 - j0) * t) * step];
  };
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), e = P(i, j + 1);
    const code = (a < 0 ? 1 : 0) | (b < 0 ? 2 : 0) | (c < 0 ? 4 : 0) | (e < 0 ? 8 : 0);
    if (code === 0 || code === 15) continue;
    const pts: [number, number][] = [];
    if ((a < 0) !== (b < 0)) pts.push(lerp(i, j, i + 1, j));
    if ((b < 0) !== (c < 0)) pts.push(lerp(i + 1, j, i + 1, j + 1));
    if ((c < 0) !== (e < 0)) pts.push(lerp(i + 1, j + 1, i, j + 1));
    if ((e < 0) !== (a < 0)) pts.push(lerp(i, j + 1, i, j));
    // 기울기 (d가 커지는 방향)
    const gx = (b + c - a - e) * 0.5, gz = (e + c - a - b) * 0.5, gl = Math.hypot(gx, gz) || 1;
    const nx = (gx / gl) * toward, nz = (gz / gl) * toward;
    for (let k = 0; k + 1 < pts.length; k += 2) {
      const [x1, z1] = pts[k], [x2, z2] = pts[k + 1];
      if (keep && !keep((x1 + x2) / 2, (z1 + z2) / 2)) continue;
      const h1 = H(x1, z1), h2 = H(x2, z2);
      const quad = [[x1, h1 + lo, z1], [x2, h2 + lo, z2], [x2, h2 + hi, z2], [x1, h1 + lo, z1], [x2, h2 + hi, z2], [x1, h1 + hi, z1]];
      const qv = [1, 1, 2, 1, 2, 2]; // 1 = 밑동(lo), 2 = 윗모서리(hi) — 3D 언덕 지형에서도 연석 때·이끼 위치 정확
      // 앞면이 법선 쪽을 보게 감기 방향 맞춤
      const ex = x2 - x1, ez = z2 - z1;
      const cross = ez * nx - ex * nz; // (e × up)·n 부호
      const order = cross > 0 ? [0, 1, 2, 3, 4, 5] : [0, 2, 1, 3, 5, 4];
      for (const o of order) { pos.push(...quad[o]); nor.push(nx, 0, nz); cv.push(qv[o]); }
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('aCurbV', new THREE.Float32BufferAttribute(cv, 1));
  return geo;
}

/** 칸 전체를 덮는 지형 격자 (5m) — 위에서 거리 지도로 잘라 씀 */
/** n = 칸 한 변 분할 수 — 땅 그물(land-earth, seoulWorld buildGroup)과 같은 꼭짓점이어야 그린 땅이 판을 뚫지 않음 (2026-12-14 terrain-core: surface 칸 n 80) */
export function chunkPlane(x0: number, z0: number, H: (x: number, z: number) => number, lift: number, n = 40) {
  const pos: number[] = [], idx: number[] = [];
  for (let a = 0; a <= n; a++) for (let b = 0; b <= n; b++) { const x = x0 + (b / n) * SF_SIZE, z = z0 + (a / n) * SF_SIZE; pos.push(x, H(x, z) + lift, z); }
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const p = a * (n + 1) + b; idx.push(p, p + n + 1, p + 1, p + 1, p + n + 1, p + n + 2); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** 거리 지도에서 d 읽기 (CPU, 쌍선형) — 칸 밖이면 큰 값 */
export function sampleField(f: StreetField, x: number, z: number) {
  const N = SF_N, step = SF_SIZE / (N - 1);
  const fx = (x - f.x0) / step, fz = (z - f.z0) / step;
  if (fx < 0 || fz < 0 || fx > N - 1 || fz > N - 1) return HI;
  const i = Math.min(N - 2, Math.floor(fx)), j = Math.min(N - 2, Math.floor(fz)), tx = fx - i, tz = fz - j;
  const d = f.d;
  return (d[j * N + i] * (1 - tx) + d[j * N + i + 1] * tx) * (1 - tz) + (d[(j + 1) * N + i] * (1 - tx) + d[(j + 1) * N + i + 1] * tx) * tz;
}
