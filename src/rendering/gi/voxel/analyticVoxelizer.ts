// 해석 복셀화 (SPEC §6.2) — 자료 꼴(돌출 건물·지형 높이장·HD 상판·수관)에서 벽돌(8³)을 바로 채움. 워커·Node 에서 돎.
//  방법: 벽돌 둘레 한 칸 앞치마(10³)를 두고
//   1) xz 기둥마다 S×S 표본점에서 단단한 구간 [lo, hi] 목록(땅·상판)을 만들어 합집합 길이로 덮임 비율을 셈 (정확한 y 적분)
//      돌출 건물은 기둥 사각형과 바닥 다각형의 정확한 교차 넓이 × y 겹침 (가장자리 덮임 정확, 표본보다 빠름)
//   2) 알베도는 '면' 기준: 구간 꼭대기(지붕·땅 윗면)·밑면(상판 밑·필로티 천장)이 칸 안에 있으면 무게 1, 옆면(벽)은 부피 몫 × 0.25
//   3) 수관은 칸 안 표본(n³)으로 타원체 안 비율 → 광학 두께 τ = σ·비율·s (캐스케이드마다 같은 투과율이 나오게 — 시험 B1-4)
//   4) 법선 = −∇(덮임) 중앙 차분 (앞치마 덕에 벽돌 경계에서도 맞음), 여섯 이웃이 꽉 차면 INTERIOR
import { BRICK, BRICK_VOXELS, VF, encAlbedo, encOct, encEmissive, type BrickData } from './format.ts';
import { GROUND_CLASS, inRing, type GIHeightField, type GIDeck, type RGB, type Rect } from './primitives.ts';
import type { SourceStore, BrickCandidates } from './sourceStore.ts';
import { GROUND_ALBEDO, SOIL_SIDE, DECK_TOP, DECK_UNDER, TUNNEL_LINING, LEAF_ALBEDO } from './albedo.ts';

export interface VoxelizeOpts {
  /** xz 표본 (변마다) — 기본 4 → 기둥마다 16 */
  samples?: number;
  /** 수관 3D 표본 (변마다) — 기본 3 */
  leafSamples?: number;
}

const A = BRICK + 2;          // 앞치마 포함 한 변 10
const AN = A * A * A;         // 1000
const ai = (x: number, y: number, z: number) => (z * A + y) * A + x;

// 작업 버퍼 (워커 하나당 하나 — 프레임 루프 할당 없음, INV-5)
const cov = new Float32Array(AN);
/** 칸 안 단단한 면 넓이 / s² — 불투명도 = max(부피 덮임, 면 넓이): 얇은 판(0.3 m 벽, 1 m 상판)이 굵은 칸에서도 막음 (부피만 쓰면 새는 것: 시험 P3-T4) */
const surf = new Float32Array(AN);
/** 면 넓이 × |법선| (x,y,z) — 얇은 판의 주된 축 */
const absF = new Float32Array(AN * 3);
const tau = new Float32Array(AN);
const albS = new Float32Array(AN * 4);    // 단단한 면 알베도 합 r,g,b,w
const leafN = new Float32Array(AN * 4);   // 잎 바깥 방향 합 x,y,z,w
const emi = new Float32Array(AN * 3);
const flg = new Uint8Array(AN);
// 표본 하나의 구간 (최대 32)
const MAXI = 32;
const iLo = new Float64Array(MAXI), iHi = new Float64Array(MAXI);
const iTop: (RGB | null)[] = new Array(MAXI).fill(null), iBot: (RGB | null)[] = new Array(MAXI).fill(null), iSide: (RGB | null)[] = new Array(MAXI).fill(null);
const iFlag = new Uint8Array(MAXI);
const mLo = new Float64Array(MAXI), mHi = new Float64Array(MAXI);
/** 속 채우기: 기둥 하나의 눕은 면 높이·위를 봄 */
const MAXH = 256;
const hY = new Float64Array(MAXH), hUp = new Uint8Array(MAXH);
const leafAlb = new Float32Array(BRICK_VOXELS * 3);
const meshNrm = new Float32Array(AN * 4);
const meshAbs = new Float32Array(AN * 3);

function sampleField(f: GIHeightField, x: number, z: number): number {
  const fx = (x - f.x0) / f.step, fz = (z - f.z0) / f.step;
  if (fx < 0 || fz < 0 || fx > f.nx - 1 || fz > f.nz - 1) return NaN;
  const i = Math.min(f.nx - 2, Math.floor(fx)), k = Math.min(f.nz - 2, Math.floor(fz)), tx = fx - i, tz = fz - k;
  const o = k * f.nx + i, h = f.h;
  return (h[o] * (1 - tx) + h[o + 1] * tx) * (1 - tz) + (h[o + f.nx] * (1 - tx) + h[o + f.nx + 1] * tx) * tz;
}
const nearestIdx = (f: GIHeightField, x: number, z: number) => Math.min(f.nz - 1, Math.max(0, Math.round((z - f.z0) / f.step))) * f.nx + Math.min(f.nx - 1, Math.max(0, Math.round((x - f.x0) / f.step)));

