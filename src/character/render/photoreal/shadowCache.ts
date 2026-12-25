// 정적 그림자 캐시 (렌더 세션 2026-12-10, 사용자: "그림자 비용부터 줄여서 L0 나오게 해")
//
// 측정 (L0, 사용자 자리 x -7225 z 1997, AMD iGPU 1605×702, scripts: %TEMP%/l0prof):
//  해 그림자 지도 4096 (±75 m) 를 매 프레임 다시 그림 = 그리기 722 번 · CPU 10 ms · GPU 약 15 ms
//  (나무 532 번 · 590 만 삼각형). 지도를 얼리면 GPU 53.9 → 38.6 ms, CPU 69.8 → 40 ms.
//  세상은 멈춰 있음: 서 있을 때 움직이는 그림자 물체 0, 걸을 때 걷는 사람 메시 3 개 (나무 인스턴스는 LOD 를 바꿈).
//
// 방식:
//  - 정적 지도 두 장 (앞·뒤). 앞 장을 보여 주는 동안 뒤 장을 `chunks` 프레임에 나눠 그리고, 다 그리면 바꿈.
//    다시 그리는 때: 그림자 중심이 상자 반폭 × moveFrac 넘게 움직임, 또는 장면 서명(그림자 던지는 물체·인스턴스 수·판) 바뀜.
//    한 번에 바로 그리는 때: 처음, 해 방향·상자·지도 크기 바뀜, 순간 이동 (반폭 × jumpFrac 넘게), 새로 움직이기 시작한 물체.
//  - 중심은 빛 공간 텍셀 격자에 맞춤 → 다시 그려도 그림자 가장자리가 안 떨림. 그리기 사이에는 지난 그림의 행렬을 그대로 씀
//    (three 는 그림자 행렬을 그림자 그릴 때만 고침 → 지도와 행렬이 늘 짝이 맞음).
//  - 움직이는 것 (걷는 사람 등): 정적 지도에서 빼고 매 프레임 앞 장에 덧그림 (가위 사각형 안만). 지난 프레임에 덧그린 자리는
//    작은 조각 지도에 미리 떠 둔 정적 내용(색+깊이)을 blit 해서 되돌림.
//  - three 의 shadowMap.render 를 감쌈: 프레임 첫 render() (RenderPass) 안에서만 함 (renderBufferDirect 는 render() 안에서만 됨).
//    다른 render() (자동 노출 면·탐침·GTAO 법선 판) 는 그림자를 안 그림 (예전 shadowOnce 와 같음).
//  - 그림자 품질은 그대로: 같은 지도 크기·상자·PCSS. 다른 점은 상자 중심이 몇 m 늦게 따라온다는 것뿐 (상자 ±75 m).
import * as THREE from 'three';

type ShadowRender = (lights: THREE.Light[], scene: THREE.Object3D, camera: THREE.Camera) => void;
type Rect = [number, number, number, number];   // x, y, w, h (텍셀)

const MAX_MOVERS = 48;
const MAX_PATCH = 1024;
const SNAP_N = 6;   // 움직임 검사: 행렬 원소 6 개 (평행 이동 3 + y 축 회전 3)
const SNAP_K = [12, 13, 14, 0, 2, 8];

export class ShadowCache {
  enabled = true;
  /** 뒤 장을 몇 프레임에 나눠 그리나 (화질 단계가 정함) */
  chunks = 6;
  /** 상자 반폭 대비: 이만큼 움직이면 다시 그림 (±75 m → 3.75 m) */
  moveFrac = 0.05;
  /** 상자 반폭 대비: 이만큼 넘게 한 번에 움직이면 (순간 이동) 바로 다 그림 */
  jumpFrac = 0.25;
  /** 장면 서명 검사 간격 (ms) */
  checkMs = 1000;
  /** drawFrame 동안만 true (그 밖의 render() 는 three 그대로) */
  own = false;
  /** 이번 프레임 아직 그림자 일을 안 했음 */
  token = false;
  readonly stats = { full: 0, cycles: 0, chunkFrames: 0, moverFrames: 0, movers: 0, fallback: 0, why: '' };

