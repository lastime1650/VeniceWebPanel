// 시네마 모드 (PC 높음 단계): 카메라가 멈추면 프레임을 계속 쌓아 평균 (진행형 누적)
//  프레임마다 부분 픽셀 흔들기(Halton) + PCSS·노이즈 회전 씨앗 바꾸기 → 계단 모서리·그림자 번짐·AO 잡음이 사라진 깨끗한 정지 화면
//  (경로 추적 three-gpu-pathtracer 는 승인되면 같은 자리에 붙임: 누적 틀은 같음)
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const halton = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

export class AccumPass extends Pass {
  n = 0;
  private a: THREE.WebGLRenderTarget; private b: THREE.WebGLRenderTarget;
  private quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { tCur: { value: null }, tPrev: { value: null }, uW: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tCur; uniform sampler2D tPrev; uniform float uW; varying vec2 vUv; void main(){ gl_FragColor = mix(texture2D(tPrev, vUv), texture2D(tCur, vUv), uW); }',
    depthTest: false, depthWrite: false,
  }));
  private copy = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { t: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }', depthTest: false, depthWrite: false,
  }));
  constructor(w: number, h: number) {
    super();
    const o = { type: THREE.HalfFloatType, depthBuffer: false };
    this.a = new THREE.WebGLRenderTarget(w, h, o); this.b = new THREE.WebGLRenderTarget(w, h, o);
  }
  setSize(w: number, h: number) { this.a.setSize(w, h); this.b.setSize(w, h); this.n = 0; }
  reset() { this.n = 0; }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const m = this.quad.material as THREE.ShaderMaterial;
    m.uniforms.tCur.value = readBuffer.texture; m.uniforms.tPrev.value = this.a.texture; m.uniforms.uW.value = 1 / (this.n + 1);
    renderer.setRenderTarget(this.b); this.quad.render(renderer);
    [this.a, this.b] = [this.b, this.a];
    this.n = Math.min(this.n + 1, 4096);
    (this.copy.material as THREE.ShaderMaterial).uniforms.t.value = this.a.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.copy.render(renderer);
  }
  dispose() { this.a.dispose(); this.b.dispose(); this.quad.dispose(); this.copy.dispose(); }
}

/** 카메라가 멈췄는지 보고, 멈춰 있으면 프레임마다 부분 픽셀 흔들기 */
export class Cinema {
  enabled = false;
  /** 멈춘 뒤 쌓기 시작까지 (초) */
  delay = 0.25;
  maxFrames = 256;
  private last = new THREE.Matrix4();
  private stillFor = 0;
  frame = 0;
  /** 이번 프레임에 쌓는가 (false 면 누적 다시 시작) */
  update(camera: THREE.PerspectiveCamera, dt: number, w: number, h: number) {
    const m = camera.matrixWorld;
    const moved = !m.equals(this.last);
    this.last.copy(m);
    if (!this.enabled || moved) { this.stillFor = 0; this.frame = 0; camera.clearViewOffset(); return false; }
    this.stillFor += dt;
    if (this.stillFor < this.delay) { camera.clearViewOffset(); return false; }
    if (this.frame >= this.maxFrames) return true;
    this.frame++;
    const jx = halton(this.frame, 2) - 0.5, jy = halton(this.frame, 3) - 0.5;
    camera.setViewOffset(w, h, jx, jy, w, h);
    return true;
  }
  /** 흔들기 지우기 (렌더 뒤, 행렬 비교가 흔들기에 속지 않게) */
  after(camera: THREE.PerspectiveCamera) { if (camera.view?.enabled) { camera.clearViewOffset(); camera.updateMatrixWorld(); this.last.copy(camera.matrixWorld); } }
}
