// 실사 렌더 파이프라인 (maplab 'real' + replica 빛): 거리뷰 사진처럼 보이게
//  장면(선형 HDR, MSAA) → GTAO(틈·접촉 그늘) → OutputPass(빛 세션의 AgX·노출, sRGB) → 사진 색 LUT + 렌즈(흐림·샤픈 테·색수차·비네팅·노이즈) → 화면
//  빛 볼륨(bakeVolume.ts)은 재질 셰이더 안에서 (inject.ts) — 후처리 아님
//  단계: high = 전부 (+ 시네마), normal = 볼륨 + AO + LUT + 렌즈, phone = 볼륨(반 해상도) + LUT
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { install, PR, refreshMaterials, setCkMark } from './inject';
export { PR };
import { ground3d } from '../../world/seoul/ground';
import { BakeVolume } from './bakeVolume';
import { ProgramGate } from './programGate';
import { CameraShader, loadLut, identityLut } from './camera';
import { AccumPass, Cinema } from './cinema';
import { PathCinema } from './cinemaPT';
import { interiorMaterial, setInteriorQuality } from './interior';
import { probes } from './probes';
import { DecalLayer } from './decals';
import { Governor, QUALITY_LADDER, PR_V2 } from './tiers';
import { ShadowCache } from './shadowCache';
import { DrawMerge } from './drawMerge';
import { MeterPass, METER_W, METER_H } from './aeMeter';
import { SolidDepthPass } from './aoSolid';
import { LeafPrepass } from './leafPre';
import { GlarePass } from './glare';
import { setReplicaInterior, getReplicaDecals } from '../../world/seoul/replicaBuildings';

import { defaultTier, type PrTier } from './tiers';
export { defaultTier, type PrTier };
export const PR_TIERS: Record<PrTier, { ao: boolean; lens: boolean; lut: boolean; samples: number; halfVolume: boolean; maxDpr: number }> = {
  high: { ao: true, lens: true, lut: true, samples: 4, halfVolume: false, maxDpr: 2 },
  normal: { ao: true, lens: true, lut: true, samples: 2, halfVolume: false, maxDpr: 1.5 },
  phone: { ao: false, lens: false, lut: true, samples: 0, halfVolume: true, maxDpr: 1.25 },
};

// 셰이더 고리는 Photoreal 을 만들 때 닮 (모듈을 읽기만 해서는 안 닮 — 기본 길은 손대지 않음). 이미 컴파일된 재질은 refreshMaterials 가 다시 컴파일

