// 정적 그리기 합치기 (렌더 세션 2026-12-10, 사용자: "그림자 비용부터 줄여서 L0 나오게 해" 다음 단계)
//
// 측정 (L0, 사용자 자리, AMD iGPU): 그림자 캐시 뒤 프레임 바닥 = 본 판 그리기 ~1940 번 × ~13 µs (CPU 가 GPU 를 먹임; DPR 0.75 로 2 ms 만 줄어 채우기 한계 아님).
//  복제 구역 765 번 중 637 번은 한 재질 정적 메시 → 같은 부모·재질끼리 합치면 132 번 (나머지: 여러 재질 · 투명 · 인스턴스).
//
// 방식:
//  - 1 초마다 장면을 훑어, 같은 부모 아래 같은 재질·그림자 플래그·renderOrder·layers·정점 속성 꼴인 정적 메시를 모음.
//    1.5 초 동안 안 바뀐 것만 (막 불러온 것은 기다림). 둘 넘으면 부모 좌표로 구워 한 기하로 합쳐 부모 아래 메시 하나로 (이름 prMerge).
//  - 원본은 지우지 않음: 그리는 동안만 숨기고 (render() 끝에 되돌림) 주인 코드는 그대로 원본을 다룸. 고르기(raycast)도 원본으로
//    (합친 메시는 raycast 안 함).
//  - 원본이 바뀌면 (부모·보임·재질·기하·기하 판·행렬·플래그) 그 묶음을 바로 풂 → 다시 1.5 초 지나 합침.
//  - 셰이더 안전: 이 지도 셰이더는 세계 좌표를 modelMatrix × transformed 로 얻음 (roads·cuts·replicaBuild·replicaMarks·realism·inject) →
//    합친 메시의 modelMatrix = 부모, 정점 = 부모 좌표라 같은 값. 물체 좌표를 쓰는 나무 재질(PR_TREE: 원점 + 수관 높이)은 뺌.
//  - 빼는 것: 인스턴스·스킨·배치·선·점, 여러 재질, 투명, onBeforeRender, 모프, drawRange, 나무.
//  - 그리는 순서만 같은 재질 안에서 바뀜 (불투명이라 깊이 판정은 같음).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Mat = THREE.Material | THREE.Material[];
type Member = { o: THREE.Mesh; geo: THREE.BufferGeometry; mat: Mat; mats: THREE.Material[] | null; gsig: number; ver: number; flags: number; m: Float64Array };
type Batch = { kind: 'merge' | 'regroup'; key: string; parent: THREE.Object3D; mesh: THREE.Mesh; members: Member[]; verts: number };
type Cand = { t0: number; geo: THREE.BufferGeometry; mat: Mat; ver: number; flags: number; m: Float64Array; parent: THREE.Object3D };
type Job = { kind: 'merge' | 'regroup'; key: string; parent: THREE.Object3D; list: THREE.Mesh[] };

const EMPTY_BEFORE = THREE.Object3D.prototype.onBeforeRender;

