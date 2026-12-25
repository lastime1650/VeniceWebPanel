// vite 의존성 예열 (render-core 2026-12-14, P1-2 관문 3차 실패 원인): three 판을 바꾸면 잠금 파일 해시가 달라 vite 가 묶음 캐시를 버리고,
//  maplab 이 처음 읽는 three/webgpu·three/tsl·TRAA·변환기 등을 페이지가 요청할 때 새로 찾아 다시 묶음 → 그동안 옛 묶음 요청은 504 +
//  HMR 로 새로고침을 시킴. 검사 페이지(openLab)는 다른 세션 보호로 HMR 웹소켓을 막아 새로고침을 못 받아 영원히 안 뜸.
//  → 잠금 안에서 웹소켓을 막지 않은 페이지로 관문이 쓰는 모든 쪽을 차례로 열어 다시 묶음이 멈출 때까지 기다림. 끝에 _metadata 의 three 항목을 적음.
//  node scripts/render/core-vite-warm.mjs   (렌더 잠금: 스스로 잡거나 render-lock run 에서 물려받음)
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from './render-lock.mjs';
import { guardBrowser } from './lab-load.mjs';
const META = 'node_modules/.vite/deps/_metadata.json';
const depsN = () => { try { return Object.keys(JSON.parse(fs.readFileSync(META, 'utf8')).optimized || {}).length; } catch { return -1; } };
const PAGES = [
  ['maplab-webgl', 'http://localhost:5173/maplab/?light=replica&photoreal=1&weather=clear&flare=1&at=37.4842,127.0345', 'lab'],
  ['maplab-layers', 'http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at=37.4842,127.0345&struct=data&roads=hd&street=data&veg=data&signs=1&ground=3d', 'lab'],
  ['maplab-webgpu', 'http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at=37.4842,127.0345&renderer=webgpu', 'lab'],
  ['vrm-stage', 'http://localhost:5173/scripts/render/core-vrm-stage.html', 'stage'],
];
await acquireRenderLock('core-vite-warm');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU'] });
guardBrowser(b);
const rep = [];
try {
  for (const [name, url, kind] of PAGES) {
    const p = await b.newPage({ viewport: { width: 960, height: 540 } });   // 웹소켓 막지 않음: vite 가 다시 묶고 새로고침시키게
    let reloads = 0, s504 = 0; const errs = [];
    p.on('framenavigated', (f) => { if (f === p.mainFrame()) reloads++; });
    p.on('response', (r) => { if (r.status() === 504) s504++; });
    p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    const t0 = Date.now(), d0 = depsN();
    await p.goto(url, { waitUntil: 'load', timeout: 180000 }).catch(() => {});
    let ok = false;
    while (Date.now() - t0 < 360000) {
      ok = await p.evaluate((kind) => kind === 'lab' ? !!(window.__lab && window.__lab.world) : !!window.__step, kind).catch(() => false);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    // 다시 묶음이 조용해질 때까지 조금 더 (늦게 읽는 동적 가져오기)
    let still = 0, last = depsN(); for (let i = 0; i < 20 && still < 5; i++) { await new Promise((r) => setTimeout(r, 2000)); const k = depsN(); still = k === last ? still + 1 : 0; last = k; }
    rep.push({ name, ok, secs: Math.round((Date.now() - t0) / 1000), reloads: reloads - 1, s504, depsBefore: d0, depsAfter: depsN(), errors: errs.slice(0, 3) });
    console.log('warm', JSON.stringify(rep.at(-1)));
    await p.close();
  }
} finally { await b.close(); }
const three = (() => { try { return Object.keys(JSON.parse(fs.readFileSync(META, 'utf8')).optimized || {}).filter((k) => k.startsWith('three')); } catch { return []; } })();
console.log('deps three*', three.length, three.join(', '));
fs.mkdirSync('refs/rendering/smoke', { recursive: true });
fs.writeFileSync('refs/rendering/smoke/vite-warm.json', JSON.stringify({ at: new Date().toISOString(), pages: rep, three }, null, 1));
process.exit(rep.every((r) => r.ok) ? 0 : 1);
