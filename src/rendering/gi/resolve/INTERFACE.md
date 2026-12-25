# GI 화면 공간 해석: render-gi ↔ render-core 접점 (3판 2026-12-14, SPEC §6.7 — render-core 와 합의 1–5 + A–D)

render-core 와 합의: 7 의 1–5 (2026-12-14 render-core 동의), 8 의 A–D (render-core 요청을 반영). 오케스트레이터 보고 뒤 확정.

## 1. 하는 일 한 줄
불투명 면의 간접 확산 조도(E_sky 큐브 + S, E_bounce DDGI)를 화면 화소마다 한 번만, 반(폰 1/4) 해상도로 구한다. 재질(GILightNode)은 그것을 깊이·법선 양방향 가중으로 읽고, 못 쓰는 화소만 조각별로 대체 평가한다.

## 2. render-core 가 주는 것 (입력)

| 입력 | 형식 | 지금 RenderPipelineGraph | 비고 |
|---|---|---|---|
| 깊이 | **반 해상도**로 줄인 장치 깊이 (render-core 가 만듦, 2×2 중 가장 가까운 깊이, reversed-Z 아님). 전체 해상도 깊이도 받을 수 있음 (`setInputs(d, n, { halfRes: false })`, 묶음 가운데 텍셀) | RenderPipeline 깊이 | 위치 복원은 내가 (역 VP) |
| 법선 | 깊이와 같은 해상도, 깊이와 **같은 화소**에서 고른 것. 팔면체 뷰 공간 법선 RG16F (`octEncode(normalView)`) | `normal` MRT | 8 bit ×3 판은 안 받음 (부호화 하나로 고정) |
| 재질 구분 | `pbr` RGBA8 의 materialId | 있음 | MToon(6)·유리는 해석에서 빼고 조각별 대체 |
| 속도 | RG16F `velocity` | 있음 | 해석·읽기 모두 **안 씀**: 읽기는 세계 위치를 해석 카메라 VP 로 투영 (정지 월드에서 속도 재투영과 같음, ReprojectedAO 와 같은 식). 움직이는 물체(VRM·Tier 5)는 대체 평가 |
| 카메라 | 그 MRT 를 그린 카메라 객체 | — | `resolve.render(renderer, camera)` 인자로. VP·역 VP·위치는 내가 그 자리에서 셈 (이번·이전 행렬 uniform 을 따로 줄 필요 없음) |

- 크기: `resolve.setSize(w, h)` 를 장면 패스 크기가 바뀔 때 부름 (내부 해상도 × 0.5, 폰 × 0.25). 해석 대상은 내가 만들고 `dispose()` 한다 (INV-5).

## 3. 호출 시점 (패스 순서)

- **L1–L7 (사전 패스 없음):** 프레임 N
  1. 장면 패스 MRT (재질이 프레임 N−1 해석을 읽음)
  2. 재투영 AO (§6.8, ScreenSpaceDetail)
  3. **`gi.resolve.render(renderer, camera)`**: 프레임 N 의 깊이·법선으로 해석, 결과는 프레임 N+1 재질이 읽음
  4. SSR·블룸·TRAA·renderOutput …
- **L0 (사전 패스 있음):** 사전 패스(깊이·법선) → AO → **해석** → 장면 패스 (같은 프레임 해석을 읽음). 사전 패스를 render-core 가 두면 같은 `render()` 를 그 뒤에 부르고 `resolve.sameFrame = true` 로 둔다.
- 해석은 compute 1 회 (반 해상도 화소마다 스레드 1 개) + 결과 쓰기. 그리기 호출을 늘리지 않는다.

## 4. render-gi 가 내는 것 (출력)

- **해석 결과:** 반 해상도 RGBA16F 하나 (`resolve.texture`). rgb = 간접 확산 조도 E_ind = E_sky + E_bounce (선형 HDR, 지금 GILightNode 가 `irradiance` 에 더하는 값과 같은 단위), a = 그 화소의 선형 뷰 깊이 (m).
- **해석 법선:** 반 해상도 RG16F (팔면체 세계 법선) — 양방향 가중용. 둘 합해 1080p 반 해상도에서 6.2 MB.
- **재질 쪽:** `GILightNode` 가 그대로 `irradiance` 에 더함 (장면에 GILight 하나, 재질마다 고칠 것 없음). 안에서
  - 세계 위치를 해석 때 카메라(prevVP)로 투영 → uv. 화면 밖, 깊이 차 > 2 % + 5 cm, 법선 내적 < 0.9 면 **대체 평가** (지금 함수에서 C0 8 탭만 뺀 판).
  - 아니면 2×2 이웃을 깊이·법선 무게로 섞어 읽음 (반 해상도 → 전체 해상도).
- **AO (INV-2):** 해석 값에 AO 를 곱하지 **않고**, 지금처럼 render-core 의 `builtinAOContext` 가 간접 확산·스페큘러 가림에 곱한다. SPEC §6.7 의 '내는 값 = 간접 확산 × AO_ind' 와 결과는 같고, 반 해상도 해석에 AO 를 넣으면 AO 가 흐려지며, 재질에서 AO 가 두 번 곱해질 위험이 있어서다. → **합의 필요 (아래 6-1).**

## 5. 대체 평가가 쓰이는 곳
- 가림이 풀린 화소 (위 판정), 화면 가장자리
- 투명·전방 전용 재질: 유리, 물, MToon 캐릭터 (materialId 6) — 해석 결과를 아예 안 읽음
- 관문 (d): 대체 평가 화소 비율 걷기 ≤ 5 %, 50 km/h ≤ 15 % — 디버그 카운터(저장 버퍼 원자 더하기, 하네스·디버그 때만 켬)로 셈

