/**
 * 실사 나무 (CC0 스캔급 모형, Poly Haven): 가까이는 줄인 메시(LOD), 멀리는 미리 구운 임포스터(방위 16장 아틀라스).
 *  자산: public/plant-models/<asset>/ — tree.json + lod<k>.bin (scripts/seoul/tree-lod.mjs) + imp_c.png / imp_n.png (scripts/seoul/tree-bake.mjs)
 *  나무마다 사진에서 잰 꼭대기 높이 h·수관 폭 cw 로 크기를 맞춤 (가로 sxz = cw / 모형 수관 폭, 세로 sy = h / 모형 높이).
 *  TreeField 하나가 나무 여럿을 맡아, 카메라와의 거리로 메시 ↔ 임포스터를 바꿈 (onBeforeRender, 주 카메라만).
 */
import * as THREE from 'three';
import { defaultTier, initialQuality } from '../../render/photoreal/tiers';   // 부작용 없는 모듈 (렌더 세션 2026-12-10)

type PartMeta = { name: string; alpha: string; tex: { map?: string; normalMap?: string }; n: number; tris: number; pos: number; nor: number; uv: number; idx: number; idx32: boolean };
type LodMeta = { file: string; parts: PartMeta[]; tris: number };
export type TreeMeta = { asset: string; min: number[]; max: number[]; lods: LodMeta[]; bake?: LodMeta; leafTint?: number[]; barkShade?: number;
  crownBase?: number; imp?: { n: number; grid: number; side: number; y0: number; cell: number } };
export type TreeAsset = { meta: TreeMeta; height: number; crown: number; parts: { name: string; geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; leaves: boolean }[] };