/** 밤 가로등 빛 색: 서울 간선도로 LED 가로등 ≈ 4000 K (선형 rgb) */
const NIGHT_LAMP_COL = new THREE.Color(1, 0.78, 0.55);
export class Photoreal {
  readonly volume = new BakeVolume();
  tier: PrTier = defaultTier();
  /** 파이프라인 전체 켜기 (false 면 renderer.render 그대로) */
  enabled = true;
  /** 각 부분 따로 끄고 켜기 (비교·측정용) */
  parts = { volume: true, ao: true, lut: true, lens: true, pcss: true, cinema: true };
  /** 해 겉보기 크기 (rad): 연무 낀 날 그림자 가장자리 번짐 */
  sunSize = 0.0047;   // 해 반지름 (rad, 물리값) — A/B #6a 합격 2026-12-10
  /** 환경광 배율 (하늘·되튐): 23번 그늘 면·길이 사진의 0.5~0.65 (해 받는 벽은 맞음) — 해 대비 하늘이 약함 */
  envGain = 1.3;
  /** 간접 반사(하늘 반사) 배율, A/B 중: null = envGain 과 같음 (현재 기본). 검은 물체 시험 2026-12-10: envGain 이 반사까지 키워 검은·잎 면이 뜸 */
  specGain: number | null = 1;
  /** 흐린 날 (빛 프리셋이 해를 0.5 이하로 둔 지점, msat < 0.06): 사진엔 해 그림자가 없음 (23번: '그늘' 벽 204 > '해' 벽 171)
   *  → 실사 길에서는 해를 더 줄이고 하늘빛을 올림. 예전 길(프리셋)은 그대로 */
  /** 하늘 배경(HDRI) 밝기 배율 — 실사 길만: LUT 없는 렌더에서 하늘이 사진의 0.70~0.83 (25·2·12번), 해 받는 아스팔트는 ≈1.03 → 하늘만 올림 */
  skyGain = 1.35;
  /** 천장이 받는 등빛 몫 (A/B #3) */
  lampFloor = 0.06;   // A/B #3 (tun2-vs-tbase): 회귀 없음, 터널 중앙값·p90 사진 쪽
  private bgI0 = -1;
  overcast = { sunMax: 0.5, sunScale: 0.2, envGain: 2.2 };
  private sunI0 = -1;
  private sun: THREE.DirectionalLight | null = null;
  private refreshedAt = -1;
  /** GTAO 값 */
  ao = { radius: 0.6, distanceExponent: 1.6, thickness: 1.5, scale: 1.0, samples: 16, blend: 1.0 };
  /** 렌즈 (CSS 픽셀 단위 — 거리뷰 1400×860 화면에서 scripts/render/lens-fit.py 로 맞춤: 흐림 0.5~0.6, 샤픈 0.5 반경 1.0) */
  lens = { blur: 0.6, sharpen: 0.5, sharpRadius: 1.0, ca: 0.0006, vignette: 0, noise: 0.01, lutMix: 1 };
  /** 날씨 그레이드 (화면 공간, LUT 뒤 — camera.ts). 기본 중립 = 관문 그대로, 흐림 프리셋이 바꿈 */
  grade = { gamma: 1, sat: 1, contrast: 1, pivot: 0.45 };
  private composer: EffectComposer | null = null;
  private accum: AccumPass | null = null;
  /** 빛번짐 (glare.ts): 흩어지는 빛의 몫, 0 = 끔. 화질 칸이 qGlare 로 끔 (L5+ = 폰 칸) */
  glare = 0.04;
  /** 렌즈 효과 (기능 3, glare.ts 안): 세기 0 = 끔. 켜고 끄기: 주소 ?flare=0|1, localStorage 'rt.pr.flare', HUD 단추 — 화질 칸 qGlare 와 같이 꺼짐 (L5+) */
  flare = (() => { try { const q = new URLSearchParams(location.search).get('flare') ?? localStorage.getItem('rt.pr.flare'); return q === '0' ? 0 : 0.25; } catch { return 0.25; } })();
  qGlare = true;
  private glarePass: GlarePass | null = null;
  readonly cinema = new Cinema();
  /** 자동 화질: 처음 측정해 30 fps 지키는 가장 높은 칸, 그다음 30 fps 고정 + 조절 (?pr= 로 단계를 정하면 끔, 측정 스크립트는 끔) */
  auto = !new URLSearchParams(location.search).has('pr');
  gov: Governor | null = null;
  quality = -1;
  /** GTAO 해상도 배율 (화질 사다리) */
  aoScale = 1;
  /** GTAO 법선을 본 그리기 깊이에서 되살림 (장면을 한 번 덜 그림) — A/B #7 */
  aoFromDepth = false;   // 기본 = 최대 화질(L0) 값; 화질 사다리가 칸마다 정함
  /** 나무 조각은 제 수관 꼭대기 위에서 하늘 보임을 읽음 (먼 나무 검게 되는 것 막기) */
  treeTop = true;
  /** 나무 간접광 배율 (A/B #6c) */
  treeEnv = 1;
  /** PBR 텍스처 판 (realism.ts setPbrKtx2): 'mix' = KTX2 (색·법선 UASTC+RDO, 거칠기·AO ETC1S) — 합격 2026-12-10 (3 보기 회귀 없음, GPU −266 MB, 내려받기 90.9 MB < JPG 93.4 MB). false = JPG.
   *  실사 길에서만: suspend() 가 JPG 로 되돌림 (기본 길 그대로). 폰도 같은 판 (가장 작음) */
  ktx: string | boolean = 'mix';
  /** 지금 끼워진 판 (시험 도구가 PR_KTX 로 바꾸면 같이 맞춤) */
  ktxState: string | boolean = false;
  /** 수관 속 하늘빛 투과 σ (1/m): 0 = 끔 (A/B 중). 나무 조각의 하늘 보임 × exp(−σ·위쪽 잎 두께) */
  treeSigma = 0;
  /** 그림자 던지는 것 줄이기 (A/B 중, 기본 끔): 납작한 것(높이 < casterFlat m: 노면 표시·덮개·판)과 작은 것(반지름 < casterTiny m)은 해 그림자 판에 안 그림 */
  /** 시험용: 재질 키 표시 (false = sampler 겹침 고치기 전). 바꾸면 장면 재질을 다시 컴파일 */
  private ckMarkV = true; private lastScene: THREE.Scene | null = null;
  get ckMark() { return this.ckMarkV; }
  set ckMark(v: boolean) { if (v === this.ckMarkV) return; this.ckMarkV = v; setCkMark(v); this.lastScene?.traverse((o) => { for (const m of [].concat(((o as THREE.Mesh).material ?? []) as never)) (m as THREE.Material).needsUpdate = true; }); }
  /** 직접 등빛 (A/B 중, 기본 끔): 장면의 터널 등(빛나는 tunnelLight 인스턴스) 자리에서 광도 lampCd (칸델라) 로 역제곱. 장면 단위 = 해 세기 1 ≈ sunLux */
  lampDirect = false;
  lampCd = 640;          // LED 터널등 ≈ 4000 lm 을 아래 반구로 ≈ 640 cd
  sunLux = 100000;       // 장면의 해 세기 1 = 맑은 날 해 ≈ 100 klx
  private lampAt = -1; private lampPos: THREE.Vector3[] = [];
  /** 밤 (2026-12-11 렌더 V1, maplab ?weather=night): 하늘·해는 maplab 날씨 프리셋이 낮춤. 여기서는 가로등 머리를 켜고(발광 head),
   *  그 자리에서 길을 비춤 (직접 등빛, 가로등만 — 터널 등빛은 이미 볼륨 발광 채널), 노출 적응을 아래로도 넓힘 (aeMin).
   *  cd = 큰길 LED 가로등 ≈ 25 klm 을 아래 70° 안에 고르게 ≈ 6000 cd (V1 검사 2026-12-11: 3000 은 ≈ 12 klm, 강남대로급보다 어두움); reach = 밤 등빛 닿는 거리 60 m (터널등 30 m — 등 사이 역제곱 겹침이 남게); gain = 밤 카메라 노출 배율 ×1500 (등 아래 길 ≈ L* 30, 하늘도 maplab 에서 같은 배율의 밤하늘 휘도).
   *  fudge: 빛이 아닌 낮 보정 발광(표지판 면·흰 조형 판·반사체, 휘도 < 1)은 밤에 낮 값의 8 % — 밤 노출에서 등처럼 빛나지 않게. 진짜 등(≥ 1: 터널등·신호등·실내등·전광판)은 그대로.
   *  가로등 머리 재질은 색으로 알아봄: replicaStreet ledHead (#e9ecef / 발광 #fff6e8) · furniture lampLit (#f4f1e6 / #fff3d6) */
  night = false;
  nightLamp = { cd: 6000, gain: 1500, head: 30, fudge: 0.08, aeMin: 0.25, aeMax: 6, reach: 60 };
  /** 흐림 판정 강제 (maplab 날씨): true/false = 프리셋이 정함, null = 해 세기로 (사진 맞춤 도구) */
  ocForce: boolean | null = null;
  private nightOn = false; private aeMinDay = 0.8; private aeMaxDay = 12; private headMats = new Set<THREE.MeshStandardMaterial>();
  casterCull = false;
  /** 그림자 지도를 몇 프레임에 한 번 다시 그리나 (1 = 매 프레임). 그리지 않는 프레임은 앞 지도 + 그 행렬 그대로 (움직이는 차 그림자만 한 프레임 늦음) */
  shadowEvery = 1;
  /** 그림자 지도를 프레임에 한 번만 (본 그리기 때). false = three 기본 (render() 마다) — A/B 용 */
  shadowOnce = true;
  /** MSAA 가 0 인 칸에서 FXAA (화질 칸이 정함) */
  fxaa = false;
  private smFrame = 0; private smDone = false;
  /** 정적 그림자 캐시 (shadowCache.ts): 켜면 shadowEvery 대신 — 서 있으면 그림자 판 0, 움직이면 뒤 장을 조각내 그림. enabled = false 로 A/B */
  // PR_V2 묶음 (tiers.ts): 관문 전이라 기본 꺼짐, ?prv2=1 로 켬
  readonly shadowCache = Object.assign(new ShadowCache(), { enabled: PR_V2 });
  /** 인스턴스 0 개인 InstancedMesh 를 이 프레임 동안 숨김: three 는 0 개여도 재질·프로그램 준비를 다 함 (L0 본 판 1939 번 중 504 번, 주로 서울 칸
   *  나무의 안 쓰는 LOD 칸, 2026-12-10). 그림자·GTAO·자동 노출 판에도 같은 낭비. render() 끝에 되돌림 (주인 코드의 visible 은 안 바꿈) */
  hideEmpty = PR_V2;
  /** GTAO 법선 판에서 이보다 먼 물체(구 가장자리 기준, m)는 뺌. 0 = 끔 */
  aoCullDist = PR_V2 ? 200 : 0;
  /** GTAO 법선 판 대신: 본 깊이 + 알파 시험 물체를 꽉 찬 깊이로 (aoSolid.ts). aoFromDepth 가 false 일 때만. 관문 A/B 뒤 L0 후보 */
  aoSolid = PR_V2;   // 기본 = L0 (관문 도구도 이 값으로 찍음)
  /** 나무·잎 재질 그림자를 PCF 로 (손잡이만: 잎 깊이 선그리기 뒤에는 이득 ~0.5 ms 라 사다리에 안 넣음, 2026-12-10) */
  treePcf = false;
  private solid: SolidDepthPass | null = null;
  private aoList: { o: THREE.Object3D; c: THREE.Vector3; r: number }[] = []; private aoListAt = -1e9; private aoHidden: THREE.Object3D[] = [];
  /** 정적 그리기 합치기 (drawMerge.ts): 같은 부모·재질 정적 메시를 이 파이프라인 프레임 동안만 하나로 그림. enabled = false 로 A/B */
  readonly drawMerge = Object.assign(new DrawMerge(), { enabled: PR_V2 });
  /** 잎 깊이 선그리기 (leafPre.ts): 가로수 줄을 보는 길 L0 GPU 103 → 49 ms */
  readonly leafPre = Object.assign(new LeafPrepass(), { enabled: PR_V2 });
  private imList: THREE.InstancedMesh[] = []; private imAt = -1; private imHidden: THREE.InstancedMesh[] = [];
  casterFlat = 0.08;
  casterTiny = 0.25;
  private culled: THREE.Object3D[] = [];
  private cullAt = -1;
  private qSamples = -1;
  /** 'accum' = 흔들어 쌓기 (빠름) / 'path' = 경로 추적 (높음 단계, 멈춘 뒤) */
  cinemaMode: 'accum' | 'path' = 'accum';
  readonly path = new PathCinema();
  private ptStill = 0; private ptMat = new THREE.Matrix4();
  /** 건물 세션 고리: 실내 매핑·사진 얼룩 데칼·유리 반사 탐침 (켜져 있을 때만) */
  private replicaHooked = false;
  private bDecals: DecalLayer | null = null; private bDecalKey = '';
  private lastT = 0; private accGain = 1;
  /** 시네마 누적 장수 (0 = 움직이는 중) */
  get cinemaFrames() { return this.accum?.enabled ? this.accum.n : 0; }
  private renderPass: RenderPass | null = null;
  private gtao: GTAOPass | null = null;
  private cam: ShaderPass | null = null;
  private lut: THREE.Data3DTexture = identityLut();
  private key = '';
  private size = new THREE.Vector2(1, 1);
  private area = '';
  lutLoaded = false;
  /**
   * 자동 노출 (거리뷰 카메라처럼 지점마다): 카메라 자리에서 작은 큐브(5면, 위·옆)를 찍어 로그 평균 밝기를 재고
   *  노출 배율 = (key / 평균)^alpha, 1 ~ max — 빛 세션의 노출(트인 곳 사진에 맞춤)은 그대로 두고, 어두운 곳(지하차도)에서만 카메라가 덜 올림.
   *  사진 맞춤 (2026-12-09): 트인 곳 L≈0.4 → 1, 23번 입구 L 0.076 → 1.5, 30번 터널 깊은 곳 L 0.011 → 2.8 (사진 벽 65 vs 렌더 35). on=false 면 1.
   */
  /** 자동 노출: 배율 = base × clamp((key/L)^alpha, min, max)
   *  base 1.27: 118 지점 중앙값 렌더/사진 밝기 0.79 (2026-12-10) — 탁 트인 곳 전체가 어두웠음
   *  max 1.25: 사진 카메라는 깊은 터널에서 거의 밝히지 않음 (14번 터널 벽·길·천장 패치, 노출 1 에서 이미 사진 근처) */
  ae = { on: true, base: 1.27, key: 0.3, alpha: 0.31, min: 1, max: 1.25, speed: 1.5, every: 0.5, idle: 10, value: 1, measured: 0 };
  private aeCube: THREE.WebGLCubeRenderTarget | null = null;
  private aeCam: THREE.CubeCamera | null = null;
  private aeBuf = new Uint16Array(32 * 32 * 4);
  private aeLast = -1;
  private aeAt = new THREE.Vector3(1e9, 0, 0);
  private aeTarget = 1;
  /** 자유 이동(auto)의 자동 노출을 본 그림에서 잼 (aeMeter.ts). false = 예전 큐브 (면마다 장면 다시 그림). 도구(auto = false)는 늘 큐브 */
  aeFrame = true;   // 기능 2 (밝기 적응, 2026-12-10): 자유 이동은 본 그림으로 잼 — 측정 도구(auto = false)는 예전 큐브 그대로
  /** 비디오 카메라 같은 적응 (화면 측광 길만): 범위 (base 에 곱함)·시간 상수 (초). 어두운 곳에 들어가면 천천히 밝아지고 (τ 위), 밝은 곳에선 빨리 어두워짐 (τ 아래) */
  //  어두운 곳 무릎 (2026-12-11 렌더 V1 맞춤): x = 측광 key/밝기 가 knee(4) 를 넘으면(터널·덮개 밑) alphaDark 0.72 로 더 세게 적응 — 밖(x 1.7~3.4)은 예전 그대로.
  //  alpha 0.31 만으로는 터널 목표가 ×3.3 에서 멈춰 상한(×2~6)에 닿지도 않았음 (p30 194 중앙 L* 1 vs 사진 9). 0.72 → p30 000·194 ≈ L* 9 (사진 4·9), 상한 ×12
  aeVid = { min: 0.8, max: 12, tauUp: 1.6, tauDown: 0.7, knee: 4, alphaDark: 0.72 };
  /** 화면 측광 → 큐브 측광 눈금 (key 에 곱함): 같은 자리에서 둘을 재어 맞춤 */
  aeFrameK = 0.43;   // 2026-12-10: 다섯 자리 × 네 방향 20 장면의 화면/큐브 비 기하평균 0.429 (0.16~0.75; 노출 배율 상한 1.25 가 보는 방향 영향을 막음)
  private meter: MeterPass | null = null; private mBuf = new Uint16Array(METER_W * METER_H * 4); private mReading = false; private mAt = -1;

