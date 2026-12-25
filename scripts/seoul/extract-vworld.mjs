// 실제 서울 맵: 브이월드 GIS건물통합정보(SHP)에서 맵 범위의 건물만 꺼냄
//  node scripts/seoul/extract-vworld.mjs                → 송파 일대: data/seoul/vworld-songpa.json (한 파일)
//  node scripts/seoul/extract-vworld.mjs --region       → 서울+근교: data/seoul/region/vw-tiles/<tx>_<tz>.ndjson (큰 조각별, 한 줄 = 건물 하나)
//  원본: 브이월드 공간정보 다운로드 → GIS건물통합정보 (국토교통부, CC BY) — 건축물대장의 층수·용도·사용승인일·건물명
//   data/seoul/src/vworld/x (서울), data/seoul/src/vworld-41/x (경기, 세 조각) — 폴더 안의 .shp를 전부 읽음
//  좌표계: EPSG:5186 (Korea 2000 / Central Belt 2010, GRS80 횡메르카토르) → 위경도로 되돌림
//  필드 (AL_D010): A8 용도코드, A9 용도명, A11 구조명, A12 건축면적, A13 사용승인일, A14 연면적, A23 시군구코드, A24 건물명, A25 동명, A26 지상층수, A27 지하층수
import fs from 'node:fs';
import path from 'node:path';
import iconv from 'iconv-lite';
import { ROOT, OUT_DIR, BBOX, proj, tilesFor } from './region.mjs';

const REGION = process.argv.includes('--region');
const SRC_DIRS = ['vworld', 'vworld-41'].map((d) => path.join(ROOT, 'data', 'seoul', 'src', d, 'x')).filter((d) => fs.existsSync(d));
const bases = (REGION ? SRC_DIRS : SRC_DIRS.slice(0, 1)).flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.shp')).map((f) => path.join(d, f.replace(/\.shp$/, ''))));
const [S, W, N, E] = REGION ? [BBOX.S, BBOX.W, BBOX.N, BBOX.E] : (process.env.SEOUL_BBOX || '37.455,127.050,37.550,127.180').split(',').map(Number);
const M = 0.004;

// ── EPSG:5186 → 위경도 (Snyder 횡메르카토르 역변환)
const a = 6378137, f = 1 / 298.257222101, e2 = 2 * f - f * f, ep2 = e2 / (1 - e2), k0 = 1;
const lat0 = (38 * Math.PI) / 180, lon0 = (127 * Math.PI) / 180, FE = 200000, FN = 600000;
const e4 = e2 * e2, e6 = e4 * e2;
const mArc = (p) => a * ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * p - ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * p) + ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * p) - ((35 * e6) / 3072) * Math.sin(6 * p));
const M0 = mArc(lat0);
const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
function toLatLon(x, y) {
  const mu = (M0 + (y - FN) / k0) / (a * (1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256));
  const p1 = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) + ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1);
  const C1 = ep2 * c * c, T1 = t * t, N1 = a / Math.sqrt(1 - e2 * s * s), R1 = (a * (1 - e2)) / (1 - e2 * s * s) ** 1.5, D = (x - FE) / (N1 * k0);
  const lat = p1 - ((N1 * t) / R1) * ((D * D) / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4) / 24 + ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6) / 720);
  const lon = lon0 + (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5) / 120) / c;
  return [(lat * 180) / Math.PI, (lon * 180) / Math.PI];
}

