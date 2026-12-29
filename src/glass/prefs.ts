// 글래스 UI 설정 (이 브라우저에만 — localStorage)
const get = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
export const glassPrefs = {
  /** 성능 최적화 모드 (기본 켜짐): WebGL Liquid Glass 셰이더·DOM 스냅샷·중첩 blur 비활성화 */
  lite: () => get('glass.lite', '1') !== '0',
  setLite: (on: boolean) => set('glass.lite', on ? '1' : '0'),
  /** 화면을 바꿀 때 색 물결 (성능 최적화 모드에서는 자동 꺼짐) */
  sweep: () => !glassPrefs.lite() && get('glass.sweep', '1') === '1',
  setSweep: (on: boolean) => set('glass.sweep', on ? '1' : '0'),
};
