/**
 * 서울 전역 교량·고가 하부 구조물 자동 생성기 (691개 전체 타일 대상)
 *  · 교량 상판 박스거더 두께 · 콘크리트 밑면(soffit) · 외측 거더 측면(fascia)
 *  · 한국형 고속·도시고속 콘크리트 방호벽(Jersey barrier) + 상부 2단 강재 난간 & 2.5 m 지주
 *  · 교량 하부 철근콘크리트 원형 교각(단주 해머헤드 / 2주식 문형 교각) · 기초대 · 코핑부(pier cap) · 교량 받침(bearing)
 *    — 하부 지상 차도(cls 0) 침범 자동 회피 (차도 위일 경우 문형 교각으로 벌려 보도/분리대에 안착)
 *  · 교대(지상-교량 이음부) 강재 신축이음 철판(expansion joint)
 *  · 모든 원시 메시·인스턴스는 공유 기하(userData.shared = true)와 PBR 재질을 사용해 초고속·저메모리로 동작
 */
import * as THREE from 'three';
import { trafficPart } from './trafficSurfaces';
import { pbrMaterial, realSurface } from '../../render/realism';
import { applyCut } from './cuts';

export interface BridgeDeckPoly {
  rings: Float32Array[];
  ry: Float32Array[];
}

export interface BridgeSubOpts {
  x0: number;
  z0: number;
  size: number;
  tileSize: number;
  decks: BridgeDeckPoly[];
  groundRings: Float32Array[][];
  H: (x: number, z: number) => number;
  deckY: (h: number, y: number, x: number, z: number) => number;
  onGround: (x: number, z: number) => boolean;
  inGround: (x: number, z: number) => boolean;
  tileEdge: (u: number, v: number, T: number) => boolean;
  inCell: (x: number, z: number) => boolean;
  core: ((x: number, z: number) => boolean) | null;
}

const UP = new THREE.Vector3(0, 1, 0);

