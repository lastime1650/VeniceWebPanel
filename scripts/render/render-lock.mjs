// 무거운 렌더·빌드는 한 번에 하나 (모든 세션 공용, 2026-12-10 — vite 하나를 여럿이 두드려 페이지가 굶어 멈추던 것)
//  잠금 파일 node_modules/.cache/render-lock/.render-lock.<칸> = { pid, who, cmd, start, beat }. 쥔 쪽이 30 초마다 beat 를 고침.
//  (2026-12-10: 예전 자리 refs/render/ 는 vite(tailwind 소스 훑기)가 지켜봐서, beat 를 고칠 때마다 열린 maplab 페이지가 통째로 다시 읽혔음
//   → 30 초 넘게 도는 렌더·시험이 중간에 처음부터 다시 시작. node_modules 아래는 vite·tailwind 모두 안 봄)
//  pid 가 죽었거나 beat 가 15 분 넘게 멈추면 버려진 것으로 보고 가져감.
//  칸 수 RENDER_SLOTS (기본 1).
//  줄(lane): RENDER_LANE=blender 는 따로 도는 한 칸 줄 (2026-12-11, 메인). Blender 빌드·QA·Workbench 미리보기만 (한 번에 하나).
//   maplab·Edge 를 여는 것과 빌드는 반드시 기본 줄. public/ 쓰기는 RENDER_LANE=public + scripts/render/atomic_write.py (2026-12-11 22:30).
//  - 스크립트 안에서: import { acquireRenderLock } from '../render/render-lock.mjs'; await acquireRenderLock('pr-align');  (끝나면 저절로 풀림)
//  - 빌드 등 명령 감싸기: node scripts/render/render-lock.mjs run -- npm run build
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import os from 'node:os';

const LANE = (process.env.RENDER_LANE || '').replace(/[^a-z0-9_-]/gi, '').toLowerCase();
const BASE = path.resolve('node_modules', '.cache', 'render-lock');
//  트랙 분리 (2026-12-17 14:00, 사용자: 'Claude 는 별도로 작업. Codex 와 순차 처리는 빌드뿐. 까다로운 대기 규칙은 쓸모없다'):
//   Claude Code 가 띄운 프로세스(CLAUDECODE=1, 또는 RENDER_LOCK_TRACK=claude)는 모든 줄을 lane-claude-<줄> 로 따로 잡는다.
//   그래서 Codex 의 렌더·Blender 를 기다리지 않는다. 빌드(npm run build / vite build)만 공용 기본 줄에서 Codex 와 차례로 돈다.
//   Claude 의 main(렌더) 줄은 빈 RAM 4 GB 가 넘을 때 시작한다(iGPU 공유, Codex 렌더와 동시에 돌 수 있으므로).
const TRACK = (process.env.RENDER_LOCK_TRACK || (process.env.CLAUDECODE === '1' ? 'claude' : '')).replace(/[^a-z0-9_-]/gi, '').toLowerCase();
const RUNCMD = (() => { const k = process.argv.indexOf('--'); return k >= 0 ? process.argv.slice(k + 1).join(' ') : ''; })();
const IS_BUILD = /\b(run\s+build|vite(\.cmd)?\s+build)\b/i.test(RUNCMD);
const OWN = !!TRACK && !IS_BUILD;
const LANE_DIR = OWN ? `${TRACK}-${LANE || 'main'}` : LANE;
const DIR = LANE_DIR ? path.join(BASE, `lane-${LANE_DIR}`) : BASE;
//  RENDER_LANE=naver (2026-12-16, 오케스트레이터): 네이버 거리뷰 촬영 묶음 전용 한 칸 줄. 촬영은 이미 떠 있는 Edge 탭에 붙기만 하므로 기본 줄을 기다리지 않는다. 빈 RAM 2 GB 가 넘을 때 시작(완화).
//  2026-12-16 사용자: Codex 와 함께 쓰느라 여유 RAM 이 적다 → 촬영(naver) 2 GB, blender 3 GB 로 완화.
//  RENDER_LANE=smap (2026-12-17, 오케스트레이터): S-Map(smap.seoul.go.kr) 3D 화면 수집 전용 한 칸 줄. 따로 띄운 Edge 페이지 하나만 쓰고(네이버 Edge와 별개), 빈 RAM 3 GB 넘을 때 시작.
const LANE_MIN_FREE = LANE === 'blender3' ? 5 * 1024 ** 3 : LANE === 'blender2' ? 3 * 1024 ** 3 : LANE === 'blender' ? 3 * 1024 ** 3 : LANE === 'batch' ? 6 * 1024 ** 3 : LANE === 'naver' ? 1 * 1024 ** 3 : LANE === 'smap' ? 3 * 1024 ** 3 : 0;
const MIN_FREE = LANE ? LANE_MIN_FREE : OWN ? 4 * 1024 ** 3 : 0;   // blender 줄은 빈 RAM 4 GB 가 넘을 때만 (iGPU 가 시스템 RAM 을 씀)
//  RENDER_LANE=batch (2026-12-12, 메인): 서울 전역 일괄 생성(파이썬 등, 1 GB 넘게 쓰는 긴 작업)은 이 한 칸 줄로 — 한 번에 하나, 빈 RAM 6 GB 넘을 때 시작.
//   여러 세션의 일괄이 동시에 돌며 렌더 중 빈 RAM 이 0.6–1.0 GB 까지 떨어져 maplab 페이지가 죽던 것. 렌더(약 7.8 GB) + 일괄 하나(≤ 2.5 GB) + 바탕은 20.7 GB 에 들어감.
//  RENDER_LANE=public: public/ 쓰기(원자적 쓰기 도구 사용)끼리만 한 줄로 — 렌더를 기다리지 않음. 같은 json 을 고치는 쓰기가 겹치지 않게.
const LEGACY = path.resolve('refs', 'render');   // 옛 코드로 이미 돌고 있는 쪽이 쥔 잠금도 존중 (옮기는 동안만)
const SLOTS = Math.max(1, +(process.env.RENDER_SLOTS || 1));
// 버려진 잠금: 쥔 쪽은 30 초마다 beat → 2 분 넘게 멈추면 버려진 것 (pid 가 살아 있어도: Windows 는 pid 를 곧 다시 씀, 2026-12-10)
const STALE = 2 * 60 * 1000;
// 줄 표: 기다리는 쪽이 2 초마다 고침 → 30 초 넘게 안 고쳐졌으면 버려진 표 (멈춘 실행의 표가 다시 쓰인 pid 로 살아 있는 척하며 줄을 막던 것, 2026-12-10)
const TICKET_STALE = 30 * 1000;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
let held = null, beatTimer = null, heldMeta = null;
// 기록 (2026-12-11, 메인): 잡을 때마다 한 줄 → node_modules/.cache/render-lock/log.jsonl {who, lane, waitS, holdS, end} — 병목 측정용
function logHold() {
  if (!heldMeta) return;
  const e = Date.now(), m = heldMeta; heldMeta = null;
  try { fs.appendFileSync(path.join(BASE, 'log.jsonl'), JSON.stringify({ who: m.who.slice(0, 80), lane: m.lane, pid: process.pid, waitS: Math.round((m.s - m.q) / 1000), holdS: Math.round((e - m.s) / 1000), start: new Date(m.s).toISOString(), end: new Date(e).toISOString() }) + '\n'); } catch { /* 기록 실패는 무시 */ }
}

