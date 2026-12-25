import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { trafficPart } from './trafficSurfaces';
import { districtUtilityRuns, districtUtilitySites, type DistrictUtilitySite, type DistrictUtilityRun } from './districtUtilitySites';

type Floor = (x: number, z: number) => number;
type V = THREE.Vector3;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const up = v(0, 1, 0);
const radii = [.196, .191, .178, .194] as const;
const surveys = [...districtUtilitySites, ...districtUtilityRuns];
const finishes = { concrete: [.81, 0], steel: [.49, .67], rubber: [.78, 0], plastic: [.58, 0] } as const;
type Surface = keyof typeof finishes;
const shared = new Map<Surface, THREE.MeshStandardMaterial>();

function finish(key: Surface) {
  let mat = shared.get(key);
  if (!mat) {
    const [roughness, metalness] = finishes[key];
    mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness });
    mat.name = 'district-utility/' + key;
    mat.userData.shared = true;
    shared.set(key, mat);
  }
  return mat;
}

// Existing measured posts retain priority. Keep procedural lamps off the feet.
export function districtUtilityConflict(x: number, z: number, pad: number) {
  for (const site of surveys) {
    for (let i = 0; i < site.posts.length; i++) {
      const [px, pz] = site.posts[i];
      if ((x - px) ** 2 + (z - pz) ** 2 < (pad + radii[i] + .025) ** 2) return true;
    }
  }
  return false;
}

const zinc = 0x9c9d98, clamp = 0x625f58, dark = 0x3a3935, jacket = 0x2c2d2d;

// Four chunk-owned indexed meshes. Keep coordinates local during all transforms
// to avoid precision loss on sub-centimetre fittings 20 km from the map origin.
class Parts {
  private readonly parts = new Map<Surface, THREE.BufferGeometry[]>();
  spans = 0;

  add(geo: THREE.BufferGeometry, key: Surface, color: number) {
    const rgb = new THREE.Color(color);
    const count = geo.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) rgb.toArray(colors, 3 * i);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    trafficPart(geo, finish(key), key);
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key)!.push(geo);
  }

  box(o: V, x: number, y: number, z: number, color = zinc, angle = 0, key: Surface = 'steel') {
    const g = new THREE.BoxGeometry(x, y, z);
    g.rotateY(angle).translate(o.x, o.y, o.z);
    this.add(g, key, color);
  }

  rod(a: V, b: V, r: number, color = zinc, key: Surface = 'steel', tip = r, sides = 10) {
    const delta = b.clone().sub(a);
    const len = delta.length(), centre = a.clone().lerp(b, .5);
    const geo = new THREE.CylinderGeometry(tip, r, len, sides);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, delta.normalize()));
    geo.translate(centre.x, centre.y, centre.z);
    this.add(geo, key, color);
    // The cylinder's first two rings wrap continuously, including the seam.
    const uv = geo.getAttribute('uv1');
    for (let i = 0; i <= sides; i++) {
      const s = Math.PI * (r + tip) * i / sides;
      uv.setXY(i, s, len);
      uv.setXY(i + sides + 1, s, 0);
    }
  }

  cable(path: THREE.Curve<V>, r: number, count: number, color = jacket) {
    path.arcLengthDivisions = Math.max(24, 2 * count);
    const geo = new THREE.TubeGeometry(path, count, r, 6, false);
    const uv = geo.getAttribute('uv').clone(), len = path.getLength();
    for (let i = 0; i < uv.count; ++i) uv.setXY(i, uv.getX(i) * len, uv.getY(i) * (Math.PI * 2 * r));
    geo.setAttribute('uv1', uv);
    this.add(geo, 'rubber', color);
  }

  span(a: V, b: V, sag: number, r: number, color = jacket) {
    // Parabolic sag relative to the inclined chord. The end rings always
    // coincide with their own supports, even when endpoint elevations differ.
    const mid = a.clone().lerp(b, .5);
    mid.y -= 2 * sag;
    this.cable(new THREE.QuadraticBezierCurve3(a, mid, b), r, Math.max(4, Math.ceil(a.distanceTo(b) * .8)), color);
    this.spans++;
  }

  finish(g: THREE.Group) {
    for (const [key, pieces] of this.parts) {
      const geometry = mergeGeometries(pieces);
      for (const piece of pieces) piece.dispose();
      const mesh = new THREE.Mesh(geometry, finish(key));
      mesh.name = g.name + '/' + key;
      mesh.castShadow = key !== 'rubber';
      mesh.receiveShadow = true;
      g.add(mesh);
    }
  }
}

