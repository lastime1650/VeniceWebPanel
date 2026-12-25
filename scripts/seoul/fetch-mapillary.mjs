// Mapillary 360° 파노라마 (CC BY-SA 4.0) — 한 지점 둘레에서 받아 public/panos 에 (출처·촬영자 기록)
//  node scripts/seoul/fetch-mapillary.mjs <lat> <lon> [반경m=60] [최대개수=6]
//  토큰: .env 의 MAPILLARY_TOKEN (사용자가 넣음 — 화면에 찍지 않음)
import fs from 'node:fs';
import path from 'node:path';
import { PANO_DIR, upsert } from './panoIndex.mjs';
const [lat, lon, rad = '60', max = '6'] = process.argv.slice(2);
const envTxt = fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : '';
const token = process.env.MAPILLARY_TOKEN || (envTxt.match(/^MAPILLARY_TOKEN\s*=\s*"?([^"\r\n]+)"?/m) || [])[1];
if (!token) { console.log('MAPILLARY_TOKEN 이 .env 에 없음 — https://www.mapillary.com/dashboard/developers 에서 만든 Client Token 을 .env 에 MAPILLARY_TOKEN=... 으로 넣어 주세요'); process.exit(1); }
if (lat == null || lon == null) { console.log('usage: fetch-mapillary.mjs <lat> <lon> [radiusM] [max]'); process.exit(1); }
const dLat = +rad / 110574, dLon = +rad / (111320 * Math.cos((+lat * Math.PI) / 180));
const bbox = [+lon - dLon, +lat - dLat, +lon + dLon, +lat + dLat].map((v) => v.toFixed(6)).join(',');
const fields = 'id,computed_geometry,geometry,compass_angle,computed_compass_angle,is_pano,thumb_2048_url,captured_at,creator,camera_type';
const url = `https://graph.mapillary.com/images?fields=${fields}&bbox=${bbox}&is_pano=true&limit=200`;
const r = await fetch(url, { headers: { Authorization: `OAuth ${token}` } });
if (!r.ok) { console.log('Mapillary API', r.status, (await r.text()).slice(0, 200)); process.exit(1); }
const list = (await r.json()).data || [];
const near = list.map((im) => { const g = (im.computed_geometry || im.geometry).coordinates; return { im, lon: g[0], lat: g[1], d: Math.hypot((g[1] - lat) * 110574, (g[0] - lon) * 111320 * Math.cos((lat * Math.PI) / 180)) }; })
  .sort((a, b) => a.d - b.d);
// 촬영 날짜 최신 우선, 서로 8m 이상 떨어진 것만
const picked = [];
for (const c of near.sort((a, b) => (b.im.captured_at || 0) - (a.im.captured_at || 0))) { if (picked.length >= +max) break; if (picked.some((q) => Math.hypot((q.lat - c.lat) * 110574, (q.lon - c.lon) * 88000) < 8)) continue; picked.push(c); }
console.log(`panoramas in ${rad} m: ${list.length}, taking ${picked.length}`);
for (const c of picked) {
  const id = 'mly-' + c.im.id, out = path.join(PANO_DIR, id + '.jpg');
  if (!fs.existsSync(out)) { const im = await fetch(c.im.thumb_2048_url); if (!im.ok) { console.log('skip', id, im.status); continue; } fs.writeFileSync(out, Buffer.from(await im.arrayBuffer())); }
  const date = c.im.captured_at ? new Date(c.im.captured_at).toISOString().slice(0, 7) : '';
  upsert({ id, lat: c.lat, lon: c.lon, heading: c.im.computed_compass_angle ?? c.im.compass_angle ?? 0, height: 2.5, date, src: `${id}.jpg`, credit: `© ${c.im.creator?.username || 'Mapillary contributor'} / Mapillary, CC BY-SA 4.0` });
  console.log(id, date, `${Math.round(c.d)} m`);
}
