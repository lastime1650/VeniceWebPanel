// 구운 빛 볼륨 공개 (render-core 2026-12-14): refs/bake/<area>/pub/ → public/bake/ 원자 복사. public 레인에서:
//  RENDER_LANE=public node scripts/render/render-lock.mjs run -- node scripts/render/core-bake-publish.mjs <area>
//  순서: 자료(.bin.gz) 먼저, 그것을 가리키는 .json 나중 (반 해상도 → 전체)
import fs from 'node:fs';
import path from 'node:path';
import { atomicCopy } from './atomic-write.mjs';
const area = process.argv[2]; if (!area) { console.error('usage: core-bake-publish.mjs <area>'); process.exit(2); }
const src = path.join('refs', 'bake', area, 'pub');
const files = [`${area}.half.vol.bin.gz`, `${area}.vol.bin.gz`, `${area}.half.vol.json`, `${area}.vol.json`];
for (const f of files) if (!fs.existsSync(path.join(src, f))) { console.error('missing', f); process.exit(3); }
for (const f of files) { atomicCopy(path.join(src, f), path.join('public', 'bake', f)); console.log('published', f, fs.statSync(path.join('public', 'bake', f)).size); }
