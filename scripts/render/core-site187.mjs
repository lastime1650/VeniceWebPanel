// 별도 사본 사전 관문 (render-core 2026-12-14, 오케스트레이터 상설 규칙): 기본 트리에서 three 판 올림 관문을 돌리기 전에
//  r187 별도 사본(refs/rendering/site187, vite 5199)이 관문 전 항목을 모두 통과해야 함. 기본 트리 관문(core-p12-gate 0b)은 이 기록을 다시 확인.
//  1) 사본 다시 짓기: src·maplab·beta 복사 + r187 짝 패치(scripts/render/core-r187), node_modules = 기본 트리 정션 + three/@types/three r187
//     (refs/rendering/site187-pkgs), vite 설정 = 5199·127.0.0.1·dedupe three (그 밖 그대로)
//  2) 순환 검사  3) tsc 두 개 (사본 안, r187 타입)  4) 패치 자가 시험 (r187)  5) vite 5199 띄움 → 셰이더 검사 · GLSL 커버 16 · VRM (각각 렌더 잠금)
//  6) 결과 refs/rendering/smoke/site187-pass.json: 단계별 결과 + 입력 해시 (src/rendering, src/character/render, maplab/main.ts, 짝 패치, 패치 대상 월드 파일)
//  node scripts/render/core-site187.mjs   → exit 0 = 모두 통과
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
const V = process.cwd().replace(/\\/g, '/'), R = V + '/refs/rendering/site187', PK = V + '/refs/rendering/site187-pkgs';
const t0 = Date.now(), rep = { start: new Date().toISOString(), steps: {}, ok: false };
const say = (s) => console.log(`[site187 ${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
const run = (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 << 20, timeout: opts.timeout ?? 1800000, cwd: opts.cwd, shell: false }); const out = (r.stdout || '') + (r.stderr || ''); return { code: r.status, out }; };

/** 입력 해시: 관문이 바꾸거나 시험하는 파일 전부 (사본 통과 뒤 하나라도 바뀌면 다시 돌려야 함) */
export function inputsHash() {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else files.push(p); } };
  for (const d of ['src/rendering', 'src/character/render', 'scripts/render/core-r187']) walk(d);
  files.push('maplab/main.ts', 'scripts/render/core-vrm-stage.html', ...['roads', 'groundOpenings', 'cuts', 'structures', 'landscapeMaterials', 'coverMaterial', 'seoulLandscape', 'replicaLook', 'facade', 'estateCourtPlan'].map((n) => `src/character/world/seoul/${n}.ts`));
  const h = crypto.createHash('sha1');
  for (const f of files.sort()) { h.update(f.replace(/\\/g, '/')); h.update(fs.readFileSync(f)); }
  return h.digest('hex').slice(0, 16);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(V, 'scripts/render/core-site187.mjs')) {
  const hash0 = inputsHash(); rep.inputsHash = hash0;
  // 1) 사본 — 정션 없음 (오케스트레이터 2026-12-14: 정션을 따라가는 재귀 삭제가 실제 public/·node_modules 를 지울 위험).
  //  public = vite publicDir 로 원본을 읽기만, node_modules = 사본에 r187 three·@types/three 실제 복사만 두고 나머지는 위로 올라가 주 node_modules 에서 찾음
  //  (가까운 것이 이김; vite 는 dedupe three 로 의존 패키지의 three 도 사본 것으로), 캐시 node_modules/.vite 는 사본 안 실제 폴더.
  say('1) rebuild site (no junctions)');
  const links = (root) => { const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name), st = fs.lstatSync(p); if (st.isSymbolicLink()) out.push(p); else if (st.isDirectory()) walk(p); } }; if (fs.existsSync(root)) walk(root); return out; };
  const guard = () => { const n = fs.readdirSync(V + '/public', { recursive: true }).length, m = fs.readdirSync(V + '/node_modules').length; return { publicEntries: n, nodeModules: m }; };
  if (fs.existsSync(R)) {
    const g0 = guard();
    for (const l of links(R)) { execFileSync('cmd', ['/c', 'rmdir', l], { stdio: 'pipe' }); }   // 링크만 끊음 (rmdir 은 정션 대상 안을 지우지 않음)
    const left = links(R);
    if (left.length) throw new Error('junctions still present: ' + left.slice(0, 5).join(', '));
    const g1 = guard();
    if (g0.publicEntries !== g1.publicEntries || g0.nodeModules !== g1.nodeModules) throw new Error(`public/node_modules changed while unlinking: ${JSON.stringify([g0, g1])}`);
    if (links(R).length) throw new Error('junction check before delete failed');   // 재귀 삭제 전 '정션 0' 다시 확인
    fs.rmSync(R, { recursive: true, force: true, maxRetries: 3 });
    rep.steps.cleanup = { ok: true, guard: g1 };
  }
  fs.mkdirSync(R + '/node_modules/@types', { recursive: true }); fs.mkdirSync(R + '/scripts/render', { recursive: true });
  for (const f of ['index.html', 'package.json', 'tsconfig.json', 'tsconfig.maplab.json']) fs.copyFileSync(V + '/' + f, R + '/' + f);
  for (const d of ['src', 'maplab', 'beta']) fs.cpSync(V + '/' + d, R + '/' + d, { recursive: true });
  fs.copyFileSync(V + '/scripts/render/core-vrm-stage.html', R + '/scripts/render/core-vrm-stage.html');
  // tsc: 의존 패키지(@pixiv/three-vrm 등)의 d.ts 도 three 를 사본 r187 타입으로 (안 하면 주 node_modules 의 r180 타입과 섞여 Vector3 가 둘)
  { const tc = JSON.parse(fs.readFileSync(R + '/tsconfig.json', 'utf8')); const T = 'node_modules/@types/three';
    tc.compilerOptions.baseUrl = '.';
    tc.compilerOptions.paths = { three: [T + '/build/three.module.d.ts'], 'three/webgpu': [T + '/build/three.webgpu.d.ts'], 'three/tsl': [T + '/build/three.tsl.d.ts'],
      'three/examples/*': [T + '/examples/*'], 'three/addons/*': [T + '/examples/jsm/*'], 'three/src/*': [T + '/src/*'] };
    fs.writeFileSync(R + '/tsconfig.json', JSON.stringify(tc, null, 2)); }
  fs.cpSync(PK + '/three', R + '/node_modules/three', { recursive: true });
  fs.cpSync(PK + '/types-three', R + '/node_modules/@types/three', { recursive: true });
  if (links(R).length) throw new Error('site has links after build');
  const py = (a) => execFileSync('python', a, { stdio: 'pipe' });
  py([V + '/scripts/render/core-r187/photoreal-r187.py', R, V + '/scripts/render/core-r187/pcss-r187.txt']);
  py([V + '/scripts/render/core-r187/main-switch.py', R + '/maplab/main.ts']);
  py([V + '/scripts/render/core-r187/tag-batch1.py', R]);
  let c = fs.readFileSync(V + '/vite.config.ts', 'utf8');
  c = c.replace('port: glass ? 5191 : 5173,', "port: 5199, strictPort: true, fs: { allow: ['" + V + "'] },").replace("host: glass ? '127.0.0.1' : '0.0.0.0',", "host: '127.0.0.1',")
    .replace('  optimizeDeps: {', "  resolve: { dedupe: ['three'] },\n  publicDir: '" + V + "/public',\n  optimizeDeps: {");
  for (const k of ['port: 5199', "fs: { allow:", 'dedupe', 'publicDir:']) if (!c.includes(k)) throw new Error('vite config patch missing: ' + k);
  fs.writeFileSync(R + '/vite.config.ts', c);
  rep.steps.site = { three: JSON.parse(fs.readFileSync(R + '/node_modules/three/package.json', 'utf8')).version };
  const steps = [];
  // 2) 순환
  say('2) cycles'); { const r = run('node', ['scripts/render/core-cycles.mjs']); rep.steps.cycles = { ok: r.code === 0, line: r.out.match(/\d+ cycles/)?.[0] }; steps.push('cycles'); }
  // 3) tsc 두 개 (사본 안)
  say('3) tsc (site, r187 types)');
  for (const [k, p] of [['app', 'tsconfig.json'], ['maplab', 'tsconfig.maplab.json']]) {
    const r = run('node', [V + '/node_modules/typescript/bin/tsc', '--noEmit', '-p', p], { cwd: R });
    const errs = r.out.split('\n').filter((l) => /error TS/.test(l));
    rep.steps['tsc_' + k] = { ok: errs.length === 0, errors: errs.length, first: errs.slice(0, 5) }; steps.push('tsc_' + k);
  }
  // 4) 패치 자가 시험
  say('4) patch self-test'); { const r = run('node', ['scripts/render/core-patch-selftest.mjs', '--three', PK + '/three', '--r187-patch']); rep.steps.selftest = { ok: r.code === 0, out: r.out.trim().slice(-600) }; steps.push('selftest'); }
  // 5) vite 5199 + 브라우저 시험
  say('4b) shader anchor check'); { const r = run('node', ['scripts/render/core-anchor-check.mjs', '--three187', PK + '/three']); rep.steps.anchors = { ok: r.code === 0, out: r.out.trim().split('\n')[0].slice(0, 400) }; }
  if (process.argv.includes('--no-browser')) { say('--no-browser: stop before step 5'); fs.writeFileSync('refs/rendering/smoke/site187-nobrowser.json', JSON.stringify(rep, null, 1)); process.exit(0); }
  say('5) vite 5199');
  for (const d of ['shaders', 'glsl-cover', 'vrm-stage']) fs.rmSync(`refs/rendering/smoke/${d}-site187/result.json`, { force: true });   // 이전 결과로 판정하지 않게
  const vite = spawn('node', [V + '/node_modules/vite/bin/vite.js', '--strictPort'], { cwd: R, stdio: ['ignore', 'pipe', 'pipe'] });
  let vlog = ''; vite.stdout.on('data', (d) => (vlog += d)); vite.stderr.on('data', (d) => (vlog += d));
  for (let i = 0; i < 60 && !/ready in/.test(vlog); i++) await new Promise((r) => setTimeout(r, 1000));
  try {
    for (const [k, script, extra] of [['shaders', 'scripts/render/core-shader-check.mjs', []], ['glslCover', 'scripts/render/core-glsl-cover.mjs', []], ['vrm', 'scripts/render/core-vrm-stage.mjs', []]]) {
      say('   ' + k);
      const r = run('node', [script, 'site187', '--port', '5199', ...extra], { timeout: 3600000 });
      const rf = { shaders: 'refs/rendering/smoke/shaders-site187/result.json', vrm: 'refs/rendering/smoke/vrm-stage-site187/result.json' }[k];
      let rev = null; try { const j = rf && JSON.parse(fs.readFileSync(rf, 'utf8')); rev = j?.check?.three ?? j?.three ?? j?.stage?.three ?? null; } catch {}
      let kindsMissing; if (k === 'glslCover') { try { kindsMissing = JSON.parse(fs.readFileSync('refs/rendering/smoke/glsl-cover-site187/result.json', 'utf8')).kinds?.definedNotDrawn; } catch {} }
      rep.steps[k] = { ok: r.code === 0 && (rf ? rev === '187' : true), three: rev, ...(kindsMissing ? { kindsMissing } : {}), tail: r.out.split('\n').filter((l) => l && !/render-lock: waiting/.test(l)).slice(-4).join('\n').slice(-1200) }; steps.push(k);
    }
  } finally { vite.kill(); }
  rep.inputsHashEnd = inputsHash();
  if (rep.inputsHashEnd !== hash0) rep.steps.inputsChanged = { ok: false, note: '시험 도중 입력 파일이 바뀜 — 다시 돌릴 것' };
  rep.ok = Object.values(rep.steps).filter((s) => 'ok' in s).every((s) => s.ok);
  rep.end = new Date().toISOString();
  fs.mkdirSync('refs/rendering/smoke', { recursive: true });
  fs.writeFileSync('refs/rendering/smoke/site187-pass.json', JSON.stringify(rep, null, 1));
  say(rep.ok ? 'SITE187 PASSED' : 'SITE187 FAILED: ' + Object.entries(rep.steps).filter(([, s]) => s.ok === false).map(([k]) => k).join(', '));
  process.exit(rep.ok ? 0 : 1);
}
