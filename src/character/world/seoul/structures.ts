// 서울 구조물 레이어 (교량·고가 상판 아래 구조·방호벽·난간, 보행 육교, 옹벽, 하천 수면·호안) — structures 세션 2026-12-11
//  자료: public/seoul-structures/<i>_<j>.bin (1 km 타일, gzip: 'SSTR' + JSON 머리 + float32 정점 / uint32 삼각형 / 인스턴스 8 float)
//        + index.json (타일 목록·기능 목록·출처). 굽기: scripts/seoul/structures/build.py (정밀도로지도 HD Z · NGII 1:5,000 · 서울시 육교)
//  노면(차로·표시·연석·보도)은 hd-roads 레이어가 HD Z 로 깖 — 여기 상판 윗면은 그 바로 밑 (−3 cm, 메인 결정 2026-12-11). 높이는 모두 자료 절대값 (y = 고도 − datum).
//  스위치: ?struct=data 또는 localStorage rt.seoul.struct = 'data' (기본 끔, 메인 승인 뒤 켬).
//  LOD: l=0 (거더 낱개·받침·난간 지주·계단 단) ≤ NEAR m, l=1 (상판·교각·방호벽·옹벽·물) 타일 받은 곳 전부, l=2 (먼 거리 거더층 판) > NEAR.
import * as THREE from 'three';
import { tagPort, tagMod } from '../../../rendering/materials/portTags';
import { pbrMaterial, realSurface } from '../../render/realism';

export function structOn(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('struct');
    if (q != null) return q === 'data';
    return localStorage.getItem('rt.seoul.struct') === 'data';
  } catch { return false; }
}

/** struct=data 는 roads=hd 를 필요로 함 (메인 2026-12-12: 상판 위 노면·교량 OSM 길 대신 HD 노면). 켜져 있지 않으면 주소에 roads=hd 를 넣어 켜고 알림.
 *  모듈을 읽을 때 한 번 (seoulWorld 가 hdRoadsOn() 을 부르기 전). 저장(localStorage)은 건드리지 않음 — struct 를 끄면 roads 도 원래대로 */
(function linkRoads() {
  try {
    if (!structOn()) return;
    const q = new URLSearchParams(location.search), r = q.get('roads');
    if (r === 'hd' || (!r && localStorage.getItem('rt.seoul.roads') === 'hd')) return;
    q.set('roads', 'hd');
    history.replaceState(history.state, '', `${location.pathname}?${q.toString()}${location.hash}`);
    console.info('[structures] struct=data 는 roads=hd 와 함께 씀 — roads=hd 를 켰습니다 (주소에만, 저장 안 함)');
  } catch { /* 주소를 못 바꾸는 환경: 그대로 */ }
})();

interface MeshRec { m: string; l: number; c: number; n: number; t: number; o: number; i?: number; a?: number }
interface InstRec { p: string; m: string; l: number; n: number; o: number }
interface TileMeta { v: number; q?: number; t: [number, number]; meshes: MeshRec[]; inst: InstRec[]; cuts?: [number, number][][] }
export interface StructIndex { version: number; datum: number; tile: number; cell: number; tiles: Record<string, [number, number, number]>; feats: unknown[]; src: string }

const BASE = '/seoul-structures';
const isPhone = () => { try { return matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820; } catch { return false; } };

