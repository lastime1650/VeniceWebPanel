# 서울 신축 단지 검증 재현

[검수 기록](../../../refs/residence/expansion-review.md) · [항공도와 거리뷰](../../../refs/residence/expansion-view.html)

저장된 지리 자료와 건축물대장을 사용한다. 서울 맵 입력 파일을 수정하거나 사진을 게임 자산으로 변환하지 않는다. Windows PowerShell 5.1에서 저장소 루트로 이동해 실행한다. Python은 기존 프로젝트의 Shapely, NumPy, pyproj, pyshp 라이브러리를 사용한다. Node는 저장소의 TypeScript와 등록 훅을 사용한다.

## 입력 및 순서

1. `data/seoul/rapid/{ngii,osm,vw}`의 원시 외곽, `data/seoul/region/osm-tiles`의 단지 경계, `data/seoul/src/ngii/contin5000` 시역, `refs/rapid/register`의 법정동별 표제부와 `public/seoul-bld`의 SBLD 행을 읽는다.
2. `refs/street-review/bld-*.json`과 `refs/residence/reconcile-buildings.json`의 선행 추가·제거 행 수를 적용한다. 새 행의 절대 인덱스를 계산할 때 원본과 선행 추가를 합친 길이를 사용한다.
3. 전체 조사 스크립트는 배치 대기열에서 순서대로 실행한다. 먼저 NGII 공사 외곽을 정리하고 독립적인 OSM 주거동 검색과 대장 대조를 진행한다. 두 검사에서 도형이 중복될 수 있으므로 검색 결과를 단순 합산하지 않는다.

```powershell
$env:PYTHONUTF8 = '1'
$env:PYTHONIOENCODING = 'utf-8'
$env:PYTHONPATH = Join-Path (Get-Location) 'data/seoul/tier4-work/lib'
$env:RENDER_LANE = 'batch'
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/expansion-scan.py
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/expansion-independent.py
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/expansion-extra.py
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/expansion-eligible.py
```

4. 아래 두 검사를 통해 같은 입력이 기존 런타임 데이터와 일치하는지 대조한다. 새 처리 후보의 중첩을 먼저 확인할 때는 두 Python 명령에 동일하게 `--draft`를 붙여 별도 검수 JSON을 만든다. 새로운 버전을 의도적으로 확정할 때에만 `expansion-build.py --write`로 `estateExpansionData.ts`를 재생성한다. 검증 모드는 런타임 파일을 쓰지 않으며 검수 기록은 갱신한다.

```powershell
python scripts/seoul/residence/expansion-build.py
python scripts/seoul/residence/expansion-verify.py
node scripts/seoul/residence/expansion-runtime.mjs
python scripts/seoul/residence/expansion-decisions.py
python scripts/seoul/residence/expansion-overlay.py
```

5. `expansion-overlay.py`는 보관 중인 `refs/roadview/residence`의 메타데이터·사진 경로 및 `refs/satellite/rapid/13`의 스마트서울맵 타일 경로로 [로컬 대조 화면](../../../refs/residence/expansion-view.html)을 만든다. HTML 안에 지도 원자료를 복사하지 않는다. 지도 좌표와 파노라마의 카메라 방위만 재투영하며 등록한 수평 모서리와의 편차를 기록한다. 사진을 추가하거나 재촬영한 경우 수동 관찰값과 날짜도 다시 확인한다.

## 판정과 실행 경로

`expansion-scan.py`의 2015년 이후 대장 대조는 동일 법정동에 같은 동번호가 있는지를 먼저 확인하는 검색이다. `expansion-independent.py`는 2021년 이후 단지명과 동번호가 맞거나 최신 정보가 포함된 OSM 건물의 별도 검사다. 두 종류의 조사에서 단지명, 위치, 외곽 또는 층수가 충분히 일치하지 않으면 후보로만 남긴다.

`expansion-build.py`에서 개별 단지의 대장과 외곽을 대조한 뒤 일반화된 엄격한 정정 결과를 합친다. 공통 미터 높이가 없는 다섯 단지에는 공개 동호수표나 NGII 층수를 사용하고 별도의 층수 환산 플래그를 기록한다. 관련 자료와 층수 판독 경위는 [검수 기록](../../../refs/residence/expansion-review.md)에 있다. 지도 시점이나 대장 버전이 달라지면 기존 판정 수치와 해당 배치가 여전히 일치하는지 재확인한다.

`rapidBuildings.ts`의 기본 타일 읽기 뒤 `refreshNaruteo`, `resolveEstates`, `expandEstates`가 순서대로 적용된다. 원본 해시 또는 앞 단계의 행 수가 다르면 해당 보정은 적용하지 않는다. 기존 인덱스를 유지하며 제외 대상은 중심 좌표를 무한대로 표시한다. 추가 행은 원본의 5cm 좌표 양자화와 데시미터 높이 단위를 따르며 내부 높이는 실수 배열로 유지한다.

`expansion-runtime.mjs`는 개발 서버 없이 로컬 파일에서 실제 로더를 호출해 타일당 25개 청크를 확인한다. `expansion-verify.py`는 원본 HD 도로·교량·보도와의 평면 중첩을 조사한다. 화면의 보도 처리와 외장·가림, 도보 이동 및 전체 빌드 결과는 상위 서울 맵 통합 검수 범위다.
