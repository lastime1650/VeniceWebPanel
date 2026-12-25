// 시험: 프로그램에는 있는데 재질 uniforms 에 없는 sampler (= 값이 안 들어가 unit 0~2 에 남아 다른 종류와 겹침) 를 가진 재질 찾기
(async () => {
  await new Promise((r) => setTimeout(r, 4000));
  const L = window.__lab, R = L.renderer, out = new Map();
  L.scene.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    for (const m of [].concat(o.material)) {
      const pp = R.properties.get(m); const prog = pp.currentProgram; if (!prog) continue;
      const map = prog.getUniforms().map; const missing = Object.keys(map).filter((k) => /^u(Signs|Names|Rooms)$/.test(k) && !(pp.uniforms && pp.uniforms[k]));
      if (!missing.length) continue;
      let top = o; while (top.parent && top.parent !== L.scene) top = top.parent;
      const key = `${m.type} name=${m.name || '-'} ck=${(m.customProgramCacheKey?.() || '').slice(0, 40)} ownObc=${Object.getOwnPropertyNames(m).filter((k) => /Obc|onBefore/.test(k)).join('/')} pr=${!!m.userData.__pr} pbr=${m.userData.pbr || '-'} missing=${missing.join(',')} has=${Object.keys(pp.uniforms || {}).filter((k) => /^u[A-Z]/.test(k)).join(',')} layer=${top.name}/${o.name}`;
      out.set(key, (out.get(key) || 0) + 1);
    }
  });
  return [...out.entries()].map(([k, c]) => `${c}× ${k}`).slice(0, 15);
})()