// Black sleeve and alternating diagonal bands are visible on the two near
// supports. Model the diagonal as a helix on the sleeve, without alpha cards.
function sleeve(parts: Parts, foot: V, r: number) {
  const low = foot.clone().add(v(0, -.085, 0));
  const high = foot.clone().add(v(0, 1.83, 0));
  parts.rod(low, high, r + .009, 0x5b5953, 'rubber', r + .001, 20);
  for (let j = 0; j < 12; j++) {
    const band = new THREE.CylinderGeometry(r + .009, r + .011, .435, 4, 5, true, j * Math.PI / 6, Math.PI / 6);
    const p = band.getAttribute('position'), n = band.getAttribute('normal');
    for (let i = 0; i < p.count; ++i) {
      const a = 2.45 * p.getY(i), c = Math.cos(a), s = Math.sin(a);
      p.setXYZ(i, c * p.getX(i) + s * p.getZ(i), p.getY(i), -s * p.getX(i) + c * p.getZ(i));
      n.setXYZ(i, c * n.getX(i) + s * n.getZ(i), 0, -s * n.getX(i) + c * n.getZ(i));
    }
    band.translate(foot.x, foot.y + .81, foot.z);
    parts.add(band, 'plastic', j % 2 ? 0xd8b55e : 0x35332d);
  }
}

type Frame = (x: number, h: number, z?: number) => V;
const highPins = [-.83, .24, 1.02];
const lowerPins = [-.31, .62];
const highLevel = 10.72, lowerLevel = 9.26;

function concretePost(p: Parts, foot: V, at: Frame, yaw: number, near: boolean) {
  const r = near ? radii[0] : radii[1];
  p.rod(at(0, -.32), at(0, 11.21), r, near ? 0xbdb8a9 : 0xb9b19f, 'concrete', .105, 20);
  if (near) sleeve(p, foot, r);
  for (const [height, pins] of [[highLevel, highPins], [lowerLevel, lowerPins]] as const) {
    const y = height - .265, dz = near ? .156 : -.156;
    p.box(at(.09, y, dz), 2.2, .086, .079, zinc, yaw);
    p.box(at(.09, y - .035, dz - .052), 2.2, .02, .048, clamp, yaw);
    p.rod(at(0, y - .07), at(0, y + .068), .145, clamp);
    p.rod(at(0, y - .42), at(.76, y, dz), .018);
    for (const pin of pins) {
      p.rod(at(pin, y, dz), at(pin, height + .018, dz), .033, dark);
      for (const h of [.087, .135, .183]) {
        p.rod(at(pin, y + h, dz), at(pin, y + h + .026, dz), .061, dark, 'plastic', .041);
      }
      // Small dead-end clevis and return tail at the photo-visible extremities.
      p.rod(at(pin, height, dz - .057), at(pin, height, dz + .057), .037, clamp);
      const out = near ? -1 : 1;
      p.cable(new THREE.CatmullRomCurve3([
        at(pin, height, dz), at(pin, height + .063, dz + out * .13),
        at(pin + .08, height - .126, dz + out * .195), at(pin, height - .12, dz),
      ]), .012, 8);
    }
  }
  // Hanging insulators and short leads visible below the lower near crossarm.
  if (near) for (const pin of lowerPins) {
    const h = lowerLevel - .28;
    p.rod(at(pin, h, .156), at(pin, h - .22, .156), .019, clamp);
    p.rod(at(pin, h - .115, .156), at(pin, h - .269, .156), .044, dark, 'plastic');
    p.cable(new THREE.CatmullRomCurve3([
      at(pin, lowerLevel, .156), at(pin + .147, h + .19, -.08),
      at(pin + .113, h - .194, -.118), at(pin, h - .24, .156),
    ]), .011, 11);
  }

  // Woven bundle on a separate rack under the crossarms.
  const shelf = near ? 5.76 : 5.97;
  p.rod(at(0, shelf - .065), at(0, shelf + .055), .166, clamp);
  p.box(at(-.08, shelf, 0), .89, .074, .115, zinc, yaw);
  p.rod(at(0, shelf - .31), at(-.379, shelf), .022);
  p.rod(at(-.454, shelf), at(-.454, shelf + .176), .021, clamp);
  p.rod(at(.288, shelf), at(.288, shelf + .176), .021, clamp);
}

