// 재질 갈래 그림 (심사 가림판): 지금 카메라로 장면을 갈래 색 하나씩으로 그려 PNG dataURL 을 돌려줌 — pr-align 'ids' 변형이 씀
//  원래 재질을 그대로 그림 (셰이더 안 버림·잘라냄·알파가 그대로 — 예: 도로를 뚫는 보도판) + 빛 고리의 굽기 모드 4:
//   R = 갈래 코드 (inject.ts idCode: 1 잎 2 줄기 3 유리 4 아스팔트 5 보도 6 콘크리트벽 0 모름), G = 세계 법선 y, B = 알베도 밝기
//  고리가 안 달린 재질(MeshBasic 등)은 '기타'로 칠함, 곱하기 자국 판은 숨김
//  갈래 (IDS_PALETTE — pr-metrics.py 와 같음):
//   0 하늘  1 잎  2 줄기  3 유리  4 아스팔트  5 노면 표시  6 보도·바닥  7 천장  8 콘크리트·무채 벽  9 기타·색 있는 세운 면
(async () => {
  const L = window.__lab, THREE = L.THREE, PR = window.__prPR, R = L.renderer, scene = L.scene, cam = L.camera;
  const PAL = [[0, 0, 255], [0, 200, 0], [120, 70, 20], [0, 255, 255], [60, 60, 60], [255, 255, 0], [200, 120, 200], [255, 0, 0], [180, 180, 180], [255, 128, 0]];
  const other = new THREE.MeshBasicMaterial({ color: new THREE.Color(9 / 15, 0.5, 0.5), toneMapped: false, fog: false });
  const saved = [];
  scene.traverse((o) => {
    if (!o.visible) return;
    if (o.isSprite || o.isLine || o.isPoints) { saved.push([o, 'v', true]); o.visible = false; return; }
    if (!o.isMesh) return;
    const mats = [].concat(o.material);
    if (mats.every((m) => !m || m.blending === THREE.MultiplyBlending || (m.transparent && m.depthWrite === false && !m.transmission))) { saved.push([o, 'v', true]); o.visible = false; return; }
    for (const m of mats) if (m) { saved.push([m, 'b', [m.blending, m.depthWrite]]); m.blending = THREE.NoBlending; m.depthWrite = true; }
    if (mats.some((m) => m && !(m.userData && m.userData.__pr))) { saved.push([o, 'm', o.material]); o.material = Array.isArray(o.material) ? o.material.map((m) => (m && m.userData && m.userData.__pr ? m : other)) : other; }
  });
  const size = R.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { samples: 0, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const bg = scene.background, fog = scene.fog, cc = R.getClearColor(new THREE.Color()), ca = R.getClearAlpha(), tm = R.toneMapping, mode = PR.prMode.value;
  scene.background = null; scene.fog = null; R.toneMapping = THREE.NoToneMapping; PR.prMode.value = 4;
  const prev = R.getRenderTarget(); R.setRenderTarget(rt); R.setClearColor(new THREE.Color(0, 0, 0), 0); R.clear(); R.render(scene, cam);
  const px = new Uint8Array(size.x * size.y * 4); R.readRenderTargetPixels(rt, 0, 0, size.x, size.y, px);
  R.setRenderTarget(prev); R.setClearColor(cc, ca); R.toneMapping = tm; scene.background = bg; scene.fog = fog; PR.prMode.value = mode; rt.dispose();
  for (const [o, k, v] of saved.reverse()) { if (k === 'v') o.visible = v; else if (k === 'm') o.material = v; else { o.blending = v[0]; o.depthWrite = v[1]; } }
  other.dispose();
  const cv = document.createElement('canvas'); cv.width = size.x; cv.height = size.y; const g2 = cv.getContext('2d'); const id = g2.createImageData(size.x, size.y);
  const cnt = new Array(10).fill(0);
  for (let y = 0; y < size.y; y++) for (let x = 0; x < size.x; x++) {
    const i = ((size.y - 1 - y) * size.x + x) * 4, o = (y * size.x + x) * 4;
    let c;
    if (px[i + 3] < 64) c = 0;   // 지오메트리는 A ≥ 0.5 (127~255)
    else {
      const code = Math.round(px[i] / 255 * 15), ny = px[i + 1] / 255 * 2 - 1, lum = px[i + 2] / 255, dc = Math.max(0, px[i + 3] / 255 - 0.5) * 0.5;
      const paint = lum > 0.5 || (dc > 0.12 && lum > 0.15);
      if (code >= 1 && code <= 3) c = code;
      else if (code === 9) c = 9;
      else if (ny < -0.7) c = 7;
      else if (ny > 0.7) c = code === 4 ? 4 : code === 5 || code === 6 ? 6 : paint ? 5 : 6;
      else c = code === 4 || code === 5 || code === 6 ? 8 : dc < 0.05 ? 8 : 9;
      if (c === 4 && lum > 0.5) c = 5;   // 아스팔트 위 칠 (같은 재질 안 노면 표시 텍스처)
    }
    cnt[c]++;
    id.data[o] = PAL[c][0]; id.data[o + 1] = PAL[c][1]; id.data[o + 2] = PAL[c][2]; id.data[o + 3] = 255;
  }
  g2.putImageData(id, 0, 0);
  return cv.toDataURL('image/png');
})()
