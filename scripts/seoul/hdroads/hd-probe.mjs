// HD 도로 층 탐침 (hdroads 세션): roads=hd 페이지에서 지점마다 아래로 광선 → 맞은 메시 전부 (이름·재질·부모·땅 위 높이)
//  node scripts/seoul/hdroads/hd-probe.mjs <probe.json> <out.json>
//  probe.json = { "walker": [x, z], "points": [[x, z, "메모"], …], "roads": "hd" }
//  렌더 잠금 (한 번에 하나), 빈 RAM 6 GB 기다림, vite HMR 막음 (openLab, flare=0)
import fs from 'node:fs';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, watchRequests, guardBrowser } from '../../render/lab-load.mjs';

const [probeFile, outFile] = process.argv.slice(2);
const cfg = JSON.parse(fs.readFileSync(probeFile, 'utf8'));
await acquireRenderLock('hd-probe');
{
  const { execFileSync } = await import('node:child_process');
  const free = () => +execFileSync('powershell', ['-NoProfile', '-Command', '[math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB,2)'], { encoding: 'utf8' }).trim();
  for (let k = 0; k < 120 && free() < 6; k++) { if (k % 6 === 0) console.log('waiting for RAM, free GB', free()); await new Promise((r) => setTimeout(r, 10000)); }
}
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const p = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage();
const pending = watchRequests(p);
p.on('console', (m) => { if (m.type() === 'error') console.log('page error:', m.text().slice(0, 200)); });
await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&roads=${cfg.roads || 'hd'}`, { tag: 'hd-probe', pendingFn: pending });
for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!window.__lab?.world).catch(() => false)) break; await p.waitForTimeout(1000); }
const res = await p.evaluate(async (c) => {
  const L = window.__lab, w = L.world, T = L.THREE;
  window.__labHold = true;
  L.walker.position.set(c.walker[0], w.groundAt(c.walker[0], c.walker[1]), c.walker[1]);
  for (let k = 0; k < 600; k++) { const sts = [...w.states.values()]; if (sts.length >= 9 && sts.every((s) => !s.loading) && !w.buildQueue.length && !(w.detailQueue || []).length) break; await new Promise((r) => setTimeout(r, 250)); }
  if (w.hd) for (let k = 0; k < 240; k++) { const st = w.hd.stats(); await new Promise((r) => setTimeout(r, 250)); if (w.hd.stats().cells === st.cells && st.cells > 0 && k > 8) break; }
  await new Promise((r) => setTimeout(r, 2000));
  const ms = []; L.scene.traverse((o) => { if (o.isMesh && o.visible && !o.isSprite) ms.push(o); });
  const chain = (o) => { const a = []; for (let q = o; q && a.length < 5; q = q.parent) a.push(q.name || q.type); return a.join('<'); };
  const out = [];
  for (const [x, z, note] of c.points) {
    const g0 = w.groundAt(x, z), rc = new T.Raycaster(new T.Vector3(x, g0 + 30, z), new T.Vector3(0, -1, 0), 0, 40);
    const hits = rc.intersectObjects(ms, false).slice(0, 12).map((h) => {
      const m = Array.isArray(h.object.material) ? h.object.material[0] : h.object.material;
      return { dy: +(h.point.y - g0).toFixed(3), obj: chain(h.object), mat: (m && (m.name || m.type)) || '', ro: h.object.renderOrder, poff: m && m.polygonOffset ? [m.polygonOffsetFactor, m.polygonOffsetUnits] : null, dt: m ? m.depthTest : null };
    });
    // 칸 거리장 (합친 것 / HD 만): 찻길 < 0, 보도 0..3.4
    const st = [...w.states.values()].find((q) => x >= q.i * 200 && x < q.i * 200 + 200 && z >= q.j * 200 && z < q.j * 200 + 200);
    const fs = (f) => { if (!f) return null; const step = 200 / 200, i = Math.round((x - f.x0) / step), j = Math.round((z - f.z0) / step); return i >= 0 && j >= 0 && i < 201 && j < 201 ? +f.d[j * 201 + i].toFixed(2) : null; };
    out.push({ x, z, note, g0: +g0.toFixed(3), field: st ? fs(st.field) : null, hd: st ? fs(st.hdField) : null, hits });
  }
  // 거리장 덤프: c.dump = [cx, cz, half] → 그 창의 1 m 격자 값 (합친 것 / HD 만), 칸은 f.x0..x0+200 로 찾음
  let dump = null;
  if (c.dump) {
    const [dx, dz, hh] = c.dump, sts = [...w.states.values()];
    const at = (key, x, z, arr = 'd') => { for (const q of sts) { const f = q[key]; if (!f || !f[arr]) continue; const i = Math.round(x - f.x0), j = Math.round(z - f.z0); if (i >= 0 && j >= 0 && i < 201 && j < 201) return +f[arr][j * 201 + i].toFixed(2); } return null; };
    dump = { x0: Math.round(dx - hh), z0: Math.round(dz - hh), n: 2 * hh + 1, field: [], hd: [], w: [], keys: Object.keys(sts[0] || {}) };
    for (let j = 0; j <= 2 * hh; j++) for (let i = 0; i <= 2 * hh; i++) { const x = dump.x0 + i, z = dump.z0 + j; dump.field.push(at('field', x, z)); dump.hd.push(at('hdField', x, z)); dump.w.push(at('hdField', x, z, 'w')); }
  }
  return { hd: w.hd ? w.hd.stats() : null, out, dump };
}, cfg);
fs.writeFileSync(outFile, JSON.stringify(res, null, 1));
console.log('probe done', res.out.length, 'points');
await b.close();
process.exit(0);