  private sigDirty = false;
  private onSigChange = () => { this.sigDirty = true; this.accum?.reset(); this.cinema.frame = 0; };

  constructor(private renderer: THREE.WebGLRenderer) {
    install();
    // 배포판(dist)에서는 셰이더 오류 검사를 끔 (getProgramInfoLog 가 링크를 동기로 기다리게 함). 개발·검사 도구(vite dev, ?debugRender, ?shaderCheck)는 켬
    renderer.debug.checkShaderErrors = !(import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD || /[?&](debugRender|shaderCheck)=/.test(typeof location !== 'undefined' ? location.search : '');
    if (typeof window !== 'undefined') window.addEventListener('seoul-signal-change', this.onSigChange);
  }

  /** 구역 자료 (빛 볼륨, LUT) 읽기 */
  async loadArea(area: string) {
    if (this.area === area) return;
    this.area = area;
    const spec = PR_TIERS[this.tier];
    // ?ground=3d (복제 핵심부도 실제 땅): 지하차도·땅 높이가 달라 끔 기하로 구운 볼륨은 어긋남 (천장 칸이 하늘을 봄) → <구역>-3d 볼륨, 없으면 예전 것
    const ok = (ground3d() && await this.volume.load(area + '-3d', { half: spec.halfVolume })) || await this.volume.load(area, { half: spec.halfVolume });
    this.volume.on = ok && this.parts.volume;
    const lut = await loadLut(`/bake/lut/${area}.lut.bin`);
    if (lut) { this.lut.dispose(); this.lut = lut; this.lutLoaded = true; if (this.cam) this.cam.uniforms.tLut.value = lut; }
  }
  setTier(t: PrTier) { if (t === this.tier) return; this.tier = t; localStorage.setItem('rt.pr.tier', t); const a = this.area; this.area = ''; if (a) this.loadArea(a); this.key = ''; }
  setSize(w: number, h: number) { this.size.set(w, h); this.composer?.setSize(w, h); this.gtao?.setSize(Math.round(w * this.renderer.getPixelRatio() * this.aoScale), Math.round(h * this.renderer.getPixelRatio() * this.aoScale)); }   // aoScale 0.5 = GTAO 반 해상도 (흐린 경계에 업샘플)
  /** LUT 가 켜져 있으면 캔버스 CSS 필터(채도·대비)는 끄는 게 맞음 (LUT 가 그것까지 맞춤) */
  get lutActive() { return this.enabled && this.parts.lut && PR_TIERS[this.tier].lut && this.lutLoaded; }

  private build(scene: THREE.Scene, camera: THREE.Camera) {
    const spec = PR_TIERS[this.tier];
    const key = `${this.tier}|${scene.uuid}|${camera.uuid}|${this.parts.ao}|${this.parts.lens}|${this.parts.lut}|${this.qSamples}|${this.aoFromDepth}|${this.aoSolid}|${this.fxaa}|${this.aeFrame}|${(this.glare > 0 || this.flare > 0) && this.qGlare}`;
    if (key === this.key && this.composer) return;
    this.key = key;
    this.disposeComposer();
    const pr = this.renderer.getPixelRatio(), { x: w, y: h } = this.size;
    const rt = new THREE.WebGLRenderTarget(Math.max(1, w * pr), Math.max(1, h * pr), { type: THREE.HalfFloatType, samples: this.qSamples >= 0 ? this.qSamples : spec.samples });
    // GTAO 가 장면을 법선·깊이로 한 번 더 그리지 않게: 본 그리기의 깊이를 넘기고 법선은 깊이에서 되살림 (프레임 시간의 큰 몫)
    if (spec.ao && this.parts.ao && (this.aoFromDepth || this.aoSolid)) { rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height); rt.depthTexture.type = THREE.UnsignedIntType; }
    const c = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    c.addPass(this.renderPass);
    if (this.aeFrame) { this.meter = new MeterPass(); c.addPass(this.meter); }   // 자동 노출 화면 측광 (톤 매핑 전·AO 전)
    if (spec.ao && this.parts.ao) {
      this.gtao = new GTAOPass(scene, camera, Math.round(w * pr * this.aoScale), Math.round(h * pr * this.aoScale));
      // 깊이를 생성자에 넘기면 three r180 setGBuffer 가 없는 normalRenderTarget 을 읽다 죽음 → 만든 뒤에 바꿈 (만들어진 법선 RT 는 안 쓰임)
      //  깊이는 늘 SolidDepthPass 가 그 프레임 readBuffer(장면이 그려진 쪽)에서 복사한 것: rt.depthTexture 를 바로 주면 composer 가 장면을 복제 rt2 에 그려
      //  GTAO 가 안 그려진 깊이를 읽고, MSAA 0 칸에선 되먹임 GL 오류 (aoSolid.ts copyOnly 설명, 2026-12-10)
      if ((this.aoFromDepth || this.aoSolid) && rt.depthTexture) {
        this.solid = new SolidDepthPass(rt.width, rt.height, scene, camera); this.solid.cullDist = this.aoCullDist; this.solid.copyOnly = this.aoFromDepth;
        this.gtao.setGBuffer(this.solid.rt.depthTexture!);
      } else {
        // L0 의 GTAO 법선 판(장면을 법선·깊이로 다시 그림)에서 먼 물체를 뺌: AO 는 120→180 m 에서 사라지고 (아래 섞기 fadeB) 깊이 없는 곳은 빼므로
        //  aoCullDist 너머 물체는 AO 에 아무 영향이 없음 (렌더 세션 2026-12-10: 법선 판 그리기 ~1400 번 중 대부분이 먼 서울 칸)
        const gr = this.gtao.render.bind(this.gtao), cam = camera;
        this.gtao.render = (r: THREE.WebGLRenderer, wb: THREE.WebGLRenderTarget, rb: THREE.WebGLRenderTarget, dt: number, mask: boolean) => {
          const n = this.aoCull(scene, cam);
          try { gr(r, wb, rb, dt, mask); } finally { for (let i = 0; i < n; i++) this.aoHidden[i].visible = true; this.aoHidden.length = 0; }
        };
      }
      // 섞기: 먼 곳(안개 거리)은 AO 를 빼고 (120→180 m 에서 사라짐), 깊이 없는 배경(Backdrop·하늘)도 뺌
      const bm = this.gtao.blendMaterial as THREE.ShaderMaterial, pc = camera as THREE.PerspectiveCamera;
      Object.assign(bm.uniforms, { tDepth: { value: this.gtao.depthTexture }, cNear: { value: pc.near ?? 0.1 }, cFar: { value: pc.far ?? 1000 }, fadeA: { value: 120 }, fadeB: { value: 180 } });
      bm.fragmentShader = `
        uniform float intensity; uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform float cNear; uniform float cFar; uniform float fadeA; uniform float fadeB;
        varying vec2 vUv;
        void main() {
          vec4 texel = texture2D( tDiffuse, vUv );
          float d = texture2D( tDepth, vUv ).x;
          float z = cNear * cFar / ( cFar - d * ( cFar - cNear ) );   // 원근 깊이 → 보기 거리
          float k = d >= 0.99999 ? 0.0 : intensity * ( 1.0 - smoothstep( fadeA, fadeB, z ) );
          gl_FragColor = vec4( mix( vec3( 1.0 ), texel.rgb, k ), texel.a );
        }`;
      bm.needsUpdate = true;
      if (this.solid) c.addPass(this.solid);
      c.addPass(this.gtao);
    }
    if ((this.glare > 0 || this.flare > 0) && this.qGlare) { this.glarePass = new GlarePass(rt.width, rt.height); c.addPass(this.glarePass); }   // 빛번짐: AO 뒤, 누적·톤 매핑 앞 (선형 HDR)
    if (this.tier === 'high') { this.accum = new AccumPass(w * pr, h * pr); c.addPass(this.accum); }
    c.addPass(new OutputPass());
    if (this.fxaa && (this.qSamples >= 0 ? this.qSamples : spec.samples) === 0) c.addPass(new FXAAPass());   // MSAA 를 뺀 칸: 출력(감마) 뒤, LUT·렌즈 앞
    const useLut = spec.lut && this.parts.lut, useLens = spec.lens && this.parts.lens;
    if (useLut || useLens) {
      this.cam = new ShaderPass(CameraShader);
      this.cam.uniforms.tLut.value = this.lut;
      this.cam.material.defines = { ...(useLut ? { USE_LUT: '' } : {}), ...(useLens ? { USE_LENS: '' } : {}) };
      c.addPass(this.cam);
    }
    c.setPixelRatio(pr); c.setSize(w, h);
    this.composer = c;
  }

