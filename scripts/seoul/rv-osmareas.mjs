// 복제 구역 둘레의 OSM 숲·공원·잔디 면(way, 다각형) 을 PBF 에서 id·태그와 함께 뽑음 (숲 채움 forestFill 의 근거)
//  node scripts/seoul/rv-osmareas.mjs <구역> [반경m=900] → refs/roadview/<구역>/osm-areas.json
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';
const [area, rArg = '900'] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(path.join('public', 'replica', `${area}.json`), 'utf8'));
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const R = +rArg, dLat = R / KZ, dLon = R / KX;
const box = [spec.center.lat - dLat, spec.center.lon - dLon, spec.center.lat + dLat, spec.center.lon + dLon];
const nodes = new Map(), out = [];
const want = (t) => t && (['forest', 'grass', 'meadow', 'village_green'].includes(t.landuse) || ['wood', 'scrub', 'grassland'].includes(t.natural) || ['park', 'garden'].includes(t.leisure));
const handle = (e) => {
  if (!e || e.type == null) return;
  if (e.type === 'node') { if (e.lat >= box[0] && e.lat <= box[2] && e.lon >= box[1] && e.lon <= box[3]) nodes.set(e.id, [+((e.lon - 127.115) * KX).toFixed(1), +(-(e.lat - 37.5025) * KZ).toFixed(1)]); return; }
  if (e.type === 'way') {
    const pts = e.refs.map((r) => nodes.get(r)).filter(Boolean);
    if (!pts.length) return;
    if (want(e.tags)) { if (pts.length >= 3 && pts.length >= e.refs.length * 0.8) out.push({ id: e.id, tags: e.tags, ring: pts }); }
    else ways.set(e.id, e.refs);
    return;
  }
  // 다각형 관계 (multipolygon): outer 길들을 이어 고리로 (잘린 부분은 구역 안 점만)
  if (e.type === 'relation' && want(e.tags)) {
    const outers = (e.members || []).filter((m) => m.type === 'way' && (m.role || 'outer') === 'outer').map((m) => ways.get(m.ref)).filter(Boolean);
    if (!outers.length) return;
    const rings = []; let left = outers.map((r) => r.slice());
    while (left.length) { let cur = left.shift(); let grew = true;
      while (grew && cur[0] !== cur[cur.length - 1]) { grew = false;
        for (let k = 0; k < left.length; k++) { const w = left[k];
          if (w[0] === cur[cur.length - 1]) { cur = cur.concat(w.slice(1)); } else if (w[w.length - 1] === cur[cur.length - 1]) { cur = cur.concat(w.slice(0, -1).reverse()); } else if (w[w.length - 1] === cur[0]) { cur = w.concat(cur.slice(1)); } else if (w[0] === cur[0]) { cur = w.slice().reverse().concat(cur.slice(1)); } else continue;
          left.splice(k, 1); grew = true; break; } }
      rings.push(cur); }
    for (const r of rings) { const pts = r.map((q) => nodes.get(q)).filter(Boolean); if (pts.length >= 3) out.push({ id: 'r' + e.id, tags: e.tags, ring: pts, clipped: pts.length < r.length }); }
  }
};
const ways = new Map();
for await (const item of createOSMStream(path.join('data', 'seoul', 'src', 'south-korea-latest.osm.pbf'), { withInfo: false })) {
  if (Array.isArray(item)) item.forEach(handle); else handle(item);
}
fs.writeFileSync(path.join('refs', 'roadview', area, 'osm-areas.json'), JSON.stringify(out));
console.log(out.length, 'areas', out.map((a) => `${a.id}:${a.tags.landuse || a.tags.natural || a.tags.leisure}:${a.tags.name || ''}`).join(' | '));
