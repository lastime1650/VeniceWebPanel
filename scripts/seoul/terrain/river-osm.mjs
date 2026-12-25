// terrain-river: 서울 수변 회랑에 쓰는 OSM 면·선 (공원·물·섬·제방·자전거길·주차장 등) 을 PBF 에서 3 번 읽어 뽑음
//  (1) 관계 → 필요한 길 id, (2) 길 → 필요한 마디 id, (3) 마디 좌표. 메모리 작게 (필요한 것만 담음).
//  node scripts/seoul/terrain/river-osm.mjs  → data/seoul/ground/river/osm-river.json  (이 PC 전용 분석 자료)
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';
const PBF = path.join('data', 'seoul', 'src', 'south-korea-latest.osm.pbf');
const OUT = path.join('data', 'seoul', 'ground', 'river', 'osm-river.json');
const BOX = [37.41, 126.73, 37.72, 127.24];
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const AREA = (t) => t && (
  ['park', 'recreation_ground', 'nature_reserve', 'pitch', 'sports_centre', 'golf_course', 'playground', 'garden', 'track', 'marina', 'slipway'].includes(t.leisure) ||
  ['grass', 'meadow', 'recreation_ground', 'construction', 'brownfield', 'basin', 'reservoir'].includes(t.landuse) ||
  ['water', 'wetland', 'sand', 'beach', 'scrub', 'grassland', 'bare_rock', 'shingle'].includes(t.natural) ||
  t.waterway === 'riverbank' || t.amenity === 'parking' || ['island', 'islet'].includes(t.place) || t.man_made === 'pier' || t.area === 'yes' && t.highway);
const LINE = (t) => t && (
  ['cycleway', 'footway', 'path', 'service', 'track', 'steps', 'pedestrian'].includes(t.highway) ||
  ['embankment', 'dyke', 'pier', 'breakwater'].includes(t.man_made) || ['retaining_wall', 'wall'].includes(t.barrier) ||
  ['river', 'stream', 'canal', 'weir', 'dam', 'ditch', 'drain'].includes(t.waterway) || t.natural === 'cliff' || t.natural === 'coastline');
async function scan(fn) {
  for await (const item of createOSMStream(PBF, { withInfo: false })) { if (Array.isArray(item)) item.forEach(fn); else fn(item); }
}
const relWays = new Set(), rels = [];
await scan((e) => {
  if (e?.type !== 'relation' || !AREA(e.tags)) return;
  const m = (e.members || []).filter((q) => q.type === 'way');
  rels.push({ id: e.id, tags: e.tags, members: m.map((q) => [q.ref, q.role || 'outer']) });
  m.forEach((q) => relWays.add(q.ref));
});
console.log('relations', rels.length, 'member ways', relWays.size);
// (2) 상자 안 마디: PBF 는 마디 id 순서 → 정렬된 배열 + 이분 탐색 (Map 보다 작게)
let ids = new Float64Array(1 << 22), xs = new Float32Array(1 << 22), zs = new Float32Array(1 << 22), nn = 0;
await scan((e) => {
  if (e?.type !== 'node') return;
  if (e.lat < BOX[0] || e.lat > BOX[2] || e.lon < BOX[1] || e.lon > BOX[3]) return;
  if (nn === ids.length) { const g = (A, T) => { const B = new T(A.length * 2); B.set(A); return B; }; ids = g(ids, Float64Array); xs = g(xs, Float32Array); zs = g(zs, Float32Array); }
  ids[nn] = e.id; xs[nn] = (e.lon - 127.115) * KX; zs[nn] = -(e.lat - 37.5025) * KZ; nn++;
});
for (let k = 1; k < nn; k++) if (ids[k] < ids[k - 1]) throw Error('nodes not sorted');
console.log('nodes in box', nn);
const node = (id) => { let lo = 0, hi = nn - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (ids[m] === id) return [+xs[m].toFixed(2), +zs[m].toFixed(2)]; if (ids[m] < id) lo = m + 1; else hi = m - 1; } return null; };
const ways = new Map();
await scan((e) => {
  if (e?.type !== 'way') return;
  const a = AREA(e.tags), l = LINE(e.tags), r = relWays.has(e.id);
  if (!a && !l && !r) return;
  if (!node(e.refs[0]) && !node(e.refs[e.refs.length - 1]) && !node(e.refs[e.refs.length >> 1])) return;
  ways.set(e.id, { tags: a || l ? e.tags : null, refs: e.refs, kind: a ? 'area' : l ? 'line' : 'member' });
});
console.log('ways', ways.size);
const nodes = { get: node };
const inBox = (pts) => pts.some(([x, z]) => true);
const out = { areas: [], lines: [], box: BOX };
for (const [id, w] of ways) {
  if (!w.tags) continue;
  const pts = w.refs.map((q) => nodes.get(q)).filter(Boolean);
  if (pts.length < 2 || pts.length < w.refs.length * 0.5) continue;
  if (w.kind === 'area' && w.refs[0] === w.refs[w.refs.length - 1] && pts.length >= 4) out.areas.push({ id: 'w' + id, tags: w.tags, rings: [pts], roles: ['outer'] });
  else out.lines.push({ id: 'w' + id, tags: w.tags, pts, closed: w.refs[0] === w.refs[w.refs.length - 1] });
}
for (const r of rels) {
  const rings = [], roles = [];
  for (const role of ['outer', 'inner']) {
    let left = r.members.filter(([, ro]) => (ro || 'outer') === role).map(([ref]) => ways.get(ref)?.refs).filter(Boolean).map((a) => a.slice());
    while (left.length) {
      let cur = left.shift(); let grew = true;
      while (grew && cur[0] !== cur[cur.length - 1]) {
        grew = false;
        for (let k = 0; k < left.length; k++) {
          const w = left[k];
          if (w[0] === cur[cur.length - 1]) cur = cur.concat(w.slice(1));
          else if (w[w.length - 1] === cur[cur.length - 1]) cur = cur.concat(w.slice(0, -1).reverse());
          else if (w[w.length - 1] === cur[0]) cur = w.concat(cur.slice(1));
          else if (w[0] === cur[0]) cur = w.slice().reverse().concat(cur.slice(1));
          else continue;
          left.splice(k, 1); grew = true; break;
        }
      }
      const pts = cur.map((q) => nodes.get(q)).filter(Boolean);
      if (pts.length >= 4 && pts.length >= cur.length * 0.5) { rings.push(pts); roles.push(role); }
    }
  }
  if (rings.length) out.areas.push({ id: 'r' + r.id, tags: r.tags, rings, roles });
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));
console.log('areas', out.areas.length, 'lines', out.lines.length, '→', OUT);
