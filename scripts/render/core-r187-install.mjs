// P1-2: three r180 → r187 (render-core). 렌더 잠금 안에서만 돌림:
//  node scripts/render/render-lock.mjs run -- node scripts/render/core-r187-install.mjs [--revert]
//  1) package.json·package-lock.json 백업 (backup/rendering-p1-<시각>/)  2) npm install three@0.187.0 @types/three@0.187.0
//  3) vite.config.ts 수정 시각만 건드려 vite 가 스스로 다시 시작 → 잠금 파일 해시가 바뀌어 의존성(three) 다시 묶음  4) 묶음이 새 판인지 확인
//  --revert: 백업에서 package.json·lock 을 되돌리고 npm install (r180). 백업에 src/·maplab/ 이 있으면 그 파일도 되돌림
//  --patch: 설치 직후·vite 다시 시작 전에 r187 짝 패치(scripts/render/core-r187/)를 같은 잠금 안에서 적용
//    (설치와 패치 사이에 다른 세션이 실사 길을 그리면 r180 PCSS 가 r187 그림자 지도에서 컴파일 실패 → 한 잠금으로 묶음)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const revert = process.argv.includes('--revert');
const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 13).replace('T', '-');
const meta = 'node_modules/.vite/deps/_metadata.json';
const hash0 = fs.existsSync(meta) ? JSON.parse(fs.readFileSync(meta, 'utf8')).lockfileHash : null;
const PATCHED = ['src/character/render/photoreal/inject.ts', 'src/character/render/photoreal/index.ts', 'maplab/main.ts',
  ...['roads', 'groundOpenings', 'cuts', 'structures', 'landscapeMaterials', 'coverMaterial', 'seoulLandscape', 'replicaLook'].map((n) => `src/character/world/seoul/${n}.ts`)];
const npm = (args) => execFileSync('npm.cmd', args, { stdio: 'inherit', shell: true, timeout: 600000 });

