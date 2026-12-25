# 서울 수변과 녹지

실사 모드에서 `SeoulWorld`가 `SeoulLandscape`를 생성한다. 지도 실험실 URL에 `&landscape=0`을 붙이면 Tier 3을 끈 상태로 비교할 수 있다. 기존 구조물 실험 모드는 자체 지형을 유지한다. `veg=data`를 별도로 쓰는 경우 이 모듈에서 숲의 나무를 추가하지 않는다.

## 자료와 좌표

- 서울 로컬 좌표의 원점은 북위 37.5025도, 동경 127.115도다. X는 동쪽, Z는 남쪽으로 증가한다. 모든 높이는 기존 지형 기준이며 도로와 보도 높이는 각각 지면 위 0.10m와 0.26m다.
- `survey.mjs`는 프로젝트에 저장된 OpenStreetMap 청크에서 수면 외곽과 구멍을 읽는다. 공간 집계에는 서울 경계 밖의 주변 타일과 청크에서 분할된 도형이 포함된다.
- `bake.py`는 기존 국토지리정보원 지형과 수면 면적을 이용해 물가까지의 부호 있는 거리와 수면 높이를 추정한다. 5m 표본을 1km 타일로 나눈 뒤 4km 단위로 압축한다. 경계 최종 행과 열은 보간에만 쓰며 중복 집계하지 않는다.
- `relief.bin`에는 40m 지형과 WRI 및 Meta 수관 높이 자료가 들어간다. 원경은 현재 위치를 따라 이동한다. 산악 지역에서는 지형의 이음매를 줄이기 위해 반경 1.2km까지 5m 격자를 추가한다.
- 서울시 열린데이터광장 OA-23040의 수종과 좌표를 우선한다. `species.json`은 배치 전 원자료의 수종 분포다. 도로, 건물, 시설물, 표지판 등과 겹치는 위치를 거르므로 실제 배치 후 분포는 달라질 수 있다. 왕벚나무와 벚나무류는 집계에서 구분하고, 화면에는 꽃나무 계열 수형을 사용한다.
- B1 지주 주변 1.5m를 비우고 방향이 기록된 표지판은 전방 18m까지 줄기와 겹치는지 검사한다. `sight.json`은 원자료의 간섭 후보 수다. 한 나무가 여러 표지판과 겹칠 때 처음 감지한 한 건만 센다. 각 촬영 폴더의 `checks.json`은 실제로 불러온 구역 기준이므로 시점 간 합산하면 중복된다.

## 재생성 및 검증

프로젝트 루트에서 Windows PowerShell로 실행한다. 데이터가 바뀌었을 때만 처음 두 명령으로 다시 굽는다. Python은 NumPy, SciPy, Shapely, Pillow 및 프로젝트 지형 판독 모듈을 쓴다.

```powershell
node scripts/seoul/landscape/survey.mjs
python scripts/seoul/landscape/bake.py
node scripts/seoul/tier3-sight-test.mjs
node scripts/seoul/tier3-test.mjs
npx.cmd tsc --noEmit
npx.cmd tsc --noEmit -p tsconfig.maplab.json
node scripts/seoul/tier1-qa.mjs --tier3 final
node scripts/seoul/tier3-test.mjs final
```

개발 서버의 결과를 육안 검수한 뒤 배포본을 만든다. 개발 서버는 5173 포트, 배포본은 3847 포트를 사용한다. 각 단계에서 종료 코드가 0인지 확인한다.

```powershell
node scripts/render/render-lock.mjs run -- npm.cmd run build
node scripts/seoul/tier1-qa.mjs --tier3 dist
node scripts/seoul/tier3-test.mjs dist
node scripts/seoul/tier1-assets.mjs --tier3
node scripts/seoul/tier3-report.mjs
node scripts/seoul/tier3-viewer-test.mjs
```

`refs/tier3/index.html`을 열면 카메라와 시선 목표가 일치하는 변경 전, 개발 서버, 배포본을 비교할 수 있다. `baseline`과 `original-alt`는 비교 기준이며, `refs/tier3/*.json`의 지점별 카메라 좌표도 함께 보관한다. `backup/seoul-tier3-20261213-162741`에는 작업 전 소스가 있다.

## 적용 범위

수면은 환경광과 하늘을 이용해 반사하며 실시간 수위와 주변 건물의 거울상은 제공하지 않는다. 호안 단면, 공원과 산의 보충 식생, 보도 보호판은 자료 기반의 생성 형상이다. 정밀도로의 보도와 도로를 침범하지 않는 수변 자전거도로 구간에 적갈색 포장을 적용한다. 표지판 검사는 줄기 중심과 표시 방향을 사용하며 잎과 모든 관찰 각도의 가림을 보장하지 않는다.
