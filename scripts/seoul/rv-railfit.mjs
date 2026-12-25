// 난간·울타리 이음 고르기 (2026-12-09 조정자 승인): 잰 기둥 점들을 지나는 곧은 선(잔차 ≤ 0.15 m)이면 곧게, 아니면 연석 따라 매끄럽게 (점 이동 ≤ 0.25 m)
//  node scripts/seoul/rv-railfit.mjs <area> [--write]   → 세기: 곧게 / 매끄럽게 / 그대로, 꺾임 수 전후
import fs from 'node:fs';
const [area] = process.argv.slice(2), WRITE = process.argv.includes('--write');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? +process.argv[i + 1] : d; };
const TOL = arg('tol', 0.15), MOVE = arg('move', 0.25);   // 2026-12-10 'Don't over-fit to photos': 자료 오차 ±0.5 m 안이면 곧게·매끄럽게 (--tol 0.5 --move 0.5)
const P = `public/replica/${area}.json`, s = JSON.parse(fs.readFileSync(P, 'utf8'));
const kinks = (L) => { let n = 0; for (let k = 1; k < L.length - 1; k++) { const a = Math.atan2(L[k][0] - L[k - 1][0], L[k][1] - L[k - 1][1]), b = Math.atan2(L[k + 1][0] - L[k][0], L[k + 1][1] - L[k][1]); let d = Math.abs(((b - a) * 180) / Math.PI); if (d > 180) d = 360 - d; if (d > 4 && d < 25) n++; } return n; };
let straight = 0, smooth = 0, kept = 0, k0 = 0, k1 = 0;
for (const o of s.objects) {
  if (o.kind !== 'railing' || o.line.length < 3 || o.noFit) continue;
  const L = o.line; k0 += kinks(L);
  // PCA 곧은 선
  const n = L.length, mx = L.reduce((a, p) => a + p[0], 0) / n, mz = L.reduce((a, p) => a + p[1], 0) / n;
  let sxx = 0, sxz = 0, szz = 0; for (const [x, z] of L) { sxx += (x - mx) ** 2; sxz += (x - mx) * (z - mz); szz += (z - mz) ** 2; }
  const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(th), uz = Math.sin(th);
  const res = Math.max(...L.map(([x, z]) => Math.abs(-(x - mx) * uz + (z - mz) * ux)));
  if (res <= TOL) {
    const t0 = (L[0][0] - mx) * ux + (L[0][1] - mz) * uz, t1 = (L[n - 1][0] - mx) * ux + (L[n - 1][1] - mz) * uz;
    o.line = [[+(mx + ux * t0).toFixed(2), +(mz + uz * t0).toFixed(2)], [+(mx + ux * t1).toFixed(2), +(mz + uz * t1).toFixed(2)]];
    o.fit = `straight (max residual ${res.toFixed(2)} m over ${n} measured points)`; straight++; k1 += 0; continue;
  }
  // 매끄럽게: 끝 고정, 가운데 점을 이웃 평균 쪽으로 (반복), 원래 자리에서 0.25 m 넘게 못 감
  let Q = L.map((p) => [...p]);
  for (let it = 0; it < 30; it++) {
    const R = Q.map((p) => [...p]);
    for (let k = 1; k < n - 1; k++) {
      const ax = (Q[k - 1][0] + Q[k + 1][0]) / 2, az = (Q[k - 1][1] + Q[k + 1][1]) / 2;
      let x = Q[k][0] + 0.5 * (ax - Q[k][0]), z = Q[k][1] + 0.5 * (az - Q[k][1]);
      const dx = x - L[k][0], dz = z - L[k][1], d = Math.hypot(dx, dz); if (d > MOVE) { x = L[k][0] + (dx / d) * MOVE; z = L[k][1] + (dz / d) * MOVE; }
      R[k] = [x, z];
    }
    Q = R;
  }
  const kb = kinks(L), ka = kinks(Q);
  if (ka < kb) { o.line = Q.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)]); o.fit = `smoothed along the kerb (points moved ≤${MOVE} m; kinks ${kb}→${ka})`; smooth++; k1 += ka; }
  else { kept++; k1 += kb; }
}
console.log({ straight, smooth, kept, kinksBefore: k0, kinksAfter: k1 });
if (WRITE) fs.writeFileSync(P, JSON.stringify(s, null, 1));
