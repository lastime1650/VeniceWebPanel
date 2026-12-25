// B3 참조 묶음: 장면(GLB+meta) × 하늘 × 되튐 을 Blender 줄에서 하나씩 (이미 있는 결과는 건너뜀 → 다시 돌리면 이어서)
//  node scripts/render/gi-ref-batch.mjs <dir with *.glb/*.json> [--skies overcast,clear-sky,clear-sun] [--bounces 0,4] [--samples 256] [--res 640x380] [--only a,b]
//  결과: <dir>/cycles/<view>-<sky>-b<n>.{exr,npy,png,json}
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const dir = args[0];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const skies = opt('--skies', 'overcast,clear-sky,clear-sun').split(',');
const bounces = opt('--bounces', '0,4').split(',');
const samples = opt('--samples', '256'), res = opt('--res', '640x380');
const gloss = opt('--gloss-ground', null);   // P4 반사 시험 (gi-cycles.py --gloss-ground)
const only = opt('--only', '') ? opt('--only').split(',') : null;
const BL = 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe';
const out = path.join(dir, 'cycles');
fs.mkdirSync(out, { recursive: true });
const views = fs.readdirSync(dir).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4)).filter((v) => !only || only.includes(v));
let done = 0, skipped = 0, failed = 0;
for (const v of views) for (const sky of skies) for (const b of bounces) {
  const tag = `${v}-${sky}-b${b}` + (gloss ? '-gloss' : '');
  if (fs.existsSync(path.join(out, `${tag}.json`))) { skipped++; continue; }
  // 빈 RAM 4 GB 넘을 때만 (iGPU 가 시스템 RAM 공유) — render-lock blender 줄도 같은 조건
  // 빈 RAM 4 GB 넘을 때까지 기다림 (30 초마다, 최대 3 시간) — 다른 렌더가 끝나길
  for (let w = 0; os.freemem() / 1024 ** 3 < 4; w++) {
    if (w >= 360) { console.log(`RAM ${(os.freemem() / 1024 ** 3).toFixed(1)} GB — 3 시간 기다려도 모자람, 멈춤 (다시 돌리면 이어서)`); process.exit(2); }
    if (w % 10 === 0) console.log(`RAM ${(os.freemem() / 1024 ** 3).toFixed(1)} GB — 기다림`);
    await new Promise((r) => setTimeout(r, 30000));
  }
  const t0 = Date.now();
  const r = spawnSync('node', ['scripts/render/render-lock.mjs', 'run', '--', `"${BL}"`, '-b', '--factory-startup', '--python', 'scripts/render/gi-cycles.py', '--',
    '--glb', path.join(dir, `${v}.glb`), '--meta', path.join(dir, `${v}.json`), '--out', out, '--sky', sky, '--bounces', b, '--samples', samples, '--res', res, ...(gloss ? ['--gloss-ground', gloss] : [])],
    { env: { ...process.env, RENDER_LANE: 'blender' }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const ok = /GI-CYCLES DONE/.test(r.stdout || '');
  if (ok) done++; else { failed++; fs.writeFileSync(path.join(out, `${tag}.err.txt`), (r.stdout || '').slice(-4000) + '\n' + (r.stderr || '').slice(-4000)); }
  console.log(`${ok ? 'ok ' : 'ERR'} ${tag} ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
console.log(`done ${done}, skipped ${skipped}, failed ${failed}`);
