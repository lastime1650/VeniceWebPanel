# 수변 회랑 지형 (terrain-river)

한강·지천·호수의 물가, 호안, 둔치, 제방 비탈과 물 바닥을 자료로 다시 짓는 단계다. 회랑 밖은 base(terrain-core)를 그대로 둔다.
사양과 계약은 [docs/terrain/PLAN.md](../../../docs/terrain/PLAN.md), 진행 기록은 [docs/terrain/log-river.md](../../../docs/terrain/log-river.md)에 있다.

## 원천
| 무엇 | 원천 | 비고 |
|---|---|---|
| 물 면 (물가선) | NGII 1:5,000 `N3A_E0032111` 하천 수면, `N3A_E0052114` 호수·저수지, (E001 실폭하천 ∩ 환경부 토지피복 711·712) | E0032111 의 큰 면은 고리 순서가 섞여 있어 고리 방향으로 읽는다 (`river_common.poly_from_rings`) |
| 한강 수위 | 한강홍수통제소 실시간 해발수위 (`data/seoul/structures-work/han-levels.json`) | 잠실수중보 위 6.52, 아래 2.96–3.22. 평상시 관리 수위로 씀 (inferred) |
| 지천·호수 수위 | 물가 밖 0–25 m NGII 표고점·등고선 꼭짓점 (둑 증거) | `river_levels.py` |
| 둔치·제방 높이 | NGII 표고점·등고선 꼭짓점, base 의 둑마루(지상 HD 노면 맞춘 것) | `river_solve.py` |
| 꺾임선 | NGII 옹벽 F004(끊김), 법면 F003·제방 C005(꺾임), 물가선(꺾임) | terrain-core `dtm2.breaklines()` 캐시를 같이 씀 |
| 회랑 경계 | 지상 HD 차로, NGII 간선 도로(한강 다리 빼고), 제방·법면 상단, 큰 건물(≥ 400 m²), 서울 경계 | `river_corridor.py` |

NGII 와 HD 원자료, 항공 사진은 이 PC 에만 둔다. public 에는 가공한 높이 타일만 간다.

## 순서
```
node scripts/seoul/terrain/river-osm.mjs                                        # (분석용) OSM 공원·물·제방·길
python -I -X utf8 scripts/seoul/terrain/river_levels.py build                   # 수위 → data/seoul/ground/river/water_level.npz
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/river_corridor.py all <base_dir>
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/river_solve.py all <base_dir> data/seoul/ground/stage/river-latest
RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/river_publish.py data/seoul/ground/stage/river-latest   # 미리보기 ?groundv=river
python -I -X utf8 scripts/seoul/landscape/bake.py <ground_dir> data/seoul/ground/river/landscape data/seoul/ground/river/water_level.npz
RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/river_publish.py landscape data/seoul/ground/river/landscape
```
- 한강만 빠르게: `river_corridor.py han`, `river_solve.py han`.
- `river_build.py` 는 v1 (판 평면 맞춤) 으로, 비교용으로만 남겼다.

## 모형 (v2)
- 미지수는 회랑 땅 마디다. 고정하는 것:
  - 물 마디 = 수위 (물가선의 땅 = 수면)
  - 회랑 밖 = base (둑마루·도시와 턱 없음)
- 자료와 매끈함:
  - 자료는 표고점 σ 0.1, 등고선 꼭짓점 σ 0.4 (다리 면 위 점은 뺌), Huber 두 번.
  - 매끈함은 박판 + 막이다 (terrain-core 와 같은 τ).
  - 자료 없는 둔치는 곡률 최소라 평면이 되고, TIN 물결은 원리적으로 생기지 않는다.
- 물 바닥 (inferred):
  - 한강 본류: 수위 − 0.5 → 20 m 안쪽부터 − 4
  - 폭 35 m 넘는 지천·호수: − 0.5 → 15 m 안쪽부터 − 2.5
  - 지천: − 0.3 → 5 m 안쪽부터 − 1.0
- 지천 수위 (inferred):
  - 역(5 m) 마다 둘레 ±60 m 둑 증거의 10 번째 백분위 − 0.5 (물가선에 닿은 꼭짓점은 − 0.2) → 21 역 중앙값 → 하류로 누적 최솟값 (위 한계 계단).
  - 계단이 2.5 m 넘게 내려가는 자리마다 매듭을 두고 직선으로 잇는다 (5 m 물 폭포 없음).
  - 한강에 닿는 하류 끝은 한강 수위에 잇고, 어디서도 한강 수위보다 낮지 않다.
- 호수: 물가 밖 3–30 m 점의 20 번째 백분위 − 0.5.

## 검사 도구
- `river_view.py`: 항공 + 1:5,000 선 + 회랑
- `river_xsec.py`: 횡단면
- `river_profile_plot.py`: 지천 종단면
- `river_wave.py`: 둔치 물결 지표
- `river_bridges.py` + `river-shots.mjs` + `river_sheet.py`: 다리 밑 시점 전후 촬영 (렌더 잠금, flare=0)