/** 표본점 (x,z) 의 단단한 구간들 → iLo.. 에 채우고 개수 반환 */
function gatherIntervals(c: BrickCandidates, x: number, z: number, yFloor: number): number {
  let n = 0;
  // 지형 (우선순위 높은 첫 높이장)
  for (const f of c.fields) {
    const h = sampleField(f, x, z);
    if (!Number.isFinite(h)) continue;
    const k = nearestIdx(f, x, z), cl = f.cls ? f.cls[k] : GROUND_CLASS.EARTH;
    const top = GROUND_ALBEDO[cl] ?? GROUND_ALBEDO[0];
    const fl = (cl === GROUND_CLASS.ROAD ? VF.ROAD : 0) | (cl === GROUND_CLASS.WATER ? VF.WATER : 0);
    const cf = f.cavFloor ? f.cavFloor[k] : NaN, cc = f.cavCeil ? f.cavCeil[k] : NaN;
    if (Number.isFinite(cf) && Number.isFinite(cc) && cc > cf && cc < h) {
      iLo[n] = yFloor; iHi[n] = cf; iTop[n] = TUNNEL_LINING; iBot[n] = null; iSide[n] = SOIL_SIDE; iFlag[n] = VF.ROAD; n++;
      iLo[n] = cc; iHi[n] = h; iTop[n] = top; iBot[n] = TUNNEL_LINING; iSide[n] = SOIL_SIDE; iFlag[n] = fl; n++;
    } else if (h > yFloor) {
      iLo[n] = yFloor; iHi[n] = h; iTop[n] = top; iBot[n] = null; iSide[n] = SOIL_SIDE; iFlag[n] = fl; n++;
    }
    break;
  }
  for (const { deck, tris } of c.decks) {
    const t = deck.tris;
    for (let q = 0; q < tris.length && n < MAXI; q++) {
      const i = tris[q];
      const ax = t[i], ay = t[i + 1], az = t[i + 2], bx = t[i + 3], by = t[i + 4], bz = t[i + 5], cx = t[i + 6], cy = t[i + 7], cz = t[i + 8];
      if (x < Math.min(ax, bx, cx) || x > Math.max(ax, bx, cx) || z < Math.min(az, bz, cz) || z > Math.max(az, bz, cz)) continue;
      const v0x = cx - ax, v0z = cz - az, v1x = bx - ax, v1z = bz - az, v2x = x - ax, v2z = z - az;
      const den = v0x * v1z - v0z * v1x;
      if (Math.abs(den) < 1e-10) continue;
      const u = (v2x * v1z - v2z * v1x) / den, v = (v0x * v2z - v0z * v2x) / den;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = ay + (cy - ay) * u + (by - ay) * v;
      iLo[n] = y - deck.thickness; iHi[n] = y; iTop[n] = deck.top; iBot[n] = deck.under; iSide[n] = deck.under; iFlag[n] = VF.DECK | VF.ROAD; n++;
      break;   // 한 상판에서 한 겹 (겹친 삼각형 중복 방지)
    }
  }
  // 메시 속 채우기: 기둥 (x,z) 를 지나는 눕은 삼각형 높이를 위에서 아래로 — 위를 보는 면에서 들어가고 아래를 보는 면에서 나감
  for (const { mesh, tris } of c.fills) {
    const t = mesh.tris, ny = mesh.ny!;
    let h = 0;
    for (let q = 0; q < tris.length && h < MAXH; q++) {
      const i = tris[q];
      const ax = t[i], az = t[i + 2], bx = t[i + 3], bz = t[i + 5], cx = t[i + 6], cz = t[i + 8];
      if (x < Math.min(ax, bx, cx) || x > Math.max(ax, bx, cx) || z < Math.min(az, bz, cz) || z > Math.max(az, bz, cz)) continue;
      const v0x = cx - ax, v0z = cz - az, v1x = bx - ax, v1z = bz - az, v2x = x - ax, v2z = z - az;
      const den = v0x * v1z - v0z * v1x;
      if (Math.abs(den) < 1e-10) continue;
      const u = (v2x * v1z - v2z * v1x) / den, v = (v0x * v2z - v0z * v2x) / den;
      // 반열린 가장자리 규칙 (공유 변에서 두 번 세지 않게): 아래 경계 포함, 위 경계 제외
      if (u < 0 || v < 0 || u + v >= 1) continue;
      hY[h] = t[i + 1] + (t[i + 7] - t[i + 1]) * u + (t[i + 4] - t[i + 1]) * v;
      hUp[h] = ny[i / 9] > 0 ? 1 : 0; h++;
    }
    if (!h) continue;
    // 높이 내림차순 (작은 수 — 삽입 정렬)
    for (let a = 1; a < h; a++) { const y = hY[a], up = hUp[a]; let b = a - 1; while (b >= 0 && hY[b] < y) { hY[b + 1] = hY[b]; hUp[b + 1] = hUp[b]; b--; } hY[b + 1] = y; hUp[b + 1] = up; }
    let inside = false, top = 0;
    for (let a = 0; a < h && n < MAXI; a++) {
      if (hUp[a] && !inside) { inside = true; top = hY[a]; }
      else if (!hUp[a] && inside) { if (top - hY[a] > 1e-3) { iLo[n] = hY[a]; iHi[n] = top; iTop[n] = mesh.alb; iBot[n] = mesh.alb; iSide[n] = mesh.alb; iFlag[n] = mesh.flags & (VF.GLASS | VF.ROAD); n++; } inside = false; }
    }
    // 나가는 면 없이 끝남: 바닥 없는 꼴(fill 2)은 상자 바닥까지, 아니면 버림 (열린 판 — 처마·차양 밑을 채우지 않음)
    if (inside && mesh.fill === 2 && n < MAXI) { const yb = mesh.box![1]; if (top - yb > 1e-3) { iLo[n] = yb; iHi[n] = top; iTop[n] = mesh.alb; iBot[n] = null; iSide[n] = mesh.alb; iFlag[n] = mesh.flags & (VF.GLASS | VF.ROAD); n++; } }
  }
  return n;
}

