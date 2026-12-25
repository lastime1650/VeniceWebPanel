// Seoul-wide OSM street-furniture nodes (street_lamp, bench, fire_hydrant, bollard ...) from the local PBF
//  node scripts/seoul/street/osm-nodes.mjs → data/seoul/street-work/osm-nodes.json
import fs from 'node:fs';
import { createOSMStream } from 'osm-pbf-parser-node';
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const box = [37.40, 126.75, 37.72, 127.20];
const want = (t) => t.highway === 'street_lamp' || t.man_made === 'street_lamp' || t.emergency === 'fire_hydrant' || t.amenity === 'bench' || t.barrier === 'bollard' || t.highway === 'bus_stop' || t.amenity === 'waste_basket';
const out = []; let done = false;
const handle = (e) => {
  if (!e || e.type == null) return;
  if (e.type !== 'node') { done = true; return; }
  if (!e.tags || !want(e.tags)) return;
  if (e.lat < box[0] || e.lat > box[2] || e.lon < box[1] || e.lon > box[3]) return;
  out.push({ id: e.id, x: +((e.lon - 127.115) * KX).toFixed(2), z: +(-(e.lat - 37.5025) * KZ).toFixed(2), tags: e.tags });
};
for await (const item of createOSMStream('data/seoul/src/south-korea-latest.osm.pbf', { withInfo: false })) {
  if (Array.isArray(item)) item.forEach(handle); else handle(item);
  if (done) break;
}
fs.writeFileSync('data/seoul/street-work/osm-nodes.json', JSON.stringify(out));
const k = {}; for (const n of out) { const t = n.tags; const c = t.highway || t.man_made || t.emergency || t.amenity || t.barrier; k[c] = (k[c] || 0) + 1; }
console.log(out.length, JSON.stringify(k));