function tryTake(who) {
  for (let i = 0; i < SLOTS; i++) {
    const f = path.join(DIR, `.render-lock.${i}`);
    if (!LANE_DIR) try { const old = JSON.parse(fs.readFileSync(path.join(LEGACY, `.render-lock.${i}`), 'utf8')); if (alive(old.pid) && Date.now() - (old.beat || old.start) < STALE) continue; } catch { /* 없음 */ }
    try {
      const fd = fs.openSync(f, 'wx');
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, who, cmd: process.argv.slice(1).join(' ').slice(0, 200), start: Date.now(), beat: Date.now() })); fs.closeSync(fd);
      return f;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let cur = null; try { cur = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* 쓰는 중 */ }
      if (cur && (!alive(cur.pid) || Date.now() - (cur.beat || cur.start) > STALE)) { try { fs.unlinkSync(f); console.log(`render-lock: stale lock ${path.basename(f)} (pid ${cur.pid} ${cur.who}) removed`); } catch {} i--; }
    }
  }
  return null;
}
export function lockHolders() {
  const out = []; for (let i = 0; i < SLOTS; i++) { try { out.push(JSON.parse(fs.readFileSync(path.join(DIR, `.render-lock.${i}`), 'utf8'))); } catch {} } return out;
}
export function releaseRenderLock() {
  if (beatTimer) clearInterval(beatTimer); beatTimer = null;
  if (held) { try { const cur = JSON.parse(fs.readFileSync(held, 'utf8')); if (cur.pid === process.pid) fs.unlinkSync(held); } catch {} held = null; logHold(); }
}
/** 잠금을 얻을 때까지 기다림 (maxWaitMs 넘으면 오류) */
export async function acquireRenderLock(who, maxWaitMs = 3 * 60 * 60 * 1000) {
  if (held) return held;
  // 다시 들어오기: `render-lock run --` 이 이미 잠금을 쥐고 이 프로세스를 띄웠으면 그 잠금을 물려받음.
  //  (rv-drive 처럼 스스로 잠그는 도구를 run 으로 또 감싸면 러너가 쥔 잠금을 자식이 기다려 영원히 멈췄음 — 2026-12-11)
  const inherited = +(process.env.RENDER_LOCK_HELD || 0);
  if (inherited && alive(inherited) && lockHolders().some((h) => h.pid === inherited)) return `inherited:${inherited}`;
  fs.mkdirSync(DIR, { recursive: true });
  const t0 = Date.now(); let said = 0;
  // 줄 서기 (먼저 온 순서): 연속으로 도는 쪽(rv-compare 의 rv-align 줄)이 풀리자마자 다시 잡아 기다리는 쪽이 굶던 것 (2026-12-10)
  const Q = path.join(DIR, '.render-queue'); fs.mkdirSync(Q, { recursive: true });
  // RENDER_LOCK_FIRST=1: 줄 맨 앞('!' 는 숫자보다 앞에 정렬). 메인(오케스트레이터)의 기반 수정 전용 — 앞의 렌더를 무효로 만드는
  //  고장(예: vite 가 새 public 파일을 못 봄)을 고칠 때만 씀. 지금 쥔 작업은 끊지 않고 그다음 차례가 됨 (2026-12-12)
  const ticket = path.join(Q, `${process.env.RENDER_LOCK_FIRST === '1' ? '!' : ''}${String(Date.now()).padStart(14, '0')}-${process.pid}`);
  fs.writeFileSync(ticket, who);
  const dropTicket = () => { try { fs.unlinkSync(ticket); } catch {} };
  process.on('exit', dropTicket);
  const myTurn = () => {
    const live = fs.readdirSync(Q).sort().filter((f) => {
      const pid = +f.split('-')[1], fp = path.join(Q, f);
      let fresh = false; try { fresh = Date.now() - fs.statSync(fp).mtimeMs < TICKET_STALE; } catch { return false; }
      if (alive(pid) && fresh) return true;
      try { fs.unlinkSync(fp); console.log(`render-lock: stale ticket ${f} removed`); } catch {} return false;
    });
    return live.indexOf(path.basename(ticket)) < SLOTS;
  };
  while ((() => { try { const n = new Date(); fs.utimesSync(ticket, n, n); } catch { fs.writeFileSync(ticket, who); } return true; })() && !(myTurn() && (!MIN_FREE || os.freemem() > MIN_FREE) && (held = tryTake(who)))) {
    if (Date.now() - t0 > maxWaitMs) { dropTicket(); throw new Error('render-lock: waited too long'); }
    if (Date.now() - said > 60000) { said = Date.now(); console.log(`render-lock: waiting (${lockHolders().map((h) => `${h.who} pid ${h.pid} since ${new Date(h.start).toTimeString().slice(0, 5)}`).join('; ')}; queue ${fs.readdirSync(Q).length})`); }
    await new Promise((r) => setTimeout(r, 2000));
  }
  dropTicket();
  heldMeta = { who, lane: LANE_DIR || 'main', q: t0, s: Date.now() };
  beatTimer = setInterval(() => { try { const cur = JSON.parse(fs.readFileSync(held, 'utf8')); if (cur.pid === process.pid) { cur.beat = Date.now(); fs.writeFileSync(held, JSON.stringify(cur)); } } catch {} }, 30000);
  beatTimer.unref();
  process.on('exit', releaseRenderLock);
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { releaseRenderLock(); if (process.listenerCount(s) <= 1) process.exit(130); });   // 다른 정리(guardBrowser: Edge 닫기)가 있으면 그쪽이 끝냄
  return held;
}

