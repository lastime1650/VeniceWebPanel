// 글래스 UI 시험판 설정 (이 브라우저에만 — localStorage)
const get = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
export const glassPrefs = {
  /** 화면을 바꿀 때 색 물결 */
  sweep: () => get('glass.sweep', '1') === '1',
  setSweep: (on: boolean) => set('glass.sweep', on ? '1' : '0'),
};
