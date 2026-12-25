// 실내 매핑 (interior mapping): 가게·사무실 유리 뒤에 가짜 깊이의 방 — 유리 면 사각 하나로 (상자 기하 없이)
//  시선을 방 공간으로 바꿔 뒷벽·옆벽·바닥·천장 중 먼저 맞는 면을 찾고, 그 면을 저장소의 Poly Haven(CC0) PBR 텍스처로 칠함 (미터 단위 타일)
//  필요한 정점 속성 (건물 세션이 유리 사각마다):
//    uv (0..1: u = 가로, v = 위로), aSeed, aBay (vec3: 폭 m, 높이 m, 깊이 m), normal (밖으로) — u 방향은 화면 미분으로 구함
//  aSeed = 업종 + 씨앗: 정수부 = 업종 (0 일반·옛 칸, 1 소매·편의점, 2 음식점·카페, 3 병원·약국 대기실, 4 설비·불 꺼짐, 5 사무실),
//    소수부 = 칸 씨앗 (벽·바닥 재질, 조명 세기). 업종은 건물 세션이 간판/POI·로드뷰로 정해 넣음 (지어내지 않음; 0 이면 가구 없음)
//  가구 = 업종별 줄 (진열대, 탁자+의자, 카운터, 책상+모니터, 대기 의자): 유리와 나란한 카드 + 위판(탁자·카운터 윗면) 의 시차 교차.
//    색은 물리 알베도 상수 (텍스처 없음). 천장 = 매입등 격자 / 원형 다운라이트 (자체 발광).
//  폰 비용: 가구 줄 최대 3 × (카드 1 + 위판 1) 교차 + 해시 몇 번 — 분기 많은 fragment. INTERIOR_FULL 을 끄면 (setInteriorQuality(false))
//    가구 없이 방 상자 + 천장등만 (2026-12-11 이전과 같은 비용 + 천장등 격자 몇 ALU). 텍스처 8장 (Poly Haven 1k diff: 실내 마감 6장은 2026-12-11 받음)
//  쓰는 법: setReplicaInterior(() => interiorMaterial())  — 모든 칸이 한 재질 (업종·씨앗은 속성)
import * as THREE from 'three';

const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();
function t(dir: string) {
  let x = cache.get(dir);
  if (!x) { x = loader.load(`/textures/pbr/${dir}/diff.jpg`); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 4; cache.set(dir, x); }
  return x;
}

let shared: THREE.MeshBasicMaterial | null = null;
let full = true;
/** 실내 밝기 (바깥 노출과의 비): 낮 가게 안은 바깥보다 어두움 — Photoreal 이 노출에 맞춰 바꿀 수 있음.
 *  lamp = 천장등 발광 세기 (실내 밝기에 곱함) */
//  낮 값 (2026-12-11 검수): 7IJb 같은 자리 사진의 상가 유리 휘도 0.010 (광장보다 ≈3.3 EV 어두움)에 맞춤 — 반사가 실내를 이기게. 밤에는 Photoreal 이 올려도 됨
export const INTERIOR = { light: { value: 0.13 }, lamp: { value: 2.6 } };

/** 폰 단계: false = 가구 줄 끔 (방 상자 + 천장등만) */
export function setInteriorQuality(fullQuality: boolean) {
  if (full === fullQuality) return;
  full = fullQuality;
  if (shared) { if (full) (shared as any).defines = { INTERIOR_FULL: '' }; else (shared as any).defines = {}; shared.needsUpdate = true; }
}

