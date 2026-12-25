// 섞은 반사 (SPEC §8): SSR 신뢰도 → 지역 캡처 (2×2, 시차 보정) → 하늘 × SVF 가림 순. 거칠기 > 0.55 는 캡처·하늘만 (SSR 쪽 페이드)
//  ReflectionLight 를 장면에 하나 두면 모든 NodeMaterial 의 radiance(간접 스페큘러 입력)에 더함 → BRDF 는 재질 조명 모델이 한 번 (split-sum)
//  · 이 경로를 켜면 scene.environmentIntensity = 0 (EnvironmentNode 는 그래프에 남고 값만 0 → 재컴파일 없음, INV-4).
//    하늘 반사는 여기 아틀라스 하늘 타일이, 하늘 확산은 GILight(E_sky)가 맡음 → 하늘이 두 번 들어가지 않음
//  · 하늘 가림: GIField.sampleSVF 의 앰비언트 큐브를 반사 방향으로 (탁 트임 대비 비), 아래 방향 반사는 수평 위로 접어 평가
//  · 세기 배율 없음 (INV-7). 가림·섞기 무게만 있고 모두 [0, 1]
//  사용 (render-core 연결 자리, 노트 render-gi-integration.md):
//    const refl = new HybridReflections(renderer, scene, { level, field: gi.field, sky: envSync.env, world });
//    매 프레임: refl.beforeRender(renderer, scene, camera, sun) → graph.render() → refl.afterRender(renderer, camera)
//    하늘이 바뀌면 refl.skyChanged() (EnvironmentSync.update 의 version 이 바뀐 뒤)
import { W, T, type N } from '../gi/gpu/tsl.ts';
import { ReflectionAtlas } from './ReflectionAtlas.ts';
import { cubeRatio } from '../gi/gpu/svfCube.ts';
import { ReflectionCaptures, CAPTURE_K, type CaptureWorld } from './ReflectionCaptures.ts';
import { ScreenSpaceReflections } from './ScreenSpaceReflections.ts';
import type { GIField } from '../gi/gpu/GILight.ts';

export interface ReflectionsOpts {
  /** 칸 L0..L9 (SPEC §11): 캡처 크기·SSR 해상도·걸음 수 */
  level?: number;
  /** GI 하늘 가림 (없으면 가림 1) */
  field?: GIField | null;
  /** 하늘 등장방형 (EnvironmentSync.env) */
  sky: N;
  world: CaptureWorld;
}

export function reflectionsForTier(level: number) {
  if (level <= 1) return { atlas: 256, face: 256, ssr: { scale: 1, steps: 48 }, facesPerFrame: 1, captures: true };
  if (level <= 4) return { atlas: 128, face: 128, ssr: { scale: 0.5, steps: 32 }, facesPerFrame: 1, captures: true };
  if (level <= 7) return { atlas: 128, face: 128, ssr: { scale: 0.5, steps: 24 }, facesPerFrame: 1, captures: false };
  return { atlas: 64, face: 128, ssr: null, facesPerFrame: 0, captures: false };
}

export class ReflectionField {
  /** 0 끔 · 1 켬 */
  readonly enabled = T.uniform(1);
  /** 디버그 (0 끔, 1 SSR 신뢰도, 2 캡처 무게, 3 반사 복사휘도만) */
  readonly debug = T.uniform(0);
  constructor(readonly atlas: ReflectionAtlas, readonly caps: ReflectionCaptures | null, readonly ssr: ScreenSpaceReflections | null, readonly field: GIField | null) {}

