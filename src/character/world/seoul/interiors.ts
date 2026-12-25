/**
 * 창 안의 방 (interior mapping, GTA5·스파이더맨식)
 *
 *  실제 3D 방(가구·조명·바닥재)을 24개 만들어, 창 앞(창에서 방 깊이 × ROOM_EYE 밖, 창 가운데 높이)에서 창을 꼭 채우게
 *  한 장씩 찍어 큰 그림(아틀라스)에 모아 둔다 (스파이더맨 2식 2D 실내 그림). 외벽 셰이더는 창마다 방 상자와
 *  시선의 교점을 구하고, 그 교점을 같은 찍은 자리에서 다시 투영해 그림을 읽는다 → 보는 각도에 따라 벽·바닥·천장이
 *  입체로 움직이고, 찍은 자리 근처(길에서 보는 자리)에서는 가구도 거의 맞게 보임. 방 모형은 그리지 않음 (들어갈 수 없음).
 *
 *  방 좌표 (찍을 때): x 오른쪽(밖에서 볼 때), y 위, z 바깥(창 +d/2, 뒷벽 -d/2). 앞벽(창 벽)은 만들지 않음.
 */
import * as THREE from 'three';

export const ROOM_TW = 512, ROOM_TH = 256;   // 방 한 장 (가로, 세로 px)
export const ROOM_COLS = 4;                   // 아틀라스 가로 방 수
export const ROOM_ATLAS = 2048;               // 4 × 8 = 32칸
/** 종류별 방 번호 범위: [첫 번호, 개수] — 0 집, 1 가게, 2 사무·교실, 3 필로티 주차장 */
export const ROOM_KIND: [number, number][] = [[0, 8], [8, 10], [18, 4], [22, 2]];
/** 종류별 방 틀 크기 (폭, 높이, 깊이 m) — 셰이더는 실제 칸 크기를 이 틀에 맞춰 늘림 */
/** 찍는 자리: 창에서 (방 깊이 × 이 값) 밖 */
export const ROOM_EYE = 1.2;
export const ROOM_DIMS: [number, number, number][] = [[6, 2.7, 5], [5, 3.2, 7], [8, 3.2, 8], [6, 3.0, 7]];

const placeholder = (() => { const t = new THREE.DataTexture(new Uint8Array([90, 86, 80, 255]), 1, 1); t.needsUpdate = true; return t; })();
/** 모든 외벽 재질이 같이 쓰는 uniform (구워지면 value가 바뀜) */
export const ROOMS_UNIFORM: { value: THREE.Texture } = { value: placeholder };
export const ROOMS_READY: { value: number } = { value: 0 };

// ── 그림 재질 (캔버스)
function cv(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, rep: [number, number] = [1, 1]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep[0], rep[1]);
  t.anisotropy = 4;
  return t;
}
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

function woodFloor(base: string, dark = 0.25) {
  return cv(256, 256, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 8; r++) {
      const off = (r * 97) % 256;
      for (let k = -1; k < 3; k++) {
        const x = off + k * 128;
        g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,240,220'},${0.05 + rnd() * 0.1})`;
        g.fillRect(x, r * 32, 128, 32);
        for (let s = 0; s < 6; s++) { g.strokeStyle = `rgba(60,35,15,${0.05 + rnd() * 0.08})`; g.beginPath(); const y = r * 32 + 4 + rnd() * 24; g.moveTo(x, y); g.bezierCurveTo(x + 40, y + rnd() * 4 - 2, x + 80, y + rnd() * 4 - 2, x + 128, y); g.stroke(); }
        g.fillStyle = `rgba(30,18,8,${dark})`; g.fillRect(x, r * 32, 1.5, 32);
      }
      g.fillStyle = `rgba(30,18,8,${dark})`; g.fillRect(0, r * 32, 256, 1.5);
    }
  }, [3, 3]);
}
function tileFloor(base: string, line: string, n = 4) {
  return cv(256, 256, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 256, 256);
    const s = 256 / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${rnd() * 0.06})`; g.fillRect(i * s, j * s, s, s); }
    g.strokeStyle = line; g.lineWidth = 2;
    for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, 256); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(256, i * s); g.stroke(); }
  }, [4, 4]);
}
function wallpaper(base: string, kind: 'plain' | 'stripe' | 'dots' | 'panel') {
  return cv(128, 128, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 128, 128);
    if (kind === 'stripe') for (let x = 0; x < 128; x += 16) { g.fillStyle = 'rgba(0,0,0,0.04)'; g.fillRect(x, 0, 8, 128); }
    if (kind === 'dots') for (let x = 8; x < 128; x += 16) for (let y = 8; y < 128; y += 16) { g.fillStyle = 'rgba(0,0,0,0.05)'; g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill(); }
    if (kind === 'panel') { g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2; g.strokeRect(1, 1, 126, 126); }
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? 0 : 255},${rnd() < 0.5 ? 0 : 255},${rnd() < 0.5 ? 0 : 255},0.025)`; g.fillRect(rnd() * 128, rnd() * 128, 2, 2); }
  }, [4, 2]);
}
function products(rows: number, bright = 1) {
  return cv(256, 256, (g) => {
    g.fillStyle = '#f2f0ea'; g.fillRect(0, 0, 256, 256);
    const rh = 256 / rows;
    for (let r = 0; r < rows; r++) {
      let x = 2;
      while (x < 254) {
        const w = 8 + rnd() * 18, h = rh * (0.45 + rnd() * 0.42);
        const hue = Math.floor(rnd() * 360);
        g.fillStyle = `hsl(${hue},${50 + rnd() * 40}%,${(35 + rnd() * 35) * bright}%)`;
        g.fillRect(x, r * rh + rh - 6 - h, w - 1.5, h);
        g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x + 2, r * rh + rh - 6 - h * 0.7, w - 6, h * 0.18);
        x += w;
      }
      g.fillStyle = '#b8b4aa'; g.fillRect(0, r * rh + rh - 6, 256, 6);
    }
  });
}
function clothes() {
  return cv(256, 128, (g) => {
    g.fillStyle = '#e8e4dc'; g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#777'; g.fillRect(0, 8, 256, 3);
    let x = 4;
    while (x < 250) { const w = 6 + rnd() * 7; g.fillStyle = `hsl(${rnd() * 360},${20 + rnd() * 50}%,${25 + rnd() * 50}%)`; g.fillRect(x, 11, w - 1, 70 + rnd() * 40); x += w; }
  });
}
function books() {
  return cv(256, 256, (g) => {
    g.fillStyle = '#6b4a30'; g.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 5; r++) {
      let x = 6;
      g.fillStyle = '#3e2a1a'; g.fillRect(0, r * 51.2 + 2, 256, 49);
      while (x < 248) { const w = 4 + rnd() * 7, h = 30 + rnd() * 16; if (rnd() < 0.08) { x += 12; continue; } g.fillStyle = `hsl(${rnd() * 360},${25 + rnd() * 40}%,${20 + rnd() * 45}%)`; g.fillRect(x, r * 51.2 + 49 - h, w - 1, h); x += w; }
      g.fillStyle = '#7a5838'; g.fillRect(0, r * 51.2 + 48, 256, 4);
    }
  });
}
function board(bg: string, fg: string, lines: string[], font = 22) {
  return cv(256, 160, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, 256, 160);
    g.fillStyle = fg; g.font = `600 ${font}px "Noto Sans KR", "Malgun Gothic", sans-serif`; g.textBaseline = 'top';
    lines.forEach((l, i) => g.fillText(l, 14, 12 + i * (font + 8)));
  });
}
function poster(hue: number) {
  return cv(128, 180, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 180); gr.addColorStop(0, `hsl(${hue},60%,60%)`); gr.addColorStop(1, `hsl(${(hue + 40) % 360},50%,30%)`);
    g.fillStyle = gr; g.fillRect(0, 0, 128, 180);
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(64, 80, 30, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(16, 140, 96, 10); g.fillRect(28, 156, 72, 6);
  });
}

