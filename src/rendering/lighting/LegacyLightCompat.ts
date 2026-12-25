// P1 이식 전용 — 지금 WebGL photoreal 의 빛 보정값을 새 경로에서 그대로 재현해, 그래프·재질 이식이 그림을 바꾸지 않았는지 A/B 로 확인하기 위함.
//  INV-3 은 새 파이프라인에 일괄 배율을 금지함 → 이 파일은 P2 (Hillaire 하늘 + 환경 동기화 + 히스토그램 노출) 가 들어오면 지움.
//  값의 출처: src/character/render/photoreal/index.ts (envGain 1.3, 흐림 envGain 2.2·해 ×0.2 (해 ≤ 0.5 또는 날씨 강제), skyGain 1.35, specGain 1)
//  간접 확산 배율은 builtinAOContext 로 넣음: 조명 모델이 indirectDiffuse 에만 곱하고, 1 보다 크면 스페큘러 가림 식이 1 로 잘려 indirectSpecular 는 그대로 → WebGL inject.ts 와 같은 셈.
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';

export class LegacyLightCompat {
  enabled = true;
  envGain = 1.3;
  overcast = { sunMax: 0.5, sunScale: 0.2, envGain: 2.2 };
  skyGain = 1.35;
  /** maplab 날씨가 정함: true/false 강제, null = 해 세기로 */
  ocForce: boolean | null = null;
  /** 간접 확산 배율 (uniform: 바꿔도 재컴파일 없음) */
  readonly uEnvGain = uniform(1);
  private sun: THREE.DirectionalLight | null = null;
  private sunI0 = -1; private bgI0 = -1; private scene: THREE.Scene | null = null;

  /** 그리기 직전: 이번 프레임 동안만 바꿈 (프리셋 값은 end() 가 되돌림) */
  begin(scene: THREE.Scene) {
    this.scene = scene;
    if (!this.sun || !this.sun.parent) { this.sun = null; scene.traverse((o) => { if (!this.sun && (o as THREE.DirectionalLight).isDirectionalLight && o.castShadow) this.sun = o as THREE.DirectionalLight; }); }
    if (!this.enabled) { this.uEnvGain.value = 1; return; }
    const oc = this.ocForce ?? (!!this.sun && this.sun.intensity <= this.overcast.sunMax);
    this.uEnvGain.value = oc ? this.overcast.envGain : this.envGain;
    this.sunI0 = oc && this.sun ? this.sun.intensity : -1;
    if (this.sunI0 >= 0) this.sun!.intensity = this.sunI0 * this.overcast.sunScale;
    this.bgI0 = scene.backgroundIntensity; scene.backgroundIntensity = this.bgI0 * this.skyGain;
  }
  end() {
    if (this.sunI0 >= 0 && this.sun) this.sun.intensity = this.sunI0; this.sunI0 = -1;
    if (this.bgI0 >= 0 && this.scene) this.scene.backgroundIntensity = this.bgI0; this.bgI0 = -1;
  }
  get sunLight() { return this.sun; }
}
