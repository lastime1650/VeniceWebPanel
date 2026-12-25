// 이문로35길 117번 양방향. 1번 카메라를 원점으로 한 m 좌표.
// OSM w1473489454,9453 / w1455917385,7383의 지붕 + 1·2·117번 거리뷰 교차.
// [서쪽 전면 u,d, 동쪽 전면 u,d, 안쪽 길이(+남/-북)].
// 입면이 안 보이는 뒤편의 평면은 전면 각도를 연장한다.
export const lagGateSpans: readonly number[][] = [
  [-52.58,23.59,-26.96,21.11,2.55],
  [-43.45,26.00,-34.80,25.16,20.8],
  [-55.30,-15.78,-24.30,-18.91,-5.0],
  [-45.70,-21.65,-33.40,-22.90,-19.0],
];
const a=.872/Math.hypot(.872,.489), b=.489/Math.hypot(.872,.489);
export function lagPoint(u:number,d:number) {
  return [-4761.402773261577+a*u-b*d,-10727.767848600211+b*u+a*d];
}
export const lagGateRoofs:number[][] = lagGateSpans.map(([l,f,r,g,depth])=>{
  const t=depth/Math.hypot(r-l,g-f), du=(f-g)*t, dd=(r-l)*t;
  return [...lagPoint(l,f),...lagPoint(r,g),...lagPoint(r+du,g+dd),...lagPoint(l+du,f+dd)];
});
// 109번 GATE 3. OSM w1524795945의 앞선과 101·128동 말단 도형에 맞춘 별도 좌표.
lagGateRoofs.push([-4944.310,-10804.720,-4932.320,-10804.250,-4932.257,-10805.864,-4944.247,-10806.334]);
