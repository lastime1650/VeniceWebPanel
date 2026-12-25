// 로드뷰 지점 계획: maplab 지도를 위에서 수직으로 내려다보고, 구현할 구역(중심·반경) 안 찻길 가운데 선을 따라 ~35m 마다 지점
//  node scripts/seoul/rv-plan.mjs <구역이름> <lat> <lon> [반경m=120] [간격m=35]
//  결과: refs/roadview/<구역>/plan.json (지점 lat/lon/x/z, 그 길 방향) + plan.png (위에서 본 지도에 번호)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
const [area, lat, lon, rad = '120', gap = '35'] = process.argv.slice(2);
if (!area || lat == null || lon == null) { console.log('usage: rv-plan.mjs <area> <lat> <lon> [radiusM] [gapM]'); process.exit(1); }
const OUT = path.join('refs', 'roadview', area); fs.mkdirSync(OUT, { recursive: true });
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const toLatLon = (x, z) => ({ lat: 37.5025 - z / KZ, lon: 127.115 + x / KX });
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1200, height: 1200 } });
await p.goto('http://localhost:5173/maplab/', { waitUntil: 'load', timeout: 150000 });
await p.waitForFunction(() => window.__lab?.world, null, { timeout: 150000 });
await p.evaluate(async () => { for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click(); const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change')); await new Promise((r) => setTimeout(r, 800)); });
const res = await p.evaluate(async ({ lat, lon, R, GAP }) => {
  const L = window.__lab, w = L.world, T = L.THREE;
  const c0 = L.toLocal(lat, lon);
  const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
  L.walker.visible = false; window.__labHold = true; L.walker.position.set(c0.x, 0, c0.z);
  for (let k = 0; k < 320; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 25 && sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
  const CAR = /^(trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$/;
  const pts = [];
  const seen = new Set();
  for (const st of w.states.values()) for (const r of st.raw?.r || []) {
    const [kind, wd, f, , name] = r;
    if (!CAR.test(kind) || wd < 6) continue;
    const key = f.join(','); if (seen.has(key)) continue; seen.add(key);
    let acc = 0, next = 0;
    for (let i = 0; i + 3 < f.length; i += 2) {
      const L2 = Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]); if (L2 < 1e-3) continue;
      while (next <= acc + L2) {
        const t = (next - acc) / L2, x = f[i] + (f[i + 2] - f[i]) * t, z = f[i + 1] + (f[i + 3] - f[i + 1]) * t;
        if (Math.hypot(x - c0.x, z - c0.z) <= R) pts.push({ x, z, dx: (f[i + 2] - f[i]) / L2, dz: (f[i + 3] - f[i + 1]) / L2, road: name || kind, w: wd });
        next += GAP;
      }
      acc += L2;
    }
  }
  // 가까운 지점끼리 합침 (중앙분리 양쪽 차로·겹친 조각) — 넓은 길 우선
  pts.sort((a, b) => b.w - a.w);
  const keep = [];
  for (const q of pts) if (!keep.some((k) => Math.hypot(k.x - q.x, k.z - q.z) < GAP * 0.6)) keep.push(q);
  // 위에서 수직으로
  const gy = w.groundAt(c0.x, c0.z);
  L.camera.fov = 50; L.camera.updateProjectionMatrix();
  L.camera.position.set(c0.x, gy + R * 2.35, c0.z + 0.01);
  L.controls.target.set(c0.x, gy, c0.z); L.controls.update();
  L.scene.fog = null;
  await new Promise((r) => setTimeout(r, 2500));
  L.camera.updateMatrixWorld();
  const scr = keep.map((q) => { const v = new T.Vector3(q.x, w.groundAt(q.x, q.z), q.z).project(L.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; });
  return { c0, keep, scr };
}, { lat: +lat, lon: +lon, R: +rad, GAP: +gap });
await p.screenshot({ path: path.join(OUT, 'plan-map.png') });
await b.close();
// 순서: 중심에서 가까운 것부터
const order = res.keep.map((q, i) => ({ ...q, s: res.scr[i] })).sort((a, b) => Math.hypot(a.x - res.c0.x, a.z - res.c0.z) - Math.hypot(b.x - res.c0.x, b.z - res.c0.z));
const plan = order.map((q, i) => ({ n: i + 1, ...toLatLon(q.x, q.z), x: +q.x.toFixed(1), z: +q.z.toFixed(1), roadBearing: +((Math.atan2(q.dx, -q.dz) * 180) / Math.PI + 360).toFixed(0) % 360, road: q.road, screen: q.s.map((v) => Math.round(v)) }));
fs.writeFileSync(path.join(OUT, 'plan.json'), JSON.stringify({ area, center: { lat: +lat, lon: +lon }, radius: +rad, gap: +gap, points: plan }, null, 1));
console.log(`${plan.length} points → ${OUT}/plan.json`);
