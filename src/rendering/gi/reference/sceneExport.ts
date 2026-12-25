// B3 물리 참조: 고정 시점 둘레의 '불러온 장면'을 GLB 로 내보냄 (SPEC §14.2) → Blender Cycles (scripts/render/gi-cycles.py)
//  · 그리는 것 그대로: 빛 받는 재질의 Mesh·InstancedMesh (지금 그린 인스턴스 수), 세계 좌표로 굽고 시점 중심을 원점으로
//  · 셰이더가 버리는 화소(땅 열기 cuts.ts / structures.ts)는 기하로 잘라냄: 열기 상자에 닿는 삼각형을 0.5 m 까지 쪼개 안쪽 조각을 버림
//  · 나무 무리(treeField): 임포스터(카메라를 보는 판)는 경로 추적에서 틀림 → 자료 목록(userData.fieldTrees)으로 가장 고운 LOD 메시를 모든 그루에 세움
//  · 재질: 흙빛(clay)용 — 잎(alphaTest)만 색 텍스처를 남겨 알파를 씀. 나머지는 이름(재질 갈래)만
//  · 빼는 것: 빛 안 받는 재질(MeshBasic·ShaderMaterial: 하늘·파노라마·글자판), 투명(blend) 재질, 점·선 (meta.skipped 에 개수)
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { inCut } from '../../../character/world/seoul/cuts';
import { inStructCut } from '../../../character/world/seoul/structures';
import { groundIndex, groundBase } from '../../../character/world/seoul/ground';
import { treeMeta, crownOf } from '../../../character/world/seoul/treeModels';

export interface ExportMeta {
  view: string; center: [number, number, number]; radius: number;
  camera: { pos: [number, number, number]; target: [number, number, number]; fov: number; aspect: number };
  sun: { dir: [number, number, number] } | null;
  tris: number; meshes: number; skipped: Record<string, number>; cutTris: number; treeInstances: number; trisBy?: Record<string, number>; cutGridMs?: number; treeTris?: { fine: number; coarse: number };
  /** 땅 판 (오케스트레이터 2026-12-14: 판이 바뀌면 빛샘·clay 참조를 다시 만들지 정함) */
  ground?: { base: string; version: number | null };
}

const LIT = (m: THREE.Material) => (m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshLambertMaterial).isMeshLambertMaterial || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial;

/** 삼각형 목록을 열기 안쪽만 빼고 돌려줌 (1 m 까지 쪼갬 — 0.5 m 는 양재 지하차도에서 10 분 넘게 걸림) */
function cutTriangles(p: Float32Array, n: Float32Array, out: { p: number[]; n: number[] }, cut: (x: number, z: number) => boolean, box: (x0: number, z0: number, x1: number, z1: number) => boolean): number {
  let removed = 0;
  const push = (a: number[], b: number[], c: number[], na: number[], nb: number[], nc: number[]) => { out.p.push(...a, ...b, ...c); out.n.push(...na, ...nb, ...nc); };
  const rec = (a: number[], b: number[], c: number[], na: number[], nb: number[], nc: number[], depth: number) => {
    const x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]), z0 = Math.min(a[2], b[2], c[2]), z1 = Math.max(a[2], b[2], c[2]);
    if (!box(x0, z0, x1, z1)) { push(a, b, c, na, nb, nc); return; }
    const e = Math.max(Math.hypot(a[0] - b[0], a[2] - b[2]), Math.hypot(b[0] - c[0], b[2] - c[2]), Math.hypot(c[0] - a[0], c[2] - a[2]));
    if (e < 1.0 || depth > 6) {
      if (cut((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3)) { removed++; return; }
      push(a, b, c, na, nb, nc); return;
    }
    const m = (u: number[], v: number[]) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, (u[2] + v[2]) / 2];
    const ab = m(a, b), bc = m(b, c), ca = m(c, a), nab = m(na, nb), nbc = m(nb, nc), nca = m(nc, na);
    rec(a, ab, ca, na, nab, nca, depth + 1); rec(ab, b, bc, nab, nb, nbc, depth + 1); rec(ca, bc, c, nca, nbc, nc, depth + 1); rec(ab, bc, ca, nab, nbc, nca, depth + 1);
  };
  for (let i = 0; i < p.length; i += 9) {
    rec([p[i], p[i + 1], p[i + 2]], [p[i + 3], p[i + 4], p[i + 5]], [p[i + 6], p[i + 7], p[i + 8]], [n[i], n[i + 1], n[i + 2]], [n[i + 3], n[i + 4], n[i + 5]], [n[i + 6], n[i + 7], n[i + 8]], 0);
  }
  return removed;
}

