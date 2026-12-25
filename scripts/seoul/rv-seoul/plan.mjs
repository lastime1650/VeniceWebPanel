// Seoul-wide road-view capture plan (offline: no Naver requests, no photos).
//  node scripts/seoul/rv-seoul/plan.mjs <구> [--gap 30] [--yangjae]
//  Roads: refs/progress/detail.json (OSM, car roads; motorway & service excluded). Dongs: same file. Gu polygon: refs/progress/bounds.json.
//  Out: refs/roadview/seoul/plan-<구>.json  {points:[{n,dong,road,lat,lon,bearing}], dongs:[{name,count}]}
//  Order: dong by dong (nearest-neighbour from the previous dong), inside a dong way by way, chained end-to-end so travel stays continuous.
//  Existing panos (refs/roadview/*/captures.json) within 15 m of a point drop the point.
import fs from 'node:fs'; import path from 'node:path';
const args = process.argv.slice(2); const gu = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const GAP = +opt('gap', 30), YJ = args.includes('--yangjae');
const D = JSON.parse(fs.readFileSync('refs/progress/detail.json')), B = JSON.parse(fs.readFileSync('refs/progress/bounds.json'));
const { box, kx, md } = D;
const toM = ([lon, lat]) => [(lon - box.W) * kx * md, (lat - box.S) * md];
const toLL = ([x, z]) => ({ lat: +(z / md + box.S).toFixed(7), lon: +(x / (kx * md) + box.W).toFixed(7) });
const pip = (pt, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
const cen = (ring) => ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]);
const inRings = (pt, rings) => rings.some((r) => pip(pt, r));
const guA = B.areas.find((a) => a.name === gu && a.level === 6); if (!guA) throw new Error('gu not found ' + gu);
const guRings = guA.rings.map((r) => r.map(toM));
let dongs = D.dongs.filter((d) => d.rings.some((r) => pip(cen(r), guRings[0]) || inRings(cen(r), guRings)));
if (YJ) dongs = dongs.filter((d) => /^양재[12]동$/.test(d.name));
// existing panos
const have = [];
for (const f of fs.readdirSync('refs/roadview')) { const p = path.join('refs/roadview', f, 'captures.json'); if (fs.existsSync(p)) for (const v of Object.values(JSON.parse(fs.readFileSync(p)))) if (v.lat) have.push(toM([v.lon, v.lat])); }
const SKIP = args.includes('--major') ? /^(motorway|motorway_link|service|residential|living_street|unclassified)$/ : /^(motorway|motorway_link|service)$/;
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const pts = [], summary = [];
const ST = opt('start', null); let cur = ST ? toM([+ST.split(',')[1], +ST.split(',')[0]]) : null;   // --start lat,lon: 이 점에 가까운 동부터
const todo = dongs.map((d) => ({ d, c: cen(d.rings[0]) }));
while (todo.length) {
  todo.sort((a, b) => (cur ? d2(a.c, cur) : a.c[0] * -1 + a.c[1]) - (cur ? d2(b.c, cur) : b.c[0] * -1 + b.c[1]));
  const { d } = todo.shift();
  // ways with samples inside this dong
  const ways = [];
  for (const r of D.roads) {
    if (SKIP.test(r.c) || r.w < 3) continue;
    const s = []; let acc = 0, next = 0;
    for (let i = 0; i + 1 < r.p.length; i++) {
      const [x0, y0] = r.p[i], [x1, y1] = r.p[i + 1], L = Math.hypot(x1 - x0, y1 - y0); if (L < 1e-3) continue;
      while (next <= acc + L) { const t = (next - acc) / L, p = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]; if (inRings(p, d.rings)) s.push({ p, b: (Math.atan2(x1 - x0, y1 - y0) * 180 / Math.PI + 360) % 360 }); next += GAP; }
      acc += L;
    }
    if (s.length) ways.push({ n: r.n || r.c, s });
  }
  const kept = [], first = pts.length;
  const free = (p) => !have.some((h) => d2(h, p) < 15) && !kept.some((k) => d2(k.p, p) < GAP * 0.7);
  const pos = cur ?? ways[0]?.s[0].p;
  let here = pos;
  while (ways.length) {
    let bi = 0, bd = 1e12, brev = false;
    ways.forEach((w, i) => { const a = d2(here, w.s[0].p), z = d2(here, w.s.at(-1).p); if (a < bd) { bd = a; bi = i; brev = false; } if (z < bd) { bd = z; bi = i; brev = true; } });
    const w = ways.splice(bi, 1)[0]; const s = brev ? w.s.slice().reverse() : w.s;
    for (const q of s) if (free(q.p)) kept.push({ ...q, road: w.n });
    here = s.at(-1).p;
  }
  for (const q of kept) pts.push({ n: pts.length + 1, dong: d.name, road: q.road, ...toLL(q.p), bearing: Math.round(q.b) });
  summary.push({ name: d.name, count: pts.length - first });
  cur = here;
}
const out = path.join('refs/roadview/seoul', `plan-${gu}${YJ ? '-양재' : ''}${opt('tag','')}.json`);
fs.mkdirSync('refs/roadview/seoul', { recursive: true });
fs.writeFileSync(out, JSON.stringify({ gu, gapM: GAP, excluded: 'motorway,motorway_link,service; existing panos <15 m', points: pts, dongs: summary }));
console.log(out, pts.length, summary.map((s) => `${s.name}:${s.count}`).join(' '));
