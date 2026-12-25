/**
 * 서울 차도·인도 실사 재질 (목표: 실제 서울 거리 — 아스팔트 사진, 차선 도색, 연석, 보도블록)
 *
 *  차도 띠(ribbon)마다 aRd = (u 가로 m: 진행 방향 오른쪽 +, v 따라간 거리 m, 폭 w, 이 길 조각 전체 길이 L), aRf = 일방통행(1) + 2×등급
 *  셰이더가 그 좌표로 그림:
 *   · 양방향: 가운데 노란 겹선(폭 9m 이상) / 노란 실선(6.5m 이상) / 노란 점선 (좁은 길)
 *   · 일방(중앙분리 큰길의 한쪽): 왼쪽 가장자리에 노란 겹선
 *   · 차로 3.2m마다 흰 점선 (3m 칠하고 5m 비움), 큰길 가장자리 흰 실선
 *   · 길 조각 양 끝 4~9m는 도색을 흐리게 (교차로 안에서 선이 엉키지 않게)
 *   · 가장자리: 배수 홈(조금 어둡게) + 연석 띠
 */
import * as THREE from 'three';
import { tagPort, tagMod } from '../../../rendering/materials/portTags';
import { pbrMaterial } from '../../render/realism';
import { MAT_PH, NEAR } from './surfaceMaterials';   // ?mat=ph: 근경 2k KTX2 세트 (materials 세션)
import { FIELD_GLSL, FIELD_W_GLSL, SW } from './streetField';
import { infrastructureOn } from './groundOpenings';
import { replicaList, replicasReady } from './replica';

// 복제 구역 원 (x, z, 반지름, 있음) — 거리뷰의 아스팔트: 중간 회색, 고운 골재 결, 바퀴 자국·보수 얼룩 옅게 (균열 없음)
const uRep = { value: new THREE.Vector4(0, 0, 0, 0) };
function syncRep() { const a = replicaList()[0]; if (a) uRep.value.set(a.cx, a.cz, a.radius, 1); }
// 차도 사진: Poly Haven clean_asphalt (CC0, 균열 없는 고운 회색 아스팔트 — 양재역 사진 근거리 조각과 결·색 비교해 고름)
export const ASPHALT_TILE = 3.5;
let clean: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture; aoMap: THREE.Texture } | null = null;
function cleanAsphalt() {
  if (clean) return clean;
  const L = new THREE.TextureLoader(), dir = '/textures/pbr/clean_asphalt/';
  const t = (f: string, srgb: boolean) => { const x = L.load(dir + f); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = 16; return x; };
  clean = { map: t('diff.jpg', true), normalMap: t('nor.jpg', false), roughnessMap: t('rough.jpg', false), aoMap: t('ao.jpg', false) };
  return clean;
}

function cleanSurface() {
  // The normal map has a narrow 121..134 green-channel range over its central
  // 80%. Keep the measured aggregate relief visible through oblique filtering.
  if (MAT_PH) return pbrMaterial(NEAR.asphalt, ASPHALT_TILE, { tint: '#ffffff', normalScale: 0.68 });   // 같은 clean_asphalt 2k (KTX2: 세트째 바꿔 끼움)
  const m = pbrMaterial('asphalt', ASPHALT_TILE, { tint: '#ffffff', normalScale: 0.68 });
  const ca = cleanAsphalt();
  m.map = ca.map; m.normalMap = ca.normalMap; m.roughnessMap = ca.roughnessMap; if (m.aoMap) m.aoMap = ca.aoMap;
  return m;
}

/** 교량·접속로·터널 포장은 지상 HD 차도와 사진, 월드 UV, 반사율을 공유한다.
 * 터널 바닥의 명암은 입구부터 내부까지 연속적인 정점색으로 조절한다. */
