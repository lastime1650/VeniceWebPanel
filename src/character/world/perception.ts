// 시야 정보: 캐릭터가 지금 눈으로 보는 것·귀로 듣는 것·폰 화면에 잡히는 것을 맵 정보와 숫자에서 그때그때 계산한다.
// 정해 둔 대사가 아니라 위치·거리·속도·방향에서 만든 묘사라서, 같은 일도 상황마다 다르게 전달된다.
import * as THREE from 'three';
import type { WorldMap, Mover, Point } from './map';
import { headingOf, wrapAngle } from './map';

export interface Self extends Point {
  /** 몸이 향한 방향 */
  heading: number;
  /** 머리(눈)가 향한 방향 */
  look: number;
  vx: number; vz: number;
}

const DIR8 = ['앞', '왼쪽 앞', '왼쪽', '왼쪽 뒤', '뒤', '오른쪽 뒤', '오른쪽', '오른쪽 앞'];
/** 몸 기준 방향 낱말과 거리 */
export function rel(self: Self, x: number, z: number) {
  const dx = x - self.x, dz = z - self.z;
  const dist = Math.hypot(dx, dz);
  const ang = wrapAngle(headingOf(dx, dz) - self.heading); // + = 왼쪽
  const i = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
  return { word: DIR8[i], dist, ang };
}
export const meters = (d: number) => (d < 1 ? `${Math.max(0.1, Math.round(d * 10) / 10)}m` : d < 10 ? `${Math.round(d * 2) / 2}m` : `${Math.round(d)}m`);
const kmh = (v: number) => Math.round(v * 3.6);

/** 차 하나가 나에게 얼마나 위험한지: 나를 향해 오고 있으면 부딪히기까지 남은 시간 */
export interface Threat { car: Mover; dist: number; ttc: number; inPath: boolean; closing: boolean; word: string }
export function threats(map: WorldMap, self: Self, bodyR = 0.35): Threat[] {
  const out: Threat[] = [];
  for (const c of map.movers()) {
    const d = Math.hypot(c.x - self.x, c.z - self.z);
    if (d > 70) continue;
    const sp = Math.hypot(c.vx, c.vz);
    const dir = sp > 0.05 ? Math.sign(c.vx) || 1 : 1;
    const lateral = Math.abs(self.z - c.z);
    const inPath = lateral < c.halfW + bodyR;
    const ahead = dir * (self.x - c.x) - c.halfL; // 차 앞범퍼에서 나까지 (차 진행 방향 기준)
    const closing = sp > 0.3 && ahead > -0.2;
    // 내가 차선 쪽으로 움직이는 중이면 곧 들어가는 시간도 고려
    const enterT = inPath ? 0 : Math.abs(self.vz) > 0.2 && Math.sign(c.z - self.z) === Math.sign(self.vz) ? (lateral - (c.halfW + bodyR)) / Math.abs(self.vz) : Infinity;
    const arriveT = closing ? Math.max(0, ahead) / Math.max(0.1, sp) : Infinity;
    const ttc = inPath ? arriveT : enterT < Infinity && Math.abs(enterT - arriveT) < 0.8 ? Math.max(enterT, arriveT) : Infinity;
    out.push({ car: c, dist: d, ttc, inPath, closing, word: rel(self, c.x, c.z).word });
  }
  return out.sort((a, b) => a.ttc - b.ttc || a.dist - b.dist);
}

/** 눈에 보이는지 (머리 방향 ±100°) / 귀에 들리는지 (달리는 차 25m, 멈춘 차는 안 들림) */
export function canSee(self: Self, x: number, z: number) { return Math.abs(wrapAngle(headingOf(x - self.x, z - self.z) - self.look)) < 1.75; }
export function canHear(self: Self, m: Mover) { return Math.hypot(m.x - self.x, m.z - self.z) < 25 && Math.hypot(m.vx, m.vz) > 2; }

/** 차 하나를 지금 나와의 관계로 묘사 */
export function describeCar(self: Self, m: Mover, t?: Threat) {
  const r = rel(self, m.x, m.z);
  const sp = Math.hypot(m.vx, m.vz);
  const toward = t?.closing && t.dist < 60;
  const state = m.stopped ? '멈춰 서 있음' : m.braking ? `급히 속도를 줄이는 중(시속 ${kmh(sp)}km)` : `시속 ${kmh(sp)}km로 ${toward ? (t?.inPath ? '네 쪽으로 곧장 오는 중' : '다가오는 중') : '멀어지는 중'}`;
  const danger = t && t.ttc < 6 ? ` — 그대로면 약 ${t.ttc.toFixed(1)}초 뒤 너와 부딪힘` : '';
  return `${m.name}: ${r.word} ${meters(r.dist)}, ${state}${danger}`;
}

