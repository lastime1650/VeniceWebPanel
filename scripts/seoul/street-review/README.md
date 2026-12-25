# 서울 전역 품질 재검토 후속 작업

2026-12-13 · [시점별 비교](../../../refs/street-review/index.html) · [검수 기록](../../../refs/street-review/review.md) · [신축 단지 정합](bld-review.md)

## 자료 범위

- [나루터로4길](../../../refs/street-review/naruteo-plan.md) · [서초대로23길](../../../refs/street-review/seocho-entry/design.md) · [태봉로](../../../refs/street-review/taebong-plan.md). 세 지점의 기존 정수직 장면, 스마트서울맵 항공 타일, 네이버 거리뷰의 방향별 사진 및 원본 HD 도형을 대조했다. 사진과 항공영상은 이 PC의 `refs/` 아래에만 있다. 빌드에 넣지 않는다.
- `inventory.py`는 공사 중으로 분류한 서울 전역의 대상과 대장 연결 후보를 확인한다. [대조 목록](../../../refs/street-review/building-review.json)은 검색용이다. 단일 후보도 동 외곽·대지·층수·높이를 확인하기 전에는 배치하지 않는다. [세 단지별 목록과 재현 절차](bld-review.md)는 별도로 관리한다.
- `aerial.py`는 EPSG:5179 좌표계에서 0.5m 간격으로 기존 건물, 숨긴 구형 도형, 추가한 건물의 꼭짓점과 원본 수목 좌표를 투영한다. 지점별 384m 폭의 창으로 단지 전체 수를 세면 안 된다. 지도 중앙 십자선은 항공 비교 영역의 중심이다.
- [신축 후보 대조표](../../../refs/street-review/candidates.html)는 미반영 단일 대장 후보 42건의 수치지도·건축면적·OSM·기존 건물 간섭을 표시한다. [이미 확인한 단지에서 보류한 동](../../../refs/street-review/bld-estates.json)과 기준이 다르다. 전자는 도형에서 찾은 후보이고, 후자는 대장에서 출발한 보류 목록이다. 집계 수가 같더라도 합산하지 않는다. 표제부의 긴 원본 식별자는 Python 정수와 문자열을 사용해 대조한다.
- 기존 건물 타일 인덱스, 지형 및 HD 자료는 유지한다. 신축 동과 숨길 행은 현행 데이터의 해시와 일치할 때만 사용한다. `naruteoSurvey.ts`와 `taebongTerrain.ts`의 국소 좌표, 토지 단면과 이전 도색의 좌표 범위도 원본 교체 시 재확인한다.

## 재현 절차

프로젝트 루트에서 Windows PowerShell 5.1로 실행한다. 지도 원점은 (37.5025, 127.115), 청크 크기는 200m이다. 차도와 보도의 높이는 각각 지면에서 +0.10m, +0.26m다. 실사 모드의 기존 30fps 설정을 유지한다.

```powershell
$env:PYTHONPATH = Join-Path (Get-Location) 'data/seoul/tier4-work/lib'
$env:PYTHONUTF8 = '1'
$env:PYTHONDONTWRITEBYTECODE = '1'
python scripts/seoul/street-review/inventory.py
node scripts/seoul/street-review/bld-check.mjs
node scripts/seoul/street-review/naruteo-hd.mjs
node scripts/seoul/street-review/naruteo-check.mjs
python scripts/seoul/street-review/naruteo-check.py
python scripts/seoul/street-review/seocho-entry.py
node scripts/seoul/street-review/seocho-model.mjs
node scripts/seoul/street-review/taebong-check.mjs
node scripts/seoul/city-review/network-check.mjs
node scripts/seoul/tier4-test.mjs
npx.cmd tsc --noEmit
npx.cmd tsc --noEmit -p tsconfig.maplab.json
```

`capture.mjs`는 [Edge 촬영기](../tier1-qa.mjs)를 거리 3곳, 8대 거점, 단지와 생태통로의 세 묶음으로 실행한다. 뒤에 1, 2, 3 중 하나를 붙이면 해당 묶음만 실행한다. 기존 결과에 오류가 있으면 기록을 보존한 뒤 새로 검사한다. 기준본은 1차 서울 전역 개선 후, 이번 작업 전 로컬 배포본이다. 이전 버전이 3847 포트에서 서비스될 때만 `node scripts/seoul/street-review/capture.mjs baseline`으로 촬영한다. 현재 배포본으로 기준본을 덮어쓰면 전후 비교가 사라진다.

```powershell
# 기존 5173 개발 서버와 3847 로컬 배포 서버
node scripts/seoul/street-review/capture.mjs final
node scripts/seoul/street-review/check.mjs final
python scripts/seoul/street-review/frames.py final
# 근접 및 1인칭 시점 검수 후 전체 빌드
node scripts/render/render-lock.mjs run -- npm.cmd run build
node scripts/seoul/tier1-assets.mjs --street
node scripts/seoul/street-review/capture.mjs dist
node scripts/seoul/street-review/check.mjs dist
python scripts/seoul/street-review/frames.py dist
python scripts/seoul/street-review/aerial.py
python scripts/seoul/street-review/candidates.py
node scripts/seoul/street-review/report.mjs
node scripts/seoul/street-review/viewer-test.mjs
```

- [카메라 목록](views.mjs)은 25개 거리뷰 방향, 6개 상공과 보행 시점, 8개 거점, 6개 단지 시점, 생태통로 3개 시점을 지정한다. 기준본의 위치와 주시점, 화각을 사용하고 실제 카메라 위치는 1mm 미만 오차로 대조한다. 거리뷰 렌즈 높이는 노면에서 2.65m로 추정했다.
- [경로 검사](drive.mjs)는 나루터로4길의 차도와 보도, 태봉로 생태통로에서 1m마다 해당 청크와 지표가 준비되고 새 프레임이 그려졌는지 확인한다. 촬영한 9장은 고정 시점 수에 넣지 않는다. 지면으로부터 같은 높이를 유지하므로 보정된 구간의 절대 고도는 전후가 다르다.
- [화면 검사](frames.py)는 검은 잔선과 비정상적으로 균일한 화면을 선별한다. 화면 아래 18픽셀을 제외한 개발본과 배포본의 평균 색 차이도 기록한다. 통과 여부와 현장 일치도는 구분한다.
- `viewer.html`은 로컬 보고서 템플릿이다. `report.mjs` 실행 후 [index.html](../../../refs/street-review/index.html)을 연다. 자료 파일은 PC에서 상대 경로로 읽으며 서버에 업로드하지 않는다. 지도 링크는 로컬 지도에서 해당 중심 근처로 이동한다. 고정 카메라·시선을 재현할 때는 촬영기를 사용한다.
