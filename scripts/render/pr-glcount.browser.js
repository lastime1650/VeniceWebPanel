// GL INVALID_OPERATION 누계 (처음 부를 때 감싸기 설치, 그 뒤엔 지금까지의 수) — 변형 사이 차이 = 그 변형의 오류 수
(() => {
  const R = window.__lab.renderer, gl = R.getContext();
  if (window.__glc) return window.__glc.n;
  window.__glc = { n: 0 };
  const rbd = R.renderBufferDirect.bind(R);
  R.renderBufferDirect = (...a) => { const r = rbd(...a); if (gl.getError() === gl.INVALID_OPERATION) window.__glc.n++; return r; };
  return 0;
})()
