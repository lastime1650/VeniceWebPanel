// 복제 구역의 지하차도: OSM 터널 길(tunnel=yes, 지도 자료에서는 빠짐)과 그 끝에 이어진 진입로(지상 길로 그려지는 것)를 찾아
// 가운데 선·폭·깊이로 public/replica/<구역>.json 의 "underpass" 에 씀
//  node scripts/seoul/rv-underpass.mjs <구역> [깊이m=6] [차로당폭=8]
//  · 터널: 두 방향 터널 길의 가운데, 깊이 일정
//  · 진입로(지붕 없는 구간): 터널 끝 마디에서 이어진 길을 끝(지상 합류점)까지, 깊이는 입구 D → 끝 0 (사진: 23·20번 옹벽이 끝으로 갈수록 낮아짐)
//  · widthFix: 진입로 길은 차로 수 표기가 없어 지도에서 18m 로 그려짐 → 사진(11·20·23번: 방향마다 2차로)대로
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
const [area, depthArg = '6', laneArg = '8'] = process.argv.slice(2);
const SPEC = path.join('public', 'replica', `${area}.json`);
const spec = JSON.parse(fs.readFileSync(SPEC, 'utf8'));
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const P = (p) => [(p.lon - 127.115) * KX, -(p.lat - 37.5025) * KZ];
const c = P({ lat: spec.center.lat, lon: spec.center.lon });
const D = +depthArg, W = +laneArg;
const TD = path.join('data', 'seoul', 'region', 'osm-tiles');
const ways = new Map();
for (const f of fs.readdirSync(TD)) {
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(TD, f)) });
  for await (const l of rl) {
    if (!l.includes('"highway"') || !l.includes('"type":"way"')) continue;
    const e = JSON.parse(l);
    if (!e.geometry || ways.has(e.id)) continue;
    const pts = e.geometry.map(P);
    if (!pts.some(([x, z]) => Math.hypot(x - c[0], z - c[1]) < spec.radius + 250)) continue;
    ways.set(e.id, { id: e.id, nodes: e.nodes, t: e.tags, pts });
  }
}
const all = [...ways.values()];
const tunnels = all.filter((w) => w.t.tunnel === 'yes' && /^(motorway|trunk|primary|secondary|tertiary)/.test(w.t.highway) && w.pts.some(([x, z]) => Math.hypot(x - c[0], z - c[1]) < spec.radius + 60));
if (!tunnels.length) { console.log('no tunnel'); process.exit(0); }
const len = (pts) => pts.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
// 선을 한쪽 끝(from)에서부터 step 마다 다시 뽑음
function resample(pts, step) {
  const out = [pts[0]]; let acc = 0, next = step;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az);
    while (next <= acc + L) { const t = (next - acc) / L; out.push([ax + (bx - ax) * t, az + (bz - az) * t]); next += step; }
    acc += L;
  }
  const last = pts[pts.length - 1]; if (Math.hypot(last[0] - out[out.length - 1][0], last[1] - out[out.length - 1][1]) > 0.3) out.push(last);
  return out;
}
// 두 방향 선의 가운데 (둘 다 같은 끝에서 시작하게 맞춘 뒤)
function middle(a, b, step) {
  const ra = resample(a, step), rb = resample(b, step), n = Math.min(ra.length, rb.length);
  const out = [];
  for (let i = 0; i < n; i++) out.push({ x: (ra[i][0] + rb[i][0]) / 2, z: (ra[i][1] + rb[i][1]) / 2, sep: Math.hypot(ra[i][0] - rb[i][0], ra[i][1] - rb[i][1]) });
  return out;
}
const r2 = (v) => +v.toFixed(2);
// 터널 두 방향 짝짓기 (가장 가까운 것끼리)
const used = new Set(), pairs = [];
for (const t of tunnels) {
  if (used.has(t.id)) continue;
  const mid = t.pts[Math.floor(t.pts.length / 2)];
  const o = tunnels.filter((q) => q.id !== t.id && !used.has(q.id)).sort((a, b) => Math.min(...a.pts.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]))) - Math.min(...b.pts.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]))))[0];
  used.add(t.id); if (o) used.add(o.id);
  pairs.push([t, o]);
}
const out = [];
const widthFix = [];
for (const [a, b] of pairs) {
  // a 를 기준 방향으로, b 는 뒤집어 같은 끝에서 시작
  const A = a.pts, B = b ? [...b.pts].reverse() : null;
  const tun = B ? middle(A, B, 4) : resample(A, 4).map(([x, z]) => ({ x, z, sep: 0 }));
  const ramps = [];
  // 두 끝 (a 의 처음 = 입구1, a 의 끝 = 입구2)
  for (const [endA, endB] of [[a.nodes[0], b?.nodes[b.nodes.length - 1]], [a.nodes[a.nodes.length - 1], b?.nodes[0]]]) {
    // 이 입구에 이어진 지상 길 (터널 아닌 것): a 쪽, b 쪽
    const conn = (node) => all.filter((w) => w.t.tunnel !== 'yes' && (w.nodes[0] === node || w.nodes[w.nodes.length - 1] === node));
    const ca = conn(endA)[0], cb = endB != null ? conn(endB)[0] : null;
    if (!ca) continue;
    const fromPortal = (w, node) => (w.nodes[0] === node ? w.pts : [...w.pts].reverse());
    const pa = fromPortal(ca, endA), pb = cb ? fromPortal(cb, endB) : null;
    const L = Math.min(len(pa), pb ? len(pb) : 1e9);
    const mid = pb ? middle(pa, pb, 3) : resample(pa, 3).map(([x, z]) => ({ x, z, sep: 0 }));
    const line = [];
    let s = 0;
    for (let i = 0; i < mid.length; i++) {
      if (i) s += Math.hypot(mid[i].x - mid[i - 1].x, mid[i].z - mid[i - 1].z);
      if (s > L) break;
      const u = s / L, depth = D * (1 - u);
      line.push([r2(mid[i].x), r2(mid[i].z), r2(depth), r2(mid[i].sep / 2 + W / 2 + 0.3)]);
    }
    ramps.push({ ways: [ca.id, cb?.id].filter(Boolean), length: r2(L), line });
    for (const w of [ca, cb]) if (w) widthFix.push({ way: w.id, name: w.t.name || w.t.highway, w: W, line: w.pts.map(([x, z]) => [r2(x), r2(z)]) });
  }
  out.push({
    name: a.t.name || b?.t.name || '지하차도', ways: [a.id, b?.id].filter(Boolean), depth: D,
    tunnel: tun.map((p) => [r2(p.x), r2(p.z), D, r2(p.sep / 2 + W / 2 + 0.3)]),
    ramps,
  });
}
// ── 깊이: 거리뷰 고도(네이버 메타)로. 지상 파노라마의 고도로 지면 높이를 (거리 가중) 짐작하고,
//   지하차도 안·진입로 파노라마(그 지면보다 2m 넘게 낮은 것)의 고도를 바닥으로 → 그 자리 깊이. 사이는 선을 따라 보간, 진입로 끝은 0
const capF = path.join('refs', 'roadview', area, 'captures.json');
if (fs.existsSync(capF)) {
  const caps = Object.values(JSON.parse(fs.readFileSync(capF, 'utf8'))).map((r) => { const [x, z] = P({ lat: r.lat, lon: r.lon }); return { id: r.id, x, z, alt: r.altitude }; }).filter((q) => q.alt != null);
  const idw = (x, z, list) => { let a = 0, w = 0; for (const q of list) { const d = Math.hypot(q.x - x, q.z - z); if (d > 70) continue; const k = 1 / (d * d + 25); a += q.alt * k; w += k; } return w ? a / w : null; };
  // 지하 파노라마 = 터널·진입로 자리(가운데 선에서 반폭 안) 에 있는 것
  const inside = (q) => out.some((u) => [...u.tunnel, ...u.ramps.flatMap((r) => r.line)].some((p) => Math.hypot(p[0] - q.x, p[1] - q.z) < p[3]));
  const outside = caps.filter((q) => !inside(q));
  const low = caps.filter((q) => inside(q) && q.alt < idw(q.x, q.z, outside) - 2);   // 터널 위 지상(7번 등)은 빼고
  const surf = caps.filter((q) => !low.includes(q));
  for (const u of out) {
    // 한 줄로: 서쪽 진입로(끝→입구) + 터널 + 동쪽 진입로(입구→끝)
    const [r0, r1] = u.ramps;
    const chain = [...[...r0.line].reverse().map((p) => ({ p, k: 'r0' })), ...u.tunnel.map((p) => ({ p, k: 't' })), ...r1.line.map((p) => ({ p, k: 'r1' }))];
    const sAt = []; let acc = 0;
    chain.forEach((c, i) => { if (i) acc += Math.hypot(c.p[0] - chain[i - 1].p[0], c.p[1] - chain[i - 1].p[1]); sAt.push(acc); });
    const anchors = [{ s: 0, d: 0 }, { s: acc, d: 0 }];
    for (const q of low) {
      let best = null;
      chain.forEach((c, i) => { const d = Math.hypot(c.p[0] - q.x, c.p[1] - q.z); if (d < c.p[3] + 2 && (!best || d < best.d)) best = { d, i }; });
      if (!best) continue;
      const sfc = idw(q.x, q.z, surf);
      anchors.push({ s: sAt[best.i], d: +(sfc - q.alt).toFixed(2), id: q.id });
    }
    anchors.sort((a, b) => a.s - b.s);
    const depthAt = (s) => { for (let i = 1; i < anchors.length; i++) if (s <= anchors[i].s) { const a = anchors[i - 1], b = anchors[i], t = (s - a.s) / (b.s - a.s || 1); return a.d + (b.d - a.d) * t; } return 0; };
    chain.forEach((c, i) => { c.p[2] = +Math.max(0, depthAt(sAt[i])).toFixed(2); });
    // 터널 안 높이 4.8m + 천장판 0.8m → 깊이 5.6m 이상, 진입로는 입구에서 7% 경사보다 가파르지 않게 (사진 고도는 수십 m 떨어진 지상 파노라마로 짐작한 값이라)
    const MIN = 5.6, GRADE = 0.07;
    for (const p of u.tunnel) p[2] = Math.max(p[2], MIN);
    for (const r of u.ramps) { let s = 0; r.line.forEach((p, i) => { if (i) s += Math.hypot(p[0] - r.line[i - 1][0], p[1] - r.line[i - 1][1]); p[2] = +Math.max(p[2], MIN - GRADE * s, 0).toFixed(2); }); }
    u.depthAnchors = anchors.map((a) => ({ s: +a.s.toFixed(1), depth: a.d, pano: a.id }));
    u.depth = Math.max(...anchors.map((a) => a.d));
  }
}
spec.underpass = out.map((u) => ({ ...u, source: 'OSM tunnel=yes + 이어진 진입로 / 사진: 23번(서쪽 입구) 11번(동쪽 터널 안) 20번(동쪽 진입로)' }));
spec.widthFix = widthFix;
fs.writeFileSync(SPEC, JSON.stringify(spec, null, 1));
for (const u of out) console.log(JSON.stringify(u.depthAnchors), u.name, 'tunnel pts', u.tunnel.length, 'ramps', u.ramps.map((r) => `${r.length}m/${r.line.length}pts ways ${r.ways}`).join(' | '));
console.log('widthFix', widthFix.map((f) => `${f.way}:${f.name}`).join(', '));
