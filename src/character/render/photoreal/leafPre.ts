// 잎 깊이 선그리기 (depth prepass, 실사 경로만) — 렌더 세션 2026-12-10
//  왜: 나무 잎(알파 시험 + alpha-to-coverage)은 셰이더가 덮임을 정해서 깊이를 셰이더 뒤에 씀(늦은 Z) → 겹친 잎 층마다 비싼 조명 셰이더
//   (PCSS 32 번 읽기·부피·환경)를 다 돌림. 가로수 줄을 보는 길 (x -7197 z 2002, 방위 -2.7): L0 GPU 103 ms, 잎을 숨기면 25 ms.
//  어떻게: 잎 메시마다 깊이만 쓰는 값싼 자식 복제(MeshBasicMaterial: 같은 알파 지도·알파 시험·A2C·면, 색 안 씀, renderOrder −10 → 먼저)를 붙이고,
//   원래 잎은 그 메시를 그리는 동안만 깊이를 안 씀 (onBeforeRender/onAfterRender 로 재질 depthWrite 를 껐다 켬 — 프로그램은 그대로, 공유 재질의 다른 메시는 그대로)
//   → 깊이 시험(LessEqual)이 이른 Z 로 뒤 잎을 셰이더 전에 버림 → 화소마다 앞 잎만 비싼 셰이더.
//   선그리기 깊이는 polygonOffset 으로 아주 조금 뒤로 (두 셰이더의 gl_Position 이 비트까지 같지 않아도 앞 잎이 통과).
//   잰 값 (같은 페이지 3 번씩): 그 길 L0 GPU 103 → 49 ms, 그림 차이 평균 0.8/255 (p99 2.7).
//  그림자 그리기는 onBeforeRender 를 안 부름 (onBeforeShadow) → 그림자 지도는 그대로.
//  켤지 (mode 'auto', 프레임마다 한꺼번에): 선그리기는 잎 삼각형을 한 번 더 그림 — 잎이 여러 겹 겹칠 때만 이득.
//   덮임 Σ = 보이는 메시 나무(LOD) 그루마다 경계 구를 화면에 투영한 넓이(화면 비율)의 합 (겹침이 크면 1 을 넘음).
//   Σ ≥ hi → 켬, Σ < lo → 끔, 그 사이 → 이 기기에서 재어 정함 (feed: GPU 시간 질의로 켬/끔을 잠깐 바꿔 보고 짧은 쪽; 그 사이에선 차이가 몇 ms 라 잠깐 바꿔 봐도 티 안 남)
//   잰 값 (2026-12-10, L0, 사용자 자리 둘레): 가로수 길 Σ 3.0: 107 → 47.5 ms / 자리 뒤쪽 Σ 1.3: 24.3 → 23.3 / 자리 정면 Σ 1.8: 28.4 → 31.5 (손해)
//   임포스터(그루당 삼각형 minTris 아래)는 어디서도 이득 없음 → 뺌. 그림은 똑같음 (평균 0.8/255) → 켜고 끄는 것이 눈에 안 보임
//  end() 가 되돌림: 실사 프레임 밖에서는 주인 장면 그대로 (복제는 숨김, 고리는 원래 것).
import * as THREE from 'three';