/** 메시 하나(인스턴스 하나)의 삼각형을 세계 좌표 − 중심으로 펼침 */
function flatten(geo: THREE.BufferGeometry, mw: THREE.Matrix4, c: THREE.Vector3, radius: number): { p: Float32Array; n: Float32Array; uv: Float32Array | null } | null {
  const pos = geo.getAttribute('position'); if (!pos) return null;
  const nor = geo.getAttribute('normal'), uv = geo.getAttribute('uv');
  const idx = geo.getIndex();
  const count = idx ? idx.count : pos.count;
  const nm = new THREE.Matrix3().getNormalMatrix(mw);
  const v = new THREE.Vector3(), nn = new THREE.Vector3();
  const P: number[] = [], N: number[] = [], U: number[] = [];
  const r2 = radius * radius;
  for (let t = 0; t + 2 < count; t += 3) {
    const tri: number[] = [], trn: number[] = [], tru: number[] = [];
    let near = false;
    for (let k = 0; k < 3; k++) {
      const i = idx ? idx.getX(t + k) : t + k;
      v.fromBufferAttribute(pos, i).applyMatrix4(mw);
      if ((v.x - c.x) ** 2 + (v.z - c.z) ** 2 < r2) near = true;
      tri.push(v.x - c.x, v.y - c.y, v.z - c.z);
      if (nor) { nn.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); trn.push(nn.x, nn.y, nn.z); } else trn.push(0, 1, 0);
      if (uv) tru.push(uv.getX(i), uv.getY(i));
    }
    if (!near) continue;
    P.push(...tri); N.push(...trn); if (uv) U.push(...tru);
  }
  if (!P.length) return null;
  return { p: new Float32Array(P), n: new Float32Array(N), uv: uv ? new Float32Array(U) : null };
}

