// 서울시 가로수 위치정보(열린데이터광장 OA-23040, 2026) → 지도 좌표 1km 조각 파일
//  node scripts/seoul/trees-tiles.mjs   (먼저 python scripts/seoul/trees-extract.py 로 refs/streettrees/seoul-trees-2026.json)
//  결과: public/seoul-trees/index.json ({ tile, species[], tiles[] }) + <tx>_<tz>.json ({ t: [x, z, 수종번호, …] })
//  이 PC 안에서 쓰는 자료 (공공누리 표기가 페이지마다 다름: 출처 = 서울특별시 열린데이터광장)
import fs from 'node:fs';
import path from 'node:path';
const SRC = path.join('refs', 'streettrees', 'seoul-trees-2026.json');
const OUT = path.join('public', 'seoul-trees');
const TILE = 1000;
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const rows = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const species = [], spIdx = new Map();
const tiles = new Map();
let n = 0;
for (const r of rows) {
  const lon = +r['좌표(경도)'], lat = +r['좌표(위도)'];
  if (!(lon > 126 && lon < 128 && lat > 37 && lat < 38)) continue;
  const sp = (r['수종'] || '기타').trim();
  if (!spIdx.has(sp)) { spIdx.set(sp, species.length); species.push(sp); }
  const x = (lon - 127.115) * KX, z = -(lat - 37.5025) * KZ;
  const key = `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`;
  if (!tiles.has(key)) tiles.set(key, []);
  tiles.get(key).push(Math.round(x * 10) / 10, Math.round(z * 10) / 10, spIdx.get(sp));
  n++;
}
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const [k, t] of tiles) fs.writeFileSync(path.join(OUT, `${k}.json`), JSON.stringify({ t }));
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ tile: TILE, source: '서울시 가로수 위치정보 (서울 열린데이터광장 OA-23040, 2026)', species, tiles: [...tiles.keys()] }));
console.log(n, 'trees', tiles.size, 'tiles', species.length, 'species');
