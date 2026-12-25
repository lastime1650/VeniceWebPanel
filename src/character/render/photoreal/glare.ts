// 빛번짐 (glare / bloom, 실사 경로) — 렌더 세션 2026-12-10, 사용자 기능 1 "터널 입구와 조명 주위가 실제 카메라처럼 번지게"
//  실제 렌즈·센서는 들어온 빛의 몇 % 를 넓게 흩음 (렌즈 면 반사·먼지·회절): 밝은 곳(터널 입구 하늘, 등) 둘레의 어두운 곳에 빛이 번짐.
//  에너지 보존: 문턱 없이 HDR 그림 전체를 넓게 흐린 것(blur)과 섞음 out = (1 − k)·src + k·blur → 그림 전체의 빛 총량은 그대로 (더하기 bloom 처럼 밝아지지 않음).
//  흐림 = 밉 피라미드 (반 → 1/64 해상도 6 단): 내리기 13 탭 (Jimenez 2014, 첫 단은 Karis 평균으로 작은 반짝임 억제), 올리기 3×3 텐트 + 볼록 섞기
//   mip_i ← (1 − r)·mip_i + r·up(mip_{i+1}) → 여러 반경 흐림의 가중 평균 (가중치 합 1). 톤 매핑·노출 앞(선형 HDR)이라 노출과 무관하게 같은 비율.
//  비용: 반 해상도부터라 ~0.5–1 ms (데스크탑 1605×702). 폰 칸(L5+)은 끔.
//  렌즈 효과 (기능 3, 같은 날): 화면 공간 고스트·헤일로 (Chapman 2013 식). 화면에 보이는 아주 밝은 빛(노출 뒤 흰색의 thr 배 넘는 것: 등·해)만 →
//   가려진 빛은 화면에 없으니 고스트도 없음 (가림 시험이 저절로). 흐린 하늘(≈ 흰색)은 문턱 아래라 안 생김. 고스트 = 화면 가운데를 지나 뒤집힌 자리의
//   부드러운 밝은 점 (렌즈 면 반사, 코팅 색), 헤일로 = 가운데 둘레 고리 + 색수차. 은은하게 (flare 0.25), 켜고 끄기: Photoreal.flare (0 = 끔), 주소 ?flare=0
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;
const DOWN = `
uniform sampler2D tSrc; uniform vec2 texel; uniform float karis; varying vec2 vUv;
vec3 s( vec2 o ) { return texture2D( tSrc, vUv + o * texel ).rgb; }
float w( vec3 c ) { return 1.0 / ( 1.0 + dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ); }
void main() {
  vec3 a = s( vec2( -2.0, 2.0 ) ), b = s( vec2( 0.0, 2.0 ) ), c = s( vec2( 2.0, 2.0 ) );
  vec3 d = s( vec2( -2.0, 0.0 ) ), e = s( vec2( 0.0, 0.0 ) ), f = s( vec2( 2.0, 0.0 ) );
  vec3 g = s( vec2( -2.0, -2.0 ) ), h = s( vec2( 0.0, -2.0 ) ), i = s( vec2( 2.0, -2.0 ) );
  vec3 j = s( vec2( -1.0, 1.0 ) ), k = s( vec2( 1.0, 1.0 ) ), l = s( vec2( -1.0, -1.0 ) ), m = s( vec2( 1.0, -1.0 ) );
  vec3 o;
  if ( karis > 0.5 ) {
    // 무리마다 Karis 평균 (밝은 화소 하나가 번짐을 지배하지 않게)
    vec3 g0 = ( j + k + l + m ) * 0.25, g1 = ( a + b + d + e ) * 0.25, g2 = ( b + c + e + f ) * 0.25, g3 = ( d + e + g + h ) * 0.25, g4 = ( e + f + h + i ) * 0.25;
    float w0 = w( g0 ) * 0.5, w1 = w( g1 ) * 0.125, w2 = w( g2 ) * 0.125, w3 = w( g3 ) * 0.125, w4 = w( g4 ) * 0.125;
    o = ( g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4 ) / max( 1e-6, w0 + w1 + w2 + w3 + w4 );
  } else {
    o = e * 0.125 + ( a + c + g + i ) * 0.03125 + ( b + d + f + h ) * 0.0625 + ( j + k + l + m ) * 0.125;
  }
  gl_FragColor = vec4( max( o, vec3( 0.0 ) ), 1.0 );
}`;
const UP = `
uniform sampler2D tSrc; uniform vec2 texel; uniform float r; varying vec2 vUv;
vec3 s( vec2 o ) { return texture2D( tSrc, vUv + o * texel ).rgb; }
void main() {
  vec3 o = s( vec2( 0.0 ) ) * 4.0 + ( s( vec2( -1.0, 0.0 ) ) + s( vec2( 1.0, 0.0 ) ) + s( vec2( 0.0, -1.0 ) ) + s( vec2( 0.0, 1.0 ) ) ) * 2.0
    + s( vec2( -1.0, -1.0 ) ) + s( vec2( 1.0, -1.0 ) ) + s( vec2( -1.0, 1.0 ) ) + s( vec2( 1.0, 1.0 ) );
  gl_FragColor = vec4( o / 16.0 * r, r );   // 섞기: dst = r·up + (1 − r)·dst (One, OneMinusSrcAlpha)
}`;
const FLARE = `
uniform sampler2D tSrc; uniform float thr; uniform float expo; uniform float aspect; varying vec2 vUv;
vec3 bright( vec2 uv ) {
  vec2 e = smoothstep( 0.0, 0.08, uv ) * smoothstep( 0.0, 0.08, 1.0 - uv );   // 화면 가장자리에서 사라짐
  vec3 c = texture2D( tSrc, clamp( uv, 0.0, 1.0 ) ).rgb * expo; float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  return c * ( max( 0.0, l - thr ) / max( l, 1e-4 ) ) * e.x * e.y;
}
// 2026-12-11 V1 검사: 색 갈라짐(R·G·B 를 따로 밀던 chroma)과 짙은 코팅 색이 무지개 띠 유령 = CG 티 → 한 색, 옅은 코팅 기운만
vec3 chroma( vec2 uv, vec2 d, float s ) { return bright( uv ); }
void main() {
  vec2 uv = vec2( 1.0 ) - vUv;                  // 가운데를 지나 뒤집음
  vec2 gv = ( vec2( 0.5 ) - uv ) * 0.42;        // 고스트 간격
  vec2 dir = normalize( gv + 1e-6 );
  vec3 o = vec3( 0.0 );
  // 고스트 4 개 (렌즈 코팅 색: 초록·보라·호박·청록, 무게는 차츰 작게)
  vec3 tint[ 4 ]; tint[ 0 ] = vec3( 0.55, 1.0, 0.6 ); tint[ 1 ] = vec3( 0.85, 0.55, 1.0 ); tint[ 2 ] = vec3( 1.0, 0.75, 0.4 ); tint[ 3 ] = vec3( 0.45, 0.9, 1.0 );
  for ( int i = 0; i < 4; i ++ ) {
    vec2 q = uv + gv * float( i + 1 );
    float w = pow( max( 0.0, 1.0 - length( ( vec2( 0.5 ) - q ) * vec2( aspect, 1.0 ) ) / 0.9 ), 6.0 );
    o += chroma( q, dir, 0.004 * float( i + 1 ) ) * mix( vec3( 1.0 ), tint[ i ], 0.2 ) * w * ( 0.35 / float( i + 1 ) );
  }
  // 헤일로 (가운데 둘레 고리)
  vec2 hv = dir * 0.45, hq = uv + hv;
  float hw = pow( max( 0.0, 1.0 - length( ( vec2( 0.5 ) - fract( hq ) ) * vec2( aspect, 1.0 ) ) / 0.8 ), 4.0 );
  o += chroma( hq, dir, 0.012 ) * hw * 0.35;
  gl_FragColor = vec4( o / max( expo, 1e-4 ), 1.0 );   // 장면 선형 단위로 되돌림
}`;
const COMP = `
uniform sampler2D tDiffuse; uniform sampler2D tBlur; uniform sampler2D tFlare; uniform float k; uniform float fk; varying vec2 vUv;
void main() {
  vec4 c = texture2D( tDiffuse, vUv );
  vec3 b = texture2D( tBlur, vUv ).rgb;
  vec3 f = fk > 0.0 ? texture2D( tFlare, vUv ).rgb * fk : vec3( 0.0 );
  gl_FragColor = vec4( mix( c.rgb, b, k ) + f, c.a );
}`;

