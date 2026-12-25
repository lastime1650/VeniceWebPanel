/**
 * 가로수 (실사): 나뭇잎 덩어리 그림(투명 배경)을 붙인 판 20장을 둥근 수관 안에 흩어 놓고,
 * 판의 법선을 수관 가운데에서 바깥으로 휘게 해 (덩어리 전체가 하나의 둥근 잎 뭉치처럼 빛을 받게) — 게임 가로수 흔한 방법.
 * 줄기는 위로 가늘어지는 원기둥 + 굵은 가지 셋. 종류 3: 느티나무(넓게 퍼짐)·은행나무(위로 길쭉)·버즘나무(둥글고 큼)
 * 인스턴싱 한 번에 (재질 두 개: 껍질, 잎)
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { worldMapped } from '../../render/realism';

let atlas: THREE.Texture | null = null;
/** 실사 잎 아틀라스 (public/textures/plants/leaf-atlas.webp, scripts/seoul/leaf-atlas.py):
 *  왼쪽 반 = 달걀꼴 잎 뭉치 (ambientCG LeafSet024, CC0 — 느티·은행·꽃나무), 오른쪽 반 = 갈래 잎 뭉치 (LeafSet029, CC0 — 버즘·칠엽수).
 */
function leafAtlas() {
  if (atlas) return atlas;
  const t = new THREE.TextureLoader().load('/textures/plants/leaf-atlas.webp?v=3cell');   // 그린 잎 대체 그림은 두지 않음 (실사 CC0 만)
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (atlas = t);
}
/** 잎 모양 칸: 0 달걀꼴, 1 갈래 (버즘나무 2·칠엽수 6) */
const LEAF_CELL = (kind: number) => (kind === 4 || kind === 5 || kind === 8 ? 2 : kind === 2 || kind === 6 ? 1 : 0);   // 2 = 소나무 바늘잎 (Poly Haven pine_tree_01 잔가지, scripts/seoul/pine-cell.py)

