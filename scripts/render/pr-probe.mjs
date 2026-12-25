// 장면 빛 조사: 한 지점에서 빛 목록·해 그림자 범위·주변광 세기 — node scripts/render/pr-probe.mjs <panoId>
import { chromium } from 'playwright-core';
import fs from 'fs';
const id = process.argv[2]; const m = JSON.parse(fs.readFileSync(`refs/roadview/yangjae/${id}/meta.json`, 'utf8'));
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 800, height: 500 } });
await p.routeWebSocket(/.*/, () => {});
await p.goto('http://localhost:5173/maplab/?light=replica', { waitUntil: 'load', timeout: 150000 });
await p.waitForFunction(() => window.__lab?.world, null, { timeout: 150000 });
const r = await p.evaluate(async ({ lat, lon }) => {
  const L = window.__lab, w = L.world; const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change'));
  const c = L.toLocal(lat, lon); L.walker.position.set(c.x, 0, c.z); L.camera.position.set(c.x, 3, c.z); L.controls.target.set(c.x + 10, 3, c.z); L.controls.update();
  for (let k = 0; k < 200; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 25 && sts.every((q) => !q.loading) && !w.buildQueue.length) break; }
  await new Promise((r) => setTimeout(r, 2000));
  const out = [];
  L.scene.traverse((o) => { if (o.isLight) { const wp = new L.THREE.Vector3(); o.getWorldPosition(wp); out.push({ type: o.type, name: o.name, I: +o.intensity.toFixed(3), col: o.color.getHexString(), vis: o.visible, cast: o.castShadow, d: +Math.hypot(wp.x - c.x, wp.z - c.z).toFixed(1), y: +wp.y.toFixed(1),
    sh: o.shadow && o.castShadow ? { l: o.shadow.camera.left, r: o.shadow.camera.right, near: o.shadow.camera.near, far: o.shadow.camera.far, map: o.shadow.mapSize.x } : null }); } });
  const env = L.scene.environment ? 'env yes ' + (L.scene.environmentIntensity ?? 1) : 'no env';
  const floor = w.underFloorAt?.(c.x, c.z);
  return { out: out.slice(0, 40), n: out.length, env, floor, tone: L.renderer.toneMappingExposure };
}, { lat: m.lat, lon: m.lon });
console.log(JSON.stringify(r, null, 1));
await b.close();
