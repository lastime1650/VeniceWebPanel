// 데칼 (노면·벽의 얼룩·기름·타이어 자국·빗물 자국·균열·포트홀·패치·굴착 복구·가장자리 깨짐): 사진에 그 자리에 보일 때만 놓음
//  자리·크기·모양 = 자료 (사진 지점·방위에서 잰 값, 출처는 src 에). 무늬·색·요철 = Poly Haven(CC0) 텍스처의 자기 채널 (그린 텍스처 없음)
//  두 갈래:
//   곱하기 층 (stain oil tyre leak grime crack alligator): 아래 면의 빛 결과 × 어두움 — 바탕이 무엇이든 그만큼 어둡게
//   자기 재질 (patch trench pothole edge_break crack_sealed): 빛 받는 PBR 면 (diff·nor·rough), pothole 은 모양 깊이만큼 움푹 (bump)
//  모양: 사각(w,h,rot) | path (꺾은선: 균열·실링·가장자리 깨짐, width) | poly (다각형: 패치·굴착 복구)
//  쓰는 법:
//    const layer = new DecalLayer(); scene.add(layer.group);
//    layer.fromSpec([{ kind: 'crack', path: [[x,z],[x,z],…], width: 0.02, y, src: 'p23:149' }, { kind: 'patch', poly: [[x,z],…], y }], root)
//    layer.add(mesh, spec) — 이미 아는 면에 직접
import * as THREE from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';

export type DecalKind = 'stain' | 'oil' | 'tyre' | 'leak' | 'grime' | 'crack' | 'alligator'
  | 'patch' | 'trench' | 'pothole' | 'edge_break' | 'crack_sealed';
export interface DecalSpec {
  kind: DecalKind;
  /** 사각: 가운데 (path·poly 면 무시) */
  x?: number; z?: number;
  /** 면 높이 (지하차도 바닥·벽은 필수: 없으면 하늘에서 쏨) */
  y?: number;
  /** 사각 크기 (m): w = 면 위 가로(rot 방향), h = 세로 */
  w?: number; h?: number; rot?: number;
  /** 꺾은선 [x,z] (바닥) — 균열·실링·가장자리 깨짐 */
  path?: [number, number][];
  /** 다각형 [x,z] (바닥) — 패치·굴착 복구·포트홀 윤곽 */
  poly?: [number, number][];
  /** path 폭 (m): crack 0.01–0.04, crack_sealed 0.04–0.12, edge_break 0.3–1 */
  width?: number;
  /** 바깥 법선 (벽: 필수). 기본 위 */
  normal?: [number, number, number];
  depth?: number; strength?: number;
  /** 자기 재질 종류의 알베도 배수 (사진 패치 평균에 맞출 때) */
  tint?: [number, number, number];
  /** pothole 깊이 느낌 (기본 1) */
  dent?: number;
  src?: string;
}

const MUL = new Set<DecalKind>(['stain', 'oil', 'tyre', 'leak', 'grime', 'crack', 'alligator']);
const TEX: Record<DecalKind, { dir: string; tile: number }> = {
  stain: { dir: 'concrete_floor_worn_001', tile: 3 },     // 얼룩 (어두운 곳만)
  oil: { dir: 'concrete_floor_worn_001', tile: 2 },       // 기름: 어둡고 덜 거침
  tyre: { dir: 'aerial_asphalt_01', tile: 1 },            // 타이어 호 자국이 든 항공 아스팔트
  leak: { dir: 'leaking_012a', tile: 2 },                 // 벽 빗물 자국 (세로) — streaks.jpg
  grime: { dir: 'concrete_wall_003', tile: 3 },           // 벽 밑 때
  crack: { dir: 'aerial_asphalt_01', tile: 2 },           // 선 둘레 흔들림·잔금
  alligator: { dir: 'aerial_asphalt_01', tile: 3 },       // 거북등: 텍스처 자기 균열망 (high-pass)
  patch: { dir: 'asphalt_04', tile: 2 },                  // 덧씌운 아스팔트
  trench: { dir: 'asphalt_04', tile: 2 },                 // 굴착 복구 띠
  pothole: { dir: 'road_damaged', tile: 1.5 },            // 패인 속: 드러난 골재·흙
  edge_break: { dir: 'road_damaged', tile: 2 },           // 가장자리 부서짐
  crack_sealed: { dir: 'asphalt_04', tile: 4 },           // 실링: 검은 타르 띠 (무늬만)
};
const loader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();
function tex(dir: string, file: string, color: boolean) {
  const key = dir + '/' + file;
  let x = texCache.get(key);
  if (!x) { x = loader.load(`/textures/pbr/${key}`); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = 4; texCache.set(key, x); }
  return x;
}

