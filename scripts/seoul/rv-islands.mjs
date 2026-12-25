// 복제 구역의 교통섬 후보: 지도 찻길(연석 있는 길, 폭 6m 이상)을 streetField 와 같은 방식으로 합쳐
// "찻길 밖(d ≥ 0)인데 찻길에 둘러싸인 작은 땅" 을 찾음 → 외곽선(연석 d=0)·넓이·가운데
//  node scripts/seoul/rv-islands.mjs <구역>   (dev 서버 5173 이 떠 있어야 함: /api/seoul/chunk)
//  결과: refs/roadview/<구역>/islands.json + islands.png(위에서 본 그림, 번호)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { normalizeOneway } from '../../src/character/world/seoul/roadMarks.ts';   // 지도와 같은 폭 맞춤
const area = process.argv[2];
const spec = JSON.parse(fs.readFileSync(path.join('public', 'replica', `${area}.json`), 'utf8'));
// parts (<구역>.roads.json …) 의 배열 칸은 이어 붙임 — replica.ts 와 같음 (widthFix 는 길 세션 조각에 있음)
for (const part of spec.parts ?? []) {
  const pp = path.join('public', 'replica', part); if (!fs.existsSync(pp)) continue;
  const q = JSON.parse(fs.readFileSync(pp, 'utf8'));
  for (const [k, v] of Object.entries(q)) spec[k] = Array.isArray(v) && Array.isArray(spec[k]) ? [...spec[k], ...v] : v;
}
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const toLocal = (lat, lon) => ({ x: (lon - 127.115) * KX, z: -(lat - 37.5025) * KZ });
const c = toLocal(spec.center.lat, spec.center.lon), R = spec.radius + 30;
const CHUNK = 200;
const CAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
const roads = [];
// 지도(seoulWorld.fetchChunk)와 같은 길 폭: 복제 구역 widthFix → 일방 두 쪽 맞춤 (칸마다)
// replica.ts shiftRoad 와 같은 식: 방향의 오른쪽이 +
const shiftRoad = (p, d) => { const n = p.length / 2, q = p.slice(); for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); let dx = q[b * 2] - q[a * 2], dz = q[b * 2 + 1] - q[a * 2 + 1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L; p[i * 2] = q[i * 2] - dz * d; p[i * 2 + 1] = q[i * 2 + 1] + dx * d; } };
const fixLine = (p, f) => { for (let k = 0; k < p.length; k += 2) { let m = 1e9; for (let i = 0; i + 1 < f.line.length; i++) { const [ax, az] = f.line[i], [bx, bz] = f.line[i + 1], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1; const t = Math.max(0, Math.min(1, ((p[k] - ax) * vx + (p[k + 1] - az) * vz) / L2)); m = Math.min(m, Math.hypot(p[k] - ax - vx * t, p[k + 1] - az - vz * t)); } if (m >= 1) return false; } return true; };
for (let i = Math.floor((c.x - R) / CHUNK); i <= Math.floor((c.x + R) / CHUNK); i++) for (let j = Math.floor((c.z - R) / CHUNK); j <= Math.floor((c.z + R) / CHUNK); j++) {
  const raw = await (await fetch(`http://localhost:5173/api/seoul/chunk?cx=${i}&cz=${j}`)).json();
  for (const r of raw.r) for (const f of spec.widthFix ?? []) if (fixLine(r[2], f)) { r[1] = f.w; if (f.off) shiftRoad(r[2], f.off); break; }
  normalizeOneway(raw.r);
  raw.r.forEach(([kind, w, pts, flags, name], ri) => { if (CAR.has(kind) && kind !== 'service' && kind !== 'motorway' && w >= 6) roads.push({ pts, w, id: i * 1e6 + j * 1e4 + ri, kind, name, flags }); });
}
// streetField 와 같은 거리 (smin K=3, 같은 길 조각끼리는 min)
const K = 3, smin = (a, b) => { const h = Math.max(K - Math.abs(a - b), 0) / K; return Math.min(a, b) - h * h * K * 0.25; };
const STEP = 0.5, N = Math.ceil((2 * R) / STEP) + 1, X0 = c.x - R, Z0 = c.z - R;
const segs = [];
for (const r of roads) for (let k = 0; k + 3 < r.pts.length; k += 2) segs.push([r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3], r.w / 2, r.id]);
segs.sort((a, b) => a[5] - b[5]);
const d = new Float32Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = X0 + i * STEP, z = Z0 + j * STEP;
  let total = 10, cur = 10, curId = null;
  for (const [ax, az, bx, bz, hw, id] of segs) {
    if (x < Math.min(ax, bx) - hw - 8 || x > Math.max(ax, bx) + hw + 8 || z < Math.min(az, bz) - hw - 8 || z > Math.max(az, bz) + hw + 8) continue;
    const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)) : 0;
    const dist = Math.hypot(x - ax - vx * t, z - az - vz * t) - hw;
    if (id !== curId) { if (curId !== null) total = smin(total, cur); cur = dist; curId = id; } else if (dist < cur) cur = dist;
  }
  if (curId !== null) total = smin(total, cur);
  d[j * N + i] = Math.max(-6, Math.min(10, total));
}
// d ≥ 0 인 칸을 이어 붙여 영역으로; 그림 테두리에 닿으면 섬 아님(길 밖 넓은 땅)
const lab = new Int32Array(N * N).fill(-1);
const regions = [];
for (let s = 0; s < N * N; s++) {
  if (lab[s] >= 0 || d[s] < 0) continue;
  const id = regions.length, q = [s]; lab[s] = id;
  let n = 0, edge = false, sx = 0, sz = 0;
  while (q.length) {
    const k = q.pop(); n++; const i = k % N, j = (k / N) | 0; sx += i; sz += j;
    if (i === 0 || j === 0 || i === N - 1 || j === N - 1) edge = true;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= N || b >= N) continue;
      const kk = b * N + a; if (lab[kk] < 0 && d[kk] >= 0) { lab[kk] = id; q.push(kk); }
    }
  }
  regions.push({ id, n, edge, cx: X0 + (sx / n) * STEP, cz: Z0 + (sz / n) * STEP });
}
const islands = regions.filter((r) => !r.edge && r.n * STEP * STEP < 4000 && r.n * STEP * STEP > 4 && Math.hypot(r.cx - c.x, r.cz - c.z) < spec.radius + 15);
// 외곽선: 그 영역 칸의 경계(d=0 근처)를 marching squares 로 → 선분 → 고리
function ring(rid) {
  const inside = (i, j) => i >= 0 && j >= 0 && i < N && j < N && lab[j * N + i] === rid;
  const val = (i, j) => (inside(i, j) ? d[j * N + i] : -1);
  const segsOut = [];
  for (let j = -1; j < N; j++) for (let i = -1; i < N; i++) {
    const a = val(i, j), b = val(i + 1, j), cc = val(i + 1, j + 1), e = val(i, j + 1);
    const code = (a >= 0 ? 1 : 0) | (b >= 0 ? 2 : 0) | (cc >= 0 ? 4 : 0) | (e >= 0 ? 8 : 0);
    if (code === 0 || code === 15) continue;
    const L = (i0, j0, v0, i1, j1, v1) => { const t = v0 / (v0 - v1); return [X0 + (i0 + (i1 - i0) * t) * STEP, Z0 + (j0 + (j1 - j0) * t) * STEP]; };
    const p = [];
    if ((a >= 0) !== (b >= 0)) p.push(L(i, j, a, i + 1, j, b));
    if ((b >= 0) !== (cc >= 0)) p.push(L(i + 1, j, b, i + 1, j + 1, cc));
    if ((cc >= 0) !== (e >= 0)) p.push(L(i + 1, j + 1, cc, i, j + 1, e));
    if ((e >= 0) !== (a >= 0)) p.push(L(i, j + 1, e, i, j, a));
    for (let k = 0; k + 1 < p.length; k += 2) segsOut.push([p[k], p[k + 1]]);
  }
  // 이어 붙이기
  const key = (q) => `${q[0].toFixed(3)},${q[1].toFixed(3)}`;
  const adj = new Map();
  for (const [p, q] of segsOut) { for (const [u, v] of [[p, q], [q, p]]) { const kk = key(u); if (!adj.has(kk)) adj.set(kk, []); adj.get(kk).push(v); } }
  const used = new Set(); let best = [];
  for (const [p0] of segsOut) {
    if (used.has(key(p0))) continue;
    const out = [p0]; used.add(key(p0)); let cur = p0;
    for (;;) { const nx = (adj.get(key(cur)) || []).find((v) => !used.has(key(v))); if (!nx) break; used.add(key(nx)); out.push(nx); cur = nx; }
    if (out.length > best.length) best = out;
  }
  // 0.5 m 간격으로 줄임 (Douglas–Peucker 대신 간단히: 0.4 m 이상 꺾이는 점만)
  const simp = [best[0]];
  for (let k = 1; k < best.length; k++) { const l = simp[simp.length - 1]; if (Math.hypot(best[k][0] - l[0], best[k][1] - l[1]) > 0.9) simp.push(best[k]); }
  return simp.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)]);
}
const near = (x, z) => roads.map((r) => { let m = 1e9; for (let k = 0; k + 3 < r.pts.length; k += 2) { const ax = r.pts[k], az = r.pts[k + 1], vx = r.pts[k + 2] - ax, vz = r.pts[k + 3] - az, L2 = vx * vx + vz * vz || 1; const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)); m = Math.min(m, Math.hypot(x - ax - vx * t, z - az - vz * t) - r.w / 2); } return { name: r.name || r.kind, m }; }).filter((q) => q.m < 6).map((q) => q.name);
const res = islands.map((r, k) => {
  let maxD = 0; for (let s = 0; s < N * N; s++) if (lab[s] === r.id) maxD = Math.max(maxD, d[s]);
  return { n: k + 1, area: +(r.n * STEP * STEP).toFixed(1), cx: +r.cx.toFixed(1), cz: +r.cz.toFixed(1), maxInset: +maxD.toFixed(1), roads: [...new Set(near(r.cx, r.cz))], ring: ring(r.id) };
});
const OUT = path.join('refs', 'roadview', area);
fs.writeFileSync(path.join(OUT, 'islands.json'), JSON.stringify({ center: c, islands: res }, null, 1));
// 그림 (PNG, 0.5 m/px): 찻길 회색, 인도 밝게, 섬 초록, 번호 대신 섬마다 다른 밝기
const W = N, img = Buffer.alloc(W * W * 3);
const isl = new Map(islands.map((r, k) => [r.id, k]));
for (let s = 0; s < N * N; s++) {
  let col = d[s] < 0 ? [70, 70, 75] : d[s] < 3.4 ? [190, 185, 175] : [235, 232, 225];
  if (isl.has(lab[s])) { const k = isl.get(lab[s]); col = [40 + (k * 53) % 120, 150 + (k * 31) % 90, 60]; }
  img.set(col, s * 3);
}
// 계획 지점 표시 (빨간 점)
const plan = JSON.parse(fs.readFileSync(path.join(OUT, 'plan.json'), 'utf8'));
for (const p of plan.points) { const i = Math.round((p.x - X0) / STEP), j = Math.round((p.z - Z0) / STEP); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < N && jj < N) img.set([220, 30, 30], (jj * N + ii) * 3); } }
const crc = (buf) => { let cc = ~0; for (const b of buf) { cc ^= b; for (let k = 0; k < 8; k++) cc = (cc >>> 1) ^ (0xedb88320 & -(cc & 1)); } return ~cc >>> 0; };
const chunk = (t, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(t), data]); const cb = Buffer.alloc(4); cb.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cb]); };
const rows = []; for (let j = 0; j < W; j++) rows.push(Buffer.from([0]), img.subarray(j * W * 3, (j + 1) * W * 3));
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync(path.join(OUT, 'islands.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]));
console.log(`grid ${N}×${N} @${STEP}m, roads ${roads.length}`);
for (const r of res) console.log(r.n, `${r.area} m²`, `(${r.cx}, ${r.cz})`, `inset ${r.maxInset}`, r.roads.join('/'), `ring ${r.ring.length}`);