// 명령 감싸기: node scripts/render/render-lock.mjs run -- <명령…>
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))) {
  const i = process.argv.indexOf('--');
  if (process.argv[2] === 'status') {
    console.log(JSON.stringify(lockHolders()));
    if (!LANE_DIR) for (const d of (fs.existsSync(BASE) ? fs.readdirSync(BASE) : []).filter((d) => d.startsWith('lane-'))) {
      const h = []; for (let k = 0; k < SLOTS; k++) { try { h.push(JSON.parse(fs.readFileSync(path.join(BASE, d, `.render-lock.${k}`), 'utf8'))); } catch {} }
      console.log(d, JSON.stringify(h));
    }
    process.exit(0);
  }
  if (process.argv[2] !== 'run' || i < 0) { console.log('usage: node scripts/render/render-lock.mjs run -- <command…> | status'); process.exit(1); }
  const cmd = process.argv.slice(i + 1);
  await acquireRenderLock(cmd.join(' ').slice(0, 60));
  // 다른 줄의 자식은 기본 잠금을 물려받지 않음: 그 안에서 maplab 을 열면 기본 줄에 다시 줄을 섬
  const env = LANE ? { ...process.env, RENDER_LANE: '', RENDER_LOCK_HELD: '' } : { ...process.env, RENDER_LOCK_HELD: String(process.pid) };
  const ch = spawn(cmd[0], cmd.slice(1), { stdio: 'inherit', shell: true, env });
  ch.on('exit', (c) => { releaseRenderLock(); process.exit(c ?? 1); });
}