type Hook = (this: THREE.Object3D, r: THREE.WebGLRenderer, s: THREE.Scene, c: THREE.Camera, g: THREE.BufferGeometry, m: THREE.Material, grp: THREE.Group | null) => void;
type Ent = { c: THREE.Mesh; dm: THREE.MeshBasicMaterial; geo: THREE.BufferGeometry; obr: Hook; oar: Hook; own: { b: Hook | null; a: Hook | null } | null };
export class LeafPrepass {
  enabled = true;
  /** 몇 ms 마다 잎 메시 목록을 다시 (그 사이 새 나무는 다음 훑기까지 선그리기 없이 원래대로 그려짐 — 안전) */
  scanMs = 1000;
  readonly stats = { meshes: 0 };
  /** 어떤 잎 메시에 선그리기를 붙일지 (없으면 모두) */
  filter: ((o: THREE.Mesh) => boolean) | null = null;
  /** 'auto' = 덮임 Σ + 재기로 정함, 'all' = 늘 켬, 'none' = 늘 끔 (시험용) */
  mode: 'auto' | 'all' | 'none' = 'auto';
  /** 덮임 Σ 문턱: 이 위는 늘 켬, lo 아래는 늘 끔 */
  hi = 2.5; lo = 1.0;
  /** 마지막 프레임: 덮임 Σ, 켰나, 어떻게 정했나 */
  readonly state = { cov: 0, on: false, why: '' };
  // 재기 (lo ≤ Σ < hi 일 때만): 지금 설정으로 GPU 시간을 모으다가 holdMs 마다 반대로 12 프레임 바꿔 봄
  private tn = { on: false, probe: false, since: 0, n: 0, cur: [] as number[], oth: [] as number[], last: -1, holdMs: 4000 };
  /** 그린 프레임마다 앞에 (drawFrame): gpuMs = 최근 GPU 시간 질의 결과 (없으면 −1 → 재기 안 함) */
  feed(gpuMs: number, now: number) {
    const t = this.tn;
    if (this.mode !== 'auto' || this.state.why !== 'tune' || gpuMs <= 0) { if (t.probe) { t.probe = false; t.on = !t.on; } t.cur = []; t.since = now; return; }
    const fresh = gpuMs !== t.last; t.last = gpuMs; t.n++;
    const med = (a: number[]) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };
    if (!t.probe) {
      if (fresh) { t.cur.push(gpuMs); if (t.cur.length > 20) t.cur.shift(); }
      if (now - t.since > t.holdMs && t.cur.length >= 8) { t.probe = true; t.on = !t.on; t.n = 0; t.oth = []; }
    } else {
      if (fresh && t.n > 4) t.oth.push(gpuMs);   // 바꾼 뒤 4 프레임은 질의 지연이라 버림
      if (t.oth.length >= 8) {
        const a = med(t.cur), b = med(t.oth);
        if (b < a - Math.max(1, a * 0.04)) { t.cur = t.oth; t.holdMs = 4000; }    // 바꾼 쪽이 짧음: 그대로
        else { t.on = !t.on; t.cur = []; t.holdMs = Math.min(16000, t.holdMs * 2); }   // 되돌림, 다음 시험은 더 늦게
        t.probe = false; t.since = now; t.oth = [];
      }
    }
  }
  /** 그루당 삼각형이 이보다 적으면 (임포스터 판) 안 붙임 */
  minTris = 500;
  /** 디버그: 메시마다 마지막 판단 */
  readonly last = new Map<THREE.Mesh, { cov: number; mtris: number; on: boolean }>();
  private fr = new THREE.Frustum(); private pm = new THREE.Matrix4(); private mi = new THREE.Matrix4(); private mw = new THREE.Matrix4();
  private sp = new THREE.Sphere(); private cp = new THREE.Vector3();
  /** 보이는 그루의 화면 덮임 (화면 비율 합)과 삼각형 수(백만) */
  measure(o: THREE.Mesh, camera: THREE.Camera): { cov: number; mtris: number } {
    const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
    const bs = g.boundingSphere!, tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    const pc = camera as THREE.PerspectiveCamera, th = Math.tan(((pc.fov ?? 60) * Math.PI) / 360), asp = pc.aspect ?? 1.6;
    const im = o as THREE.InstancedMesh, n = im.isInstancedMesh ? im.count : 1;
    let cov = 0, vis = 0;
    for (let i = 0; i < n; i++) {
      if (im.isInstancedMesh) { im.getMatrixAt(i, this.mi); this.mw.multiplyMatrices(o.matrixWorld, this.mi); } else this.mw.copy(o.matrixWorld);
      this.sp.copy(bs).applyMatrix4(this.mw);
      if (!this.fr.intersectsSphere(this.sp)) continue;
      vis++;
      const d = this.sp.center.distanceTo(this.cp);
      if (d <= this.sp.radius) { cov += 1; continue; }
      const ry = this.sp.radius / (d * th);
      cov += Math.min(1, (Math.PI * ry * ry) / (4 * asp));
    }
    return { cov, mtris: (vis * tris) / 1e6 };
  }
  private list: THREE.Mesh[] = []; private scanAt = -1e9;
  private ents = new Map<THREE.Mesh, Ent>();
  private active: THREE.Mesh[] = [];

  static isLeaf(o: THREE.Object3D) {
    const m = o as THREE.Mesh; if (!m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || m.userData.prePass || Array.isArray(m.material)) return false;
    const mt = m.material as THREE.MeshStandardMaterial | undefined;
    return !!mt && mt.userData?.leaf === true && !mt.transparent && mt.alphaTest > 0 && mt.depthWrite && mt.depthTest && mt.colorWrite;
  }
  begin(scene: THREE.Scene, camera: THREE.Camera, now: number) {
    if (!this.enabled) { if (this.ents.size) this.dispose(); return; }
    if (now - this.scanAt > this.scanMs) {
      this.scanAt = now; const l: THREE.Mesh[] = [];
      scene.traverseVisible((o) => { if (LeafPrepass.isLeaf(o) && (!this.filter || this.filter(o as THREE.Mesh))) l.push(o as THREE.Mesh); });
      this.list = l;
      const keep = new Set(l);
      for (const [o, e] of this.ents) if (!o.parent || !keep.has(o)) { o.remove(e.c); e.dm.dispose(); this.ents.delete(o); }   // 장면에서 빠진 (또는 걸러진) 메시
      for (const o of this.last.keys()) if (!keep.has(o)) this.last.delete(o);
    }
    if (this.mode === 'auto') {
      camera.updateMatrixWorld(); this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.fr.setFromProjectionMatrix(this.pm);
      camera.getWorldPosition(this.cp);
    }
    // 덮임 Σ (메시 나무만) → 켤지
    const cand: THREE.Mesh[] = []; let cov = 0;
    for (const o of this.list) {
      if (!o.parent || !LeafPrepass.isLeaf(o)) continue;
      const g = o.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
      if (tris < this.minTris) continue;
      if (this.mode === 'auto') { const r = this.measure(o, camera); this.last.set(o, { ...r, on: false }); if (r.mtris <= 0) continue; cov += r.cov; }
      cand.push(o);
    }
    let on: boolean, why: string;
    if (this.mode === 'all') { on = true; why = 'all'; } else if (this.mode === 'none') { on = false; why = 'none'; }
    else if (cov >= this.hi) { on = true; why = 'hi'; } else if (cov < this.lo) { on = false; why = 'lo'; } else { on = this.tn.on; why = 'tune'; }
    this.state.cov = cov; this.state.on = on; this.state.why = why;
    for (const o of on ? cand : []) {
      const lm = this.last.get(o); if (lm) lm.on = true;
      const m = o.material as THREE.MeshStandardMaterial;
      let e = this.ents.get(o);
      if (!e || e.geo !== o.geometry) {
        if (e) { o.remove(e.c); e.dm.dispose(); }
        const dm = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
        const im = o as THREE.InstancedMesh;
        const c = im.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, dm, im.count) : new THREE.Mesh(o.geometry, dm);
        c.name = 'leafPre'; c.userData.prePass = true; c.userData.noMerge = true; c.castShadow = false; c.receiveShadow = false;
        c.renderOrder = -10; c.matrixAutoUpdate = false; c.raycast = () => {}; c.visible = false;
        o.add(c);
        let was = true;
        const ent: Ent = {
          c, dm, geo: o.geometry, own: null,
          obr(r, s, cam, g, mat, grp) { ent.own?.b?.call(this, r, s, cam, g, mat, grp); was = mat.depthWrite; mat.depthWrite = false; },
          oar(r, s, cam, g, mat, grp) { mat.depthWrite = was; ent.own?.a?.call(this, r, s, cam, g, mat, grp); },
        };
        e = ent; this.ents.set(o, e);
      }
      // 알파 모양 맞춤 (원래 재질이 바뀌면 따라감)
      const dm = e.dm;
      if (dm.map !== m.map || dm.alphaTest !== m.alphaTest || dm.alphaToCoverage !== m.alphaToCoverage || dm.side !== m.side || dm.opacity !== m.opacity) {
        if (!dm.map !== !m.map || dm.alphaToCoverage !== m.alphaToCoverage || (dm.alphaTest > 0) !== (m.alphaTest > 0)) dm.needsUpdate = true;
        dm.map = m.map; dm.alphaTest = m.alphaTest; dm.alphaToCoverage = m.alphaToCoverage; dm.side = m.side; dm.opacity = m.opacity;
      }
      const c = e.c;
      if ((o as THREE.InstancedMesh).isInstancedMesh) {
        const im = o as THREE.InstancedMesh, ic = c as THREE.InstancedMesh;
        ic.instanceMatrix = im.instanceMatrix; ic.count = im.count; ic.boundingSphere = im.boundingSphere; ic.boundingBox = im.boundingBox;
      }
      c.frustumCulled = o.frustumCulled; c.layers.mask = o.layers.mask; c.visible = true;
      // 고리 (주인 고리가 있으면 그 안에서 부름)
      const own = Object.prototype.hasOwnProperty.call(o, 'onBeforeRender') || Object.prototype.hasOwnProperty.call(o, 'onAfterRender');
      e.own = own ? { b: Object.prototype.hasOwnProperty.call(o, 'onBeforeRender') ? o.onBeforeRender as Hook : null, a: Object.prototype.hasOwnProperty.call(o, 'onAfterRender') ? o.onAfterRender as Hook : null } : null;
      o.onBeforeRender = e.obr as typeof o.onBeforeRender; o.onAfterRender = e.oar as typeof o.onAfterRender;
      this.active.push(o);
    }
    this.stats.meshes = this.active.length;
  }
  /** render() 의 finally: 고리를 되돌리고 복제를 숨김 */
  end() {
    for (const o of this.active) {
      const e = this.ents.get(o); if (!e) continue;
      const own = e.own;
      if (own?.b) o.onBeforeRender = own.b as typeof o.onBeforeRender; else delete (o as Partial<THREE.Object3D>).onBeforeRender;
      if (own?.a) o.onAfterRender = own.a as typeof o.onAfterRender; else delete (o as Partial<THREE.Object3D>).onAfterRender;
      e.c.visible = false; e.own = null;
    }
    this.active.length = 0;
  }
  dispose() {
    this.end();
    for (const [o, e] of this.ents) { o.remove(e.c); e.dm.dispose(); }
    this.ents.clear(); this.last.clear(); this.list = []; this.scanAt = -1e9;
  }
}
