// 네이버지도 거리뷰 360° 촬영 (Edge): rv-plan.mjs 가 고른 지점마다 가장 가까운 파노라마로 가서, 마우스로 끌어 좌우 360° 를 돌며 찍음
//  node scripts/seoul/rv-capture.mjs <구역> [첫 번호=1] [끝 번호=끝] [--steps 8] [--plan plan-extra.json]
//  결과: refs/roadview/<구역>/<파노라마id>/pan-<방위>.jpg + meta.json (네이버 메타: 위치·촬영일·카메라 각, 찍은 방위들)
//  이 PC 안 참고용 — 커밋·배포·지도 텍스처로 쓰지 않음. 사람 속도로 천천히.
import fs from 'node:fs';
import path from 'node:path';
import { naverTab } from './naver-tab.mjs';
const args = process.argv.slice(2);
const area = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const nums = args.slice(1).filter((a) => /^\d+$/.test(a)).map(Number);
const STEPS = +opt('steps', 8);
const MAXOFF = +opt('maxoff', 1e9);   // 계획 자리에서 이보다 먼 파노라마면 건너뜀 (m) — 자세 맞추기용 덧찍기는 3
const DIR = path.join('refs', 'roadview', area);
const plan = JSON.parse(fs.readFileSync(path.join(DIR, opt('plan', 'plan.json')), 'utf8'));   // --plan plan-extra.json: 덧찍기 지점
const first = nums[0] ?? 1, last = nums[1] ?? plan.points.length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const distM = (a, b) => Math.hypot((a.lat - b.lat) * 110574, (a.lon - b.lon) * 88300);

// 네이버 탭 하나를 다시 씀 (새 Edge 를 띄우지 않음 — 로그인 유지). 끝의 b.close() 는 연결만 끊는다.
const { b, p } = await naverTab();
// 파노라마 메타 (basic: 위치·촬영일·카메라 각, around: 둘레 파노라마들)
const meta = {}, known = new Map();
p.on('response', async (r) => {
  const u = r.url(); const m = u.match(/metadataV3\/(basic|around)\/([^?]+)/); if (!m) return;
  try {
    const j = JSON.parse(await r.text());
    if (m[1] === 'basic') { meta[m[2]] = j; known.set(j.id, { id: j.id, lat: j.latitude, lon: j.longitude, alt: j.altitude }); for (const l of j.links || []) known.set(l.id, { id: l.id, lat: l.latitude, lon: l.longitude, alt: l.altitude }); }
    else for (const s of j.panoramas?.street || []) known.set(s.id, { id: s.id, lat: s.latitude, lon: s.longitude, alt: s.altitude });
  } catch {}
});
const panoUrl = (id, lon, lat, pan) => `https://map.naver.com/p?c=${lon},${lat},19,0,0,0,dh&p=${id},${pan},0,80,Float`;
const urlPan = () => { const m = p.url().match(/[?&]p=[^,]+,(-?[\d.]+),(-?[\d.]+),([\d.]+)/); return m ? { pan: +m[1], tilt: +m[2], fov: +m[3] } : null; };
const closePopups = async () => { for (const t of ['닫기', '저장']) { const el = p.getByRole('button', { name: t, exact: true }); if (await el.count()) { try { await el.first().click({ timeout: 800 }); } catch {} } } };