/** 구간 합집합 (정렬·병합) → mLo/mHi, 개수 */
function mergeIntervals(n: number): number {
  const idx: number[] = [];
  for (let i = 0; i < n; i++) if (iHi[i] > iLo[i]) idx.push(i);
  idx.sort((a, b) => iLo[a] - iLo[b]);
  let m = 0;
  for (const i of idx) {
    if (m && iLo[i] <= mHi[m - 1]) { if (iHi[i] > mHi[m - 1]) mHi[m - 1] = iHi[i]; }
    else { mLo[m] = iLo[i]; mHi[m] = iHi[i]; m++; }
  }
  return m;
}
const isMergedTop = (y: number, m: number) => { for (let k = 0; k < m; k++) if (mHi[k] === y) return true; return false; };
const isMergedBot = (y: number, m: number) => { for (let k = 0; k < m; k++) if (mLo[k] === y) return true; return false; };

// 삼각형 ∩ 축 정렬 상자 넓이 (3D Sutherland–Hodgman, 면 6개)
const c3a = new Float64Array(64 * 3), c3b = new Float64Array(64 * 3);
function triBoxArea(t: Float32Array, i: number, bx0: number, by0: number, bz0: number, s: number): number {
  let src = c3a, dst = c3b, n = 3;
  for (let k = 0; k < 9; k++) src[k] = t[i + k];
  for (let e = 0; e < 6 && n > 0; e++) {
    const ax = e >> 1, hi = e & 1, lim = (ax === 0 ? bx0 : ax === 1 ? by0 : bz0) + (hi ? s : 0);
    let m = 0;
    for (let a = 0; a < n; a++) {
      const b = (a + 1) % n;
      const da = hi ? lim - src[a * 3 + ax] : src[a * 3 + ax] - lim, db = hi ? lim - src[b * 3 + ax] : src[b * 3 + ax] - lim;
      if (da >= 0) { dst[m * 3] = src[a * 3]; dst[m * 3 + 1] = src[a * 3 + 1]; dst[m * 3 + 2] = src[a * 3 + 2]; m++; }
      if ((da >= 0) !== (db >= 0) && m < 63) { const u = da / (da - db); for (let k = 0; k < 3; k++) dst[m * 3 + k] = src[a * 3 + k] + (src[b * 3 + k] - src[a * 3 + k]) * u; m++; }
    }
    n = m; const tt = src; src = dst; dst = tt;
  }
  if (n < 3) return 0;
  let cx = 0, cy = 0, cz = 0;
  for (let a = 1; a + 1 < n; a++) {
    const ux = src[a * 3] - src[0], uy = src[a * 3 + 1] - src[1], uz = src[a * 3 + 2] - src[2];
    const vx = src[(a + 1) * 3] - src[0], vy = src[(a + 1) * 3 + 1] - src[1], vz = src[(a + 1) * 3 + 2] - src[2];
    cx += uy * vz - uz * vy; cy += uz * vx - ux * vz; cz += ux * vy - uy * vx;
  }
  return 0.5 * Math.hypot(cx, cy, cz);
}

