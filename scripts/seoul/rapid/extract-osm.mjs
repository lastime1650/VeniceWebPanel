// 1단계: OSM 건물 (data/seoul/region/osm-tiles 4 km) → 1 km 타일 ndjson (data/seoul/rapid/osm/<tile>.ndjson)
//  way·relation 중 building / building:part. 고리는 지도 미터(0.01 m). 4 km 조각의 여유분 때문에 겹치는 요소는 id 로 한 번만
//  node scripts/seoul/rapid/extract-osm.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA, toLocal, tileOf, ringArea, ringCentroid, r2, mkdirp } from './geo.mjs';

const SRC = path.join(ROOT, 'data', 'seoul', 'region', 'osm-tiles');
const OUTD = path.join(DATA, 'osm');
fs.rmSync(OUTD, { recursive: true, force: true });
mkdirp(OUTD);
const KEEP = ['building', 'building:part', 'height', 'building:height', 'min_height', 'building:levels', 'building:min_level', 'roof:shape', 'roof:levels', 'roof:height', 'roof:colour', 'roof:material', 'building:colour', 'building:material', 'name', 'layer', 'location', 'start_date'];
const seen = new Set();
const buf = new Map();
const ring = (geom) => {
  const r = [];
  for (const g of geom) { const [x, z] = toLocal(g.lat, g.lon); r.push(r2(x), r2(z)); }
  if (r.length >= 8 && r[0] === r[r.length - 2] && r[1] === r[r.length - 1]) r.length -= 2;
  return r.length >= 6 ? r : null;
};
/** 멀티폴리곤 조각 잇기 (seoulMap.js joinRings 와 같은 생각) */
function joinRings(parts) {
  const rings = [], left = parts.filter((p) => p.length >= 2).map((p) => p.slice());
  const same = (a, b) => Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lon - b.lon) < 1e-7;
  while (left.length) {
    let cur = left.shift(), guard = 0;
    while (!same(cur[0], cur[cur.length - 1]) && guard++ < 500) {
      const end = cur[cur.length - 1];
      const i = left.findIndex((p) => same(p[0], end) || same(p[p.length - 1], end));
      if (i < 0) break;
      const p = left.splice(i, 1)[0];
      cur = cur.concat(same(p[0], end) ? p.slice(1) : p.reverse().slice(1));
    }
    if (cur.length >= 4 && same(cur[0], cur[cur.length - 1])) rings.push(cur);
  }
  return rings;
}
let n = 0, parts = 0;
const t0 = Date.now();
for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith('.ndjson'))) {
  for (const line of fs.readFileSync(path.join(SRC, f), 'utf8').split('\n')) {
    if (!line || !line.includes('"building')) continue;
    const e = JSON.parse(line);
    const t = e.tags || {};
    if (!t.building && !t['building:part']) continue;
    if (e.type === 'node') continue;
    const id = `${e.type[0]}${e.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    let rings = [];
    if (e.type === 'way') {
      if (!e.geometry || e.nodes?.[0] !== e.nodes?.[e.nodes.length - 1]) continue;
      const r = ring(e.geometry);
      if (r) rings = [r];
    } else if (e.type === 'relation' && e.members) {
      const outer = [], inner = [];
      for (const m of e.members) if (m.type === 'way' && m.geometry) (m.role === 'inner' ? inner : outer).push(m.geometry);
      const oR = joinRings(outer).map(ring).filter(Boolean), iR = joinRings(inner).map(ring).filter(Boolean);
      // 바깥 고리마다 건물 하나 (구멍은 그 안에 든 것만)
      for (const o of oR) {
        const holes = iR.filter((h) => { const [hx, hz] = ringCentroid(h); return pip(o, hx, hz); });
        rings.push(o, ...holes.map((h) => ({ hole: h })));
      }
    }
    if (!rings.length) continue;
    const tags = {};
    for (const k of KEEP) if (t[k] != null) tags[k] = t[k];
    // 바깥 고리마다 한 줄
    let cur = null;
    const flush = () => {
      if (!cur) return;
      const [cx, cz] = ringCentroid(cur.r[0]);
      const key = tileOf(cx, cz);
      let a = buf.get(key);
      if (!a) buf.set(key, (a = []));
      a.push(JSON.stringify(cur));
      n++;
    };
    for (const r of rings) {
      if (r.hole) { if (cur) cur.r.push(r.hole); continue; }
      flush();
      cur = { id, r: [r], t: tags, part: !t.building };
      if (!t.building) parts++;
    }
    flush();
  }
}
function pip(r, x, z) { let c = false; for (let i = 0, k = r.length / 2, j = k - 1; i < k; j = i++) { const xi = r[i * 2], zi = r[i * 2 + 1], xj = r[j * 2], zj = r[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; }
for (const [k, a] of buf) fs.writeFileSync(path.join(OUTD, `${k}.ndjson`), a.join('\n') + '\n');
fs.writeFileSync(path.join(OUTD, '_meta.json'), JSON.stringify({ source: 'osm-tiles (south-korea-latest.osm.pbf)', buildings: n, parts, tiles: buf.size, builtAt: new Date().toISOString() }, null, 1));
console.log(JSON.stringify({ buildings: n, parts, tiles: buf.size, sec: Math.round((Date.now() - t0) / 1000) }));
