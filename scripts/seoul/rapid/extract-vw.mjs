// 1단계: 브이월드 GIS건물통합정보 (SHP) → 1 km 타일 ndjson (data/seoul/rapid/vw/<tile>.ndjson)
//  서울(11) 전부 + 경기(41) 중 맵 범위(37.33–37.77 N, 126.76–127.25 E) 안 — 서울 경계 타일의 바깥 몫
//  기존 extract-vworld.mjs 와 다른 점: 높이(A16, 건축물대장 높이 m)·건물ID·건축면적·구조·대장 기준일까지, 좌표는 지도 미터(0.01 m), 타일은 1 km
//  (참고: extract-vworld.mjs 의 h 는 A12 = 건축면적이라 높이가 아님 — seoulMap 은 층수만 써서 문제 없음)
//  node scripts/seoul/rapid/extract-vw.mjs
//  필드 (AL_D010): A1 GIS건물통합식별번호, A2 고유번호(PNU), A8/A9 용도, A11 구조, A12 건축면적, A13 사용승인일, A14 연면적, A16 높이,
//                  A21 참조체계연계키 (NGII UFID), A22 데이터기준일, A23 시군구, A24 건물명, A25 동명, A26 지상층수, A27 지하층수
import fs from 'node:fs';
import path from 'node:path';
import iconv from 'iconv-lite';
import { ROOT, DATA, from5186, toLocal, tileOf, ringArea, ringCentroid, r2, mkdirp } from './geo.mjs';

//  서울은 국토부 GIS건물통합정보 12월판 (data/seoul/src/molit/gisbld/x, 메인 2026-12-11) — 없으면 브이월드 11월판
const SEOUL_NEW = path.join(ROOT, 'data', 'seoul', 'src', 'molit', 'gisbld', 'x');
const DIRS = [fs.existsSync(SEOUL_NEW) ? SEOUL_NEW : path.join(ROOT, 'data', 'seoul', 'src', 'vworld', 'x'), path.join(ROOT, 'data', 'seoul', 'src', 'vworld-41', 'x')].filter((d) => fs.existsSync(d));
const BASES = DIRS.flatMap((d) => fs.readdirSync(d).filter((f) => /^AL_D010_.*\.shp$/.test(f)).map((f) => path.join(d, f.replace(/\.shp$/, ''))));
const BBOX = { S: 37.33, W: 126.76, N: 37.77, E: 127.25 };
const OUTD = path.join(DATA, 'vw');
fs.rmSync(OUTD, { recursive: true, force: true });
mkdirp(OUTD);