const flagsOf = (o: THREE.Mesh) => (o.castShadow ? 1 : 0) | (o.receiveShadow ? 2 : 0) | (o.frustumCulled ? 4 : 0) | (o.renderOrder << 3) | 0;
const verOf = (g: THREE.BufferGeometry) => { let v = g.index ? g.index.version : 0; for (const k in g.attributes) v += (g.attributes[k] as THREE.BufferAttribute).version * 7 + 1; return v; };
const sigOf = (g: THREE.BufferGeometry) => Object.keys(g.attributes).sort().map((k) => { const a = g.attributes[k] as THREE.BufferAttribute; return `${k}:${a.itemSize}:${(a.array as ArrayLike<number>).constructor.name}:${a.normalized ? 1 : 0}`; }).join(',') + (g.index ? '|i' : '|n');
/** 속성 복사 (섞인 버퍼(glTF)는 풀어서, 경고 없이) */
function copyAttr(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  if (!(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return (a as THREE.BufferAttribute).clone();
  const n = a.count, s = a.itemSize, C = (a.array as unknown as { constructor: new (n: number) => THREE.TypedArray }).constructor, arr = new C(n * s);
  const ia = a as THREE.InterleavedBufferAttribute, src = ia.data.array as unknown as ArrayLike<number>, st = ia.data.stride, off = ia.offset;   // 날 값 (getX 는 normalized 를 풀어 버림)
  for (let i = 0; i < n; i++) for (let c = 0; c < s; c++) arr[i * s + c] = src[i * st + off + c];
  return new THREE.BufferAttribute(arr, s, a.normalized);
}
const gsigOf = (g: THREE.BufferGeometry) => { let h = g.groups.length; for (const x of g.groups) h = (Math.imul(h, 31) + x.start * 3 + x.count * 7 + (x.materialIndex ?? 0)) | 0; return h; };
const sameMats = (a: THREE.Material[] | null, b: Mat) => !a || (Array.isArray(b) && b.length === a.length && a.every((x, i) => x === b[i]));
const sameM = (a: Float64Array, e: number[]) => { for (let k = 0; k < 16; k++) if (Math.abs(a[k] - e[k]) > 1e-7) return false; return true; };

export class DrawMerge {
  enabled = true;
  scanMs = 1000;
  settleMs = 1500;
  /** 한 프레임에 합치기에 쓰는 시간 (ms) */
  budgetMs = 4;
  minMembers = 2;
  /** 묶음 하나의 정점 상한 */
  maxVerts = 1_000_000;
  /** 공간 칸 (m): 같은 부모·재질이라도 이 칸이 다르면 따로 묶음 — 한 덩이가 구역 전체를 덮으면 시야 자르기(frustum)가 안 먹어 길을 따라 볼 때 GPU 가 더 듦
   *  (조정자 조건 2026-12-10: 칸 ≤ ~100 m). 칸 = 원본 메시 경계 구 중심(세계)의 xz 칸 */
  cell = 100;
  /** 여러 재질 메시: 같은 재질 그룹을 한 덩이로 (서울 칸 건물: 그룹 5 개 · 재질 2.1 개 → 그리기 5 → 2) */
  regroup = true;
  readonly stats = { batches: 0, members: 0, regrouped: 0, unmerged: 0, failed: 0, mergeMs: 0, why: '' };

  private batches: Batch[] = [];
  private owner = new Map<THREE.Mesh, Batch>();
  private cand = new Map<THREE.Mesh, Cand>();
  private queue: Job[] = [];
  private queued = new Set<THREE.Mesh>();
  private bad = new WeakSet<THREE.Object3D>();
  private wc = new THREE.Vector3();
  /** 합친 메시들이 더한 정점·색인 바이트 (원본은 그대로 남음: GPU·CPU 둘 다 이만큼 늘어남) */
  addedBytes() { let n = 0; for (const b of this.batches) { if (b.kind !== 'merge') continue; const g = b.mesh.geometry; for (const a of Object.values(g.attributes)) n += (a as THREE.BufferAttribute).array.byteLength; if (g.index) n += g.index.array.byteLength; } return n; }
  private hidden: THREE.Mesh[] = [];
  private scannedAt = -1e9;
  private shown = false;

  /** drawFrame 시작: 묶음 확인 → (때 되면) 훑기 → 합치기 조금 → 이번 프레임 동안 원본 숨김 */
  begin(scene: THREE.Scene, now: number) {
    if (!this.enabled) { if (this.batches.length) this.clear('disabled'); return; }
    for (let i = this.batches.length - 1; i >= 0; i--) { const why = this.changed(this.batches[i], scene); if (why) this.unmerge(i, why); }
    if (now - this.scannedAt > this.scanMs) this.scan(scene, now);
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < this.budgetMs) this.merge(this.queue.shift()!, now);
    this.stats.mergeMs += performance.now() - t0;
    for (const b of this.batches) { b.mesh.visible = true; for (const m of b.members) if (m.o.visible) { m.o.visible = false; this.hidden.push(m.o); } }
    this.shown = true;
  }

  /** render() 끝: 원본 보임 되돌림, 합친 메시는 다시 숨김 (이 파이프라인 밖의 그리기는 주인 장면 그대로) */
  end() {
    if (!this.shown) return;
    for (const o of this.hidden) o.visible = true; this.hidden.length = 0;
    for (const b of this.batches) b.mesh.visible = false;
    this.shown = false;
  }

  /** 모두 풂 */
  clear(why = 'clear') { for (let i = this.batches.length - 1; i >= 0; i--) this.unmerge(i, why); this.queue.length = 0; this.queued.clear(); this.cand.clear(); }

  private changed(b: Batch, scene: THREE.Scene): string {
    if (b.mesh.parent !== b.parent) return 'merged mesh removed';
    let q: THREE.Object3D | null = b.parent; while (q && q !== scene) q = q.parent;
    if (!q) return 'parent left scene';
    for (const m of b.members) {
      const o = m.o;
      if (o.parent !== b.parent) return 'member removed';
      if (!o.visible) return 'member hidden';
      if (o.material !== m.mat || !sameMats(m.mats, o.material)) return 'material';
      if (m.mats && gsigOf(o.geometry) !== m.gsig) return 'groups';
      if (o.geometry !== m.geo || verOf(o.geometry) !== m.ver) return 'geometry';
      if (flagsOf(o) !== m.flags || o.layers.mask !== b.mesh.layers.mask) return 'flags';
      if (!sameM(m.m, o.matrix.elements)) return 'moved';
    }
    return '';
  }

  private unmerge(i: number, why: string) {
    const b = this.batches[i];
    b.parent.remove(b.mesh);
    if (b.kind === 'regroup') for (const k of Object.keys(b.mesh.geometry.attributes)) b.mesh.geometry.deleteAttribute(k);   // 속성은 원본 것 (GPU 버퍼를 지우지 않게 떼고 dispose)
    b.mesh.geometry.dispose();
    if (b.kind === 'regroup') this.stats.regrouped--;
    for (const m of b.members) { this.owner.delete(m.o); this.cand.delete(m.o); }
    this.batches.splice(i, 1);
    this.stats.unmerged++; this.stats.why = why; this.stats.batches = this.batches.length; this.stats.members -= b.members.length;
  }

  private ok(o: THREE.Object3D): o is THREE.Mesh {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as { isBatchedMesh?: boolean }).isBatchedMesh) return false;
    if (m.userData.__prMerged || m.userData.noMerge || this.bad.has(m)) return false;
    if (Array.isArray(m.material) || !m.material || m.material.transparent || m.material.userData?.crownC) return false;
    if (m.onBeforeRender !== EMPTY_BEFORE) return false;
    const g = m.geometry; if (!g || !g.attributes.position) return false;
    if (g.morphAttributes && Object.keys(g.morphAttributes).length) return false;
    if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
    for (let q: THREE.Object3D | null = m.parent; q; q = q.parent) if (/^trees:/.test(q.name)) return false;
    return true;
  }

  /** 여러 재질 메시를 그룹 정리할 수 있나 (재질 하나에 그룹이 여럿일 때만 이득) */
  private okRegroup(o: THREE.Object3D): o is THREE.Mesh {
    const m = o as THREE.Mesh;
    if (!this.regroup || !m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as { isBatchedMesh?: boolean }).isBatchedMesh) return false;
    if (m.userData.__prMerged || m.userData.noMerge || this.bad.has(m) || !Array.isArray(m.material)) return false;
    if (m.material.some((x) => !x || x.transparent) || m.onBeforeRender !== EMPTY_BEFORE) return false;
    const g = m.geometry; if (!g || !g.attributes.position || g.groups.length < 2) return false;
    if (g.morphAttributes && Object.keys(g.morphAttributes).length) return false;
    if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
    return new Set(g.groups.map((x) => x.materialIndex)).size < g.groups.length;
  }

  private scan(scene: THREE.Scene, now: number) {
    this.scannedAt = now;
    const seen = new Set<THREE.Mesh>();
    const groups = new Map<string, { parent: THREE.Object3D; list: THREE.Mesh[] }>();
    scene.traverseVisible((o) => {
      if (this.owner.has(o as THREE.Mesh) || !o.parent) return;
      const rg = !this.ok(o) && this.okRegroup(o);
      if (!rg && !this.ok(o)) return;
      const m = o as THREE.Mesh; seen.add(m);
      if (m.matrixAutoUpdate) m.updateMatrix();
      const geo = m.geometry, mat = m.material as Mat, ver = verOf(geo), flags = flagsOf(m);
      let c = this.cand.get(m);
      if (!c || c.geo !== geo || c.mat !== mat || c.ver !== ver || c.flags !== flags || c.parent !== m.parent || !sameM(c.m, m.matrix.elements)) {
        c = { t0: now, geo, mat, ver, flags, m: Float64Array.from(m.matrix.elements), parent: m.parent! };
        this.cand.set(m, c);
        return;
      }
      if (now - c.t0 < this.settleMs || this.queued.has(m)) return;
      if (rg) { this.queue.push({ kind: 'regroup', key: 'regroup|' + m.uuid, parent: m.parent!, list: [m] }); this.queued.add(m); return; }
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      const wc = this.wc.copy(geo.boundingSphere!.center).applyMatrix4(m.matrixWorld);
      const cellKey = this.cell > 0 ? `${Math.floor(wc.x / this.cell)},${Math.floor(wc.z / this.cell)}` : '';
      const key = `${m.parent!.uuid}|${(mat as THREE.Material).uuid}|${flags}|${m.layers.mask}|${sigOf(geo)}|${cellKey}`;
      let g = groups.get(key); if (!g) groups.set(key, (g = { parent: m.parent!, list: [] }));
      g.list.push(m);
    });
    for (const k of this.cand.keys()) if (!seen.has(k) && !this.queued.has(k)) this.cand.delete(k);
    for (const [key, g] of groups) {
      if (g.list.length < this.minMembers) continue;
      // 정점 상한으로 나눔
      let cur: THREE.Mesh[] = [], verts = 0;
      const push = () => { if (cur.length >= this.minMembers) { this.queue.push({ kind: 'merge', key, parent: g.parent, list: cur }); cur.forEach((x) => this.queued.add(x)); } cur = []; verts = 0; };
      for (const m of g.list) { const n = m.geometry.attributes.position.count; if (verts + n > this.maxVerts) push(); cur.push(m); verts += n; }
      push();
    }
  }

  private merge(job: Job, now: number) {
    for (const m of job.list) this.queued.delete(m);
    if (job.kind === 'regroup') { this.regroupOne(job); return; }
    const list = job.list.filter((m) => m.parent === job.parent && m.visible && !this.owner.has(m) && this.ok(m));
    if (list.length < this.minMembers) return;
    const mat = list[0].material as THREE.Material;
    const geos: THREE.BufferGeometry[] = [];
    try {
      for (const m of list) {
        if (m.matrixAutoUpdate) m.updateMatrix();
        const g = new THREE.BufferGeometry();
        for (const k in m.geometry.attributes) g.setAttribute(k, copyAttr(m.geometry.attributes[k]));
        if (m.geometry.index) g.setIndex(m.geometry.index.clone());
        g.applyMatrix4(m.matrix);
        geos.push(g);
      }
      const merged = mergeGeometries(geos, false);
      if (!merged) { list.forEach((m) => this.bad.add(m)); this.stats.failed++; return; }
      merged.computeBoundingSphere(); merged.computeBoundingBox();
      const mesh = new THREE.Mesh(merged, mat);
      const o0 = list[0];
      mesh.name = 'prMerge'; mesh.userData.__prMerged = true;
      mesh.castShadow = o0.castShadow; mesh.receiveShadow = o0.receiveShadow; mesh.renderOrder = o0.renderOrder; mesh.frustumCulled = o0.frustumCulled; mesh.layers.mask = o0.layers.mask;
      mesh.raycast = () => {};
      mesh.matrixAutoUpdate = false; mesh.updateMatrix(); mesh.visible = false;   // begin() 이 이 파이프라인 프레임 동안만 보이게 함
      job.parent.add(mesh); mesh.updateMatrixWorld();
      const b: Batch = { kind: 'merge', key: job.key, parent: job.parent, mesh, members: list.map((m) => ({ o: m, geo: m.geometry, mat, mats: null, gsig: 0, ver: verOf(m.geometry), flags: flagsOf(m), m: Float64Array.from(m.matrix.elements) })), verts: merged.attributes.position.count };
      this.batches.push(b); for (const m of list) this.owner.set(m, b);
      this.stats.batches = this.batches.length; this.stats.members += list.length;
    } catch (e) {
      list.forEach((m) => this.bad.add(m)); this.stats.failed++; console.warn('drawMerge: merge failed', job.key, e);
    } finally {
      geos.forEach((g) => g.dispose());
    }
    void now;
  }

  /** 여러 재질 메시 하나: 같은 재질 그룹의 색인을 이어 붙여 재질마다 그룹 하나 (정점 속성은 원본 것을 같이 씀 = 복사 없음, 색인만 새로) */
  private regroupOne(job: Job) {
    const o = job.list[0];
    if (o.parent !== job.parent || !o.visible || this.owner.has(o) || !this.okRegroup(o)) return;
    try {
      if (o.matrixAutoUpdate) o.updateMatrix();
      const g0 = o.geometry, idx = g0.index, n = idx ? idx.count : g0.attributes.position.count;
      const order: number[] = [], by = new Map<number, [number, number][]>();
      for (const gr of g0.groups) {
        const s = Math.max(0, gr.start), c = Math.max(0, Math.min(gr.count, n - s)); if (!c) continue;
        let l = by.get(gr.materialIndex ?? 0); if (!l) { by.set(gr.materialIndex ?? 0, (l = [])); order.push(gr.materialIndex ?? 0); } l.push([s, c]);
      }
      let total = 0; for (const l of by.values()) for (const [, c] of l) total += c;
      const big = g0.attributes.position.count > 65535, arr = big ? new Uint32Array(total) : new Uint16Array(total);
      const src = idx ? (idx.array as Uint16Array | Uint32Array) : null;
      const g = new THREE.BufferGeometry(); let p = 0;
      for (const mi of order) {
        const st = p;
        for (const [s, c] of by.get(mi)!) { if (src) arr.set(src.subarray(s, s + c), p); else for (let k = 0; k < c; k++) arr[p + k] = s + k; p += c; }
        g.addGroup(st, p - st, mi);
      }
      for (const k in g0.attributes) g.setAttribute(k, g0.attributes[k]);   // 원본 속성 그대로 (복사 없음)
      g.setIndex(new THREE.BufferAttribute(arr, 1));
      if (!g0.boundingSphere) g0.computeBoundingSphere(); if (!g0.boundingBox) g0.computeBoundingBox();
      g.boundingSphere = g0.boundingSphere!.clone(); g.boundingBox = g0.boundingBox!.clone();
      const mesh = new THREE.Mesh(g, o.material);
      mesh.name = 'prRegroup'; mesh.userData.__prMerged = true;
      mesh.castShadow = o.castShadow; mesh.receiveShadow = o.receiveShadow; mesh.renderOrder = o.renderOrder; mesh.frustumCulled = o.frustumCulled; mesh.layers.mask = o.layers.mask;
      mesh.raycast = () => {};
      mesh.matrixAutoUpdate = false; mesh.matrix.copy(o.matrix); mesh.visible = false;
      job.parent.add(mesh); mesh.updateMatrixWorld();
      const mats = (o.material as THREE.Material[]).slice();
      const b: Batch = { kind: 'regroup', key: job.key, parent: job.parent, mesh, members: [{ o, geo: g0, mat: o.material, mats, gsig: gsigOf(g0), ver: verOf(g0), flags: flagsOf(o), m: Float64Array.from(o.matrix.elements) }], verts: 0 };
      this.batches.push(b); this.owner.set(o, b);
      this.stats.batches = this.batches.length; this.stats.members += 1; this.stats.regrouped++;
    } catch (e) {
      this.bad.add(o); this.stats.failed++; console.warn('drawMerge: regroup failed', e);
    }
  }
}
