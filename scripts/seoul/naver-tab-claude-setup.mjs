// Claude 전용 네이버지도 창을 한 번만 만든다 (사용자 2026-12-17 14:00: Claude 는 Codex 와 별도로 작업, 대기 규칙 없음).
//  같은 Edge(9333, 로그인 프로필)에 새 창을 하나 열고 window.name = 'claude-t1' 로 표시한다. 이 창을 여는 것이 유일한 URL 로드다.
//  그 뒤 Claude 촬영은 naverTab({ owner: 'claude' }) 로 이 창만 쓰고, Codex 창(표시 없음)은 건드리지 않는다.
//  두 창은 화면에 나란히 둔다(가려진 창은 Edge 가 그리기를 멈추므로).
//  옛 naver-tab.mjs(새 창을 바로 닫음)를 불러온 프로세스가 붙어 있으면 이 창이 닫히므로, 그런 프로세스가 끝날 때까지 기다린다(한 번만).
//    node scripts/seoul/naver-tab-claude-setup.mjs
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { CLAUDE_TAG } from './naver-tab.mjs';

const PORT = 9333;
const TAB_FILE = 'C:/VeniceWeb/scripts/seoul/naver-tab.mjs';
const OUT = 'C:/VeniceWeb/refs/roadview/seoul/_claude-tab.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function oldAttached() {   // 새 naver-tab.mjs 보다 먼저 시작한 네이버 촬영 프로세스
  const since = fs.statSync(TAB_FILE).mtimeMs;
  const ps = "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { '{0}|{1}|{2}' -f $_.ProcessId, $_.CreationDate.ToString('o'), $_.CommandLine }";
  const out = execSync(`powershell.exe -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, { encoding: 'utf8' });
  return out.split(/\r?\n/).filter(Boolean).map((l) => l.split('|')).filter(([pid, t, cmd]) =>
    cmd && /capture|naver|rv-seoul|rv-capture|bld-discover|signs/i.test(cmd) && !/naver-tab-claude-setup/.test(cmd) && Date.parse(t) < since && Number(pid) !== process.pid);
}

const up = async () => { try { return (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok; } catch { return false; } };
if (!(await up())) { console.error('네이버용 Edge(9333)가 없음. 새로 띄우지 않는다.'); process.exit(2); }

for (let i = 0; ; i++) {
  const old = oldAttached();
  if (!old.length) break;
  if (i === 0) console.log(`옛 naver-tab 을 쓰는 프로세스 ${old.length}개가 끝나기를 기다림:`, old.map((o) => o[0]).join(','));
  if (i > 120) { console.error('30분 넘게 옛 프로세스가 남음. 멈춤.'); process.exit(3); }
  await sleep(15000);
}

const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const ctx = b.contexts()[0];
const tagOf = async (pg) => { try { return await pg.evaluate(() => window.name); } catch { return ''; } };
const maps = ctx.pages().filter((pg) => pg.url().startsWith('https://map.naver.com'));
for (const pg of maps) if ((await tagOf(pg)) === CLAUDE_TAG) { console.log('Claude 창이 이미 있음:', pg.url()); await b.close(); process.exit(0); }
const base = maps.find(Boolean);
if (!base) { console.error('기본 네이버지도 탭이 없음. 멈춤.'); await b.close(); process.exit(4); }

const s = await b.newBrowserCDPSession();
const { targetId } = await s.send('Target.createTarget', { url: `https://map.naver.com/p/#${CLAUDE_TAG}`, newWindow: true });
let mine = null;
for (let i = 0; i < 60 && !mine; i++) { await sleep(500); mine = ctx.pages().find((pg) => pg.url().includes(`#${CLAUDE_TAG}`)) || null; }
if (!mine) { console.error('새 창을 찾지 못함'); await b.close(); process.exit(5); }
await mine.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
await mine.evaluate((t) => { window.name = t; }, CLAUDE_TAG);

// 두 창을 화면에 나란히 (가려지면 그리기가 멈춤)
const scr = await base.evaluate(() => ({ w: screen.availWidth, h: screen.availHeight, x: screen.availLeft || 0, y: screen.availTop || 0 }));
const half = Math.floor(scr.w / 2);
const baseSession = await ctx.newCDPSession(base);
const { targetInfo } = await baseSession.send('Target.getTargetInfo');
const wBase = await s.send('Browser.getWindowForTarget', { targetId: targetInfo.targetId });
const wMine = await s.send('Browser.getWindowForTarget', { targetId });
for (const [w, left] of [[wBase.windowId, scr.x], [wMine.windowId, scr.x + half]]) {
  await s.send('Browser.setWindowBounds', { windowId: w, bounds: { windowState: 'normal' } }).catch(() => {});
  await s.send('Browser.setWindowBounds', { windowId: w, bounds: { left, top: scr.y, width: half, height: scr.h } });
}
fs.writeFileSync(OUT, JSON.stringify({ created: new Date().toISOString(), targetId, windowId: wMine.windowId, codexWindowId: wBase.windowId, screen: scr }, null, 1));
console.log('Claude 창을 만들었음:', targetId, '창', wMine.windowId, '화면', scr);
await b.close();