const BASE = '/plant-models/';   // public/models/** 는 vite 감시 밖이라 새 파일이 안 보임
const texCache = new Map<string, THREE.Texture>();
function tex(url: string, srgb: boolean, coverage = false) {
  url = url.replace(/[^/]+\/\.\.\//g, '');   // 꼴 변형(<종>_vN)은 '../<종>/textures/…' 로 원래 종 재질을 같이 씀 → 한 장으로
  const key = url + (coverage ? '#cov' : ''); let t = texCache.get(key); if (t) return t;
  const tt = new THREE.TextureLoader().load(url, coverage ? (q) => coverageMips(q) : undefined); tt.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; tt.anisotropy = 4;
  texCache.set(key, tt); return tt;
}
/** 잎 알파 밉맵의 덮임 보존 (Castano 2010): 보통 밉은 알파를 평균내서 성긴 잎 카드(덮임 11–55 %)가 멀리서 alphaTest 0.5 아래로 녹아
 *  '잎 없는 겨울나무'처럼 비침 (2026-12-10 조정자 막음, p2 194/239 건너편 숲). 각 밉에서 알파 ≥ 0.5 비율이 원본과 같도록 알파를 키움. */
function coverageMips(t: THREE.Texture) {
  const img = t.image as HTMLImageElement; if (!img?.width || typeof document === 'undefined') return;
  const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const c0 = mk(img.width, img.height), x0 = c0.getContext('2d', { willReadFrequently: true })!; x0.drawImage(img, 0, 0);
  const a0 = x0.getImageData(0, 0, c0.width, c0.height).data; let n0 = 0; for (let i = 3; i < a0.length; i += 4) if (a0[i] >= 128) n0++;
  const cov = n0 / (c0.width * c0.height), mips: HTMLCanvasElement[] = [c0]; let src = c0, w = c0.width, h = c0.height;
  while (w > 1 || h > 1) {
    w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
    const raw = mk(w, h), xr = raw.getContext('2d', { willReadFrequently: true })!; xr.imageSmoothingQuality = 'high'; xr.drawImage(src, 0, 0, w, h); src = raw;   // 다음 단은 손대지 않은 밉에서
    const id = xr.getImageData(0, 0, w, h), a = id.data, hist = new Uint32Array(256); for (let i = 3; i < a.length; i += 4) hist[a[i]]++;
    let want = Math.round(cov * w * h), thr = 255; for (let acc = 0; thr > 0; thr--) { acc += hist[thr]; if (acc >= want) break; }
    const s = Math.min(8, 128 / Math.max(1, thr)), out = mk(w, h), xo = out.getContext('2d')!;
    if (s > 1) for (let i = 3; i < a.length; i += 4) a[i] = Math.min(255, a[i] * s);
    xo.putImageData(id, 0, 0); mips.push(out);
  }
  t.mipmaps = mips as unknown as THREE.Texture['mipmaps']; t.generateMipmaps = false; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
}
const metaCache = new Map<string, Promise<TreeMeta>>();
export function treeMeta(asset: string) {
  let p = metaCache.get(asset);
  if (!p) {
    metaCache.set(asset, (p = fetch(`${BASE}${asset}/tree.json`).then((r) => r.json())));
    p.catch(() => window.setTimeout(() => metaCache.delete(asset), 30000)); // 실패는 잠깐만 기억
  }
  return p;
}
const assetCache = new Map<string, Promise<TreeAsset>>();
/**
 * ez-tree의 생성기는 가지 마디마다 v를 0↔1로 되돌린다. 저장된 배율(3~4)과
 * 끝 픽셀 고정이 겹쳐 나무껍질이 매끈한 띠가 됐다. 줄기에서 위로 이어지는
 * 길이와 가지의 수평 진행량을 함께 써서 CC0 색·법선을 같은 좌표에 감는다.
 * 실측 수고·수관폭·식재 위치는 보존한다. 스캔 모형의 원본 UV는 건드리지 않는다.
 */
function barkSurface(g: THREE.BufferGeometry, asset: string) {
  const base = asset.replace(/_v\d+$/, '');
  const lower = base === 'plane' || base === 'zelkova' ? .77 : base === 'zelkovaM' ? .84 : .94;
  const pitch = base === 'plane' || base === 'zelkovaM' ? 1.66 : base === 'pine' ? 1.06 : 1.34;
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = Math.hypot(x, z);
    const t = Math.atan2(z, x);
    if (y < 3.6 && d < 1.45) {
      // 굵은 원기둥처럼 보인 줄기 하단을 좁히되 지면에 닿는 부분은 완만하게 벌린다.
      const shaft = (1 - THREE.MathUtils.smoothstep(y, .9, 3.6)) * (1 - THREE.MathUtils.smoothstep(d, .55, 1.45));
      const root = Math.exp(-2.6 * y) * (.053 + .078 * Math.cos(4 * t + .5) + .045 * Math.sin(3 * t));
      const scale = 1 + shaft * (lower - 1 + root);
      p.setXYZ(i, x * scale, y, z * scale);
    }
    // 가로 이음은 원래의 0·1 두 정점을 유지. 같은 가지 내부의 v는 연속이다.
    const arc = Math.hypot(y, d * THREE.MathUtils.smoothstep(y, .8, 3.2));
    uv.setY(i, arc / pitch);
  }
}

