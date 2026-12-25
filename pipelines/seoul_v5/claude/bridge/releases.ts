// Claude V5.1 track releases (pipelines/seoul_v5/claude), orchestrator-approved buildings on the rapid layer.
// Data: public/seoul-bld-claude/index.json + NGII_<id>.r<rev>.glb (LOD0/1/2 in one Meshopt+KTX2 GLB), written atomically.
// Hooked from SeoulLandmarks (see bridge/hook.diff). The host rapid row keeps its outline for search and
// collision; it is hidden only while the release model is shown, exactly like the landmark bindings.
// Rows bind by the full 5 cm host ring (every vertex, in order), never by radius or name.
// The GLB is Meshopt + KTX2 and goes through the V5.1 bridge with the same calls the Claude map check
// (claude/tools/mapcheck.mjs) verified: loaderFor, configureMaterial, assemble(ground -.26), select, releaseSource.
// Multi-ring rows (orchestrator 2026-12-16, row format from T2): a complex whose NGII outline is split into pieces lists the
// extra pieces in `hosts`. The model shows only when the main ring AND every host ring match exactly one rapid row each
// (full 5 cm ring); then all of them are hidden. If any ring does not match, or a ring's chunk is not prepared within
// RING_WAIT, the row is rejected: no model, every rapid row stays, a warning, status unmatched. A mismatch is final for the
// session; a timeout (slow chunk streaming, phones) is retried in a new round when a ring chunk is prepared again, and a round
// passes only if EVERY ring chunk is prepared in that round (a chunk still standing from an earlier round was built with its
// rapid row, so binding the others would make a double shell).
// Standalone rows (orchestrator 2026-12-16): a real building the rapid layer left empty (e.g. NGII 2024 under construction,
// built since). `standalone: true`, grid = the NGII outline (5 cm). Nothing is hidden; the model loads only when NO rapid row
// overlaps the outline (>= 1 m², every chunk the outline ±40 m touches, checked at prepare) and is refused otherwise (final).
// While live, the outline is lent to the world as a walking blocker (blockers(), via the seoulWorld index() hook) and taken back
// when the model is released.
// Ground-cut rows (orchestrator 2026-12-17, 181984 sunken court): `cut.rings` = [{name, kind court|stairs|pit, ring, floor, foot?}]
// in absolute world m, copied by release.py from the revision's spec.ground_cut. While the model is live, every applyCut surface
// (terrain, roads, walks, curbs ...) is opened inside the court + stairs rings by swapping the VALUE of the shared cut uniforms of
// cuts.ts (taken from a probe material through modsOf; cuts.ts is unchanged; uniform values only, INV-4). There is one texture
// slot: the pit texture is bound only while the eye or the focus is within BIND_NEAR of a live cut, and the base value (the Yangjae
// replica ramps) is bound otherwise and when the last cut row is released (a cut set by someone else meanwhile is adopted as base).
// The walking floor there is the model datum + floor (floorAt, via the seoulWorld groundAt hook; pit > stairs (top -> foot) > court).
// The outer edge of the court + stairs union, except each stair's top edge, and the pit edge are lent as walking blockers (0.24 m
// bands), with the solid rings (columns, desks, benches), instead of the outline (the canopy is open).
import * as THREE from 'three';
import { applyCut } from '../../../../src/character/world/seoul/cuts';
import { modsOf } from '../../../../src/rendering/materials/portTags';
// @ts-ignore vite asset url (same HDRI as the Codex MapLab bridge, sha checked in releases.json)
// Reflection HDRI: the QA street HDRI box-downsized to 1024x512 (claude/assets/hdri/hdri-1k.json: source sha b73c9aac.., 28.6 MB -> 1.8 MB,
// means within 0.4 %). Orchestrator 2026-12-17: reflections only (PMREM), revert if the map check shows a difference; Blender QA keeps the source.
import sky from '../assets/hdri/hdri-1k.hdr?url&no-inline';

export type ClaudeRelease = {
  key: string; uid: string; name: string; x: number; z: number;
  chunk: [number, number]; grid: number[];          // host row ring in 5 cm units (flat x,z), from claude/tools/host.py
  glb: string; sha: string; sky: string; decision: string; revision: number;
  hosts?: { uid: string; chunk: [number, number]; grid: number[] }[];   // extra NGII pieces bound to this model (5 cm rings)
  parts?: string[]; ledger_uid?: string;                                // audit only
  standalone?: boolean;                                                 // no rapid host: grid = NGII outline
  cut?: { rings: CutRing[]; evidence?: unknown; reach?: { max_out_m: number; reach_max: number; reason: string } };
  datum?: { shift: number; door?: string; rule?: string; measured?: string; reason?: string; evidence?: string; verified?: string };   // datum shift: raise 0..1 m, or lower to -0.2 m only with reason + evidence + verified (orchestrator 12-17)
  // Partial site (orchestrator 12-17, 182445 under construction): the model stands on part of the host's NGII outline. The host rapid
  // row is hidden whole as usual; its walking blocker is swapped for the model footprint (grid, 5 cm), so the open ground walks.
  partial?: { grid: number[]; area_m2: number; host_area_m2: number; empty_m2: number; basis?: string };
  // Host clip (orchestrator 12-17, D타워): neighbouring rapid rows reaching into the outline, matched by their 5 cm ring; while the
  // model is live each one is built and blocks as its `keep` pieces (the row minus the outline, pieces >= 2 m²; none = hidden).
  clip?: { chunk: [number, number]; grid: number[]; keep: number[][]; cut_m2?: number; row_m2?: number }[];
};
/** One ring of a ground cut (absolute world m, x east / z south). floor = m relative to the model datum; stairs: floor = top end,
 *  foot = the court end. */
