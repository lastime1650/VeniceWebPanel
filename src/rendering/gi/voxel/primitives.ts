// 해석 복셀화 입력 (SPEC §6.2 "해석적 복셀화") — 월드 자료에서 바로 만든 단순 꼴. 워커로 보낼 수 있게 평범한 배열·타입 배열만.
//  · 모든 좌표는 세계 미터 (x 동쪽, y 위, z 남쪽 — seoulWorld 와 같음). 알베도는 선형 [0,1].
//  · 물체를 지어내지 않음 (INV-9): 월드가 이미 그리는 것(돌출 건물·땅·HD 상판·자료 나무)만 옮김

export type RGB = [number, number, number];
/** [minX, minZ, maxX, maxZ] */
export type Rect = [number, number, number, number];

/** 돌출 건물: 바닥 다각형(외곽 + 중정 구멍) × [y0, y1]. 속이 찬 기둥 → 새는 곳 없음 */
export interface GIPrism {
  /** x,z 쌍 (닫지 않음) */
  ring: Float32Array;
  holes?: Float32Array[];
  y0: number; y1: number;
  wall: RGB; roof: RGB;
  /** VF 플래그 (예: GLASS 커튼월) */
  flags: number;
  /** 외벽의 유리 비율 0–1 (창). 복셀 알베도 = 벽·유리 섞음은 어댑터가 미리 함; 여기선 기록만 */
  glass?: number;
  bbox?: Rect;
}

/** 지형 높이장: (x0 + i*step, z0 + k*step) 격자. 그 아래는 꽉 찬 흙.
 *  cavFloor/cavCeil: 터널 같은 빈 굴 (NaN = 없음) — 위 땅은 그대로, [floor, ceil] 만 빔 */
export interface GIHeightField {
  x0: number; z0: number; step: number; nx: number; nz: number;
  h: Float32Array;
  /** 표면 종류 (GROUND_CLASS) — 없으면 모두 0 */
  cls?: Uint8Array;
  cavFloor?: Float32Array; cavCeil?: Float32Array;
  /** 겹칠 때 높은 쪽이 이김 (칸 자료 1 m > 넓은 거친 8 m) */
  priority: number;
  bbox?: Rect;
}

/** 다리·고가·램프 상판: 윗면 삼각형(9 수 / 개) 아래로 thickness 만큼 꽉 참 */
export interface GIDeck {
  tris: Float32Array;
  thickness: number;
  top: RGB; under: RGB;
  bbox?: Rect;
}

/** 수관 (잎 덩어리): 타원체, 잎 소멸 계수 sigma (1/m). 칸 불투명도 = 1 − exp(−sigma · 칸 안 길이) */
export interface GICrown {
  x: number; y: number; z: number;
  rx: number; ry: number; rz: number;
  sigma: number;
  alb: RGB;
}

/** 발광 상자 (가로등 머리·간판: P4 에서 자료로 채움). radiance 는 선형 휘도 */
export interface GIEmitter {
  min: [number, number, number]; max: [number, number, number];
  radiance: RGB;
}

/** 삼각형 메시 (GLB 랜드마크·복제 건물·단지 모델·옹벽·출입구 등 해석 꼴이 아닌 것, SPEC §6.2 래스터 복셀화의 CPU 판)
 *  tris: 세계 좌표 9 수 / 삼각형. 칸 덮임 = 칸 안 삼각형 넓이 / 칸 면 넓이 (얇은 기둥·난간은 부분 불투명) */