// 다각형 둘레 중 사각형 안 길이 (Liang–Barsky). clipAbs 에 |법선 x|·길이, |법선 z|·길이를 더함
const clipAbs = new Float64Array(2);
function clipLen(r: Float32Array, x0: number, z0: number, x1: number, z1: number): number {
  const n = r.length >> 1; let L = 0;
  for (let i = 0; i < n; i++) {
    const ax = r[i * 2], az = r[i * 2 + 1], j = (i + 1) % n, dx = r[j * 2] - ax, dz = r[j * 2 + 1] - az;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]] as [number, number][]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const t = q / p;
      if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
    }
    if (ok && t1 > t0) { const l = (t1 - t0) * Math.hypot(dx, dz), el = Math.hypot(dx, dz) || 1; L += l; clipAbs[0] += l * Math.abs(dz) / el; clipAbs[1] += l * Math.abs(dx) / el; }
  }
  return L;
}

// 다각형 ∩ 축 정렬 사각형 넓이 (Sutherland–Hodgman: 오목 다각형도 넓이는 맞음)
const clipA = new Float64Array(512), clipB = new Float64Array(512);
function clipArea(r: Float32Array, x0: number, z0: number, x1: number, z1: number): number {
  let n = r.length >> 1;
  if (n > 120) n = 120;   // 꼭짓점이 아주 많은 외곽은 앞부분만 (자료 외곽은 보통 < 60)
  let src = clipA, dst = clipB;
  for (let i = 0; i < n * 2; i++) src[i] = r[i];
  for (let e = 0; e < 4 && n > 0; e++) {
    let m = 0;
    for (let i = 0; i < n; i++) {
      const ax = src[i * 2], az = src[i * 2 + 1], j = (i + 1) % n, bx = src[j * 2], bz = src[j * 2 + 1];
      const da = e === 0 ? ax - x0 : e === 1 ? x1 - ax : e === 2 ? az - z0 : z1 - az;
      const db = e === 0 ? bx - x0 : e === 1 ? x1 - bx : e === 2 ? bz - z0 : z1 - bz;
      if (da >= 0) { dst[m * 2] = ax; dst[m * 2 + 1] = az; m++; }
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); dst[m * 2] = ax + (bx - ax) * t; dst[m * 2 + 1] = az + (bz - az) * t; m++; }
    }
    n = m; const t = src; src = dst; dst = t;
  }
  let a = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += src[i * 2] * src[j * 2 + 1] - src[j * 2] * src[i * 2 + 1]; }
  return Math.abs(a) * 0.5;
}

/**
 * 벽돌 하나를 복셀화. 캐스케이드 c 의 칸 크기 cell, 벽돌 좌표 (bx,by,bz).
 * 반환 BrickData (배열은 새로 만듦 — 워커가 전송(transfer)함)
 */