// ── 재질
const mats = new Map<string, THREE.Material>();
function M(color: string, rough = 0.8, metal = 0, map?: THREE.Texture, emissive?: string) {
  const k = `${color}|${rough}|${metal}|${map?.uuid ?? ''}|${emissive ?? ''}`;
  let m = mats.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, map: map ?? null, emissive: emissive ?? '#000000', emissiveIntensity: emissive ? 1.6 : 0 }); mats.set(k, m); }
  return m;
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
const SPH = new THREE.SphereGeometry(0.5, 14, 10);

class Room {
  g = new THREE.Group();
  constructor(public w: number, public h: number, public d: number) {}
  get fy() { return -this.h / 2; }
  /** 상자: 바닥 기준 (x, y=아래 높이, z) */
  box(sx: number, sy: number, sz: number, x: number, y: number, z: number, m: THREE.Material, ry = 0) {
    const o = new THREE.Mesh(BOX, m); o.scale.set(sx, sy, sz); o.position.set(x, this.fy + y + sy / 2, z); o.rotation.y = ry; this.g.add(o); return o;
  }
  cyl(r: number, hgt: number, x: number, y: number, z: number, m: THREE.Material) {
    const o = new THREE.Mesh(CYL, m); o.scale.set(r * 2, hgt, r * 2); o.position.set(x, this.fy + y + hgt / 2, z); this.g.add(o); return o;
  }
  ball(r: number, x: number, y: number, z: number, m: THREE.Material, sy = 1) {
    const o = new THREE.Mesh(SPH, m); o.scale.set(r * 2, r * 2 * sy, r * 2); o.position.set(x, this.fy + y, z); this.g.add(o); return o;
  }
  /** 벽에 붙인 판 (뒷벽 'b', 왼벽 'l', 오른벽 'r'): 가운데 위치 (가로 a, 높이 y) */
  panel(wall: 'b' | 'l' | 'r', a: number, y: number, pw: number, ph: number, m: THREE.Material, off = 0.02) {
    const { w, d } = this;
    const o = new THREE.Mesh(BOX, m);
    if (wall === 'b') { o.scale.set(pw, ph, 0.03); o.position.set(a, this.fy + y, -d / 2 + off); }
    else { o.scale.set(0.03, ph, pw); o.position.set(wall === 'l' ? -w / 2 + off : w / 2 - off, this.fy + y, a); }
    this.g.add(o); return o;
  }
  shell(wallM: THREE.Material, floorM: THREE.Material, ceilM: THREE.Material, base = '#e8e4dc') {
    const { w, h, d } = this;
    const add = (geo: THREE.PlaneGeometry, m: THREE.Material, p: [number, number, number], r: [number, number, number]) => { const o = new THREE.Mesh(geo, m); o.position.set(...p); o.rotation.set(...r); o.userData.keep = true; this.g.add(o); };
    add(new THREE.PlaneGeometry(w, h), wallM, [0, 0, -d / 2], [0, 0, 0]);
    add(new THREE.PlaneGeometry(d, h), wallM, [-w / 2, 0, 0], [0, Math.PI / 2, 0]);
    add(new THREE.PlaneGeometry(d, h), wallM, [w / 2, 0, 0], [0, -Math.PI / 2, 0]);
    add(new THREE.PlaneGeometry(w, d), floorM, [0, -h / 2, 0], [-Math.PI / 2, 0, 0]);
    add(new THREE.PlaneGeometry(w, d), ceilM, [0, h / 2, 0], [Math.PI / 2, 0, 0]);
    // 걸레받이
    const sk = M(base, 0.6);
    this.box(w, 0.08, 0.02, 0, 0, -d / 2 + 0.01, sk);
    this.box(0.02, 0.08, d, -w / 2 + 0.01, 0, 0, sk);
    this.box(0.02, 0.08, d, w / 2 - 0.01, 0, 0, sk);
  }
  /** 천장 조명 (판 또는 둥근 등) */
  ceilLight(x: number, z: number, sx: number, sz: number, round = false, color = '#fff6e6') {
    const m = M('#ffffff', 0.5, 0, undefined, color);
    if (round) this.cyl(Math.max(sx, sz) / 2, 0.04, x, this.h - 0.05, z, m);
    else this.box(sx, 0.03, sz, x, this.h - 0.04, z, m);
  }
}

// ── 가구 조각
function sofa(r: Room, x: number, z: number, w: number, color: string, ry = 0) {
  const g = new THREE.Group(); const m = M(color, 0.95);
  const add = (sx: number, sy: number, sz: number, px: number, py: number, pz: number) => { const o = new THREE.Mesh(BOX, m); o.scale.set(sx, sy, sz); o.position.set(px, py + sy / 2, pz); g.add(o); };
  add(w, 0.42, 0.9, 0, 0, 0); add(w, 0.45, 0.22, 0, 0.42, -0.34); add(0.2, 0.25, 0.9, -w / 2 + 0.1, 0.42, 0); add(0.2, 0.25, 0.9, w / 2 - 0.1, 0.42, 0);
  for (let i = 0; i < 2; i++) { const c = new THREE.Mesh(BOX, M(pick(['#d9c9a8', '#8a9bb0', '#c47a5a', '#e8e0d0']), 0.95)); c.scale.set(0.4, 0.38, 0.14); c.position.set((i - 0.5) * w * 0.5, 0.65, -0.18); c.rotation.x = -0.25; g.add(c); }
  g.position.set(x, r.fy, z); g.rotation.y = ry; r.g.add(g);
}
function table(r: Room, x: number, z: number, w: number, d: number, hgt: number, top: THREE.Material, leg = M('#333', 0.5, 0.4)) {
  r.box(w, 0.04, d, x, hgt - 0.04, z, top);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) r.box(0.04, hgt - 0.04, 0.04, x + sx * (w / 2 - 0.05), 0, z + sz * (d / 2 - 0.05), leg);
}
function chair(r: Room, x: number, z: number, m: THREE.Material, ry = 0) {
  const o1 = r.box(0.42, 0.04, 0.42, x, 0.44, z, m);
  const o2 = r.box(0.42, 0.42, 0.04, x - Math.sin(ry) * 0.2, 0.48, z - Math.cos(ry) * 0.2, m); o2.rotation.y = ry; o1.rotation.y = ry;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) r.box(0.03, 0.44, 0.03, x + sx * 0.18, 0, z + sz * 0.18, M('#2a2a2a', 0.5, 0.5));
}
function plant(r: Room, x: number, z: number, s = 1) {
  r.cyl(0.18 * s, 0.35 * s, x, 0, z, M('#d8d2c6', 0.7));
  const leaf = M(pick(['#3f6b35', '#2f5a2c', '#4d7a3e']), 0.9);
  for (let i = 0; i < 5; i++) r.ball(0.22 * s, x + (rnd() - 0.5) * 0.25 * s, (0.55 + rnd() * 0.5) * s, z + (rnd() - 0.5) * 0.25 * s, leaf, 1.3);
}
function lamp(r: Room, x: number, z: number) {
  r.cyl(0.015, 1.5, x, 0, z, M('#222', 0.4, 0.6));
  r.cyl(0.2, 0.3, x, 1.45, z, M('#f4ecd8', 0.8, 0, undefined, '#ffe2b0'));
}
function tv(r: Room, wall: 'b' | 'l' | 'r', a: number, y: number, w = 1.4) {
  r.panel(wall, a, y, w, w * 0.58, M('#0b0d10', 0.15, 0.3), 0.05);
}
function shelfUnit(r: Room, x: number, z: number, w: number, hgt: number, dpt: number, front: THREE.Texture, ry = 0) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(BOX, M('#ece9e2', 0.6)); body.scale.set(w, hgt, dpt); body.position.y = hgt / 2; g.add(body);
  for (const s of [1, -1]) { const f = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.98, hgt * 0.92), M('#ffffff', 0.7, 0, front)); f.position.set(0, hgt * 0.48, s * (dpt / 2 + 0.005)); f.rotation.y = s > 0 ? 0 : Math.PI; g.add(f); }
  g.position.set(x, r.fy, z); g.rotation.y = ry; r.g.add(g);
}
function car(r: Room, x: number, z: number, color: string, ry = 0) {
  const g = new THREE.Group(); const body = M(color, 0.35, 0.5);
  const b = new THREE.Mesh(BOX, body); b.scale.set(1.8, 0.7, 4.4); b.position.y = 0.55; g.add(b);
  const c = new THREE.Mesh(BOX, M('#1b2228', 0.1, 0.6)); c.scale.set(1.6, 0.55, 2.3); c.position.set(0, 1.15, -0.2); g.add(c);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const w = new THREE.Mesh(CYL, M('#111', 0.8)); w.scale.set(0.64, 0.22, 0.64); w.rotation.z = Math.PI / 2; w.position.set(sx * 0.85, 0.32, sz * 1.35); g.add(w); }
  g.position.set(x, r.fy, z); g.rotation.y = ry; r.g.add(g);
}
/** 방 안 사람 — 사용자 요청으로 아직 넣지 않음 (켜려면 true) */
const PEOPLE = false;
function person(r: Room, x: number, z: number, shirt: string, seated = false) {
  if (!PEOPLE) return;
  const skin = M('#d9b08c', 0.8), pants = M(pick(['#2a3040', '#3a3a3a', '#5a4a3a']), 0.9), top = M(shirt, 0.9);
  const base = seated ? 0.45 : 0;
  if (!seated) { r.box(0.14, 0.8, 0.16, x - 0.1, 0, z, pants); r.box(0.14, 0.8, 0.16, x + 0.1, 0, z, pants); }
  else r.box(0.36, 0.14, 0.45, x, 0.44, z + 0.1, pants);
  r.box(0.42, 0.62, 0.24, x, base + (seated ? 0.1 : 0.8), z, top);
  r.ball(0.12, x, base + (seated ? 0.86 : 1.56), z, skin, 1.15);
  r.ball(0.125, x, base + (seated ? 0.9 : 1.6), z + 0.02, M('#1c1714', 0.9), 0.9);
}