/** 지금 몸으로 느끼는 주변 (보이는 것·들리는 것) */
export function surroundings(map: WorldMap, self: Self) {
  const lines: string[] = [];
  const ts = threats(map, self);
  const seen: string[] = [], heard: string[] = [];
  for (const t of ts) {
    if (t.dist > 45 && !(t.ttc < 8)) continue;
    const vis = canSee(self, t.car.x, t.car.z);
    if (vis) seen.push(describeCar(self, t.car, t));
    else if (canHear(self, t.car) || t.ttc < 4) heard.push(`${rel(self, t.car.x, t.car.z).word}에서 차 소리 (${t.closing && t.ttc < 8 ? '점점 가까워짐' : '지나감'}, 약 ${meters(t.dist)})`);
    if (seen.length + heard.length >= 5) break;
  }
  if (seen.length) lines.push(`눈에 보이는 차: ${seen.join(' / ')}`);
  if (heard.length) lines.push(`등 뒤라 안 보이지만 들림: ${heard.join(' / ')}`);
  // 근처 고정된 것 (가까운 순)
  const marks = map.landmarksNear(self, 30)
    .map((m) => ({ m, r: rel(self, m.x, m.z) }))
    .sort((a, b) => a.r.dist - b.r.dist);
  const seenNames = new Set<string>();
  const near: string[] = [];
  for (const { m, r } of marks) {
    const key = `${m.kind}|${m.name}`;
    if (seenNames.has(key) || near.length >= 7) continue;
    seenNames.add(key);
    near.push(`${m.name} ${r.word} ${meters(r.dist)}`);
  }
  if (near.length) lines.push(`가까운 곳: ${near.join(', ')}`);
  return { text: lines.join('\n'), threats: ts };
}

/** 폰 카메라 화면에 지금 무엇이 잡히는지 (상대가 보는 것) */
export function screenView(map: WorldMap, camera: THREE.PerspectiveCamera, selfVisible: boolean) {
  const pos = camera.getWorldPosition(new THREE.Vector3());
  const dir = camera.getWorldDirection(new THREE.Vector3());
  const parts: string[] = [];
  if (dir.y > 0.55) parts.push('하늘');
  else {
    // 시선이 땅(또는 건물 벽)에 닿는 곳
    const ground = map.groundAt(pos.x, pos.z);
    const tHit = dir.y < -0.02 ? (ground - pos.y) / dir.y : Infinity;
    const hit = tHit < 60 ? pos.clone().addScaledVector(dir, tHit) : pos.clone().addScaledVector(dir, 40);
    const z = map.zoneAt(hit.x, hit.z);
    if (tHit < 2.5) parts.push(`가까운 바닥(${z.kind === 'road' ? '아스팔트' : '보도블록'})`);
    else if (z.kind === 'blocked') parts.push('건물과 가게 앞');
    else parts.push(z.kind === 'road' ? '차도' : '인도');
    if (dir.y > 0.15) parts.push('하늘');
  }
  // 화면 안에 들어온 차·가게
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const cars: string[] = [];
  for (const m of map.movers()) {
    const d = Math.hypot(m.x - pos.x, m.z - pos.z);
    if (d > 60) continue;
    if (frustum.containsPoint(new THREE.Vector3(m.x, 0.8, m.z))) cars.push(`${m.name}(${meters(d)}${m.stopped ? ', 멈춤' : ''})`);
  }
  const shops = map.landmarksNear({ x: pos.x, z: pos.z }, 25).filter((m) => m.kind === 'shop' && frustum.containsPoint(new THREE.Vector3(m.x, 2.5, m.z))).map((m) => m.name);
  let s = parts.join(', ');
  if (cars.length) s += `, 차 ${cars.slice(0, 3).join(' · ')}`;
  if (shops.length) s += `, 간판 ${[...new Set(shops)].slice(0, 3).join(' · ')}`;
  return selfVisible ? `네 얼굴과 뒤로 ${s}` : s;
}
