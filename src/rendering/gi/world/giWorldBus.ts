// 월드 → GI 고리 (SPEC §4 "월드와의 결합": 월드는 청크 로드·해제 이벤트만 냄). 월드 쪽은 이 파일만 import 하고 아래 두 함수만 부름.
//  · seoulWorld.ts: 칸 그림을 다 지은 뒤 built(world, st), 그림을 버릴 때 dropped(key)
//  · 듣는 쪽(GI 어댑터)이 없으면 아무 일도 안 함 (WebGL 기본 경로·베타 서버 영향 0, INV-6)
//  · 돌출 건물 기록(giBuildings)은 buildGroup 이 칸 그룹 userData 에 넣음: 듣는 쪽이 있을 때만 (active)

/** buildGroup 이 칸마다 남기는 돌출 건물 한 채 (seoulWorld extrude 에 넘긴 값 그대로) */
export interface GIBuildingRec {
  pts: number[];
  holes?: number[][];
  /** 벽 아래·처마 높이, 박공·모임지붕 꼭대기 (평지붕이면 ridge = y1) */
  y0: number; y1: number; ridge: number;
  /** 벽 틴트 (THREE.Color, 선형 작업 공간) */
  col: { r: number; g: number; b: number };
  /** 외벽 재질 갈래 (wallPlaster / wallBrick / wallConcrete / wall) */
  mat?: string;
  /** 외벽 종류 (facade.ts FACADE) */
  fac?: number;
  /** 신속 건물 지붕 색 종류 (rapidBuildings ROOF_COLS 번호, 0 = 없음) */
  roofCol?: number;
}

type BuiltFn = (world: unknown, st: unknown) => void;
type DroppedFn = (key: string) => void;

export const giWorldBus = {
  /** 듣는 쪽이 붙었는가 (월드는 이때만 기록을 모음) */
  active: false,
  onBuilt: null as BuiltFn | null,
  onDropped: null as DroppedFn | null,
  built(world: unknown, st: unknown) { if (this.onBuilt) try { this.onBuilt(world, st); } catch (e) { console.warn('gi built', e); } },
  dropped(key: string) { if (this.onDropped) try { this.onDropped(key); } catch (e) { console.warn('gi dropped', e); } },
};