// ── 공유 PBR 재질 · 원형/상자 교각 원형 기하
let bmats: {
  conc: THREE.Material;
  concDark: THREE.Material;
  steel: THREE.Material;
  joint: THREE.Material;
  bearing: THREE.Material;
} | null = null;
function bridgeMats() {
  if (bmats) return bmats;
  const conc = applyCut(pbrMaterial('wallConcrete', 3.2, { gray: 0.78, flat: 0.56, normalScale: 0.65, tint: '#c8c5bf' }));
  (conc as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  const concDark = applyCut(pbrMaterial('wallConcrete', 3.6, { gray: 0.82, flat: 0.62, normalScale: 0.5, tint: '#b4b1ab' }));
  (concDark as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  const steel = applyCut(realSurface('#70787e', 'metal'));
  (steel as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  const joint = applyCut(realSurface('#4d5156', 'metal'));
  (joint as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  joint.polygonOffset = true; joint.polygonOffsetFactor = -5; joint.polygonOffsetUnits = -5;
  const bearing = applyCut(new THREE.MeshStandardMaterial({ color: '#2b2d30', roughness: 0.75, metalness: 0.25 }));
  for (const m of [conc, concDark, steel, joint, bearing]) m.userData.shared = true;
  bmats = { conc, concDark, steel, joint, bearing };
  return bmats;
}

let bgeos: {
  col: THREE.BufferGeometry;
  foot: THREE.BufferGeometry;
  cap: THREE.BufferGeometry;
  pad: THREE.BufferGeometry;
  post: THREE.BufferGeometry;
} | null = null;
function bridgeGeos() {
  if (bgeos) return bgeos;
  // 단위 원기둥 (반지름 1, 높이 1, 바닥 y=0)
  const col = new THREE.CylinderGeometry(1, 1.06, 1, 14, 1); col.translate(0, 0.5, 0); col.userData.shared = true;
  // 기초대 (팔각 콘크리트 페데스탈)
  const foot = new THREE.CylinderGeometry(1.18, 1.32, 1, 8, 1); foot.translate(0, 0.5, 0); foot.userData.shared = true;
  // 코핑부 (단위 상자, 중심 x/z=0, 바닥 y=0)
  const cap = new THREE.BoxGeometry(1, 1, 1); cap.translate(0, 0.5, 0); cap.userData.shared = true;
  // 교량 받침 패드
  const pad = new THREE.BoxGeometry(0.65, 0.24, 0.65); pad.translate(0, 0.12, 0); pad.userData.shared = true;
  // 난간 지주
  const post = new THREE.BoxGeometry(0.065, 0.42, 0.065); post.translate(0, 0.21, 0); post.userData.shared = true;
  bgeos = { col, foot, cap, pad, post };
  return bgeos;
}

function inRings(rs: Float32Array[], x: number, z: number): boolean {
  let c = false;
  for (const r of rs) {
    const n = r.length / 2;
    for (let a = 0, b = n - 1; a < n; b = a++) {
      const xa = r[2 * a], za = r[2 * a + 1], xb = r[2 * b], zb = r[2 * b + 1];
      if ((za > z) !== (zb > z) && x < ((xb - xa) * (z - za)) / (zb - za + 1e-12) + xa) c = !c;
    }
  }
  return c;
}

/** 다각형 외곽 링에서 레이 (ox, oz) + t*(dx, dz) 의 첫 번째 바깥쪽 교차 거리 t (m) */
function rayExitDist(rings: Float32Array[], ox: number, oz: number, dx: number, dz: number, maxD = 42): number | null {
  let best: number | null = null;
  for (const r of rings) {
    const n = r.length / 2;
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const ax = r[2 * k], az = r[2 * k + 1], bx = r[2 * k2], bz = r[2 * k2 + 1];
      const ex = bx - ax, ez = bz - az;
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-7) continue;
      const qx = ax - ox, qz = az - oz;
      const t = (qx * ez - qz * ex) / den;
      const u = (qx * dz - qz * dx) / den;
      if (t > 1.5 && t <= maxD && u >= -1e-4 && u <= 1 + 1e-4) {
        if (best === null || t < best) best = t;
      }
    }
  }
  return best;
}

function pushQuad(out: number[], a: number[], b: number[], c: number[], d: number[]) {
  out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
}

function deckThickOf(clearance: number): number {
  // 접속부(0.85 m)에서 0으로 부드럽게 수렴, 고가 본선(>= 3.2 m)에서 0.92 m 박스거더 두께 유지
  const t = Math.max(0, Math.min(1, (clearance - 0.85) / 2.35));
  return 0.92 * t * t * (3 - 2 * t);
}

export function buildBridgeSubstructures(opts: BridgeSubOpts): THREE.Group | null {
  const { x0, z0, size, tileSize: T, decks, groundRings, H, deckY, onGround, inGround, tileEdge, inCell, core } = opts;
  if (!decks.length) return null;

  // 지상 차도 BBox 색인 (교각이 아래 차도를 막지 않도록 검사)
  const gBbs = groundRings.map((rs) => {
    const r = rs[0];
    let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
    for (let k = 0; k < r.length; k += 2) {
      if (r[k] < ax) ax = r[k]; if (r[k] > bx) bx = r[k];
      if (r[k + 1] < az) az = r[k + 1]; if (r[k + 1] > bz) bz = r[k + 1];
    }
    return { ax, az, bx, bz, rs };
  });
  const inCarr = (x: number, z: number) => gBbs.some((g) => x >= g.ax && x <= g.bx && z >= g.az && z <= g.bz && inRings(g.rs, x, z));
  const nearCarr = (x: number, z: number, r: number) => inCarr(x, z) || inCarr(x + r, z) || inCarr(x - r, z) || inCarr(x, z + r) || inCarr(x, z - r);

  // 각 교량 상판 BBox 색인 (같은 높이 인접 상판 경계에는 방호벽 금지)
  const dBbs = decks.map((pg, idx) => {
    const r = pg.rings[0];
    let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
    for (let k = 0; k < r.length; k += 2) {
      if (r[k] < ax) ax = r[k]; if (r[k] > bx) bx = r[k];
      if (r[k + 1] < az) az = r[k + 1]; if (r[k + 1] > bz) bz = r[k + 1];
    }
    return { idx, ax, az, bx, bz, pg };
  });
  const hasAdjacentDeck = (selfIdx: number, x: number, z: number, refY: number) => {
    for (const d of dBbs) {
      if (d.idx === selfIdx) continue;
      if (x < d.ax - 0.5 || x > d.bx + 0.5 || z < d.az - 0.5 || z > d.bz + 0.5) continue;
      if (!inRings(d.pg.rings, x, z)) continue;
      // 대략 높이 비교 (첫 링 가장 가까운 정점)
      const r = d.pg.rings[0], ry = d.pg.ry[0];
      let bestD2 = Infinity, by = NaN;
      for (let k = 0; k < r.length; k += 2) {
        const dd = (r[k] - x) ** 2 + (r[k + 1] - z) ** 2;
        if (dd < bestD2) { bestD2 = dd; by = ry[k / 2]; }
      }
      if (Number.isFinite(by) && Math.abs(by - refY) < 1.5) return true;
    }
    return false;
  };

  const soffitPos: number[] = [];
  const barrierPos: number[] = [];
  const railPos: number[] = [];
  const jointPos: number[] = [];
  const colMats: THREE.Matrix4[] = [];
  const footMats: THREE.Matrix4[] = [];
  const capMats: THREE.Matrix4[] = [];
  const padMats: THREE.Matrix4[] = [];
  const postMats: THREE.Matrix4[] = [];

  const Q = new THREE.Quaternion(), P = new THREE.Vector3(), Sc = new THREE.Vector3();
  const trs = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number) => {
    Q.setFromAxisAngle(UP, yaw);
    return new THREE.Matrix4().compose(P.set(x, y, z), Q, Sc.set(sx, sy, sz));
  };

  // 중복 교각 방지 (같은 높이층 16 m 이내)
  const bents: { x: number; z: number; y: number }[] = [];
  const hasNearbyBent = (x: number, z: number, y: number) =>
    bents.some((b) => Math.hypot(b.x - x, b.z - z) < 16.0 && Math.abs(b.y - y) < 2.4);

  for (let di = 0; di < decks.length; di++) {
    const pg = decks[di];
    const bb = dBbs[di];
    if (bb.bx < x0 - 4 || bb.ax > x0 + size + 4 || bb.bz < z0 - 4 || bb.az > z0 + size + 4) continue;

    // 1) 상판 콘크리트 밑면(soffit) — 고가 상판이 종이장처럼 비치지 않게 박스거더 하부 폐합
    const pts: THREE.Vector2[][] = pg.rings.map((r) => {
      const v: THREE.Vector2[] = [];
      for (let k = 0; k < r.length; k += 2) v.push(new THREE.Vector2(r[k], r[k + 1]));
      return v;
    });
    const ys: number[] = pg.ry.flatMap((r) => Array.from(r));
    const flat = pts.flat();
    const faces = THREE.ShapeUtils.triangulateShape(pts[0], pts.slice(1));
    for (const f of faces) {
      const cx = (flat[f[0]].x + flat[f[1]].x + flat[f[2]].x) / 3;
      const cz = (flat[f[0]].y + flat[f[1]].y + flat[f[2]].y) / 3;
      if (!inCell(cx, cz) || (core && core(cx, cz))) continue;
      let sumClear = 0, ok = true;
      const verts: number[][] = [];
      for (const v of f) {
        const vx = flat[v].x, vz = flat[v].y, gh = H(vx, vz);
        const dy = deckY(gh, ys[v], vx, vz);
        if (!Number.isFinite(dy)) { ok = false; break; }
        const cl = dy - gh;
        sumClear += cl;
        verts.push([vx, dy - deckThickOf(Math.max(cl, 0.5)), vz]);
      }
      if (!ok || sumClear / 3 < 1.25) continue;
      // 다층 교량/램프 병합으로 생긴 수직·사선 절벽 삼각형(3D 법선 기울기 > 21.5°, |Ny| < 0.93) 완전 차단 (보광동 8.8m 절벽 벽체 제거)
      const e1x = verts[1][0] - verts[0][0], e1y = verts[1][1] - verts[0][1], e1z = verts[1][2] - verts[0][2];
      const e2x = verts[2][0] - verts[0][0], e2y = verts[2][1] - verts[0][1], e2z = verts[2][2] - verts[0][2];
      const nx3 = e1y * e2z - e1z * e2y, ny3 = e1z * e2x - e1x * e2z, nz3 = e1x * e2y - e1y * e2x;
      const nLen = Math.hypot(nx3, ny3, nz3);
      if (nLen < 1e-6 || Math.abs(ny3) / nLen < 0.93) continue;
      // 아래를 향하는 삼각형(법선 -Y)
      const cr = (verts[1][0] - verts[0][0]) * (verts[2][2] - verts[0][2]) - (verts[1][2] - verts[0][2]) * (verts[2][0] - verts[0][0]);
      for (const q of cr < 0 ? [verts[0], verts[2], verts[1]] : verts) soffitPos.push(q[0], q[1], q[2]);
    }

    // 2) 외곽 변 순회: 거더 측면 + 방호벽 + 2단 강재 난간 + 신축이음 철판 + 교각 후보 샘플링
    pg.rings.forEach((r, ri) => {
      const ry = pg.ry[ri];
      const n = r.length / 2;
      let pierAcc = 10.0;   // 교대에서 약 12~14 m 떨어진 지점부터 첫 교각 시작
      let postAcc = 0;

      for (let k = 0; k < n; k++) {
        const k2 = (k + 1) % n;
        const ax = r[2 * k], az = r[2 * k + 1], bx = r[2 * k2], bz = r[2 * k2 + 1];
        const segL = Math.hypot(bx - ax, bz - az);
        if (segL < 0.08) continue;
        const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
        if (tileEdge(ax, bx, T) || tileEdge(az, bz, T)) continue;

        const ga = H(ax, az), gb = H(bx, bz);
        const ya = deckY(ga, ry[k], ax, az), yb = deckY(gb, ry[k2], bx, bz);
        if (!Number.isFinite(ya) || !Number.isFinite(yb)) continue;
        // 다층 교량 병합 수직 절벽 변(30% 이상 급강하)은 거더·방호벽·난간·교각 생성 제외
        if (Math.abs(yb - ya) > Math.max(1.5, segL * 0.30)) continue;
        const ea = ya - ga, eb = yb - gb;
        const maxE = Math.max(ea, eb), avgE = (ea + eb) * 0.5;

        const ux = (bx - ax) / segL, uz = (bz - az) / segL;
        let nx = -uz, nz = ux;   // 바깥쪽 법선
        if (inRings(pg.rings, mx + nx * 0.35, mz + nz * 0.35)) { nx = -nx; nz = -nz; }

        const cellHit = inCell(mx, mz) && !(core && core(mx, mz));
        // 교대 신축이음은 지상 고도(< 2.2 m)에서 지상 차도와 만날 때만 성립 (고가 상판이 지상 차도 위를 지날 때 오판 방지)
        const isJoint = maxE < 2.2 && onGround(mx, mz);

        // (a) 교대 신축이음 철판 (expansion joint, 폭 0.34 m)
        if (cellHit && isJoint) {
          const jw = 0.17;
          const p0 = [ax - nx * jw, ya + 0.012, az - nz * jw];
          const p1 = [bx - nx * jw, yb + 0.012, bz - nz * jw];
          const p2 = [bx + nx * jw, yb + 0.012, bz + nz * jw];
          const p3 = [ax + nx * jw, ya + 0.012, az + nz * jw];
          pushQuad(jointPos, p0, p1, p2, p3);
          continue;
        }

        if (isJoint || avgE < 0.85) continue;

        // 같은 높이 인접 상판 경계면은 방호벽·거더 제외 (1 km 타일 경계 포함)
        const adj = hasAdjacentDeck(di, mx + nx * 0.85, mz + nz * 0.85, (ya + yb) * 0.5)
          || hasAdjacentDeck(di, mx + nx * 1.6, mz + nz * 1.6, (ya + yb) * 0.5);
        if (adj) continue;

        // (b) 교량 상판 외측 거더(fascia) 측면 (고가 두께 0~0.92 m 매끄럽게 테이퍼)
        const ta = deckThickOf(ea), tb = deckThickOf(eb);
        if (cellHit && Math.max(ta, tb) > 0.08) {
          // 외측 거더 수직면 + 8 cm 캔틸레버 날개(코핑)
          const fo = 0.12;
          const topA = [ax + nx * fo, ya, az + nz * fo], topB = [bx + nx * fo, yb, bz + nz * fo];
          const botA = [ax + nx * fo, ya - ta, az + nz * fo], botB = [bx + nx * fo, yb - tb, bz + nz * fo];
          const inA = [ax, ya - ta, az], inB = [bx, yb - tb, bz];
          pushQuad(soffitPos, botA, botB, topB, topA);
          pushQuad(soffitPos, inA, inB, botB, botA);
        }

        // (c) 콘크리트 방호벽(Jersey barrier, 높이 0.74 m) + 2단 강재 난간(1.12 m)
        // 고가 구간(avgE >= 2.6 m)은 아래 지상 차도 통과 여부와 무관하게 반드시 방호벽·난간 설치 (기존 !inGround 31.7% 누락 결함 해결)
        if (cellHit && (avgE >= 2.6 || (avgE >= 1.1 && !inGround(mx, mz)))) {
          const bw = 0.30, bh = 0.74, bev = 0.12;
          // 안쪽 경사벽 + 상단 평면 + 바깥쪽 수직벽
          const i0a = [ax - nx * (bw - 0.08), ya - 0.02, az - nz * (bw - 0.08)];
          const i0b = [bx - nx * (bw - 0.08), yb - 0.02, bz - nz * (bw - 0.08)];
          const i1a = [ax - nx * (bw - bev - 0.08), ya + bh, az - nz * (bw - bev - 0.08)];
          const i1b = [bx - nx * (bw - bev - 0.08), yb + bh, bz - nz * (bw - bev - 0.08)];
          const o1a = [ax + nx * 0.12, ya + bh, az + nz * 0.12];
          const o1b = [bx + nx * 0.12, yb + bh, bz + nz * 0.12];
          const o0a = [ax + nx * 0.12, ya - 0.02, az + nz * 0.12];
          const o0b = [bx + nx * 0.12, yb - 0.02, bz + nz * 0.12];
          pushQuad(barrierPos, i0a, i0b, i1b, i1a);
          pushQuad(barrierPos, i1a, i1b, o1b, o1a);
          pushQuad(barrierPos, o1a, o1b, o0b, o0a);

          // 2단 강재 난간 가로 레일 (y + 0.94 m, y + 1.12 m)
          const rOff = 0.02;
          for (const rh of [0.94, 1.12]) {
            const hw = 0.032, hh = 0.032;
            const ra0 = [ax + nx * (rOff - hw), ya + rh - hh, az + nz * (rOff - hw)];
            const rb0 = [bx + nx * (rOff - hw), yb + rh - hh, bz + nz * (rOff - hw)];
            const ra1 = [ax + nx * (rOff - hw), ya + rh + hh, az + nz * (rOff - hw)];
            const rb1 = [bx + nx * (rOff - hw), yb + rh + hh, bz + nz * (rOff - hw)];
            const ra2 = [ax + nx * (rOff + hw), ya + rh + hh, az + nz * (rOff + hw)];
            const rb2 = [bx + nx * (rOff + hw), yb + rh + hh, bz + nz * (rOff + hw)];
            const ra3 = [ax + nx * (rOff + hw), ya + rh - hh, az + nz * (rOff + hw)];
            const rb3 = [bx + nx * (rOff + hw), yb + rh - hh, bz + nz * (rOff + hw)];
            pushQuad(railPos, ra0, rb0, rb1, ra1);
            pushQuad(railPos, ra1, rb1, rb2, ra2);
            pushQuad(railPos, ra2, rb2, rb3, ra3);
          }
          // 2.6 m 간격 강재 난간 지주
          postAcc += segL;
          if (postAcc >= 2.6) {
            postAcc = 0;
            const py = (ya + yb) * 0.5 + bh - 0.02;
            postMats.push(trs(mx + nx * rOff, py, mz + nz * rOff, Math.atan2(ux, uz), 1, 1, 1));
          }
        }

        // (d) 교량 하부 교각(pier) 배치 — 외곽 링(ri === 0)을 따라 24 m 경간 간격
        if (ri === 0 && avgE >= 2.8) {
          pierAcc += segL;
          if (pierAcc >= 24.0) {
            pierAcc = 0;
            // 안쪽 반대편 상판 가장자리까지 실제 교량 폭 W 측정 (광폭 한강교량·분기부 대응 56 m)
            const W = rayExitDist(pg.rings, mx - nx * 0.2, mz - nz * 0.2, -nx, -nz, 56.0);
            if (W === null || W < 3.6) continue;
            const cx = mx - nx * (W * 0.5 + 0.2), cz = mz - nz * (W * 0.5 + 0.2);
            if (!inCell(cx, cz) || (core && core(cx, cz))) continue;
            const deckMidY = (ya + yb) * 0.5;
            const gCenter = H(cx, cz);
            const clearCenter = deckMidY - gCenter;
            if (clearCenter < 2.8) continue;
            if (hasNearbyBent(cx, cz, deckMidY)) continue;
            bents.push({ x: cx, z: cz, y: deckMidY });

            const thick = deckThickOf(clearCenter);
            const soffitY = deckMidY - thick;
            const capH = Math.min(1.15, Math.max(0.7, clearCenter * 0.14));
            const padH = 0.22;
            const capTopY = soffitY - padH;
            const capBotY = capTopY - capH;
            const capLen = Math.max(3.0, W - 1.3);
            const capYaw = Math.atan2(-nx, -nz);   // 교량 횡방향 축(+Z)

            // 교각 기둥 위치 결정: 좁은 램프(< 12.5 m)는 단주, 넓은 교량(>= 12.5 m) 또는 중앙에 지상차도가 있으면 2주식 문형 교각
            const wantTwin = W >= 12.5 || nearCarr(cx, cz, 1.0);
            const colOffsets = wantTwin
              ? [-Math.min(W * 0.34, 5.8), Math.min(W * 0.34, 5.8)]
              : [0];
            const colR = wantTwin ? 0.78 : 0.72;

            let placedCols = 0;
            const finalOffsets: number[] = [];
            for (const off0 of colOffsets) {
              // 하부 차도와 겹치면 횡방향으로 ±1.5 m ~ ±3.5 m 미세 이동해 보도·분리대 위에 안착
              let bestOff: number | null = null;
              const tries = wantTwin
                ? [off0, off0 + Math.sign(off0) * 1.4, off0 + Math.sign(off0) * 2.6, off0 - Math.sign(off0) * 1.2]
                : [0, -2.8, 2.8, -4.2, 4.2];
              for (const cand of tries) {
                if (Math.abs(cand) > W * 0.52 + 1.5) continue;
                const px = cx - nx * cand, pz = cz - nz * cand;
                if (!nearCarr(px, pz, 0.85)) { bestOff = cand; break; }
              }
              if (bestOff === null) continue;
              const px = cx - nx * bestOff, pz = cz - nz * bestOff;
              const gy = H(px, pz);
              const colH = capBotY - (gy - 0.65);
              if (colH < 1.2) continue;
              colMats.push(trs(px, gy - 0.65, pz, 0, colR, colH, colR));
              footMats.push(trs(px, gy - 0.35, pz, capYaw, colR, 0.72, colR));
              finalOffsets.push(bestOff);
              placedCols++;
            }

            if (placedCols > 0) {
              // 코핑부(Pier Cap) 가로 보
              const minO = Math.min(...finalOffsets, -capLen * 0.42);
              const maxO = Math.max(...finalOffsets, capLen * 0.42);
              const spanW = Math.min(Math.max(maxO - minO + 1.6, 3.2), W + 2.5);
              const midO = (minO + maxO) * 0.5;
              const capX = cx - nx * midO, capZ = cz - nz * midO;
              capMats.push(trs(capX, capBotY, capZ, capYaw, 1.55, capH, spanW));

              // 탄성 받침(Bearing pads) 2~4개
              const nPad = spanW >= 11 ? 4 : spanW >= 6 ? 3 : 2;
              for (let p = 0; p < nPad; p++) {
                const po = midO + (-spanW * 0.36 + (spanW * 0.72) * (p / (nPad - 1)));
                padMats.push(trs(cx - nx * po, capTopY, cz - nz * po, capYaw, 1, 1, 1));
              }
            }
          }
        }
      }
    });
  }

  const g = new THREE.Group();
  g.name = 'hd-bridges-sub';
  const M = bridgeMats();
  const G = bridgeGeos();

  const addMerged = (pos: number[], mat: THREE.Material, name: string, cast = true) => {
    if (!pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    if(mat===M.steel||mat===M.joint)trafficPart(geo,mat,mat===M.joint?'joint':'steel');
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = cast;
    m.receiveShadow = true;
    g.add(m);
  };
  const addInst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], name: string, cast = true) => {
    if (!list.length) return;
    if(mat===M.bearing||mat===M.steel)trafficPart(geo,mat,mat===M.bearing?'rubber':'steel');
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    im.name = name;
    for (let i = 0; i < list.length; i++) im.setMatrixAt(i, list[i]);
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = cast;
    im.receiveShadow = true;
    g.add(im);
  };

  addMerged(soffitPos, M.concDark, 'hd-bridge-girder', true);
  addMerged(barrierPos, M.conc, 'hd-bridge-barrier', true);
  addMerged(railPos, M.steel, 'hd-bridge-rail', true);
  addMerged(jointPos, M.joint, 'hd-bridge-joint', false);
  addInst(G.col, M.conc, colMats, 'hd-bridge-piers', true);
  addInst(G.foot, M.concDark, footMats, 'hd-bridge-footings', true);
  addInst(G.cap, M.conc, capMats, 'hd-bridge-caps', true);
  addInst(G.pad, M.bearing, padMats, 'hd-bridge-bearings', false);
  addInst(G.post, M.steel, postMats, 'hd-bridge-rail-posts', false);

  return g.children.length ? g : null;
}
