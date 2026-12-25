// 사진 맞춤 카메라 모델 (SPEC §9, INV-1 뒤 단계): AgX 뒤 [0,1] 디스플레이 공간에서만.
//  P1: 지금 WebGL camera.ts (CameraShader) 를 TSL 로 그대로 옮김 — 렌즈(흐림·샤픈 테·색수차·비네팅) → 3D LUT(양재 맞춤) → 날씨 그레이드 → 센서 노이즈.
//  값도 그대로 시작 (흐림 0.6, 샤픈 0.5 반경 1.0, 색수차 0.0006, 노이즈 0.01). P2 에서 여러 구 사진으로 다시 맞춤.
//  노이즈는 큰 노이즈 텍스처 없이 해시 (INV-5). 모든 값은 uniform (INV-4: 바꿔도 재컴파일 없음).
import * as THREE from 'three/webgpu';
import { Fn, uniform, uv, vec2, vec3, vec4, float, texture3D, clamp, mix, pow, max, dot, smoothstep, fract, sin } from 'three/tsl';
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TextureNode = any;

export const LUT_N = 33;

/** LUT 파일 (public/bake/lut/<area>.lut.bin, 33³ RGBA8, r 가장 빠름) → Data3DTexture. 없으면 null */
export async function loadLut3D(url: string): Promise<THREE.Data3DTexture | null> {
  const r = await fetch(url).catch(() => null);
  if (!r || !r.ok || !(r.headers.get('content-type') ?? '').match(/octet|bin/)) return null;
  const d = new Uint8Array(await r.arrayBuffer());
  const n = Math.round(Math.cbrt(d.length / 4));
  if (n * n * n * 4 !== d.length) return null;
  return lut3D(d, n);
}
export function identityLut3D(n = LUT_N) {
  const d = new Uint8Array(n * n * n * 4);
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const i = ((b * n + g) * n + r) * 4;
    d[i] = Math.round((r / (n - 1)) * 255); d[i + 1] = Math.round((g / (n - 1)) * 255); d[i + 2] = Math.round((b / (n - 1)) * 255); d[i + 3] = 255;
  }
  return lut3D(d, n);
}
function lut3D(d: Uint8Array, n: number) {
  const t = new THREE.Data3DTexture(d, n, n, n);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.unpackAlignment = 1; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}

/** 카메라 모델 손잡이: 모두 uniform. lens/lut 를 끄려면 세기를 0 으로 (그래프는 그대로) */
export class CameraModel {
  readonly uBlur = uniform(0.6);        // 렌즈 흐림 반경 (물리 px = CSS px × DPR, 그래프가 DPR 곱해 넣음)
  readonly uSharpen = uniform(0.5);
  readonly uSharpR = uniform(1.0);
  readonly uCA = uniform(0.0006);
  readonly uVignette = uniform(0);
  readonly uNoise = uniform(0.01);
  readonly uLutMix = uniform(1);
  readonly uLens = uniform(1);          // 0 = 렌즈 단계 건너뜀 (WebGL USE_LENS 꺼짐과 같음)
  readonly uGamma = uniform(1);
  readonly uSat = uniform(1);
  readonly uContrast = uniform(1);
  readonly uPivot = uniform(0.45);
  readonly uTime = uniform(0);
  readonly uRes = uniform(new THREE.Vector2(1, 1));
  readonly lutNode: TextureNode;
  private lutTex: THREE.Data3DTexture;

  constructor(lut: THREE.Data3DTexture | null = null) {
    this.lutTex = lut ?? identityLut3D();
    this.lutNode = texture3D(this.lutTex) as unknown as TextureNode;
  }

  setLut(t: THREE.Data3DTexture) { const old = this.lutTex; this.lutTex = t; (this.lutNode as unknown as { value: THREE.Texture }).value = t; if (old !== t) old.dispose(); }

