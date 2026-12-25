// 표면 실감 도구 (다른 세션이 자기 파일에서 부름) — 설명: side-session-notes/…/render-toolkit.md
//  1. roundEdges(mat, half, r)   상자(BoxGeometry) 모서리를 셰이더에서 둥글게 (법선만 휨, 기하 그대로) — CG 칼날 모서리 없애기
//  2. roundedBox(w,h,d,r)        진짜 둥근 상자 기하 (three RoundedBoxGeometry)
//  3. stripes(mat, opts)         빗금 띠 (노랑/검정 안전 표시, 파랑/흰 기둥 띠): 표준 표시 무늬를 위치로 그림 (텍스처 없음)
//  4. variation(mat, opts)       물체마다·자리마다 색·거칠기 흔들림 (Poly Haven 텍스처의 큰 무늬를 가림 마스크로)
//  5. detailNormal(mat, opts)    가까이서 보이는 잔 요철 (Poly Haven 노멀을 작게 한 번 더, UDN 섞기)
//  6. crashCushion(...)          지하차도 분기점 노란 플라스틱 충격흡수대 (사진 23번 104·149°, 11번 000·060°)
//  모든 고리는 원래 onBeforeCompile 뒤에 이어 붙고, customProgramCacheKey 에 이름을 더함
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