// 모양 가림 (vDUv 0..1): uShape 0 = 둥근 사각, 1 = 선 (가로 u = 길이, 세로 v 가운데 선, 폭 uLine = 폭/h), 2 = 다각형 가림 텍스처
const SHAPE = `
varying vec2 vDUv;
uniform float uShape; uniform float uLine; uniform sampler2D uMask; uniform vec2 uDA; uniform sampler2D uDT;
float prNoise( vec2 uv ) { return dot( texture2D( uDT, uv * 0.37 + 0.31 ).rgb, vec3( 0.333 ) ); }
float prShape( vec2 uv, out float across ) {
  vec2 q = uv * 2.0 - 1.0; across = 0.0;
  if ( uShape < 0.5 ) {
    float n = prNoise( uv * uDA.x * vec2( uDA.y, 1.0 ) ) - 0.45;
    return 1.0 - smoothstep( 0.5, 1.0, max( abs( q.x ), abs( q.y ) ) * 0.6 + length( q ) * 0.4 + n * 0.35 );
  }
  if ( uShape < 1.5 ) {
    // 선: 가운데에서의 거리 (텍스처 낮은 주파수로 흔들림), 끝은 가늘어짐
    float wob = ( prNoise( vec2( uv.x * uDA.y * 0.5, 0.2 ) ) - 0.45 ) * 0.5;
    float d = abs( uv.y - 0.5 - wob * ( 0.5 - uLine ) );
    across = d / max( uLine * 0.5, 1e-4 );
    float taper = smoothstep( 0.0, 0.08, uv.x ) * smoothstep( 1.0, 0.92, uv.x );
    float fw = fwidth( uv.y ) * 0.75;
    float hw = uLine * 0.5 * mix( 0.6, 1.0, taper ) * ( 0.75 + prNoise( vec2( uv.x * uDA.y * 3.0, 0.7 ) ) * 0.5 );
    return ( 1.0 - smoothstep( hw - fw, hw + fw, d ) ) * smoothstep( 0.0, 0.02, uv.x ) * smoothstep( 1.0, 0.98, uv.x );
  }
  float m = texture2D( uMask, uv ).r;
  float n = prNoise( uv * uDA.x * vec2( uDA.y, 1.0 ) ) - 0.45;
  return smoothstep( 0.35, 0.65, m + n * 0.25 );
}`;

