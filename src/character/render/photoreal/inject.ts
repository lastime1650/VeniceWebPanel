// 실사 렌더 파이프라인: 모든 빛 받는 재질에 공통 셰이더 고리 하나를 끼움 (재질마다 고칠 필요 없이)
//  1) 구운 빛 볼륨 (bakeVolume.ts): 하늘이 보이는 정도(L1) + 되튄 빛 — 지하차도·처마 밑이 열린 하늘빛을 받지 않게
//  2) 굽기 모드 (voxelize.ts): 같은 셰이더로 재질의 바탕색·법선·발광을 얇은 판(slab) 단위로 그려 냄 — 재질별 색 조작(tint·grime 등)이 그대로 들어감
//  설치는 install() 한 번 (maplab 'real' 화풍에서). 설치 전에 컴파일된 재질은 고리가 없음 → 맵을 만들기 전에 부를 것.
import * as THREE from 'three';

/** 모든 재질이 같은 객체를 나눠 씀 (값만 바꾸면 다시 컴파일 없이 반영) */
export const PR = {
  prVolOn: { value: 0 },                 // 0 꺼짐, 1 켜짐
  prVolA: { value: null as THREE.Data3DTexture | null },   // 하늘 보임 k0, k1.xyz (k1 = 0.5+0.5x)
  prVolB: { value: null as THREE.Data3DTexture | null },   // 하늘빛이 되튄 빛 rgb (단위 하늘 1당), a = 등(발광) 되튄 빛
  prVolC: { value: null as THREE.Data3DTexture | null },   // 햇빛이 되튄 빛 rgb (단위 햇빛 1당), a = 해 보임(표면)
  prVolMin: { value: new THREE.Vector3() },
  prVolInv: { value: new THREE.Vector3(1, 1, 1) },        // 1 / 크기
  prVolCell: { value: 1 },
  prVolScale: { value: new THREE.Vector4(1, 1, 1, 1) },   // x 되튐 sky 배율, y sun 배율, z 발광 배율, w 되튐 인코딩 최대값
  prSkyGain: { value: 1 },               // 하늘빛 가림 세기 (0 = 끔, 1 = 그대로)
  prEnvGain: { value: 1 },
  prSpecGain: { value: -1 },             // 간접 반사 배율 (A/B 중): < 0 = prEnvGain 그대로 (현재), ≥ 0 = 이 값 (1 = 물리)
  prTreeTop: { value: 1 },
  prTreeEnv: { value: 1 },               // 나무 조각의 간접광(하늘·환경) 배율 — 수관 속 그늘빛 시험 (A/B #6c)               // 1 = 나무는 제 수관 꼭대기 위에서 하늘 보임 (0 = 예전 +5 m)
  prLampFloor: { value: 0.3 },            // 천장(아래를 보는 면)이 받는 등빛 몫 — 등은 아래를 비춤               // 환경광(하늘·되튐) 배율 — 실사 길에서만 (Photoreal 이 정함): 그늘·흐린 날 하늘빛이 해에 비해 약했음
  prLampCol: { value: new THREE.Color(1, 0.97, 0.6) },
  prLampDCol: { value: new THREE.Color(1, 0.97, 0.6) },   // 직접 등빛 색 (밤 가로등 4000 K LED / A/B 터널 = prLampCol)
  prLampN: { value: 0 },
  prLampR2: { value: 900 },               // 등빛 닿는 거리² (터널 30 m, 밤 가로등 60 m)
  prTreeSigma: { value: 0 },             // 수관 속 하늘빛 투과 σ (1/m, A/B 중) — 0 = 끔                 // 직접 등빛 (A/B 중): 등 수 (0 = 끔)
  prLampP: { value: Array.from({ length: 32 }, () => new THREE.Vector4()) },   // xyz 위치, w 광도(cd) × 장면 단위/lux
   // 터널 등빛: 사진 깊은 터널 벽 31/31/17 (노란 기운)
  // 부드러운 그림자 (PCSS): 해의 겉보기 크기(rad, 연무 낀 날은 해가 번져 큼), 그림자 지도 깊이 범위(m)·한 칸 크기(m)
  prPcss: { value: 0 },
  prTreePcf: { value: 0 },
  prSunSize: { value: 0.02 },
  prShadowScale: { value: new THREE.Vector2(450, 0.0366) },
  // 굽기 모드
  prDebug: { value: 0 },                 // 1 = 하늘 보임 fv 를 흑백으로, 2 = 볼륨 안 무게, 3 = 되튐
  prMode: { value: 0 },                  // 0 보통, 1 바탕색, 2 법선+발광, 3 높이(위에서 가장 높은 면)
  prSlabMin: { value: new THREE.Vector3() },
  prSlabSize: { value: new THREE.Vector3(1, 1, 1) },
  prAxis: { value: 1 },                  // 0 x, 1 y, 2 z — 판을 자르는 축
};

