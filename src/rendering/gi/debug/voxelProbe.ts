// B1 확인용 (GPU 없이): maplab 페이지에서 해석 복셀 공급기를 돌리고 CPU 거울의 단면을 그림. 디버그 보기 `voxels`(SPEC §13)의 CPU 판.
//  쓰는 곳: scripts/render/gi-voxel-slices.mjs (page.evaluate 로 import). 렌더 경로에는 안 붙음.
import { GIVoxelFeeder } from '../voxel/GIVoxelFeeder';
import { SeoulGIAdapter } from '../world/seoulAdapter';
import { vscForTier, BRICK, VF, decAlbedo, decOct } from '../voxel/format';

type Lab = { world: Record<string, unknown> & { states: Map<string, { group: unknown }> }; camera: { position: { x: number; y: number; z: number } }; walker: { position: { x: number; y: number; z: number } } };

export interface Probe { feeder: GIVoxelFeeder; adapter: SeoulGIAdapter; stop(): void; frameMs: number[]; parts: Record<string, number[]>; ready: Record<string, number>; mark(): void }

export function startVoxelProbe(lab: Lab, level = 0): Probe {
  const feeder = new GIVoxelFeeder(vscForTier(level)!, { mirror: true });
  const adapter = new SeoulGIAdapter(lab.world as never, feeder);
  adapter.attach(true);   // 붙기 전에 지은 칸은 다시 짓게 함
  const frameMs: number[] = [];
  /** 항목별 주 스레드 ms (프레임마다): 어댑터 각 항목 + 공급기 update (장부·일감 보내기). 거울 쓰기(drain)는 시험용이라 따로 */
  const parts: Record<string, number[]> = { field: [], deck: [], tree: [], scan: [], coarse: [], feeder: [], mirror: [] };
  let t00 = performance.now();
  /** 수렴 시각 (시작부터 s): c0·c1·all 이 처음 남은 일 0 이 된 때 */
  const ready: Record<string, number> = {};
  let lastSig = -1;
  // 긴 작업 (주 스레드 50 ms 넘음, 시작·길이 ms) — 준비 시간에서 GI 와 상관없는 멈춤(셰이더 컴파일 등) 몫을 따로 보이려고 (오케스트레이터 2026-12-14)
  const longs: [number, number][] = [];
  let longObs: PerformanceObserver | null = null;
  try { longObs = new PerformanceObserver((l) => { for (const e of l.getEntries()) { longs.push([e.startTime, e.duration]); if (longs.length > 2000) longs.shift(); } }); longObs.observe({ entryTypes: ['longtask'] }); } catch { /* 없음 */ }
  /** [a, b] (s, t00 기준) 와 겹친 긴 작업 시간 합 (s) */
  const longIn = (a: number, b: number) => { let s = 0; const A = t00 + a * 1000, B = t00 + b * 1000; for (const [st, d] of longs) s += Math.max(0, Math.min(B, st + d) - Math.max(A, st)); return s / 1000; };
  let on = true;
  const tick = () => {
    if (!on) return;
    const t0 = performance.now();
    const p = lab.walker.position;
    adapter.update(p.x, p.z);
    const t1 = performance.now();
    feeder.update(p.x, p.y + 1.6, p.z);
    const t2 = performance.now();
    feeder.drainUploads(1e9);   // GPU 없음: 거울만 (런타임에서는 GPU 올리기로 바뀜)
    const t3 = performance.now();
    frameMs.push(t2 - t0);   // 런타임과 같은 몫 (거울 쓰기 뺌)
    for (const k of Object.keys(adapter.lastMs) as (keyof typeof adapter.lastMs)[]) parts[k].push(adapter.lastMs[k]);
    parts.feeder.push(t2 - t1); parts.mirror.push(t3 - t2);
    if (frameMs.length > 600) { frameMs.shift(); for (const a of Object.values(parts)) a.shift(); }
    const L = feeder.ledger, el = (performance.now() - t00) / 1000;
    // 캐스케이드 창 반폭 안의 칸 높이장만 기다림 (C0 ±64 m, C1 ±128 m; 전체는 모든 칸)
    const fly = feeder.progress().inflight > 0 || feeder.queued > 0 || adapter.stats.chunks === 0;
    const half = (ci: number) => L.cascades[ci].nb[0] * 8 * L.cascades[ci].cell / 2;
    if (ready.c0 === undefined && el > 0.5 && L.pending(0) === 0 && !fly && adapter.fieldsPending(p.x, p.z, half(0)) === 0) ready.c0 = el;
    if (ready.c1 === undefined && el > 0.5 && L.pending(0) === 0 && L.pending(1) === 0 && !fly && adapter.fieldsPending(p.x, p.z, half(1)) === 0) ready.c1 = el;
    if (ready.all === undefined && el > 0.5 && L.pending() === 0 && !fly && adapter.fieldsPending() === 0) ready.all = el;
    // maplab 청크가 처음 들어온 시각 (GI 몫과 나누려고: 그 전은 월드 읽기)
    if (ready.firstChunk === undefined && adapter.stats.chunks > 0) ready.firstChunk = el;
    // 월드 쪽 마지막 자료 도착 (청크 수·원천 수가 마지막으로 바뀐 때) — 그 뒤 GI 가 따라잡는 데 걸린 시간 = all − lastSource
    const sig = adapter.stats.chunks * 1e6 + feeder.stats.sourcesSent;
    if (sig !== lastSig) { lastSig = sig; ready.lastSource = el; }
    // SPEC §14.3 준비 시간: C0 창(xz) 안 마지막 월드 자료 도착부터 C0 가 다 지어질 때까지 (c0Lag), 가장 거친 창 기준 전체 (allLag).
    //  새 자료가 오면 그 창의 잰 값을 지우고 다시 잼 → 남는 값 = 마지막 도착 뒤 따라잡은 시간
    const inWin = (r: number[], h: number) => r[2] >= p.x - h && r[0] <= p.x + h && r[3] >= p.z - h && r[1] <= p.z + h;
    for (const r of feeder.arrivals) {
      if (inWin(r, half(0))) { ready.lastC0Data = el; delete ready.c0Lag; delete ready.c0LagLong; delete ready.c0LagNet; }
      if (inWin(r, half(L.cascades.length - 1))) { ready.lastAllData = el; delete ready.allLag; delete ready.allLagLong; delete ready.allLagNet; }
    }
    feeder.arrivals.length = 0;
    const c0Done = L.pending(0) === 0 && !fly && adapter.fieldsPending(p.x, p.z, half(0)) === 0;
    const allDone = L.pending() === 0 && !fly && adapter.fieldsPending() === 0;
    if (ready.lastC0Data !== undefined && ready.c0Lag === undefined && c0Done) { ready.c0Lag = el - ready.lastC0Data; ready.c0LagLong = longIn(ready.lastC0Data, el); ready.c0LagNet = ready.c0Lag - ready.c0LagLong; }
    if (ready.lastAllData !== undefined && ready.allLag === undefined && allDone) { ready.allLag = el - ready.lastAllData; ready.allLagLong = longIn(ready.lastAllData, el); ready.allLagNet = ready.allLag - ready.allLagLong; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { feeder, adapter, frameMs, parts, ready, mark() { t00 = performance.now(); for (const k of Object.keys(ready)) delete ready[k]; }, stop() { on = false; longObs?.disconnect(); adapter.detach(); feeder.dispose(); } };
}

/** 캐스케이드 ci 의 수평 단면 (세계 높이 y) — 알베도 × 불투명도, 잎은 초록 테두리, 상판은 자홍 점, 빈 칸은 하늘색 */
export function sliceImage(probe: Probe, ci: number, y: number, mode: 'albedo' | 'normal' = 'albedo'): string {
  const f = probe.feeder, M = f.mirror![ci], c = f.ledger.cascades[ci], cell = c.cell;
  const [dx, dy, dz] = M.dims, o = f.ledger.windowMin(ci);
  const vy = Math.floor(y / cell), ty = ((vy % dy) + dy) % dy;
  const cv = document.createElement('canvas'); cv.width = dx; cv.height = dz;
  const g = cv.getContext('2d')!, img = g.createImageData(dx, dz);
  const ox = Math.round(o[0] / cell), oz = Math.round(o[2] / cell);
  for (let k = 0; k < dz; k++) for (let i = 0; i < dx; i++) {
    const vx = ox + i, vz = oz + k, tx = ((vx % dx) + dx) % dx, tz = ((vz % dz) + dz) % dz;
    const t = ((tz * dy + ty) * dx + tx) * 4, q = (k * dx + i) * 4;
    const a = M.data[t + 3] / 255, fl = M.nf[t + 2];
    let r = 0.55, gg = 0.75, b = 0.95;   // 빈 칸
    if (a > 0) {
      if (mode === 'normal') { const n = decOct(M.nf[t], M.nf[t + 1]); r = n[0] * 0.5 + 0.5; gg = n[1] * 0.5 + 0.5; b = n[2] * 0.5 + 0.5; }
      else { r = Math.sqrt(decAlbedo(M.data[t])); gg = Math.sqrt(decAlbedo(M.data[t + 1])); b = Math.sqrt(decAlbedo(M.data[t + 2])); }
      const m = a; r = r * m + 0.55 * (1 - m); gg = gg * m + 0.75 * (1 - m); b = b * m + 0.95 * (1 - m);
      if (fl & VF.LEAF) { gg = Math.min(1, gg + 0.25); }
      if (fl & VF.DECK) { r = Math.min(1, r + 0.35); b = Math.min(1, b + 0.35); }
      if (fl & VF.INTERIOR) { r *= 0.6; gg *= 0.6; b *= 0.6; }
    }
    img.data[q] = r * 255; img.data[q + 1] = gg * 255; img.data[q + 2] = b * 255; img.data[q + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}

/** 세로 단면 (z 고정, x–y) */
export function sectionImage(probe: Probe, ci: number, z: number): string {
  const f = probe.feeder, M = f.mirror![ci], c = f.ledger.cascades[ci], cell = c.cell;
  const [dx, dy, dz] = M.dims, o = f.ledger.windowMin(ci);
  const vz = Math.floor(z / cell), tz = ((vz % dz) + dz) % dz;
  const cv = document.createElement('canvas'); cv.width = dx; cv.height = dy;
  const g = cv.getContext('2d')!, img = g.createImageData(dx, dy);
  const ox = Math.round(o[0] / cell), oy = Math.round(o[1] / cell);
  for (let j = 0; j < dy; j++) for (let i = 0; i < dx; i++) {
    const vx = ox + i, vy = oy + (dy - 1 - j), tx = ((vx % dx) + dx) % dx, ty = ((vy % dy) + dy) % dy;
    const t = ((tz * dy + ty) * dx + tx) * 4, q = (j * dx + i) * 4;
    const a = M.data[t + 3] / 255, fl = M.nf[t + 2];
    let r = 0.55, gg = 0.75, b = 0.95;
    if (a > 0) {
      r = Math.sqrt(decAlbedo(M.data[t])) * a + 0.55 * (1 - a); gg = Math.sqrt(decAlbedo(M.data[t + 1])) * a + 0.75 * (1 - a); b = Math.sqrt(decAlbedo(M.data[t + 2])) * a + 0.95 * (1 - a);
      if (fl & VF.LEAF) gg = Math.min(1, gg + 0.25);
      if (fl & VF.DECK) { r = Math.min(1, r + 0.35); b = Math.min(1, b + 0.35); }
      if (fl & VF.INTERIOR) { r *= 0.6; gg *= 0.6; b *= 0.6; }
    }
    img.data[q] = r * 255; img.data[q + 1] = gg * 255; img.data[q + 2] = b * 255; img.data[q + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}

export { BRICK };
