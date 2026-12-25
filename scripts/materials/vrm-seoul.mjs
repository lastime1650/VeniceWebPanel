// materials session: open scripts/materials/vrm-seoul.html (VRM call stage, seoul mode) under the render lock, print window.__res + screenshot.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from '../render/render-lock.mjs';
import { guardBrowser } from '../render/lab-load.mjs';
const out = 'refs/materials/shots/vrm-seoul'; fs.mkdirSync(out, { recursive: true });
await acquireRenderLock('materials-vrm-seoul');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
let res;
try {
  const p = await b.newPage({ viewport: { width: 720, height: 720 } });
  await p.routeWebSocket(/.*/, () => {});
  const http = []; p.on('response', (r) => { if (r.status() >= 400) http.push(`${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); });
  await p.goto('http://localhost:5173/scripts/materials/vrm-seoul.html', { waitUntil: 'load', timeout: 180000 });
  await p.waitForFunction(() => window.__res, null, { timeout: 400000 });
  res = await p.evaluate(() => window.__res); res.http = http;
  await p.locator('canvas').first().screenshot({ path: `${out}/seoul.png` });
} finally { await b.close(); }
fs.writeFileSync(`${out}/result.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res)); process.exit(0);
