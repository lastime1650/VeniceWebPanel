// 신속 서울 건물 (rapid layer) 공통: 좌표·타일·경로
//  좌표: 지도 원점 37.5025 N / 127.115 E 기준 미터, x = 동, z = 남 (seoulWorld.ts toLocal 과 같음)
//  타일: 1 km (TILE), 키 "tx_tz" = floor(x/1000)_floor(z/1000) — 건물은 바닥 무게중심이 든 타일 하나에만
import path from 'node:path';
import fs from 'node:fs';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..', '..');
export const ORIGIN = { lat: 37.5025, lon: 127.115 };
export const KX = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
export const KZ = 110574;
export const TILE = 1000;
export const toLocal = (lat, lon) => [(lon - ORIGIN.lon) * KX, -(lat - ORIGIN.lat) * KZ];
export const toLatLon = (x, z) => [ORIGIN.lat - z / KZ, ORIGIN.lon + x / KX];
export const tileOf = (x, z) => `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`;
export const tileRect = (key) => { const [i, j] = key.split('_').map(Number); return [i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE]; };

/** 중간 자료 (public 아님): data/seoul/rapid/{vw,osm,aerial-stats,…}/<tile>.ndjson */
export const DATA = path.join(ROOT, 'data', 'seoul', 'rapid');
/** 결과 타일 (브라우저가 받음): public/seoul-bld/<tile>.bin + index.json */
export const OUT = path.join(ROOT, 'public', 'seoul-bld');
/** 항공사진 캐시 (이 PC 전용, 배포·텍스처 금지): refs/satellite/rapid/<level>/<x>_<y>.jpg */
export const AIR = path.join(ROOT, 'refs', 'satellite', 'rapid');
export const mkdirp = (d) => fs.mkdirSync(d, { recursive: true });

// ── EPSG:5186 (Korea 2000 / Central Belt 2010) → 위경도 (Snyder 횡메르카토르 역변환, extract-vworld.mjs 와 같음)
const a = 6378137, f = 1 / 298.257222101, e2 = 2 * f - f * f, ep2 = e2 / (1 - e2), k0 = 1;
const lat0 = (38 * Math.PI) / 180, lon0 = (127 * Math.PI) / 180, FE = 200000, FN = 600000;
const e4 = e2 * e2, e6 = e4 * e2;
const mArc = (p) => a * ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * p - ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * p) + ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * p) - ((35 * e6) / 3072) * Math.sin(6 * p));
const M0 = mArc(lat0);
const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
export function from5186(x, y) {
  const mu = (M0 + (y - FN) / k0) / (a * (1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256));
  const p1 = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) + ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1);
  const C1 = ep2 * c * c, T1 = t * t, N1 = a / Math.sqrt(1 - e2 * s * s), R1 = (a * (1 - e2)) / (1 - e2 * s * s) ** 1.5, D = (x - FE) / (N1 * k0);
  const lat = p1 - ((N1 * t) / R1) * ((D * D) / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4) / 24 + ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6) / 720);
  const lon = lon0 + (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5) / 120) / c;
  return [(lat * 180) / Math.PI, (lon * 180) / Math.PI];
}

export const ringArea = (r) => { let s = 0; for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) s += r[j * 2] * r[i * 2 + 1] - r[i * 2] * r[j * 2 + 1]; return s / 2; };
export const ringCentroid = (r) => {
  let A = 0, cx = 0, cz = 0;
  for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) {
    const x0 = r[j * 2], z0 = r[j * 2 + 1], x1 = r[i * 2], z1 = r[i * 2 + 1], c = x0 * z1 - x1 * z0;
    A += c; cx += (x0 + x1) * c; cz += (z0 + z1) * c;
  }
  if (Math.abs(A) < 1e-9) { let sx = 0, sz = 0; for (let i = 0; i < r.length; i += 2) { sx += r[i]; sz += r[i + 1]; } return [sx / (r.length / 2), sz / (r.length / 2)]; }
  return [cx / (3 * A), cz / (3 * A)];
};
export const r2 = (v) => Math.round(v * 100) / 100;
export const readNd = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

// ── 서울 25 자치구 (시군구 코드 → 이름). 브이월드 A23
export const GU = {
  11110: '종로구', 11140: '중구', 11170: '용산구', 11200: '성동구', 11215: '광진구', 11230: '동대문구', 11260: '중랑구', 11290: '성북구', 11305: '강북구',
  11320: '도봉구', 11350: '노원구', 11380: '은평구', 11410: '서대문구', 11440: '마포구', 11470: '양천구', 11500: '강서구', 11530: '구로구', 11545: '금천구',
  11560: '영등포구', 11590: '동작구', 11620: '관악구', 11650: '서초구', 11680: '강남구', 11710: '송파구', 11740: '강동구',
};
