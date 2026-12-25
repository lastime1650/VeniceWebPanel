# 서울 Tier 4 데이터 갱신과 검수

작업 폴더는 `C:\VeniceWeb`이다. 현재 배포 데이터는 [시설물 인덱스](../../../public/seoul-infrastructure/index.json) 한 파일이다. 중간 데이터와 검수 결과는 [refs/tier4](../../../refs/tier4)에 저장한다. 원본 자료를 갱신할 때 기존 인덱스, 중간 파일과 전후 촬영 결과를 먼저 보존한다.

## 자료와 적용 범위

- 지하철 출입구의 기준점과 출구 번호, 노선, 노선색은 로컬 [OpenStreetMap](https://www.openstreetmap.org/copyright) 추출본에서 읽는다. 서울시 지하철역 연계 지하도 공간정보의 지상 노드와 링크를 역명과 거리로 대조해 1,442곳에 연결했다. 출입구 좌표와 서울시 노드가 다를 수 있다.
- 역명과 출구 번호로 서울교통공사의 [캐노피 자료](https://data.seoul.go.kr/dataList/OA-22449/F/1/datasetView.do), [에스컬레이터 자료](https://data.seoul.go.kr/dataList/OA-22486/F/1/datasetView.do), [9호선 자료](https://data.seoul.go.kr/dataList/OA-22443/F/1/datasetView.do)를 연결했다. 지붕 자료가 없으면 지도에 덮개가 표시된 곳만 지붕을 설치한다. 계단 방향은 계단 선형, 지하 링크, 역 중심과 도로 접선으로 추정한다. 실측 폭이 없거나 여유 공간이 부족하면 표준 크기를 적용한다.
- 역명과 번호로 구분한 후보 1,663곳 중 1,463곳은 입체 입구, 107곳은 표지만 배치했다. 배치할 공간이 부족한 93곳은 제외했다. 기존 양재역 복제 구역 출입구는 중복 생성하지 않는다. [좌표 검사](../../../refs/tier4/placement.json)에서 기준점 이동 거리의 중앙값은 0.78m, 최대값은 11.98m다. 5m를 넘는 153곳은 후속 현장 대조 우선 대상이다.
- 국토지리정보원 수치지형도 G0010000 경계와 A0110020 터널, 정밀도로지도, 5m 표고 자료를 사용한다. 터널은 이름이 일치하고 입구가 터널 도형에서 28m 이내이며 충분한 지형 높이가 확보된 경우에 적용한다. 남산 2호터널은 두 방향을 하나의 입구로 묶는다. 조명과 차로 신호는 고정되어 있다. 내부 모델은 각 진입부에서 최대 100m까지 이어진다. 양재지하차도는 기존 단면과 조명을 이용한다.
- 방음벽은 지도 선형을 따라 별도 높이 정보가 없으면 4.5m로, 재질 정보가 없으면 투명 패널로 구성한다. 벤치, 우체통, 쓰레기통, 한전 전력함은 위치가 확인된 시설물 중 지상 차도와 기존 구조물을 피한 것만 사용한다. 전력함 자료에는 실제 개폐기 형식이 없어 외함만 표현했다.
- 차선과 정지선은 기존 HD 원도형을 유지한다. 타이어 자국, 도료 마모, 빗물받이, 맨홀, 점자블록은 도로 형상에 따른 표현이다. 실제 마모 상태와 맨홀별 측량 결과를 나타내지는 않는다.

## 재생성

PowerShell 5.1에서 실행한다. 로컬 Python 환경에 NumPy, SciPy, Shapely 2, pyproj, pyshp, osmium, openpyxl, requests를 사용한다. `sources.py`는 내려받은 표를 `data/seoul/tier4-work`에 캐시한다. 자료 파일을 갱신할 때는 파일 순번과 열 형식을 먼저 확인한다. 로컬 지도 원본은 `data/seoul/src`, 완성된 지형·건물·정밀도로지도는 `public`에서 읽는다.

```powershell
$env:PYTHONUTF8='1'
$env:PYTHONPATH=Join-Path (Get-Location) 'data/seoul/tier4-work/lib'
foreach ($task in @('sources','extract','metro','civil','furniture')) {
  python "scripts/seoul/infrastructure/$task.py"
  if ($LASTEXITCODE -ne 0) { throw $task }
}
$env:RENDER_LANE='public'
node scripts/render/render-lock.mjs run -- python scripts/seoul/infrastructure/publish.py
$env:RENDER_LANE=''
if ($LASTEXITCODE -ne 0) { throw 'publish' }
python scripts/seoul/infrastructure/check.py
node scripts/seoul/tier4-test.mjs
```

`check.py`는 출입구와 거리 시설물의 바닥 사각형, 지상 차도와의 교차 면적, 기존 구조물과의 중심 간격, 출입구 표지 사이 거리를 대조한다. 고가도로 상판은 별도 높이로 분리한다. 시설물이 겹친 것으로 판단하는 차도 교차 면적 기준은 0.01m²다. 이 검사는 모든 시설물의 3차원 간섭, 수관에 의한 가림, 실제 경사와의 오차까지 확인하지는 않는다.

## 화면 검수

실사 모드에서 기본으로 켜진다. 주소에 `&infrastructure=0`을 붙이면 기존 표현으로 확인할 수 있다. 비교 화면에 사용한 좌표와 시선은 [tier4-views.mjs](../tier4-views.mjs) 및 `refs/tier4/*.json`에 있다. 기준 촬영 자료인 `baseline`과 `original-*`는 보존한다. 기준 좌표를 바꾸는 경우 동일한 위치로 양쪽을 다시 촬영하고 보고서의 기준 데이터 목록과 시점 수를 갱신한다.

```powershell
npx.cmd tsc --noEmit
npx.cmd tsc --noEmit -p tsconfig.maplab.json
node scripts/seoul/tier1-qa.mjs --tier4 final
node scripts/seoul/tier4-test.mjs final
```

개발 서버 촬영본을 검토하고 문제를 수정한 뒤 전체 빌드와 배포본 검사를 실행한다. 각 단계의 종료 코드가 0인지 확인한다.

```powershell
node scripts/render/render-lock.mjs run -- npm.cmd run build
node scripts/seoul/tier1-assets.mjs --tier4
node scripts/seoul/tier1-qa.mjs --tier4 dist
node scripts/seoul/tier4-test.mjs dist
node scripts/seoul/tier4-report.mjs
node scripts/seoul/tier4-viewer-test.mjs
```

[비교 화면](../../../refs/tier4/index.html)은 로컬 파일로 열 수 있다. 3D 이동 링크에는 개발 서버 또는 배포 서버가 필요하다.