const ROOM = /* glsl */ `
  uniform sampler2D tW0; uniform sampler2D tW1; uniform sampler2D tW2; uniform sampler2D tW3; uniform sampler2D tF0; uniform sampler2D tF1; uniform sampler2D tF2; uniform sampler2D tC;
  uniform float uLight; uniform float uLamp;
  varying float vSeed; varying vec3 vBay; varying vec3 vWP; varying vec3 vN; varying vec2 vIUv;
  float iHash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
  // 실내 마감만 (바깥 재질이 새지 않게 이 셰이더 안에서 고정): tW0 칠한 석고, tW1 흰 석고, tW2 오크 무늬목 패널, tW3 흰 타일; tF0 실내 타일, tF1 강마루, tF2 회색 큰 타일
  vec3 prWall( vec2 m, float sd, float kind ) {
    float s = fract( sd * 3.17 );
    if ( kind > 1.5 && kind < 2.5 ) return s < 0.5 ? texture2D( tW2, m * 0.5 ).rgb : texture2D( tW0, m * 0.5 ).rgb;          // 음식점: 목재 패널 / 칠
    if ( kind > 2.5 && kind < 3.5 ) return s < 0.4 ? texture2D( tW3, m * 0.5 ).rgb : texture2D( tW1, m * 0.5 ).rgb;          // 병원·약국: 흰 타일 / 흰 석고
    return s < 0.5 ? texture2D( tW0, m * 0.5 ).rgb : texture2D( tW1, m * 0.5 ).rgb;                                          // 소매·사무·일반: 칠한 석고
  }
  vec3 prFloor( vec2 m, float sd, float kind ) {
    if ( kind > 1.5 && kind < 2.5 || kind > 4.5 ) return texture2D( tF1, m * 0.5 ).rgb;                                       // 음식점·사무실: 강마루
    if ( kind > 0.5 && kind < 3.5 ) return texture2D( tF0, m * 0.5 ).rgb;                                                     // 소매·병원: 실내 타일
    return fract( sd * 7.31 ) < 0.5 ? texture2D( tF2, m * 0.5 ).rgb : texture2D( tF0, m * 0.5 ).rgb;
  }
  // 천장등: 1·3·5 = 매입 사각등 격자 (1.8 m), 2 = 원형 다운라이트 (1.5 m, 따뜻함), 0 = 옛 칸 (사각등 2.4 m)
  vec3 lamp( vec2 c, float kind ) {
    if ( kind > 3.5 && kind < 4.5 ) return vec3( 0.0 );
    if ( kind > 1.5 && kind < 2.5 ) { float d = length( fract( c / 1.5 ) - 0.5 ); return d < 0.07 ? vec3( 1.0, 0.86, 0.68 ) : vec3( 0.0 ); }
    float p = kind < 0.5 ? 2.4 : 1.8; vec2 q = abs( fract( c / p ) - 0.5 );
    return ( q.x < 0.17 && q.y < 0.17 ) ? vec3( 1.0, 0.98, 0.94 ) : vec3( 0.0 );
  }
#ifdef INTERIOR_FULL
  // 가구 줄 종류: 1 진열대, 2 탁자+의자, 3 카운터, 4 책상+모니터+의자, 5 대기 의자
  // 앞 카드 (x, y: 줄 안 좌표 m) → rgb + 맞음(a)
  vec4 rowCard( float rt, float x, float y, float W, float kind ) {
    if ( rt < 1.5 ) {                                    // 진열대: 2.7 m 마다 2.3 m 선반, 높이 1.75, 상품 띠
      float f = fract( x / 2.7 ); if ( f > 0.85 || y > 1.75 ) return vec4( 0.0 );
      float row = floor( y / 0.42 ), fy = fract( y / 0.42 );
      if ( fy < 0.16 || y < 0.12 ) return vec4( 0.80, 0.80, 0.78, 1.0 );           // 선반 판·받침 (흰 금속)
      float h = iHash( vec2( floor( x / 0.22 ), row + kind * 7.0 ) );
      vec3 pc = h < 0.25 ? vec3( 0.62, 0.12, 0.10 ) : h < 0.45 ? vec3( 0.85, 0.72, 0.20 ) : h < 0.6 ? vec3( 0.15, 0.32, 0.55 ) : h < 0.75 ? vec3( 0.82, 0.80, 0.74 ) : h < 0.88 ? vec3( 0.20, 0.45, 0.22 ) : vec3( 0.30, 0.28, 0.26 );
      return vec4( pc * ( 0.7 + 0.3 * fy ), 1.0 );
    }
    if ( rt < 2.5 ) {                                    // 탁자 0.85 m (1.7 m 마다) + 의자
      float f = fract( x / 1.7 );
      if ( f < 0.5 ) { if ( y > 0.70 && y < 0.76 ) return vec4( 0.42, 0.30, 0.20, 1.0 ); if ( y < 0.70 && abs( f - 0.25 ) < 0.025 ) return vec4( 0.12, 0.12, 0.12, 1.0 ); return vec4( 0.0 ); }
      if ( f > 0.56 && f < 0.82 && ( ( y > 0.42 && y < 0.47 ) || ( f > 0.76 && y < 0.92 ) || ( y < 0.42 && ( f < 0.58 || f > 0.8 ) ) ) ) return vec4( 0.16, 0.14, 0.13, 1.0 );
      return vec4( 0.0 );
    }
    if ( rt < 3.5 ) {                                    // 카운터 (높이 1.05): 업종별 색, 걸레받이
      if ( y > 1.05 ) return vec4( 0.0 );
      vec3 c = kind > 1.5 && kind < 2.5 ? vec3( 0.30, 0.22, 0.16 ) : kind > 2.5 && kind < 3.5 ? vec3( 0.86, 0.85, 0.82 ) : vec3( 0.78, 0.77, 0.74 );
      return vec4( y < 0.1 ? c * 0.35 : y > 0.98 ? c * 1.08 : c, 1.0 );
    }
    if ( rt < 4.5 ) {                                    // 책상 1.6 m 마다: 앞 가림판, 모니터, 의자 등받이
      float f = fract( x / 1.6 );
      if ( f > 0.3 && f < 0.56 && y > 0.82 && y < 1.22 ) return vec4( 0.05, 0.05, 0.06, 1.0 );
      if ( f > 0.6 && f < 0.76 && y > 0.48 && y < 1.08 ) return vec4( 0.10, 0.10, 0.11, 1.0 );
      if ( f < 0.9 && y > 0.30 && y < 0.76 ) return vec4( 0.66, 0.64, 0.60, 1.0 );
      return vec4( 0.0 );
    }
    float f = fract( x / 0.58 );                         // 대기 의자 (병원·약국)
    if ( f < 0.86 && ( ( y > 0.42 && y < 0.48 ) || ( y > 0.48 && y < 0.86 && f > 0.1 && f < 0.76 ) || ( y < 0.42 && ( f < 0.06 || f > 0.8 ) ) ) ) return vec4( 0.30, 0.38, 0.48, 1.0 );
    return vec4( 0.0 );
  }
  // 윗면 (탁자·카운터·책상): 높이, 줄 깊이
  vec2 rowTop( float rt ) { return rt > 1.5 && rt < 2.5 ? vec2( 0.76, 0.85 ) : rt > 2.5 && rt < 3.5 ? vec2( 1.05, 0.6 ) : rt > 3.5 && rt < 4.5 ? vec2( 0.76, 0.8 ) : vec2( -1.0, 0.0 ); }
  bool rowX( float rt, float x, float W ) {
    if ( rt > 1.5 && rt < 2.5 ) return fract( x / 1.7 ) < 0.5;
    if ( rt > 3.5 && rt < 4.5 ) return fract( x / 1.6 ) < 0.9;
    return true;
  }
  // 업종별 줄 (깊이 m, 종류, x 범위 비율)
  void rowsOf( float kind, float D, out vec3 r0, out vec3 r1, out vec3 r2 ) {
    r0 = vec3( 0.0 ); r1 = vec3( 0.0 ); r2 = vec3( 0.0 );
    if ( kind < 1.5 ) { r0 = vec3( 0.9, 3.0, 0.62 ); r1 = vec3( 2.0, 1.0, 0.0 ); r2 = vec3( 3.4, 1.0, 0.0 ); }        // 소매: 계산대(오른쪽) + 진열대 2줄
    else if ( kind < 2.5 ) { r0 = vec3( 1.1, 2.0, 0.0 ); r1 = vec3( 2.4, 2.0, 0.0 ); r2 = vec3( D - 0.7, 3.0, 0.0 ); } // 음식점: 탁자 2줄 + 안쪽 카운터
    else if ( kind < 3.5 ) { r0 = vec3( 1.0, 5.0, 0.0 ); r1 = vec3( 2.3, 3.0, 0.25 ); r2 = vec3( D - 0.35, 1.0, 0.55 ); } // 병원·약국: 대기 의자, 접수대, 안쪽 장
    else if ( kind > 4.5 ) { r0 = vec3( 1.3, 4.0, 0.0 ); r1 = vec3( 3.0, 4.0, 0.0 ); }                                // 사무실: 책상 2줄
  }
  // 한 줄 교차: 맞으면 t 갱신·색 반환
  void rowHit( vec3 rw, float kind, vec3 o, vec3 r, vec3 bx, inout float th, inout vec3 col, inout float lit ) {
    if ( rw.y < 0.5 || rw.x > bx.z - 0.25 || rw.x < 0.3 ) return;
    vec2 tp = rowTop( rw.y ); float zf = rw.x - ( tp.x > 0.0 ? tp.y * 0.5 : 0.0 );
    float x0 = rw.z * bx.x, x1 = ( rw.z > 0.0 && rw.y > 2.5 && rw.y < 3.5 && kind > 2.5 ? ( rw.z + 0.5 ) : 1.0 ) * bx.x;
    float tc = zf / max( r.z, 1e-5 );
    if ( tc < th ) {
      vec3 p = o + r * tc;
      if ( p.x > x0 && p.x < x1 && p.y > 0.0 ) { vec4 c = rowCard( rw.y, p.x - x0, p.y, bx.x, kind ); if ( c.a > 0.5 ) { th = tc; col = c.rgb; lit = mix( 0.55, 0.95, p.y / 1.8 ); } }
    }
    if ( tp.x > 0.0 && r.y < 0.0 && o.y > tp.x ) {                      // 윗면 (내려다볼 때)
      float tt = ( tp.x - o.y ) / r.y;
      if ( tt < th ) {
        vec3 p = o + r * tt;
        if ( abs( p.z - rw.x ) < tp.y * 0.5 && p.x > x0 && p.x < x1 && rowX( rw.y, p.x - x0, bx.x ) ) {
          th = tt; lit = 1.0;
          col = rw.y < 2.5 ? vec3( 0.46, 0.33, 0.22 ) : rw.y < 3.5 ? ( kind > 1.5 && kind < 2.5 ? vec3( 0.34, 0.25, 0.18 ) : vec3( 0.90, 0.89, 0.86 ) ) : vec3( 0.74, 0.72, 0.68 );
        }
      }
    }
  }
#endif
`;

