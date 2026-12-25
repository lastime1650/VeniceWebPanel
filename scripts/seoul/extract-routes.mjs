// 서울 + 근교 도로 노선 (고속국도·일반국도·국가지원지방도·지방도·도시고속도로): OSM 노선 관계(type=route, route=road) + 길의 ref
//  node --max-old-space-size=6000 scripts/seoul/extract-routes.mjs
//  1) 한국 OSM(.pbf)에서 노선 관계만 읽어 구성 길 id → [망, 번호, 이름]
//  2) 이미 나눠 둔 조각(osm-tiles)의 길 모양에 붙여 200m 칸별 선으로 저장
//  결과: public/road-signs/routes.json  { chunk: 200, nets: {...}, c: { "cx,cz": [[망, 번호, 이름, x0,z0,x1,z1,...], ...] } }
//  (지도 자료 칸 파일은 건드리지 않음 — 돌고 있는 서버가 그 파일을 열어 두고 있음)
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';
import { ROOT, OUT_DIR, proj, CHUNK } from './region.mjs';

const SRC = path.join(ROOT, 'data', 'seoul', 'src', 'south-korea-latest.osm.pbf');
const OUT = path.join(ROOT, 'public', 'road-signs', 'routes.json');
const t0 = Date.now();

// 망 이름 정리 (OSM network 태그 → 우리 이름)
function net(t) {
  const n = t.network || '', ref = String(t.ref || '').trim();
  if (n === 'KR:expressway') return 'E';                                   // 고속국도
  if (n === 'KR:national') return 'N';                                     // 일반국도
  if (n === 'KR:local') return /^\d{1,2}$/.test(ref) ? 'S' : 'L';           // 국가지원지방도(두 자리) / 지방도(세 자리)
  if (/^KR:\d+:expressway$/.test(n)) return 'U';                                // 도시고속도로 (서울 올림픽대로 88 등)
  if (n === 'KR:11' && /^\d+$/.test(ref)) return 'C';                    // 서울특별시도 노선 (강남대로 41, 남부순환로 92 — 실제 표지에 새겨짐)
  return null;                                                              // 시도·군도·아시안하이웨이는 표지 노선번호로 안 씀
}

// 1) 노선 관계
const wayRoutes = new Map(); // wayId → Set("E|1|경부고속도로")
const relStats = {};
let nRel = 0;
for await (const item of createOSMStream(SRC, { withInfo: false })) {
  const list = Array.isArray(item) ? item : [item];
  for (const e of list) {
    if (e.type !== 'relation') continue;
    nRel++;
    const t = e.tags || {};
    if (t.type !== 'route' || t.route !== 'road') continue;
    const k = net(t);
    const key = `${t.network || '?'}`;
    relStats[key] = (relStats[key] || 0) + 1;
    if (!k || !t.ref) continue;
    const tag = `${k}|${String(t.ref).trim()}|${t.name || t['name:ko'] || ''}`;
    for (const m of e.members) if (m.type === 'way') { let s = wayRoutes.get(m.ref); if (!s) wayRoutes.set(m.ref, (s = new Set())); s.add(tag); }
  }
}
const knownRefs = new Set([...wayRoutes.values()].flatMap((st) => [...st].map((t) => t.split('|').slice(0, 2).join('|'))));
console.log(`relations ${nRel}, road routes by network:`, relStats, `ways in routes ${wayRoutes.size} (${Math.round((Date.now() - t0) / 1000)}s)`);

// 2) 조각 파일의 길 모양에 붙이기
const out = {};
const seen = new Set();
let nWays = 0, nRefOnly = 0;
const TD = path.join(OUT_DIR, 'osm-tiles');
for (const f of fs.readdirSync(TD)) {
  const lines = fs.readFileSync(path.join(TD, f), 'utf8').split('\n');
  for (const l of lines) {
    if (!l || l.charCodeAt(9) !== 119) continue; // {"type":"way"
    const e = JSON.parse(l);
    if (e.type !== 'way' || seen.has(e.id) || !e.tags?.highway) continue;
    let tags = wayRoutes.get(e.id);
    // 관계에 없지만 길에 ref 가 있는 큰길: 같은 번호의 고속국도·일반국도 관계가 있을 때만 (지방도 번호를 국도로 잘못 붙이지 않게)
    if (!tags && e.tags.ref && /^(motorway|trunk|primary|motorway_link|trunk_link)$/.test(e.tags.highway)) {
      const k = /motorway/.test(e.tags.highway) ? 'E' : 'N';
      const ok = String(e.tags.ref).split(/[;,]/).map((r) => r.trim()).filter((r) => knownRefs.has(`${k}|${r}`));
      if (ok.length) { tags = new Set(ok.map((r) => `${k}|${r}|`)); nRefOnly++; }
    }
    if (!tags) continue;
    seen.add(e.id); nWays++;
    const pts = e.geometry.map((g) => proj(g.lat, g.lon));
    // 칸마다 조각
    let piece = [pts[0]], key = null;
    const push = (k, pc) => { if (pc.length < 2) return; const arr = (out[k] ||= []); for (const tg of tags) { const [n, r, nm] = tg.split('|'); arr.push([n, r, nm, ...pc.flatMap(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10])]); } };
    for (let i = 1; i < pts.length; i++) {
      const mx = (pts[i - 1][0] + pts[i][0]) / 2, mz = (pts[i - 1][1] + pts[i][1]) / 2;
      const k = `${Math.floor(mx / CHUNK)},${Math.floor(mz / CHUNK)}`;
      if (key && k !== key) { push(key, piece); piece = [pts[i - 1]]; }
      key = k; piece.push(pts[i]);
    }
    if (key) push(key, piece);
  }
}
const nets = {};
for (const arr of Object.values(out)) for (const r of arr) nets[r[0]] = nets[r[0]] || new Set(), nets[r[0]].add(r[1]);
const netList = Object.fromEntries(Object.entries(nets).map(([k, s]) => [k, [...s].sort((a, b) => parseInt(a) - parseInt(b))]));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ source: '© OpenStreetMap contributors (ODbL) — route relations', chunk: CHUNK, nets: netList, c: out }));
console.log(`ways ${nWays} (ref-only ${nRefOnly}), chunks ${Object.keys(out).length}, size ${fs.statSync(OUT).size}`);
console.log(JSON.stringify(netList));
