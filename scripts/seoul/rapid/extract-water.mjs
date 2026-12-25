// 물 면 (OSM natural=water · waterway=riverbank, way·relation) → 1 km 타일 ndjson (data/seoul/rapid/water/<tile>.ndjson)
//  merge.py 가 '물 위에 선 OSM 비건물'(이름·높이 없는 building=yes 면이 한강 위에, 강동 1_-7 w1136345492)을 빼는 데 씀.
//  큰 면(한강)은 걸치는 타일마다 통째로 넣음 (잘라 붙이지 않음). 구멍(inner)은 함께.
//  node scripts/seoul/rapid/extract-water.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA, toLocal, TILE, r2, mkdirp } from './geo.mjs';

const SRC = path.join(ROOT, 'data', 'seoul', 'region', 'osm-tiles');
const OUTD = path.join(DATA, 'water');
fs.rmSync(OUTD, { recursive: true, force: true });
mkdirp(OUTD);
const isWater = (t) => t && (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir');
const ring = (geom) => { const r = []; for (const g of geom) { const [x, z] = toLocal(g.lat, g.lon); r.push(r2(x), r2(z)); } return r.length >= 6 ? r : null; };
function joinRings(parts) {
  const rings = [], left = parts.filter((p) => p.length >= 2).map((p) => p.slice());
  const same = (a, b) => Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lon - b.lon) < 1e-7;
  while (left.length) {
    let cur = left.shift(), guard = 0;
    while (!same(cur[0], cur[cur.length - 1]) && guard++ < 5000) {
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
// 4 km 조각마다 같은 관계가 다시 나오고 조각마다 멤버 모양이 다를 수 있음 (한강 r3769500: 15 조각) → 멤버를 ref 로 모아 가장 긴 모양을 씀
const els = new Map();
for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith('.ndjson'))) {
  for (const line of fs.readFileSync(path.join(SRC, f), 'utf8').split('\n')) {
    if (!line || !(line.includes('"water"') || line.includes('riverbank') || line.includes('reservoir'))) continue;
    const e = JSON.parse(line);
    if (!isWater(e.tags) || e.type === 'node') continue;
    const id = `${e.type[0]}${e.id}`;
    const cur = els.get(id);
    if (!cur) { els.set(id, e.type === 'relation' ? { ...e, mm: new Map((e.members || []).filter((m) => m.type === 'way').map((m) => [m.ref, m])) } : e); continue; }
    if (e.type === 'relation') for (const m of e.members || []) {
      if (m.type !== 'way' || !m.geometry) continue;
      const o = cur.mm.get(m.ref);
      if (!o || !o.geometry || o.geometry.length < m.geometry.length) cur.mm.set(m.ref, m);
    }
  }
}
const buf = new Map();
let n = 0;
// 관계는 PBF 전체에서 닫아 둔 것(water-pbf.mjs → water-rel.ndjson)을 씀. 없으면 잘린 조각의 선을 그대로 (merge.py 가 polygonize)
const REL = path.join(DATA, 'water-rel.ndjson');
const relFull = fs.existsSync(REL) ? fs.readFileSync(REL, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : null;
const put = (line2, outer) => {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const r of outer) for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); z0 = Math.min(z0, r[k + 1]); z1 = Math.max(z1, r[k + 1]); }
  for (let i = Math.floor(x0 / TILE); i <= Math.floor(x1 / TILE); i++)
    for (let j = Math.floor(z0 / TILE); j <= Math.floor(z1 / TILE); j++) { const k = `${i}_${j}`; let a = buf.get(k); if (!a) buf.set(k, (a = [])); a.push(line2); }
};
if (relFull) for (const r of relFull) { put(JSON.stringify({ id: r.id, lines: false, outer: r.outer, inner: r.inner }), r.outer); n++; }
for (const [id, e] of els) {
  if (e.type === 'relation' && relFull) continue;
  if (e.type === 'relation') e.members = [...e.mm.values()];
  {
    let outer = [], inner = [];
    if (e.type === 'way') { if (e.geometry && e.nodes?.[0] === e.nodes?.[e.nodes.length - 1]) outer = [ring(e.geometry)].filter(Boolean); }
    else if (e.members) {
      const o = [], i = [];
      for (const m of e.members) if (m.type === 'way' && m.geometry) (m.role === 'inner' ? i : o).push(m.geometry);
      // 관계는 선 그대로 넘김 (잇기는 merge.py 가 shapely polygonize 로 — 한강처럼 멤버가 빠진 곳이 있어도 닫힌 면은 살림)
      outer = o.map(ring).filter(Boolean); inner = i.map(ring).filter(Boolean);
    }
    if (!outer.length) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const r of outer) for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); z0 = Math.min(z0, r[k + 1]); z1 = Math.max(z1, r[k + 1]); }
    const line2 = JSON.stringify({ id, lines: e.type === 'relation', outer, inner });
    for (let i = Math.floor(x0 / TILE); i <= Math.floor(x1 / TILE); i++)
      for (let j = Math.floor(z0 / TILE); j <= Math.floor(z1 / TILE); j++) {
        const k = `${i}_${j}`; let a = buf.get(k); if (!a) buf.set(k, (a = [])); a.push(line2);
      }
    n++;
  }
}
for (const [k, a] of buf) fs.writeFileSync(path.join(OUTD, `${k}.ndjson`), a.join('\n') + '\n');
console.log(JSON.stringify({ water: n, tiles: buf.size }));
