import * as THREE from 'three';
import { tagPort, tagMod } from '../../../rendering/materials/portTags';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 둥근 맨홀 뚜껑 — 도로(replicaMarks)와 보도(replicaStreet)가 같이 쓰는 재질.
 * ambientCG ManholeCover006 (CC0, public/textures/pbr/manhole_cover_006): 주철 원형 뚜껑, 원이 텍스처 전체를 채움.
 * 이 모듈의 함수 모양(coverMaterial / coverLidGeometry / mergeLids)은 두 세션이 쓰므로 바꾸지 말 것 (길 세션 소유).
 */
const tex = new Map<string, THREE.Texture>();
const loader = new THREE.TextureLoader();
function load(file: string, srgb: boolean) {
  let t = tex.get(file);
  if (t) return t;
  t = loader.load(`/textures/pbr/manhole_cover_006/${file}`);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  tex.set(file, t);
  return t;
}

const mats = new Map<string, THREE.MeshStandardMaterial>();
/** tint: 색 곱하기. 기본값은 텍스처의 갈색(sRGB 평균 R60 G50 B44)을 무채색으로 돌려 사진의 거의 검은 주철(sRGB ≈ 50)에 맞춤 */
// 2026-12-09 (총괄 심사 p25 104/149/194·p12): 사진 뚜껑은 짙은 회색 주철, 테두리가 닳아 반들반들 — 녹슨 주황 금지.
//  선형 곱 (0.76, 1.06, 1.42) = 텍스처 평균(선형 0.045/0.032/0.024) → 0.034 (sRGB 52) 무채색
export const COVER_TINT = new THREE.Color().setRGB(0.76, 1.06, 1.42, THREE.LinearSRGBColorSpace);
export function coverMaterial(tint: THREE.ColorRepresentation = COVER_TINT) {
  const key = new THREE.Color(tint).getHexString() + (tint === COVER_TINT ? ':iron' : '');
  let m = mats.get(key);
  if (m) return m;
  m = new THREE.MeshStandardMaterial({
    map: load('diff.jpg', true), normalMap: load('nor.jpg', false), roughnessMap: load('rough.jpg', false),
    aoMap: load('ao.jpg', false), metalnessMap: load('metal.jpg', false),
    roughness: 0.85, metalness: 0.75,
  });
  if (tint === COVER_TINT) m.color.copy(COVER_TINT); else m.color.set(tint);
  m.aoMapIntensity = 0.8;
  // 닳은 테두리: 원판 UV 반지름 0.80~0.97 에서 거칠기를 낮춤 (바퀴에 닦인 광택). 채도도 한 번 더 눌러 녹빛 제거
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      #ifdef USE_MAP
        { float rr = length(vMapUv - 0.5) * 2.0; roughnessFactor *= mix(1.0, 0.45, smoothstep(0.80, 0.90, rr) * (1.0 - smoothstep(0.97, 1.0, rr))); }
      #endif`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      { float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); diffuseColor.rgb = mix(vec3(lum), diffuseColor.rgb, 0.25); }`);
  };
  m.customProgramCacheKey = () => 'cover-iron';
  tagPort(m, 'cover');
  mats.set(key, m);
  return m;
}

/** 수평 원판 (지름 2r, 중심 x,y,z, 무늬 돌림 rot 라디안): UV는 원판이 텍스처 전체에 맞게 */
export function coverLidGeometry(x: number, y: number, z: number, r: number, rot = 0, seg = 32) {
  const g = new THREE.CircleGeometry(r, seg);   // CircleGeometry UV: 원이 0..1 사각형 안에 꽉 참
  g.rotateZ(rot);
  g.rotateX(-Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

export function mergeLids(list: THREE.BufferGeometry[]) {
  return list.length ? mergeGeometries(list, false) : null;
}