/** 곱하기 층 재질 */
function mulMaterial(kind: DecalKind, d: DecalSpec, shape: number, line: number, aspect: number, mask: THREE.Texture | null) {
  const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    blending: THREE.MultiplyBlending, premultipliedAlpha: true, fog: false, toneMapped: false });
  const t = TEX[kind];
  // [어두움, -, 무늬 세기, high-pass 균열망 쓰기]
  const P = { stain: [0.6, 0, 1.0, 0], oil: [0.35, 0, 1.2, 0], tyre: [0.5, 0, 1.4, 0], leak: [0.6, 0, 1.0, 0], grime: [0.6, 0, 0.8, 0], crack: [0.22, 0, 0, 0], alligator: [0.35, 0, 0, 1] }[kind as 'stain'] ?? [0.6, 0, 1, 0];
  const file = kind === 'leak' ? 'streaks.jpg' : 'diff.jpg';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uDT: { value: tex(t.dir, file, true) }, uDP: { value: new THREE.Vector4(...P) }, uDS: { value: d.strength ?? 1 }, uDA: { value: new THREE.Vector2(t.tile, aspect) },
      uShape: { value: shape }, uLine: { value: line }, uMask: { value: mask } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vDUv;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvDUv = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uDP; uniform float uDS;' + SHAPE)
      .replace('#include <map_fragment>', `
      float across; float shp = prShape( vDUv, across );
      vec2 tuv = vDUv * vec2( uDA.y, 1.0 ) * uDA.x;
      vec3 tc = texture2D( uDT, tuv ).rgb;
      float l = dot( tc, vec3( 0.333 ) );
      float pat = uDP.z > 0.0 ? clamp( ( 0.5 - l ) * 3.0 * uDP.z + 0.35, 0.0, 1.0 ) : 1.0;
      if ( uDP.w > 0.5 ) {   // 거북등: 텍스처 자기 균열망 = 흐린 것보다 어두운 가는 선
        float lb = dot( texture2D( uDT, tuv, 4.0 ).rgb, vec3( 0.333 ) );
        pat = smoothstep( 0.02, 0.09, lb - l );
      }
      float a = clamp( shp * pat * uDS, 0.0, 1.0 );
      vec3 tint = vec3( uDP.x ) * mix( vec3( 1.0 ), tc / max( 0.05, l ), 0.25 );
      diffuseColor = vec4( mix( vec3( 1.0 ), min( tint, vec3( 1.0 ) ), a ), 1.0 );
      `);
  };
  m.customProgramCacheKey = () => `decalMul|${kind}`;
  return m;
}