export function interiorMaterial() {
  if (shared) return shared;
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.FrontSide, toneMapped: true });
  if (full) (m as any).defines = { INTERIOR_FULL: '' };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      tW0: { value: t('painted_plaster_wall') }, tW1: { value: t('white_plaster_02') }, tW2: { value: t('oak_veneer_01') }, tW3: { value: t('long_white_tiles') },
      tF0: { value: t('interior_tiles') }, tF1: { value: t('laminate_floor_02') }, tF2: { value: t('large_grey_tiles') }, tC: { value: t('painted_plaster_wall') },
      uLight: INTERIOR.light, uLamp: INTERIOR.lamp,
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSeed; attribute vec3 aBay;\nvarying float vSeed; varying vec3 vBay; varying vec3 vWP; varying vec3 vN; varying vec2 vIUv;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSeed = aSeed; vBay = aBay; vIUv = uv;
        vWP = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
        vN = normalize( mat3( modelMatrix ) * normal );`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + ROOM)
      .replace('#include <map_fragment>', `
        float kind = floor( vSeed ), sd = fract( vSeed );
        // u 방향 = 화면 미분으로 (월드 위치·uv 의 기울기): 정점 속성 없이
        vec3 dp1 = dFdx( vWP ), dp2 = dFdy( vWP ); vec2 du1 = dFdx( vIUv ), du2 = dFdy( vIUv );
        float det = du1.x * du2.y - du2.x * du1.y;
        vec3 vU = normalize( ( dp1 * du2.y - dp2 * du1.y ) * sign( det ) );
        vec3 V = normalize( vWP - cameraPosition );
        vec3 Vv = normalize( ( dp2 * du1.x - dp1 * du2.x ) * sign( det ) );   // 위 = uv 의 v 방향 (면 감김과 무관)
        vec3 r = vec3( dot( V, vU ), dot( V, Vv ), -dot( V, vN ) );   // 방 공간: x 오른쪽, y 위, z 안쪽
        vec3 o = vec3( vIUv.x * vBay.x, vIUv.y * vBay.y, 0.0 );
        vec3 bx = vec3( vBay.x, vBay.y, max( vBay.z, 0.5 ) );
        vec3 tt = vec3( r.x > 0.0 ? ( bx.x - o.x ) / r.x : -o.x / min( r.x, -1e-5 ),
                        r.y > 0.0 ? ( bx.y - o.y ) / r.y : -o.y / min( r.y, -1e-5 ),
                        ( bx.z - o.z ) / max( r.z, 1e-5 ) );
        float th = min( min( tt.x, tt.y ), tt.z );
        vec3 h = o + r * th;
        vec3 col; float lit; vec3 emit = vec3( 0.0 );
        if ( th == tt.z ) { col = prWall( h.xy, sd, kind ); lit = 0.8; }                                     // 뒷벽
        else if ( th == tt.x ) { col = prWall( h.zy, sd, kind ) * 0.9; lit = 0.72; }                         // 옆벽
        else if ( r.y < 0.0 ) { col = prFloor( h.xz, sd, kind ); lit = 0.75; }                               // 바닥
        else {                                                                                        // 천장: 흰 칠 (2) / 텍스 격자 0.6 m (그 밖) + 등
          vec2 q = abs( fract( h.xz / 0.6 ) - 0.5 );
          float bar = ( kind > 1.5 && kind < 2.5 ) ? 0.0 : step( 0.47, max( q.x, q.y ) );
          col = mix( vec3( 0.80, 0.80, 0.78 ), vec3( 0.55, 0.55, 0.54 ), bar ) * ( 0.96 + 0.04 * texture2D( tC, h.xz * 0.5 ).r ); lit = 0.62; emit = lamp( h.xz, kind ); }
        float g = mix( 0.8, 1.0, h.y / bx.y ) * mix( 1.0, 0.72, h.z / bx.z );                         // 안쪽이 조금 어두움
#ifdef INTERIOR_FULL
        if ( kind > 0.5 && kind < 4.5 || kind > 4.5 ) {
          vec3 r0, r1, r2; rowsOf( kind, bx.z, r0, r1, r2 );
          float th0 = th;
          rowHit( r0, kind, o, r, bx, th, col, lit ); rowHit( r1, kind, o, r, bx, th, col, lit ); rowHit( r2, kind, o, r, bx, th, col, lit );
          if ( th < th0 ) { emit = vec3( 0.0 ); h = o + r * th; g = mix( 1.0, 0.75, h.z / bx.z ); }
        }
#endif
        // 칸마다 조명 세기 (불 꺼진 칸도), 설비(4)는 어둠
        float on = kind > 3.5 && kind < 4.5 ? 0.12 : fract( sd * 13.7 ) < 0.12 ? 0.25 : 0.8 + 0.35 * fract( sd * 5.3 );
        diffuseColor.rgb = ( col * lit * g + emit * uLamp ) * on * uLight;
      `);
  };
  m.customProgramCacheKey = () => 'interiorMap3' + (full ? 'F' : 'L');
  shared = m;
  return m;
}