/** 모형 한 LOD 읽기 (부분마다 geometry + 재질) */
export function loadTree(asset: string, lod: number | 'bake'): Promise<TreeAsset> {
  const key = `${asset}:${lod}`; let p = assetCache.get(key);
  if (p) return p;
  p = (async () => {
    const meta = await treeMeta(asset), L = lod === 'bake' ? meta.bake! : meta.lods[Math.min(lod, meta.lods.length - 1)];
    const buf = await (await fetch(`${BASE}${asset}/${L.file}`)).arrayBuffer();
    const parts = L.parts.map((q) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, q.pos, q.n * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, q.nor, q.n * 3), 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf, q.uv, q.n * 2), 2));
      g.setIndex(new THREE.BufferAttribute(q.idx32 ? new Uint32Array(buf, q.idx, q.tris * 3) : new Uint16Array(buf, q.idx, q.tris * 3), 1));
      const leaves = q.alpha !== 'OPAQUE';
      const ezBark = !leaves && q.name === 'branches' && q.tex.map?.endsWith('/bark_diff.jpg');
      if (ezBark) barkSurface(g, asset);
      g.computeBoundingSphere(); g.computeBoundingBox(); g.userData.shared = true;   // 칸 내릴 때 버리지 않음 (seoulWorld)
      if (leaves) {   // 수관 속 가림 (임포스터 굽기와 같은 타원체 AO 0.42→1, 아래쪽 더 어둡게): 메시 잎에 이것 없으면 사진보다 2배 넘게 밝음 (2026-12-09 p25)
        const P = g.attributes.position as THREE.BufferAttribute, bb = g.boundingBox!, c = new THREE.Vector3(), hs = new THREE.Vector3(); bb.getCenter(c); bb.getSize(hs).multiplyScalar(0.5);
        const col = new Float32Array(P.count);
        for (let i = 0; i < P.count; i++) {
          const dx = (P.getX(i) - c.x) / hs.x, dy = (P.getY(i) - c.y) / hs.y, dz = (P.getZ(i) - c.z) / hs.z, r = Math.min(1, Math.hypot(dx, dy, dz));
          const ao = (0.42 + 0.58 * r * r) * (0.8 + 0.2 * Math.max(0, Math.min(1, (dy + 1) / 2)));
          col[i] = ao;
        }
        g.setAttribute('treeAO', new THREE.BufferAttribute(col, 1));   // 렌더 세션: 간접광 가림 — 이중으로 가리지 말 것
        g.userData.crownC = c.clone(); g.userData.crownH = hs.clone();
      }
      const mat = new THREE.MeshStandardMaterial({ roughness: leaves ? 0.75 : 0.9, metalness: 0, side: THREE.DoubleSide,
        map: q.tex.map ? tex(`${BASE}${asset}/${q.tex.map}`, true, leaves) : null,
        normalMap: q.tex.normalMap ? tex(`${BASE}${asset}/${q.tex.normalMap}`, false) : null,
        alphaTest: leaves ? 0.5 : 0, alphaToCoverage: leaves });
      if (ezBark) for (const t of [mat.map, mat.normalMap]) {
        if (t && t.wrapT !== THREE.RepeatWrapping) {
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          if (t.image) t.needsUpdate = true;
        }
      }
      if (leaves) { mat.userData.leaf = true; mat.userData.crownC = g.userData.crownC; mat.userData.crownH = g.userData.crownH; mat.customProgramCacheKey = () => `leafDir${SUN_DIR_SHADOW}`; treeAoHook(mat, 'attr'); }
      if (leaves && meta.leafTint) mat.color.setRGB(meta.leafTint[0], meta.leafTint[1], meta.leafTint[2]);
      return { name: q.name, geo: g, mat, leaves };
    });
    // 줄기·가지도 수관 가림 (2026-12-10 조정자: 꽉 찬 수관 아래 줄기는 짙고 거의 안 보임 = 하늘이 가려진 것 → AO, 알베도 아님)
    //  잎 범위 가운데 축에서의 수평 거리 rh (잎 범위 반폭으로 나눔): 축 0.32 → 수관 바깥 1, 수관 위로 나온 끝은 1
    const lf = parts.find((q) => q.leaves);
    if (lf) {
      const bb = lf.geo.boundingBox!, c = new THREE.Vector3(), hs = new THREE.Vector3(); bb.getCenter(c); bb.getSize(hs).multiplyScalar(0.5);
      for (const q of parts) {
        if (q.leaves) continue;
        const P = q.geo.attributes.position as THREE.BufferAttribute, col = new Float32Array(P.count);
        for (let i = 0; i < P.count; i++) {
          const rh = Math.min(1, Math.hypot((P.getX(i) - c.x) / hs.x, (P.getZ(i) - c.z) / hs.z)), above = P.getY(i) > bb.max.y - 0.3 * hs.y ? 1 : 0;
          col[i] = above ? 1 : 0.32 + 0.68 * rh * rh;
        }
        q.geo.setAttribute('treeAO', new THREE.BufferAttribute(col, 1)); q.mat.userData.crownC = c.clone(); q.mat.userData.crownH = hs.clone(); q.mat.customProgramCacheKey = () => `barkDir${SUN_DIR_SHADOW}`; treeAoHook(q.mat, 'attr');
      }
    }
    const height = meta.max[1] - meta.min[1];
    return { meta, height, crown: crownOf(meta), parts };
  })();
  assetCache.set(key, p); return p;
}
/** 모형 수관 폭 (x·z 범위 평균) */
export function crownOf(meta: TreeMeta) { return ((meta.max[0] - meta.min[0]) + (meta.max[2] - meta.min[2])) / 2; }