const VERT_DECL = `
varying vec3 vPrW;
#ifdef PR_TREE
  varying float vPrTop; varying float vPrUp; uniform float prCrownTop;
#endif
uniform float prMode; uniform vec3 prSlabMin; uniform vec3 prSlabSize; uniform float prAxis;`;
const VERT_BODY = `
{
  vec4 prw = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
    prw = batchingMatrix * prw;
  #endif
  #ifdef USE_INSTANCING
    prw = instanceMatrix * prw;
  #endif
  prw = modelMatrix * prw;
  vPrW = prw.xyz;
  #ifdef PR_TREE
    // 나무: 하늘 보임을 이 나무 수관 위에서 읽음 — 그루 밑동(인스턴스 원점) + 16 m (가로수 수관 꼭대기 ≈ 8~15 m)
    #ifdef USE_INSTANCING
      vPrTop = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).y + 16.0;
    #else
      vPrTop = ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).y + 16.0;
    #endif
    // 수관 위쪽 잎 두께 (m): 재질의 수관 꼭대기 (crownC.y + crownH.y, 물체 좌표) − 이 정점 높이, 인스턴스 세로 배율 곱함. 수관 정보 없으면 prCrownTop = −1e4 → 0
    #ifdef USE_INSTANCING
      vPrUp = ( prCrownTop - transformed.y ) * length( instanceMatrix[ 1 ].xyz );
    #else
      vPrUp = prCrownTop - transformed.y;
    #endif
  #endif
  if ( prMode > 0.5 && prMode < 3.5 ) {   // 굽기 모드 1~3 = 볼륨 판 투영 (4 = 갈래 그림은 카메라 그대로)
    vec3 q = ( prw.xyz - prSlabMin ) / prSlabSize;
    vec3 c = prAxis < 0.5 ? vec3( q.z, q.y, q.x ) : prAxis < 1.5 ? vec3( q.x, q.z, q.y ) : vec3( q.x, q.y, q.z );
    if ( prMode > 2.5 ) c.z = 1.0 - c.z;   // 높이: 가장 높은 면이 깊이 시험을 이김
    gl_Position = vec4( c.xy * 2.0 - 1.0, c.z * 2.0 - 1.0, 1.0 );
  }
}`;
const FRAG_DECL = `
varying vec3 vPrW;
uniform float prVolOn; uniform highp sampler3D prVolA; uniform highp sampler3D prVolB; uniform highp sampler3D prVolC;
uniform vec3 prVolMin; uniform vec3 prVolInv; uniform float prVolCell; uniform vec4 prVolScale; uniform float prSkyGain; uniform float prEnvGain; uniform float prSpecGain; uniform float prLampFloor; uniform vec3 prLampCol; uniform vec3 prLampDCol;
uniform float prMode; uniform float prDebug; uniform float prId; uniform float prTreeTop; uniform float prTreeEnv; uniform float prLampN; uniform float prLampR2; uniform vec4 prLampP[ 32 ]; uniform float prTreeSigma;
#ifdef PR_TREE
  varying float vPrTop; varying float vPrUp;
#endif`;
// aomap_fragment 뒤: 간접광(환경광·반구광)을 하늘 보임 비율로 줄이고, 둘레 면에서 되튄 빛을 더함
const FRAG_LIGHT = `
vec3 prDbg = vec3( -1.0 );
if ( prVolOn > 0.5 ) {
  vec3 prN = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
  vec3 prUvw = ( vPrW + prN * ( 0.6 * prVolCell ) - prVolMin ) * prVolInv;
  vec3 prE = min( prUvw, 1.0 - prUvw );
  float prW = clamp( min( min( prE.x, prE.y ), prE.z ) * 40.0, 0.0, 1.0 );   // 볼륨 가장자리에서 원래 빛으로
  if ( prW > 0.0 ) {
    vec3 prUvwV = prUvw;
    #ifdef PR_TREE
      // 나무(잎·줄기)는 자기 수관 가림을 treeAO 로 이미 곱함 → 하늘 보임은 제 수관 꼭대기 위에서 읽음 (+5 m 로는 11 m 칠엽수 수관 속이라 fv≈0 → 먼 나무가 검게, 길 세션 2026-12-10)
      //  고가·건물처럼 수관보다 높은 가림은 남음. 수관보다 낮은 덮개(나무 위 1~16 m 고가) 밑 나무는 덜 어두워짐 — 드묾, 알려진 한계
      prUvwV.y = ( ( prTreeTop > 0.5 ? max( vPrW.y + 5.0, vPrTop ) : vPrW.y + 5.0 ) - prVolMin.y ) * prVolInv.y;
    #endif
    vec4 prA = texture( prVolA, prUvwV );
    vec3 prK1 = prA.gba * 2.0 - 1.0;
    float prFv = clamp( prA.r + dot( prK1, prN ), 0.0, 1.0 );           // 이 법선 쪽 코사인 가중 하늘 보임
    if ( prN.y < 0.5 ) {
      // 벽·천장: 바로 위 칸이 덮개(윗면이 길 쪽 하늘값을 가짐)면 3선형이 하늘을 끌어옴 → 조금 아래 칸과 작은 쪽
      vec4 prA2 = texture( prVolA, prUvwV - vec3( 0.0, 0.7 * prVolCell * prVolInv.y, 0.0 ) );
      prFv = min( prFv, clamp( prA2.r + dot( prA2.gba * 2.0 - 1.0, prN ), 0.0, 1.0 ) );
    }
    #ifdef PR_TREE
      // 수관 속 하늘빛 (A/B 중, prTreeSigma 0 = 끔): 위쪽 잎을 지나는 투과 exp(−σ·두께) — Beer–Lambert, 위 반구 근사
      if ( prTreeSigma > 0.0 ) prFv *= exp( -prTreeSigma * max( vPrUp, 0.0 ) );
    #endif
    float prFo = 0.5 + 0.5 * prN.y;                                     // 탁 트인 평지에서의 값 (원래 빛이 가정하는 것)
    // 환경광 = 하늘 쪽(fv 로 가림) + 땅 반사 쪽(탁 트인 곳의 HDRI 아래 반구: 터널 안에선 없음 — 대신 되튐 항). 땅 쪽은 트인 정도 k0 (평지 0.5) 로 가림
    float prOpen = clamp( prA.r * 2.0, 0.0, 1.0 );
    float prSkyR = clamp( ( prFv + 0.012 ) / ( prFo + 0.012 ), 0.0, 1.0 );   // 바닥값 작게: 막힌 터널 벽에 하늘빛이 5~10 % 남지 않게 (거기 빛은 등의 되튐)
    float prSky = mix( 1.0, mix( prSkyR, min( prSkyR, prOpen ), 0.5 - 0.5 * prN.y ), prSkyGain );
    // 하늘 쪽 빛 세기 (위 방향 조도): 환경광 + 반구광 + 주변광
    vec3 prUpV = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
    vec3 prSkyUp = getAmbientLightIrradiance( ambientLightColor );
    #if NUM_HEMI_LIGHTS > 0
      for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) prSkyUp += getHemisphereLightIrradiance( hemisphereLights[ i ], prUpV );
    #endif
    #if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
      prSkyUp += getIBLIrradiance( prUpV );
    #endif
    vec3 prSun = vec3( 0.0 );
    #if NUM_DIR_LIGHTS > 0
      prSun = directionalLights[ 0 ].color;
    #endif
    vec4 prB = texture( prVolB, prUvw ), prC = texture( prVolC, prUvw );
    // 등은 천장에 달림 (터널·지하차도): 위를 보는 면(길)이 더, 벽은 덜, 천장은 거의 못 받음 — 굽기에 방향이 없어서 법선으로 나눔
    float prUpw = 0.5 + 0.5 * prN.y; float prLampDir = prLampFloor + ( 2.0 - prLampFloor ) * prUpw * prUpw;
    vec3 prBounce = ( prSkyUp * ( prB.rgb * prB.rgb ) * prVolScale.x + prSun * ( prC.rgb * prC.rgb ) * prVolScale.y + prLampCol * ( prB.a * prB.a ) * prVolScale.z * prLampDir ) * prVolScale.w;
    vec3 prInd = reflectedLight.indirectDiffuse * prSky + diffuseColor.rgb * ( 1.0 - prFv ) * prBounce;
    reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse, prInd, prW );
    prDbg = prDebug < 1.5 ? vec3( prFv ) : prDebug < 2.5 ? vec3( prW, prUvw.y, 0.0 ) : prBounce * ( 1.0 - prFv );
    // 반사: 반사 방향의 하늘 보임으로 (터널 안 아스팔트가 하늘을 비추지 않게)
    vec3 prR = reflect( -normalize( ( vec4( geometryViewDir, 0.0 ) * viewMatrix ).xyz ), prN );
    float prFr = clamp( prA.r + dot( prK1, prR ), 0.0, 1.0 ), prFor = 0.5 + 0.5 * prR.y;
    float prSpR = clamp( ( prFr + 0.04 ) / ( prFor + 0.04 ), 0.0, 1.0 );
    prSpR = mix( prSpR, min( prSpR, prOpen ), 0.5 - 0.5 * prR.y );   // 아래로 비추는 반사 = HDRI 땅: 트인 정도로 가림
    reflectedLight.indirectSpecular *= mix( 1.0, mix( 1.0, prSpR, prSkyGain ), prW );
  }
}
reflectedLight.indirectDiffuse *= prEnvGain; reflectedLight.indirectSpecular *= ( prSpecGain < 0.0 ? prEnvGain : prSpecGain );
#ifdef PR_TREE
  reflectedLight.indirectDiffuse *= prTreeEnv; reflectedLight.indirectSpecular *= prTreeEnv;
#endif
// 직접 등빛 (터널 등, 광도 cd · 역제곱 · 램버트): E = I / d² · N·L (lux → 장면 단위는 w 에 들어 있음)
if ( prLampN > 0.5 ) {
  vec3 prNwL = inverseTransformDirection( normal, viewMatrix );
  for ( int i = 0; i < 32; i ++ ) {
    if ( float( i ) >= prLampN ) break;
    vec3 prL = prLampP[ i ].xyz - vPrW; float prD2 = dot( prL, prL );
    if ( prD2 > prLampR2 ) continue;
    float prDi = inversesqrt( max( prD2, 1e-4 ) );
    float prNL = max( dot( prNwL, prL * prDi ), 0.0 );
    float prWin = 1.0 - prD2 / prLampR2;                    // 닿는 거리에서 부드럽게 0 (끊긴 테두리 없음)
    float prDown = smoothstep( 0.0, 0.35, prL.y * prDi );   // 등은 아래로만: 천정각 70° 안은 고르게 (가로등 넓은 배광), 수평 위는 0
    reflectedLight.directDiffuse += prLampDCol * ( prLampP[ i ].w / max( prD2, 0.09 ) * prNL * prDown * prWin * prWin ) * BRDF_Lambert( diffuseColor.rgb );
  }
}
// 빛 예산 보기 (prDebug 4): R = 직접광(해·반구·등), G = 간접 확산(하늘·되튐), B = 간접 반사 — 휘도 × 4 (선형)
if ( prDebug > 3.5 && prDebug < 4.5 ) {
  vec3 prLw = vec3( 0.2126, 0.7152, 0.0722 );
  prDbg = vec3( dot( reflectedLight.directDiffuse + reflectedLight.directSpecular, prLw ), dot( reflectedLight.indirectDiffuse, prLw ), dot( reflectedLight.indirectSpecular, prLw ) ) * 4.0;
}
`;
// 그림자: 원래 getShadow 를 prGetShadowOrig 로 이름 바꾸고, 방향광은 PCSS (가림 깊이 찾기 → 거리만큼 번진 PCF)
const PCSS = `
#ifdef USE_SHADOWMAP
uniform float prPcss; uniform float prSunSize; uniform vec2 prShadowScale; uniform float prTreePcf;
const vec2 prDisk[ 16 ] = vec2[]( vec2( -0.94201624, -0.39906216 ), vec2( 0.94558609, -0.76890725 ), vec2( -0.094184101, -0.92938870 ), vec2( 0.34495938, 0.29387760 ),
  vec2( -0.91588581, 0.45771432 ), vec2( -0.81544232, -0.87912464 ), vec2( -0.38277543, 0.27676845 ), vec2( 0.97484398, 0.75648379 ),
  vec2( 0.44323325, -0.97511554 ), vec2( 0.53742981, -0.47373420 ), vec2( -0.26496911, -0.41893023 ), vec2( 0.79197514, 0.19090188 ),
  vec2( -0.24188840, 0.99706507 ), vec2( -0.81409955, 0.91437590 ), vec2( 0.19984126, 0.78641367 ), vec2( 0.14383161, -0.14100790 ) );
float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
  if ( prPcss < 0.5 ) return prGetShadowOrig( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord );
  #if defined( PR_TREE ) || defined( PR_LEAF )
    if ( prTreePcf > 0.5 ) return prGetShadowOrig( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord );   // 화질 칸 2+: 나무·잎은 PCF (32 번 → 1 번 읽기)
  #endif
  vec4 sc = shadowCoord; sc.xyz /= sc.w; sc.z += shadowBias;
  if ( sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0 ) return 1.0;
  vec2 texel = 1.0 / shadowMapSize;
  float ang = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * 6.2831853;
  mat2 rot = mat2( cos( ang ), sin( ang ), -sin( ang ), cos( ang ) );
  // 가림 찾기: 반경 = 해 크기 × 최대 20 m 거리
  float searchR = max( 2.0, prSunSize * 20.0 / prShadowScale.y );
  float bsum = 0.0, bn = 0.0;
  for ( int i = 0; i < 16; i ++ ) {
    float d = unpackRGBAToDepth( texture2D( shadowMap, sc.xy + rot * prDisk[ i ] * searchR * texel ) );
    if ( d < sc.z ) { bsum += d; bn += 1.0; }
  }
  if ( bn < 0.5 ) return 1.0;
  float dist = ( sc.z - bsum / bn ) * prShadowScale.x;               // 가리는 것까지 거리 (m)
  float r = clamp( dist * prSunSize / prShadowScale.y, 1.0, searchR ); // 번짐 반경 (칸)
  float lit = 0.0;
  for ( int i = 0; i < 16; i ++ ) lit += texture2DCompare( shadowMap, sc.xy + rot * prDisk[ i ] * r * texel, sc.z );
  lit /= 16.0;
  return mix( 1.0, lit, shadowIntensity );
}
#endif`;
// 맨 끝: 굽기 모드 출력
const FRAG_BAKE = `
if ( prDebug > 0.5 && prMode < 0.5 ) gl_FragColor = vec4( prDbg.x < 0.0 ? vec3( 1.0, 0.0, 1.0 ) : prDbg, 1.0 );
if ( prMode > 0.5 ) {
  if ( prMode < 1.5 ) gl_FragColor = vec4( diffuseColor.rgb, 1.0 );
  else if ( prMode < 2.5 ) {
    vec3 prNw = normalize( ( vec4( nonPerturbedNormal, 0.0 ) * viewMatrix ).xyz );
    #ifdef FLIP_SIDED
      prNw = -prNw;
    #endif
    gl_FragColor = vec4( prNw, dot( totalEmissiveRadiance, vec3( 0.2126, 0.7152, 0.0722 ) ) );
  } else if ( prMode < 3.5 ) gl_FragColor = vec4( vPrW.y, diffuseColor.rgb );
  else {
    // 4: 재질 갈래 (심사 가림판 pr-ids): R = 갈래 코드/15, G = 세계 법선 y, B = 알베도 밝기 (선형)
    vec3 prNi = normalize( ( vec4( nonPerturbedNormal, 0.0 ) * viewMatrix ).xyz );
    #ifdef FLIP_SIDED
      prNi = -prNi;
    #endif
    vec3 prAl = diffuseColor.rgb; float prDc = max( prAl.r, max( prAl.g, prAl.b ) ) - min( prAl.r, min( prAl.g, prAl.b ) );
    gl_FragColor = vec4( prId / 15.0, 0.5 + 0.5 * prNi.y, dot( prAl, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.5 + 0.5 * min( prDc * 4.0, 1.0 ) );   // A: 0 = 하늘(비움), 0.5~1 = 절대 채도
  }
}`;

