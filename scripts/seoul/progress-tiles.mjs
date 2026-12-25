// 진척도 맵 (네이버 지도처럼 확대) 자료 만들기 → refs/progress/site/data/
//  meta.json : 개요용 (시도·시군구·동 경계, 간선 도로, 지도 상자)
//  t/<ix>_<iy>.json : 1 km 칸마다 건물(브이월드 외곽선·높이·용도·이름)과 도로(OSM 중심선·추정 폭·이름)
//  progress.json 은 progress-overlay.mjs 가 따로 (자주 바뀌므로)
//  node scripts/seoul/progress-tiles.mjs      (detail.json 필요: progress-detail-data.mjs)
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.join('refs', 'progress', 'site', 'data');
const det = JSON.parse(fs.readFileSync(path.join('refs', 'progress', 'detail.json'), 'utf8'));
const bounds = JSON.parse(fs.readFileSync(path.join('refs', 'progress', 'bounds.json'), 'utf8'));
const { box: BOX, kx: KX, md: MD } = det;
const toM = (lon, lat) => [(lon - BOX.W) * KX * MD, (lat - BOX.S) * MD];
const T = 2000, Q = 2;          // 2 km 칸 (파일 수를 줄여 한 번에 올리게), 0.5 m 단위 정수
fs.mkdirSync(path.join(OUT, 't'), { recursive: true });

function dp(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / L2));
      const d = Math.hypot(pts[i][0] - ax - t * dx, pts[i][1] - ay - t * dy);
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
/** 칸 원점 기준 0.5 m 정수 + 차분 */
const enc = (pts, ox, oy) => {
  const o = []; let px = 0, py = 0;
  pts.forEach(([x, y], i) => { const qx = Math.round((x - ox) * Q), qy = Math.round((y - oy) * Q); o.push(i ? qx - px : qx, i ? qy - py : qy); px = qx; py = qy; });
  return o;
};
const tiles = new Map();
const tileOf = (x, y) => { const k = `${Math.floor(x / T)}_${Math.floor(y / T)}`; if (!tiles.has(k)) tiles.set(k, { b: [], r: [], names: [] }); return [k, tiles.get(k)]; };
const nameIdx = (t, n) => { if (!n) return -1; let i = t.names.indexOf(n); if (i < 0) { i = t.names.length; t.names.push(n); } return i; };

// ── 건물 (브이월드, 서울 시군구 코드 11xxx)
const USE = ['', '단독주택', '공동주택', '제1종근린생활시설', '제2종근린생활시설', '업무시설', '판매시설', '교육연구시설', '숙박시설', '의료시설', '문화및집회시설', '종교시설', '공장', '창고시설', '운수시설', '노유자시설', '위락시설', '자동차관련시설', '방송통신시설', '발전시설', '교정및군사시설', '관광휴게시설', '묘지관련시설', '위험물저장및처리시설', '동물및식물관련시설', '분뇨및쓰레기처리시설', '수련시설', '운동시설', '자원순환관련시설', '야영장시설'];
const useIdx = (u) => { if (!u) return 0; const i = USE.findIndex((x) => x && u.startsWith(x)); if (i >= 0) return i; USE.push(u); return USE.length - 1; };
let nb = 0;
const VW = path.join('data', 'seoul', 'region', 'vw-tiles');
for (const f of fs.readdirSync(VW)) {
  for (const line of fs.readFileSync(path.join(VW, f), 'utf8').split('\n')) {
    if (!line || !line.includes('"sgg":"11')) continue;
    const v = JSON.parse(line);
    if (!v.r?.[0] || v.r[0].length < 6) continue;
    const ring = [];
    for (let i = 0; i < v.r[0].length; i += 2) ring.push(toM(v.r[0][i + 1], v.r[0][i]));      // r = [lat,lon,lat,lon,…]
    const [k, t] = tileOf(ring[0][0], ring[0][1]);
    const [ix, iy] = k.split('_').map(Number);
    const pts = dp(ring, 0.25);
    t.b.push([Math.round((v.h || 0) * 10), useIdx(v.use), v.fl || 0, nameIdx(t, v.nm), ...enc(pts, ix * T, iy * T)]);
    nb++;
  }
}
console.log('buildings', nb, 'tiles', tiles.size);

// ── 도로 (OSM, detail.json — 이미 로컬 미터)
const CLS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service'];
const major = [];
for (const r of det.roads) {
  const pts = dp(r.p, 0.6);
  const mid = pts[Math.floor(pts.length / 2)];
  const [k, t] = tileOf(mid[0], mid[1]);
  const [ix, iy] = k.split('_').map(Number);
  const c = CLS.indexOf(r.c);
  t.r.push([c, Math.round(r.w * 10), nameIdx(t, r.n), ...enc(pts, ix * T, iy * T)]);
  if (c <= 4 || c === 5) major.push([c, Math.round(r.w * 10), ...enc(dp(r.p, 6), 0, 0)]);
}

// ── 쓰기
let bytes = 0;
for (const [k, t] of tiles) { const s = JSON.stringify(t); bytes += s.length; fs.writeFileSync(path.join(OUT, 't', `${k}.json`), s); }
const simp = (rings, tol) => rings.map((r) => enc(dp(r.map(([lon, lat]) => toM(lon, lat)), tol), 0, 0));
const meta = {
  box: BOX, kx: KX, md: MD, tile: T, q: Q, cls: CLS, use: USE,
  origin: { lat: 37.5025, lon: 127.115, kx: 111320 * Math.cos((37.5025 * Math.PI) / 180), kz: 110574 },    // 서울 맵(three.js) 로컬 좌표 → 위경도
  tiles: [...tiles.keys()],
  admin: bounds.areas.filter((a) => !['개성시', '판문구역'].includes(a.name)).map((a) => ({ n: a.name, l: a.level, g: simp(a.rings, 8) })),
  dongs: det.dongs.map((d) => ({ n: d.name, m2: d.roadM2, g: d.rings.map((r) => enc(dp(r, 3), 0, 0)) })),
  major,
  totalRoadM2: det.totalRoadM2, widthNote: det.widthNote, buildings: nb,
  sources: ['건물: 브이월드 건물 정보 (국토교통부)', '도로·경계: OpenStreetMap (ODbL)'],
};
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta));
console.log('tiles', tiles.size, 'tile MB', (bytes / 1e6).toFixed(1), 'meta MB', (fs.statSync(path.join(OUT, 'meta.json')).size / 1e6).toFixed(2), 'major roads', major.length);
