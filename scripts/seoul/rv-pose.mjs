// 로드뷰 지점의 카메라 자리: rv-align 과 pr-align 이 같은 함수를 씀 (2026-12-10, 게이트 카메라가 posefix 를 안 써서 p30 에서 1.6 m 어긋났던 것)
//  applyPosefix: refs/roadview/<구역>/posefix.json { "<id 앞부분>": { dx 동+, dz 남+ (m), dh 방위 더하기 (도) } } 를 meta 에 적용
//  CAM_SURF_JS: 페이지 안에서 window.__rvCamY(c, g0) = 발밑 실제 표면(차도·보도) + RIG_H (지형 기준이면 0.13 m 낮음)
import fs from 'node:fs';
import path from 'node:path';

/** 네이버 거리뷰 카메라 높이 (발밑 표면 위): 길 세션이 트인 곳 사진 145장에서 맞춘 값 2.65 m ± 0.03, 찍은 날 상관없이 한 값 (2026-12-10) */
export const RIG_H = 2.65;

export function applyPosefix(area, id, m) {
  let POSE = null;
  try { const t = JSON.parse(fs.readFileSync(path.join('refs', 'roadview', area, 'posefix.json'), 'utf8')); const k = Object.keys(t).find((q) => id.startsWith(q)); POSE = k ? t[k] : null; } catch { POSE = null; }
  if (POSE) {
    const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
    m.lon += (POSE.dx || 0) / KX; m.lat -= (POSE.dz || 0) / KZ;
    console.log(`posefix ${id.slice(0, 6)} dx ${POSE.dx || 0} dz ${POSE.dz || 0} dh ${POSE.dh || 0}`);
  }
  return POSE;
}

/** 지점별 카메라 높이: posefix 의 rigH (있으면), 아니면 RIG_H */
export const rigOf = (pose) => (pose && typeof pose.rigH === 'number' ? pose.rigH : RIG_H);

/** 페이지에 넣는 함수: 카메라 높이 = 발밑 가장 낮은 '지형 위' 표면(≥ +0.05, 차도 0.135 / 보도) + RIG_H + dy.
 *  광선은 셰이더 discard 를 무시해 차도 위 숨은 보도판(0.26)에도 맞으므로 처음 맞은 것이 아니라 가장 낮은 것 */
export const CAM_SURF_JS = `window.__rvCamY = (c, g0, dy = 0, rigH = ${RIG_H}) => {
  const L = window.__lab; let gs = g0; const T = L.THREE || window.THREE;
  if (T) { const rc = new T.Raycaster(new T.Vector3(c.x, g0 + 3, c.z), new T.Vector3(0, -1, 0), 0, 3.4); const ms = []; L.scene.traverse((o) => { if (o.isMesh && o.visible && !o.isSprite) ms.push(o); });
    let best = null; for (const h of rc.intersectObjects(ms, false)) { const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : null; const y = h.point.y; if (y < g0 + 0.6 && y >= g0 + 0.05 && (!n || Math.abs(n.y) > 0.8) && (best === null || y < best)) best = y; }
    if (best !== null) gs = best; }
  window.__rvSurf = gs - g0;
  return gs + rigH + dy;   // rigH: posefix 의 지점별 값 (지하 파노라마 2.36, 2026-12-10 결정 B), 없으면 RIG_H
};`;
