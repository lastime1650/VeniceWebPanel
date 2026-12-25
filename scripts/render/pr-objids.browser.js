// 물체 갈래 그림 (렌더 세션 2026-12-10): 지금 카메라로 모든 메시를 고유 색으로 그려, 상자(box) 안 화소를 물체·재질별로 셈.
//  잎처럼 알파로 잘라내는 재질은 원래 map·alphaTest 를 그대로 써 실루엣이 같게. 결과: 상자 안 [{물체, 재질, 화소}] (많은 순)
//  pr-align 의 'objs' 변형이 부름: window.__objBox = [x0,y0,x1,y1] (화면 비율)
(() => {
  const L = window.__lab, R = L.renderer, T = L.THREE, scene = L.scene, cam = L.camera;
  const box = window.__objBox || [0, 0, 1, 1];
  const meshes = [], saved = [], hidden = [];
  scene.traverse((o) => { if ((o.isMesh || o.isInstancedMesh) && o.visible) meshes.push(o); else if ((o.isSprite || o.isLine || o.isPoints) && o.visible) { hidden.push(o); o.visible = false; } });
  const cache = new Map();
  meshes.forEach((m, i) => {
    const id = i + 1, col = new T.Color().setRGB((id & 255) / 255, ((id >> 8) & 255) / 255, ((id >> 16) & 255) / 255, T.LinearSRGBColorSpace);
    const mats = [].concat(m.material);
    const sub = mats.map((om) => {
      const bm = new T.MeshBasicMaterial({ color: col, side: om.side, map: om.alphaTest > 0 || om.transparent ? om.map : null, alphaTest: om.alphaTest || (om.transparent ? 0.5 : 0), transparent: false, depthWrite: true, depthTest: true, toneMapped: false, fog: false });
      if (bm.map) bm.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n  diffuseColor.a *= texture2D( map, vMapUv ).a;\n#endif'); };   // map 은 알파(잘라내기)만 — 색을 곱하면 id 가 깨짐
      bm.customProgramCacheKey = () => 'objid' + (bm.map ? 'A' : '');
      return bm;   // 렌더 타깃엔 출력 색공간 변환이 없음: 색 값 = id 그대로 (sRGB 로 바꾸면 id 가 깨짐)
    });
    saved.push([m, m.material]); m.material = Array.isArray(m.material) ? sub : sub[0];
  });
  const prevBg = scene.background, prevFog = scene.fog, prevTM = R.toneMapping, prevOCS = R.outputColorSpace;
  scene.background = null; scene.fog = null; R.toneMapping = T.NoToneMapping; R.outputColorSpace = T.LinearSRGBColorSpace;
  const w = R.domElement.width, h = R.domElement.height, rt = new T.WebGLRenderTarget(w, h, { samples: 0 });
  R.setRenderTarget(rt); R.setClearColor(0x000000, 1); R.clear(); R.render(scene, cam);
  const x0 = Math.floor(box[0] * w), x1 = Math.ceil(box[2] * w), y0 = Math.floor(box[1] * h), y1 = Math.ceil(box[3] * h);
  const bw = x1 - x0, bh = y1 - y0, px = new Uint8Array(bw * bh * 4);
  R.readRenderTargetPixels(rt, x0, h - y1, bw, bh, px);   // 아래에서 위로 읽음
  R.setRenderTarget(null); rt.dispose();
  for (const [m, mat] of saved) m.material = mat;
  for (const o of hidden) o.visible = true;
  scene.background = prevBg; scene.fog = prevFog; R.toneMapping = prevTM; R.outputColorSpace = prevOCS;
  const cnt = new Map(); let sky = 0;
  for (let i = 0; i < px.length; i += 4) { const id = px[i] | (px[i + 1] << 8) | (px[i + 2] << 16); if (!id) { sky++; continue; } cnt.set(id, (cnt.get(id) || 0) + 1); }
  const total = bw * bh, rows = [];
  for (const [id, n] of cnt) {
    const m = meshes[id - 1]; if (!m) { rows.push({ obj: 'id?' + id, n }); continue; }
    let top = m; const chain = []; while (top.parent && top.parent !== scene) { chain.unshift(top.parent.name || top.parent.type); top = top.parent; }
    const om = [].concat(saved.find((s) => s[0] === m)[1])[0];
    rows.push({ n, pct: +(100 * n / total).toFixed(1), obj: `${chain.slice(0, 3).join('/')}/${m.name || m.type}${m.isInstancedMesh ? ` [inst ${m.count}]` : ''}`, mat: `${om.type} ${om.name || ''}`.trim(), pbr: om.userData?.pbr || '', treeAO: !!om.userData?.treeAO, pr: !!om.userData?.__pr, alphaTest: om.alphaTest, map: (om.map?.image?.src || om.map?.name || '').replace(/^https?:\/\/[^/]+/, '').slice(-60) });
  }
  rows.sort((a, b) => b.n - a.n);
  return { box, px: total, skyPx: sky, rows: rows.slice(0, 25) };
})()