type Std = THREE.MeshStandardMaterial;
function chain(m: Std, key: string, f: (sh: THREE.WebGLProgramParametersWithUniforms) => void) {
  const prev = m.onBeforeCompile, pk = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); f(sh); };
  m.customProgramCacheKey = () => `${pk.call(m)}|${key}`;
  return m;
}
/** 꼭짓점 셰이더에 물체 공간 위치·월드 위치 varying 추가 (여러 고리가 같이 써도 한 번만) */
function needPos(sh: THREE.WebGLProgramParametersWithUniforms) {
  if (sh.vertexShader.includes('vSfObj')) return;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSfObj; varying vec3 vSfW; varying vec3 vSfObjN; varying mat3 vSfNM;')
    .replace('#include <project_vertex>', `#include <project_vertex>
    vSfObj = transformed; vSfObjN = objectNormal; vSfNM = normalMatrix;
    #ifdef USE_INSTANCING
      vSfNM = normalMatrix * mat3( instanceMatrix );
    #endif
    { vec4 sw = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        sw = instanceMatrix * sw;
      #endif
      vSfW = ( modelMatrix * sw ).xyz; }`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSfObj; varying vec3 vSfW; varying vec3 vSfObjN; varying mat3 vSfNM;');
}

/**
 * 상자 모서리 둥글리기 (셰이더): half = 상자 반 크기(물체 공간, m), r = 둥근 반경(m).
 * 모서리 r 안에서 법선을 바깥쪽으로 눕혀 빛이 둥근 모서리처럼 맺힘 (하이라이트·그늘 테). 기하·그림자는 그대로.
 */
export function roundEdges(m: Std, half: THREE.Vector3Like, r = 0.02) {
  const h = new THREE.Vector3(half.x, half.y, half.z);
  return chain(m, `round${h.x.toFixed(3)},${h.y.toFixed(3)},${h.z.toFixed(3)},${r}`, (sh) => {
    needPos(sh);
    sh.uniforms.uSfHalf = { value: h }; sh.uniforms.uSfR = { value: r };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSfHalf; uniform float uSfR;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 q = abs( vSfObj ) - ( uSfHalf - uSfR );       // 모서리 원기둥 안쪽이면 +
        vec3 fn = abs( vSfObjN );
        vec3 bend = vec3( 0.0 );
        for ( int i = 0; i < 3; i ++ ) {
          if ( fn[ i ] > 0.5 ) continue;                     // 이 면의 축은 빼고
          float t = clamp( q[ i ] / uSfR, 0.0, 1.0 );
          bend[ i ] = sign( vSfObj[ i ] ) * t;
        }
        if ( dot( bend, bend ) > 0.0 ) {
          vec3 nObj = normalize( vSfObjN * ( 1.0 - 0.5 * length( bend ) ) + bend );
          vec3 nView = normalize( vSfNM * nObj );
          normal = normalize( normal + ( nView - normalize( vSfNM * vSfObjN ) ) );
        }
      }`);
  });
}

export function roundedBox(w: number, h: number, d: number, r = 0.03, seg = 2) { return new RoundedBoxGeometry(w, h, d, seg, r); }

/**
 * 빗금 띠 (안전 표시): a/b 두 색이 width(m) 간격으로, 기울기 slope (1 = 45°).
 * space 'world' = 월드 위치 (이어진 벽·연석), 'object' = 물체 위치 (기둥마다 같은 무늬).
 * 낡음: wear 0~1 — 무늬 경계를 살짝 흔들고(번짐) 칠이 바랜 곳을 바탕색 쪽으로.
 */
export function stripes(m: Std, o: { a: THREE.ColorRepresentation; b: THREE.ColorRepresentation; width?: number; slope?: number; space?: 'world' | 'object'; wear?: number; yMin?: number; yMax?: number }) {
  const A = new THREE.Color(o.a), B = new THREE.Color(o.b), w = o.width ?? 0.2, sl = o.slope ?? 1, wear = o.wear ?? 0.25;
  const P = o.space === 'object' ? 'vSfObj' : 'vSfW';
  return chain(m, `stripes${A.getHexString()}${B.getHexString()}${w}${sl}${P}${wear}${o.yMin ?? ''}${o.yMax ?? ''}`, (sh) => {
    needPos(sh);
    Object.assign(sh.uniforms, { uStA: { value: A }, uStB: { value: B }, uStW: { value: w }, uStS: { value: sl }, uStWear: { value: wear }, uStY: { value: new THREE.Vector2(o.yMin ?? -1e9, o.yMax ?? 1e9) } });
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uStA; uniform vec3 uStB; uniform float uStW; uniform float uStS; uniform float uStWear; uniform vec2 uStY;\nfloat stH( vec3 p ){ return fract( sin( dot( floor( p * 7.0 ), vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 ); }')
      .replace('#include <map_fragment>', `#include <map_fragment>
      if ( ${P}.y >= uStY.x && ${P}.y <= uStY.y ) {
        vec3 p = ${P};
        float s = ( p.x + p.z ) + p.y * uStS;
        float j = ( stH( p ) - 0.5 ) * 0.015 * uStWear;
        float t = step( 0.5, fract( ( s + j ) / ( 2.0 * uStW ) ) );
        vec3 c = mix( uStA, uStB, t );
        float tex = dot( diffuseColor.rgb, vec3( 0.333 ) );
        diffuseColor.rgb = c * mix( 1.0, tex / 0.55, 0.35 + 0.3 * uStWear );
      }`);
  });
}

/**
 * 물체마다·자리마다 흔들림: hue/value 를 큰 무늬로 (같은 재질의 물체들이 복사본처럼 보이지 않게)
 * noise: 쓸 흑백 텍스처 (보통 Poly Haven 거칠기 지도 — 이미 받은 것), scale = 무늬 크기(m)
 */
export function variation(m: Std, o: { noise: THREE.Texture; scale?: number; value?: number; rough?: number; hue?: number }) {
  const sc = o.scale ?? 6, val = o.value ?? 0.12, ro = o.rough ?? 0.1, hue = o.hue ?? 0.02;
  return chain(m, `var${sc}${val}${ro}${hue}`, (sh) => {
    needPos(sh);
    Object.assign(sh.uniforms, { uVarTex: { value: o.noise }, uVar: { value: new THREE.Vector4(1 / sc, val, ro, hue) } });
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uVarTex; uniform vec4 uVar;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      float varN = texture2D( uVarTex, vSfW.xz * uVar.x + vSfW.y * 0.05 * uVar.x ).r * 0.6 + texture2D( uVarTex, vSfW.zx * uVar.x * 0.37 + 0.31 ).r * 0.4 - 0.5;
      diffuseColor.rgb *= 1.0 + varN * 2.0 * uVar.y;
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.0 + uVar.w, 1.0, 1.0 - uVar.w ), clamp( varN * 4.0, -1.0, 1.0 ) );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp( roughnessFactor + varN * 2.0 * uVar.z, 0.04, 1.0 );`);
  });
}

