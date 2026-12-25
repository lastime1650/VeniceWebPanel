// 양재 지하차도 ground=3d 밝음 진단 (render-core 2026-12-14, 오케스트레이터 배정). 같은 자리·같은 방향에서
//  ground 끔/켬 × 빛 볼륨 켬/끔(+ 3d 볼륨이 있으면 그것)을 찍고, 천장 띠(위 1/3)와 벽·바닥(아래 1/3)의 평균 밝기를 적음.
//  자리: terrain-core 주행 D-c10s1-L1 d=10 (x -7060.77, z 1962.27, 방위 252.8°, 노면 + 1.2 m, fov 55)
//  node scripts/render/core-tunnel-diag.mjs <tag>   (렌더 잠금, 15분 안)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from './render-lock.mjs';
import { openLab, guardBrowser, watchRequests } from './lab-load.mjs';
const tag = process.argv[2] || 'now';
// 땅 채널: --groundv core (미리보기) 또는 없음 (공개판). 결과 메타에 판을 적음 (오케스트레이터 2026-12-14)
const gvI = process.argv.indexOf('--groundv'); const GV = gvI > 0 ? process.argv[gvI + 1] : '';
const out = `refs/rendering/tunnel/${tag}`; fs.mkdirSync(out, { recursive: true });
const P = { x: -7060.77, z: 1962.27, bearing: 252.8, eye: 1.2, fov: 55, look: 12 };
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const at = `${(37.5025 - P.z / KZ).toFixed(7)},${(127.115 + P.x / KX).toFixed(7)}`;
await acquireRenderLock('core-tunnel-diag');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
const gIdx = path.join('public', GV ? `seoul-ground-${GV}` : 'seoul-ground', 'index.json');
const gB = fs.readFileSync(gIdx); const gJ = JSON.parse(gB.toString('utf8'));
const rep = { tag, pose: P, shots: {}, ground: { channel: GV || 'public', index: gIdx, version: gJ.version, builtAt: gJ.builtAt, baseHash: gJ.baseHash ?? null, md5: (await import('node:crypto')).createHash('md5').update(gB).digest('hex') } };
try {
  for (const g of ['off', 'on']) {
    const p = await b.newPage({ viewport: { width: 960, height: 540 } });
    const pending = watchRequests(p);
    const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
    await openLab(b, p, `http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at=${at}` + (g === 'on' ? '&ground=3d' : '&ground=flat') + (GV ? `&groundv=${GV}` : ''), { tag: 'core-tunnel-diag', pendingFn: pending, timeout: 240000 });
    const info = await p.evaluate(async (P) => {
      const L = window.__lab, w = L.world;
      for (let i = 0; i < 240 && !L.photoreal.instance; i++) await new Promise((r) => setTimeout(r, 500));
      const cam = document.getElementById('cam'); cam.value = 'orbit'; cam.dispatchEvent(new Event('change'));
      window.__labHold = true; L.walker.visible = false; L.controls.enableDamping = false; L.controls.maxPolarAngle = Math.PI;
      document.querySelectorAll('body > *:not(canvas)').forEach((o) => (o.style.display = 'none'));
      // 노면 = 아래로 쏜 첫 맞음 (지하차도 바닥), 없으면 groundAt
      const T = L.THREE, rc = new T.Raycaster(new T.Vector3(P.x, 30, P.z), new T.Vector3(0, -1, 0));
      L.walker.position.set(P.x, w.groundAt(P.x, P.z), P.z);
      for (let i = 0; i < 20; i++) await new Promise(requestAnimationFrame);
      const idle = () => { const sts = [...w.states.values()]; return w.info.chunks >= (2 * w.radius + 1) ** 2 && !sts.some((s) => s.loading) && !w.buildQueue.length && !(w.detailQueue?.length) && !w.buildingPending; };
      const t0 = performance.now(); while (!idle() && performance.now() - t0 < 180000) await new Promise((r) => setTimeout(r, 300));
      const floor = window.__rvSurf?.(P.x, P.z) ?? w.underFloorAt?.(P.x, P.z) ?? w.groundAt(P.x, P.z);
      const y = floor + P.eye, br = P.bearing * Math.PI / 180;
      L.camera.fov = P.fov; L.camera.updateProjectionMatrix();
      L.camera.position.set(P.x, y, P.z); L.controls.target.set(P.x + Math.sin(br) * P.look, y, P.z - Math.cos(br) * P.look); L.controls.update();
      window.__setSignalTime?.(9);
      // 천장 쪽 첫 맞음
      rc.set(new T.Vector3(P.x, y, P.z), new T.Vector3(0, 1, 0)); rc.far = 30; rc.camera = L.camera;   // Sprite.raycast 는 camera 가 있어야 함
      const up = rc.intersectObjects(L.scene.children, true).slice(0, 4).map((h) => ({ dy: +(h.point.y - floor).toFixed(2), obj: h.object.name || h.object.parent?.name || h.object.type, mat: h.object.material?.type, port: h.object.material?.userData?.port }));
      const pr = L.photoreal.instance;
      return { floor, eyeY: y, up, volArea: pr?.volume?.area ?? pr?.area, volOn: pr?.volume?.on };
    }, P);
    for (const vol of ['vol', 'novol']) {
      await p.evaluate(async (vol) => { const pr = window.__lab.photoreal.instance; pr.parts.volume = vol === 'vol'; pr.volume.on = vol === 'vol' && !!pr.volume.tex?.length; pr.key = ''; for (let i = 0; i < 90; i++) await new Promise(requestAnimationFrame); }, vol);
      const f = path.join(out, `${g}-${vol}.png`);
      await p.locator('canvas').first().screenshot({ path: f });
      rep.shots[`${g}-${vol}`] = f;
    }
    rep[g] = { ...info, pageErrors: errs };
    await p.close();
  }
} finally { await b.close(); }
// 밝기 (선형 휘도 평균): 위 1/3 = 천장, 아래 1/3 = 바닥·벽 아래, + 2×2 시트
const py = `import json,sys,numpy as np\nfrom PIL import Image, ImageDraw\nr={}\nims=[]\nfor k in ['off-vol','on-vol','off-novol','on-novol']:\n  im=Image.open(f'${out}/'+k+'.png').convert('RGB'); a=np.asarray(im,dtype=np.float64)/255; l=np.where(a<=0.04045,a/12.92,((a+0.055)/1.055)**2.4)@[0.2126,0.7152,0.0722]\n  h=l.shape[0]; r[k]={'ceil':round(float(l[:h//3].mean()),4),'low':round(float(l[2*h//3:].mean()),4)}\n  d=ImageDraw.Draw(im); d.rectangle([0,0,520,22],fill=(0,0,0)); d.text((6,4),k+'  ceil %.4f low %.4f'%(r[k]['ceil'],r[k]['low']),fill=(255,255,0)); ims.append(im)\nW,H=ims[0].size; s=Image.new('RGB',(W*2,H*2))\nfor i,im in enumerate(ims): s.paste(im,((i%2)*W,(i//2)*H))\ns.save('${out}/sheet.jpg',quality=88); print(json.dumps(r))`;
const d = spawnSync('python', ['-X', 'utf8', '-c', py], { encoding: 'utf8' });
try { rep.luma = JSON.parse(d.stdout.trim().split('\n').pop()); } catch { rep.luma = { error: (d.stderr || '').slice(-300) }; }
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(rep, null, 1));
console.log(JSON.stringify({ off: rep.off, on: rep.on, luma: rep.luma }, null, 1));
