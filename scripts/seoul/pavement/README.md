# 서울 노면표시 검수와 재생성

기본 WebGL의 HD 도로 도색과 OSM 보완 표시를 다룬다. 건물 모델링과 렌더링 단계는 변경하지 않는다. 원본 정밀도로지도와 서울시 자료를 다시 받거나 거리뷰를 촬영할 필요가 없다.

- [전후 비교](../../../refs/pavement/index.html)와 [판정 기록](../../../refs/pavement/review.md)
- [입력 해시](../../../refs/pavement/stock.json), [최종 보정 집계](../../../refs/pavement/delta.json), [배포 자료 재검사](../../../refs/pavement/check.json), [추가 판독](../../../refs/pavement/exceptions.json)
- 프로젝트 원점과 x 동쪽, z 남쪽, m 단위를 쓴다. 표시는 절대 높이가 있는 교량·진입로와 지상 도색을 분리한다. 지상은 도로판과 일치하는 2.5m 또는 5m 격자에 맞춰 삼각형을 자른다. 기존 차도 높이와 보도 높이를 유지한다.
- 회전 도안은 프로젝트에 보관된 도로교통법 시행규칙 별표 6의 537·538 도면을 참고했다. 앞은 (cos a, sin a), 운전자 왼쪽은 (sin a, -cos a)다. 543은 B3에 이미 합류 사선이 들어 있다. 촬영 사진은 배포 입력이 아니다.
- 수치 검증에는 `public/seoul-hdroads/`의 v4 바이너리와 ids, fac, `data/seoul/hdroads-work/blocks-seoul/`의 A2·B2·B3, 기존 G0100000 행정경계, `public/seoul-cover/` 색인을 쓴다. 원본 형상에 행 번호를 맞추므로 자료 버전이 바뀌면 이전 델타를 재사용하지 않는다.
- `refs/pavement/work/`의 파이썬 캐시는 로컬 중간물이다. 빌드에는 보정 델타만 추가한다. 기존 도로 타일, 신호 주기, 시설물 차단 검사, 건물 자산은 유지한다.

## 다시 생성

프로젝트 루트에서 Windows PowerShell 5.1을 쓴다. 원본이 갱신되면 아래 순서로 다시 검사한다. 기존 배포본의 자료 연결을 보호하기 위해 실제 공개 직전에 691개 원본 해시와 길이, 버전을 비교한다. 원본에 종속된 개별 판정은 자료가 갱신된 경우 다시 대조한다.

```powershell
$env:PYTHONPATH='scripts/seoul/pavement;scripts/seoul/hdroads;data/seoul/tier4-work/lib'
$env:PYTHONUTF8='1'
$env:RENDER_LANE='batch'
node scripts/seoul/pavement/glyph.test.mjs
foreach ($s in 'stock','direction','survey','cross','resolve','lanes','center','symbols','contacts','combine','pack') {
  node scripts/render/render-lock.mjs run -- python -u "scripts/seoul/pavement/$s.py"
  if ($LASTEXITCODE) { throw $s }
}
$env:RENDER_LANE='public'
node scripts/seoul/pavement/publish.mjs
if ($LASTEXITCODE) { throw 'publish' }
$env:RENDER_LANE='batch'
node scripts/render/render-lock.mjs run -- python -u scripts/seoul/pavement/verify.py
node scripts/render/render-lock.mjs run -- python -u scripts/seoul/pavement/exceptions.py
node scripts/render/render-lock.mjs run -- node scripts/seoul/pavement/geometry.test.mjs
node scripts/seoul/pavement/cushion.test.mjs
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit -p tsconfig.maplab.json
Remove-Item Env:RENDER_LANE
```

## 같은 카메라에서 검수

개발 서버 5173과 배포본 3847을 사용한다. `qa.mjs`가 직접 기본 렌더 잠금을 얻는다. 같은 카메라를 재현할 때 `refs/pavement/baseline/`은 유지한다. 새 회귀 검수에는 새 태그를 써서 기준 장면을 보호한다. 기본 아이콘 요청은 기존 maplab 검수와 같은 빈 아이콘으로 처리한다. 카메라 10곳의 상부 10개와 눈높이 6개다. 카메라 투영과 위치, 인접 청크의 표지 수, 그리기 호출, JS 힙과 프레임 간격을 대조한다.

```powershell
node scripts/seoul/pavement/qa.mjs checked
node scripts/seoul/pavement/measure.mjs --dev
node scripts/render/render-lock.mjs run -- npm.cmd run build
node scripts/seoul/pavement/qa.mjs dist
node scripts/seoul/pavement/measure.mjs
node scripts/seoul/pavement/assets.mjs
node scripts/seoul/pavement/report.mjs
```

`geometry.test.mjs`는 실제 TypeScript 디코더와 메시 생성기를 호출하지만 지형은 시험용이다. 200m 이음새 검사는 한 번에 그린 삼각형과 각 청크가 별도로 그린 삼각형을 비교한다. `verify.py`는 공개된 델타를 다시 읽어 도색과 차로 진행 방향을 검사한다. 0.0001㎡ 이하의 미세 접촉을 횡단보도 겹침으로 집계하지 않는다. 지면끼리 또는 절대 높이 차이 1.75m 미만인 항목끼리 검사한다. 높이가 다른 원본이 같은 평면에 있는 경우를 구별한다. 교차로 유도선이 교차하는 것은 일반 차선 오류와 따로 취급한다.