if (revert) {
  const dir = process.argv[process.argv.indexOf('--revert') + 1];
  if (!dir || !fs.existsSync(path.join(dir, 'package.json'))) { console.error('usage: --revert <backup-dir>'); process.exit(2); }
  fs.copyFileSync(path.join(dir, 'package.json'), 'package.json'); fs.copyFileSync(path.join(dir, 'package-lock.json'), 'package-lock.json');
  // 패치 뒤 다른 작성자가 고친 파일(수정 시각 > 패치 시각 eol.json)은 덮지 않음 (2026-12-14: terrain-river 가 seoulLandscape.ts 를 패치 위에 고침).
  //  월드 이름표 줄(tagPort/tagMod)은 three 판과 무관해 r180 에서도 무해. r187 전용인 실사 그림자·main.ts 스위치는 render-core 단독 파일이라 늘 되돌림.
  const patchedAt = fs.existsSync(path.join(dir, 'eol.json')) ? fs.statSync(path.join(dir, 'eol.json')).mtimeMs + 5000 : Infinity;
  const MINE = new Set(['src/character/render/photoreal/inject.ts', 'src/character/render/photoreal/index.ts', 'maplab/main.ts']);
  for (const f of PATCHED) {
    const b = path.join(dir, f); if (!fs.existsSync(b)) continue;
    // 월드 이름표 파일은 되돌리지 않음: 이름표 줄(tagPort/tagMod·openingUniforms)은 three 판과 무관하고, 서로 기대는 줄이 있어
    //  일부만 되돌리면 tsc 가 깨짐 (2026-12-14 관문 1차: seoulLandscape 만 남고 groundOpenings 가 되돌려져 openingUniforms 누락)
    if (!MINE.has(f)) { console.log('KEPT world tag file (version-agnostic):', f, fs.statSync(f).mtimeMs > patchedAt ? '(changed by another writer after patch)' : ''); continue; }
    fs.copyFileSync(b, f); console.log('restored', f);
  }
  try { npm(['install', '--no-audit', '--no-fund', '--prefer-offline']); }
  catch (e) {
    // 네트워크 없이: 설치 전에 node_modules 에서 묶어 둔 r180 묶음으로 (package.json·lock 은 이미 r180 이라 --no-save)
    const tg = fs.readdirSync(dir).filter((f) => /^(three|types-three)-0\.180\.0\.tgz$/.test(f)).map((f) => path.join(dir, f));
    console.log('online revert failed, offline from', tg.join(' '));
    npm(['install', '--no-audit', '--no-fund', '--no-save', '--offline', ...tg]);
  }
} else {
  const dir = `backup/rendering-p1-${stamp}`;
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync('package.json', path.join(dir, 'package.json')); fs.copyFileSync('package-lock.json', path.join(dir, 'package-lock.json'));
  console.log('backup', dir);
  // 되돌리기 대비 (오케스트레이터): 지금 설치된 r180 을 묶음 파일로 (네트워크 없이 --revert)
  for (const pkg of ['node_modules/three', 'node_modules/@types/three']) execFileSync('npm.cmd', ['pack', path.resolve(pkg), '--pack-destination', path.resolve(dir)], { stdio: 'inherit', shell: true, timeout: 300000 });
  for (const f of ['three-0.180.0.tgz', 'types-three-0.180.0.tgz']) if (!fs.existsSync(path.join(dir, f))) { console.error('r180 pack missing', f); process.exit(4); }
  // 패치 대상 백업 + 수정 시각 기록 (INV-8)
  const mt = {};
  for (const f of PATCHED) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.copyFileSync(f, path.join(dir, f)); mt[f] = fs.statSync(f).mtimeMs; }
  npm(['install', '--no-audit', '--no-fund', 'three@0.187.0', '@types/three@0.187.0']);
  if (process.argv.includes('--patch')) {
    for (const f of PATCHED) if (fs.statSync(f).mtimeMs !== mt[f]) { console.error('mtime changed during install, stop:', f); process.exit(3); }
    const py = (a) => execFileSync('python', a, { stdio: 'inherit', timeout: 120000 });
    const P = 'scripts/render/core-r187';
    py([`${P}/eol.py`, 'save', `${dir}/eol.json`, ...PATCHED]);
    py([`${P}/photoreal-r187.py`, '.', `${P}/pcss-r187.txt`]);
    py([`${P}/main-switch.py`, 'maplab/main.ts']);
    py([`${P}/tag-batch1.py`, '.']);
    py([`${P}/eol.py`, 'restore', `${dir}/eol.json`]);
    console.log('patched');
  }
}
const v = JSON.parse(fs.readFileSync('node_modules/three/package.json', 'utf8')).version;
const tv = JSON.parse(fs.readFileSync('node_modules/@types/three/package.json', 'utf8')).version;
console.log('installed three', v, '@types/three', tv);
// vite 다시 시작 (설정 파일 시각만): 다시 시작하면 잠금 파일 해시가 달라 의존성을 다시 묶음
const now = new Date(); fs.utimesSync('vite.config.ts', now, now);
const t0 = Date.now();
let ok = false;
while (Date.now() - t0 < 240000) {
  await new Promise((r) => setTimeout(r, 3000));
  try {
    const r = await fetch('http://localhost:5173/maplab/'); if (!r.ok) continue;
    // three 를 한 번 요청해 묶음을 만들게
    await fetch('http://localhost:5173/maplab/main.ts').catch(() => null);
    if (fs.existsSync(meta)) { const m = JSON.parse(fs.readFileSync(meta, 'utf8')); if (m.lockfileHash !== hash0) { ok = true; break; } }
  } catch { /* 다시 시작 중 */ }
}
const dep = fs.existsSync('node_modules/.vite/deps/three.js') ? fs.readFileSync('node_modules/.vite/deps/three.js', 'utf8').match(/REVISION\s*=\s*"(\d+)"/)?.[1] : null;
console.log(JSON.stringify({ three: v, types: tv, viteRestarted: ok, lockfileHash: [hash0, fs.existsSync(meta) ? JSON.parse(fs.readFileSync(meta, 'utf8')).lockfileHash : null], depRevision: dep, secs: Math.round((Date.now() - t0) / 1000) }));
// 미리 데우기 (같은 잠금 안, RENDER_LOCK_HELD 물려받음): optimizeDeps.entries 가 index.html 뿐이라 maplab 이 처음 읽는
//  three/webgpu·three/tsl·examples 노드는 첫 방문 때 발견 → vite 가 다시 묶고 열린 페이지를 모두 새로고침함.
//  잠금을 풀기 전에 webgl·webgpu 두 길을 한 번씩 열어 발견을 끝냄 (다른 세션 렌더가 도중에 새로고침되지 않게).
if (revert || process.argv.includes('--patch')) {
  // 웹소켓을 막지 않은 페이지로 다시 묶음을 끝냄 (관문 3차: openLab 페이지가 504 + 막힌 HMR 로 영원히 안 뜸)
  try { execFileSync('node', ['scripts/render/core-vite-warm.mjs'], { stdio: 'inherit', timeout: 1800000 }); } catch (e) { console.log('vite warm failed (기록만):', String(e).slice(0, 200)); }
  for (const k of revert ? ['webgl'] : ['webgl', 'webgpu']) {
    try { execFileSync('node', ['scripts/render/core-smoke.mjs', `refs/rendering/smoke/${revert ? "r180-revert" : "r187"}-warm-${k}`, '--renderer', k, '--wait', '12000'], { stdio: 'inherit', timeout: 420000 }); }
    catch (e) { console.log('warm', k, 'failed (기록만):', String(e).slice(0, 200)); }
  }
  const m = fs.existsSync(meta) ? JSON.parse(fs.readFileSync(meta, 'utf8')) : {};
  console.log('deps after warm:', Object.keys(m.optimized || {}).filter((k) => k.startsWith('three')).join(', '));
}
