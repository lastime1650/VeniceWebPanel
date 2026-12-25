// CC0 나무 모형(Poly Haven glTF) → 웹용 가벼운 LOD (잎 카드 솎기 + 가지·줄기 단순화)
//  node scripts/seoul/tree-lod.mjs <asset> [--keep 0.12,0.025] [--branch 60000,10000] [--trunk 20000,3000]
//  입력: refs/models/polyhaven/<asset>/<asset>_1k.gltf (이 PC만)   출력: public/plant-models/<asset>/lod<k>.bin + tree.json + 텍스처 (CC0)
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { MeshoptSimplifier } from 'meshoptimizer';
const args = process.argv.slice(2), asset = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1].split(',').map(Number) : d; };
const DENSE = opt('dense', [1.15])[0], TINT = opt('tint', [1, 1, 1]);   // TINT: 잎 색 배율 (사진에 맞춤, 실행·굽기 모두)   // 잎 카드 배율 (스캔 모형보다 빽빽한 서울 가로수 여름 수관 — 사진 1·8·12번)
const KEEP = opt('keep', [0.12, 0.04]), BR = opt('branch', [60000, 10000]), TR = opt('trunk', [20000, 3000]);
// 마지막에 굽기용 (잎 전부, 가지 덜 줄임) bake.bin 하나 더 — tree-bake.mjs 가 쓰고 지움
KEEP.push(1); BR.push(400000); TR.push(100000);
const SRC = path.join('refs/models/polyhaven', asset), OUT = path.join('public/plant-models', asset);
const g = JSON.parse(fs.readFileSync(path.join(SRC, `${asset}_1k.gltf`), 'utf8'));
const bins = g.buffers.map((b) => fs.readFileSync(path.join(SRC, b.uri)));
const CT = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function acc(i) { const a = g.accessors[i], v = g.bufferViews[a.bufferView], T = CT[a.componentType], n = NC[a.type];
  const b = bins[v.buffer], off = (v.byteOffset || 0) + (a.byteOffset || 0), stride = v.byteStride || n * T.BYTES_PER_ELEMENT;
  const out = new T(a.count * n); const dv = new DataView(b.buffer, b.byteOffset);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) { const o = off + k * stride + c * T.BYTES_PER_ELEMENT; out[k * n + c] = T === Float32Array ? dv.getFloat32(o, true) : T === Uint32Array ? dv.getUint32(o, true) : T === Uint16Array ? dv.getUint16(o, true) : dv.getUint8(o); }
  return out; }
