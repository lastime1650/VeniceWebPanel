# 서울 랜드마크와 한강 교량

서울 실사 모드에서 건축 모델 21개와 교량 8곳을 표시한다. 시설물·도로 원본 타일은 그대로 유지하며, 전용 GLB와 배치 정보는 `public/seoul-landmarks/`에 둔다. `landmarks=0`을 지도 쿼리에 추가하면 이 레이어와 교량 하부 보정을 끌 수 있다.

## 모델과 위치

- 미터 단위의 Y-up 좌표를 직접 내보낸다. 건물은 지면 기준, 교량은 정밀 도로의 절대 높이 기준이다. 파일 이름의 `.lod1`은 원거리용을 뜻한다.
- 건축 모델은 200m 청크 좌표와 원본 외곽선의 첫 점 및 길이로 대응시킨다. 로드에 성공한 항목의 기존 외벽만 제외한다. 기본형과 원거리형을 모두 가져오지 못하면 원본을 유지한다.
- 외곽선은 검색과 충돌 검사에도 쓴다. 광화문에서는 네 개의 석축 부분으로 보행 충돌 영역을 나눠 입구를 열어 둔다.
- 교량은 정밀 상판의 단면을 5m 간격으로 읽어 주요 경간에 맞춘다. 교량 아래 보정은 강 양쪽의 주변 수면 표본과 물 다각형을 이용한다. 섬과 둔치를 걸치는 격자는 제외한다. 수면·하상 분리는 중복 노면이 보이지 않도록 하기 위한 렌더링 보정이다. 실제 수심 자료로 쓸 수 없다.
- 동호대교 옆 소형 건물은 원본 외곽선을 유지하고 기초와 난간을 모델링했다. 건물 외장, 세부 치수 및 교량 부재는 근사한 형상이다. 인근 지형·건물·하천 자료가 바뀌면 외곽선, 상판 기준선 및 강변을 다시 확인한다.

## 생성

루트 디렉터리에서 실행한다. 서울 API 서버가 3847 포트에서 실행 중이어야 한다. Python 환경에서 NumPy, Shapely의 constrained_delaunay_triangles, fontTools를 사용한다. 한글 및 한자 윤곽은 Windows 글꼴 맑은 고딕 굵게와 바탕에서 읽는다.

```powershell
node scripts/seoul/bld/landmarks/survey.mjs
python scripts/seoul/bld/landmarks/build.py
python scripts/seoul/bld/landmarks/build.py --bridges
node scripts/seoul/tier2-test.mjs
node scripts/seoul/tier2-runtime-test.mjs
```

## 검증

프로젝트와 Maplab의 TypeScript 검사를 마친 다음 개발 서버에서 Edge로 촬영한다. 촬영 위치는 `scripts/seoul/tier2-views.mjs`와 `refs/tier2/`의 시점 파일을 따른다. 비교 원본은 baseline, original, original-alt 폴더에서 카메라 좌표 및 시선 목표가 같은 파일을 선택한다. 기존 비교 원본은 보관한다.

```powershell
npx.cmd tsc --noEmit
npx.cmd tsc --noEmit -p tsconfig.maplab.json
node scripts/seoul/tier1-qa.mjs --tier2 final
node scripts/seoul/tier2-test.mjs final
```

변경 전후를 검토한 다음 배포본을 검증한다. 배포본 촬영은 3847 포트에서 수행한다.

```powershell
node scripts/render/render-lock.mjs run -- npm.cmd run build
node scripts/seoul/tier1-assets.mjs --tier2
node scripts/seoul/tier1-qa.mjs --tier2 dist
node scripts/seoul/tier2-test.mjs dist
node scripts/seoul/tier2-report.mjs
```

`refs/tier2/index.html`에서 배포본 또는 개발 서버의 화면을 원본과 비교할 수 있다. 2026년 12월 13일 사용자 지시에 따라 서울 전역 고도화의 60 FPS 목표는 폐지했다. FPS는 참고용으로만 기록하며 기존 실사 모드 설정은 유지한다.
