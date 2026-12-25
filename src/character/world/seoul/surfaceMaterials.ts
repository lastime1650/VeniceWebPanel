// Non-building surface materials, Poly Haven CC0 photo-scan sets (materials session, 2026-12-14).
//  Switch: on by default since 2026-12-15; ?mat=0 or localStorage rt.seoul.mat = '0' turns it off.
//  Read once at load: a material's program never changes at runtime (INV-4).
//  New sets are KTX2-only (public/textures/pbr/<set>/*.mix.ktx2, no JPG in public), so ?mat=ph needs the
//  photoreal KTX2 path (maplab photoreal=1, VRM call). Plan and albedo records: refs/materials/.
import * as THREE from 'three';
import { pbrMaterial, type PbrName } from '../../render/realism';
import { BUDGET } from '../../render/budget';

export const MAT_PH: boolean = (() => {
  try {
    // default ON (orchestrator 2026-12-15, user "이어서 진행"); ?mat=0 (or off) or localStorage rt.seoul.mat = '0' turns it off
    const u = new URLSearchParams(location.search).get('mat');
    if (u !== null) return !(u === '0' || u === 'off');
    const ls = localStorage.getItem('rt.seoul.mat');
    return !(ls === '0' || ls === 'off');
  } catch { return true; }
})();

/** One shared material per (set, scale, finish): chunks share it, so nothing is disposed per chunk. */
const cache = new Map<string, THREE.MeshStandardMaterial>();
function shared(key: string, make: () => THREE.MeshStandardMaterial) {
  let m = cache.get(key);
  if (!m) { m = make(); m.userData.shared = true; cache.set(key, m); }
  return m;
}

/**
 * OSM land-use area kind → Poly Haven set (replaces concrete photo × AREA_COLOR vertex tint).
 *  `surface` = the OSM surface tag where the data has one; without it the kind's usual Seoul finish.
 *  Albedo: set as measured (refs/materials/albedo.json); gray only where the record says so.
 */
const AREA: Record<string, { set: PbrName; tile: number; gray?: number; normal?: number }> = {
  parking: { set: 'asphalt', tile: 4 },
  'parking:concrete': { set: 'concreteLot', tile: 3.5, gray: 0.5 },
  playground: { set: 'rubber', tile: 1.2 },
  'playground:sand': { set: 'sandPlay', tile: 2.5 },
  pitch: { set: 'dirtPitch', tile: 3 },
  'pitch:grass': { set: 'grass', tile: 3 },
  'pitch:artificial_turf': { set: 'grass', tile: 3 },
  'pitch:tartan': { set: 'track', tile: 2 },
  sand: { set: 'sand', tile: 3 },
  construction: { set: 'mudDry', tile: 3 },
  plaza: { set: 'granite', tile: 1.2, gray: 0.35 },
};
/** Material for an OSM area polygon, or null = keep the old path (the kind has no surface of its own). */
export function areaSurface(kind: string, surface?: string | null): THREE.MeshStandardMaterial | null {
  if (!MAT_PH) return null;
  const k = surface && AREA[`${kind}:${surface}`] ? `${kind}:${surface}` : kind;
  const a = AREA[k]; if (!a) return null;
  return shared('area|' + k, () => {
    const m = pbrMaterial(a.set, a.tile, { normalScale: a.normal ?? 0.7, gray: a.gray });
    m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1;
    return m;
  });
}

/**
 * veg=data cover classes under ?mat=ph (vegetation.ts). Albedo factors are the albedo.json records, as a linear material colour
 *  (same program as any pbrMaterial; nothing per frame). null = keep the vegetation layer's own choice.
 */
