// 해석 복셀의 기본 알베도 (선형). SPEC §6.2: 복셀 알베도는 MaterialRegistry 가 재질별 평균 알베도(텍스처 평균)를 준다.
//  MaterialRegistry(render-core, P1-4)가 생기기 전까지 이 표를 씀. 값은 scripts/render/gi-albedo.mjs 가
//  public/textures/pbr/<세트>/ 색 텍스처 평균에서 잰 것으로 덮어씀 (gi-albedo.json). 손으로 맞추지 않음 (INV-3, INV-7).
import type { RGB } from './primitives.ts';
import { GROUND_CLASS } from './primitives.ts';
import { srgbToLin } from './format.ts';

const s = (r: number, g: number, b: number): RGB => [srgbToLin(r / 255), srgbToLin(g / 255), srgbToLin(b / 255)];

/** 표면 종류별 (GROUND_CLASS 순서) */
export const GROUND_ALBEDO: RGB[] = [];
GROUND_ALBEDO[GROUND_CLASS.EARTH] = s(118, 108, 94);
GROUND_ALBEDO[GROUND_CLASS.ROAD] = s(88, 88, 86);
GROUND_ALBEDO[GROUND_CLASS.WALK] = s(150, 144, 136);
GROUND_ALBEDO[GROUND_CLASS.WATER] = s(40, 52, 56);
GROUND_ALBEDO[GROUND_CLASS.GRASS] = s(92, 110, 62);
GROUND_ALBEDO[GROUND_CLASS.FOREST] = s(78, 74, 58);
GROUND_ALBEDO[GROUND_CLASS.PLAZA] = s(158, 152, 142);
/** 땅 단면 (지하차도 벽·절개면 — 실제론 옹벽 콘크리트 메시가 래스터 복셀화로 덮음) */
export const SOIL_SIDE: RGB = s(120, 116, 108);
/** 상판 윗면 (아스팔트) / 밑면·옆 (콘크리트) */
export const DECK_TOP: RGB = s(88, 88, 86);
export const DECK_UNDER: RGB = s(150, 148, 142);
/** 터널 천장·벽 */
export const TUNNEL_LINING: RGB = s(140, 138, 132);
/** 잎 (활엽 평균 투과·반사 합의 반사 몫) */
export const LEAF_ALBEDO: RGB = s(70, 92, 52);
/** 커튼월 유리: 실내가 없으므로 어두운 불투명 벽 (SPEC §6.2) */
export const GLASS_WALL: RGB = s(48, 54, 60);

/** 잎 소멸 계수 (1/m): 잎 면적 밀도 0.5 m²/m³ × G 0.5 = 0.25 — 굽기 LEAF_PASS 0.78/m 와 같은 근거 */
export const LEAF_SIGMA = 0.25;

/** 외벽 재질 갈래별 텍스처 평균 (어댑터가 벽 틴트에 곱함) — gi-albedo.json 이 채움 */
export const FACADE_TEX: Record<string, RGB> = { wallPlaster: s(158, 140, 120), wallBrick: s(175, 121, 89), wallConcrete: s(121, 110, 92), wall: [1, 1, 1] };

type Sets = Record<string, RGB>;
const mul = (a: RGB, b: RGB): RGB => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const hexLin = (h: string): RGB => s(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16));
const put = (dst: RGB, v: RGB | undefined) => { if (v) { dst[0] = v[0]; dst[1] = v[1]; dst[2] = v[2]; } };

/** gi-albedo.json ({sets: 세트 이름 → 선형 평균}) 을 표면 종류에 옮김. 틴트는 그 재질을 만드는 월드 코드의 값 (출처를 옆에 적음) */
export function applyMeasuredAlbedo(j: { sets?: Sets } | null | undefined) {
  const t = j?.sets;
  if (!t) return;
  put(GROUND_ALBEDO[GROUND_CLASS.ROAD], t.cleanAsphalt);                                     // roads.ts cleanSurface: clean_asphalt, tint #fff
  if (t.paver) put(GROUND_ALBEDO[GROUND_CLASS.WALK], mul(t.paver, hexLin('#b7a796')));       // roads.ts walkMaterial(paver) × 보행 띠 정점색 (seoulWorld)
  if (t.concrete) put(GROUND_ALBEDO[GROUND_CLASS.EARTH], mul(t.concrete, hexLin('#8f8c87'))); // seoulWorld smats.ground: concrete × #8f8c87
  put(GROUND_ALBEDO[GROUND_CLASS.GRASS], t.grass);
  put(GROUND_ALBEDO[GROUND_CLASS.FOREST], t.soil);
  put(GROUND_ALBEDO[GROUND_CLASS.PLAZA], t.granite);
  put(DECK_TOP, t.cleanAsphalt);                                                                // hdRoads deckAsphalt = cleanSurface
  put(DECK_UNDER, t.tunnelConcrete);
  put(TUNNEL_LINING, t.tunnelConcrete);
  put(SOIL_SIDE, t.tunnelConcrete);
  put(FACADE_TEX.wallPlaster, t.plaster); put(FACADE_TEX.wallBrick, t.brick); put(FACADE_TEX.wallConcrete, t.concrete);
}
