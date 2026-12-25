// CPU 기준 DDGI (SPEC §6.6, Majercik 외 2019): 한 캐스케이드의 프로브 격자 — 팔면체 조도(평균 코사인 가중 복사휘도)·거리 모멘트, 체비셰프 가시성
//  GPU 판(ProbeCascades, P4)의 알고리즘 검증용. 하늘로 빠진 광선 = 0 (하늘빛은 SVF, §6.1), 맞은 점 빛 = albedo/π · (E_sky + E_sun + E_bounce(이전 프로브))
import type { CpuVolume } from './cpuTracer.ts';

const IRR = 6, DIST = 14;   // 안쪽 텍셀 (테두리는 GPU 판만)

export function octEncode(x: number, y: number, z: number): [number, number] {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / l, v = z / l;
  if (y < 0) { const ou = u, ov = v; u = (1 - Math.abs(ov)) * (ou >= 0 ? 1 : -1); v = (1 - Math.abs(ou)) * (ov >= 0 ? 1 : -1); }
  return [u, v];
}
export function octDecode(u: number, v: number): [number, number, number] {
  let x = u, z = v; const y = 1 - Math.abs(u) - Math.abs(v);
  if (y < 0) { const ox = x, oz = z; x = (1 - Math.abs(oz)) * (ox >= 0 ? 1 : -1); z = (1 - Math.abs(ox)) * (oz >= 0 ? 1 : -1); }
  const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l];
}

export interface DDGIOpts { dims?: [number, number, number]; spacing?: number; rays?: number; hysteresis?: number; maxDist?: number }

export class CpuDDGI {
  readonly dims: [number, number, number]; readonly spacing: number; readonly origin: [number, number, number];
  readonly irr: Float32Array; readonly dist: Float32Array; readonly n: number;
  /** 재배치 오프셋 (세계 m) · 켜짐(1)/꺼짐(0) — Majercik 2021 재배치·분류 */
  readonly offset: Float32Array; readonly active: Uint8Array;
  rays: number; hyst: number; maxDist: number;
  private updates = 0;
  /** 시험용: 마지막 irradiance 의 프로브별 [위치, 무게, 조도] */
  dbg: unknown[] | null = null;
  private vol: CpuVolume;
  constructor(vol: CpuVolume, center: [number, number, number], o: DDGIOpts = {}) {
    this.vol = vol;
    this.dims = o.dims ?? [32, 12, 32]; this.spacing = o.spacing ?? 4; this.rays = o.rays ?? 96; this.hyst = o.hysteresis ?? 0.97;
    this.maxDist = o.maxDist ?? this.spacing * 1.5;
    this.origin = [0, 1, 2].map((k) => Math.floor(center[k] / this.spacing - this.dims[k] * (k === 1 ? 0.35 : 0.5))) as [number, number, number];
    this.n = this.dims[0] * this.dims[1] * this.dims[2];
    this.irr = new Float32Array(this.n * IRR * IRR * 3);
    this.offset = new Float32Array(this.n * 3); this.active = new Uint8Array(this.n).fill(1);
    this.dist = new Float32Array(this.n * DIST * DIST * 2).fill(0);
    for (let i = 0; i < this.dist.length; i += 2) { this.dist[i] = this.maxDist; this.dist[i + 1] = this.maxDist * this.maxDist; }
  }
  probePos(i: number): [number, number, number] {
    const [dx, dy] = this.dims, x = i % dx, y = Math.floor(i / dx) % dy, z = Math.floor(i / (dx * dy));
    return [(this.origin[0] + x + 0.5) * this.spacing + this.offset[i * 3], (this.origin[1] + y + 0.5) * this.spacing + this.offset[i * 3 + 1], (this.origin[2] + z + 0.5) * this.spacing + this.offset[i * 3 + 2]];
  }

