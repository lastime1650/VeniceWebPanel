// 새 경로 연기 시험 (render-core P1-3/P1-4): maplab 을 ?renderer=webgpu|webgl 로 열고 한 자리에서
//  콘솔·페이지 오류, 재질 이식 현황(ported/bridged/converted, 다리 실패 이유), 백엔드, 그리기 호출, GPU 시간, 자원 장부를 적고 화면을 찍음.
//  node scripts/render/core-smoke.mjs <out-dir> [--renderer webgpu] [--at lat,lon] [--pose x,y,z,tx,ty,tz] [--wait 20000] [--debug albedoCheck]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from './render-lock.mjs';
import { openLab, guardBrowser, watchRequests } from './lab-load.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const out = args[0]; if (!out || out.startsWith('--')) { console.error('usage: core-smoke.mjs <out-dir> [--renderer webgpu]'); process.exit(2); }
const kind = opt('renderer', 'webgpu');
const at = opt('at', '37.4842,127.0345');
const pose = opt('pose', '-7109.2,1.72,2023.5,-7117,1,1906').split(',').map(Number);
const weather = opt('weather', 'overcast');
const debug = opt('debug', '');
fs.mkdirSync(out, { recursive: true });
await acquireRenderLock('core-smoke-' + kind);
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--enable-webgpu-developer-features'] });
guardBrowser(b);
const rep = { kind, at, pose, weather, errors: [], console: [], warnings: [] };
try {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 760 } });
  const p = await ctx.newPage();
  const pending = watchRequests(p);
  p.on('pageerror', (e) => rep.errors.push(String(e).slice(0, 800)));
  p.on('console', (m) => { const t = m.text(); if (m.type() === 'error') rep.console.push(t.slice(0, 1200)); else if (m.type() === 'warning' && rep.warnings.length < 60) rep.warnings.push(t.slice(0, 400)); });
  const q = `light=replica&photoreal=1&weather=${weather}&flare=0&at=${at}` + (kind === 'webgpu' ? '&renderer=webgpu' : '') + (debug ? `&debugRender=${debug}` : '');
  const t0 = Date.now();
  await openLab(b, p, `http://localhost:5173/maplab/?${q}`, { tag: 'core-smoke', pendingFn: pending, timeout: 240000 });
  rep.openS = Math.round((Date.now() - t0) / 1000);
  await p.evaluate(([x, y, z, tx, ty, tz]) => {
    const L = window.__lab; const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
    window.__labHold = true; L.walker.visible = false; L.controls.maxPolarAngle = Math.PI; L.controls.enableDamping = false;
    document.querySelectorAll('body > *:not(canvas)').forEach((o) => { if (!/render-core/.test(o.textContent || '')) o.style.display = 'none'; });
    L.walker.position.set(x, L.world.groundAt(x, z), z); L.camera.position.set(x, y, z); L.controls.target.set(tx, ty, tz); L.controls.update();
  }, pose);
  await p.waitForTimeout(+opt('wait', 25000));
  rep.state = await p.evaluate(() => {
    const L = window.__lab, rc = window.__renderCore, r = L.renderer;
    return {
      rendererKind: L.rendererKind, three: L.THREE.REVISION,
      core: rc ? rc.stats() : null,
      ports: L.materialPorts ? L.materialPorts() : null,
      info: { render: { ...r.info.render }, memory: { ...r.info.memory } },
      chunks: L.world?.info?.chunks,
    };
  });
  await p.locator('canvas').first().screenshot({ path: path.join(out, `${kind}${debug ? '-' + debug : ''}.png`) });
} catch (e) { rep.fatal = String(e).slice(0, 1000); }
finally { fs.writeFileSync(path.join(out, `${kind}${debug ? '-' + debug : ''}.json`), JSON.stringify(rep, null, 1)); await b.close(); }
console.log(JSON.stringify({ errors: rep.errors.length, console: rep.console.length, fatal: rep.fatal, backend: rep.state?.core?.backend, ports: rep.state?.ports && { ported: rep.state.ports.ported, bridged: rep.state.ports.bridged, converted: rep.state.ports.converted, bridgeFailed: rep.state.ports.bridge?.failed } }));
