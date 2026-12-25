// 복제 구역 가게 간판 (패러디): public/replica/yangjae.signs.json + 아틀라스 (scripts/seoul/bld/signs/draw.py) + 입체 글자 glb (Blender)
//  ?signs=1 로 켬 (기본은 꺼짐 = 지금 지도 그대로). 적용 = SIGNS_DEFAULT 를 true 로 (한 줄) — 그때 건물 spec 의 예전 signs 는 지움.
//  건물마다: 평판·라이트박스·돌출·창 그림 = 아틀라스 한 장당 한 메시 (합침), 입체 글자 = glb 를 재질별로 합친 메시.
//  자리 = 예전 SignSpec 과 같은 뜻 (덩어리 mass 의 면 중 face 방위에 가장 가까운 면, 밖에서 볼 때 왼→오 비율 s, 바닥에서 y).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const SIGNS_DEFAULT = false;
export const SIGNS_ON = (() => { try { const q = new URLSearchParams(location.search).get('signs'); return q === null ? SIGNS_DEFAULT : q !== '0'; } catch { return SIGNS_DEFAULT; } })();
const SPEC_URL = '/replica/yangjae.signs.json';

export interface SignFace { a: number[]; L: number; dx: number; dz: number; nx: number; nz: number; bearing: number }
interface SignRec {
  id: string; b: string; face: number; faceI?: number; mass?: number; s: number; y: number; w: number; h: number;
  /** panel 평판 / box 라이트박스(두께 d) / channel 벽에 글자 (입체는 model) / blade 돌출 (w = 벽에서 나온 길이) / window 유리 그림 / banner 현수막 / canopy 기울어진 차양 글자 */
  kind: string;
  lit?: number | string; d?: number; out?: number; tilt?: number;
  /** [page, u0, v0, u1, v1] (v 는 위→아래) */ uv?: number[];
  sides?: string; model?: string; text?: string;
}
interface SignSpecFile { pages: string[]; models: Record<string, string>; signs: SignRec[] }

let specP: Promise<SignSpecFile | null> | null = null;
const loadSpec = () => (specP ??= fetch(SPEC_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null));
if (SIGNS_ON) loadSpec();

/** 낮에도 켜진 간판의 빛 (lit 1 = 안에서 켜진 라이트박스). 밤 장면은 setSignGlow 로 올림 */
const glow = { value: 0.35 };
export function setSignGlow(v: number) { glow.value = v; }