  /** 새 칸·세부를 숨긴 채 셰이더를 미리 컴파일 (programGate.ts). 자유 이동(auto)만 — 측정 도구(auto = false)는 예전 그대로 */
  /** 순간이동 멈춤 고침 켜기 (미리 컴파일 문 + 화면 측광 노출 맞춤): 사람이 쓰는 브라우저는 켬, 자동화(webdriver: 관문·다른 세션 촬영 도구)는
   *  예전 그대로 (그 도구들은 숨긴 칸을 기다리지 않음) — 시험할 때 ?gate=1 로 켬, ?gate=0 으로 끔 */
  fastTeleport = (() => { try { const q = new URLSearchParams(location.search).get('gate'); return q != null ? q === '1' : !navigator.webdriver; } catch { return false; } })();
  gate: ProgramGate | null = null; private gateScene: THREE.Scene | null = null; private gateCam: THREE.Camera | null = null;
  render(scene: THREE.Scene, camera: THREE.Camera, t: number) {
    if (this.enabled && this.auto && this.fastTeleport && this.gateScene !== scene) { this.gate?.dispose(); this.gate = new ProgramGate(this.renderer, scene, () => this.gateCam!, () => (this.composer ? this.composer.readBuffer : undefined)); this.gate.watch(scene); this.gateScene = scene; }
    this.gateCam = camera;
    let gov: Governor | null = null;
    if (this.enabled && this.auto) {
      if (!this.gov) {
        const gl = this.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
        this.gov = new Governor(String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'gpu'), this.tier === 'phone', this.renderer.getContext());
      }
      if (!this.gov.frame(performance.now())) return;   // 30 fps 고정: 이번 rAF 는 건너뜀 (화면은 앞 그림)
      if (this.quality !== this.gov.level) this.applyQuality(this.gov.level);
      gov = this.gov;
    }
    // 화질 조절은 이 그리기의 실제 비용으로 (CPU 시간 + GPU 시간 질의가 되면 그것) — 30 fps 잠금이 만든 간격이 아니라 (2026-12-10 L9 로 내려앉던 것)
    const c0 = performance.now(); gov?.gpuBegin();
    const sm = this.renderer.shadowMap, smAuto = sm.autoUpdate;
    try { this.drawFrame(scene, camera, t); } finally { sm.autoUpdate = smAuto; this.shadowCache.own = false; this.shadowCache.token = false; for (const im of this.imHidden) im.visible = true; this.imHidden.length = 0; this.leafPre.end(); this.drawMerge.end(); gov?.gpuEnd(); gov?.cpuDone(performance.now() - c0); }
  }

  private drawFrame(scene: THREE.Scene, camera: THREE.Camera, t: number) {
    PR_volumeSync(this);
    if (this.hideEmpty) {
      if (t - this.imAt > 1 || this.imAt < 0) { this.imAt = t; const l: THREE.InstancedMesh[] = []; scene.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) l.push(o as THREE.InstancedMesh); }); this.imList = l; }
      for (const im of this.imList) if (im.visible && im.count === 0) { im.visible = false; this.imHidden.push(im); }
    }
    if (this.enabled) this.drawMerge.begin(scene, performance.now());
    if (this.enabled) { const n = performance.now(); this.leafPre.feed(this.gov && this.auto ? this.gov.gpuMs : -1, n); this.leafPre.begin(scene, camera, n); }   // 합치기 뒤 (보이는 것만 훑음)
    // 그림자 지도는 프레임에 한 번, 본 그리기 때만 (render() 가 autoUpdate 를 되돌림). three 는 renderer.render() 마다 그림자 지도를 다시 그림 →
    //  자동 노출 큐브 면·반사 탐침 면·GTAO 법선 판마다 그림자 판 전체 (L0 그림자 판 그리기 2296 회/프레임, 렌더 세션 2026-12-10)
    const sm = this.renderer.shadowMap, smOwn = this.enabled && this.shadowOnce && sm.autoUpdate;
    if (smOwn) { sm.autoUpdate = false; sm.needsUpdate = false; }
    const sc = this.shadowCache; sc.install(this.renderer); sc.own = smOwn && sc.enabled; sc.token = false;
    // 고리 설치 전 재질 다시 컴파일 (처음 + 10초마다 새로 생긴 것)
    if (t - this.refreshedAt > 10 || this.refreshedAt < 0) { this.refreshedAt = t; refreshMaterials(scene); }
    this.lastScene = scene;
    if (this.ktx !== this.ktxState) { const want = this.ktx; this.ktxState = want; void import('../realism').then((m) => m.setPbrKtx2(want, this.renderer)).catch((e) => console.warn('KTX2 swap failed', e)); }
    if (this.night !== this.nightOn) this.setNight(this.night);
    if (this.lampDirect || this.nightOn) {
      if (t - this.lampAt > 2 || this.lampAt < 0) { this.lampAt = t; this.lampPos = this.nightOn ? this.streetLamps(scene) : this.tunnelLamps(scene); }
      const cp = camera.getWorldPosition(new THREE.Vector3()); const near = this.lampPos.slice().sort((a, b) => a.distanceToSquared(cp) - b.distanceToSquared(cp)).slice(0, 32);
      const k = this.nightOn ? this.nightLamp.cd * this.nightLamp.gain / this.sunLux : this.lampCd * ((this.sunI0 >= 0 ? this.sunI0 : (this.sun?.intensity ?? 1)) / this.sunLux);
      near.forEach((q, i) => PR.prLampP.value[i].set(q.x, q.y, q.z, k)); PR.prLampN.value = near.length;
      PR.prLampR2.value = this.nightOn ? this.nightLamp.reach * this.nightLamp.reach : 900;
      PR.prLampDCol.value.copy(this.nightOn ? NIGHT_LAMP_COL : PR.prLampCol.value);
    } else PR.prLampN.value = 0;
    if (this.casterCull) { if (t - this.cullAt > 2 || this.cullAt < 0) { this.cullAt = t; this.cullCasters(scene); } } else if (this.culled.length) this.uncullCasters();
    if (this.enabled) this.replicaHooks(scene, camera, t);
    if (!this.sun || !this.sun.parent) {
      this.sun = null; scene.traverse((o) => { if (!this.sun && (o as THREE.DirectionalLight).isDirectionalLight && o.castShadow) this.sun = o as THREE.DirectionalLight; });
      // 화질 칸의 그림자 크기: 첫 applyQuality 는 해를 찾기 전에 돌아 크기를 못 바꿈 → 해를 (새로) 찾으면 여기서 맞춤 (2026-12-11: 폰 L5 인데 그림자 4096 그대로였음)
      const q = this.quality >= 0 ? QUALITY_LADDER[Math.min(QUALITY_LADDER.length - 1, this.quality)] : null;
      const sun = this.sun as THREE.DirectionalLight | null;   // traverse 안에서 정해짐 (TS 는 null 로 좁힘)
      if (sun && q && sun.shadow.mapSize.x !== q.shadow) { sun.shadow.mapSize.set(q.shadow, q.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    }
    if (this.sun) {
      const sc = this.sun.shadow.camera;
      PR.prShadowScale.value.set(sc.far - sc.near, (sc.right - sc.left) / this.sun.shadow.mapSize.x);
    }
    PR.prPcss.value = this.enabled && this.parts.pcss && this.tier !== 'phone' ? 1 : 0;
    PR.prTreePcf.value = this.treePcf ? 1 : 0;
    PR.prSunSize.value = this.sunSize; PR.prLampFloor.value = this.lampFloor; PR.prTreeTop.value = this.treeTop ? 1 : 0; PR.prTreeEnv.value = this.treeEnv; PR.prTreeSigma.value = this.enabled ? this.treeSigma : 0; this.volume.apply();
    const oc = this.ocForce ?? (!!this.sun && this.sun.intensity <= this.overcast.sunMax);
    PR.prEnvGain.value = this.enabled ? (oc ? this.overcast.envGain : this.envGain) : 1;
    PR.prSpecGain.value = this.enabled && this.specGain != null ? this.specGain : -1;
    // 흐린 날 해 줄이기: 이번 그리기 동안만 (프리셋 값은 그대로 되돌림)
    this.sunI0 = this.enabled && oc && this.sun ? this.sun.intensity : -1;
    if (this.sunI0 >= 0) this.sun!.intensity = this.sunI0 * this.overcast.sunScale;
    if (!this.enabled) { this.renderer.setRenderTarget(null); this.renderer.render(scene, camera); return; }
    this.build(scene, camera);
    if (this.gtao) {
      const a = this.ao;
      this.gtao.updateGtaoMaterial({ radius: a.radius, distanceExponent: a.distanceExponent, thickness: a.thickness, scale: a.scale, samples: a.samples });
      this.gtao.blendIntensity = a.blend;
      const bu = (this.gtao.blendMaterial as THREE.ShaderMaterial).uniforms, pc2 = camera as THREE.PerspectiveCamera; if (bu.cNear) { bu.cNear.value = pc2.near; bu.cFar.value = pc2.far; bu.tDepth.value = this.gtao.depthTexture; }
    }
    if (this.cam) {
      const u = this.cam.uniforms, L = this.lens;
      u.uTime.value = t % 100; u.uRes.value.set(this.size.x * this.renderer.getPixelRatio(), this.size.y * this.renderer.getPixelRatio());
      const dpr = this.renderer.getPixelRatio();
      u.uBlur.value = L.blur * dpr; u.uSharpen.value = L.sharpen; u.uSharpR.value = L.sharpRadius * dpr; u.uCA.value = L.ca; u.uVignette.value = L.vignette; u.uNoise.value = L.noise; u.uLutMix.value = L.lutMix;
      const G = this.grade; u.uGamma.value = G.gamma; u.uSat.value = G.sat; u.uContrast.value = G.contrast; u.uPivot.value = G.pivot;
    }
    // 경로 추적 시네마: 높음 단계 + 0.5 초 넘게 멈춤
    if (this.cinemaMode === 'path' && this.tier === 'high' && this.parts.cinema && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const pc = camera as THREE.PerspectiveCamera;
      if (pc.matrixWorld.equals(this.ptMat)) this.ptStill += Math.max(0, t - this.lastT); else { this.ptStill = 0; this.ptMat.copy(pc.matrixWorld); }
      if (this.path.render(this.renderer, scene, pc, this.ptStill > 0.5)) { this.lastT = t; this.restoreSun(); return; }
    }
    const ex = this.renderer.toneMappingExposure;
    const gain = this.autoExposure(scene, camera, t);
    // 시네마 (높음 단계): 멈추면 흔들어 쌓기, 노출이 바뀌어도 다시 쌓기
    let acc = false;
    if (this.accum && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const pc = camera as THREE.PerspectiveCamera, pr = this.renderer.getPixelRatio();
      this.cinema.enabled = this.parts.cinema;
      const dirty = this.sigDirty; this.sigDirty = false;
      acc = !dirty && this.cinema.update(pc, Math.max(0, t - this.lastT), this.size.x * pr, this.size.y * pr) && Math.abs(gain - this.accGain) < 0.01 * gain;
      this.accGain = gain;
      if (!acc) this.accum.reset();
    }
    this.lastT = t;
    if (this.accum) this.accum.enabled = acc;
    // 하늘 배경 배율: 노출을 잰 뒤에 (측광이 하늘 배율에 끌려 땅이 어두워지지 않게)
    this.bgI0 = scene.backgroundIntensity; this.bgScene = scene; scene.backgroundIntensity = this.bgI0 * this.skyGain;
    this.renderer.toneMappingExposure = ex * gain;
    if (sc.own) { sc.chunks = this.shadowEvery > 1 ? 12 : 6; sc.token = true; }   // 캐시: 첫 render() (RenderPass) 안에서 한 번 (shadowEvery 2 칸 = 다시 그리기를 12 프레임에 나눔)
    else if (smOwn) sm.needsUpdate = ++this.smFrame % Math.max(1, this.shadowEvery) === 0 || !this.smDone;   // 첫 render() (RenderPass) 가 그리고 끔
    this.smDone = true;
    if (this.glarePass) { this.glarePass.strength = this.glare; this.glarePass.flare = this.flare; }
    this.composer!.render();
    this.renderer.toneMappingExposure = ex;
    if (this.accum) this.cinema.after(camera as THREE.PerspectiveCamera);
    this.restoreSun();
  }

  /** 건물 쪽 고리: 처음 한 번 실내 재질 연결, 10초마다 얼룩 목록이 바뀌었으면 데칼 다시, 프레임마다 탐침 하나 */
  private replicaHooks(scene: THREE.Scene, camera: THREE.Camera, t: number) {
    setInteriorQuality(this.tier !== 'phone');   // 폰: 실내 가구 줄 끔 (interior.ts)
    if (!this.replicaHooked) { this.replicaHooked = true; setReplicaInterior(() => interiorMaterial()); }
    if (t - this.refreshedAt < 0.05) {   // refreshMaterials 와 같은 때 (10초마다)
      const list = getReplicaDecals(), key = JSON.stringify(list);
      if (key !== this.bDecalKey) {
        this.bDecalKey = key;
        if (!this.bDecals) { this.bDecals = new DecalLayer(); this.bDecals.group.name = 'buildingDecals'; scene.add(this.bDecals.group); }
        this.bDecals.dispose();
        if (list.length) this.bDecals.fromSpec(list, scene);
      }
    }
    if (this.tier !== 'phone') { probes.attach(this.renderer, scene); probes.update(camera); }
  }

  private bgScene: THREE.Scene | null = null;
  private restoreSun() { if (this.sunI0 >= 0 && this.sun) this.sun.intensity = this.sunI0; this.sunI0 = -1; if (this.bgI0 >= 0 && this.bgScene) this.bgScene.backgroundIntensity = this.bgI0; this.bgI0 = -1; }

  /** 화질 칸 적용 (tiers.ts 사다리) */
  applyQuality(l: number) {
    const q = QUALITY_LADDER[Math.max(0, Math.min(QUALITY_LADDER.length - 1, l))];
    this.quality = l;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q.dpr));
    this.qSamples = q.samples; this.shadowEvery = q.shadowEvery; this.fxaa = q.fxaa; this.qGlare = q.glare;
    this.parts.pcss = q.pcss; this.parts.ao = q.ao; this.ao.samples = q.aoSamples; this.aoScale = q.aoScale; this.aoFromDepth = q.aoFromDepth; this.aoSolid = q.aoSolid; this.parts.lens = q.lens; this.parts.cinema = q.cinema;
    probes.enabled = q.probes;
    if (this.sun && this.sun.shadow.mapSize.x !== q.shadow) { this.sun.shadow.mapSize.set(q.shadow, q.shadow); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    this.key = ''; this.setSize(this.size.x, this.size.y);
  }

  /** 끔: 고리 달린 재질들이 예전 길과 똑같이 그려지게 공유 값을 중립으로 (볼륨·PCSS·환경 배율·디버그) */
  /** 납작하거나 작은 그림자 던지기를 끔 (2초마다 새 칸까지): 그림자 판의 그리기 수를 줄임. 끈 것은 기억했다 되돌림 */
  /** 터널 등 자리 (A/B 직접 등빛): 밝게 빛나는 인스턴스 */
  private tunnelLamps(scene: THREE.Scene) {
    const out: THREE.Vector3[] = [], mm = new THREE.Matrix4();
    scene.traverse((o) => { const im = o as THREE.InstancedMesh; const m = im.material as THREE.MeshStandardMaterial; if (!im.isInstancedMesh || !m?.emissive || (m.emissiveIntensity ?? 0) < 1 || m.emissive.r + m.emissive.g + m.emissive.b < 1.5) return;
      for (let k = 0; k < im.count; k++) { im.getMatrixAt(k, mm); const q = new THREE.Vector3().setFromMatrixPosition(mm).applyMatrix4(im.matrixWorld); q.y -= 0.15; out.push(q); } });
    return out;
  }
  private isHead(m: THREE.MeshStandardMaterial) { const c = m.color?.getHex(), e = m.emissive?.getHex(); return (c === 0xe9ecef && e === 0xfff6e8) || (c === 0xf4f1e6 && e === 0xfff3d6); }
  /** 가로등 머리 자리 (밤): 머리 재질을 켜고 (낮 값은 userData 에), 머리마다 한 점 — 합친 상자(꼭짓점 36 개씩) 또는 여러 재질 인스턴스의 머리 그룹 가운데 */
  private streetLamps(scene: THREE.Scene) {
    const out: THREE.Vector3[] = [], mm = new THREE.Matrix4();
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh; if (!mesh.isMesh || !mesh.visible) return;
      ([] as THREE.Material[]).concat(mesh.material as THREE.Material).forEach((mat, mi) => {
        const m = mat as THREE.MeshStandardMaterial; if (!m?.isMeshStandardMaterial) return;
        if (!this.isHead(m)) {   // 빛이 아닌 낮 보정 발광 → 밤엔 줄임
          const day = this.headMats.has(m) ? (m.userData.prDayEm as number) : m.emissiveIntensity;
          if (day > 0 && day * Math.max(m.emissive.r, m.emissive.g, m.emissive.b) < 1) { if (!this.headMats.has(m)) { this.headMats.add(m); m.userData.prDayEm = day; } m.emissiveIntensity = day * this.nightLamp.fudge; }
          return;
        }
        if (!this.headMats.has(m)) { this.headMats.add(m); m.userData.prDayEm = m.emissiveIntensity; }
        m.emissiveIntensity = this.nightLamp.head;
        const g = mesh.geometry, pos = g.attributes.position;
        if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
          const gr = Array.isArray(mesh.material) ? g.groups.find((q) => q.materialIndex === mi) : { start: 0, count: g.index ? g.index.count : pos.count }; if (!gr) return;
          const c = new THREE.Vector3(); let n = 0;
          for (let i = gr.start; i < Math.min(gr.start + gr.count, g.index ? g.index.count : pos.count); i++) { const k = g.index ? g.index.getX(i) : i; c.x += pos.getX(k); c.y += pos.getY(k); c.z += pos.getZ(k); n++; }
          if (!n) return; c.divideScalar(n);
          const im = mesh as THREE.InstancedMesh; for (let k = 0; k < im.count; k++) { im.getMatrixAt(k, mm); out.push(c.clone().applyMatrix4(mm).applyMatrix4(im.matrixWorld)); }
        } else if (!g.index && pos.count % 36 === 0) {
          for (let b = 0; b < pos.count; b += 36) { const c = new THREE.Vector3(); for (let k = b; k < b + 36; k++) { c.x += pos.getX(k); c.y += pos.getY(k); c.z += pos.getZ(k); } out.push(c.divideScalar(36).applyMatrix4(mesh.matrixWorld)); }
        }
      });
    });
    for (const q of out) q.y -= 0.05;
    return out;
  }
  private setNight(on: boolean) {
    this.nightOn = on; this.lampAt = -1;
    if (on) { this.aeMinDay = this.aeVid.min; this.aeMaxDay = this.aeVid.max; this.aeVid.min = this.nightLamp.aeMin; this.aeVid.max = this.nightLamp.aeMax; }
    else { this.aeVid.min = this.aeMinDay; this.aeVid.max = this.aeMaxDay; for (const m of this.headMats) m.emissiveIntensity = (m.userData.prDayEm as number) ?? m.emissiveIntensity; }
  }
  private cullCasters(scene: THREE.Scene) {
    const sz = new THREE.Vector3(), box = new THREE.Box3();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.castShadow || m.userData.__prNoCast || (m as unknown as THREE.InstancedMesh).isInstancedMesh || !m.geometry) return;
      const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox();
      box.copy(g.boundingBox!).applyMatrix4(m.matrixWorld).getSize(sz);
      // 납작: 높이가 낮고 20 m 보다 작은 조각만 (노면 표시·덮개). 큰 판(지하차도 지붕·고가 바닥)은 그대로 — 안 그러면 터널에 해가 샘
      if ((sz.y < this.casterFlat && Math.max(sz.x, sz.z) < 20) || sz.length() * 0.5 < this.casterTiny) { m.castShadow = false; m.userData.__prNoCast = true; this.culled.push(m); }
    });
  }
  private uncullCasters() { for (const o of this.culled) { o.castShadow = true; delete o.userData.__prNoCast; } this.culled = []; this.cullAt = -1; }

  suspend() {
    this.uncullCasters();
    if (this.ktxState) { this.ktxState = false; void import('../realism').then((m) => m.setPbrKtx2(false)); }   // 기본 길 = JPG
    PR.prVolOn.value = 0; PR.prPcss.value = 0; PR.prEnvGain.value = 1; PR.prSpecGain.value = -1; PR.prTreeSigma.value = 0; PR.prDebug.value = 0;   // CSS 필터는 maplab 의 applyLightPreset 이 되살림
    PR.prMode.value = 0; PR.prLampN.value = 0; probes.release();   // 유리에 남은 탐침 env 떼기 (안 떼면 off 사진의 유리가 어두움 — 2026-12-10 새어 나간 상태)
  }

  /** 끔 상태 검사: 기본 길과 다른 값이 남았으면 그 목록 (pr-align off 가 이것이 비었는지 확인) */
  leaks(): string[] {
    const out: string[] = [];
    const want: Record<string, number> = { prVolOn: 0, prPcss: 0, prEnvGain: 1, prDebug: 0, prMode: 0, prLampN: 0, prSpecGain: -1, prTreeSigma: 0 };
    for (const [k, v] of Object.entries(want)) { const u = (PR as Record<string, { value: unknown }>)[k]; if (u && u.value !== v) out.push(`${k}=${u.value}`); }
    const n = probes.bound(); if (n) out.push(`probe env on ${n} materials`);
    return out;
  }

  /** 자동 노출 배율 */
  private autoExposure(scene: THREE.Scene, camera: THREE.Camera, t: number) {
    const a = this.ae;
    if (!a.on) { a.value = 1; return 1; }   // 끔 = 배율 1 (base 도 안 씀: 시험 비교용)
    const pos = camera.getWorldPosition(new THREE.Vector3());
    const phone = this.tier === 'phone';
    const d = pos.distanceTo(this.aeAt), moved = d > (phone ? 2 : 1);
    // 큐브 측광 (32², 6 면 = 장면 6 번 그리기). 예전: 1 m 움직일 때마다·서 있어도 2 초마다 6 면을 한 번에 + 동기 읽기 →
    //  2 초마다 그리기 ~1 만 번의 멈칫, 차 속도에서는 매 프레임 (렌더 세션 2026-12-10, scripts/render/pr-gpuprof.mjs)
    //  지금: 처음·순간이동(20 m↑)·snapExposure 만 6 면을 바로 (찍기 도구가 그 값을 씀), 나머지는 두 프레임에 한 면씩 그리고 비동기로 읽음
    if (!this.auto) {
      // 측정 도구(pr-align·rv-align: auto = false): 예전과 똑같이 — 1 m 움직이면·2 초마다 6 면을 바로 (관문 사진이 바뀌지 않게)
      if (this.aeLast < 0 || (moved && t - this.aeLast >= 0) || t - this.aeLast > a.every * 4) { const first = a.value === 1; this.aeMeasureNow(scene, pos, t); if (moved && first) a.value = this.aeTarget; }
    } else if ((this.aeLast < 0 || d > 20) && !(this.aeFrame && this.meter && this.fastTeleport)) {
      this.aeMeasureNow(scene, pos, t);
      if (a.value === 1 || d > 20) a.value = this.aeTarget;   // 처음·순간이동은 바로
    } else if (this.aeLast < 0 || d > 20) {
      // 자유 이동 + 화면 측광 (2026-12-14, 순간이동 멈춤): 큐브 6면 동기 측광(장면 6번 + 동기 읽기 + 새 재질 컴파일 = 롯데 9.1 s) 대신
      //  이번 프레임부터 화면 측광을 바로 읽고 첫 값으로 노출을 곧장 맞춤 (aeSnap)
      this.aeLast = t; this.aeAt.copy(pos); this.mAt = -1e9; this.aeSnap = true;
    } else if (this.aeFrame && this.meter) {
      // 화면 측광: 0.5 초(폰 1 초)마다 지난 프레임의 32×16 을 비동기로 읽음 — 장면 다시 그리기 없음
      //  순간 이동 판정(위 d > 20)은 지난 프레임 자리와 비교 (안 그러면 차로 20 m 갈 때마다 큐브 6 면 동기 측광 = 300 ms 멈칫)
      this.aeAt.copy(pos);
      if (!this.mReading && t - this.mAt >= (phone ? 1 : a.every)) {
        this.mAt = t; this.mReading = true; const ex = this.renderer.toneMappingExposure, k = this.aeFrameK;
        this.renderer.readRenderTargetPixelsAsync(this.meter.rt, 0, 0, METER_W, METER_H, this.mBuf)
          .then(() => { const [s, n] = MeterPass.sum(this.mBuf); if (n > 0) { this.aeFinish(s, n, ex, k, this.aeVid); if (this.aeSnap) { this.aeSnap = false; a.value = this.aeTarget; } } })
          .catch(() => { /* 문맥 잃음 등 */ })
          .finally(() => { this.mReading = false; });
      }
    } else {
      const due = (moved && t - this.aeLast >= (phone ? 2 : a.every * 2)) || t - this.aeLast > a.idle;
      if (due && !this.aeFaces.length && !this.aeReads && this.aeCam) {
        this.aeLast = t; this.aeAt.copy(pos); this.aeFaces = [0, 1, 2, 4, 5]; this.aeS = 0; this.aeN = 0; this.aeEx = this.renderer.toneMappingExposure;
        this.aeCam.position.copy(pos); this.aeCam.updateMatrixWorld(true);
      }
      if (this.aeFaces.length && ++this.aeTick % 2 === 0) this.aeFace(scene, this.aeFaces.shift()!);
    }
    const dt = Math.min(0.1, Math.max(0, t - (this.aePrevT ?? t))); this.aePrevT = t;
    if (this.auto && this.aeFrame && this.meter && a.value > 0 && this.aeTarget > 0) {
      const tau = this.aeTarget > a.value ? this.aeVid.tauUp : this.aeVid.tauDown;   // 로그 공간에서 지수 따라가기 (카메라 조리개·이득처럼 단 단위로)
      a.value *= Math.pow(this.aeTarget / a.value, Math.min(1, dt / tau));
    } else a.value += (this.aeTarget - a.value) * Math.min(1, dt * a.speed);
    return a.value;
  }
  private aeSnap = false;
  private aeFaces: number[] = []; private aeReads = 0; private aeS = 0; private aeN = 0; private aeTick = 0; private aeCycle = 0; private aeEx = 1;
  private aeBufs: Uint16Array[] = [];
  /** 한 면의 32² 화소 → 밝기 로그 합 (위 면은 반만, 아래 면은 안 씀: 카메라 차 지붕) */
  private aeSum(buf: Uint16Array, face: number): [number, number] {
    let s = 0, n = 0; const w = face === 2 ? 0.5 : 1;
    for (let i = 0; i < 32 * 32; i++) {
      const r = THREE.DataUtils.fromHalfFloat(buf[i * 4]), g = THREE.DataUtils.fromHalfFloat(buf[i * 4 + 1]), b = THREE.DataUtils.fromHalfFloat(buf[i * 4 + 2]);
      s += Math.log(Math.max(1e-4, 0.2126 * r + 0.7152 * g + 0.0722 * b)) * w; n += w;
    }
    return [s, n];
  }
  private aeFinish(s: number, n: number, ex: number, k = 1, r?: { min: number; max: number; knee?: number; alphaDark?: number }) {
    const a = this.ae; a.measured = Math.exp(s / n);
    const x = (a.key * k) / Math.max(1e-4, a.measured * ex), K = r?.knee ?? Infinity;
    const m = x <= K ? Math.pow(x, a.alpha) : Math.pow(K, a.alpha) * Math.pow(x / K, r?.alphaDark ?? a.alpha);   // 무릎 위(어두운 곳)만 더 세게
    this.aeTarget = a.base * THREE.MathUtils.clamp(m, r?.min ?? a.min, r?.max ?? a.max);
  }
  /** 6 면 한꺼번에 그리고 바로 읽기 (예전 방식 그대로 — 처음·순간이동·snapExposure) */
  private aeMeasureNow(scene: THREE.Scene, pos: THREE.Vector3, t: number) {
    this.aeLast = t; this.aeAt.copy(pos); this.aeCycle++; this.aeFaces = []; this.aeReads = 0;
    this.aeCube ??= new THREE.WebGLCubeRenderTarget(32, { type: THREE.HalfFloatType });
    this.aeCam ??= new THREE.CubeCamera(0.3, 2000, this.aeCube);
    this.aeCam.position.copy(pos);
    const tm = this.renderer.toneMapping; this.renderer.toneMapping = THREE.NoToneMapping;
    const prevT = this.renderer.getRenderTarget();
    this.aeCam.update(this.renderer, scene);
    let s = 0, n = 0;
    for (const face of [0, 1, 2, 4, 5]) { this.renderer.readRenderTargetPixels(this.aeCube, 0, 0, 32, 32, this.aeBuf, face); const [s1, n1] = this.aeSum(this.aeBuf, face); s += s1; n += n1; }
    this.renderer.setRenderTarget(prevT); this.renderer.toneMapping = tm;
    this.aeFinish(s, n, this.renderer.toneMappingExposure);
  }
  /** 한 면만 그리고 비동기로 읽음 (PBO + fence: 기다리지 않음) */
  private aeFace(scene: THREE.Scene, f: number) {
    const r = this.renderer, cam = this.aeCam!.children[f] as THREE.PerspectiveCamera;
    const prevT = r.getRenderTarget(), pf = r.getActiveCubeFace(), pm = r.getActiveMipmapLevel(), tm = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(this.aeCube, f); r.render(scene, cam);
    r.setRenderTarget(prevT, pf, pm); r.toneMapping = tm;
    const buf = (this.aeBufs[f] ??= new Uint16Array(32 * 32 * 4)), cyc = this.aeCycle;
    this.aeReads++;
    r.readRenderTargetPixelsAsync(this.aeCube!, 0, 0, 32, 32, buf, f)
      .then(() => { if (cyc === this.aeCycle) { const [s, n] = this.aeSum(buf, f); this.aeS += s; this.aeN += n; } })
      .catch(() => { /* 문맥 잃음 등: 이번 면은 빼고 */ })
      .finally(() => { if (cyc !== this.aeCycle) return; this.aeReads--; if (!this.aeReads && !this.aeFaces.length && this.aeN > 0) this.aeFinish(this.aeS, this.aeN, this.aeEx); });
  }
  private aePrevT: number | null = null;
  /** 자동 노출을 지금 바로 다시 재고 그 값으로 (찍기 전에) */
  snapExposure() { this.aeLast = -1; this.aeAt.set(1e9, 0, 0); this.ae.value = 1; }
  /** GTAO 법선 판 동안 먼 물체 숨김 (몇 개 숨겼나). 목록은 1 초마다 (이 프레임에 그리는 것 = 합친 메시 포함, 원본 제외) */
  private aoCull(scene: THREE.Scene, camera: THREE.Camera): number {
    if (!(this.aoCullDist > 0)) return 0;
    const now = performance.now();
    if (now - this.aoListAt > 1000) {
      this.aoListAt = now; const list: { o: THREE.Object3D; c: THREE.Vector3; r: number }[] = [], s = new THREE.Vector3();
      scene.traverseVisible((o) => {
        const m = o as THREE.Mesh; if (!(m.isMesh || (o as THREE.Line).isLine || (o as THREE.Points).isPoints) || !m.geometry || !m.frustumCulled) return;
        if ((o as THREE.InstancedMesh).isInstancedMesh) return;   // 나무 LOD 칸은 가까움, 임포스터는 frustumCulled = false
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        const sp = m.geometry.boundingSphere;
        if (!sp || !Number.isFinite(sp.radius) || sp.radius < 0) return;
        o.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
        list.push({ o, c: sp.center.clone().applyMatrix4(o.matrixWorld), r: sp.radius * Math.max(Math.abs(s.x), Math.abs(s.y), Math.abs(s.z)) });
      });
      this.aoList = list;
    }
    const cp = camera.getWorldPosition(new THREE.Vector3()), D = this.aoCullDist;
    for (const e of this.aoList) if (e.o.visible && cp.distanceTo(e.c) - e.r > D) { e.o.visible = false; this.aoHidden.push(e.o); }
    return this.aoHidden.length;
  }
  private disposeComposer() { this.accum?.dispose(); this.accum = null; this.gtao?.dispose(); this.composer?.dispose(); this.composer = null; this.gtao = null; this.cam = null; this.renderPass = null; this.meter?.dispose(); this.meter = null; this.solid?.dispose(); this.solid = null; this.glarePass?.dispose(); this.glarePass = null; }
  dispose() {
    if (typeof window !== 'undefined') window.removeEventListener('seoul-signal-change', this.onSigChange);
    this.disposeComposer(); this.volume.dispose();
  }
}
function PR_volumeSync(p: Photoreal) { p.volume.on = p.enabled && p.parts.volume && !!p.volume.meta; }
