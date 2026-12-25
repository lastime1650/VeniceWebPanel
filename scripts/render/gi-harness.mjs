// GI 독립 시험 (B4): 번들(esbuild) + 작은 정적 서버 + 헤드리스 Edge(WebGPU) — render-lock 기본 줄, 한 번에 하나
//  node scripts/render/gi-harness.mjs [scene:sky ...]   (기본 furnace:uniform canyon:overcast overpass:overcast eaves:overcast closedbox:uniform)
//  three: node_modules/three 가 r187 이상이면 그것, 아니면 THREE187 (render-core 가 받아 둔 r187 을 이 세션 scratch 로 복사한 것)
//  결과: docs/rendering/baselines/reference/synthetic/engine/<scene>-<sky>.{npy,png,json} + gi-metrics 비교 (Cycles b0)
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from './render-lock.mjs';

const SCRATCH = process.env.GI_SCRATCH || 'C:/Users/Administrator/AppData/Local/Temp/claude/s/649728969286/scratchpad';
const nmThree = JSON.parse(fs.readFileSync('node_modules/three/package.json', 'utf8')).version;
const THREE_DIR = +nmThree.split('.')[1] >= 187 ? path.resolve('node_modules/three') : path.join(SCRATCH, 'three187', 'package');
const SYN = path.resolve('docs/rendering/baselines/reference/synthetic');
const REF = path.resolve('docs/rendering/baselines/reference');
const OUT = path.join(SYN, 'engine');
const BUNDLE = path.join(SCRATCH, 'gi-harness', 'bundle.js');
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(path.dirname(BUNDLE), { recursive: true });
const specs = (process.argv.slice(2).length ? process.argv.slice(2) : ['furnace:uniform', 'canyon:overcast', 'overpass:overcast', 'eaves:overcast', 'closedbox:uniform', 'canyon:overcast:ddgi', 'overpass:overcast:ddgi']).map((s) => { const [scene, sky, mode] = s.split(':'); return { scene, sky, ddgi: mode === 'ddgi' || mode === 'refl', refl: mode === 'refl' }; });

// 1) 번들
// (번들은 잠금을 잡은 뒤 — 기다리는 동안 고친 코드가 들어가게)
// 2) 서버
const types = { '.js': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.html': 'text/html' };
const html = `<!doctype html><meta charset="utf-8"><script type="importmap">${JSON.stringify({ imports: { three: '/three/build/three.webgpu.js', 'three/webgpu': '/three/build/three.webgpu.js', 'three/tsl': '/three/build/three.tsl.js', 'three/addons/': '/three/examples/jsm/', 'three/examples/jsm/': '/three/examples/jsm/' } })}</script><script type="module" src="/bundle.js"></script>`;
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  let f = null;
  if (u === '/' || u === '/index.html') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(html); }
  if (u === '/bundle.js') f = BUNDLE;
  else if (u.startsWith('/three/')) f = path.join(THREE_DIR, u.slice(7));
  else if (u.startsWith('/scenes/maplab/')) f = path.join(REF, 'maplab', u.slice(15));
  else if (u.startsWith('/scenes/')) f = path.join(SYN, u.slice(8));
  if (!f || !fs.existsSync(f) || ![REF, THREE_DIR, path.dirname(BUNDLE)].some((root) => path.resolve(f).startsWith(path.resolve(root)))) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const port = srv.address().port;
// 3) Edge
await acquireRenderLock('gi-harness');
await (await import('esbuild')).build({ entryPoints: ['scripts/render/gi-harness/entry.ts'], bundle: true, format: 'esm', outfile: BUNDLE, external: ['three', 'three/*'], logLevel: 'warning' });
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--enable-features=WebGPU'] });
const p = await b.newPage();
const logs = [];
p.on('console', (m) => logs.push(`[${m.type()}] ${m.text().slice(0, 400)}`));
p.on('pageerror', (e) => logs.push(`[pageerror] ${String(e).slice(0, 600)}`));
await p.goto(`http://127.0.0.1:${port}/`);
for (let i = 0; i < 60 && !(await p.evaluate(() => !!window.giReady).catch(() => false)); i++) await p.waitForTimeout(500);
const summary = [];
for (const s of specs) {
  const tag = `${s.scene.replace('maplab/', 'maplab-')}-${s.sky}${s.refl ? '-refl' : s.ddgi ? '-ddgi' : ''}${process.env.GI_TAG ?? ''}`;
  try {
    const r = await p.evaluate((o) => window.runGI(o), { scene: s.scene, sky: s.sky, ddgi: s.ddgi, refl: s.refl, rays: +(process.env.GI_RAYS || 128), ddgiRounds: process.env.GI_DDGI_ROUNDS ? +process.env.GI_DDGI_ROUNDS : undefined, ddgiPacked: process.env.GI_DDGI_PACKED !== '0', ddgiGrid: process.env.GI_DDGI_GRID ? process.env.GI_DDGI_GRID.split('x').map(Number) : undefined, ddgiCascades: process.env.GI_DDGI_CASC ? +process.env.GI_DDGI_CASC : undefined, level: process.env.GI_LEVEL ? +process.env.GI_LEVEL : undefined, res: process.env.GI_RES ? process.env.GI_RES.split('x').map(Number) : undefined, costFrames: process.env.GI_COST ? +process.env.GI_COST : undefined, noGI: process.env.GI_NOGI === '1', overdraw: process.env.GI_OVERDRAW === '1', resolve: process.env.GI_RESOLVE === '1', resolveScale: process.env.GI_RESOLVE_SCALE ? +process.env.GI_RESOLVE_SCALE : undefined });
    const buf = Buffer.from(r.b64, 'base64');
    // npy (float32 H×W×3)
    const hdr = `{'descr': '<f4', 'fortran_order': False, 'shape': (${r.h}, ${r.w}, 3), }`;
    const pad = 64 - ((10 + hdr.length + 1) % 64);
    const head = Buffer.concat([Buffer.from([0x93]), Buffer.from('NUMPY'), Buffer.from([1, 0]), Buffer.alloc(2), Buffer.from(hdr + ' '.repeat(pad) + '\n')]);
    head.writeUInt16LE(head.length - 10, 8);
    fs.writeFileSync(path.join(OUT, `${tag}.npy`), Buffer.concat([head, buf]));
    delete r.b64;
    fs.writeFileSync(path.join(OUT, `${tag}.json`), JSON.stringify(r, null, 1));
    console.log(tag, JSON.stringify(r.timings), r.log.join(' | '));
    summary.push({ tag, ...r.timings });
  } catch (e) { const lg = await p.evaluate(() => window.__giLog?.join(' | ')).catch(() => ''); console.log('ERR', tag, String(e).slice(0, 1500), '\n  log:', lg); summary.push({ tag, error: String(e).slice(0, 800) }); }
}
fs.writeFileSync(path.join(OUT, 'console.txt'), logs.join('\n'));
await b.close(); srv.close();
console.log(JSON.stringify(summary));