let mats: Record<string, THREE.Material> | null = null;
function materials(): Record<string, THREE.Material> {
  if (mats) return mats;
  // 교량·옹벽 콘크리트: 얼룩 대비를 줄인 회색 (wallConcrete 사진은 얼룩이 짙어 큰 면에서 대리석처럼 보였음)
  const conc = pbrMaterial('wallConcrete', 3.0, { gray: 0.7, flat: 0.55, normalScale: 0.7, tint: '#c9c6c0' });
  // 상판 밑면·거더: 교각과 같은 회색 콘크리트 (rampConcrete 사진은 그늘에서 남색으로 보였음 — 메인 심사 2026-12-12)
  const concU = pbrMaterial('wallConcrete', 3.5, { gray: 0.8, flat: 0.6, normalScale: 0.5, tint: '#c4c1bb' });
  const asph = pbrMaterial('asphalt', 4.0);
  const walk = pbrMaterial('squarePavers', 1.2, { gray: 0.6 });
  const stone = pbrMaterial('stoneClad', 2.0, { gray: 0.3 });
  const steel = realSurface('#5f6a70', 'metal');
  const steelU = realSurface('#7d8489', 'plain');
  const water = waterMaterial();
  for (const m of [asph, walk]) { m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 1; }   // hd-roads 노면이 위로 이기게
  stone.polygonOffset = true; stone.polygonOffsetFactor = -1; stone.polygonOffsetUnits = -2;
  const joint = realSurface('#6a6d70', 'metal');
  joint.polygonOffset = true; joint.polygonOffsetFactor = -3; joint.polygonOffsetUnits = -3;   // 노면 위 신축이음 덮개
  mats = { conc, concU, asph, walk, stone, steel, steelU, water, joint };
  return mats;
}

/** 하천 수면: 물리 재질 (프레넬 반사는 환경광으로), 잔물결 법선 (세계 좌표 xz 사인 합, 시간), 물가→깊은 곳 색.
 *  색 매개변수 (사진 화소는 쓰지 않음): 한강 항공 수면 중앙값 sRGB (16, 47, 41) → 깊은 색, 양재천 가장자리 회록 → 얕은 색 (structures 세션 2026-12-12 측정) */
