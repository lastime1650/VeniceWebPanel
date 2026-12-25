// 실제 서울 맵 (VRM Full-Duplex): OpenStreetMap 원자료 내려받기 — 송파구 일대
//  node scripts/seoul/fetch-osm.mjs  → data/seoul/osm-songpa.json
//  출처: © OpenStreetMap contributors (ODbL) — 화면에 출처 표시 필요
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const OUT = path.join(ROOT, 'data', 'seoul', 'osm-songpa.json');
// 송파구 + 가장자리 여유 (남, 서, 북, 동)
const BBOX = process.env.SEOUL_BBOX || '37.455,127.050,37.550,127.180';
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

const q = `[out:json][timeout:600][maxsize:1073741824][bbox:${BBOX}];
(
  way["building"]; relation["building"];
  way["building:part"];
  way["highway"];
  way["railway"];
  way["natural"]; relation["natural"];
  way["waterway"];
  way["leisure"]; relation["leisure"];
  way["landuse"]; relation["landuse"];
  way["amenity"]; relation["amenity"];
  way["man_made"];
  way["barrier"];
  node["amenity"]; node["shop"]; node["name"]; node["highway"="bus_stop"]; node["highway"="crossing"]; node["highway"="traffic_signals"];
  node["natural"="tree"];
);
out body geom;`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
ENDPOINTS.push('https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.openstreetmap.fr/api/interpreter');
const [S, W, N, E] = BBOX.split(',').map(Number);
const STEP = Number(process.env.SEOUL_STEP) || 0.0125; // 약 1.3km 칸으로 나눠 받음 (공개 서버 부담·시간 제한 때문)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const byKey = new Map();
let timestamp = '';
const t0 = Date.now();
async function cell(bb) {
  const body = 'data=' + encodeURIComponent(q.replace(BBOX, bb));
  for (let attempt = 0; attempt < 20; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'vrm-full-duplex-map-builder/0.1' }, body, signal: AbortSignal.timeout(300000) });
      const txt = await r.text();
      if (!r.ok || txt.trimStart().startsWith('<')) throw new Error(`HTTP ${r.status} ${txt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 120)}`);
      const j = JSON.parse(txt);
      if (j.remark && /runtime error|timed out|out of memory/i.test(j.remark)) throw new Error(j.remark.slice(0, 120));
      timestamp = j.osm3s?.timestamp_osm_base || timestamp;
      return j.elements;
    } catch (e) {
      console.warn(`  ${bb} try ${attempt + 1} @ ${new URL(url).host}: ${e.message}`);
      await sleep(5000 * (attempt + 1));
    }
  }
  throw new Error('cell failed ' + bb);
}
const cells = [];
for (let la = S; la < N - 1e-9; la += STEP) for (let lo = W; lo < E - 1e-9; lo += STEP) cells.push([la, lo, Math.min(N, la + STEP), Math.min(E, lo + STEP)].map((v) => v.toFixed(4)).join(','));
// 잠실·석촌호수 쪽부터 (거기서 먼저 시험할 수 있게)
const mid = (bb) => { const [a, b, c, d] = bb.split(',').map(Number); return [(a + c) / 2, (b + d) / 2]; };
cells.sort((p, q) => { const [a, b] = mid(p), [c, d] = mid(q); return Math.hypot(a - 37.509, b - 127.1) - Math.hypot(c - 37.509, d - 127.1); });
// 칸마다 따로 저장 → 다시 실행하면 받은 칸은 건너뜀. 두 칸씩 동시에 (서로 다른 서버부터 시도)
const CELL_DIR = path.join(path.dirname(OUT), 'osm-cells');
fs.mkdirSync(CELL_DIR, { recursive: true });
const cellFile = (bb) => path.join(CELL_DIR, bb.replace(/,/g, '_') + '.json');
let next = 0, done = 0;
async function worker(w) {
  for (;;) {
    const i = next++;
    if (i >= cells.length) return;
    const f = cellFile(cells[i]);
    if (!fs.existsSync(f)) {
      ENDPOINTS.push(ENDPOINTS.shift()); // 일꾼마다 다른 서버부터
      const els = await cell(cells[i]);
      fs.writeFileSync(f, JSON.stringify({ timestamp, elements: els }));
    }
    done++;
    console.log(`cell ${done}/${cells.length} ${cells[i]} (worker ${w})`);
    await sleep(1000);
  }
}
await Promise.all([worker(1), worker(2)]);
for (const bb of cells) {
  const d = JSON.parse(fs.readFileSync(cellFile(bb), 'utf8'));
  timestamp = d.timestamp || timestamp;
  for (const e of d.elements) byKey.set(e.type + e.id, e);
}
const out = { version: 0.6, generator: 'overpass (tiled)', osm3s: { timestamp_osm_base: timestamp, copyright: '© OpenStreetMap contributors, ODbL' }, bbox: BBOX, elements: [...byKey.values()] };
const buf = Buffer.from(JSON.stringify(out));
fs.writeFileSync(OUT, buf);
const kinds = {};
for (const e of out.elements) kinds[e.type] = (kinds[e.type] || 0) + 1;
console.log(JSON.stringify({ file: path.relative(ROOT, OUT), mb: +(buf.length / 1e6).toFixed(1), sec: Math.round((Date.now() - t0) / 1000), kinds, timestamp }));
