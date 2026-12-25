// DECAL=1: 카메라 앞 바닥·벽에 시험 자국 (decals.ts 확인)
// 시네마 누적 확인: 한 지점 한 방향, 누적 없음 vs 64장 — node scripts/render/pr-cinema.mjs <out-prefix> <panoId>
import { chromium } from 'playwright-core';
import fs from 'fs';
const out = process.argv[2];
const m = JSON.parse(fs.readFileSync('refs/roadview/yangjae/' + process.argv[3] + '/meta.json', 'utf8'));
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.routeWebSocket(/.*/, () => {});
p.on('console', (msg) => { if (msg.type() === 'error') console.log('page:', msg.text().slice(0, 200)); });
if (process.env.DECAL) await p.addInitScript(({ spec, demo }) => { window.__decalTest = true; window.__decalSpec = spec; window.__decalDemo = demo; }, { spec: process.env.DECAL.endsWith('.json') ? JSON.parse(fs.readFileSync(process.env.DECAL, 'utf8')) : [], demo: !!process.env.DEMO });
await p.goto('http://localhost:5173/maplab/?light=replica', { waitUntil: 'load', timeout: 150000 });
await p.waitForFunction(() => window.__lab?.world, null, { timeout: 150000 });
await p.evaluate(async ({ lat, lon, pan }) => {
  const mod = await import('/src/character/render/photoreal/index.ts');
  const L = window.__lab;
  for (const bt of document.querySelectorAll('button')) if (bt.textContent.trim() === '접기') bt.click();
  const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change'));
  await new Promise((r) => setTimeout(r, 800));
  const pr = new mod.Photoreal(L.renderer); pr.tier = 'high'; pr.setSize(innerWidth, innerHeight); await pr.loadArea('yangjae');
  L.photoreal = pr; let t = 0;
  L.pano.render = (scene, camera) => { t += 1 / 60; pr.render(scene, camera, t); return null; };
  const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
  L.walker.visible = false; window.__labHold = true; L.pano.enabled = false;
  for (const e of document.querySelectorAll('#panel, #credit')) e.style.display = 'none';
  const w = L.world, c = L.toLocal(lat, lon);
  L.walker.position.set(c.x, 0, c.z); L.camera.position.set(c.x, 3, c.z); L.controls.target.set(c.x + 10, 3, c.z); L.controls.update();
  for (let k = 0; k < 320; k++) { await new Promise((r) => setTimeout(r, 250)); const sts = [...w.states.values()]; if (sts.length >= 25 && sts.every((q) => !q.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; }
  const gy = (w.underFloorAt?.(c.x, c.z) ?? w.groundAt(c.x, c.z)) + 2.5, bb = pan * Math.PI / 180;
  L.camera.fov = 80; L.camera.updateProjectionMatrix(); L.camera.position.set(c.x, gy, c.z);
  L.controls.target.set(c.x + Math.sin(bb) * 50, gy, c.z - Math.cos(bb) * 50); L.controls.update();
  if (window.__decalTest) {
    const dm = await import('/src/character/render/photoreal/decals.ts');
    const lay = new dm.DecalLayer(); L.scene.add(lay.group);
    const camFloor = gy - 2.5; const floorAt = (x, z) => { const f = w.underFloorAt?.(x, z) ?? w.groundAt(x, z); return Math.hypot(x - c.x, z - c.z) < 25 && f > camFloor + 1.5 ? camFloor : f; };   // 경사로 안: 바닥 함수가 위 땅을 주면 카메라 발밑 높이
    const list = (window.__decalSpec || []).map((d) => { const nn = d.normal || [0, 1, 0]; const f = floorAt(d.x + nn[0] * 1.5, d.z + nn[2] * 1.5); const ya = typeof d.yAboveFloor === 'number' ? d.yAboveFloor : 4.7; return { ...d, y: f + ya }; });
    if (window.__decalDemo) {
      // 시험용 (지도에 놓지 않음): 카메라 앞 바닥에 종류마다 하나
      const fx = c.x + Math.sin(bb) * 7 + Math.cos(bb) * 3.5, fz = c.z - Math.cos(bb) * 7 + Math.sin(bb) * 3.5, fy = floorAt(fx, fz);
      const R = (u, v) => [fx + Math.cos(bb) * u + Math.sin(bb) * v, fz + Math.sin(bb) * u - Math.cos(bb) * v];
      list.push({ kind: 'crack', path: [R(-2, 0), R(-1.2, 0.4), R(-0.3, 0.2), R(0.6, 0.9)], width: 0.025, y: fy });
      list.push({ kind: 'crack_sealed', path: [R(1.2, -1.5), R(1.4, 0), R(1.3, 1.6)], width: 0.08, y: fy });
      list.push({ kind: 'pothole', poly: [R(-1, -1.6), R(-0.3, -1.9), R(0.2, -1.4), R(-0.2, -0.9), R(-0.9, -1.0)], y: fy });
      list.push({ kind: 'patch', poly: [R(-2.5, 2), R(-0.5, 2), R(-0.5, 3.2), R(-2.5, 3.2)], y: fy });
      list.push({ kind: 'alligator', x: R(1.5, 3)[0], z: R(1.5, 3)[1], w: 2, h: 1.4, rot: 0, y: fy });
    }
    const dbg = list.map((d) => { const x = d.x ?? (d.path || d.poly)[0][0], z = d.z ?? (d.path || d.poly)[0][1]; const rc = new L.THREE.Raycaster(new L.THREE.Vector3(x, d.y + 2, z), new L.THREE.Vector3(0, -1, 0)); rc.camera = L.camera; const ms = []; L.scene.traverseVisible((o) => { if (o.isMesh && !o.isInstancedMesh && !o.isBatchedMesh) ms.push(o); }); const h = rc.intersectObjects(ms, false)[0]; return d.kind + ':' + d.y.toFixed(2) + ':' + (h ? h.distance.toFixed(2) : 'miss'); });
    let made = -1, err = ''; try { made = lay.fromSpec(list, L.scene); } catch (e) { err = String(e).slice(0, 200); }
    window.__decalMade = made + '/' + list.length + ' ' + err + ' | ' + dbg.join(' ');
  }
  pr.parts.cinema = false; pr.snapExposure();
  await new Promise((r) => setTimeout(r, 3000));
}, { lat: m.lat, lon: m.lon, pan: process.env.PAN ? +process.env.PAN : m.shots[0].pan });
await p.screenshot({ path: out + '-c0.png' });
await p.evaluate(() => { window.__lab.photoreal.parts.cinema = true; });
const t0 = Date.now();
await p.waitForFunction(() => window.__lab.photoreal.cinemaFrames >= 64, null, { timeout: 120000 }).catch(() => console.log('timeout'));
console.log('decals', await p.evaluate(() => window.__decalMade)); console.log('frames', await p.evaluate(() => window.__lab.photoreal.cinemaFrames), 'ms', Date.now() - t0);
await p.screenshot({ path: out + '-c64.png' });
await b.close();
