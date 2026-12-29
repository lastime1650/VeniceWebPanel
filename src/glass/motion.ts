// 움직임 줄이기(prefers-reduced-motion)를 무시하고 유리 효과를 늘 움직이게 (사용자 요청 2026-12-11: 데스크톱도 폰처럼)
//  이 PC 는 Windows '애니메이션 효과'가 꺼져 있어 브라우저가 reduce 를 알림 → Liquid Glass 가 모든 스프링을 멈춤.
//  엔진 파일(components/liquid-glass)은 고치지 않음 — 그 파일들이 묻는 matchMedia 와 넣는 <style> 의 @media 만 바꿔 줌.
//  설정 → '움직임: OS 설정 따르기' 를 고르면 (localStorage glass.motion = 'os') 아무것도 하지 않음.
import { glassPrefs } from './prefs';

const KEY = 'glass.motion';
export const motionForced = () => {
  if (glassPrefs.lite()) return false;
  try { return localStorage.getItem(KEY) !== 'os'; } catch { return true; }
};
export function setMotionMode(mode: 'force' | 'os') {
  try { localStorage.setItem(KEY, mode); } catch {}
  location.reload();
}

const REDUCE = /prefers-reduced-motion\s*:\s*reduce/i;
const NOPREF = /prefers-reduced-motion\s*:\s*no-preference/i;
const REDUCE_G = /prefers-reduced-motion\s*:\s*reduce/gi;
const NOPREF_G = /prefers-reduced-motion\s*:\s*no-preference/gi;

function fakeList(media: string, matches: boolean): MediaQueryList {
  const noop = () => {};
  return {
    matches, media, onchange: null,
    addListener: noop, removeListener: noop, addEventListener: noop, removeEventListener: noop,
    dispatchEvent: () => false,
  } as MediaQueryList;
}

/** CSS 글에서 움직임 줄이기 조건을 '절대 안 맞음'으로, 움직임 허용 조건을 '늘 맞음'으로 */
const rewrite = (css: string) => css.replace(REDUCE_G, 'min-width:999999px').replace(NOPREF_G, 'min-width:0px');

function fixStyle(el: HTMLStyleElement) {
  const t = el.textContent;
  if (t && (REDUCE.test(t) || NOPREF.test(t))) el.textContent = rewrite(t);
}
function fixSheets() {
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }   // 다른 출처 스타일 (글꼴 등)
    const walk = (list: CSSRuleList) => {
      for (const r of Array.from(list)) {
        if (r instanceof CSSMediaRule) {
          const m = r.media.mediaText;
          if (REDUCE.test(m) || NOPREF.test(m)) r.media.mediaText = rewrite(m);
          walk(r.cssRules);
        } else if ('cssRules' in r && (r as CSSGroupingRule).cssRules) walk((r as CSSGroupingRule).cssRules);
      }
    };
    walk(rules);
  }
}

if (typeof window !== 'undefined') {
  const real = window.matchMedia.bind(window);
  const forceMotion = motionForced();
  window.matchMedia = (q: string) => {
    // 스튜디오는 늘 어두운 화면: 성능 최적화 모드에서도 OS 가 밝은 모드여도 어두움으로 답함 (라이브러리의 글자·유리 색이 판과 맞게)
    if (/prefers-color-scheme\s*:\s*dark/i.test(q)) return fakeList(q, true);
    if (/prefers-color-scheme\s*:\s*light/i.test(q)) return fakeList(q, false);
    if (forceMotion) {
      if (REDUCE.test(q)) return fakeList(q, false);
      if (NOPREF.test(q)) return fakeList(q, true);
    }
    return real(q);
  };
  if (forceMotion) {
    // 라이브러리가 넣는 <style> (React 19 가 head 로 올림)과 개발 서버의 CSS <style>
    const mo = new MutationObserver((recs) => {
      for (const r of recs) {
        r.addedNodes.forEach((n) => {
          if (n instanceof HTMLStyleElement) fixStyle(n);
          else if (n instanceof HTMLLinkElement && n.rel === 'stylesheet') n.addEventListener('load', fixSheets, { once: true });
        });
        if (r.type === 'characterData' && r.target.parentNode instanceof HTMLStyleElement) fixStyle(r.target.parentNode);
      }
    });
    mo.observe(document.head, { childList: true, subtree: true, characterData: true });
    document.querySelectorAll('style').forEach((s) => fixStyle(s));
    // 빌드된 CSS 파일 (<link>)
    if (document.readyState === 'complete') fixSheets();
    else window.addEventListener('load', fixSheets, { once: true });
    document.documentElement.dataset.glassMotion = 'force';
  }
}
