// 진척도 디테일 뷰: refs/progress/{detail,bounds,progress}.json → refs/progress/seoul-progress-detail.html (한 파일, 확대·이동)
//  서울 동 경계 + 도로 면적(폭 × 길이, 추정) + 복제 구역 색 · 동별 복제 도로 면적과 진척도
//  node scripts/seoul/progress-detail.mjs   (progress-map.mjs 가 끝에 같이 부름)
import fs from 'node:fs';
import path from 'node:path';
import { score, areaRingsLonLat } from './progress-lib.mjs';

const DIR = path.join('refs', 'progress');
const det = JSON.parse(fs.readFileSync(path.join(DIR, 'detail.json'), 'utf8'));
const bounds = JSON.parse(fs.readFileSync(path.join(DIR, 'bounds.json'), 'utf8'));
const prog = JSON.parse(fs.readFileSync(path.join(DIR, 'progress.json'), 'utf8'));
const { box: BOX, kx: KX, md: MD } = det;
const toM = ([lon, lat]) => [Math.round((lon - BOX.W) * KX * MD), Math.round((lat - BOX.S) * MD)];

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
function pip(x, y, rings) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const flat = (ring) => { const o = [ring[0][0], ring[0][1]]; for (let i = 1; i < ring.length; i++) o.push(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]); return o; };

// ── 진척 구역 (로컬 미터)
const areas = prog.areas.map((a) => {
  const rings = areaRingsLonLat(a, bounds).map((r) => r.map(toM));
  return { id: a.id, name: a.name, p: score(a, prog.scale.layers), rings };
});

// ── 도로: 단순화 + 구역 안 도로 면적
const CLS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service'];
const areaRoad = areas.map(() => 0);
const dongRep = new Float64Array(det.dongs.length), dongRepQ = new Float64Array(det.dongs.length);
// 동 격자 색인
const G = 500, grid = new Map();
det.dongs.forEach((d, i) => {
  const ps = d.rings.flat(), xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
  for (let gx = Math.floor(Math.min(...xs) / G); gx <= Math.floor(Math.max(...xs) / G); gx++)
    for (let gy = Math.floor(Math.min(...ys) / G); gy <= Math.floor(Math.max(...ys) / G); gy++) {
      const k = gx + ',' + gy; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
    }
});
const dongOf = (x, y) => { for (const i of grid.get(Math.floor(x / G) + ',' + Math.floor(y / G)) ?? []) if (pip(x, y, det.dongs[i].rings)) return i; return -1; };
const abox = areas.map((a) => { const ps = a.rings.flat(); return [Math.min(...ps.map((p) => p[0])), Math.min(...ps.map((p) => p[1])), Math.max(...ps.map((p) => p[0])), Math.max(...ps.map((p) => p[1]))]; });

const roadsOut = [];
for (const r of det.roads) {
  const pts = dp(r.p, 1.5);
  // 구역 안 조각 (중점 기준)
  let tag = -1;
  for (let i = 1; i < r.p.length; i++) {
    const mx = (r.p[i - 1][0] + r.p[i][0]) / 2, my = (r.p[i - 1][1] + r.p[i][1]) / 2;
    for (let k = 0; k < areas.length; k++) {
      const b = abox[k];
      if (mx < b[0] || mx > b[2] || my < b[1] || my > b[3] || !pip(mx, my, areas[k].rings)) continue;
      const a = Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]) * r.w;
      areaRoad[k] += a; tag = k;
      const d = dongOf(mx, my); if (d >= 0) { dongRep[d] += a; dongRepQ[d] += a * areas[k].p; }
      break;
    }
  }
  roadsOut.push([CLS.indexOf(r.c), Math.round(r.w * 10), tag, ...flat(pts)]);
}

