// Seoul-wide 네이버 거리뷰 촬영 러너 (rv-capture 세션). 이 PC 안 참고용 — 커밋·배포·지도 텍스처 금지.
//  node scripts/seoul/rv-seoul/run.mjs loop  <plan.json>... [--hours 2] [--batch-min 13] [--rest-min 5] [--point-s 110] [--dry]
//      바깥 루프(잠금 없이 대기). 묶음마다: 빈 공간 ≥ 40 GB 확인(모자라면 30분마다 한 번만 확인) → render-lock 으로 batch 한 번 → 잠금 놓고 쉼.
//  node scripts/seoul/rv-seoul/run.mjs batch <plan.json> --max-min 13 --point-s 110   (loop 가 부름. 직접 부르려면 render-lock run -- 으로 감쌀 것)
//  멈춤(예외 없음): 로그인·CAPTCHA·'비정상 접근'·HTTP 429·연속 빈/검은 화면 → refs/roadview/seoul/_blocked.txt, 그 화면은 아무것도 안 누르고 사진 삭제, exit 3. 재개는 사용자가 정함.
//  이어 하기: refs/roadview/seoul/state.json (계획별 다음 점 번호), 결과 captures.jsonl, 요약 STATUS.md. 새 Edge 를 띄우지 않음(naver-tab.mjs 의 9333 탭).
import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { spawn } from 'node:child_process';
const A = process.argv.slice(2), MODE = A[0];
const opt = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const plans = A.slice(1).filter((a, i, all) => !a.startsWith('--') && !(all[i - 1] || '').startsWith('--'));
const ROOT = 'refs/roadview/seoul', MIN_FREE_GB = 5, RESUME_GB = 8, STEPS = 8;
const STATE = path.join(ROOT, 'state.json'), IDX = path.join(ROOT, 'captures.jsonl'), BLOCK = path.join(ROOT, '_blocked.txt'), HALT = path.join(ROOT, '_halt-rv-seoul.txt'), OWNER = path.join(ROOT, '_tab-owner.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freeGB = () => { const s = fs.statfsSync('C:/'); return +(s.bavail * s.bsize / 1024 ** 3).toFixed(1); };
const rd = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d);
const lines = () => (fs.existsSync(IDX) ? fs.readFileSync(IDX, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
fs.mkdirSync(ROOT, { recursive: true });

function status(extra = '') {
  const L = lines(), ok = L.filter((r) => r.status === 'ok'), by = {};
  for (const r of L) { const k = `${r.gu}/${r.dong}`; by[k] ??= { ok: 0, fail: 0, total: r.dongTotal }; by[k][r.status === 'ok' ? 'ok' : 'fail']++; }
  const st = rd(STATE, {}), last = L.at(-1);
  const md = [`# rv-capture STATUS (${new Date().toISOString()})`, '',
    `- 완료 ${ok.length}점 / 실패·건너뜀 ${L.length - ok.length}점 · C: 빈 공간 ${freeGB()} GB (멈춤 < ${MIN_FREE_GB})`,
    `- 차단 표시: ${fs.existsSync(BLOCK) ? fs.readFileSync(BLOCK, 'utf8').trim() : '없음'}`,
    `- 이동 방식별(완료점): ${JSON.stringify(Object.fromEntries(['move','url','seed','none'].map((v) => { const r = ok.filter((x) => x.via === v); return [v, { n: r.length, avgSec: r.length ? Math.round(r.reduce((a, x) => a + (x.sec || 0), 0) / r.length) : 0 }]; })))}`,
    `- 마지막: ${last ? `${last.ts} ${last.gu}/${last.dong} 점 ${last.n} ${last.status}` : '-'}`,
    `- 계획별 다음 점: ${JSON.stringify(st.next || {})}`, extra, '', '| 구/동 | 완료 | 실패 |', '|---|---|---|',
    ...Object.entries(by).map(([k, v]) => `| ${k} | ${v.ok}${v.total ? ' / ' + v.total : ''} | ${v.fail} |`)].join('\n');
  fs.writeFileSync(path.join(ROOT, 'STATUS.md'), md + '\n');
}

if (MODE === 'loop') {
  const hours = +opt('hours', 1e6), batchMin = +opt('batch-min', 13), restMin = +opt('rest-min', 5), pointS = +opt('point-s', 110), dry = A.includes('--dry');
  let t0 = Date.now(); let n = 0, halts = 0;
  while ((Date.now() - t0) / 36e5 < hours) {
    if (fs.existsSync(BLOCK)) { status('- 대기: _blocked.txt 있음 (지우지 않음, 오케스트레이터가 판단)'); console.log('blocked file — wait'); await sleep(10 * 60e3); t0 += 10 * 60e3; continue; }
    if (fs.existsSync(HALT)) {
      if (++halts > 3) { console.log('자체 정지 3회 연속 — 멈춤'); status(); process.exit(4); }
      status('- 자체 정지(이동 문제) — 30분 뒤 다시 시도'); await sleep(30 * 60e3); t0 += 30 * 60e3; fs.rmSync(HALT, { force: true }); continue;
    }
    const own = rd(OWNER, {});                                   // 탭 우선권: 건물 트랙이 20분 안에 갱신했으면 5분 뒤 다시 봄
    if (own.owner && own.owner !== 'sweep' && Date.now() - Date.parse(own.ts) < 20 * 60e3) { console.log('tab owner:', own.owner, own.ts); await sleep(5 * 60e3); t0 += 5 * 60e3; continue; }
    const f = freeGB();
    if (f < RESUME_GB) { status(`- 대기: 빈 공간 ${f} GB < ${RESUME_GB} (10분마다 확인)`); console.log(`wait: free ${f} GB`); await sleep(10 * 60e3); t0 += 10 * 60e3; continue; }
    const st = rd(STATE, { next: {} });
    const pf = plans.find((p) => (st.next[path.basename(p)] ?? 0) < rd(p).points.length);
    if (!pf) { console.log('모든 계획 완료'); break; }
    console.log(`batch ${++n} plan ${pf} free ${f} GB`);
    if (dry) { console.log('dry: batch 건너뜀'); break; }
    const code = await new Promise((r) => spawn('node', ['scripts/render/render-lock.mjs', 'run', '--', 'node', 'scripts/seoul/rv-seoul/run.mjs', 'batch', pf, '--max-min', batchMin, '--point-s', pointS], { stdio: 'inherit' }).on('exit', r));
    status();
    fs.writeFileSync(OWNER, JSON.stringify({ owner: 'sweep', ts: new Date().toISOString(), idle: true }));
    if (code === 4) { continue; }
    if (code === 3 || fs.existsSync(BLOCK)) { console.log('BLOCKED — 대기로 전환'); continue; }
    halts = 0;
    await sleep(restMin * 60e3);
  }
  status(); process.exit(0);
}

if (MODE === 'batch') {
  // 2026-12-16 사용자: 탭 하나 고정. p.goto/reload 는 naver-tab.mjs 가 막음 → 이동은 열린 거리뷰 안에서만(길 따라 클릭), 먼 이동은 페이지 검색창.
  const pf = plans[0], plan = rd(pf), key = path.basename(pf), maxMs = +opt('max-min', 13) * 60e3, pointS = +opt('point-s', 110) * 1000, t0 = Date.now();
  const distM = (a, b) => Math.hypot((a.lat - b.lat) * 110574, (a.lon - b.lon) * 88300);
  const dongTotal = {}; for (const q of plan.points) dongTotal[q.dong] = (dongTotal[q.dong] || 0) + 1;
  const seen = new Set(lines().filter((r) => r.status === 'ok').map((r) => r.id));
  for (const f of fs.readdirSync('refs/roadview')) { const c = path.join('refs/roadview', f, 'captures.json'); if (fs.existsSync(c)) for (const k of Object.keys(rd(c, {}))) seen.add(k); }
  const { naverTab } = await import('../naver-tab.mjs');
  const { b, p } = await naverTab();
  let rate429 = false; const meta = {}, known = new Map();
  p.on('response', async (r) => {
    const u = r.url(); if (r.status() === 429 && /naver\.com/.test(u)) rate429 = true;
    const m = u.match(/metadataV3\/(basic|around)\/([^?]+)/); if (!m) return;
    try {
      const j = JSON.parse(await r.text());
      const dateOf = (o) => { for (const [k, v] of Object.entries(o || {})) if (/date/i.test(k) && typeof v === 'string') return v; for (const v of Object.values(o || {})) if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, w] of Object.entries(v)) if (/date/i.test(k) && typeof w === 'string') return w; return null; };
      const put = (o, alt) => { const old = known.get(o.id); known.set(o.id, { id: o.id, lat: o.latitude, lon: o.longitude, alt: alt ?? o.altitude, date: dateOf(o) ?? old?.date ?? null }); };
      if (m[1] === 'basic') { meta[m[2]] = j; put(j); for (const l of j.links || []) if (!known.get(l.id)?.date) put(l); } else for (const s of j.panoramas?.street || []) put(s);
    } catch {}
  });
  const urlPan = () => { const m = p.url().match(/[?&]p=[^,]+,(-?[\d.]+),(-?[\d.]+),([\d.]+)/); return m ? { pan: +m[1], tilt: +m[2], fov: +m[3] } : null; };
  const curId = () => p.url().match(/[?&]p=([^,]+)/)?.[1];
  const blocked = async () => {
    if (rate429) return true; const u = p.url(); if (/nid\.naver\.com|captcha|login/i.test(u)) return true;
    try { const t = await p.locator('body').innerText({ timeout: 1500 }); return /자동입력 방지|아이디 또는 전화번호|비정상적인 접근|보안 절차|Too Many Requests/.test(t.slice(0, 3000)); } catch { return false; }
  };
  const stopIfBlocked = async (where, dir) => {
    if (!(await blocked())) return;
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    fs.writeFileSync(BLOCK, `${new Date().toISOString()} rv-seoul ${where} ${p.url().slice(0, 100)}${rate429 ? ' HTTP429' : ''}\n`);
    console.log('BLOCKED', where); status(); await b.close(); process.exit(3);
  };
  const halt = async (why) => { fs.writeFileSync(HALT, `${new Date().toISOString()} ${why}\n`); console.log('HALT', why); status(); await b.close(); process.exit(4); };
  // 열린 거리뷰 안에서 한 걸음: 시선을 brg 쪽으로 돌리고 앞쪽 땅을 한 번 누름 → 파노 id 가 바뀌면 성공
  let pxDeg = 6, moveFail = 0;
  async function step(brg) {
    const cur = curId(); if (!cur || !urlPan()) return false;
    for (let k = 0; k < 2; k++) {
      const a = urlPan(); if (!a) return false;
      const need = ((brg - a.pan) % 360 + 540) % 360 - 180; if (Math.abs(need) < 6) break;
      await p.mouse.move(900, 420); await p.mouse.down();
      const dx = -Math.round(need * pxDeg); for (let i = 1; i <= 12; i++) { await p.mouse.move(900 + (dx * i) / 12, 420); await sleep(40); }
      await p.mouse.up(); await sleep(1800);
      const got = (((urlPan()?.pan ?? a.pan) - a.pan) % 360 + 540) % 360 - 180; if (Math.abs(got) > 2) pxDeg = Math.min(40, Math.max(1, pxDeg * (need / got)));
    }
    await p.mouse.move(900, 600); await sleep(300); await p.mouse.click(900, 600);
    let id = cur; for (let i = 0; i < 8 && id === cur; i++) { await sleep(700); id = curId(); }
    await stopIfBlocked('step');
    if (id && id !== cur) { for (let i = 0; i < 6 && !known.get(id); i++) await sleep(500); await sleep(2200); moveFail = 0; return true; }
    moveFail++; return false;
  }
  // 먼 이동: 페이지 자체 검색창에 도로·동 이름을 넣고 첫 결과 → 지도에서 거리뷰 선(파란 선)을 눌러 들어감. (이 UI 는 미시험 — 못 찾으면 halt)
  async function searchJump(pt) {
    const box = p.locator('input[placeholder*="검색"], input.input_search, input[type="search"]').first();
    if (!(await box.count())) return false;
    await box.click({ timeout: 3000 }); await p.keyboard.press('Control+A'); await p.keyboard.type(`${plan.gu} ${pt.dong} ${pt.road || ''}`.trim(), { delay: 90 });
    await sleep(900); await p.keyboard.press('Enter'); await sleep(3500); await stopIfBlocked('search');
    const first = p.locator('li[class*="item"] a, [class*="search_item"], [class*="place_item"]').first();
    try { if (await first.count()) { await first.click({ timeout: 3000 }); await sleep(3500); } } catch {}
    await stopIfBlocked('search result');
    for (const [dx, dy] of [[0, 0], [0, 12], [0, -12], [12, 0], [-12, 0], [0, 24], [0, -24], [24, 0], [-24, 0], [30, 30], [-30, -30], [30, -30], [-30, 30]])
      for (const cx of [926, 700]) { await p.mouse.move(cx + dx, 430 + dy); await sleep(250); await p.mouse.click(cx + dx, 430 + dy); await sleep(2200); if (urlPan()) { await sleep(2500); return true; } }
    return false;
  }
  const here = () => known.get(curId());
  // 점 쪽으로 걸어감: 위치를 모르면 한 걸음으로 둘레 목록부터 받고, 가까워지지 않으면 포기
  async function travel(pt) {
    let noProg = 0, last = 1e9, jumped = false;
    for (let hop = 0; hop < 18; hop++) {
      let c = here();
      if (!c) { if (!(await step(urlPan()?.pan ?? 0))) { if (jumped || !(await searchJump(pt))) return null; jumped = true; } c = here(); if (!c) continue; }
      const d = distM(c, pt);
      if (d <= 12) return c;
      if (d > 250 && !jumped) { if (await searchJump(pt)) { jumped = true; continue; } return null; }
      if (d >= last - 1) noProg++; else noProg = 0; last = d;
      if (noProg >= 3 || moveFail >= 4) return null;
      const brg = (Math.atan2((pt.lon - c.lon) * 88300, (pt.lat - c.lat) * 110574) * 180 / Math.PI + 360) % 360;
      await step(brg);
    }
    return null;
  }
  async function spin(dir) {
    fs.mkdirSync(dir, { recursive: true });
    try { const sw = p.locator('button[aria-pressed="true"], [role="switch"][aria-checked="true"]').first(); if (await sw.count()) await sw.click({ timeout: 800 }); } catch {}
    const shots = []; let turned = 0, guard = 0, ppd = 6;
    if (!urlPan()) return shots;
    while (turned < 360 - 360 / STEPS / 2 && guard++ < STEPS * 3) {
      const a = urlPan(); if (!a) break;
      const file = `pan-${String(Math.round((a.pan % 360 + 360) % 360)).padStart(3, '0')}${Math.abs(a.tilt) >= 5 ? `-t${Math.round(a.tilt)}` : ''}.jpg`;
      if (shots.some((s) => s.file === file)) break;
      await p.screenshot({ path: path.join(dir, file), type: 'jpeg', quality: 88 }); shots.push({ file, ...a });
      const want = 360 / STEPS, dx = Math.round(want * ppd);
      await p.mouse.move(900, 420); await p.mouse.down();
      for (let k = 1; k <= 12; k++) { await p.mouse.move(900 - (dx * k) / 12, 420); await sleep(40); }
      await p.mouse.up(); await sleep(2600);
      const got = (((urlPan()?.pan ?? 0) - a.pan) % 360 + 540) % 360 - 180;
      if (Math.abs(got) > 2) ppd = Math.min(40, Math.max(1, ppd * (want / Math.abs(got))));
      turned += Math.abs(got) > 2 ? Math.abs(got) : 0;
    }
    return shots;
  }
  const verify = (dir, shots) => {
    const hs = new Set(); let bad = 0;
    for (const s of shots) { const buf = fs.readFileSync(path.join(dir, s.file)); hs.add(crypto.createHash('md5').update(buf).digest('hex')); if (buf.length < 25000) bad++; }
    if (shots.length < 7) return `shots ${shots.length} < 7`; if (hs.size < shots.length) return 'duplicate shots'; if (bad > 1) return `dark/empty ${bad}`; return null;
  };
  const st = rd(STATE, { next: {} }); let i = st.next[key] ?? 0, badStreak = 0, darkStreak = 0, done = 0;
  await stopIfBlocked('batch start');
  while (i < plan.points.length && Date.now() - t0 < maxMs) {
    if (freeGB() < MIN_FREE_GB) { console.log('disk < 5 GB — 이 묶음 멈춤 (8 GB 넘으면 루프가 다시 시작)'); break; }
    if (fs.existsSync(BLOCK)) { console.log('_blocked.txt 있음 — 멈춤'); await b.close(); process.exit(3); }
    while (os.freemem() / 1024 ** 3 < 2) await sleep(30e3);                                          // 남은 RAM 2 GB 아래면 점 사이에서 기다림 (오케스트레이터 2026-12-16: 4→2)
    fs.writeFileSync(OWNER, JSON.stringify({ owner: 'sweep', ts: new Date().toISOString() }));
    const pt = plan.points[i], tp = Date.now();
    await stopIfBlocked(`pre point ${pt.n}`);
    let rec = { plan: key, n: pt.n, gu: plan.gu, dong: pt.dong, road: pt.road, planned: { lat: pt.lat, lon: pt.lon }, dongTotal: dongTotal[pt.dong], ts: new Date().toISOString() };
    const fail = (why) => { rec = { ...rec, status: 'fail', why }; fs.appendFileSync(IDX, JSON.stringify(rec) + '\n'); console.log(pt.n, 'fail', why); badStreak++; };
    const pano = await travel(pt);
    if (!pano) fail('no route (in-page)');
    else {
      const d = distM(pano, pt);
      if (seen.has(pano.id)) { rec = { ...rec, status: 'dup', id: pano.id }; fs.appendFileSync(IDX, JSON.stringify(rec) + '\n'); console.log(pt.n, 'dup', pano.id); badStreak = 0; }
      else {
        const dir = path.join(ROOT, plan.gu, pt.dong, pano.id);
        for (const t of ['닫기']) { const el = p.getByRole('button', { name: t, exact: true }); if (await el.count()) { try { await el.first().click({ timeout: 800 }); } catch {} } }
        const shots = await spin(dir); await stopIfBlocked(`point ${pt.n} spin`, dir);
        const bad = shots.length ? verify(dir, shots) : 'no heading';
        if (bad) { fs.rmSync(dir, { recursive: true, force: true }); fail(bad); if (/dark|empty/.test(bad)) darkStreak++; }
        else {
          const m = meta[pano.id] || {}, dt = m.info?.photodate ?? known.get(pano.id)?.date;
          rec = { ...rec, status: 'ok', id: pano.id, lat: m.latitude ?? pano.lat, lon: m.longitude ?? pano.lon, altitude: m.altitude, offsetM: +d.toFixed(1), via: 'move', sec: Math.round((Date.now() - tp) / 1000), photodate: dt ?? '미상', dateMissing: dt ? undefined : true, camera_angle: m.camera_angle, shots };
          fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(rec, null, 1)); fs.appendFileSync(IDX, JSON.stringify(rec) + '\n');
          seen.add(pano.id); badStreak = 0; darkStreak = 0; done++; console.log(pt.n, pano.id, `${d.toFixed(1)} m`, dt, shots.length, 'shots');
        }
      }
    }
    i++; st.next[key] = i; fs.writeFileSync(STATE, JSON.stringify(st));
    if (darkStreak >= 3) { console.log('dark x3 — 차단 아님(오케스트레이터 2026-12-16): 5분 쉬고 계속'); darkStreak = 0; await sleep(5 * 60e3); }
    if (badStreak >= 3) { console.log('연속 3점 실패 — 정지하지 않고 계속(오케스트레이터 2026-12-16)'); badStreak = 0; }
    await sleep(Math.max(0, pointS * (0.9 + Math.random() * 0.5) - (Date.now() - tp)));
  }
  status(`- 이번 묶음: ${done}점 완료, ${Math.round((Date.now() - t0) / 60000)}분`); await b.close(); process.exit(0);
}
