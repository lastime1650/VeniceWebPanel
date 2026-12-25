// 셰이더 문자열 기준점 검사 (render-core 2026-12-14, 오케스트레이터: 기준점이 빠지면 컴파일 오류 없이 기능만 조용히 사라짐 → 셰이더 검사로 못 잡음).
//  src/·maplab/ 의 .replace(…)/.replaceAll(…)/.includes(…)/.indexOf(…) 첫 인자 문자열(따옴표·${} 없는 역따옴표)을 모아
//  three r180(node_modules) 과 r187(refs/rendering/site187-pkgs) 의 ShaderLib(정점·조각, 펼치기 전) + ShaderChunk 본문에서 찾음.
//  판정: r180 에서 맞던 곳(어느 ShaderLib 재질 종류·어느 조각) 중 r187 에서 안 맞는 곳 = 놓침. 셰이더와 무관한 문자열(r180 에서도 안 맞음)은 '셰이더 아님'으로 셈.
//  node scripts/render/core-anchor-check.mjs [--three187 <dir>]  → refs/rendering/smoke/anchor-check.json, exit 1 = 놓침 있음
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const args = process.argv.slice(2);
const d187 = path.resolve(args.includes('--three187') ? args[args.indexOf('--three187') + 1] : 'refs/rendering/site187-pkgs/three');
const load = async (dir) => import(pathToFileURL(path.join(dir, 'build/three.module.js')).href);
const T180 = await load(path.resolve('node_modules/three')), T187 = await load(d187);
const corpus = (T) => {
  const c = {};
  for (const [k, v] of Object.entries(T.ShaderLib)) { c[`lib:${k}.vs`] = v.vertexShader; c[`lib:${k}.fs`] = v.fragmentShader; }
  for (const [k, v] of Object.entries(T.ShaderChunk)) if (typeof v === 'string') c[`chunk:${k}`] = v;
  return c;
};
const C180 = corpus(T180), C187 = corpus(T187);
// 이름만 바뀐 것 (r187: distanceRGBA → distance, 점광 그림자 거리 재질) — 같은 자리로 봄
const RENAMED = { 'lib:distanceRGBA.vs': 'lib:distance.vs', 'lib:distanceRGBA.fs': 'lib:distance.fs', 'chunk:distanceRGBA_vert': 'chunk:distance_vert', 'chunk:distanceRGBA_frag': 'chunk:distance_frag' };
for (const [o, n] of Object.entries(RENAMED)) if (!(o in C187) && n in C187) C187[o] = C187[n];
// 모으기
const files = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!['node_modules', 'glass'].includes(e.name)) walk(p); } else if (/\.(ts|js|mjs)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) files.push(p); } };
walk('src'); walk('maplab');
const unq = (s, q) => s.replace(q === '`' ? /\\`/g : q === '"' ? /\\"/g : /\\'/g, q).replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\\\/g, '\\');
const re = /\.(replace|replaceAll|includes|indexOf)\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\$]|\\.)*)`)/g;
const anchors = new Map();   // text → [{file, line, fn}]
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(re)) {
    const raw = m[2] ?? m[3] ?? m[4]; const q = m[2] != null ? "'" : m[3] != null ? '"' : '`';
    const text = unq(raw, q); if (text.length < 4) continue;
    const line = s.slice(0, m.index).split('\n').length;
    if (!anchors.has(text)) anchors.set(text, []);
    anchors.get(text).push({ file: f.replace(/\\/g, '/'), line, fn: m[1] });
  }
}
const where = (C, t) => Object.keys(C).filter((k) => C[k].includes(t));
const rep = { three180: T180.REVISION, three187: T187.REVISION, files: files.length, shaderAnchors: 0, uses: 0, missed: [], narrowed: [], kinds: {}, notShader: 0 };
for (const [t, uses] of anchors) {
  const a = where(C180, t);
  if (!a.length) { rep.notShader++; if (/#include|gl_|vec[234]|#define|#if|diffuseColor|vUv|void main|texture2D|uniform /.test(t)) (rep.glslLikeNoMatch ??= []).push({ anchor: t.slice(0, 120), uses: uses.slice(0, 4).map((u) => `${u.file}:${u.line}`) }); continue; }
  const b = new Set(where(C187, t));
  rep.shaderAnchors++; rep.uses += uses.length;
  const inc = t.match(/^#include <(\w+)>$/); const kind = inc ? inc[1] : 'literal';
  rep.kinds[kind] = (rep.kinds[kind] || 0) + uses.length;
  const lost = a.filter((k) => !b.has(k));
  if (!b.size) rep.missed.push({ anchor: t.slice(0, 160), r180In: a.slice(0, 12), uses: uses.slice(0, 8) });
  else if (lost.length) rep.narrowed.push({ anchor: t.slice(0, 160), lostIn: lost.slice(0, 12), stillIn: [...b].slice(0, 6), uses: uses.slice(0, 8) });
}
// 검사가 못 보는 셰이더 패치 (오케스트레이터): ${} 든 역따옴표 · 변수/식 · 정규식 을 첫 인자로 받는 replace 류 중 셰이더 문맥인 것 → 파일:행, 덮개 표시
{
  const SH = /fragmentShader|vertexShader|ShaderChunk|shader|glsl|\bfs\b|\bvs\b|\bfrag\b|\bvert\b|\bsrc\b/i;
  const cov = (() => { for (const t of ['site187', 'r187', 'r180']) { const f = `refs/rendering/smoke/glsl-cover-${t}/result.json`; if (fs.existsSync(f)) { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return { tag: t, cover: j.cover || {}, notUsed: j.notUsed || {}, kindsMissing: j.kinds?.definedNotDrawn || null }; } } return null; })();
  const un = [];
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8'); if (!/onBeforeCompile|ShaderChunk|fragmentShader|vertexShader/.test(s)) continue;
    const lines = s.split('\n');
    lines.forEach((ln, i) => {
      for (const m of ln.matchAll(/\.(replace|replaceAll|includes|indexOf)\(\s*(\/(?![/*])|`[^`]*\$\{|[A-Za-z_$][\w$.]*\s*[,)+])/g)) {
        const ctx = lines.slice(Math.max(0, i - 2), i + 1).join(' ');
        if (!SH.test(ctx)) continue;
        const kind = m[2].startsWith('/') ? 'regex' : m[2].startsWith('`') ? 'template' : 'variable';
        const ff = f.replace(/\\/g, '/');
        const drawnIn = cov?.cover?.[ff] ?? null;
        const why = ff.startsWith('src/rendering/') ? 'WebGPU 경로 (WebGL 에서 안 그림 → P1-4 모듈별 A/B 로 덮음)' : undefined;
        un.push({ at: `${ff}:${i + 1}`, fn: m[1], kind, drawn: drawnIn ? drawnIn.length : (cov?.notUsed?.[ff] ? 'notUsed' : why ? 'webgpu' : 0), ...(why ? { why } : {}), code: ln.trim().slice(0, 140) });
      }
    });
  }
  rep.unchecked = { count: un.length, byKind: un.reduce((a, u) => ((a[u.kind] = (a[u.kind] || 0) + 1), a), {}), coverFrom: cov?.tag ?? null,
    notDrawn: un.filter((u) => u.drawn === 0).length, list: un };
}
rep.kinds = Object.fromEntries(Object.entries(rep.kinds).sort((x, y) => y[1] - x[1]));
fs.mkdirSync('refs/rendering/smoke', { recursive: true });
fs.writeFileSync('refs/rendering/smoke/anchor-check.json', JSON.stringify(rep, null, 1));
console.log(JSON.stringify({ three: [rep.three180, rep.three187], files: rep.files, shaderAnchors: rep.shaderAnchors, uses: rep.uses, notShader: rep.notShader, missed: rep.missed.length, narrowed: rep.narrowed.length, unchecked: rep.unchecked.count, uncheckedByKind: rep.unchecked.byKind, uncheckedNotDrawn: rep.unchecked.notDrawn, coverFrom: rep.unchecked.coverFrom }));
for (const m of rep.missed) console.log('MISSED', JSON.stringify(m.anchor).slice(0, 120), m.uses.map((u) => `${u.file}:${u.line}`).join(' '));
for (const m of rep.narrowed) console.log('NARROWED', JSON.stringify(m.anchor).slice(0, 100), 'lost', m.lostIn.join(','), '|', m.uses.map((u) => `${u.file}:${u.line}`).slice(0, 4).join(' '));
process.exitCode = rep.missed.length ? 1 : 0;