function commPost(p: Parts, foot: V, at: Frame, yaw: number) {
  p.rod(at(0, -.32), at(0, 7.41), radii[2], 0xa9a28f, 'concrete', .122, 18);
  sleeve(p, foot, radii[2]);
  // Cabinet on the short post. Its hinge, weather hood and lock face the viewer.
  for (const h of [3.84, 4.59, 5.43, 5.76]) {
    p.rod(at(0, h - .034), at(0, h + .034), .164, clamp, 'steel', .164, 16);
  }
  p.box(at(.081, 4.23, -.229), .48, .85, .251, 0x9f9986, yaw);
  p.box(at(.081, 4.23, -.365), .46, .815, .038, 0xb8b09d, yaw);
  p.box(at(.081, 4.668, -.246), .529, .047, .332, 0xbdb7a9, yaw);
  p.rod(at(.225, 4.21, -.369), at(.225, 4.21, -.41), .036, clamp);
  for (const h of [3.96, 4.51]) p.rod(at(-.148, h - .05, -.36), at(-.148, h + .05, -.36), .016);
  p.rod(at(.143, 3.03), at(.143, 5.85), .032, clamp);
  p.cable(new THREE.CatmullRomCurve3([
    at(.211, 3.83, -.213), at(.251, 3.54, -.156), at(.21, 3.49), at(.147, 3.56),
  ]), .022, 12);
  p.rod(at(.36, 3.11), at(0, 2.22), .024);
  p.box(at(.133, 3.11), .692, .071, .076, zinc, yaw);
  p.box(at(.108, 5.76), .764, .067, .092, zinc, yaw);
  p.box(at(.231, 5.87), .17, .173, .479, dark, yaw, 'plastic');
  p.box(at(-.109, 5.52), .159, .136, .44, clamp, yaw, 'plastic');
  p.cable(new THREE.CatmullRomCurve3([
    at(.229, 5.86, -.18), at(.29, 5.64, -.273), at(.279, 5.201, -.239),
    at(.208, 5.028, -.077), at(.156, 4.96), at(.158, 4.64, -.14),
  ]), .018, 16);
  for (const h of [3.14, 3.74, 4.91, 5.34]) {
    p.box(at(.146, h), .112, .04, .087, zinc, yaw);
  }
}

function bundle(p: Parts, start: V, end: V, sag: number, right: V) {
  // One heavy core and the thinner parallel conductors, tied around the
  // sagged centreline. Keep the split visible in a near pedestrian view.
  const at = (a: V, dx: number, dh: number) => a.clone().addScaledVector(right, dx).addScaledVector(up, dh);
  p.span(start, end, sag, .033);
  p.span(at(start, .042, .012), at(end, .042, .012), sag + .006, .015, dark);
  p.span(at(start, 0, .045), at(end, 0, .045), sag + .011, .013, dark);
  p.span(at(start, -.042, .013), at(end, -.042, .013), sag + .018, .016);
  p.span(at(start, -.04, .081), at(end, -.04, .081), sag + .045, .011);
  const sample = (t: number) => {
    const q = start.clone().lerp(end, t);
    q.y += .005 - sag * 4 * t * (1 - t);
    return q;
  };
  const length = start.distanceTo(end);
  for (let d = 1.12; d < length - .38; d += 2.68) {
    p.rod(sample(d / length), sample((d + .061) / length), .058, 0x57554f, 'rubber', .058, 8);
  }
}