const buf = new Map();
let kept = 0, withH = 0, withFl = 0, total = 0, swapped = 0, outside = 0;
const t0 = Date.now();
const per = [];
for (const base of BASES) {
  const seoul = /AL_D010_11_/.test(base);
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
  // DBF 를 큰 덩어리로 읽음
  const BLK = 4096;
  const blk = Buffer.alloc(BLK * rLen);
  let blkStart = -1, blkN = 0;
  const recAt = (i) => {
    if (i < blkStart || i >= blkStart + blkN) { blkStart = i; blkN = Math.min(BLK, nRec - i); fs.readSync(dfd, blk, 0, blkN * rLen, hLen + i * rLen); }
    return blk.subarray((i - blkStart) * rLen, (i - blkStart + 1) * rLen);
  };
  const shp = fs.readFileSync(base + '.shp');
  let p = 100, i = 0, k0 = kept;
  while (p + 8 <= shp.length) {
    const len = shp.readInt32BE(p + 4) * 2;
    const c = p + 8;
    const type = shp.readInt32LE(c);
    const idx = i++;
    p = c + len;
    if (type !== 5 && type !== 15 && type !== 25) continue;
    total++;
    if (!seoul) {   // 경기: 맵 범위 밖은 건너뜀 (상자 중심으로)
      const [la, lo] = from5186((shp.readDoubleLE(c + 4) + shp.readDoubleLE(c + 20)) / 2, (shp.readDoubleLE(c + 12) + shp.readDoubleLE(c + 28)) / 2);
      if (la < BBOX.S || la > BBOX.N || lo < BBOX.W || lo > BBOX.E) continue;
    }
    const rec = recAt(idx);
    const fld = (k) => { const { off, len: l } = fields[k]; return iconv.decode(rec.subarray(off, off + l), 'cp949').replace(/[\s\u0000　]+$/, '').replace(/\u0000/g, '').trim(); };
    const num = (k) => { const v = parseFloat(fld(k)); return Number.isFinite(v) ? v : 0; };
    // 좌표계가 다른 레코드 (강북 번동 2021 대장 2동: 북·동이 바뀌고 원점이 10만 m 어긋남 — (459,500, 301,567) → 5186 (201,567, 559,500)):
    //  5186 으로 풀어 맵 범위 밖이면 (y − 100000, x + 100000) 로 다시 풀어 봄
    let fix = null;
    if (seoul) {
      const bx = (shp.readDoubleLE(c + 4) + shp.readDoubleLE(c + 20)) / 2, by = (shp.readDoubleLE(c + 12) + shp.readDoubleLE(c + 28)) / 2;
      const [la, lo] = from5186(bx, by);
      if (la < BBOX.S || la > BBOX.N || lo < BBOX.W || lo > BBOX.E) {
        const [la2, lo2] = from5186(by - 100000, bx + 100000);
        if (la2 >= BBOX.S && la2 <= BBOX.N && lo2 >= BBOX.W && lo2 <= BBOX.E) { fix = (x, y) => from5186(y - 100000, x + 100000); swapped++; }
        else { outside++; continue; }
      }
    }
    const nParts = shp.readInt32LE(c + 36), nPts = shp.readInt32LE(c + 40);
    const parts = [];
    for (let k = 0; k < nParts; k++) parts.push(shp.readInt32LE(c + 44 + k * 4));
    const pt0 = c + 44 + nParts * 4;
    const rings = [];
    for (let k = 0; k < nParts; k++) {
      const s = parts[k], e = k + 1 < nParts ? parts[k + 1] : nPts;
      const r = [];
      for (let q = s; q < e; q++) {
        const [la, lo] = (fix || from5186)(shp.readDoubleLE(pt0 + q * 16), shp.readDoubleLE(pt0 + q * 16 + 8));
        const [x, z] = toLocal(la, lo);
        r.push(r2(x), r2(z));
      }
      if (r.length >= 8 && r[0] === r[r.length - 2] && r[1] === r[r.length - 1]) r.length -= 2;   // 닫는 점 뺌
      if (r.length >= 6) rings.push(r);
    }
    if (!rings.length) continue;
    rings.sort((A, B) => Math.abs(ringArea(B)) - Math.abs(ringArea(A)));   // 가장 넓은 고리 = 바깥
    const [cx, cz] = ringCentroid(rings[0]);
    const h = num('A16'), fl = num('A26');
    if (h > 0) withH++;
    if (fl > 0) withFl++;
    const o = {
      id: fld('A1'), pnu: fld('A2'), r: rings, fl, ug: num('A27'), h: +h.toFixed(2),
      use: fld('A9') || null, uc: fld('A8') || null, st: fld('A11') || null, ymd: fld('A13') || null,
      u: fld('A21') || null, ba: +num('A12').toFixed(1), gfa: Math.round(num('A14')), nm: fld('A24') || null, dong: fld('A25') || null, sgg: fld('A23'), ref: fld('A22'),
    };
    const key = tileOf(cx, cz);
    let a = buf.get(key);
    if (!a) buf.set(key, (a = []));
    a.push(JSON.stringify(o));
    kept++;
  }
  fs.closeSync(dfd);
  per.push([path.basename(base), nRec, kept - k0]);
  console.log(`${path.basename(base)}: ${nRec} 중 ${kept - k0} (${Math.round((Date.now() - t0) / 1000)}s)`);
}
for (const [k, a] of buf) fs.writeFileSync(path.join(OUTD, `${k}.ndjson`), a.join('\n') + '\n');
fs.writeFileSync(path.join(OUTD, '_meta.json'), JSON.stringify({ sources: per, kept, withHeight: withH, withFloors: withFl, tiles: buf.size, builtAt: new Date().toISOString() }, null, 1));
console.log(JSON.stringify({ total, kept, withH, withFl, swapped, outside, tiles: buf.size, sec: Math.round((Date.now() - t0) / 1000) }));