export class GlarePass extends Pass {
  /** 흩어지는 빛의 몫 (0 = 끔). 카메라 렌즈 몇 % */
  strength = 0.04;
  /** 넓은 반경 쪽 무게 (올리기 섞기 r): 클수록 멀리 번짐 */
  radius = 0.7;
  /** 렌즈 효과 세기 (0 = 끔) */
  flare = 0;
  /** 고스트를 만드는 밝기 문턱 (노출 뒤, 흰색 = 1): 1.5 = 터널 등은 넘고 흐린 하늘은 안 넘음 (2026-12-10 A/B) */
  flareThr = 6;   // 2026-12-11 렌더 V1: 1.5 → 6 — 노을·터널처럼 노출이 오른 장면에서 해 받은 면(1.5~3)이 큰 무지개 유령을 만들던 것; 이제 진짜 광원(등·LED·해 반짝임)만
  readonly levels: number;
  private mips: THREE.WebGLRenderTarget[] = [];
  private down = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, karis: { value: 0 } }, vertexShader: VERT, fragmentShader: DOWN, depthTest: false, depthWrite: false });
  private up = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, r: { value: 0.7 } }, vertexShader: VERT, fragmentShader: UP, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  private comp = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, tBlur: { value: null }, tFlare: { value: null }, k: { value: 0.04 }, fk: { value: 0 } }, vertexShader: VERT, fragmentShader: COMP, depthTest: false, depthWrite: false });
  private fmat = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, thr: { value: 4 }, expo: { value: 1 }, aspect: { value: 1 } }, vertexShader: VERT, fragmentShader: FLARE, depthTest: false, depthWrite: false });
  private frt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  private quad = new FullScreenQuad();

  constructor(w: number, h: number, levels = 6) {
    super();
    this.levels = levels;
    for (let i = 0; i < levels; i++) {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
      rt.texture.name = `glare.mip${i}`; rt.texture.generateMipmaps = false;
      this.mips.push(rt);
    }
    this.setSize(w, h);
  }
  setSize(w: number, h: number) {
    for (let i = 0; i < this.levels; i++) this.mips[i].setSize(Math.max(1, Math.round(w / 2 ** (i + 1))), Math.max(1, Math.round(h / 2 ** (i + 1))));
    this.frt.setSize(Math.max(1, Math.round(w / 4)), Math.max(1, Math.round(h / 4)));
  }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const ac = renderer.autoClear; renderer.autoClear = false;
    // 내리기: src → mip0 → … → mip(n−1)
    this.quad.material = this.down;
    let src: THREE.WebGLRenderTarget = readBuffer;
    for (let i = 0; i < this.levels; i++) {
      this.down.uniforms.tSrc.value = src.texture; this.down.uniforms.texel.value.set(1 / src.width, 1 / src.height); this.down.uniforms.karis.value = i === 0 ? 1 : 0;
      renderer.setRenderTarget(this.mips[i]); this.quad.render(renderer); src = this.mips[i];
    }
    // 렌즈 효과: 순수 내림 mip2 (1/8, 부드러움) 에서 → 1/4 해상도 (올리기가 밉을 섞기 전에)
    if (this.flare > 0) {
      const m = this.mips[Math.min(2, this.levels - 1)];
      this.quad.material = this.fmat; this.fmat.uniforms.tSrc.value = m.texture; this.fmat.uniforms.thr.value = this.flareThr;
      this.fmat.uniforms.expo.value = renderer.toneMappingExposure; this.fmat.uniforms.aspect.value = readBuffer.width / Math.max(1, readBuffer.height);
      renderer.setRenderTarget(this.frt); this.quad.render(renderer);
    }
    // 올리기: mip_i ← (1 − r)·mip_i + r·up(mip_{i+1})
    this.quad.material = this.up; this.up.uniforms.r.value = this.radius;
    for (let i = this.levels - 2; i >= 0; i--) {
      const s = this.mips[i + 1];
      this.up.uniforms.tSrc.value = s.texture; this.up.uniforms.texel.value.set(1 / s.width, 1 / s.height);
      renderer.setRenderTarget(this.mips[i]); this.quad.render(renderer);
    }
    // 합치기
    this.quad.material = this.comp;
    this.comp.uniforms.tDiffuse.value = readBuffer.texture; this.comp.uniforms.tBlur.value = this.mips[0].texture; this.comp.uniforms.k.value = this.strength;
    this.comp.uniforms.tFlare.value = this.frt.texture; this.comp.uniforms.fk.value = this.flare;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
    renderer.autoClear = ac;
  }
  dispose() { for (const m of this.mips) m.dispose(); this.frt.dispose(); this.fmat.dispose(); this.down.dispose(); this.up.dispose(); this.comp.dispose(); this.quad.dispose(); }
}
