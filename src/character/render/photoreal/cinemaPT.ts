// 시네마 경로 추적 (PC 높음 단계, 카메라가 멈췄을 때): three-gpu-pathtracer (MIT) — 필요할 때만 불러옴 (폰 묶음에 안 들어감)
//  도시 전체를 BVH 로 만들면 무거우니 카메라 둘레 radius m 안의 보이는 메시만 (밖은 잠깐 숨기고 장면을 만든 뒤 되돌림)
//  카메라가 움직이면 다시 쌓음, 30 m 넘게 옮기면 장면을 다시 만듦
import * as THREE from 'three';

type PT = { updateLights(): void; setScene(s: THREE.Scene, c: THREE.Camera, o?: object): void; setSceneAsync?(s: THREE.Scene, c: THREE.Camera, o?: object): Promise<void>; updateCamera(): void; updateEnvironment(): void; renderSample(): void; reset(): void; dispose(): void; samples: number;
  renderToCanvas: boolean; minSamples: number; renderDelay: number; fadeDuration: number; tiles: THREE.Vector2; bounces: number; filterGlossyFactor: number; renderScale: number; rasterizeScene: boolean };

export class PathCinema {
  radius = 150;
  bounces = 5;
  private pt: PT | null = null;
  private loading: Promise<void> | null = null;
  private builtAt = new THREE.Vector3(1e9, 0, 0);
  private building = false;
  private lastCam = new THREE.Matrix4();
  get samples() { return this.pt?.samples ?? 0; }
  get ready() { return !!this.pt && !this.building; }

  private async load(renderer: THREE.WebGLRenderer) {
    const m = await import('three-gpu-pathtracer');
    const pt = new m.WebGLPathTracer(renderer) as unknown as PT;
    pt.renderToCanvas = true; pt.minSamples = 1; pt.renderDelay = 0; pt.fadeDuration = 300; pt.rasterizeScene = true;
    pt.tiles.set(2, 2); pt.bounces = this.bounces; pt.filterGlossyFactor = 0.5;
    this.pt = pt;
  }

  /** 장면 (다시) 만들기: 반경 밖 숨김 → setScene → 되돌림 */
  private build(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const c = camera.position, hidden: THREE.Object3D[] = [], sph = new THREE.Sphere();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !o.visible || !m.geometry) return;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      sph.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld);
      if (sph.radius > 1500 || sph.center.distanceTo(c) - sph.radius > this.radius) { o.visible = false; hidden.push(o); }
    });
    this.building = true;
    try { this.pt!.setScene(scene, camera); } finally { for (const o of hidden) o.visible = true; this.building = false; }
    this.builtAt.copy(c);
  }

  /** 한 프레임: true = 경로 추적 화면을 그렸음 (아니면 보통 길로 그려야 함) */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, still: boolean) {
    if (!still) { this.lastCam.copy(camera.matrixWorld); return false; }
    if (!this.pt) { this.loading ??= this.load(renderer).catch((e) => { console.warn('[cinema] pathtracer load failed', e); }); return false; }
    if (this.builtAt.distanceTo(camera.position) > 30) this.build(scene, camera);
    if (!camera.matrixWorld.equals(this.lastCam)) { this.lastCam.copy(camera.matrixWorld); this.pt.updateCamera(); }
    this.pt.renderSample();   // 캔버스는 프레임마다 지워지므로 늘 그림 (표본은 계속 쌓임)
    return true;
  }
  /** 빛·하늘이 바뀌었을 때 */
  invalidate() { this.pt?.updateEnvironment(); this.pt?.updateLights(); this.pt?.reset(); this.builtAt.set(1e9, 0, 0); }
  dispose() { this.pt?.dispose(); this.pt = null; this.loading = null; }
}