export function treeMaterials(): [THREE.Material, THREE.Material] {
  // 줄기: Poly Haven japanese_zelkova_bark (CC0, public/textures/pbr/japanese_zelkova_bark) — 짙은 회갈색 얼룩 (사진 3·8번 가로수)
  const L = new THREE.TextureLoader(), ld = (f: string, srgb = false) => { const t = L.load('/textures/pbr/japanese_zelkova_bark/' + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const bark = worldMapped(new THREE.MeshStandardMaterial({ map: ld('diff.jpg', true), normalMap: ld('nor.jpg'), roughnessMap: ld('rough.jpg'), color: '#7a7873', roughness: 1 }), 1.2);
  bark.normalScale.setScalar(1.3);
  const leaf = new THREE.MeshStandardMaterial({ map: leafAtlas(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95, color: '#626b5a', vertexColors: true });   // 사진 12번 194·239°: 잎 (42,54,38) — 지도는 35% 밝고 누런 초록 (G/R 1.40 대 1.28) → 0.75× 어둡게, 초록 낮추고 파랑 조금
  return [bark, leaf];
}

type Kind = { h: number; cy: number; rx: number; ry: number; cards: number; card: number; trunkR: number };
// 크기는 m (사진에서 잰 양재역 가로수: 느티나무 꼭대기 ~12.9 m·수관 폭 ~8 m·수관 밑 ~5 m (8번 지점 60°), 소나무 ~12 m 줄기가 거의 꼭대기까지 맨몸 (12·34번 지점))
const KINDS: Kind[] = [
  { h: 3.0, cy: 8.0, rx: 3.4, ry: 3.4, cards: 70, card: 3.0, trunkR: 0.24 },   // 느티나무 (갈래 ~3 m, 잎이 4 m 까지 내려옴 — 8번 0°)
  { h: 3.0, cy: 7.6, rx: 2.0, ry: 4.0, cards: 56, card: 2.4, trunkR: 0.2 },    // 은행나무
  { h: 4.2, cy: 8.6, rx: 3.6, ry: 3.2, cards: 72, card: 3.1, trunkR: 0.28 },   // 버즘나무
  // 서울시 가로수 자료의 수종에 맞춰 (streetTrees.ts treeKindOf)
  { h: 1.8, cy: 3.6, rx: 1.9, ry: 1.5, cards: 22, card: 1.8, trunkR: 0.11 },   // 작은 나무 ~5 m (replicaBuildings 옥상 정원이 씀 — 크기 그대로)
  { h: 8.6, cy: 10.4, rx: 2.4, ry: 1.2, cards: 34, card: 2.2, trunkR: 0.2 },   // 소나무 (맨 줄기 + 꼭대기 납작한 수관) ~12 m
  { h: 2.0, cy: 10.0, rx: 1.8, ry: 6.5, cards: 60, card: 2.2, trunkR: 0.25 },  // 메타세쿼이아
  { h: 3.4, cy: 7.0, rx: 3.0, ry: 2.8, cards: 56, card: 2.7, trunkR: 0.22 },   // 칠엽수
  { h: 2.6, cy: 6.0, rx: 2.6, ry: 2.2, cards: 44, card: 2.3, trunkR: 0.15 },   // 가로수 꽃나무 (벚·이팝·단풍) ~9 m (34번 지점 0°)
  { h: 2.4, cy: 5.2, rx: 3.2, ry: 1.6, cards: 40, card: 2.2, trunkR: 0.2 },   // 넓게 누운 소나무 (화단 조경 소나무, 9번 지점 194/239°)
];

/** 활엽수 가지 짜임 (사진 3·8·1번 느티나무: 줄기가 수관 밑에서 4–6 굵은 가지로 갈라져 비스듬히 위로 퍼지고, 잎은 가지 끝마다 뭉치로 — 뭉치 사이로 가지와 하늘이 보임) */
const SHAPE: Record<number, { limbs: [number, number]; elev: [number, number]; reach: number; subs: number; clumpR: number }> = {
  0: { limbs: [4, 6], elev: [0.45, 0.85], reach: 1.0, subs: 3, clumpR: 2.1 },   // 느티나무: 꽃병 모양으로 넓게
  1: { limbs: [5, 7], elev: [0.25, 0.5], reach: 0.85, subs: 2, clumpR: 1.5 },     // 은행나무: 가파르게 위로
  2: { limbs: [3, 5], elev: [0.55, 0.95], reach: 1.0, subs: 3, clumpR: 2.2 },    // 버즘나무: 둥글고 큼
  3: { limbs: [3, 4], elev: [0.5, 0.9], reach: 0.9, subs: 2, clumpR: 1.2 },      // 작은 나무
  6: { limbs: [4, 5], elev: [0.5, 0.9], reach: 0.9, subs: 3, clumpR: 2.0 },      // 칠엽수
  7: { limbs: [4, 6], elev: [0.55, 1.0], reach: 0.95, subs: 2, clumpR: 1.7 },    // 꽃나무
};

/** 나무 한 그루 모양 (그룹 0 껍질, 1 잎) — variant 마다 가지·뭉치 배치가 달라 같은 수종도 한 그루씩 다르게 */
export function treeGeometry(kind: number, variant = 0) {
  const K = KINDS[kind % KINDS.length], S = SHAPE[kind % KINDS.length];
  let s = 777 + kind * 101 + variant * 7919;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // 줄기 + 가지
  const parts: THREE.BufferGeometry[] = [];
  const trunkTop = S ? K.h + 0.4 : K.cy - 0.6;
  const trunk = new THREE.CylinderGeometry(K.trunkR * (S ? 0.75 : 0.6), K.trunkR, trunkTop, 8, 8, true);
  trunk.translate(0, trunkTop / 2, 0);
  // 줄기가 살짝 기울고 휨 (사진 가로수: 곧은 막대가 아님) — 높이에 따라 한쪽으로 굽었다가 끝에서 조금 돌아옴
  const la = rnd() * Math.PI * 2, lean = (0.25 + rnd() * 0.35) * (K.cy / 8), bend = (rnd() - 0.5) * 0.5 * (K.cy / 8);
  const off = (y: number) => { const t = Math.max(0, y) / (K.cy - 0.6); return [Math.cos(la) * (lean * t * t) + Math.sin(la) * bend * Math.sin(t * Math.PI), Math.sin(la) * (lean * t * t) - Math.cos(la) * bend * Math.sin(t * Math.PI)]; };
  { const P = trunk.getAttribute('position') as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const [dx, dz] = off(P.getY(i)); P.setX(i, P.getX(i) + dx); P.setZ(i, P.getZ(i) + dz); } trunk.computeVertexNormals(); }
  parts.push(trunk);
  const clumps: { p: THREE.Vector3; r: number; tint: number; fy?: number }[] = [];
  const PINE = !S && (kind % KINDS.length === 4 || kind % KINDS.length === 8);
  if (S) {
    // 굵은 가지: 갈래점에서 비스듬히 위로 휘며 뻗음 (TubeGeometry), 가지마다 잔가지 subs 개, 끝마다 잎 뭉치
    const [fx0, fz0] = off(K.h); const fork = new THREE.Vector3(fx0, K.h + 0.2, fz0);
    const nL = S.limbs[0] + Math.floor(rnd() * (S.limbs[1] - S.limbs[0] + 1));
    for (let i = 0; i < nL; i++) {
      const az = (i / nL) * Math.PI * 2 + (rnd() - 0.5) * 0.9, el = S.elev[0] + rnd() * (S.elev[1] - S.elev[0]);
      const len = (K.rx * S.reach + (K.cy + K.ry * 0.6 - K.h) * 0.6) * (0.8 + rnd() * 0.35);
      const dir = new THREE.Vector3(Math.sin(el) * Math.cos(az), Math.cos(el), Math.sin(el) * Math.sin(az));
      const mid = fork.clone().addScaledVector(dir, len * 0.5).add(new THREE.Vector3(0, len * 0.08, 0));
      const tip = fork.clone().addScaledVector(dir, len).add(new THREE.Vector3(0, len * 0.18, 0));
      const curve = new THREE.CatmullRomCurve3([fork.clone().add(new THREE.Vector3(0, -0.35, 0)), mid, tip]);
      const tube = new THREE.TubeGeometry(curve, 8, K.trunkR * 0.42, 5, false);
      { const P = tube.getAttribute('position') as THREE.BufferAttribute; for (let k = 0; k < P.count; k++) { const t = Math.floor(k / 6) / 8, c = curve.getPoint(t), f = 1 - t * 0.65; P.setXYZ(k, c.x + (P.getX(k) - c.x) * f, c.y + (P.getY(k) - c.y) * f, c.z + (P.getZ(k) - c.z) * f); } tube.computeVertexNormals(); }
      parts.push(tube);
      clumps.push({ p: tip.clone(), r: S.clumpR * (0.9 + rnd() * 0.4) * (K.rx / 3.3), tint: rnd() });
      clumps.push({ p: curve.getPoint(0.32).add(new THREE.Vector3(0, -0.2, 0)), r: S.clumpR * 0.75 * (K.rx / 3.3), tint: rnd() });   // 낮은 잎 뭉치 (가지 아래쪽으로 처짐)
      clumps.push({ p: curve.getPoint(0.6).add(new THREE.Vector3(0, 0.4, 0)), r: S.clumpR * 0.8 * (K.rx / 3.3), tint: rnd() });   // 가지 중간에도 잎 (안쪽이 비지 않게)
      for (let j = 0; j < S.subs; j++) {
        const t0 = 0.45 + rnd() * 0.4, base = curve.getPoint(t0), az2 = az + (rnd() - 0.5) * 2.2, el2 = Math.min(1.35, el + 0.2 + rnd() * 0.5), l2 = len * (0.35 + rnd() * 0.3);
        const d2 = new THREE.Vector3(Math.sin(el2) * Math.cos(az2), Math.cos(el2) + 0.15, Math.sin(el2) * Math.sin(az2)).normalize();
        const t2 = base.clone().addScaledVector(d2, l2);
        const c2 = new THREE.CatmullRomCurve3([base, base.clone().addScaledVector(d2, l2 * 0.5).add(new THREE.Vector3(0, l2 * 0.1, 0)), t2]);
        parts.push(new THREE.TubeGeometry(c2, 4, K.trunkR * 0.16, 4, false));
        clumps.push({ p: t2, r: S.clumpR * (0.65 + rnd() * 0.35) * (K.rx / 3.3), tint: rnd() });
      }
    }
  } else if (PINE) {
    // 소나무 (사진 7번 0–60°, 9번 239°): 굽은 맨 줄기 위로 가지가 옆으로 뻗고, 끝마다 납작한 우산 같은 잎 층이 여러 단
    const tiers = 4 + Math.floor(rnd() * 2), y0 = K.h, y1 = K.cy + K.ry * 0.6;
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1), y = y0 + (y1 - y0) * t, az = i * 2.4 + rnd() * 0.8, rr = K.rx * (1 - 0.4 * t) * (0.8 + rnd() * 0.5);
      const [dx, dz] = off(y - 0.6), base = new THREE.Vector3(dx, y - 0.6, dz), tip = new THREE.Vector3(dx + Math.cos(az) * rr, y, dz + Math.sin(az) * rr);
      const curve = new THREE.CatmullRomCurve3([base, base.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, 0.25, 0)), tip]);
      parts.push(new THREE.TubeGeometry(curve, 5, K.trunkR * 0.32, 4, false));
      clumps.push({ p: tip.clone().add(new THREE.Vector3(0, 0.25, 0)), r: (1.4 + rnd() * 0.7) * (K.rx / 2.4) * (1 - 0.3 * t), tint: rnd(), fy: 0.2 });
      if (t < 0.6) clumps.push({ p: new THREE.Vector3(dx - Math.cos(az) * rr * 0.7, y + 0.5, dz - Math.sin(az) * rr * 0.7), r: (1.1 + rnd() * 0.5) * (K.rx / 2.4), tint: rnd(), fy: 0.2 });   // 반대쪽에도 짧은 층
    }
  } else {
    for (let i = 0; i < 3; i++) {
      const b = new THREE.CylinderGeometry(K.trunkR * 0.25, K.trunkR * 0.45, K.rx * 0.9, 5, 1, true);
      b.translate(0, K.rx * 0.45, 0);
      b.rotateZ(0.7 + rnd() * 0.3);
      b.rotateY((i / 3) * Math.PI * 2 + rnd());
      { const yb = K.h + rnd() * 0.8, [dx, dz] = off(yb); b.translate(dx, yb, dz); }
      parts.push(b);
    }
  }
  const barkGeo = mergeGeometries(parts.map((p) => { const q = p.index ? p.toNonIndexed() : p; for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); return q; }))!;
  // 잎 판
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [];
  const c = new THREE.Vector3(0, K.cy, 0);
  const NC = Math.round(K.cards * 1.8 * (S ? 3.2 : PINE ? 2.6 : 2.6));   // 활엽: 작은 판을 많이 (사진 12번 0–104°: 납작한 큰 판이 아니라 빽빽하고 깊은 수관)   // 멀리서도 비치지 않게 빽빽 (사진 2번 194–239°: 길 건너 나무띠가 짙은 덩어리)
  for (let i = 0; i < NC; i++) {
    let p: THREE.Vector3, r: number, cl: { p: THREE.Vector3; r: number; tint: number; fy?: number } | null = null;
    if (clumps.length) {
      // 뭉치 안 (가장자리 쪽에 많이, 아래는 납작하게) — 수관 윤곽이 울퉁불퉁하고 뭉치 사이에 틈
      cl = clumps[Math.floor(rnd() * clumps.length)];
      const u = rnd() * Math.PI * 2, v = Math.acos(2 * rnd() - 1), rr = cl.r * (0.35 + 0.65 * Math.sqrt(rnd()));
      p = new THREE.Vector3(Math.sin(v) * Math.cos(u) * rr, Math.cos(v) * rr * (cl.fy ?? 0.72), Math.sin(v) * Math.sin(u) * rr).add(cl.p);
      r = Math.min(1, p.clone().sub(c).multiply(new THREE.Vector3(1 / K.rx, 1 / K.ry, 1 / K.rx)).length());
    } else {
      // 수관 타원체 안 (바깥쪽에 많이)
      const u = rnd() * Math.PI * 2, v = Math.acos(2 * rnd() - 1); r = 0.3 + 0.7 * Math.sqrt(rnd());
      p = new THREE.Vector3(Math.sin(v) * Math.cos(u) * K.rx * r, Math.cos(v) * K.ry * r * 0.9, Math.sin(v) * Math.sin(u) * K.rx * r).add(c);
    }
    const sz = K.card * (S ? 0.7 : PINE ? 0.55 : 0.44) * (0.75 + rnd() * 0.5);
    // 안쪽·아래 판은 어둡게 (수관 속 그늘), 바깥 위는 밝게 — 사진 가로수의 깊은 올리브 초록; 뭉치마다 색이 조금씩 다름 (노란빛·푸른빛)
    const sh = Math.min(1, 0.3 + 0.55 * r * r + 0.2 * Math.max(0, (p.y - K.cy) / K.ry) + rnd() * 0.1);
    const tt = cl ? (cl.tint - 0.5) * 0.16 : 0;
    const q = new THREE.Quaternion().setFromEuler(cl?.fy !== undefined && cl.fy < 0.5 ? new THREE.Euler(-Math.PI / 2 + (rnd() - 0.5) * 0.9, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.6, 'YXZ') : new THREE.Euler(rnd() * Math.PI, rnd() * Math.PI, rnd() * Math.PI));   // 소나무 잎 층: 판이 거의 눕도록 (납작한 우산 층)
    const ax = new THREE.Vector3(sz / 2, 0, 0).applyQuaternion(q), ay = new THREE.Vector3(0, sz / 2, 0).applyQuaternion(q);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    for (const [a, b] of corners) {
      const v3 = p.clone().addScaledVector(ax, a).addScaledVector(ay, b);
      pos.push(v3.x, v3.y, v3.z);
      // 법선: 수관 가운데에서 바깥 + 뭉치 가운데에서 바깥 (뭉치마다 둥글게 빛을 받음), 위쪽으로 조금 더
      const n = v3.clone().sub(c).multiply(new THREE.Vector3(1 / K.rx, 1 / K.ry, 1 / K.rx)).normalize();
      if (cl) n.multiplyScalar(0.45).add(v3.clone().sub(cl.p).normalize().multiplyScalar(0.55));
      n.add(new THREE.Vector3(0, 0.35, 0)).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push(((a + 1) / 2 + LEAF_CELL(kind % KINDS.length)) / 3, (b + 1) / 2);
      col.push(sh * (1 + tt), sh * (1 + tt * 0.4), sh * (1 - tt));
    }
  }
  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leafGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  leafGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  leafGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const bark = new THREE.BufferGeometry();
  bark.setAttribute('position', barkGeo.getAttribute('position'));
  bark.setAttribute('normal', barkGeo.getAttribute('normal'));
  bark.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(barkGeo.getAttribute('position').count * 2), 2));
  bark.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(barkGeo.getAttribute('position').count * 3).fill(1), 3));
  const geo = mergeGeometries([bark, leafGeo], true)!;
  return geo;
}

/** 같은 수종이라도 가지 짜임이 다른 모양 수 */
export const TREE_VARIANTS = 4;
const cache = new Map<number, THREE.BufferGeometry>();
export function treeGeo(kind: number, variant = 0) {
  const key = (kind % KINDS.length) * 16 + (variant % TREE_VARIANTS);
  let g = cache.get(key);
  if (!g) { g = treeGeometry(kind, variant % TREE_VARIANTS); g.userData.shared = true; cache.set(key, g); }
  return g;
}
/** 자리마다 정해지는 모양 번호 (같은 나무는 늘 같은 모양) */
export const treeVariantAt = (x: number, z: number) => Math.floor((Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * TREE_VARIANTS);
export const TREE_KINDS = KINDS.length;