export type CutRing = { name?: string; kind: 'court' | 'stairs' | 'landing' | 'pit' | 'solid'; ring: number[][]; floor: number; foot?: number;
  top?: number[][] };   // stairs: top = the plaza edge [[x, z], [x, z]] (from a cut.json ramp); without it the edge away from the court

type CutU = { tex: { value: THREE.Texture }; box: { value: THREE.Vector4 }; res: number };
let cutU: CutU | undefined;
/** The shared cut uniforms of cuts.ts: every applyCut material reads these objects (WebGL and the WebGPU port tag). */
function cutUniforms() {
  if (cutU) return cutU;
  const probe = applyCut(new THREE.MeshBasicMaterial());          // never compiled: only its port tag is read
  cutU = modsOf(probe).find(k => k.kind === 'cut')?.args as CutU | undefined;
  probe.dispose();
  return cutU;
}
/** Signed-distance cut texture of rings, the same encoding as cuts.ts setCuts (r > .5 inside, box = x0, z0, nx, nz). */
function cutTexture(rings: number[][][], res: number) {
  const xs = rings.flat().map(p => p[0]), zs = rings.flat().map(p => p[1]);
  const x0 = Math.min(...xs) - 2, z0 = Math.min(...zs) - 2, x1 = Math.max(...xs) + 2, z1 = Math.max(...zs) + 2;
  const nx = Math.ceil((x1 - x0) / res) + 1, nz = Math.ceil((z1 - z0) / res) + 1, px = new Uint8Array(nx * nz);
  for (const ring of rings) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * res, z = z0 + j * res;
    let ins = false, m = 1e9;
    for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
      const [ax, az] = ring[b], [bx, bz] = ring[a];
      if ((az > z) !== (bz > z) && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) ins = !ins;
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
      m = Math.min(m, Math.hypot(x - ax - vx * t, z - az - vz * t));
    }
    const v = Math.round((Math.max(-1, Math.min(1, ins ? m : -m)) * .5 + .5) * 255);
    if (v > px[j * nx + i]) px[j * nx + i] = v;
  }
  const tex = new THREE.DataTexture(px, nx, nz, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  return { tex, box: new THREE.Vector4(x0, z0, nx, nz) };
}
const BIND_NEAR = 1450, BIND_FAR = 1500;   // m: the pit texture holds the one cut slot only near a live cut (hysteresis)
const segDist = (x: number, z: number, a: number[], b: number[]) => {
  const vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / L2));
  return Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t);
};
const inRing = (r: number[][], x: number, z: number) => {
  let h = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) h = !h; }
  return h;
};
type CutPlan = { rings: CutRing[]; holes: number[][][]; bb: [number, number, number, number];
  stairs: { r: CutRing; top: number[][][]; foot: number[][][] }[]; bands: number[][]; solids: number[][] };
/** Rings -> open set (court + stairs), stair top/foot edges, and blocker bands: the boundary of the court + stairs union (sampled
 *  every 0.25 m, merged per edge) except stair top edges, plus the pit edge. */
function planCut(rings: CutRing[]): CutPlan {
  const open = rings.filter(r => r.kind === 'court' || r.kind === 'stairs' || r.kind === 'landing').map(r => r.ring), courts = rings.filter(r => r.kind === 'court');
  const inOpen = (x: number, z: number) => open.some(r => inRing(r, x, z));
  const nearCourt = (p: number[]) => courts.some(c => c.ring.some((a, k) => segDist(p[0], p[1], a, c.ring[(k + 1) % c.ring.length]) < .3));
  const stairs = rings.filter(r => r.kind === 'stairs').map(r => {
    const top: number[][][] = [], ft: number[][][] = [];
    if (r.top) {                                          // explicit plaza edge: the foot is every edge touching neither top end
      const onTop = (p: number[]) => segDist(p[0], p[1], r.top![0], r.top![1]) < .05;
      top.push([r.top[0], r.top[1]]);
      r.ring.forEach((a, k) => { const b = r.ring[(k + 1) % r.ring.length]; if (!onTop(a) && !onTop(b)) ft.push([a, b]); });
    } else {                                              // vertices on a court edge are the foot, the edge between the others the top
      const foot = r.ring.map(nearCourt);
      r.ring.forEach((a, k) => { const j = (k + 1) % r.ring.length, b = r.ring[j]; if (!foot[k] && !foot[j]) top.push([a, b]); if (foot[k] && foot[j]) ft.push([a, b]); });
    }
    return { r, top, foot: ft };
  });
  const landTops = rings.filter(r => r.kind === 'landing' && r.top).map(r => r.top!);   // a landing's outer edge (on the ring) is the way in
  const isTop = (x: number, z: number) => stairs.some(s => s.top.some(([p, q]) => segDist(x, z, p, q) < .05)) || landTops.some(([p, q]) => segDist(x, z, p, q) < .05);   // a boundary piece on a stair top stays open
  const bands: number[][] = [], h = .12;
  const band = (a: number[], b: number[]) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L * h, nz = dx / L * h;
    bands.push([a[0] + nx, a[1] + nz, b[0] + nx, b[1] + nz, b[0] - nx, b[1] - nz, a[0] - nx, a[1] - nz]);
  };
  for (const r of open) r.forEach((a, k) => {
    const b = r[(k + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / .25));
    const nx = -(b[1] - a[1]) / (L || 1), nz = (b[0] - a[0]) / (L || 1);
    let run: number[] | undefined;
    for (let i = 0; i <= n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, m = (t0 + t1) / 2;
      const p = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], mx = a[0] + (b[0] - a[0]) * m, mz = a[1] + (b[1] - a[1]) * m;
      const edge = i < n && inOpen(mx + nx * .15, mz + nz * .15) !== inOpen(mx - nx * .15, mz - nz * .15) && !isTop(mx, mz);
      if (edge && !run) run = p;
      if (!edge && run) { band(run, p); run = undefined; }
    }
  });
  for (const p of rings.filter(r => r.kind === 'pit')) p.ring.forEach((a, k) => band(a, p.ring[(k + 1) % p.ring.length]));
  const all = rings.flatMap(r => r.ring), bb: [number, number, number, number] = [Math.min(...all.map(p => p[0])), Math.min(...all.map(p => p[1])), Math.max(...all.map(p => p[0])), Math.max(...all.map(p => p[1]))];
  const solids = rings.filter(r => r.kind === 'solid').map(r => r.ring.flat());   // columns, desks, benches: blocked as they are
  return { rings, holes: open, bb, stairs, bands, solids };
}
type Ring = { uid: string; chunk: string; grid: number[]; ok?: boolean; seen?: number; clear?: boolean };   // clear = standalone empty-site check   // ok = 5 cm match (cached), seen = round
type Terrain = { ensure(x: number, z: number, x1: number, z1: number): Promise<void>; at(x: number, z: number): number };
type Icon = { key: string; name: string; x: number; z: number; source: [number, number, number, number, number][];
  piers: number[][]; version: [string, string] };
