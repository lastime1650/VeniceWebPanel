(() => {
  // 검은 물체 시험 (렌더 세션 2026-12-10): 카메라 앞 2·10·30 m 에 알베도 0·거칠기 1·비금속 판. 화면 위치 고정 (NDC x −0.5/0/0.5, y −0.15), 크기 = 화면 높이의 8 %
  const L = window.__lab, T = L.THREE, cam = L.camera, scene = L.scene;
  const old = scene.getObjectByName('__black'); if (old) scene.remove(old);
  if (!window.__hazeOff && window.__fogSave && scene.fog) { [scene.fog.near, scene.fog.far] = window.__fogSave; window.__fogSave = null; }
  if (window.__blackOff) return 'removed';
  const g = new T.Group(); g.name = '__black';
  const mat = new T.MeshStandardMaterial({ color: 0x000000, roughness: 1, metalness: 0, envMapIntensity: 1, depthTest: false });   // 늘 보이게 (앞 물체에 가려도)
  const fwd = new T.Vector3(), right = new T.Vector3(), up = new T.Vector3();
  cam.updateMatrixWorld(); cam.matrixWorld.extractBasis(right, up, fwd); fwd.negate();
  const tv = Math.tan((cam.fov * Math.PI) / 360), th = tv * cam.aspect;
  [[2, -0.5], [10, 0], [30, 0.5]].forEach(([d, nx]) => {
    const s = 0.16 * tv * d;   // 화면 높이 8 %
    const m = new T.Mesh(new T.PlaneGeometry(s, s), mat);
    m.position.copy(cam.position).addScaledVector(fwd, d).addScaledVector(right, nx * th * d).addScaledVector(up, -0.15 * tv * d);
    m.quaternion.copy(cam.quaternion); m.castShadow = false; m.receiveShadow = true; m.renderOrder = 999; m.name = 'black' + d;
    g.add(m);
  });
  // 잎 재질 판: zelkovaM 잎 재질을 복제해 색 0 (지도·알파는 그대로) — 10 m, NDC (0, +0.3)
  let leaf = null; scene.traverse((o) => { if (!leaf && o.isInstancedMesh && /tree0:leaves/.test(o.name) && /zelkovaM/.test(o.parent?.name || '')) leaf = o; });
  if (!leaf) scene.traverse((o) => { if (!leaf && /leaves/.test(o.name) && o.material?.map) leaf = o; });
  if (leaf) {
    const lm = leaf.material.clone(); lm.color = new T.Color(0, 0, 0); lm.depthTest = false; lm.alphaTest = 0; lm.map = null; lm.transparent = false;
    Object.keys(leaf.material.userData || {}).forEach((k) => (lm.userData[k] = leaf.material.userData[k]));
    const d = 10, sz = 0.16 * tv * d, q = new T.Mesh(new T.PlaneGeometry(sz, sz), lm);
    q.position.copy(cam.position).addScaledVector(fwd, d).addScaledVector(up, 0.3 * tv * d); q.quaternion.copy(cam.quaternion); q.renderOrder = 999; q.name = 'leafBlack'; g.add(q);
    window.__leafInfo = { name: leaf.parent?.name + '/' + leaf.name, type: lm.type, rough: lm.roughness, metal: lm.metalness, emis: lm.emissive?.getHexString(), emisI: lm.emissiveIntensity, env: lm.envMapIntensity, side: lm.side, sheen: lm.sheen, trans: lm.transmission, defines: lm.defines, ud: Object.keys(lm.userData || {}) };
  }
  scene.add(g);
  L.photoreal?.accum?.reset?.();   // 시네마 누적: 판을 넣기 전 프레임과 섞이지 않게 (2026-12-10 첫 판 측정이 이것으로 틀림)
  if (window.__hazeOff && scene.fog) { window.__fogSave ??= [scene.fog.near, scene.fog.far]; scene.fog.near = 1e8; scene.fog.far = 2e8; }
  return { patches: 'black 2/10/30 m', leaf: window.__leafInfo || null };
})()
