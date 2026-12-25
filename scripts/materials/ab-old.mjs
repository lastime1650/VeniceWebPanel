// Exact switch-off identity check support (materials session, orchestrator 2026-12-14):
//  `node scripts/materials/ab-old.mjs make|clean` writes/removes vite-servable copies of the pre-edit backups
//  (src/character/world/seoul/_matab/, src/character/render/_matab/) with relative imports shifted one folder down.
//  mat-shots.mjs --old routes the 4 live module URLs to `export * from '<copy>'`, so the page runs the old code.
import fs from 'node:fs';
import path from 'node:path';
export const OLD = process.env.MAT_AB === 'b2' ? [['src/character/world/seoul/landscapeMaterials.ts', 'backup/materials-20261214-2150/landscapeMaterials.ts']] : [
  ['src/character/render/realism.ts', 'backup/materials-20261214-2043/realism.ts'],
  ['src/character/world/seoul/roads.ts', 'backup/materials-20261214-2043/roads.ts'],
  ['src/character/world/seoul/seoulWorld.ts', 'backup/materials-20261214-2057/seoulWorld.ts'],
  ['src/character/world/seoul/hdRoads.ts', 'backup/materials-20261214-2057/hdRoads.ts'],
];
export const copyOf = (live) => path.posix.join(path.posix.dirname(live), '_matab', path.posix.basename(live));
const shift = (s) => s.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.\.?\/)/g, (m, a, q, d) => a + q + (d === './' ? '../' : '../../'));
if (process.argv[1]?.endsWith('ab-old.mjs')) {
  const cmd = process.argv[2];
  for (const [live, bak] of OLD) {
    const dst = copyOf(live);
    if (cmd === 'make') { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.writeFileSync(dst, '// @ts-nocheck\n' + shift(fs.readFileSync(bak, 'utf8'))); }
    else if (cmd === 'clean') { fs.rmSync(path.dirname(dst), { recursive: true, force: true }); }
  }
  console.log(cmd, 'ok');
}
