/**
 * 땅 구멍 (복제 구역 지하차도 진입로처럼 지면이 파인 곳): 땅·찻길·인도·연석·면 재질이 그 안을 그리지 않게
 *  · 구멍 모양 = 거리 지도(안쪽 +) 를 한 장의 텍스처(0.4m 간격)로 — 셰이더는 한 번 읽고 > 0.5 이면 버림
 *  · 텍스처·상자 uniform 은 모든 재질이 함께 씀 → 나중에 정해져도 바로 적용
 */
import * as THREE from 'three';
import { tagPort, tagMod } from '../../../rendering/materials/portTags';
import { openingShader, openingUniforms } from './groundOpenings';

const blank = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
blank.needsUpdate = true;
const U = {
  uCutTex: { value: blank as THREE.Texture },
  uCutBox: { value: new THREE.Vector4(0, 0, 0, 0) },   // x0, z0, 1/폭, 1/높이 (0 이면 없음)
};
const RES = 0.4;

let cutRings: [number, number][][] = [];
/** 이 자리가 땅 구멍(진입로·출입구 계단) 안인가 (margin m 만큼 넓혀서) — 가로수 같은 물체를 구멍에 세우지 않게 */
export function inCut(x: number, z: number, margin = 0.5) {
  for (const ring of cutRings) {
    let inside = false, m = 1e9;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i], [xj, zj] = ring[j];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      const vx = xj - xi, vz = zj - zi, L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - xi) * vx + (z - zi) * vz) / L2));
      m = Math.min(m, Math.hypot(x - xi - vx * t, z - zi - vz * t));
    }
    if (inside || m < margin) return true;
  }
  return false;
}
/** 구멍 고리들(각각 [x,z][])로 거리 지도 텍스처 만들기 */
export function setCuts(rings: [number, number][][]) {
  cutRings = rings;
  if (!rings.length) return;
  const xs = rings.flat().map((p) => p[0]), zs = rings.flat().map((p) => p[1]);
  const x0 = Math.min(...xs) - 2, z0 = Math.min(...zs) - 2, x1 = Math.max(...xs) + 2, z1 = Math.max(...zs) + 2;
  const nx = Math.ceil((x1 - x0) / RES) + 1, nz = Math.ceil((z1 - z0) / RES) + 1;
  const px = new Uint8Array(nx * nz);
  for (const ring of rings) {
    const rx0 = Math.min(...ring.map((p) => p[0])) - 1.5, rx1 = Math.max(...ring.map((p) => p[0])) + 1.5;
    const rz0 = Math.min(...ring.map((p) => p[1])) - 1.5, rz1 = Math.max(...ring.map((p) => p[1])) + 1.5;
    for (let j = Math.max(0, Math.floor((rz0 - z0) / RES)); j <= Math.min(nz - 1, Math.ceil((rz1 - z0) / RES)); j++) {
      const z = z0 + j * RES;
      for (let i = Math.max(0, Math.floor((rx0 - x0) / RES)); i <= Math.min(nx - 1, Math.ceil((rx1 - x0) / RES)); i++) {
        const x = x0 + i * RES;
        let inside = false, m = 1e9;
        for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
          const [ax, az] = ring[b], [bx, bz] = ring[a];
          if ((az > z) !== (bz > z) && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
          const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
          m = Math.min(m, Math.hypot(x - ax - vx * t, z - az - vz * t));
        }
        const sd = Math.max(-1, Math.min(1, inside ? m : -m));
        const v = Math.round((sd * 0.5 + 0.5) * 255);
        if (v > px[j * nx + i]) px[j * nx + i] = v;
      }
    }
  }
  const tex = new THREE.DataTexture(px, nx, nz, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  U.uCutTex.value = tex;
  // 텍셀 가운데 = 표본 점: uv = ((xz − 원점)/RES + 0.5)/n
  U.uCutBox.value.set(x0, z0, nx, nz);
}

/** 재질에 구멍 적용 (onBeforeCompile 이어 붙임) */
export function applyCut<T extends THREE.Material>(m: T): T {
  if (m.userData.cut) return m;
  m.userData.cut = true;
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uCutTex = U.uCutTex; sh.uniforms.uCutBox = U.uCutBox;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCutXZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vCutXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vCutXZ;
uniform sampler2D uCutTex;
uniform vec4 uCutBox;`)
      .replace('void main() {', `void main() {
  if (uCutBox.z > 0.0) {
    vec2 cuv = ((vCutXZ - uCutBox.xy) / ${RES.toFixed(2)} + 0.5) / uCutBox.zw;
    if (cuv.x > 0.0 && cuv.y > 0.0 && cuv.x < 1.0 && cuv.y < 1.0 && texture2D(uCutTex, cuv).r > 0.5) discard;
  }`);
  };
  const withCut=m.onBeforeCompile;
  m.onBeforeCompile=(sh,r)=>{withCut.call(m,sh,r);openingShader(sh);};
  m.customProgramCacheKey = () => `${key.call(m)}|cut|open4`;
  tagMod(m, 'cut', { tex: U.uCutTex, box: U.uCutBox, res: RES }); tagMod(m, 'opening', openingUniforms());
  return m;
}