// ── 임포스터: 방위 n 장 (grid × grid 아틀라스), 칸마다 정사각 side m (밑변 y0) ──
const IMP_VERT = /* glsl */ `
  // 나무 자리·크기·방향은 instanceMatrix 에서
  vec3 io = instanceMatrix[3].xyz;
  vec3 c0 = instanceMatrix[0].xyz, c1 = instanceMatrix[1].xyz, c2 = instanceMatrix[2].xyz;
  float sxz = length(c0), sy = length(c1);
  vec3 wo = (modelMatrix * vec4(io, 1.0)).xyz;
  vec3 dw = cameraPosition - wo; dw.y = 0.0; dw = length(dw) > 1e-4 ? normalize(dw) : vec3(0.0, 0.0, 1.0);
  // 나무 자기 좌표에서 본 방위 → 칸
  vec3 lx = c0 / sxz, lz = c2 / length(c2);
  float az = atan(dot(lx, dw), dot(lz, dw));
  float fi = mod(floor(az / (6.2831853 / IMP_N) + 0.5), IMP_N);
  vec2 cellUv = vec2(mod(fi, IMP_GRID), floor(fi / IMP_GRID));
  vec2 iuv = (uv + cellUv) / IMP_GRID;
  // 위에서 보아도 수관이 선이 되지 않도록 관측 각도에 따른 타원체의 투영 폭을 쓴다.
  // 축 높이는 원래 측정값을 유지하고, 수관 중심에 대해 앞뒤로만 기울인다.
  vec3 rgt = vec3(dw.z, 0.0, -dw.x);
  float yTree = (position.y * IMP_SIDE + IMP_Y0) * sy;
  float trunkH = IMP_BASE * sy;
  float crownH = max(0.01, (IMP_HEIGHT - IMP_BASE) * sy);
  float crownW = IMP_WIDTH * sxz;
  float centerH = trunkH + 0.5 * crownH;
  vec3 towardCam = cameraPosition - wo - vec3(0.0, centerH, 0.0);
  float elevation = max(0.0, towardCam.y) / max(0.01, length(towardCam));
  float vertical = crownH * sqrt(max(0.0, 1.0 - elevation * elevation));
  float projected = length(vec2(vertical, crownW * elevation));
  float reach = crownW * crownW * elevation / max(0.01, projected + vertical);
  float tilt = reach * smoothstep(0.12, 0.65, elevation) / crownH;
  float shift = (yTree - centerH) * tilt * step(0.001, yTree);
  vec3 wp = wo + rgt * (position.x * IMP_SIDE * sxz) + vec3(0.0, yTree, 0.0) - dw * shift;
  dw = normalize(dw + vec3(0.0, tilt, 0.0));
`;
/** 수관 AO (잎 사이 빠진 잎들의 가림) — 간접광(indirectDiffuse/Specular)에만 곱함, 햇빛(직접광)은 그대로.
 *  메시 잎: 정점 속성 treeAO (float). 임포스터: imp_n.png 알파. 렌더 세션 훅·볼륨은 이것을 또 곱하지 말 것. */
