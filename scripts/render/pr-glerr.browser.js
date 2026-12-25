// 시험: GL INVALID_OPERATION 이 난 그리기의 물체·재질 (renderBufferDirect 를 감싸 지금 그리는 것을 기억)
(async () => {
  const L = window.__lab, R = L.renderer, gl = R.getContext();
  if (window.__gerr) return [...window.__gerr.entries()].map(([k, c]) => `${c}× ${k}`).slice(0, 15);
  const bad = new Map(); window.__gerr = bad; let cur = null;
  const rbd = R.renderBufferDirect.bind(R);
  R.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    cur = { camera, material, object, scene };
    const r = rbd(camera, scene, geometry, material, object, group);
    if (gl.getError() === gl.INVALID_OPERATION) {
      const m = material, pp = R.properties.get(m); let top = object; while (top.parent && top.parent.parent) top = top.parent;
      const k = `cam=${camera.type}${camera.parent?.type === 'CubeCamera' || camera.parent?.isCubeCamera ? '(cube)' : ''} rt=${R.getRenderTarget() ? (R.getRenderTarget().isWebGLCubeRenderTarget ? 'cube' : 'rt') : 'screen'} override=${!!scene?.overrideMaterial} mat=${m.type}/${m.name || '-'} ck=${(m.customProgramCacheKey?.() || '').slice(0, 30)} pr=${!!m.userData.__pr} uni=${Object.keys(pp.uniforms || {}).filter((x) => /^u[A-Z]|^prVol/.test(x)).join(',')} list=${(pp.uniformsList || []).filter((u) => /^u[A-Z]|^prVol/.test(u.id)).map((u) => u.id).join(',')} obj=${top.name}/${object.name}`;
      bad.set(k, (bad.get(k) || 0) + 1);
    }
    return r;
  };
  await new Promise((r) => setTimeout(r, 3000));
  return [...bad.entries()].map(([k, c]) => `${c}× ${k}`).slice(0, 15);
})()