export function deckAsphalt() {
  const m = cleanSurface();
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDWXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vDWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vDWXZ;
float dHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float dNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
return mix(mix(dHash(i), dHash(i + vec2(1, 0)), f.x), mix(dHash(i + vec2(0, 1)), dHash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  float patchN = dNoise(vDWXZ * 0.08);
  float gL = dot(diffuseColor.rgb, vec3(0.333));
  #ifdef USE_MAP
    float gL2 = dot(texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * vDWXZ * (1.0 / 8.3) + 0.37).rgb, vec3(0.333));
    gL = mix(gL, gL2, 0.3 + 0.4 * dNoise(vDWXZ * 0.13 + 11.0));
  #endif
  vec3 rb = vec3(0.095 * max(0.0, 1.0 + 2.8 * (gL / 0.062 - 1.0))) * vec3(1.025, 1.0, 0.975);
  rb *= mix(0.92, 1.05, patchN) * (1.0 - 0.05 * dNoise(vDWXZ * 0.55 + 3.0));
  { float fq = 55.0, fw = fwidth(vDWXZ.x * fq) + fwidth(vDWXZ.y * fq);
    float sp = dHash(floor(vDWXZ * fq)) * 0.65 + dHash(floor(vDWXZ * fq * 0.47 + 13.0)) * 0.35;
    rb *= 1.0 + 0.22 * (sp - 0.5) * (1.0 - smoothstep(0.35, 1.1, fw)); }
  diffuseColor.rgb = rb;
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = max(roughnessFactor * 0.95, 0.85);')
      .replace('#include <aomap_fragment>', '#define aoMapIntensity (aoMapIntensity * 0.5)\n#include <aomap_fragment>\n#undef aoMapIntensity');
  };
  m.customProgramCacheKey = () => 'seoulHdDeck3';
  tagPort(m, 'deck');
  return m;
}

/** Shared HD paint. The road layer applies its ground cuts, the portal keeps
 * the continuation inside the cut and uses the same polygon depth bias. */