/** 해 쪽 수관 가림 (Beer–Lambert, 2026-12-10 조정자 te05/te10: 수관 과밝음 = 직사광 + 잎 항): 잎에서 해 쪽으로 수관 타원체를 빠져나갈 때까지의 길이 L (정규화: 반지름 1, 지름 2),
 *  햇빛 = exp(-SUN_K·L) — K 1.5 면 지름을 가로지를 때 5 %. 계산은 정점마다 (조각마다는 exp 하나), 수관 정보(crownC/H)가 있는 메시 나무만; 임포스터·생울타리는 옛 등방 sunVis */
export const SUN_DIR_SHADOW = true; export const SUN_K = 1.5;
export function treeAoHook(mat: THREE.MeshStandardMaterial, src: 'attr' | 'imp') {
  mat.onBeforeCompile = (s) => {
    const cr = mat.userData.crownC as THREE.Vector3 | undefined, ch = mat.userData.crownH as THREE.Vector3 | undefined, dir = src === 'attr' && !!cr && !!ch && SUN_DIR_SHADOW;
    if (src === 'attr') s.vertexShader = 'attribute float treeAO;\nvarying float vTreeAO;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTreeAO = treeAO;');
    if (dir) {
      s.uniforms.uCrownC = { value: cr }; s.uniforms.uCrownH = { value: ch };
      s.vertexShader = 'uniform vec3 uCrownC; uniform vec3 uCrownH; varying float vSunPath;\n#if NUM_DIR_LIGHTS > 0\nstruct DirectionalLight { vec3 direction; vec3 color; };\nuniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];\n#endif\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
 vSunPath = 0.0;
#if NUM_DIR_LIGHTS > 0
 { mat3 tm = mat3(modelViewMatrix);
 #ifdef USE_INSTANCING
   tm = tm * mat3(instanceMatrix);
 #endif
   vec3 d = (inverse(tm) * directionalLights[0].direction) / uCrownH, q = (position - uCrownC) / uCrownH;
   float a = dot(d, d), b = 2.0 * dot(q, d), c = dot(q, q) - 1.0, D = b * b - 4.0 * a * c;
   vSunPath = (c < 0.0 && D > 0.0) ? ((-b + sqrt(D)) / (2.0 * a)) * sqrt(a) : 0.0; }
#endif`);
    }
    s.fragmentShader = (dir ? `#define SUN_K ${SUN_K.toFixed(2)}\nvarying float vSunPath;\n` : '') + (src === 'attr' ? 'varying float vTreeAO;\n' : '') + s.fragmentShader.replace('#include <aomap_fragment>',
      `#include <aomap_fragment>\n { float tAO = ${src === 'attr' ? 'vTreeAO' : 'texture2D(normalMap, vNormalMapUv).a'}; reflectedLight.indirectDiffuse *= tAO; reflectedLight.indirectSpecular *= tAO;
 float sunVis = ${dir ? 'max(0.04, exp(-SUN_K * vSunPath))' : '0.15 + 0.85 * pow(clamp((tAO - 0.42) / 0.58, 0.0, 1.0), 1.5)'}; reflectedLight.directDiffuse *= sunVis; reflectedLight.directSpecular *= sunVis; }`);   // 2026-12-10 조정자 막음: 수관 속 잎은 햇빛도 가려짐 (같은 수관 모형의 해 보임 항, 바깥 껍질 1)
    // 잎 투과 (역광): 얇은 잎은 반사만큼 가까이 빛을 지나보냄 (투과/반사 ≈ 0.6) — 해가 잎 뒤면 잎 색으로 빛남 (사진 25번 194°: 역광 어린 칠엽수가 밝음).
    //  lights_fragment_end 에 더하면 뒤의 aomap_fragment 에서 같은 sunVis 로 수관 속은 가려짐
    if (mat.userData.leaf) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
 { float tSh = 1.0;   /* 해(첫 방향광) 그림자: 그늘 속 잎은 투과도 없음 (2026-12-10 조정자) */
 #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
   DirectionalLightShadow tDs = directionalLightShadows[ 0 ];
   tSh = receiveShadow ? getShadow( directionalShadowMap[ 0 ], tDs.shadowMapSize, tDs.shadowIntensity, tDs.shadowBias, tDs.shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
 #endif
   float bt = max(0.0, -dot(normal, directionalLights[0].direction)); reflectedLight.directDiffuse += 0.6 * bt * tSh * directionalLights[0].color * diffuseColor.rgb * RECIPROCAL_PI; }
#endif`);
  };
  mat.userData.treeAO = src;
}
function crownBase(meta: TreeMeta) { return meta.crownBase ?? .24 * (meta.max[1] - meta.min[1]); }
const impostors = new Map<string, { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial }>();
export function impostorMaterial(asset: string, m: NonNullable<TreeMeta['imp']>, meta: TreeMeta) {
  // 위치·크기는 인스턴스 속성에만 있다. 같은 꼴은 모든 청크에서 재질도 공유한다.
  const cached = impostors.get(asset);
  if (cached) return cached;
  const defs = (s: THREE.WebGLProgramParametersWithUniforms) => {
    s.vertexShader = `#define IMP_HEIGHT ${(meta.max[1] - meta.min[1]).toFixed(4)}\n#define IMP_WIDTH ${crownOf(meta).toFixed(4)}\n#define IMP_BASE ${crownBase(meta).toFixed(4)}\n` + s.vertexShader;
    s.vertexShader = `#define IMP_N ${m.n.toFixed(1)}\n#define IMP_GRID ${m.grid.toFixed(1)}\n#define IMP_SIDE ${m.side.toFixed(4)}\n#define IMP_Y0 ${m.y0.toFixed(4)}\n` + s.vertexShader;
  };
  const mat = new THREE.MeshStandardMaterial({ map: tex(`${BASE}${asset}/imp_c.png`, true, true), normalMap: tex(`${BASE}${asset}/imp_n.png`, false),
    alphaTest: 0.5, alphaToCoverage: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.6 });
  // 판 한 장이라 수관 속 그늘(자기 그림자)이 없음 → 메시보다 밝아 보임 (사진 1번 194°): 색을 낮추고 구운 법선을 누그러뜨림
  mat.normalScale.set(0.55, 0.55);   // 사진 1번 239°: 건너편 나무 평균 RGB 사진 65/74/52 ↔ 지도 145/154/110 (색 0.72 일 때) → 맞춰 낮춤
  mat.userData.leaf = true; treeAoHook(mat, 'imp');
  const aoCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    aoCompile(s, r); defs(s);
    s.vertexShader = s.vertexShader
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>\n${IMP_VERT}\n transformedNormal = normalize(mat3(viewMatrix) * dw);`)
      .replace('#include <project_vertex>', `vec4 mvPosition = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mvPosition;
#ifdef USE_MAP
 vMapUv = iuv;
#endif
#ifdef USE_NORMALMAP
 vNormalMapUv = iuv;
#endif`)
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(wp, 1.0);');
  };
  mat.customProgramCacheKey = () => `imp:${asset}`;
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: mat.map, alphaTest: 0.5 });
  depth.onBeforeCompile = (s) => {
    defs(s);
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>', `${IMP_VERT}
vec4 mvPosition = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mvPosition;
#ifdef USE_MAP
 vMapUv = iuv;
#endif`);
  };
  depth.customProgramCacheKey = () => `impd:${asset}`;
  impostors.set(asset, { mat, depth });
  return { mat, depth };
}
const quads = new Map<string, THREE.PlaneGeometry>();
function impQuad(meta: TreeMeta) {
  let q = quads.get(meta.asset);
  if (q) return q;
  const m = meta.imp!, base = Math.max(.01, (crownBase(meta) - m.y0) / m.side);
  // 축과 수관 사이의 가로선 하나만 더 둔다. 수관이 기울어도 뿌리 위치는 변하지 않는다.
  q = new THREE.PlaneGeometry(1, 1, 1, 2);
  q.translate(0, .5, 0);
  for (const v of [2, 3]) {
    q.attributes.position.setY(v, base);
    q.attributes.uv.setY(v, base);
  }
  q.userData.shared = true;
  quads.set(meta.asset, q);
  return q;
}