  /** 세계 위치 P, 세계 법선 N, 반사 방향 R, 거칠기 → 간접 스페큘러 입력 복사휘도 */
  radiance(P: N, Nw: N, R: N, rough: N): N {
    const { float, vec3, clamp, max, min, abs, normalize, dot, If, select, int } = T;
    const skyTile = float(this.atlas.tiles - 1);
    // 하늘 × 가림 (SVF L1 을 반사 방향으로)
    let occ: N = float(1);
    if (this.field) {
      const cell = this.field.gpu.winMin.element(int(0)).w;
      const sm = this.field.sampleSVF(P.add(Nw.mul(cell.mul(0.6))));
      const Ru = normalize(vec3(R.x, max(R.y, 0.08), R.z)).toConst();
      // 반사 방향의 하늘 보임 비 (앰비언트 큐브 보간 / 탁 트임 큐브, SPEC §6.5)
      occ = cubeRatio(sm[0].toConst(), sm[1].toConst(), Ru);
      void dot; void clamp; void float;
    }
    const sky = this.atlas.sample(skyTile, R, rough).mul(occ).toConst();
    const acc = vec3(0).toVar(), wsum = float(0).toVar();
    if (this.caps) {
      const caps = this.caps, cell = caps.cell;
      for (let k = 0; k < CAPTURE_K; k++) {
        const c = caps.uCap.element(int(k)).toConst();
        const w = clamp(float(1).sub(abs(P.x.sub(c.x)).div(cell)), 0, 1).mul(clamp(float(1).sub(abs(P.z.sub(c.z)).div(cell)), 0, 1)).mul(c.w).toConst();
        If(w.greaterThan(0), () => {
          // 시차 보정: 상자 안에서 R 로 나가는 점 → 캡처 중심에서 본 방향
          const bmin = caps.uBoxMin.element(int(k)).xyz, bmax = caps.uBoxMax.element(int(k)).xyz;
          const inv = vec3(1).div(select(abs(R).lessThan(vec3(1e-4)), vec3(1e-4), R)).toConst();   // 0 성분: 그 축 거리가 아주 커서 min 에 안 걸림
          const ta = bmax.sub(P).mul(inv), tb = bmin.sub(P).mul(inv);
          const tf = max(ta, tb).toConst();
          const t = min(min(tf.x, tf.y), tf.z).toConst();
          const inside = T.all(P.greaterThanEqual(bmin)).and(T.all(P.lessThanEqual(bmax)));
          const dir = select(inside.and(t.greaterThan(0)), normalize(P.add(R.mul(t)).sub(c.xyz)), R);
          acc.addAssign(this.atlas.sample(float(k), dir, rough).mul(w));
          wsum.addAssign(w);
        });
      }
    }
    const capW = min(wsum, 1).toConst();
    const env = sky.mul(float(1).sub(capW)).add(acc.div(max(wsum, 1e-4)).mul(capW)).toConst();
    if (!this.ssr) return env.mul(this.enabled);
    const sr = this.ssr.node.toConst();
    const conf = clamp(sr.a, 0, 1).mul(float(1).sub(this.caps ? this.caps.uInCapture : float(0))).toConst();
    const rad = env.mul(float(1).sub(conf)).add(sr.rgb.mul(conf));
    return rad.mul(this.enabled);
  }
}

export class ReflectionLight extends (W.Light as { new (): { [k: string]: unknown } }) {
  field: ReflectionField;
  isReflectionLight = true;
  constructor(field: ReflectionField) { super(); this.field = field; }
}

class ReflectionLightNode extends (W.AnalyticLightNode as { new (light?: unknown): { [k: string]: N } }) {
  static get type() { return 'ReflectionLightNode'; }
  setup(builder: N) {
    const f = ((this as N).light as ReflectionLight).field;
    const { positionViewDirection, normalView, roughness, cameraViewMatrix, positionWorld, normalWorld, pow4, normalize } = T;
    // EnvironmentNode 의 createRadianceContext 와 같은 반사 방향 (거칠기가 크면 법선 쪽으로)
    let r = positionViewDirection.negate().reflect(normalView);
    r = normalize(pow4(roughness).mix(r, normalView));
    const R = r.transformDirection(cameraViewMatrix).toConst();
    const rad = f.radiance(positionWorld, normalWorld, R, roughness);
    builder.context.radiance.addAssign(rad);
  }
}

