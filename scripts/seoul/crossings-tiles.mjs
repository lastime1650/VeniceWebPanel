// OSM 횡단보도 길(footway=crossing / crossing=*) → 지도 좌표 1km 조각 (실제 횡단보도 자리)
//  node scripts/seoul/crossings-tiles.mjs → public/seoul-crossings/index.json + <tx>_<tz>.json ({ w: [[신호 0|1, x, z, x, z, …], …] })
//  서버 칸 자료에는 길의 crossing 표시가 없어서 따로 (서버를 다시 띄우지 않고)
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
const TD = path.join('data', 'seoul', 'region', 'osm-tiles');
const OUT = path.join('public', 'seoul-crossings');
const TILE = 1000;
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const seen = new Set(), tiles = new Map();
let n = 0;
for (const f of fs.readdirSync(TD)) {
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(TD, f)) });
  for await (const l of rl) {
    if (!l.includes('"type":"way"') || !(l.includes('"footway":"crossing"') || l.includes('"crossing":'))) continue;
    const e = JSON.parse(l);
    if (seen.has(e.id) || !e.geometry) continue;
    const t = e.tags || {};
    if (!(t.highway === 'footway' || t.highway === 'path' || t.highway === 'cycleway')) continue;
    if (t.crossing === 'no' || t.crossing === 'unmarked' || t.crossing === 'informal') continue;
    seen.add(e.id);
    const sig = t.crossing === 'traffic_signals' || t['crossing:signals'] === 'yes' ? 1 : 0;
    const pts = e.geometry.map((p) => [Math.round((p.lon - 127.115) * KX * 10) / 10, Math.round(-(p.lat - 37.5025) * KZ * 10) / 10]);
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const key = `${Math.floor(cx / TILE)}_${Math.floor(cz / TILE)}`;
    if (!tiles.has(key)) tiles.set(key, []);
    tiles.get(key).push([sig, ...pts.flat()]);
    n++;
  }
}
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const [k, w] of tiles) fs.writeFileSync(path.join(OUT, `${k}.json`), JSON.stringify({ w }));
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ tile: TILE, source: 'OpenStreetMap footway=crossing / crossing=* (ODbL)', tiles: [...tiles.keys()] }));
console.log(n, 'crossing ways', tiles.size, 'tiles');
