// 서울 + 근교 맵 미리 만들기: 큰 조각(4km)마다 server/seoulMap.js의 build()를 돌려 칸(200m)을 한 파일에 모음
//  순서: split-osm.mjs (OSM → osm-tiles) → extract-vworld.mjs --region (건물대장 → vw-tiles) → 이 스크립트
//  node --max-old-space-size=6000 scripts/seoul/build-region.mjs
//  결과 (data/seoul/region):
//   chunks.pack + chunks.idx.json   칸 JSON을 이어 붙인 파일 + {"cx,cz": [위치, 길이]}
//   places.json                     [이름, 종류, x, z, 면이면 1]
//   graph.bin                       걷는 길 그래프 (Float32 x[n], z[n], Int32 row[n+1], Int32 to[e], Float32 w[e], Float32 off[e])
//   meta.json                       범위·개수·출처·그래프 크기
import fs from 'node:fs';
import path from 'node:path';
import { build, graphCsr } from '../../server/seoulMap.js';
import { OUT_DIR, TILE, BBOX, ORIGIN, CHUNK } from './region.mjs';

const OSM_DIR = path.join(OUT_DIR, 'osm-tiles'), VW_DIR = path.join(OUT_DIR, 'vw-tiles');
const readLines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const keys = [...new Set([...fs.readdirSync(OSM_DIR), ...(fs.existsSync(VW_DIR) ? fs.readdirSync(VW_DIR) : [])].map((f) => f.replace('.ndjson', '')))].sort();

class Grow {
  constructor(T, cap = 1 << 20) { this.T = T; this.a = new T(cap); this.n = 0; }
  push(v) { if (this.n === this.a.length) { const b = new this.T(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = v; }
  get view() { return this.a.subarray(0, this.n); }
}
const gIdx = new Map(); // OSM 노드 id → 그래프 번호
const gx = new Grow(Float32Array), gz = new Grow(Float32Array);
const eSrc = new Grow(Int32Array, 1 << 22), eDst = new Grow(Int32Array, 1 << 22), eW = new Grow(Float32Array, 1 << 22), eOff = new Grow(Float32Array, 1 << 22);

const tmpPack = path.join(OUT_DIR, 'chunks.pack.tmp');
const pack = fs.openSync(tmpPack, 'w');
let packOff = 0;
const index = {};
const places = [];
const counts = {};
const addCounts = (c, into = counts) => { for (const [k, v] of Object.entries(c)) { if (typeof v === 'number') into[k] = (into[k] || 0) + v; else if (v && typeof v === 'object') addCounts(v, (into[k] ||= {})); } };
let bounds = [Infinity, Infinity, -Infinity, -Infinity];
const t0 = Date.now();
let done = 0;
for (const key of keys) {
  const [tx, tz] = key.split('_').map(Number);
  const rect = [tx * TILE, tz * TILE, (tx + 1) * TILE, (tz + 1) * TILE];
  const elements = readLines(path.join(OSM_DIR, `${key}.ndjson`));
  const vw = readLines(path.join(VW_DIR, `${key}.ndjson`));
  const s = build({ elements }, { rect, vw });
  for (const [ck, c] of s.chunks) {
    if (!c.b.length && !c.r.length && !c.a.length && !c.l.length && !c.p.length && !c.t.length) continue;
    const buf = Buffer.from(JSON.stringify(c));
    fs.writeSync(pack, buf, 0, buf.length, packOff);
    index[ck] = [packOff, buf.length];
    packOff += buf.length;
  }
  for (const p of s.places) places.push(p.area ? [p.name, p.kind, p.x, p.z, 1] : [p.name, p.kind, p.x, p.z]);
  const { nodePos, adj } = s.graph;
  const gi = (id) => { let i = gIdx.get(id); if (i === undefined) { i = gIdx.size; gIdx.set(id, i); const p = nodePos.get(id); gx.push(p[0]); gz.push(p[1]); } return i; };
  for (const [u, list] of adj) { const a = gi(u); for (const e of list) { eSrc.push(a); eDst.push(gi(e[0])); eW.push(e[1]); eOff.push(e[2]); } }
  addCounts(s.counts);
  if (s.chunks.size) bounds = [Math.min(bounds[0], s.bounds[0]), Math.min(bounds[1], s.bounds[1]), Math.max(bounds[2], s.bounds[2]), Math.max(bounds[3], s.bounds[3])];
  done++;
  if (done % 10 === 0 || done === keys.length) console.log(`${done}/${keys.length} 조각 · 칸 ${Object.keys(index).length} · 장소 ${places.length} · 노드 ${gIdx.size} · 간선 ${eSrc.n} · ${Math.round((Date.now() - t0) / 1000)}s · heap ${Math.round(process.memoryUsage().heapUsed / 1e6)}MB`);
}
fs.closeSync(pack);
// 범위는 칸이 있는 곳까지 (여유분 요소가 bounds를 넓히므로 맵 상자로 자름)
const [bx0, bz0] = [(BBOX.W - ORIGIN.lon) * 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180), -(BBOX.N - ORIGIN.lat) * 110574];
const [bx1, bz1] = [(BBOX.E - ORIGIN.lon) * 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180), -(BBOX.S - ORIGIN.lat) * 110574];
bounds = [Math.max(bounds[0], bx0), Math.max(bounds[1], bz0), Math.min(bounds[2], bx1), Math.min(bounds[3], bz1)].map((v) => Math.round(v));

const g = graphCsr(gIdx.size, gx.view, gz.view, eSrc.view, eDst.view, eW.view, eOff.view, eSrc.n);
const gb = fs.openSync(path.join(OUT_DIR, 'graph.bin.tmp'), 'w');
for (const a of [g.x, g.z, g.row, g.to, g.w, g.off]) fs.writeSync(gb, Buffer.from(a.buffer, a.byteOffset, a.byteLength));
fs.closeSync(gb);
const split = JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'osm-split.json'), 'utf8'));
fs.writeFileSync(path.join(OUT_DIR, 'places.json'), JSON.stringify(places));
fs.writeFileSync(path.join(OUT_DIR, 'chunks.idx.json'), JSON.stringify(index));
fs.renameSync(tmpPack, path.join(OUT_DIR, 'chunks.pack'));
fs.renameSync(path.join(OUT_DIR, 'graph.bin.tmp'), path.join(OUT_DIR, 'graph.bin'));
const meta = { builtAt: new Date().toISOString(), bbox: BBOX, origin: ORIGIN, chunk: CHUNK, tile: TILE, bounds, counts, osmTime: split.osmTime, vworld: fs.existsSync(VW_DIR), graph: { n: g.n, e: eSrc.n }, chunks: Object.keys(index).length, packMB: Math.round(packOff / 1e6), places: places.length };
fs.writeFileSync(path.join(OUT_DIR, 'meta.json'), JSON.stringify(meta, null, 1)); // 마지막에 써야 서버가 다 된 자료만 읽음
console.log(JSON.stringify({ ...meta, counts: undefined, sec: Math.round((Date.now() - t0) / 1000) }));
console.log(JSON.stringify(counts));