// ── 동·구·서울 경계
const dongsOut = det.dongs.map((d, i) => ({
  n: d.name, r: d.roads ?? undefined, m2: d.roadM2, rep: Math.round(dongRep[i]),
  pq: d.roadM2 ? +(dongRepQ[i] / d.roadM2).toFixed(3) : 0,       // 동 진척도 = Σ(복제 도로 면적 × 구역 진척도) / 동 전체 도로 면적
  g: d.rings.map((q) => flat(dp(q, 4))),
}));
const seoulGu = bounds.areas.filter((a) => a.level === 6).map((a) => ({ a, c: a.rings[0] }))
  .filter(({ c }) => { const x = c.reduce((s, p) => s + p[0], 0) / c.length, y = c.reduce((s, p) => s + p[1], 0) / c.length; return pip(x, y, bounds.areas.find((q) => q.name === '서울특별시').rings); })
  .map(({ a }) => ({ n: a.name, g: a.rings.map((q) => flat(dp(q.map(toM), 6))) }));
const seoul = bounds.areas.find((a) => a.name === '서울특별시').rings.map((q) => flat(dp(q.map(toM), 6)));

const data = {
  cls: CLS, areas: areas.map((a, k) => ({ id: a.id, name: a.name, p: +a.p.toFixed(2), roadM2: Math.round(areaRoad[k]), g: a.rings.map(flat) })),
  dongs: dongsOut, gu: seoulGu, seoul, roads: roadsOut, totalRoadM2: det.totalRoadM2, widthNote: det.widthNote,
  repTotal: Math.round(areaRoad.reduce((s, v) => s + v, 0)),
};

