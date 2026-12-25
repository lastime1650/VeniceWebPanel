// 소품: 휴대폰, 우산, 자동차 (절차적 모델)
import * as THREE from 'three';
import { toon, toonGradient } from './toon';
import { isReal } from '../render/realism';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** 휴대폰 (화면이 -z, 뒷면 카메라가 +z 쪽) */
export function makePhone() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.15, 0.008), toon('#e8dfe6', { kind: 'plastic' }));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.066, 0.142), new THREE.MeshBasicMaterial({ color: '#9fc7ff' }));
  screen.position.z = -0.0042;
  screen.rotation.y = Math.PI;
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.003, 12), toon('#222'));
  lens.rotation.x = Math.PI / 2;
  lens.position.set(-0.02, 0.055, 0.0055);
  g.add(body, screen, lens);
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

/** 우산: open(0~1)로 펴고 접음. 원점 = 손잡이(손 위치), +y = 우산대 방향 */
export class Umbrella {
  readonly group = new THREE.Group();
  private canopy: THREE.Mesh;
  private ribs: THREE.LineSegments;
  open = 0;
  private openGoal = 0;
  readonly length = 0.9;

  constructor(color = '#ff8fb8') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, this.length, 8), toon('#5b5b66', { kind: 'metal' }));
    shaft.position.y = this.length / 2;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.011, 8, 16, Math.PI), toon('#7a4b3a'));
    handle.rotation.z = Math.PI;
    handle.position.set(0.035, -0.02, 0);
    // 캐노피: 8각 원뿔, 아래가 열린 형태
    const geo = new THREE.ConeGeometry(0.56, 0.28, 8, 1, true);
    const mat = toon(color, { key: `umbrella-${color}`, kind: 'fabric' }).clone();
    mat.side = THREE.DoubleSide;
    this.canopy = new THREE.Mesh(geo, mat);
    this.canopy.position.y = this.length - 0.05;
    const rimPts: number[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      rimPts.push(0, 0.14, 0, Math.cos(a) * 0.56, -0.14, Math.sin(a) * 0.56);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rimPts, 3));
    this.ribs = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#c75c86' }));
    this.canopy.add(this.ribs);
    this.group.add(shaft, handle, this.canopy);
    this.group.traverse((o) => { o.castShadow = true; });
    this.group.visible = false;
    this.apply();
  }

  setOpen(on: boolean) { this.openGoal = on ? 1 : 0; if (on) this.group.visible = true; }
  get isOpen() { return this.openGoal > 0.5; }

  update(dt: number) {
    // 펼 때는 탁 펴지고(0.5초), 접을 때는 천천히
    const sp = this.openGoal > this.open ? 2.2 : 1.4;
    this.open += Math.sign(this.openGoal - this.open) * Math.min(Math.abs(this.openGoal - this.open), dt * sp);
    this.apply();
  }

  private apply() {
    const o = this.open;
    const e = o * o * (3 - 2 * o);
    // 접힌 우산은 가늘고 길게, 펼치면 넓고 납작하게
    this.canopy.scale.set(0.12 + 0.88 * e, 2.2 - 1.2 * e, 0.12 + 0.88 * e);
    this.canopy.position.y = this.length - 0.05 - 0.25 * (1 - e);
    if (this.openGoal === 0 && o === 0) this.group.visible = false;
  }
}

export type CarKind = 'sedan' | 'taxi' | 'suv' | 'bus' | 'truck';
const CAR_COLORS = ['#f4f4f6', '#c3c8d0', '#2b2f38', '#d9433f', '#3d6fd1', '#f0f0e8', '#7a8794', '#2f6e4f'];
const COLOR_NAMES: Record<string, string> = {
  '#f4f4f6': '흰', '#c3c8d0': '은색', '#2b2f38': '검은', '#d9433f': '빨간', '#3d6fd1': '파란', '#f0f0e8': '흰', '#7a8794': '회색', '#2f6e4f': '초록', '#f2b84b': '주황색', '#3aa36a': '초록',
};

