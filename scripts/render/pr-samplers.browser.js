// 시험: 그리기마다 쓰는 프로그램의 sampler 종류와 실제 묶인 텍스처 종류를 비교해, 엇갈린 것(INVALID_OPERATION: two textures of different types)을 찾음
// pr-align PR_EVAL 로: 한 프레임 그리며 엇갈린 그리기의 셰이더 이름·sampler 목록을 돌려줌
(async () => {
  if (window.__sbad) { const L0 = window.__lab; for (const p of L0.renderer.info.programs) window.__snames.set(p.program, p.name); return [...window.__sbad.entries()].map(([k, c]) => `${c}× ${k.replace(/^\[object WebGLProgram\]/, '')}`).slice(0, 20); }   // 두 번째부터: 모은 것만
  const L = window.__lab, gl = L.renderer.getContext();
  const T = { [gl.SAMPLER_2D]: '2D', [gl.SAMPLER_3D]: '3D', [gl.SAMPLER_CUBE]: 'CUBE', [gl.SAMPLER_2D_SHADOW]: '2DS', [gl.SAMPLER_2D_ARRAY]: '2DA', [gl.UNSIGNED_INT_SAMPLER_2D]: 'U2D', [gl.INT_SAMPLER_2D]: 'I2D' };
  const BIND = { '2D': gl.TEXTURE_BINDING_2D, '2DS': gl.TEXTURE_BINDING_2D, 'U2D': gl.TEXTURE_BINDING_2D, 'I2D': gl.TEXTURE_BINDING_2D, '3D': gl.TEXTURE_BINDING_3D, CUBE: gl.TEXTURE_BINDING_CUBE_MAP, '2DA': gl.TEXTURE_BINDING_2D_ARRAY };
  const names = new Map(); window.__snames = names;   // WebGLProgram → three 프로그램 이름
  for (const p of L.renderer.info.programs) names.set(p.program, p.name + (p.cacheKey ? '' : ''));
  const bad = new Map(); window.__sbad = bad;
  const samplerList = (prog) => { if (!prog) return ''; const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS), o = []; for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(prog, i), t = T[u.type]; if (t) o.push(`${u.name}:${t}@${gl.getUniform(prog, gl.getUniformLocation(prog, u.name))}`); } return o.join(','); };
  const check = (kind) => {
    const prog = gl.getParameter(gl.CURRENT_PROGRAM); if (!prog) return;
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS), units = new Map();
    for (let i = 0; i < n; i++) {
      const u = gl.getActiveUniform(prog, i), t = T[u.type]; if (!t) continue;
      const unit = gl.getUniform(prog, gl.getUniformLocation(prog, u.name));
      const prev = units.get(unit); units.set(unit, (prev ? prev + ',' : '') + `${u.name}:${t}`);
    }
    const clash = [...units.entries()].filter(([, s]) => new Set(s.split(',').map((x) => x.split(':')[1].replace(/^(U|I)?2DS?$/, '2D'))).size > 1);
    // 같은 unit 에 다른 종류가 둘 이상 = 오류 원인
    if (clash.length) {
      const key = (names.get(prog) || ('prog#' + (prog.__id ??= Math.random().toString(36).slice(2, 6)))) + ' | ' + clash.map(([u, s]) => `unit${u}=${s}`).join(' ; ');
      bad.set(key, (bad.get(key) || 0) + 1);
    }
  };
  const da = gl.drawArrays.bind(gl), de = gl.drawElements.bind(gl), dai = gl.drawArraysInstanced.bind(gl), dei = gl.drawElementsInstanced.bind(gl);
  gl.drawArrays = (...a) => { check('A'); const r = da(...a); if (window.__sErr !== false && gl.getError() === gl.INVALID_OPERATION) { const prog = gl.getParameter(gl.CURRENT_PROGRAM); const k = 'GLERR drawArrays ' + (names.get(prog) || 'unnamed') + ' ' + samplerList(prog); bad.set(k, (bad.get(k) || 0) + 1); } return r; };
  gl.drawElements = (...a) => { check('E'); return de(...a); };
  gl.drawArraysInstanced = (...a) => { check('AI'); return dai(...a); };
  gl.drawElementsInstanced = (...a) => { check('EI'); return dei(...a); };
  await new Promise((r) => setTimeout(r, 3000));
  for (const p of L.renderer.info.programs) names.set(p.program, p.name);
  // 훅은 남겨 둠: 이후 변형(지점 이동·탐침 굽기·PMREM)까지 모음 — 다음 PR_EVAL 이 모은 것을 돌려줌
  return [...bad.entries()].map(([k, c]) => `${c}× ${k}`).slice(0, 20);
})()