  /** 값 옮기기 (Photoreal.lens / grade 와 같은 이름) */
  set(lens: { blur: number; sharpen: number; sharpRadius: number; ca: number; vignette: number; noise: number; lutMix: number }, grade: { gamma: number; sat: number; contrast: number; pivot: number }, dpr: number, lensOn = true) {
    this.uBlur.value = lens.blur * dpr; this.uSharpen.value = lens.sharpen; this.uSharpR.value = lens.sharpRadius * dpr; this.uCA.value = lens.ca;
    this.uVignette.value = lens.vignette; this.uNoise.value = lens.noise; this.uLutMix.value = lens.lutMix; this.uLens.value = lensOn ? 1 : 0;
    this.uGamma.value = grade.gamma; this.uSat.value = grade.sat; this.uContrast.value = grade.contrast; this.uPivot.value = grade.pivot;
  }

  /** src: AgX 뒤 디스플레이 공간 색이 든 텍스처 노드 (여러 탭을 읽으므로 텍스처여야 함 — convertToTexture) */
  node(src: TextureNode): Node {
    const u = this;
    const tap = (p: Node, d: Node) => {
      const ca = d.mul(u.uCA.mul(u.uLens));
      return vec3(src.sample(p.add(ca)).r, src.sample(p).g, src.sample(p.sub(ca)).b);
    };
    // 9 점 가우스 (반경 s 픽셀) — camera.ts gauss 와 같은 무게
    const gauss = (p: Node, d: Node, s: Node) => {
      const px = vec2(s, s).div(u.uRes);
      const pxX = vec2(px.x, 0), pxY = vec2(0, px.y);
      let c = tap(p, d).mul(0.25);
      c = c.add(tap(p.add(pxX), d).add(tap(p.sub(pxX), d)).add(tap(p.add(pxY), d)).add(tap(p.sub(pxY), d)).mul(0.125));
      c = c.add(tap(p.add(px), d).add(tap(p.sub(px), d)).add(tap(p.add(vec2(px.x, px.y.negate())), d)).add(tap(p.add(vec2(px.x.negate(), px.y)), d)).mul(0.0625));
      return c;
    };
    const hash = (p: Node) => fract(sin(dot(p, vec2(12.9898, 78.233)).add(u.uTime.mul(37.0))).mul(43758.5453));
    return Fn(() => {
      const p = uv();
      const d = p.sub(0.5);
      const raw = src.sample(p).rgb;
      const b1 = u.uBlur.greaterThan(0.01).select(gauss(p, d, u.uBlur), tap(p, d));
      const b2 = gauss(p, d, u.uBlur.mul(u.uBlur).add(u.uSharpR.mul(u.uSharpR)).sqrt());
      const lensC = b1.add(b1.sub(b2).mul(u.uSharpen)).mul(float(1).sub(u.uVignette.mul(smoothstep(0.2, 0.9, dot(d, d).mul(2.0)))));
      let c: Node = clamp(mix(raw, lensC, u.uLens), 0, 1);
      // LUT: 33³ 칸 가운데를 읽음 (camera.ts 와 같은 좌표)
      const g = u.lutNode.sample(c.mul((LUT_N - 1) / LUT_N).add(0.5 / LUT_N)).rgb;
      c = mix(c, g, u.uLutMix);
      // 그레이드 (중간톤 감마 → 대비 → 채도)
      c = pow(max(c, vec3(0)), vec3(u.uGamma));
      c = clamp(u.uPivot.add(c.sub(u.uPivot).mul(u.uContrast)), 0, 1);
      c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, u.uSat);
      // 센서 노이즈 (렌즈 단계와 같이)
      const l = dot(c, vec3(0.299, 0.587, 0.114));
      c = c.add(hash(p.mul(u.uRes)).sub(0.5).mul(u.uNoise.mul(u.uLens)).mul(float(0.6).add(l.sqrt().mul(0.8))));
      return vec4(c, 1);
    })();
  }

  dispose() { this.lutTex.dispose(); }
}
