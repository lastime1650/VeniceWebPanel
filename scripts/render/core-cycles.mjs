// 순환 가져오기 검사 (render-core 2026-12-14, 오케스트레이터: 관문 전·P1-3·P1-4 원자 작업 검증, 기준 0).
//  node scripts/render/core-cycles.mjs   → 'N cycles' (+ 경로). 0 이 아니면 exit 1. 대상: src/rendering, src/character/render, maplab 의 상대 가져오기 (type 가져오기 제외)
import fs from 'node:fs'; import path from 'node:path';
const roots = ['src/rendering', 'src/character/render', 'maplab'];
const files = []; const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.(ts|js)$/.test(f) && !/\.d\.ts$/.test(f)) files.push(path.resolve(p)); } };
roots.forEach(walk);
const res = (from, spec) => { if (!spec.startsWith('.')) return null; const b = path.resolve(path.dirname(from), spec); for (const c of [b, b + '.ts', b + '.js', path.join(b, 'index.ts')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c; return null; };
const G = new Map();
for (const f of files) { const s = fs.readFileSync(f, 'utf8'); const deps = []; for (const m of s.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) { const r = res(f, m[1]); if (r) deps.push(r); } G.set(f, deps); }
const cyc = []; const st = new Map(); const stack = [];
const dfs = (n) => { st.set(n, 1); stack.push(n); for (const d of G.get(n) || []) { if (!G.has(d)) { G.set(d, []); } if (st.get(d) === 1) { const i = stack.indexOf(d); cyc.push(stack.slice(i).concat(d).map((x) => path.relative(process.cwd(), x))); } else if (!st.get(d)) dfs(d); } stack.pop(); st.set(n, 2); };
for (const f of files) if (!st.get(f)) dfs(f);
console.log(cyc.length, "cycles"); for (const c of cyc.slice(0, 15)) console.log(c.join(" -> ")); process.exit(cyc.length ? 1 : 0);
