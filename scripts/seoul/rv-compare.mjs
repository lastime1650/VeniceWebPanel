// 심사용 비교 판: 지점(또는 파노라마 id)마다 지도를 같은 자리·방위로 찍고(rv-align) 8방위 판을 만듦
//  node scripts/seoul/rv-compare.mjs <구역> [지점번호|id …|all]
//  결과: refs/roadview/<구역>/compare/p<번호>.jpg (위 거리뷰 / 아래 지도)  — 이 PC 안 참고용
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const [area, ...which] = process.argv.slice(2);
const DIR = path.join('refs', 'roadview', area);
const cap = JSON.parse(fs.readFileSync(path.join(DIR, 'captures.json'), 'utf8'));
// 숫자만 = 지점 번호, 그 밖 = 파노라마 id 앞부분 (숫자로 시작하는 id 와 헷갈리지 않게)
const list = Object.values(cap).filter((r) => !which.length || which.includes('all') || which.some((w) => (/^\d+$/.test(w) ? (r.points || []).includes(+w) : r.id.startsWith(w))));
// COMPARE_OUT (2026-12-12, 길 감사): 판을 다른 폴더에만 씀 (켬/끔 비교가 심사 판 compare/ 를 덮지 않게). 없으면 예전과 같음
const OUTD = process.env.COMPARE_OUT ? path.resolve(process.env.COMPARE_OUT) : path.join(DIR, 'compare');
fs.mkdirSync(OUTD, { recursive: true });
// 여러 지점은 지도 페이지 한 번으로 (2026-12-11, 메인): rv-align 에 id 를 쉼표로 넘김. 찍히지 않은 지점만 아래에서 하나씩 다시.
const t0 = Date.now();
const fresh = (r) => (r.shots || JSON.parse(fs.readFileSync(path.join(DIR, r.id, 'meta.json'), 'utf8')).shots).every((s) => { try { return fs.statSync(path.join(DIR, r.id, `_map-${s.file}`)).mtimeMs >= t0; } catch { return false; } });
if (list.length > 1) { try { execFileSync(process.execPath, ['scripts/seoul/rv-align.mjs', area, list.map((r) => r.id).join(',')], { stdio: 'inherit' }); } catch { console.log('batch align failed — per point'); } }
for (const r of list) {
  // 다른 세션이 파일을 고치면 vite 가 페이지를 다시 불러 그리기가 끊김 → 3번까지 다시, 그래도 안 되면 건너뜀
  let ok = list.length > 1 && fresh(r);
  for (let t = 0; t < 3 && !ok; t++) { try { execFileSync(process.execPath, ['scripts/seoul/rv-align.mjs', area, r.id], { stdio: 'inherit' }); ok = true; } catch { console.log('retry', r.id); } }
  if (!ok) { console.log('skip', r.id); continue; }
  // 한 파노라마가 여러 지점 번호를 맡으면 번호마다 같은 장을 씀 (p27.jpg, p31.jpg — 'p27-31' 같은 합친 이름은 안 씀)
  const names = (r.points || []).length ? r.points.map((n) => `p${n}.jpg`) : [`p${r.id.slice(0, 8)}.jpg`];
  const out = path.join(OUTD, names[0]);
  execFileSync('python', ['scripts/seoul/rv-compare.py', path.join(DIR, r.id), out], { stdio: 'inherit' });
  for (const n of names.slice(1)) fs.copyFileSync(out, path.join(OUTD, n));
}
