// Past-date Naver 거리뷰 check for one building (headed Edge, human pace; the only Naver driver).
//  node scripts/seoul/bld/signs/past.mjs <B> <panoId…>
// Opens each pano, records every metadataV3 response raw (to find older captures of the same spot), screenshots the
// date control and its list. Output: refs/roadview/yangjae/signs/<B>/past/ (this PC only; never textures, never committed).
import fs from 'node:fs';
import { naverTab } from '../../naver-tab.mjs';   // one fixed-profile Edge, reused map.naver.com tab (user, 2026-12-11)
const [bid, ...ids] = process.argv.slice(2);
const OUT = `refs/roadview/yangjae/signs/${bid}/past/`;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const known = JSON.parse(fs.readFileSync('refs/roadview/yangjae/signs/panos-known.json', 'utf8'));
const raw = {};
const { b, p } = await naverTab();
p.on('response', async (r) => {
  const u = r.url(); if (!/panorama|metadata|timeline|history/i.test(u) || /\.(jpg|png|webp)/.test(u)) return;
  try { const t = await r.text(); if (t.startsWith('{') || t.startsWith('[')) raw[u] = JSON.parse(t); } catch {}
});
const shoot = process.argv.includes('--shoot');   // --shoot id:lon:lat:heading … → three shots per pano toward the building
if (shoot) {
  for (const a of ids.filter((x) => x.includes(':'))) {
    const [id, lon, lat, hd] = a.split(':');
    for (const dh of [-30, 0, 30]) {
      const h = (+hd + dh + 360) % 360;
      await p.goto(`https://map.naver.com/p?c=${lon},${lat},19,0,0,0,dh&p=${id},${h},5,80,Float`, { waitUntil: 'load', timeout: 60000 });
      await sleep(6500 + Math.random() * 2500);
      for (const t of ['저장', '닫기']) { const el = p.getByRole('button', { name: t, exact: true }); if (await el.count()) { try { await el.first().click({ timeout: 1500 }); await sleep(900); } catch {} } }
      await p.screenshot({ path: `${OUT}${id}-h${Math.round(h)}.jpg`, quality: 88 });
    }
    await sleep(2000 + Math.random() * 2000);
  }
  await b.close(); process.exit(0);
}
for (const id of ids) {
  const q = known.find((k) => k.id === id); if (!q) { console.log('unknown pano', id); continue; }
  await p.goto(`https://map.naver.com/p?c=${q.lon},${q.lat},19,0,0,0,dh&p=${id},0,0,80,Float`, { waitUntil: 'load', timeout: 60000 });
  await sleep(7000 + Math.random() * 2000);
  await p.screenshot({ path: `${OUT}${id}-view.jpg`, quality: 85 });
  // the date control in the viewer reads like "2026년 07월 (최신)"; open it if present
  const dc = p.getByText(/\d{4}년\s*\d{2}월/).first();
  if (await dc.count()) {
    try { await dc.click({ timeout: 3000 }); await sleep(2500); await p.screenshot({ path: `${OUT}${id}-dates.jpg`, quality: 85 }); } catch (e) { console.log('date control click failed', e.message); }
    const opts = await p.getByText(/\d{4}년\s*\d{2}월/).allInnerTexts().catch(() => []);
    console.log(id, 'date entries:', JSON.stringify(opts));
  } else console.log(id, 'no date control found');
  await sleep(3000 + Math.random() * 2000);
}
fs.writeFileSync(OUT + 'meta-raw.json', JSON.stringify(raw, null, 1));
console.log('responses', Object.keys(raw).length);
await b.close();