// ── 방 24개
type Build = (r: Room) => void;
const homeWall = () => M(pick(['#efe9df', '#e9e4da', '#f2efe8', '#e5e8e4', '#efe6da']), 0.9, 0, wallpaper(pick(['#efe9df', '#f2efe8', '#e8e2d6']), pick(['plain', 'stripe', 'dots'] as const)));
const BUILDS: Build[] = [
  // 0 거실: 소파는 뒷벽, TV는 왼벽
  (r) => {
    r.shell(homeWall(), M('#a77d55', 0.55, 0, woodFloor('#b08458')), M('#f4f2ee', 0.9));
    sofa(r, 0, -r.d / 2 + 0.5, 2.4, '#8d8f93');
    r.box(2.2, 0.01, 1.6, 0, 0, -0.6, M('#c9bba2', 1));
    table(r, 0, -0.7, 1.0, 0.5, 0.4, M('#5b4330', 0.5));
    r.box(0.45, 0.45, 2.0, -r.w / 2 + 0.25, 0, -0.5, M('#e9e5dc', 0.5)); tv(r, 'l', -0.5, 1.25, 1.5);
    r.panel('b', 0, 1.85, 1.1, 0.7, M('#ffffff', 0.7, 0, poster(200)));
    plant(r, r.w / 2 - 0.5, -r.d / 2 + 0.5); lamp(r, -1.6, -r.d / 2 + 0.4);
    r.ceilLight(0, -0.5, 0.6, 0.6, true);
  },
  // 1 거실: 책장 뒷벽, 식탁
  (r) => {
    r.shell(homeWall(), M('#8a6a4a', 0.55, 0, woodFloor('#8f6b48')), M('#f4f2ee', 0.9));
    r.panel('b', -1.2, 1.1, 2.2, 2.0, M('#ffffff', 0.8, 0, books()), 0.18);
    r.box(2.2, 2.1, 0.32, -1.2, 0, -r.d / 2 + 0.16, M('#5e4128', 0.7));
    r.panel('b', -1.2, 1.1, 2.1, 1.95, M('#ffffff', 0.8, 0, books()), 0.33);
    table(r, 1.3, -1.0, 1.4, 0.8, 0.74, M('#d8c6a8', 0.5));
    chair(r, 0.9, -0.45, M('#efe8dc', 0.6), Math.PI); chair(r, 1.7, -0.45, M('#efe8dc', 0.6), Math.PI); chair(r, 1.3, -1.55, M('#efe8dc', 0.6));
    r.cyl(0.22, 0.2, 1.3, r.h - 0.75, -1.0, M('#f0e0c0', 0.6, 0, undefined, '#ffd9a0')); r.cyl(0.005, 0.55, 1.3, r.h - 0.55, -1.0, M('#222', 0.5));
    sofa(r, r.w / 2 - 0.5, 0.6, 2.0, '#c2b29a', -Math.PI / 2);
    plant(r, -r.w / 2 + 0.4, 0.5);
  },
  // 2 부엌·식탁
  (r) => {
    r.shell(homeWall(), M('#d6d2ca', 0.35, 0, tileFloor('#d9d5cc', '#bdb7ab', 5)), M('#f4f2ee', 0.9));
    const cab = M('#f1eee8', 0.4), top = M('#4a4846', 0.3, 0.1);
    r.box(r.w - 0.4, 0.86, 0.6, 0, 0, -r.d / 2 + 0.3, cab); r.box(r.w - 0.4, 0.04, 0.62, 0, 0.86, -r.d / 2 + 0.31, top);
    r.box(r.w - 0.4, 0.7, 0.35, 0, 1.55, -r.d / 2 + 0.18, cab);
    r.panel('b', 0, 1.2, r.w - 0.4, 0.6, M('#e8ece8', 0.2, 0, tileFloor('#eef0ec', '#cfd3cf', 8)), 0.01);
    r.box(0.7, 1.9, 0.7, r.w / 2 - 0.5, 0, -r.d / 2 + 0.35, M('#c9ccd0', 0.25, 0.6));
    table(r, -0.3, 0.1, 1.4, 0.8, 0.74, M('#7a5a3c', 0.45));
    for (const [x, z, ry] of [[-0.7, 0.6, Math.PI], [0.1, 0.6, Math.PI], [-0.7, -0.4, 0], [0.1, -0.4, 0]] as [number, number, number][]) chair(r, x, z, M('#3b332c', 0.6), ry);
    r.ceilLight(-0.3, 0.1, 0.9, 0.3, false, '#fff1da');
    person(r, -1.5, -0.6, '#c45b4a');
  },
  // 3 침실
  (r) => {
    r.shell(homeWall(), M('#b48a60', 0.55, 0, woodFloor('#b99067')), M('#f4f2ee', 0.9));
    const bedC = pick(['#f2efe8', '#dfe6ee', '#efe3d6']);
    r.box(1.7, 0.45, 2.1, 0.2, 0, -r.d / 2 + 1.05, M('#6a4c33', 0.7));
    r.box(1.65, 0.2, 2.0, 0.2, 0.45, -r.d / 2 + 1.05, M(bedC, 1));
    r.box(1.7, 1.0, 0.08, 0.2, 0, -r.d / 2 + 0.04, M('#5a3e28', 0.6));
    r.box(0.55, 0.12, 0.35, -0.2, 0.65, -r.d / 2 + 0.35, M('#ffffff', 1)); r.box(0.55, 0.12, 0.35, 0.6, 0.65, -r.d / 2 + 0.35, M('#ffffff', 1));
    r.box(1.6, 0.06, 1.2, 0.2, 0.62, -r.d / 2 + 1.4, M(pick(['#7d8fa8', '#b88a7a', '#8aa08a']), 1));
    r.box(0.45, 0.5, 0.4, -0.95, 0, -r.d / 2 + 0.25, M('#6a4c33', 0.6)); r.cyl(0.13, 0.3, -0.95, 0.5, -r.d / 2 + 0.25, M('#f4ecd8', 0.8, 0, undefined, '#ffd9a0'));
    r.box(0.6, 2.2, 2.4, -r.w / 2 + 0.3, 0, 0.2, M('#ebe6dc', 0.5));
    r.panel('b', 0.2, 1.75, 1.0, 0.6, M('#ffffff', 0.8, 0, poster(30)), 0.03);
    r.ceilLight(0, 0, 0.5, 0.5, true, '#ffe9c8');
  },
  // 4 아이 방 (책상·모니터)
  (r) => {
    r.shell(M('#e6eef2', 0.9, 0, wallpaper('#e6eef2', 'dots')), M('#c79d70', 0.55, 0, woodFloor('#caa077')), M('#f4f2ee', 0.9));
    table(r, -0.8, -r.d / 2 + 0.4, 1.4, 0.65, 0.74, M('#f0ece4', 0.5));
    r.box(0.6, 0.38, 0.03, -0.8, 0.8, -r.d / 2 + 0.25, M('#0b0d10', 0.2, 0.3)); r.box(0.58, 0.34, 0.005, -0.8, 0.82, -r.d / 2 + 0.27, M('#203040', 0.3, 0, undefined, '#3a6a9a'));
    chair(r, -0.8, -r.d / 2 + 1.0, M('#3c6aa8', 0.6), Math.PI);
    r.box(1.0, 1.8, 0.3, 0.8, 0, -r.d / 2 + 0.15, M('#ffffff', 0.6)); r.panel('b', 0.8, 0.9, 0.95, 1.75, M('#ffffff', 0.8, 0, books()), 0.31);
    r.box(1.0, 0.4, 2.0, r.w / 2 - 0.5, 0, 0.3, M('#ffffff', 0.7)); r.box(0.95, 0.15, 1.95, r.w / 2 - 0.5, 0.4, 0.3, M('#f5c6c6', 1));
    r.panel('l', 0, 1.6, 0.6, 0.8, M('#ffffff', 0.7, 0, poster(120)));
    r.ceilLight(0, 0, 0.5, 0.5, true);
  },
  // 5 서재
  (r) => {
    r.shell(M('#e8e2d6', 0.9, 0, wallpaper('#e8e2d6', 'panel')), M('#6e5038', 0.55, 0, woodFloor('#755539', 0.35)), M('#f4f2ee', 0.9));
    for (let i = -1; i <= 1; i++) { r.box(1.6, 2.3, 0.35, i * 1.7, 0, -r.d / 2 + 0.18, M('#4a3322', 0.7)); r.panel('b', i * 1.7, 1.15, 1.5, 2.2, M('#ffffff', 0.8, 0, books()), 0.36); }
    table(r, 0.4, -0.6, 1.6, 0.8, 0.75, M('#3e2a1a', 0.45));
    chair(r, 0.4, -0.05, M('#222', 0.5), Math.PI); lamp(r, -1.8, 0.2);
    person(r, 0.4, -0.05, '#d8d8d8', true);
    r.ceilLight(0, -0.5, 0.4, 0.4, true, '#ffdcae');
  },
  // 6 거실 (빨래 건조대·상자)
  (r) => {
    r.shell(homeWall(), M('#9c7b5b', 0.55, 0, woodFloor('#a17f5d')), M('#f4f2ee', 0.9));
    sofa(r, -r.w / 2 + 0.5, -0.3, 2.0, '#6f6a62', Math.PI / 2);
    const rack = M('#d0d0d0', 0.4, 0.6);
    r.box(1.4, 0.02, 0.6, 0.8, 1.0, -0.8, rack); for (const sx of [-1, 1]) r.box(0.02, 1.0, 0.6, 0.8 + sx * 0.7, 0, -0.8, rack);
    for (let i = 0; i < 6; i++) r.box(0.18, 0.5, 0.02, 0.2 + i * 0.22, 0.55, -0.8, M(`hsl(${rnd() * 360},40%,${50 + rnd() * 30}%)`, 1));
    for (let i = 0; i < 4; i++) r.box(0.5, 0.35, 0.4, r.w / 2 - 0.4 - (i % 2) * 0.5, Math.floor(i / 2) * 0.35, -r.d / 2 + 0.3, M('#b48c5c', 0.9));
    tv(r, 'b', -0.6, 1.2, 1.3); r.box(1.8, 0.45, 0.4, -0.6, 0, -r.d / 2 + 0.2, M('#3a2a1e', 0.6));
    r.ceilLight(0, -0.3, 0.9, 0.9, false);
  },
  // 7 오래된 방 (장롱·이불)
  (r) => {
    r.shell(M('#e9dcc0', 0.95, 0, wallpaper('#e9dcc0', 'stripe')), M('#c49a5a', 0.4, 0, tileFloor('#c9a066', '#b48a50', 3)), M('#efe9dc', 0.9));
    for (let i = 0; i < 3; i++) { r.box(1.0, 2.1, 0.6, -1.6 + i * 1.02, 0, -r.d / 2 + 0.3, M('#6b3f22', 0.45)); r.box(0.06, 0.25, 0.02, -1.6 + i * 1.02 + 0.3, 1.0, -r.d / 2 + 0.61, M('#c9a24a', 0.3, 0.8)); }
    r.box(1.6, 0.18, 2.0, 1.0, 0, 0.2, M('#c25a5a', 1)); r.box(0.6, 0.12, 0.35, 1.0, 0.18, -0.6, M('#f0e8d8', 1));
    r.box(1.0, 0.35, 0.6, -1.2, 0, 0.6, M('#5a3a22', 0.6));
    r.ceilLight(0, 0, 0.7, 0.35, false, '#f4ffff');
  },
  // 8 편의점
  (r) => {
    r.shell(M('#f4f4f2', 0.8), M('#dcdcd8', 0.3, 0, tileFloor('#e2e2de', '#c8c8c4', 6)), M('#f8f8f8', 0.9), '#888');
    for (let i = -1; i <= 1; i++) shelfUnit(r, i * 1.4, -0.6, 0.5, 1.5, 2.8, products(4), Math.PI / 2);
    // 냉장고 벽 (뒷벽, 문 유리 + 밝은 안)
    for (let i = 0; i < 5; i++) { r.box(0.9, 2.1, 0.7, -1.9 + i * 0.95, 0, -r.d / 2 + 0.35, M('#ffffff', 0.5)); r.panel('b', -1.9 + i * 0.95, 1.08, 0.82, 1.95, M('#ffffff', 0.3, 0, products(5, 1.2), '#555555'), 0.71); }
    r.box(0.6, 1.0, 1.8, r.w / 2 - 0.5, 0, 2.0, M('#e8e4dc', 0.5)); r.box(0.35, 0.3, 0.3, r.w / 2 - 0.5, 1.0, 1.8, M('#222', 0.4));
    for (let i = 0; i < 3; i++) r.ceilLight(0, -2.5 + i * 2, 0.25, 1.6, false, '#f4ffff');
    person(r, 0.7, 0.8, '#3a6ea8');
  },
  // 9 카페 (나무·메뉴판)
  (r) => {
    r.shell(M('#d8cfc2', 0.9, 0, wallpaper('#d8cfc2', 'plain')), M('#8b6845', 0.5, 0, woodFloor('#8d6a47')), M('#3a3330', 0.9), '#4a3a2c');
    r.box(r.w - 1.0, 1.05, 0.7, 0, 0, -r.d / 2 + 1.2, M('#3b2a1e', 0.5)); r.box(r.w - 1.0, 0.05, 0.75, 0, 1.05, -r.d / 2 + 1.2, M('#e8e4dc', 0.3));
    r.box(0.5, 0.45, 0.45, -0.8, 1.1, -r.d / 2 + 1.2, M('#b8b8b8', 0.3, 0.8));
    r.panel('b', 0, 2.2, 2.8, 0.85, M('#ffffff', 0.7, 0, board('#1d1d1b', '#f3efe6', ['아메리카노  4,500', '카페라떼  5,000', '바닐라라떼  5,500'], 20)), 0.03);
    r.box(r.w, 0.5, 0.4, 0, 1.6, -r.d / 2 + 0.2, M('#4a3526', 0.6));
    for (const [x, z] of [[-1.5, 0.6], [0.2, 0.9], [1.6, 0.4], [-0.6, 2.2], [1.2, 2.2]] as [number, number][]) { table(r, x, z, 0.7, 0.7, 0.74, M('#c8b49a', 0.5)); chair(r, x - 0.5, z, M('#2b2b2b', 0.5), Math.PI / 2); chair(r, x + 0.5, z, M('#2b2b2b', 0.5), -Math.PI / 2); }
    for (let i = 0; i < 4; i++) { r.cyl(0.005, 0.9, -1.8 + i * 1.2, r.h - 0.9, 0.8, M('#111', 0.5)); r.ball(0.14, -1.8 + i * 1.2, r.h - 0.95, 0.8, M('#fff', 0.5, 0, undefined, '#ffcf8a')); }
    person(r, -1.2, 0.6, '#e0d8c8', true); person(r, 0.7, -r.d / 2 + 0.6, '#2c2c2c');
    plant(r, r.w / 2 - 0.35, 3.0, 1.2);
  },
  // 10 카페 (하얀·긴 탁자)
  (r) => {
    r.shell(M('#f6f5f2', 0.9), M('#c9c5bd', 0.4, 0, tileFloor('#cfcbc3', '#bdb9b1', 3)), M('#fafafa', 0.9), '#ddd');
    r.box(2.2, 1.0, 0.6, -1.0, 0, -r.d / 2 + 0.6, M('#f2f2f0', 0.3)); r.box(0.4, 0.4, 0.4, -1.4, 1.0, -r.d / 2 + 0.6, M('#9aa0a6', 0.3, 0.8));
    r.panel('b', 1.2, 1.9, 1.4, 1.0, M('#ffffff', 0.7, 0, poster(35)), 0.03);
    table(r, 0.4, 1.2, 3.0, 0.9, 0.74, M('#d9c3a0', 0.4));
    for (let i = 0; i < 4; i++) { chair(r, -0.7 + i * 0.75, 0.6, M('#f0f0f0', 0.4), 0); chair(r, -0.7 + i * 0.75, 1.8, M('#f0f0f0', 0.4), Math.PI); }
    plant(r, -r.w / 2 + 0.4, 2.5, 1.4); plant(r, r.w / 2 - 0.4, -r.d / 2 + 0.4, 1.1);
    for (let i = 0; i < 3; i++) r.ceilLight(-1 + i * 1.0, 1.2, 0.3, 0.3, true);
    person(r, 0.1, 0.6, '#9ab0c8', true); person(r, 0.9, 1.8, '#c8a08a', true);
  },
  // 11 고깃집
  (r) => {
    r.shell(M('#efe2c8', 0.9, 0, wallpaper('#efe2c8', 'panel')), M('#7a7672', 0.5, 0, tileFloor('#7d7975', '#66625e', 4)), M('#2c2a28', 0.9), '#5a4a3a');
    for (const [x, z] of [[-1.3, -2.0], [1.0, -2.0], [-1.3, 0.2], [1.0, 0.2], [-1.3, 2.3], [1.0, 2.3]] as [number, number][]) {
      table(r, x, z, 1.2, 0.8, 0.72, M('#5a5550', 0.3, 0.4));
      r.cyl(0.18, 0.02, x, 0.72, z, M('#222', 0.4, 0.7));
      r.cyl(0.16, 1.2, x, r.h - 1.25, z, M('#c8c8c8', 0.25, 0.9)); r.cyl(0.22, 0.25, x, r.h - 1.5, z, M('#c8c8c8', 0.25, 0.9));
      for (const sz of [-1, 1]) r.cyl(0.17, 0.42, x, 0, z + sz * 0.6, M('#8a2a22', 0.7));
    }
    r.panel('b', 0, 2.2, 3.6, 0.7, M('#ffffff', 0.7, 0, board('#f6efd8', '#6a1a12', ['삼겹살 15,000  목살 15,000', '된장찌개 3,000  냉면 7,000'], 18)), 0.03);
    person(r, -1.3, -1.4, '#5a6a8a', true); person(r, 1.0, 0.8, '#ddd', true); person(r, 1.0, -0.4, '#8a4a4a', true);
    for (let i = 0; i < 3; i++) r.ceilLight(-0.2, -2 + i * 2.1, 0.6, 0.6, true, '#ffe7c4');
  },
  // 12 분식·식당
  (r) => {
    r.shell(M('#fbf6ea', 0.9), M('#c8c2b4', 0.35, 0, tileFloor('#cfc9bb', '#b5afa1', 5)), M('#f8f8f6', 0.9), '#999');
    r.box(r.w - 1.2, 1.0, 0.6, 0.6, 0, -r.d / 2 + 0.9, M('#c9ccd0', 0.3, 0.6)); r.box(r.w - 1.2, 0.04, 0.62, 0.6, 1.0, -r.d / 2 + 0.9, M('#dfe2e6', 0.25, 0.7));
    r.panel('b', 0, 2.25, r.w - 0.4, 0.6, M('#ffffff', 0.7, 0, board('#ffcf3a', '#2a1a10', ['김밥 3,500  라면 4,500  떡볶이 4,000', '돈까스 8,000  제육덮밥 8,500'], 15)), 0.03);
    person(r, 0.6, -r.d / 2 + 0.5, '#ffffff');
    for (const [x, z] of [[-1.4, 0.8], [0.4, 0.8], [-1.4, 2.4], [0.4, 2.4], [1.8, 1.6]] as [number, number][]) { table(r, x, z, 0.9, 0.7, 0.74, M('#e8e4dc', 0.4)); chair(r, x, z - 0.5, M('#c23a2a', 0.5)); chair(r, x, z + 0.5, M('#c23a2a', 0.5), Math.PI); }
    for (let i = 0; i < 3; i++) r.ceilLight(0, -2 + i * 2, 1.2, 0.2, false, '#f4ffff');
  },
  // 13 미용실
  (r) => {
    r.shell(M('#f0eeea', 0.8), M('#2c2c2c', 0.25, 0, tileFloor('#303030', '#262626', 3)), M('#f8f8f8', 0.9), '#222');
    for (let i = 0; i < 4; i++) {
      const z = -2.4 + i * 1.5;
      r.panel('l', z, 1.4, 0.9, 1.3, M('#c8d4dc', 0.02, 1.0), 0.05); r.box(0.4, 0.04, 1.0, -r.w / 2 + 0.25, 0.85, z, M('#ffffff', 0.4));
      r.box(0.55, 0.45, 0.55, -r.w / 2 + 1.0, 0, z, M('#1a1a1a', 0.4)); r.box(0.55, 0.6, 0.12, -r.w / 2 + 1.25, 0.45, z, M('#1a1a1a', 0.4));
      if (i % 2 === 0) person(r, -r.w / 2 + 1.0, z, '#3a3a3a', true);
    }
    person(r, -r.w / 2 + 1.5, -2.4 + 0.3, '#111');
    for (let i = 0; i < 2; i++) { r.box(0.6, 0.7, 0.8, 0.8 + i * 0.9, 0, -r.d / 2 + 0.4, M('#e8e8e8', 0.3)); r.box(0.5, 0.15, 0.4, 0.8 + i * 0.9, 0.7, -r.d / 2 + 0.3, M('#ffffff', 0.2)); }
    r.box(1.4, 1.0, 0.5, r.w / 2 - 0.9, 0, 2.2, M('#ffffff', 0.3));
    plant(r, r.w / 2 - 0.4, 0.5);
    for (let i = 0; i < 4; i++) r.ceilLight(-0.5, -2.4 + i * 1.5, 0.22, 0.22, true, '#fff2dc');
  },
  // 14 옷가게
  (r) => {
    r.shell(M('#f3f1ec', 0.85), M('#a8a29a', 0.3, 0, tileFloor('#ada79f', '#9a948c', 2)), M('#fafafa', 0.9), '#ccc');
    for (const z of [-1.8, 0.6]) for (const x of [-1.2, 1.0]) { const rail = M('#888', 0.3, 0.8); r.box(1.4, 0.03, 0.03, x, 1.5, z, rail); for (const sx of [-1, 1]) r.box(0.03, 1.5, 0.4, x + sx * 0.7, 0, z, rail); r.box(1.35, 0.9, 0.35, x, 0.58, z, M('#ffffff', 0.9, 0, clothes())); }
    r.panel('b', 0, 1.3, r.w - 0.6, 1.6, M('#ffffff', 0.9, 0, clothes()), 0.15);
    for (const x of [-0.2, 2.0]) { r.cyl(0.03, 0.9, x, 0, 2.4, M('#ddd', 0.3)); r.box(0.4, 0.7, 0.24, x, 0.9, 2.4, M(pick(['#b03030', '#203a60', '#e8e0c8']), 0.9)); r.ball(0.11, x, 1.75, 2.4, M('#eee', 0.4)); }
    for (let i = 0; i < 4; i++) r.ceilLight(-1 + (i % 2) * 2, -2 + Math.floor(i / 2) * 2.5, 0.2, 0.2, true);
  },
  // 15 화장품·약국 (하얀 진열장)
  (r) => {
    r.shell(M('#ffffff', 0.7), M('#efefed', 0.2, 0, tileFloor('#f0f0ee', '#dededc', 4)), M('#ffffff', 0.9), '#ddd');
    for (const s of [-1, 1]) shelfUnit(r, s * (r.w / 2 - 0.25), -0.5, 4.5, 2.0, 0.45, products(6, 1.15), Math.PI / 2);
    shelfUnit(r, 0, -r.d / 2 + 0.25, r.w - 0.6, 2.0, 0.45, products(6, 1.15));
    r.box(1.6, 0.9, 0.8, 0, 0, 0.6, M('#f4f4f4', 0.3)); for (let i = 0; i < 10; i++) r.box(0.08, 0.14, 0.08, -0.6 + i * 0.13, 0.9, 0.6 + (i % 2) * 0.2, M(`hsl(${rnd() * 360},60%,60%)`, 0.3));
    person(r, 0.9, 1.5, '#f2f2f2');
    for (let i = 0; i < 3; i++) r.ceilLight(0, -2.5 + i * 2, 0.3, 1.5, false, '#f8ffff');
  },
  // 16 휴대폰 가게
  (r) => {
    r.shell(M('#f6f6f6', 0.7), M('#dadada', 0.15, 0, tileFloor('#dcdcdc', '#cacaca', 2)), M('#ffffff', 0.9), '#bbb');
    r.panel('b', 0, 1.6, r.w - 1.0, 1.8, M('#ffffff', 0.6, 0, poster(210), '#222222'), 0.03);
    for (const [x, z] of [[-1.1, -0.5], [1.1, -0.5], [0, 1.4]] as [number, number][]) { r.box(1.5, 0.9, 0.7, x, 0, z, M('#ffffff', 0.25)); for (let i = 0; i < 5; i++) r.box(0.08, 0.01, 0.16, x - 0.5 + i * 0.25, 0.9, z, M('#111', 0.15, 0.3)); }
    r.box(2.0, 1.0, 0.6, 0, 0, -r.d / 2 + 1.3, M('#1f4fa0', 0.4)); person(r, 0, -r.d / 2 + 0.8, '#1f4fa0'); person(r, 1.1, 0.0, '#666');
    for (let i = 0; i < 6; i++) r.ceilLight(-1 + (i % 2) * 2, -2 + Math.floor(i / 2) * 2, 0.2, 0.2, true, '#f8ffff');
  },
  // 17 빵집
  (r) => {
    r.shell(M('#f3e6d0', 0.9, 0, wallpaper('#f3e6d0', 'stripe')), M('#8a6a4a', 0.5, 0, woodFloor('#916f4c')), M('#f4efe6', 0.9), '#6a4a2a');
    const bread = M('#b8793a', 0.7), crust = M('#8f5424', 0.7);
    for (let s = 0; s < 3; s++) { r.box(r.w - 0.8, 0.04, 0.5, 0, 0.6 + s * 0.45, -r.d / 2 + 0.3, M('#6a4a2e', 0.6)); for (let i = 0; i < 10; i++) r.ball(0.1, -r.w / 2 + 0.7 + i * 0.4, 0.7 + s * 0.45, -r.d / 2 + 0.3, i % 3 ? bread : crust, 0.6); }
    for (const x of [-1.2, 1.2]) { r.box(1.6, 0.8, 0.9, x, 0, 0.4, M('#e8dcc8', 0.5)); r.box(1.5, 0.03, 0.8, x, 0.8, 0.4, M('#a07040', 0.6)); for (let i = 0; i < 6; i++) r.ball(0.09, x - 0.55 + i * 0.22, 0.86, 0.4 + (i % 2) * 0.2 - 0.1, i % 2 ? bread : crust, 0.55); }
    r.box(1.6, 1.0, 0.6, r.w / 2 - 1.0, 0, 2.4, M('#ffffff', 0.4)); person(r, r.w / 2 - 1.0, 2.9, '#ffffff');
    for (let i = 0; i < 3; i++) r.ceilLight(0, -2 + i * 2, 0.4, 0.4, true, '#ffe2b8');
  },
  // 18 사무실 (책상 줄)
  (r) => {
    r.shell(M('#eceeee', 0.85), M('#5c6066', 0.95, 0, tileFloor('#60646a', '#55595f', 8)), M('#f6f6f6', 0.9, 0, tileFloor('#f6f6f6', '#dcdcdc', 4)), '#555');
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) {
      const x = -2.6 + i * 1.75, z = -2.6 + row * 2.3;
      r.box(1.6, 0.04, 0.8, x, 0.72, z, M('#e6e2da', 0.5)); r.box(1.6, 0.72, 0.04, x, 0, z - 0.38, M('#9aa0a8', 0.8));
      r.box(1.6, 0.45, 0.04, x, 0.72, z - 0.42, M('#b8c0c8', 0.9));
      r.box(0.55, 0.34, 0.03, x, 0.78, z - 0.2, M('#0c0e10', 0.2)); r.box(0.53, 0.3, 0.005, x, 0.8, z - 0.18, M('#203040', 0.3, 0, undefined, '#5a8ab8'));
      chair(r, x, z + 0.55, M('#26282c', 0.6), Math.PI);
      if (rnd() < 0.45) person(r, x, z + 0.55, pick(['#ffffff', '#c8d4e4', '#2e3440', '#8a8a8a']), true);
    }
    for (let i = 0; i < 6; i++) r.ceilLight(-2 + (i % 2) * 4, -2.6 + Math.floor(i / 2) * 2.3, 0.6, 0.6, false, '#f4faff');
  },
  // 19 사무실 (회의 탁자·화이트보드)
  (r) => {
    r.shell(M('#e8e6e2', 0.85), M('#3e4248', 0.95, 0, tileFloor('#42464c', '#383c42', 8)), M('#f6f6f6', 0.9, 0, tileFloor('#f6f6f6', '#dcdcdc', 4)), '#444');
    r.panel('b', -1.2, 1.5, 2.4, 1.2, M('#fbfbfb', 0.2, 0, board('#fbfbfb', '#2a4a8a', ['주간 회의', '- 3분기 일정', '- 신규 매장'], 18)), 0.03);
    table(r, -0.6, -1.4, 3.0, 1.2, 0.74, M('#d8d0c4', 0.4));
    for (let i = 0; i < 3; i++) { chair(r, -1.6 + i * 1.0, -2.2, M('#202020', 0.5)); chair(r, -1.6 + i * 1.0, -0.6, M('#202020', 0.5), Math.PI); }
    person(r, -1.6, -0.6, '#ffffff', true); person(r, -0.6, -2.2, '#3a4a6a', true); person(r, 0.6, -2.2, '#c8b8a8', true);
    for (let i = 0; i < 2; i++) { const x = 1.8 + i * 1.6, z = 1.2; r.box(1.4, 0.04, 0.7, x, 0.72, z, M('#e6e2da', 0.5)); r.box(0.5, 0.32, 0.03, x, 0.78, z - 0.15, M('#0c0e10', 0.2)); chair(r, x, z + 0.5, M('#202020', 0.5), Math.PI); }
    r.box(0.5, 2.0, 2.4, r.w / 2 - 0.25, 0, -2.0, M('#c8ccd0', 0.5, 0.4));
    plant(r, -r.w / 2 + 0.5, 2.5, 1.3);
    for (let i = 0; i < 4; i++) r.ceilLight(-2 + (i % 2) * 4, -1.5 + Math.floor(i / 2) * 3, 0.6, 0.6, false, '#f4faff');
  },
  // 20 교실·학원
  (r) => {
    r.shell(M('#efece2', 0.85), M('#9a7a58', 0.6, 0, woodFloor('#a08060')), M('#f6f6f2', 0.9), '#7a6a5a');
    r.panel('b', 0, 1.5, 4.0, 1.2, M('#2f5a46', 0.8), 0.03); r.panel('b', 0, 0.85, 4.0, 0.06, M('#8a6a4a', 0.6), 0.08);
    r.box(1.2, 0.8, 0.6, 2.4, 0, -r.d / 2 + 1.2, M('#8a6a4a', 0.6)); person(r, 2.4, -r.d / 2 + 0.7, '#4a4a6a');
    for (let row = 0; row < 4; row++) for (let i = 0; i < 5; i++) { const x = -2.6 + i * 1.3, z = -1.6 + row * 1.3; table(r, x, z, 0.6, 0.45, 0.7, M('#d8c8a8', 0.5), M('#555', 0.5, 0.4)); chair(r, x, z + 0.45, M('#8a6a4a', 0.6), Math.PI); if (rnd() < 0.55) person(r, x, z + 0.45, pick(['#ffffff', '#1c2a4a', '#3a3a3a']), true); }
    for (let i = 0; i < 6; i++) r.ceilLight(-2 + (i % 2) * 4, -2.5 + Math.floor(i / 2) * 2.3, 1.2, 0.2, false, '#f4ffff');
  },
  // 21 PC방·독서실 (어둡고 모니터 빛)
  (r) => {
    r.shell(M('#2a2c30', 0.9), M('#1e2024', 0.9, 0, tileFloor('#222428', '#1a1c20', 6)), M('#18191c', 0.9), '#111');
    for (let row = 0; row < 3; row++) for (let i = 0; i < 5; i++) {
      const x = -2.8 + i * 1.4, z = -2.6 + row * 2.3;
      r.box(1.3, 0.04, 0.75, x, 0.74, z, M('#111214', 0.4)); r.box(0.04, 0.5, 0.75, x - 0.65, 0.74, z, M('#2a2a30', 0.5));
      r.box(0.7, 0.42, 0.03, x, 0.8, z - 0.2, M('#050506', 0.2)); r.box(0.68, 0.38, 0.005, x, 0.82, z - 0.18, M('#203040', 0.3, 0, undefined, pick(['#4a7ac8', '#c84a6a', '#4ac88a', '#d8b84a'])));
      chair(r, x, z + 0.5, M('#b8202a', 0.5), Math.PI); if (rnd() < 0.6) person(r, x, z + 0.5, pick(['#222', '#444', '#ddd']), true);
    }
    r.box(r.w, 0.05, 0.05, 0, r.h - 0.15, -r.d / 2 + 0.2, M('#fff', 0.5, 0, undefined, '#6a3ad8'));
    for (let i = 0; i < 4; i++) r.ceilLight(-2 + (i % 2) * 4, -2 + Math.floor(i / 2) * 3, 0.2, 0.2, true, '#3a3448');
  },
  // 22 필로티 주차장
  (r) => {
    r.shell(M('#9a9892', 0.95), M('#6a6a68', 0.95), M('#8a8884', 0.95), '#6a6a68');
    for (const x of [-r.w / 2 + 0.3, 0, r.w / 2 - 0.3]) r.box(0.45, r.h, 0.45, x, 0, -0.5, M('#b8b6b0', 0.9));
    car(r, -1.5, -0.8, pick(['#e8e8e8', '#2a2a2a', '#8a8e94', '#3a4a6a'])); car(r, 1.5, -0.2, pick(['#d8d8d8', '#5a1a1a', '#1a1a1a']));
    for (const x of [-3, 0, 3]) r.box(0.08, 0.005, 4.5, x, 0, -0.5, M('#e8e2c0', 0.8));
    r.box(0.5, 0.8, 0.6, r.w / 2 - 0.6, 0, -r.d / 2 + 0.4, M('#2a6a3a', 0.7)); r.box(0.5, 0.8, 0.6, r.w / 2 - 1.2, 0, -r.d / 2 + 0.4, M('#e8b83a', 0.7));
    r.ceilLight(0, -1.5, 1.2, 0.08, false, '#f4ffff'); r.ceilLight(0, 1.5, 1.2, 0.08, false, '#f4ffff');
  },
  // 23 필로티 주차장 (자전거·짐)
  (r) => {
    r.shell(M('#a8a49c', 0.95), M('#706e6a', 0.95), M('#94908a', 0.95), '#6a6a68');
    for (const x of [-r.w / 2 + 0.3, r.w / 2 - 0.3]) r.box(0.45, r.h, 0.45, x, 0, 0, M('#bab6ae', 0.9));
    car(r, 0.6, -0.6, pick(['#f0f0f0', '#7a7e84', '#2a3a5a']), 0.05);
    for (let i = 0; i < 4; i++) { const x = -2.2 + i * 0.35; r.box(0.04, 0.55, 1.6, x, 0.2, -r.d / 2 + 1.0, M('#222', 0.5, 0.5)); r.cyl(0.33, 0.03, x, 0.33, -r.d / 2 + 0.4, M('#111', 0.8)); }
    for (let i = 0; i < 3; i++) r.box(0.5, 0.4, 0.5, -2.6 + i * 0.55, 0, 1.8, M(pick(['#2a5aa8', '#e8e8e8', '#4a8a3a']), 0.8));
    r.ceilLight(0, 0, 1.2, 0.08, false, '#f4ffff');
  },
];

