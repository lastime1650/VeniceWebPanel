// refs/materials/ktx/<set>/*.mix.ktx2 -> public/textures/pbr/<set>/ (atomic, KTX2 only; no JPG goes to public). materials session 2026-12-14
// RENDER_LANE=public node scripts/render/render-lock.mjs run -- node scripts/materials/publish-ktx.mjs [set...]
import fs from 'node:fs';
import path from 'node:path';
import { atomicCopy } from '../render/atomic-write.mjs';
const SRC = 'refs/materials/ktx', DST = 'public/textures/pbr', only = process.argv.slice(2);
let n = 0, b = 0;
for (const s of fs.readdirSync(SRC).filter((d) => !only.length || only.includes(d))) {
  const maps = ['diff', 'nor', 'rough', 'ao'].map((m) => path.join(SRC, s, m + '.mix.ktx2'));
  if (!maps.every((f) => fs.existsSync(f))) { console.log('skip (incomplete)', s); continue; }
  for (const f of maps) { atomicCopy(f, path.join(DST, s, path.basename(f))); n++; b += fs.statSync(f).size; }
}
console.log(`published ${n} files, ${(b / 1048576).toFixed(1)} MB`);
