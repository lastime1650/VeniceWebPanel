import { APARTMENT, type Footprint } from './buildingFaces';

// 2026-07-01 나루터로4길 yIxf-oWXsN6rhRu1FDFjUw. 상세 실측 면과 그 외 추정 구간을 분리한다.
export const MAPLE = {
  GLASS_END:-11, PALE_END:-12, COURT:-13, SCREEN:-14, RETURN:-15,
  GLASS_CORNER:-16, COURT_CORNER:-17, STAIR:-18, COURT_CENTER:-19, COURT_RECESS:-20,
  WALK_FRONT:-89, WALK_RETURN:-90, WALK_GOLD:-91,
} as const;
// 거리뷰 000·149·194에서 보이는 긴 면별로 구분. 화면 왼쪽에서 오른쪽으로 보이는 순서는 정점과 반대다.
const courtyard201:Record<number,number>={
  15:MAPLE.COURT_CORNER, 17:MAPLE.STAIR, 20:MAPLE.COURT_CENTER, 24:MAPLE.COURT_RECESS,
};
export function mapleBays(paint:number, fallback:number) {
  switch(paint) {
    case MAPLE.WALK_FRONT: return 6;
    case MAPLE.WALK_RETURN: return 2;
    case MAPLE.WALK_GOLD: return 8;
    case MAPLE.GLASS_CORNER: return 9;
    case MAPLE.COURT_CORNER: return 8;
    case MAPLE.STAIR: return 2;
    case MAPLE.COURT_CENTER: return 5;
    case MAPLE.COURT_RECESS: return 3;
    default:return fallback;
  }
}
// 139, 239° and 284°. This stone service side has one small vertical
// window stack. Do not stamp a balcony grid on this particular wall.
export function mapleServiceFace(f:Footprint['faces'][number]){
  return Math.abs(f.x+9054.15)<.012 && Math.abs(f.z+934.95)<.012 &&
    Math.abs(f.length-16.6331)<.01 && Math.abs(f.ux-.775562)<.001;
}
export function mapleApartment(plan:Footprint,dong:number) {
  const label=dong===114 ? 10 : dong===201 ? 14 : -1;
  for(const [i,f] of plan.faces.entries()){
    if(i===label){
      f.apartment=APARTMENT.END;
      f.paint=dong===114?MAPLE.GLASS_END:MAPLE.PALE_END;
    } else if(dong===114 && i===0 && mapleServiceFace(f)){
      f.paint=MAPLE.RETURN;
      f.apartment=APARTMENT.REAR;
    } else if(dong===108 && (i===13||i===15||i===17)){
      // July 2026 interior view 020. The 20.17 m face is a window wall,
      // and the two returns each have their own smaller openings.
      f.apartment=APARTMENT.BAY;
      f.paint=i===13?MAPLE.WALK_FRONT:MAPLE.WALK_RETURN;
    } else if(dong===107 && i===17){
      f.apartment=APARTMENT.BAY;
      f.paint=MAPLE.WALK_GOLD;
    } else if (dong===114 && i===11) {
      f.paint=MAPLE.GLASS_CORNER;
    } else if (dong===201 && courtyard201[i]) {
      f.paint=courtyard201[i];
    } else if (f.length<2.25 || f.apartment===APARTMENT.END && dong!==201) {
      f.paint=MAPLE.RETURN;
    } else {
      // 201동 놀이마당 면은 작은 세로창, 114·205동 도로 면은 유리 외피와 밝은 구조 프레임이다.
      const yard=dong===201 || (dong!==114 && dong!==205 && f.apartment===APARTMENT.REAR);
      f.paint=yard?MAPLE.COURT:MAPLE.SCREEN;
    }
  }
  return label;
}

// measured facade: 밤고개로, 2026-01-30 네이버 거리뷰 b5eZIEjK4GHwYBEMNF7R4w
// pan-000·060·104·149·014-t30. aTxt.x의 음수는 이름을 덧씌우지 않는 재질 구분이다.
export const BAM = {
  WEST: -2, NORTH: -3, SOUTH: -4, CORNER: -5, PARTIAL: -6, LH_WEST: -7, LH_SOUTH: -8,
} as const;
const fronts = new Map<number,[number,number]>([
  [104,[-783.49,2678.31]], [105,[-772.81,2734.50]],
  [302,[-738.87,2908.09]], [304,[-746.08,2872.62]], [305,[-712.56,2851.60]],
  [306,[-756.61,2835.84]], [307,[-727.47,2812.68]], [308,[-765.25,2793.65]],
]);

/** 지형도 동 번호와 서측 벽 중앙점이 모두 맞을 때만 적용한다. 보이는 면 이외는 inferred. */
export function surveyedApartment(plan: Footprint, dong: number) {
  const anchor = fronts.get(dong);
  if (!anchor) return -1;
  const lh = dong === 104 || dong === 105;
  const face = plan.faces.findIndex(f => f.nx < -.94 && f.length > 9 && f.length < (lh ? 19 : 11) &&
    Math.hypot(f.x + .5*f.length*f.ux-anchor[0],f.z + .5*f.length*f.uz-anchor[1]) < .5);
  if (face < 0) return -1;
  const west = plan.faces[face];
  west.apartment = APARTMENT.END;
  // 307동 서측은 일부만 관측된다. 306동 바로 뒤로 보이는 부분에는 번호를 덧씌우지 않는다.
  west.paint = lh ? BAM.LH_WEST : dong === 307 ? BAM.PARTIAL : BAM.WEST;
  // 305동은 인접 동에 가렸다. 306동과 308동의 남측, 302·304동 북측은 실제 사진에서 확인.
  for (const f of plan.faces) {
    if ((dong === 302 || dong === 304) && f.nz < -.94 && f.length > 31)
      f.paint = BAM.NORTH;
    if ((dong === 306 || dong === 308) && f.nz > .94 && f.length > 24)
      f.paint = BAM.SOUTH;
    if ((dong === 306 || dong === 308) && f.length < 5 && f.x < anchor[0]+8 && f.z > anchor[1])
      f.paint = BAM.CORNER;
    if (lh && f.nz > .94 && f.length > 14) f.paint = BAM.LH_SOUTH;
  }
  return face;
}