/** trees.ts 모양 번호 → 수종 꼴 자산 (4·8 소나무 → pine) (public/plant-models/<자산>, scripts/seoul/tree-gen.mjs). 꽃나무(이팝·벚 …)는 둥근 돔이라 칠엽 꼴 */
/** 가로수 수관 폭 / 높이 (서울 가로수: 가지치기한 젊은 나무 — 자료 나무 폭에 씀, 잰 폭 없을 때) */
export const STREET_CROWN: Record<string, number> = { zelkova: 0.75, ginkgo: 0.4, plane: 0.7, chestnut: 0.55, pine: 0.6, metasequoia: 0.3 };
export function speciesAsset(kind: number) { return kind === 5 ? 'metasequoia' : kind === 4 || kind === 8 ? 'pine' : kind === 1 ? 'ginkgo' : kind === 2 ? 'plane' : kind === 6 || kind === 7 ? 'chestnut' : 'zelkova'; }
/** 나무마다 다른 꼴 (2026-12-10 조정자: 강남대로에 같은 나무 되풀이 금지): 같은 종 설정, ez-tree 씨앗만 다른 <종>_v1, _v2 (scripts/seoul/tree-gen.mjs --var N).
 *  자리(x, z)로 정해서 늘 같은 나무가 같은 꼴. 폰 단계는 기본 꼴 하나만 (메모리·그리기 수 — 빼는 기능 목록). */
