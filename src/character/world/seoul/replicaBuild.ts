/**
 * 복제 구역 짓기 (public/replica/<구역>.json → three.js): 거리뷰 사진에서 읽은 것만
 *  · 교통섬: 외곽(지도 찻길에서 뽑은 고리 + 분수처럼 사진·OSM 에 있는 것)을 거리 지도(SDF)로 합쳐
 *    화강석 연석 + 회색 보도블록 판, 'planted' 는 보행로(OSM footway) 양옆 화단(내후성 강판 테두리, 강자갈, 억새·관목·침엽수·돌),
 *    가장자리 파이프 난간(보행로 끝은 터 둠), 분수(돌 테두리·물·스테인리스 고리 조형물), 그늘막
 *  · 재질은 Poly Haven(CC0) 사진 재질만: 보도블록 square_concrete_pavers(무채색), 화강석 granite_tile, 강자갈 ganges_river_pebbles,
 *    강판 metal_plate(녹 빛), 풀잎 grass_medium_02·잎 shrub_04 그림(투명 처리)
 */
import * as THREE from 'three';
import { trafficPart, trafficSurface } from './trafficSurfaces';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { curbMaterial, roadMaterial } from './roads';
import { pbrMaterial, realSurface, worldMapped } from '../../render/realism';
import { rampSides, type ReplicaArea, type ReplicaIsland, type ReplicaObject } from './replica';
import { tactileMaterial } from './furniture';
import { buildMarks } from './replicaMarks';
import { ground3d } from './ground';
import { buildStreetObject } from './replicaStreet';
import { treeGeo, treeMaterials, TREE_VARIANTS, treeVariantAt } from './trees';
import { treeField, speciesAsset, formAsset, type FieldTree } from './treeModels';

const FILL = 0.28;
const PAR = 0.9;        // 지하차도 난간벽 높이 (길 위, 사진 19번)      // 섬 윗면 (인도 0.26 위)
const ROAD = 0.1;       // 찻길 면
const BED = 0.36;       // 화단 흙·자갈 면
const EDGE = 0.42;      // 화단 강판 테두리 위
const STEP = 0.25;      // 거리 지도 간격 (m)

type H = (x: number, z: number) => number;
interface Grid { x0: number; z0: number; nx: number; nz: number; v: Float32Array }

// ── 거리 함수
function ringSDF(ring: number[][], x: number, z: number) {
  let inside = false, m = 1e9;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], [bx, bz] = ring[i];
    if ((az > z) !== (bz > z) && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
    const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
    m = Math.min(m, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return inside ? m : -m;   // 안이 +
}
function lineDist(lines: number[][], x: number, z: number) {
  let m = 1e9;
  for (const p of lines) for (let k = 0; k + 3 < p.length; k += 2) {
    const ax = p[k], az = p[k + 1], vx = p[k + 2] - ax, vz = p[k + 3] - az, L2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
    m = Math.min(m, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return m;
}
function grid(bb: number[], f: (x: number, z: number) => number): Grid {
  const x0 = bb[0] - 1, z0 = bb[1] - 1, nx = Math.ceil((bb[2] - bb[0] + 2) / STEP) + 1, nz = Math.ceil((bb[3] - bb[1] + 2) / STEP) + 1;
  const v = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = f(x0 + i * STEP, z0 + j * STEP);
  return { x0, z0, nx, nz, v };
}
const at = (g: Grid, x: number, z: number) => {
  const fx = (x - g.x0) / STEP, fz = (z - g.z0) / STEP;
  const i = Math.max(0, Math.min(g.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(g.nz - 2, Math.floor(fz)));
  const tx = Math.min(1, Math.max(0, fx - i)), tz = Math.min(1, Math.max(0, fz - j)), v = g.v, n = g.nx;
  return (v[j * n + i] * (1 - tx) + v[j * n + i + 1] * tx) * (1 - tz) + (v[(j + 1) * n + i] * (1 - tx) + v[(j + 1) * n + i + 1] * tx) * tz;
};

/** 볼록 껍질 (monotone chain) */
function hull(p: [number, number][]) {
  p = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1)).map((q) => [q[0], q[1]]);
}
/** marching squares: v ≥ 0 인 곳을 채운 위 보는 면 (높이 H + lift) */
function isoFill(g: Grid, H: H, lift: number, uvScale = 0) {
  const pos: number[] = [];
  const { x0, z0, nx, nz, v } = g;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
    const val = c.map(([a, b]) => v[b * nx + a]);
    if (val.every((q) => q < 0)) continue;
    const poly: [number, number][] = [];
    for (let k = 0; k < 4; k++) {
      const a = val[k], b = val[(k + 1) % 4];
      const [ia, ja] = c[k], [ib, jb] = c[(k + 1) % 4];
      if (a >= 0) poly.push([x0 + ia * STEP, z0 + ja * STEP]);
      if ((a >= 0) !== (b >= 0)) { const t = a / (a - b); poly.push([x0 + (ia + (ib - ia) * t) * STEP, z0 + (ja + (jb - ja) * t) * STEP]); }
    }
    for (let k = 1; k + 1 < poly.length; k++) for (const p of [poly[0], poly[k + 1], poly[k]]) pos.push(p[0], H(p[0], p[1]) + lift, p[1]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // 법선 = 땅 기울기 (2026-12-12, 길 감사 — replicaMarks 와 같은 식): 0.25 m 칸이라 면은 이미 땅을 따름, 법선만 위(0,1,0) 고정이던 것.
  //  평평하면 정확히 (0, 1, 0) 그대로 (기본 평평한 핵심부는 바뀌는 것 없음)
  const nor: number[] = [];
  for (let k = 0; k < pos.length; k += 3) {
    const x = pos[k], z = pos[k + 2], e = 0.25;
    const gx = (H(x + e, z) - H(x - e, z)) / (2 * e), gz = (H(x, z + e) - H(x, z - e)) / (2 * e);
    if (Math.abs(gx) < 1e-6 && Math.abs(gz) < 1e-6) { nor.push(0, 1, 0); continue; }
    const l = Math.hypot(gx, 1, gz); nor.push(-gx / l, 1 / l, -gz / l);
  }
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const uv: number[] = []; for (let k = 0; k < pos.length; k += 3) uv.push(pos[k] * uvScale, pos[k + 2] * uvScale);
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}
/** 등고선 v = 0 조각들 (선분) */
function isoLines(g: Grid) {
  const out: [number, number, number, number][] = [];
  const { x0, z0, nx, nz, v } = g;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
    const val = c.map(([a, b]) => v[b * nx + a]);
    const p: number[] = [];
    for (let k = 0; k < 4; k++) {
      const a = val[k], b = val[(k + 1) % 4];
      if ((a >= 0) !== (b >= 0)) { const [ia, ja] = c[k], [ib, jb] = c[(k + 1) % 4]; const t = a / (a - b); p.push(x0 + (ia + (ib - ia) * t) * STEP, z0 + (ja + (jb - ja) * t) * STEP); }
    }
    for (let k = 0; k + 3 < p.length; k += 4) out.push([p[k], p[k + 1], p[k + 2], p[k + 3]]);
  }
  return out;
}
/** 선분마다 세로 벽 (lo~hi), 앞면은 grid 값이 작아지는 쪽(밖) */
function walls(g: Grid, segs: [number, number, number, number][], H: H, lo: number, hi: number) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  for (const [ax, az, bx, bz] of segs) {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const gx = at(g, mx + 0.05, mz) - at(g, mx - 0.05, mz), gz = at(g, mx, mz + 0.05) - at(g, mx, mz - 0.05), gl = Math.hypot(gx, gz) || 1;
    const nx = -gx / gl, nz = -gz / gl;
    const ha = H(ax, az), hb = H(bx, bz);
    const q = [[ax, ha + lo, az], [bx, hb + lo, bz], [bx, hb + hi, bz], [ax, ha + hi, az]];
    const ex = bx - ax, ez = bz - az, flip = ez * nx - ex * nz > 0;
    const tri = flip ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const k of tri) { pos.push(...q[k]); nor.push(nx, 0, nz); uv.push(0, 0); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}
/** 선분들을 이어 폴리라인 */
function chain(segs: [number, number, number, number][]) {
  const key = (x: number, z: number) => `${x.toFixed(3)},${z.toFixed(3)}`;
  const adj = new Map<string, [number, number][]>();
  for (const [ax, az, bx, bz] of segs) {
    (adj.get(key(ax, az)) ?? adj.set(key(ax, az), []).get(key(ax, az))!).push([bx, bz]);
    (adj.get(key(bx, bz)) ?? adj.set(key(bx, bz), []).get(key(bx, bz))!).push([ax, az]);
  }
  const used = new Set<string>(), lines: [number, number][][] = [];
  for (const [ax, az] of segs) {
    if (used.has(key(ax, az))) continue;
    const line: [number, number][] = [[ax, az]]; used.add(key(ax, az));
    for (let dir = 0; dir < 2; dir++) {
      let cur = dir === 0 ? line[line.length - 1] : line[0];
      for (;;) {
        const nx = (adj.get(key(cur[0], cur[1])) ?? []).find(([x, z]) => !used.has(key(x, z)));
        if (!nx) break;
        used.add(key(nx[0], nx[1]));
        if (dir === 0) line.push(nx); else line.unshift(nx);
        cur = nx;
      }
    }
    lines.push(line);
  }
  return lines;
}

// ── 공유 재질·모양 (한 번)
let S: ReturnType<typeof makeShared> | null = null;
function makeShared() {
  const tl = new THREE.TextureLoader();
  const tex = (u: string) => { const t = tl.load(u); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const grassTex = tex('/textures/plants/foliage006/blades.png'), leafTex = tex('/textures/plants/shrub_leaves.png');
  const foliage = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 });
  const paver = pbrMaterial('squarePavers', 1.8, { tint: '#f4f3f0', normalScale: 0.6, gray: 0.92 });
  paver.color.multiplyScalar(1.16);   // 사진 4번 284°: 밝은 회색 보도블록 (잰 가운데값 162 대 151 → ×1.16, 길 세션 보도와 같게)
  paver.polygonOffset = true; paver.polygonOffsetFactor = -2; paver.polygonOffsetUnits = -2;
  const corten = pbrMaterial('metalPanel', 1.5, { tint: '#8a4a26', roughness: 0.85, normalScale: 0.5 });
  const rail = realSurface('#6f7378', 'metal') as THREE.MeshStandardMaterial; rail.roughness = 0.5;
  const steel = new THREE.MeshStandardMaterial({ color: '#d9dde0', metalness: 1, roughness: 0.18 });
  const water = new THREE.MeshPhysicalMaterial({ color: '#2d3d44', roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02 });
  const canopy = new THREE.MeshStandardMaterial({ color: '#244a38', roughness: 0.85, side: THREE.DoubleSide });   // 짙은 초록 천 (사진 2번 0°, 청록 아님)
  const canopyTrim = new THREE.MeshStandardMaterial({ color: '#f2f2ee', roughness: 0.7, side: THREE.DoubleSide });
  const mats = {
    paver, curb: curbMaterial(), pebbles: pbrMaterial('pebbles', 1.0, { tint: '#e2dfd8' }),
    corten, rail, steel, water, canopy, canopyTrim, granite: pbrMaterial('granite', 0.8, { tint: '#b7b3ad' }), rock: pbrMaterial('stoneClad', 0.7, { tint: '#a9a49c' }), darkStone: pbrMaterial('granite', 0.8, { tint: '#4a4a4d' }),
    grass: foliage(grassTex), leaf: foliage(leafTex),
    // 고운 풀 덩어리 판 (Poly Haven grass_medium_01, CC0: 바탕 그림 + 투명도 그림 그대로)
    plume: new THREE.MeshStandardMaterial({ map: tex('/textures/plants/grass_medium_01/grass_medium_01_diff_1k.jpg'), alphaMap: tl.load('/textures/plants/grass_medium_01/grass_medium_01_alpha_1k.jpg'), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 }),
    // 지하차도: 옹벽·머리벽 밝은 회색 콘크리트(사진 23·20번), 천장 어두운 콘크리트, 아스팔트, 노면 표시, 흰 난간, 주황 유도봉, 노란 충격흡수대, 천장 등
    asphalt: pbrMaterial('asphalt', 4, { tint: '#9a9a9a' }), retain: pbrMaterial('wallConcrete', 6, { tint: '#f6f5f1', normalScale: 0.35, gray: 0.95, flat: 0.8 }),
    ceiling: (() => { const m = pbrMaterial('wallConcrete', 6, { tint: '#efece6', normalScale: 0.35, gray: 0.95, flat: 0.7 }); m.emissive.set('#3a3833'); return m; })(),   // 아래를 봐서 하늘빛을 못 받음 → 천장 등 빛만큼 조금
    lineWhite: new THREE.MeshStandardMaterial({ color: '#e8e8e4', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    lineYellow: new THREE.MeshStandardMaterial({ color: '#e0b030', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    whiteRail: new THREE.MeshStandardMaterial({ color: '#eceeef', roughness: 0.35, metalness: 0.3 }),
    delineator: new THREE.MeshStandardMaterial({ color: '#f06a1e', roughness: 0.5 }),
    cushion: new THREE.MeshStandardMaterial({ color: '#f2c218', roughness: 0.55 }),
    // 발광 3.2 (2026-12-11 렌더 기능 6): 깊은 터널 벽 휘도(장면 단위 ≈ 0.032, p30 194) 의 ≈100 배 — 실제 LED 등처럼 번짐. 볼륨 v14 는 2.2 로 구움 → 다시 구우면 bounceLamp × 2.2/3.2
    tunnelLight: new THREE.MeshStandardMaterial({ color: '#fff6e0', emissive: '#fff1d0', emissiveIntensity: 3.2 }),
    // 지하철 출입구: 베이지 화강석(3호선 정자), 스테인리스 틀, 초록빛 유리, 빨간 버팀(신분당선)
    kioskDark: new THREE.MeshStandardMaterial({ color: '#2e2b28', roughness: 0.8 }),
    beigeStone: (() => { const m = pbrMaterial('granite', 0.8, { tint: '#ece4d6', gray: 0.45, flat: 0.45 }); m.emissive.set('#2e2b26'); grime(m, 0.8); return m; })(),
    monument: rockMaterial(),
    steelFrame: new THREE.MeshStandardMaterial({ color: '#c9cdd0', metalness: 0.85, roughness: 0.3 }),
    exitGlass: new THREE.MeshPhysicalMaterial({ color: '#4f8f78', metalness: 0, roughness: 0.12, envMapIntensity: 0.45, transparent: true, opacity: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.15, depthWrite: false, side: THREE.DoubleSide }),   // 맑은 초록 유리 (사진 10번 0°: 안이 비쳐 보임; 6번은 안이 어두워 짙어 보임)
    redBrace: new THREE.MeshStandardMaterial({ color: '#c8323c', roughness: 0.45, metalness: 0.3 }),
  };
  for(const [key,m] of Object.entries({rail,canopy,canopyTrim,whiteRail:mats.whiteRail,delineator:mats.delineator,
    cushion:mats.cushion,tunnelLight:mats.tunnelLight,kioskDark:mats.kioskDark,steelFrame:mats.steelFrame,
    exitGlass:mats.exitGlass,redBrace:mats.redBrace}))trafficSurface(m,key.startsWith('canopy')?'canvas':key);
  // 억새·수크령 덩어리: 풀잎 판 18장 (아래가 모이고 위가 퍼짐, 휘어짐)
  // 풀잎 낱장: ambientCG Foliage006 (CC0 풀잎 스캔, public/textures/plants/foliage006/blades.png) 의 곧은 잎 칸 (1024 px)
  const BLADES: [number, number, number, number][] = [[541, 22, 567, 473], [389, 38, 423, 461], [213, 45, 249, 444], [78, 53, 115, 983], [226, 516, 262, 1018], [392, 534, 426, 1000], [534, 545, 572, 1006]];
  const blade = (seed: number) => {
    let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 180; k++) {   // 2026-12-10: 사진 2번 I5 포기는 둥글고 꽉 찬 덩어리 → 잎 180장, 폭 3 cm
      const [u0, v0, u1, v1] = BLADES[k % BLADES.length].map((q) => q / 1024);
      const a = r() * Math.PI * 2, rim = Math.sqrt(r()), lean = 0.1 + rim * 0.8, h = 0.75 + r() * 0.4, w = 0.03;   // 분수꼴 (수크령): 가운데 곧게, 가장자리만 휘어 늘어짐   // 가늘고 고운 잎 (사진 2번 I5: 깃털 같은 수크령·억새, 넓은 띠 잎이 아님)
      const g = new THREE.PlaneGeometry(w, h, 1, 3);
      const p = g.getAttribute('position') as THREE.BufferAttribute, uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i) + h / 2, t = y / h;
        p.setXYZ(i, p.getX(i), y * (1 - 0.25 * lean * t * t), lean * t * t * h * 0.7);
        uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), 1 - v1 + (v1 - v0) * uv.getY(i));
      }
      g.rotateY(a); g.translate(Math.cos(a) * 0.05 * (1 + rim), 0, Math.sin(a) * 0.05 * (1 + rim));
      parts.push(g);
    }
    const m = mergeGeometries(parts)!;
    // 법선: 위·바깥 (덩어리 전체가 부드럽게 빛 받게)
    const p = m.getAttribute('position') as THREE.BufferAttribute, n = m.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3(p.getX(i), 0.6, p.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
    return m;
  };
  // 잎 덩어리: 타원체 겉에 잎 판 (atlas 4장 중 하나)
  const leafy = (seed: number, count: number, rx: number, ry: number, cone: boolean) => {
    let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const parts: THREE.BufferGeometry[] = [];
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let k = 0; k < count; k++) {
      const a = r() * Math.PI * 2, y = r();
      const rad = cone ? rx * (1 - y) * (0.6 + 0.4 * Math.sqrt(r())) : rx * Math.sqrt(1 - (2 * y - 1) ** 2) * (0.75 + 0.25 * r());
      const yy = cone ? y * ry : y * ry * 2 * 0.95 + 0.05;
      const g = new THREE.PlaneGeometry(cone ? 0.07 : 0.1, cone ? 0.16 : 0.2);
      const L = k % 4; const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (L + uv.getX(i)) / 4);
      e.set((r() - 0.5) * 1.6, r() * Math.PI * 2, (r() - 0.5) * 1.6); q.setFromEuler(e);
      g.applyQuaternion(q); g.translate(Math.cos(a) * rad, yy, Math.sin(a) * rad);
      const p = g.getAttribute('position') as THREE.BufferAttribute, n = g.getAttribute('normal') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3(p.getX(i), p.getY(i) - (cone ? ry * 0.4 : ry), p.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
      parts.push(g);
    }
    return mergeGeometries(parts)!;
  };
  const rock = new THREE.IcosahedronGeometry(0.3, 1);
  { const p = rock.getAttribute('position') as THREE.BufferAttribute; let s = 77; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (let i = 0; i < p.count; i++) { const f = 0.8 + r() * 0.35; p.setXYZ(i, p.getX(i) * f * 1.3, Math.max(-0.1, p.getY(i) * f * 0.75), p.getZ(i) * f); } rock.computeVertexNormals(); }
  // 고운 풀 덩어리: 그림 속 풀 무더기 5개 중 하나를 세 장 엇갈려 세움 (사진 2번 I5: 가늘고 부드러운 깃털 같은 풀)
  const CLUMPS: [number, number, number, number][] = [[210, 770, 490, 925], [605, 780, 840, 880], [25, 895, 200, 1000], [250, 905, 500, 1000], [590, 890, 830, 1000]];
  const plume = (seed: number) => {
    let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 4; k++) {
      const [u0, v0, u1, v1] = CLUMPS[Math.floor(r() * 5)].map((q) => q / 1024), asp = (u1 - u0) / (v1 - v0);
      const h = 0.7, w = h * asp, g = new THREE.PlaneGeometry(w, h);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), 1 - v1 + (v1 - v0) * uv.getY(i));
      g.translate(0, h / 2, 0); g.rotateY((k * Math.PI) / 4 + r() * 0.3);
      parts.push(g);
    }
    const m = mergeGeometries(parts)!;
    const p = m.getAttribute('position') as THREE.BufferAttribute, n = m.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3(p.getX(i), 0.8, p.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
    return m;
  };
  const geos = { grass: blade(11), plume: plume(5), shrub: leafy(23, 150, 0.55, 0.42, false), conifer: leafy(41, 260, 0.38, 1.7, true), rock };
  for (const g of Object.values(geos)) g.userData.shared = true;
  // 포기마다 가로 반지름 (크기 1일 때, 잎 끝까지): 화단 밖으로 늘어지지 않게 심을 때 씀
  const radiusXZ = (g: THREE.BufferGeometry) => { const p = g.getAttribute('position') as THREE.BufferAttribute; let r = 0; for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i))); return r; };
  const geoR = { grass: radiusXZ(geos.grass), plume: radiusXZ(geos.plume), shrub: radiusXZ(geos.shrub), conifer: radiusXZ(geos.conifer), rock: radiusXZ(geos.rock) };
  return { mats, geos, geoR };
}