## 6. render-core 출발점 제안과 다른 점 (2판)
- **결과 형식:** RGBA16F 텍스처(rgb = E × AO, a = 신뢰도) 대신 u32 저장 버퍼 둘(E RGB9E5, 해석 화소의 깊이 + 세계 법선). 읽기 노드의 양방향 가중이 해석 화소 자신의 깊이·법선을 써야 하고, 신뢰도는 그 가중 합에서 재질 안에서 바로 나옴. 형식은 GI 쪽 안의 일이라 render-core 가 읽을 일이 없음.
- **재투영:** 공용 재투영 함수 대신 내 읽기 노드 (세계 위치 → 해석 VP). 이유: 정지 월드에서 결과가 같고, 속도 MRT 가 없는 L0 사전 패스 경로와 같은 코드로 됨.
- **AO:** 아래 1.

## 7. 합의할 것
1. AO 를 해석에 넣지 않고 지금 `builtinAOContext` 그대로 두는 것 (4 의 AO 줄).
2. 법선 MRT 부호화(팔면체 뷰 법선 RG16F)를 고정할 것. 바뀌면 내 해석 커널이 같이 바뀜.
3. `gi.resolve.render()` 를 AO 다음, SSR 앞에 부를 것 (L1–L7). L0 사전 패스 여부와 시점.
4. 해석 카메라: 장면 패스와 같은 카메라 객체 (TRAA 흔들림 포함 그대로 — 흔들림은 재투영 판정 2 % 안).
5. 크기 변경·칸 전환 때 `setSize` / `dispose` 를 부르는 쪽은 render-core.

## 7. 내 쪽 일정
- `src/rendering/gi/resolve/GIResolve.ts` (해석 커널), `GILightNode` 읽기·대체 평가, 하네스에서 MRT·카메라 흉내로 관문 (a)–(d) 먼저.

## 8. 더한 것 (render-core 요청 A–D, 3판)

### A. materialId (MRT `pbr` b 채널 = id / 255, P1-4 MaterialRegistry 가 씀)
| id | 재질 | 해석 | 읽기 |
|---|---|---|---|
| 0 | 일반 불투명 (기본) | 함 | 해석 결과 (양방향 가중), 안 맞으면 대체 |
| 1 | 유리 (창·외벽 유리, 투과) | 뺌 | 조각별 정밀판 |
| 2 | 물 (한강·지천 수면) | 뺌 | 조각별 정밀판 |
| 6 | MToon (VRM 캐릭터) | 뺌 | 조각별 정밀판 |
- 빼는 목록은 `GIResolve.ts` 의 `RESOLVE_EXCLUDE` 한 곳. id 를 새로 쓰면 이 표와 그 줄을 함께 고침.
- 재질 쪽은 id 대신 재질 속성으로도 거름: `transparent`, `userData.giForward`, MToon → 해석을 읽지 않고 조각별.
- `setInputs(depth, normal, { halfRes: true, pbr })` 로 pbr 을 주면 해석 커널이 그 화소를 '없음'으로 둠 (이웃 불투명 화소가 유리 값을 섞지 않게). 안 주면 id 를 안 봄.

### B. 카메라 상태
- `resolve.render(renderer, camera, sceneState?)`: sceneState = 장면 패스 시점의 `{ projectionMatrix, matrixWorldInverse }` 스냅숏 (TRAA 흔들림 포함). 있으면 그것으로 VP·역 VP·카메라 위치·앞쪽·뷰 회전을 셈, 없으면 camera 그대로.
- 읽기 쪽 재투영도 같은 VP 를 씀 → 흔들림이 MRT 와 해석 사이에서 어긋나지 않음.

### C. 카메라 끊김
- render-core 가 순간이동·시점 전환을 감지하면 `resolve.invalidate()` 를 부름 (그 프레임 장면 패스 **전**).
- 그 뒤 다음 `render()` 전까지 읽기 노드는 **값싼 대체**: E_sky 빠른 판 (큐브 3선형, C0 8 탭 뺌, DDGI 없음). 화면 전체 정밀 대체(약 125 번 읽기)로 비용이 튀지 않음. 한 프레임 동안 근거리 되튐이 빠짐 (로딩 가림이 덮는 동안이 대부분).
- L1–L7: 그 프레임 장면 패스 뒤 평소처럼 `render()` → 다음 프레임부터 정상. 같은 프레임 재해석은 하지 않음 (장면 패스 깊이가 아직 없음).

### D. 관문 (c) 비용 정의
- GI 추가분 = **해석 compute 시간** (`GI.Resolve` 한 번) + **재질 읽기 추가분** (해석 읽기를 켠 장면 패스 − GI 를 끈 장면 패스, 같은 카메라·해상도).
- 하네스 (`scripts/render/gi-harness.mjs`, `GI_RESOLVE=1`): `resolveMs` (compute 타임스탬프 중앙값 10 회) + (`renderMs` − GI 끔 `cost.median`, 20–40 회 중앙값). DDGI 갱신(§12 'GI 갱신 3.5 ms')과 SVF 갱신은 넣지 않음.
- render-core 의 GpuTimestampProfiler 'giResolve' 구간 = 해석 compute 만. 재질 읽기 추가분은 장면 패스 안이라 따로 못 잼 → 관문 판정은 위 두 몫의 합으로 하고, 맵에서는 'GI 끔 / 켬' 장면 패스 차로 잼.
