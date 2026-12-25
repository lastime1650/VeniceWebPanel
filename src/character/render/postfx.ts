// 실사 모드의 후처리와 화질 단계
//  높음: 앰비언트 오클루전(GTAO, 틈·접촉면의 그늘) + 은은한 빛 번짐 + 폰 카메라 색감(비네팅·노이즈) + MSAA 4x
//  보통: 빛 번짐 + 폰 카메라 색감 + MSAA 2x (휴대폰 기본)
//  낮음: 후처리 없이 톤 매핑만 (오래된 폰)
//  자동: 처음엔 기기에 맞춰 고르고, 3초 넘게 40fps 아래면 한 단계씩 낮춤
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
// r180 블룸 그대로 (r187 은 가우스 커널이 바뀜 → VRM 통화 화면 빛번짐이 달라짐, INV-6)
import { UnrealBloomPass } from './legacy/UnrealBloomPassR180.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export type Quality = 'auto' | 'high' | 'medium' | 'low';
export type Tier = 'high' | 'medium' | 'low';
export interface TierSpec { pixelRatio: number; shadowMap: number; ao: boolean; bloom: boolean; grade: boolean; samples: number }
export const TIERS: Record<Tier, TierSpec> = {
  high: { pixelRatio: 1.5, shadowMap: 2048, ao: true, bloom: true, grade: true, samples: 4 },
  medium: { pixelRatio: 1.25, shadowMap: 1024, ao: false, bloom: true, grade: true, samples: 2 },
  low: { pixelRatio: 1, shadowMap: 1024, ao: false, bloom: false, grade: false, samples: 0 },
};

export function isMobileDevice() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || matchMedia('(pointer: coarse)').matches;
}
export function initialTier(q: Quality): Tier {
  if (q !== 'auto') return q;
  return isMobileDevice() ? 'medium' : 'high';
}

/** 폰 카메라 같은 마무리: 가장자리 어둡게, 아주 옅은 센서 노이즈, 살짝 따뜻한 색 (화면 색 공간에서) */
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.18 }, uGrain: { value: 0.022 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; uniform float uGrain; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 37.0) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - uVignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      c.rgb *= vec3(1.015, 1.0, 0.985);
      c.rgb += (h(vUv * 1000.0) - 0.5) * uGrain;
      gl_FragColor = c;
    }`,
};

export class PostFX {
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private gtao: GTAOPass | null = null;
  private grade: ShaderPass | null = null;
  private size = { w: 1, h: 1 };
  private key = '';

  constructor(private renderer: THREE.WebGLRenderer) {}

  /** 화질·장면·카메라가 바뀌면 다시 구성 */
  configure(tier: Tier, scene: THREE.Scene, camera: THREE.Camera, enabled: boolean) {
    const spec = TIERS[tier];
    const key = `${enabled}|${tier}|${scene.uuid}|${camera.uuid}`;
    if (key === this.key) return;
    this.key = key;
    this.disposeComposer();
    if (!enabled || (!spec.ao && !spec.bloom && !spec.grade)) return;
    const { w, h } = this.size;
    const pr = this.renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(Math.max(1, w * pr), Math.max(1, h * pr), { type: THREE.HalfFloatType, samples: spec.samples });
    const c = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    c.addPass(this.renderPass);
    if (spec.ao) {
      this.gtao = new GTAOPass(scene, camera, w * pr, h * pr);
      this.gtao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 12 });
      this.gtao.blendIntensity = 0.85;
      c.addPass(this.gtao);
    }
    if (spec.bloom) c.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.18, 0.5, 0.92));
    c.addPass(new OutputPass());
    if (spec.grade) { this.grade = new ShaderPass(GradeShader); c.addPass(this.grade); }
    c.setPixelRatio(pr);
    c.setSize(w, h);
    this.composer = c;
  }

  setSize(w: number, h: number) {
    this.size = { w, h };
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
  }

  /** 후처리가 있으면 그것으로, 없으면 바로 그림 */
  render(scene: THREE.Scene, camera: THREE.Camera, t: number) {
    if (!this.composer) { this.renderer.render(scene, camera); return; }
    if (this.grade) this.grade.uniforms.uTime.value = t % 100;
    this.composer.render();
  }

  private disposeComposer() {
    this.gtao?.dispose();
    this.composer?.dispose();
    this.composer = null;
    this.renderPass = null;
    this.gtao = null;
    this.grade = null;
  }

  dispose() { this.disposeComposer(); }
}

/** 자동 화질: 프레임 시간을 보고 계속 느리면 한 단계 낮춤 (올리지는 않음 — 오르내리며 깜빡이지 않게) */
export class AutoTier {
  private ema = 1 / 60;
  private slowFor = 0;
  private cooldown = 4;
  constructor(public tier: Tier) {}
  /** 바뀌었으면 새 단계를 돌려줌 */
  update(dt: number): Tier | null {
    if (document.hidden) return null;
    this.ema = this.ema * 0.95 + dt * 0.05;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.slowFor = this.ema > 1 / 40 ? this.slowFor + dt : 0;
    if (this.cooldown > 0 || this.slowFor < 3 || this.tier === 'low') return null;
    this.tier = this.tier === 'high' ? 'medium' : 'low';
    this.slowFor = 0;
    this.cooldown = 5;
    this.ema = 1 / 60;
    return this.tier;
  }
}
