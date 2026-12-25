// 복셀 장면 클립맵(VSC) 벽돌 형식 — SPEC §6.2
//  · 캐스케이드 c 의 복셀 크기 s_c (1·2·4·8 m), 격자는 세계 원점에 고정된 정수 복셀 좌표 (토로이달 스크롤에서 같은 복셀이 같은 자리에 남도록)
//  · 벽돌 = 8³ 복셀. 벽돌 좌표 b = floor(복셀 좌표 / 8)
//  · 칸마다 세 RGBA8 (CPU 해석 복셀화가 채움; 거리장 R8 과 SVF RGBA8 은 GPU 가 만듦 — 합계 약 17 B/칸)
//     albedoOpacity: rgb = 선형 알베도의 sRGB 부호화, a = 불투명도 (광선이 이 칸을 지날 때 막힐 확률, 0–255)
//     normalFlags:   rg = 팔면체 법선 (8+8 bit), b = 플래그, a = 단단한 것 덮임 비율 (잎 빼고, 0–255; 거리장 문턱 0.5)
//     emissive:      rgb = 발광 색(최대 성분으로 나눈 값, sRGB 부호화), a = log2 휘도 부호 (0 = 없음)
//  · 순서: 칸 x 가 가장 빠르고, 그다음 y, z  (index = (z*8 + y)*8 + x) — 굽기(bake-trace)와 같은 순서
//  이 파일은 three 에 기대지 않음 (워커·Node 시험에서 그대로 씀)

export const BRICK = 8;
export const BRICK_VOXELS = BRICK * BRICK * BRICK;   // 512

/** 칸 플래그 (normalFlags.b) */
export const VF = {
  /** 여섯 이웃까지 모두 꽉 참 — 법선 의미 없음 (땅속·건물 속) */
  INTERIOR: 1,
  /** 잎 (Beer–Lambert 확률 투과, SPEC §6.2) */
  LEAF: 2,
  /** 유리·커튼월 (실내 없음 → 어두운 불투명 벽, 반사 캡처 대상) */
  GLASS: 4,
  /** 물 */
  WATER: 8,
  /** 칸보다 얇은 판 (양면): 법선 = 주된 면 축, 쓰는 쪽이 광선 쪽으로 뒤집음 (n·d > 0 이면 −n) — 0.3 m 지붕·캐노피 (시험 P4-D2) */
  THIN: 16,
  /** 차도·포장 */
  ROAD: 32,
  /** 발광 칸 */
  EMISSIVE: 64,
  /** 다리·고가 상판 */
  DECK: 128,
} as const;

// ── sRGB 8 bit
export function linToSrgb(c: number) {
  c = c <= 0 ? 0 : c >= 1 ? 1 : c;
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}
export function srgbToLin(c: number) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const SRGB_DECODE = new Float32Array(256);
for (let i = 0; i < 256; i++) SRGB_DECODE[i] = srgbToLin(i / 255);
export const encAlbedo = (lin: number) => Math.round(linToSrgb(lin) * 255);
export const decAlbedo = (b: number) => SRGB_DECODE[b];

// ── 팔면체 법선 (8+8 bit)
export function encOct(nx: number, ny: number, nz: number): [number, number] {
  const l = Math.abs(nx) + Math.abs(ny) + Math.abs(nz) || 1;
  let u = nx / l, v = nz / l;
  if (ny < 0) {
    const ou = u, ov = v;
    u = (1 - Math.abs(ov)) * (ou >= 0 ? 1 : -1);
    v = (1 - Math.abs(ou)) * (ov >= 0 ? 1 : -1);
  }
  const q = (x: number) => Math.max(0, Math.min(255, Math.round((x * 0.5 + 0.5) * 255)));
  return [q(u), q(v)];
}
export function decOct(a: number, b: number): [number, number, number] {
  let u = (a / 255) * 2 - 1, v = (b / 255) * 2 - 1;
  const y = 1 - Math.abs(u) - Math.abs(v);
  if (y < 0) {
    const ou = u, ov = v;
    u = (1 - Math.abs(ov)) * (ou >= 0 ? 1 : -1);
    v = (1 - Math.abs(ou)) * (ov >= 0 ? 1 : -1);
  }
  const l = Math.hypot(u, y, v) || 1;
  return [u / l, y / l, v / l];
}

