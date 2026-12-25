// 하늘 SH 시험: 참조 단위(수평 조도 π)와 지평선 위 하늘의 조도
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SKY, shIrradiance, coneSkyScale } from '../../../src/rendering/gi/sky/skySH.ts';

test('SKY-1 균일 하늘(위 반구): 위 π, 수평 π/2, 아래 0 (L1 로 정확)', () => {
  const sh = SKY.uniformUpper();
  const up = shIrradiance(sh, 0, 1, 0)[0], side = shIrradiance(sh, 1, 0, 0)[0], down = shIrradiance(sh, 0, -1, 0)[0];
  assert.ok(Math.abs(up / Math.PI - 1) < 0.01, `up ${up}`);
  assert.ok(Math.abs(side / (Math.PI / 2) - 1) < 0.03, `side ${side}`);
  assert.ok(Math.abs(down) < 0.05 * Math.PI, `down ${down}`);
});

test('SKY-2 CIE 흐린 하늘: 수평 조도 π (참조 단위)', () => {
  const sh = SKY.cieOvercast();
  const up = shIrradiance(sh, 0, 1, 0)[0];
  assert.ok(Math.abs(up / Math.PI - 1) < 0.01, `E_h ${up} vs π`);
  // 벽 (수평 법선): 정확값 = ∫_{위 반구, n·ω>0} L cos — 수치 적분과 L2 비교 (< 6 %)
  let e = 0; const N = 400000, ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) { const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), x = Math.cos(i * ga) * r; if (y > 0 && x > 0) e += (9 / 7) * (1 + 2 * y) / 3 * x; }
  e *= 4 * Math.PI / N;
  const side = shIrradiance(sh, 1, 0, 0)[0];
  assert.ok(Math.abs(side / e - 1) < 0.06, `벽 ${side.toFixed(3)} vs ${e.toFixed(3)}`);
});

test('SKY-3 원뿔 보정: 탁 트임·고른 하늘 1, CIE 협곡 바닥은 천정 쪽 밝기만큼 (수치 적분 ±1 %)', () => {
  const cie = SKY.cieOvercast(), uni = SKY.uniformUpper();
  // 탁 트임 (ratio 1) → 1
  assert.ok(Math.abs(coneSkyScale(cie, 0, 1, 0, 1)[0] - 1) < 1e-6);
  // 고른 위 반구 하늘 → 원뿔 안 평균 = 반구 평균 → ≈ 1
  for (const r of [0.2, 0.5, 0.8]) { const s = coneSkyScale(uni, 0, 1, 0, r)[0]; assert.ok(Math.abs(s - 1) < 1e-6, `uniform r ${r}: ${s}`); }
  // CIE, 위를 향한 원뿔: 수치 적분 (코사인 무게)
  const L = (cy: number) => (9 / 7) * (1 + 2 * cy) / 3;
  for (const r of [0.28, 0.5, 0.75]) {
    const c = Math.sqrt(1 - r);
    let num = 0, den = 0, hn = 0, hd = 0;
    for (let i = 0; i < 4000; i++) { const t = (i + 0.5) / 4000, w = t; // t = cosθ, dω ∝ dt
      if (t >= c) { num += L(t) * w; den += w; } hn += L(t) * w; hd += w; }
    const exact = (num / den) / (hn / hd), est = coneSkyScale(cie, 0, 1, 0, r)[0];
    assert.ok(Math.abs(est / exact - 1) < 0.01, `CIE r ${r}: 추정 ${est.toFixed(3)} / 정확 ${exact.toFixed(3)}`);
    assert.ok(est > 1.0);
  }
});
