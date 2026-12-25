# 서울 주거지 모델 재현과 검수

최근 서울 전역 1,005건의 판정 갱신과 212시점 대조는 [후속 검증 절차](README-city.md) 및 [통합 대조표](../../../refs/residence/city/index.html)를 함께 사용한다.

[변경 기록과 남은 오차](../../../refs/residence/review.md) · [거리뷰와 모델 비교](../../../refs/residence/index.html) · [작업 지침](../../../AGENTS.md)

Windows PowerShell 5.1에서 `C:\VeniceWeb`을 작업 폴더로 쓴다. 실행 중 명령이 실패하면 해당 단계를 확인하고 종속 단계로 넘어가기 전에 고친다. 원본 대장, 도형과 거리뷰는 로컬에 보관한다. 이 절차는 네이버에 접속하거나 새 거리뷰를 수집하지 않는다. 154번 이후 계획은 보류 상태다.

## 모델에 들어가는 자료

- [건물](../../../refs/residence/reconcile-review.md)과 [승인 내역](../../../refs/residence/reconcile-city-review.md)은 원본 타일의 해시·행·첫 꼭짓점과 보정 자료를 연결한다. 원본 타일 교체 시 기존 행 번호를 그대로 사용하지 않는다. 라그란데·포레온 보류 42동, 개포상록 12동, 이문 구역은 서로 다른 자료를 쓴다.
- [거리뷰 색인](../../../refs/roadview/residence/captures.json)에서 실제 촬영 위치와 방위, 상하 각도, 촬영일을 읽는다. [시점 정의](views.mjs)와 [교차 확인](evidence.mjs)은 공사장·실내·지하 제외, 사진 중복과 JPEG 무결성, 25개 구에 대한 시점 분포를 확인한다. [외벽 기록](wall-notes.mjs)은 측면별로 판독한 값이다. 사진 해시는 등록 파일 확인용이다.
- [진입부](../../../refs/residence/approach-review.md), [식생](../../../refs/residence/garden-review.md), [담장](../../../refs/residence/boundary-review.md), [놀이공간](../../../refs/residence/play-review.md)의 원자료와 생성 과정을 각 문서에 기록했다. 전체 재생성 전 기존 결과, 백업과 사용한 개별 보정 내용을 비교한다.
- [서울 소스](../../../src/character/world/seoul/)에서 `rapidBuildings.ts`는 건물 자료를 결합하고 `rapidExtrusion.ts`는 외곽과 각 면을 정한다. `residencePlan.ts`, `residenceSurvey.ts`, `residenceFacade.ts`, `residenceTrim.ts`, `buildingKit.ts`가 일반화한 면과 실물 대조 면의 창호와 출입구를 구분한다. `estateCourtPlan.ts`, `estateCourt.ts`, `estateCourtSoil.ts`, `estateCorners.ts`와 `courtModels.ts`가 바닥·통로·시설·식재와 모델을 연결한다. 광원과 지형은 기존 `seoulWorld.ts`를 공유한다.

## 입력과 형상 검증

```powershell
$env:PYTHONUTF8 = '1'
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTHONPATH = Join-Path (Get-Location) 'data/seoul/tier4-work/lib'
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/reconcile-height-check.mjs
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/reconcile-refit-check.mjs
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/approach-annex-check.mjs
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/approach-clear-check.mjs
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/street-ray.mjs
node scripts/seoul/residence/wall-check.mjs
```

`rapidChunk(i,j)`에는 200m 청크 번호를 넘긴다. 세계 좌표를 그대로 전달하면 자료가 있는 위치에서도 빈 응답을 받는다. 광선과 판독을 대조하고 면별 보정을 실제로 바꾸는 경우에만 원본을 백업하고 `node scripts/seoul/residence/wall-check.mjs --write`를 실행한다. 옵션 없이 다시 검사한다.

다음 순서는 건물 보정 자료를 교체했을 때 쓴다. [분류 집계](../../../refs/residence/profiles-review.json)와 [문 검사](../../../refs/residence/doors-geometry.json)의 `source`와 `revision` 또는 `version`이 서로 맞아야 한다. 외부 배포는 수행하지 않는다.

```powershell
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/inventory.mjs
python scripts/seoul/residence/paving.py
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/profiles.py
$env:RENDER_LANE = 'public'
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/profiles.py --publish
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/paving-check.mjs
python scripts/seoul/residence/doors.py
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/envelope-test.mjs
python scripts/seoul/residence/doors.py --views
python scripts/seoul/residence/district-plan.py
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/shape-check.mjs
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/seam-fields.mjs road-joins seoul
```

## 실물과 대조한 모델

리센츠와 장승배기역의 형상 또는 재질 좌표를 고친 경우 다음 순서로 다시 내보낸다. [원본 Blender 파일과 검사 결과](../../../refs/residence/models/)에서 모델 간 물리 단위, 기준점, 삼각형, UV와 색상 전달 오차를 확인한다. 오류가 없을 때만 공개 폴더에 복사한다. 거리뷰 이미지는 포함하지 않는다.

