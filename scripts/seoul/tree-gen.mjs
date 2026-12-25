// 수종 나무 꼴 만들기: ez-tree (MIT, @dgreenheck/ez-tree — npm i --no-save) 로 가지·잎 기하를 만들고
//  CC0 재질 (Poly Haven japanese_zelkova_bark, ambientCG LeafSet 잎 뭉치 = public/textures/plants/leaf-atlas.webp 칸) 을 입혀
//  tree-lod.mjs 와 같은 꼴(public/plant-models/<sp>/tree.json + lod0/lod1/bake .bin)로 냄 → tree-bake.mjs 로 임포스터.
//  node scripts/seoul/tree-gen.mjs <종 이름> [--preview-only]     종 설정: scripts/seoul/tree-species.json
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
const sp = process.argv[2], PREVIEW = process.argv.includes('--preview-only');
// 나무마다 다른 꼴 (2026-12-10 조정자: 같은 나무 되풀이 금지): --var N → 같은 종 설정, 씨앗만 다름 → public/plant-models/<sp>_vN (재질은 <sp> 것을 같이 씀)
const VAR = process.argv.includes('--var') ? Number(process.argv[process.argv.indexOf('--var') + 1]) : 0;
const S = JSON.parse(fs.readFileSync('scripts/seoul/tree-species.json', 'utf8'))[sp];
if (VAR) S.ez = { ...S.ez, seed: (S.ez.seed ?? 1) + VAR * 7919 };
const ASSET = VAR ? `${sp}_v${VAR}` : sp, TP = VAR ? `../${sp}/` : '';
const OUT = path.join('public/plant-models', ASSET); fs.mkdirSync(path.join(OUT, 'textures'), { recursive: true });
// 잎 뭉치 그림: leaf-atlas.webp 의 칸 (512 폭) → png
const leafPng = S.twig ? `textures/twig_${S.twig}.png` : `textures/leaves_${S.leafCell}.png`;
if (VAR) {} else if (S.twig) fs.copyFileSync(`refs/models/twigs/twig_${S.twig}.png`, path.join(OUT, leafPng));   // 실제 잎 크기 잔가지 카드 (scripts/seoul/twig-cards.py, ambientCG CC0)
else execFileSync('python', ['-I', '-c', `from PIL import Image; im=Image.open('public/textures/plants/leaf-atlas.webp').convert('RGBA'); im.crop((${S.leafCell}*512,0,${S.leafCell}*512+512,512)).save('${OUT}/${leafPng}'.replace('\\\\','/'))`]);
if (!VAR) for (const f of ['diff.jpg', 'nor.jpg']) fs.copyFileSync(`public/textures/pbr/${S.bark ?? 'japanese_zelkova_bark'}/${f}`, path.join(OUT, 'textures', `bark_${f}`));
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 900, height: 700 } });
p.on('console', (m) => { if (m.type() === 'error') console.log('page:', m.text()); });
await p.goto('http://localhost:5173/maplab/tree-gen.html'); await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
const r = await p.evaluate(({ o, u }) => window.gen(o, u), { o: S.ez, u: `/plant-models/${sp}/${leafPng}` });
await b.close();
fs.writeFileSync(path.join('refs', 'models', `gen-${ASSET}.jpg`), Buffer.from(r.preview.split(',')[1], 'base64'));
console.log(sp, 'size', r.size.map((v) => v.toFixed(1)).join('x'), 'branch tris', r.branches.tris, 'leaf tris', r.leaves.tris);
if (PREVIEW) process.exit(0);
const dec = (s, T) => { const bb = Buffer.from(s, 'base64'); return new T(bb.buffer.slice(bb.byteOffset, bb.byteOffset + bb.length)); };
const parts = ['branches', 'leaves'].map((name) => ({ name, P: dec(r[name].pos, Float32Array), N: dec(r[name].nor, Float32Array), U: dec(r[name].uv, Float32Array), I: dec(r[name].idx, Uint32Array) }));
// 높이를 종 기본 높이(m)로 (지도에서 나무마다 다시 맞춤), 바닥 y = 0
let y0 = 1e9, y1 = -1e9; for (const q of parts) for (let i = 1; i < q.P.length; i += 3) { y0 = Math.min(y0, q.P[i]); y1 = Math.max(y1, q.P[i]); }
const k = S.height / (y1 - y0); for (const q of parts) for (let i = 0; i < q.P.length; i += 3) { q.P[i] *= k; q.P[i + 1] = (q.P[i + 1] - y0) * k; q.P[i + 2] *= k; }
const bark = parts[0]; for (let i = 0; i < bark.U.length; i += 2) { bark.U[i] *= S.barkU ?? 1; bark.U[i + 1] *= S.barkV ?? 4; }
let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const q of parts) for (let i = 0; i < q.P.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], q.P[i + c]); mx[c] = Math.max(mx[c], q.P[i + c]); }
// LOD: 잎은 사각형(삼각형 2개) 단위로 남김 + 남긴 잎을 키움, 가지는 그대로 (ez-tree 가 이미 가벼움)
let rs = 7; const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
function lodOf(keep) {
  return parts.map((q) => {
    if (q.name === 'branches' || keep >= 1) return { ...q, I: q.I };
    const P = new Float32Array(q.P), tri = [], s = Math.min(1 / Math.sqrt(keep), 1.5);   /* 2026-12-10 조정자 p2: 30–60 m 수관이 비쳐 보임 → 남긴 잎 넓이가 전체 덮임을 메우게 (1.25 는 70 % 만) */   /* 2026-12-09: 1.7× 키운 카드가 잎을 크게 보이게 함 → 1.25 까지 */
    for (let t = 0; t < q.I.length; t += 6) { if (rnd() >= keep) continue; tri.push(...q.I.slice(t, t + 6));
      const vs = [...new Set(q.I.slice(t, t + 6))]; const c = [0, 0, 0]; for (const v of vs) for (let a = 0; a < 3; a++) c[a] += q.P[v * 3 + a] / vs.length;
      for (const v of vs) for (let a = 0; a < 3; a++) P[v * 3 + a] = c[a] + (q.P[v * 3 + a] - c[a]) * s; }
    return { ...q, P, I: new Uint32Array(tri) };
  });
}
const TEX = { branches: { map: TP + 'textures/bark_diff.jpg', normalMap: TP + 'textures/bark_nor.jpg' }, leaves: { map: TP + leafPng } };
const lods = [];
for (const [file, keep] of [['lod0.bin', 1], ['lod1.bin', S.lod1Keep ?? 0.6], ['bake.bin', 1]]) {
  const chunks = [], meta = []; let off = 0;
  const push = (a) => { const bb = Buffer.from(a.buffer, a.byteOffset, a.byteLength); const pad = (4 - (bb.length % 4)) % 4; chunks.push(bb, Buffer.alloc(pad)); const o = off; off += bb.length + pad; return o; };
  for (const q of lodOf(keep)) {
    const nv = q.P.length / 3, map = new Int32Array(nv).fill(-1); let n = 0; const idx = new Uint32Array(q.I.length);
    for (let j = 0; j < q.I.length; j++) { let m = map[q.I[j]]; if (m < 0) m = map[q.I[j]] = n++; idx[j] = m; }
    const pos = new Float32Array(n * 3), nor = new Int8Array(n * 3), uv = new Float32Array(n * 2);
    for (let v = 0; v < nv; v++) { const m = map[v]; if (m < 0) continue; for (let a = 0; a < 3; a++) { pos[m * 3 + a] = q.P[v * 3 + a]; nor[m * 3 + a] = Math.round(Math.max(-1, Math.min(1, q.N[v * 3 + a])) * 127); } uv[m * 2] = q.U[v * 2]; uv[m * 2 + 1] = q.U[v * 2 + 1]; }
    const ii = n < 65536 ? new Uint16Array(idx) : idx;
    meta.push({ name: q.name, alpha: q.name === 'leaves' ? 'MASK' : 'OPAQUE', tex: TEX[q.name], n, tris: idx.length / 3, pos: push(pos), nor: push(nor), uv: push(uv), idx: push(ii), idx32: ii instanceof Uint32Array });
  }
  fs.writeFileSync(path.join(OUT, file), Buffer.concat(chunks)); lods.push({ file, parts: meta, tris: meta.reduce((a, m) => a + m.tris, 0), bytes: off });
}
const bake = lods.pop();
fs.writeFileSync(path.join(OUT, 'tree.json'), JSON.stringify({ asset: ASSET, variantOf: VAR ? sp : undefined, seed: S.ez.seed, species: S.name, source: `ez-tree (MIT, D. Greenheck) geometry, params scripts/seoul/tree-species.json; bark Poly Haven ${S.bark ?? 'japanese_zelkova_bark'} (CC0); leaves ambientCG LeafSet (CC0) via leaf-atlas.webp`, min: mn, max: mx, leafTint: S.leafTint ?? [1, 1, 1], barkShade: S.barkShade ?? 1, crownBase: S.crownBase, lods, bake }, null, 1));
fs.writeFileSync(path.join(OUT, 'LICENSE.txt'), `Geometry generated with ez-tree (MIT License, (c) Daniel Greenheck, https://github.com/dgreenheck/ez-tree) — params in scripts/seoul/tree-species.json.\nBark: Poly Haven "${S.bark ?? 'japanese_zelkova_bark'}" — CC0. Leaves: ${S.leafCell === 2 ? 'Poly Haven pine_tree_01 twig (CC0)' : 'ambientCG LeafSet024/029 — CC0 (re-arranged by scripts/seoul/leaf-atlas.py)'}.\n`);
console.log('lods', lods.map((l) => `${l.tris} tris ${(l.bytes / 1e6).toFixed(1)}MB`).join(' | '), 'size', mx.map((v, c) => (v - mn[c]).toFixed(1)).join('x'));
