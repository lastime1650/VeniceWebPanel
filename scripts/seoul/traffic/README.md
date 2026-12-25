# 서울 교통시설 자료와 모델 검사

C:\VeniceWeb에서 Windows PowerShell 5.1을 쓴다. 기존 WebGL 지도와 동일한 로컬 개발 서버 5173, 배포 서버 3847이 필요하다. 렌더와 빌드는 기본 잠금, 자료 변환은 배치 잠금, 공개 파일은 public 잠금과 원자 쓰기를 쓴다. 다른 세션의 잠금을 해제하지 않는다.

- [판정 근거와 한계](../../../refs/traffic/review.md)
- [개발본과 로컬 배포본 비교](../../../refs/traffic/index.html)
- [교통시설 입력](../../../refs/traffic/audit.json)
- [시설물 원자료와 GLB 검사](../../../refs/traffic/inventory.json)
- [시설물 부품과 안내표지 검사](../../../refs/traffic/proof.json)
- [변경 전 파일](../../../backup/rendering-traffic-20261215-2137/)

## 로컬 자료로 다시 만들기

`refs/traffic/work/`에는 설치 자료, 원본 벡터, 좌표 변환 결과와 표지 분류가 있다. `public/`에는 배포에 필요한 표지 도안과 식별자별 선택 결과, 시설 배치 입력만 둔다. 정밀도로지도 판본이 바뀌면 `prepare.py`부터 다시 처리한다. 안내표지 등록번호 또는 사진 링크가 달라지면 `guides.json`을 다시 대조한다. 표지판 사진은 검수에만 쓴다.

```powershell
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTHONUTF8 = '1'
$env:PYTHONPATH = (Join-Path (Get-Location) 'data/seoul/tier4-work/lib') + ';scripts/seoul/hdroads;scripts/seoul/traffic'
$env:RENDER_LANE = ''
node scripts/seoul/traffic/atlas.mjs
if ($LASTEXITCODE) { throw 'atlas' }
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- python scripts/seoul/traffic/guides.py
if ($LASTEXITCODE) { throw 'guide' }
node scripts/render/render-lock.mjs run -- python scripts/seoul/traffic/prepare.py
if ($LASTEXITCODE) { throw 'field' }
$env:RENDER_LANE = 'public'
node scripts/seoul/traffic/publish.mjs
if ($LASTEXITCODE) { throw 'publish' }
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- python scripts/seoul/traffic/checks.py
if ($LASTEXITCODE) { throw 'evidence' }
$env:RENDER_LANE = ''
node scripts/seoul/traffic/proof.mjs
if ($LASTEXITCODE) { throw 'proof' }
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- python scripts/seoul/traffic/ledger.py
$env:RENDER_LANE = ''
```

`inventory.py`는 서울시 A064·A073과 스마트폴 원자료를 읽는다. `fetch.py`는 공공데이터포털 공개 스냅샷에 의존하며, 별도 제공된 고속도로 지점 목록은 `work/15144351.csv`에 있다. `vectors.py`는 로컬 도안을 먼저 확인하고 재사용 표시와 SHA-1이 일치하는 도안만 등록한다. `guide_refs.py`와 `sheets.mjs`는 국토교통부 표지대장에서 연결한 설치 사진을 로컬에서 확인하는 작업에 썼다. 일반 재현에는 외부 조회가 필요 없다. 신규 거리뷰 촬영은 보류 중이다.

## 지도와 빌드

`refs/traffic/sites.json`의 기본 10지점은 변경 전 고정한 20시점을 사용한다. `baseline`은 쓰기 보호 상태다. 추가 7지점은 `focus`에서 실제 표시된 표지의 관리번호와 카메라 부품 중심으로 잡은 14시점을 쓴다. 두 세트의 자세를 바꾸지 않는다. 브라우저를 한 번 실행할 때 장소 순서까지 같게 두고 각 실행 직후 오류와 배치 수치를 확인한다.

```powershell
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit
if ($LASTEXITCODE) { throw 'tsc' }
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit -p tsconfig.maplab.json
if ($LASTEXITCODE) { throw 'maplab' }
$env:RENDER_LANE = ''
node scripts/seoul/traffic/qa.mjs final
if ($LASTEXITCODE) { throw 'dev' }
node scripts/seoul/traffic/report.mjs final
if ($LASTEXITCODE) { throw 'camera' }
node scripts/render/render-lock.mjs run -- npm.cmd run build
if ($LASTEXITCODE) { throw 'build' }
node scripts/seoul/traffic/qa.mjs dist
if ($LASTEXITCODE) { throw 'dist' }
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- node scripts/seoul/traffic/assets.mjs
if ($LASTEXITCODE) { throw 'assets' }
$env:RENDER_LANE = ''
node scripts/seoul/traffic/report.mjs
if ($LASTEXITCODE) { throw 'compare' }
node scripts/seoul/traffic/viewer.test.mjs
```

`qa.mjs`는 프레임 간격, 그리기 호출, JS 힙, 카메라, 적재된 부재를 기록한다. 장면마다 같은 물체가 반복될 수 있다. 광학 모듈과 케이스가 붙은 한 모델도 재질별로 나뉘므로 부품 단위와 설치 대수를 합산하지 않는다. `clearOfGround`는 지도 높이와 기초 하단을 비교한 선별 지표다. 복층 도로나 경사면은 별도 판독이 필요하다. `proof.mjs`의 부품 사진은 단독 렌더이며 현장사진이 아니다. `viewer.test.mjs`는 정적 파일로 연 검수 화면의 이미지, 전환, 비교 슬라이더와 폭 390px의 배치를 검사한다.