/** 가게 이름·지도 종류 → 방 번호 (모르면 -1 = 가게 방 중 아무거나) */
export function roomForShop(name: string, kind: string): number {
  const n = name.toLowerCase(), k = kind || '';
  const has = (re: RegExp) => re.test(n);
  if (/cafe|coffee/.test(k) || has(/카페|커피|coffee|cafe|스타벅|투썸|이디야|빽다방|메가|컴포즈|할리스|폴바셋|공차|티하우스|디저트/)) return has(/스타벅|투썸|폴바셋|할리스/) ? 10 : 9;
  if (/bakery/.test(k) || has(/빵|베이커리|제과|파리바게|뚜레쥬르|도넛|던킨|케이크/)) return 17;
  if (/convenience|supermarket|mart|grocery/.test(k) || has(/gs25|cu |^cu$|세븐일레븐|이마트24|편의점|마트|슈퍼|미니스톱/)) return 8;
  if (/hairdresser|beauty|nail/.test(k) || has(/헤어|미용|네일|왁싱|에스테틱|뷰티|살롱|바버|이발/)) return 13;
  if (/clothes|shoes|fashion|boutique|bag/.test(k) || has(/옷|의류|패션|신발|부티크|스파오|유니클로|탑텐|무신사/)) return 14;
  if (/pharmacy|chemist|cosmetics|optician/.test(k) || has(/약국|올리브|화장품|코스메틱|안경|랄라블라|롭스|다이소/)) return 15;
  if (/mobile_phone|electronics|computer/.test(k) || has(/텔레콤|모바일|휴대폰|폰|전자|디지털|sk텔|kt |lg u|하이마트|삼성/)) return 16;
  if (/bank|clinic|doctors|dentist|hospital|office|estate_agent/.test(k) || has(/은행|의원|병원|치과|한의원|부동산|공인중개|세무|법무|보험/)) return 19;
  if (/school|college|language|music_school|driving/.test(k) || has(/학원|교습|과외|어학|수학|영어|피아노|태권도/)) return 20;
  if (/internet_cafe|amusement/.test(k) || has(/pc방|피시방|pc카페|게임|노래|코인|스터디카페|독서실/)) return 21;
  if (/restaurant|fast_food|food_court|bar|pub|biergarten/.test(k) || has(/식당|분식|김밥|국수|칼국수|국밥|찌개|탕|면|치킨|피자|버거|돈까스|초밥|중국|짜장|반점|족발|보쌈|곱창|갈비|고기|삼겹|구이|포차|호프|주점|이자카야|맥주|한식|그릴|레스토랑/)) {
    return has(/갈비|고기|삼겹|구이|곱창|막창|족발|보쌈|포차|호프|주점|이자카야|맥주|한우|숯불|정육/) || /bar|pub/.test(k) ? 11 : 12;
  }
  if (has(/반찬|서점|수산|정육|과일|야채|꽃집|문구|철물|인쇄/)) return 8;
  if (has(/세탁|수선|세무사|우체국/)) return 19;
  return -1;
}

