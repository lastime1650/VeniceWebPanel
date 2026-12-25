// 거리뷰 두 장 이상에서 같은 물체를 보고 지도 좌표 찾기 (방위선 교차, 최소제곱)
//  node scripts/seoul/rv-locate.mjs <구역> <id|지점번호>:<pan>:<x픽셀> <id|지점번호>:<pan>:<x픽셀> [...]
//  x픽셀 = 1400×860 원본 사진에서 물체의 가로 위치. 사진은 fov 80(세로) → 초점 f = 430/tan(40°) ≈ 512px
//  방위 = pan + atan((x − 700)/f)  (0 = 북, 시계 방향)
import fs from 'node:fs';
import path from 'node:path';
const [area, ...obs] = process.argv.slice(2);
const cap = JSON.parse(fs.readFileSync(path.join('refs', 'roadview', area, 'captures.json'), 'utf8'));
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const F = 430 / Math.tan((40 * Math.PI) / 180);
const lines = obs.map((o) => {
  const [who, pan, px] = o.split(':');
  const r = Object.values(cap).find((c) => c.id.startsWith(who) || (c.points || []).includes(+who));
  if (!r) throw new Error('no pano ' + who);
  const x = (r.lon - 127.115) * KX, z = -(r.lat - 37.5025) * KZ;
  const b = +pan + (Math.atan((+px - 700) / F) * 180) / Math.PI;
  const t = (b * Math.PI) / 180;
  return { x, z, dx: Math.sin(t), dz: -Math.cos(t), b, id: r.id };
});
// Σ (I − d dᵀ)(p − a) = 0
let A = 0, B = 0, C = 0, bx = 0, bz = 0;
for (const l of lines) {
  const a11 = 1 - l.dx * l.dx, a12 = -l.dx * l.dz, a22 = 1 - l.dz * l.dz;
  A += a11; B += a12; C += a22;
  bx += a11 * l.x + a12 * l.z; bz += a12 * l.x + a22 * l.z;
}
const det = A * C - B * B;
const px = (C * bx - B * bz) / det, pz = (A * bz - B * bx) / det;
for (const l of lines) {
  const t = (px - l.x) * l.dx + (pz - l.z) * l.dz, ex = l.x + l.dx * t - px, ez = l.z + l.dz * t - pz;
  console.log(`${l.id.slice(0, 8)} bearing ${l.b.toFixed(1)}° range ${t.toFixed(1)} m miss ${Math.hypot(ex, ez).toFixed(2)} m`);
}
console.log(JSON.stringify({ x: +px.toFixed(2), z: +pz.toFixed(2), lat: +(37.5025 - pz / KZ).toFixed(7), lon: +(127.115 + px / KX).toFixed(7) }));