```powershell
node scripts/seoul/residence/model-plan.mjs
$env:Path = 'C:\Program Files\Blender Foundation\Blender 5.2;' + $env:Path
$env:RENDER_LANE = 'blender'
node scripts/render/render-lock.mjs run -- blender.exe --background --factory-startup --python-exit-code 1 --python scripts/seoul/residence/model-build.py
node scripts/seoul/residence/model-check.mjs
$env:RENDER_LANE = 'public'
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/model-check.mjs --publish
```

[기준 카메라](../../../refs/residence/baseline/poses/)를 보존한다. `maple-service.mjs`가 139번 시점에서 창을 담은 인스턴스가 거리별로 활성화되는지 검사한다. `interior-fit.py`는 그 중심과 다른 두 방위의 사진 판독값을 비교한다. `corner-check.py`는 28·95번 지점의 진입 시설 평면과 HD 차도, 주변 건물 사이의 간격을 검사한다.

```powershell
$env:RENDER_LANE = 'batch'
node scripts/seoul/residence/maple-service.mjs
python scripts/seoul/residence/interior-fit.py
python scripts/seoul/residence/jangseung-fit.py
node scripts/seoul/residence/court-check.mjs
node scripts/seoul/residence/court-soil-check.mjs
python scripts/seoul/residence/court-clearance.py
python scripts/seoul/residence/corner-check.py
node scripts/seoul/residence/sky-check.mjs
node scripts/seoul/residence/surface-check.mjs
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit -p tsconfig.maplab.json
$env:RENDER_LANE = ''
```

## 화면 대조와 로컬 빌드

[개발 서버](http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0)와 [로컬 배포본](http://localhost:3847/maplab/?light=replica&photoreal=1&weather=overcast&flare=0)을 쓴다. 브라우저와 전체 빌드는 기본 렌더 잠금 한 칸만 쓴다. `capture.mjs`와 `viewer-qa.mjs`는 자체적으로 잠금을 얻으므로 중복으로 감싸지 않는다.

- 고정 검수 묶음 70·71·72는 43·80·47장이다. 각 묶음마다 새 Edge로 같은 순서와 시야에서 확인한다. `--panel`을 생략하면 전체 후보 기준으로 번호가 바뀐다.
- 변경 전 기준 사진은 [보관 소스](../../../backup/residence-20261213-2054/seoul/)의 모듈을 개발 서버에서만 재현한 것이다. 기존 기준 사진을 덮어쓰지 않는다. 새 기준이 필요하면 기존 출력과 매니페스트를 먼저 별도 보존하고 `node scripts/seoul/residence/backup-check.mjs`, `node scripts/seoul/residence/capture.mjs baseline 70-72 --panel` 순으로 검증한다. 같은 `baseline/poses`와 계획 해시를 개발본과 배포본에서 대조한다.
- 실행이 끊겼을 때만 동일 소스와 계획에서 `--resume`을 쓴다. 이전 실행의 실패 파일·로그는 따로 보존한다. 수정 후 같은 묶음을 다시 검사할 때에는 해당 번호를 지정하고 `--resume`을 뺀다. 비교 높이는 고정하고 지면 차이가 18cm를 넘을 때 별도로 `field-*.jpg`를 저장한다.
- 개발본 검사와 시각 검토를 통과한 뒤에만 전체 빌드를 실행한다. `dist` 검사에는 빌드 직후의 3847 서버를 쓴다. 개별 화면을 불러올 때 쓰는 `at=위도,경도`와 `view=방위,상하각,높이,수직화각`은 로컬 비교 페이지에서 생성한다. 걷거나 카메라 모드를 바꾸면 일반 조작으로 돌아간다.

```powershell
$env:RENDER_LANE = ''
node scripts/seoul/residence/capture.mjs list 70-72 --panel
node scripts/seoul/residence/evidence.mjs
node scripts/seoul/residence/capture.mjs final 70-72 --panel
node scripts/seoul/residence/check.mjs baseline final
python scripts/seoul/residence/screen-check.py final
node scripts/render/render-lock.mjs run -- npm.cmd run build
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- node scripts/seoul/tier1-assets.mjs --residence
$env:RENDER_LANE = ''
node scripts/seoul/residence/capture.mjs dist 70-72 --panel
node scripts/seoul/residence/check.mjs
python scripts/seoul/residence/screen-check.py dist
node scripts/seoul/residence/viewer.mjs
node scripts/seoul/residence/viewer-qa.mjs
```

화면 차이에 날씨, 노출, 시간에 따른 미세한 색 변화와 거리별 정밀도 변화가 포함된다. `pixels.json`의 수치는 비거나 크게 달라진 화면을 찾는 데 사용한다. 전체 도시의 실측 정확도를 의미하지 않는다.
