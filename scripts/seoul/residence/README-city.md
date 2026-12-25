# 서울 주거지 1,005건 재검증

[최종 대조표](../../../refs/residence/city/index.html) · [건물별 판정](../../../refs/residence/city/audit.json) · [적용 기록](../../../refs/residence/city/review.md) · [기존 170시점 검수](README.md)

2026-12-14. Windows PowerShell 5.1에서 `C:\VeniceWeb`을 기준으로 실행한다. 거리뷰는 보관 자료만 읽는다. 재생성 전에 기존 자료와 결과를 다른 이름으로 보존한다. [직전 소스와 자료](../../../backup/residence-city-20261214-0313/)에 원본 판정 목록, 건물 소스, 공개 자료 색인과 이전 170시점 결과가 있다. 비교 작업은 네이버 로그인이나 새 촬영이 필요 없다.

## 대장을 지도에 연결하는 순서

1. 이전 [검토 대상](../../../refs/residence/reconcile-disposition.json)의 `pending` 분류를 모두 사용한다. 22자리까지의 고유번호는 문자열로 유지한다. [좌표가 없던 604건](../../../refs/residence/city/locator-review.md), [후보 위치가 있던 401건](../../../refs/residence/city/refine-review.md)은 별도 대조 단계다. 두 보고서에 남은 건수는 각각 해당 단계 직후의 수치다.
2. 원본 OSM의 세대수와 준공연도, 현재 수치지도·외곽을 재대조한 [49건](../../../refs/residence/city/flats-decisions.json)은 앞 단계의 보류 판정을 교체한다. 대장 건수에 더하지 않는다. 주소·면적·층수·겹침을 확인한 건만 사용했다. 항동 경계의 6동은 서버가 이미 보내는 원래 건물 배열과 꼭짓점이 같을 때 속성만 바꾼다.
3. [직전 원본](../../../refs/residence/city/audit-before-retirement.json)과 [당시 겹침](../../../refs/residence/city/overlap-before-retirement.json)은 앞선 정정이 적용되고 마지막 구형 도형 제외가 적용되기 직전의 자료다. [원도형](../../../refs/residence/city/footprints-before-retirement.json)을 재사용한다. `city-legacy.py`가 지번·연대·옛 GIS 도형을 대조한다. `legacy-decide.py`는 상호 포개짐, 현재 대장, 새 지형도와의 실제 교차, 동일 대지의 별도 도형을 재검증한다. 새 자료가 들어오면 먼저 세 기준 자료를 동시점의 소스로 재구성한다. 불일치한 인덱스를 새 타일에 이식하지 않는다.
4. `rapidBuildings.ts`에서 `registryRefine → registryLocator → registryFlats → registryLegacy` 순서로 적용한다. 근경 청크와 원경 타일이 같은 보정 자료를 읽는다. `city-audit.mjs`가 보관 코드를 원본 타일 627개에 다시 적용한다. 행의 순서와 높이, 명칭, 용도, 층수, 형상, 실사용 청크를 대조한다. 승인하지 않은 부가 행이나 이중 연결은 오류다.

다음은 현재 판정과 입력 재현용이다. `hangdong.mjs`는 3847에서 원래 청크 응답 12개를 받아 이전 스냅샷과 비교한다. 해시나 조건이 바뀌면 멈추고 대조한다. 생성하는 TS에는 위치·숫자·명칭만 쓴다. `flats-emit.py`, `legacy-decide.py`, `gocheok-wall.py`는 옵션 없이 생성된 코드까지 비교한다. 근거를 확인한 뒤 변경분을 다시 생성할 때만 `--write`를 붙인다.

```powershell
$env:PYTHONUTF8 = '1'
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTHONPATH = Join-Path (Get-Location) 'data/seoul/tier4-work/lib'
$env:RENDER_LANE = 'batch'
node scripts/seoul/residence/hangdong.mjs
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/flats-scan.py
node scripts/seoul/residence/flats-nearby.mjs
python scripts/seoul/residence/flats-align.py
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/flats-spatial.py
python scripts/seoul/residence/flats-emit.py
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/city-legacy.py
node scripts/seoul/residence/legacy-extra.mjs
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/legacy-decide.py
python scripts/seoul/residence/gocheok-wall.py
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/city-audit.mjs
node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/city-footprints.mjs
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/city-footprints.py
```

## 창호와 조경

- [저층 주택 단면](../../../src/character/world/seoul/residenceSection.ts)은 재질과 근접 입체 부재의 치수를 공유한다. 문 옆과 위의 여유, 차양, 경사지의 벽 하단을 같은 기준으로 제외한다. [중간 화면](../../../refs/residence/city/first-pass/local-door03-entry.jpg)과 [수정 후](../../../refs/residence/city/final/local-door03-entry.jpg)를 같은 위치에서 확인한다.
- [아파트 입면](../../../src/character/world/seoul/residenceFacade.ts)과 [창틀·저층 입체 부재](../../../src/character/world/seoul/residenceTrim.ts)에서 판독한 면, 복도·계단·거실, 건립 시기별 재질을 구분한다. 유리 안쪽의 커튼과 블라인드는 같은 칸에서 이동 중에도 같은 배치를 유지한다. 아파트 동번호는 등록 정보와 외벽에 글자가 실제 보이는 방향을 분리한다.
- [조경 검사](../../../refs/residence/city/grove-review.md)와 [수간 판독](../../../refs/residence/city/grove-survey.html)을 참조한다. 고척동 51번 B002 경계는 `gocheok-wall.py`에서 두 시야의 기둥 위치와 차도를 대조한다. 모델의 선을 지형도에서 단지 안쪽으로 약 0.53m 옮겼다. 높이·폭·조적과 금속 부재는 시야를 바탕으로 한 근사치다.
- `gocheok-check.mjs`는 개발 서버와 로컬 Edge를 사용한다. OSM의 중심선이 정밀 차도 안에 있고 벽이 정밀 차도 밖에 남는 경우에만 추정 도로 폭과 구분한다. 인접 차로, 시설물, 건물과 나무 등은 기존 방식대로 검사한다. 양쪽 면과 중심의 포장 판정은 보도 없는 길에서 거리를 확대하므로 부호만 사용한다. 미터 단위의 실제 도형 간격은 `gocheok-wall.py`에서 검사한다.