const LAWN = [0.136, 0.331, 0.172] as const, LITTER = 0.536;
const VEG: Record<string, { set: PbrName; tile: number; rgb?: readonly [number, number, number] }> = {
  forest_floor: { set: 'forestLitter', tile: 3, rgb: [LITTER, LITTER, LITTER] },
  scrub: { set: 'scrubSoil', tile: 3 }, flowerbed: { set: 'soil', tile: 3 },
  farm_field: { set: 'farmSoil', tile: 3 }, farm_paddy: { set: 'farmSoil', tile: 3 },
  lawn: { set: 'grass', tile: 2.5, rgb: LAWN }, lawn_wc: { set: 'grass', tile: 2.5, rgb: LAWN }, golf: { set: 'grass', tile: 2.5, rgb: LAWN },
  meadow: { set: 'grass', tile: 3.5, rgb: LAWN }, orchard: { set: 'grass', tile: 3.5, rgb: LAWN }, wetland: { set: 'grass', tile: 3.5, rgb: LAWN },
};
export function vegCoverPh(cls: string): THREE.MeshStandardMaterial | null {
  if (!MAT_PH) return null;
  const v = VEG[cls]; if (!v) return null;
  const m = pbrMaterial(v.set, v.tile);
  if (v.rgb) m.color.setRGB(v.rgb[0], v.rgb[1], v.rgb[2], THREE.LinearSRGBColorSpace);
  return m;
}

/** HD kerb faces (granite, same finish as curbMaterial's photo) and deck/ramp side faces (form concrete). */
export function hdKerbSurface() {
  return shared('hdKerb', () => { const m = pbrMaterial('granite', 0.9, { tint: '#aca59a', normalScale: 0.7, gray: 0.35 }); m.side = THREE.DoubleSide; return m; });
}
export function hdSideSurface() {
  return shared('hdSide', () => { const m = pbrMaterial('wallConcrete', 3.2, { gray: 0.78, flat: 0.56, normalScale: 0.65, tint: '#c8c5bf' }); m.side = THREE.DoubleSide; return m; });
}

/** Set names the near-field road and sidewalk use under ?mat=ph (2k KTX2; phones trim the top mip in budget.ts). */
export const NEAR = {
  get asphalt(): PbrName { return BUDGET.on ? 'asphaltClean' : 'asphaltNear'; },   // phone budget: 1k set (no 2k download)
  get pavers(): PbrName { return BUDGET.on ? 'squarePavers' : 'paversNear'; },
  footway: 'interlock' as PbrName,
};

/**
 * ?mat=ph map_fragment of the land-earth shader (landscapeMaterials.ts). Same masks and sample layout as
 * 'landEarth5'; the hand colour factors are gone (refs/materials/PLAN.md "Batch 2", season = summer road view):
 *  - lawn: leafy_grass × the one measured per-set scale (refs/materials/albedo.json leafy_grass.scaleLinear)
 *  - forest floor: forest_leaves_02 litter × 0.536 (albedo.json) only in OSM forest × data canopy × drawn trees, else lawn; lawn macro tone
 *    from the same photo at 8x; no noise dirt patches; rock: rock_boulder_dry, urban: concrete_floor_01, plaza & courts:
 *    square pavers, driveway: concrete — all as measured (no factor)
 *  - no brightness wobble, no far canopy tint; sky occlusion goes to indirect light only (landscapeMaterials.ts)
 */
