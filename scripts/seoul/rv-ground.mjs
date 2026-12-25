// 거리뷰 한 장에서 땅에 닿은 점(기둥 밑동 등) → 지도 x/z: 방위 = pan + atan((x−700)/f), 거리 = 카메라 높이 · f / (y − 430)
//  node scripts/seoul/rv-ground.mjs <구역> <id|지점>:<pan>:<x>:<y> [...] [--cam 2.5]
//  사진 1400×860, tilt 0, f ≈ 512px. 카메라 높이는 차 지붕 파노라마 ≈ 2.5m (rv-align 과 같음) — 먼 점일수록 오차 큼 (y 1px ≈ 거리²/1280 m)
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const ci = args.indexOf('--cam'); const CAM = ci >= 0 ? +args[ci + 1] : 2.5;
const [area, ...obs] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1] === '--cam'));
const cap = JSON.parse(fs.readFileSync(path.join('refs', 'roadview', area, 'captures.json'), 'utf8'));
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574, F = 430 / Math.tan((40 * Math.PI) / 180);
for (const o of obs) {
  const [who, pan, px, py] = o.split(':');
  const r = Object.values(cap).find((c) => c.id.startsWith(who) || (c.points || []).includes(+who));
  if (!r) throw new Error('no pano ' + who);
  const x = (r.lon - 127.115) * KX, z = -(r.lat - 37.5025) * KZ;
  const dx = +px - 700, b = +pan + (Math.atan(dx / F) * 180) / Math.PI, t = (b * Math.PI) / 180;
  const horiz = Math.hypot(F, dx), d = (CAM * horiz) / (+py - 430);
  console.log(`${o}  bearing ${b.toFixed(1)}° range ${d.toFixed(1)} m  → x ${(x + Math.sin(t) * d).toFixed(2)} z ${(z - Math.cos(t) * d).toFixed(2)}`);
}