let registered = false;
export function registerReflectionLight(renderer?: N) {
  if (registered) return;
  const L = ReflectionLight as unknown as { registerNode?: (c: unknown) => void };
  if (typeof (W.Light as N).registerNode === 'function' && L.registerNode) L.registerNode(ReflectionLightNode);
  else if (renderer?.library?.addLight) renderer.library.addLight(ReflectionLightNode, ReflectionLight);
  registered = true;
}

export class HybridReflections {
  readonly atlas: ReflectionAtlas;
  readonly captures: ReflectionCaptures | null;
  readonly ssr: ScreenSpaceReflections | null;
  readonly field: ReflectionField;
  readonly light: ReflectionLight;
  private skyDirty = true;
  private size = new W.Vector2();
  private inputsSet = false;

  constructor(renderer: N, readonly scene: N, private opts: ReflectionsOpts) {
    const tier = reflectionsForTier(opts.level ?? 2);
    // 캡처가 없는 칸(L5 이하)은 하늘 타일 하나만 (2026-12-14: 늘 캡처 4 + 하늘 1 을 잡아 폰 칸에 빈 타일 4 장)
    this.atlas = new ReflectionAtlas(renderer, tier.atlas, tier.captures ? CAPTURE_K + 1 : 1);
    this.captures = tier.captures ? new ReflectionCaptures(this.atlas, opts.world, { faceSize: tier.face, facesPerFrame: tier.facesPerFrame }) : null;
    this.ssr = tier.ssr ? new ScreenSpaceReflections({ resolutionScale: tier.ssr.scale, steps: tier.ssr.steps }) : null;
    this.field = new ReflectionField(this.atlas, this.captures, this.ssr, opts.field ?? null);
    registerReflectionLight(renderer);
    this.light = new ReflectionLight(this.field);
    (this.light as N).name = 'reflection-light';
    scene.add(this.light);
  }

  /** 하늘이 바뀜 (EnvironmentSync.update 뒤): 하늘 타일 다시, 캡처는 차례로 다시 */
  skyChanged() { this.skyDirty = true; this.captures?.invalidateAll(); }

  /** 장면 패스 텍스처 연결 (그래프를 새로 지을 때마다) */
  setSceneTextures(t: { color: N; depth: N; normal: N; pbr: N }) { this.ssr?.setInputs(t); this.inputsSet = true; }

  /** 그리기 전: 하늘 타일·캡처 */
  beforeRender(renderer: N, camera: N, sun?: N) {
    if (this.skyDirty && this.opts.sky) { this.atlas.fromEquirect(renderer, this.opts.sky, this.atlas.tiles - 1); this.skyDirty = false; }
    this.captures?.update(renderer, this.scene, camera.position, sun);
  }

  /** 화면 크기 (그리기 버퍼 화소) — 첫 그리기 전에 부를 것: SSR 타깃을 재질이 묶기 전에 제 크기로 (1×1 로 묶인 뒤 키우면 묶음이 옛 텍스처를 가리킴, 2026-12-14 하네스) */
  setSize(w: number, h: number) { this.sized = true; this.ssr?.setSize(w, h); }
  private sized = false;

  /** 그린 뒤: SSR (다음 프레임 재질이 읽음) */
  afterRender(renderer: N, camera: N) {
    if (!this.ssr || !this.inputsSet) return;
    renderer.getDrawingBufferSize(this.size);
    if (!this.sized && this.size.x > 1) this.ssr.setSize(this.size.x, this.size.y);
    this.ssr.render(renderer, camera);
  }

  setEnabled(on: boolean) { this.field.enabled.value = on ? 1 : 0; }
  bytes() { return this.atlas.bytes() + (this.captures?.bytes() ?? 0) + (this.ssr?.bytes() ?? 0); }
  dispose() {
    this.scene.remove(this.light);
    this.atlas.dispose(); this.captures?.dispose(); this.ssr?.dispose();
  }
}
