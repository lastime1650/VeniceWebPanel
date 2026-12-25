// 셰이더 문자열 패치 자가 시험 (render-core 2026-12-14, 오케스트레이터: 브라우저·잠금 없이, 관문 전·P1-3·P1-4 검증 명령).
//  photoreal/inject.ts 의 patch() 를 three 표준 셰이더(standard·physical·lambert·phong)에 적용하고
//   1) 기준점: patch 가 개발 모드에서 기준점이 없으면 예외를 던짐 (inject.ts anchorFail) → 예외 = 실패
//   2) #include 를 펼치고 작은 전처리기로 그림자 형식(BASIC·PCF·VSM)마다 활성 getShadow 정의 수 = 1, prGetShadowOrig ≤ 1
//  three 판: 설치된 node_modules/three (기본) 또는 --three <패키지 폴더> (예: r187 압축 푼 곳). --r187-patch 면 scripts/render/core-r187 짝 패치를 먼저 적용한 사본으로 시험.
//  node scripts/render/core-patch-selftest.mjs [--three <dir>] [--r187-patch]   → exit 0 통과 / 1 실패
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const args = process.argv.slice(2);
const threeDir = path.resolve(args.includes('--three') ? args[args.indexOf('--three') + 1] : 'node_modules/three');
const r187 = args.includes('--r187-patch');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'core-selftest-'));
try {
  // 시험할 inject.ts (필요하면 r187 짝 패치 적용)
  const srcDir = path.join(work, 'src', 'character', 'render', 'photoreal'); fs.mkdirSync(srcDir, { recursive: true });
  fs.copyFileSync('src/character/render/photoreal/inject.ts', path.join(srcDir, 'inject.ts'));
  fs.copyFileSync('src/character/render/photoreal/index.ts', path.join(srcDir, 'index.ts'));
  if (r187) execFileSync('python', ['scripts/render/core-r187/photoreal-r187.py', work, 'scripts/render/core-r187/pcss-r187.txt'], { stdio: 'pipe' });
  // three 를 이 폴더의 node_modules 로 (정션)
  fs.mkdirSync(path.join(work, 'node_modules'), { recursive: true });
  fs.symlinkSync(threeDir, path.join(work, 'node_modules', 'three'), 'junction');
  const entry = path.join(work, 'entry.mjs');
  fs.writeFileSync(entry, `import * as THREE from 'three';
import { __test } from ${JSON.stringify(path.join(srcDir, 'inject.ts').replace(/\\/g, '/'))};
export { THREE, __test };`);
  const bundle = path.join(work, 'bundle.mjs');
  execFileSync(process.execPath, [path.resolve('node_modules/esbuild/bin/esbuild'), entry, '--bundle', '--format=esm', '--external:three', `--outfile=${bundle}`, '--define:import.meta.env.PROD=false', '--log-level=error'], { stdio: 'inherit' });
  const { THREE, __test } = await import(pathToFileURL(bundle).href);
  const expand = (s, d = 0) => d > 8 ? s : s.replace(/^[ \t]*#include +<([\w]+)>/gm, (_, k) => expand(THREE.ShaderChunk[k] ?? `/*missing ${k}*/`, d + 1));
  // 작은 전처리기: #if/#ifdef/#ifndef/#elif/#else/#endif, defined(), 숫자 매크로, && || ! 비교
  const pre = (src, defs) => {
    const out = [], st = []; const active = () => st.every((f) => f.on);
    const ev = (e) => { const js = e.replace(/defined\s*\(\s*(\w+)\s*\)|defined\s+(\w+)/g, (_, a, b) => ((a || b) in defs ? '1' : '0')).replace(/\b[A-Za-z_]\w*\b/g, (w) => (w in defs ? String(Number(defs[w]) || 1) : '0')); try { return !!Function(`return (${js});`)(); } catch { return false; } };
    for (const line of src.split('\n')) {
      const m = line.match(/^\s*#\s*(ifdef|ifndef|if|elif|else|endif|define)\b(.*)$/);
      if (!m) { if (active()) out.push(line); continue; }
      const [, k, rest] = m;
      if (k === 'ifdef') { const on = rest.trim() in defs; st.push({ on, done: on }); }
      else if (k === 'ifndef') { const on = !(rest.trim() in defs); st.push({ on, done: on }); }
      else if (k === 'if') { const on = ev(rest); st.push({ on, done: on }); }
      else if (k === 'elif') { const f = st.at(-1); if (f.done) f.on = false; else { f.on = ev(rest); f.done = f.on; } }
      else if (k === 'else') { const f = st.at(-1); f.on = !f.done; f.done = true; }
      else if (k === 'endif') st.pop();
      else if (k === 'define' && active()) { const [n, ...v] = rest.trim().split(/\s+/); defs[n] = v.join(' ') || '1'; }
    }
    return out.join('\n');
  };
  const rep = { three: THREE.REVISION, r187Patch: r187, threeDir, cases: [], fail: [] };
  const libs = ['standard', 'physical', 'lambert', 'phong'];
  const types = THREE.REVISION >= '182' ? ['SHADOWMAP_TYPE_BASIC', 'SHADOWMAP_TYPE_PCF', 'SHADOWMAP_TYPE_VSM'] : ['SHADOWMAP_TYPE_PCF', 'SHADOWMAP_TYPE_PCF_SOFT', 'SHADOWMAP_TYPE_VSM'];
  for (const lib of libs) {
    const L = THREE.ShaderLib[lib]; const sh = { vertexShader: L.vertexShader, fragmentShader: L.fragmentShader, uniforms: {}, defines: {} };
    let ok;
    try { ok = __test.patch(sh, false, undefined); } catch (e) { rep.fail.push(`${lib}: anchor ${String(e.message).slice(0, 160)}`); continue; }
    if (!ok) { rep.fail.push(`${lib}: patch returned false (기준점 없음)`); continue; }
    const frag = expand(sh.fragmentShader);
    for (const t of types) {
      const defs = { USE_SHADOWMAP: '1', NUM_DIR_LIGHT_SHADOWS: '1', NUM_DIR_LIGHTS: '1', NUM_SPOT_LIGHT_SHADOWS: '0', NUM_POINT_LIGHT_SHADOWS: '0', NUM_SPOT_LIGHT_COORDS: '0', NUM_SPOT_LIGHT_MAPS: '0', NUM_SUN_LIGHT_SHADOWS: '0', [t]: '1' };
      const act = pre(frag, defs);
      const gs = (act.match(/\bfloat\s+getShadow\s*\(/g) || []).length, orig = (act.match(/\bfloat\s+prGetShadowOrig\s*\(/g) || []).length;
      const c = { lib, type: t, getShadow: gs, prGetShadowOrig: orig };
      rep.cases.push(c);
      if (gs !== 1 || orig > 1) rep.fail.push(`${lib} ${t}: getShadow ${gs} (기대 1), prGetShadowOrig ${orig}`);
    }
  }
  console.log(JSON.stringify({ three: rep.three, r187Patch: r187, cases: rep.cases.length, fail: rep.fail }, null, 0));
  fs.mkdirSync('refs/rendering/smoke', { recursive: true });
  fs.writeFileSync(`refs/rendering/smoke/patch-selftest-r${rep.three}${r187 ? '-patched' : ''}.json`, JSON.stringify(rep, null, 1));
  process.exitCode = rep.fail.length ? 1 : 0;
} finally {
  try { fs.unlinkSync(path.join(work, 'node_modules', 'three')); } catch {}   // 정션 먼저 끊음 (지울 때 따라가지 않게)
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
}