type Live = { block: any; source: THREE.Object3D; glass: Set<THREE.MeshStandardMaterial>; lod: number };
type Slot = { row: ClaudeRelease; icon: Icon; live?: Live; pending?: Promise<void>; failed: boolean; retired: boolean;
  rings: Ring[]; rejected?: string; verified?: Promise<boolean>; round: number; timedOut?: boolean;
  outline?: number[]; obb?: [number, number, number, number]; lent?: [unknown[], object][]; taken?: [unknown[], object][]; clipped?: number[][];
  cut?: CutPlan & { datum?: number; open?: boolean }; shop?: { f: number[]; bb: [number, number, number, number] }[] };

// LOD thresholds of the V5.1 MapLab bridge (threejs_bridge/maplab.mjs nextLevel).
function nextLevel(prev: number, d: number) {
  if (prev === 0 && d < 106) return 0;
  if (prev === 2 && d > 232) return 2;
  return d < 92 ? 0 : d < 255 ? 1 : 2;
}
const LOAD = 1220, DROP = 1450;   // m, as SeoulLandmarks: a model is dropped only after its chunks are gone
const RING_WAIT = 8000;          // ms: how long a chunk's prepare waits for the other chunks holding this row's rings
/** Phones and low-memory devices: a coarse pointer (touch screen) or navigator.deviceMemory <= 4 GB. Decided once at load. */
const LOW_DEVICE = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4);
const same = (f: number[], g: number[]) => f.length === g.length && f.every((v, k) => Math.round(v * 20) === g[k]);
const CLEAR_PAD = 40;           // m around a standalone outline: chunks whose rapid rows could reach into it
const bboxOf = (f: number[]): [number, number, number, number] => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < f.length; i += 2) { a = Math.min(a, f[i]); c = Math.max(c, f[i]); b = Math.min(b, f[i + 1]); d = Math.max(d, f[i + 1]); }
  return [a, b, c, d];
};
const inside = (f: number[], x: number, z: number) => {
  let h = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i], zi = f[i + 1], xj = f[j], zj = f[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) h = !h;
  }
  return h;
};
/** Overlap area of two flat rings (m²), sampled on a 0.5 m grid inside the bbox intersection. */
function overlapArea(f: number[], g: number[], gb: [number, number, number, number]) {
  const fb = bboxOf(f), x0 = Math.max(fb[0], gb[0]), z0 = Math.max(fb[1], gb[1]), x1 = Math.min(fb[2], gb[2]), z1 = Math.min(fb[3], gb[3]);
  if (x0 >= x1 || z0 >= z1) return 0;
  let n = 0;
  for (let x = x0 + .25; x < x1; x += .5) for (let z = z0 + .25; z < z1; z += .5) if (inside(f, x, z) && inside(g, x, z)) n++;
  return n * .25;
}
/** True while the ProgramGate holds o hidden (it swaps `visible` for an accessor until the programs are ready). */
const gated = (o: THREE.Object3D) => { const d = Object.getOwnPropertyDescriptor(o, 'visible'); return !!d && typeof d.get === 'function'; };
async function gateSettled(o: THREE.Object3D, max: number) {
  const t0 = performance.now();
  while (gated(o) && performance.now() - t0 < max) await new Promise(r => setTimeout(r, 50));
}