export const PH_EARTH = `
      vec2 p=vLand.xz;
      vec4 site=texture2D(landCover,(p-landOrigin)/200.);
      vec3 cover=site.rgb;
      if(cover.r>.44)discard;
      float patches=landNoise(p*.086)+.46*landNoise(p*.34)+.2*landNoise(p*1.4);
      vec2 coarse=mat2(.8,-.6,.6,.8)*p;
      vec3 nGround=normalize(cross(dFdx(vLand),dFdy(vLand)));
      float steep=1.-abs(nGround.y);
      float upland=smoothstep(75.,195.,vLand.y);
      float forest=max(vSurvey.g,max(cover.b,upland*.9));
      float dirt=0.;   // ?mat=ph: no noise-made bare patches on lawns; bare/litter ground only where the data marks forest
      float stone=texture2D(landRockMask,(p-landOrigin)/200.*(80./81.)+.5/81.).r;   // OSM bare_rock/scree + cliff only (public/seoul-rock); no slope/height rule
      vec3 lawn=mix(texture2D(map,p/3.35).rgb,texture2D(map,coarse/5.26).rgb,.28+.42*landNoise(p*.24));
      // photo's own large-scale tone: the same lawn photo read again at 8x (26.8 m), normalised by its mean luminance 0.2397 (no noise)
      float macro=clamp(dot(texture2D(map,coarse/26.8).rgb,vec3(.2126,.7152,.0722))/.2397,.6,1.4);
      vec3 turf=lawn*vec3(.136,.331,.172)*macro;
      vec3 litterColor=mix(texture2D(landLitter,coarse/3.83).rgb,texture2D(landLitter,p/6.1).rgb,.35)*.536;   // albedo.json forest_leaves_02: luminance 0.187 -> 0.10 (summer forest floor)
      vec3 ledge=texture2D(landRock,(p+vLand.y*vec2(.34,.65))/4.26).rgb;
      // leaf litter only inside OSM forest/wood polygons under the data-placed crowns (cover.b), where this chunk draws trees
      float woods=cover.b*landTrees;   // cover.b = OSM forest clipped to the data crowns (mappedGround)
      vec3 base=mix(turf,litterColor,woods*.85);
      vec3 natural=mix(base,ledge,stone);
      vec3 urban=texture2D(landConcrete,p/3.5).rgb;
      urban=mix(urban,vec3(dot(urban,vec3(.333))),.75);   // grey Seoul concrete: same chroma pull as the WebGL path, no darkening (albedo.json)
      float plaza=max(0.,site.a-cover.g-cover.r);
      vec3 paving=texture2D(landPaving,p/2.4).rgb;
      paving=mix(paving,vec3(dot(paving,vec3(.333))),.86);   // Seoul grey 300 mm block: roads.ts sidewalk calibration gray .86
      urban=mix(urban,paving,plaza);
      float road=smoothstep(.55,.88,vSurvey.b);
      vec3 driveway=texture2D(landConcrete,coarse/4.35).rgb;
      driveway=mix(driveway,vec3(dot(driveway,vec3(.333))),.75);
      vec3 built=mix(paving,driveway,road);
      urban=mix(urban,built,smoothstep(.035,.24,vSurvey.b)*(1.-plaza*.93));
      float green=max(smoothstep(.13,.87,max(cover.g,vSurvey.r)),upland*(1.-smoothstep(.1,.3,vSurvey.b)));
      diffuseColor.rgb=mix(urban,natural,green);
    `;

