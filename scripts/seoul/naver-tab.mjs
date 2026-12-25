// 네이버지도: Edge(9333, 프로필 data/naver-edge-profile) 하나를 계속 쓴다.
//  사용자 2026-12-11: 촬영할 때마다 새 Edge 를 띄우면 빈 프로필이라 로그인 창이 계속 뜬다.
//  사용자 2026-12-16: 탭도 고정한다. 새 탭·새 페이지를 만들지 않고, URL 로 페이지를 새로 열지도 않는다.
//    (16:11 정지 전에 묶음 시작과 점 이동 절반이 URL 새로 열기였다. 잦은 페이지 로드는 자동 접근으로 보여 캡차를 부른다.)
//  사용자 2026-12-17 14:00: "Claude 는 별도로 작업한다. Codex 와 순차 처리는 빌드뿐. 까다로운 대기 규칙은 쓸모없다."
//    → 같은 Edge 안에 고정 지도 창을 둘 둔다. Codex(기본) 창과 Claude 창(window.name = 'claude-t1').
//      서로의 창은 건드리지 않고, 임대(_tab-owner.json)나 대기 없이 각자 찍는다.
//  규칙(이 파일이 강제한다):
//   - Edge(9333)가 떠 있지 않으면 새로 띄우지 않고 멈춘다. 사용자가 직접 띄운다.
//   - owner 'claude'(NAVER_TAB=claude): 표시가 'claude-t1'인 map.naver.com 탭이 정확히 하나여야 한다.
//     owner 기본(Codex 등): 표시가 없는 map.naver.com 탭이 정확히 하나여야 한다. 아니면 멈춘다. 새 탭을 만들지 않는다.
//     Claude 창은 한 번만 scripts/seoul/naver-tab-claude-setup.mjs 로 만든다(유일한 URL 로드).
//   - 돌려주는 탭에서 goto·reload·goBack·goForward 와 newPage 는 막혀 있다(부르면 오류).
//     이동은 열린 거리뷰 안에서만: 화살표·클릭·드래그, 미니맵 클릭, 페이지 자체 검색창.
//   - 클릭으로 열린 새 창(팝업)은 바로 닫는다. 주소에 '#claude-t1'이 있거나, 주소가 비어 있다가 8초 안에 표시 'claude-t1'을 얻은 창은 Claude 창이라 두고 간다.
//   - 끝나면 b.close() = CDP 연결 끊기만 (창·탭·로그인 유지).
//    import { naverTab } from './naver-tab.mjs';
//    const { b, p } = await naverTab();            // Codex·기본 창
//    const { b, p } = await naverTab({ owner: 'claude' });   // 또는 NAVER_TAB=claude
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';

const PORT = 9333;
export const CLAUDE_TAG = 'claude-t1';
const up = async () => { try { return (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok; } catch { return false; } };
const forbid = (what) => () => { throw new Error(`naver-tab: ${what} 금지 (사용자 2026-12-16: 탭 고정, 페이지 새로 열기 없음)`); };
const tagOf = async (pg) => { try { return await pg.evaluate(() => window.name); } catch { return ''; } };
const isClaude = async (pg) => pg.url().includes(`#${CLAUDE_TAG}`) || (await tagOf(pg)) === CLAUDE_TAG;

export async function naverTab({ width = 1400, height = 860, owner = process.env.NAVER_TAB || '' } = {}) {
  if (!(await up())) throw new Error('naver-tab: 네이버용 Edge(9333)가 없음. 새로 띄우지 않는다. 사용자에게 알리고 멈출 것');
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const ctx = b.contexts()[0];
  const maps = (ctx?.pages() ?? []).filter((pg) => pg.url().startsWith('https://map.naver.com'));
  const claude = [];
  for (const pg of maps) claude.push(await isClaude(pg));
  const wantClaude = owner === 'claude';
  const mine = maps.filter((_, i) => claude[i] === wantClaude);
  if (mine.length !== 1) {
    await b.close();
    throw new Error(`naver-tab: ${wantClaude ? "Claude('claude-t1')" : '기본(표시 없음)'} 네이버지도 탭이 ${mine.length}개. 정확히 하나여야 한다. 새 탭을 만들지 않는다. 멈추고 알릴 것`);
  }
  const p = mine[0];
  p.goto = forbid('URL 이동(goto)'); p.reload = forbid('새로고침(reload)');
  p.goBack = forbid('뒤로 가기'); p.goForward = forbid('앞으로 가기');
  ctx.newPage = forbid('새 탭(newPage)'); b.newPage = forbid('새 탭(newPage)');
  // 클릭이 새 창(target=_blank, window.open)을 열면 닫는다(2026-12-17 02:00 사고). Claude 창 만들기와 겹치지 않게 8초 뒤 표시를 보고 판단한다.
  ctx.on('page', async (pg) => {
    if (pg === p) return;
    const u = pg.url();
    if (u.includes(`#${CLAUDE_TAG}`)) return;
    if (!u || u === 'about:blank') {   // 주소가 아직 없으면(새로 만드는 중) 최대 8초 기다린 뒤 표시를 본다
      await pg.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => {});
      if (pg.isClosed() || (await isClaude(pg))) return;
    }
    const line = `${new Date().toISOString()} naver-tab: 새 창 닫음 ${pg.url()} (호출: ${process.argv.slice(1).join(' ')})\n`;
    import('node:fs').then((fs) => fs.appendFileSync('C:/VeniceWeb/refs/roadview/seoul/_popups.log', line)).catch(() => {});
    console.warn(line.trim());
    pg.close().catch(() => {});
  });
  await p.setViewportSize({ width, height });
  await p.bringToFront();
  return { b, p, ctx };
}
