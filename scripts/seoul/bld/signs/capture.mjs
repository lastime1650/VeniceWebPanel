// Sign capture (네이버 거리뷰, headed Edge, human pace): shots planned by signs/plan.py (pano, heading, pitch, vertical fov)
//  node scripts/seoul/bld/signs/capture.mjs <B…> [--only tag-substring] [--max N]
//  → refs/roadview/yangjae/signs/<B>/cap/<tag>-<pano8>.jpg + .json  (local reference only: never committed, distributed or used as textures)
import fs from 'node:fs';
import path from 'node:path';
import { naverTab } from '../../naver-tab.mjs';   // one fixed-profile Edge, reused map.naver.com tab (user, 2026-12-11)
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const ids = args.filter((a, i) => /^B\d+$/.test(a) && !(i > 0 && args[i - 1].startsWith('--')));
const ONLY = opt('only', ''), MAX = +opt('max', 1e9), PLAN = opt('plan', 'plan.json');
const R = 'refs/roadview/yangjae/';
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (a, b) => a + Math.random() * (b - a);
const knownFile = R + 'signs/panos-known.json';
const known = new Map((fs.existsSync(knownFile) ? JSON.parse(fs.readFileSync(knownFile, 'utf8')) : []).map((q) => [q.id, q]));
const meta = {};
const { b, p } = await naverTab();
p.on('response', async (r) => {
  const m = r.url().match(/metadataV3\/(basic|around)\/([^?]+)/); if (!m) return;
  try {
    const j = JSON.parse(await r.text());
    const add = (id, lat, lon, alt) => known.set(id, { id, lat, lon, alt, x: +((lon - 127.115) * KX).toFixed(2), z: +(-(lat - 37.5025) * KZ).toFixed(2) });
    if (m[1] === 'basic') { meta[j.id] = j; add(j.id, j.latitude, j.longitude, j.altitude); for (const l of j.links || []) add(l.id, l.latitude, l.longitude, l.altitude); }
    else for (const s of j.panoramas?.street || []) add(s.id, s.latitude, s.longitude, s.altitude);
  } catch {}
});
const url = (s, lon, lat) => `https://map.naver.com/p?c=${lon},${lat},19,0,0,0,dh&p=${s.pano},${s.heading},${s.pitch},${s.fov},Float`;
const urlPan = () => { const m = p.url().match(/[?&]p=([^,]+),(-?[\d.]+),(-?[\d.]+),([\d.]+)/); return m ? { id: m[1], heading: +m[2], pitch: +m[3], fov: +m[4] } : null; };
async function labelsOff() {
  // 거리뷰 설정 팝업 (처음 한 번): 저장
  for (const t of ['저장']) { const el = p.getByRole('button', { name: t, exact: true }); if (await el.count()) { try { await el.first().click({ timeout: 800 }); await sleep(700); } catch {} } }
  // 장소·방면정보 표기 끄기 (button.panorama_viewer_btn_direction_info, aria-pressed)
  const sw = p.locator('button.panorama_viewer_btn_direction_info[aria-pressed="true"]').first();
  try { if (await sw.count()) { await sw.click({ timeout: 1500 }); await sleep(900); } } catch {}
}
let n = 0;
for (const bid of ids) {
  const plan = JSON.parse(fs.readFileSync(R + `signs/${bid}/${PLAN}`, 'utf8'));
  const od = R + `signs/${bid}/cap`; fs.mkdirSync(od, { recursive: true });
  for (const f of plan.faces) for (const s of f.shots) {
    if (ONLY && !s.tag.includes(ONLY)) continue;
    if (n >= MAX) break;
    const name = `${s.tag}-${s.pano.slice(0, 8)}`;
    if (fs.existsSync(path.join(od, name + '.jpg'))) continue;
    const kp = known.get(s.pano); const lon = kp?.lon ?? 127.0346, lat = kp?.lat ?? 37.4844;
    await p.goto(url(s, lon, lat), { waitUntil: 'load', timeout: 60000 });
    await sleep(jitter(5200, 7000)); await labelsOff(); await sleep(jitter(600, 1200));
    const u = urlPan();
    if (!u || u.id !== s.pano) { console.log(bid, name, 'pano not opened', p.url().slice(0, 160)); continue; }
    await p.screenshot({ path: path.join(od, name + '.jpg'), type: 'jpeg', quality: 90 });
    const m = meta[s.pano] || {};
    fs.writeFileSync(path.join(od, name + '.json'), JSON.stringify({ building: bid, face: f.i, faceBearing: f.bearing, tag: s.tag, pano: s.pano, lat: m.latitude ?? kp?.lat, lon: m.longitude ?? kp?.lon, altitude: m.altitude, photodate: m.info?.photodate,
      heading: u.heading, pitch: u.pitch, fov: u.fov, planned: s, W: 1400, H: 860, note: 'fov = vertical; pitch + = up; Naver UI covers bottom-left card + right toolbar' }, null, 1));
    console.log(bid, name, u.heading, u.pitch, u.fov, m.info?.photodate ?? '');
    n++;
    fs.writeFileSync(knownFile, JSON.stringify([...known.values()]));
    await sleep(jitter(1500, 3500));
  }
}
fs.writeFileSync(knownFile, JSON.stringify([...known.values()]));
await b.close();