/** 잔 요철: 노멀 텍스처를 tile(m) 크기로 한 번 더 (원래 노멀과 UDN 섞기) */
export function detailNormal(m: Std, o: { normal: THREE.Texture; tile?: number; strength?: number }) {
  const tile = o.tile ?? 0.35, st = o.strength ?? 0.5;
  return chain(m, `detN${tile}${st}`, (sh) => {
    needPos(sh);
    Object.assign(sh.uniforms, { uDetN: { value: o.normal }, uDetP: { value: new THREE.Vector2(1 / tile, st) } });
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uDetN; uniform vec2 uDetP;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 an = abs( vSfObjN );
        vec2 q = an.y > 0.7 ? vSfW.xz : ( an.x > an.z ? vSfW.zy : vSfW.xy );
        vec3 d = texture2D( uDetN, q * uDetP.x ).xyz * 2.0 - 1.0;
        // 화면 공간 접선 틀 (미분)
        vec3 dp1 = dFdx( - vViewPosition ), dp2 = dFdy( - vViewPosition );
        vec2 du1 = dFdx( q ), du2 = dFdy( q );
        vec3 T = normalize( dp1 * du2.y - dp2 * du1.y ), Bv = normalize( cross( normal, T ) );
        T = cross( Bv, normal );
        normal = normalize( normal + ( T * d.x + Bv * d.y ) * uDetP.y );
      }`);
  });
}

// ── 충격흡수대 (노란 플라스틱 모듈, 사진 23번 104·149°): 둥근 모서리 상자 모듈들 + 가로 갈빗대 3줄 + 세로 이음,
//    앞(차 오는 쪽) 끝은 둥글고 검정·노랑 빗금 작은 판. 노랑 = 햇빛에 바랜 플라스틱 (#d9a91a 쯤, 사진 23번 104° 밝은 면 222,176,30)
export function crashCushion(o: { length?: number; width?: number; height?: number; modules?: number; plastic?: Std; dark?: Std } = {}) {
  const L = o.length ?? 2.6, Wd = o.width ?? 0.8, H = o.height ?? 0.8, n = o.modules ?? 3;
  const g = new THREE.Group(); g.name = 'crashCushion';
  const plastic = o.plastic ?? new THREE.MeshPhysicalMaterial({ color: '#e3a600', roughness: 0.5, metalness: 0, clearcoat: 0.2, clearcoatRoughness: 0.55 });
  const dark = o.dark ?? new THREE.MeshStandardMaterial({ color: '#1c1b19', roughness: 0.7 });
  const mL = L / n;
  // 몸통: 이어진 긴 둥근 상자 (사진: 모듈 이음은 얕은 홈만 보임)
  const body = new THREE.Mesh(roundedBox(L, H, Wd, 0.1, 4), plastic); body.position.set(0, H / 2, 0); g.add(body);
  // 가로 갈빗대 3줄: 양옆 전체 길이 (끝 0.15 m 남기고), 0.04 튀어나옴
  for (const y of [0.27, 0.49, 0.71]) for (const s of [1, -1]) {
    const rib = new THREE.Mesh(roundedBox(L - 0.3, 0.075, 0.06, 0.025, 2), plastic);
    rib.position.set(0, H * y, s * (Wd / 2 + 0.01)); g.add(rib);
  }
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + mL * (i + 0.5);
    // 세로 이음 판 (모듈 가운데, 갈빗대를 가로지름)
    for (const s of [1, -1]) { const v = new THREE.Mesh(roundedBox(0.09, H * 0.58, 0.05, 0.02, 2), plastic); v.position.set(x, H * 0.49, s * (Wd / 2 + 0.03)); g.add(v); }
    // 모듈 사이: 얕은 검은 홈 + 고정 핀
    if (i > 0) {
      const xs = -L / 2 + mL * i;
      for (const s of [1, -1]) {
        const seam = new THREE.Mesh(new THREE.BoxGeometry(0.012, H * 0.86, 0.004), dark); seam.position.set(xs, H * 0.5, s * (Wd / 2 + 0.001)); g.add(seam);
        for (const y of [0.38, 0.6]) { const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 8), dark); pin.rotation.x = Math.PI / 2; pin.position.set(xs, H * y, s * (Wd / 2 + 0.03)); g.add(pin); }
      }
    }
  }
  // 앞 끝 빗금 판 (검정·노랑, 차 오는 쪽 = -x 끝)
  const plate = stripes(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }), { a: '#e0b21c', b: '#151515', width: 0.07, slope: 1, space: 'object', wear: 0.4 });
  const pl = new THREE.Mesh(new THREE.BoxGeometry(0.02, H * 0.6, Wd * 0.5), plate); pl.position.set(-L / 2 - 0.012, H * 0.5, 0); g.add(pl);
  g.traverse((x) => { if ((x as THREE.Mesh).isMesh) { x.castShadow = true; x.receiveShadow = true; } });
  return g;
}