/** 자기 재질 (빛 받음): 텍스처 diff·nor·rough, 모양 가림으로 알파, pothole 은 모양 깊이 bump */
function litMaterial(kind: DecalKind, d: DecalSpec, shape: number, line: number, aspect: number, mask: THREE.Texture | null) {
  const t = TEX[kind];
  const base = { patch: [0.62, 0.95], trench: [0.55, 0.9], pothole: [0.75, 1.0], edge_break: [0.8, 1.0], crack_sealed: [0.12, 0.45] }[kind as 'patch'] ?? [1, 1];
  const tint = new THREE.Color(...(d.tint ?? [base[0], base[0], base[0]]));
  const m = new THREE.MeshStandardMaterial({ map: tex(t.dir, 'diff.jpg', true), normalMap: tex(t.dir, 'nor.jpg', false), roughnessMap: tex(t.dir, 'rough.jpg', false),
    color: tint, roughness: base[1], metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const dent = kind === 'pothole' ? (d.dent ?? 1) : kind === 'edge_break' ? 0.5 * (d.dent ?? 1) : 0;
  if (dent > 0) { m.bumpMap = tex(t.dir, 'disp.jpg', false); m.bumpScale = 1; }
  m.normalScale.set(kind === 'crack_sealed' ? 0.3 : 1, kind === 'crack_sealed' ? 0.3 : 1);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uDT: { value: m.map }, uDA: { value: new THREE.Vector2(t.tile, aspect) }, uShape: { value: shape }, uLine: { value: line }, uMask: { value: mask },
      uDent: { value: dent * 0.04 }, uDS: { value: d.strength ?? 1 } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vDUv;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvDUv = uv;');
    // 텍스처는 데칼 UV × 타일 (map·normal·rough 모두): 각 *_uv 를 다시 씀
    let fs = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDent; uniform float uDS;' + SHAPE);
    fs = fs.replace('#include <map_fragment>', `
      vec2 prT = vDUv * vec2( uDA.y, 1.0 ) * uDA.x;
      float across; float shp = prShape( vDUv, across );
      vec4 sampledDiffuseColor = texture2D( map, prT );
      diffuseColor *= sampledDiffuseColor;
      diffuseColor.a = clamp( shp * uDS, 0.0, 1.0 );`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness; roughnessFactor *= texture2D( roughnessMap, prT ).g;`)
      .replace('#include <normal_fragment_maps>', `
      #ifdef USE_NORMALMAP_TANGENTSPACE
        vec3 mapN = texture2D( normalMap, prT ).xyz * 2.0 - 1.0; mapN.xy *= normalScale;
        normal = normalize( tbn * mapN );
      #endif
      #ifdef USE_BUMPMAP
        normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
      #endif`);
    if (dent > 0) {
      // 높이 = 텍스처 요철 조금 − 모양 안쪽 깊이 (가장자리에서 가파르게): 모양 가림의 기울기가 움푹한 벽
      fs = fs.replace('#include <bumpmap_pars_fragment>', `
      uniform sampler2D bumpMap; uniform float bumpScale;
      float prH( vec2 uv ) { float ac; return texture2D( bumpMap, uv * vec2( uDA.y, 1.0 ) * uDA.x ).x * 0.004 - uDent * smoothstep( 0.0, 0.6, prShape( uv, ac ) ); }
      vec2 dHdxy_fwd() {
        vec2 dx = dFdx( vDUv ), dy = dFdy( vDUv ); float h0 = prH( vDUv );
        return vec2( prH( vDUv + dx ) - h0, prH( vDUv + dy ) - h0 ) * bumpScale * 60.0;
      }
      vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
        vec3 vSigmaX = dFdx( surf_pos.xyz ), vSigmaY = dFdy( surf_pos.xyz ), vN = surf_norm;
        vec3 R1 = cross( vSigmaY, vN ), R2 = cross( vN, vSigmaX );
        float fDet = dot( vSigmaX, R1 ) * faceDirection;
        vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
        return normalize( abs( fDet ) * surf_norm - vGrad );
      }`);
      // 움푹한 속: 빛 덜 받음 (벽이 가림) — 깊을수록 어둡게
      fs = fs.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n{ float ac; float sd = smoothstep( 0.2, 0.9, prShape( vDUv, ac ) ); reflectedLight.indirectDiffuse *= 1.0 - 0.35 * sd * min( 1.0, uDent * 25.0 ); }');
    }
    sh.fragmentShader = fs;
  };
  m.customProgramCacheKey = () => `decalLit|${kind}|${dent > 0}`;
  return m;
}

/** 다각형 → 가장 작은 둘레 사각 (모서리 방향들 중) + 가림 캔버스 (자료 모양 그대로, 살짝 흐림) */
function polyFrame(poly: [number, number][]) {
  let best = { area: Infinity, ang: 0, min: [0, 0], max: [0, 0] };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(ang), s = Math.sin(ang);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of poly) { const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
    const area = (x1 - x0) * (y1 - y0);
    if (area < best.area) best = { area, ang, min: [x0, y0], max: [x1, y1] };
  }
  const { ang, min, max } = best, c = Math.cos(ang), s = Math.sin(ang);
  const pad = 0.15, w = max[0] - min[0] + pad * 2, h = max[1] - min[1] + pad * 2;
  const cu = (min[0] + max[0]) / 2, cv = (min[1] + max[1]) / 2;
  const cx = cu * c - cv * s, cz = cu * s + cv * c;
  const N = 256, cv2 = document.createElement('canvas'); cv2.width = cv2.height = N;
  const g = cv2.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, N, N); g.filter = 'blur(2px)'; g.fillStyle = '#fff'; g.beginPath();
  poly.forEach((p, i) => {
    const u = p[0] * c + p[1] * s - (cu - w / 2), v = -p[0] * s + p[1] * c - (cv - h / 2);
    const px = (u / w) * N, py = (1 - v / h) * N;   // 캔버스 y 아래로 = 데칼 v 위로
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  });
  g.closePath(); g.fill();
  const mask = new THREE.CanvasTexture(cv2); mask.colorSpace = THREE.NoColorSpace;
  return { cx, cz, w, h, ang, mask };
}

export class DecalLayer {
  readonly group = new THREE.Group();
  constructor() { this.group.name = 'decals'; }