/** 재질 갈래 코드 (심사 가림판): 1 잎 2 줄기 3 유리 4 아스팔트 5 보도·화강석·흙 6 콘크리트·미장·석재 0 모름 */
function idCode(m: THREE.Material | undefined): number {
  if (!m) return 0;
  const u = m.userData ?? {}, mm = m as THREE.MeshPhysicalMaterial, src = String((mm.map?.image as HTMLImageElement | undefined)?.src ?? '');
  if (/bark|trunk/i.test(src)) return 2;
  if (u.treeAO || u.leaf || /leaf|shrub|twig|plants\/|foliage|hedge/i.test(src)) return 1;
  if ((mm.transmission ?? 0) > 0 || (mm.isMeshPhysicalMaterial && m.transparent)) return 3;
  const pn = String(u.pbr ?? '');
  if (pn === 'asphalt' || /asphalt/i.test(src)) return 4;
  if (/paver|sidewalk|granite|setts|soil|grass|pebbles/i.test(pn)) return 5;
  if (/concrete|plaster|brick|stone|metal/i.test(pn)) return 6;
  return 0;
}
// 기준점 검사 (오케스트레이터 2026-12-14, r187 관문 4차 getShadow 두 번): 문자열 패치의 기준점을 못 찾으면 조용히 건너뛰지 않음 —
//  개발(vite dev)은 예외, 배포는 console.error. 브라우저 없는 자가 시험: scripts/render/core-patch-selftest.mjs
const PATCH_DEV = !(import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD;
function anchorFail(what: string) {
  const msg = `[photoreal] shader patch anchor missing: ${what} (three r${THREE.REVISION})`;
  if (PATCH_DEV) throw new Error(msg);
  console.error(msg);
}
function patch(sh: THREE.WebGLProgramParametersWithUniforms, tree = false, mat?: THREE.Material) {
  const f = sh.fragmentShader;
  if (!f.includes('#include <lights_fragment_begin>') || !f.includes('#include <aomap_fragment>') || !sh.vertexShader.includes('#include <fog_vertex>')) return false;
  if (f.includes('vPrW')) return true;
  Object.assign(sh.uniforms, PR);
  sh.uniforms.prId = { value: idCode(mat) };
  if (tree) { const cc = mat?.userData?.crownC as THREE.Vector3 | undefined, ch = mat?.userData?.crownH as THREE.Vector3 | undefined; sh.uniforms.prCrownTop = { value: cc && ch ? cc.y + ch.y : -1e4 }; }
  const spf = THREE.ShaderChunk.shadowmap_pars_fragment.replace('float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity', 'float prGetShadowOrig( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity') + PCSS;
  if (!spf.includes('prGetShadowOrig')) anchorFail('getShadow( sampler2D … in shadowmap_pars_fragment');
  for (const a of ['#include <common>', '#include <shadowmap_pars_fragment>', '#include <dithering_fragment>']) if (!f.includes(a)) anchorFail('fragment ' + a);
  if (!sh.vertexShader.includes('#include <common>')) anchorFail('vertex #include <common>');
  if (tree) { sh.fragmentShader = '#define PR_TREE' + String.fromCharCode(10) + sh.fragmentShader; sh.vertexShader = '#define PR_TREE' + String.fromCharCode(10) + sh.vertexShader; }
  else if (mat?.userData?.leaf) sh.fragmentShader = '#define PR_LEAF' + String.fromCharCode(10) + sh.fragmentShader;   // 실사 나무 잎 (treeModels): 그림자만 나무처럼
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + VERT_DECL).replace('#include <fog_vertex>', '#include <fog_vertex>' + VERT_BODY);
  const hasNP = f.includes('#include <normal_fragment_begin>');
  sh.fragmentShader = f.replace('#include <common>', '#include <common>' + FRAG_DECL).replace('#include <shadowmap_pars_fragment>', spf)
    .replace('#include <aomap_fragment>', '#include <aomap_fragment>' + FRAG_LIGHT)
    .replace('#include <dithering_fragment>', '#include <dithering_fragment>' + (hasNP ? FRAG_BAKE : FRAG_BAKE.replace('nonPerturbedNormal', 'normal')));
  // 굽기 모드 1·2 는 emissive 변수가 없는 재질(lambert 등)에서도 컴파일되게
  if (!sh.fragmentShader.includes('totalEmissiveRadiance')) sh.fragmentShader = sh.fragmentShader.replace('dot( totalEmissiveRadiance,', 'dot( vec3( 0.0 ),');
  return true;
}

