// CC0 photos converted by scripts/seoul/traffic-photo. Keep the original prints,
// alpha, emission, instance colours and signal material identities intact.
import * as THREE from 'three';
import { loadPbrMixChannel, worldMapped } from '../../render/realism';

const pitch = { // metres per repeat after cropping
  blue_metal_plate: .9375, metal_plate_02: .375, weathered_pvc_tank: .12313,
  rubber_tiles: .375, concrete_wall_008: 2.71, rough_linen: .25406, oak_veneer_01: 1.83,
};
type Source = keyof typeof pitch;
type Finish = readonly [Source, number]; // normal scale
const steel: Finish = ['blue_metal_plate', .83], enamel: Finish = ['blue_metal_plate', .64];
const print: Finish = ['blue_metal_plate', .31], cast: Finish = ['metal_plate_02', .32];
const optics: Finish = ['weathered_pvc_tank', .038], plastic: Finish = ['weathered_pvc_tank', .34];
const finishes: Record<string, Finish> = {
  steel, galv: steel, steelDoor: steel, signBack: steel, steelFrame: steel,
  castIron: cast, drain: cast, manhole: cast, grate: cast, joint: cast,
  signFace: print, plateInfo: print, plateTaxi: print, plateCctv: print, plateBus: print,
  plateSafe: print, print, reflector: print, screen: optics, led: optics, lamp: optics,
  glass: optics, pane: optics, lensCover: optics, lensY: optics, lensGa: optics,
  lensG: optics, lensR: optics, pedR: optics, pedG: optics, tunnelLight: optics, exitGlass: optics,
  plastic, cushion: plastic, delineator: plastic, tactile: plastic, rubber: ['rubber_tiles', .71],
  bump: ['rubber_tiles', .77], concrete: ['concrete_wall_008', .54], concreteWall: ['concrete_wall_008', .54],
  canvas: ['rough_linen', .49], canvasLilac: ['rough_linen', .49], wood: ['oak_veneer_01', .58],
};
function finish(m: THREE.MeshStandardMaterial, slot: string): Finish {
  if (finishes[slot]) return finishes[slot];
  if (m.transparent && !m.map) return optics;
  if (m.map) return print;
  return m.metalness >= .7 && !/Paint|white|red|yellow|green/.test(slot) ? steel : enamel;
}

// Texture.channel=1 is independent of the label atlas (UV0), including the alpha
// of a shield, embossed paving UVs and the animated lamps' emissive map.
function configure(t: THREE.Texture, id: Source, color: boolean) {
  t.channel = 1;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  t.repeat.setScalar(1 / pitch[id]);
  t.userData.shared = true;
  t.userData.polyHaven = id;
  t.needsUpdate = true;
  return t;
}
function load(id: Source, slot: 'diff' | 'nor' | 'rough') {
  const stem = '/seoul-traffic-photo/v1/' + id + '/' + slot;
  const srgb = slot === 'diff';
  return loadPbrMixChannel(stem, srgb).then(t => configure(t, id, srgb));
}
function makeSet(id: Source) {
  const placeholder = (r: number, g: number, b: number, color = false) =>
    configure(new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1), id, color);
  const neutral = [placeholder(229, 229, 229, true), placeholder(128, 128, 255), placeholder(191, 191, 191)];
  const result = { channels: neutral, ready: Promise.resolve() };
  result.ready = Promise.all([load(id, 'diff'), load(id, 'nor'), load(id, 'rough')]).then(channels => {
    result.channels = channels;
    // The real maps replace these in the same microtask checkpoint. Free any
    // neutral texels uploaded while a worker was transcoding.
    for (const t of neutral) t.dispose();
  }).catch(e => console.error('Traffic surface failed', id, e));
  return result;
}
// Seven bounded shared sets, never a texture per pole, plate, chunk or light phase.
const cache = new Map<Source, ReturnType<typeof makeSet>>();
const bound = new WeakSet<THREE.Material>();
export async function trafficPhotosReady() {
  await Promise.all(Array.from(cache.values(), s => s.ready));
}
export function trafficSurface(mat: THREE.Material, slot = '') {
  const m = mat as THREE.MeshStandardMaterial;
  if (!m.isMeshStandardMaterial || bound.has(m)) return;
  // Existing full Poly Haven sets (concrete walls, granite steps, ballast, etc.)
  // already have a physical scale, their own TSL port and live KTX selection.
  if (m.userData.pbrArgs && m.map && m.normalMap && m.roughnessMap) return;
  bound.add(m);
  const [id, strength] = finish(m, slot);
  const artwork = !!m.map;
  const physical = m as THREE.MeshPhysicalMaterial;
  const relief = !!m.bumpMap && physical.isMeshPhysicalMaterial;
  const set = cache.get(id) ?? makeSet(id);
  cache.set(id, set);
  const assign = () => {
    const [color, normal, rough] = set.channels;
    if (!artwork) m.map = color;
    if (relief) physical.clearcoatNormalMap = normal;
    else m.normalMap = normal;
    m.roughnessMap = rough;
  };
  assign();
  if ((set.channels[0] as THREE.DataTexture).isDataTexture) void set.ready.then(assign);
  if (relief) physical.clearcoatNormalScale.setScalar(strength);
  else m.normalScale.setScalar(strength);
  // The packed maps are centred at sRGB 229 and linear 191/255 respectively.
  // Compensate the carrier, keeping the calibrated ink and emissive colours unchanged.
  if (!artwork) {
    m.color.multiplyScalar(1.275);
    m.color.r = Math.min(1, m.color.r);
    m.color.g = Math.min(1, m.color.g);
    m.color.b = Math.min(1, m.color.b);
  }
  // Powder coat is a dielectric even on a steel substrate. Exposed hardware
  // and retroreflector inks retain their own response.
  if (/^(greyPaint|darkPaint|white|red|yellow|green|roof|paint|redBrace|whiteRail)$/.test(slot)) m.metalness = 0;
  if (slot === 'castIron') m.metalness = Math.min(m.metalness, .58);
  m.roughness = Math.min(1, m.roughness * 255 / 191);
  m.userData.trafficPhoto = id;
  m.userData.trafficPrint = artwork;
}