// 노드 변환 (메시 노드에 rotation/scale 있으면 적용) — 여기 자산은 단위 변환뿐인지 확인
const meshNode = g.nodes.find((n) => n.mesh != null); if (meshNode.rotation || meshNode.scale || meshNode.matrix) console.log('node xform', JSON.stringify(meshNode));
await MeshoptSimplifier.ready;
fs.mkdirSync(OUT, { recursive: true });
const parts = [];
for (const p of g.meshes[meshNode.mesh].primitives) {
  const mat = g.materials[p.material], name = mat.name.replace(asset + '_', '').replace(asset, 'trunk');
  const P = acc(p.attributes.POSITION), N = acc(p.attributes.NORMAL), U = acc(p.attributes.TEXCOORD_0), I = new Uint32Array(acc(p.indices));
  const tex = {}; for (const [k, t] of [['map', mat.pbrMetallicRoughness?.baseColorTexture], ['normalMap', mat.normalTexture]]) if (t) tex[k] = g.images[g.textures[t.index].source].uri;
  parts.push({ name, P, N, U, I, tex, alpha: mat.alphaMode || 'OPAQUE' });
  console.log(name, 'v', P.length / 3, 't', I.length / 3, mat.alphaMode || '');
}
let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const q of parts) for (let i = 0; i < q.P.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], q.P[i + c]); mx[c] = Math.max(mx[c], q.P[i + c]); }
// 잎 덩이 = 이어진 삼각형 무리 (union-find)
function components(I, nv) { const par = new Int32Array(nv).map((_, i) => i); const f = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < I.length; t += 3) { const a = f(I[t]), b = f(I[t + 1]), c = f(I[t + 2]); par[b] = a; par[f(c)] = a; } return f; }
let rs = 12345; const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
const lods = [];
for (let L = 0; L < KEEP.length; L++) {
  const out = [];
  for (const q of parts) {
    const nv = q.P.length / 3; let I2, P2 = q.P;
    if (q.alpha !== 'OPAQUE') {
      const f = components(q.I, nv), keep = new Map(); rs = 12345 + L;
      const comp = new Int32Array(nv); for (let v = 0; v < nv; v++) comp[v] = f(v);
      const cen = new Map(); for (let v = 0; v < nv; v++) { const c = comp[v]; let e = cen.get(c); if (!e) cen.set(c, (e = [0, 0, 0, 0])); e[0] += q.P[v * 3]; e[1] += q.P[v * 3 + 1]; e[2] += q.P[v * 3 + 2]; e[3]++; }
      for (const c of cen.keys()) keep.set(c, rnd() < KEEP[L]);
      const s = Math.min(1 / Math.sqrt(KEEP[L]), 6) * DENSE; P2 = new Float32Array(q.P);   // 남긴 잎을 키워 덮는 넓이를 맞춤
      for (let v = 0; v < nv; v++) { const e = cen.get(comp[v]); for (let c = 0; c < 3; c++) { const m = e[c] / e[3]; P2[v * 3 + c] = m + (q.P[v * 3 + c] - m) * s; } }
      const tri = []; for (let t = 0; t < q.I.length; t += 3) if (keep.get(comp[q.I[t]])) tri.push(q.I[t], q.I[t + 1], q.I[t + 2]);
      I2 = new Uint32Array(tri); console.log(`lod${L} ${q.name}: comps ${cen.size}, kept tris ${tri.length / 3}`);
    } else {
      const target = (q.name.includes('branch') ? BR : TR)[L] * 3;
      // 같은 자리 꼭짓점 붙이기 (UV·법선 이음매로 갈라진 점이 단순화를 막음)
      const h = new Map(), rep = new Uint32Array(nv);
      for (let v = 0; v < nv; v++) { const k = `${Math.round(q.P[v * 3] * 2000)},${Math.round(q.P[v * 3 + 1] * 2000)},${Math.round(q.P[v * 3 + 2] * 2000)}`; let r = h.get(k); if (r === undefined) { r = v; h.set(k, v); } rep[v] = r; }
      const Wl = [], seen = new Set();   // 앞뒤로 겹친 삼각형·찌그러진 삼각형 빼기 (양면 복제가 단순화를 막음)
      for (let k = 0; k < q.I.length; k += 3) { const a = rep[q.I[k]], b = rep[q.I[k + 1]], c = rep[q.I[k + 2]]; if (a === b || b === c || a === c) continue; const key = [a, b, c].sort((x, y) => x - y).join(','); if (seen.has(key)) continue; seen.add(key); Wl.push(a, b, c); }
      const W = new Uint32Array(Wl);
      // 격자 모음 단순화 (sloppy): 칸 크기를 찾아 목표 삼각형 수에 맞춤
      const cluster = (cell) => { const cm = new Map(), cv = new Uint32Array(nv); for (let v = 0; v < nv; v++) { const k = `${Math.floor(q.P[v * 3] / cell)},${Math.floor(q.P[v * 3 + 1] / cell)},${Math.floor(q.P[v * 3 + 2] / cell)}`; let r = cm.get(k); if (r === undefined) { r = v; cm.set(k, v); } cv[v] = r; }
        const o = [], sn = new Set(); for (let k = 0; k < W.length; k += 3) { const a = cv[W[k]], b = cv[W[k + 1]], c = cv[W[k + 2]]; if (a === b || b === c || a === c) continue; const key = [a, b, c].sort((x, y) => x - y).join(','); if (sn.has(key)) continue; sn.add(key); o.push(a, b, c); } return new Uint32Array(o); };
      let lo = 0.0005, hi = 0.5; I2 = W; for (let it = 0; it < 18; it++) { const mid = Math.sqrt(lo * hi), r = cluster(mid); if (r.length > target) lo = mid; else { hi = mid; I2 = r; } }
      console.log(`lod${L} ${q.name}: ${q.I.length / 3} → ${I2.length / 3}`);
    }
    // 쓰는 꼭짓점만 모아 다시 번호
    const map = new Int32Array(nv).fill(-1); let n = 0; const idx = new Uint32Array(I2.length);
    for (let k = 0; k < I2.length; k++) { let m = map[I2[k]]; if (m < 0) { m = map[I2[k]] = n++; } idx[k] = m; }
    const pos = new Float32Array(n * 3), nor = new Int8Array(n * 3), uv = new Float32Array(n * 2);
    for (let v = 0; v < nv; v++) { const m = map[v]; if (m < 0) continue; for (let c = 0; c < 3; c++) { pos[m * 3 + c] = P2[v * 3 + c]; nor[m * 3 + c] = Math.round(Math.max(-1, Math.min(1, q.N[v * 3 + c])) * 127); } uv[m * 2] = q.U[v * 2]; uv[m * 2 + 1] = q.U[v * 2 + 1]; }
    out.push({ name: q.name, pos, nor, uv, idx: n < 65536 ? new Uint16Array(idx) : idx, alpha: q.alpha, tex: q.tex });
  }
  // 한 파일: [pos f32][nor i8 (4 맞춤)][uv f32][idx] 부분마다, json 에 오프셋
  const chunks = [], meta = []; let off = 0;
  const push = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); const pad = (4 - (b.length % 4)) % 4; chunks.push(b, Buffer.alloc(pad)); const o = off; off += b.length + pad; return o; };
  for (const q of out) meta.push({ name: q.name, alpha: q.alpha, tex: q.tex, n: q.pos.length / 3, tris: q.idx.length / 3, pos: push(q.pos), nor: push(q.nor), uv: push(q.uv), idx: push(q.idx), idx32: q.idx instanceof Uint32Array });
  const file = L === KEEP.length - 1 ? 'bake.bin' : `lod${L}.bin`; fs.writeFileSync(path.join(OUT, file), Buffer.concat(chunks));
  lods.push({ file, parts: meta, tris: meta.reduce((a, m) => a + m.tris, 0), bytes: off });
}
fs.mkdirSync(path.join(OUT, 'textures'), { recursive: true });
for (const q of parts) for (const t of Object.values(q.tex)) fs.copyFileSync(path.join(SRC, t), path.join(OUT, t));
// 잎 텍스처: 1k glTF jpg 엔 알파가 없음 → tree-alpha.py 로 알파 png
for (const q of parts) if (q.alpha !== 'OPAQUE' && q.tex.map?.endsWith('.jpg')) { const png = q.tex.map.replace(/\.jpg$/, '.png');
  const al = path.join(SRC, q.tex.map.replace(/_diff_/, '_alpha_'));
  execFileSync('python', ['scripts/seoul/tree-alpha.py', path.join(OUT, q.tex.map), path.join(OUT, png), ...(fs.existsSync(al) ? [al] : [])], { stdio: 'inherit' }); fs.unlinkSync(path.join(OUT, q.tex.map));
  for (const l of lods) for (const m of l.parts) if (m.tex.map === q.tex.map) m.tex.map = png; q.tex.map = png; }
const bake = lods.pop(); fs.writeFileSync(path.join(OUT, 'tree.json'), JSON.stringify({ asset, source: `Poly Haven "${asset}" (CC0 1.0, https://polyhaven.com/a/${asset})`, min: mn, max: mx, leafTint: TINT, lods, bake }, null, 1));
fs.writeFileSync(path.join(OUT, 'LICENSE.txt'), `Derived from Poly Haven asset "${asset}" — CC0 1.0 Universal (public domain). https://polyhaven.com/a/${asset} — decimated/thinned by scripts/seoul/tree-lod.mjs\n`);
console.log('size', mx.map((v, c) => (v - mn[c]).toFixed(2)).join(' x '), 'lods', lods.map((l) => l.tris + ' tris ' + (l.bytes / 1e6).toFixed(1) + 'MB').join(' | '));
