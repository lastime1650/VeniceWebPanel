// OSM pbf 에서 서울 둘레 보·댐 (waterway=weir|dam) → data/seoul/structures-work/osm-weirs.json (지도 좌표)
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const pbf = path.join('data', 'seoul', 'src', 'south-korea-latest.osm.pbf');
const inBox = (lat, lon) => lat > 37.4 && lat < 37.72 && lon > 126.75 && lon < 127.2;
const ways = [], want = new Set(), nodes = new Map(), pts = [];
for await (const it of createOSMStream(pbf, { withInfo: false })) {
  if (it.type === 'node' && it.tags && /^(weir|dam)$/.test(it.tags.waterway || '') && inBox(it.lat, it.lon)) pts.push({ name: it.tags.name || '', kind: it.tags.waterway, xz: [(it.lon - 127.115) * KX, -(it.lat - 37.5025) * KZ] });
  if (it.type === 'way' && it.tags && /^(weir|dam)$/.test(it.tags.waterway || '')) { ways.push({ name: it.tags.name || '', kind: it.tags.waterway, refs: it.refs }); for (const r of it.refs) want.add(r); }
}
for await (const it of createOSMStream(pbf, { withInfo: false })) if (it.type === 'node' && want.has(it.id)) nodes.set(it.id, [it.lat, it.lon]);
const out = pts;
for (const w of ways) {
  const ll = w.refs.map((r) => nodes.get(r)).filter(Boolean);
  if (!ll.length || !ll.some(([la, lo]) => inBox(la, lo))) continue;
  out.push({ name: w.name, kind: w.kind, xz: ll.map(([la, lo]) => [+((lo - 127.115) * KX).toFixed(1), +(-(la - 37.5025) * KZ).toFixed(1)]) });
}
fs.writeFileSync('data/seoul/structures-work/osm-weirs.json', JSON.stringify(out, null, 1));
console.log(out.length, 'weirs/dams', out.filter((o) => o.name).map((o) => o.name).join(', '));