export function streetPaint(roadUV = false) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  if (roadUV) {
    const ca = cleanAsphalt();
    m.normalMap = ca.normalMap;
    m.normalScale.setScalar(.32);
    m.roughnessMap = ca.roughnessMap;
    m.roughness = 1; // clean_asphalt rough.jpg median 168/255, dry paint
  }
  const aging=infrastructureOn();
  // 열가소성 노면 도색 미세 아스팔트 골재 결 + 옅은 타이어 마모 (플랫 스티커 느낌 제거)
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPWXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
${aging?'#define ROAD_AGING 1':''}
varying vec2 vPWXZ;
float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
return mix(mix(pHash(i), pHash(i + vec2(1, 0)), f.x), mix(pHash(i + vec2(0, 1)), pHash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float wear = 0.88 + 0.14 * pNoise(vPWXZ * 0.45 + 5.1);
  float fq = 45.0, fw = fwidth(vPWXZ.x * fq) + fwidth(vPWXZ.y * fq);
  float grit = pHash(floor(vPWXZ * fq));
  float micro = 1.0 + 0.12 * (grit - 0.5) * (1.0 - smoothstep(0.35, 1.1, fw));
  diffuseColor.rgb *= wear * micro;
  #ifdef ROAD_AGING
    float coarse=pNoise(vPWXZ*1.78);
    float chipped=pNoise(vPWXZ*10.3);
    float chips=smoothstep(.575,.805,.37*coarse+.42*chipped+.21*grit);
    float nearRoad=1.-smoothstep(.05,.23,fwidth(vPWXZ.x)+fwidth(vPWXZ.y));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.102,.103,.105),
      nearRoad*(.78*chips+.12*smoothstep(.35,.81,coarse)));
  #endif
}`);
  };
  m.customProgramCacheKey = () => (aging?'seoulHdPaint3':'seoulHdPaint2') + (roadUV ? ':pore' : '');
  tagPort(m, 'paint', { aging });
  return m;
}

/**
 * fill = 칸 전체 판에 그려 거리 지도(field)로 찻길(d<0)만 남김 (교차로·둥근 모서리 아스팔트). 띠(ribbon)는 그 위에 차선만 더함
 */
/** jmask: 칸 교차로 지도 (roadMarks.junctionMask) — { value: 텍스처 }, 원점 — 그 안에서는 차선을 안 그림 */
export function roadMaterial(fill?: { tex: THREE.Texture; x0: number; z0: number }, jmask?: { tex: { value: THREE.Texture }; x0: number; z0: number; size: number }) {
  const m = cleanSurface();
  const aging=infrastructureOn();
  syncRep(); replicasReady().then(syncRep);
  m.polygonOffset = true; m.polygonOffsetFactor = fill ? -2 : -3; m.polygonOffsetUnits = fill ? -2 : -3;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    if (fill) { sh.uniforms.uField = { value: fill.tex }; sh.uniforms.uFieldO = { value: new THREE.Vector2(fill.x0, fill.z0) }; }
    sh.uniforms.uRep = uRep;
    if (jmask) { sh.uniforms.uJ = jmask.tex; sh.uniforms.uJO = { value: new THREE.Vector3(jmask.x0, jmask.z0, jmask.size) }; }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRd;\nattribute float aRf;\nvarying vec4 vRd;\nvarying float vRf;\nvarying vec2 vWXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRd = aRd; vRf = aRf;\n  vWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
${fill ? '#define ROAD_FILL 1' : ''}
${aging?'#define ROAD_AGING 1':''}
${jmask ? '#define ROAD_JMASK 1\nuniform sampler2D uJ;\nuniform vec3 uJO;' : ''}
${fill ? FIELD_GLSL : ''}
varying vec4 vRd;
varying float vRf;
varying vec2 vWXZ;
uniform vec4 uRep;
// 복제 구역 아스팔트 = 물리 반사율 (선형 0.095, 사진 구역 비교값) × 사진 결 (clean_asphalt 평균 0.061 대비, 대비 2.8배). 밝기 곱(빛 흉내)은 없음
#define REP_ALBEDO 0.095
#define REP_TEXM 0.062
#define REP_DETAIL 2.8
float repIn() { return 1.0; }   // 2026-12-12 메인(길 감사 이음 C1): 사진 맞춤 아스팔트를 서울 전체에 — r 120 에서 노면 결이 바뀌던 고리 없앰 (옛: uRep 원 안만)
float rBand(float x, float a, float b) { float f = fwidth(x) * 0.75 + 1e-4; return smoothstep(a - f, a + f, x) - smoothstep(b - f, b + f, x); }
float rHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rHash(i), rHash(i + vec2(1, 0)), f.x), mix(rHash(i + vec2(0, 1)), rHash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  {
    #ifdef ROAD_FILL
      float asphaltD=-fieldD(vWXZ);
      if (asphaltD < -0.02) discard;
    #endif
    float u = vRd.x, v = vRd.y, w = vRd.z, L = vRd.w;
    bool oneway = mod(vRf, 2.0) > 0.5;
    float hw = w * 0.5, au = abs(u);
    // 아스팔트 색: 조금 밝은 회색 + 큰 얼룩(보수 자국) + 바퀴 자국(차로 가운데 약간 어둡게)
    // 사진의 큰 균열은 줄이고 (큰길은 매끈) 고른 회색 쪽으로
    vec3 base = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))), 0.5);
    // 거리뷰(양재역 2026-07)의 아스팔트: 밝기 퍼짐(10~90%)이 사진 질감의 절반쯤 — 질감 대비를 줄이고 평균은 그대로
    base = mix(base, vec3(0.105, 0.107, 0.112), 0.65);
    float patchN = rNoise(vWXZ * 0.08);                 // 월드 좌표 얼룩 (띠와 바닥 판 사이 이음매 없게)
    base *= mix(0.9, 1.05, patchN);
    base *= 1.0 - 0.08 * smoothstep(0.62, 0.7, rNoise(vWXZ * vec2(0.05, 0.35) + 7.0));
    // 복제 구역: 사진 결(clean_asphalt)은 살리고 밝기만 사진 쪽으로 + 보수 얼룩 + 차로마다 바퀴 자국 두 줄 (옅게)
    float rin = repIn();
    float gL = dot(diffuseColor.rgb, vec3(0.333));
    #ifdef USE_MAP
      // 되풀이 무늬 끊기: 같은 사진을 돌리고 2.37배 크게 한 번 더 읽어 월드 잡음 비율로 섞음 (3.5m 반복이 안 보이게)
      float gL2 = dot(texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * vWXZ * (1.0 / 8.3) + 0.37).rgb, vec3(0.333));
      gL = mix(gL, gL2, 0.3 + 0.4 * rNoise(vWXZ * 0.13 + 11.0));
    #endif
    vec3 rb = vec3(REP_ALBEDO * max(0.0, 1.0 + REP_DETAIL * (gL / REP_TEXM - 1.0))) * vec3(1.025, 1.0, 0.975);
    rb *= mix(0.92, 1.05, patchN) * (1.0 - 0.05 * rNoise(vWXZ * 0.55 + 3.0));
    // 골재 결 (사진 가까운 길: 1~2cm 알갱이가 소금·후추처럼) — 멀어지면 (화소보다 작아지면) 사라짐
    { float fq = 55.0, fw = fwidth(vWXZ.x * fq) + fwidth(vWXZ.y * fq);
      float sp = rHash(floor(vWXZ * fq)) * 0.65 + rHash(floor(vWXZ * fq * 0.47 + 13.0)) * 0.35;
      rb *= 1.0 + 0.22 * (sp - 0.5) * (1.0 - smoothstep(0.35, 1.1, fw)); }
    #ifndef ROAD_FILL
    if (w >= 5.0) {
      float sideT = oneway ? w - 1.0 : hw - 0.5;
      float lwT = sideT / max(1.0, floor(sideT / 3.2 + 0.35));
      float pT = fract((oneway ? hw - 0.5 - u : au - 0.25) / lwT);
      vec2 rut=(pT-vec2(.27,.73))/.07;
      float trk=dot(exp(-rut*rut),vec2(1.));
      rb *= 1.0 - 0.07 * trk * (0.6 + 0.4 * rNoise(vec2(v * 0.15, pT * 4.0)));
    }
    #endif
    base = mix(base, rb, rin);
    // 교차로 안(다른 방향 길이 겹친 곳)은 차선 없음 — 칸 교차로 지도 (조각 끝 흐림 대신: 칸 경계에서 조각이 잘려도 선이 끊기지 않게)
    float ends = 1.0;
    #ifdef ROAD_JMASK
      ends = 1.0 - texture2D(uJ, (vWXZ - uJO.xy) / uJO.z).r;
    #endif
    float wear = 0.72 + 0.28 * rNoise(vec2(u * 3.0, v * 0.7));
    #ifdef ROAD_AGING
      // Use the HD curb distance on polygon fills and the actual lane width on OSM ribbons.
      float lateral=0.,spacing=3.22,fade=1.;
      #ifdef ROAD_FILL
        lateral=asphaltD-.33;
        fade=1.-smoothstep(5.35,5.98,asphaltD);
      #else
        float roadway=oneway?w-1.:hw-.5;
        spacing=clamp(roadway/max(1.,floor(roadway/3.2+.35)),2.55,4.1);
        lateral=oneway?hw-.5-u:au-.25;
        fade=ends*smoothstep(3.5,5.,w);
      #endif
      float drift=.16*(rNoise(vWXZ*.19)-.5);
      float lane=abs(mod(lateral+drift,spacing)-spacing*.5);
      float wheel=1.-smoothstep(.065,.285,abs(lane-.776));
      float grit=rNoise(vWXZ*2.63);
      base*=1.-.154*wheel*fade*(.34+.44*patchN+.35*grit)*(1.-.8*rin);
      wear*=1.-.32*smoothstep(.57,.83,grit)*smoothstep(.08,.51,patchN);
    #endif
    float yel = 0.0, wht = 0.0;
    if (w >= 5.0) {
      if (!oneway) {
        if (w >= 9.0) yel += rBand(au, 0.08, 0.23);
        else if (w >= 6.5) yel += rBand(au, 0.0, 0.075);
        else yel += rBand(au, 0.0, 0.07) * step(fract(v / 6.0), 0.5);
      } else if (w >= 7.0) {
        yel += rBand(-u, hw - 0.3, hw - 0.15);   // 중앙 쪽(진행 방향 왼쪽) 노란 선 하나 — 마주 보는 쪽 것과 합쳐 겹선 (두 쪽 폭을 가운데선에서 만나게 맞춤)
      }
      // 차로 나누는 흰 점선
      float sideW = oneway ? w - 1.0 : hw - 0.5;
      float nl = max(1.0, floor(sideW / 3.2 + 0.35));
      float lw = sideW / nl;
      float dash = step(fract(v / 8.0), 0.375);
      for (int k = 1; k < 6; k++) {
        if (float(k) >= nl) break;
        if (oneway) wht += rBand(u, hw - 0.5 - float(k) * lw - 0.075, hw - 0.5 - float(k) * lw + 0.075) * dash;
        else wht += rBand(au, 0.25 + float(k) * lw - 0.075, 0.25 + float(k) * lw + 0.075) * dash;
      }
      // 가장자리 흰 실선 (큰길)
      if (w >= 11.0) wht += oneway ? rBand(u, hw - 0.6, hw - 0.45) : rBand(au, hw - 0.6, hw - 0.45);
    }
    yel = clamp(yel, 0.0, 1.0) * ends * wear;
    wht = clamp(wht, 0.0, 1.0) * ends * wear;
    // 색은 선형 값 (노랑 ≈ #e3b22a, 흰 도료 ≈ #d8d8d4)
    vec3 col = mix(base, vec3(0.76, 0.44, 0.025), yel);
    col = mix(col, vec3(0.68, 0.68, 0.66), wht);
    // 배수 홈(어둡게) + 연석 (밝은 화강암)
    if (w >= 5.0) {
      col *= 1.0 - 0.14 * rBand(au, hw - 0.7, hw + 0.3);   // 연석 앞 배수 홈 쪽 조금 어둡게 (연석은 이제 입체)
    }
    diffuseColor.rgb = col;
  }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(roughnessFactor * 0.95, 0.55, 1.0);\n  roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.85), repIn());')
      .replace('#include <aomap_fragment>', '#define aoMapIntensity (aoMapIntensity * (1.0 - 0.5 * repIn()))\n#include <aomap_fragment>\n#undef aoMapIntensity');
  };
  m.customProgramCacheKey = () => (fill ? 'seoulRoadFill12' : jmask ? 'seoulRoad12j' : 'seoulRoad12')+(aging?'a':'');
  tagPort(m, 'road', { fill, jmask, aging });
  return m;
}

/**
 * 올린 인도 판 (칸 전체 판을 거리 지도로 잘라 0 ≤ d < SW 만): 보도블록 + 연석 윗면(화강암 띠) + 바깥 경계석
 */
/**
 * area: 복제 구역 원(x, z, r). inside=true 면 그 안만 그림 — 거리뷰(양재역 4·9번 등)대로 회색 30cm 보도블록(square_concrete_pavers, 무채색)
 *  + 사이사이 짙은 회색 블록(사진에서 5% 남짓), inside=false 면 그 원 밖만 (기존 벽돌 사진)
 */
/** 복제 구역 안 보도 끝 (연석에서 m): 거리뷰에서 모퉁이 광장·건물 앞까지 같은 회색 블록 — 거리 지도가 닿는 끝(10m) 조금 안 */
export const WIDE = 9.5;
export function sidewalkMaterial(fld: { tex: THREE.Texture; x0: number; z0: number }, area?: { x: number; z: number; r: number; inside: boolean }) {
  const grey = !!area?.inside;
  // roads=hd 일 때만 거리 지도가 RG (G = 보도 부호거리, hdRoads.mergeHdField). R 지도면 아래 셰이더 글자·출력이 지금과 같음
  const hasW = (fld.tex as THREE.DataTexture).format === THREE.RGFormat;
  // 서울 전역 실사 보도: 한국 표준 30 cm 무채색 회색 콘크리트/화강석 판석 보도블록 (squarePavers) 적용
  const m = grey
    ? pbrMaterial(MAT_PH ? NEAR.pavers : 'squarePavers', 1.8, { tint: '#f4f3f0', normalScale: 0.6, gray: 0.92 })
    : pbrMaterial(MAT_PH ? NEAR.pavers : 'squarePavers', 1.8, { tint: '#eceae4', normalScale: 0.72, gray: 0.86 });
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uField = { value: fld.tex }; sh.uniforms.uFieldO = { value: new THREE.Vector2(fld.x0, fld.z0) };
    sh.uniforms.uArea = { value: new THREE.Vector4(area?.x ?? 0, area?.z ?? 0, area?.r ?? -1, area?.inside ? 1 : 0) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
${FIELD_GLSL}${hasW ? FIELD_W_GLSL : ''}
varying vec2 vWXZ;
uniform vec4 uArea;
float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  {
    ${hasW ? `vec2 dw = fieldDW(vWXZ); float d = dw.x;
    if (dw.y < -0.05) discard;   // 보도 다각형 밖 (보도 없는 찻길 가장자리·다리 이음매): 찻길 거리 보간이 0..SW 를 지나도 보도 띠를 그리지 않음` : 'float d = fieldD(vWXZ);'}
    if (d < -0.02 || d > ${(grey ? WIDE : SW).toFixed(2)}) discard;
    if (uArea.z > 0.0) { bool inA = distance(vWXZ, uArea.xy) < uArea.z; if (inA != (uArea.w > 0.5)) discard; }
    ${grey ? `vec3 c = diffuseColor.rgb;
    float hb = wHash(floor(vWXZ / 0.3 + 0.5));
    c *= (0.94 + 0.1 * hb) * 1.1;                          // 사진 4번 284°: 밝은 회색 30cm 판석 (지도보다 ×1.1)
    if (hb > 0.95) c *= 0.45;                                // 짙은 회색 블록` : `vec3 c = diffuseColor.rgb;
    vec2 blk = floor(vWXZ / 0.3 + 0.5);
    float hb = wHash(blk);
    c *= (0.91 + 0.14 * hb) * 1.03;                          // 서울 표준 30 cm 회색 화강/콘크리트 보도블록
    if (hb > 0.945) c *= 0.56;                               // 5% 포인트 짙은 회색 블록
    // 근거리 미세 블록 줄눈 (멀어지면 자연 소멸)
    { vec2 uv3 = fract(vWXZ / 0.3 + 0.5);
      float fw3 = fwidth(vWXZ.x / 0.3) + fwidth(vWXZ.y / 0.3);
      float seam = 1.0 - smoothstep(0.0, 0.035, min(min(uv3.x, 1.0 - uv3.x), min(uv3.y, 1.0 - uv3.y)));
      c *= 1.0 - 0.18 * seam * (1.0 - smoothstep(0.25, 0.85, fw3)); }`}
    // 연석 윗면 (화강암 25cm) + 바깥 경계석
    float fw = fwidth(d) + 1e-3;
    float curbTop = 1.0 - smoothstep(0.25 - fw, 0.25 + fw, d);
    float edge = smoothstep(${((grey ? WIDE : SW) - 0.18).toFixed(2)} - fw, ${((grey ? WIDE : SW) - 0.18).toFixed(2)} + fw, d);
    vec3 granite = vec3(0.43, 0.425, 0.405) * (0.91 + 0.17 * wHash(floor(vWXZ * 1.5)));
    c = mix(c, granite, max(curbTop, edge * 0.8));
    c *= 1.0 - 0.35 * (smoothstep(0.25 - fw, 0.25, d) - smoothstep(0.25, 0.25 + fw * 2.0, d)); // 연석 뒤 줄눈
    diffuseColor.rgb = c;
  }`);
  };
  m.customProgramCacheKey = () => `seoulSidewalk4${grey ? 'g' : ''}${hasW ? 'w' : ''}`;   // RG 판은 다른 프로그램
  tagPort(m, 'sidewalk', { fld, area });
  return m;
}

/** 보도블록 (사진, 회색 쪽으로 당김) */
export function walkMaterial() {
  const m = pbrMaterial(MAT_PH ? NEAR.footway : 'paver', MAT_PH ? 1.6 : 2.4, { tint: '#ffffff', normalScale: 0.9 });   // ?mat=ph: 인터로킹 콘크리트 블록 (붉은 벽돌 사진을 회색으로 칠하지 않음)
  m.vertexColors = true;
  m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    // 붉은 벽돌 사진을 서울 보도 느낌(회색·옅은 분홍)으로: 채도를 낮추고 정점 색(길 종류)과 섞음
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  diffuseColor.rgb = ${MAT_PH ? 'mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))), 0.5)' : 'mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))), 0.75) * 0.82'};`);
  };
  m.customProgramCacheKey = () => MAT_PH ? 'seoulWalkPh' : 'seoulWalk1';
  tagPort(m, 'walk');
  return m;
}