const pageMats = new Map<number, THREE.MeshStandardMaterial>();
const texLoader = new THREE.TextureLoader();
function pageMat(spec: SignSpecFile, page: number) {
  let m = pageMats.get(page);
  if (m) return m;
  const t = texLoader.load(spec.pages[page]);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false;
  m = new THREE.MeshStandardMaterial({ map: t, vertexColors: true, alphaTest: 0.5, roughness: 0.45, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSignGlow = glow;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLit;\nvarying float vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = aLit;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSignGlow;\nvarying float vLit;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vLit * uSignGlow;');
  };
  m.customProgramCacheKey = () => 'replica-sign';
  m.userData.shared = true;
  pageMats.set(page, m);
  return m;
}

/** 쌓는 그릇: 평판 사각형 (앞면 = 아틀라스, 옆면 = 아틀라스 모서리의 흰 칸 × 정점색) */
class Quads {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; lit: number[] = []; idx: number[] = [];
  quad(p: number[][], n: number[], uv: number[][], c: THREE.Color, lit: number) {
    const o = this.pos.length / 3;
    for (let i = 0; i < 4; i++) { this.pos.push(...p[i]); this.nor.push(...n); this.uv.push(...uv[i]); this.col.push(c.r, c.g, c.b); this.lit.push(lit); }
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aLit', new THREE.Float32BufferAttribute(this.lit, 1));
    g.setIndex(this.idx);
    return g;
  }
}
const WHITE_UV = [[0.0005, 0.0005], [0.0005, 0.0005], [0.0005, 0.0005], [0.0005, 0.0005]];   // 아틀라스 (0,0) 흰 칸 (draw.py 가 둠)
const litOf = (s: SignRec) => (typeof s.lit === 'number' ? s.lit : s.lit === 'internal' || s.lit === 'front' ? 1 : s.lit === 'halo' ? 0.6 : 0);

/** 상자 (가로 축 ux, 세로 y, 앞 nn; 원점 = 앞면 왼쪽 아래) — 앞면만 아틀라스 */
function addBox(q: Quads, o: number[], ux: number[], nn: number[], W: number, H: number, D: number, front: number[][] | null, back: number[][] | null, side: THREE.Color, lit: number) {
  const P = (u: number, v: number, w: number) => [o[0] + ux[0] * u - nn[0] * w, o[1] + v, o[2] + ux[2] * u - nn[2] * w];
  const white = new THREE.Color(1, 1, 1);
  if (front) q.quad([P(0, 0, 0), P(W, 0, 0), P(W, H, 0), P(0, H, 0)], nn, front, white, lit);
  if (D <= 0) return;
  const bn = [-nn[0], 0, -nn[2]];
  if (back) q.quad([P(W, 0, D), P(0, 0, D), P(0, H, D), P(W, H, D)], bn, back, white, lit);
  q.quad([P(0, H, 0), P(W, H, 0), P(W, H, D), P(0, H, D)], [0, 1, 0], WHITE_UV, side, 0);
  q.quad([P(0, 0, D), P(W, 0, D), P(W, 0, 0), P(0, 0, 0)], [0, -1, 0], WHITE_UV, side, 0);
  q.quad([P(0, 0, D), P(0, 0, 0), P(0, H, 0), P(0, H, D)], [-ux[0], 0, -ux[2]], WHITE_UV, side, 0);
  q.quad([P(W, 0, 0), P(W, 0, D), P(W, H, D), P(W, H, 0)], [ux[0], 0, ux[2]], WHITE_UV, side, 0);
}
const uvRect = (r: number[], flip = false) => {
  const [, u0, v0, u1, v1] = r;
  return flip ? [[u1, v1], [u0, v1], [u0, v0], [u1, v0]] : [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
};

const gltf = new GLTFLoader();
const modelCache = new Map<string, Promise<THREE.Group>>();
const loadModel = (url: string) => { let p = modelCache.get(url); if (!p) { p = gltf.loadAsync(url).then((g) => g.scene); modelCache.set(url, p); } return p; };
const modelMats = new Map<string, THREE.MeshStandardMaterial>();
function modelMat(src: THREE.MeshStandardMaterial) {
  const k = `${src.name}|${src.color.getHexString()}|${src.emissive.getHexString()}`;
  let m = modelMats.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: src.color, roughness: src.roughness, metalness: src.metalness, emissive: src.emissive, emissiveIntensity: 1, vertexColors: !!src.vertexColors });
    m.userData.shared = true; modelMats.set(k, m);
  }
  return m;
}

/**
 * 건물 하나의 패러디 간판 (비동기로 채워지는 Group).
 * pick(mass, face) = 그 건물 덩어리 면 고르기 (replicaBuildings 의 면과 같음), base = 바닥 y.
 * old = 예전 간판들: 이 건물에 새 간판이 있으면 숨김 (적용 때 spec 에서 지움).
 */