export const FORM_VARIANTS: Record<string, number> = { zelkova: 3, zelkovaM: 3, ginkgo: 3, plane: 3, chestnut: 3 };   // zelkovaM = 느티나무 성목 (둥근 닫힌 돔, 낮은 수관 아래) — spec 의 asset: 'zelkovaM'
export function formAsset(base: string, x: number, z: number) {
  const n = FORM_VARIANTS[base]; if (!n || !initialQuality().treeVariants) return base;   /* 꼴 변형은 품질 사다리가 정함 (5단 = 폰 시작부터 끔), 지을 때 한 번 읽음 */
  const k = Math.floor(Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453)) % n;
  return k ? `${base}_v${k}` : base;
}
export type FieldTree = { x: number; y: number; z: number; h: number; cw: number; ry: number };
export type TreeTier = { lod: number; r: number; max: number };
/**
 * 나무 무리 (한 자산): 가까운 단계(tiers: 반경 r 안, 가까운 순 max 그루까지 LOD lod 메시)부터 채우고 나머지는 임포스터.
 *  반환 Group 을 장면에 넣으면 됨 (읽기는 비동기). 모바일 등급은 tiers 를 줄여 넘김.
 */
export function treeField(asset: string, trees: FieldTree[], opt: { tiers?: TreeTier[]; shadow?: boolean } = {}) {
  const group = new THREE.Group(); group.name = `trees:${asset}`;
  if (!trees.length) return group;
  group.userData.fieldTrees = trees;   // render-gi: 수관 복셀화가 읽음 (자료 참조, 복사 없음)
  // 폰 등급 (렌더 세션 제약 2026-12-09): 메시는 lod1 로 25 m 안 8 그루만, 임포스터 그림자 끔
  const PHONE = defaultTier() === 'phone';
  const TIERS0 = PHONE ? [{ lod: 1, r: 25, max: 8 }] : opt.tiers ?? [{ lod: 0, r: 30, max: 12 }, { lod: 1, r: 60, max: 30 }];
  // 꼴 변형(<종>_vN)은 종마다 무리가 셋으로 나뉨 → 가까운 메시 상한을 변형 수로 나눔 (그루 수 예산은 종 하나일 때와 같게). 성목(zelkovaM, lod0 18.7만 삼각형)은 lod0 를 또 반으로
  const base = asset.replace(/_v\d+$/, ''), nv = initialQuality().treeVariants ? FORM_VARIANTS[base] ?? 1 : 1;   /* 꼴 변형 끈 단계는 기본 꼴 하나 (formAsset 과 같은 판단) */
  const TIERS = TIERS0.map((t) => ({ ...t, max: Math.max(1, Math.ceil(t.max / nv / (t.lod === 0 && base === 'zelkovaM' ? 2 : 1))) }));   // 가까운 12 그루 lod0, 60 m 안 30 그루 lod1, 나머지 임포스터
  (async () => {
    const meta = await treeMeta(asset);
    const As = await Promise.all(TIERS.map((t) => loadTree(asset, t.lod)));
    const H0 = As[0].height, C0 = As[0].crown;
    { const lg = As[0].parts.find((p) => p.geo.userData.crownC)?.geo.userData; if (lg) group.userData.crownBox = { cy: lg.crownC.y, hy: lg.crownH.y, hx: (lg.crownH.x + lg.crownH.z) / 2, H0, C0 }; }   // render-gi: 수관 상자
    const mtx = trees.map((t) => { const sy = t.h / H0, sxz = t.cw / C0; return new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.ry), new THREE.Vector3(sxz, sy, sxz)); });
    const tiers = As.map((A, ti) => A.parts.map((p) => { const im = new THREE.InstancedMesh(p.geo, p.mat, Math.min(trees.length, TIERS[ti].max)); im.count = 0; im.castShadow = opt.shadow ?? true; im.receiveShadow = true; im.frustumCulled = false; im.name = `tree${ti}:${p.name}`; return im; }));
    let far: THREE.InstancedMesh | null = null;
    if (meta.imp) {
      const { mat, depth } = impostorMaterial(asset, meta.imp, meta);
      far = new THREE.InstancedMesh(impQuad(meta), mat, trees.length); far.customDepthMaterial = depth; far.count = 0;
      far.castShadow = !PHONE && (opt.shadow ?? true); far.receiveShadow = true; far.frustumCulled = false; far.name = 'treeImpostor';
    }
    // 그리는 인스턴스만 앞으로 모음 (크기 0 행렬도 정점 처리는 다 함 — 숲 7천 그루면 프레임당 수억 삼각형)
    const d2 = new Float32Array(trees.length), order = trees.map((_, k) => k);
    const apply = (cam: THREE.Vector3) => {
      trees.forEach((t, k) => { d2[k] = (t.x - cam.x) ** 2 + (t.z - cam.z) ** 2; });
      order.sort((a, b) => d2[a] - d2[b]);
      const used = new Uint8Array(trees.length); let o = 0;
      TIERS.forEach((T, ti) => {
        let n = 0;
        while (o < order.length && n < T.max && (!far || d2[order[o]] < T.r * T.r)) { const k = order[o++]; used[k] = 1; for (const im of tiers[ti]) im.setMatrixAt(n, mtx[k]); n++; }
        for (const im of tiers[ti]) { im.count = n; im.instanceMatrix.needsUpdate = true; }
      });
      if (far) { let i = 0; trees.forEach((_, k) => { if (!used[k]) far!.setMatrixAt(i++, mtx[k]); }); far.count = i; far.instanceMatrix.needsUpdate = true; }
    };
    const last = new THREE.Vector3(1e9, 0, 0);
    apply(new THREE.Vector3(1e9, 0, 1e9));
    const hook = (_r: THREE.WebGLRenderer, _s: THREE.Scene, cam: THREE.Camera) => {
      if (!(cam as THREE.PerspectiveCamera).isPerspectiveCamera) return;
      const p = (cam as THREE.PerspectiveCamera).getWorldPosition(new THREE.Vector3()).applyMatrix4(new THREE.Matrix4().copy(group.matrixWorld).invert());
      if (p.distanceToSquared(last) < 4) return; last.copy(p); apply(p);
    };
    const driver = far ?? tiers[0][0];
    driver.onBeforeRender = hook as typeof driver.onBeforeRender;
    for (const t of tiers) for (const im of t) group.add(im);
    if (far) group.add(far);
  })().catch((e) => console.warn('treeField', asset, e));
  return group;
}
