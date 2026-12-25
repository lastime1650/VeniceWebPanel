// District-specific variant of ../../rapid/rv-capture-rapid.mjs. Single profile, stable headings only.
// 신속 건물 점검용 거리뷰 촬영 (scripts/seoul/rv-capture.mjs 를 옮겨 고침, 2026-12-11):
//  + meta.json 에 둘레 파노라마들의 고도(around: 150 m 안) — 건물 밑동 높이를 길 표면 고도로 잡으려고
//  + 지점에 up 이 있으면 수평 360° 뒤 위로 30° 들어 6 방향 더 (가까운 높은 건물 꼭대기)
//  node scripts/seoul/rapid/rv-capture-rapid.mjs rapid/<slug> [첫 번호=1] [끝 번호=끝] [--steps 8] [--maxoff 30]
//  결과: refs/roadview/<구역>/<파노라마id>/pan-<방위>.jpg + meta.json (네이버 메타: 위치·촬영일·카메라 각, 찍은 방위들)
//  이 PC 안 참고용 — 커밋·배포·지도 텍스처로 쓰지 않음. 사람 속도로 천천히.
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const area = args[0]; if(area!=='eunpyeong')throw Error('district only');
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const nums = args.slice(1).filter((a, i, all) => /^\d+$/.test(a) && !(all[i - 1] || '').startsWith('--')).map(Number);   // --maxoff 30 의 30 은 지점 번호가 아님
const STEPS = +opt('steps', 8);
const MAXOFF = +opt('maxoff', 1e9);   // 계획 자리에서 이보다 먼 파노라마면 건너뜀 (m) — 자세 맞추기용 덧찍기는 3
const DIR = path.join('refs', 'roadview', area);
const plan = JSON.parse(fs.readFileSync(path.join(DIR, opt('plan', 'plan.json')), 'utf8'));   // --plan plan-extra.json: 덧찍기 지점
const first = nums[0] ?? 1, last = nums[1] ?? plan.points.length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const distM = (a, b) => Math.hypot((a.lat - b.lat) * 110574, (a.lon - b.lon) * 88300);

// 열린 네이버지도 탭 하나를 다시 씀 (사용자 2026-12-11: 매번 새 Edge 를 띄우면 빈 프로필이라 로그인 창이 계속 뜸) — scripts/seoul/naver-tab.mjs
//  b.close() 는 연결만 끊음 (창·탭·로그인 유지)
import { naverTab } from '../../naver-tab.mjs';
const { b, p } = await naverTab();
// 파노라마 메타 (basic: 위치·촬영일·카메라 각, around: 둘레 파노라마들)
const meta = {}, known = new Map();
p.on('response', async (r) => {
  const u = r.url(); const m = u.match(/metadataV3\/(basic|around)\/([^?]+)/); if (!m) return;
  try {
    const j = JSON.parse(await r.text());
    // 촬영일: 응답마다 이름이 달라 'date' 가 든 키를 찾아 씀 (오래된 파노라마 대신 최근 것을 고르려고 — 서초 4번이 2010 년 것을 엶, 2026-12-11)
    const dateOf = (o) => { for (const [k, v] of Object.entries(o || {})) if (/date/i.test(k) && typeof v === 'string') return v; for (const v of Object.values(o || {})) if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, w] of Object.entries(v)) if (/date/i.test(k) && typeof w === 'string') return w; return null; };
    const put = (o, alt) => { const old = known.get(o.id); known.set(o.id, { id: o.id, lat: o.latitude, lon: o.longitude, alt: alt ?? o.altitude, date: dateOf(o) ?? old?.date ?? null }); };
    if (m[1] === 'basic') { meta[m[2]] = j; put(j); for (const l of j.links || []) if (!known.get(l.id)?.date) put(l); }
    else {
      const st = j.panoramas?.street || [];
      if (st.length && !fs.existsSync(path.join(DIR, '_around-keys.json'))) fs.writeFileSync(path.join(DIR, '_around-keys.json'), JSON.stringify({ around: Object.keys(st[0]), basicLink: Object.keys(Object.values(meta)[0]?.links?.[0] || {}) }));
      for (const s of st) put(s);
    }
  } catch {}
});
const panoUrl = (id, lon, lat, pan) => `https://map.naver.com/p?c=${lon},${lat},19,0,0,0,dh&p=${id},${pan},0,80,Float`;
const urlPan = () => { const m = p.url().match(/[?&]p=[^,]+,(-?[\d.]+),(-?[\d.]+),([\d.]+)/); return m ? { pan: +m[1], tilt: +m[2], fov: +m[3] } : null; };
// 네이버가 로그인·자동입력 방지(CAPTCHA) 화면을 띄우면 바로 전체를 멈춤 — 풀거나 돌아가려 하지 않음 (2026-12-11 서초·강남에서 나옴)
async function blocked() {
  const u = p.url();
  if (/nid\.naver\.com|captcha|login/i.test(u)) return true;
  try { const t = await p.locator('body').innerText({ timeout: 1500 }); return /자동입력 방지|아이디 또는 전화번호|비정상적인 접근|보안 절차/.test(t.slice(0, 3000)); } catch { return false; }
}
async function stopIfBlocked(where) {
  if (!(await blocked())) return;
  console.log('BLOCKED', where, '— 네이버가 로그인/자동입력 방지 화면을 띄움. 촬영을 멈춤 (풀지 않음)');
  fs.writeFileSync(path.join(DIR, '_blocked.txt'), `${new Date().toISOString()} ${where} ${p.url().slice(0, 120)}\n`);
  await b.close(); process.exit(3);
}
const closePopups = async () => { for (const t of ['닫기'])   /* '저장' 은 장소 저장(로그인 필요)일 수 있어 누르지 않음 — 2026-12-11 로그인 화면이 뜬 원인 후보 */ { const ui = area==='eunpyeong'?p.getByRole('dialog'):p; const el = ui.getByRole('button', { name: t, exact: true }); if (await el.count()) { try { await el.first().click({ timeout: 800 }); } catch {} } } };