// 지하차도 이름 (입구 머리벽 글자: 사진 23번 104° — 밝은 벽에 어두운 글자, OSM 이름 그대로)
const nameMats = new Map<string, THREE.Material>();
function nameMat(name: string) {
  let m = nameMats.get(name);
  if (m) return m;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d8d7d2'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#3b3a38'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 64px "Malgun Gothic", "Noto Sans KR", sans-serif';
  const chars = [...name], step = c.width / (chars.length + 1);
  chars.forEach((ch, i) => g.fillText(ch, step * (i + 1), 50));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 });
  nameMats.set(name, m);
  return m;
}

// 지하철 출입구 판: 노선 색 바탕에 흰 글자 (역 이름·출구 번호 — 실제 공공 표기 그대로)
const signMats = new Map<string, THREE.Material>();
function signMat(text: string, color: string) {
  const key = text + color; let m = signMats.get(key);
  if (m) return m;
  const c = document.createElement('canvas'); c.width = 512; c.height = 104;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2c2f33'; g.fillRect(0, 0, 512, 104);
  g.fillStyle = color; g.fillRect(0, 0, 104, 104);
  const [name, ref] = text.split(/\s{2,}|\s(?=\d+$)/);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 60px Arial, sans-serif'; g.fillText(ref ?? '', 52, 54);
  g.font = 'bold 50px "Malgun Gothic", "Noto Sans KR", sans-serif'; g.fillText(name, 308, 54);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.35 });
  trafficSurface(m,'print');
  signMats.set(key, m);
  return m;
}


/** 텍스처는 무늬만 (건물 세션 phWallMat 과 같은 꼴): diffuse = 알베도 × (1 + k·(텍스처/평균 − 1)), 그 뒤 무채색 쪽으로 gray.
 *  k ≈ 0.3 칠한 벽·천장, ≈ 0.45 날 콘크리트. 렌더 세션 공용 pbrMaterial 이 k 를 받으면 그쪽으로 옮김 */
function detailMat(m: THREE.MeshStandardMaterial, k: number, gray = 0) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  #ifdef USE_MAP
  { vec3 texMean = max(texture2D(map, vec2(0.5), 12.0).rgb, vec3(1e-3));
    diffuseColor.rgb = diffuse * (1.0 + ${k.toFixed(2)} * (sampledDiffuseColor.rgb / texMean - 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))), ${gray.toFixed(2)}); }
  #endif`);
  };
  m.customProgramCacheKey = () => `${key.call(m)}|detail${k}|g${gray}`;
  return m;
}

/** 빗물 때 자국 (사진 9번 104°·5번 194°: 3호선 출입구 베이지 돌의 처마·윗면이 회색으로 얼룩, 벽에 세로 줄) —
 *  ambientCG Leaking012A (CC0) 의 줄무늬 그림(거칠기 맵)을 세상 좌표로 붙여 어둡게. 윗면은 더 진함 */
let STREAKS: THREE.Texture | null = null;
function grime(m: THREE.MeshStandardMaterial, amount: number, tint = '#6e6a63') {
  if (!STREAKS) { STREAKS = new THREE.TextureLoader().load('/textures/pbr/leaking_012a/streaks.jpg'); STREAKS.wrapS = STREAKS.wrapT = THREE.RepeatWrapping; }
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey, tex = STREAKS, col = new THREE.Color(tint);
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uStreaks = { value: tex }; sh.uniforms.uGrimeCol = { value: col };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGrimeW;\nvarying vec3 vGrimeN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGrimeW = (modelMatrix * vec4(transformed, 1.0)).xyz; vGrimeN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uStreaks; uniform vec3 uGrimeCol; varying vec3 vGrimeW; varying vec3 vGrimeN;')
      .replace('#include <map_fragment>', `#include <map_fragment>
  { vec3 an = abs(vGrimeN); vec2 q = an.x > an.z ? vGrimeW.zy : vGrimeW.xy; if (an.y > 0.7) q = vGrimeW.xz;
    float st = clamp(1.0 - texture2D(uStreaks, q * vec2(0.35, 0.22)).r * 1.6, 0.0, 1.0);
    float g = clamp(st * ${amount.toFixed(3)} + (an.y > 0.7 ? ${(amount * 0.6).toFixed(3)} : 0.0), 0.0, 0.85);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uGrimeCol / 0.62, g); }`);
  };
  m.customProgramCacheKey = () => `${key.call(m)}|grime${amount}`;
}

