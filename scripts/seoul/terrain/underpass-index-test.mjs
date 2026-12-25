// esbuild 로 underpass-index-test.ts 를 묶어 node 에서 돌림 (terrain-core 2026-12-14)
import { buildSync } from 'esbuild';
import { execFileSync } from 'node:child_process';
const out = 'node_modules/.cache/underpass-index-test.mjs';
buildSync({ entryPoints: ['scripts/seoul/terrain/underpass-index-test.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' });
execFileSync(process.execPath, [out], { stdio: 'inherit' });