export class ClaudeReleases {
  private slots: Slot[] = [];
  private byChunk = new Map<string, Slot[]>();
  private clipByChunk = new Map<string, Slot[]>();       // host clip: chunks holding a neighbour row to cut (any chunk, not only the rings')
  private clipMap = new WeakMap<number[], number[][]>(); // rapid row footprint -> pieces to build instead, while the release is live
  private bound = new WeakMap<number[], Icon>();
  private renderer?: THREE.WebGLRenderer;
  private bridge?: any; private loader?: any; private night?: any; private urban?: THREE.Texture;
  private disposed = false; private made = 0; private freed = 0;
  private eye?: THREE.Vector3;
  private focus?: THREE.Vector3;
  readonly ready: Promise<void>;
  constructor(private group: THREE.Group, private ground: Terrain) {
    this.ready = this.read();
  }
  private async read() {
    try {
      const r = await fetch('/seoul-bld-claude/index.json');
      if (!r.ok) return;                                   // no release yet: rapid rows stay
      const rows: ClaudeRelease[] = await r.json();
      for (const row of rows) {
        if (!/^B\d+$/.test(row.key) || row.key === 'B18' || !/^[a-f0-9]{64}$/.test(row.sha)) continue;
        let rings: Ring[] = [{ uid: row.uid, chunk: row.chunk.join(','), grid: row.grid },
          ...(row.hosts ?? []).map(h => ({ uid: h.uid, chunk: h.chunk.join(','), grid: h.grid }))];
        let outline: number[] | undefined, obb: [number, number, number, number] | undefined;
        if (row.standalone) {                                // empty-site check in every chunk the outline (+pad) touches
          outline = row.grid.map(v => v / 20); obb = bboxOf(outline);
          const ids: string[] = [];
          for (let i = Math.floor((obb[0] - CLEAR_PAD) / 200); i <= Math.floor((obb[2] + CLEAR_PAD) / 200); i++)
            for (let j = Math.floor((obb[1] - CLEAR_PAD) / 200); j <= Math.floor((obb[3] + CLEAR_PAD) / 200); j++) ids.push(i + ',' + j);
          rings = ids.map(id => ({ uid: row.uid + ':clear', chunk: id, grid: row.grid, clear: true }));
        }
        const bad = rings.find(r => !Array.isArray(r.grid) || r.grid.length < 6 || r.grid.length % 2 || !/^-?\d+,-?\d+$/.test(r.chunk));
        const keys = new Set(rings.map(r => r.chunk + ':' + r.grid.join(',')));
        const icon: Icon = { key: row.key, name: row.name, x: row.x, z: row.z, piers: [], version: [row.sha, row.sha],
          source: row.standalone ? [] : rings.map(r => { const [a, b] = r.chunk.split(',').map(Number); return [a, b, r.grid[0], r.grid[1], r.grid.length] as [number, number, number, number, number]; }) };
        const slot: Slot = { row, icon, failed: false, retired: false, rings, round: 1, outline, obb };
        if (row.datum && !(Number.isFinite(row.datum.shift) && row.datum.shift <= 1 && (row.datum.shift >= 0 || (row.datum.shift >= -.2 && !!row.datum.reason && !!row.datum.evidence && !!row.datum.verified)))) { slot.rejected = 'bad datum shift'; console.warn('Claude V5.1 row rejected', row.key, slot.rejected); }
        if (row.cut) {                                       // a bad cut refuses the row (no model, rapid rows stay)
          // range (orchestrator 12-17): outline + at most 5 m, or a recorded per-row reach_max <= 8 m with a reason (release.py checks the
          // exact vertex distance and the overlaps; here the outline bbox + reach + 1 m)
          const cr = row.cut.rings ?? [], ob = obb ?? bboxOf(row.grid.map(v => v / 20)), rx = row.cut.reach;
          const reach = rx ? (rx.reach_max > 5 && rx.reach_max <= 8 && !!String(rx.reason ?? '').trim() ? rx.reach_max : -1) : 5, pad = reach + 1;
          const ok = reach > 0 && cr.length > 0 && cr.some(r => r.kind === 'court') && cr.every(r => ['court', 'stairs', 'landing', 'pit', 'solid'].includes(r.kind) && Array.isArray(r.ring) && r.ring.length >= 3
            && r.ring.every(p => p.length === 2 && p.every(Number.isFinite) && p[0] >= ob[0] - pad && p[0] <= ob[2] + pad && p[1] >= ob[1] - pad && p[1] <= ob[3] + pad)
            && Number.isFinite(r.floor) && r.floor > -6 && r.floor <= .5 && (r.kind !== 'stairs' || (Number.isFinite(r.foot) && r.foot! < r.floor)));
          if (ok) slot.cut = planCut(cr);
          else { slot.rejected = 'bad cut'; console.warn('Claude V5.1 row rejected', row.key, slot.rejected); }
        }
        if (row.standalone && row.hosts?.length) { slot.rejected = 'standalone row with hosts'; console.warn('Claude V5.1 row rejected', row.key, slot.rejected); }
        else if (bad || (!row.standalone && keys.size !== rings.length)) { slot.rejected = bad ? 'bad ring ' + bad.uid : 'duplicate ring'; console.warn('Claude V5.1 row rejected', row.key, slot.rejected); }
        this.slots.push(slot);
        for (const id of new Set(rings.map(r => r.chunk))) this.byChunk.set(id, [...(this.byChunk.get(id) ?? []), slot]);
        const okClip = (row.clip ?? []).every(c => Array.isArray(c.chunk) && c.chunk.length === 2 && Array.isArray(c.grid) && c.grid.length >= 6 && c.grid.length % 2 === 0
          && Array.isArray(c.keep) && c.keep.every(g => Array.isArray(g) && g.length >= 6 && g.length % 2 === 0 && g.every(Number.isInteger)));
        if (!okClip && !slot.rejected) { slot.rejected = 'bad clip'; console.warn('Claude V5.1 row rejected', row.key, slot.rejected); }
        if (row.clip?.length && row.standalone && !slot.rejected) { slot.rejected = 'standalone row with clip'; console.warn('Claude V5.1 row rejected', row.key, slot.rejected); }
        for (const id of new Set((row.clip ?? []).map(c => c.chunk.join(',')))) this.clipByChunk.set(id, [...(this.clipByChunk.get(id) ?? []), slot]);
      }
    } catch (e) { console.warn('Claude V5.1 releases unavailable', e); }
  }
  /** KTX2 needs the renderer's texture support. Until this is called nothing loads and the rapid rows stay. */
  attachRenderer(r: THREE.WebGLRenderer) { this.renderer = r; }
  get busy() { return this.slots.some(s => s.pending); }
  get lifecycle() { return { created: this.made, disposed: this.freed }; }
  status() { return this.slots.filter(s => s.live).map(s => ({ key: s.row.key, uid: s.row.uid, lod: s.live!.lod, sha: s.row.sha, rings: s.rings.length })); }
  /** Rows refused by the ring rule (multi-ring rows with an unmatched or unseen piece). A release check fails on any entry. */
  unmatched() { return this.slots.filter(s => s.rejected).map(s => ({ key: s.row.key, uid: s.row.uid, why: s.rejected!, retry: !!s.timedOut, round: s.round,
    rings: s.rings.map(r => ({ uid: r.uid, chunk: r.chunk, ok: r.ok ?? null })) })); }

