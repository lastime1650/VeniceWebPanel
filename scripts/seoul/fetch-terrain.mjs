// 실제 서울 맵: 지형 높이 타일 내려받기 (AWS Open Data — Terrain Tiles, Mapzen terrarium 형식)
//  node scripts/seoul/fetch-terrain.mjs → data/seoul/terrain/{z}/{x}/{y}.png
//  terrarium: 높이(m) = (R·256 + G + B/256) − 32768. z14 ≈ 7.6m/픽셀 (위도 37.5°)
//  출처: https://registry.opendata.aws/terrain-tiles/ (SRTM·GMTED 등 공개 자료 — 출처 표시)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const DIR = path.join(ROOT, 'data', 'seoul', 'terrain');
const [S, W, N, E] = (process.env.SEOUL_BBOX || '37.455,127.050,37.550,127.180').split(',').map(Number);
const Z = 14;
const tx = (lon) => Math.floor(((lon + 180) / 360) * 2 ** Z);
const ty = (lat) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** Z); };
let n = 0, bytes = 0;
for (let x = tx(W); x <= tx(E); x++) {
  for (let y = ty(N); y <= ty(S); y++) {
    const out = path.join(DIR, String(Z), String(x), `${y}.png`);
    if (fs.existsSync(out)) continue;
    const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`);
    if (!r.ok) { console.warn(`tile ${x}/${y}: HTTP ${r.status}`); continue; }
    const b = Buffer.from(await r.arrayBuffer());
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, b);
    n++; bytes += b.length;
  }
}
console.log(JSON.stringify({ zoom: Z, x: [tx(W), tx(E)], y: [ty(N), ty(S)], downloaded: n, kb: Math.round(bytes / 1024) }));