// Parameterise once after merging. Dropping the dominant normal axis also works on
// GLBs without any UVs. Use the face normal on non-indexed curved hardware so an
// entire triangle always uses one projection. Keep positions and indices unchanged.
function metres(g: THREE.BufferGeometry) {
  if (g.hasAttribute('uv1')) return;
  const pos = g.getAttribute('position');
  if (!pos?.count) return;
  if (!g.hasAttribute('normal')) g.computeVertexNormals();
  const n = g.getAttribute('normal'), uv = new Float32Array(pos.count * 2);
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pos.count; i++) {
    if (g.index) {
      nx = n.getX(i); ny = n.getY(i); nz = n.getZ(i);
    } else if (i % 3 === 0) {
      const ax = pos.getX(i + 1) - pos.getX(i), ay = pos.getY(i + 1) - pos.getY(i), az = pos.getZ(i + 1) - pos.getZ(i);
      const bx = pos.getX(i + 2) - pos.getX(i), by = pos.getY(i + 2) - pos.getY(i), bz = pos.getZ(i + 2) - pos.getZ(i);
      nx = ay*bz - az*by; ny = az*bx - ax*bz; nz = ax*by - ay*bx;
    }
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (Math.abs(ny) > Math.max(Math.abs(nx), Math.abs(nz))) {
      uv[2*i] = x; uv[2*i+1] = ny > 0 ? -z : z;
    } else {
      uv[2*i] = Math.abs(nx) > Math.abs(nz) ? (nx > 0 ? -z : z) : (nz > 0 ? x : -x);
      uv[2*i+1] = y;
    }
  }
  g.setAttribute('uv1', new THREE.BufferAttribute(uv, 2));
}
export function trafficPart(g: THREE.BufferGeometry, mat: THREE.Material, slot = '') {
  trafficSurface(mat, slot);
  if (mat.userData.trafficPhoto) metres(g);
}
export function trafficMesh(obj: THREE.Object3D, slot = '') {
  const mesh = obj as THREE.Mesh;
  if (!mesh.isMesh) return;
  const mats = mesh.material;
  if (Array.isArray(mats)) for (const m of mats) trafficPart(mesh.geometry, m, slot);
  else trafficPart(mesh.geometry, mats, slot);
}

// These one-metre meshes are stretched differently for every instance. Use the
// existing instance-aware world projection for their unprinted metal only.
const stretched = new WeakMap<THREE.Material, THREE.Material>();
export function streetPart(g: THREE.BufferGeometry, m: THREE.Material, slot: string, model: string) {
  trafficPart(g, m, slot);
  if (!/^(pole76|pole267|armUnit|guardrail|medianFence|auxHanger|saddle|trafficPole|trafficBeam)$/.test(model) ||
      m.userData.trafficPrint || !m.userData.trafficPhoto) return m;
  let projected = stretched.get(m);
  if (!projected) {
    const p = (m as THREE.MeshStandardMaterial).clone();
    const id = m.userData.trafficPhoto as Source;
    const set = cache.get(id)!;
    const bind = () => { [p.map, p.normalMap, p.roughnessMap] = set.channels; };
    bind();
    if ((set.channels[0] as THREE.DataTexture).isDataTexture) void set.ready.then(bind);
    projected = worldMapped(p, pitch[id]);
    bound.add(projected);
    stretched.set(m, projected);
  }
  return projected;
}