const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<title>서울 실사 복제 진척도 — 디테일 (동·도로 면적)</title>
<style>
  :root{color-scheme:light}
  html,body{margin:0;height:100%;background:#fff;color:#222;font:13px/1.45 "Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif}
  #wrap{position:fixed;inset:0;display:flex;flex-direction:column}
  header{padding:10px 14px;border-bottom:1px solid #eee;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
  header h1{font-size:16px;margin:0} header a{color:#555}
  .btn{border:1px solid #ccc;background:#fff;border-radius:6px;padding:4px 10px;font:inherit;cursor:pointer}
  .btn:hover{background:#f4f4f4}
  #view{flex:1;position:relative;overflow:hidden;touch-action:none;cursor:grab}
  canvas{position:absolute;inset:0;width:100%;height:100%}
  #info{position:absolute;right:12px;top:12px;width:270px;background:rgba(255,255,255,.96);border:1px solid #ddd;border-radius:8px;padding:10px 12px;box-shadow:0 2px 10px rgba(0,0,0,.06)}
  #info h2{font-size:14px;margin:0 0 4px} #info .row{display:flex;justify-content:space-between;gap:8px} #info .muted{color:#777}
  #legend{position:absolute;left:12px;bottom:12px;background:rgba(255,255,255,.96);border:1px solid #ddd;border-radius:8px;padding:8px 10px;width:280px}
  .ramp{height:10px;border:1px solid #ddd;margin:4px 0}
  .lg{display:flex;justify-content:space-between;color:#555;font-size:11.5px}
  @media (max-width:640px){#info{left:12px;right:12px;width:auto;top:auto;bottom:86px}#legend{left:12px;right:12px;width:auto}}
</style></head><body><div id="wrap">
<header><h1>서울 실사 복제 진척도 · 디테일</h1><a href="seoul-progress.html">← 전체 지도</a>
<span id="jumps"></span><button class="btn" id="fit">서울 전체</button>
<label><input type="checkbox" id="showRoads" checked> 도로 면적</label><label><input type="checkbox" id="showDong" checked> 동 경계</label></header>
<div id="view"><canvas id="cv"></canvas>
<div id="info"><h2>서울특별시</h2><div class="muted">동을 누르거나 위에 올리면 자세히 보입니다.</div></div>
<div id="legend"><b>색 = 진척도</b><div class="ramp" id="ramp"></div><div class="lg"><span>개발 착수</span><span>99.9999% 실사 동일</span></div>
<div class="lg" style="margin-top:4px"><span>회색 띠 = 도로 면적 (폭 × 길이, 추정)</span><span>흰색 = 착수 전</span></div></div>
</div></div>
<script>
const D = ${JSON.stringify(data)};
const color = (p) => { const t = Math.max(0, Math.min(1, p / 100)); return 'hsl(' + (56 * (1 - t)).toFixed(1) + ' ' + (92 + 6 * t).toFixed(0) + '% ' + (88 - 58 * Math.pow(t, 1.3)).toFixed(1) + '%)'; };
document.getElementById('ramp').style.background = 'linear-gradient(90deg,' + Array.from({ length: 11 }, (_, i) => color(i * 10) + ' ' + i * 10 + '%').join(',') + ')';
const unflat = (f) => { const o = [[f[0], f[1]]]; for (let i = 2; i < f.length; i += 2) o.push([o[o.length - 1][0] + f[i], o[o.length - 1][1] + f[i + 1]]); return o; };
const bboxOf = (rs) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const r of rs) for (const [x, y] of r) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; } return [a, b, c, d]; };
const dongs = D.dongs.map((d) => { const rs = d.g.map(unflat); const b = bboxOf(rs); return { ...d, rs, b, c: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] }; });
const gu = D.gu.map((g) => { const rs = g.g.map(unflat); const b = bboxOf(rs); return { ...g, rs, b }; });
const seoul = D.seoul.map(unflat);
const areas = D.areas.map((a) => { const rs = a.g.map(unflat); return { ...a, rs, b: bboxOf(rs) }; });
const roads = D.roads.map((r) => { const pts = unflat(r.slice(3)); return { c: r[0], w: r[1] / 10, t: r[2], pts, b: bboxOf([pts]) }; });
const MAJOR = 5;   // cls index < 5 = 간선
const fmtM2 = (m) => m >= 1e6 ? (m / 1e6).toFixed(2) + ' km²' : Math.round(m).toLocaleString('ko-KR') + ' m²';
const sb = bboxOf(seoul);

const cv = document.getElementById('cv'), ctx = cv.getContext('2d'), view = document.getElementById('view');
let W = 0, H = 0, dpr = 1, s = 1, ox = 0, oy = 0;    // 화면 = (x*s+ox, H-(y*s+oy))
function resize() { dpr = window.devicePixelRatio || 1; W = view.clientWidth; H = view.clientHeight; cv.width = W * dpr; cv.height = H * dpr; draw(); }
function fit(b, pad = 30) { s = Math.min((W - pad * 2) / (b[2] - b[0]), (H - pad * 2) / (b[3] - b[1])); ox = (W - (b[2] - b[0]) * s) / 2 - b[0] * s; oy = (H - (b[3] - b[1]) * s) / 2 - b[1] * s; draw(); }
const X = (x) => x * s + ox, Y = (y) => H - (y * s + oy);
const vis = (b) => X(b[2]) >= 0 && X(b[0]) <= W && Y(b[1]) >= 0 && Y(b[3]) <= H;
function ring(r) { ctx.moveTo(X(r[0][0]), Y(r[0][1])); for (let i = 1; i < r.length; i++) ctx.lineTo(X(r[i][0]), Y(r[i][1])); ctx.closePath(); }
let hover = -1, pinned = -1;
function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  const showRoads = document.getElementById('showRoads').checked, showDong = document.getElementById('showDong').checked;
  // 동 채움 (동 진척도)
  for (const d of dongs) { if (!d.pq || !vis(d.b)) continue; ctx.beginPath(); d.rs.forEach(ring); ctx.fillStyle = color(d.pq); ctx.globalAlpha = 0.55; ctx.fill('evenodd'); ctx.globalAlpha = 1; }
  // 복제 구역
  for (const a of areas) { if (!vis(a.b)) continue; ctx.beginPath(); a.rs.forEach(ring); ctx.fillStyle = color(a.p); ctx.globalAlpha = 0.85; ctx.fill('evenodd'); ctx.globalAlpha = 1; ctx.strokeStyle = color(Math.min(100, a.p + 25)); ctx.lineWidth = 1.2; ctx.stroke(); }
  // 도로 면적: 실제 폭으로 (멀리선 간선만, 최소 0.4px)
  if (showRoads) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const minor = s > 0.08;
    for (const pass of [0, 1]) for (const r of roads) {
      if ((pass === 0) !== (r.t < 0)) continue;
      if (!minor && r.c >= MAJOR && r.c !== 5 && r.c !== 6) continue;
      if (!vis(r.b)) continue;
      ctx.beginPath(); ctx.moveTo(X(r.pts[0][0]), Y(r.pts[0][1])); for (let i = 1; i < r.pts.length; i++) ctx.lineTo(X(r.pts[i][0]), Y(r.pts[i][1]));
      ctx.lineWidth = Math.max(r.c < MAJOR ? 0.7 : 0.4, r.w * s);
      ctx.strokeStyle = r.t >= 0 ? color(Math.min(100, areas[r.t].p + 30)) : (r.c < MAJOR ? '#b9b9b9' : '#d4d4d4');
      ctx.stroke();
    }
  }
  // 동 경계·이름
  if (showDong && s > 0.025) {
    ctx.strokeStyle = '#c4c4c4'; ctx.lineWidth = 0.6; ctx.setLineDash([3, 3]);
    ctx.beginPath(); for (const d of dongs) if (vis(d.b)) d.rs.forEach(ring); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.strokeStyle = '#8f8f8f'; ctx.lineWidth = 1; ctx.beginPath(); for (const g of gu) if (vis(g.b)) g.rs.forEach(ring); ctx.stroke();
  ctx.strokeStyle = '#333'; ctx.lineWidth = 1.8; ctx.beginPath(); seoul.forEach(ring); ctx.stroke();
  const sel = pinned >= 0 ? pinned : hover;
  if (sel >= 0) { ctx.beginPath(); dongs[sel].rs.forEach(ring); ctx.strokeStyle = '#1d4ed8'; ctx.lineWidth = 2; ctx.stroke(); }
  // 이름
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (s > 0.06 && showDong) { ctx.font = '11px "Malgun Gothic",sans-serif'; ctx.fillStyle = '#666'; for (const d of dongs) { if (!vis(d.b)) continue; const w = (d.b[2] - d.b[0]) * s; if (w < 40) continue; ctx.fillText(d.n, X(d.c[0]), Y(d.c[1])); } }
  else { ctx.font = '12px "Malgun Gothic",sans-serif'; ctx.fillStyle = '#555'; for (const g of gu) { const c = [(g.b[0] + g.b[2]) / 2, (g.b[1] + g.b[3]) / 2]; ctx.fillText(g.n, X(c[0]), Y(c[1])); } }
  ctx.font = 'bold 12px "Malgun Gothic",sans-serif'; ctx.fillStyle = '#222';
  for (const a of areas) { if (!vis(a.b)) continue; const cx = X((a.b[0] + a.b[2]) / 2), cy = Y(a.b[3]) - 10; ctx.fillText(a.name + ' ' + a.p.toFixed(1) + '%', cx, cy); }
  // 축척
  const nice = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].find((m) => m * s > 70) ?? 10000;
  ctx.fillStyle = '#333'; ctx.fillRect(W - 24 - nice * s, H - 18, nice * s, 3); ctx.font = '11px sans-serif'; ctx.fillText(nice >= 1000 ? nice / 1000 + ' km' : nice + ' m', W - 24 - nice * s / 2, H - 28);
}
function pip(x, y, rs) { let inside = false; for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; } return inside; }
function pick(px, py) { const x = (px - ox) / s, y = (H - py - oy) / s; for (let i = 0; i < dongs.length; i++) { const b = dongs[i].b; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (pip(x, y, dongs[i].rs)) return i; } return -1; }
function info(i) {
  const el = document.getElementById('info');
  if (i < 0) { el.innerHTML = '<h2>서울특별시</h2><div class="row"><span>전체 도로 면적</span><b>' + fmtM2(D.totalRoadM2) + '</b></div><div class="row"><span>복제 구역 도로 면적</span><b>' + fmtM2(D.repTotal) + '</b></div><div class="row"><span>도로 면적 기준 복제 비율</span><b>' + (D.repTotal / D.totalRoadM2 * 100).toFixed(3) + '%</b></div>' + areas.map((a) => '<div class="row"><span><span style="display:inline-block;width:10px;height:10px;background:' + color(a.p) + ';border:1px solid #ccc"></span> ' + a.name + '</span><b>' + a.p.toFixed(1) + '% · ' + fmtM2(a.roadM2) + '</b></div>').join('') + '<div class="muted" style="margin-top:6px">' + D.widthNote + '</div>'; return; }
  const d = dongs[i];
  el.innerHTML = '<h2>' + d.n + '</h2><div class="row"><span>도로 면적 (추정)</span><b>' + fmtM2(d.m2) + '</b></div><div class="row"><span>복제 구역 안 도로</span><b>' + fmtM2(d.rep) + (d.m2 ? ' (' + (d.rep / d.m2 * 100).toFixed(1) + '%)' : '') + '</b></div><div class="row"><span>동 진척도</span><b>' + (d.pq || 0).toFixed(2) + '%</b></div><div class="muted" style="margin-top:6px">동 진척도 = Σ(복제 도로 면적 × 그 구역 진척도) ÷ 동 전체 도로 면적</div>';
}
// 조작: 끌기, 휠, 두 손가락
let drag = null; const pts = new Map();
view.addEventListener('pointerdown', (e) => { view.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.offsetX, e.offsetY]); drag = { x: e.offsetX, y: e.offsetY, ox, oy, moved: false }; });
view.addEventListener('pointermove', (e) => {
  if (pts.has(e.pointerId)) {
    const prev = pts.get(e.pointerId); pts.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (pts.size === 2) { const [a, b] = [...pts.values()]; const d1 = Math.hypot(a[0] - b[0], a[1] - b[1]); const pa = [...pts.entries()].find(([k]) => k !== e.pointerId)[1]; const d0 = Math.hypot(prev[0] - pa[0], prev[1] - pa[1]); if (d0 > 0) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d1 / d0); return; }
    if (drag) { ox = drag.ox + (e.offsetX - drag.x); oy = drag.oy - (e.offsetY - drag.y); if (Math.abs(e.offsetX - drag.x) + Math.abs(e.offsetY - drag.y) > 4) drag.moved = true; draw(); }
  } else { const h = pick(e.offsetX, e.offsetY); if (h !== hover) { hover = h; if (pinned < 0) info(h); draw(); } }
});
view.addEventListener('pointerup', (e) => { pts.delete(e.pointerId); if (drag && !drag.moved) { pinned = pick(e.offsetX, e.offsetY); info(pinned); draw(); } drag = null; });
function zoomAt(px, py, k) { const x = (px - ox) / s, y = (H - py - oy) / s; s = Math.max(0.002, Math.min(40, s * k)); ox = px - x * s; oy = H - py - y * s; draw(); }
view.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
document.getElementById('fit').onclick = () => fit(sb);
document.getElementById('showRoads').onchange = draw; document.getElementById('showDong').onchange = draw;
document.getElementById('jumps').innerHTML = areas.map((a, i) => '<button class="btn" data-i="' + i + '">' + a.name + '</button>').join(' ');
document.getElementById('jumps').onclick = (e) => { const i = e.target.dataset?.i; if (i == null) return; const b = areas[i].b, m = Math.max(b[2] - b[0], b[3] - b[1]) * 0.6; fit([b[0] - m, b[1] - m, b[2] + m, b[3] + m]); };
window.addEventListener('resize', resize);
resize(); fit(sb); info(-1);
</script></body></html>`;
fs.writeFileSync(path.join(DIR, 'seoul-progress-detail.html'), html);
console.log('wrote', path.join(DIR, 'seoul-progress-detail.html'), (html.length / 1e6).toFixed(2), 'MB', '| roads', roadsOut.length, '| dongs', dongsOut.length, '| replicated road m²', data.repTotal);
