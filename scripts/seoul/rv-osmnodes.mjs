// 복제 구역 둘레의 OSM 점(태그 있는 것 전부: 지하철 출입구·버스 정류장·가로등·벤치·소화전 …)을 PBF 에서 바로 뽑음
//  (split-osm 은 이름 있는 점만 남겨서 이름 없는 출입구 등이 빠짐)
//  node scripts/seoul/rv-osmnodes.mjs <구역> [여유m=80] → refs/roadview/<구역>/osm-nodes.json
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';
const [area, padArg = '80'] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(path.join('public', 'replica', `${area}.json`), 'utf8'));
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const R = spec.radius + +padArg;
const dLat = R / KZ, dLon = R / KX;
const box = [spec.center.lat - dLat, spec.center.lon - dLon, spec.center.lat + dLat, spec.center.lon + dLon];
const out = [];
let done = false;
const handle = (e) => {
  if (!e || e.type == null) return;
  if (e.type !== 'node') { done = true; return; }            // PBF 는 점이 먼저
  if (!e.tags || !Object.keys(e.tags).length) return;
  if (e.lat < box[0] || e.lat > box[2] || e.lon < box[1] || e.lon > box[3]) return;
  out.push({ id: e.id, x: +((e.lon - 127.115) * KX).toFixed(2), z: +(-(e.lat - 37.5025) * KZ).toFixed(2), tags: e.tags });
};
for await (const item of createOSMStream(path.join('data', 'seoul', 'src', 'south-korea-latest.osm.pbf'), { withInfo: false })) {
  if (Array.isArray(item)) item.forEach(handle); else handle(item);
  if (done) break;
}
fs.writeFileSync(path.join('refs', 'roadview', area, 'osm-nodes.json'), JSON.stringify(out, null, 1));
const kinds = {};
for (const n of out) { const k = n.tags.railway || n.tags.highway || n.tags.amenity || n.tags.shop || n.tags.entrance && 'entrance' || n.tags.man_made || n.tags.emergency || n.tags.barrier || n.tags.leisure || n.tags.tourism || n.tags.public_transport || Object.keys(n.tags)[0]; kinds[k] = (kinds[k] || 0) + 1; }
console.log(out.length, 'nodes', JSON.stringify(kinds));