  private renderer: THREE.WebGLRenderer | null = null;
  private orig: ShadowRender | null = null;
  private light: THREE.DirectionalLight | null = null;
  private front: THREE.WebGLRenderTarget | null = null;
  private back: THREE.WebGLRenderTarget | null = null;
  private patch: THREE.WebGLRenderTarget | null = null;
  private patchRect: Rect | null = null;
  private fC = new THREE.Vector3(); private fOff = new THREE.Vector3(); private fDir = new THREE.Vector3(); private fCfg = ''; private fSig = 0;
  private cyc: { list: THREE.Object3D[]; cut: number[]; k: number; c: THREE.Vector3; off: THREE.Vector3; sig: number } | null = null;
  private list: THREE.Object3D[] = []; private snap = new Float64Array(0); private sig = 0; private scannedAt = -1e9;
  private movers = new Set<THREE.Object3D>();
  private broken = false;
  private moverRoot = new THREE.Object3D();
  private noop = () => {};
  private v = new THREE.Vector3(); private P = new THREE.Vector3(); private T = new THREE.Vector3();
  private ax = new THREE.Vector3(); private ay = new THREE.Vector3(); private az = new THREE.Vector3();
  private box = new THREE.Box3();

  /** renderer.shadowMap.render 를 한 번 감쌈 */
  install(r: THREE.WebGLRenderer) {
    if (this.renderer === r) return;
    this.renderer = r;
    const sm = r.shadowMap as unknown as { render: ShadowRender };
    const orig = sm.render;
    this.orig = orig;
    sm.render = (lights, scene, camera) => {
      if (!this.own || !this.enabled || this.broken) return orig.call(sm, lights, scene, camera);
      if (!this.token) return;
      this.token = false;
      this.frame(lights, scene, camera);
    };
  }

  /** 다음 프레임에 한 번에 다 그리게 (설정을 바꾼 뒤 등) */
  invalidate() { this.fCfg = ''; }

  dispose() {
    this.back?.dispose(); this.back = null; this.patch?.dispose(); this.patch = null; this.patchRect = null; this.cyc = null; this.front = null; this.fCfg = '';
  }

