// 신속 서울 건물 4단계: 준비된 타일(data/seoul/rapid/out/*.bin) → public/seoul-bld/ + index.json
//  원자적 쓰기 (타일 먼저, 색인 마지막):  RENDER_LANE=public node scripts/render/render-lock.mjs run -- node scripts/seoul/rapid/publish.mjs
//  바뀐 타일만 복사 (크기·내용 해시가 같으면 건너뜀). index.json: { version, builtAt, tiles: { "tx_tz": [건물 수, 바이트, 판(해시 앞 8자리)] }, counts }
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA, OUT, mkdirp, GU } from './geo.mjs';
import { atomicCopy, atomicWrite } from '../../render/atomic-write.mjs';

const SRC = path.join(DATA, 'out'), STATS = path.join(DATA, 'stats');
mkdirp(OUT);
const hash = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 8);
const idxFile = path.join(OUT, 'index.json');
const old = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, 'utf8')) : { tiles: {} };
const tiles = {};
let copied = 0, same = 0; const skipped = [];
const counts = { buildings: 0, both: 0, ngiiOnly: 0, gisAttr: 0, ghostCand: 0, outside: 0, hs1: 0, hs2: 0, hs3: 0, hs4: 0, hs5: 0, hs6: 0, hs7: 0 };
for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith('.bin'))) {
  const key = f.replace('.bin', '');
  const src = path.join(SRC, f), dst = path.join(OUT, f);
  const h = hash(src);
  const st = fs.existsSync(path.join(STATS, `${key}.json`)) ? JSON.parse(fs.readFileSync(path.join(STATS, `${key}.json`), 'utf8')) : {};
  if (fs.existsSync(dst) && old.tiles?.[key]?.[2] === h) same++;
  else {
    try { atomicCopy(src, dst); copied++; }
    catch (e) {   // 다른 프로세스가 연 채 쥔 타일: 옛 것을 두고 색인도 옛 값으로 (다음 게시 때 다시)
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code) || !old.tiles?.[key]) throw e;
      skipped.push(key); tiles[key] = old.tiles[key]; continue;
    }
  }
  tiles[key] = [st.n ?? 0, fs.statSync(src).size, h];
  for (const k of Object.keys(counts)) counts[k] += (k === 'buildings' ? st.n : st[k]) ?? 0;
}
atomicWrite(idxFile, JSON.stringify({ version: 1, builtAt: new Date().toISOString(), source: 'GIS건물통합정보 (국토교통부, CC BY) · 1:5,000 연속수치지형도 건물 (국토지리정보원) · 건축물대장 (국토교통부) · 지붕 색: 스마트서울맵 항공영상 (참고만)', pipeline: 'simple (자료로만 판정, 2026-12-11)', tiles, counts }));
console.log(JSON.stringify({ tiles: Object.keys(tiles).length, copied, same, skipped, counts }));
