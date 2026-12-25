// 길가 시설 조사 결과(objects-<구역>.json 들)를 복제 spec 의 objects 로 합침 (같은 survey 이름의 이전 것은 갈아 끼움)
//  node scripts/seoul/rv-merge-objects.mjs <구역> <objects-XX.json …>
//  subwayExit: 새 조사에 같은 ref 가 있으면 예전 것을 갈아 끼움
import fs from 'node:fs';
import path from 'node:path';
const [area, ...files] = process.argv.slice(2);
const f = path.join('public', 'replica', `${area}.json`);
const spec = JSON.parse(fs.readFileSync(f, 'utf8'));
spec.objects = spec.objects.filter((o) => !o._test);
for (const file of files) {
  const tag = path.basename(file, '.json');
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  spec.objects = spec.objects.filter((o) => o.survey !== tag);
  // 새 조사에 같은 번호 출구가 있으면 예전 것은 뺌 (한 번호에 몸체가 둘일 수 있음: 승강기 + 계단)
  const refs = new Set((j.objects ?? []).filter((o) => o.kind === 'subwayExit').map((o) => String(o.ref)));
  spec.objects = spec.objects.filter((o) => !(o.kind === 'subwayExit' && refs.has(String(o.ref))));
  let n = 0;
  for (const o of j.objects ?? []) { spec.objects.push({ ...o, survey: tag }); n++; }
  console.log(tag, n);
}
fs.writeFileSync(f, JSON.stringify(spec, null, 1));
