// 자동 화질 실사용 시험: maplab 을 사용자처럼 열고 (?photoreal=1, ?pr= 없음) 측정·30 fps 고정·조절기 상태를 40 초 동안 찍음
//  node scripts/render/pr-gov.mjs [w=1280] [h=720] [dpr=1] [fresh=1 (저장된 칸 지움)]
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
const [w = '1280', h = '720', dpr = '1', fresh = '1'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr });
await p.routeWebSocket(/.*/, () => {});
await p.goto('http://localhost:5173/maplab/?light=replica&photoreal=1', { waitUntil: 'load', timeout: 150000 });
await p.waitForFunction(() => window.__lab?.world, null, { timeout: 150000 });
if (fresh === '1') await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('rt.pr.level.')) localStorage.removeItem(k); });
await p.evaluate(() => { const s = document.getElementById('style'); s.value = 'real'; s.dispatchEvent(new Event('change')); });
const t0 = Date.now();
let frames = await p.evaluate(() => { window.__gfr = 0; const f = () => { window.__gfr++; requestAnimationFrame(f); }; requestAnimationFrame(f); return 0; });
let lastN = 0, lastD = 0, lastT = Date.now();
for (let k = 0; k < 20; k++) {
  await new Promise((r) => setTimeout(r, 2000));
  const st = await p.evaluate(() => { const pr = window.__lab.photoreal.instance; const g = pr?.gov; return { have: !!pr, auto: pr?.auto, state: g?.state, level: g?.level, q: pr?.quality, dpr: window.__lab.renderer.getPixelRatio(), rafs: window.__gfr, draws: g?.draws ?? 0, cached: Object.entries(localStorage).filter(([k]) => k.startsWith('rt.pr.level.')).map(([k, v]) => k.split('|')[1] + '=' + v).join(',') }; });
  const now = Date.now(); console.log(`${((now - t0) / 1000).toFixed(0)}s`, JSON.stringify(st), 'raf/s', ((st.rafs - lastN) / ((now - lastT) / 1000)).toFixed(1), 'draw/s', ((st.draws - lastD) / ((now - lastT) / 1000)).toFixed(1)); lastN = st.rafs; lastD = st.draws; lastT = now;
}
await b.close();
