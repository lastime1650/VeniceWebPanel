// GPU 메모리 추정 (pr-align PR_EVAL): renderer.info.memory + 텍스처 바이트를 출처별로 (식물 아틀라스, PBR, 볼륨 3D, 그림자, 탐침, 합성 RT …)
(async () => {
  await new Promise((r) => setTimeout(r, 3000));
  const L = window.__lab, R = L.renderer, T = L.THREE;
  const BPP = (t) => { const ty = t.type, f = t.format;
    const ch = f === T.RedFormat || f === T.DepthFormat ? 1 : f === T.RGFormat ? 2 : f === T.RGBFormat ? 3 : 4;
    const b = ty === T.FloatType || ty === T.UnsignedIntType ? 4 : ty === T.HalfFloatType ? 2 : 1;
    return t.isCompressedTexture ? 1 : ch * b; };
  const size = (t) => { const im = t.image || t.source?.data || {}; const w = im.width || im.videoWidth || 0, h = im.height || 0, d = im.depth || 1;
    const mip = t.generateMipmaps !== false && !t.isData3DTexture && !t.isDataTexture ? 4 / 3 : 1; return { w, h, d, bytes: w * h * d * BPP(t) * mip * (t.isCubeTexture ? 6 : 1) }; };
  const src = (t) => { const im = t.image; const u = im?.src || im?.currentSrc || t.userData?.src || t.source?.data?.src || ''; return String(u).replace(/^https?:\/\/[^/]+/, ''); };
  const group = (t) => { const u = src(t);
    if (/plant-models|tree|leaf|bark/i.test(u)) return 'plants ' + (u.split('/')[2] || '');
    if (/textures\/pbr|polyhaven/i.test(u)) return 'pbr ' + (u.split('/')[3] || '');
    if (u) return 'img ' + u.split('/').slice(0, 3).join('/');
    if (t.isData3DTexture) return 'volume 3D (light volume)';
    if (t.isDepthTexture) return 'depth texture';
    if (t.isCanvasTexture || t.image instanceof HTMLCanvasElement) return 'canvas (signs/atlases)';
    if (t.isDataTexture) return 'data texture';
    return 'other ' + (t.name || t.constructor.name); };
  const seen = new Set(), rows = new Map();
  const add = (t, why) => { if (!t || !t.isTexture || seen.has(t)) return; seen.add(t); const s = size(t); const g = why || group(t); const r = rows.get(g) || { n: 0, bytes: 0, max: '' }; r.n++; r.bytes += s.bytes; if (!r.maxB || s.bytes > r.maxB) { r.maxB = s.bytes; r.max = `${s.w}x${s.h}${s.d > 1 ? 'x' + s.d : ''}`; } rows.set(g, r); };
  L.scene.traverse((o) => { for (const m of [].concat(o.material || [])) { for (const k in m) { const v = m[k]; if (v && v.isTexture) add(v); } const pp = R.properties.get(m); for (const u of Object.values(pp.uniforms || {})) if (u?.value?.isTexture) add(u.value); } if (o.isLight && o.shadow?.map) add(o.shadow.map.texture, 'shadow map ' + o.shadow.mapSize.x); });
  const env = L.scene.environment, bg = L.scene.background; if (env?.isTexture) add(env, 'scene env (PMREM)'); if (bg?.isTexture) add(bg, 'scene background');
  const pr = L.photoreal; const rt = (x, why) => { if (x?.texture) add(x.texture, why); if (x?.depthTexture) add(x.depthTexture, why + ' depth'); };
  if (pr?.composer) { rt(pr.composer.renderTarget1, 'composer RT'); rt(pr.composer.renderTarget2, 'composer RT'); }
  const out = [...rows.entries()].map(([g, r]) => ({ g, n: r.n, MB: +(r.bytes / 1048576).toFixed(1), largest: r.max })).sort((a, b) => b.MB - a.MB);
  const total = out.reduce((s, r) => s + r.MB, 0);
  let mem = null; try { mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null; } catch {}
  return { info: R.info.memory, programs: R.info.programs?.length, jsHeapMB: mem, textureMB: +total.toFixed(0), top: out.slice(0, 18) };
})()
