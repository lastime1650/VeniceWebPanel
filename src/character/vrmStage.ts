// three.js 무대: VRM 로드, 영상통화 같은 구도, 조명, 프레임 루프(행동 엔진 → VRM 업데이트 → 렌더)
//  화풍: 실사(물리 재질 + 사진 하늘 + 후처리) / 애니(MToon + 셀 셰이딩, 예전 그대로) — render/realism.ts
//  화질: 자동/높음/보통/낮음 — render/postfx.ts (자동은 느리면 스스로 낮춤)
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { Behavior, type BehaviorInputs } from './behavior';
import { StreetScenario } from './world/scenario';
import { applyCharacterStyle, getRenderStyle, RealSky, setLowTextures, setPbrKtx2, setRenderStyleValue, studioEnvironment, type RenderStyle } from './render/realism';
import { AutoTier, initialTier, isMobileDevice, PostFX, TIERS, type Quality, type Tier } from './render/postfx';
import { SeoulWorld, toLocal, setReplicaGround } from './world/seoul/seoulWorld';
import { LIGHT, GRADE, ReplicaSky, Backdrop, applyWeather, toneMappingOf } from './world/seoul/replicaLook';
import { setReplicaGlassEnv } from './world/seoul/replicaBuildings';
import type { Photoreal } from './render/photoreal';
import { BUDGET, setPhoneBudget, TextureBudget } from './render/budget';

export const DEFAULT_VRM_URL =
  'https://pixiv.github.io/three-vrm/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm';

export type Framing = 'medium' | 'bust' | 'full';
/** studio: 스튜디오 배경 + 고정 카메라, street: 길거리 산책 + 캐릭터가 든 폰 카메라,
 *  seoul: 실제 서울 복제 구역(양재역 사거리)에서 산책 — 맵 실험실과 같은 맵·빛·실사 렌더 (그녀가 서울에 산다) */
export type SceneMode = 'studio' | 'street' | 'seoul';

/** 서울 무대: 양재역 사거리 복제 구역 (public/replica/yangjae.json, 반경 120 m).
 *  시작 = 강남대로 남동쪽 인도, 양재역 7번 출구 버스 정류장(OSM -7052.9, 2066.9) 바로 북쪽 6 m — OSM 보행로 중심선 위
 *  (지도 칸 자료로 확인: 보행로 0.1 m, 강남대로 차도 가장자리에서 6.9 m, 건물 밖, 사거리 중심에서 64 m). 사거리(북서, 방위 322°) 쪽을 봄 */
export const SEOUL_AREA = 'yangjae';
export const SEOUL_CENTER = toLocal(37.4842, 127.0345);
const SEOUL_SPAWN = { x: -7060.8, z: 2056.8, heading: Math.atan2(0.788, -0.616) };
/** 그녀가 서 있는 동네 (상황 설명 첫머리) + 이름으로 걸어갈 수 있는 큰 장소 (서버 장소 찾기: q 로 찾고 kind 로 거름 — 같은 이름 정류장·따릉이 말고) */
const SEOUL_AREA_INFO = {
  name: '서초구 양재역 사거리',
  detail: '강남대로와 남부순환로가 만나는 큰 사거리, 지하철 3호선·신분당선 양재역 출구들이 사거리 곳곳에 있다',
  at: SEOUL_CENTER,
  landmarks: [
    { name: '양재역', q: '양재', kind: /station/ }, { name: '서초구청', kind: /townhall/ }, { name: '말죽거리공원', kind: /wood|park/ },
    { name: '양재시민의숲', kind: /park/ }, { name: '양재천', q: '양재천 근린공원', kind: /park/ }, { name: '우면산' },
    { name: '강남역', q: '강남', kind: /station/ }, { name: '매봉역', q: '매봉', kind: /station/ }, { name: '도곡역', q: '도곡', kind: /station/ },
  ],
};

/** 캐릭터 재질만: 해 그림자 법선 오프셋을 그림자 한 칸 크기에 맞춰 키움 (세상 그림자 값은 그대로).
 *  서울 무대의 그림자 상자는 ±75 m 라 폰(2048)에서 한 칸이 7 cm — 기본 오프셋 3 cm 로는 얼굴·옷이 제 그림자를 받아 줄무늬 얼룩이 꿈틀거림 (2026-12-11 폰 시험 '표면이 이글거림') */
