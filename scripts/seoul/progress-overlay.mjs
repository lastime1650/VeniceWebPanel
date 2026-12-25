// 진척도 겹침 자료 → refs/progress/site/data/progress.json (심사할 때마다 다시 — 작은 파일)
//  구역(도형·점수·층·지점·기록), 복제 명세 건물(점 → 그 점을 품은 건물에 색), 동별 진척도(도로 면적 가중)
//  node scripts/seoul/progress-overlay.mjs
import fs from 'node:fs';
import path from 'node:path';
import { score, areaRingsLonLat, capturePoints } from './progress-lib.mjs';

const R = path.join('refs', 'progress');
const det = JSON.parse(fs.readFileSync(path.join(R, 'detail.json'), 'utf8'));
const bounds = JSON.parse(fs.readFileSync(path.join(R, 'bounds.json'), 'utf8'));
const prog = JSON.parse(fs.readFileSync(path.join(R, 'progress.json'), 'utf8'));
const { box: BOX, kx: KX, md: MD } = det;
const toM = (lon, lat) => [+((lon - BOX.W) * KX * MD).toFixed(1), +((lat - BOX.S) * MD).toFixed(1)];
// three.js 서울 맵 로컬 (x 동쪽, z 남쪽) → 위경도
const O = { lat: 37.5025, lon: 127.115 }, OKX = 111320 * Math.cos((O.lat * Math.PI) / 180), OKZ = 110574;
const fromLocal = (x, z) => ({ lat: O.lat - z / OKZ, lon: O.lon + x / OKX });
function pip(x, y, rings) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const L = prog.scale.layers;
const areas = prog.areas.map((a) => {
  const rings = areaRingsLonLat(a, bounds).map((r) => r.map(([lon, lat]) => toM(lon, lat)));
  // 복제 명세 건물 (replica area json 의 parts 중 buildings) — 없앤 건물(remove)은 뺌
  const spec = [];
  const specFile = a.spec && path.join('public', 'replica', a.spec);
  if (specFile && fs.existsSync(specFile)) {
    const main = JSON.parse(fs.readFileSync(specFile, 'utf8'));
    for (const part of main.parts ?? []) {
      const pf = path.join('public', 'replica', part);
      if (!fs.existsSync(pf)) continue;
      const j = JSON.parse(fs.readFileSync(pf, 'utf8'));
      for (const b of j.buildings ?? []) {
        if (!b.key || b.remove) continue;
        const ll = fromLocal(b.key[0], b.key[1]);
        spec.push({ id: b.id, p: toM(ll.lon, ll.lat), s: a.buildingScores?.[b.id] ?? a.layers.buildings });
      }
    }
  }
  return {
    id: a.id, name: a.name, district: a.district, status: a.status, started: a.started,
    p: +score(a, L).toFixed(2), layers: a.layers, views: a.views, history: a.history,
    rings, points: capturePoints(a).map(([lon, lat]) => toM(lon, lat)), center: a.center ? toM(a.center.lon, a.center.lat) : null, spec,
  };
});

// 동별: 복제 구역 안 도로 면적 × 구역 도로 점수 / 동 전체 도로 면적
const G = 500, grid = new Map();
det.dongs.forEach((d, i) => {
  const ps = d.rings.flat(), xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
  for (let gx = Math.floor(Math.min(...xs) / G); gx <= Math.floor(Math.max(...xs) / G); gx++)
    for (let gy = Math.floor(Math.min(...ys) / G); gy <= Math.floor(Math.max(...ys) / G); gy++) {
      const k = gx + ',' + gy; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
    }
});
const dongOf = (x, y) => { for (const i of grid.get(Math.floor(x / G) + ',' + Math.floor(y / G)) ?? []) if (pip(x, y, det.dongs[i].rings)) return i; return -1; };
const abox = areas.map((a) => { const ps = a.rings.flat(); return ps.length ? [Math.min(...ps.map((p) => p[0])), Math.min(...ps.map((p) => p[1])), Math.max(...ps.map((p) => p[0])), Math.max(...ps.map((p) => p[1]))] : [1, 1, 0, 0]; });
const rep = new Float64Array(det.dongs.length), repQ = new Float64Array(det.dongs.length), areaRoad = areas.map(() => 0);
for (const r of det.roads) for (let i = 1; i < r.p.length; i++) {
  const mx = (r.p[i - 1][0] + r.p[i][0]) / 2, my = (r.p[i - 1][1] + r.p[i][1]) / 2;
  for (let k = 0; k < areas.length; k++) {
    const b = abox[k];
    if (mx < b[0] || mx > b[2] || my < b[1] || my > b[3] || !pip(mx, my, areas[k].rings)) continue;
    const a = Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]) * r.w;
    areaRoad[k] += a;
    const d = dongOf(mx, my); if (d >= 0) { rep[d] += a; repQ[d] += a * areas[k].p; }
    break;
  }
}
areas.forEach((a, k) => { a.roadM2 = Math.round(areaRoad[k]); });
const dongs = det.dongs.map((d, i) => ({ rep: Math.round(rep[i]), pq: d.roadM2 ? +(repQ[i] / d.roadM2).toFixed(3) : 0 }));

const out = {
  title: prog.title, updated: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }), scale: prog.scale,
  areas, dongs, repTotal: Math.round(areaRoad.reduce((s, v) => s + v, 0)),
};
fs.mkdirSync(path.join(R, 'site', 'data'), { recursive: true });
fs.writeFileSync(path.join(R, 'site', 'data', 'progress.json'), JSON.stringify(out));
console.log('progress overlay:', areas.map((a) => `${a.name} ${a.p}% spec ${a.spec.length} road ${a.roadM2} m²`).join(' | '));