let installed = false;
/** 시험용 (짝 A/B 'before'): false = 재질이 정한 키에 '|pr1' 을 안 붙임 (2026-12-10 고치기 전 상태 재현). 기본 true */
let ckMark = true;
export function setCkMark(on: boolean) { ckMark = on; }
/**
 * Material.prototype 의 onBeforeCompile 를 감쌈: 재질이 자기 고리를 달아도 그 뒤에 우리 고리가 돎.
 * 프로그램 캐시 키는 원래 함수의 글자 + '|pr' (다른 고리를 가진 재질이 프로그램을 나눠 쓰지 않게)
 */
export function install() {
  if (installed) return;
  installed = true;
  const proto = THREE.Material.prototype as unknown as Record<string, unknown>;
  const base = proto.onBeforeCompile as (sh: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => void;
  const wrap = (user: typeof base | null) => {
    const w = function (this: THREE.Material, sh: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) {
      if (user) user.call(this, sh, r);
      if (patch(sh, !!this?.userData?.treeAO, this) && this?.userData) this.userData.__pr = true;
    };
    const s = (user ?? base).toString() + '|pr1';
    w.toString = () => s;
    return w;
  };
  const plain = wrap(null);
  Object.defineProperty(proto, 'onBeforeCompile', {
    configurable: true,
    get(this: { __prObc?: unknown }) { return this.__prObc ?? plain; },
    set(this: { __prObc?: unknown }, f: typeof base) {
      Object.defineProperty(this, '__prObc', { value: wrap(f), writable: true, configurable: true, enumerable: false });
    },
  });
  // 재질이 정한 customProgramCacheKey 에도 '|pr1' 을 붙임: 키가 고정된 재질(seoulFacadeKit3 등)이 고리 전·후로 같은 키를 내면
  // three 가 고리 든 프로그램을 고리 없는 재질(uniforms 에 prVol 없음)에 나눠 줘 sampler unit 이 겹치고 그리기가 빠짐 (2026-12-10, p2 건물 면 99번)
  const baseCk = proto.customProgramCacheKey as (this: THREE.Material) => string;
  Object.defineProperty(proto, 'customProgramCacheKey', {
    configurable: true,
    get(this: { __prCk?: (this: THREE.Material) => string }) {
      const own = this.__prCk;
      return own ? function (this: THREE.Material) { return own.call(this) + (ckMark ? '|pr1' : ''); } : baseCk;   // 기본 키는 onBeforeCompile 글자 (감싼 것은 이미 '|pr1')
    },
    set(this: object, f: (this: THREE.Material) => string) {
      Object.defineProperty(this, '__prCk', { value: f, writable: true, configurable: true, enumerable: false });
    },
  });
}
export const isInstalled = () => installed;

/** 고리 설치 전에 컴파일된 재질(모듈 캐시 재질 등)은 다시 컴파일하게 — 반환: 다시 컴파일할 재질 수 */
export function refreshMaterials(root: THREE.Object3D) {
  const seen = new Set<THREE.Material>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const x of Array.isArray(m) ? m : [m]) if (!seen.has(x) && !x.userData.__pr && !x.userData.__prTried) {
      seen.add(x); x.userData.__prTried = true;
      // 고리 설치 전에 자기 onBeforeCompile 을 단 재질: 그 값이 프로토타입 접근자를 가림 → 지우고 다시 넣어 접근자(감싸기)로 보냄
      const own = Object.getOwnPropertyDescriptor(x, 'onBeforeCompile');
      if (own && 'value' in own) { delete (x as unknown as Record<string, unknown>).onBeforeCompile; (x as THREE.Material).onBeforeCompile = own.value; }
      const ck = Object.getOwnPropertyDescriptor(x, 'customProgramCacheKey');   // 키도 접근자로 (고리 든 프로그램과 나눠 쓰지 않게)
      if (ck && 'value' in ck) { delete (x as unknown as Record<string, unknown>).customProgramCacheKey; (x as THREE.Material).customProgramCacheKey = ck.value; }
      x.needsUpdate = true;
    }
  });
  return seen.size;
}
/** 고리가 실제로 들어간 재질인가 (첫 컴파일 뒤에 앎) */
export const isPatched = (m: THREE.Material) => !!m.userData.__pr;
/** 자가 시험용 (scripts/render/core-patch-selftest.mjs): 브라우저 없이 패치 함수를 표준 셰이더에 적용 */
export const __test = { patch };