const CHAR_SHADOW_BIAS = { value: 0.03 };
function charShadowBias(m: THREE.Material) {
  if (m.userData.charShadowBias || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
  m.userData.charShadowBias = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.charShadowBias = CHAR_SHADOW_BIAS;
    sh.vertexShader = 'uniform float charShadowBias;\n' + sh.vertexShader.replace('#include <shadowmap_vertex>',
      THREE.ShaderChunk.shadowmap_vertex.replace('directionalLightShadows[ i ].shadowNormalBias', 'max( directionalLightShadows[ i ].shadowNormalBias, charShadowBias )'));
  };
  m.needsUpdate = true;
}

export class VrmStage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(24, 1, 0.05, 50);
  readonly controls: OrbitControls;
  vrm: VRM | null = null;
  behavior: Behavior | null = null;
  private clock = new THREE.Clock();
  private raf = 0;
  private ro: ResizeObserver;
  private loader = new GLTFLoader();
  private framing: Framing = 'medium';
  private studio = new THREE.Group();
  private studioKey: THREE.DirectionalLight;
  private studioRim: THREE.DirectionalLight;
  private studioHemi: THREE.HemisphereLight;
  private studioBg: THREE.Texture;
  private studioEnv: THREE.Texture | null = null;
  mode: SceneMode = 'studio';
  street: StreetScenario | null = null;
  onStreet?: (s: StreetScenario | null) => void;
  // 화풍·화질
  style: RenderStyle = getRenderStyle();
  quality: Quality = (localStorage.getItem('rt.quality') as Quality) || 'auto';
  tier: Tier = initialTier(this.quality);
  private autoTier: AutoTier | null = this.quality === 'auto' ? new AutoTier(this.tier) : null;
  /** 자동 화질이 단계를 바꾸면 알려 줌 (설정 화면 표시용) */
  onTier?: (t: Tier) => void;
  private post: PostFX;
  private sky: RealSky | null = null;
  private time = 0;
  /** 폰 메모리 예산: 텍스처를 올리기 전에 줄임 (render/budget.ts) */
  readonly texBudget = new TextureBudget();
  // 서울 무대 (mode 'seoul'): 복제 구역 하늘·먼 산·실사 렌더
  private replicaSky: ReplicaSky | null = null;
  private backdrop: Backdrop | null = null;
  private pr: Photoreal | null = null;
  private prLoading = false;
  /** 실사 렌더를 못 읽음 → 서울 무대는 예전 후처리(PostFX)로 그림 */
  private prFailed = false;
  /** 실사 렌더가 그림 (서울 + 실사 화풍 + 파이프라인 읽힘) */
  private get prOn() { return this.mode === 'seoul' && this.style === 'real' && !!this.pr; }

  constructor(private container: HTMLElement, private getInputs: () => BehaviorInputs) {
    // 폰이면 메모리 예산 (실사 서울 무대가 폰 탭 메모리를 넘어 튕기던 것 — 2026-12-11). ?budget=0|1 로 시험
    const bq = new URLSearchParams(location.search).get('budget');
    setPhoneBudget(bq != null ? bq === '1' : isMobileDevice());
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.post = new PostFX(this.renderer);

    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.studioBg = makeGradient();
    this.scene.background = this.studioBg;
    this.studioHemi = new THREE.HemisphereLight(0xfff4f8, 0x3a3150, 1.25);
    this.studio.add(this.studioHemi);
    this.studioKey = new THREE.DirectionalLight(0xffffff, 1.7);
    this.studioKey.position.set(0.8, 1.8, 2.2);
    this.studio.add(this.studioKey);
    this.studioRim = new THREE.DirectionalLight(0xffb8d9, 1.1);
    this.studioRim.position.set(-1.5, 2, -1.8);
    this.studio.add(this.studioRim);
    this.scene.add(this.studio);

    this.scene.add(this.camera);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 5;

    this.loader.register((p) => new VRMLoaderPlugin(p));
    setLowTextures(this.tier === 'low');
    this.applyStyleToRenderer();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    this.loop();
  }

  /** dispose 뒤에는 아무것도 하지 않음 (개발 모드에서 화면이 두 번 마운트될 때 먼저 버려진 무대의 늦은 로드가 새 무대를 덮어쓰던 문제) */
  private disposed = false;

  async load(url: string, onProgress?: (ratio: number) => void) {
    const gltf = await this.loader.loadAsync(url, (e) => { if (e.total) onProgress?.(e.loaded / e.total); });
    if (this.disposed) return null;
    const vrm = gltf.userData.vrm as VRM | undefined;
    if (!vrm) throw new Error('VRM 파일이 아닙니다.');
    if (this.vrm) { this.scene.remove(this.vrm.scene); VRMUtils.deepDispose(this.vrm.scene); }
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.frustumCulled = false; });
    applyCharacterStyle(vrm, this.style === 'real');
    this.vrm = vrm;
    this.scene.add(vrm.scene);
    this.street?.dispose();
    this.street = null;
    this.behavior = new Behavior(vrm, this.camera);
    this.scene.add(this.behavior.gazeTarget);
    // 첫 프레임에 T포즈가 보이지 않도록 한 번 미리 계산
    this.behavior.update(0.016, this.getInputs());
    vrm.update(0.016);
    this.frame(this.framing);
    if (this.mode !== 'studio') this.setMode(this.mode, true);
    return vrm;
  }

  /** 스튜디오 ↔ 길거리 산책 상황 */
  setMode(mode: SceneMode, force = false) {
    if (this.disposed) return;
    if (mode === this.mode && !force) return;
    this.mode = mode;
    if (!this.vrm || !this.behavior) return;
    this.street?.dispose();
    this.street = null;
    this.leaveSeoul();
    // 서울 + 실사: 실사 렌더(셰이더 고리)를 먼저 읽고 나서 맵을 지음 — 맵 재질을 한 번만 컴파일 (예전: 맵을 먼저 짓고 고리가 오면 전부 다시 컴파일 → 폰에서 몇 초 멈춤).
    //  기다리는 동안은 스튜디오 배경에 캐릭터 (통화 먼저)
    const waiting = mode === 'seoul' && this.style === 'real' && !this.pr && !this.prFailed;
    if (waiting) this.loadPhotoreal();
    const street = mode !== 'studio' && !waiting;
    this.studio.visible = !street;
    this.sky?.detach(this.scene);
    this.scene.background = street ? null : this.studioBg;
    this.renderer.shadowMap.enabled = street;
    this.controls.enabled = !street;
    if (mode === 'seoul' && street) {
      this.street = this.enterSeoul();
    } else if (street) {
      this.street = new StreetScenario(this.scene, this.vrm, this.behavior, this.renderer.domElement);
    } else {
      this.behavior.setCamera(this.camera);
      this.frame(this.framing);
    }
    this.applyStyleToRenderer();
    this.applyTier();
    // 재질을 그림자 켜짐/꺼짐에 맞춰 다시 컴파일
    this.recompile();
    // 캐릭터 메시: 실사 렌더의 그림자 캐시가 제자리 몸짓도 매 프레임 덧그리게
    this.vrm.scene.traverse((o) => {
      o.userData.prMover = street || undefined;
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (m && street) (Array.isArray(m) ? m : [m]).forEach(charShadowBias);
    });
    this.resize(true);
    this.onStreet?.(this.street);
  }

  /** 서울 무대 만들기: 복제 구역 맵(SeoulWorld) + 흐림 빛 묶음(맵 실험실 기본과 같음) + 하늘 HDRI·먼 산 + 실사 렌더 파이프라인 */
  private enterSeoul() {
    const real = this.style === 'real';
    setReplicaGround(real ? [SEOUL_AREA] : null);   // 실사 화풍만: 복제 구역 둘레 실제 땅 높이 (맵 실험실과 같음)
    if (real) {
      applyWeather('overcast');                      // 베타 날씨 = 합격한 흐림만 (맑음·노을·저녁은 렌더 V1 뒤)
      this.replicaSky ??= new ReplicaSky(this.renderer);
      void setPbrKtx2('mix', this.renderer).catch(() => {});   // 실사 길 = PBR KTX2 'mix' 판 (Photoreal.ktx 와 같음). 켜는 것은 바로 (맵이 JPG 를 먼저 받지 않게)
    }
    const st = new StreetScenario(this.scene, this.vrm!, this.behavior!, this.renderer.domElement, {
      heading: SEOUL_SPAWN.heading,
      bounds: { x: SEOUL_CENTER.x, z: SEOUL_CENTER.z, r: 115 },   // 복제 구역(반경 120 m): 그냥 산책할 땐 여기서 되돌아섬 — 정한 곳으로는 어디든 걸어감
      world: (scene) => {
        // 장소 목록은 시작 자리 둘레 800 m 만 (활동 범위 115 m — 예전 6 km 는 3만 6천 곳 ≈ 1.5 MB)
        const w = new SeoulWorld(scene, { spawn: SEOUL_SPAWN, placesR: 800, area: SEOUL_AREA_INFO });
        w.attachRenderer(this.renderer);
        if (real) { w.lightPreset = 'replica'; w.overcast = true; }   // 흐림 빛 묶음 → 캐릭터도 '흐리다'고 앎
        return w;
      },
    });
    // 먼 산(2~16 km)이 보이게 먼 면을 넓힘 (먼 산은 카메라 쪽으로 줄여 ~2.4 km 안에 그림)
    st.camera.far = 3000;
    st.camera.updateProjectionMatrix();
    if (real) this.backdrop = new Backdrop(this.scene, SEOUL_AREA, (x, z) => st.world.groundAt(x, z));
    return st;
  }

  /** 실사 렌더 파이프라인 읽기 (처음 한 번): 셰이더 고리를 끼우고 재질을 다시 컴파일, 양재 빛 볼륨·LUT */
  private loadPhotoreal() {
    if (this.pr || this.prLoading) return;
    this.prLoading = true;
    import('./render/photoreal').then(async (mod) => {
      if (this.disposed) return;
      const pr = new mod.Photoreal(this.renderer);   // 셰이더 고리 설치 (이 뒤에 컴파일하는 재질부터 고리가 듦)
      this.pr = pr;
      if (this.mode === 'seoul' && this.style === 'real') this.setMode('seoul', true);   // 이제 맵을 지음 (캐릭터 재질도 여기서 다시 컴파일)
      await pr.loadArea(SEOUL_AREA);
    }).catch((e) => {
      console.warn('photoreal load failed', e);
      if (this.pr || this.disposed) return;
      this.prFailed = true;   // 모듈을 못 받음 (연결 끊김 등): 기다리지 말고 맵은 예전 후처리로
      if (this.mode === 'seoul') this.setMode('seoul', true);
    }).finally(() => { this.prLoading = false; });
  }

  /** 서울 무대에서 나감: 실사 파이프라인 값 되돌리기, 하늘·유리 반사·먼 산·캔버스 필터 걷기 */
  private leaveSeoul() {
    this.pr?.suspend();
    this.backdrop?.dispose();
    this.backdrop = null;
    if (this.replicaSky) { this.scene.background = null; this.scene.environment = null; this.scene.backgroundBlurriness = 0; setReplicaGlassEnv(null); }
    this.renderer.domElement.style.filter = '';
    setReplicaGround(null);
  }

  private recompile() {
    this.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => (x.needsUpdate = true)); });
  }

  /** 화풍 바꾸기: 캐릭터 재질을 바꾸고 거리를 그 화풍으로 다시 만듦 */
  setRenderStyle(s: RenderStyle) {
    if (s === this.style) return;
    this.style = s;
    setRenderStyleValue(s);
    if (this.vrm) applyCharacterStyle(this.vrm, s === 'real');
    if (this.vrm) this.setMode(this.mode, true);
    else this.applyStyleToRenderer();
  }

  /** 화질 바꾸기 (자동이면 기기에 맞춰 시작하고 느리면 스스로 낮춤) */
  setQuality(q: Quality) {
    this.quality = q;
    localStorage.setItem('rt.quality', q);
    this.tier = initialTier(q);
    this.autoTier = q === 'auto' ? new AutoTier(this.tier) : null;
    setLowTextures(this.tier === 'low');
    this.applyTier();
    this.resize(true);
    this.onTier?.(this.tier);
  }

  /** 톤 매핑·환경광: 실사는 PBR Neutral 톤 매핑(밝은 하늘을 담으면서 피부·옷 색은 그대로), 애니는 원래 색 그대로 */
  private applyStyleToRenderer() {
    const real = this.style === 'real';
    const replica = real && this.mode === 'seoul' && !!this.street;   // 실사 렌더를 기다리는 동안(스튜디오 배경)은 스튜디오 톤
    // 서울 무대: 맵 실험실 복제 빛 묶음과 같은 톤 매핑(AgX)·노출
    this.renderer.toneMapping = replica ? toneMappingOf(LIGHT.tone) : real ? THREE.NeutralToneMapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = replica ? LIGHT.exposure : 1;
    if (real && !this.sky && this.mode === 'street') this.sky = new RealSky(this.renderer);   // 예전 길거리 무대만 (스튜디오는 방 환경광, 서울은 복제 하늘 — 거리 하늘 HDRI 5.3 MB 를 받지 않음)
    if (!real) this.sky?.detach(this.scene);
    if (!this.street) {   // 스튜디오 (서울 무대가 실사 렌더를 기다리는 동안 포함)
      if (real && !this.studioEnv) this.studioEnv = studioEnvironment(this.renderer);
      this.scene.environment = real ? this.studioEnv : null;
      this.scene.environmentIntensity = 0.55;
      // 실사 스튜디오: 환경광이 채워 주므로 직접광은 줄이고 색도 자연스럽게
      this.studioHemi.intensity = real ? 0.35 : 1.25;
      this.studioKey.intensity = real ? 2.4 : 1.7;
      this.studioRim.intensity = real ? 1.4 : 1.1;
      this.studioRim.color.set(real ? 0xffe2ec : 0xffb8d9);
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** 화질 단계 적용: 픽셀 비율·그림자 해상도 (후처리는 매 프레임 configure가 맞춤) */
  private applyTier() {
    const spec = TIERS[this.tier];
    const sun = this.prOn ? null : this.street?.world.sun;   // 실사 렌더는 그림자 크기를 제 화질 단계로 정함
    if (sun && sun.shadow.mapSize.x !== spec.shadowMap) {
      sun.shadow.mapSize.set(spec.shadowMap, spec.shadowMap);
      sun.shadow.map?.dispose();
      (sun.shadow as any).map = null;
    }
    this.renderer.shadowMap.type = this.tier === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  }

  frame(f: Framing) {
    this.framing = f;
    if (!this.vrm) return;
    this.vrm.scene.updateMatrixWorld(true);
    const head = new THREE.Vector3();
    this.vrm.humanoid.getRawBoneNode('head')?.getWorldPosition(head);
    const box = new THREE.Box3().setFromObject(this.vrm.scene);
    const h = box.max.y - box.min.y;
    // 영상통화 구도: 카메라는 눈높이 살짝 아래, 머리는 화면 위쪽 1/3
    // 세로로 긴 화면이면 더 멀리서 찍어 머리가 잘리지 않게
    const narrow = Math.max(1, 1.2 / Math.max(this.camera.aspect, 0.4));
    const cfg = f === 'bust' ? { drop: 0.02, dist: 0.95 } : f === 'medium' ? { drop: 0.2, dist: 1.85 } : { drop: h * 0.42, dist: h * 1.8 };
    const ty = head.y - cfg.drop;
    const eyeY = head.y + 0.06;
    this.controls.target.set(head.x, ty, head.z);
    this.camera.position.set(head.x, f === 'full' ? ty + 0.1 : eyeY, head.z + cfg.dist * narrow);
    this.controls.update();
  }

  private resize(force = false) {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    const el = this.renderer.domElement;
    const spec = TIERS[this.tier];
    const dpr = window.devicePixelRatio || 1;
    if (this.street) {
      // 폰을 세로로 들고 하는 영상통화: 넓은 화면에서는 세로 9:16을 가운데에,
      // 휴대폰(좁은 세로 화면)에서는 화면 전체를 영상통화 화면으로
      if (!this.prOn) this.renderer.setPixelRatio(Math.min(dpr, spec.pixelRatio));   // 실사 렌더는 제 화질 단계로 DPR 을 정함 (둘이 번갈아 바꾸면 합성 판과 캔버스 크기가 어긋남)
      const fill = w < 768 && w / h < 1;
      const pw = fill ? w : Math.min(w, Math.round((h * 9) / 16));
      const ph = fill ? h : Math.min(h, Math.round((pw * 16) / 9));
      this.renderer.setSize(pw, ph);
      el.style.margin = '0 auto';
      el.style.borderRadius = fill ? '0' : '18px';
      // 9:16보다 더 길쭉한 휴대폰 화면: 세로 화각을 넓혀 가로로 보이는 폭은 9:16일 때와 같게 (얼굴이 너무 꽉 차지 않게)
      const cam = this.street.camera;
      const base = (cam.userData.baseFov ??= cam.fov) as number;
      const aspect = pw / ph;
      cam.fov = aspect < 9 / 16 ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(base) / 2) * (9 / 16) / aspect)) : base;
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
      this.post.setSize(pw, ph);
      this.pr?.setSize(pw, ph);
      return;
    }
    el.style.margin = '';
    el.style.borderRadius = '';
    this.renderer.setPixelRatio(Math.min(dpr, Math.min(2, spec.pixelRatio + 0.5)));
    const prevAspect = this.camera.aspect;
    this.renderer.setSize(w, h);
    this.post.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // 패널을 열고 닫아 화면 비율이 크게 바뀌면 구도 다시 잡기
    if (this.vrm && (force || Math.abs(prevAspect - this.camera.aspect) > 0.15)) this.frame(this.framing);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const raw = this.clock.getDelta();
    const dt = Math.min(raw, 0.05);
    this.time += dt;
    if (this.vrm && this.behavior) {
      const inputs = this.getInputs();
      inputs.speech?.update(dt);
      this.street?.preUpdate(dt);
      this.behavior.update(dt, inputs);
      this.vrm.update(dt);
      this.street?.postUpdate(dt);
    }
    if (!this.street) this.controls.update();
    const pr = this.prOn ? this.pr : null;
    if (BUDGET.on) this.texBudget.update(this.scene, performance.now());   // 새로 온 그림은 이번 프레임에 올리기 전에 줄임
    // 캐릭터 그림자 오프셋 = 그림자 한 칸의 1.5 배 (화질 단계가 지도 크기를 바꾸면 따라감)
    const sun = this.street?.world.sun;
    if (sun) { const c = sun.shadow.camera; CHAR_SHADOW_BIAS.value = Math.max(0.03, (1.5 * (c.right - c.left)) / Math.max(256, sun.shadow.mapSize.x)); }
    // 자동 화질: 계속 느리면 한 단계 낮춤 (실사 렌더는 제 화질 조절기가 30 fps 잠금으로 맞춤)
    const next = pr ? null : this.autoTier?.update(Math.min(raw, 0.25));
    if (next) { this.tier = next; this.applyTier(); this.resize(true); this.onTier?.(next); }
    const cam = this.street ? this.street.camera : this.camera;
    const real = this.style === 'real';
    const w = this.street?.world;
    if (real && w && this.mode === 'seoul' && this.replicaSky) {
      // 서울: 복제 구역 하늘 HDRI (비가 많이 오면 예전 하늘 — 맵 실험실과 같음) + 먼 산
      if (w.rainAmount < 0.45) this.replicaSky.apply(this.scene, w.sunDir);
      else this.sky?.apply(this.scene, w.sunDir, w.rainAmount);
      this.backdrop?.update(cam, true);
      this.renderer.domElement.style.filter = pr?.lutActive ? '' : `saturate(${LIGHT.saturate}) contrast(${LIGHT.contrast})`;
    } else if (real && w && this.sky) this.sky.apply(this.scene, w.sunDir, w.rainAmount);
    if (pr) {
      pr.grade = GRADE.overcast; pr.night = false; pr.ocForce = true;   // 흐림 (맵 실험실 ?weather=overcast 와 같음)
      pr.render(this.scene, cam, this.time);
      return;
    }
    this.post.configure(this.tier, this.scene, cam, real);
    this.post.render(this.scene, cam, this.time);
  };

  dispose() {
    this.disposed = true;
    this.onStreet = undefined;
    cancelAnimationFrame(this.raf);
    this.street?.dispose();
    this.ro.disconnect();
    this.controls.dispose();
    if (this.vrm) VRMUtils.deepDispose(this.vrm.scene);
    this.post.dispose();
    this.leaveSeoul();
    this.pr?.dispose();
    this.sky?.dispose();
    this.studioEnv?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

/** 이 기기에서 처음 고를 화질 (설정 화면 표시용) */
export const deviceIsMobile = isMobileDevice;

function makeGradient() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 512;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#2b2540');
  grad.addColorStop(0.6, '#1c1a28');
  grad.addColorStop(1, '#121019');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
