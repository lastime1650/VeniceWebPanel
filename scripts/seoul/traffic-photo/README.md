# 서울 교통시설의 사진 기반 재질

[비교 화면](../../../refs/traffic-photo/index.html) · [검수 기록](../../../refs/traffic-photo/review.md) · [원본 파일과 해시](../../../refs/traffic-photo/sources.json) · [배포 재질 명세](../../../public/seoul-traffic-photo/v1/surfaces.json)

이 작업은 기존 WebGL 지도의 교통시설 표면만 다룬다. 새 거리뷰, 기존 촬영 사진 화소, 표지판 참고 사진은 에셋에 포함하지 않았다. 위치·기종·도안 근거는 [앞선 교통시설 검토](../../../refs/traffic/review.md)를 따른다. 표지 미확정 행은 그대로 둔다.

## 원본과 변환

- Poly Haven의 [텍스처 제작 기준](https://docs.polyhaven.com/en/technical-standards/textures)은 사진 기반의 사진측량 또는 광도 스테레오 방식을 원칙으로 설명한다. [에셋 라이선스](https://polyhaven.com/license)는 CC0다. 제작자 기여 구분은 원본 API의 표기를 보존했다. 모든 개별 세트의 원시 촬영 사진이나 EXIF가 공개된 것은 아니다.
- `source.mjs`는 API에서 Diffuse, OpenGL 법선, Rough 세 채널을 고르고 제공처와 파일 크기 및 MD5를 대조한다. `pack.mjs`는 각 채널의 같은 영역에서 줄눈과 이음매를 피하고, 잘라낸 가장자리를 겹쳐 주기적으로 이어 준다. 원본 색은 부품의 도장 색을 덮지 않도록 밝기 변화로 바꾼다. 법선은 단위 길이로 맞춘다. 거칠기는 원본의 국소 변화와 부품별 기준값을 함께 쓴다. 새 오염이나 노이즈를 그리지 않는다.
- JPG는 일반 경로에서 읽는다. 실사 경로는 기존 로더를 통해 KTX2 밉맵을 공유한다. 색과 거칠기는 ETC1S, 법선은 UASTC이다. sRGB 전달 함수는 색에만 사용한다. 재질의 원본·채널·URL은 `userData.trafficPhoto`, `userData.trafficPrint`, 텍스처의 `userData.polyHaven`과 `userData.src`에서 확인한다.
- [trafficSurfaces.ts](../../../src/character/world/seoul/trafficSurfaces.ts)는 표지·노선명·신호 문양과 발광 마스크의 UV0을 유지한다. 사진에 UV1을 쓰고 늘어나는 지주와 보에는 기존 인스턴스 월드 투영을 사용한다. 기호 면에서는 원래 인쇄색 위에 사진 법선과 거칠기를 쓴다. 점자블록은 돌기 높이와 코팅층의 법선을 분리한다. 공유 보도와 기존 Poly Haven 콘크리트, 자갈, 화강석 등은 각각 원래 재질을 유지한다.
- 실측이 없는 재질 선택과 스케일 보정은 [검수 기록](../../../refs/traffic-photo/review.md)을 참조한다. 전용 유리 촬영 세트는 확보하지 못했다. 투과율·발광·채색은 원래 모델을 따르고 투명재의 미세한 결에 수지 자료를 썼다.

## 재생성

Windows PowerShell 5.1에서 저장소 루트를 사용한다. 로컬 Edge, Vite 5173, 로컬 배포 서버 3847, `curl.exe`, `python -I tools/ktx/decode.py`의 Pillow, `tools/ktx`의 기존 인코더와 FFmpeg가 필요하다. 실행 도중 Vite 전체 새로고침이 일어나지 않도록 지도 시험과 소스 편집을 구분한다. 에셋을 바꾸는 경우 버전 경로와 백업을 먼저 확인한다. 공개 중인 다른 판에 덮어쓰지 않는다.

```powershell
node scripts/seoul/traffic-photo/source.mjs
node scripts/seoul/traffic-photo/inherited.mjs
$env:RENDER_LANE='batch'
node scripts/render/render-lock.mjs run -- node scripts/seoul/traffic-photo/pack.mjs
$env:RENDER_LANE='public'
node scripts/seoul/traffic-photo/publish.mjs
Remove-Item Env:RENDER_LANE
```

## 검사

비교 전 34시점은 `refs/traffic-photo/before/`에 보존했다. `qa.mjs before`는 기존 자료 위에 다시 쓰지 않는다. 좌표는 이전 교통시설 검사의 기준 10곳과 조립·안내표지 검사 7곳에서 각각 근접과 보행 시점으로 가져온다. 검사 실행 순서와 시점은 버전별로 유지한다. `qa`, `proof`, `studio`, `viewer.test`가 기본 렌더 잠금을 직접 획득한다.

```powershell
$env:RENDER_LANE='batch'
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit
node scripts/render/render-lock.mjs run -- npx.cmd tsc --noEmit -p tsconfig.maplab.json
Remove-Item Env:RENDER_LANE
node scripts/seoul/traffic-photo/proof.mjs
node scripts/seoul/traffic-photo/verify.mjs
node scripts/seoul/traffic-photo/studio.mjs
node scripts/seoul/traffic-photo/qa.mjs final
node scripts/seoul/traffic-photo/report.mjs final
node scripts/render/render-lock.mjs run -- npm.cmd run build
node scripts/seoul/traffic-photo/qa.mjs dist
node scripts/seoul/traffic-photo/assets.mjs
node scripts/seoul/traffic-photo/pixels.mjs
node scripts/seoul/traffic-photo/report.mjs dist
node scripts/seoul/traffic-photo/viewer.test.mjs
```

[모델 12쌍](../../../refs/traffic-photo/studio/checks.json)은 `studio.mjs`가 변경 전 백업과 현재 코드에서 같은 카메라·조명으로 그린다. 스마트폴 근접 검수 파일 `smartPole-east-0.png`의 원래 카메라는 등기구 높이 9.5m를 향한다. 이 설치점에는 카메라형이 들어가므로, 상부 검수는 보행 시점과 모델 비교를 이용한다. 지도에 없는 이동식 장비도 모델 시험에만 포함한다.

`proof.mjs`는 실제 TS 팩토리와 GLB를 로드한다. 검사용 번들에서만 비공개 재질과 모델 로더를 노출한다. 구형 GLB 파일 목록, 현재 대체 부품, 양축 렌즈와 보조 재질 검사를 중복 포함한다. 따라서 755건은 시설물 개수가 아니다. `verify.mjs`는 저장된 JSON을 기준으로 크기·부품·신호를 대조한다. `report.mjs`의 통계는 시점별 주위 청크에 로드된 메시 및 재질 조합이다. 개별 실제 시설의 수량이나 현장 일치율로 환산하지 않는다.