  private async services() {
    // @ts-ignore the V5.1 bridge is plain JS (Codex-owned, read-only)
    if (!this.bridge) this.bridge = await import('../../threejs_bridge/storefront.mjs');
    const B = this.bridge;
    if (!this.loader) { this.loader = B.loaderFor(this.renderer); this.night = B.nightController(); this.night.set(0); }
    if (!this.urban) this.urban = await B.urbanReflections(sky);
    return B;
  }
  private distance(s: Slot) {
    const p = this.eye;
    return p ? Math.hypot(p.x - s.row.x, p.z - s.row.z) : Infinity;
  }
  /** Distance for the load decision: the nearer of focus (walker, what streams the chunks) and eye. After a teleport the
   *  chunks are prepared around the new focus while the camera is still on its way, so an eye-only test refused the
   *  release and kept the rapid row until the chunk reloaded (T4 drive survey 2026-12-16). Before the first update the
   *  chunk being prepared is near the focus by construction, so it counts as near. */
  private near(s: Slot) {
    const f = this.focus;
    if (!f && !this.eye) return 0;
    return Math.min(f ? Math.hypot(f.x - s.row.x, f.z - s.row.z) : Infinity, this.distance(s));
  }
  private release(s: Slot) {
    const live = s.live; if (!live) return;
    s.live = undefined;
    for (const m of live.glass) m.envMap = null;
    for (const [list, poly] of s.lent ?? []) { const k = list.indexOf(poly); if (k >= 0) list.splice(k, 1); }
    s.lent = undefined;
    for (const [list, poly] of s.taken ?? []) if (!list.includes(poly)) list.push(poly);   // partial: the host row blocks again
    s.taken = undefined;
    for (const f of s.clipped ?? []) this.clipMap.delete(f);   // host clip: a chunk built after this gets the whole rows again
    s.clipped = undefined;
    if (s.cut?.open) { s.cut.open = false; this.applyCuts(); }
    live.block.group.removeFromParent();
    live.block.dispose();
    this.bridge.releaseSource(live.source, this.night);   // geometries, materials and KTX2 textures
    this.freed++;
  }
  private load(s: Slot) {
    if (s.pending || s.live || s.failed || s.rejected || !this.renderer) return s.pending;
    s.retired = false;
    s.pending = (async () => {
      const B = await this.services();
      const { x, z } = s.row;
      await this.ground.ensure(x - 50, z - 50, x + 50, z + 50);
      if (this.disposed || s.retired) return;
      const gltf = await this.loader.loader.loadAsync(s.row.glb + '?v=' + s.row.sha.slice(0, 16));
      const source: THREE.Object3D = gltf.scene;
      const mats = new Set<THREE.MeshStandardMaterial>();
      source.traverse(o => { if ((o as THREE.Mesh).isMesh) mats.add((o as THREE.Mesh).material as THREE.MeshStandardMaterial); });
      if (mats.size !== 3) { B.releaseSource(source, this.night); throw Error('material contract'); }
      const glass = new Set<THREE.MeshStandardMaterial>();
      for (const m of mats) {
        // PBR-KEY v2 (T4 12-17): the bridge's configureMaterial forces normal / roughness maps onto channel 1 (v1 layout); v2 reads them
        // from the UV0 detail atlas. Keep the channel each glTF texture declares (texCoord): v1 files say 1, v2 files say 0.
        const ch = [m.normalMap, m.roughnessMap].map(t => t?.channel);
        B.configureMaterial(m, this.night, null, new THREE.Color(.30, .29, .27));
        [m.normalMap, m.roughnessMap].forEach((t, k) => { if (t && ch[k] !== undefined && t.channel !== ch[k]) t.channel = ch[k]!; });
        // Phones / low-memory devices (orchestrator 2026-12-17, tier list: 'detail atlas top-mip skip'): the PBR-KEY v2 detail atlas maps
        // (SHARED_PROPS normal / roughness on channel 0) drop their top mip before the first upload: 1/4 of the memory, same programs.
        if (LOW_DEVICE && m.name === 'MAT_SEOUL_SHARED_PROPS') for (const t of [m.normalMap, m.roughnessMap]) {
          const c = t as THREE.CompressedTexture | null;
          if (c?.isCompressedTexture && c.channel === 0 && c.mipmaps && c.mipmaps.length > 1) { c.mipmaps.shift(); const m0 = c.mipmaps[0] as { width: number; height: number }; c.image = { width: m0.width, height: m0.height } as never; c.needsUpdate = true; }
        }
        if (m.name === 'MAT_SEOUL_GLASS') { m.envMap = this.urban!; m.roughness = .045; m.metalness = .22; m.opacity = .60; m.needsUpdate = true; glass.add(m); }
      }
      const block = B.assemble([{ root: source, x: 0, z: 0, ground: -.26 }]);
      this.made++;
      if (this.disposed || s.retired) { block.dispose(); B.releaseSource(source, this.night); this.freed++; return; }
      block.group.name = 'seoul-v5-claude:' + s.row.key;
      block.group.userData.bldg_id = s.row.uid;
      block.group.userData.approvedSha256 = s.row.sha;
      // +0.26 m sidewalk datum at the footprint centre (as mapcheck), raised by the row's datum shift (0..1 m) where its door was below
      // the walking surface outside (orchestrator 12-17; never lowered toward the bare gap, SIDEWALK-TO-BUILDING-LINE)
      block.group.position.set(x, this.ground.at(x, z) + .26 + (s.row.datum?.shift ?? 0), z);
      block.group.traverse((o: THREE.Object3D) => { (o as THREE.Mesh).receiveShadow = true; (o as THREE.Mesh).castShadow = true; });
      const lod = nextLevel(0, this.distance(s));
      block.select(0, lod);
      s.live = { block, source, glass, lod };
      this.group.add(block.group);
      // Warm-up (INV-4): the photoreal ProgramGate (programGate.ts) hides a newly added group while its programs compile on
      // the KHR_parallel_shader_compile workers. Wait for it here, so the host rapid row is hidden (prepare binds after load)
      // only once the model can draw: no hole and no first-use compile on the frame. Without a gate (automation, gate=0)
      // there is nothing to wait for and the old order stays.
      await gateSettled(block.group, 3500);
      if (s.cut && s.live && !s.retired) { s.cut.datum = block.group.position.y; s.cut.open = true; this.applyCuts(); }
    })().catch(e => { s.failed = true; console.warn('Claude V5.1 model unavailable', s.row.key, e); })
      .finally(() => { s.pending = undefined; });
    return s.pending;
  }
  /** Called with each chunk's rapid rows before the chunk is built. Binds a row only once its model is shown, and for a
   *  multi-ring row only when every ring (in any chunk) matched exactly one rapid row. */
  async prepare(i: number, j: number, rows: [number[], ...unknown[]][]) {
    await this.ready;
    const id = i + ',' + j;
    const entries = this.byChunk.get(id) ?? [];
    if (this.disposed) return;
    await Promise.all(entries.map(async s => {
      const mine = s.rings.filter(r => r.chunk === id);
      if (s.timedOut && mine.length) {                   // timeout rejection: this ring chunk came back, start a new round
        s.timedOut = false; s.rejected = undefined; s.verified = undefined; s.round++;
        console.info('Claude V5.1 row retried after timeout:', s.row.key, 'round', s.round);
      }
      if (s.rejected) return;
      const hits = mine.map(r => rows.filter(([f]) => same(f, r.grid)));
      if (s.outline) {                                     // standalone: this chunk's rapid rows must stay clear of the outline
        const hit = rows.find(([f]) => overlapArea(f, s.outline!, s.obb!) >= 1 || !!s.cut?.holes.some(r => { const g = r.flat(); return overlapArea(f, g, bboxOf(g)) >= 1; }));
        if (hit) { this.reject(s, 'standalone outline or cut ring overlaps a rapid row in chunk ' + id + ' (' + overlapArea(hit[0], s.outline, s.obb!).toFixed(1) + ' m² outline)'); return; }
        mine.forEach(r => { r.ok = true; });
      }
      else if (s.rings.length === 1) { if (hits[0].length !== 1) return; mine[0].ok = true; }   // single ring: as before, skip this chunk only
      else {
        mine.forEach((r, k) => { if (r.ok === undefined) r.ok = hits[k].length === 1; });
        const miss = mine.find(r => !r.ok);
        if (miss) { this.reject(s, 'ring ' + miss.uid + ' has no unique 5 cm match in chunk ' + id); return; }
      }
      if (this.near(s) > LOAD) return;                     // far: keep the rapid rows (ring results stay cached, not seen this round)
      mine.forEach(r => { r.seen = s.round; });
      if (!(await this.verify(s))) return;                 // waits for the other chunks' rings (multi-ring rows only)
      await this.load(s);
      if (s.live && !s.outline) hits.forEach(h => this.bound.set(h[0][0], s.icon));
    }));
    // host clip: this chunk's neighbour rows to cut. Applied at prepare whether or not the model is live yet: the strip cut away lies
    // inside the release outline, which the model covers when live and the host rapid box covers until then (so no wait, and no
    // chunk built 'whole' before the model loads; clipcheck 12-17: 2 of 5 rows missed when it waited for live)
    const cs = this.clipByChunk.get(id);
    if (cs) for (const s of cs) {
      if (s.rejected || s.failed) continue;
      for (const c of s.row.clip ?? []) {
        if (c.chunk.join(',') !== id) continue;
        const hit = rows.filter(([f]) => same(f, c.grid));
        if (hit.length !== 1) { console.warn('Claude V5.1 clip row not matched once', s.row.key, id, hit.length); continue; }
        this.clipMap.set(hit[0][0], c.keep.map(g => g.map(v => v / 20))); (s.clipped ??= []).push(hit[0][0]);
      }
    }
  }
  /** seoulWorld hook (host clip): pieces to build and block instead of this rapid row, or undefined (row unchanged). [] = hidden. */
  clipRow(f: number[]) { return this.clipMap.get(f); }
  private reject(s: Slot, why: string, timedOut = false) {
    if (s.rejected) return;
    s.rejected = why; s.timedOut = timedOut;
    console.warn('Claude V5.1 row rejected (rapid rows kept):', s.row.key, why);
    this.release(s);
  }
  /** Every ring checked and matched; rings in chunks not prepared yet are waited for up to RING_WAIT, then the row is rejected. */
  private verify(s: Slot): Promise<boolean> {
    const done = () => s.rings.every(r => r.ok && r.seen === s.round);
    if (done()) return Promise.resolve(true);
    if (!s.verified) s.verified = (async () => {
      const t0 = performance.now();
      while (performance.now() - t0 < RING_WAIT && !this.disposed && !s.rejected) {
        if (done()) return true;
        await new Promise(r => setTimeout(r, 100));
      }
      if (done()) return true;
      if (!s.rejected) this.reject(s, 'timeout: ring(s) ' + s.rings.filter(r => !(r.ok && r.seen === s.round)).map(r => r.uid + '@' + r.chunk).join(' ') + ' not prepared within ' + RING_WAIT + ' ms (round ' + s.round + ')', true);
      return false;
    })();
    return s.verified;
  }
  replacement(f: number[]) { return this.bound.get(f); }
  /** seoulWorld POI hook (T4 12-17, 182221 'CU' twice): a shop POI inside or within `m` of a release outline belongs to that model, in
   *  every chunk (a POI near a chunk border is also seen by the neighbour chunk, whose own replaced rows do not include this one).
   *  Any row still expected to show counts (not refused, not failed), so a neighbour chunk built before the model is live skips it too. */
  shopOwned(x: number, z: number, m = 3) {
    for (const s of this.slots) {
      if (s.rejected || s.failed) continue;
      const rings = s.shop ??= (s.outline ? [s.outline] : s.rings.map(r => r.grid.map(v => v / 20))).map(f => ({ f, bb: bboxOf(f) }));
      for (const { f, bb } of rings) {
        if (x < bb[0] - m || x > bb[2] + m || z < bb[1] - m || z > bb[3] + m) continue;
        if (inside(f, x, z)) return true;
        for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) if (segDist(x, z, [f[j], f[j + 1]], [f[i], f[i + 1]]) <= m) return true;
      }
    }
    return false;
  }
  /** seoulWorld groundAt hook: the walking floor inside a live cut (model datum + floor; pit > stairs > landing > court), else undefined. */
  floorAt(x: number, z: number) {
    for (const s of this.slots) {
      const c = s.cut;
      if (!c?.open || c.datum === undefined || x < c.bb[0] || x > c.bb[2] || z < c.bb[1] || z > c.bb[3]) continue;
      const pit = c.rings.find(r => r.kind === 'pit' && inRing(r.ring, x, z));
      if (pit) return c.datum + pit.floor;
      for (const st of c.stairs) if (inRing(st.r.ring, x, z)) {
        const d = (e: number[][][]) => Math.min(...e.map(([a, b]) => segDist(x, z, a, b)));
        const dt = st.top.length ? d(st.top) : 0, df = st.foot.length ? d(st.foot) : 0;
        return c.datum + st.r.floor + (st.r.foot! - st.r.floor) * (dt + df > 0 ? dt / (dt + df) : 0);
      }
      const land = c.rings.find(r => r.kind === 'landing' && inRing(r.ring, x, z));   // flat at the stair top
      if (land) return c.datum + land.floor;
      const court = c.rings.find(r => r.kind === 'court' && inRing(r.ring, x, z));
      if (court) return c.datum + court.floor;
    }
    return undefined;
  }
  /** QA (T4 cutcheck): the shared cut uniforms' current value and whether the pit texture holds the slot. */
  cutState() { const U = cutUniforms(); return U ? { uuid: U.tex.value.uuid, box: U.box.value.toArray(), mine: !!this.cutTex && U.tex.value === this.cutTex.tex, bound: this.cutBound, base: this.cutBase?.tex.uuid ?? null } : null; }
  private cutTex?: { tex: THREE.DataTexture; box: THREE.Vector4 };
  private cutBase?: { tex: THREE.Texture; box: THREE.Vector4 };
  private cutBound = false;
  /** Rebuild the pit texture from every open cut (or drop it), then bind by distance. Uniform values only (INV-4). */
  private applyCuts() {
    const U = cutUniforms(); if (!U) { console.warn('Claude V5.1 cut: no cut uniforms'); return; }
    this.bindCut(false);
    this.cutTex?.tex.dispose(); this.cutTex = undefined;
    const rings = this.slots.filter(s => s.cut?.open).flatMap(s => s.cut!.holes);
    if (rings.length) { this.cutTex = cutTexture(rings, U.res); this.bindCut(this.cutNear()); }
  }
  /** Is the eye or the focus within reach of a live cut? (before the first update: yes, the chunk is being prepared nearby) */
  private cutNear(limit = BIND_NEAR) {
    const ps = [this.eye, this.focus].filter(Boolean) as THREE.Vector3[];
    if (!ps.length) return true;
    return this.slots.some(s => s.cut?.open && ps.some(p => Math.hypot(Math.max(s.cut!.bb[0] - p.x, 0, p.x - s.cut!.bb[2]), Math.max(s.cut!.bb[1] - p.z, 0, p.z - s.cut!.bb[3])) < limit));
  }
  /** Give the one cut slot to the pit texture (on) or back to the base (off). */
  private bindCut(on: boolean) {
    const U = cutUniforms(); if (!U) return;
    if (this.cutBound && this.cutTex && U.tex.value !== this.cutTex.tex) this.cutBound = false;   // replaced meanwhile (later setCuts): that is the base now
    if (on && this.cutTex && !this.cutBound) {
      this.cutBase = { tex: U.tex.value, box: U.box.value.clone() };
      U.tex.value = this.cutTex.tex; U.box.value.copy(this.cutTex.box); this.cutBound = true;
    } else if (!on && this.cutBound) {
      if (this.cutBase) { U.tex.value = this.cutBase.tex; U.box.value.copy(this.cutBase.box); }
      this.cutBound = false;
    }
  }
  /** seoulWorld index() hook: lend each live standalone outline (touching chunk i,j) to the chunk's walking blockers.
   *  The entry is spliced out again when the model is released. Rows with a rapid host need nothing (the host row blocks). */
  blockers(i: number, j: number, list: unknown[]) {
    const x0 = i * 200, z0 = j * 200;
    for (const s of this.slots) {
      if (s.row.partial && s.live && !s.outline) {          // partial site: take the host row's blocker, lend the model footprint
        const fp = s.row.partial.grid.map(v => v / 20), bb = bboxOf(fp);
        for (let k = list.length - 1; k >= 0; k--) {
          const e = list[k] as { pts?: number[] };
          if (e.pts && this.bound.get(e.pts) === s.icon) { list.splice(k, 1); (s.taken ??= []).push([list, e]); }
        }
        if (!(bb[2] < x0 || bb[0] > x0 + 200 || bb[3] < z0 || bb[1] > z0 + 200)) {
          const poly = { pts: fp, bb, name: s.row.name || null, kind: 'claude-partial', h: undefined };
          list.push(poly); (s.lent ??= []).push([list, poly]);
        }
        continue;
      }
      if (!s.outline || !s.live || !s.obb) continue;
      const b = s.cut?.bb ?? s.obb;
      if (b[2] < x0 || b[0] > x0 + 200 || b[3] < z0 || b[1] > z0 + 200) continue;
      const lend = (pts: number[], kind: string, name: string | null) => {
        const bb = bboxOf(pts);
        if (bb[2] < x0 || bb[0] > x0 + 200 || bb[3] < z0 || bb[1] > z0 + 200) return;
        const poly = { pts, bb, name, kind, h: undefined };
        list.push(poly); (s.lent ??= []).push([list, poly]);
      };
      if (s.cut) { for (const q of s.cut.bands) lend(q, 'claude-cut-edge', null); for (const q of s.cut.solids) lend(q, 'claude-solid', null); continue; }   // open canopy: block the cut edges and solids, not the outline
      lend(s.outline, 'claude-standalone', s.row.name || null);
    }
  }
  skylineOwner(i: number, j: number, x: number, z: number, n: number) {
    const id = i + ',' + j;
    const s = this.byChunk.get(id)?.find(t => !t.rejected && !t.outline && t.rings.some(r => r.chunk === id && r.grid[0] === x && r.grid[1] === z && r.grid.length === n));
    return s ? () => !!s.live : undefined;
  }
  update(focus: THREE.Vector3, eye: THREE.Vector3) {
    this.eye = eye; this.focus = focus;
    if (this.cutTex) {                                      // one cut slot: the pit only near a live cut, the base everywhere else
      const U = cutUniforms();
      if (this.cutBound && U && U.tex.value !== this.cutTex.tex) this.cutBound = false;   // a later setCuts (replica load) took it: adopt
      if (this.cutBound ? !this.cutNear(BIND_FAR) : this.cutNear(BIND_NEAR)) this.bindCut(!this.cutBound);
    }
    for (const s of this.slots) {
      const d = Math.hypot(focus.x - s.row.x, focus.z - s.row.z);
      if (d > DROP) { s.retired = true; this.release(s); continue; }
      if (s.live) {
        const lod = nextLevel(s.live.lod, this.distance(s));
        if (lod !== s.live.lod) { s.live.block.select(0, lod); s.live.lod = lod; }
      }
    }
  }
  dispose() {
    this.disposed = true;
    for (const s of this.slots) { s.retired = true; this.release(s); }
    if (this.cutTex) { for (const s of this.slots) if (s.cut) s.cut.open = false; this.applyCuts(); }
    this.loader?.dispose(); this.urban?.dispose();
    this.loader = undefined; this.urban = undefined;
    this.slots.length = 0; this.byChunk.clear();
  }
}