function roomKind(i: number) { for (let k = 0; k < ROOM_KIND.length; k++) if (i >= ROOM_KIND[k][0] && i < ROOM_KIND[k][0] + ROOM_KIND[k][1]) return k; return 0; }

let baked = false;
/** 방 24개를 한 번 찍어 아틀라스로 (렌더러가 처음 그릴 때 한 번) */
export function bakeInteriors(renderer: THREE.WebGLRenderer) {
  if (baked) return;
  baked = true;
  const t0 = performance.now();
  const rt = new THREE.WebGLRenderTarget(ROOM_ATLAS, ROOM_ATLAS, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.SRGBColorSpace, samples: 0 });
  const prevTarget = renderer.getRenderTarget();
  const prevAuto = renderer.autoClear;
  const prevClear = renderer.getClearColor(new THREE.Color()); const prevAlpha = renderer.getClearAlpha();
  const prevShadow = renderer.shadowMap.enabled;
  const prevTone = renderer.toneMapping, prevExp = renderer.toneMappingExposure;
  renderer.shadowMap.enabled = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.setClearColor('#202020', 1);
  renderer.autoClear = false;
  rt.scissorTest = false;
  renderer.setRenderTarget(rt);          // 여기서 밉맵 자리까지 잡힘
  rt.texture.generateMipmaps = false;     // 찍는 동안은 밉맵을 만들지 않음 (마지막에 한 번)
  renderer.clear();
  rt.scissorTest = true;
  const cam = new THREE.PerspectiveCamera(60, 2, 0.05, 60);
  for (let i = 0; i < BUILDS.length; i++) {
    seed = 1000 + i * 7919;
    const k = roomKind(i);
    const [w, h, d] = ROOM_DIMS[k];
    const room = new Room(w, h, d);
    BUILDS[i](room);
    // 뒤쪽 진열·안내대는 아틀라스 한 번에 함께 굽는다. 창 가까운 물체의 측면 늘어짐은 피한다.
    if (k===1) {
      const food=i>=9 && i<=12 || i===17;
      const wood=M(food?'#6c432b':'#3c555c',.63);
      const x=i%2===0?1.44:-1.44, z=.25;
      room.box(1.62,.88,.62,x,0,z,wood);
      room.box(1.72,.068,.69,x,.88,z,M('#ece3d2',.42));
      room.box(1.52,.044,.022,x,.73,z+.315,M('#ccc2a5',.48,0,undefined,'#f7e2b7'));
      room.box(.4,.28,.14,x+.22,.95,z,M('#252628'));
      room.box(.34,.22,.03,x+.22,.98,z+.076,M('#3c5757',.5,0,undefined,'#799695'));
      plant(room,x-.53,z,.57);
    }
    // 창 바로 뒤(앞 1.3m)는 비워 둠: 옆에서 볼 때 바닥에 번져 보이므로 (이 기법의 한계, 게임들도 앞쪽을 비움)
    const box = new THREE.Box3();
    for (const o of [...room.g.children]) {
      if (o.userData.keep) continue;
      box.setFromObject(o);
      if (box.max.z > d / 2 - (k === 1 || k === 2 ? 2.4 : 1.3) && box.min.y < -h / 2 + 2.2) room.g.remove(o);
    }
    const scene = new THREE.Scene();
    scene.add(room.g);
    // 조명: 모든 방이 같은 구성 (셰이더 한 벌)
    const night = i === 21;
    scene.add(new THREE.HemisphereLight('#fffaf0', '#8a8070', night ? 0.25 : 0.95));
    const p1 = new THREE.PointLight(night ? '#6a6aa8' : '#fff1dc', night ? 1.5 : 4.5, 0, 1.2); p1.position.set(-w * 0.2, h / 2 - 1.0, -d * 0.15); scene.add(p1);
    const p2 = new THREE.PointLight('#ffffff', night ? 1 : 3, 0, 1.2); p2.position.set(w * 0.25, h / 2 - 1.0, d * 0.2); scene.add(p2);
    const sun = new THREE.DirectionalLight('#fff4e0', k === 3 ? 1.4 : 0.6); sun.position.set(0.3, 0.8, 1); scene.add(sun); // 창으로 드는 빛
    // 창 앞 dc 에서 창을 꼭 채우게 (창 면 = 그림 전체)
    const dc = d * ROOM_EYE;
    cam.position.set(0, 0, d / 2 + dc);
    cam.up.set(0, 1, 0);
    cam.lookAt(0, 0, d / 2 - 1);
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(h / 2 / dc));
    cam.aspect = w / h;
    cam.near = dc * 0.9; cam.far = dc + d + 1;
    cam.updateProjectionMatrix();
    const x = (i % ROOM_COLS) * ROOM_TW, y = Math.floor(i / ROOM_COLS) * ROOM_TH;
    rt.viewport.set(x, y, ROOM_TW, ROOM_TH); rt.scissor.set(x, y, ROOM_TW, ROOM_TH);
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    room.g.traverse(o=>{
      if (!(o instanceof THREE.Mesh)) return;
      if(o.geometry!==BOX && o.geometry!==CYL && o.geometry!==SPH) o.geometry.dispose();
    });
    scene.clear();
  }
  // 밉맵은 마지막에 한 번 (빈 장면을 1칸에 그리면 render 끝에 만들어짐)
  rt.texture.generateMipmaps = true;
  rt.viewport.set(0, 0, 1, 1); rt.scissor.set(0, 0, 1, 1);
  renderer.setRenderTarget(rt);
  renderer.render(new THREE.Scene(), cam);
  renderer.setRenderTarget(prevTarget);
  renderer.autoClear = prevAuto;
  renderer.setClearColor(prevClear, prevAlpha);
  renderer.shadowMap.enabled = prevShadow;
  renderer.toneMapping = prevTone; renderer.toneMappingExposure = prevExp;
  ROOMS_UNIFORM.value = rt.texture;
  ROOMS_READY.value = 1;
  BOX.dispose(); CYL.dispose(); SPH.dispose();
  for (const m of mats.values()) { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); }
  mats.clear();
  (globalThis as any).__roomsBakeMs = performance.now() - t0;
  (globalThis as any).__roomsRT = rt;
}

