// render-core P1-2 관문 (오케스트레이터 2026-12-14 조건): 렌더 잠금 한 번 안에서
//  0) 설치 전 tsc 두 개 (오류 목록 = 기준) 1) 백업 + r187 설치 + 짝 패치 + vite 예열 (core-r187-install --patch)
//  2) tsc 두 개 — 설치 전보다 오류가 늘면 실패 3) VRM 통화 무대 (core-vrm-stage) 4) WebGL ShaderMaterial 컴파일 (core-shader-check)
//  5) maplab WebGL 거점 4곳 흐림 r187-webgl 촬영 + r180-webgl 대비 ΔE (잡음 바닥 r180-rep 대비)
//  하나라도 실패 → 같은 잠금 안에서 r180 으로 되돌림 (core-r187-install --revert <백업>). vrmStage.ts 는 고치지 않음 (INV-6).
//  node scripts/render/render-lock.mjs run -- node scripts/render/core-p12-gate.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const t0 = Date.now();
const log = [];
const say = (s) => { const l = `[gate ${Math.round((Date.now() - t0) / 1000)}s] ${s}`; console.log(l); log.push(l); };
const run = (cmd, args, timeout = 900000) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout, shell: cmd.endsWith('.cmd'), maxBuffer: 64 << 20 });
  const outp = (r.stdout || '') + (r.stderr || '');
  process.stdout.write(outp.split('\n').slice(-25).join('\n') + '\n');
  return { code: r.status, out: outp };
};
const tscErrs = () => {
  const res = {};
  for (const [k, a] of [['app', ['tsc', '--noEmit']], ['maplab', ['tsc', '--noEmit', '-p', 'tsconfig.maplab.json']]]) {
    const r = spawnSync('npx.cmd', a, { encoding: 'utf8', timeout: 900000, shell: true, maxBuffer: 64 << 20 });
    res[k] = ((r.stdout || '') + (r.stderr || '')).split('\n').filter((l) => /error TS/.test(l)).map((l) => l.trim());
  }
  return res;
};
const HUBS = ['hub-yangjae-eye', 'hub-city-eye', 'hub-gangnam-eye', 'hub-gwanghwamun-eye'];
const rep = { start: new Date().toISOString(), steps: {} };
const fail = (why) => { rep.fail = why; say('FAIL ' + why); };

say('0a) import cycles (기준 0)');
{ const cy = run('node', ['scripts/render/core-cycles.mjs'], 120000); rep.steps.cycles = { code: cy.code, line: cy.out.match(/(\d+) cycles/)?.[0] }; if (cy.code !== 0) { fail('cycles'); } }
// 0b) 상설 규칙 (오케스트레이터 2026-12-14): 별도 사본(core-site187.mjs)이 관문 전 항목을 모두 통과했고, 그 뒤 입력 파일이 안 바뀌었어야 함
say('0b) site187 pre-gate record + patch self-test');
{
  const { inputsHash } = await import('./core-site187.mjs');
  const f = 'refs/rendering/smoke/site187-pass.json', j = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null, h = inputsHash();
  rep.steps.site187 = { present: !!j, ok: j?.ok, hash: j?.inputsHash, now: h, at: j?.end };
  if (!j || !j.ok) fail('site187 pre-gate not passed (node scripts/render/core-site187.mjs)');
  else if (j.inputsHash !== h) fail(`site187 record stale (inputs ${j.inputsHash} → ${h}): 다시 돌릴 것`);
  const st = run('node', ['scripts/render/core-patch-selftest.mjs', '--three', 'refs/rendering/site187-pkgs/three', '--r187-patch'], 300000);
  rep.steps.selftest = { code: st.code, out: st.out.trim().slice(-400) };
  if (st.code !== 0) fail('patch self-test');
  const an = run('node', ['scripts/render/core-anchor-check.mjs', '--three187', 'refs/rendering/site187-pkgs/three'], 300000);
  rep.steps.anchors = { code: an.code, out: an.out.trim().split('\n')[0].slice(0, 300) };
  if (an.code !== 0) fail('shader anchors lost in r187');
}
if (rep.fail) { fs.mkdirSync('refs/rendering/smoke', { recursive: true }); fs.writeFileSync('refs/rendering/smoke/p12-gate.json', JSON.stringify(rep, null, 1)); process.exit(1); }
say('0) tsc before');
const before = tscErrs(); rep.steps.tscBefore = { at: new Date().toISOString(), app: before.app.length, maplab: before.maplab.length, maplabFirst: before.maplab.slice(0, 5) };
say(`tsc before: app ${before.app.length}, maplab ${before.maplab.length}`);

say('1) install + patch + warm');
const ins = run('node', ['scripts/render/core-r187-install.mjs', '--patch'], 1800000);
const backup = ins.out.match(/backup (backup\/rendering-p1-[\w-]+)/)?.[1];
rep.backup = backup; rep.steps.install = { code: ins.code, line: ins.out.match(/\{"three":.*\}/)?.[0] };
if (ins.code !== 0 || !/installed three 0\.187\.0/.test(ins.out) || !/patched/.test(ins.out)) fail('install');