  /** target 메시 면에 한 조각 투영. shape: 0 사각 / 1 선 / 2 다각형 가림 */
  private piece(target: THREE.Mesh, d: DecalSpec, pos: THREE.Vector3, w: number, h: number, dirWorld: THREE.Vector3 | null, rot: number, shape: number, line: number, mask: THREE.Texture | null) {
    const n = new THREE.Vector3(...(d.normal ?? [0, 1, 0])).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    if (dirWorld) { const l = dirWorld.clone().applyQuaternion(q.clone().invert()); rot = Math.atan2(l.y, l.x); }
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rot));
    const geo = new DecalGeometry(target, pos, new THREE.Euler().setFromQuaternion(q), new THREE.Vector3(w, h, d.depth ?? 0.6));
    if (!geo.getAttribute('position')?.count) { geo.dispose(); return null; }
    const mat = MUL.has(d.kind) ? mulMaterial(d.kind, d, shape, line, w / h, mask) : litMaterial(d.kind, d, shape, line, w / h, mask);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true; mesh.renderOrder = MUL.has(d.kind) ? 3 : 2; mesh.userData.decal = d;
    this.group.add(mesh);
    return mesh;
  }

  /** 이미 아는 면에 (사각만, x·y·z 필요) */
  add(target: THREE.Mesh, d: DecalSpec) {
    return this.piece(target, d, new THREE.Vector3(d.x ?? 0, d.y ?? 0, d.z ?? 0), d.w ?? 1, d.h ?? 1, null, d.rot ?? 0, 0, 0, null);
  }

  /** 자료 목록: 조각마다 면을 쏘아 찾아 붙임. 반환 = 붙은 조각 수 */
  fromSpec(list: DecalSpec[], root: THREE.Object3D) {
    const ray = new THREE.Raycaster();
    // 보통 메시만 (스프라이트는 카메라가 있어야 맞히고, 인스턴스·자국은 붙일 면이 아님)
    const meshes: THREE.Mesh[] = [];
    root.traverseVisible((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m as unknown as THREE.InstancedMesh).isInstancedMesh && !(m as unknown as { isBatchedMesh?: boolean }).isBatchedMesh && !m.userData.decal) meshes.push(m); });
    const hitAt = (d: DecalSpec, x: number, z: number, y?: number) => {
      const n = new THREE.Vector3(...(d.normal ?? [0, 1, 0])).normalize();
      // 바닥: y 가 있으면 그 2 m 위에서 (지하차도 바닥은 y 필수 — 없으면 하늘에서 쏴 덮개에 맞음), 벽: 그 높이에서 면 앞 2 m
      const floor = n.y > 0.5;
      const from = floor ? new THREE.Vector3(x, y != null ? y + 2 : 300, z) : new THREE.Vector3(x, y ?? 1, z).addScaledVector(n, 2);
      ray.set(from, n.clone().negate()); ray.far = floor && y == null ? 600 : 6;
      return ray.intersectObjects(meshes, false)[0] ?? null;
    };
    let made = 0;
    for (const d of list) {
      if (d.path && d.path.length >= 2) {
        // 꺾은선: 마디마다 한 조각 (폭의 몇 배 높이로 흔들림 여유), 이음은 겹침
        const wd = d.width ?? (d.kind === 'crack' ? 0.02 : d.kind === 'crack_sealed' ? 0.08 : 0.5);
        const H = Math.max(wd * 4, 0.12);
        for (let i = 0; i + 1 < d.path.length; i++) {
          const [ax, az] = d.path[i], [bx, bz] = d.path[i + 1];
          const L = Math.hypot(bx - ax, bz - az); if (L < 1e-3) continue;
          const mx = (ax + bx) / 2, mz = (az + bz) / 2;
          const hit = hitAt(d, mx, mz, d.y); if (!hit) continue;
          if (this.piece(hit.object as THREE.Mesh, d, hit.point, L + wd * 2, H, new THREE.Vector3(bx - ax, 0, bz - az), 0, 1, wd / H, null)) made++;
        }
      } else if (d.poly && d.poly.length >= 3) {
        const f = polyFrame(d.poly);
        const hit = hitAt(d, f.cx, f.cz, d.y); if (!hit) continue;
        if (this.piece(hit.object as THREE.Mesh, d, hit.point, f.w, f.h, new THREE.Vector3(Math.cos(f.ang), 0, Math.sin(f.ang)), 0, 2, 0, f.mask)) made++;
      } else if (d.x != null && d.z != null) {
        const hit = hitAt(d, d.x, d.z, d.y); if (!hit) continue;
        if (this.piece(hit.object as THREE.Mesh, d, hit.point, d.w ?? 1, d.h ?? 1, null, d.rot ?? 0, 0, 0, null)) made++;
      }
    }
    return made;
  }
  dispose() { this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }); this.group.clear(); }
}
