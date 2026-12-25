// 물 멀티폴리곤 관계를 PBF 전체에서 통째로 (메인 세션 2026-12-11): 잘린 영역 추출본(osm-tiles)에선 한강 관계 r3769500 이
//  범위 밖으로 이어져 고리가 닫히지 않아 물 판정이 안 됨 (강동 1_-7 한강 위 5,924 m² 덩어리).
//  세 번 읽음: ① 관계 (natural=water · waterway=riverbank · landuse=reservoir) 멤버 길 id ② 그 길들의 점 id ③ 점 좌표 → 고리 잇기
//  서울 범위(BBOX)에 걸치는 관계만 → data/seoul/rapid/water-rel.ndjson {id, outer:[[x,z,…]], inner:[…]} (지도 미터 0.01 m, 닫힌 고리)
//  node scripts/seoul/rapid/water-pbf.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';
import { ROOT, DATA, toLocal, r2 } from './geo.mjs';

const PBF = path.join(ROOT, 'data', 'seoul', 'src', 'south-korea-latest.osm.pbf');
const BB = { S: 37.33, W: 126.76, N: 37.77, E: 127.25 };
const isWater = (t) => t && (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir');
const t0 = Date.now();
async function each(fn) {
  for await (const item of createOSMStream(PBF, { withInfo: false })) {
    if (Array.isArray(item)) { for (const e of item) if (e && e.type) if (fn(e) === false) return; }
    else if (item && item.type) { if (fn(item) === false) return; }
  }
}
// ① 관계
const rels = [];
await each((e) => { if (e.type === 'relation' && isWater(e.tags) && e.tags.type === 'multipolygon') rels.push({ id: e.id, tags: e.tags, members: (e.members || []).filter((m) => m.type === 'way').map((m) => ({ ref: m.ref, role: m.role })) }); });
const wayNeed = new Map();
for (const r of rels) for (const m of r.members) wayNeed.set(m.ref, null);
console.log('relations', rels.length, 'member ways', wayNeed.size, `${Math.round((Date.now() - t0) / 1000)}s`);
// ② 길 → 점 id
const nodeNeed = new Map();
await each((e) => {
  if (e.type === 'relation') return false;
  if (e.type === 'way' && wayNeed.has(e.id)) { wayNeed.set(e.id, e.refs); for (const n of e.refs) nodeNeed.set(n, null); }
});
console.log('nodes needed', nodeNeed.size, `${Math.round((Date.now() - t0) / 1000)}s`);
// ③ 점 좌표
await each((e) => {
  if (e.type !== 'node') return false;
  if (nodeNeed.has(e.id)) nodeNeed.set(e.id, [e.lat, e.lon]);
});
console.log('coords', `${Math.round((Date.now() - t0) / 1000)}s`);
// 고리 잇기 (점 id 로 — 같은 점이면 정확히 이음)
function join(ways) {
  const left = ways.filter((w) => w && w.length >= 2).map((w) => w.slice()), rings = [];
  while (left.length) {
    let cur = left.shift(), guard = 0;
    while (cur[0] !== cur[cur.length - 1] && guard++ < 20000) {
      const end = cur[cur.length - 1];
      const i = left.findIndex((w) => w[0] === end || w[w.length - 1] === end);
      if (i < 0) break;
      const w = left.splice(i, 1)[0];
      cur = cur.concat(w[0] === end ? w.slice(1) : w.reverse().slice(1));
    }
    if (cur.length >= 4 && cur[0] === cur[cur.length - 1]) rings.push(cur);
  }
  return rings;
}
const out = [];
let open = 0;
for (const r of rels) {
  const o = join(r.members.filter((m) => m.role !== 'inner').map((m) => wayNeed.get(m.ref)));
  const i = join(r.members.filter((m) => m.role === 'inner').map((m) => wayNeed.get(m.ref)));
  const toRing = (ids) => { const a = []; for (const n of ids) { const c = nodeNeed.get(n); if (!c) return null; const [x, z] = toLocal(c[0], c[1]); a.push(r2(x), r2(z)); } return a; };
  let hit = false;
  for (const ring of o) for (const n of ring) { const c = nodeNeed.get(n); if (c && c[0] >= BB.S && c[0] <= BB.N && c[1] >= BB.W && c[1] <= BB.E) { hit = true; break; } }
  if (!hit) continue;
  const outer = o.map(toRing).filter(Boolean), inner = i.map(toRing).filter(Boolean);
  if (!outer.length) { open++; continue; }
  out.push(JSON.stringify({ id: `r${r.id}`, name: r.tags.name || null, outer, inner }));
}
fs.writeFileSync(path.join(DATA, 'water-rel.ndjson'), out.join('\n') + '\n');
console.log(JSON.stringify({ seoulRelations: out.length, unclosed: open, sec: Math.round((Date.now() - t0) / 1000) }));