  private frame(lights: THREE.Light[], scene: THREE.Object3D, camera: THREE.Camera) {
    const r = this.renderer!, sm = r.shadowMap, orig = this.orig!;
    const light = lights.length === 1 && (lights[0] as THREE.DirectionalLight).isDirectionalLight ? lights[0] as THREE.DirectionalLight : null;
    if (!light) { this.stats.fallback++; this.stats.why = `lights ${lights.length}`; sm.needsUpdate = true; orig.call(sm, lights, scene, camera); return; }
    if (light !== this.light) { this.dispose(); this.light = light; }
    const sh = light.shadow, cam = sh.camera as THREE.OrthographicCamera;
    light.getWorldPosition(this.P); light.target.getWorldPosition(this.T);
    const off = this.P.clone().sub(this.T), dir = off.clone().normalize();
    const half = (cam.right - cam.left) / 2, texel = (cam.right - cam.left) / sh.mapSize.x;
    const cfg = `${sh.mapSize.x}x${sh.mapSize.y}|${cam.left}|${cam.right}|${cam.top}|${cam.bottom}|${cam.near}|${cam.far}|${sm.type}|${cam.up.x},${cam.up.y},${cam.up.z}`;
    // 빛 공간 축 (Matrix4.lookAt 과 같은 꼴: z = 눈 - 과녁)
    this.az.copy(dir); this.ax.crossVectors(cam.up, this.az); if (this.ax.lengthSq() < 1e-8) this.ax.set(1, 0, 0); this.ax.normalize(); this.ay.crossVectors(this.az, this.ax);
    const c = this.T.clone();
    const sx = c.dot(this.ax), sy = c.dot(this.ay);
    c.addScaledVector(this.ax, Math.round(sx / texel) * texel - sx).addScaledVector(this.ay, Math.round(sy / texel) * texel - sy);

    const now = performance.now();
    const newMover = this.checkMovers();
    if (this.broken) { sm.needsUpdate = true; orig.call(sm, lights, scene, camera); return; }
    if (newMover || now - this.scannedAt > this.checkMs || !this.list.length) this.scan(scene, now);

    const d = this.front ? Math.hypot((c.x - this.fC.x), (c.y - this.fC.y), (c.z - this.fC.z)) : Infinity;
    let why = '';
    if (!this.front) why = 'first';
    else if (sh.map !== this.front) why = 'map replaced';
    else if (cfg !== this.fCfg) why = 'config';
    else if (dir.dot(this.fDir) < 0.99998) why = 'sun moved';
    else if (newMover) why = 'new mover';
    else if (d > half * this.jumpFrac) why = 'jump';
    if (why) {
      // 한 번에 다 그림
      this.cyc = null; this.patchRect = null;
      if (sh.map !== this.front) { if (this.front && this.front !== sh.map) this.front = null; }
      if (this.back && (this.back.width !== sh.mapSize.x || this.back.height !== sh.mapSize.y)) { this.back.dispose(); this.back = null; }
      if (sh.map && (sh.map.width !== sh.mapSize.x || sh.map.height !== sh.mapSize.y)) { sh.map.dispose(); sh.map = null as unknown as THREE.WebGLRenderTarget; }
      this.draw(lights, scene, camera, (sh.map ?? null) as THREE.WebGLRenderTarget | null, c, off, 'all', true);   // r187 타입: LightShadow.map = RenderTarget
      this.front = sh.map as THREE.WebGLRenderTarget | null; this.fC.copy(c); this.fOff.copy(off); this.fDir.copy(dir); this.fCfg = cfg; this.fSig = this.sig;
      this.stats.full++; this.stats.why = why;
    } else {
      if (!this.cyc && (d > half * this.moveFrac || this.sig !== this.fSig)) this.startCycle(c, off);
      if (this.cyc) {
        const f = this.front!;
        if (!this.back) { this.back = new THREE.WebGLRenderTarget(f.width, f.height, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.back.texture.name = 'shadowCache.back'; }
        const y = this.cyc;
        this.draw(lights, scene, camera, this.back, y.c, y.off, y.k, y.k === 0);
        this.stats.chunkFrames++;
        if (++y.k >= y.cut.length - 1) {
          const t = this.front; this.front = this.back; this.back = t;
          this.fC.copy(y.c); this.fOff.copy(y.off); this.fSig = y.sig; this.patchRect = null; this.cyc = null;
          this.stats.cycles++; this.stats.why = 'cycle';
        }
      }
    }
    sh.map = this.front!;
    // 앞 장의 행렬로 되돌림 (보여 줄 지도와 짝) + 움직이는 것 덧그리기
    this.place(light, this.fC, this.fOff, () => {
      sh.updateMatrices(light);
      this.drawMovers(lights, camera);
    });
  }

  /** 그림자 던지는 물체 목록 + 서명 (보이는 것만, three 의 그림자 판과 같은 조건) */
  private scan(scene: THREE.Object3D, now: number) {
    this.scannedAt = now;
    const list: THREE.Object3D[] = []; let h = 0;
    const mix = (x: number) => { h = (Math.imul(h, 31) + (x | 0)) | 0; };
    scene.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!o.castShadow || !(m.isMesh || (o as THREE.Line).isLine || (o as THREE.Points).isPoints)) return;
      list.push(o);
      if (o.userData.prMover) this.movers.add(o);   // 제자리에서 뼈만 움직이는 것 (영상통화 캐릭터): 행렬이 안 바뀌어도 늘 움직이는 것으로
      if (this.movers.has(o)) return;
      mix(m.geometry?.id ?? 0); mix(o.id);
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh) { mix(im.count); mix(im.instanceMatrix.version); }
    });
    mix(list.length);
    // 움직임 기준값: 이미 있던 물체는 그대로, 새 물체는 지금 값
    const old = new Map<THREE.Object3D, number>(); this.list.forEach((o, i) => old.set(o, i));
    const snap = new Float64Array(list.length * SNAP_N);
    list.forEach((o, i) => { const j = old.get(o); const e = o.matrixWorld.elements; for (let k = 0; k < SNAP_N; k++) snap[i * SNAP_N + k] = j !== undefined ? this.snap[j * SNAP_N + k] : e[SNAP_K[k]]; });
    this.list = list; this.snap = snap; this.sig = h;
    for (const o of this.movers) if (!o.parent) this.movers.delete(o);
  }

  /** 지난 프레임 뒤로 움직인 정적 물체 → 움직이는 것으로 (한 번 움직이면 계속) */
  private checkMovers() {
    let found = false; const L = this.list, s = this.snap;
    for (let i = 0; i < L.length; i++) {
      const o = L[i], e = o.matrixWorld.elements, b = i * SNAP_N;
      let moved = false;
      for (let k = 0; k < SNAP_N; k++) { const x = e[SNAP_K[k]]; if (Math.abs(x - s[b + k]) > 1e-4) moved = true; s[b + k] = x; }
      if (moved && !this.movers.has(o)) { this.movers.add(o); found = true; }
    }
    this.stats.movers = this.movers.size;
    if (this.movers.size > MAX_MOVERS && !this.broken) { this.broken = true; this.stats.why = `movers ${this.movers.size} > ${MAX_MOVERS}: cache off`; console.warn('shadowCache:', this.stats.why); }
    return found;
  }

  private startCycle(c: THREE.Vector3, off: THREE.Vector3) {
    const list = this.list.filter((o) => !this.movers.has(o));
    // 무게 = 그리기 수 + 삼각형/2만 → chunks 개로 고르게
    const w = list.map((o) => {
      const m = o as THREE.Mesh, g = m.geometry as THREE.BufferGeometry | undefined;
      const calls = Array.isArray(m.material) ? Math.max(1, g?.groups.length ?? 1) : 1;
      const n = g ? (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3 : 0;
      const inst = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1;
      return calls + (n * inst) / 20000;
    });
    const total = w.reduce((a, b) => a + b, 0), K = Math.max(1, Math.min(this.chunks, list.length || 1));
    const cut = [0]; let acc = 0;
    for (let i = 0; i < list.length; i++) { acc += w[i]; if (cut.length < K && acc >= (total * cut.length) / K) cut.push(i + 1); }
    if (cut[cut.length - 1] !== list.length) cut.push(list.length);
    this.cyc = { list, cut, k: 0, c: c.clone(), off: off.clone(), sig: this.sig };
  }

  /** 빛을 중심 c (과녁) + off (빛 - 과녁) 에 두고 fn, 그 뒤 되돌림 */
  private place(light: THREE.DirectionalLight, c: THREE.Vector3, off: THREE.Vector3, fn: () => void) {
    const tg = light.target, lp = light.position.clone(), tp = tg.position.clone();
    const set = (o: THREE.Object3D, w: THREE.Vector3) => { o.position.copy(w); if (o.parent) o.parent.worldToLocal(o.position); o.updateMatrixWorld(); };
    set(light, this.v.copy(c).add(off)); set(tg, this.v.copy(c));
    try { fn(); } finally { light.position.copy(lp); tg.position.copy(tp); light.updateMatrixWorld(); tg.updateMatrixWorld(); }
  }

  /** what: 'all' = 움직이는 것 빼고 전부, 숫자 = 그 조각만 */
  private draw(lights: THREE.Light[], scene: THREE.Object3D, camera: THREE.Camera, rt: THREE.WebGLRenderTarget | null, c: THREE.Vector3, off: THREE.Vector3, what: 'all' | number, clear: boolean) {
    const r = this.renderer!, sm = r.shadowMap, light = lights[0] as THREE.DirectionalLight;
    const offList: THREE.Object3D[] = [];
    const hide = (o: THREE.Object3D) => { if (o.castShadow) { o.castShadow = false; offList.push(o); } };
    for (const o of this.movers) hide(o);
    if (what !== 'all' && this.cyc) {
      const { list, cut } = this.cyc, a = cut[what], b = cut[what + 1];
      for (let i = 0; i < list.length; i++) if (i < a || i >= b) hide(list[i]);
    }
    const clr = r.clear;
    if (!clear) r.clear = this.noop as typeof r.clear;
    light.shadow.map = rt as THREE.WebGLRenderTarget;
    try {
      this.place(light, c, off, () => { sm.needsUpdate = true; this.orig!.call(sm, lights, scene, camera); });
    } finally {
      r.clear = clr;
      for (const o of offList) o.castShadow = true;
    }
  }

  /** 움직이는 것: 지난 자리 되돌리고, 새 자리 떠 두고, 가위 사각형 안에 덧그림. 빛은 앞 장 중심에 놓인 상태 */
  private drawMovers(lights: THREE.Light[], camera: THREE.Camera) {
    const f = this.front!, sh = (lights[0] as THREE.DirectionalLight).shadow;
    if (this.patchRect && this.patch) { const [x, y, w, h] = this.patchRect; this.blit(this.patch, 0, 0, f, x, y, w, h); }
    this.patchRect = null;
    const ms: THREE.Object3D[] = [];
    for (const o of this.movers) { let vis = o.castShadow; for (let q: THREE.Object3D | null = o; q && vis; q = q.parent) vis = q.visible; if (vis) ms.push(o); }
    if (!ms.length) return;
    // 빛 공간 사각형 (앞 장 행렬)
    const M = sh.matrix, W = f.width, H = f.height;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const o of ms) {
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined; if (!g) continue;
      if (!g.boundingBox) g.computeBoundingBox();
      this.box.copy(g.boundingBox!).applyMatrix4(o.matrixWorld).expandByScalar((o as THREE.SkinnedMesh).isSkinnedMesh ? 1.2 : 0.05);   // 뼈 메시: 상자는 기본 자세 — 팔 뻗기·눕기까지 덮게
      const { min, max } = this.box;
      for (let k = 0; k < 8; k++) {
        this.v.set(k & 1 ? max.x : min.x, k & 2 ? max.y : min.y, k & 4 ? max.z : min.z).applyMatrix4(M);
        x0 = Math.min(x0, this.v.x); x1 = Math.max(x1, this.v.x); y0 = Math.min(y0, this.v.y); y1 = Math.max(y1, this.v.y);
      }
    }
    const pad = 2;
    const X0 = Math.max(0, Math.floor(x0 * W) - pad), Y0 = Math.max(0, Math.floor(y0 * H) - pad), X1 = Math.min(W, Math.ceil(x1 * W) + pad), Y1 = Math.min(H, Math.ceil(y1 * H) + pad);
    if (X1 <= X0 || Y1 <= Y0) return;   // 상자 밖
    const w = X1 - X0, h = Y1 - Y0;
    if (w > MAX_PATCH || h > MAX_PATCH) { this.stats.why = `mover rect ${w}x${h} too big`; return; }
    const need = Math.max(256, THREE.MathUtils.ceilPowerOfTwo(Math.max(w, h)));
    if (!this.patch || this.patch.width < need) { this.patch?.dispose(); this.patch = new THREE.WebGLRenderTarget(need, need, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.patch.texture.name = 'shadowCache.patch'; }
    this.blit(f, X0, Y0, this.patch, 0, 0, w, h);
    this.patchRect = [X0, Y0, w, h];
    // 덧그리기: 움직이는 것만 (가짜 뿌리), 지우기 없음, 가위
    const r = this.renderer!, sm = r.shadowMap, clr = r.clear;
    this.moverRoot.children = ms;
    f.scissor.set(X0, Y0, w, h); f.scissorTest = true;
    r.clear = this.noop as typeof r.clear;
    try { sm.needsUpdate = true; this.orig!.call(sm, lights, this.moverRoot, camera); }
    finally { r.clear = clr; f.scissorTest = false; this.moverRoot.children = []; }
    this.stats.moverFrames++;
  }

  /** 색+깊이 사각형 복사 (WebGL2 blitFramebuffer). three 의 묶음 상태를 건드리지 않게 GL 상태를 되돌림 */
  private blit(src: THREE.WebGLRenderTarget, sx: number, sy: number, dst: THREE.WebGLRenderTarget, dx: number, dy: number, w: number, h: number) {
    const r = this.renderer!, gl = r.getContext() as WebGL2RenderingContext;
    r.initRenderTarget(src); r.initRenderTarget(dst);
    const P = r.properties as unknown as { get(o: object): { __webglFramebuffer?: WebGLFramebuffer } };
    const sf = P.get(src).__webglFramebuffer ?? null, df = P.get(dst).__webglFramebuffer ?? null;
    const pr = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), pd = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), sc = gl.isEnabled(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, sf); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, df);
    if (sc) gl.disable(gl.SCISSOR_TEST);
    gl.blitFramebuffer(sx, sy, sx + w, sy + h, dx, dy, dx + w, dy + h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    if (sc) gl.enable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, pr); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, pd);
  }
}