  /** 프로브 자리 시험: 단단한 칸 안이거나 뒷면 맞음 > 25 % 면 막힌 것 */
  private blocked(p: number[], rays = 48): boolean {
    const V = this.vol, c = V.cascadeAt(p[0], p[1], p[2]);
    if (c < 0) return false;
    const cell = V.cells[c];
    if (V.opacity(c, Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell)) >= 0.5) return true;
    let back = 0;
    const ga = Math.PI * (3 - Math.sqrt(5));
    for (let r = 0; r < rays; r++) {
      const y = 1 - (2 * (r + 0.5)) / rays, s = Math.sqrt(1 - y * y), a = r * ga, d = [Math.cos(a) * s, y, Math.sin(a) * s];
      const res = V.trace(p[0], p[1], p[2], d[0], d[1], d[2], this.spacing * 2);
      if (res[1]) continue;
      const h = V.hitPos, hc = V.cascadeAt(h[0], h[1], h[2]); if (hc < 0) continue;
      const hcell = V.cells[hc], hx = Math.floor(h[0] / hcell), hy = Math.floor(h[1] / hcell), hz = Math.floor(h[2] / hcell), n = V.normal(hc, hx, hy, hz);
      // 칸보다 얇은 판(THIN)은 광선 쪽 면이 앞면 (1 칸 두께 상판 밑 프로브를 '막힘'으로 꺼서 고가 밑 되튐이 사라졌음, 2026-12-14)
      if (V.normalFlags(hc, hx, hy, hz)[2] & 16) continue;
      if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] > 0) back++;
    }
    return back > rays * 0.25;
  }
  /** 재배치·분류 (형상이 바뀐 뒤 한 번): 막힌 프로브를 칸 간격 0.45 안 빈 자리로, 못 찾으면 끔 */
  relocate(probes?: number[]) {
    const S = this.spacing, list = probes ?? Array.from({ length: this.n }, (_, i) => i);
    const dirs: number[][] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) if (a || b || c) { const l = Math.hypot(a, b, c); dirs.push([a / l, b / l, c / l]); }
    for (const i of list) {
      this.offset.fill(0, i * 3, i * 3 + 3);
      const p0 = this.probePos(i);
      if (!this.blocked(p0)) { this.active[i] = 1; continue; }
      let ok = false;
      for (const step of [0.15, 0.3, 0.45]) {
        for (const d of dirs) {
          const q = [p0[0] + d[0] * step * S, p0[1] + d[1] * step * S, p0[2] + d[2] * step * S];
          if (!this.blocked(q)) { this.offset.set([q[0] - p0[0], q[1] - p0[1], q[2] - p0[2]], i * 3); ok = true; break; }
        }
        if (ok) break;
      }
      this.active[i] = ok ? 1 : 0;
    }
  }

  /** 프로브 한 번 갱신. skyE(p, n) = 맞은 점 하늘 조도 (SVF 로) */
  update(skyE: (p: [number, number, number], n: [number, number, number]) => [number, number, number], first = false, probes?: number[]) {
    const R = this.rays, ga = Math.PI * (3 - Math.sqrt(5)), V = this.vol;
    const rot = this.updates++ * 2.399963;   // 갱신마다 방향 돌림
    const dirs: number[][] = [], rad: number[][] = [], dd: number[] = [];
    const list = probes ?? Array.from({ length: this.n }, (_, i) => i);
    const alpha = first ? 1 : 1 - this.hyst;
    for (const i of list) {
      if (!this.active[i]) continue;
      const p = this.probePos(i);
      dirs.length = 0; rad.length = 0; dd.length = 0;
      for (let r = 0; r < R; r++) {
        const y = 1 - (2 * (r + 0.5)) / R, s = Math.sqrt(1 - y * y), a = r * ga + rot;
        const d = [Math.cos(a) * s, y, Math.sin(a) * s];
        const res = V.trace(p[0], p[1], p[2], d[0], d[1], d[2], 2500, 160);   // 끝까지 (GPU 와 같음)
        let L = [0, 0, 0], dist = this.maxDist;
        if (!res[1]) {
          dist = Math.min(res[2], this.maxDist);
          const h = V.hitPos, c = V.cascadeAt(h[0], h[1], h[2]);
          if (c >= 0) {
            const cell = V.cells[c];
            // 맞은 칸 (막힌 칸) 과 그 법선·알베도
            const ix = Math.floor(h[0] / cell), iy = Math.floor(h[1] / cell), iz = Math.floor(h[2] / cell);
            let n = V.normal(c, ix, iy, iz); const alb = V.albedo(c, ix, iy, iz);
            if (V.normalFlags(c, ix, iy, iz)[2] & 16 /* VF.THIN */ && n[0] * d[0] + n[1] * d[1] + n[2] * d[2] > 0) n = [-n[0], -n[1], -n[2]];
            if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0) {   // 앞면만 (뒷면 = 벽 속 → 0, DDGI 의 뒷면 판정)
              const q: [number, number, number] = [h[0] + n[0] * cell, h[1] + n[1] * cell, h[2] + n[2] * cell];
              const Es = skyE(q, n), Eb = this.irradiance(q, n);
              L = [0, 1, 2].map((k) => (alb[k] / Math.PI) * (Es[k] + Eb[k]));
              if (this.dbg && L[0] > 0) this.dbg.push({ i, d: d.map((x) => +x.toFixed(2)), h: h.map((x) => +x.toFixed(2)), n: n.map((x) => +x.toFixed(2)), Es: +Es[0].toFixed(3), Eb: +Eb[0].toFixed(3) });
            } else dist = Math.min(dist, 0.2 * this.spacing) * -1;   // 뒷면: DDGI 처럼 거리 줄여 표시
          }
        }
        dirs.push(d); rad.push(L); dd.push(dist);
      }
      // 조도 텍셀: 코사인 가중 평균 복사휘도
      for (let t = 0; t < IRR * IRR; t++) {
        const u = ((t % IRR) + 0.5) / IRR * 2 - 1, v = (Math.floor(t / IRR) + 0.5) / IRR * 2 - 1, td = octDecode(u, v);
        let w = 0; const s = [0, 0, 0];
        for (let r = 0; r < R; r++) { const c = Math.max(0, td[0] * dirs[r][0] + td[1] * dirs[r][1] + td[2] * dirs[r][2]); if (!c) continue; w += c; for (let k = 0; k < 3; k++) s[k] += rad[r][k] * c; }
        const o = (i * IRR * IRR + t) * 3;
        for (let k = 0; k < 3; k++) { const v2 = w > 0 ? s[k] / w : 0; this.irr[o + k] += (v2 - this.irr[o + k]) * alpha; }
      }
      for (let t = 0; t < DIST * DIST; t++) {
        const u = ((t % DIST) + 0.5) / DIST * 2 - 1, v = (Math.floor(t / DIST) + 0.5) / DIST * 2 - 1, td = octDecode(u, v);
        let w = 0, m1 = 0, m2 = 0;
        for (let r = 0; r < R; r++) { const c = Math.pow(Math.max(0, td[0] * dirs[r][0] + td[1] * dirs[r][1] + td[2] * dirs[r][2]), 50); if (c < 1e-6) continue; const d = Math.abs(dd[r]); w += c; m1 += d * c; m2 += d * d * c; }
        const o = (i * DIST * DIST + t) * 2;
        if (w > 0) { this.dist[o] += (m1 / w - this.dist[o]) * alpha; this.dist[o + 1] += (m2 / w - this.dist[o + 1]) * alpha; }
      }
    }
  }

  private sampleOct(arr: Float32Array, i: number, N: number, ch: number, d: [number, number, number], out: number[]) {
    const [u, v] = octEncode(d[0], d[1], d[2]);
    const fx = Math.min(N - 1, Math.max(0, (u * 0.5 + 0.5) * N - 0.5)), fy = Math.min(N - 1, Math.max(0, (v * 0.5 + 0.5) * N - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(N - 1, x0 + 1), y1 = Math.min(N - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
    for (let k = 0; k < ch; k++) {
      const g = (x: number, y: number) => arr[(i * N * N + y * N + x) * ch + k];
      out[k] = (g(x0, y0) * (1 - tx) + g(x1, y0) * tx) * (1 - ty) + (g(x0, y1) * (1 - tx) + g(x1, y1) * tx) * ty;
    }
  }

  /** 조도 E_bounce (= π · 평균 코사인 가중 복사휘도) — 8 프로브, 체비셰프 가시성·법선 편향 (Majercik 2019 §4) */
  irradiance(p: [number, number, number], n: [number, number, number], view?: [number, number, number]): [number, number, number] {
    const S = this.spacing, bias = 0.3 * S;
    const v = view ?? n;
    // 안전 편향: 편향 선분 위 3 점을 복셀에서 보고, 단단한 칸 앞에서 멈춤 (얇은 벽 너머 프로브로 새지 않게 — 시험 P4-D2)
    // 점이 얇은 면의 두꺼워진 복셀 속이면 법선 쪽으로 빈 칸까지 (최대 2 칸) — 얇은 처마·캐노피 천장
    const solidAt = (x: number, y: number, z: number) => { const c = this.vol.cascadeAt(x, y, z); if (c < 0) return false; const cell = this.vol.cells[c]; return this.vol.opacity(c, Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)) >= 0.5; };
    const c0 = this.vol.cascadeAt(p[0], p[1], p[2]), cell0 = c0 >= 0 ? this.vol.cells[c0] : 1;
    if (solidAt(p[0], p[1], p[2])) for (let k = 1; k <= 4; k++) { const t = k * 0.5 * cell0; if (!solidAt(p[0] + n[0] * t, p[1] + n[1] * t, p[2] + n[2] * t)) { p = [p[0] + n[0] * t, p[1] + n[1] * t, p[2] + n[2] * t]; break; } }
    const bd = [n[0] * 0.2 + v[0] * 0.8, n[1] * 0.2 + v[1] * 0.8, n[2] * 0.2 + v[2] * 0.8];
    let bl = bias;
    for (const f of [1 / 3, 2 / 3, 1]) {
      const x = p[0] + bd[0] * bias * f, y = p[1] + bd[1] * bias * f, z = p[2] + bd[2] * bias * f, c = this.vol.cascadeAt(x, y, z);
      if (c >= 0) { const cell = this.vol.cells[c]; if (this.vol.opacity(c, Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)) >= 0.5) { bl = bias * (f - 1 / 3) * 0.9; break; } }
    }
    const q = [p[0] + bd[0] * bl, p[1] + bd[1] * bl, p[2] + bd[2] * bl];
    const g = [0, 1, 2].map((k) => q[k] / S - 0.5 - this.origin[k]);
    const b = g.map(Math.floor), f = g.map((x, k) => x - b[k]);
    let wsum = 0; const acc = [0, 0, 0], tmp = [0, 0, 0], dm = [0, 0];
    for (let c = 0; c < 8; c++) {
      const o = [c & 1, (c >> 1) & 1, (c >> 2) & 1], idx = o.map((x, k) => b[k] + x);
      if (idx.some((x, k) => x < 0 || x >= this.dims[k])) continue;
      const i = (idx[2] * this.dims[1] + idx[1]) * this.dims[0] + idx[0];
      if (!this.active[i]) continue;
      const pp = this.probePos(i);
      const tri = o.reduce((w, x, k) => w * (x ? f[k] : 1 - f[k]), 1);
      const dir = [pp[0] - p[0], pp[1] - p[1], pp[2] - p[2]], dl = Math.hypot(dir[0], dir[1], dir[2]) || 1e-4;
      const dn = [dir[0] / dl, dir[1] / dl, dir[2] / dl];
      let w = ((dn[0] * n[0] + dn[1] * n[1] + dn[2] * n[2] + 1) / 2) ** 2 + 0.2;
      // 체비셰프: 프로브에서 이 점 쪽 거리 분포
      const qp = [q[0] - pp[0], q[1] - pp[1], q[2] - pp[2]], ql = Math.hypot(qp[0], qp[1], qp[2]) || 1e-4;
      this.sampleOct(this.dist, i, DIST, 2, [qp[0] / ql, qp[1] / ql, qp[2] / ql], dm);
      if (ql > dm[0]) { const varc = Math.max(1e-4, dm[1] - dm[0] * dm[0]), dd = ql - dm[0]; w *= Math.max(0, (varc / (varc + dd * dd)) ** 3); }
      w = Math.max(1e-6, w);
      // 작은 무게 눌러 줄이기 (RTXGI DDGI: crush threshold 0.2) — 가려진 프로브가 정규화로 커지지 않게
      if (w < 0.2) w *= (w * w) / 0.04;
      w *= tri;
      this.sampleOct(this.irr, i, IRR, 3, n, tmp);
      for (let k = 0; k < 3; k++) acc[k] += tmp[k] * w;
      wsum += w;
      this.dbg?.push([pp.map((x) => +x.toFixed(2)), +w.toExponential(2), +tmp[0].toFixed(3), +ql.toFixed(2), +dm[0].toFixed(2)]);
    }
    return wsum > 0 ? (acc.map((x) => (Math.PI * x) / wsum) as [number, number, number]) : [0, 0, 0];
  }
}
