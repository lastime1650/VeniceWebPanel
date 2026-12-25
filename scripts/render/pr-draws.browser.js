// 그리기 호출 (draw call) 을 갈래별로 셈 — 지금 카메라 시야 안 메시 × 재질 그룹 (인스턴스 메시는 1), 그림자 패스는 castShadow 따로
//  갈래: 가장 가까운 이름 있는 조상 (replica:… 아래는 그 아래 이름까지), 메시 이름 앞부분
(() => {
  const L = window.__lab, T = L.THREE, cam = L.camera, R = L.renderer;
  cam.updateMatrixWorld(true);
  const fr = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const by = {}; let total = 0, shadow = 0;
  const label = (o) => { const names = []; for (let g = o.parent; g; g = g.parent) if (g.name) names.push(g.name); names.reverse();
    const top = (names[0] || '(root)').replace(/--?\d+,-?\d+/, '-tile').replace(/:\w+$/, ''); const sub = (names[1] || o.name || o.type).replace(/\d+/g, '#'); return top + ' / ' + sub.slice(0, 40); };
  L.scene.traverse((o) => {
    if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite)) return;
    for (let g = o; g; g = g.parent) if (!g.visible) return;
    const geo = o.geometry; const n = Array.isArray(o.material) ? Math.max(1, (geo.groups || []).length) : 1;
    let vis = !o.frustumCulled;
    if (!vis) { if (!geo.boundingSphere) geo.computeBoundingSphere(); const s = geo.boundingSphere.clone().applyMatrix4(o.matrixWorld); vis = fr.intersectsSphere(s); }
    if (o.isInstancedMesh && o.count === 0) vis = false;
    const k = label(o); by[k] ??= { draws: 0, shadow: 0, meshes: 0, tris: 0 };
    if (vis) { by[k].draws += n; by[k].meshes++; total += n; by[k].tris += ((geo.index ? geo.index.count : geo.attributes.position?.count || 0) / 3) * (o.isInstancedMesh ? o.count : 1); }
    if (o.castShadow) { by[k].shadow += n; shadow += n; }
  });
  R.render(L.scene, cam);
  return { total, shadowCasters: shadow, rendererCalls: R.info.render.calls, top: Object.entries(by).sort((a, b) => b[1].draws - a[1].draws).slice(0, 25).map(([k, v]) => [k, v.draws, v.shadow, Math.round(v.tris / 1000) + 'k tris']) };
})()
