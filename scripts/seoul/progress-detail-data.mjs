// 진척도 디테일 뷰 자료: 서울 동(admin_level 8) 경계 + 도로(차도) 중심선·추정 폭 → refs/progress/detail.json
//  도로 면적 = 길이 × 폭 (폭: width 태그 → lanes × 3.2 m → 도로 등급 기본값) — 추정치
//  node scripts/seoul/progress-detail-data.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';

const PBF = path.join('data', 'seoul', 'src', 'south-korea-latest.osm.pbf');
const BOX = { S: 37.40, W: 126.75, N: 37.72, E: 127.20 };           // 서울 + 여유
const OUT = path.join('refs', 'progress', 'detail.json');
const bounds = JSON.parse(fs.readFileSync(path.join('refs', 'progress', 'bounds.json'), 'utf8'));
const seoul = bounds.areas.find((a) => a.name === '서울특별시');

const ROAD_W = { motorway: 22, trunk: 20, primary: 16, secondary: 12, tertiary: 9, unclassified: 6, residential: 6, living_street: 5, service: 4,
  motorway_link: 7, trunk_link: 7, primary_link: 7, secondary_link: 6, tertiary_link: 6 };
const roadWidth = (t) => {
  const w = parseFloat(t.width); if (w > 1 && w < 80) return w;
  const l = parseInt(t.lanes, 10); if (l > 0 && l < 20) return Math.max(3, l * 3.2 + (t.oneway === 'yes' ? 0.5 : 1));
  return ROAD_W[t.highway];
};
const inBox = ([x, y]) => x > BOX.W && x < BOX.E && y > BOX.S && y < BOX.N;
function pip(x, y, rings) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const dongRels = [];                 // { id, name, outer }
const wantWays = new Set();
const roadWays = [];                 // { refs, cls, w, name }
const dongWays = new Map();
const wantNodes = new Set();
const nodes = new Map();

console.log('pass 1: relations (admin_level 8)');
for await (const it of createOSMStream(PBF, { withInfo: false })) {
  for (const e of Array.isArray(it) ? it : [it]) {
    if (e.type !== 'relation' || !e.tags || e.tags.boundary !== 'administrative' || e.tags.admin_level !== '8') continue;
    const outer = (e.members || []).filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === '')).map((m) => m.ref);
    if (!outer.length) continue;
    dongRels.push({ id: e.id, name: e.tags.name || '', outer });
    for (const w of outer) wantWays.add(w);
  }
}
console.log('dong relations', dongRels.length);

console.log('pass 2: ways (dong members + roads)');
for await (const it of createOSMStream(PBF, { withInfo: false })) {
  for (const e of Array.isArray(it) ? it : [it]) {
    if (e.type !== 'way') continue;
    if (wantWays.has(e.id)) { dongWays.set(e.id, e.refs); for (const n of e.refs) wantNodes.add(n); }
    const t = e.tags;
    if (t && t.highway && ROAD_W[t.highway] && t.area !== 'yes' && !(t.highway === 'service' && /parking_aisle|driveway|drive-through/.test(t.service || ''))) {
      roadWays.push({ refs: e.refs, cls: t.highway, w: roadWidth(t), name: t.name || '' });
      for (const n of e.refs) wantNodes.add(n);
    }
  }
}
console.log('roads (all KR)', roadWays.length, 'nodes wanted', wantNodes.size);

console.log('pass 3: nodes');
for await (const it of createOSMStream(PBF, { withInfo: false })) {
  for (const e of Array.isArray(it) ? it : [it]) {
    if (e.type !== 'node' || !wantNodes.has(e.id)) continue;
    nodes.set(e.id, [e.lon, e.lat]);
  }
}
console.log('nodes', nodes.size);