### 경계에 걸친 저층부

`seoulWorld.ts`는 현재 화면에 이미 요청된 인접 8칸의 건물과 도로 색인이 준비된 뒤에 상가·현관·창문을 결정한다. 다른 칸의 메시가 완성되기를 기다리지 않는다. 이웃 자료 요청이 실패하거나 취소되면 나머지 칸은 진행한다. 추가 요청도 보내지 않는다. 이 결정은 외부 사진의 수집과 무관하다.

`city-frontage.mjs`는 실제 대기 판정 함수를 사용해 인접 칸의 도착 순서 40,320가지 및 실패·교체·구역 이탈 조건을 검사한다. [수정 전 검사](../../../backup/residence-city-20261214-0313/frontage/)의 개발·배포본과 최종 두 실행에서 각 212시점의 주변 창호·상가·현관 수를 대조한다. 첫 비교는 이번 건물 정정을 이미 반영한 상태다. 정정 전의 기준 자료는 별도로 유지한다.

## 주거 자료와 회귀 검수

[기존 실행 순서](README.md)의 입력 집계, 포장, 주거 분류와 발행, 출입구, 벽·마감·화단 및 도로 이음새 검사를 갱신한다. 이후 `city-release.mjs inputs`로 소스 및 집계 해시를 동결한다. `city-scenes.py`의 건물 선택은 이전 입력 버전 `62a227afa84b`에 고정했다. [기존 기준](../../../refs/residence/baseline/)과 [직전 배포 기준](../../../refs/residence/city/baseline/)은 보존한다. 별도로 [직전 배포 170장](../../../refs/residence/city/previous/)과 [직전 개발 170장](../../../refs/residence/city/previous-dev/)도 비교한다.

추가 42시점은 34·3·5장 순서로 서로 독립된 Edge에서 같은 출발 좌표와 방문 순서를 쓴다. 신규 거리뷰 없이 로컬 Three.js 화면만 렌더한다. `city-capture.mjs`와 `capture.mjs`는 내부에서 렌더 잠금을 사용한다. 전 단계의 검수에 실패하면 아래 명령을 이어 실행하지 않는다.

```powershell
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit -p tsconfig.maplab.json
$env:RENDER_LANE = ''
node scripts/seoul/residence/city-release.mjs inputs
node scripts/seoul/residence/gocheok-check.mjs
node scripts/seoul/residence/city-frontage.mjs
node scripts/seoul/residence/capture.mjs list 70-72 --panel
node scripts/seoul/residence/city-capture.mjs final
node scripts/seoul/residence/capture.mjs final 70-72 --panel
node scripts/seoul/residence/check.mjs baseline final
python scripts/seoul/residence/screen-check.py final
python scripts/seoul/residence/city-scenes-check.py final
node scripts/seoul/residence/city-districts.mjs final
node scripts/seoul/residence/grove-results.mjs
node scripts/seoul/residence/city-release.mjs final
```

개발본 같은 시야에서 출입구·창틀·수목·동별 형상 검토 후 빌드한다. 배포 점검은 로컬 3847에서 진행한다. 비교 자료는 전부 `refs/`에만 둔다.

```powershell
node scripts/render/render-lock.mjs run -- npm.cmd run build
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- node scripts/seoul/tier1-assets.mjs --residence
$env:RENDER_LANE = ''
node scripts/seoul/residence/city-capture.mjs dist
node scripts/seoul/residence/capture.mjs dist 70-72 --panel
node scripts/seoul/residence/check.mjs
python scripts/seoul/residence/screen-check.py dist
python scripts/seoul/residence/city-scenes-check.py dist
node scripts/seoul/residence/city-districts.mjs dist
node scripts/seoul/residence/city-frontage.mjs dist
node scripts/seoul/residence/viewer.mjs
node scripts/seoul/residence/viewer-qa.mjs
node scripts/seoul/residence/city-report.mjs
node scripts/seoul/residence/city-report-qa.mjs
node scripts/seoul/residence/city-release.mjs dist
```

리센츠 127번을 별도로 재검사할 때는 `refs/residence/city/pilot/baseline/poses/p127.json`과 기존 기준의 좌표가 같은지 먼저 확인한다. 아래 실행은 보조 검수 폴더만 갱신한다.

```powershell
$env:RESIDENCE_PILOT = '1'
try {
    node scripts/seoul/tier1-qa.mjs --residence dist p127
} finally {
    Remove-Item Env:RESIDENCE_PILOT -ErrorAction SilentlyContinue
}
```

브라우저에 찍힌 세부 부재 수는 해당 카메라의 로딩 범위에 들어온 수다. 화면 안에 보이는 개수와 다를 수 있어 시점끼리 합산하지 않는다. FPS는 관측값만 남기며 합격선으로 쓰지 않는다.
