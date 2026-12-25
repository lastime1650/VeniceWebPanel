// 복제 구역 둘레의 OSM highway 길(중심선)을 PBF 에서 바로 뽑음 (2026-12-12 길 감사: 핵심부 ↔ HD 층 이음 주행용 옆길)
//  node scripts/seoul/rv-osmways.mjs <구역> [반경m=300] <out.json>
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';
const [area, rArg = '300', outPath] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(path.join('public', 'replica', `${area}.json`), 'utf8'));
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const R = +rArg, dLat = R / KZ, dLon = R / KX;
const box = [spec.center.lat - dLat, spec.center.lon - dLon, spec.center.lat + dLat, spec.center.lon + dLon];
const nodes = new Map(), ways = [];
let phase = 'node';
const handle = (e) => {
  if (!e || e.type == null) return;
  if (e.type === 'node') { if (e.lat >= box[0] && e.lat <= box[2] && e.lon >= box[1] && e.lon <= box[3]) nodes.set(e.id, [+((e.lon - 127.115) * KX).toFixed(2), +(-(e.lat - 37.5025) * KZ).toFixed(2)]); return; }
  if (e.type === 'way') { phase = 'way'; if (!e.tags?.highway) return; const pts = e.refs.map((r) => nodes.get(r)).filter(Boolean); if (pts.length >= 2) ways.push({ id: e.id, tags: e.tags, pts }); return; }
  if (phase === 'way') phase = 'done';
};
for await (const item of createOSMStream(path.join('data', 'seoul', 'src', 'south-korea-latest.osm.pbf'), { withInfo: false })) {
  if (Array.isArray(item)) item.forEach(handle); else handle(item);
  if (phase === 'done') break;
}
fs.writeFileSync(outPath, JSON.stringify(ways));
console.log(ways.length, 'ways', nodes.size, 'nodes');