function rings(wayIds) {
  const segs = wayIds.map((w) => dongWays.get(w)).filter((r) => r && r.length > 1).map((r) => r.slice());
  const out = [];
  while (segs.length) {
    let ring = segs.shift(), grew = true;
    while (ring[0] !== ring[ring.length - 1] && grew) {
      grew = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], a = ring[ring.length - 1], b = ring[0];
        if (s[0] === a) ring = ring.concat(s.slice(1));
        else if (s[s.length - 1] === a) ring = ring.concat(s.slice(0, -1).reverse());
        else if (s[s.length - 1] === b) ring = s.slice(0, -1).concat(ring);
        else if (s[0] === b) ring = s.slice(1).reverse().concat(ring);
        else continue;
        segs.splice(i, 1); grew = true; break;
      }
    }
    const pts = ring.map((n) => nodes.get(n)).filter(Boolean);
    if (pts.length > 3) out.push(pts);
  }
  return out;
}

// 로컬 미터 좌표 (원점 = 양재 근처가 아니라 상자 남서 모서리)
const LAT0 = (BOX.S + BOX.N) / 2, KX = Math.cos((LAT0 * Math.PI) / 180), MD = 111320;
const toM = ([lon, lat]) => [Math.round((lon - BOX.W) * KX * MD), Math.round((lat - BOX.S) * MD)];

// 동: 서울 안(중심점 기준)만
const dongs = [];
for (const r of dongRels) {
  const rs = rings(r.outer);
  if (!rs.length) continue;
  const big = rs.reduce((m, q) => (q.length > m.length ? q : m), []);
  const cx = big.reduce((s, p) => s + p[0], 0) / big.length, cy = big.reduce((s, p) => s + p[1], 0) / big.length;
  if (!pip(cx, cy, seoul.rings)) continue;
  dongs.push({ id: r.id, name: r.name, rings: rs.map((q) => q.map(toM)) });
}
console.log('dongs in Seoul', dongs.length);

// 도로: 서울 안 조각만 (점마다 서울 경계 검사 — 경계에 걸친 길은 안쪽 구간만)
const sRings = seoul.rings;
const roads = [];
for (const r of roadWays) {
  const pts = r.refs.map((n) => nodes.get(n)).filter(Boolean);
  if (pts.length < 2 || !pts.some(inBox)) continue;
  let cur = [];
  const flush = () => { if (cur.length > 1) roads.push({ c: r.cls, w: r.w, n: r.name, p: cur.map(toM) }); cur = []; };
  for (const p of pts) { if (pip(p[0], p[1], sRings)) cur.push(p); else flush(); }
  flush();
}
console.log('road pieces in Seoul', roads.length);

// 동별 도로 면적 (조각 중점이 속한 동) — 격자 색인
const G = 500, grid = new Map();
dongs.forEach((d, i) => {
  const xs = d.rings.flat().map((p) => p[0]), ys = d.rings.flat().map((p) => p[1]);
  for (let gx = Math.floor(Math.min(...xs) / G); gx <= Math.floor(Math.max(...xs) / G); gx++)
    for (let gy = Math.floor(Math.min(...ys) / G); gy <= Math.floor(Math.max(...ys) / G); gy++) {
      const k = gx + ',' + gy; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
    }
});
const dongOf = (x, y) => { for (const i of grid.get(Math.floor(x / G) + ',' + Math.floor(y / G)) ?? []) if (pip(x, y, dongs[i].rings)) return i; return -1; };
const roadArea = new Float64Array(dongs.length);
let total = 0;
for (const r of roads) for (let i = 1; i < r.p.length; i++) {
  const [x0, y0] = r.p[i - 1], [x1, y1] = r.p[i], a = Math.hypot(x1 - x0, y1 - y0) * r.w;
  total += a;
  const d = dongOf((x0 + x1) / 2, (y0 + y1) / 2); if (d >= 0) roadArea[d] += a;
}
dongs.forEach((d, i) => { d.roadM2 = Math.round(roadArea[i]); });
console.log('Seoul road area (km²)', (total / 1e6).toFixed(1));

fs.writeFileSync(OUT, JSON.stringify({ source: 'OpenStreetMap (ODbL)', box: BOX, kx: KX, md: MD, widthNote: 'width 태그 → lanes×3.2 m → 등급 기본값 (추정)', totalRoadM2: Math.round(total), dongs, roads }));
console.log('wrote', OUT, (fs.statSync(OUT).size / 1e6).toFixed(1), 'MB');