if (!rep.fail) {
  say('2) tsc after');
  const after = tscErrs();
  const added = { app: after.app.filter((l) => !before.app.includes(l)), maplab: after.maplab.filter((l) => !before.maplab.includes(l)) };
  rep.steps.tscAfter = { app: after.app.length, maplab: after.maplab.length, added };
  say(`tsc after: app ${after.app.length} (+${added.app.length}), maplab ${after.maplab.length} (+${added.maplab.length})`);
  if (added.app.length || added.maplab.length) fail('tsc');
}
if (!rep.fail) {
  say('3) VRM stage');
  const v = run('node', ['scripts/render/core-vrm-stage.mjs', 'r187'], 600000);
  rep.steps.vrm = { code: v.code };
  if (v.code !== 0) fail('vrm-stage');
}
if (!rep.fail) {
  say('4) shader check');
  const s = run('node', ['scripts/render/core-shader-check.mjs', 'r187'], 900000);
  rep.steps.shaders = { code: s.code };
  if (s.code !== 0) fail('shaders');
}
if (!rep.fail) {
  say('4b) world GLSL cover (checkShaderErrors, 감사 B 24파일 + 12모듈)');
  const g = run('node', ['scripts/render/core-glsl-cover.mjs', 'r187'], 3600000);
  const gj = fs.existsSync('refs/rendering/smoke/glsl-cover-r187/result.json') ? JSON.parse(fs.readFileSync('refs/rendering/smoke/glsl-cover-r187/result.json', 'utf8')) : {};
  const r180 = fs.existsSync('refs/rendering/smoke/glsl-cover-r180/result.json') ? JSON.parse(fs.readFileSync('refs/rendering/smoke/glsl-cover-r180/result.json', 'utf8')) : null;
  rep.steps.glslCover = { code: g.code, shaderErrors: gj.shaderErrors, pageErrors: gj.errors?.length, missing: gj.missing, missingInR180: r180?.missing, cover: gj.cover };
  // 실패: 셰이더 오류, 또는 r180 에서 덮었던 파일을 r187 에서 못 덮음 (= 컴파일이 안 돼 재질이 사라짐)
  const lost = (gj.missing || []).filter((m) => r180 && !r180.missing.includes(m));
  if (g.code !== 0 || lost.length) fail('glsl-cover' + (lost.length ? ' lost ' + lost.join(',') : ''));
}
if (!rep.fail) {
  say('5) hub capture + ΔE');
  const c = run('node', ['scripts/render/core-baseline.mjs', 'r187-webgl', '--weather', 'overcast', '--only', HUBS.join(',')], 1800000);
  const d = run('python', ['-X', 'utf8', 'scripts/render/core-delta.py', 'r180-webgl', 'r187-webgl', '--weather', 'overcast', '--out', 'docs/rendering/baselines/delta-r180-vs-r187-gate.json'], 600000);
  const nf = fs.existsSync('refs/rendering/baselines/r180-rep') ? run('python', ['-X', 'utf8', 'scripts/render/core-delta.py', 'r180-webgl', 'r180-rep', '--weather', 'overcast', '--sheet', '0'], 600000) : null;
  const dj = JSON.parse(fs.readFileSync('docs/rendering/baselines/delta-r180-vs-r187-gate.json', 'utf8'));
  const nj = nf ? JSON.parse(fs.readFileSync('docs/rendering/baselines/delta-r180-webgl-vs-r180-rep.json', 'utf8')) : null;
  const per = HUBS.map((id) => ({ id, r187: dj.views[`overcast/${id}`]?.median ?? null, noise: nj?.views[`overcast/${id}`]?.median ?? null }));
  const bj = JSON.parse(fs.readFileSync('docs/rendering/baselines/r187-webgl.json', 'utf8'));
  const errs = Object.values(bj.runs).reduce((n, r) => n + r.errors.length + r.consoleErrors.length, 0);
  // 합격: 페이지·콘솔 오류 0, 시점마다 ΔE 중앙값 ≤ 잡음 바닥 + 1.0 (바닥이 없으면 1.0)
  const bad = per.filter((x) => x.r187 == null || x.r187 > (x.noise ?? 0) + 1.0);
  rep.steps.delta = { code: c.code, consoleOrPageErrors: errs, per, summary: dj.summary };
  say('ΔE ' + JSON.stringify(per) + ' errors ' + errs);
  if (c.code !== 0 || errs || bad.length) fail('delta');
}
if (rep.fail) {
  say('REVERT to r180 from ' + backup);
  if (backup) { const rv = run('node', ['scripts/render/core-r187-install.mjs', '--revert', backup], 1800000); rep.revert = { code: rv.code, line: rv.out.match(/\{"three":.*\}/)?.[0] }; }
  else rep.revert = { skipped: 'no backup (install failed before backup?)' };
}
// 결정성 (오케스트레이터): 관문 전에 r180 을 두 번 찍은 VRM 차이 (r180b vs r180)
try { const d = JSON.parse(fs.readFileSync('refs/rendering/smoke/vrm-stage-r180b/result.json', 'utf8')); rep.vrmDeterminism = { r180bVsR180: d.deltaVsR180, studioPose: d.studio, animePose: d.anime }; } catch { rep.vrmDeterminism = null; }
rep.end = new Date().toISOString(); rep.log = log;
fs.mkdirSync('refs/rendering/smoke', { recursive: true });
fs.writeFileSync('refs/rendering/smoke/p12-gate.json', JSON.stringify(rep, null, 1));
say(rep.fail ? `GATE FAILED (${rep.fail}) — reverted` : 'GATE PASSED');
process.exit(rep.fail ? 1 : 0);
