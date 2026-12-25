// 진척도 맵 공통: 점수 계산, 구역 도형([lon,lat] 고리)
import fs from 'node:fs';

/** 진척도 0–100 = 0.7 × 층별 가중 평균 + 0.3 × 합격 지점 비율 */
export function score(a, layers) {
  let s = 0, wsum = 0;
  for (const [k, v] of Object.entries(layers)) { s += (a.layers?.[k] ?? 0) * v.weight; wsum += v.weight; }
  const pass = a.views?.total ? (a.views.passed / a.views.total) * 100 : 0;
  return 0.7 * (s / wsum) + 0.3 * pass;
}
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
/** 심사 지점 좌표 */
export function capturePoints(a) {
  if (a.shape?.type !== 'captures') return [];
  const c = JSON.parse(fs.readFileSync(a.shape.file, 'utf8'));
  return Object.values(c).filter((v) => v && v.lat).map((v) => [v.lon, v.lat]);
}
/** 구역 도형: boundary = 행정 경계 이름, captures = 심사 지점 볼록 껍질 + bufferM */
export function areaRingsLonLat(a, bounds) {
  if (a.shape.type === 'boundary') return bounds.areas.find((q) => q.name === a.shape.name)?.rings ?? [];
  if (a.shape.type === 'captures') {
    const pts = capturePoints(a);
    if (!pts.length) return [];
    const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length, kx = Math.cos((lat0 * Math.PI) / 180);
    const b = a.shape.bufferM ?? 40, dLat = b / 111320, dLon = b / (111320 * kx);
    const blob = [];
    for (const [x, y] of pts) for (let k = 0; k < 16; k++) blob.push([x + dLon * Math.cos((k * Math.PI) / 8), y + dLat * Math.sin((k * Math.PI) / 8)]);
    const h = hull(blob); h.push(h[0]);
    return [h];
  }
  return [];
}
