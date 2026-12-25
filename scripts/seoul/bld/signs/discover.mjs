// Find Naver 거리뷰 panos in front of buildings that plan.py found no pano for (headed Edge, human pace; the only Naver driver).
//  node scripts/seoul/bld/signs/discover.mjs <B…>  → adds to refs/roadview/yangjae/signs/panos-known.json; then rerun plan.py
// Targets: each face ≥4 m of the plan.json ring, 12 m out along its outward normal. From the nearest known pano it hops pano to
// pano (each opened pano adds its links / 'around' list) until the nearest known pano is within 10 m of the target or stops improving.
import fs from 'node:fs';
import { naverTab } from '../../naver-tab.mjs';   // one fixed-profile Edge, reused map.naver.com tab (user, 2026-12-11)
const R = 'refs/roadview/yangjae/';
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (a, b) => a + Math.random() * (b - a);
const knownFile = R + 'signs/panos-known.json';
const known = new Map((fs.existsSync(knownFile) ? JSON.parse(fs.readFileSync(knownFile, 'utf8')) : []).map((q) => [q.id, q]));
const add = (id, lat, lon, alt) => { if (lat == null) return; known.set(id, { id, lat, lon, alt, x: +((lon - 127.115) * KX).toFixed(2), z: +(-(lat - 37.5025) * KZ).toFixed(2) }); };
for (const r of Object.values(JSON.parse(fs.readFileSync(R + 'captures.json', 'utf8')))) if (!known.has(r.id)) add(r.id, r.lat, r.lon, r.altitude);
const save = () => fs.writeFileSync(knownFile, JSON.stringify([...known.values()], null, 0));
const ids = process.argv.slice(2).filter((a) => /^B\d+$/.test(a));
const targets = [];
for (const id of ids) {
  const pl = JSON.parse(fs.readFileSync(`${R}signs/${id}/plan.json`, 'utf8'));
  const r = pl.ring; let A = 0; for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length]; A += a[0] * c[1] - c[0] * a[1]; }
  for (let i = 0; i < r.length; i++) {
    const a = r[i], c = r[(i + 1) % r.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 4) continue;
    let nx = (c[1] - a[1]) / L, nz = -(c[0] - a[0]) / L; if (A < 0) { nx = -nx; nz = -nz; }
    targets.push({ b: id, x: (a[0] + c[0]) / 2 + 12 * nx, z: (a[1] + c[1]) / 2 + 12 * nz });
  }
}
const d = (q, t) => Math.hypot(q.x - t.x, q.z - t.z);
const nearest = (t) => [...known.values()].reduce((m, q) => (!m || d(q, t) < d(m, t) ? q : m), null);
const { b, p } = await naverTab();
p.on('response', async (r) => {
  const m = r.url().match(/metadataV3\/(basic|around)\/([^?]+)/); if (!m) return;
  try {
    const j = JSON.parse(await r.text());
    if (m[1] === 'basic') { add(j.id, j.latitude, j.longitude, j.altitude); for (const l of j.links || []) add(l.id, l.latitude, l.longitude, l.altitude); }
    else for (const s of j.panoramas?.street || []) add(s.id, s.latitude, s.longitude, s.altitude);
  } catch {}
});
const opened = new Set();
for (const t of targets) {
  let best = nearest(t), hops = 0;
  while (best && d(best, t) > 10 && hops < 30) {
    if (opened.has(best.id)) break;   // opened already and nothing nearer appeared
    opened.add(best.id); hops++;
    await p.goto(`https://map.naver.com/p?c=${best.lon},${best.lat},19,0,0,0,dh&p=${best.id},0,0,80,Float`, { waitUntil: 'load', timeout: 60000 });
    await sleep(jitter(4500, 7000));
    const nb = nearest(t); if (nb.id === best.id) break; best = nb;
  }
  console.log(t.b, t.x.toFixed(1), t.z.toFixed(1), '→', best?.id, best ? d(best, t).toFixed(1) + ' m' : '', 'hops', hops);
  save();
}
save(); await b.close();
