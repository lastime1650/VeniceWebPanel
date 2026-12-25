// render-core P1-2: VRM 통화 무대(vrmStage) 연기 시험 — scripts/render/core-vrm-stage.html 을 열어 결과 JSON + 화면.
//  node scripts/render/core-vrm-stage.mjs <tag>   (렌더 잠금: 스스로 잡거나 render-lock run 에서 물려받음)
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from './render-lock.mjs';
import { guardBrowser } from './lab-load.mjs';
const tag = process.argv[2] || 'now';
const PORT = process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : '5173';   // 별도 사본(5199) 시험용
const out = `refs/rendering/smoke/vrm-stage-${tag}`; fs.mkdirSync(out, { recursive: true });
await acquireRenderLock('core-vrm-stage');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
guardBrowser(b);
let res;
try {
  const p = await b.newPage({ viewport: { width: 720, height: 720 } });
  await p.routeWebSocket(/.*/, () => {});
  const warn = []; p.on('console', (m) => { if (m.type() === 'warning' && warn.length < 40) warn.push(m.text().slice(0, 300)); });
  await p.goto(`http://localhost:${PORT}/scripts/render/core-vrm-stage.html`, { waitUntil: 'load', timeout: 180000 });
  await p.waitForFunction(() => window.__step, null, { timeout: 300000 });
  for (const k of ['studio', 'anime']) {
    if (await p.evaluate(() => window.__step) !== k) break;
    await p.locator('canvas').first().screenshot({ path: `${out}/${k}.png` });
    await p.evaluate(() => window.__next());
    await p.waitForFunction((k) => window.__step !== k, k, { timeout: 300000 });
  }
  res = await p.evaluate(() => window.__stage);
  res.warnings = warn;
  await p.locator('canvas').first().screenshot({ path: `${out}/street.png` });
} finally { await b.close(); }
fs.writeFileSync(`${out}/result.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res));
// r180 짝이 있으면 같은 프레임 화면 ΔE (studio 는 결정적, street 는 비동기 자산이 있어 참고)
if (tag !== 'r180' && fs.existsSync('refs/rendering/smoke/vrm-stage-r180/studio.png')) {
  const { spawnSync } = await import('node:child_process');
  const py = `import sys,json,numpy as np\nfrom PIL import Image\nfrom skimage.color import rgb2lab, deltaE_ciede2000\nr={}\nfor k in ['studio','anime','street']:\n  a=np.asarray(Image.open(f'refs/rendering/smoke/vrm-stage-r180/{k}.png').convert('RGB'),dtype=np.float32)/255\n  b=np.asarray(Image.open(f'${out}/{k}.png').convert('RGB'),dtype=np.float32)/255\n  d=deltaE_ciede2000(rgb2lab(a),rgb2lab(b)); r[k]={'median':round(float(np.median(d)),3),'p95':round(float(np.percentile(d,95)),3),'over5':round(float((d>5).mean()),4)}\nprint(json.dumps(r))`;
  const d = spawnSync('python', ['-X', 'utf8', '-c', py], { encoding: 'utf8' });
  try { res.deltaVsR180 = JSON.parse(d.stdout.trim().split('\n').pop()); } catch { res.deltaVsR180 = { error: (d.stderr || '').slice(-300) }; }
  // 합격: 스튜디오 실사·애니 중앙값 ≤ 1.0 (같은 자세·같은 시각; 길거리는 비동기 자산이라 참고)
  if (!(res.deltaVsR180?.studio?.median <= 1.0) || !(res.deltaVsR180?.anime?.median <= 1.0)) res.ok = false;
  fs.writeFileSync(`${out}/result.json`, JSON.stringify(res, null, 1));
  console.log('deltaVsR180', JSON.stringify(res.deltaVsR180));
}
process.exit(res.ok ? 0 : 1);
