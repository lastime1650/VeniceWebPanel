# 서울 전역 실사 모드 재검토

2026-12-13 · Tier 5와 6은 보류 상태다. 결과는 [로컬 검수 화면](../../../refs/city-review/index.html), [초기 진단](../../../refs/city-review/findings.md), [검수 결과](../../../refs/city-review/review.md)에 있다.

## 자료와 범위

- 행정 경계는 국토지리정보원 연속수치지형도 G0100000의 서울 25개 구를 사용한다. 프로젝트 좌표계의 X는 동쪽, Z는 남쪽이다. 기준점은 (37.5025, 127.115)이며 원본 지도를 변형하지 않는다. 단순 환산 좌표에서의 경계 면적은 약 603km²다. 서울의 공식 행정 면적을 다시 산정한 값으로 사용하지 않는다.
- 건물은 627개 SBLD 타일의 바깥 링 정점 평균점이 경계 안에 있을 때 집계한다. 지붕이 항공에서 검출되지 않은 표시는 미확인 상태다. 철거 확정으로 쓰지 않는다. 원자료의 방공·결측·가림 영역은 보간하지 않는다. [건물 대조와 중정](buildings.md)을 참고한다.
- 지표는 이 PC에 있던 2025 세분류 토지피복지도 137도엽의 2024년 영상 판독값을 사용했다. 도엽 투영을 확인한 후 지도 좌표로 변환해 구멍이 있는 다각형을 함께 판독한다. 1m 중간 자료는 data/seoul/city-work/cover1에만 있다. public/seoul-cover에는 재질 가중치와 건물 근처 음영을 합성한 지형 정점 자료만 발행한다. 5m 맨땅 격자를 2.5m 간격으로 세분해 공유 꼭짓점이 일치한다. 1km 경계의 재질과 음영을 원본 버퍼에서 대조한다.
- 키 큰 식물은 [수관 진단](../../../refs/city-review/canopy/diagnosis.md)을 참고한다. low.py는 토지피복 초지 안쪽에서 2~3m짜리 독립적인 수관 극대점을 찾는다. 평활 높이, 이웃 관측점 및 등록 가로수 거리로 선별한다. 지표와 접촉하도록 렌더링하되 실제 수종을 판정하지 않는다. 청크에서 건물, 차도, 표지판 시야, 공개 시설과 다시 대조해 일부를 제외한다. 후보 수를 실제 나무 수로 읽지 않는다.
- [철도·도로·터널 자료](../../../refs/city-review/network.md)를 참고한다. HD 차도 +0.10m, 보도 +0.26m와 48초 신호를 유지한다. 200m 경계 너머는 상세 객체 그룹이 있을 때만 원경 건물을 숨긴다. 원경은 실사 모드에서 기본으로 켜진다. 비교 실험은 URL에 `&skyline=0`을 추가한다. 낮은 층까지 1.45km, 25.5m 이상은 2.35km까지 청크 중심으로 선별하며, 모바일 반경은 1.32km로 한정한다.
- 스마트서울맵 항공과 네이버 거리뷰는 로컬 대조에만 사용한다. plans.py는 촬영점마다 EPSG:5179로 투영한 건물 링과 시설물 좌표를 기록한다. 384m 사각형이 표시되며 촬영 연도·위치 오차와 고층 지붕의 기복 변위를 고려한다. 후발 신축은 검증되지 않은 옛 항공영상으로 덮어쓰지 않는다. 원본 사진 및 원자료는 배포하지 않는다.

## 공백 지도와 판정 기준

