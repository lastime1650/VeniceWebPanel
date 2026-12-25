// 반사 탐침: 유리가 하늘 HDRI 만이 아니라 실제 옆 건물·나무를 비추게 — 블록 칸(기본 60 m)마다 큐브 한 장을 찍어 PMREM 으로
//  쓰는 법 (건물 세션):
//    import { probes } from '../../render/photoreal/probes';
//    probes.assign(glassMaterial, x, z, y?)   // 그 유리 재질은 가장 가까운 칸의 탐침을 envMap 으로 (구워지기 전엔 원래 env 그대로)
//  maplab/Photoreal 쪽: probes.attach(renderer, scene) 한 번, 프레임마다 probes.update() — 한 프레임에 많아야 한 장 구움 (칸이 다 지어진 뒤)
//  폰 단계에서는 굽지 않음 (전역 env 그대로)
import * as THREE from 'three';

interface Probe { key: string; x: number; z: number; y: number; tex: THREE.Texture | null; mats: Set<THREE.MeshStandardMaterial>; baked: boolean }

export class ReflectionProbes {
  cell = 60;
  size = 128;
  enabled = true;
  /** 큐브를 찍기 전 기다리는 시간 (초): 칸 짓기가 끝나도록 */
  settle = 2;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private pmrem: THREE.PMREMGenerator | null = null;
  private rt: THREE.WebGLCubeRenderTarget | null = null;
  private cam: THREE.CubeCamera | null = null;
  private list = new Map<string, Probe>();
  /** 탐침이 덮어쓰기 전 재질의 envMap (하늘 env) — release() 가 되돌림 */
  private orig = new WeakMap<THREE.MeshStandardMaterial, THREE.Texture | null>();
  private since = 0; private last = performance.now();

  attach(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    if (this.renderer === renderer && this.scene === scene) return;
    this.renderer = renderer; this.scene = scene;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.rt = new THREE.WebGLCubeRenderTarget(this.size, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.cam = new THREE.CubeCamera(1, 1500, this.rt);
  }

  /** 유리 재질을 (x, z) 둘레 탐침에 묶음. y = 찍는 높이 (기본 8 m: 보행자 위·2~3층 반사) */
  assign(mat: THREE.MeshStandardMaterial, x: number, z: number, y = 8) {
    const i = Math.round(x / this.cell), k = Math.round(z / this.cell), key = `${i},${k}`;
    let p = this.list.get(key);
    if (!p) { p = { key, x: i * this.cell, z: k * this.cell, y, tex: null, mats: new Set(), baked: false }; this.list.set(key, p); this.since = 0; }
    p.mats.add(mat);
    if (p.tex) { this.keep(mat); mat.envMap = p.tex; mat.needsUpdate = true; }
  }

  /** 다시 굽기 (빛·하늘이 바뀌었을 때) */
  invalidate() { for (const p of this.list.values()) p.baked = false; this.since = 0; }

  private cur: Probe | null = null; private face = 0; private lastCam: number[] = []; private stillSince = 0;
  /** 프레임마다 큐브 면 하나 (6 프레임에 탐침 하나): 한 프레임에 장면을 여섯 번 그리지 않게 — 가장 가까운 안 구운 탐침부터 */
  update(camera?: THREE.Camera) {
    const now = performance.now(); this.since += (now - this.last) / 1000; this.last = now;
    if (!this.enabled || !this.renderer || !this.scene || !this.cam || !this.pmrem || this.since < this.settle) return;
    // 쉬는 프레임에만: 카메라가 0.5 초 멈춰 있을 때 (움직이는 동안은 프레임 시간을 쓰지 않음)
    if (camera) { const e = camera.matrixWorld.elements; let moved = false; for (let i = 0; i < 16; i++) if (Math.abs(e[i] - this.lastCam[i]) > 1e-4) { moved = true; break; } if (moved) { this.lastCam = e.slice(); this.stillSince = now; } }
    if (now - this.stillSince < 500) return;
    if (!this.cur) {
      let best: Probe | null = null, bd = Infinity;
      for (const p of this.list.values()) {
        if (p.baked || !p.mats.size) continue;
        const d = camera ? Math.hypot(p.x - camera.position.x, p.z - camera.position.z) : 0;
        if (d < bd) { bd = d; best = p; }
      }
      if (!best) return;
      this.cur = best; this.face = 0;
      this.cam.position.set(best.x, best.y, best.z); this.cam.updateMatrixWorld(true);
    }
    const p = this.cur, r = this.renderer, s = this.scene;
    // 유리는 자기 탐침을 찍는 동안 숨김 (자기 반사 되먹임 없게)
    const hidden: THREE.Object3D[] = [];
    s.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial; if ((o as THREE.Mesh).isMesh && o.visible && m && p.mats.has(m)) { o.visible = false; hidden.push(o); } });
    const prevT = r.getRenderTarget(), prevAuto = r.autoClear;
    const cams = this.cam.children as THREE.PerspectiveCamera[];
    r.autoClear = true; r.setRenderTarget(this.rt!, this.face); r.render(s, cams[this.face]);
    r.setRenderTarget(prevT); r.autoClear = prevAuto;
    for (const o of hidden) o.visible = true;
    if (++this.face < 6) return;
    const pm = this.pmrem.fromCubemap(this.rt!.texture);
    p.tex?.dispose(); p.tex = pm.texture; p.baked = true; this.cur = null;
    for (const m of p.mats) { this.keep(m); m.envMap = p.tex; m.needsUpdate = true; }
  }

  private keep(m: THREE.MeshStandardMaterial) { if (!this.orig.has(m) || !this.isProbeTex(m.envMap)) this.orig.set(m, this.isProbeTex(m.envMap) ? null : m.envMap); }
  isProbeTex(t: THREE.Texture | null | undefined) { if (!t) return false; for (const p of this.list.values()) if (p.tex === t) return true; return false; }
  /** 탐침 env 를 재질에서 떼고 원래 env 로 (Photoreal 끔 = 기본 길 그대로). 다시 켜면 update 가 다시 구움 */
  release() {
    for (const p of this.list.values()) {
      for (const m of p.mats) if (m.envMap && m.envMap === p.tex) { m.envMap = this.orig.get(m) ?? null; m.needsUpdate = true; }
      p.baked = false;
    }
    this.cur = null; this.face = 0; this.since = 0;
  }
  /** 탐침 env 가 붙은 재질 수 (pr-align off 검사) */
  bound() { let n = 0; for (const p of this.list.values()) for (const m of p.mats) if (p.tex && m.envMap === p.tex) n++; return n; }

  dispose() { for (const p of this.list.values()) p.tex?.dispose(); this.list.clear(); this.rt?.dispose(); this.pmrem?.dispose(); }
}

export const probes = new ReflectionProbes();
