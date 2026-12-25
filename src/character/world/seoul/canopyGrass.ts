/**
 * 지표층 2.5m 삼각망 안의 낮은 초본 디테일. 네 모서리가 모두 초지인 셀만 사용한다.
 * 잎은 재질의 입체 표현이며, 이 자료로 수종·관목·화단 위치를 추정하지 않는다.
 */
import * as THREE from 'three';

const STRIDE = 81, CELL = 2.5, R = 30, MAX = 8192;
type Blocked = (x: number, z: number, r: number) => boolean;
type Lawn = {
  x0: number; z0: number; mask: Uint8Array; tested: Int8Array;
  y: (p: number) => number; blocked: Blocked; last: THREE.Vector3;
  mesh?: THREE.InstancedMesh; capacity: number;
};
const lawns = new WeakMap<THREE.Group, Lawn>();
let bladeGeo: THREE.BufferGeometry | undefined;
let bladeMat: THREE.MeshStandardMaterial | undefined;

// ambientCG Foliage006 (CC0). 그림에 들어 있는 잎 7장의 실제 경계.
const rects = [[541,22,567,473],[389,38,423,461],[213,45,249,444],[78,53,115,983],
  [226,516,262,1018],[392,534,426,1000],[534,545,572,1006]];

function tuft() {
  if (bladeGeo) return bladeGeo;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], color: number[] = [];
  for (let i = 0; i < rects.length; i++) {
    const [l, t, r, b] = rects[i], a = i * 2.399963, c = Math.cos(a), s = Math.sin(a);
    const length = .081 + ((i * 19) % 7) * .012, bend = .022 + ((i * 13) % 7) * .013;
    const width = length * (r - l) / (b - t);
    const start = pos.length / 3;
    for (let j = 0; j < 3; j++) {
      const f = j * .5, along = .013 + f * (.018 + f * bend);
      const y = length * f * (1.28 - .28 * f) - .009;
      const ao = .4 + .6 * f;
      for (const sign of [-1, 1]) {
        const dx = sign * width * .5;
        pos.push(c * along - s * dx, y, s * along + c * dx);
        uv.push((sign < 0 ? l : r) / 1024, 1 - (b + f * (t - b)) / 1024);
        color.push(ao, ao, ao);
      }
      if (j > 0) {
        const k = start + (j - 1) * 2;
        idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geo.setIndex(idx); geo.computeVertexNormals(); geo.userData.shared = true;
  return bladeGeo = geo;
}

function instance(g: THREE.Group, max: number) {
  if (!bladeMat) {
    const map = new THREE.TextureLoader().load('/textures/plants/foliage006/blades.png');
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    bladeMat = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: .91,
      alphaTest: .35, alphaToCoverage: true, vertexColors: true });
  }
  const mesh = new THREE.InstancedMesh(tuft(), bladeMat, max);
  mesh.name = 'land-low-grass'; mesh.receiveShadow = true; mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  g.add(mesh);
  return mesh;
}

export function lawnField(g: THREE.Group, x0: number, z0: number, survey: Uint8Array,
  H: (x: number, z: number) => number, blocked: Blocked): number {
  if (survey.length !== STRIDE * STRIDE * 4) return 0;
  const mask = new Uint8Array(STRIDE * STRIDE);
  // 보간으로 숲·습지·경작지·포장과 섞인 경계는 지표 재질만 남긴다.
  const grass = (p: number) => survey[4*p] >= 216 && survey[4*p+1] < 16 && survey[4*p+2] < 16;
  let count = 0;
  for (let j = 0; j < STRIDE - 1; j++) for (let i = 0; i < STRIDE - 1; i++) {
    const p = j * STRIDE + i;
    if (grass(p) && grass(p+1) && grass(p+STRIDE) && grass(p+STRIDE+1)) {
      mask[p] = 1;
      count++;
    }
  }
  if (!count) return 0;
  const earth = g.children.find(o => o.name === 'land-earth') as THREE.Mesh | undefined;
  const position = earth?.geometry.getAttribute('position');
  const y = position?.count === mask.length
    ? (p: number) => position.getY(p)
    : (p: number) => H(x0 + (p % STRIDE) * CELL, z0 + Math.floor(p / STRIDE) * CELL) - .02;
  lawns.set(g, { x0, z0, mask, tested: new Int8Array(mask.length), y, blocked,
    last: new THREE.Vector3(1e8, 0, 1e8), capacity: Math.min(MAX, count * 168) });
  return count;
}