[공백 지도](../../../refs/city-review/index.html#density)는 200m 격자 안에서 등록 건물 중심·가로수·공개 시설·지하철 출입구·선별 거리 시설물이 모두 0인 칸을 따로 표시한다. 도로와 별도 수관 후보가 있을 수 있다. 별도로 서울 안 면적 1만 m² 이상, 5m 간격 토지피복 표본 중 주거·산업·업무 등 25% 이상, 건물 중심 10건 미만인 칸을 추린다. 이 수치는 조사 대상을 고르는 기준이다.

`footprints.py`는 두 그룹의 합집합에서 서울 경계로 잘린 격자와 627타일 전체의 건물 도형을 교차한다. 격자 밖 중심, 중정, 건물 부분의 중첩을 처리한 투영 합집합 면적이며 0.01m² 미만의 접점은 제외한다. 건축법상 건폐율과는 산출 대상이 다르다. `sparse-plans.py`의 주황색 점선은 서울 경계로 자르기 전 전체 칸이다. 번호와 윤곽은 해당 사진의 판독 결과가 아니라 현재 지도 원자료를 겹친 것이다. 타일을 읽을 수 있어도 부분 결측이나 가림은 있을 수 있다. 판독 불가 영역은 그대로 둔다.

`observations.mjs`에 이번 작업의 56개 표본별 육안 관찰을 기록했다. 자료나 렌더가 바뀌면 다시 대조해 갱신한다. `compare.py`는 하단 18픽셀을 제외하고 같은 카메라에서 개발본과 배포본의 채널별 절대차 평균과 차이 20을 넘는 픽셀 비율을 비교한다. 색 차이는 재검수 대상을 고르는 용도다. 기술 검사를 통과했다는 이유로 실사 일치 점수를 올리지 않는다.

## 재현

프로젝트 루트의 Windows PowerShell 5.1에서 실행한다. 자료를 바꾸기 전 백업과 배포 전후 카메라 고정을 유지한다. 가동 중인 원본 로컬 배포본에서만 최초 기준 사진을 만들고 이후에는 보존한다. 검수 화면의 원본 사진은 이 PC의 refs 폴더에 의존한다.

```powershell
$env:PYTHONUTF8='1'
$env:PYTHONPATH=(Join-Path (Get-Location) 'data/seoul/tier4-work/lib')
# 최초 기준 촬영 시에만 실행한다. 이번 기준은 기존 Tier 4 배포본이다.
# node scripts/seoul/city-review/capture.mjs baseline
$env:RENDER_LANE='batch'
node scripts/render/render-lock.mjs run -- python scripts/seoul/city-review/cover.py
node scripts/render/render-lock.mjs run -- python scripts/seoul/city-review/low.py
$env:RENDER_LANE='public'
node scripts/render/render-lock.mjs run -- python scripts/seoul/city-review/cover.py --publish
node scripts/render/render-lock.mjs run -- python scripts/seoul/city-review/low.py --publish
Remove-Item Env:RENDER_LANE
python scripts/seoul/city-review/audit.py
python scripts/seoul/city-review/joins.py
python scripts/seoul/city-review/industry.py
python scripts/seoul/city-review/plans.py
python scripts/seoul/city-review/footprints.py
python scripts/seoul/city-review/sparse-plans.py
node scripts/seoul/tier4-test.mjs
node scripts/seoul/city-review/network-check.mjs
node scripts/seoul/city-review/buildings-check.mjs
node scripts/seoul/city-review/canopy-audit.mjs
npx.cmd tsc --noEmit
npx.cmd tsc --noEmit -p tsconfig.maplab.json
node scripts/seoul/city-review/capture.mjs final
node scripts/seoul/city-review/check.mjs final
python scripts/seoul/city-review/pixels.py baseline final
# 근접·수직·거리뷰 비교와 수정 후 재촬영을 거쳐 빌드한다.
node scripts/render/render-lock.mjs run -- npm.cmd run build
node scripts/seoul/tier1-assets.mjs --review
node scripts/seoul/city-review/capture.mjs dist
node scripts/seoul/city-review/check.mjs dist
python scripts/seoul/city-review/pixels.py dist
python scripts/seoul/city-review/compare.py
node scripts/seoul/city-review/report.mjs
node scripts/seoul/city-review/viewer-test.mjs
```

- 개별 자료를 갱신할 때는 위 링크에 있는 기초 자료 생성 단계를 먼저 실행한다. 중단 후 재개할 때 cover.py는 도엽과 타일 경계에서 이어진다. 기초 자료나 격자 처리 방식을 바꾸면 cover1 중간 폴더도 새 버전으로 분리한다.
- 기준·개발·배포 각 56개 화면의 카메라 좌표와 시선을 저장한다. 8개 거리뷰는 현장 방위와 수직 시야각을 사용한다. 노면 위 카메라 높이는 기본 2.65m이며 양재지하차도 30번은 기존 보정표를 따라 터널 노면 위 2.36m다. 비교 사진은 날짜, 기상, 차와 사람, 카메라 오차를 포함한다.
- Edge 프로세스는 세 묶음으로 나눈다. 재촬영 예시는 `node scripts/seoul/tier1-qa.mjs --review final geumcheon`이다. 오류가 있는 묶음은 기록을 보존하고 수정한 뒤 다시 촬영한다. 밤고개로 시선 이동은 113번 기록하며 청크 소유권 전환, 근경과 원경의 중복, 지표 준비 상태를 검사한다.
- GPU 검사는 기기 의존적이다. 이번 환경은 AMD Radeon Graphics, Edge, Direct3D 11이며 실사 30fps 설정을 유지했다. FPS는 약 21프레임 간격의 표본이다. 위치별로 품질과 함께 읽는다. 검은 잔선 검출은 누락 응답·셰이더 로그 검사에 더한 보조 검사다.