const WATER_T = { value: 0 };
function waterMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.045, metalness: 0, ior: 1.333, specularIntensity: 1, envMapIntensity: 1.0,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const deep = new THREE.Color().setRGB(16 / 255, 47 / 255, 41 / 255, THREE.SRGBColorSpace);
  const shallow = new THREE.Color().setRGB(78 / 255, 88 / 255, 70 / 255, THREE.SRGBColorSpace);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWT = WATER_T; sh.uniforms.uDeep = { value: deep }; sh.uniforms.uShallow = { value: shallow };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aDeep;\nvarying float vDeep;\nvarying vec2 vWXZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vDeep = aDeep;\n  vWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDeep;\nvarying vec2 vWXZ;\nuniform float uWT;\nuniform vec3 uDeep;\nuniform vec3 uShallow;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = mix(uShallow, uDeep, smoothstep(0.0, 1.0, vDeep));')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    // 잔물결: 방향이 다른 사인 여섯 개의 기울기 (진폭 작게, 파장 0.7–6 m)
    vec2 p = vWXZ; float t = uWT; vec2 g = vec2(0.0);
    const vec3 W[6] = vec3[6](vec3(0.83, 0.55, 6.0), vec3(-0.42, 0.91, 3.7), vec3(0.97, -0.24, 2.3), vec3(-0.71, -0.70, 1.6), vec3(0.20, 0.98, 1.05), vec3(-0.96, 0.28, 0.7));
    for (int i = 0; i < 6; i++) {
      vec2 d = W[i].xy; float L = W[i].z, k = 6.2831853 / L, a = 0.012 * L;
      g += d * (a * k * cos(dot(d, p) * k + t * sqrt(9.8 * k)));
    }
    vec3 nW = normalize(vec3(-g.x, 1.0, -g.y));
    normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
  }`);
  };
  m.customProgramCacheKey = () => 'seoulWater1';
  return m;
}

let protos: Record<string, THREE.BufferGeometry> | null = null;
function proto(name: string): THREE.BufferGeometry {
  protos ??= {
    // 원기둥: 반지름 1, 높이 1, 바닥이 원점 (sx = r, sy = 높이)
    col: new THREE.CylinderGeometry(1, 1, 1, 16, 1).translate(0, 0.5, 0),
    // 난간 지주: 1×1×1 상자, 바닥이 원점
    post: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
  };
  return protos[name] ?? protos.post;
}

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf, 0, 2);
  if (b[0] === 0x1f && b[1] === 0x8b) return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return buf;
}

interface Built { group: THREE.Group; near: THREE.Object3D[]; far: THREE.Object3D[]; tris: number; cuts: [number, number][][] }

async function loadTile(key: string): Promise<Built | null> {
  const r = await fetch(`${BASE}/${key}.bin`);
  if (!r.ok) return null;
  const raw = await gunzip(await r.arrayBuffer());
  const dv = new DataView(raw);
  if (dv.getUint32(0, true) !== 0x52545353) return null;   // 'SSTR'
  const jl = dv.getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 8, jl))) as TileMeta;
  const base = 8 + jl;
  const M = materials();
  const g = new THREE.Group();
  g.name = `struct ${key}`;
  g.position.set(meta.t[0] * 1000, 0, meta.t[1] * 1000);
  const near: THREE.Object3D[] = [], far: THREE.Object3D[] = [];
  let tris = 0;
  const phone = isPhone();
  for (const m of meta.meshes) {
    if (phone && m.l === 0 && m.m === 'steel') continue;   // 폰: 난간 레일·받침 끔
    const geo = new THREE.BufferGeometry();
    // v2: 2 cm 양자화 (x, z uint16, y int16), 삼각형 uint16 / uint32
    const q = meta.q ?? 0.02, u = new Uint16Array(raw, base + m.o, m.n * 3), pos = new Float32Array(m.n * 3);
    for (let k = 0; k < m.n * 3; k += 3) { pos[k] = u[k] * q; pos[k + 1] = (u[k + 1] << 16 >> 16) * q; pos[k + 2] = u[k + 2] * q; }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const io = base + m.o + m.n * 6, isz = m.i ?? 4;
    geo.setIndex(new THREE.BufferAttribute(isz === 2 ? new Uint16Array(raw.slice(io, io + m.t * 6)) : new Uint32Array(raw.slice(io, io + m.t * 12)), 1));
    // 정점 값 (물: 물가 0 → 깊은 곳 1) — uint8, 삼각형 뒤
    if (m.a) { const ao = io + m.t * 3 * isz; geo.setAttribute('aDeep', new THREE.BufferAttribute(new Uint8Array(raw.slice(ao, ao + m.n)), 1, true)); }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, M[m.m] ?? M.conc);
    mesh.castShadow = m.m !== 'water' && m.m !== 'stone' && m.m !== 'asph' && m.m !== 'walk' && m.m !== 'joint';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.userData.struct = m.m;
    g.add(mesh); tris += m.t;
    if (m.l === 0) near.push(mesh); else if (m.l === 2) far.push(mesh);
  }
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const it of meta.inst) {
    if (phone && it.l === 0) continue;
    const A = new Float32Array(raw.slice(base + it.o, base + it.o + it.n * 32));
    const im = new THREE.InstancedMesh(proto(it.p), M[it.m] ?? M.conc, it.n);
    for (let k = 0; k < it.n; k++) {
      const o = k * 8;
      p.set(A[o], A[o + 1], A[o + 2]);
      q.setFromAxisAngle(up, -A[o + 3]);
      s.set(A[o + 4], A[o + 5], A[o + 6]);
      im.setMatrixAt(k, mtx.compose(p, q, s));
    }
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = true; im.receiveShadow = true;
    g.add(im);
    if (it.l === 0) near.push(im);
  }
  g.updateMatrixWorld(true);
  return { group: g, near, far, tris, cuts: meta.cuts ?? [] };
}

/** 카메라 둘레 타일을 받아 붙이고, 거리 LOD 를 맞춤. update(x, z) 를 매 프레임 (또는 자주) 부르면 됨 */
export class SeoulStructures {
  readonly root = new THREE.Group();
  private idx: StructIndex | null = null;
  private tiles = new Map<string, Built | null | 'loading'>();
  private cutsDirty = false;
  readonly ready: Promise<StructIndex | null>;
  /** 타일을 받는 반경 (m) · 가까운 세부 거리 (m) */
  radius = isPhone() ? 1200 : 2000;
  near = isPhone() ? 200 : 350;
  /** 복제 구역 안에서는 복제가 이김: (x, z) → true 면 그 자리 세부를 숨김 (생성기가 이미 뺀 것 외 안전장치) */
  hideAt: ((x: number, z: number) => boolean) | null = null;
  constructor(parent?: THREE.Object3D) {
    this.root.name = 'seoulStructures';
    parent?.add(this.root);
    this.ready = fetch(`${BASE}/index.json`).then((r) => (r.ok ? r.json() : null)).then((ix) => (this.idx = ix)).catch(() => null);
  }
  get index() { return this.idx; }
  update(x: number, z: number) {
    WATER_T.value = performance.now() / 1000;
    const ix = this.idx;
    if (!ix) return;
    const T = ix.tile, R = this.radius;
    for (let i = Math.floor((x - R) / T); i <= Math.floor((x + R) / T); i++) for (let j = Math.floor((z - R) / T); j <= Math.floor((z + R) / T); j++) {
      const k = `${i}_${j}`;
      if (!ix.tiles[k] || this.tiles.has(k)) continue;
      this.tiles.set(k, 'loading');
      loadTile(k).then((b) => { this.tiles.set(k, b); if (b) { this.root.add(b.group); if (b.cuts.length) this.cutsDirty = true; } }).catch(() => this.tiles.set(k, null));
    }
    for (const [k, b] of this.tiles) {
      if (!b || b === 'loading') continue;
      const [i, j] = k.split('_').map(Number);
      const dx = Math.max(0, Math.abs(x - (i + 0.5) * T) - T / 2), dz = Math.max(0, Math.abs(z - (j + 0.5) * T) - T / 2), d = Math.hypot(dx, dz);
      if (d > R + T) { this.root.remove(b.group); dispose(b.group); this.tiles.delete(k); if (b.cuts.length) this.cutsDirty = true; continue; }
      // 세부: 250 m 칸 가운데까지 거리로
      for (const o of b.near) o.visible = cellDist(o, x, z) < this.near;
      for (const o of b.far) o.visible = cellDist(o, x, z) >= this.near;
    }
    if (this.cutsDirty) {
      this.cutsDirty = false;
      const rings: [number, number][][] = [];
      for (const b of this.tiles.values()) if (b && b !== 'loading') rings.push(...b.cuts);
      setStructCuts(rings);
    }
  }
  /** 불러온 삼각형 수 (검사용) */
  stats() { let t = 0, n = 0; for (const b of this.tiles.values()) if (b && b !== 'loading') { t += b.tris; n++; } return { tiles: n, tris: t }; }
  dispose() { for (const b of this.tiles.values()) if (b && b !== 'loading') { this.root.remove(b.group); dispose(b.group); } this.tiles.clear(); }
}

function cellDist(o: THREE.Object3D, x: number, z: number) {
  const s = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).boundingSphere : (o as THREE.Mesh).geometry?.boundingSphere;
  if (!s) return 0;
  const p = o.parent!.position;
  return Math.max(0, Math.hypot(p.x + s.center.x - x, p.z + s.center.z - z) - s.radius);
}

function dispose(g: THREE.Object3D) {
  g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m as unknown as THREE.InstancedMesh).isInstancedMesh) m.geometry.dispose(); });
}

/** 검사·maplab 용: 장면에 붙이고 카메라를 따라 스스로 갱신 (seoulWorld 연결 전) */
export function attachStructures(scene: THREE.Scene, camera: THREE.Camera) {
  const s = new SeoulStructures(scene);
  const tick = () => { s.update(camera.position.x, camera.position.z); requestAnimationFrame(tick); };
  void s.ready.then(tick);
  (window as unknown as { __struct: SeoulStructures }).__struct = s;
  return s;
}

// ── 땅 열기 (지하차도 램프·터널 입구 앞): 불러온 타일들의 고리 → 거리 텍스처 한 장 (0.5 m). 땅·찻길 재질이 그 안을 버림.
//  cuts.ts (복제 구역, 텍스처 하나가 전 구역) 와 따로: 서울 전역에 흩어져 있어 카메라 둘레 타일 것만 씀.
const CUT_RES = 0.5;
const cutBlank = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
cutBlank.needsUpdate = true;
const CU = { uSCutTex: { value: cutBlank as THREE.Texture }, uSCutBox: { value: new THREE.Vector4(0, 0, 0, 0) } };
let sCutRings: [number, number][][] = [];
export function setStructCuts(rings: [number, number][][]) {
  sCutRings = rings;
  if (!rings.length) { CU.uSCutBox.value.set(0, 0, 0, 0); return; }
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const r of rings) for (const [x, z] of r) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  x0 -= 2; z0 -= 2; x1 += 2; z1 += 2;
  const nx = Math.min(8192, Math.ceil((x1 - x0) / CUT_RES) + 1), nz = Math.min(8192, Math.ceil((z1 - z0) / CUT_RES) + 1);
  const px = new Uint8Array(nx * nz);
  for (const ring of rings) {
    let rx0 = Infinity, rz0 = Infinity, rx1 = -Infinity, rz1 = -Infinity;
    for (const [x, z] of ring) { rx0 = Math.min(rx0, x); rz0 = Math.min(rz0, z); rx1 = Math.max(rx1, x); rz1 = Math.max(rz1, z); }
    for (let j = Math.max(0, Math.floor((rz0 - 1 - z0) / CUT_RES)); j <= Math.min(nz - 1, Math.ceil((rz1 + 1 - z0) / CUT_RES)); j++) {
      const z = z0 + j * CUT_RES;
      for (let i = Math.max(0, Math.floor((rx0 - 1 - x0) / CUT_RES)); i <= Math.min(nx - 1, Math.ceil((rx1 + 1 - x0) / CUT_RES)); i++) {
        const x = x0 + i * CUT_RES;
        let inside = false;
        for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
          const [ax, az] = ring[b], [bx, bz] = ring[a];
          if ((az > z) !== (bz > z) && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
        }
        if (inside) px[j * nx + i] = 255;
      }
    }
  }
  const tex = new THREE.DataTexture(px, nx, nz, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  const old = CU.uSCutTex.value; CU.uSCutTex.value = tex; if (old !== cutBlank) old.dispose();
  CU.uSCutBox.value.set(x0, z0, nx, nz);
}
/** 이 자리가 구조물 땅 열기 안인가 (나무·시설을 세우지 않게) */
export function inStructCut(x: number, z: number) {
  for (const ring of sCutRings) {
    let inside = false;
    for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
      const [ax, az] = ring[b], [bx, bz] = ring[a];
      if ((az > z) !== (bz > z) && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}
/** 땅·찻길 재질에 구조물 땅 열기 적용 (onBeforeCompile 이어 붙임). 열기가 없으면(uSCutBox.z = 0) 아무 화소도 안 바뀜 */
export function applyStructCut<T extends THREE.Material>(m: T): T {
  if (m.userData.structCut) return m;
  m.userData.structCut = true;
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uSCutTex = CU.uSCutTex; sh.uniforms.uSCutBox = CU.uSCutBox;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSCutXZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vSCutXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vSCutXZ;
uniform sampler2D uSCutTex;
uniform vec4 uSCutBox;`)
      .replace('void main() {', `void main() {
  if (uSCutBox.z > 0.0) {
    vec2 scuv = ((vSCutXZ - uSCutBox.xy) / ${CUT_RES.toFixed(2)} + 0.5) / uSCutBox.zw;
    if (scuv.x > 0.0 && scuv.y > 0.0 && scuv.x < 1.0 && scuv.y < 1.0 && texture2D(uSCutTex, scuv).r > 0.5) discard;
  }`);
  };
  m.customProgramCacheKey = () => `${key.call(m)}|scut`;
  tagMod(m, 'structCut', { tex: CU.uSCutTex, box: CU.uSCutBox, res: CUT_RES });
  return m;
}