/** 장면에 넣어 두면 처음 그려질 때 방을 굽는 작은 물체 */
export function interiorBaker() {
  const o = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  o.geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
  o.frustumCulled = false;
  o.name = 'interiorBaker';
  o.onBeforeRender = (r) => { if (!baked) bakeInteriors(r); };
  return o;
}

/** 외벽 셰이더에 넣을 GLSL: 방 상자 교점 → 아틀라스 색 */
export const ROOM_GLSL = /* glsl */ `
uniform sampler2D uRooms;
uniform float uRoomsReady;
const vec3 RDIM[4] = vec3[](${ROOM_DIMS.map((d) => `vec3(${d.map((v) => v.toFixed(2)).join(', ')})`).join(', ')});
const vec2 RKIND[4] = vec2[](${ROOM_KIND.map((k) => `vec2(${k[0].toFixed(1)}, ${k[1].toFixed(1)})`).join(', ')});
// n = 방 상자 안 교점 (0~1; x 벽 u 방향, y 위, z 깊이 0 창 → 1 뒷벽), 방 번호 idx
vec3 roomAtlas(vec3 n, float idx, float k, float lod) {
  vec3 T = RDIM[int(k)];
  // 찍을 때 좌표: x 오른쪽(밖에서 볼 때 = u 반대), y 위, 창에서 안쪽 깊이 n.z·T.z
  vec2 P = vec2(-(n.x - 0.5) * T.x, (n.y - 0.5) * T.y);
  float dc = T.z * ${ROOM_EYE.toFixed(2)};
  vec2 pr = P * dc / (dc + n.z * T.z);           // 찍은 자리에서 창 면으로 투영
  vec2 uv = pr / T.xy + 0.5;
  vec2 pad = (vec2(1.5) * exp2(lod) + 0.5) / vec2(${ROOM_TW.toFixed(1)}, ${ROOM_TH.toFixed(1)});
  uv = clamp(uv, pad, 1.0 - pad);
  vec2 cell = vec2(mod(idx, ${ROOM_COLS.toFixed(1)}), floor(idx / ${ROOM_COLS.toFixed(1)}));
  vec2 px = (cell + uv) * vec2(${ROOM_TW.toFixed(1)}, ${ROOM_TH.toFixed(1)});
  return textureLod(uRooms, px / ${ROOM_ATLAS.toFixed(1)}, lod).rgb;
}
`;
