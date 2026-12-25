// Scratch (street session 2026-12-10): discover Naver panoramas around one building (env BID) (headed Edge, human pace).
// Opens known panos near target points round the building and collects every pano the metadata (basic links + around) reports.
// Output: refs/roadview/yangjae/bld/B06/panos-known.json  [{id,lat,lon,alt,x,z}]
import fs from 'node:fs';
import path from 'node:path';
import { naverTab } from '../../naver-tab.mjs';   // one fixed-profile Edge, reused map.naver.com tab (user, 2026-12-11)
const OUT = path.join('refs', 'roadview', 'yangjae', 'bld', process.env.BID); fs.mkdirSync(OUT, { recursive: true });
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const toXZ = (lat, lon) => [(lon - 127.115) * KX, -(lat - 37.5025) * KZ];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const known = new Map(), dates = {};
const { b, p } = await naverTab();
p.on('response', async (r) => {
  const u = r.url(); const m = u.match(/metadataV3\/(basic|around)\/([^?]+)/); if (!m) return;
  try {
    const j = JSON.parse(await r.text());
    const add = (id, lat, lon, alt) => { if (id && lat) known.set(id, { id, lat, lon, alt }); };
    if (m[1] === 'basic') { add(j.id, j.latitude, j.longitude, j.altitude); dates[j.id] = j.info?.photodate; for (const l of j.links || []) add(l.id, l.latitude, l.longitude, l.altitude); }
    else for (const s of j.panoramas?.street || []) add(s.id, s.latitude, s.longitude, s.altitude);
  } catch {}
});
const url = (q) => `https://map.naver.com/p?c=${q.lon},${q.lat},19,0,0,0,dh&p=${q.id},0,0,80,Float`;
// seeds: captured panos (refs) + target points round the footprint
const R = path.join('refs', 'roadview', 'yangjae');
for (const d of fs.readdirSync(R)) { try { const m = JSON.parse(fs.readFileSync(path.join(R, d, 'meta.json'), 'utf8')); if (m.id && m.lat) known.set(m.id, { id: m.id, lat: m.lat, lon: m.lon, alt: m.altitude }); } catch {} }
const targets = JSON.parse(process.argv[2]);   // [[x,z],...]
const opened = new Set();
for (const [tx, tz] of targets) {
  for (let hop = 0; hop < 4; hop++) {
    const best = [...known.values()].filter((q) => !opened.has(q.id)).map((q) => ({ q, d: Math.hypot(toXZ(q.lat, q.lon)[0] - tx, toXZ(q.lat, q.lon)[1] - tz) })).sort((a, c) => a.d - c.d)[0];
    if (!best) break;
    opened.add(best.q.id);
    await p.goto(url(best.q), { waitUntil: 'load', timeout: 60000 }); await sleep(6000);
    const nb = [...known.values()].map((q) => Math.hypot(toXZ(q.lat, q.lon)[0] - tx, toXZ(q.lat, q.lon)[1] - tz)).sort((a, c) => a - c)[0];
    console.log('target', tx, tz, 'opened', best.q.id, best.d.toFixed(1), 'm; nearest known now', nb.toFixed(1), 'm; known', known.size);
    if (nb < 6) break;
  }
}
const list = [...known.values()].map((q) => { const [x, z] = toXZ(q.lat, q.lon); return { ...q, x: +x.toFixed(2), z: +z.toFixed(2), date: dates[q.id] }; });
fs.writeFileSync(path.join(OUT, 'panos-known.json'), JSON.stringify(list, null, 1));
console.log('saved', list.length);
await b.close();
