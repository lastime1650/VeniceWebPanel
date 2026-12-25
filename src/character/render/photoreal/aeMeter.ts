// 화면 측광 (렌더 세션 2026-12-10): 자동 노출을 본 그림(HDR, 톤 매핑 전·AO 전)에서 잼.
//  큐브 측광은 면마다 장면 전체를 다시 그림 (면 하나 ~1400 번·25 ms → 걸을 때 1 초마다 다섯 번 멈칫, L0 p90 의 주범).
//  이 판: 본 그림을 32×16 칸으로 줄여 칸마다 밝기 로그 평균 (칸당 4×4 탭) → 비동기로 읽어 CPU 에서 가운데 가중 평균. GPU ~0.1 ms, 장면 그리기 0.
//  측정 도구(auto = false)는 예전 큐브 측광 그대로 (관문 사진이 바뀌지 않게) — index.ts autoExposure 참고.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export const METER_W = 32, METER_H = 16;

export class MeterPass extends Pass {
  readonly rt = new THREE.WebGLRenderTarget(METER_W, METER_H, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
  private mat = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tSrc; varying vec2 vUv;
void main() {
  vec2 cell = vec2(1.0 / ${METER_W}.0, 1.0 / ${METER_H}.0), o = vUv - cell * 0.5;
  float s = 0.0;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec3 c = texture2D(tSrc, o + cell * (vec2(float(i), float(j)) + 0.5) * 0.25).rgb;
    s += log(max(1e-4, dot(c, vec3(0.2126, 0.7152, 0.0722))));
  }
  gl_FragColor = vec4(s / 16.0, 0.0, 0.0, 1.0);
}`,
    depthTest: false, depthWrite: false,
  });
  private quad = new FullScreenQuad(this.mat);

  constructor() { super(); this.needsSwap = false; }

  render(renderer: THREE.WebGLRenderer, _w: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    this.mat.uniforms.tSrc.value = readBuffer.texture;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt); this.quad.render(renderer); renderer.setRenderTarget(prev);
  }

  /** 읽은 32×16 로그 밝기 → [가중 합, 가중치 합]. 가운데 가중 (σ = 화면의 0.4) */
  static sum(buf: Uint16Array): [number, number] {
    let s = 0, n = 0;
    for (let y = 0; y < METER_H; y++) for (let x = 0; x < METER_W; x++) {
      const v = THREE.DataUtils.fromHalfFloat(buf[(y * METER_W + x) * 4]);
      if (!Number.isFinite(v)) continue;
      // 무게: 가운데·아래쪽 (y 는 아래에서 위, 0 = 맨 아래 줄): 하늘이 든 위쪽은 가볍게 → 고개를 돌려 하늘이 들어와도 노출이 출렁이지 않게 (기능 2, 2026-12-10)
      const u = (x + 0.5) / METER_W - 0.5, w = (y + 0.5) / METER_H - 0.38, k = Math.exp(-(u * u) / (2 * 0.32 * 0.32) - (w * w) / (2 * 0.25 * 0.25));
      s += v * k; n += k;
    }
    return [s, n];
  }

  dispose() { this.rt.dispose(); this.mat.dispose(); this.quad.dispose(); }
}
