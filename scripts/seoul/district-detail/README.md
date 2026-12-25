# 서울 지역별 검수 재현

[비교 페이지](../../../refs/district-detail/index.html) · [판독과 한계](../../../refs/district-detail/review.md) · [교통섬](../../../refs/district-detail/green/plan.html) · [전주](../../../refs/district-detail/utility/review.md) · [건물](../../../pipelines/seoul_v5/districts/bonseobu/review.md)

Windows PowerShell 5.1에서 저장소 루트를 사용한다. 개발용 5173과 로컬 배포용 3847이 각각 `/maplab/` 및 `/api/seoul/`에 응답해야 한다. 실사·흐림·WebGL을 고정한다. 촬영 보류를 유지하고 기존 거리뷰 폴더의 메타데이터만 카메라 복원에 읽는다. 검수 HTML은 직접 파일로 열 수 있다.

## 보존한 기준선

- `refs/district-detail/before/`에는 변경 전 개발본의 본서부병원앞 11시점과 서울 비교 4시점, 새 빌드 전 직전 로컬 배포본의 주변 17시점과 서오릉로 8시점이 있다. `qa.mjs before`와 `audit.mjs before`는 기존 파일이 있으면 중단한다. 기존 기준선은 덮어쓰지 않는다.
- 41~44번은 중앙선 개선을 거친 1차 로컬 빌드에서 입면 교차를 바로잡기 전에 촬영한 영중로·세검정로9길·을지로·오패산로다. `approach-02`는 신호등 위치까지 대조한 영중로의 최종 시점이다. 최초 근접 후보 `approach-2`는 별도 자료로 남겼다. [21개 지주의 전후 위치](../../../refs/district-detail/approaches.html)는 이번 변경 전 최초 배치 좌표와 비교한다.
- `before/source-lines.json`은 지주를 옮기기 전의 [선 색인](../../../backup/rendering-bonseobu-20261216-0034/before-wall/refs/signs-final.json)에서 part가 0 이상인 322건이다. 전후 원본 선의 동일성은 개별 source에서 확인한다. `check-lines.py`는 각 배치에서 원본 선을 다시 읽고 교차점과 판면, 지주, 가로팔을 각각 대조한다.
- `approach.py`는 국토부 표지 사진과 도로축에 따라 검토한 방향이 입력이다. 실제 도로·보도 폴리곤과 건물, 교통 시설 이격에 맞춘 21개를 재계산해 `guideApproaches.json`과 비교한다. 자료나 방향 판독이 바뀌면 백업 후 `--write`로 갱신하고 실제 배치와 원본 중앙선을 다시 대조한다. 설치 지점을 측량한 결과는 아니다.
- 원본 백업은 `backup/rendering-bonseobu-20261216-0034/`다. 기준선과 같은 신호 시각, 절대좌표, 카메라 방향, 화각과 이동 순서를 사용한다. `qa.mjs`와 `walk.mjs`, `audit.mjs`, `viewer.test.mjs`는 렌더 잠금을 자체 획득한다.
- 353개 구역 전수 검사는 지도와 같은 안내표지 함수 및 공개된 등록 자료를 사용한다. 원본 중앙선 검사에는 사전에 준비된 `data/seoul/hdroads-work/blocks-seoul/`이 필요하다. 축약 파일의 길이 단위는 cm이며 제작 파일과 전체 선형의 식별자를 함께 보관한다. NGII 원자료 전체는 배포하지 않는다. 지명 조회 순서, 지도 이동과 일부 특수 고가도로 절단은 전수 검사와 실제 화면의 별도 변수다.

## 검증 명령

```powershell
$env:PYTHONUTF8='1'
$env:PYTHONDONTWRITEBYTECODE='1'
$env:PYTHONPATH='data/seoul/tier4-work/lib;scripts/seoul/hdroads;scripts/seoul/traffic'
python scripts/seoul/district-detail/medians.py
python scripts/seoul/district-detail/approach.py
python scripts/seoul/district-detail/corner.py
python scripts/seoul/district-detail/green/audit.py
python scripts/seoul/district-detail/green/seoreung.py
node pipelines/seoul_v5/districts/bonseobu/verify.mjs
node scripts/seoul/district-detail/audit.mjs final
python scripts/seoul/district-detail/check-lines.py final
python scripts/seoul/district-detail/clearance.py
python scripts/seoul/district-detail/approach-map.py
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit -p tsconfig.maplab.json
node scripts/seoul/district-detail/qa.mjs final
node scripts/seoul/district-detail/walk.mjs final
node scripts/seoul/district-detail/utility/check.mjs --stage=final --out
node scripts/seoul/district-detail/utility/check.mjs --seoreung --stage=final --out
node scripts/seoul/district-detail/report.mjs dev
node scripts/render/render-lock.mjs run -- npm.cmd run build
node scripts/seoul/district-detail/qa.mjs dist
node scripts/seoul/district-detail/walk.mjs dist
node scripts/seoul/district-detail/utility/check.mjs --stage=dist --out
node scripts/seoul/district-detail/utility/check.mjs --seoreung --stage=dist --out
node scripts/seoul/district-detail/assets.mjs
node scripts/seoul/district-detail/report.mjs dist
node scripts/seoul/district-detail/viewer.test.mjs
node scripts/seoul/district-detail/links.mjs
```

`report.mjs`는 시점별 카메라와 원본 파일 크기, 경고와 오류, 적재된 건물·전선·식재, 재질 준비 상태, 보도 높이와 하드웨어 접합을 검사한다. 건물·식생 개수는 화면 밖 이웃 청크를 포함하므로 시점마다 합산하지 않는다. 프레임 간격은 그리기 16번의 중앙값을 구한 뒤 시점별 중앙값으로 정리한다. 호출 수는 Three.js의 렌더 집계이고 메모리는 Edge의 JS 힙이다. GPU 메모리나 얼굴별 실사 일치도를 뜻하지 않는다.
