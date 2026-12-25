// 굽기 1단계 (브라우저): 장면을 1 m 칸(복셀)으로 — 세 축 방향으로 얇은 판마다 그려서
//  칸마다 채움(면이 지나감), 바탕색(재질 셰이더 그대로: tint·grime·텍스처 평균), 법선, 발광, 그리고 칸 위로 높은 것의 높이장
//  결과는 Node 쪽 광선 추적(scripts/render/bake-trace.mjs)이 받아 하늘 보임·되튄 빛을 셈
import * as THREE from 'three';
import { PR, isInstalled, install, refreshMaterials, isPatched } from './inject';
export { install };

export interface VoxBox { min: [number, number, number]; dims: [number, number, number]; cell: number; topTo: number; debugLayer?: number }
export interface VoxResult {
  box: VoxBox;
  /** 칸마다 8바이트: occ(0/1 → 덮인 표본 수 0~255), albedo sqrt rgb ×255, normal xyz (×127+128), emissive (log) */
  data: Uint8Array;
  /** 높이장 (box 위 끝보다 높은 것): x·z 칸마다 가장 높은 면 높이 (없으면 -1e9) + 그 면 바탕색 */
  height: Float32Array; heightAlb: Uint8Array;
}

const LIT = (m: THREE.Material) => (m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshLambertMaterial).isMeshLambertMaterial || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial || (m as THREE.MeshToonMaterial).isMeshToonMaterial;

