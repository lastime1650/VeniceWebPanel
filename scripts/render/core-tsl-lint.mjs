// TSL 이음 호출 인자 순서 검사 (render-core 2026-12-14, render-gi 가 찾은 함정): x.mix(a, b) = mix(a, b, x), x.smoothstep(a, b) = smoothstep(a, b, x), x.step(e) = step(e, x) — 부른 쪽이 마지막 인자.
//  src/rendering 의 .mix( / .smoothstep( / .step( 이음 호출을 모두 나열. 확인된 것은 아래 OK 목록(파일:내용 일부)에 넣음. 목록에 없는 것이 있으면 exit 1 → 사람이 보고 T.mix(a, b, t) 꼴로 쓰거나 OK 에 넣음.
//  node scripts/render/core-tsl-lint.mjs
import fs from 'node:fs';
import path from 'node:path';
const OK = [
  ['src/rendering/reflections/HybridReflections.ts', 'pow4(roughness).mix(r, normalView)'],   // render-gi 확인: 의도대로 (three 와 같은 관용)
];
const hits = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.ts$/.test(e.name)) {
  fs.readFileSync(p, 'utf8').split('\n').forEach((ln, i) => { if (/^\s*\/\//.test(ln)) return; for (const m of ln.matchAll(/([\w\])]+)\.(mix|smoothstep|step)\(/g)) { if (/^(T|TSL|TSLMod|THREE|MathUtils|Math)$/.test(m[1])) continue; /* T.mix(a, b, t) 같은 자유 함수 꼴은 순서가 보임 */ const f = p.replace(/\\/g, '/'); if (!OK.some(([of, s]) => of === f && ln.includes(s))) hits.push(`${f}:${i + 1}: ${ln.trim().slice(0, 140)}`); } }); } } };
walk('src/rendering');
console.log(`${hits.length} unreviewed TSL chained mix/smoothstep/step`); for (const h of hits) console.log(h);
process.exit(hits.length ? 1 : 0);