// ── 발광 (로그 부호화): a = round((log2 L + 12) * 8), 1..255 → L ∈ [2^-11.9, 2^19.9]; 0 = 없음. 한 걸음 = 1/8 stop (≈ 9 %)
export const EMIT_LOG_BIAS = 12, EMIT_LOG_SCALE = 8;
export function encEmissive(r: number, g: number, b: number): [number, number, number, number] {
  const m = Math.max(r, g, b);
  if (!(m > Math.pow(2, -EMIT_LOG_BIAS))) return [0, 0, 0, 0];
  const a = Math.max(1, Math.min(255, Math.round((Math.log2(m) + EMIT_LOG_BIAS) * EMIT_LOG_SCALE)));
  return [encAlbedo(r / m), encAlbedo(g / m), encAlbedo(b / m), a];
}
export function decEmissive(r: number, g: number, b: number, a: number): [number, number, number] {
  if (!a) return [0, 0, 0];
  const L = Math.pow(2, a / EMIT_LOG_SCALE - EMIT_LOG_BIAS);
  return [decAlbedo(r) * L, decAlbedo(g) * L, decAlbedo(b) * L];
}

// ── 캐스케이드·칸 사다리 (SPEC §6.2 표)
export interface CascadeDef { cell: number; dims: [number, number, number] }
export interface VscConfig { cascades: CascadeDef[] }
const D128: [number, number, number] = [128, 64, 128];
const D48: [number, number, number] = [128, 48, 128];
const D96: [number, number, number] = [96, 32, 96];
/** 칸(L0–L9) → VSC 구성. L8–L9 는 GIFallback (null) */
export function vscForTier(level: number): VscConfig | null {
  if (level <= 3) return { cascades: [1, 2, 4, 8].map((cell) => ({ cell, dims: D128 })) };
  if (level === 4) return { cascades: [2, 4, 8].map((cell) => ({ cell, dims: D48 })) };
  if (level <= 7) return { cascades: [2, 8].map((cell) => ({ cell, dims: D96 })) };
  return null;
}
/** 한 칸당 GPU 바이트 (SPEC §6.2, 2026-12-14): 알베도 4 + 법선 4 + 하늘 보임 큐브 8 (RGBA8 2 장) + 발광 4 (P4 발광 주입 때 붙음) = 20.
 *  거리장은 점유 계층(벽돌 u32)으로 바뀌어 칸 단위 바이트가 없음. 지금 GPU 실측은 발광 없이 16 (VoxelGPU.bytes) */
export const BYTES_PER_VOXEL = 20;
export function vscBytes(cfg: VscConfig) {
  return cfg.cascades.reduce((s, c) => s + c.dims[0] * c.dims[1] * c.dims[2] * BYTES_PER_VOXEL, 0);
}

/** 해석 복셀화 결과 벽돌 하나 */
export interface BrickData {
  cascade: number;
  /** 벽돌 좌표 (세계 고정, 캐스케이드 복셀 단위 / 8) */
  bx: number; by: number; bz: number;
  /** empty: 모두 빈 칸 (배열 없음), solid: 모두 INTERIOR (fill 만), mixed: 배열 있음 */
  kind: 'empty' | 'solid' | 'mixed';
  albedoOpacity?: Uint8Array;
  normalFlags?: Uint8Array;
  emissive?: Uint8Array;
  /** kind = solid 일 때 채울 값 (albedoOpacity, normalFlags) */
  fill?: [number, number, number, number, number, number, number, number];
}