/** include(o) 가 false 인 물체는 숨김 (움직이는 것·대역 인형 등) */
export async function voxelize(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, box: VoxBox, include: (o: THREE.Object3D) => boolean = () => true, ss = 2, log: (s: string) => void = () => {}): Promise<VoxResult> {
  if (!isInstalled()) throw new Error('photoreal inject not installed');
  const [nx, ny, nz] = box.dims, c = box.cell;
  const N = nx * ny * nz;
  const cov = new Uint16Array(N), alb = new Float32Array(N * 3), nor = new Float32Array(N * 3), emi = new Float32Array(N);
  // 장면 준비: 빛 받는 재질의 메시만, 시야 자르기 끔, 뒷면도 그림
  const saved: { o: THREE.Object3D; vis: boolean; fc: boolean }[] = [];
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    const isMesh = (o as THREE.Mesh).isMesh;
    if (!isMesh && !(o as THREE.Sprite).isSprite && !(o as THREE.Line).isLine && !(o as THREE.Points).isPoints) return;
    let ok = isMesh && !!m && (Array.isArray(m) ? m.every(LIT) : LIT(m)) && include(o) && !o.userData?.noBake;   // noBake: 칸(1 m)보다 훨씬 얇아 굽기에서 빼는 것 (터널 장비 띠, 2026-12-11)
    if (ok) {   // 하늘 구·먼 배경처럼 큰 것은 빼기 (반경 1.5 km 넘음)
      const g = (o as THREE.Mesh).geometry; if (!g.boundingSphere) g.computeBoundingSphere();
      const r = (g.boundingSphere?.radius ?? 0) * o.getWorldScale(new THREE.Vector3()).length() / Math.sqrt(3);
      if (r > 1500) { ok = false; log(`skip huge ${o.type} '${o.name}' r=${r.toFixed(0)} parent '${o.parent?.name}'`); }
    }
    saved.push({ o, vis: o.visible, fc: o.frustumCulled });
    if (!ok) o.visible = false; else o.frustumCulled = false;
  });
  // 나무: 카메라에서 45 m 밖은 임포스터(카메라를 보는 판) → 굽는 동안은 모두 진짜 나무 메시로 (끝나면 되돌림)
  const treeRestore: (() => void)[] = [];
  // 나무 무리마다: 가까운 단(tree0:)은 앞 n 칸에 꽉 채워 두고 (TIERS.max 로 크기 제한), 나머지는 임포스터(far)에 다른 순서로 꽉 채워 둠 (treeModels.ts)
  //  → 굽는 동안 tree0 부품마다 '가까운 + 먼' 행렬을 다 담은 임시 InstancedMesh 를 만들어 그림 (예전 칸 번호 맞춰 베끼기는 먼 나무 대부분을 빠뜨림 — 렌더 세션 2026-12-10)
  const groups: THREE.Object3D[] = []; scene.traverse((g) => { if (g.name.startsWith('trees:')) groups.push(g); });
  let nTrees = 0;
  // 굽는 상자(+20 m) 안 나무만 (서울 타일 전체 8천 그루를 진짜 메시로 그리면 iGPU 가 멈춰 칸이 모두 비었음 — v7)
  const bx0 = box.min[0] - 20, bz0 = box.min[2] - 20, bx1 = box.min[0] + box.dims[0] * box.cell + 20, bz1 = box.min[2] + box.dims[2] * box.cell + 20;
  const inBox = (o: THREE.Object3D, mm: THREE.Matrix4) => { const v = new THREE.Vector3().setFromMatrixPosition(mm).applyMatrix4(o.matrixWorld); return v.x >= bx0 && v.x <= bx1 && v.z >= bz0 && v.z <= bz1; };
  for (const g of groups) {
    const far = g.children.find((c) => c.name === 'treeImpostor') as THREE.InstancedMesh | undefined;
    const near = g.children.filter((c) => (c as THREE.InstancedMesh).isInstancedMesh && c !== far && (!/^tree\d+:/.test(c.name) || c.name.startsWith('tree0:'))) as THREE.InstancedMesh[];
    if (!near.length || (!near.some((o) => o.visible) && !far?.visible)) continue;   // include 로 숨긴 무리 (VOX_TREES) 는 그대로
    const others = g.children.filter((c) => (c as THREE.InstancedMesh).isInstancedMesh && c !== far && !near.includes(c as THREE.InstancedMesh));   // tree1: 등 거친 단 (겹쳐 굽지 않게 숨김)
    const vis = [...near, ...others, ...(far ? [far] : [])].map((o) => o.visible);
    const fc = far ? far.count : 0, m = new THREE.Matrix4(), tmp: THREE.InstancedMesh[] = [];
    // 거친 단에만 있는 가까운 나무는 tree0 에 없음 → 거친 단의 행렬도 넣음
    const coarse = others.filter((o) => /^tree\d+:/.test(o.name)).reduce<Map<string, THREE.InstancedMesh>>((acc, o) => { const t = o.name.split(':')[0]; if (!acc.has(t)) acc.set(t, o as THREE.InstancedMesh); return acc; }, new Map());
    g.updateMatrixWorld(true);
    const extra: THREE.Matrix4[] = []; for (const im of coarse.values()) for (let k = 0; k < im.count; k++) { im.getMatrixAt(k, m); if (m.determinant() !== 0 && inBox(im, m)) extra.push(m.clone()); }
    for (const im of near) {
      const total = im.count + fc + extra.length; if (!total) continue;
      const t = new THREE.InstancedMesh(im.geometry, im.material, total); t.name = im.name + ':bake'; t.frustumCulled = false; t.castShadow = im.castShadow;
      let n = 0;
      for (let k = 0; k < im.count; k++) { im.getMatrixAt(k, m); if (inBox(im, m)) t.setMatrixAt(n++, m); }
      for (let k = 0; k < fc; k++) { far!.getMatrixAt(k, m); if (inBox(far!, m)) t.setMatrixAt(n++, m); }
      for (const q of extra) t.setMatrixAt(n++, q);
      t.count = n; t.instanceMatrix.needsUpdate = true; t.position.copy(im.position); t.quaternion.copy(im.quaternion); t.scale.copy(im.scale);
      g.add(t); tmp.push(t);
    }
    nTrees += tmp[0]?.count ?? 0;
    [...near, ...others, ...(far ? [far] : [])].forEach((o) => (o.visible = false));
    const hook = far?.onBeforeRender; if (far) far.onBeforeRender = () => {};
    treeRestore.push(() => { for (const t of tmp) { g.remove(t); t.dispose(); } [...near, ...others, ...(far ? [far] : [])].forEach((o, i) => (o.visible = vis[i])); if (far && hook) far.onBeforeRender = hook; });
  }
  log('trees made near: ' + treeRestore.length + ' groups, ' + nTrees + ' trees');
  // 잎 꽉 채우기 (window.__voxLeafSolid, 렌더 세션 2026-12-10): 잔가지 카드의 알파 구멍 때문에 1 m 칸에서 수관이 성기게 채워짐 → 굽는 동안 잎 재질의 alphaTest 를 끔 (카드 전체를 채움 = 꽉 찬 수관)
  //  (실제 느티나무 수관은 하늘을 대부분 가림 — v1 볼륨의 꽉 찬 수관이 잎 빛 맞춤의 바탕이었음)
  const leafRestore: (() => void)[] = [];
  if ((globalThis as unknown as { __voxLeafSolid?: boolean }).__voxLeafSolid) {
    const seen = new Set<THREE.Material>();
    scene.traverse((o) => { const mm = (o as THREE.Mesh).material; for (const m of Array.isArray(mm) ? mm : mm ? [mm] : []) { if (seen.has(m) || !m.userData?.leaf || !(m.alphaTest > 0)) continue; seen.add(m); const at = m.alphaTest; m.alphaTest = 0; m.needsUpdate = true; leafRestore.push(() => { m.alphaTest = at; m.needsUpdate = true; }); } });
    log('leaf solid: ' + leafRestore.length + ' materials');
  }
  const bg = scene.background, fog = scene.fog, ov = scene.overrideMaterial;
  scene.background = null; scene.fog = null;
  const sm = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
  // 뒷면도 그리기: three 의 상태 캐시는 함수 안 닫힘이라 GL 쪽 enable 을 잠시 바꿈 (끝나면 resetState)
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const glEnable = gl.enable;
  gl.enable = function (cap: number) { if (cap === gl.CULL_FACE) gl.disable(cap); else glEnable.call(gl, cap); };
  gl.disable(gl.CULL_FACE);
  const prevTarget = renderer.getRenderTarget(), prevCC = new THREE.Color(); renderer.getClearColor(prevCC); const prevCA = renderer.getClearAlpha();
  const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 0);
  const rts = new Map<string, THREE.WebGLRenderTarget>();
  const rtFor = (w: number, h: number) => { const k = `${w}x${h}`; let r = rts.get(k); if (!r) { r = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); rts.set(k, r); } return r; };
  let dbg = 2;
  const draw = (mode: number, rt: THREE.WebGLRenderTarget, buf: Float32Array) => {
    PR.prMode.value = mode;
    scene.background = null; scene.fog = null;   // maplab 프레임 고리가 매 프레임 되살림
    renderer.setClearColor(0x000000, 0);         // 기다리는 사이 다른 코드가 지우기 색을 바꿀 수 있음 (불투명 하늘색 → 모든 칸이 덮인 것처럼)
    const t = performance.now();
    renderer.setRenderTarget(rt); renderer.clear(true, true, true);
    renderer.render(scene, camera);
    const t1 = performance.now();
    renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, buf);
    PR.prMode.value = 0;
    if (dbg-- > 0) log(`draw mode ${mode} ${rt.width}x${rt.height}: render ${(t1 - t).toFixed(0)} ms, read ${(performance.now() - t1).toFixed(0)} ms, calls ${renderer.info.render.calls}, programs ${renderer.info.programs?.length}`);
  };
  try {
    // 고리 없이 컴파일된 재질은 다시 → 한 번 그려 컴파일 → 그래도 고리 없는 물체(사용자 셰이더 등)는 숨김
    log('recompile ' + refreshMaterials(scene));
    PR.prSlabMin.value.set(...box.min); PR.prSlabSize.value.set(nx * c, ny * c, nz * c); PR.prAxis.value = 1;
    draw(1, rtFor(8, 8), new Float32Array(8 * 8 * 4));
    let hid = 0;
    for (const s of saved) {
      const m = (s.o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (s.o.visible && m && !(Array.isArray(m) ? m : [m]).every(isPatched)) { s.o.visible = false; hid++; }
    }
    log('hidden unpatched ' + hid);
    if (box.debugLayer != null) {   // 이 층을 덮는 물체 찾기
      // 옆(x 축) 판 하나, 가운데 — 행 debugLayer 를 덮는 물체
      const y = box.debugLayer, rt = rtFor(nz, ny), b = new Float32Array(nz * ny * 4);
      PR.prSlabMin.value.set(box.min[0] + (nx >> 1) * c, box.min[1], box.min[2]); PR.prSlabSize.value.set(c, ny * c, nz * c); PR.prAxis.value = 0;
      const vis = saved.filter((q) => q.o.visible);
      for (const q of vis) q.o.visible = false;
      const res: [number, string][] = [];
      for (const q of vis) {
        q.o.visible = true; draw(1, rt, b); q.o.visible = false;
        let n = 0; for (let i = 0; i < nz; i++) if (b[(y * nz + i) * 4 + 3] > 0) n++;
        if (n) { const mm = (q.o as THREE.Mesh).material as THREE.Material; res.push([n, `${q.o.type} '${q.o.name}' < '${q.o.parent?.name}' < '${q.o.parent?.parent?.name}' mat ${mm.type} '${mm.name}'`]); }
      }
      for (const q of vis) q.o.visible = true;
      res.sort((a, b2) => b2[0] - a[0]);
      for (const r of res.slice(0, 12)) log(`layer ${y}: ${r[0]} px  ${r[1]}`);
    }
    // 축마다: 판 하나 = 그 축으로 한 칸 두께. 그림의 가로·세로 = 나머지 두 축 (inject.ts 의 축 짝짓기와 같은 순서)
    const axes: { axis: number; slabs: number; u: number; v: number }[] = [
      { axis: 1, slabs: ny, u: 0, v: 2 },   // 위에서: 가로 x, 세로 z
      { axis: 0, slabs: nx, u: 2, v: 1 },   // 옆에서: 가로 z, 세로 y
      { axis: 2, slabs: nz, u: 0, v: 1 },   // 앞에서: 가로 x, 세로 y
    ];
    const dimsA = [nx, ny, nz];
    let t0 = performance.now(); log('start ' + N + ' voxels');
    for (const A of axes) {
      const W = dimsA[A.u] * ss, H = dimsA[A.v] * ss;
      const rt = rtFor(W, H);
      const b1 = new Float32Array(W * H * 4), b2 = new Float32Array(W * H * 4);
      for (let s = 0; s < A.slabs; s++) {
        const mn = new THREE.Vector3(...box.min), sz = new THREE.Vector3(nx * c, ny * c, nz * c);
        mn.setComponent(A.axis, box.min[A.axis] + s * c); sz.setComponent(A.axis, c);
        PR.prSlabMin.value.copy(mn); PR.prSlabSize.value.copy(sz); PR.prAxis.value = A.axis;
        draw(1, rt, b1); draw(2, rt, b2);
        if (s === 0) log(`axis ${A.axis} first slab ok ${W}x${H}`);
        const idx = [0, 0, 0];
        for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
          const p = (py * W + px) * 4;
          if (b1[p + 3] <= 0) continue;
          idx[A.u] = (px / ss) | 0; idx[A.v] = (py / ss) | 0; idx[A.axis] = s;
          const v = (idx[2] * ny + idx[1]) * nx + idx[0];
          cov[v]++;
          alb[v * 3] += b1[p]; alb[v * 3 + 1] += b1[p + 1]; alb[v * 3 + 2] += b1[p + 2];
          nor[v * 3] += b2[p]; nor[v * 3 + 1] += b2[p + 1]; nor[v * 3 + 2] += b2[p + 2];
          emi[v] = Math.max(emi[v], b2[p + 3]);
        }
        if (performance.now() - t0 > 2000) { t0 = performance.now(); log(`axis ${A.axis} slab ${s}/${A.slabs}`); await new Promise((r) => setTimeout(r, 0)); }
      }
    }
    // 높이장: box 위 끝 ~ topTo 사이를 한 판으로, 가장 높은 면
    const W = nx * ss, H = nz * ss, rt = rtFor(W, H), b3 = new Float32Array(W * H * 4);
    const top = box.min[1] + ny * c;
    PR.prSlabMin.value.set(box.min[0], top, box.min[2]); PR.prSlabSize.value.set(nx * c, box.topTo - top, nz * c); PR.prAxis.value = 1;
    draw(3, rt, b3);
    const height = new Float32Array(nx * nz).fill(-1e9), heightAlb = new Uint8Array(nx * nz * 3), hn = new Uint16Array(nx * nz), ha = new Float32Array(nx * nz * 3);
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const p = (py * W + px) * 4;
      if (b3[p] === 0 && b3[p + 1] === 0 && b3[p + 2] === 0 && b3[p + 3] === 0) continue;
      const k = ((py / ss) | 0) * nx + ((px / ss) | 0);
      height[k] = Math.max(height[k], b3[p]); hn[k]++;
      ha[k * 3] += b3[p + 1]; ha[k * 3 + 1] += b3[p + 2]; ha[k * 3 + 2] += b3[p + 3];
    }
    for (let k = 0; k < nx * nz; k++) if (hn[k]) for (let j = 0; j < 3; j++) heightAlb[k * 3 + j] = Math.round(Math.sqrt(Math.min(1, ha[k * 3 + j] / hn[k])) * 255);
    // 묶기
    const data = new Uint8Array(N * 8);
    for (let v = 0; v < N; v++) {
      const n = cov[v]; if (!n) continue;
      const o = v * 8;
      data[o] = Math.min(255, n);
      for (let j = 0; j < 3; j++) data[o + 1 + j] = Math.round(Math.sqrt(Math.min(1, Math.max(0, alb[v * 3 + j] / n))) * 255);
      const L = Math.hypot(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]) || 1;
      for (let j = 0; j < 3; j++) data[o + 4 + j] = Math.round((nor[v * 3 + j] / L) * 127 + 128);
      data[o + 7] = Math.round(Math.min(255, Math.log2(1 + emi[v] * 64) * 24));   // 발광 0~ 약 100
    }
    return { box, data, height, heightAlb };
  } finally {
    PR.prMode.value = 0;
    gl.enable = glEnable; renderer.resetState();
    renderer.setRenderTarget(prevTarget); renderer.setClearColor(prevCC, prevCA); renderer.toneMapping = tm;
    renderer.shadowMap.autoUpdate = sm;
    scene.background = bg; scene.fog = fog; scene.overrideMaterial = ov;
    for (const s of saved) { s.o.visible = s.vis; s.o.frustumCulled = s.fc; }
    for (const f of treeRestore) f();
    for (const f of leafRestore) f();
    for (const r of rts.values()) r.dispose();
  }
}

/** 칸 묶음을 base64 조각으로 (playwright 로 꺼내기) */
export function toB64(u8: Uint8Array, from = 0, to = u8.length) {
  let s = '';
  for (let i = from; i < to; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, Math.min(to, i + 0x8000)));
  return btoa(s);
}
