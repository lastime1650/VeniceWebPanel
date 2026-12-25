// refs/materials/src/<set>/{diff,nor,rough,ao}.jpg -> refs/materials/ktx/<set>/<map>.mix.ktx2 (same options as tools/ktx/pbr-ktx2.mjs --profile=mix)
// node scripts/materials/ktx-sets.mjs [set...]   materials session 2026-12-14. Resumable (skips up-to-date).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), ROOT = path.resolve(HERE, '..', '..');
const { encodeToKTX2 } = await import(pathToFileURL(path.join(ROOT, 'tools/ktx/node_modules/ktx2-encoder/dist/node/index.js')).href).catch(async () => import(pathToFileURL(path.join(ROOT, 'tools/ktx/node_modules/ktx2-encoder/dist/index.mjs')).href));
const DEC = path.join(ROOT, 'tools/ktx/decode.py'), SRC = path.join(ROOT, 'refs/materials/src'), OUT = path.join(ROOT, 'refs/materials/ktx');
const imageDecoder = async (b) => { const o = execFileSync('python', ['-I', DEC], { input: Buffer.from(b), maxBuffer: 1 << 30 }); const w = o.readUInt32LE(0), h = o.readUInt32LE(4); return { width: w, height: h, data: new Uint8Array(o.buffer, o.byteOffset + 8, w * h * 4) }; };
const RDO = { enableRDO: true, rdoQualityLevel: 1.5 };
const opts = (kind) => { const base = { needSupercompression: true, generateMipmap: true, isYFlip: true, isPerceptual: kind === 'srgb', isNormalMap: kind === 'normal', enableDebug: false, imageDecoder };
  return kind === 'linear' ? { ...base, isUASTC: false, qualityLevel: 160, compressionLevel: 2, needSupercompression: false } : { ...base, isUASTC: true, ...RDO }; };
const only = process.argv.slice(2);
for (const s of fs.readdirSync(SRC).filter((d) => !only.length || only.includes(d))) {
  fs.mkdirSync(path.join(OUT, s), { recursive: true });
  for (const m of ['diff', 'nor', 'rough', 'ao']) {
    const src = path.join(SRC, s, m + '.jpg'), dst = path.join(OUT, s, m + '.mix.ktx2');
    if (fs.existsSync(dst) && fs.statSync(dst).mtimeMs > fs.statSync(src).mtimeMs) continue;
    const kind = m === 'diff' ? 'srgb' : m === 'nor' ? 'normal' : 'linear', t = Date.now();
    const k = await encodeToKTX2(new Uint8Array(fs.readFileSync(src)), opts(kind));
    fs.writeFileSync(dst + '.tmp', k); fs.renameSync(dst + '.tmp', dst);
    console.log(`${s}/${m} ${(k.length / 1024).toFixed(0)}KB ${((Date.now() - t) / 1000).toFixed(1)}s`);
  }
}
console.log('done');
