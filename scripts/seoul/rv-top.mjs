// 지도를 바로 위에서 (거의 정사영) 찍고 10m 격자·지도 좌표·거리뷰 지점·spec 물체를 겹쳐 그림 — 자리 읽기용
//  node scripts/seoul/rv-top.mjs <구역> <x0> <z0> <x1> <z1> [out.jpg] [--grid 10]
//  결과 (기본): refs/roadview/<구역>/top-<x0>_<z0>.jpg
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const [area, ...rest] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const [x0, z0, x1, z1] = rest.slice(0, 4).map(Number);
const out = rest[4] || path.join('refs', 'roadview', area, `top-${Math.round(x0)}_${Math.round(z0)}.jpg`);
const GRID = +opt('grid', 10);
const cap = JSON.parse(fs.readFileSync(path.join('refs', 'roadview', area, 'captures.json'), 'utf8'));
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const pts = Object.values(cap).map((r) => ({ n: (r.points || [])[0] ?? r.id.slice(0, 3), x: (r.lon - 127.115) * KX, z: -(r.lat - 37.5025) * KZ }));
const W = 1400, Hh = Math.round((W * (z1 - z0)) / (x1 - x0));
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: W, height: Hh } });
await p.goto('http://localhost:5173/maplab/', { waitUntil: 'load', timeout: 150000 });
await p.waitForFunction(() => window.__lab?.world, null, { timeout: 150000 });
await p.evaluate(async () => { for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click(); const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change')); await new Promise((r) => setTimeout(r, 800)); });
await p.evaluate(async ({ x0, z0, x1, z1, GRID, pts }) => {
  const L = window.__lab, w = L.world, T = L.THREE;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
  L.walker.visible = false; window.__labHold = true; L.walker.position.set(cx, 0, cz); L.pano.enabled = false;
  for (let k = 0; k < 320; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 25 && sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
  for (const e of document.querySelectorAll('#panel, #credit')) e.style.display = 'none';
  const gy = w.groundAt(cx, cz);
  const fov = 8, hgt = ((z1 - z0) / 2) / Math.tan((fov / 2) * Math.PI / 180);
  L.camera.fov = fov; L.camera.far = hgt * 3; L.camera.updateProjectionMatrix();
  L.camera.position.set(cx, gy + hgt, cz + 0.001); L.camera.up.set(0, 0, -1);
  L.controls.target.set(cx, gy, cz); L.controls.update();
  await new Promise((r) => setTimeout(r, 2500));
  L.camera.updateMatrixWorld();
  const pr = (x, z) => { const v = new T.Vector3(x, gy, z).project(L.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; };
  const c = document.createElement('canvas'); c.width = innerWidth; c.height = innerHeight; c.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:99';
  document.body.appendChild(c); const g = c.getContext('2d');
  g.font = '11px monospace'; g.lineWidth = 1;
  for (let x = Math.ceil(x0 / GRID) * GRID; x <= x1; x += GRID) { const [a, b2] = [pr(x, z0), pr(x, z1)]; g.strokeStyle = x % 50 ? 'rgba(255,255,0,0.35)' : 'rgba(255,80,0,0.8)'; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b2[0], b2[1]); g.stroke(); g.fillStyle = 'yellow'; g.fillText(String(x), a[0] + 2, 12); }
  for (let z = Math.ceil(z0 / GRID) * GRID; z <= z1; z += GRID) { const [a, b2] = [pr(x0, z), pr(x1, z)]; g.strokeStyle = z % 50 ? 'rgba(255,255,0,0.35)' : 'rgba(255,80,0,0.8)'; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b2[0], b2[1]); g.stroke(); g.fillStyle = 'yellow'; g.fillText(String(z), 2, a[1] - 2); }
  g.font = 'bold 13px sans-serif';
  for (const q of pts) { const [sx, sy] = pr(q.x, q.z); g.fillStyle = 'red'; g.beginPath(); g.arc(sx, sy, 5, 0, 7); g.fill(); g.fillStyle = 'white'; g.fillText(String(q.n), sx + 6, sy - 6); }
}, { x0, z0, x1, z1, GRID, pts });
await p.screenshot({ path: out, type: 'jpeg', quality: 88 });
await b.close();
console.log(out);