/** 삼각형 집계 이름: 물체와 조상 이름 중 처음 둘 (숫자·uuid 꼴은 뭉침) */
function labelOf(o: THREE.Object3D): string {
  const names: string[] = [];
  for (let a: THREE.Object3D | null = o; a && names.length < 3; a = a.parent) if (a.name) names.push(a.name.replace(/[-\d,.:_]+$/g, '').slice(0, 24));
  return names.reverse().join('/') || o.type;
}
export async function exportAround(lab: { scene: THREE.Scene; camera: THREE.PerspectiveCamera; world: THREE.Object3D & { group: THREE.Group } }, view: string, center: THREE.Vector3, radius = 300, sunDir: THREE.Vector3 | null = null): Promise<{ glb: ArrayBuffer; meta: ExportMeta }> {
  const skipped: Record<string, number> = {};
  const skip = (k: string) => { skipped[k] = (skipped[k] ?? 0) + 1; };
  const opaque = { p: [] as number[], n: [] as number[] };
  const leafGroups = new Map<THREE.Texture | null, { p: number[]; n: number[]; uv: number[]; alphaTest: number }>();
  let cutTris = 0, treeInstances = 0;
  lab.scene.updateMatrixWorld(true);
  // 열기(지하차도 경사로·계단 우물 등) 판정을 0.5 m 격자로 한 번만 (반경 안) + 누적 합 표 → 상자 질의 O(1).
  //  (2026-12-14: 삼각형마다 상자당 81 점 inCut 을 불러 양재 지하차도 내보내기가 10 분을 넘음.) 점 판정은 격자 칸 값 (±0.25 m)
  const CR = 0.5, GN = Math.ceil((radius * 2) / CR) + 1, g0 = -radius;
  const cutG = new Uint8Array(GN * GN);
  let anyCut = false;
  const tCut0 = performance.now();
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const x = g0 + (i + 0.5) * CR + center.x, z = g0 + (j + 0.5) * CR + center.z;
    if (inCut(x, z, 0) || inStructCut(x, z)) { cutG[j * GN + i] = 1; anyCut = true; }
  }
  const cutGridMs = Math.round(performance.now() - tCut0);
  // 누적 합 (상자 + 1.5 m 여유 질의)
  const sat = new Uint32Array((GN + 1) * (GN + 1));
  for (let j = 0; j < GN; j++) { let row = 0; for (let i = 0; i < GN; i++) { row += cutG[j * GN + i]; sat[(j + 1) * (GN + 1) + i + 1] = sat[j * (GN + 1) + i + 1] + row; } }
  const gi = (v: number) => Math.min(GN - 1, Math.max(0, Math.floor((v - g0) / CR)));
  const cutBox = (x0: number, z0: number, x1: number, z1: number) => {
    if (!anyCut) return false;
    const a = gi(x0 - 1.5), b = gi(x1 + 1.5), c = gi(z0 - 1.5), d = gi(z1 + 1.5), W = GN + 1;
    return sat[(d + 1) * W + b + 1] - sat[c * W + b + 1] - sat[(d + 1) * W + a] + sat[c * W + a] > 0;
  };
  const isCut = (x: number, z: number) => anyCut && cutG[gi(z) * GN + gi(x)] === 1;
  const bs = new THREE.Sphere();
  const trisBy: Record<string, number> = {};
  const treeTris = [0, 0]; let d2Now = 0;
  const addGeo = (geo: THREE.BufferGeometry, mw: THREE.Matrix4, mat: THREE.Material, label = '?') => {
    // 경계 구로 먼저 거름 (2026-12-14: 거르지 않고 장면 전체 삼각형을 펼쳐 첫 내보내기가 10 분 넘게 걸림)
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    bs.copy(geo.boundingSphere!).applyMatrix4(mw);
    const dC = Math.hypot(bs.center.x - center.x, bs.center.z - center.z);
    if (dC > radius + bs.radius) { skip('outside'); return; }
    // 먼 작은 것 (시설물·장식, 반경 1.5 m 미만, 중심에서 60 m 밖)은 하늘 가림에 거의 안 듦 → 뺌 (노량진 1,430 만 삼각형으로 GLB 가 비던 것)
    if (bs.radius < 1.5 && dC > 60) { skip('far-small'); return; }
    const f = flatten(geo, mw, center, radius);
    if (!f) return;
    trisBy[label] = (trisBy[label] ?? 0) + f.p.length / 9;
    const sm = mat as THREE.MeshStandardMaterial;
    if (sm.alphaTest > 0 && sm.map) {
      let g = leafGroups.get(sm.map);
      if (!g) leafGroups.set(sm.map, (g = { p: [], n: [], uv: [], alphaTest: sm.alphaTest }));
      for (let i = 0; i < f.p.length; i++) g.p.push(f.p[i]);
      for (let i = 0; i < f.n.length; i++) g.n.push(f.n[i]);
      if (f.uv) for (let i = 0; i < f.uv.length; i++) g.uv.push(f.uv[i]); else for (let i = 0; i < f.p.length / 3; i++) g.uv.push(0, 0);
      return;
    }
    if (mat.userData.cut || mat.userData.structCut) cutTris += cutTriangles(f.p, f.n, opaque, isCut, cutBox);
    else { for (let i = 0; i < f.p.length; i++) opaque.p.push(f.p[i]); for (let i = 0; i < f.n.length; i++) opaque.n.push(f.n[i]); }
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const treeGroups: THREE.Object3D[] = [];
  lab.scene.traverseVisible((o) => {
    if (o.userData.fieldTrees) { treeGroups.push(o); return; }
    for (let a = o.parent; a; a = a.parent) if (a.userData.fieldTrees) return;   // 나무 무리 안은 아래에서 따로
    const mesh = o as THREE.Mesh;
    if ((o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) { skip('points/lines'); return; }
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const mat = mats[0];
    if (!mat || !LIT(mat)) { skip('unlit:' + (mat?.type ?? 'none')); return; }
    if (mat.transparent && mat.opacity < 0.99 || (mat.transparent && !(mat as THREE.MeshStandardMaterial).alphaTest)) { skip('transparent'); return; }
    if (mesh.geometry.groups.length > 1 && mats.length > 1) skip('multi-material(첫 재질로)');
    const im = mesh as THREE.InstancedMesh;
    if (im.isInstancedMesh) {
      const lb = labelOf(o);
      for (let k = 0; k < im.count; k++) { im.getMatrixAt(k, m4); m4.premultiply(im.matrixWorld); addGeo(im.geometry, m4, mat, lb); }
    } else addGeo(mesh.geometry, mesh.matrixWorld, mat, labelOf(o));
  });
  // 나무 무리: maplab 이 이 카메라에서 실제로 그리는 것 그대로 (오케스트레이터 2026-12-14: 기준과 런타임이 같은 기하를 봐야 함).
  //  treeModels.treeField 는 카메라 둘레 단계(lod0 30 m·최대 12, lod1 60 m·최대 30, 폰 lod1 25 m·8)에 인스턴스를 채우고 나머지는 임포스터 판 —
  //  그 인스턴스 행렬(그린 것만, count)과 임포스터 판(IMP_VERT 의 꼭짓점 식을 그대로 CPU 로)을 내보냄
  const camW = lab.camera.getWorldPosition(new THREE.Vector3());
  for (const g of treeGroups) {
    for (const ch of g.children) {
      const im = ch as THREE.InstancedMesh;
      if (!im.isInstancedMesh || !im.visible) continue;
      if (/^tree\d+:/.test(im.name)) {
        for (let k = 0; k < im.count; k++) { im.getMatrixAt(k, m4); m4.premultiply(im.matrixWorld); addGeo(im.geometry, m4, im.material as THREE.Material, `trees/${im.name.slice(0, im.name.indexOf(':'))}`); }
        if (im.name.startsWith('tree0:')) treeInstances += im.count;
      } else if (im.name === 'treeImpostor' && im.count > 0) {
        // 자산 이름: 임포스터 재질의 프로그램 키 'imp:<자산>' (무리 이름은 land-grove 처럼 자산과 다를 수 있음)
        const key = (im.material as { customProgramCacheKey?: () => string }).customProgramCacheKey?.() ?? '';
        const asset = key.startsWith('imp:') ? key.slice(4) : g.name.replace(/^trees:/, '');
        type IM = { min: number[]; max: number[]; crownBase?: number; imp?: { n: number; grid: number; side: number; y0: number } };
        const meta = await (treeMeta(asset) as Promise<IM>).catch(() => null);
        if (!meta || !meta.imp) { skip(`impostor-no-meta:${asset}`); continue; }
        treeInstances += im.count;
        const IH = meta.max[1] - meta.min[1], IW = crownOf(meta as never), IB = meta.crownBase ?? 0.24 * IH, { n: IN, grid: IG, side: IS, y0: IY } = meta.imp;
        const geo = im.geometry, pos = geo.getAttribute('position'), uvA = geo.getAttribute('uv'), idx = geo.getIndex()!;
        const camL = camW.clone().applyMatrix4(new THREE.Matrix4().copy(im.matrixWorld).invert());
        const c0 = new THREE.Vector3(), c1 = new THREE.Vector3(), c2 = new THREE.Vector3(), io = new THREE.Vector3();
        const P: number[] = [], Nn: number[] = [], U: number[] = [];
        for (let k = 0; k < im.count; k++) {
          im.getMatrixAt(k, m4); m4.extractBasis(c0, c1, c2); io.setFromMatrixPosition(m4);
          const sxz = c0.length(), sy = c1.length();
          const wo = io.clone().applyMatrix4(im.matrixWorld);
          if ((wo.x - center.x) ** 2 + (wo.z - center.z) ** 2 > radius * radius) continue;
          const dw = new THREE.Vector3(camW.x - wo.x, 0, camW.z - wo.z); if (dw.length() > 1e-4) dw.normalize(); else dw.set(0, 0, 1);
          const lx = c0.clone().divideScalar(sxz), lz = c2.clone().normalize();
          const az = Math.atan2(lx.dot(dw), lz.dot(dw));
          const fi = ((Math.floor(az / ((2 * Math.PI) / IN) + 0.5) % IN) + IN) % IN;
          const cu = fi % IG, cv = Math.floor(fi / IG);
          const rgt = new THREE.Vector3(dw.z, 0, -dw.x);
          const trunkH = IB * sy, crownH = Math.max(0.01, (IH - IB) * sy), crownW = IW * sxz, centerH = trunkH + 0.5 * crownH;
          const tc = new THREE.Vector3(camW.x - wo.x, camW.y - wo.y - centerH, camW.z - wo.z);
          const elev = Math.max(0, tc.y) / Math.max(0.01, tc.length());
          const vertical = crownH * Math.sqrt(Math.max(0, 1 - elev * elev)), projected = Math.hypot(vertical, crownW * elev);
          const reach = (crownW * crownW * elev) / Math.max(0.01, projected + vertical);
          const sm = Math.min(1, Math.max(0, (elev - 0.12) / (0.65 - 0.12))), tilt = (reach * sm * sm * (3 - 2 * sm)) / crownH;
          const nrm = dw.clone().add(new THREE.Vector3(0, tilt, 0)).normalize();
          for (let t = 0; t < idx.count; t++) {
            const vi = idx.getX(t), px = pos.getX(vi), py = pos.getY(vi);
            const yTree = (py * IS + IY) * sy, shift = (yTree - centerH) * tilt * (yTree >= 0.001 ? 1 : 0);
            const wp = wo.clone().addScaledVector(rgt, px * IS * sxz).add(new THREE.Vector3(0, yTree, 0)).addScaledVector(dw, -shift);
            P.push(wp.x - center.x, wp.y - center.y, wp.z - center.z); Nn.push(nrm.x, nrm.y, nrm.z);
            U.push((uvA.getX(vi) + cu) / IG, (uvA.getY(vi) + cv) / IG);
          }
        }
        const map = (im.material as THREE.MeshStandardMaterial).map;
        let lg = leafGroups.get(map ?? null);
        if (!lg) leafGroups.set(map ?? null, (lg = { p: [], n: [], uv: [], alphaTest: 0.5 }));
        for (const v of P) lg.p.push(v); for (const v of Nn) lg.n.push(v); for (const v of U) lg.uv.push(v);
        trisBy['trees/impostor'] = (trisBy['trees/impostor'] ?? 0) + P.length / 9;
      }
    }
  }
  void q; void sv; void pv; void up; void d2Now; void treeTris;
  // GLB 짓기
  const scene = new THREE.Scene();
  const mk = (p: number[], n: number[], uv: number[] | null, mat: THREE.Material, name: string) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(g, mat); m.name = name; scene.add(m);
  };
  // 6500만 정점 넘지 않게 나눔
  const CH = 3 * 3 * 2_000_000;
  for (let s = 0, k = 0; s < opaque.p.length; s += CH, k++) mk(opaque.p.slice(s, s + CH), opaque.n.slice(s, s + CH), null, new THREE.MeshStandardMaterial({ color: 0xffffff, name: 'clay' }), `opaque${k}`);
  let li = 0;
  for (const [tex, g] of leafGroups) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, alphaTest: g.alphaTest, side: THREE.DoubleSide, name: 'leaf' });
    mk(g.p, g.n, g.uv, mat, `leaf${li++}`);
  }
  const tris = (opaque.p.length + [...leafGroups.values()].reduce((s, g) => s + g.p.length, 0)) / 9;
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true, maxTextureSize: 1024 }) as ArrayBuffer;
  scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
  const cam = lab.camera, tgt = new THREE.Vector3(); cam.getWorldDirection(tgt).add(cam.position);
  const meta: ExportMeta = {
    view, center: [center.x, center.y, center.z], radius,
    camera: { pos: [cam.position.x - center.x, cam.position.y - center.y, cam.position.z - center.z], target: [tgt.x - center.x, tgt.y - center.y, tgt.z - center.z], fov: cam.fov, aspect: cam.aspect },
    sun: sunDir ? { dir: [sunDir.x, sunDir.y, sunDir.z] } : null,
    tris, meshes: scene.children.length, skipped, cutTris, treeInstances,
    cutGridMs,
    trisBy: Object.fromEntries(Object.entries(trisBy).sort((a, b) => b[1] - a[1]).slice(0, 20)),
    ground: { base: groundBase(), version: (await groundIndex())?.version ?? null },
  };
  return { glb, meta };
}