/** SHP 한 벌(.shp + .dbf)에서 범위 안 건물을 하나씩 넘겨줌 */
function readShp(base, onBuilding) {
  const dfd = fs.openSync(base + '.dbf', 'r');
  const hd = Buffer.alloc(32);
  fs.readSync(dfd, hd, 0, 32, 0);
  const nRec = hd.readUInt32LE(4), hLen = hd.readUInt16LE(8), rLen = hd.readUInt16LE(10);
  const hb = Buffer.alloc(hLen);
  fs.readSync(dfd, hb, 0, hLen, 0);
  const fields = {};
  for (let p = 32, off = 1; p + 32 <= hLen && hb[p] !== 0x0d; p += 32) {
    const name = hb.slice(p, p + 11).toString('latin1').replace(/\0.*$/, '');
    fields[name] = { off, len: hb[p + 16] };
    off += hb[p + 16];
  }
  const rec = Buffer.alloc(rLen);
  const fld = (k) => { const { off, len } = fields[k]; return iconv.decode(rec.slice(off, off + len), 'cp949').replace(/[\s\u0000　]+$/, '').trim(); };
  const num = (k) => { const v = parseFloat(fld(k)); return Number.isFinite(v) ? v : 0; };
  const shp = fs.readFileSync(base + '.shp');
  let p = 100, i = 0, kept = 0;
  while (p + 8 <= shp.length) {
    const len = shp.readInt32BE(p + 4) * 2;
    const c = p + 8;
    const type = shp.readInt32LE(c);
    const idx = i++;
    p = c + len;
    if (type !== 5 && type !== 15 && type !== 25) continue;
    const [cy, cx] = toLatLon((shp.readDoubleLE(c + 4) + shp.readDoubleLE(c + 20)) / 2, (shp.readDoubleLE(c + 12) + shp.readDoubleLE(c + 28)) / 2);
    if (cy < S - M || cy > N + M || cx < W - M || cx > E + M) continue;
    const nParts = shp.readInt32LE(c + 36), nPts = shp.readInt32LE(c + 40);
    const parts = [];
    for (let k = 0; k < nParts; k++) parts.push(shp.readInt32LE(c + 44 + k * 4));
    const pt0 = c + 44 + nParts * 4;
    const rings = parts.map((s, k) => {
      const e = k + 1 < nParts ? parts[k + 1] : nPts;
      const r = [];
      for (let q = s; q < e; q++) {
        const [la, lo] = toLatLon(shp.readDoubleLE(pt0 + q * 16), shp.readDoubleLE(pt0 + q * 16 + 8));
        r.push(+la.toFixed(6), +lo.toFixed(6));
      }
      return r;
    });
    fs.readSync(dfd, rec, 0, rLen, hLen + idx * rLen);
    onBuilding({
      r: rings,
      fl: num('A26'), ug: num('A27'), h: +num('A12').toFixed(1),
      use: fld('A9'), uc: fld('A8'), st: fld('A11'), ymd: fld('A13'), area: Math.round(num('A14')),
      nm: fld('A24') || null, dong: fld('A25') || null, sgg: fld('A23'),
    });
    kept++;
  }
  fs.closeSync(dfd);
  if (i !== nRec) console.warn(`${path.basename(base)}: SHP ${i}개, DBF ${nRec}개 — 개수가 다름`);
  return { scanned: i, kept };
}

const t0 = Date.now();
const uses = {};
let total = 0, noFloors = 0;
const per = [];
if (!REGION) {
  const out = [];
  for (const b of bases) per.push([path.basename(b), readShp(b, (x) => { out.push(x); })]);
  for (const b of out) { uses[b.use] = (uses[b.use] || 0) + 1; if (!b.fl) noFloors++; }
  total = out.length;
  const OUT = path.join(ROOT, 'data', 'seoul', 'vworld-songpa.json');
  fs.writeFileSync(OUT, JSON.stringify({ source: 'V-World GIS건물통합정보 (국토교통부, CC BY)', bbox: [S, W, N, E].join(','), buildings: out }));
} else {
  const DIR = path.join(OUT_DIR, 'vw-tiles');
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  const buf = new Map();
  let bytes = 0;
  const flush = () => { for (const [k, b] of buf) fs.appendFileSync(path.join(DIR, `${k}.ndjson`), b.join('')); buf.clear(); bytes = 0; };
  for (const base of bases) {
    per.push([path.basename(base), readShp(base, (b) => {
      total++;
      uses[b.use] = (uses[b.use] || 0) + 1;
      if (!b.fl) noFloors++;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      const r = b.r[0];
      for (let i = 0; i < r.length; i += 2) { const [x, z] = proj(r[i], r[i + 1]); if (x < x0) x0 = x; if (z < z0) z0 = z; if (x > x1) x1 = x; if (z > z1) z1 = z; }
      const line = JSON.stringify(b) + '\n';
      for (const k of tilesFor(x0, z0, x1, z1)) { let a = buf.get(k); if (!a) buf.set(k, (a = [])); a.push(line); bytes += line.length; }
      if (bytes > 200e6) flush();
    })]);
    console.log(`${path.basename(base)} 끝 (${Math.round((Date.now() - t0) / 1000)}s)`);
  }
  flush();
}
console.log(JSON.stringify({
  files: per, total, noFloors, sec: Math.round((Date.now() - t0) / 1000),
  uses: Object.entries(uses).sort((x, y) => y[1] - x[1]).slice(0, 12),
}));
