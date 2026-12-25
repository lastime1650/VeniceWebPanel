// 진척도 맵 바탕: 서울(구)·경기(시군구) 행정 경계를 OSM PBF 에서 뽑아 refs/progress/bounds.json 으로
//  admin_level 4(시도)·6(시군구)·7(일반구) 관계 → 바깥 고리(way 이어붙임) → [lon,lat] 고리 목록
//  node scripts/seoul/progress-bounds.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';

const PBF = path.join('data', 'seoul', 'src', 'south-korea-latest.osm.pbf');
const BBOX = { S: 37.20, W: 126.60, N: 37.90, E: 127.40 };   // 맵 범위(37.33–37.77, 126.76–127.25)보다 넉넉히
const OUT = path.join('refs', 'progress', 'bounds.json');

const rels = [];            // { id, name, level, outer: wayId[] }
const wantWays = new Set();
const ways = new Map();     // id → nodeRefs
const wantNodes = new Set();
const nodes = new Map();    // id → [lon,lat]

const isTagged = (t) => t && t.boundary === 'administrative' && ['4', '6', '7'].includes(t.admin_level);

console.log('pass 1: relations');
for await (const it of createOSMStream(PBF, { withInfo: false })) {
  const items = Array.isArray(it) ? it : [it];
  for (const e of items) {
    if (e.type !== 'relation' || !isTagged(e.tags)) continue;
    const outer = (e.members || []).filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === '')).map((m) => m.ref);
    if (!outer.length) continue;
    rels.push({ id: e.id, name: e.tags.name || '', nameEn: e.tags['name:en'] || '', level: +e.tags.admin_level, outer });
    for (const w of outer) wantWays.add(w);
  }
}
console.log('relations', rels.length, 'ways wanted', wantWays.size);

console.log('pass 2: ways');
for await (const it of createOSMStream(PBF, { withInfo: false })) {
  const items = Array.isArray(it) ? it : [it];
  for (const e of items) {
    if (e.type !== 'way' || !wantWays.has(e.id)) continue;
    ways.set(e.id, e.refs);
    for (const n of e.refs) wantNodes.add(n);
  }
}
console.log('ways', ways.size, 'nodes wanted', wantNodes.size);

console.log('pass 3: nodes');
for await (const it of createOSMStream(PBF, { withInfo: false })) {
  const items = Array.isArray(it) ? it : [it];
  for (const e of items) {
    if (e.type !== 'node' || !wantNodes.has(e.id)) continue;
    nodes.set(e.id, [+e.lon.toFixed(5), +e.lat.toFixed(5)]);
  }
}
console.log('nodes', nodes.size);

/** way 조각들을 끝점끼리 이어 닫힌 고리들로 */
function rings(wayIds) {
  const segs = wayIds.map((w) => ways.get(w)).filter((r) => r && r.length > 1).map((r) => r.slice());
  const out = [];
  while (segs.length) {
    let ring = segs.shift();
    let grew = true;
    while (ring[0] !== ring[ring.length - 1] && grew) {
      grew = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], a = ring[ring.length - 1], b = ring[0];
        if (s[0] === a) ring = ring.concat(s.slice(1));
        else if (s[s.length - 1] === a) ring = ring.concat(s.slice(0, -1).reverse());
        else if (s[s.length - 1] === b) ring = s.slice(0, -1).concat(ring);
        else if (s[0] === b) ring = s.slice(1).reverse().concat(ring);
        else continue;
        segs.splice(i, 1); grew = true; break;
      }
    }
    const pts = ring.map((n) => nodes.get(n)).filter(Boolean);
    if (pts.length > 3) out.push(pts);
  }
  return out;
}

const inBox = (r) => r.some(([x, y]) => x > BBOX.W && x < BBOX.E && y > BBOX.S && y < BBOX.N);
const areas = [];
for (const r of rels) {
  const rs = rings(r.outer).filter(inBox);
  if (rs.length) areas.push({ id: r.id, name: r.name, nameEn: r.nameEn, level: r.level, rings: rs });
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ source: 'OpenStreetMap (ODbL), ' + path.basename(PBF), bbox: BBOX, areas }));
console.log('wrote', OUT, areas.length, 'areas:', areas.map((a) => `${a.level}:${a.name}`).join(', '));
