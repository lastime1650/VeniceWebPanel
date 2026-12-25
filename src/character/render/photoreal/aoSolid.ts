// GTAO 깊이 = 본 그리기 깊이 + 알파 시험 물체(잎 카드·임포스터)를 꽉 찬 면으로 (렌더 세션 2026-12-10)
//  L0 의 GTAO 법선 판은 장면 전체를 법선 재질로 다시 그림 (먼 것 뺀 뒤에도 ~990 번·7 ms). 그 판이 본 깊이와 다른 점은 덮어쓰는 재질에
//  알파 시험이 없어 잎 카드가 꽉 찬 면으로 그려지는 것 → 수관 속 가림이 큼 (깊이에서 법선을 되살린 L1 보다 p12 잎 ΔE 4.3 나음 — 조정자 판단).
//  이 판: 본 깊이를 복사하고 알파 시험 물체만 (aoCullDist 안, 앞면만 = 법선 판과 같은 면) 꽉 찬 깊이로 덧그림 → GTAO 는 이 깊이에서 법선을 되살림.
//  그리기 ~100 번 + 깊이 복사. 관문에서 법선 판과 같은 페이지 A/B 로 잎 지표를 견줘 L0 에 쓸지 정함.
import * as THREE from 'three';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';

export class SolidDepthPass extends Pass {
  readonly rt: THREE.WebGLRenderTarget;
  /** 이보다 먼 물체(구 가장자리, m)는 안 그림 (AO 는 180 m 에서 사라짐). 인스턴스는 늘 그림 */
  cullDist = 200;
  readonly stats = { meshes: 0 };
  /** 깊이 복사만 (aoFromDepth 칸): GTAO 가 본 그리기 깊이를 읽게 하는 바른 길.
   *  (2026-12-10 고침: 예전엔 composer 에 넘긴 rt 의 depthTexture 를 GTAO 에 줬는데, EffectComposer 는 장면을 그 복제 renderTarget2 에 그림
   *   → GTAO 가 장면이 안 그린 깊이(지운 값·앞 프레임)를 읽어 L1–L7 에서 AO 가 없거나 틀림. MSAA 0 칸(L3–L7)에선 그 깊이가 쓰는 버퍼에 붙어 있어
   *   GTAO·섞기 그리기마다 GL INVALID_OPERATION (되먹임). 이 판은 그 프레임 장면이 그려진 readBuffer 에서 복사함) */
  copyOnly = false;
  private sc = new THREE.Scene();
  private mat = new THREE.MeshBasicMaterial({ colorWrite: false });
  private list: THREE.Object3D[] = []; private listAt = -1e9;

  constructor(w: number, h: number, private world: THREE.Scene, private camera: THREE.Camera) {
    super();
    this.needsSwap = false;
    const dt = new THREE.DepthTexture(w, h); dt.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true, depthTexture: dt, samples: 0 });
    this.rt.texture.name = 'aoSolid.color';
    this.sc.matrixWorldAutoUpdate = false;
    this.sc.overrideMaterial = this.mat;
  }

  setSize(w: number, h: number) { this.rt.setSize(w, h); }

  render(renderer: THREE.WebGLRenderer, _w: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    // 1. 본 깊이 복사 (MSAA 는 풀린 쪽 = __webglFramebuffer 에 깊이 텍스처가 붙어 있음)
    renderer.initRenderTarget(this.rt);
    const gl = renderer.getContext() as WebGL2RenderingContext, P = renderer.properties as unknown as { get(o: object): { __webglFramebuffer?: WebGLFramebuffer } };
    const sf = P.get(readBuffer).__webglFramebuffer ?? null, df = P.get(this.rt).__webglFramebuffer ?? null;
    const pr = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), pd = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), scis = gl.isEnabled(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, sf); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, df);
    if (scis) gl.disable(gl.SCISSOR_TEST);
    const w = Math.min(readBuffer.width, this.rt.width), h = Math.min(readBuffer.height, this.rt.height);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    if (scis) gl.enable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, pr); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, pd);
    if (this.copyOnly) { this.stats.meshes = 0; return; }
    // 2. 알파 시험 물체 목록 (1 초마다; 이 프레임에 보이는 것 = 합친 메시 포함)
    const now = performance.now();
    if (now - this.listAt > 1000) {
      this.listAt = now; const l: THREE.Object3D[] = [];
      const cp = this.camera.getWorldPosition(new THREE.Vector3()), c = new THREE.Vector3(), s = new THREE.Vector3();
      this.world.traverseVisible((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh || !m.geometry || m.userData.prePass) return;   // 잎 깊이 선그리기 복제는 빼기 (원래 잎이 들어감)
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        if (!mats.some((x) => x && (x.alphaTest > 0 || x.alphaHash))) return;
        if (!(o as THREE.InstancedMesh).isInstancedMesh && this.cullDist > 0 && m.frustumCulled) {
          if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
          const sp = m.geometry.boundingSphere; if (sp) { o.matrixWorld.decompose(c, new THREE.Quaternion(), s); c.copy(sp.center).applyMatrix4(o.matrixWorld); if (cp.distanceTo(c) - sp.radius * Math.max(Math.abs(s.x), Math.abs(s.y), Math.abs(s.z)) > this.cullDist) return; }
        }
        l.push(o);
      });
      this.list = l; this.stats.meshes = l.length;
    }
    // 3. 꽉 찬 깊이로 덧그림 (지우지 않음, 색 안 씀, 앞면만)
    const ac = renderer.autoClear, prev = renderer.getRenderTarget();
    this.sc.children = this.list;
    renderer.autoClear = false;
    try { renderer.setRenderTarget(this.rt); renderer.render(this.sc, this.camera); }
    finally { renderer.autoClear = ac; renderer.setRenderTarget(prev); this.sc.children = []; }
  }

  dispose() { this.rt.depthTexture?.dispose(); this.rt.dispose(); this.mat.dispose(); }
}
