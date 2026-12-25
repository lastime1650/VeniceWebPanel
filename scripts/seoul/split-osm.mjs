// 서울 + 근교: 한국 OSM 파일(.osm.pbf)을 한 번 훑어 큰 조각(4km)별 파일로 나눔
//  node --max-old-space-size=6000 scripts/seoul/split-osm.mjs → data/seoul/region/osm-tiles/<tx>_<tz>.ndjson
//  한 줄 = 요소 하나 (extract-pbf.mjs와 같은 모양: node{lat,lon} / way{nodes,geometry} / relation{members[].geometry})
//  노드 좌표는 정렬된 숫자 배열에 담고 이진 탐색 (Map보다 메모리가 훨씬 적음)
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';
import { ROOT, OUT_DIR, inBBox, proj, tilesFor } from './region.mjs';

const SRC = path.join(ROOT, 'data', 'seoul', 'src', 'south-korea-latest.osm.pbf');
const DIR = path.join(OUT_DIR, 'osm-tiles');
fs.rmSync(DIR, { recursive: true, force: true });
fs.mkdirSync(DIR, { recursive: true });
const M = 0.004; // 가장자리 건물·길이 잘리지 않게 좌표는 조금 넓게
const WAY_KEYS = ['building', 'building:part', 'highway', 'railway', 'natural', 'waterway', 'leisure', 'landuse', 'amenity', 'man_made', 'barrier'];
const NODE_OK = (t) => t.amenity || t.shop || t.name || ['bus_stop', 'crossing', 'traffic_signals'].includes(t.highway) || t.natural === 'tree';

// ── 늘어나는 숫자 배열
class Grow {
  constructor(T, cap = 1 << 20) { this.T = T; this.a = new T(cap); this.n = 0; }
  push(v) { if (this.n === this.a.length) { const b = new this.T(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = v; }
}
const nId = new Grow(Float64Array, 1 << 23), nLat = new Grow(Float64Array, 1 << 23), nLon = new Grow(Float64Array, 1 << 23);
const wId = new Grow(Float64Array), wStart = new Grow(Int32Array), wIdx = new Grow(Int32Array, 1 << 23);
const find = (ids, n, id) => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1; const v = ids[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };

// ── 조각 파일에 나눠 쓰기 (모아서 한 번에)
const buf = new Map();
let bufBytes = 0;
function emit(tiles, obj) {
  const line = JSON.stringify(obj) + '\n';
  for (const k of tiles) { let b = buf.get(k); if (!b) { b = []; buf.set(k, b); } b.push(line); }
  bufBytes += line.length * tiles.length;
  if (bufBytes > 200e6) flush();
}
function flush() {
  for (const [k, b] of buf) if (b.length) fs.appendFileSync(path.join(DIR, `${k}.ndjson`), b.join(''));
  buf.clear();
  bufBytes = 0;
}
const tilesOfGeom = (geom) => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const g of geom) { const [x, z] = proj(g.lat, g.lon); if (x < a) a = x; if (z < b) b = z; if (x > c) c = x; if (z > d) d = z; }
  return tilesFor(a, b, c, d);
};

const t0 = Date.now();
let lastId = -Infinity, nNodes = 0, nWays = 0, nRels = 0, kept = { node: 0, way: 0, relation: 0 }, phase = 'node';
for await (const item of createOSMStream(SRC, { withInfo: false })) {
  if (Array.isArray(item)) { for (const e of item) handle(e); continue; }
  handle(item);
}
function handle(e) {
  if (e.type === 'node') {
    nNodes++;
    if (!inBBox(e.lat, e.lon, M)) return;
    if (e.id <= lastId) throw new Error('노드 id가 정렬돼 있지 않음');
    lastId = e.id;
    nId.push(e.id); nLat.push(e.lat); nLon.push(e.lon);
    const t = e.tags;
    if (t && NODE_OK(t) && inBBox(e.lat, e.lon)) {
      const [x, z] = proj(e.lat, e.lon);
      emit(tilesFor(x, z, x, z, 0), { type: 'node', id: e.id, lat: e.lat, lon: e.lon, tags: t });
      kept.node++;
    }
  } else if (e.type === 'way') {
    if (phase !== 'way') { phase = 'way'; console.log(`nodes ${nNodes} → kept coords ${nId.n} (${Math.round((Date.now() - t0) / 1000)}s)`); }
    nWays++;
    const idx = e.refs.map((r) => find(nId.a, nId.n, r));
    if (!idx.some((i) => i >= 0)) return;
    wId.push(e.id); wStart.push(wIdx.n);
    for (const i of idx) wIdx.push(i);
    const t = e.tags;
    if (!t || !WAY_KEYS.some((k) => k in t)) return;
    const nodes = [], geometry = [];
    idx.forEach((i, k) => { if (i >= 0) { nodes.push(e.refs[k]); geometry.push({ lat: nLat.a[i], lon: nLon.a[i] }); } });
    if (geometry.length < 2) return;
    emit(tilesOfGeom(geometry), { type: 'way', id: e.id, nodes, geometry, tags: t });
    kept.way++;
  } else if (e.type === 'relation') {
    if (phase !== 'relation') { phase = 'relation'; wStart.push(wIdx.n); console.log(`ways ${nWays} → kept ${wId.n} (${Math.round((Date.now() - t0) / 1000)}s)`); }
    nRels++;
    const t = e.tags;
    if (!t || !(t.type === 'multipolygon' || t.type === 'building') || !WAY_KEYS.some((k) => k in t)) return;
    const members = [];
    const all = [];
    for (const m of e.members) {
      if (m.type !== 'way') continue;
      const w = find(wId.a, wId.n, m.ref);
      if (w < 0) continue;
      const geometry = [];
      for (let q = wStart.a[w]; q < wStart.a[w + 1]; q++) { const i = wIdx.a[q]; if (i >= 0) geometry.push({ lat: nLat.a[i], lon: nLon.a[i] }); }
      if (geometry.length >= 2) { members.push({ type: 'way', ref: m.ref, role: m.role, geometry }); all.push(...geometry); }
    }
    if (!members.length) return;
    emit(tilesOfGeom(all), { type: 'relation', id: e.id, members, tags: t });
    kept.relation++;
  }
}
flush();
const files = fs.readdirSync(DIR);
const mb = files.reduce((s, f) => s + fs.statSync(path.join(DIR, f)).size, 0) / 1e6;
fs.writeFileSync(path.join(OUT_DIR, 'osm-split.json'), JSON.stringify({ source: path.basename(SRC), osmTime: fs.statSync(SRC).mtime.toISOString(), tiles: files.length, mb: Math.round(mb), kept }));
console.log(JSON.stringify({ scanned: { nNodes, nWays, nRels }, coords: nId.n, kept, tiles: files.length, mb: Math.round(mb), sec: Math.round((Date.now() - t0) / 1000), heapMB: Math.round(process.memoryUsage().heapUsed / 1e6), rssMB: Math.round(process.memoryUsage().rss / 1e6) }));