// 같은 꼭짓점을 이웃 네 셀이 공유한다. 도로·시설물·실측 식생과 닿으면 셀 전체 제외.
function clear(a: Lawn, p: number, x: number, z: number): boolean {
  if (a.mask[p] === 1) {
    const check = (k: number, u: number, v: number) => {
      if (!a.tested[k]) a.tested[k] = a.blocked(u, v, .25) ? -1 : 1;
      return a.tested[k] > 0;
    };
    a.mask[p] = check(p,x,z) && check(p+1,x+CELL,z) &&
      check(p+STRIDE,x,z+CELL) && check(p+STRIDE+1,x+CELL,z+CELL) &&
      !a.blocked(x+CELL/2,z+CELL/2,.25) ? 2 : 0;
  }
  return a.mask[p] === 2;
}

export function updateLawn(g: THREE.Group | null | undefined, camera: THREE.Vector3) {
  if (!g) return;
  const a = lawns.get(g);
  if (!a || a.last.distanceToSquared(camera) < .36) return;
  const cx = camera.x - a.x0, cz = camera.z - a.z0;
  const release = () => {
    if (a.mesh) {
      g.remove(a.mesh);
      a.mesh.dispose();
      a.mesh = undefined;
    }
  };
  if (cx < -R || cx > 200 + R || cz < -R || cz > 200 + R) {
    if (a.mesh) { release(); a.last.set(1e8, 0, 1e8); }
    return;
  }
  a.last.copy(camera);
  const x1 = Math.max(0, Math.floor((cx - R) / CELL)), x2 = Math.min(79, Math.floor((cx + R) / CELL));
  const z1 = Math.max(0, Math.floor((cz - R) / CELL)), z2 = Math.min(79, Math.floor((cz + R) / CELL));
  const matrix = new THREE.Matrix4();
  let n = 0;
  for (let j = z1; j <= z2; j++) for (let i = x1; i <= x2; i++) {
    const p = j * STRIDE + i;
    if (!a.mask[p]) continue;
    const x = a.x0 + i * CELL, z = a.z0 + j * CELL;
    const A = a.y(p), B = a.y(p+1), C = a.y(p+STRIDE), D = a.y(p+STRIDE+1);
    const d2 = (x+CELL/2-camera.x)**2 + (z+CELL/2-camera.z)**2 + ((B+C)*.5-camera.y)**2;
    if (d2 >= R*R || !clear(a,p,x,z)) continue;
    const target = (168 / (1 + .06 * d2)) * Math.min(1, (R - Math.sqrt(d2)) / 4);
    // 위치는 월드 좌표에 고정. 멀어질수록 동일한 수열에서 일부 잎만 남긴다.
    const phase = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453);
    for (let k = 0; k < target && n < a.capacity; k++) {
      const u = (phase + k * .754877666) % 1, v = (phase * 1.625 + k * .569840291) % 1;
      // 지형과 똑같은 대각선으로 나눠서 경사면의 풀 밑동이 뜨지 않게 한다.
      const y = u + v <= 1 ? A + (B-A)*u + (C-A)*v : D + (C-D)*(1-u) + (B-D)*(1-v);
      const ry = phase + k * 2.399963, s = Math.sin(ry), c = Math.cos(ry);
      const size = (.9 + .23 * Math.sin(phase * 3.43 + k * 4.557)) * Math.min(1, target-k);
      matrix.set(c*size,0,-s*size,x+u*CELL, 0,size,0,y, s*size,0,c*size,z+v*CELL, 0,0,0,1);
      (a.mesh ??= instance(g, a.capacity)).setMatrixAt(n++, matrix);
    }
  }
  if (!n || !a.mesh) { release(); return; }
  a.mesh.count = n;
  a.mesh.instanceMatrix.clearUpdateRanges();
  a.mesh.instanceMatrix.addUpdateRange(0, n * 16);
  a.mesh.instanceMatrix.needsUpdate = true;
  a.mesh.computeBoundingSphere();
}