// ── Rock weight per chunk (public/seoul-rock, scripts/materials/rock-mask.py: OSM bare_rock/scree + cliff) ──
//  81 x 81 R8 texture on the chunk's 2.5 m vertex grid; zeros until (or unless) the tile arrives. Disposed with the chunk.
const ROCK_N = 401, ROCK_D = 81;
let rockIndex: Promise<Record<string, string> | null> | null = null;
const rockTiles = new Map<string, Promise<Uint8Array | null>>();
function rockTile(a: number, b: number) {
  const key = a + '_' + b;
  let t = rockTiles.get(key);
  if (!t) {
    rockIndex ??= fetch('/seoul-rock/index.json').then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? r.json() : null)).then((j) => j?.tiles ?? null).catch(() => null);
    t = rockIndex.then(async (ix) => {
      const tag = ix?.[key]; if (!tag) return null;
      const r = await fetch(`/seoul-rock/${key}.bin?v=${tag}`); if (!r.ok || !r.body) return null;
      const buf = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const v = new DataView(buf);
      if (v.getUint32(0, true) !== 0x314b4352 || v.getInt32(4, true) !== a || v.getInt32(8, true) !== b || v.getUint16(12, true) !== ROCK_N) return null;
      return new Uint8Array(buf, 16, ROCK_N * ROCK_N);
    }).catch(() => null);
    rockTiles.set(key, t);
    if (rockTiles.size > 9) rockTiles.delete(rockTiles.keys().next().value!);
  }
  return t;
}
/** Rock texture for the 200 m chunk at (x0, z0). Sample at uv = (p - origin) / 200 * 80/81 + 0.5/81. */
export function rockChunk(x0: number, z0: number): THREE.DataTexture {
  const data = new Uint8Array(ROCK_D * ROCK_D);
  const tex = new THREE.DataTexture(data, ROCK_D, ROCK_D, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.flipY = false; tex.unpackAlignment = 1; tex.needsUpdate = true;   // 81-wide R8 rows are not 4-byte aligned
  const a = Math.floor(x0 / 1000), b = Math.floor(z0 / 1000), u = Math.round((x0 - 1000 * a) / 2.5), v = Math.round((z0 - 1000 * b) / 2.5);
  void rockTile(a, b).then((w) => {
    if (!w) return;
    for (let j = 0; j < ROCK_D; j++) data.set(w.subarray((v + j) * ROCK_N + u, (v + j) * ROCK_N + u + ROCK_D), j * ROCK_D);
    tex.needsUpdate = true;
  });
  return tex;
}

/**
 * Leaf litter mask for one chunk canvas (?mat=ph): inside forest polygons, only where crowns placed from data close
 *  into canopy (>= 2 crowns overlap AND crown cover >= 0.6 within 5 m). Lone trees keep lawn under them.
 *  Writes blue (forest) into the chunk cover canvas, softened over ~1.2 m.
 */
export function litterMask(ctx: CanvasRenderingContext2D, forest: [string, number[][]][], crowns: { x: number; z: number; r: number }[], ox: number, oz: number) {
  const S = 512, K = 2.56, cnt = new Uint8Array(S * S), inF = new Uint8Array(S * S);
  const fc = document.createElement('canvas'); fc.width = fc.height = S;
  const g = fc.getContext('2d', { willReadFrequently: true })!; g.setTransform(K, 0, 0, K, -ox * K, -oz * K); g.fillStyle = '#fff';
  for (const [, rings] of forest) { g.beginPath(); for (const ring of rings) { g.moveTo(ring[0], ring[1]); for (let i = 2; i < ring.length; i += 2) g.lineTo(ring[i], ring[i + 1]); g.closePath(); } g.fill('evenodd'); }
  const fd = g.getImageData(0, 0, S, S).data; for (let i = 0; i < S * S; i++) inF[i] = fd[i * 4] > 127 ? 1 : 0;
  for (const c of crowns) {
    const cx = (c.x - ox) * K, cz = (c.z - oz) * K, r = c.r * K, r2 = r * r;
    for (let j = Math.max(0, Math.floor(cz - r)); j <= Math.min(S - 1, Math.ceil(cz + r)); j++)
      for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(S - 1, Math.ceil(cx + r)); i++)
        if ((i - cx) ** 2 + (j - cz) ** 2 <= r2 && cnt[j * S + i] < 255) cnt[j * S + i]++;
  }
  // crown cover within 5 m (box mean via integral image)
  const R = Math.round(5 * K), I = new Uint32Array((S + 1) * (S + 1));
  for (let j = 0; j < S; j++) { let row = 0; for (let i = 0; i < S; i++) { row += cnt[j * S + i] ? 1 : 0; I[(j + 1) * (S + 1) + i + 1] = I[j * (S + 1) + i + 1] + row; } }
  const box = (i: number, j: number, rr: number) => { const a = Math.max(0, i - rr), b = Math.max(0, j - rr), c = Math.min(S, i + rr + 1), d = Math.min(S, j + rr + 1); return (I[d * (S + 1) + c] - I[b * (S + 1) + c] - I[d * (S + 1) + a] + I[b * (S + 1) + a]) / ((c - a) * (d - b)); };
  const m = new Uint8Array(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = j * S + i; if (inF[k] && cnt[k] >= 2 && box(i, j, R) >= 0.6) m[k] = 1; }
  // soften ~1.2 m and write blue into the cover canvas (red/green kept)
  const im = ctx.getImageData(0, 0, S, S), px = im.data, Rs = 3, J = new Uint32Array((S + 1) * (S + 1));
  for (let j = 0; j < S; j++) { let row = 0; for (let i = 0; i < S; i++) { row += m[j * S + i]; J[(j + 1) * (S + 1) + i + 1] = J[j * (S + 1) + i + 1] + row; } }
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const a = Math.max(0, i - Rs), b = Math.max(0, j - Rs), c = Math.min(S, i + Rs + 1), d = Math.min(S, j + Rs + 1);
    const f = (J[d * (S + 1) + c] - J[b * (S + 1) + c] - J[d * (S + 1) + a] + J[b * (S + 1) + a]) / ((c - a) * (d - b));
    if (f > 0) px[(j * S + i) * 4 + 2] = Math.max(px[(j * S + i) * 4 + 2], Math.round(f * 255));
  }
  ctx.putImageData(im, 0, 0);
}
