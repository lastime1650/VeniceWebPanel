// CPU 기준 추적기: GPU Tracer.ts 와 같은 알고리즘·같은 자료 배치 (토로이달 캐스케이드, 벽돌 점유 단어). three 에 기대지 않음.
//  쓰임: ① 단위 시험 (해석해와 SVF 비교) ② GPU 결과 대조 ③ GIFallback 후보 (나) 의 Node 굽기
import { BRICK, BRICK_VOXELS, VF, type BrickData, type VscConfig } from '../voxel/format.ts';
import type { ClipmapLedger, BrickJob } from '../clipmap/ClipmapLedger.ts';

export class CpuVolume {
  readonly C: number; readonly dims: [number, number, number]; readonly nb: [number, number, number]; readonly cells: number[];
  readonly alb: Uint8Array[]; readonly nrm: Uint8Array[]; readonly occ: Uint32Array;
  winMin: [number, number, number][];
  constructor(cfg: VscConfig) {
    this.C = cfg.cascades.length; this.dims = cfg.cascades[0].dims; this.cells = cfg.cascades.map((c) => c.cell);
    this.nb = [this.dims[0] / BRICK, this.dims[1] / BRICK, this.dims[2] / BRICK];
    const n = this.dims[0] * this.dims[1] * this.dims[2];
    this.alb = this.cells.map(() => new Uint8Array(n * 4)); this.nrm = this.cells.map(() => new Uint8Array(n * 4));
    this.occ = new Uint32Array(this.nb[0] * this.nb[1] * this.nb[2] * this.C);
    this.winMin = this.cells.map(() => [0, 0, 0]);
  }
  setWindows(L: ClipmapLedger) { for (let c = 0; c < this.C; c++) this.winMin[c] = L.windowMin(c); }
  write(job: BrickJob, b: BrickData, occWord: number) {
    const [dx, dy] = this.dims, A = this.alb[job.cascade], Nn = this.nrm[job.cascade];
    for (let v = 0; v < BRICK_VOXELS; v++) {
      const x = job.sx * BRICK + (v & 7), y = job.sy * BRICK + ((v >> 3) & 7), z = job.sz * BRICK + (v >> 6);
      const t = ((z * dy + y) * dx + x) * 4;
      for (let k = 0; k < 4; k++) {
        A[t + k] = b.kind === 'empty' ? 0 : b.kind === 'solid' ? b.fill![k] : b.albedoOpacity![v * 4 + k];
        Nn[t + k] = b.kind === 'empty' ? 0 : b.kind === 'solid' ? b.fill![4 + k] : b.normalFlags![v * 4 + k];
      }
    }
    const [nbx, nby, nbz] = this.nb;
    this.occ[job.cascade * nbx * nby * nbz + (job.sz * nby + job.sy) * nbx + job.sx] = occWord;
  }
  private texel(c: number, ix: number, iy: number, iz: number) {
    const [dx, dy, dz] = this.dims;
    const x = ((ix % dx) + dx) % dx, y = ((iy % dy) + dy) % dy, z = ((iz % dz) + dz) % dz;
    return ((z * dy + y) * dx + x) * 4;
  }
  albedo(c: number, ix: number, iy: number, iz: number): [number, number, number] { const t = this.texel(c, ix, iy, iz), a = this.alb[c]; const f = (b: number) => { const x = b / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return [f(a[t]), f(a[t + 1]), f(a[t + 2])]; }
  /** 세계 점의 캐스케이드 (창 안 가장 고운 것, 여유 1 칸) */
  cascadeAt(x: number, y: number, z: number) {
    for (let c = 0; c < this.C; c++) { const cell = this.cells[c], lo = this.winMin[c]; const rx = (x - lo[0]) / cell, ry = (y - lo[1]) / cell, rz = (z - lo[2]) / cell; if (rx > 1 && ry > 1 && rz > 1 && rx < this.dims[0] - 1 && ry < this.dims[1] - 1 && rz < this.dims[2] - 1) return c; }
    return -1;
  }
  /** 칸 법선 (팔면체 풀기) */
  normal(c: number, ix: number, iy: number, iz: number): [number, number, number] {
    const [n0, n1] = this.normalFlags(c, ix, iy, iz);
    let ex = n0 / 255 * 2 - 1, ez = n1 / 255 * 2 - 1; const ny = 1 - Math.abs(ex) - Math.abs(ez);
    if (ny < 0) { const ox = ex, oz = ez; ex = (1 - Math.abs(oz)) * (ox >= 0 ? 1 : -1); ez = (1 - Math.abs(ox)) * (oz >= 0 ? 1 : -1); }
    const l = Math.hypot(ex, ny, ez) || 1; return [ex / l, ny / l, ez / l];
  }
  opacity(c: number, ix: number, iy: number, iz: number) { return this.alb[c][this.texel(c, ix, iy, iz) + 3] / 255; }
  normalFlags(c: number, ix: number, iy: number, iz: number) { const t = this.texel(c, ix, iy, iz), n = this.nrm[c]; return [n[t], n[t + 1], n[t + 2], n[t + 3]]; }

  /** 마지막 trace 가 멈춘 세계 위치 (맞은 점 근처) */
  hitPos: [number, number, number] = [0, 0, 0];
  /** GPU Tracer.ts 와 같은 걸음 — 반환 [T, 빠짐, 거리, 캐스케이드, 걸음 수] */
  trace(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist = 2500, maxSteps = 96, hitT = 0.02): [number, number, number, number, number] {
    const C = this.C, [Dx, Dy, Dz] = this.dims, [nbx, nby, nbz] = this.nb, NB = nbx * nby * nbz;
    let k = -1;
    for (let c = C - 1; c >= 0; c--) {
      const cell = this.cells[c], lo = this.winMin[c];
      const rx = (ox - lo[0]) / cell, ry = (oy - lo[1]) / cell, rz = (oz - lo[2]) / cell;
      if (rx > 1 && ry > 1 && rz > 1 && rx < Dx - 1 && ry < Dy - 1 && rz < Dz - 1) k = c;
    }
    if (k < 0) return [1, 1, 0, -1, 0];
    let px = ox, py = oy, pz = oz, Tr = 1, dist = 0, steps = 0;
    const ix_ = Math.abs(dx) > 1e-6 ? 1 / dx : 1e6, iy_ = Math.abs(dy) > 1e-6 ? 1 / dy : 1e6, iz_ = Math.abs(dz) > 1e-6 ? 1 / dz : 1e6;
    for (; steps < maxSteps; steps++) {
      const cell = this.cells[k], lo = this.winMin[k];
      const pvx = px / cell, pvy = py / cell, pvz = pz / cell;
      const ivx = Math.floor(pvx), ivy = Math.floor(pvy), ivz = Math.floor(pvz);
      const rx = ivx - Math.floor(lo[0] / cell + 0.5), ry = ivy - Math.floor(lo[1] / cell + 0.5), rz = ivz - Math.floor(lo[2] / cell + 0.5);
      if (rx < 0 || ry < 0 || rz < 0 || rx >= Dx || ry >= Dy || rz >= Dz) { k++; if (k >= C) return [Tr, 1, dist, C - 1, steps]; continue; }
      const bx = Math.floor(ivx / BRICK), by = Math.floor(ivy / BRICK), bz = Math.floor(ivz / BRICK);
      const sx = ((bx % nbx) + nbx) % nbx, sy = ((by % nby) + nby) % nby, sz = ((bz % nbz) + nbz) % nbz;
      const w = this.occ[k * NB + (sz * nby + sy) * nbx + sx];
      let size = BRICK, cx = bx * BRICK, cy = by * BRICK, cz = bz * BRICK, a = 0;
      if (w) {
        const ox3 = (ivx - bx * BRICK) >> 2, oy3 = (ivy - by * BRICK) >> 2, oz3 = (ivz - bz * BRICK) >> 2;
        const bit = 1 + ox3 + oy3 * 2 + oz3 * 4;
        if ((w >>> bit) & 1) { size = 1; cx = ivx; cy = ivy; cz = ivz; a = this.opacity(k, ivx, ivy, ivz); }
        else { size = 4; cx = bx * BRICK + ox3 * 4; cy = by * BRICK + oy3 * 4; cz = bz * BRICK + oz3 * 4; }
      }
      const tx = Math.abs(dx) > 1e-6 ? Math.abs(((dx > 0 ? cx + size : cx) - pvx) * ix_) : 1e9, ty = Math.abs(dy) > 1e-6 ? Math.abs(((dy > 0 ? cy + size : cy) - pvy) * iy_) : 1e9, tz = Math.abs(dz) > 1e-6 ? Math.abs(((dz > 0 ? cz + size : cz) - pvz) * iz_) : 1e9;
      const tExit = Math.max(Math.min(tx, ty, tz), 0);
      if (a > 0 && tExit > 0.02) { Tr *= Math.pow(Math.max(0, 1 - a), Math.min(tExit, 1.733)); if (Tr < hitT) { this.hitPos = [px, py, pz]; return [Tr, 0, dist, k, steps + 1]; } }
      const step = (tExit + 1e-3) * cell;
      px += dx * step; py += dy * step; pz += dz * step; dist += step;
      if (dist > maxDist) return [Tr, 1, dist, k, steps + 1];
    }
    return [Tr, 1, dist, k, steps];
  }

  /** SVF 칸 하나 (GPU SkyVisibility 와 같은 방향·원점 규칙) — 반환 [k0, k1x, k1y, k1z, 평균 걸음] */
  svfAt(c: number, ix: number, iy: number, iz: number, rays = 128): [number, number, number, number, number] {
    const [n0, n1, f] = this.normalFlags(c, ix, iy, iz);
    if (f & VF.INTERIOR) return [0, 0, 0, 0, 0];
    let ex = n0 / 255 * 2 - 1, ez = n1 / 255 * 2 - 1;
    let ny = 1 - Math.abs(ex) - Math.abs(ez);
    if (ny < 0) { const ox = ex, oz = ez; ex = (1 - Math.abs(oz)) * (ox >= 0 ? 1 : -1); ez = (1 - Math.abs(ox)) * (oz >= 0 ? 1 : -1); }
    const l = Math.hypot(ex, ny, ez) || 1, nx = ex / l, nny = ny / l, nz = ez / l;
    const cell = this.cells[c], a = this.opacity(c, ix, iy, iz);
    const solid = a >= 0.5 && !(f & VF.LEAF);
    const cxw = (ix + 0.5) * cell, cyw = (iy + 0.5) * cell, czw = (iz + 0.5) * cell;
    let h = Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791) ^ Math.imul(c, 2654435761 | 0);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h ^= h >>> 16;
    const seed = (h >>> 0) / 4294967296, rot = seed * Math.PI * 2, flip = ((seed * 7.31) % 1) < 0.5 ? -1 : 1;
    const cr = Math.cos(rot), sr = Math.sin(rot), ga = Math.PI * (3 - Math.sqrt(5));
    const side = (ox: number, oy: number, oz: number): [number, number, number, number, number] => {
      let e0 = 0, e1x = 0, e1y = 0, e1z = 0, st = 0, nr = 0, px = 0, nxx = 0, pz = 0, nzz = 0;
      for (let i = 0; i < rays; i++) {
        const y = (1 - ((i + 0.5) * 2) / rays) * flip, r = Math.sqrt(Math.max(0, 1 - y * y)), an = i * ga;
        const ax = Math.cos(an) * r, az = Math.sin(an) * r;
        const d = [ax * cr - az * sr, y, ax * sr + az * cr];
        if (d[1] <= 0) continue;
        const res = this.trace(ox, oy, oz, d[0], d[1], d[2]);
        const vis = res[0] * res[1];
        e0 += vis; e1x += d[0] * vis; e1y += d[1] * vis; e1z += d[2] * vis; st += res[4]; nr++;
        px += Math.max(0, d[0]) * vis; nxx += Math.max(0, -d[0]) * vis; pz += Math.max(0, d[2]) * vis; nzz += Math.max(0, -d[2]) * vis;
      }
      const k = 4 / rays;
      cube = [px * k, nxx * k, e1y * k, pz * k, nzz * k, e0 / rays];
      return [e0 / rays, (2 * e1x) / rays, (2 * e1y) / rays, (2 * e1z) / rays, st / Math.max(1, nr)];
    };
    let cube: number[] = [];
    const A = solid ? side(cxw + nx * cell * 1.01, cyw + nny * cell * 1.01, czw + nz * cell * 1.01) : side(cxw, cyw, czw);
    // 칸보다 얇은 벽: 반대쪽도 쏘고 작은 쪽 (GPU SkyVisibility 와 같음)
    const cubeA = cube;
    if (solid && (f & VF.THIN)) { const B = side(cxw - nx * cell * 1.01, cyw - nny * cell * 1.01, czw - nz * cell * 1.01); if (B[0] < A[0]) { this.lastCube = cube; return B; } }
    this.lastCube = cubeA;
    return A;
  }
  /** 마지막 svfAt 의 앰비언트 큐브 (GPU SkyVisibility 와 같은 꼴): [+x, −x, +y, +z, −z, k0] */
  lastCube: number[] = [0, 0, 0, 0, 0, 0];
  /** 칸의 하늘 보임 앰비언트 큐브 (SPEC §6.5) */
  svfCubeAt(c: number, ix: number, iy: number, iz: number, rays = 128): number[] {
    const [, , f] = this.normalFlags(c, ix, iy, iz);
    if (f & VF.INTERIOR) return [0, 0, 0, 0, 0, 0];
    this.svfAt(c, ix, iy, iz, rays);
    return this.lastCube.slice();
  }
}