export function makeCar(kind: CarKind, rnd: () => number) {
  const g = new THREE.Group();
  const color = kind === 'taxi' ? '#f2b84b' : kind === 'bus' ? '#3aa36a' : CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)];
  const body = toon(color, { kind: 'paint' });
  const glass = toon('#1f2a36', { kind: 'glass' });
  const dark = toon('#1c1c22', { kind: 'rubber' });
  // 실사: 차체 상자를 둥근 모서리로 (모서리에 하이라이트가 맺혀 실제 차처럼 보임)
  const real = isReal();
  const add = (geo0: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    let geo = geo0;
    const pr = (geo0 as THREE.BoxGeometry).parameters as { width?: number; height?: number; depth?: number } | undefined;
    if (real && geo0.type === 'BoxGeometry' && pr?.width && pr.height && pr.depth && Math.min(pr.width, pr.height, pr.depth) > 0.2) {
      geo = new RoundedBoxGeometry(pr.width, pr.height, pr.depth, 3, Math.min(0.16, Math.min(pr.width, pr.height, pr.depth) * 0.22));
      geo0.dispose();
    }
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  let len = 4.3, wid = 1.8, wheelR = 0.33;
  if (kind === 'bus') {
    len = 11; wid = 2.5; wheelR = 0.5;
    add(new THREE.BoxGeometry(len, 2.6, wid), body, 0, 1.75, 0);
    add(new THREE.BoxGeometry(len - 1.2, 0.9, wid + 0.02), glass, 0.2, 2.2, 0);
    add(new THREE.BoxGeometry(0.05, 1.3, wid - 0.3), glass, len / 2 + 0.01, 2.0, 0);
    add(new THREE.BoxGeometry(len + 0.02, 0.25, wid + 0.02), toon('#f4f4f4'), 0, 1.0, 0);
  } else if (kind === 'truck') {
    len = 6.2; wid = 2.1; wheelR = 0.42;
    add(new THREE.BoxGeometry(1.9, 1.9, wid), body, len / 2 - 0.95, 1.45, 0);
    add(new THREE.BoxGeometry(0.05, 0.8, wid - 0.3), glass, len / 2 + 0.01, 1.85, 0);
    add(new THREE.BoxGeometry(len - 2.0, 2.1, wid), toon('#e9e2d0', { kind: 'metal' }), -1.0, 1.55, 0);
  } else {
    const h = kind === 'suv' ? 0.95 : 0.75;
    add(new THREE.BoxGeometry(len, h, wid), body, 0, 0.35 + h / 2, 0);
    const cabinL = kind === 'suv' ? 2.8 : 2.2;
    add(new THREE.BoxGeometry(cabinL, 0.62, wid - 0.12), glass, -0.2, 0.35 + h + 0.31, 0);
    add(new THREE.BoxGeometry(cabinL - 0.3, 0.08, wid - 0.16), body, -0.2, 0.35 + h + 0.64, 0);
    if (kind === 'taxi') {
      const sign = add(new THREE.BoxGeometry(0.5, 0.18, 0.25), toon('#ffffff'), -0.2, 0.35 + h + 0.77, 0);
      sign.castShadow = false;
    }
  }
  // 바퀴
  const wheelGeo = new THREE.CylinderGeometry(wheelR, wheelR, 0.25, 14);
  wheelGeo.rotateX(Math.PI / 2);
  for (const sx of [len / 2 - wheelR * 1.6, -len / 2 + wheelR * 1.6]) for (const sz of [wid / 2 - 0.1, -wid / 2 + 0.1]) {
    add(wheelGeo, dark, sx, wheelR, sz);
    if (real) {
      // 휠 (은색 금속)
      const hub = new THREE.CylinderGeometry(wheelR * 0.62, wheelR * 0.62, 0.02, 16);
      hub.rotateX(Math.PI / 2);
      add(hub, toon('#b8bcc2', { kind: 'metal' }), sx, wheelR, sz + Math.sign(sz) * 0.126);
    }
  }
  // 전조등·후미등
  const lamp = new THREE.BoxGeometry(0.06, 0.12, 0.3);
  // 후미등은 차마다 따로 (브레이크를 밟으면 밝아짐)
  // 실사에서는 물리 재질 (밝기는 발광 세기로: 거리에서 emissiveIntensity를 바꿈)
  const tail = isReal()
    ? new THREE.MeshStandardMaterial({ color: '#7a1414', roughness: 0.25, emissive: new THREE.Color('#ff2a2a'), emissiveIntensity: 0.4 })
    : new THREE.MeshToonMaterial({ color: '#d02a2a', gradientMap: toonGradient(), emissive: new THREE.Color('#ff2a2a'), emissiveIntensity: 0.4 });
  for (const sz of [wid / 2 - 0.3, -wid / 2 + 0.3]) {
    add(lamp, toon('#fff7d0', { emissive: 0.5, kind: 'light' }), len / 2 + 0.02, kind === 'bus' ? 0.9 : 0.7, sz);
    add(lamp, tail, -len / 2 - 0.02, kind === 'bus' ? 0.9 : 0.7, sz);
  }
  return { group: g, length: len, width: wid, colorName: COLOR_NAMES[color] ?? '', tail };
}
