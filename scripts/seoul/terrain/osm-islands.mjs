// 서울 둘레 OSM place=island/islet (길·관계) → 링 좌표 (지도 x,z)
import fs from 'node:fs';
import { createOSMStream } from 'osm-pbf-parser-node';
const PBF = 'C:/VeniceWeb/data/seoul/src/south-korea-latest.osm.pbf';
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574, BOX = [37.40, 126.70, 37.72, 127.25];
const isIsl = (t) => t && (t.place === 'island' || t.place === 'islet');
const iways = new Map(), irels = [], need = new Set();
for await (const it of createOSMStream(PBF, { withInfo: false })) for (const e of Array.isArray(it) ? it : [it]) {
  if (!e || e.type === 'node') continue;
  if (e.type === 'way' && isIsl(e.tags)) iways.set(e.id, { tags: e.tags, refs: e.refs });
  if (e.type === 'relation' && isIsl(e.tags)) { irels.push(e); for (const m of e.members) if (m.type === 'way') need.add(m.ref); }
}
const mways = new Map(), nodes = new Map();
for await (const it of createOSMStream(PBF, { withInfo: false })) for (const e of Array.isArray(it) ? it : [it]) {
  if (!e) continue;
  if (e.type === 'node') { if (e.lat > BOX[0] && e.lat < BOX[2] && e.lon > BOX[1] && e.lon < BOX[3]) nodes.set(e.id, [(e.lon - 127.115) * KX, -(e.lat - 37.5025) * KZ]); }
  else if (e.type === 'way' && need.has(e.id)) mways.set(e.id, e.refs);
}
const ring = (refs) => { const p = refs.map((r) => nodes.get(r)); return p.every(Boolean) ? p : null; };
const out = [];
for (const [id, w] of iways) { const r = ring(w.refs); if (r) out.push({ id: 'w' + id, name: w.tags.name || w.tags['name:ko'] || '', place: w.tags.place, rings: [r] }); }
for (const rel of irels) {
  const rs = rel.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => mways.get(m.ref)).filter(Boolean).map(ring).filter(Boolean);
  if (rs.length) out.push({ id: 'r' + rel.id, name: rel.tags.name || '', place: rel.tags.place, rings: rs, parts: true });
}
fs.writeFileSync('C:/VeniceWeb/data/seoul/ground/work/osm-islands.json', JSON.stringify(out));
console.log('islands in box', out.length, out.map((o) => o.name).filter(Boolean).slice(0, 40).join(', '));