export function replicaSignsObject(bid: string, pick: (mass: number, face: number, faceI?: number) => SignFace | null, base: number, old: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group(); g.name = `replica-signs:${bid}`;
  const oldG = new THREE.Group(); oldG.name = `replica-signs-old:${bid}`;
  for (const o of old) oldG.add(o);
  g.add(oldG);
  if (!SIGNS_ON) return g;
  loadSpec().then(async (spec: SignSpecFile | null) => {
    if (!spec) return;
    const mine = spec.signs.filter((s) => s.b === bid);
    if (!mine.length) return;
    oldG.visible = false;
    const byPage = new Map<number, Quads>();
    const Q = (p: number) => { let q = byPage.get(p); if (!q) { q = new Quads(); byPage.set(p, q); } return q; };
    const models: Promise<THREE.Object3D | null>[] = [];
    for (const s of mine) {
      const f = pick(s.mass ?? 0, s.face, s.faceI);
      if (!f) continue;
      const u = s.s * f.L, lit = litOf(s);
      const ux = [f.dx, 0, f.dz], nn = [f.nx, 0, f.nz];
      const side = new THREE.Color(s.sides ?? '#d8d8d8');
      const at = (off: number, du: number) => [f.a[0] + f.dx * (u + du) + f.nx * off, base + s.y, f.a[1] + f.dz * (u + du) + f.nz * off];
      if (s.model) {
        // 입체 글자: glb 안 노드 (이름 = 간판 id), 원점 = 간판 앞면 왼쪽 아래 벽 위, +x = 면 오른쪽, +y 위, +z 밖
        const [url, node] = s.model.split('#');
        models.push(loadModel(url).then((sc) => {
          const n = sc.getObjectByName(node ?? s.id); if (!n) return null;
          const c = n.clone(true); c.position.set(0, 0, 0); c.rotation.set(0, 0, 0);
          const o = at(s.out ?? 0, -s.w / 2);
          const holder = new THREE.Group(); holder.add(c);
          holder.position.set(o[0], o[1], o[2]);
          holder.rotation.y = Math.atan2(f.nx, f.nz);
          return holder;
        }).catch(() => null));
        continue;
      }
      if (!s.uv) continue;
      const q = Q(s.uv[0]);
      if (s.kind === 'blade') {
        // 돌출 간판: 벽에서 직각, 판 면이 면의 가로 방향을 봄. w = 벽에서 나온 길이
        const out = s.out ?? 0.25, T = s.d ?? 0.2;
        const o = [f.a[0] + f.dx * (u - T / 2) + f.nx * out, base + s.y, f.a[1] + f.dz * (u - T / 2) + f.nz * out];
        // 앞면(면 오른쪽 방향을 봄) 원점: 벽쪽 아래 끝
        addBox(q, [o[0] + f.dx * T, o[1], o[2] + f.dz * T], nn, ux, s.w, s.h, T, uvRect(s.uv), uvRect(s.uv, true), side, lit);
        continue;
      }
      const flat = s.kind === 'channel' || s.kind === 'window' || s.kind === 'banner' || s.kind === 'panel';
      const D = flat ? 0 : s.d ?? 0.15;
      const off = (s.out ?? 0) + D + (s.kind === 'window' ? -0.02 : 0.015);
      const o = at(off, -s.w / 2);
      if (s.kind === 'canopy' && s.tilt) {
        // 기울어진 차양 앞면: 아래 끝이 벽에서 off, 위 끝이 벽 쪽으로 (tilt 도, 0 = 수직)
        const t = (s.tilt * Math.PI) / 180, hh = s.h * Math.cos(t), back = s.h * Math.sin(t);
        const P = (uu: number, top: boolean) => [o[0] + f.dx * uu - (top ? f.nx * back : 0), o[1] + (top ? hh : 0), o[2] + f.dz * uu - (top ? f.nz * back : 0)];
        const n = [f.nx * Math.cos(t), Math.sin(t), f.nz * Math.cos(t)];
        q.quad([P(0, false), P(s.w, false), P(s.w, true), P(0, true)], n, uvRect(s.uv), new THREE.Color(1, 1, 1), lit);
        continue;
      }
      addBox(q, o, ux, nn, s.w, s.h, D, uvRect(s.uv), null, side, lit);
    }
    for (const [page, q] of byPage) {
      const m = new THREE.Mesh(q.geo(), pageMat(spec, page));
      m.castShadow = true; m.receiveShadow = true; m.name = `signs:${bid}:p${page}`;
      g.add(m);
    }
    // 입체 글자: 재질별로 합쳐 건물당 몇 개의 메시로
    const done = (await Promise.all(models)).filter((x): x is THREE.Object3D => !!x);
    if (done.length) {
      const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
      for (const h of done) {
        h.updateMatrixWorld(true);
        h.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const mat = modelMat(m.material as THREE.MeshStandardMaterial);
          const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
          for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'color'].includes(k)) geo.deleteAttribute(k);
          if (!geo.getAttribute('color')) { const n = geo.getAttribute('position').count; geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3)); }
          const arr = byMat.get(mat) ?? []; arr.push(geo); byMat.set(mat, arr);
        });
      }
      for (const [mat, geos] of byMat) {
        const merged = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
        if (!merged) continue;
        const m = new THREE.Mesh(merged, mat); m.castShadow = true; m.receiveShadow = true; m.name = `signs3d:${bid}`;
        g.add(m);
      }
    }
  });
  return g;
}
