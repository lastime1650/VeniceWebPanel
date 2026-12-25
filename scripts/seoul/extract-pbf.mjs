// 실제 서울 맵: Geofabrik 한국 OSM 파일(.osm.pbf)에서 송파 일대만 잘라 서버가 읽는 형식으로
//  node scripts/seoul/extract-pbf.mjs [bbox S,W,N,E] → data/seoul/osm-songpa.json
//  원본: https://download.geofabrik.de/asia/south-korea-latest.osm.pbf (© OpenStreetMap contributors, ODbL)
//  한 번 훑기: 노드(범위 안 좌표 기억) → 길(범위 안 노드가 하나라도 있으면) → 관계(멀티폴리곤: 구성 길의 좌표를 붙임)
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const SRC = path.join(ROOT, 'data', 'seoul', 'src', 'south-korea-latest.osm.pbf');
const OUT = path.join(ROOT, 'data', 'seoul', 'osm-songpa.json');
const [S, W, N, E] = (process.argv[2] || process.env.SEOUL_BBOX || '37.455,127.050,37.550,127.180').split(',').map(Number);
// 가장자리에 걸친 건물·길이 잘리지 않게 좌표는 조금 넓게 기억
const M = 0.004;
const inBox = (lat, lon) => lat >= S - M && lat <= N + M && lon >= W - M && lon <= E + M;
const WAY_KEYS = ['building', 'building:part', 'highway', 'railway', 'natural', 'waterway', 'leisure', 'landuse', 'amenity', 'man_made', 'barrier'];
const NODE_OK = (t) => t.amenity || t.shop || t.name || ['bus_stop', 'crossing', 'traffic_signals'].includes(t.highway) || t.natural === 'tree';

const t0 = Date.now();
const coords = new Map(); // node id → [lat, lon]
const ways = new Map(); // way id → { refs, tags }
const out = [];
let nNodes = 0, nWays = 0, nRels = 0;
for await (const item of createOSMStream(SRC, { withInfo: false })) {
  if (Array.isArray(item)) { for (const e of item) handle(e); continue; }
  handle(item);
}
function handle(e) {
  if (e.type === 'node') {
    nNodes++;
    if (!inBox(e.lat, e.lon)) return;
    coords.set(e.id, [e.lat, e.lon]);
    const t = e.tags;
    if (t && NODE_OK(t) && e.lat >= S && e.lat <= N && e.lon >= W && e.lon <= E) out.push({ type: 'node', id: e.id, lat: e.lat, lon: e.lon, tags: t });
  } else if (e.type === 'way') {
    nWays++;
    if (!e.refs.some((r) => coords.has(r))) return;
    ways.set(e.id, { refs: e.refs, tags: e.tags });
    const t = e.tags;
    if (t && WAY_KEYS.some((k) => k in t)) {
      const geometry = e.refs.map((r) => coords.get(r)).filter(Boolean).map(([lat, lon]) => ({ lat, lon }));
      if (geometry.length >= 2) out.push({ type: 'way', id: e.id, nodes: e.refs.filter((r) => coords.has(r)), geometry, tags: t });
    }
  } else if (e.type === 'relation') {
    nRels++;
    const t = e.tags;
    if (!t || !(t.type === 'multipolygon' || t.type === 'building') || !WAY_KEYS.some((k) => k in t)) return;
    const members = [];
    for (const m of e.members) {
      if (m.type !== 'way') continue;
      const w = ways.get(m.ref);
      if (!w) continue;
      const geometry = w.refs.map((r) => coords.get(r)).filter(Boolean).map(([lat, lon]) => ({ lat, lon }));
      if (geometry.length >= 2) members.push({ type: 'way', ref: m.ref, role: m.role, geometry });
    }
    if (members.length) out.push({ type: 'relation', id: e.id, members, tags: t });
  }
}
const ts = fs.statSync(SRC).mtime.toISOString();
const buf = Buffer.from(JSON.stringify({ version: 0.6, generator: 'extract-pbf (geofabrik)', osm3s: { timestamp_osm_base: ts, copyright: '© OpenStreetMap contributors, ODbL' }, bbox: [S, W, N, E].join(','), elements: out }));
fs.writeFileSync(OUT, buf);
const kinds = {};
for (const e of out) kinds[e.type] = (kinds[e.type] || 0) + 1;
console.log(JSON.stringify({ scanned: { nNodes, nWays, nRels }, kept: kinds, buildings: out.filter((e) => e.tags?.building).length, mb: +(buf.length / 1e6).toFixed(1), sec: Math.round((Date.now() - t0) / 1000) }));