/**
 * 연석 (사진 8번 000°): 베이지빛 회색 화강석, 세운 면 ~15 cm, 약 1 m마다 이음매, 밑동과 윗모서리에 때(흙·이끼) 줄.
 * 길 세션 소유 — replicaBuild(복제 구역 섬·보도)와 seoulWorld(거리 연석)가 같이 씀. 맵 지형이 평평(0)해서 높이 띠는 월드 y로.
 */
let CURB: THREE.MeshStandardMaterial | null = null;
export function curbMaterial() {
  if (CURB) return CURB;
  const m = pbrMaterial('granite', 0.9, { tint: '#aca59a', normalScale: 0.7, gray: 0.35 });   // 사진 15번 239°: 해 받는 연석 면도 125~160 (지도 #e6d9c6 은 205+)
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aCurbV;
varying vec3 vCW; varying vec3 vCN; varying float vCurbV;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vCW = (modelMatrix * vec4(transformed, 1.0)).xyz; vCN = normalize(mat3(modelMatrix) * objectNormal); vCurbV = aCurbV;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vCW; varying vec3 vCN; varying float vCurbV;
float cH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  {
    vec2 t = normalize(vec2(-vCN.z, vCN.x) + 1e-5);              // 연석 따라가는 방향 (세운 면)
    float s = dot(vCW.xz, t), side = 1.0 - step(0.7, abs(vCN.y));
    float seg = floor(s / 1.0);
    float fj = fwidth(s) + 1e-3, j = fract(s / 1.0) * 1.0;
    float joint = side * (1.0 - smoothstep(0.006, 0.006 + fj, min(j, 1.0 - j)));   // 이음매 (줄눈)
    diffuseColor.rgb *= 0.9 + 0.18 * cH(vec2(seg, floor(vCW.y * 0.1)));        // 돌마다 조금 다른 색
    float h01 = vCurbV > 0.5 ? (vCurbV - 1.0) : clamp((vCW.y - 0.1) / 0.16, 0.0, 1.0); // 3D 언덕 지형 대응 (aCurbV=1..2)
    float base = side * (1.0 - smoothstep(0.0, 0.375, h01));                    // 밑동 때 (찻길 쪽 물때)
    float top = side * smoothstep(0.84, 1.01, h01);                             // 윗모서리 때·이끼
    diffuseColor.rgb *= 1.0 - 0.38 * base - 0.3 * top - 0.55 * joint;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.92, 0.97, 0.8), top * 0.6);
  }`);
  };
  m.customProgramCacheKey = () => `${key.call(m)}|curb2`;
  tagPort(m, 'curb');
  return (CURB = m);
}