export interface GIMesh {
  tris: Float32Array;
  alb: RGB;
  flags: number;
  /** 잎 카드 (알파 오림): 단단한 덮임 대신 광학 두께 τ += G·α·넓이/s² (G 0.5, α = 알파 평균) — Beer–Lambert */
  leafAlpha?: number;
  /** 속 채우기 (닫힌 꼴의 안을 단단하게 — 껍질만 있으면 DDGI 프로브가 건물 속 공기에 남고 두꺼운 벽 판정이 없음):
   *  0/없음 = 껍질만 (양면·잎·투명), 1 = 기둥마다 위를 보는 면(들어감)·아래를 보는 면(나감) 짝,
   *  2 = 1 + 나가는 면 없이 끝나면 메시 상자 바닥까지 (바닥 없는 GLB 건물). 인스턴스 메시는 1 까지만 */
  fill?: 0 | 1 | 2;
  /** [minX, minY, minZ, maxX, maxY, maxZ] */
  box?: [number, number, number, number, number, number];
  /** 워커 안 색인 (xz 4 m 칸 → 삼각형 번호) — 보내지 않음 */
  bins?: Map<number, number[]>;
  /** 워커 안: 삼각형마다 법선 y (속 채우기용) — 보내지 않음 */
  ny?: Float32Array;
}

/** 칸(200 m) 하나에서 온 꼴 묶음 */
export interface GIChunkSource {
  key: string;
  /** 이 묶음 꼴들이 닿는 범위 (칸 경계보다 넓을 수 있음) */
  bounds: Rect;
  prisms: GIPrism[];
  fields: GIHeightField[];
  decks: GIDeck[];
  crowns: GICrown[];
  emitters: GIEmitter[];
  meshes?: GIMesh[];
  version: number;
}

/** 땅 표면 종류 → 알베도·플래그 (GIHeightField.cls) */
export const GROUND_CLASS = {
  EARTH: 0, ROAD: 1, WALK: 2, WATER: 3, GRASS: 4, FOREST: 5, PLAZA: 6,
} as const;

export function ringBBox(r: Float32Array, out?: Rect): Rect {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i + 1 < r.length; i += 2) { const x = r[i], z = r[i + 1]; if (x < a) a = x; if (x > c) c = x; if (z < b) b = z; if (z > d) d = z; }
  const o = out ?? [0, 0, 0, 0] as Rect; o[0] = a; o[1] = b; o[2] = c; o[3] = d; return o;
}
export function trisBBox(t: Float32Array): Rect {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i + 2 < t.length; i += 3) { const x = t[i], z = t[i + 2]; if (x < a) a = x; if (x > c) c = x; if (z < b) b = z; if (z > d) d = z; }
  return [a, b, c, d];
}
export const fieldBBox = (f: GIHeightField): Rect => [f.x0, f.z0, f.x0 + (f.nx - 1) * f.step, f.z0 + (f.nz - 1) * f.step];

/** 꼴 bbox 를 채우고 묶음 범위를 다시 셈 */
export function finalizeSource(s: GIChunkSource): GIChunkSource {
  const b: Rect = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (r: Rect) => { if (r[0] < b[0]) b[0] = r[0]; if (r[1] < b[1]) b[1] = r[1]; if (r[2] > b[2]) b[2] = r[2]; if (r[3] > b[3]) b[3] = r[3]; };
  for (const p of s.prisms) grow(p.bbox ??= ringBBox(p.ring));
  for (const f of s.fields) grow(f.bbox ??= fieldBBox(f));
  for (const d of s.decks) grow(d.bbox ??= trisBBox(d.tris));
  for (const c of s.crowns) grow([c.x - c.rx, c.z - c.rz, c.x + c.rx, c.z + c.rz]);
  for (const e of s.emitters) grow([e.min[0], e.min[2], e.max[0], e.max[2]]);
  for (const m of s.meshes ?? []) { const b = m.box ??= meshBox(m.tris); grow([b[0], b[2], b[3], b[5]]); }
  s.bounds = b[0] <= b[2] ? b : s.bounds;
  return s;
}

/** 점이 다각형(짝-홀 규칙) 안인가 */
export function inRing(r: Float32Array, x: number, z: number) {
  let inside = false;
  const n = r.length >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = r[i * 2], zi = r[i * 2 + 1], xj = r[j * 2], zj = r[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function meshBox(t: Float32Array): [number, number, number, number, number, number] {
  const b: [number, number, number, number, number, number] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < t.length; i += 3) for (let k = 0; k < 3; k++) { const v = t[i + k]; if (v < b[k]) b[k] = v; if (v > b[k + 3]) b[k + 3] = v; }
  return b;
}