// Wall contact coordinates are projected to the mapped face. The base plate
// laps the wall, the insulators and cable ends are on its street side.
function wallPlate(p: Parts, a: V, dir: number, low: number, high: number) {
  const eye = (height: number) => a.clone().add(v(.24 * dir, height, 0));
  p.box(a.clone().add(v(.025 * dir, (low + high) / 2, 0)), .117, high - low + .165, .182, clamp);
  for (const h of [low, high]) {
    p.rod(a.clone().add(v(0, h, 0)), eye(h), .031, zinc);
    p.rod(eye(h - .047), eye(h + .047), .04, dark, 'plastic');
  }
  p.rod(eye(low), eye(high), .021, clamp);
  return eye;
}

function buildSite(site: DistrictUtilitySite, H: Floor) {
  const group = new THREE.Group();
  group.name = 'district-utility/' + site.id;
  const [x, z] = site.posts[0];
  group.position.set(x, 0, z);
  const foot = ([wx, wz]: readonly [number, number]) => v(wx - x, H(wx, wz), wz - z);
  const [a, b, c] = site.posts.map(foot);
  const forward = v(b.x - a.x, 0, b.z - a.z).normalize();
  const right = v(forward.z, 0, -forward.x);
  const yaw = Math.atan2(forward.x, forward.z);
  const frame = (o: V): Frame => (dx, h, dz = 0) =>
    o.clone().addScaledVector(right, dx).addScaledVector(up, h).addScaledVector(forward, dz);
  const A = frame(a), B = frame(b), C = frame(c);
  const parts = new Parts();
  concretePost(parts, a, A, yaw, true);
  concretePost(parts, b, B, yaw, false);
  commPost(parts, c, C, yaw);
  for (const pin of highPins) parts.span(A(pin, highLevel, .156), B(pin, highLevel, -.156), .285, .014);
  for (const pin of lowerPins) parts.span(A(pin, lowerLevel, .156), B(pin, lowerLevel, -.156), .335, .012, dark);
  const seatA = A(-.279, 5.832), seatB = B(.227, 6.042);
  bundle(parts, C(.231, 5.87, .205), seatA, .049, right);
  bundle(parts, seatA, seatB, .318, right);
  for (const [station, dx, shelf] of [[A, -.279, 5.76], [B, .227, 5.97]] as const) {
    parts.box(station(dx, shelf + .066), .16, .076, .129, clamp, yaw);
    parts.box(station(dx, shelf + .132), .144, .057, .082, dark, yaw, 'rubber');
  }

  const east = wallPlate(parts, foot(site.eastContact), -1, 7.12, 8.13);
  const west = wallPlate(parts, foot(site.westContact), 1, 5.44, 5.576);
  for (const [h, sag, r] of [[7.12, .547, .022], [7.88, .38, .01], [8.01, .347, .01], [8.13, .30, .009]]) {
    parts.rod(A(0, h - .025), A(0, h + .025), .149, clamp, 'steel', .149, 16);
    parts.rod(A(.115, h), A(.29, h), .026, clamp);
    parts.rod(A(.26, h), A(.315, h), .044, dark, 'plastic');
    parts.span(A(.3, h), east(h), sag, r);
  }
  for (const h of [5.44, 5.576]) parts.span(C(-.16, h), west(h), .124, .017);

  parts.finish(group);
  group.userData.utility = {
    posts: site.posts.length, spans: parts.spans,
    feet: [a, b, c].map(f => [x + f.x, f.y, z + f.z]),
  };
  return group;
}

