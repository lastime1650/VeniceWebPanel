// Scratch (street session 2026-12-10): capture B06 동성빌딩 from the planned panos (refs/roadview/yangjae/bld/B06/plan.json + los.json).
// Each pano: 8-direction set (fov 80) + zoom shots aimed at every B06 face it sees (centre / ends; ground, mid, top), the cylinder,
// the 26.5 m step. Human pace (one URL per shot). Saves <pano>/<shot>.jpg + <shot>.json + meta.json. Local only.
import fs from 'node:fs';
import path from 'node:path';
import { naverTab } from '../../naver-tab.mjs';   // one fixed-profile Edge, reused map.naver.com tab (user, 2026-12-11)
const OUT = path.join('refs', 'roadview', 'yangjae', 'bld', process.env.BID); const HT = +process.env.HT;
const plan = JSON.parse(fs.readFileSync(path.join(OUT, 'plan.json'), 'utf8'));
const los = JSON.parse(fs.readFileSync(path.join(OUT, 'los.json'), 'utf8'));
const known = JSON.parse(fs.readFileSync(path.join(OUT, 'panos-known.json'), 'utf8'));
const only = process.argv[2] ? process.argv[2].split(',') : null;
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bearing = (dx, dz) => ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
const meta = {};
const { b, p } = await naverTab();
p.on('response', async (r) => { const m = r.url().match(/metadataV3\/basic\/([^?]+)/); if (!m) return; try { const j = JSON.parse(await r.text()); meta[j.id] = j; } catch {} });
const url = (q, pan, tilt, fov) => `https://map.naver.com/p?c=${q.lon},${q.lat},19,0,0,0,dh&p=${q.id},${pan.toFixed(1)},${tilt.toFixed(1)},${fov},Float`;
const urlPan = () => { const m = p.url().match(/[?&]p=[^,]+,(-?[\d.]+),(-?[\d.]+),([\d.]+)/); return m ? { pan: +m[1], tilt: +m[2], fov: +m[3] } : null; };
const closePopups = async () => { for (const t of ['닫기', '저장']) { const el = p.getByRole('button', { name: t, exact: true }); if (await el.count()) { try { await el.first().click({ timeout: 800 }); } catch {} } } };
const labelsOff = async () => { try { const sw = p.locator('button[aria-pressed="true"], [role="switch"][aria-checked="true"]').first(); if (await sw.count()) await sw.click({ timeout: 800 }); } catch {} };
let first = true;
async function shot(q, pan, tilt, fov, name, what) {
  for (let k = 0; ; k++) { try { await p.goto(url(q, ((pan % 360) + 360) % 360, tilt, fov), { waitUntil: 'domcontentloaded', timeout: 90000 }); break; } catch (e) { if (k >= 3) throw e; console.log('retry', name, e.message.slice(0, 60)); await sleep(15000); } }
  await sleep(first ? 9000 : 6500); first = false;
  await closePopups(); await labelsOff(); await sleep(900);
  const a = urlPan(), dir = path.join(OUT, q.id); fs.mkdirSync(dir, { recursive: true });
  await p.screenshot({ path: path.join(dir, name + '.jpg'), type: 'jpeg', quality: 92 });
  const m = meta[q.id] || {};
  const rec = { pano: q.id, lat: m.latitude ?? q.lat, lon: m.longitude ?? q.lon, altitude: m.altitude ?? q.alt, photodate: m.info?.photodate ?? q.date, heading: a ? ((a.pan % 360) + 360) % 360 : pan, pitch: a?.tilt ?? tilt, fov: a?.fov ?? fov, requested: { heading: pan, pitch: tilt, fov }, image: { w: 1400, h: 860, note: 'fov = vertical (Naver); Naver UI overlays bottom-left map card and right toolbar' }, target: what, camera_angle: m.camera_angle };
  fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(rec, null, 1));
  return { file: name + '.jpg', ...rec };
}
const faceOf = Object.fromEntries(los.faces.map((f) => [f.name, f]));
const H = HT > 30 ? { ground: 3, podium: 12, low: HT * 0.3, mid: HT * 0.55, high: HT * 0.8, top: HT - 3 } : { ground: 3, band: 9, mid: HT * 0.55, top: HT - 2 };
for (const [id, roles] of Object.entries(plan.panos)) {
  if (only && !only.includes(id)) continue;
  if (fs.existsSync(path.join(OUT, id, 'meta.json'))) { console.log('skip done', id); continue; }
  const k = known.find((q) => q.id === id); if (!k) { console.log('unknown', id); continue; }
  const q = { id, lat: k.lat, lon: k.lon, alt: k.alt, date: k.date }, cam = [k.x, k.z];
  const shots = [];
  for (const pan of [0, 45, 90, 135, 180, 225, 270, 315]) shots.push(await shot(q, pan, 0, 80, `pan-${String(pan).padStart(3, '0')}`, '360 set'));
  // every face this pano sees (vis >= 0.3), not only the planned ones
  const seen = los.rows.filter((r) => r.id === id && (r.v3 + r.v12 + r.v24) / 3 >= 0.3);
  for (const r of seen) {
    const f = faceOf[r.face], e0 = f.edges[0], e1 = f.edges[f.edges.length - 1];
    const A = e0[0], B = e1[1], M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    const bA = bearing(A[0] - cam[0], A[1] - cam[1]), bB = bearing(B[0] - cam[0], B[1] - cam[1]), bM = bearing(M[0] - cam[0], M[1] - cam[1]);
    const span = Math.abs(((bB - bA + 540) % 360) - 180), d = Math.hypot(M[0] - cam[0], M[1] - cam[1]);
    const tilt = (h, dd) => Math.max(-20, Math.min(60, (Math.atan2(h - 2.5, dd) * 180) / Math.PI));
    const vspan = (Math.atan2(HT - 2.5, d) * 180) / Math.PI;
    const fovW = Math.max(20, Math.min(60, Math.max(span, vspan) * 1.2));
    const tag = r.face.replace(/[^A-Za-z0-9-]/g, '');
    shots.push(await shot(q, bM, tilt(13, d), Math.round(fovW), `${tag}-whole`, `${r.face} whole face (span ${span.toFixed(0)}°, d ${d.toFixed(0)} m, inc ${r.inc}°)`));
    const planned = roles.some(([fn]) => fn === r.face);
    if (planned) {   // floor-band details along the planned faces only (others: whole + corners)
      const n = Math.min(4, Math.max(1, Math.round(span / 18)));
      for (let s = 0; s < n; s++) {
        const u = (s + 0.5) / n, P = [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u], bp = bearing(P[0] - cam[0], P[1] - cam[1]), dp = Math.hypot(P[0] - cam[0], P[1] - cam[1]);
        for (const [hn, h] of Object.entries(H)) shots.push(await shot(q, bp, tilt(h, dp), dp < 30 ? 35 : 25, `${tag}-s${s}-${hn}`, `${r.face} segment ${s + 1}/${n}, ${hn} (${h} m)`));
      }
    }
    for (const [cn, C] of [['endA', A], ['endB', B]]) {   // corners: ground and top
      const bc = bearing(C[0] - cam[0], C[1] - cam[1]), dc = Math.hypot(C[0] - cam[0], C[1] - cam[1]);
      shots.push(await shot(q, bc, tilt(3, dc), dc < 30 ? 35 : 25, `${tag}-${cn}-ground`, `${r.face} ${cn} corner, ground`));
      shots.push(await shot(q, bc, tilt(HT - 2, dc), dc < 30 ? 35 : 25, `${tag}-${cn}-top`, `${r.face} ${cn} corner, top/parapet`));
    }
  }
  fs.writeFileSync(path.join(OUT, id, 'meta.json'), JSON.stringify({ id, lat: q.lat, lon: q.lon, altitude: q.alt, photodate: meta[id]?.info?.photodate ?? q.date, roles, faces: seen.map((r) => ({ face: r.face, d: r.d, inc: r.inc, vis: [r.v3, r.v12, r.v24] })), shots: shots.map((s) => ({ file: s.file, heading: s.heading, pitch: s.pitch, fov: s.fov, target: s.target })) }, null, 1));
  console.log('done', id, shots.length, 'shots', JSON.stringify(roles));
  await sleep(3000);
}
await b.close();
