// 맵이 캐릭터에게 알려 주는 것 (맵마다 구현). 캐릭터의 이동·자세·시야 계산은 이 창구만 쓰므로 다른 맵에서도 그대로 동작한다.
//  · 방향(heading): 0 = +x(동쪽), 몸 앞 = (cos h, 0, −sin h)

export interface Point { x: number; z: number }
/** 갈 곳: 도착점, 도착해서 볼 방향, 거쳐 갈 곳, 도착해서 할 자세 */
export interface Place extends Point {
  label: string;
  face?: number;
  via?: Point[];
  then?: 'sit';
  seatY?: number;
  /** 멀리 있는 곳: 걸어갈 길(거쳐 갈 점들)을 나중에 알려 줌 — 오면 그 길로 바꿔 걸음 */
  routeTo?: Promise<Point[] | null>;
}
/** 바닥 구역: 걸을 수 있는 곳 / 차가 다니는 곳 / 못 들어가는 곳 */
export interface Zone { id: string; name: string; kind: 'walk' | 'road' | 'blocked'; /** 차도면 그 차선 차들이 가는 방향 (+1 = +x) */ traffic?: 1 | -1 }
export interface Obstacle extends Point { r: number; name: string }
/** 눈에 보일 수 있는 고정된 것 (가게·벤치·횡단보도·나무 …) */
export interface Landmark extends Point { name: string; kind: string }
/** 움직이는 것 (차 등) — 시야 계산용 */
export interface Mover extends Point {
  id: number; name: string; kind: string;
  vx: number; vz: number;
  /** 차체 반 길이·반 폭 (진행 방향 기준) */
  halfL: number; halfW: number;
  braking: boolean; stopped: boolean;
}

export interface WorldMap {
  groundAt(x: number, z: number): number;
  zoneAt(x: number, z: number): Zone;
  /** 건물 안 등 못 가는 곳이면 가장 가까운 갈 수 있는 곳으로 */
  clampWalkable(p: Point): Point;
  obstaclesNear(p: Point, radius: number): Obstacle[];
  landmarksNear(p: Point, radius: number): Landmark[];
  movers(): Mover[];
  /** "꽃집", "차도", "건너편 인도", "벤치", "횡단보도 건너" … → 갈 곳 */
  resolvePlace(query: string, from: Point & { heading: number }): Place | null;
  /** 캐릭터 LLM에게 알려 줄, 이 맵에서 갈 수 있는 곳 이름들 */
  placeHint(): string;
  /** 산책할 방향 (가까운 길을 따라) — 없으면 x축(동서)을 따라 걷는 길거리 맵 방식 */
  strollAxis?(p: Point, heading: number): { axis: number; correction: number } | null;
}

/** 방향 벡터 → heading */
export const headingOf = (dx: number, dz: number) => Math.atan2(-dz, dx);
/** 각도 차이를 −π~π로 */
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
