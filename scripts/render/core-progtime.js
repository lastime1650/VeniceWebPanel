// 프로그램별 컴파일·링크 시간 계측 (render-core 2026-12-14, 오케스트레이터). page.addInitScript 로 넣음 — WebGL2 호출을 감쌈.
//  프로그램마다: 재질 종류(SHADER_TYPE/SHADER_NAME), 주요 define, 정점·조각 소스 길이, link 시각, 완료 시각(KHR COMPLETION_STATUS 폴링 또는 동기 질의가 돌아온 때),
//  주 스레드가 그 프로그램 때문에 막힌 시간(동기 질의 getProgramParameter/InfoLog/getShaderInfoLog/getUniformLocation… 합).
//  window.__progLog: [{ id, type, name, defs, vsLen, fsLen, pcss, linkAt, doneAt, compileMs, blockMs, blockMax }]
(() => {
  const P = WebGL2RenderingContext.prototype, src = new WeakMap(), info = new WeakMap(), log = (window.__progLog = []);
  let ext = null, seq = 0; const pend = new Set();
  const KEYS = /^(SHADOWMAP_TYPE_\w+|NUM_DIR_LIGHTS|NUM_DIR_LIGHT_SHADOWS|NUM_SPOT_LIGHTS|NUM_SPOT_LIGHT_SHADOWS|NUM_POINT_LIGHTS|NUM_POINT_LIGHT_SHADOWS|NUM_HEMI_LIGHTS|USE_SHADOWMAP|PR_TREE|PR_LEAF|USE_INSTANCING|USE_BATCHING|USE_MAP|USE_NORMALMAP|USE_ENVMAP|USE_TRANSMISSION|PHYSICAL|STANDARD|USE_FOG|FOG_EXP2|ESTATE_OBSERVED|CSM_CASCADES|NUM_CLIPPING_PLANES)\b(?:\s+(\S+))?/;
  const shSrc = P.shaderSource; P.shaderSource = function (sh, s) { src.set(sh, s); return shSrc.call(this, sh, s); };
  const att = P.attachShader; P.attachShader = function (pr, sh) { const i = info.get(pr) || { shaders: [] }; i.shaders.push(sh); info.set(pr, i); return att.call(this, pr, sh); };
  const poll = (gl) => {
    if (!pend.size) return;
    for (const pr of pend) { let ok = false; try { ok = ext && gl.getProgramParameter.__orig.call(gl, pr, 0x91b1); } catch {} if (ok) done(pr); }
    if (pend.size) setTimeout(() => poll(gl), 8);
  };
  const done = (pr) => { const i = info.get(pr); if (i && i.rec && i.rec.doneAt == null) { i.rec.doneAt = Math.round(performance.now()); i.rec.compileMs = i.rec.doneAt - i.rec.linkAt; } pend.delete(pr); };
  const link = P.linkProgram; P.linkProgram = function (pr) {
    if (!ext) { try { ext = this.getExtension('KHR_parallel_shader_compile'); } catch {} }
    const i = info.get(pr) || { shaders: [] }; info.set(pr, i);
    const ss = i.shaders.map((sh) => src.get(sh) || ''); const vs = ss.find((x) => /gl_Position/.test(x)) || ss[0] || '', fs = ss.find((x) => x !== vs) || '';
    const defs = {}; for (const line of fs.split('\n', 400)) { const m = line.match(/^\s*#define\s+(.*)$/); if (m) { const k = m[1].match(KEYS); if (k) defs[k[1]] = k[2] ?? 1; } }
    const rec = { id: ++seq, type: (fs.match(/#define SHADER_TYPE (\S+)/) || [])[1] || '', name: (fs.match(/#define SHADER_NAME (\S+)/) || [])[1] || '',
      defs, vsLen: vs.length, fsLen: fs.length, pcss: /prPcss|prDisk|prBlocker/i.test(fs), pr: /vPrW/.test(fs), linkAt: Math.round(performance.now()), doneAt: null, compileMs: null, blockMs: 0, blockMax: 0 };
    i.rec = rec; log.push(rec); pend.add(pr); try { pr.__rec = rec; } catch {}
    if (fs.length > 150000 && (window.__bigSrc ??= []).length < 3) window.__bigSrc.push({ id: rec.id, vs, fs });   // 무거운 프로그램 소스 (분석용)
    const r = link.call(this, pr); setTimeout(() => poll(this), 0); return r;
  };
  // 동기 질의: 주 스레드가 막힌 시간을 프로그램에 붙임 (질의가 돌아오면 그 프로그램은 끝난 것)
  const wrapP = (k) => { const o = P[k]; const f = function (pr, ...a) { const t = performance.now(); const r = o.call(this, pr, ...a); const d = performance.now() - t; const i = info.get(pr);
      if (i && i.rec && !(k === 'getProgramParameter' && a[0] === 0x91b1)) { i.rec.blockMs += d; i.rec.blockMax = Math.max(i.rec.blockMax, d); if (d > 1 || k === 'getProgramInfoLog') done(pr); } return r; }; f.__orig = o; P[k] = f; };
  for (const k of ['getProgramParameter', 'getProgramInfoLog', 'getUniformLocation', 'getActiveUniform', 'getActiveAttrib', 'getAttribLocation', 'useProgram']) wrapP(k);
  const shInfo = P.getShaderInfoLog; P.getShaderInfoLog = function (sh) { const t = performance.now(); const r = shInfo.call(this, sh); window.__shBlock = (window.__shBlock || 0) + performance.now() - t; return r; };
})();