/** 거친 화강암 자연석 (Poly Haven rock_boulder_dry, CC0, public/textures/pbr/rock_boulder_dry): 사진의 누런 기운을 빼 회백색 + 검은 반점 */
function rockMaterial() {
  const L = new THREE.TextureLoader(), base = '/textures/pbr/rock_boulder_dry/';
  const ld = (f: string, srgb = false) => { const t = L.load(base + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const m = new THREE.MeshStandardMaterial({ map: ld('diff.jpg', true), normalMap: ld('nor.jpg'), roughnessMap: ld('rough.jpg'), color: '#f2f2ef', roughness: 1, metalness: 0 });
  m.normalScale.setScalar(1.6);
  worldMapped(m, 1.4);
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  { float l = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)); diffuseColor.rgb = vec3(l) * vec3(1.0, 1.0, 0.985); diffuseColor.rgb = pow(diffuseColor.rgb, vec3(0.8)) * 1.05; }`);
  };
  m.customProgramCacheKey = () => `${key.call(m)}|rockGrey`;
  return m;
}

// 돌에 새긴 글자 (어두운 회색, 바탕 투명)
function carvedMat(text: string, sub = '') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 200;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1c1a18'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 118px "Batang", "Noto Serif KR", "Malgun Gothic", serif';
  const tw = g.measureText(text).width; g.save(); g.translate(256, 78); g.scale(Math.min(1, 490 / tw), 1); g.fillText(text, 0, 0); g.restore();
  if (sub) { g.fillStyle = '#55524c'; g.font = 'italic 34px Georgia, "Times New Roman", serif'; g.fillText(sub, 256, 168); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.3, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 });
}

export interface ReplicaBuilt { group: THREE.Group; dispose(): void }

export function buildReplica(area: ReplicaArea, H: H): ReplicaBuilt {
  S ??= makeShared();
  const { mats, geos, geoR } = S;
  const group = new THREE.Group(); group.name = `replica:${area.area}`;
  const own: THREE.BufferGeometry[] = [];
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = { cast: false, receive: true }) => {
    if (!geo.getAttribute('position')?.count) return;
    if(mat.userData?.trafficPhoto)trafficPart(geo,mat);
    own.push(geo); const m = new THREE.Mesh(geo, mat); m.castShadow = shadow.cast; m.receiveShadow = shadow.receive; group.add(m);
  };
  const inst: Record<'grass' | 'plume' | 'shrub' | 'conifer' | 'rock', { m: THREE.Matrix4; c: THREE.Color }[]> = { grass: [], plume: [], shrub: [], conifer: [], rock: [] };
  const railParts: THREE.BufferGeometry[] = [];
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const isl of area.islands) {
    seed = 1 + [...isl.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 100000;
    buildIsland(isl);
  }
  // 실사 나무 (treeModels.ts): 활엽 가로수 모양(0 느티·1 은행·2 버즘·6 칠엽·7 꽃나무)은 수종별 꼴 (ez-tree 로 만든 가지 + CC0 껍질·잎, tree-species.json)
  //  나무마다 잰 높이·수관 폭에 맞춰 씀. 소나무(4·8) pine, 메타세쿼이아(5) metasequoia 꼴.
  const BROAD = new Set([0, 1, 2, 4, 5, 6, 7, 8]), fieldTrees: Record<string, FieldTree[]> = {}, forestTrees: FieldTree[] = [];
  const crownW = (k: number, v: number) => { const g = treeGeo(k, v); if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox!; return { top: b.max.y, w: ((b.max.x - b.min.x) + (b.max.z - b.min.z)) / 2 }; };
  for (const o of area.objects) buildObject(o);
  for (const u of area.underpass ?? []) buildUnderpass(u);
  for (const [asset, list] of Object.entries(fieldTrees)) group.add(treeField(asset, list));
  if (forestTrees.length) group.add(treeField('zelkova', forestTrees, { tiers: [{ lod: 0, r: 25, max: 6 }], shadow: false }));
  // 노면 표시 (도로 세션 담당: replicaMarks.ts)
  for (const o of buildMarks(area, H)) { group.add(o); o.traverse((m) => { const g = (m as THREE.Mesh).geometry; if (g && !g.userData.shared) own.push(g); }); }
  // 풀·관목·침엽수·돌: 인스턴싱
  const IM = (geo: THREE.BufferGeometry, mat: THREE.Material, list: { m: THREE.Matrix4; c: THREE.Color }[], cast: boolean) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((q, k) => { im.setMatrixAt(k, q.m); im.setColorAt(k, q.c); });
    im.castShadow = cast; im.receiveShadow = true; group.add(im);
  };
  IM(geos.grass, mats.grass, inst.grass, false);
  IM(geos.plume, mats.plume, inst.plume, false);
  IM(geos.shrub, mats.leaf, inst.shrub, true);
  IM(geos.conifer, mats.leaf, inst.conifer, true);
  IM(geos.rock, mats.rock, inst.rock, true);
  if (railParts.length) add(mergeGeometries(railParts)!, mats.rail, { cast: true, receive: true });

  function place(kind: keyof typeof inst, x: number, z: number, y: number, s: number, col: THREE.ColorRepresentation, sy = s) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2), new THREE.Vector3(s, sy, s));
    const c = new THREE.Color(col); c.offsetHSL((rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.08);
    inst[kind].push({ m, c });
  }

  function buildIsland(isl: ReplicaIsland) {
    const ring = isl.ring;
    const walks = isl.walks ?? [];
    const circles = (isl.objects ?? []).filter((o) => o.kind === 'fountain').map((o) => ({ x: o.x, z: o.z, r: (o.r as number) + 1.2 }));
    const xs = ring.map((p) => p[0]).concat(circles.flatMap((c) => [c.x - c.r, c.x + c.r]));
    const zs = ring.map((p) => p[1]).concat(circles.flatMap((c) => [c.z - c.r, c.z + c.r]));
    const bb = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    // 섬 = 지도 고리 ∪ 분수 둘레 (hull: 사진에 한 덩어리 포장으로 보이면 둘을 감싼 볼록 껍질)
    let shape = ring;
    if (isl.hull && circles.length) {
      const pts = ring.map((p) => [p[0], p[1]] as [number, number]);
      for (const c of circles) for (let k = 0; k < 24; k++) pts.push([c.x + Math.cos((k / 24) * Math.PI * 2) * c.r, c.z + Math.sin((k / 24) * Math.PI * 2) * c.r]);
      shape = hull(pts);
    }
    const sdf = (x: number, z: number) => { let d = ringSDF(shape, x, z); for (const c of circles) d = Math.max(d, c.r - Math.hypot(x - c.x, z - c.z)); return d; };
    const g = grid(bb, sdf);
    // 연석(화강석) 세로 면 + 보도블록 윗면
    const edge = isoLines(g);
    add(walls(g, edge, H, ROAD - 0.02, FILL), mats.curb);
    add(isoFill(g, H, FILL), mats.paver);
    const ww = isl.walkWidth || 0;
    // 화단: 섬 가장자리 0.6m 띠와 보행로를 뺀 곳
    if (isl.kind === 'planted') {
      // bedCut (2026-12-12 길 감사, 메인 지적 XW-4): 횡단보도가 닿는 자리처럼 항공에서 포장인 곳은 화단을 비움 (다각형 안 = 화단 없음, 0.3 m 띄움)
      const bedCut = ((isl as { bedCut?: number[][][] }).bedCut ?? []);
      const bg = grid(bb, (x, z) => { let v = Math.min(sdf(x, z) - 0.6, lineDist(walks, x, z) - ww / 2); for (const c of bedCut) v = Math.min(v, -ringSDF(c, x, z) - 0.3); return v; });
      const be = isoLines(bg);
      add(walls(bg, be, H, FILL - 0.01, EDGE), mats.corten, { cast: true, receive: true });
      add(isoFill(bg, H, BED), mats.pebbles);
      // 심기 (사진: 억새류가 많고, 노란빛 관목, 작은 침엽수 드문드문, 돌)
      const area = bg.v.reduce((a, v) => a + (v > 0 ? STEP * STEP : 0), 0);
      // 모든 포기는 화단 안에: 잎 끝(가로 반지름 R0·크기)이 화단 가장자리에서 0.2 m 넘게 나가지 않게 크기를 줄이고, 너무 작아지면 심지 않음
      //  (사진 1·4번: 연석 뒤로 물러난 낮은 포기, 길·건널목 위로 늘어지지 않음)
      const fit = (kind: keyof typeof geoR, x: number, z: number, s: number) => Math.min(s, (at(bg, x, z) + 0.2) / geoR[kind]);
      const tryPlace = (n: number, minIn: number, f: (x: number, z: number) => void) => {
        for (let k = 0, got = 0; k < n * 20 && got < n; k++) {
          const x = bb[0] + rnd() * (bb[2] - bb[0]), z = bb[1] + rnd() * (bb[3] - bb[1]);
          if (at(bg, x, z) < minIn) continue;
          f(x, z); got++;
        }
      };
      // 사진 2번 0–149°: 수크령·억새 포기(0.6–1 m)가 띄엄띄엄, 둥근 연두 관목, 작은 침엽수, 사이로 흰 회색 자갈·돌이 많이 보임
      //  (2026-12-09 검토: 빽빽한 한 덩어리였음 → 포기 수를 줄여 땅이 보이게, 돌을 늘림)
      // 2026-12-10 검토: 사진은 맑은 연두 수크령 포기가 주인공, 관목은 드문드문, 돌 보임 — 풀잎 그림 grass_blades(선형 알베도 0.29/0.28/0.13, 연두) 포기를 많이·크게, 색 곱은 1 이하(물리 알베도)
      /* plume (grass_medium_01: 넓은 잎·짙은 알베도 0.09) 는 사진의 수크령과 달라 뺌 — 2026-12-10 */ void 0; if (isl.id === '__none__') tryPlace(Math.round(area / 2.5), 0.35, (x, z) => { const s0 = fit('plume', x, z, 1.1 + rnd() * 0.5); if (s0 < 0.45) return; place('plume', x, z, H(x, z) + BED, s0, '#ffffff', Math.min(0.9 + rnd() * 0.5, s0 * 1.1)); });
      tryPlace(Math.round(area / 0.6), 0.25, (x, z) => { const s0 = fit('grass', x, z, 1.3 + rnd() * 0.4); if (s0 < 0.5) return; place('grass', x, z, H(x, z) + BED, s0, ['#ffffff', '#f2f6ee', '#e8f0e2'][Math.floor(rnd() * 3)]   /* Foliage006 스캔 색 그대로 (선형 0.12/0.27/0.02) */, Math.min(0.8 + rnd() * 0.25, s0 * 0.8)); });
      tryPlace(Math.round(area / 8), 0.45, (x, z) => { const s0 = fit('shrub', x, z, 0.7 + rnd() * 0.4); if (s0 < 0.4) return; place('shrub', x, z, H(x, z) + BED, s0, rnd() < 0.5 ? '#cfe8a0' : '#a8cc84', Math.min(0.9 + rnd() * 0.5, s0 * 1.3)); });
      tryPlace(Math.max(1, Math.round(area / 30)), 0.9, (x, z) => { const s0 = fit('conifer', x, z, 0.9 + rnd() * 0.3); if (s0 < 0.6) return; place('conifer', x, z, H(x, z) + BED, s0, '#3f6a3a'); });
      tryPlace(Math.round(area / 5), 0.3, (x, z) => { const s0 = fit('rock', x, z, 0.7 + rnd() * 0.9); if (s0 < 0.4) return; place('rock', x, z, H(x, z) + BED, s0, '#ffffff'); });
    }
    // 노란 점자블록: 보행로 가운데 줄(폭 0.3m) + 건널목 끝 대기 띠(연석 뒤 0.3~1.2m, 폭 3.6m) — 사진: 4번 284·329°, 12번 149°
    if (walks.length) {
      // 2026-12-12 길 감사 (메인 지적 XW-2/3): 대기 띠를 '연석 뒤 0.3–1.2 m ∩ 보행로 1.8 m 안' 으로 그리면 보행로가 비스듬히·여럿 만나는 곳에서 큰 덩어리가 됨
      //  → 표준 꼴: 보행로가 섬 가장자리를 지나는 자리마다 연석을 따라 곧은 점형블록 띠 (연석 뒤 0.3 m, 깊이 0.6 m = 0.3 m 블록 두 줄, 길이 tactileW = 횡단보도 폭, 기본 3.0)
      const TW = ((isl as { tactileW?: number }).tactileW ?? 3.0) / 2;
      const strips: { x: number; z: number; tx: number; tz: number; nx: number; nz: number }[] = [];
      for (const w of walks) for (let k = 0; k + 3 < w.length; k += 2) {
        const ax = w[k], az = w[k + 1], bx = w[k + 2], bz = w[k + 3], L = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.ceil(L / 0.1));
        let prev = sdf(ax, az);
        for (let q = 1; q <= n; q++) {
          const x = ax + ((bx - ax) * q) / n, z = az + ((bz - az) * q) / n, v = sdf(x, z);
          if ((prev > 0) !== (v > 0)) {   // 가장자리를 지남: 안쪽 법선 = sdf 기울기
            const e = 0.05, gx = sdf(x + e, z) - sdf(x - e, z), gz = sdf(x, z + e) - sdf(x, z - e), gl = Math.hypot(gx, gz) || 1;
            const nx = gx / gl, nz = gz / gl;
            if (!strips.some((st) => Math.hypot(st.x - x, st.z - z) < 1.0)) strips.push({ x: x + nx * 0.6, z: z + nz * 0.6, tx: -nz, tz: nx, nx, nz });
          }
          prev = v;
        }
      }
      const tg = grid(bb, (x, z) => {
        const s = sdf(x, z), l = lineDist(walks, x, z);
        let v = Math.min(s - 0.9, 0.15 - l);   // 선형(유도) 블록: 대기 띠 뒤부터
        for (const st of strips) { const dx = x - st.x, dz = z - st.z; v = Math.max(v, Math.min(TW - Math.abs(dx * st.tx + dz * st.tz), 0.3 - Math.abs(dx * st.nx + dz * st.nz), s - 0.3)); }
        return v;
      });
      add(isoFill(tg, H, FILL + 0.012, 1 / 0.3), tactileMaterial());
    }
    // 난간: 가장자리 0.3m 안, 보행로가 지나는 곳(사람이 건너는 곳)은 터 둠
    if (isl.rail) {
      const rg = grid(bb, (x, z) => sdf(x, z) - 0.3);
      const gap = Math.max(ww, 2.6) / 2 + 0.6;
      const keep = (x: number, z: number) => lineDist(walks, x, z) > gap;
      for (const line of chain(isoLines(rg))) {
        let run: [number, number][] = [];
        const flush = () => { if (run.length > 2) railRun(run); run = []; };
        for (const p of line) { if (keep(p[0], p[1])) run.push(p); else flush(); }
        flush();
      }
    }
  }
  // 파이프 난간 한 줄: 기둥 1.8m 마다(지름 6cm, 높이 0.95m), 가로 파이프 2줄(0.45·0.92m)
  function railRun(run: [number, number][]) {
    let acc = 0, next = 0;
    const pipe = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number) => {
      const L = Math.hypot(bx - ax, by - ay, bz - az); if (L < 0.01) return;
      const c = new THREE.CylinderGeometry(r, r, L, 6, 1, true);
      c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(bx - ax, by - ay, bz - az).normalize()));
      c.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
      railParts.push(c);
    };
    for (let k = 0; k < run.length; k++) {
      const [x, z] = run[k];
      if (k > 0) {
        const [px, pz] = run[k - 1];
        const L = Math.hypot(x - px, z - pz);
        for (const h of [0.45, 0.92]) pipe(px, H(px, pz) + FILL + h, pz, x, H(x, z) + FILL + h, z, 0.024);
        acc += L;
      }
      if (acc >= next || k === run.length - 1) { pipe(x, H(x, z) + FILL, z, x, H(x, z) + FILL + 0.95, z, 0.03); next = acc + 1.8; }
    }
  }
  function buildObject(o: ReplicaObject) { buildThing(o); }

  // ── 지하차도 (OSM 터널 + 진입로, 사진: 23번 서쪽 입구, 11번 동쪽 터널 안, 20번 동쪽 진입로)
  //  진입로: 아스팔트 바닥(깊이는 입구 6m → 끝 0), 양쪽 밝은 회색 콘크리트 옹벽, 위에 흰 파이프 난간,
  //  가운데 노란 빗금 분리대 + 주황 시선유도봉, 차로 흰 선. 터널: 바닥·벽·천장, 두 방향 사이 기둥 줄, 천장 등, 입구 머리벽('양재지하차도'), 노란 충격흡수대
  function buildUnderpass(u: NonNullable<ReplicaArea['underpass']>[number]) {
    // ground=3d (2026-12-12, 길 감사): 바닥 = 명세 절대 바닥 y (floorAbs, 점마다 5번째 값). 3D 땅은 진입로 파인 곳을 따라 이미 내려가 있어
    //  땅 − depth 로 하면 서쪽 진입로가 4 m 넘게 깊어짐. 끄면 (평평한 핵심부) 예전 그대로 땅 − depth
    const abs3d = ground3d();
    const pos: Record<'road' | 'troad' | 'wall' | 'ewall' | 'twall' | 'ceil' | 'dwall' | 'dceil' | 'white' | 'yellow' | 'cap' | 'groove' | 'grate' | 'conduit' | 'pipe' | 'tray', number[]> = { road: [], troad: [], wall: [], ewall: [], twall: [], ceil: [], dwall: [], dceil: [], white: [], yellow: [], cap: [], groove: [], grate: [], conduit: [], pipe: [], tray: [] };
    const runLen = [0, 0];   // 옹벽 따라 잰 길이 (세로 이음 간격)
    const nor: Record<keyof typeof pos, number[]> = { road: [], troad: [], wall: [], ewall: [], twall: [], ceil: [], dwall: [], dceil: [], white: [], yellow: [], cap: [], groove: [], grate: [], conduit: [], pipe: [], tray: [] };
    // 사진(11·20·28번, 2026-07) 색: 옹벽·기둥 = 얼룩진 회색 콘크리트(그늘 181·해 188), 진입로 바닥 = 밝은 회색 아스팔트(183),
    //  터널 안 바닥 = 어두운 아스팔트(90), 천장 = 그을린 어두운 콘크리트(85)
    const um = {
      wall: detailMat(pbrMaterial('wallConcrete', 4, { tint: '#cac8c3', normalScale: 0.3 }), 0.3, 0.9),   // 2026-12-10 (심사): 사진 23·20번 = 매끈한 흰회색 칠한 콘크리트 판. ×4.9 tint(얼룩까지 5배)·빗물 때 0.55 뺌 → 알베도 × (1 + 0.3·(텍스처/평균 − 1)). 밝기·그늘은 렌더 몫
      // 터널 안 (사진 11·L62번): 입구 쪽 기둥·벽 120~140, 깊은 곳은 빛이 적어 어두움; 바닥 90, 천장 85 (그을음)
      ewall: (() => { const m = pbrMaterial('rampConcrete', 3, { tint: new THREE.Color().setRGB(4.9, 4.9, 4.9), normalScale: 0.6, gray: 0.9 }); grime(m, 0.55, '#5c5a56'); return m; })(),   // 2026-12-10: 동쪽 진입로 옹벽은 합격 때 재질 그대로 (짝 A/B, 지금 빛: 합격 재질 ΔE 10.2·FLIP 0.593 < 새 알베도 재질 13.0·0.613 → 되돌림)
      twall: pbrMaterial('wallConcrete', 5, { tint: '#dcd9d3', normalScale: 0.5, gray: 0.95 }),   // 2026-12-09: 물리 반사율만 (사진 23번 104°: 밝은 회백색 벽·기둥). 터널 안 어둠은 렌더 세션의 구운 빛 부피(하늘 가림·GI)가 만듦 — 재질로 어둡게 하던 #5a5855·emissive 는 이중이라 뺌   // 다시 잰 값 (2026-12-09, 바로잡은 카메라): 터널 안 벽 11번 입구 105~151, 30·L62번 67~78 (지도 205~212) — 하늘빛이 막히지 않아 재질로 어둡게   // 사진 23번 104°: 터널 안 벽·기둥은 밝은 회백색
      road: roadMaterial(),   // 심사 22: 진입로 바닥 = 길과 같은 복제 아스팔트 (밝은 회백색이던 것)   // 사진 23·20번: 밝고 고른 회색 (금 거의 없음)
      troad: roadMaterial(),   // 2026-12-09: 길과 같은 아스팔트 (물리 반사율). 어둠은 구운 빛 부피 몫   // 터널 안 바닥: 11번 61~69, 30번 31, L62번 17 (지도 157~174)
      ceil: pbrMaterial('wallConcrete', 6, { tint: '#aaa69e', normalScale: 0.35, gray: 0.8 }),   // 2026-12-09: 그을린 콘크리트의 실제 반사율(벽보다 어두움)만; 그늘 흉내 tint·emissive 뺌
      // 2026-12-10 (렌더 A/B #3, 사진 30번 000·194°, 11번 239·284°): 깊은 터널 안 = 거푸집 자국 난 날 콘크리트 (concrete_wall_008, 대리석 결 없음).
      //  물리 반사율 선형 ≈0.25 (#898783), 천장 쪽으로 그을음 (꼭짓점 색: 바닥 1.0 → 천장 0.65), 천장 선형 ≈0.18 (#787673). 무늬 k 0.45. 서쪽 끝 10m(23번 캐노피)만 위 twall·ceil 그대로
      dwall: (() => { const m = detailMat(pbrMaterial('tunnelConcrete', 3, { tint: '#898783', normalScale: 0.5 }), 0.45, 0.85); m.vertexColors = true; return m; })(),   // 2026-12-11 렌더 기능 6: 깊은 곳 ×0.8 은 꼭짓점 색 SOOT (역마다). 그을음 줄(grime)은 뺌 — p11 동쪽 끝 벽은 밝은 콘크리트라 재질 전체에 걸면 어두워짐 (게이트 p11 284 ▲)
      dceil: detailMat(pbrMaterial('tunnelConcrete', 3, { tint: '#787673', normalScale: 0.4 }), 0.45, 0.85),   // 2026-12-11 렌더 기능 6: 그대로 (사진 p30 000 천장 L 7 > 우리 3 — 더 어둡게 할 근거 없음)
    };
    // 2026-12-10 (사용자 지적 L03 '입구 앞 선이 끊김'): roadMaterial 은 지면 위 덮개용 polygonOffset −3 을 가져서, 진입로·터널 바닥이
    //  0.02 m 위 차선(−2)보다 앞으로 그려짐 → 비스듬히 보면 선이 조각남. 이 바닥은 지면과 겹치지 않으므로 끔
    for (const m of [um.road, um.troad]) { m.polygonOffset = false; m.polygonOffsetFactor = 0; m.polygonOffsetUnits = 0; }
    // 네 점 사각형 (a b c d 순서로 둘레), 법선 n 쪽이 앞면
    const dcol: number[] = [];   // dwall 꼭짓점 색 (그을음)
    const quad = (k: keyof typeof pos, q: number[][], n: number[], shade?: number[]) => {
      const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], e2 = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
      const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const order = c[0] * n[0] + c[1] * n[1] + c[2] * n[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const i of order) { pos[k].push(...q[i]); nor[k].push(...n); if (shade) dcol.push(shade[i], shade[i], shade[i]); }
    };
    type Pt = { x: number; z: number; y: number; hw: number; nx: number; nz: number };
    // 선 위 띠 (가운데에서 o0~o1 만큼 옆), 높이 y+lift
    const strip = (k: keyof typeof pos, pts: Pt[], o0n: number | ((p: Pt) => number), o1n: number | ((p: Pt) => number), lift: number, dash = 0) => {
      const O0 = typeof o0n === 'number' ? () => o0n : o0n, O1 = typeof o1n === 'number' ? () => o1n : o1n;   // 점마다 옆 거리 (진입로 가장자리 선이 넓어지는 벽을 따라감)
      let acc = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const L = Math.hypot(b.x - a.x, b.z - a.z);
        if (dash && Math.floor(acc / dash) % 2 === 1) { acc += L; continue; }
        acc += L;
        const a0 = O0(a), a1 = O1(a), b0 = O0(b), b1 = O1(b);
        quad(k, [[a.x + a.nx * a0, a.y + lift, a.z + a.nz * a0], [b.x + b.nx * b0, b.y + lift, b.z + b.nz * b0], [b.x + b.nx * b1, b.y + lift, b.z + b.nz * b1], [a.x + a.nx * a1, a.y + lift, a.z + a.nz * a1]], [0, 1, 0]);
      }
    };
    const markings = (pts: Pt[], box = false) => {
      // 2026-12-10 (사용자 지적 L03): 진입로·터널이 한 차로 모형 — 분리대 노란 선 0.6~0.75, 차로 사이 흰 실선 XS.divider (3.775, 항공 두 진입로 3.78),
      //  가장자리 흰 선 XS.edge (6.95) 고정; 진입로가 넓어지는 곳만 hw − 4.0 으로 천천히 따라감 (항공 서쪽 s130~150: 7.4~8.1). 예전 min(hw) 규칙은 안쪽 차로 2.4 m·입구 0.69 m 꺾임을 만들었음
      const S0 = (u as { section?: { divider?: number; edge?: number } }).section;   // (XS 는 아래에서 선언 — 진입로가 먼저 그려지므로 여기서 직접 읽음)
      const D = S0?.divider ?? 3.775, E = S0?.edge ?? 6.95;
      const edge = (p: Pt) => (box ? E : Math.max(E, p.hw - 4.0));
      for (const sg of [1, -1]) {
        strip('yellow', pts, sg * 0.6, sg * 0.75, 0.02);                    // 분리대 노란 선 둘
        strip('white', pts, (p) => sg * (edge(p) + 0.15), (p) => sg * edge(p), 0.02);   // 가장자리 흰 선
        strip('white', pts, sg * D, sg * (D + 0.15), 0.02);                 // 차로 사이 흰 실선 (사진 23번 104·239°, 20번 060°, 11번 239°: 지하차도·진입로는 끊기지 않은 실선)
      }
    };
    // 분리대 안전지대 (2026-12-10, 사용자 지적 L01/L02): 노면표시 531 안전지대 황색 — 노란 경계선 둘(±0.6~0.75) 사이 빗금.
    //  명세 medianZone: period (축을 따라 빗금 간격, 항공 1.94~2.06 m), lean[i] (진입로 i 의 빗금 기울기: 가로 1 m 당 축 방향 m, 부호 = 항공 위상차; 항공 42°·39° → 1.11·1.23),
    //  width (빗금 폭, 사진 23번 194°: 경계선과 같은 0.15 m). 입구(s 0)부터 진입로 끝까지. 예전 90° 사다리(medianHatch)는 별표 6 에 없는 모양이라 뺌
    const MZ = (u as { medianZone?: { period: number; lean: number[]; width: number; phase?: number } }).medianZone;
    const zone = (pts: Pt[], ri: number) => {
      if (!MZ) return;
      const c = MZ.lean[ri] ?? 1.11, half = 0.6, ws = (MZ.width * Math.hypot(1, c)) / 2;   // ws: 빗금 폭을 축 방향 길이로
      const S = [0]; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
      const at = (v: number, o: number) => {
        let i = 1; while (i < pts.length - 1 && S[i] < v) i++;
        const a = pts[i - 1], b = pts[i], t = Math.max(0, Math.min(1, (v - S[i - 1]) / (S[i] - S[i - 1] || 1)));
        const nx = a.nx + (b.nx - a.nx) * t, nz = a.nz + (b.nz - a.nz) * t;
        return [a.x + (b.x - a.x) * t + nx * o, a.y + (b.y - a.y) * t + 0.021, a.z + (b.z - a.z) * t + nz * o];
      };
      const end = S[S.length - 1] - Math.abs(c) * half;
      for (let v = (MZ.phase ?? 1.0) + Math.abs(c) * half; v <= end; v += MZ.period) {
        // 빗금 가운데선: (v − c·half, −half) → (v + c·half, +half)
        quad('yellow', [at(v - c * half - ws, -half), at(v - c * half + ws, -half), at(v + c * half + ws, half), at(v + c * half - ws, half)], [0, 1, 0]);
      }
    };
    const delineators: THREE.Matrix4[] = [];
    // 시선유도봉 (2026-12-10 street takeback, 사용자 지적 L01/L02): 명세 delineators {spacing, behind} — 사진 23번 194°·20번 329°: 빗금 칸마다 하나 (간격 = 빗금 간격),
    //  충격흡수대 꼬리 뒤 behind m 부터. medianZone 이 있으면 빗금 사이 가운데(축 위)에 맞춤. 없으면 예전 (2 m 부터 3 m 마다)
    const DL = (u as { delineators?: { spacing: number; behind: number } }).delineators;
    const CU = (u as { cushion?: { out: number[]; len: number } }).cushion;
    const posts = (pts: Pt[], ri: number) => {
      const sp = DL?.spacing ?? 3; let next = 2;
      if (DL) {
        const tail = (CU?.out[ri] ?? 0.5) + (CU?.len ?? 2.2) / 2 + DL.behind;
        next = MZ ? (MZ.phase ?? 1.0) + Math.abs(MZ.lean[ri] ?? 1.19) * 0.6 + MZ.period / 2 : tail;   // 빗금 가운데선이 축을 지나는 곳 + 반 칸
        while (next < tail) next += sp;
      }
      let acc = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.z - a.z);
        while (next <= acc + L) { const t = (next - acc) / L; delineators.push(new THREE.Matrix4().makeTranslation(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)); next += sp; }
        acc += L;
      }
    };
    const railRunPts: [number, number][][] = [];
    for (const r of u.ramps) {
      const sides = rampSides(r.line, (r as { minDepth?: number }).minDepth);
      if (sides.length < 2) continue;
      const pts: Pt[] = sides.map((q) => ({ x: q.x, z: q.z, y: abs3d && q.fy != null ? q.fy : H(q.x, q.z) - q.depth, hw: q.hw, nx: q.nx, nz: q.nz }));
      runLen[0] = runLen[1] = 0;
      // 바닥 (점마다 반폭이 다름)
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        quad('road', [[a.x + a.nx * a.hw, a.y, a.z + a.nz * a.hw], [b.x + b.nx * b.hw, b.y, b.z + b.nz * b.hw], [b.x - b.nx * b.hw, b.y, b.z - b.nz * b.hw], [a.x - a.nx * a.hw, a.y, a.z - a.nz * a.hw]], [0, 1, 0]);
      }
      // marksTo (2026-12-12 길 감사, E·W 차로 모형): 입구에서 이 거리까지만 진입로 차선·빗금·시선유도봉 — 그 뒤는 지상 차로와 합쳐져 명세 노면표시(HD 차로 모형)가 그림
      const mt = (r as { marksTo?: number }).marksTo;
      const mpts: Pt[] = [];
      if (mt != null) { let acc = 0; mpts.push(pts[0]); for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.z - a.z); if (acc + L >= mt) { const t = (mt - acc) / (L || 1); mpts.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t, hw: a.hw + (b.hw - a.hw) * t, nx: a.nx, nz: a.nz }); break; } mpts.push(b); acc += L; } } else mpts.push(...pts);
      markings(mpts);
      zone(mpts, u.ramps.indexOf(r));
      // 옹벽 밑 빗물 홈 덮개 (사진 23번 239·284°, 20번 104°, 11번 060°: 벽을 따라 이어진 검은 격자 띠 0.35m)
      { const hw0 = Math.min(...pts.map((p) => p.hw)); for (const sg of [1, -1]) strip('grate', pts, sg * (hw0 - 0.05), sg * (hw0 - 0.4), 0.012); }
      posts(mpts, u.ramps.indexOf(r));
      // 옹벽: 바닥에서 인도 높이 + 0.25 (갓돌)
      const wk: 'wall' | 'ewall' = r.line.reduce((t, q) => t + q[0], 0) / r.line.length > -7109.21 ? 'ewall' : 'wall';   // 동쪽 진입로는 따로 (사진 20번)
      for (const sg of [1, -1]) {
        const run: [number, number][] = [];
        for (let i = 1; i < sides.length; i++) {
          const a = sides[i - 1], b = sides[i];
          const ax = sg > 0 ? a.lx : a.rx, az = sg > 0 ? a.lz : a.rz, bx = sg > 0 ? b.lx : b.rx, bz = sg > 0 ? b.lz : b.rz;
          // 난간벽: 길 위로 0.9m 솟은 회색 콘크리트 (사진 19번 104·149°, 20번), 윗면 폭 0.3, 바깥(길) 쪽 면도 있음
          const ta = H(ax, az) + PAR, tb = H(bx, bz) + PAR;
          quad(wk, [[ax, pts[i - 1].y, az], [bx, pts[i].y, bz], [bx, tb, bz], [ax, ta, az]], [-a.nx * sg, 0, -a.nz * sg]);
          // 벽 위 관·전선 (사진 20번 149·194°, 잰 값): 갓돌 바로 아래 은회색 강관 Ø5cm (갓돌 −0.1m),
          //  검은 전선 한 줄: 갓돌 위끝 0.58m 아래 (149° x700: 발 v840·갓돌 v440·선 v535 → 바닥 위 2.44/1.86m) — 사진에서 갓돌과 나란히 가므로
          //  바닥이 아니라 윗면 기준. 20번 194°에서 카메라 자리(x −7028.3)부터 서쪽(입구 쪽)으로 위 가닥이 갈라져 5m 동안 0.1m 올라감
          //  → 동쪽 진입로 남쪽 벽, 입구(x −7062)~20번 사이에만 둘째 가닥
          const wallOut = { x: a.nx * sg, z: a.nz * sg }, mx = (ax + bx) / 2;
          const lines: [number, number, 'conduit' | 'pipe', number, number, number][] = [[-0.58, 0.03, 'conduit', 0.02, 0, 0], [-0.1, 0.05, 'pipe', 0.04, 0, 0]];
          if (wallOut.z > 0.5 && mx > -7062 && mx < -7028.3) { const up = (x: number) => 0.1 * Math.min(1, Math.max(0, (-7028.3 - x) / 5)); lines.push([-0.58, 0.03, 'conduit', 0.02, up(ax), up(bx)]); }
          for (const [hk, th, key, out, ua, ub] of lines) {
            const ya = ta + hk - th + ua, yb = tb + hk - th + ub;
            if (ya > ta - 0.12 + (key === 'pipe' ? 0.1 : 0) || yb > tb - 0.12 + (key === 'pipe' ? 0.1 : 0) || ya < pts[i - 1].y + 0.5) continue;
            const ix = -a.nx * sg * out, iz = -a.nz * sg * out;
            quad(key, [[ax + ix, ya, az + iz], [bx + ix, yb, bz + iz], [bx + ix, yb + th, bz + iz], [ax + ix, ya + th, az + iz]], [-a.nx * sg, 0, -a.nz * sg]);
            quad(key, [[ax, ya + th, az], [bx, yb + th, bz], [bx + ix, yb + th, bz + iz], [ax + ix, ya + th, az + iz]], [0, 1, 0]);
            quad(key, [[ax + ix, ya, az + iz], [bx + ix, yb, bz + iz], [bx, yb, bz], [ax, ya, az]], [0, -1, 0]);
          }
          // 벽판 세로 이음 (사진 20번 149°: 몇 m 마다 어두운 줄) — 5m 마다 폭 2cm
          { const L = Math.hypot(bx - ax, bz - az), s0 = runLen[sg > 0 ? 0 : 1], ux = (bx - ax) / (L || 1), uz = (bz - az) / (L || 1), ix = -a.nx * sg * 0.008, iz = -a.nz * sg * 0.008;
            for (let k = Math.ceil(s0 / 5) * 5; k < s0 + L; k += 5) {
              const t = (k - s0) / (L || 1), x = ax + (bx - ax) * t, z = az + (bz - az) * t, y0 = pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t, y1 = ta + (tb - ta) * t;
              quad('groove', [[x - ux * 0.01 + ix, y0, z - uz * 0.01 + iz], [x + ux * 0.01 + ix, y0, z + uz * 0.01 + iz], [x + ux * 0.01 + ix, y1, z + uz * 0.01 + iz], [x - ux * 0.01 + ix, y1, z - uz * 0.01 + iz]], [-a.nx * sg, 0, -a.nz * sg]);
            }
            runLen[sg > 0 ? 0 : 1] += L; }
          const oax = ax + a.nx * sg * 0.3, oaz = az + a.nz * sg * 0.3, obx = bx + b.nx * sg * 0.3, obz = bz + b.nz * sg * 0.3;
          quad('cap', [[ax, ta, az], [bx, tb, bz], [obx, tb, obz], [oax, ta, oaz]], [0, 1, 0]);
          quad(wk, [[oax, H(oax, oaz), oaz], [obx, H(obx, obz), obz], [obx, tb, obz], [oax, ta, oaz]], [a.nx * sg, 0, a.nz * sg]);
          if (i === 1) run.push([ax + a.nx * sg * 0.15, az + a.nz * sg * 0.15]);
          run.push([bx + b.nx * sg * 0.15, bz + b.nz * sg * 0.15]);
        }
        railRunPts.push(run);
      }
    }
    // 터널
    const tun: Pt[] = u.tunnel.map((p, i, arr) => {
      const q0 = arr[Math.max(0, i - 1)], q1 = arr[Math.min(arr.length - 1, i + 1)];
      let dx = q1[0] - q0[0], dz = q1[1] - q0[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      return { x: p[0], z: p[1], y: abs3d && p[4] != null ? p[4] : H(p[0], p[1]) - p[2], hw: p[3], nx: -dz, nz: dx };
    });
    const XS = (u as { section?: { ceiling: number; kerbHalf: number; kerbH: number; yellow: number[]; divider: number; edge: number } }).section;   // 터널 단면 (명세 underpass.section, 2026-12-10 B 축척)
    const CH = XS?.ceiling ?? 4.8;   // 천장 높이 (사진: 버스·트럭이 지남)
    // 기둥 간격·크기 = 명세 underpass.pillars (2026-12-10 길 세션: 사진 p30·p8 거리 재기, 간격은 표지 세기 전 잠정값). 없으면 예전 5 m, 0.9×0.5
    const PIL = (u as { pillars?: { spacing: number; along: number; across: number; phase?: number; wide?: { s: number; along: number }[] } }).pillars, PS = PIL?.spacing ?? 5, PA = PIL?.along ?? 0.5, PX = PIL?.across ?? 0.9;
    const WIDE = PIL?.wide ?? [];
    // 머리 쪽 단(되돌림 벽) 황·흑 사선 판 (2026-12-10: 사진 30번 239° 서쪽 남, L62번 060° 동쪽 북)
    const HAZ = (u as { hazardPanels?: { end: string; side: string; bottom: number; top: number; stripe: number }[] }).hazardPanels ?? [];
    const hazK: number[] = [], hazY: number[] = [], hazW: number[] = [];
    // 줄무늬 면 (분리대 코 2026-12-10): 원점 o, 가로 축 ua·세로 축 va (단위), 크기 W×Hh, 면 법선 n 쪽으로 off 띄움. 45° 띠 (v − u 방향 폭 stripe·√2), 바탕 base·띠 band
    const stripedFace = (o: number[], ua: number[], va: number[], W: number, Hh: number, n: number[], stripe: number, base: number[], band: number[]) => {
      const P3 = (q: number[], off: number) => [o[0] + ua[0] * q[0] + va[0] * q[1] + n[0] * off, o[1] + ua[1] * q[0] + va[1] * q[1] + n[1] * off, o[2] + ua[2] * q[0] + va[2] * q[1] + n[2] * off];
      const put = (arr: number[], poly: number[][], off: number) => {
        for (let k = 1; k + 1 < poly.length; k++) {
          const A = P3(poly[0], off), B = P3(poly[k], off), C = P3(poly[k + 1], off);
          const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
          const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
          if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) arr.push(...A, ...B, ...C); else arr.push(...A, ...C, ...B);
        }
      };
      const clip = (poly: number[][], f: (q: number[]) => number) => { const out: number[][] = []; for (let k = 0; k < poly.length; k++) { const A = poly[k], B = poly[(k + 1) % poly.length], fa = f(A), fb = f(B); if (fa >= 0) out.push(A); if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); } } return out; };
      put(base, [[0, 0], [W, 0], [W, Hh], [0, Hh]], 0.004);
      const bw = stripe * Math.SQRT2;
      for (let c = -W; c < Hh; c += 2 * bw) { let poly = [[0, 0], [W, 0], [W, Hh], [0, Hh]]; poly = clip(poly, (q) => q[1] - q[0] - c); poly = clip(poly, (q) => c + bw - (q[1] - q[0])); if (poly.length >= 3) put(band, poly, 0.008); }
    };
    // 기둥 위 보 (2026-12-10 길 세션, 사진 p11 284° 소실점 비율·p14 000°: 보 밑 ≈4.15 m, 폭 ≈1.0 m, 위는 천장) · 보 옆 등 (사진에 보이는 자리만, 남쪽 면)
    const BEAM = (u as { beam?: { width: number; bottom: number } }).beam;
    const LAMPS = (u as { beamLamps?: { side: number; y: number; at: number[][] } }).beamLamps;
    const lights: THREE.Matrix4[] = [], pillars: THREE.Matrix4[] = [], dpillars: THREE.Matrix4[] = [], beamLamps: THREE.Matrix4[] = [];
    // 깊은 벽 그을음 (2026-12-10 렌더 기능 6): 사진 p30·p14 (s 18~45) 벽 어두움 (L 11) → 반사율 ×0.8, 동쪽 끝 p11 (s 141~152) 은 밝은 콘크리트 → 끝 15 m 에서 1.0 으로
    const SOOT_K = 0.8;   // 깊은 벽 그을음 (A/B 2026-12-11: 1.0 이면 p30 194 FLIP ▲ .390)
    const SOOT = (s: number) => SOOT_K + (1 - SOOT_K) * Math.min(1, Math.max(0, (s - (tunLen0 - 15)) / 10));
    const END = 10;   // 서쪽 끝(tun[0], 사진 23번 캐노피)에서 이 거리 안만 밝은 칠 벽·천장. 동쪽 입구(11번)는 사진에서 어두운 콘크리트라 깊은 쪽과 같음
    let tunLen0 = 0; for (let i = 1; i < tun.length; i++) tunLen0 += Math.hypot(tun[i].x - tun[i - 1].x, tun[i].z - tun[i - 1].z);
    if (tun.length > 1) {
      let s0 = 0;
      for (let i = 1; i < tun.length; i++) {
        const a = tun[i - 1], b = tun[i];
        const sl = Math.hypot(b.x - a.x, b.z - a.z), sm = s0 + sl / 2; s0 += sl;
        const deep = sm > END;
        quad('troad', [[a.x + a.nx * a.hw, a.y, a.z + a.nz * a.hw], [b.x + b.nx * b.hw, b.y, b.z + b.nz * b.hw], [b.x - b.nx * b.hw, b.y, b.z - b.nz * b.hw], [a.x - a.nx * a.hw, a.y, a.z - a.nz * a.hw]], [0, 1, 0]);
        quad(deep ? 'dceil' : 'ceil', [[a.x + a.nx * a.hw, a.y + CH, a.z + a.nz * a.hw], [b.x + b.nx * b.hw, b.y + CH, b.z + b.nz * b.hw], [b.x - b.nx * b.hw, b.y + CH, b.z - b.nz * b.hw], [a.x - a.nx * a.hw, a.y + CH, a.z - a.nz * a.hw]], [0, -1, 0]);
        for (const sg of [1, -1]) quad(deep ? 'dwall' : 'twall', [[a.x + a.nx * a.hw * sg, a.y, a.z + a.nz * a.hw * sg], [b.x + b.nx * b.hw * sg, b.y, b.z + b.nz * b.hw * sg], [b.x + b.nx * b.hw * sg, b.y + CH, b.z + b.nz * b.hw * sg], [a.x + a.nx * a.hw * sg, a.y + CH, a.z + a.nz * a.hw * sg]], [-a.nx * sg, 0, -a.nz * sg], deep ? [SOOT(s0 - sl), SOOT(s0), 0.65 * SOOT(s0), 0.65 * SOOT(s0 - sl)] : undefined);
        for (const sg of [1, -1]) {   // 벽 위 장비 띠 (2026-12-10 렌더 기능 6, 사진 p30 149·194, p14 194, p11 239: 벽-천장 모서리의 검은 띠, LED·장비 상자가 붙음) — 폭 0.9, 깊이 0.12
          const TW = 0.9, TD = 0.12;
          quad('tray', [[a.x + a.nx * sg * a.hw, a.y + CH - TD, a.z + a.nz * sg * a.hw], [b.x + b.nx * sg * b.hw, b.y + CH - TD, b.z + b.nz * sg * b.hw], [b.x + b.nx * sg * (b.hw - TW), b.y + CH - TD, b.z + b.nz * sg * (b.hw - TW)], [a.x + a.nx * sg * (a.hw - TW), a.y + CH - TD, a.z + a.nz * sg * (a.hw - TW)]], [0, -1, 0]);
          quad('tray', [[a.x + a.nx * sg * (a.hw - TW), a.y + CH - TD, a.z + a.nz * sg * (a.hw - TW)], [b.x + b.nx * sg * (b.hw - TW), b.y + CH - TD, b.z + b.nz * sg * (b.hw - TW)], [b.x + b.nx * sg * (b.hw - TW), b.y + CH, b.z + b.nz * sg * (b.hw - TW)], [a.x + a.nx * sg * (a.hw - TW), a.y + CH, a.z + a.nz * sg * (a.hw - TW)]], [-a.nx * sg, 0, -a.nz * sg]);
        }
        if (BEAM) {
          const w = BEAM.width / 2, yb = BEAM.bottom, k = deep ? 'dwall' : 'twall', sb = 1 - 0.35 * yb / CH, st = 0.65;
          quad(k, [[a.x + a.nx * w, a.y + yb, a.z + a.nz * w], [b.x + b.nx * w, b.y + yb, b.z + b.nz * w], [b.x - b.nx * w, b.y + yb, b.z - b.nz * w], [a.x - a.nx * w, a.y + yb, a.z - a.nz * w]], [0, -1, 0], deep ? [sb, sb, sb, sb] : undefined);
          for (const sg of [1, -1]) quad(k, [[a.x + a.nx * w * sg, a.y + yb, a.z + a.nz * w * sg], [b.x + b.nx * w * sg, b.y + yb, b.z + b.nz * w * sg], [b.x + b.nx * w * sg, b.y + CH, b.z + b.nz * w * sg], [a.x + a.nx * w * sg, a.y + CH, a.z + a.nz * w * sg]], [a.nx * sg, 0, a.nz * sg], deep ? [sb, sb, st, st] : undefined);
        }
      }
      markings(tun, true);
      // 벽 밑 배수 띠 (명세 wallGrate, 사진 30번 149°: 벽에서 0.44 m 어두운 도랑, 그 안쪽 0.59 m 철 덮개, 길과 같은 높이)
      { const WG = (u as { wallGrate?: { grate: number; channel: number } }).wallGrate;
        if (WG) for (const sg of [1, -1]) strip('grate', tun, sg * (Math.min(...tun.map((p) => p.hw)) - WG.channel), sg * (Math.min(...tun.map((p) => p.hw)) - WG.channel - WG.grate), 0.012); }
      // 기둥 밑 분리대 (사진 30번 000·284°, 11번 284°: 기둥이 높이 ≈0.2m 콘크리트 턱 위에 섬, 턱 바로 옆에 노란 선) — 폭 ±0.55m
      // 2026-12-10 A/B (심사: 사진 30번 000·329°, L62번 194°에서 턱은 어두운 회색): 깊은 곳(서쪽 끝 END 밖)은 벽과 같은 날 콘크리트(dwall, 바닥 높이 그을음 1.0), 끝 10m 만 흰 칠
      let sK = 0;
      for (let i = 1; i < tun.length; i++) {
        const a = tun[i - 1], b = tun[i], w = XS?.kerbHalf ?? 0.55, h = XS?.kerbH ?? 0.2, sl = Math.hypot(b.x - a.x, b.z - a.z), kk = sK + sl / 2 > END ? 'dwall' : 'cap', ks = kk === 'dwall' ? [0.8, 0.8, 0.8, 0.8] : undefined; sK += sl;   // 0.8 × #898783 ≈ 선형 0.2: 오래된 회색 콘크리트 물리 반사율 (심사 2026-12-10: 사진 비율이 아니라 물리값, 비율은 확인용)
        quad(kk, [[a.x + a.nx * w, a.y + h, a.z + a.nz * w], [b.x + b.nx * w, b.y + h, b.z + b.nz * w], [b.x - b.nx * w, b.y + h, b.z - b.nz * w], [a.x - a.nx * w, a.y + h, a.z - a.nz * w]], [0, 1, 0], ks);
        for (const sg of [1, -1]) quad(kk, [[a.x + a.nx * w * sg, a.y, a.z + a.nz * w * sg], [b.x + b.nx * w * sg, b.y, b.z + b.nz * w * sg], [b.x + b.nx * w * sg, b.y + h, b.z + b.nz * w * sg], [a.x + a.nx * w * sg, a.y + h, a.z + a.nz * w * sg]], [a.nx * sg, 0, a.nz * sg], ks);
      }
      // 기둥 (두 방향 사이, 5m 마다, 0.5×0.9) · 천장 등 (양쪽, 6m 마다)
      let acc = 0, nextP = PIL?.phase ?? 3, nextL = 2;
      while (nextP < 3) nextP += PS;   // 위상: 사진 30번 000° 가운데 기둥에 맞춤
      let tunLen = 0; for (let i = 1; i < tun.length; i++) tunLen += Math.hypot(tun[i].x - tun[i - 1].x, tun[i].z - tun[i - 1].z);
      for (let i = 1; i < tun.length; i++) {
        const a = tun[i - 1], b = tun[i], L = Math.hypot(b.x - a.x, b.z - a.z);
        const ang = Math.atan2(b.x - a.x, b.z - a.z);
        while (nextP <= acc + L) { const t = (nextP - acc) / L; if (nextP < tunLen - 3) { const m = new THREE.Matrix4().makeRotationY(ang); { const wd = WIDE.find((q) => Math.abs(q.s - nextP) < PS / 2); if (wd) m.scale(new THREE.Vector3(1, 1, wd.along / PA)); } m.setPosition(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t); (nextP > END ? dpillars : pillars).push(m); } nextP += PS; }
        acc += L;   // (2026-12-10 렌더 기능 6: 천장 상자 등 6 m 마다 — 사진 근거 없음 — 뺌. 벽 위 LED 는 아래 '벽 위 LED')
      }
      // 보 옆 등 (2026-12-10): 사진 p14·p30 000°에 보이는 자리 (역 s, 1 = 하나, 2 = 0.46 m 간격 한 쌍), 보 남쪽 면에 붙임. 사진이 없는 곳은 두지 않음
      if (LAMPS && BEAM) {
        const atS = (sv: number) => { let c = 0; for (let i = 1; i < tun.length; i++) { const a = tun[i - 1], b = tun[i], L = Math.hypot(b.x - a.x, b.z - a.z); if (sv <= c + L || i === tun.length - 1) { const t = Math.min(1, Math.max(0, (sv - c) / L)); return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, nx: a.nx, nz: a.nz, ang: Math.atan2(b.x - a.x, b.z - a.z) }; } c += L; } return null; };
        for (const [sv, n] of LAMPS.at) for (const o of n === 2 ? [-0.23, 0.23] : [0]) {
          const q = atS(sv + o); if (!q) continue;
          const sg = Math.sign(q.nz) === Math.sign(LAMPS.side) ? 1 : -1, off = BEAM.width / 2 + 0.06;   // side 1 = 남쪽 (+z)
          const m = new THREE.Matrix4().makeRotationY(q.ang); m.setPosition(q.x + q.nx * sg * off, q.y + LAMPS.y, q.z + q.nz * sg * off); beamLamps.push(m);
        }
      }
      // 벽 위 LED (2026-12-10 렌더 기능 6, 사진 p30 104·149·194·239 네 방향이 ±0.05 m 로 맞는 자리 + p14 194 가까운 두 쌍):
      //  벽-천장 모서리의 어두운 장비 띠(아래 '벽 위 장비 띠') 안에 LED 등 — 3칸 모듈 두 개가 0.53 m 간격으로 한 쌍(1 = 하나만), 벽에서 0.45 m.
      //  남쪽 벽 역(s): 18.14 21.17 (p14) · 24.15 (따뜻한 하나) 27.62 30.64 33.60 35.24(하나) 38.48 41.6 44.5 (p30). 쌍 간격 ≈3.0 m.
      //  잰 구간 밖 (s < 18, s > 45) 은 같은 3.0 m 쌍을 이어 붙임 (inferred: 사진 p30 060·104, p14 060, p11 239·284 에 두 벽 줄이 끝까지 이어져 보임).
      //  북쪽 벽은 남쪽과 같은 역 (inferred: p8 이 ~110·~120 에 모듈을 보지만 터널 파노라마의 길이 방향 오차 1~2 m 보다 정밀하게 위상을 못 정함)
      { const LED_M: [number, number][] = [[18.14, 2], [21.17, 2], [24.15, 1], [27.62, 2], [30.64, 2], [33.6, 2], [35.24, 1], [38.48, 2], [41.6, 2], [44.5, 2]];
        const ledAt: [number, number][] = [...LED_M];
        for (let s = LED_M[0][0] - 3.0; s >= 1.0; s -= 3.0) ledAt.push([s, 2]);
        for (let s = LED_M[LED_M.length - 1][0] + 3.0; s <= tunLen - 1.0; s += 3.0) ledAt.push([s, 2]);
        const atSt = (sv: number) => { let c = 0; for (let i = 1; i < tun.length; i++) { const a = tun[i - 1], b = tun[i], L = Math.hypot(b.x - a.x, b.z - a.z); if (sv <= c + L || i === tun.length - 1) { const t = Math.min(1, Math.max(0, (sv - c) / L)); return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, nx: a.nx, nz: a.nz, hw: a.hw + (b.hw - a.hw) * t, ang: Math.atan2(b.x - a.x, b.z - a.z) }; } c += L; } return null; };
        for (const [sv, n] of ledAt) for (const o of n === 2 ? [-0.265, 0.265] : [0]) {
          const q = atSt(sv + o); if (!q) continue;
          for (const sg of [1, -1]) for (const d of [-0.18, 0, 0.18]) { const lat = q.hw - 0.45 + d; const m = new THREE.Matrix4().makeRotationY(q.ang); m.setPosition(q.x + q.nx * sg * lat, q.y + CH - 0.14, q.z + q.nz * sg * lat); lights.push(m); }   // 모듈 = 가로 0.18 m 간격 세 칸 (사진 '≡')
        } }
      // 입구 머리벽 (두 끝): 천장에서 지면 난간 높이까지, 바깥(진입로 쪽)을 봄 + 이름 글자
      for (const [e, inner, cOut] of [[tun[0], tun[1], CU?.out[0] ?? 0.5], [tun[tun.length - 1], tun[tun.length - 2], CU?.out[1] ?? 4.5]] as [Pt, Pt, number][]) {   // 명세 cushion.out (2026-12-10 street takeback: 코 바로 앞)
          // cOut: 충격흡수대가 입구 밖으로 나온 거리 (사진 23번 서쪽 0.5m, 11번 동쪽 4.5m)
        const ox = e.x - inner.x, oz = e.z - inner.z, ol = Math.hypot(ox, oz) || 1;
        const top = H(e.x, e.z) + PAR;   // 머리벽 위 = 난간벽 높이 (사진 20번 284°)
        const q = [[e.x + e.nx * e.hw, e.y + CH, e.z + e.nz * e.hw], [e.x - e.nx * e.hw, e.y + CH, e.z - e.nz * e.hw], [e.x - e.nx * e.hw, top, e.z - e.nz * e.hw], [e.x + e.nx * e.hw, top, e.z + e.nz * e.hw]];
        quad('wall', q, [ox / ol, 0, oz / ol]);
        // 되돌림 벽 (2026-12-10, 사진 30번 239·284°: 서쪽 입구 옆에 터널 안쪽 벽 끝이 정면으로 보임): 터널 상자가 진입로 옹벽보다 넓으면
        //  입구에서 진입로 옹벽 선 ~ 터널 벽 선 사이를 바닥~천장 벽으로 막음 (진입로 쪽을 봄)
        { const rp = u.ramps.reduce((b, r) => (Math.hypot(r.line[0][0] - e.x, r.line[0][1] - e.z) < Math.hypot(b.line[0][0] - e.x, b.line[0][1] - e.z) ? r : b), u.ramps[0]);
          const rhw = rp ? rp.line[0][3] : e.hw;
          // 면은 터널 안쪽을 봄 (사진 30번 239°: 서쪽 입구 남쪽 단을 안에서 정면으로 봄; L62번 060°: 동쪽 입구 북쪽 단). 서쪽 끝은 밝은 칠(twall), 동쪽은 깊은 콘크리트
          const wk = e === tun[0] ? 'twall' : 'dwall', wsh = wk === 'dwall' ? [1, 1, 0.65, 0.65] : undefined;
          if (e.hw > rhw + 0.05) for (const sg of [1, -1]) {
            quad(wk, [[e.x + e.nx * rhw * sg, e.y, e.z + e.nz * rhw * sg], [e.x + e.nx * e.hw * sg, e.y, e.z + e.nz * e.hw * sg], [e.x + e.nx * e.hw * sg, e.y + CH, e.z + e.nz * e.hw * sg], [e.x + e.nx * rhw * sg, e.y + CH, e.z + e.nz * rhw * sg]], [-ox / ol, 0, -oz / ol], wsh);
            // 황·흑 사선 판 (명세 hazardPanels: 사진에 보이는 면만). 45°, 차로 쪽(안쪽 끝)으로 내려가는 사선, 띠 폭 stripe
            const hp = HAZ.find((h) => h.end === (e === tun[0] ? 'W' : 'E') && (h.side === 'S') === (e.nz * sg > 0));
            if (hp) {
              const W = e.hw - rhw, Hp = hp.top - hp.bottom, ix = -ox / ol, iz = -oz / ol;
              const P3 = (uu: number, vv: number, off: number) => [e.x + e.nx * sg * (rhw + uu) + ix * off, e.y + hp.bottom + vv, e.z + e.nz * sg * (rhw + uu) + iz * off];
              const tri = (arr: number[], poly: number[][], off: number) => { for (let k = 1; k + 1 < poly.length; k++) for (const q of [poly[0], poly[k], poly[k + 1]]) arr.push(...P3(q[0], q[1], off)); };
              tri(hazK, [[0, 0], [W, 0], [W, Hp], [0, Hp]], 0.01);
              const clip = (poly: number[][], f: (q: number[]) => number) => { const out: number[][] = []; for (let k = 0; k < poly.length; k++) { const A = poly[k], B = poly[(k + 1) % poly.length], fa = f(A), fb = f(B); if (fa >= 0) out.push(A); if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); } } return out; };
              const bw = hp.stripe * Math.SQRT2;   // v - u 방향으로 잰 띠 폭
              for (let c = -W; c < Hp; c += 2 * bw) {
                let poly = [[0, 0], [W, 0], [W, Hp], [0, Hp]];
                poly = clip(poly, (q) => q[1] - q[0] - c); poly = clip(poly, (q) => c + bw - (q[1] - q[0]));
                if (poly.length >= 3) tri(hazY, poly, 0.02);
              }
            }
          } }
        // 분리대 코 (2026-12-10, 사용자 지적 L01/L02; 사진 11번 000°, 23번 104°): 분리대 턱 끝에 높은 콘크리트 토막 — 끝면·옆면 황·흑 45° 줄, 윗면 백·흑 줄,
        //  그 뒤(터널 안쪽)로 턱 높이까지 내려오는 콘크리트 비탈. 크기: 명세 section.nose (사진 한 장 근거, ±0.1~0.2 m)
        { const NO = (u as { section?: { kerbHalf?: number; kerbH?: number; nose?: { len: number; h: number; slope: number; stripe: number } } }).section;
          const nz0 = NO?.nose;
          if (nz0) {
            const ux = ox / ol, uz = oz / ol, w = NO?.kerbHalf ?? 0.49, kh = NO?.kerbH ?? 0.18;
            const P = (a: number, l: number, h: number) => [e.x + ux * a + e.nx * l, e.y + h, e.z + uz * a + e.nz * l];
            const lat = [e.nx, 0, e.nz], fwd = [ux, 0, uz], up = [0, 1, 0];
            // 끝면 (밖을 봄): 가로 = 옆(−w→+w), 세로 = 위
            stripedFace(P(0, -w, 0), lat, up, 2 * w, nz0.h, fwd, nz0.stripe, hazK, hazY);
            // 옆면 둘: 가로 = 안쪽으로(−fwd), 세로 = 위
            for (const sg of [1, -1]) stripedFace(P(0, sg * w, 0), [-ux, 0, -uz], up, nz0.len, nz0.h, [e.nx * sg, 0, e.nz * sg], nz0.stripe, hazK, hazY);
            // 윗면: 백·흑
            stripedFace(P(0, -w, nz0.h), lat, [-ux, 0, -uz], 2 * w, nz0.len, up, nz0.stripe, hazK, hazW);
            // 비탈 (콘크리트): 높이 h (토막 뒤) → 턱 높이 kh (slope m 뒤)
            const a0 = -nz0.len, a1 = -nz0.len - nz0.slope, wk2 = e === tun[0] ? 'twall' : 'dwall', sh2 = wk2 === 'dwall' ? [0.8, 0.8, 0.8, 0.8] : undefined;
            const sl = Math.hypot(nz0.slope, nz0.h - kh);
            quad(wk2, [P(a0, -w, nz0.h), P(a0, w, nz0.h), P(a1, w, kh), P(a1, -w, kh)], [ux * (nz0.h - kh) / sl, nz0.slope / sl, uz * (nz0.h - kh) / sl], sh2);
            for (const sg of [1, -1]) quad(wk2, [P(a0, sg * w, 0), P(a1, sg * w, 0), P(a1, sg * w, kh), P(a0, sg * w, nz0.h)], [e.nx * sg, 0, e.nz * sg], sh2);
          } }
        // 이름판 (머리벽 앞 2cm)
        const w = Math.min(2 * e.hw - 2, 9), hgt = 0.8, cy = (e.y + CH + top) / 2;
        const g = new THREE.PlaneGeometry(w, hgt);
        const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(e.nx, 0, e.nz).multiplyScalar(Math.sign(e.nx * -oz + e.nz * ox) || 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(ox / ol, 0, oz / ol));
        m.setPosition(e.x + (ox / ol) * 0.02, cy, e.z + (oz / ol) * 0.02);
        g.applyMatrix4(m);
        add(g, nameMat(u.name));
        // 충격흡수대 (분리대 끝, 노란 통)
        const cu = new THREE.BoxGeometry(1.0, 0.9, 2.2);
        cu.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(ox, oz))); cu.translate(e.x + (ox / ol) * cOut, e.y + 0.07 * cOut + 0.45, e.z + (oz / ol) * cOut);   // 진입로 기울기 ~7%
        add(cu, mats.cushion, { cast: true, receive: true });
      }
    }
    const geo = (k: keyof typeof pos) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos[k], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor[k], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos[k].length / 3) * 2).fill(0), 2)); return g; };
    add(geo('road'), um.road);
    add(geo('troad'), um.troad);
    add(geo('wall'), um.wall, { cast: true, receive: true });
    add(geo('ewall'), um.ewall, { cast: true, receive: true });
    add(geo('cap'), um.wall);
    add(geo('twall'), um.twall, { cast: true, receive: true });
    { const g = geo('dwall'); g.setAttribute('color', new THREE.Float32BufferAttribute(dcol, 3)); add(g, um.dwall, { cast: true, receive: true }); }
    add(geo('dceil'), um.dceil, { cast: true, receive: false });
    function equipment(part:THREE.BufferGeometry,mat:THREE.Material,shadow={cast:false,receive:true}){
      trafficPart(part,mat,'steel');
      add(part,mat,shadow);
    }
    add(geo('groove'), new THREE.MeshStandardMaterial({ color: '#4a4844', roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    equipment(geo('conduit'), new THREE.MeshStandardMaterial({ color: '#1e1d1c', roughness: 0.6, metalness: 0.05 }), { cast: true, receive: true });
    // 벽 위 장비 띠 (렌더 기능 6): 빛 볼륨 굽기에서 뺌 (userData.noBake) — 1 m 칸에서는 0.12 m 판이 천장 옆 한 줄 전체를 검게 만들어 입구 햇빛 되튐을 27% 깎음 (게이트 p11 284)
    { const g = geo('tray'); if (g.getAttribute('position')?.count) { own.push(g); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#1e1d1c', roughness: 0.6, metalness: 0.05 })); m.castShadow = false; m.receiveShadow = true; m.userData.noBake = true; m.name = 'tunnelTray'; trafficPart(g,m.material,'steel'); group.add(m); } }
    equipment(geo('pipe'), new THREE.MeshStandardMaterial({ color: '#a9aaa8', roughness: 0.45, metalness: 0.6 }), { cast: true, receive: true });
    equipment(geo('grate'), new THREE.MeshStandardMaterial({ color: '#2e2c29', roughness: 0.6, metalness: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    add(geo('ceil'), um.ceil, { cast: true, receive: false });
    add(geo('white'), mats.lineWhite);
    add(geo('yellow'), mats.lineYellow);
    for (const run of railRunPts) whiteRail(run);
    const IMs = (g: THREE.BufferGeometry, m: THREE.Material, list: THREE.Matrix4[], cast: boolean) => {
      if (!list.length) return;
      if(m.userData.trafficPhoto)trafficPart(g,m);
      const im = new THREE.InstancedMesh(g, m, list.length); list.forEach((q, k) => im.setMatrixAt(k, q)); im.castShadow = cast; im.receiveShadow = true; group.add(im); own.push(g);
    };
    IMs(new THREE.CylinderGeometry(0.06, 0.07, 0.8, 8).translate(0, 0.4, 0), mats.delineator, delineators, false);
    IMs(new THREE.BoxGeometry(PX, CH, PA).translate(0, CH / 2, 0), um.twall, pillars, true);
    { const g = new THREE.BoxGeometry(PX, CH, PA).translate(0, CH / 2, 0), py = g.getAttribute('position'), c: number[] = [];
      for (let v = 0; v < py.count; v++) { const f = 1 - 0.35 * (py.getY(v) / CH); c.push(f, f, f); }   // 기둥도 위로 갈수록 그을음
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); IMs(g, um.dwall, dpillars, true); }
    IMs(new THREE.BoxGeometry(0.10, 0.04, 0.30), mats.tunnelLight, lights, false);   // 벽 위 LED 모듈의 칸 (렌더 기능 6): 0.10 가로 × 0.30 길이
    IMs(new THREE.BoxGeometry(0.12, 0.25, 0.35), mats.tunnelLight, beamLamps, false);
    for (const [arr, mat] of [[hazK, new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.7 })], [hazY, mats.lineYellow], [hazW, mats.lineWhite]] as [number[], THREE.Material][]) {
      if (!arr.length) continue;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.computeVertexNormals(); equipment(g, mat, { cast: false, receive: true });
    }   // 보 옆 등 상자 (사진: 0.35 m 남짓 네모 등, 한 쌍씩)
  }
  // ── 지하철 출입구 (OSM 출입구 점 + 사진)
  //  shinbundang: 화강석 받침(0.7m) 위 초록빛 유리벽·스테인리스 기둥, 납작 지붕, 입구 쪽 빨간 사선 버팀·'신분당선' 판 (6·10번 사진)
  //  line3kiosk: 베이지 화강석 작은 정자(아치 문, 처마 돌림띠) + 뒤로 낮은 돌 난간벽과 유리 지붕 계단 (9번 사진)
  //  둘 다 계단은 몸체 안에서 아래로 (땅 구멍은 replica.ts exitWell)
  function buildExit(o: ReplicaObject) {
    const b = ((o.bodyBearing as number) * Math.PI) / 180, fx = Math.sin(b), fz = -Math.cos(b), nx = -fz, nz = fx;
    const L = o.len as number, y0 = H(o.x, o.z) + 0.26;
    const P = (s: number, c: number) => [o.x + fx * s + nx * c, o.z + fz * s + nz * c] as [number, number];
    // 몸체 축에 맞춘 상자: 가운데 (s, c), 크기 (길이 ds, 폭 dc, 높이 h), 바닥 y
    const box = (s: number, c: number, ds: number, dc: number, h: number, y: number) => {
      const g = new THREE.BoxGeometry(dc, h, ds);
      const [x, z] = P(s, c);
      g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(fx, fz))); g.translate(x, y + h / 2, z);
      return g;
    };
    const granite: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], steps: THREE.BufferGeometry[] = [], red: THREE.BufferGeometry[] = [], white: THREE.BufferGeometry[] = [], darkRail: THREE.BufferGeometry[] = [];
    const W = (o.width as number | undefined) ?? 3.4;   // 바깥 폭 (기본 3.4; 스포타임 앞 출입구 사진 3.0)
    // 계단: 몸체 안, 0.3m 디딤 · 0.17m 챌판, 바닥 끝까지
    const s0 = o.style === 'line3kiosk' ? 1.7 : 0.4;
    if (o.style !== 'elevator') for (let k = 0, s = s0; s < L - 0.4; k++, s += 0.3) steps.push(box(s + 0.15, 0, 0.3, 2.4, 0.4, y0 - 0.17 * (k + 1) - 0.2));
    // 우물 안벽·바닥 (2026-12-12 길 감사): cuts 가 연 땅 구멍(폭 2.4, s0…L−0.4) 둘레를 계단 맨 아래까지 막음 — 없으면 계단 옆·밑으로 하늘이 비쳐 흰 빈 곳
    if (o.style !== 'elevator') {
      const s1 = L - 0.4, nSt = Math.ceil((s1 - s0) / 0.3), yb = y0 - 0.17 * nSt - 0.7, hh = y0 - 0.02 - yb;
      for (const sg of [1, -1]) steps.push(box((s0 + s1) / 2, sg * 1.25, s1 - s0 + 0.2, 0.1, hh, yb));
      steps.push(box(s0 - 0.05, 0, 0.1, 2.6, hh, yb), box(s1 + 0.05, 0, 0.1, 2.6, hh, yb), box((s0 + s1) / 2, 0, s1 - s0 + 0.2, 2.6, 0.1, yb));
    }
    if (o.style === 'line3canopy') {
      // 3호선 덮개 계단 (사진 12·26·34번 1·3번 출구, 9·33번 12번 출구): 베이지 화강석 난간벽(1.0m) 위 스테인리스 손잡이,
      //  네모 기둥 위 납작한 회색 금속 덮개(3.0m), 입구 쪽 처마에 '양재 N' 판. lift: 몸체 끝에 유리 승강기 상자
      for (const sg of [1, -1]) {
        granite.push(box(L / 2, sg * (W / 2 - 0.15), L, 0.3, 1.0, y0));
        metal.push(box(L / 2, sg * (W / 2 - 0.15), L, 0.06, 0.06, y0 + 1.05));
        for (let s = 0.2; s <= L + 0.01; s += Math.max(2.5, L / Math.ceil(L / 3.2))) metal.push(box(s, sg * (W / 2 - 0.15), 0.15, 0.15, 2.0, y0 + 1.0));
      }
      granite.push(box(L - 0.15, 0, 0.3, W, 1.0, y0));
      if (o.roof === 'glass') {
        // 유리 지붕 + 회색 금속 틀 (2026-12-12 길 감사, 12번 출구 사진 p33:194 Yd9llX): 둘레 보 0.15×0.22, 가로 보 ~1.5 m 마다, 그 사이 유리
        glass.push(box(L / 2, 0, L + 0.5, W + 0.3, 0.03, y0 + 3.12));
        for (const sg of [1, -1]) darkRail.push(box(L / 2, sg * (W / 2 + 0.12), L + 0.6, 0.15, 0.22, y0 + 3.0));
        for (const e of [-0.3, L + 0.3]) darkRail.push(box(e, 0, 0.15, W + 0.4, 0.22, y0 + 3.0));
        const nb = Math.max(1, Math.round(L / 1.5)); for (let k = 1; k < nb; k++) darkRail.push(box(-0.3 + ((L + 0.6) * k) / nb, 0, 0.08, W + 0.3, 0.12, y0 + 3.08));
      } else metal.push(box(L / 2, 0, L + 0.6, W + 0.4, 0.22, y0 + 3.0));
      const sgA = signGeo(P(-0.32, 0), fx, fz, y0 + 3.11, 2.4, 0.42); add(sgA, signMat(`양재  ${o.ref}`, '#ef7c1c'));
      if (o.lift) {
        const B = 4.5; glass.push(box(L + B / 2 + 0.1, 0, B, B, 4.5, y0)); metal.push(box(L + B / 2 + 0.1, 0, B + 0.2, B + 0.2, 0.25, y0 + 4.5));
        for (const [a, c] of [[L + 0.1, -B / 2], [L + 0.1, B / 2], [L + B + 0.1, -B / 2], [L + B + 0.1, B / 2]]) metal.push(box(a, c, 0.12, 0.12, 4.5, y0));
      }
    } else if (o.style === 'openGlass') {
      // 지붕 없는 계단 (6번 출구): 화강석 받침 0.5m + 유리 난간 1.0m + 손잡이
      for (const sg of [1, -1]) { granite.push(box(L / 2, sg * (W / 2 - 0.15), L, 0.3, 0.5, y0)); glass.push(box(L / 2, sg * (W / 2 - 0.15), L, 0.03, 1.0, y0 + 0.5)); darkRail.push(box(L / 2, sg * (W / 2 - 0.15), L, 0.08, 0.08, y0 + 1.5)); }
      granite.push(box(L - 0.15, 0, 0.3, W, 0.5, y0)); glass.push(box(L - 0.15, 0, 0.03, W, 1.0, y0 + 0.5)); darkRail.push(box(L - 0.15, 0, 0.08, W, 0.08, y0 + 1.5));   // 위 손잡이: 짙은 색 (사진 3번 239°)
    } else if (o.style === 'shinbundang' || o.style === 'glassBox') {
      for (const sg of [1, -1]) {
        granite.push(box(L / 2, sg * (W / 2 - 0.15), L, 0.3, 0.7, y0));                        // 받침 벽
        glass.push(box(L / 2, sg * (W / 2 - 0.15), L, 0.04, 1.85, y0 + 0.7));                // 유리
        for (let s = 0; s <= L + 0.01; s += 1.5) metal.push(box(s, sg * (W / 2 - 0.15), 0.06, 0.08, 1.85, y0 + 0.7));
        // 입구 쪽 옆 유리에 빨간 오각 틀 (사진 6번 239·284·329°: 입구에서 0.6–3.6 m, 받침 위 ~0.8 m 부터 지붕 밑까지) — 신분당선만
        if (o.style === 'glassBox' || (o as { brace?: boolean }).brace === false) continue;   // brace false: 빨간 틀 없는 출입구 (2026-12-12 길 감사, 스포타임 앞 사진 CKfpKJ 243·HnSb3s 239)
        const FR: [number, number][] = [[1.2, 2.45], [3.6, 2.4], [3.0, 0.78], [2.3, 0.78], [0.6, 1.75]];
        for (let k = 0; k < FR.length; k++) {
          const [sa, ya] = FR[k], [sb, yb] = FR[(k + 1) % FR.length];
          const [xa, za] = P(sa, sg * (W / 2 - 0.08)), [xb, zb] = P(sb, sg * (W / 2 - 0.08));
          const v = new THREE.Vector3(xb - xa, yb - ya, zb - za), g = new THREE.CylinderGeometry(0.06, 0.06, v.length(), 8);
          g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize()));
          g.translate((xa + xb) / 2, y0 + (ya + yb) / 2, (za + zb) / 2); red.push(g);
        }
      }
      // 뒤 끝 (사진 10번 0°): 받침 위 유리 + 흰 틀(양 모서리 기둥·윗 테), 지붕 테두리는 흰 판 — 흰 막힌 벽이 아님
      granite.push(box(L - 0.15, 0, 0.3, W, 0.7, y0)); glass.push(box(L - 0.15, 0, 0.04, W, 1.85, y0 + 0.7));
      for (const sg2 of [1, -1]) white.push(box(L - 0.12, sg2 * (W / 2 - 0.12), 0.24, 0.24, 1.9, y0 + 0.7));
      // 지붕 (사진 10번 0·329°): 유리 지붕 + 가는 흰 테 (양 긴 변·입구 쪽), 뒤 끝에서 테가 둥글게 꺾여 내려옴 — 흰 두꺼운 판이 아님
      glass.push(box(L / 2 - 0.2, 0, L + 0.4, W + 0.2, 0.04, y0 + 2.55));
      for (const sg2 of [1, -1]) white.push(box(L / 2 - 0.5, sg2 * (W / 2 + 0.02), L - 0.2, 0.14, 0.16, y0 + 2.5));
      white.push(box(-0.4, 0, 0.14, W + 0.3, 0.16, y0 + 2.5));
      for (const sg2 of [1, -1]) for (let k = 0; k < 6; k++) {
        const a0 = (k / 6) * Math.PI / 2, a1 = ((k + 1) / 6) * Math.PI / 2, R = 0.65, cs = L - 0.6 - 0.1;
        const [xa, za] = P(cs + Math.sin(a0) * R, sg2 * (W / 2 + 0.02)), [xb, zb] = P(cs + Math.sin(a1) * R, sg2 * (W / 2 + 0.02));
        const ya = y0 + 2.58 - (1 - Math.cos(a0)) * R, yb = y0 + 2.58 - (1 - Math.cos(a1)) * R;
        const v = new THREE.Vector3(xb - xa, yb - ya, zb - za), g = new THREE.CylinderGeometry(0.075, 0.075, v.length(), 8);
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize())); g.translate((xa + xb) / 2, (ya + yb) / 2, (za + zb) / 2); white.push(g);
      }
      // 케이블 지붕 (2026-12-12 길 감사, 스포타임 앞 출입구 사진 CKfpKJ 243·HnSb3s 239): 찻길 쪽 벽 위로 흰 기둥(4.5 m 마다, 지붕 위 2 m) + 지붕 가운데로 내려가는 가는 줄
      if (o.cable) {
        const sgS = (o.streetSide as number) ?? -1, mastTop = y0 + 2.55 + 2.0;
        const rod = (a: number[], b: number[], r: number) => { const v = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), g = new THREE.CylinderGeometry(r, r, v.length(), 6); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize())); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); return g; };
        for (let s2 = 1.0; s2 <= L - 0.8; s2 += 4.5) {
          const [mx, mz] = P(s2, sgS * (W / 2 - 0.15)); white.push(rod([mx, y0 + 0.7, mz], [mx, mastTop, mz], 0.07));
          for (const ds of [-0.5, 0.5]) { const [ax2, az2] = P(s2 + ds, sgS * (W / 2 - 0.15)); white.push(rod([ax2, y0 + 2.6, az2], [mx, mastTop - 0.1, mz], 0.04)); }   // A형 버팀 둘 (사진 CKfpKJ 243: 기둥 꼭대기에서 지붕 테로 벌어진 두 다리, 2026-12-12)
          for (const ds of [-1.8, 1.8]) { const [cx2, cz2] = P(Math.min(L - 0.3, Math.max(0.3, s2 + ds)), 0); metal.push(rod([mx, mastTop - 0.05, mz], [cx2, y0 + 2.6, cz2], 0.012)); }
        }
      }
      if (o.ref != null) { const sg = signGeo(P(0.05, 0), fx, fz, y0 + 2.2, 2.2, 0.45); add(sg, o.style === 'glassBox' ? signMat(`양재  ${o.ref}`, '#ef7c1c') : signMat(`신분당선  ${o.ref}`, '#d31145')); }
    } else {
      // 정자: 3.2×3.2, 높이 3.2 + 처마 0.35, 문 쪽(doorBearing)으로 아치 문
      const db = ((o.doorBearing as number) * Math.PI) / 180, dx = Math.sin(db), dz = -Math.cos(db);
      const K = 3.2, Hk = 3.2;
      const front = new THREE.Shape(); front.moveTo(-K / 2, 0); front.lineTo(K / 2, 0); front.lineTo(K / 2, Hk); front.lineTo(-K / 2, Hk); front.lineTo(-K / 2, 0);
      const hole = new THREE.Path(); hole.moveTo(-0.85, 0.02); hole.lineTo(0.85, 0.02); hole.lineTo(0.85, 1.75); hole.absarc(0, 1.75, 0.85, 0, Math.PI, false); hole.lineTo(-0.85, 0.02); front.holes.push(hole);
      const fg = new THREE.ExtrudeGeometry(front, { depth: 0.3, bevelEnabled: false, curveSegments: 16 });
      fg.translate(0, 0, -0.15);
      // 문 면: 정자 가운데에서 문 쪽으로 K/2
      const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(-dz, 0, dx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, 0, dz));
      m.setPosition(o.x + dx * (K / 2 - 0.15), y0, o.z + dz * (K / 2 - 0.15));
      fg.applyMatrix4(m); granite.push(fg);
      // 나머지 세 벽 (문 반대쪽은 계단 쪽이라 터 둠: 계단 몸체 방향과 맞는 벽은 빼고)
      for (const [ax, az] of [[-dz, dx], [dz, -dx], [-dx, -dz]] as [number, number][]) {
        if (o.style !== 'elevator' && ax * fx + az * fz > 0.7) continue;
        const g = new THREE.BoxGeometry(K, Hk, 0.3);
        g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(-az, 0, ax), new THREE.Vector3(0, 1, 0), new THREE.Vector3(ax, 0, az)));
        g.translate(o.x + ax * (K / 2 - 0.15), y0 + Hk / 2, o.z + az * (K / 2 - 0.15)); granite.push(g);
      }
      const roof = new THREE.BoxGeometry(K + 0.5, 0.35, K + 0.5); roof.rotateY(Math.atan2(dx, dz)); roof.translate(o.x, y0 + Hk + 0.17, o.z); granite.push(roof);
      // 사진 8번 0°·284°: 아치 양옆 붙은 기둥(머리 장식) + 아치 꼭대기 쐐기돌
      { const lx = -dz, lz = dx, fz0 = K / 2 + 0.04, rot = Math.atan2(dx, dz);
        for (const sg of [1, -1]) {
          const cx = o.x + dx * fz0 + lx * sg * 1.18, cz = o.z + dz * fz0 + lz * sg * 1.18;
          const col = new THREE.BoxGeometry(0.42, Hk - 0.65, 0.16); col.rotateY(rot); col.translate(cx, y0 + (Hk - 0.65) / 2, cz); granite.push(col);
          const cap = new THREE.BoxGeometry(0.56, 0.16, 0.24); cap.rotateY(rot); cap.translate(cx, y0 + Hk - 0.57, cz); granite.push(cap);
          const base = new THREE.BoxGeometry(0.52, 0.3, 0.22); base.rotateY(rot); base.translate(cx, y0 + 0.15, cz); granite.push(base);
        }
        const ks = new THREE.BoxGeometry(0.34, 0.42, 0.2); ks.rotateY(rot); ks.translate(o.x + dx * fz0, y0 + 2.6 + 0.12, o.z + dz * fz0); granite.push(ks);
        // 아치 테두리 띠 (반원)
        const ring = new THREE.TorusGeometry(0.95, 0.07, 6, 20, Math.PI); ring.rotateY(rot); ring.translate(o.x + dx * fz0, y0 + 1.75, o.z + dz * fz0); granite.push(ring);
      }
      // 사진 8번 284°: 지붕 위 어두운 덮개, 아치 안은 어둡게 (계단 내려가는 그늘)
      const cap = new THREE.BoxGeometry(K + 0.3, 0.12, K + 0.3); cap.rotateY(Math.atan2(dx, dz)); cap.translate(o.x, y0 + Hk + 0.41, o.z); add(cap, mats.kioskDark, { cast: true, receive: true });
      { const sh = new THREE.PlaneGeometry(1.7, 2.6); sh.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(dz, 0, -dx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, 0, dz))); sh.translate(o.x + dx * (K / 2 - 1.2), y0 + 1.3, o.z + dz * (K / 2 - 1.2)); add(sh, mats.kioskDark); }   // 아치 안 그늘 (계단으로 내려가는 어둠, 사진 8번 284°)
      { const ceil = new THREE.BoxGeometry(K - 0.5, 0.1, K - 0.5); ceil.rotateY(Math.atan2(dx, dz)); ceil.translate(o.x, y0 + Hk - 0.6, o.z); add(ceil, mats.kioskDark, { cast: true, receive: true }); }
      const band = new THREE.BoxGeometry(K + 0.2, 0.15, K + 0.2); band.rotateY(Math.atan2(dx, dz)); band.translate(o.x, y0 + Hk - 0.5, o.z); granite.push(band);
      // 계단 몸체: 낮은 돌벽(0.9m) + 유리 지붕(기둥 위 2.6m)  (승강기 정자는 몸체 없이 네 벽)
      if (o.style !== 'elevator') for (const sg of [1, -1]) {
        granite.push(box((s0 + L) / 2, sg * (W / 2 - 0.15), L - s0, 0.3, 0.9, y0));
        for (let s = s0; s <= L + 0.01; s += 2) metal.push(box(s, sg * (W / 2 - 0.15), 0.1, 0.1, 1.7, y0 + 0.9));
      }
      granite.push(box(L - 0.15, 0, 0.3, W, 0.9, y0));
      glass.push(box((s0 + L) / 2, 0, L - s0 + 0.4, W + 0.2, 0.05, y0 + 2.6));
      metal.push(box((s0 + L) / 2, 0, L - s0 + 0.4, 0.12, 0.12, y0 + 2.5));
      const sg = signGeo([o.x + dx * (K / 2 + 0.02), o.z + dz * (K / 2 + 0.02)], -dx, -dz, y0 + Hk - 0.25, 1.6, 0.36); add(sg, signMat(o.style === 'elevator' ? '양재' : `양재  ${o.ref}`, '#ef7c1c'));
    }
    if (granite.length) add(mergeGeometries(granite.map((g) => g.index ? g.toNonIndexed() : g))!, o.style === 'shinbundang' ? mats.granite : mats.beigeStone, { cast: true, receive: true });
    if (metal.length) add(mergeGeometries(metal)!, mats.steelFrame, { cast: true, receive: true });
    if (glass.length) add(mergeGeometries(glass)!, mats.exitGlass, { cast: false, receive: false });
    if (darkRail.length) add(mergeGeometries(darkRail)!, mats.kioskDark, { cast: true, receive: true });
    if (red.length) add(mergeGeometries(red)!, mats.redBrace, { cast: true, receive: true });
    if (white.length) add(mergeGeometries(white)!, mats.whiteRail, { cast: true, receive: true });
    if (steps.length) add(mergeGeometries(steps)!, mats.granite, { cast: false, receive: true });
  }
  // 출입구 판 (가로 w × 세로 h, 몸체 앞쪽(f 반대)을 봄)
  function signGeo(at: [number, number], fx: number, fz: number, y: number, w: number, h: number) {
    const g = new THREE.PlaneGeometry(w, h);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(fz, 0, -fx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-fx, 0, -fz)));
    g.translate(at[0], y, at[1]);
    return g;
  }
  // 흰 파이프 난간 (옹벽 위): 기둥 2m 마다, 가로 2줄 (0.5·1.05m)
  function whiteRail(run: [number, number][]) {
    const parts: THREE.BufferGeometry[] = [];
    const pipe = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number) => {
      const L = Math.hypot(bx - ax, by - ay, bz - az); if (L < 0.01) return;
      const c = new THREE.CylinderGeometry(r, r, L, 6, 1, true);
      c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(bx - ax, by - ay, bz - az).normalize()));
      c.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2); parts.push(c);
    };
    let acc = 0, next = 0;
    for (let k = 0; k < run.length; k++) {
      // 난간벽 위 관 하나 (사진 19번: 벽 위로 0.3m 쯤)
      const [x, z] = run[k], y = H(x, z) + PAR;
      if (k) { const [px, pz] = run[k - 1], py = H(px, pz) + PAR; pipe(px, py + 0.3, pz, x, y + 0.3, z, 0.03); acc += Math.hypot(x - px, z - pz); }
      if (acc >= next || k === run.length - 1) { pipe(x, y, z, x, y + 0.3, z, 0.035); next = acc + 2; }
    }
    if (parts.length) add(mergeGeometries(parts)!, mats.whiteRail, { cast: true, receive: true });
  }
  for (const isl of area.islands) for (const o of isl.objects ?? []) buildThing(o);
  function buildThing(o: ReplicaObject) {
    if (o.kind === 'subwayExit') { buildExit(o); return; }
    if (o.kind === 'tree' && BROAD.has((o.k as number) ?? 0)) {
      // 잰 나무: 꼭대기 높이 h, 수관 폭 = 예전 모양(trees.ts) 폭 × 높이 배율 × w (사진에 맞춰 둔 값 그대로)
      const k = (o.k as number) ?? 0, c = crownW(k, treeVariantAt(o.x, o.z)), h = (o.h as number) ?? c.top;
      (fieldTrees[((b: string) => o.form != null ? (o.form ? `${b}_v${o.form}` : b) : formAsset(b, o.x as number, o.z as number))((o.asset as string | undefined) ?? speciesAsset(k))] ??= [])   /* asset: 꼴 자산 바꿈 (성목 등) */   /* form: 사진에 맞춘 꼴 고정 (0 = 기본) */.push({ x: o.x, z: o.z, y: H(o.x, o.z) + ((o.lift as number | undefined) ?? 0.1), h, cw: (o.cw as number) ?? c.w * (h / c.top) * ((o.w as number) ?? 1), ry: (o.ry as number) ?? Math.abs(o.x * 7.3 + o.z * 3.1) % 6.28 });
      return;
    }
    if (o.kind === 'forestFill') {
      const c = crownW(0, 0);
      if (o.near) {   // 가까운 수관 채움 (항공사진에서 그린 닫힌 수관, yangjae.forest.json): 보통 나무처럼 메시 단계·그림자, 수관 폭은 [x, z, h, cw] 의 cw
        for (const [x, z, h, cw] of (o.trees as number[][] | undefined) ?? []) (fieldTrees[formAsset((o.asset as string | undefined) ?? 'zelkova', x, z)] ??= []).push({ x, z, y: H(x, z), h, cw, ry: Math.abs(x * 7.3 + z * 3.1) % 6.28 });
        return;
      }
      ((o.trees as number[][] | undefined) ?? []).forEach(([x, z, h], k) => forestTrees.push({ x, z, y: H(x, z), h, cw: c.w * (h / c.top) * (1.05 + ((k * 0.618) % 1) * 0.3), ry: (x * 7.3 + z * 3.1) % 6.28 }));
      return;
    }
    if (o.kind === 'forestFill_cards') {
      // 먼 숲 (OSM 숲 다각형 + DEM 나무 높이, forest-fill.py): 나무 [x, z, 높이] 를 느티 모양 변형마다 인스턴싱 — 거리뷰 지점에서 150 m 밖만
      const list = (o.trees as number[][] | undefined) ?? [], mats2 = treeMaterials() as unknown as THREE.Material[];
      const byV: number[][][] = Array.from({ length: TREE_VARIANTS }, () => []);
      list.forEach((t, k) => byV[k % TREE_VARIANTS].push(t));
      byV.forEach((ts, v) => {
        if (!ts.length) return;
        const g = treeGeo(0, v); if (!g.boundingBox) g.computeBoundingBox();
        const top = g.boundingBox!.max.y, im = new THREE.InstancedMesh(g, mats2, ts.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
        ts.forEach(([x, z, h], k) => { const s = h / top, w = s * (1.05 + ((k * 0.618) % 1) * 0.3); Q.setFromAxisAngle(Y, (x * 7.3 + z * 3.1) % 6.28); M.compose(new THREE.Vector3(x, H(x, z), z), Q, new THREE.Vector3(w, s, w)); im.setMatrixAt(k, M); });
        im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false; im.name = 'forestFill'; group.add(im);
      });
      return;
    }
    if (buildStreetObject(o, H, add, (x, z, y, s, sy) => place('shrub', x, z, y, s, '#5e8a40', sy))) return;   // 길가 시설 (replicaStreet.ts)
    if (o.kind === 'stoneMonument') {
      // 자연석 비석 (사진 8번 0°·284°·329°): 옆으로 긴 흰 회색 자연석 판 — 보는 쪽 왼끝이 둥글게 높고, 가운데 낮다가 오른끝이 다시 솟음.
      //  앞에서 본 외곽선(사진 0°)을 두께 d로 밀고 모서리를 크게 둥글림, 표면은 살짝 울퉁불퉁. 앞면에 새긴 '말죽거리' + 아래 로마자 한 줄
      const w = o.w as number, h = o.h as number, d = o.d as number, fb = ((o.faceBearing as number) * Math.PI) / 180, fx = Math.sin(fb), fz = -Math.cos(fb);
      // u: 보는 사람 기준 왼쪽 → 오른쪽 (-0.5..0.5 × w), v: 0..1 × h
      // 사진 8번 0°(정면): 왼쪽 위가 둥글게 높고 → 가운데로 비스듬히 깎여 내려가다 → 오른쪽 끝 뿔처럼 솟음, 모서리는 각진 자연석
      const OUT: [number, number][] = [[-0.5, 0.38], [-0.49, 0.62], [-0.45, 0.8], [-0.39, 0.92], [-0.31, 1.0], [-0.22, 0.9], [-0.15, 0.88], [-0.06, 0.86], [0.05, 0.79], [0.16, 0.74], [0.27, 0.75], [0.36, 0.82], [0.43, 0.9], [0.48, 0.86], [0.5, 0.66], [0.49, 0.42], [0.45, 0.18], [0.38, 0.0], [-0.36, 0.0], [-0.46, 0.12]];
      const R = 0.1;
      const sh = new THREE.Shape(); OUT.forEach(([u, v], i) => { const X = u * w, Y = v * (h - 2 * R) + R; if (i) sh.lineTo(X, Y); else sh.moveTo(X, Y); });
      const g = new THREE.ExtrudeGeometry(sh, { depth: d - 2 * R, bevelEnabled: true, bevelThickness: R, bevelSize: R * 0.9, bevelSegments: 1, curveSegments: 1 });
      g.translate(0, -R * 0.9, -(d - 2 * R) / 2);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      let sd = 99; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      const bump = Array.from({ length: 6 }, () => [r() * 6.28, r() * 6.28, 0.03 + r() * 0.04]);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        let k = 0; for (const [a1, a2, m] of bump) k += m * Math.sin(x * 2.2 + a1) * Math.cos(y * 2.6 + a2);
        p.setXYZ(i, x, Math.max(0, y), z * (1.15 - 0.35 * Math.min(1, y / h)) * (1 + Math.max(-0.12, Math.min(0.08, k))));
      }
      g.computeVertexNormals();
      g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(fz, 0, -fx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(fx, 0, fz)));
      const y0 = H(o.x, o.z) + 0.26;
      g.translate(o.x, y0 - 0.1, o.z);
      add(g, mats.monument, { cast: true, receive: true });
      const tg = new THREE.PlaneGeometry(w * 0.66, w * 0.66 * 200 / 512);
      tg.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(fz, 0, -fx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(fx, 0, fz)));
      tg.translate(o.x + fx * (d * 0.55 + 0.04), y0 + h * 0.45, o.z + fz * (d * 0.55 + 0.04));
      add(tg, carvedMat(o.text as string, (o.sub as string) ?? ''));
      return;
    }
    const y0 = H(o.x, o.z) + FILL;
    if (o.kind === 'shadeUmbrella') {
      // 그늘막: 기본 = 기둥 + 8각 초록 지붕(지름 ~5m, 처마 ~2.6m) / square: 네모 초록 파라솔 / canopyX·Z: 옆으로 내민(외팔) 지붕
      const cx = (o.canopyX as number) ?? o.x, cz = (o.canopyZ as number) ?? o.z, sq = !!o.square || cx !== o.x || cz !== o.z;
      const pole = new THREE.CylinderGeometry(0.07, 0.08, 3.3, 10); pole.translate(o.x, y0 + 1.65, o.z);
      add(pole, mats.rail, { cast: true, receive: true });
      if (cx !== o.x || cz !== o.z) { const L = Math.hypot(cx - o.x, cz - o.z); const arm = new THREE.CylinderGeometry(0.05, 0.05, L, 8); arm.rotateZ(Math.PI / 2); arm.rotateY(-Math.atan2(cz - o.z, cx - o.x)); arm.translate((o.x + cx) / 2, y0 + 3.25, (o.z + cz) / 2); add(arm, mats.rail, { cast: true, receive: true }); }
      const S2 = (o.size as number) ?? (sq ? 4 : 5);
      // 사진(2번 0°): 짙은 초록 피라미드 지붕 (6.5 m 폭에 0.75 m 솟음), 처마 ~2.75 m, 흰 처마 띠
      const rise = Math.max((o.rise as number) ?? S2 * 0.12, S2 * 0.34), eave = 2.75;   // 사진 2번 0°: 뾰족하게 솟은 피라미드
      const roof = sq ? new THREE.ConeGeometry(S2 / Math.SQRT2, rise, 4, 1, true).rotateY(Math.PI / 4) : new THREE.ConeGeometry(S2 / 2, rise, 8, 1, true);
      roof.translate(cx, y0 + eave + rise / 2, cz);
      add(roof, mats.canopy, { cast: true, receive: true });
      const trim = sq ? new THREE.CylinderGeometry(S2 / Math.SQRT2 + 0.02, S2 / Math.SQRT2 + 0.02, 0.26, 4, 1, true).rotateY(Math.PI / 4) : new THREE.CylinderGeometry(S2 / 2, S2 / 2, 0.16, 8, 1, true);
      trim.translate(cx, y0 + eave - 0.06, cz);
      add(trim, mats.canopyTrim);
      const base = new THREE.CylinderGeometry(0.35, 0.4, o.pot ? 0.6 : 0.12, 16); base.translate(o.x, y0 + (o.pot ? 0.3 : 0.06), o.z);
      add(base, o.pot ? mats.canopy : mats.rail);
    } else if (o.kind === 'fountain') {
      const r = o.r as number;
      // 돌 테두리 (바깥 r, 폭 0.4, 높이 0.45) + 물 + 가운데 받침·고리 조형물(사진: 휘감긴 스테인리스 띠)
      const rimShape = new THREE.Shape(); rimShape.absarc(0, 0, r, 0, Math.PI * 2, false);
      const hole = new THREE.Path(); hole.absarc(0, 0, r - 0.4, 0, Math.PI * 2, true); rimShape.holes.push(hole);
      const rim = new THREE.ExtrudeGeometry(rimShape, { depth: 0.45, bevelEnabled: false, curveSegments: 40 });
      rim.rotateX(-Math.PI / 2); rim.translate(o.x, y0, o.z);
      add(rim, mats.granite, { cast: true, receive: true });
      const water = new THREE.CircleGeometry(r - 0.4, 40); water.rotateX(-Math.PI / 2); water.translate(o.x, y0 + 0.32, o.z);
      add(water, mats.water);
      // 받침: 검은 돌 원기둥 (사진: 물 위 ~1.1m)
      const ped = new THREE.CylinderGeometry(0.55, 0.6, 1.4, 24); ped.translate(o.x, y0 + 0.7, o.z);
      add(ped, mats.darkStone, { cast: true, receive: true });
      const parts: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 3; k++) {
        const t = new THREE.TorusGeometry(0.85 - k * 0.12, 0.07, 8, 48, Math.PI * 1.75);
        t.scale(1, 1.35, 1); t.rotateY(k * 1.2); t.rotateZ(0.25 * (k - 1));
        t.translate(o.x, y0 + 1.4 + 1.1 + k * 0.12, o.z);
        parts.push(t);
      }
      add(mergeGeometries(parts)!, mats.steel, { cast: true, receive: true });
    }
  }
  return {
    group,
    dispose() { for (const g of own) g.dispose(); group.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); }); },
  };
}
