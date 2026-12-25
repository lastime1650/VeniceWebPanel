// esbuild 로 gi-memory.ts 를 묶어 node 에서 돌림
import { buildSync } from 'esbuild';
import { execFileSync } from 'node:child_process';
const out = 'node_modules/.cache/gi-memory.mjs';
buildSync({ entryPoints: ['scripts/render/gi-memory.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', external: ['three', 'three/*'] });
execFileSync(process.execPath, [out], { stdio: 'inherit' });