export function voxelizeBrick(store: SourceStore, cascade: number, cell: number, bx: number, by: number, bz: number, opts: VoxelizeOpts = {}): BrickData {
  const S = opts.samples ?? 4, LS = opts.leafSamples ?? 3;
  const s = cell;
  // 앞치마 포함 세계 범위
  const x0 = (bx * BRICK - 1) * s, y0 = (by * BRICK - 1) * s, z0 = (bz * BRICK - 1) * s;
  const x1 = x0 + A * s, y1 = y0 + A * s, z1 = z0 + A * s;
  const rect: Rect = [x0, z0, x1, z1];
  const c = store.query(rect, y0, y1);
  cov.fill(0); surf.fill(0); absF.fill(0); tau.fill(0); albS.fill(0); leafN.fill(0); emi.fill(0); flg.fill(0);
  const any = c.prisms.length || c.fields.length || c.decks.length || c.crowns.length || c.emitters.length || c.meshes.length || c.fills.length;
  if (!any) return { cascade, bx, by, bz, kind: 'empty' };
  const yFloor = y0 - s;   // 땅 밑 끝 (앞치마 아래까지 꽉 참)
  const invS2 = 1 / (S * S);

  // 1)–2) 단단한 것: 기둥 × 표본
  if (c.prisms.length || c.fields.length || c.decks.length || c.fills.length) {
    for (let k = 0; k < A; k++) for (let i = 0; i < A; i++) {
      for (let sz = 0; sz < S; sz++) for (let sx = 0; sx < S; sx++) {
        const x = x0 + (i + (sx + 0.5) / S) * s, z = z0 + (k + (sz + 0.5) / S) * s;
        const n = gatherIntervals(c, x, z, yFloor);
        if (!n) continue;
        const m = mergeIntervals(n);
        for (let j = 0; j < A; j++) {
          const ya = y0 + j * s, yb = ya + s;
          let len = 0;
          for (let q = 0; q < m; q++) { const lo = Math.max(ya, mLo[q]), hi = Math.min(yb, mHi[q]); if (hi > lo) len += hi - lo; }
          if (len <= 0) continue;
          const v = ai(i, j, k);
          cov[v] += (len / s) * invS2;
          for (let q = 0; q < m; q++) {
            if (mHi[q] > ya && mHi[q] <= yb) { surf[v] += invS2; absF[v * 3 + 1] += invS2; }
            if (mLo[q] >= ya && mLo[q] < yb && mLo[q] > yFloor) { surf[v] += invS2; absF[v * 3 + 1] += invS2; }
          }
          // 면 알베도
          for (let q = 0; q < n; q++) {
            const lo = iLo[q], hi = iHi[q];
            if (hi <= ya || lo >= yb) continue;
            const o = v * 4;
            let a: RGB | null = null, w = 0;
            if (hi > ya && hi <= yb && iTop[q] && isMergedTop(hi, m)) { a = iTop[q]; w = invS2; }
            else if (lo >= ya && lo < yb && iBot[q] && isMergedBot(lo, m)) { a = iBot[q]; w = invS2; }
            else if (iSide[q]) { a = iSide[q]; w = 0.25 * invS2 * (Math.min(yb, hi) - Math.max(ya, lo)) / s; }
            if (a && w > 0) { albS[o] += a[0] * w; albS[o + 1] += a[1] * w; albS[o + 2] += a[2] * w; albS[o + 3] += w; }
            flg[v] |= iFlag[q] & (VF.ROAD | VF.WATER | VF.GLASS | VF.DECK);
          }
        }
      }
      // 돌출 건물: 기둥 사각형과 정확한 넓이 비율 (표본 대신 — 가장자리 칸 덮임이 정확)
      if (c.prisms.length) {
        const cx0 = x0 + i * s, cz0 = z0 + k * s, cx1 = cx0 + s, cz1 = cz0 + s;
        let gTop = -Infinity;
        for (const f of c.fields) { const h = sampleField(f, cx0 + s / 2, cz0 + s / 2); if (Number.isFinite(h)) { gTop = h; break; } }
        for (const p of c.prisms) {
          const b = p.bbox!;
          if (b[2] <= cx0 || b[0] >= cx1 || b[3] <= cz0 || b[1] >= cz1) continue;
          let a = clipArea(p.ring, cx0, cz0, cx1, cz1);
          if (a <= 0) continue;
          if (p.holes) for (const h of p.holes) a -= clipArea(h, cx0, cz0, cx1, cz1);
          a /= s * s;
          if (a <= 1e-6) continue;
          clipAbs[0] = clipAbs[1] = 0;
          let per = clipLen(p.ring, cx0, cz0, cx1, cz1);
          if (p.holes) for (const h of p.holes) per += clipLen(h, cx0, cz0, cx1, cz1);
          per /= s;
          const pax = clipAbs[0] / s, paz = clipAbs[1] / s;
          const ja = Math.max(0, Math.floor((p.y0 - y0) / s)), jb = Math.min(A - 1, Math.floor((p.y1 - y0) / s));
          for (let j = ja; j <= jb; j++) {
            const ya = y0 + j * s, yb = ya + s, ov = Math.min(yb, p.y1) - Math.max(ya, p.y0);
            if (ov <= 0) continue;
            const v = ai(i, j, k), o = v * 4;
            cov[v] += a * ov / s;
            const tb = (p.y1 > ya && p.y1 <= yb ? a : 0) + (p.y0 >= ya && p.y0 < yb && p.y0 > gTop + 0.05 ? a : 0);
            surf[v] += per * ov / s + tb;
            absF[v * 3] += pax * ov / s; absF[v * 3 + 1] += tb; absF[v * 3 + 2] += paz * ov / s;
            let al: RGB, w: number;
            if (p.y1 > ya && p.y1 <= yb) { al = p.roof; w = a; }
            else if (p.y0 >= ya && p.y0 < yb && p.y0 > gTop + 0.05) { al = p.wall; w = a; }
            else { al = p.wall; w = 0.25 * a * ov / s; }
            albS[o] += al[0] * w; albS[o + 1] += al[1] * w; albS[o + 2] += al[2] * w; albS[o + 3] += w;
            flg[v] |= p.flags & (VF.GLASS | VF.WATER);
          }
        }
      }
    }
  }

  // 2b) 메시 (래스터 복셀화의 CPU 판): 칸 안 삼각형 넓이 / s² → 덮임, 넓이 무게 법선·알베도
  const meshN = c.meshes.length ? meshNrm.fill(0) : meshNrm;
  if (c.meshes.length) meshAbs.fill(0);
  for (const { mesh, tris } of c.meshes) {
    const t = mesh.tris;
    for (let q = 0; q < tris.length; q++) {
      const i = tris[q];
      const ux = t[i + 3] - t[i], uy = t[i + 4] - t[i + 1], uz = t[i + 5] - t[i + 2], vx = t[i + 6] - t[i], vy = t[i + 7] - t[i + 1], vz = t[i + 8] - t[i + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz); if (nl < 1e-12) continue; nx /= nl; ny /= nl; nz /= nl;
      const ia = Math.max(0, Math.floor((Math.min(t[i], t[i + 3], t[i + 6]) - x0) / s)), ib = Math.min(A - 1, Math.floor((Math.max(t[i], t[i + 3], t[i + 6]) - x0) / s));
      const ja = Math.max(0, Math.floor((Math.min(t[i + 1], t[i + 4], t[i + 7]) - y0) / s)), jb = Math.min(A - 1, Math.floor((Math.max(t[i + 1], t[i + 4], t[i + 7]) - y0) / s));
      const ka = Math.max(0, Math.floor((Math.min(t[i + 2], t[i + 5], t[i + 8]) - z0) / s)), kb = Math.min(A - 1, Math.floor((Math.max(t[i + 2], t[i + 5], t[i + 8]) - z0) / s));
      for (let k = ka; k <= kb; k++) for (let j = ja; j <= jb; j++) for (let ii = ia; ii <= ib; ii++) {
        const ar = triBoxArea(t, i, x0 + ii * s, y0 + j * s, z0 + k * s, s);
        if (ar <= 1e-9) continue;
        const v = ai(ii, j, k), w = ar / (s * s), o = v * 4;
        if (mesh.leafAlpha !== undefined) {
          // 잎: 광학 두께 (수관과 같은 자리 — 잎 알베도는 emi 임시 자리에 τ 무게로)
          const t = 0.5 * mesh.leafAlpha * w;
          tau[v] += t;
          leafN[o] += nx * t; leafN[o + 1] += ny * t; leafN[o + 2] += nz * t; leafN[o + 3] += t;
          emi[v * 3] += mesh.alb[0] * t; emi[v * 3 + 1] += mesh.alb[1] * t; emi[v * 3 + 2] += mesh.alb[2] * t;
          continue;
        }
        cov[v] += w; surf[v] += w;
        albS[o] += mesh.alb[0] * w; albS[o + 1] += mesh.alb[1] * w; albS[o + 2] += mesh.alb[2] * w; albS[o + 3] += w;
        meshN[o] += nx * w; meshN[o + 1] += ny * w; meshN[o + 2] += nz * w; meshN[o + 3] += w;
        meshAbs[v * 3] += Math.abs(nx) * w; meshAbs[v * 3 + 1] += Math.abs(ny) * w; meshAbs[v * 3 + 2] += Math.abs(nz) * w;
        flg[v] |= mesh.flags & (VF.GLASS | VF.WATER | VF.ROAD);
      }
    }
  }

  // 3) 수관 (속 칸만; 앞치마는 법선에 안 씀)
  if (c.crowns.length) {
    const inv = 1 / LS;
    for (const cr of c.crowns) {
      const ia = Math.max(1, Math.floor((cr.x - cr.rx - x0) / s)), ib = Math.min(A - 2, Math.floor((cr.x + cr.rx - x0) / s));
      const ja = Math.max(1, Math.floor((cr.y - cr.ry - y0) / s)), jb = Math.min(A - 2, Math.floor((cr.y + cr.ry - y0) / s));
      const ka = Math.max(1, Math.floor((cr.z - cr.rz - z0) / s)), kb = Math.min(A - 2, Math.floor((cr.z + cr.rz - z0) / s));
      for (let k = ka; k <= kb; k++) for (let j = ja; j <= jb; j++) for (let i = ia; i <= ib; i++) {
        let inside = 0;
        for (let c3 = 0; c3 < LS; c3++) for (let b3 = 0; b3 < LS; b3++) for (let a3 = 0; a3 < LS; a3++) {
          const dx = (x0 + (i + (a3 + 0.5) * inv) * s - cr.x) / cr.rx, dy = (y0 + (j + (b3 + 0.5) * inv) * s - cr.y) / cr.ry, dz = (z0 + (k + (c3 + 0.5) * inv) * s - cr.z) / cr.rz;
          if (dx * dx + dy * dy + dz * dz <= 1) inside++;
        }
        if (!inside) continue;
        const frac = inside / (LS * LS * LS), v = ai(i, j, k), t = cr.sigma * frac * s;
        tau[v] += t;
        const o = v * 4, cx = x0 + (i + 0.5) * s - cr.x, cy = y0 + (j + 0.5) * s - cr.y, cz = z0 + (k + 0.5) * s - cr.z;
        const l = Math.hypot(cx / cr.rx, cy / cr.ry, cz / cr.rz) || 1;
        leafN[o] += (cx / cr.rx / l) * t; leafN[o + 1] += (cy / cr.ry / l) * t; leafN[o + 2] += (cz / cr.rz / l) * t; leafN[o + 3] += t;
        // 잎 알베도는 τ 무게로 albS 와 따로 — 아래에서 섞음
        emi[v * 3] += cr.alb[0] * t; emi[v * 3 + 1] += cr.alb[1] * t; emi[v * 3 + 2] += cr.alb[2] * t;   // 잠시 잎 알베도 합 자리로 씀
      }
    }
  }
  // 잎 알베도 합을 leafAlb 로 옮기고 emi 비움
  leafAlb.fill(0);
  for (let k = 1; k <= BRICK; k++) for (let j = 1; j <= BRICK; j++) for (let i = 1; i <= BRICK; i++) {
    const v = ai(i, j, k), o = ((k - 1) * BRICK + (j - 1)) * BRICK + (i - 1);
    if (tau[v] > 0) { leafAlb[o * 3] = emi[v * 3] / tau[v]; leafAlb[o * 3 + 1] = emi[v * 3 + 1] / tau[v]; leafAlb[o * 3 + 2] = emi[v * 3 + 2] / tau[v]; }
  }
  emi.fill(0);
  // 발광 상자
  for (const e of c.emitters) {
    for (let k = 1; k <= BRICK; k++) for (let j = 1; j <= BRICK; j++) for (let i = 1; i <= BRICK; i++) {
      const ax = x0 + i * s, ay = y0 + j * s, az = z0 + k * s;
      const ox = Math.min(ax + s, e.max[0]) - Math.max(ax, e.min[0]), oy = Math.min(ay + s, e.max[1]) - Math.max(ay, e.min[1]), oz = Math.min(az + s, e.max[2]) - Math.max(az, e.min[2]);
      if (ox <= 0 || oy <= 0 || oz <= 0) continue;
      // 칸 안 발광 면의 평균 휘도: 상자 겉넓이 몫 (작은 등이 큰 칸에 묻히지 않게 — 광선이 칸에 닿을 때 보는 휘도)
      const f = Math.min(1, Math.max(ox * oz, ox * oy, oy * oz) / (s * s));
      const v = ai(i, j, k);
      emi[v * 3] += e.radiance[0] * f; emi[v * 3 + 1] += e.radiance[1] * f; emi[v * 3 + 2] += e.radiance[2] * f;
    }
  }

  // 4) 벽돌 속 칸 묶기
  const aO = new Uint8Array(BRICK_VOXELS * 4), nF = new Uint8Array(BRICK_VOXELS * 4);
  let eO: Uint8Array | null = null;
  let nonEmpty = 0, interior = 0;
  const C = (x: number, y: number, z: number) => Math.min(1, cov[ai(x, y, z)]);
  for (let k = 1; k <= BRICK; k++) for (let j = 1; j <= BRICK; j++) for (let i = 1; i <= BRICK; i++) {
    const v = ai(i, j, k), o = ((k - 1) * BRICK + (j - 1)) * BRICK + (i - 1);
    const cs = Math.min(1, cov[v]), t = tau[v];
    const eR = emi[v * 3], eG = emi[v * 3 + 1], eB = emi[v * 3 + 2];
    if (cs < 1 / 512 && t < 1e-4 && !(eR || eG || eB)) continue;
    nonEmpty++;
    const os = Math.max(cs, Math.min(1, surf[v]));
    const leafOp = (1 - os) * (1 - Math.exp(-t));
    const opacity = os + leafOp;
    // 알베도: 단단한 면 / 잎 섞기
    const o4 = v * 4;
    let ar = 0, ag = 0, ab = 0;
    const wS = os, wL = leafOp;
    if (albS[o4 + 3] > 0) { ar = albS[o4] / albS[o4 + 3] * wS; ag = albS[o4 + 1] / albS[o4 + 3] * wS; ab = albS[o4 + 2] / albS[o4 + 3] * wS; }
    else { ar = SOIL_SIDE[0] * wS; ag = SOIL_SIDE[1] * wS; ab = SOIL_SIDE[2] * wS; }
    ar += leafAlb[o * 3] * wL; ag += leafAlb[o * 3 + 1] * wL; ab += leafAlb[o * 3 + 2] * wL;
    const wsum = wS + wL || 1;
    aO[o * 4] = encAlbedo(ar / wsum); aO[o * 4 + 1] = encAlbedo(ag / wsum); aO[o * 4 + 2] = encAlbedo(ab / wsum);
    aO[o * 4 + 3] = Math.min(255, Math.round(opacity * 255));
    // 법선
    let nx = -(C(i + 1, j, k) - C(i - 1, j, k)), ny = -(C(i, j + 1, k) - C(i, j - 1, k)), nz = -(C(i, j, k + 1) - C(i, j, k - 1));
    let f = flg[v];
    const gl = Math.hypot(nx, ny, nz);
    const full = cs >= 0.999 && C(i + 1, j, k) >= 0.999 && C(i - 1, j, k) >= 0.999 && C(i, j + 1, k) >= 0.999 && C(i, j - 1, k) >= 0.999 && C(i, j, k + 1) >= 0.999 && C(i, j, k - 1) >= 0.999;
    if (full) { f |= VF.INTERIOR; interior++; nx = 0; ny = 1; nz = 0; }
    else if (cs < 0.5 && leafOp > cs) {
      f |= VF.LEAF;
      const l = Math.hypot(leafN[o4], leafN[o4 + 1], leafN[o4 + 2]);
      if (l > 1e-6) { nx = leafN[o4] / l; ny = leafN[o4 + 1] / l; nz = leafN[o4 + 2] / l; } else { nx = 0; ny = 1; nz = 0; }
    } else if (c.meshes.length && meshNrm[o4 + 3] > 0.25 && Math.hypot(meshNrm[o4], meshNrm[o4 + 1], meshNrm[o4 + 2]) > 0.2 * meshNrm[o4 + 3]) {
      const l = Math.hypot(meshNrm[o4], meshNrm[o4 + 1], meshNrm[o4 + 2]); nx = meshNrm[o4] / l; ny = meshNrm[o4 + 1] / l; nz = meshNrm[o4 + 2] / l;
    } else if (surf[v] >= 0.5 && gl < 0.5 * cs && (absF[v * 3] + absF[v * 3 + 1] + absF[v * 3 + 2]) > 0) {
      // 칸보다 얇은 판 (윗면·밑면 또는 양 옆면이 한 칸에): 기울기는 상쇄돼 작음 → 주된 면 축 + THIN (쓰는 쪽이 광선 쪽으로 뒤집음)
      const ax = absF[v * 3], ay = absF[v * 3 + 1], az = absF[v * 3 + 2];
      nx = 0; ny = 0; nz = 0;
      if (ay >= ax && ay >= az) ny = 1; else if (ax >= az) nx = 1; else nz = 1;
      f |= VF.THIN;
    } else if (gl > 1e-4) { nx /= gl; ny /= gl; nz /= gl; }
    else if (c.meshes.length && meshNrm[o4 + 3] > 0) {
      // 양면 얇은 판(법선 합이 0): 가장 큰 축, 덜 찬 이웃 쪽 (같으면 +), THIN
      f |= VF.THIN;
      const ax = meshAbs[v * 3], ay = meshAbs[v * 3 + 1], az = meshAbs[v * 3 + 2];
      nx = 0; ny = 0; nz = 0;
      if (ax >= ay && ax >= az) nx = C(i - 1, j, k) < C(i + 1, j, k) ? -1 : 1;
      else if (ay >= az) ny = C(i, j - 1, k) < C(i, j + 1, k) ? -1 : 1;
      else nz = C(i, j, k - 1) < C(i, j, k + 1) ? -1 : 1;
    }
    else { nx = 0; ny = 1; nz = 0; }
    const [u, w] = encOct(nx, ny, nz);
    if (eR || eG || eB) {
      f |= VF.EMISSIVE;
      eO ??= new Uint8Array(BRICK_VOXELS * 4);
      const e = encEmissive(eR, eG, eB);
      eO[o * 4] = e[0]; eO[o * 4 + 1] = e[1]; eO[o * 4 + 2] = e[2]; eO[o * 4 + 3] = e[3];
    }
    nF[o * 4] = u; nF[o * 4 + 1] = w; nF[o * 4 + 2] = f; nF[o * 4 + 3] = Math.min(255, Math.round(cs * 255));
  }
  if (!nonEmpty) return { cascade, bx, by, bz, kind: 'empty' };
  if (interior === BRICK_VOXELS && !eO) {
    // 모두 땅속·건물 속: 첫 칸 값으로 채움
    return { cascade, bx, by, bz, kind: 'solid', fill: [aO[0], aO[1], aO[2], aO[3], nF[0], nF[1], nF[2], nF[3]] };
  }
  return { cascade, bx, by, bz, kind: 'mixed', albedoOpacity: aO, normalFlags: nF, emissive: eO ?? undefined };
}

/** 벽돌 하나의 덮임(단단한 것)·잎 τ 를 세계 부피로 (시험·통계용) */
export function brickSolidVolume(b: BrickData, cell: number): number {
  if (b.kind === 'empty') return 0;
  const v3 = cell * cell * cell;
  if (b.kind === 'solid') return BRICK_VOXELS * v3 * (b.fill![7] / 255);
  let s = 0;
  for (let i = 0; i < BRICK_VOXELS; i++) s += b.normalFlags![i * 4 + 3] / 255;
  return s * v3;
}

export { DECK_TOP, DECK_UNDER, LEAF_ALBEDO };
export type { GIDeck };