// 첫 파노라마: 첫 지점에서 지도 → 거리뷰 켜고 지도 가운데 근처 파란 선 클릭
async function seed(pt) {
  await p.goto(`https://map.naver.com/p?c=${pt.lon},${pt.lat},19,0,0,0,dh`, { waitUntil: 'load', timeout: 60000 });
  await sleep(6000); await stopIfBlocked('seed map');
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
  const surf = all.filter((q) => q.alt == null || top < -1e8 || q.alt > top - 4);
  const first = surf[0] ?? all[0];
  if (!first) return first;
  // 날짜를 아는 것 중 가장 가까운 것 + 6 m 안에서 가장 최근 것 (같은 길의 옛 촬영 대신)
  const near = surf.filter((q) => q.date && distM(q, pt) <= distM(first, pt) + 6);
  return near.length ? near.reduce((a, c) => (String(c.date) > String(a.date) ? c : a)) : first;
}
async function goNear(pt) {
  for (let hop = 0; hop < 8; hop++) {
    const best = nearestSurface(pt);
    if (!best) return null;
    const cur = p.url().match(/[?&]p=([^,]+)/)?.[1];
    if (cur === best.id && meta[best.id] && area!=='eunpyeong') return best;
    await p.goto(panoUrl(best.id, best.lon, best.lat, 0), { waitUntil: 'load', timeout: 60000 });
    await sleep(5500); await stopIfBlocked('goNear');
    const after = nearestSurface(pt);
    if (after.id === best.id) return best;
  }
  return nearestSurface(pt);
}
// 360° 돌며 찍기: 장소 표기 끄고, 마우스로 가운데에서 가로로 끌어 돌림 → URL 의 방위를 읽음
async function spin(outDir, steps = STEPS) {
  fs.mkdirSync(outDir, { recursive: true });
  const toggle = p.getByText('장소 · 방면정보 표기').or(p.getByText('장소·방면정보 표기'));
  try { const sw = area==='eunpyeong' ? p.getByRole('switch',{name:/장소\s*·\s*방면정보/,checked:true}).first() : p.locator('button[aria-pressed="true"], [role="switch"][aria-checked="true"]').first(); if (await sw.count()) await sw.click({ timeout: 800 }); } catch {}
  void toggle;
  const shots = [];
  if (!urlPan()) return shots;                                        // 주소에 방위가 없음 (거리뷰가 아닌 화면) → 찍지 않음 (서초 15번: 방위 NaN 24 장)
  let start = urlPan()?.pan ?? 0, turned = 0, guard = 0;
  let pxPerDeg = 6;                                                   // 처음 추정, 끌어 본 뒤 고침
  while (turned < 360 - 360 / steps / 2 && guard++ < steps * 3) {
    const a = urlPan();
    if (!a) break;                                                     // 거리뷰 주소가 아님 (로그인·보안 화면 등)
    const tl = Math.round(a?.tilt ?? 0);
    const file = `pan-${String(Math.round(((a?.pan ?? 0) % 360 + 360) % 360)).padStart(3, '0')}${Math.abs(tl) >= 5 ? `-t${tl}` : ''}.jpg`;
    if(area==='eunpyeong' && shots.some(s=>s.file===file))break;
    await stopIfBlocked('heading'); await p.screenshot({ path: path.join(outDir, file), type: 'jpeg', quality: 88 });
    shots.push({ file, ...a });
    // 오른쪽으로 360/STEPS 도: 마우스를 오른쪽→왼쪽으로 끌면 시선이 오른쪽으로
    const want = 360 / steps, dx = Math.round(want * pxPerDeg);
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

// 위로 들기: 가운데에서 마우스를 아래로 끌면 시선이 위로 → URL 의 tilt 를 읽어 맞춤
async function tiltUp(want) {
  let pxPerDeg = 6;
  for (let k = 0; k < 4; k++) {
    const t0 = urlPan()?.tilt ?? 0, need = want - t0;
    if (Math.abs(need) < 4) return true;
    const dy = Math.round(need * pxPerDeg);
    await p.mouse.move(900, 300); await p.mouse.down();
    for (let i = 1; i <= 12; i++) { await p.mouse.move(900, 300 + (dy * i) / 12); await sleep(25); }
    await p.mouse.up(); await sleep(2200);
    const got = (urlPan()?.tilt ?? 0) - t0;
    if (Math.abs(got) > 1) pxPerDeg = Math.min(40, Math.max(1, pxPerDeg * Math.abs(need / got)));
  }
  return Math.abs((urlPan()?.tilt ?? 0) - want) < 8;
}
const index = fs.existsSync(path.join(DIR, 'captures.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'captures.json'), 'utf8')) : {};
let seeded = false;
for (const pt of plan.points.filter((q) => q.n >= first && q.n <= last)) {
  // 지점들이 수백 m 떨어져 있어 둘레 파노라마로 건너갈 수 없음 → 아는 파노라마가 80 m 밖이면 그 자리 지도에서 새로 엶
  const nk = [...known.values()].reduce((m, q) => Math.min(m, distM(q, pt)), 1e9);
  if (!seeded || nk > 80) { seeded = await seed(pt); if (!seeded) { console.log(pt.n, '거리뷰 선을 못 찾음 — 건너뜀'); continue; } await sleep(4000); }
  await stopIfBlocked(`point ${pt.n} seed`);
  const pano = await goNear(pt);
  await stopIfBlocked(`point ${pt.n} goNear`);
  if (!pano) { console.log(pt.n, 'no pano'); continue; }
  const d = distM(pano, pt);
  if (d > MAXOFF) { console.log(pt.n, 'skip', pano.id, `${d.toFixed(1)} m > ${MAXOFF}`); continue; }
  if (index[pano.id]) { console.log(pt.n, 'already', pano.id); index[pano.id].points = [...new Set([...(index[pano.id].points || []), pt.n])]; continue; }
  await closePopups();
  if(area==='eunpyeong'){
    // Wait for the visible panorama URL to settle. A toolbar close button
    // must never be treated as a dialog or as a layer switch.
    await stopIfBlocked('residence view');
    for(let attempt=0;attempt<4 && !urlPan();attempt++) await sleep(1100);
    await stopIfBlocked('residence heading');
    if(!urlPan() || Math.abs(urlPan().tilt)>3 || Math.abs(urlPan().pan)>3 || p.url().match(/[?&]p=([^,]+)/)?.[1]!==pano.id){
      console.log(pt.n,'no stable heading for this panorama, omit');continue;
    }
  }
  const shots = await spin(path.join(DIR, pano.id));
  await stopIfBlocked(`point ${pt.n} spin`);
  if(area==='eunpyeong' && shots.length<5){console.log(pt.n,'insufficient distinct horizontal views');continue;}
  if (!shots.length) { console.log(pt.n, pano.id, '방위를 못 읽음 — 건너뜀'); continue; }
  if (pt.up) shots.push(...(await tiltUp(30) ? await spin(path.join(DIR, pano.id), 6) : []));
  const m = meta[pano.id] || {};
  const around = [...known.values()].filter((q) => q.alt != null && distM(q, pano) < 150).map((q) => ({ id: q.id, lat: q.lat, lon: q.lon, alt: q.alt }));
  const rec = { id: pano.id, points: [pt.n], plannedOffsetM: +d.toFixed(1), lat: m.latitude ?? pano.lat, lon: m.longitude ?? pano.lon, altitude: m.altitude, photodate: m.info?.photodate, title: m.info?.title, camera_angle: m.camera_angle, shots, around };
  fs.writeFileSync(path.join(DIR, pano.id, 'meta.json'), JSON.stringify(rec, null, 1));
  index[pano.id] = rec;
  fs.writeFileSync(path.join(DIR, 'captures.json'), JSON.stringify(index, null, 1));
  console.log(pt.n, pano.id, `${d.toFixed(1)} m from plan`, m.info?.photodate, `${shots.length} shots`, shots.map((s) => Math.round(s.pan)).join(','));
  await sleep(3000);
}
await b.close();
