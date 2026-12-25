// 서울 실사 복제 진척도 맵: refs/progress/{bounds,progress}.json → refs/progress/seoul-progress.html
//  흰 바탕 서울(구)·경기(시군구) 경계 + 구역별 진척도 색 (연한 노랑 = 착수 → 진한 빨강 = 99.9999% 실사 동일)
//  node scripts/seoul/progress-map.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { score as scoreOf, areaRingsLonLat, capturePoints } from './progress-lib.mjs';

const DIR = path.join('refs', 'progress');
const bounds = JSON.parse(fs.readFileSync(path.join(DIR, 'bounds.json'), 'utf8'));
const prog = JSON.parse(fs.readFileSync(path.join(DIR, 'progress.json'), 'utf8'));

// 맵 범위 = 서울 맵 자료 범위 (data/seoul/region/meta.json bbox)
const BOX = { S: 37.33, W: 126.76, N: 37.77, E: 127.25 };
const LAT0 = (BOX.S + BOX.N) / 2, KX = Math.cos((LAT0 * Math.PI) / 180);
const W = 1000, SCALE = W / ((BOX.E - BOX.W) * KX), H = Math.round((BOX.N - BOX.S) * SCALE);
const px = ([lon, lat]) => [(lon - BOX.W) * KX * SCALE, (BOX.N - lat) * SCALE];
const M_PER_DEG = 111320;

// ── 진척도
const L = prog.scale.layers;
const score = (a) => scoreOf(a, L);
/** 0 → 연한 노랑, 100 → 진한 빨강 (RGB 색상환 노랑→주황→빨강) */
function color(p) {
  const t = Math.max(0, Math.min(1, p / 100));
  const hue = 56 * (1 - t), sat = 92 + 6 * t, lig = 88 - 58 * Math.pow(t, 1.3);   // 절반 전까지는 옅게
  return `hsl(${hue.toFixed(1)} ${sat.toFixed(0)}% ${lig.toFixed(1)}%)`;
}