// Distinct Seoreung-ro support family. None of the diagonal sleeves, cabinet
// positions, wall drops or Eungam crossing geometry are shared with this site.
function buildRun(site: DistrictUtilityRun, H: Floor) {
  const [x, z] = site.posts[0];
  const g = new THREE.Group();
  g.name = 'district-utility/' + site.id;
  g.position.set(x, 0, z);
  const feet = site.posts.map(([u, w]) => v(u - x, H(u, w), w - z));
  const forward = v(feet[2].x, 0, feet[2].z).normalize();
  const right = v(forward.z, 0, -forward.x);
  const yaw = Math.atan2(forward.x, forward.z);
  const frames = feet.map((o): Frame => (dx, h, dz = 0) =>
    o.clone().addScaledVector(right, dx).addScaledVector(up, h).addScaledVector(forward, dz));
  const p = new Parts();
  const levels = site.levels;
  const pins = [-.835, -.28, .845];
  const lower = [5.87, 5.74, 5.66];

  for (let i = 0; i < 4; i++) {
    const at = frames[i], y = levels[i];
    p.rod(at(0, -.3), at(0, y + .47), radii[i], 0xbdb6a6, 'concrete', .113, 18);
    p.rod(at(0, -.085), at(0, 2.17), radii[i] + .005, 0x736e66, 'rubber', radii[i] - .006, 18);
    p.rod(at(0, 2.135), at(0, 2.294), radii[i] - .002, 0x91bfb1, 'plastic', radii[i] - .002, 18);
    p.rod(at(0, 2.105), at(0, 2.145), radii[i] - .002, clamp, 'steel', radii[i] - .002, 18);

    // Upper crossarms with ribbed pins. On the far side the carriageway
    // runs in +forward and the slot for the low cables faces -right.
    const dz = i === 2 ? -.139 : .139;
    p.box(at(0, y - .284, dz), 2.124, .084, .081, zinc, yaw);
    p.rod(at(0, y - .342), at(0, y - .208), .143, clamp);
    if (i === 0 || i === 3) p.box(at(0, y - .284, -dz), 2.124, .084, .081, zinc, yaw);
    p.rod(at(0, y - .64), at(-.71, y - .284, dz), .025);
    for (const dx of pins) {
      p.rod(at(dx, y - .284, dz), at(dx, y + .021, dz), .036, dark);
      for (let j = 0; j < 3; j++) {
        const h = y - .21 + j * .052;
        p.rod(at(dx, h, dz), at(dx, h + .033, dz), .061, dark, 'plastic', .039);
      }
      p.rod(at(dx, y, dz - .085), at(dx, y, dz + .085), .032, clamp);
    }
    if (i < 3) {
      const shelf = lower[i];
      p.box(at(-.208, shelf + .01), .81, .091, .104, zinc, yaw);
      p.rod(at(0, shelf - .362), at(-.524, shelf), .027, clamp);
      p.rod(at(-.565, shelf), at(-.565, shelf + .42), .024, zinc);
      p.rod(at(-.162, shelf + .36), at(-.565, shelf + .36), .023, clamp);
      p.rod(at(0, shelf + .315), at(0, shelf + .409), .168, clamp, 'steel', .168, 16);
      p.box(at(-.446, shelf + .173), .08, .334, .094, dark, yaw, 'plastic');
    }
    if (i === 0 || i === 1) {
      // Pale cylindrical tank hung from a strapped frame, seen in pan 000/060/104.
      const h = i === 0 ? 8.27 : 8.34;
      for (const dy of [-.45, .03]) {
        p.box(at(-.11, h + dy, -.29), .169, .075, .865, zinc, yaw);
        p.rod(at(0, h + dy - .048), at(0, h + dy + .048), .165, clamp, 'steel', .165, 16);
      }
      p.rod(at(-.11, h - .45, -.663), at(-.11, h + .073, -.663), .032, zinc);
      p.rod(at(-.11, h, -.47), at(-.11, h + .774, -.47), .248, 0xd1d1bc, 'plastic', .249, 16);
      for (const dy of [.024, .72]) p.rod(at(-.11, h + dy, -.47), at(-.11, h + dy + .055, -.47), .27, zinc, 'steel', .27, 16);
      p.rod(at(-.11, h + .768, -.47), at(-.11, h + .908, -.47), .045, dark, 'plastic');
      p.cable(new THREE.CatmullRomCurve3([
        at(-.11, h + .903, -.47), at(-.14, h + 1.06, -.334), at(-.077, h + .89, -.1),
      ]), .014, 9);
    }
  }

  for (let i = 0; i < 2; i++) {
    const a = frames[i], b = frames[i + 1];
    const dz = i === 0 ? .139 : -.139;
    for (const dx of pins) p.span(a(dx, levels[i], .139), b(dx, levels[i+1], dz), i === 0 ? .277 : .104, .014);
    for (const [dh, radius] of [[.084, .023], [.175, .016], [.29, .012]]) {
      p.span(a(-.446, lower[i] + dh), b(-.446, lower[i+1] + dh), i === 0 ? .206 : .091, radius);
    }
  }

  const D = frames[3];
  // Hospital side. The feeder disappears into the canopy in pan 153/213.
  // End each visible downlead at the equipment on this pole.
  p.box(D(.164, 11.61), .66, .36, .464, zinc, yaw);
  p.box(D(.164, 11.832), .727, .094, .51, clamp, yaw);
  for (let i = 0; i < pins.length; ++i) {
    const dx = pins[i];
    p.cable(new THREE.CatmullRomCurve3([
      D(dx, levels[3], .139), D(dx, levels[3] + .153, .366),
      D(dx, 11.697, .494), D((i - 1) * .207 + .164, 11.597, .204),
    ]), .016, 12);
  }
  p.box(D(.104, 5.085, -.199), .279, .88, .232, 0xb7b8af, yaw);
  p.box(D(.104, 5.085, -.325), .254, .831, .03, 0xc7c7bf, yaw);
  for (const h of [3.12, 4.356, 5.783, 7.18, 8.25, 9.83, 11.356]) {
    const r = .195 - h * .005;
    p.rod(D(0,h), D(0,h+.057), r, clamp, 'steel', r, 14);
  }
  p.rod(D(.166, 1.29), D(.166, 5.965), .035, zinc);
  p.box(D(.167, 1.37), .156, .204, .17, zinc, yaw);
  p.box(D(.267, 8.275), .715, .059, .101, zinc, yaw);
  p.rod(D(.576, 7.6), D(.576, 8.275), .032);
  p.rod(D(.576, 7.6), D(0, 7.6), .028);
  for (const dx of [.229, .29]) {
    p.cable(new THREE.CatmullRomCurve3([
      D(.256, 11.517, .17), D(dx+.24, 10.939, .174), D(dx+.18, 9.013, .207),
      D(dx+.074, 8.263), D(.156, 6.28, .145), D(dx+.204, 4.63, .166),
      D(.164, 3.123, .048),
    ]), .032, 24);
  }

  p.finish(g);
  g.userData.utility = {
    posts: feet.length, spans: p.spans,
    feet: feet.map(f => [x + f.x, f.y, z + f.z]),
  };
  return g;
}

// The near post owns the complete support group, so adjacent chunk arrivals
// cannot duplicate a cable, rebuild another group's foot or leave half a span.
export function buildDistrictUtility(g: THREE.Group, x0: number, z0: number, size: number, H: Floor) {
  for (const site of surveys) {
    const [x, z] = site.posts[0];
    if (x >= x0 && x < x0 + size && z >= z0 && z < z0 + size) {
      g.add('eastContact' in site ? buildSite(site, H) : buildRun(site, H));
    }
  }
}
