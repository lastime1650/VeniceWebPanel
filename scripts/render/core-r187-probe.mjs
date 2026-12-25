// r187 maplab 이 뜨는지 별도 사본(scratch r187site, vite 5199)에서 확인 (오케스트레이터 2026-12-14: 관문 전에 원인 먼저).
//  1) HMR 막은 페이지 (관문 openLab 과 같음): 콘솔 첫 오류, 실패한 모듈 요청 (4xx/5xx), 90 s 안에 __lab.world 가 생기는지
//  2) HMR 연 페이지: 같은 것 + 새로고침 수 3) 다시 HMR 막고 한 번 더 (다시 묶음 뒤 뜨는지)
//  node scripts/render/core-r187-probe.mjs [port=5199] [query]   (렌더 잠금, 짧게)
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from './render-lock.mjs';
import { guardBrowser } from './lab-load.mjs';
const port = process.argv[2] || '5199';
const q = process.argv[3] || 'light=replica&photoreal=1&weather=overcast&flare=0&at=37.4842,127.0345';
await acquireRenderLock('core-r187-probe');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] });
guardBrowser(b);
const out = [];
try {
  for (const [name, blockWs, wait] of [['blocked', true, 90000], ['hmr', false, 300000], ['blocked-again', true, 120000]]) {
    const p = await b.newPage({ viewport: { width: 800, height: 500 } });
    if (blockWs) await p.routeWebSocket(/.*/, () => {});
    const r = { name, console: [], pageErrors: [], failed: [], navs: 0 };
    p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && r.console.length < 12) r.console.push(m.type() + ': ' + m.text().slice(0, 400)); });
    p.on('pageerror', (e) => r.pageErrors.push(String(e).slice(0, 600)));
    p.on('response', (x) => { if (x.status() >= 400 && r.failed.length < 20) r.failed.push(x.status() + ' ' + x.url().replace(/^https?:\/\/[^/]+/, '').slice(0, 160)); });
    p.on('framenavigated', (f) => { if (f === p.mainFrame()) r.navs++; });
    const t0 = Date.now();
    await p.goto(`http://127.0.0.1:${port}/maplab/?${q}`, { waitUntil: 'load', timeout: 180000 }).catch((e) => r.pageErrors.push('goto ' + String(e).slice(0, 200)));
    let ok = false;
    while (Date.now() - t0 < wait) { ok = await p.evaluate(() => !!(window.__lab && window.__lab.world)).catch(() => false); if (ok) break; await new Promise((x) => setTimeout(x, 1500)); }
    r.ok = ok; r.secs = Math.round((Date.now() - t0) / 1000);
    r.three = await p.evaluate(() => window.__lab?.THREE?.REVISION ?? null).catch(() => null);
    out.push(r); console.log(JSON.stringify(r));
    await p.close();
  }
} finally { await b.close(); }
fs.mkdirSync('refs/rendering/smoke', { recursive: true });
fs.writeFileSync('refs/rendering/smoke/r187-probe.json', JSON.stringify(out, null, 1));
