// three.js 버전 올림 VRM 시험: bench/vrm-smoke.html 을 열어 결과(JSON)와 화면을 남김
//  node scripts/render/vrm-smoke.mjs <tag>  →  refs/render/r187/vrm-<tag>.png + 콘솔에 JSON
import fs from 'node:fs';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
const tag = process.argv[2] || 'now';
fs.mkdirSync('refs/render/r187', { recursive: true });
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 640, height: 640 } });
await p.routeWebSocket(/.*/, () => {});
const warn = []; p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') warn.push(m.type() + ': ' + m.text().slice(0, 200)); });
await p.goto('http://localhost:5173/bench/vrm-smoke.html', { waitUntil: 'load', timeout: 120000 });
await p.waitForFunction(() => window.__vrm, null, { timeout: 120000 });
const res = await p.evaluate(() => window.__vrm);
await p.screenshot({ path: `refs/render/r187/vrm-${tag}.png` });
console.log(JSON.stringify({ ...res, console: warn.filter((w) => !/X3595|gradient instruction/.test(w)).slice(0, 10) }));
await b.close();