// ── 도형 도우미
function dp(pts, tol) {                    // Douglas–Peucker (픽셀 좌표)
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
const closed = (r) => Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 1e-6;
/** 닫힌 고리는 Z 로 닫고, 자료가 끊겨 닫히지 않은 조각은 선으로만 (억지로 닫으면 가로지르는 직선이 생김) */
const pathOf = (rings, proj, tol, fillOnly = false, view = [W, H]) => rings.filter((r) => !fillOnly || closed(r)).map((r) => {
  const q = r.map(proj), xs = q.map((v) => v[0]), ys = q.map((v) => v[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (x1 < -20 || y1 < -20 || x0 > view[0] + 20 || y0 > view[1] + 20 || (x1 - x0 < 1.5 && y1 - y0 < 1.5)) return '';   // 화면 밖·점 크기 고리는 뺌
  const p = dp(q, tol);
  return 'M' + p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L') + (closed(r) ? 'Z' : '');
}).join('');
function centroid(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    a += f; cx += (ring[j][0] + ring[i][0]) * f; cy += (ring[j][1] + ring[i][1]) * f;
  }
  return a ? [cx / (3 * a), cy / (3 * a)] : ring[0];
}
const ringArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return Math.abs(a / 2); };

// ── 경계
const SKIP = new Set(['개성시', '판문구역']);
const adm = bounds.areas.filter((a) => !SKIP.has(a.name));
const byName = (n) => adm.find((a) => a.name === n);

// ── 구역 도형 ([lon,lat] 고리 목록)
const areaShape = (a) => ({ rings: areaRingsLonLat(a, bounds), points: capturePoints(a), center: a.center });
const areas = prog.areas.map((a) => ({ ...a, p: score(a), ...areaShape(a) }));

// ── 본 지도 SVG
const seoul = byName('서울특별시');
const lvl6 = adm.filter((a) => a.level === 6), lvl7 = adm.filter((a) => a.level === 7), lvl4 = adm.filter((a) => a.level === 4);
const seoulGu = new Set(['강남구', '동작구', '강서구', '금천구', '구로구', '관악구', '서초구', '양천구', '영등포구', '도봉구', '동대문구', '은평구', '강북구', '강동구', '광진구', '종로구', '중구', '중랑구', '마포구', '노원구', '서대문구', '성북구', '성동구', '송파구', '용산구']);
let svg = '';
svg += `<defs><clipPath id="clip"><rect width="${W}" height="${H}"/></clipPath></defs><g clip-path="url(#clip)">`;
// 진척 구역 (넓은 것 → 좁은 것 순, 경계보다 아래)
for (const a of [...areas].sort((x, y) => ringArea(y.rings[0] ?? []) - ringArea(x.rings[0] ?? []))) {
  if (!a.rings.length) continue;
  svg += `<path d="${pathOf(a.rings, px, 0.3, true)}" fill="${color(a.p)}" stroke="${color(Math.min(100, a.p + 25))}" stroke-width="0.8"><title>${a.name} ${a.p.toFixed(1)}%</title></path>`;
}
svg += `<path d="${lvl7.map((a) => pathOf(a.rings, px, 1.0)).join('')}" fill="none" stroke="#d6d6d6" stroke-width="0.5" stroke-dasharray="2 2"/>`;
svg += `<path d="${lvl6.map((a) => pathOf(a.rings, px, 0.9)).join('')}" fill="none" stroke="#b4b4b4" stroke-width="0.7"/>`;
svg += `<path d="${lvl4.filter((a) => a !== seoul).map((a) => pathOf(a.rings, px, 0.9)).join('')}" fill="none" stroke="#8a8a8a" stroke-width="1.1"/>`;
if (seoul) svg += `<path d="${pathOf(seoul.rings, px, 0.5)}" fill="none" stroke="#3a3a3a" stroke-width="1.8"/>`;
// 구·시 이름
for (const a of lvl6) {
  const big = a.rings.reduce((m, r) => (r.length > m.length ? r : m), []);
  const [x, y] = px(centroid(big));
  if (x < 8 || x > W - 8 || y < 8 || y > H - 8) continue;
  const inS = seoulGu.has(a.name);
  svg += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" class="${inS ? 'gu' : 'si'}">${a.name}</text>`;
}
// 작은 구역 표지 (본 지도에서 몇 픽셀밖에 안 되는 곳)
for (const a of areas) {
  if (!a.rings.length) continue;
  const pr = a.rings[0].map(px), xs = pr.map((q) => q[0]), ys = pr.map((q) => q[1]);
  const w = Math.max(...xs) - Math.min(...xs);
  if (w > 14) continue;
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  svg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="9" fill="none" stroke="${color(Math.min(100, a.p + 30))}" stroke-width="1.6"/>`;
  svg += `<line x1="${(cx + 7).toFixed(1)}" y1="${(cy + 7).toFixed(1)}" x2="${(cx + 26).toFixed(1)}" y2="${(cy + 30).toFixed(1)}" stroke="#555" stroke-width="0.8"/>`;
  svg += `<text x="${(cx + 28).toFixed(1)}" y="${(cy + 40).toFixed(1)}" class="tag">${a.name} ${a.p.toFixed(1)}%</text>`;
}
svg += '</g>';
// 축척 막대 (5 km)
const km5 = (5000 / M_PER_DEG) * SCALE;
svg += `<g transform="translate(${W - km5 - 24},${H - 22})"><rect x="0" y="0" width="${km5}" height="4" fill="#3a3a3a"/><text x="${km5 / 2}" y="-5" class="scale">5 km</text></g>`;
svg += `<text x="${W - 24}" y="26" class="north">N ↑</text>`;

// ── 확대 지도 (진행 중 구역마다)
function inset(a) {
  const pts = a.rings[0];
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const pad = 0.0016;
  const b = { W: Math.min(...xs) - pad, E: Math.max(...xs) + pad, S: Math.min(...ys) - pad * 0.8, N: Math.max(...ys) + pad * 0.8 };
  const IW = 460, s = IW / ((b.E - b.W) * KX), IH = Math.round((b.N - b.S) * s);
  const pj = ([lon, lat]) => [(lon - b.W) * KX * s, (b.N - lat) * s];
  let g = `<svg viewBox="0 0 ${IW} ${IH}" class="inset"><defs><clipPath id="c-${a.id}"><rect width="${IW}" height="${IH}"/></clipPath></defs><g clip-path="url(#c-${a.id})">`;
  g += `<path d="${pathOf(a.rings, pj, 0.2, true, [IW, IH])}" fill="${color(a.p)}" stroke="${color(Math.min(100, a.p + 25))}" stroke-width="1.2"/>`;
  g += `<path d="${lvl6.map((q) => pathOf(q.rings, pj, 0.4, false, [IW, IH])).join('')}" fill="none" stroke="#9a9a9a" stroke-width="1" stroke-dasharray="4 3"/>`;
  if (a.center) { const [x, y] = pj([a.center.lon, a.center.lat]); g += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="#222"/><text x="${(x + 7).toFixed(1)}" y="${(y - 6).toFixed(1)}" class="tag">${a.center.label ?? ''}</text>`; }
  for (const q of a.points) { const [x, y] = pj(q); g += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="#ffffff" stroke="#444" stroke-width="0.9"/>`; }
  const m200 = (200 / M_PER_DEG) * s;
  g += `</g><g transform="translate(${IW - m200 - 14},${IH - 14})"><rect width="${m200}" height="3" fill="#3a3a3a"/><text x="${m200 / 2}" y="-5" class="scale">200 m</text></g></svg>`;
  return g;
}

// ── 표
const fmtDate = new Date().toISOString().slice(0, 10);
const rows = [...areas].sort((x, y) => y.p - x.p).map((a) => {
  const layerCells = Object.entries(L).map(([k, v]) => `<td><div class="bar"><span style="width:${a.layers?.[k] ?? 0}%;background:${color(a.layers?.[k] ?? 0)}"></span></div><small>${a.layers?.[k] ?? 0}</small></td>`).join('');
  return `<tr><td><span class="sw" style="background:${color(a.p)}"></span><b>${a.name}</b><br><small>${a.district} · ${a.status}</small></td><td class="num">${a.p.toFixed(1)}%</td><td class="num">${a.views.passed}/${a.views.total}</td>${layerCells}</tr>`;
}).join('');
const insets = areas.filter((a) => a.shape.type === 'captures' && a.rings.length).map((a) => `<figure>${inset(a)}<figcaption>${a.name} — 심사 지점 ${a.points.length}곳 (흰 점), 진척도 ${a.p.toFixed(1)}%</figcaption></figure>`).join('');
const hist = areas.flatMap((a) => a.history.map((h) => ({ ...h, area: a.name }))).sort((x, y) => (x.date < y.date ? 1 : -1))
  .map((h) => `<li><time>${h.date}</time> <b>${h.area}</b> — ${h.note}</li>`).join('');
const legendStops = Array.from({ length: 11 }, (_, i) => `${color(i * 10)} ${i * 10}%`).join(',');

const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${prog.title}</title>
<style>
  :root{color-scheme:light}
  body{margin:0;background:#fff;color:#222;font:14px/1.5 "Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif}
  main{max-width:1080px;margin:0 auto;padding:24px 20px 48px}
  h1{font-size:22px;margin:0 0 4px} .sub{color:#666;margin:0 0 16px}
  .map{width:100%;height:auto;border:1px solid #e4e4e4;background:#fff}
  .map text.gu{font-size:9.5px;fill:#555;text-anchor:middle} .map text.si{font-size:9px;fill:#9a9a9a;text-anchor:middle}
  .map text.tag,.inset text.tag{font-size:11px;font-weight:700;fill:#222} text.scale{font-size:10px;fill:#333;text-anchor:middle} .map text.north{font-size:12px;fill:#333;text-anchor:end}
  .legend{display:flex;align-items:center;gap:10px;margin:12px 0 22px;flex-wrap:wrap}
  .ramp{flex:1;min-width:240px;height:14px;border:1px solid #ddd;background:linear-gradient(90deg,${legendStops})}
  .legend small{color:#555}
  figure{margin:0 0 18px} .inset{width:100%;max-width:520px;border:1px solid #e4e4e4;background:#fff} figcaption{color:#555;font-size:13px}
  table{border-collapse:collapse;width:100%;font-size:13px} th,td{border-bottom:1px solid #eee;padding:6px 6px;text-align:left;vertical-align:top}
  th{font-weight:600;color:#444;background:#fafafa} td.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .sw{display:inline-block;width:12px;height:12px;border:1px solid #ccc;margin-right:6px;vertical-align:-1px}
  .bar{width:64px;height:6px;background:#f1f1f1;display:inline-block;vertical-align:middle;margin-right:4px}.bar span{display:block;height:100%}
  h2{font-size:16px;margin:28px 0 8px} ul{padding-left:18px} li{margin:3px 0} time{color:#777;font-variant-numeric:tabular-nums}
  .note{color:#666;font-size:12.5px}
  .wrap{overflow-x:auto}
</style></head><body><main>
<h1>${prog.title}</h1>
<p class="sub">서울 및 경기 근교 · 갱신 ${fmtDate} · 기록: 오케스트레이터 · <a href="seoul-progress-detail.html">디테일 뷰 (동·도로 면적) →</a></p>
<svg class="map" viewBox="0 0 ${W} ${H}" role="img" aria-label="서울 진척도 지도">${svg}</svg>
<div class="legend"><small>개발 착수</small><div class="ramp"></div><small>99.9999% 실사 동일</small><small style="margin-left:8px"><span class="sw" style="background:#fff"></span>착수 전</small></div>
<h2>진행 중인 구역 확대</h2>
${insets}
<h2>구역별 진척도</h2>
<div class="wrap"><table><thead><tr><th>구역</th><th>진척도</th><th>합격 지점</th>${Object.values(L).map((v) => `<th>${v.name}<br><small>×${v.weight}</small></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
<p class="note">${prog.scale.note}<br>${prog.scale.formula}. 층별 완성도는 거리뷰 비교 심사에서 오케스트레이터가 판정한 값이며, 합격은 촬영 해상도에서 차이가 보이지 않을 때만 줍니다.</p>
<h2>기록</h2><ul>${hist}</ul>
<p class="note">경계: ${bounds.source}. 지도 범위: 북위 ${BOX.S}–${BOX.N}, 동경 ${BOX.W}–${BOX.E} (서울 맵 자료 범위).</p>
</main></body></html>`;
fs.writeFileSync(path.join(DIR, 'seoul-progress.html'), html);
// 디테일 뷰도 같이 (자료가 있으면)
if (fs.existsSync(path.join(DIR, 'detail.json'))) execFileSync(process.execPath, [path.join('scripts', 'seoul', 'progress-detail.mjs')], { stdio: 'inherit' });
console.log('wrote', path.join(DIR, 'seoul-progress.html'), areas.map((a) => `${a.name} ${a.p.toFixed(1)}%`).join(' | '));