// 첫 파노라마: 첫 지점에서 지도 → 거리뷰 켜고 지도 가운데 근처 파란 선 클릭
async function seed(pt) {
  await p.goto(`https://map.naver.com/p?c=${pt.lon},${pt.lat},19,0,0,0,dh`, { waitUntil: 'load', timeout: 60000 });
  await sleep(6000);
  await p.mouse.click(1302, 810); await sleep(800);                 // 광고 닫기
  await p.mouse.click(1361, 240); await sleep(2500);                 // 거리뷰
  await p.mouse.click(700, 520); await sleep(1500);                  // 거리뷰 설정 '저장' (처음 한 번)
  for (const [dx, dy] of [[0, 0], [0, 12], [0, -12], [12, 0], [-12, 0], [0, 24], [0, -24], [24, 0], [-24, 0], [30, 30], [-30, -30], [30, -30], [-30, 30], [0, 45], [0, -45], [45, 0], [-45, 0]]) {
    for (const cx of [926, 700]) {
      await p.mouse.move(cx + dx, 430 + dy); await sleep(250); await p.mouse.click(cx + dx, 430 + dy); await sleep(2200);
      if (/[?&]p=/.test(p.url())) return true;
    }
  }
  return false;
}
// 목표 지점에 가장 가까운 파노라마로 (아는 것 중 가장 가까운 것을 열면 그 둘레 목록이 늘어남 → 몇 번 반복)
// 지하차도·고가 아래 파노라마는 건너뜀: 15m 안 파노라마 중 가장 높은 것보다 4m 넘게 낮으면 지하 (지도는 지상 길)
function nearestSurface(pt) {
  const all = [...known.values()].sort((a, c) => distM(a, pt) - distM(c, pt));
  const top = Math.max(...all.filter((q) => distM(q, pt) < 15 && q.alt != null).map((q) => q.alt), -1e9);
  return all.find((q) => q.alt == null || top < -1e8 || q.alt > top - 4) ?? all[0];
}
async function goNear(pt) {
  for (let hop = 0; hop < 8; hop++) {
    const best = nearestSurface(pt);
    if (!best) return null;
    const cur = p.url().match(/[?&]p=([^,]+)/)?.[1];
    if (cur === best.id && meta[best.id]) return best;
    await p.goto(panoUrl(best.id, best.lon, best.lat, 0), { waitUntil: 'load', timeout: 60000 });
    await sleep(5500);
    const after = nearestSurface(pt);
    if (after.id === best.id) return best;
  }
  return nearestSurface(pt);
}
// 360° 돌며 찍기: 장소 표기 끄고, 마우스로 가운데에서 가로로 끌어 돌림 → URL 의 방위를 읽음
async function spin(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const toggle = p.getByText('장소 · 방면정보 표기').or(p.getByText('장소·방면정보 표기'));
  try { const sw = p.locator('button[aria-pressed="true"], [role="switch"][aria-checked="true"]').first(); if (await sw.count()) await sw.click({ timeout: 800 }); } catch {}
  void toggle;
  const shots = [];
  let start = urlPan()?.pan ?? 0, turned = 0, guard = 0;
  let pxPerDeg = 6;                                                   // 처음 추정, 끌어 본 뒤 고침
  while (turned < 360 - 360 / STEPS / 2 && guard++ < STEPS * 3) {
    const a = urlPan();
    const file = `pan-${String(Math.round(((a?.pan ?? 0) % 360 + 360) % 360)).padStart(3, '0')}.jpg`;
    await p.screenshot({ path: path.join(outDir, file), type: 'jpeg', quality: 88 });
    shots.push({ file, ...a });
    // 오른쪽으로 360/STEPS 도: 마우스를 오른쪽→왼쪽으로 끌면 시선이 오른쪽으로
    const want = 360 / STEPS, dx = Math.round(want * pxPerDeg);
    await p.mouse.move(900, 420); await p.mouse.down();
    for (let k = 1; k <= 12; k++) { await p.mouse.move(900 - (dx * k) / 12, 420); await sleep(25); }
    await p.mouse.up(); await sleep(2200);
    const bnew = urlPan();
    const got = (((bnew?.pan ?? 0) - (a?.pan ?? 0)) % 360 + 540) % 360 - 180;
    if (Math.abs(got) > 2) pxPerDeg = Math.min(40, Math.max(1, pxPerDeg * (want / Math.abs(got))));
    turned += Math.abs(got) > 2 ? Math.abs(got) : 0;
  }
  return shots;
}

const index = fs.existsSync(path.join(DIR, 'captures.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'captures.json'), 'utf8')) : {};
let seeded = false;
for (const pt of plan.points.filter((q) => q.n >= first && q.n <= last)) {
  if (!seeded) { seeded = await seed(pt); if (!seeded) { console.log('거리뷰 선을 못 찾음 — 첫 지점을 바꿔 보세요'); break; } await sleep(4000); }
  const pano = await goNear(pt);
  if (!pano) { console.log(pt.n, 'no pano'); continue; }
  const d = distM(pano, pt);
  if (d > MAXOFF) { console.log(pt.n, 'skip', pano.id, `${d.toFixed(1)} m > ${MAXOFF}`); continue; }
  if (index[pano.id]) { console.log(pt.n, 'already', pano.id); index[pano.id].points = [...new Set([...(index[pano.id].points || []), pt.n])]; continue; }
  await closePopups();
  const shots = await spin(path.join(DIR, pano.id));
  const m = meta[pano.id] || {};
  const rec = { id: pano.id, points: [pt.n], plannedOffsetM: +d.toFixed(1), lat: m.latitude ?? pano.lat, lon: m.longitude ?? pano.lon, altitude: m.altitude, photodate: m.info?.photodate, title: m.info?.title, camera_angle: m.camera_angle, shots };
  fs.writeFileSync(path.join(DIR, pano.id, 'meta.json'), JSON.stringify(rec, null, 1));
  index[pano.id] = rec;
  fs.writeFileSync(path.join(DIR, 'captures.json'), JSON.stringify(index, null, 1));
  console.log(pt.n, pano.id, `${d.toFixed(1)} m from plan`, m.info?.photodate, `${shots.length} shots`, shots.map((s) => Math.round(s.pan)).join(','));
  await sleep(3000);
}
await b.close();
