// 카메라 모양 (화면 색 공간, OutputPass 뒤): 렌즈 흐림 + 샤픈 테(거리뷰 JPEG 처리), 색수차, 비네팅 → 사진 색 3D LUT → 센서 노이즈
//  LUT: public/bake/lut/<area>.lut.bin = 33³ RGBA8 (r 가장 빠름), scripts/render/lut-fit.py 가 사진 vs 렌더 색 통계로 맞춤
import * as THREE from 'three';

export const LUT_N = 33;
export function identityLut(n = LUT_N) {
  const d = new Uint8Array(n * n * n * 4);
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const i = ((b * n + g) * n + r) * 4;
    d[i] = Math.round((r / (n - 1)) * 255); d[i + 1] = Math.round((g / (n - 1)) * 255); d[i + 2] = Math.round((b / (n - 1)) * 255); d[i + 3] = 255;
  }
  return lutTex(d, n);
}
function lutTex(d: Uint8Array, n: number) {
  const t = new THREE.Data3DTexture(d, n, n, n);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}
export async function loadLut(url: string) {
  const r = await fetch(url).catch(() => null);
  if (!r || !r.ok || !(r.headers.get('content-type') ?? '').match(/octet|bin/)) return null;
  const d = new Uint8Array(await r.arrayBuffer());
  const n = Math.round(Math.cbrt(d.length / 4));
  if (n * n * n * 4 !== d.length) return null;
  return lutTex(d, n);
}

export const CameraShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null }, tLut: { value: null as THREE.Texture | null },
    uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
    uBlur: { value: 0.55 }, uSharpen: { value: 0.5 }, uSharpR: { value: 1.6 }, uCA: { value: 0.0006 }, uVignette: { value: 0 }, uNoise: { value: 0.01 }, uLutMix: { value: 1 },
    // 날씨 그레이드 (화면 공간, LUT 뒤): 기본 중립 = 관문(사진 맞춤) 그대로. 흐림 프리셋이 씀 (maplab WEATHER_OVERCAST, 2026-12-10)
    uGamma: { value: 1 }, uSat: { value: 1 }, uContrast: { value: 1 }, uPivot: { value: 0.45 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    precision highp sampler3D;
    uniform sampler2D tDiffuse; uniform sampler3D tLut; uniform vec2 uRes; uniform float uTime;
    uniform float uBlur, uSharpen, uSharpR, uCA, uVignette, uNoise, uLutMix, uGamma, uSat, uContrast, uPivot;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 37.0) * 43758.5453); }
    vec3 tap(vec2 uv, vec2 d){
      #ifdef USE_LENS
        return vec3(texture2D(tDiffuse, uv + d * uCA).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - d * uCA).b);
      #else
        return texture2D(tDiffuse, uv).rgb;
      #endif
    }
    // 9 점 가우스 (반경 s 픽셀)
    vec3 gauss(vec2 uv, vec2 d, float s){
      vec2 px = s / uRes;
      vec3 c = tap(uv, d) * 0.25;
      c += (tap(uv + vec2(px.x, 0.0), d) + tap(uv - vec2(px.x, 0.0), d) + tap(uv + vec2(0.0, px.y), d) + tap(uv - vec2(0.0, px.y), d)) * 0.125;
      c += (tap(uv + px, d) + tap(uv - px, d) + tap(uv + vec2(px.x, -px.y), d) + tap(uv + vec2(-px.x, px.y), d)) * 0.0625;
      return c;
    }
    void main(){
      vec2 d = vUv - 0.5;
      vec3 c;
      #ifdef USE_LENS
        vec3 b1 = uBlur > 0.01 ? gauss(vUv, d, uBlur) : tap(vUv, d);
        vec3 b2 = gauss(vUv, d, sqrt(uBlur * uBlur + uSharpR * uSharpR));
        c = b1 + uSharpen * (b1 - b2);
        c *= 1.0 - uVignette * smoothstep(0.2, 0.9, dot(d, d) * 2.0);
      #else
        c = texture2D(tDiffuse, vUv).rgb;
      #endif
      c = clamp(c, 0.0, 1.0);
      #ifdef USE_LUT
        vec3 g = texture(tLut, c * (float(${LUT_N - 1}) / float(${LUT_N})) + 0.5 / float(${LUT_N})).rgb;
        c = mix(c, g, uLutMix);
      #endif
      // 그레이드: 중간톤 감마(>1 어둡게, 흰·검정은 그대로) → 대비(축 uPivot) → 채도(밝기 지킴)
      c = pow(max(c, 0.0), vec3(uGamma));
      c = clamp(uPivot + (c - uPivot) * uContrast, 0.0, 1.0);
      c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSat);
      #ifdef USE_LENS
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c += (h(vUv * uRes) - 0.5) * uNoise * (0.6 + 0.8 * sqrt(l));
      #endif
      gl_FragColor = vec4(c, 1.0);
    }`,
};
