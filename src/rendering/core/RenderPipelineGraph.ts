// 프레임 그래프 (SPEC §5): 장면 패스 MRT → (GI 합성은 재질 안: render-gi GILight) → (SSR·블룸: P4) → TRAA → renderOutput(AgX 한 번) → 카메라 모델 → 화면.
//  INV-1: RenderPipeline.outputColorTransform = false, AgX 는 renderOutput() 한 번. 그 뒤는 카메라 모델만.
//  MRT: output RGBA16F (선형 HDR) · normal RG16F (팔면체 뷰 법선) · pbr RGBA8 (금속도·거칠기·materialId·젖음) · velocity RG16F. MSAA 없음 (TRAA).
//  그래프는 만들 때 한 번 짓고 (칸·디버그 보기마다 따로 미리 지어 예열, INV-4), 값은 모두 uniform.
import * as THREE from 'three/webgpu';
import * as TSLMod from 'three/tsl';
// TSL 은 any 로: r187 TSL 타입이 연산 사슬(.y·.mul·overload)을 못 따라감 — r180·r187 두 타입 모두 초록 (2026-12-14 관문 1차 tsc 34건)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { pass, mrt, output, normalView, metalness, roughness, velocity, diffuseColor, renderOutput, convertToTexture, texture, vec2, vec4, float, abs, select, Fn, uniform } = TSLMod as any;
import * as TSL from 'three/tsl';
import { traa } from 'three/examples/jsm/tsl/display/TRAANode.js';
// r187 에만 있는 것: 타입은 any 로 (설치 전 r180 타입에서도 기본 tsc 가 초록이게, 오케스트레이터 2026-12-14)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const builtinAOContext = (TSL as any).builtinAOContext as (n: unknown) => unknown;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const RenderPipelineCtor = (THREE as any).RenderPipeline as new (r: unknown, n: unknown) => any;
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TextureNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PassNode = any;
import { CameraModel } from '../post/CameraModel';
import { LegacyMeterExposure } from '../post/LegacyMeterExposure';
import { albedoCheckNode, tonemapSplitNode, type DebugView } from '../debug/DebugViews';
import { registry } from './ResourceRegistry';

/** 뷰 공간 법선 → 팔면체 2 성분 [-1,1] (RG16F) */
export const octEncode = Fn(([n]: [Node]) => {
  const p = n.xy.div(abs(n.x).add(abs(n.y)).add(abs(n.z)));
  const sgn = vec2(select(p.x.greaterThanEqual(0), float(1), float(-1)), select(p.y.greaterThanEqual(0), float(1), float(-1)));
  return select(n.z.lessThan(0), float(1).sub(abs(p.yx)).mul(sgn), p);
});

export interface GraphOptions {
  debug?: DebugView;
  /** TRAA (L0–L6). false = 장면 색 그대로 (L7+ 는 FXAA 로 바뀔 자리) */
  traa?: boolean;
  /** 카메라 모델 LUT (양재 맞춤으로 시작) */
  lut?: THREE.Data3DTexture | null;
  /** 간접 확산에만 곱하는 값 (INV-2 자리): 재투영 AO (render-gi ScreenSpaceDetail) × P1 이식 배율. builtinAOContext 로 재질 조명 모델 안에서 곱함 */
  indirect?: Node;
}

export class RenderPipelineGraph {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly pipeline: any;
  readonly scenePass: PassNode;
  readonly camModel: CameraModel;
  readonly exposure: LegacyMeterExposure;
  readonly debug: DebugView;
  /** 디버그 tonemapSplit 등에서 쓰는 노출 값 (renderer.toneMappingExposure 를 따라감) */
  readonly uExposure = uniform(1);
  private disposed = false;

  constructor(readonly renderer: THREE.WebGPURenderer, readonly scene: THREE.Scene, readonly camera: THREE.Camera, opt: GraphOptions = {}) {
    this.debug = opt.debug ?? 'none';
    const sp = pass(scene, camera, { samples: 0 }) as unknown as PassNode;
    const slots: Record<string, Node> = {
      output: output as unknown as Node,
      normal: vec4(octEncode(normalView), 0, 0) as unknown as Node,
      pbr: vec4(metalness, roughness, 0, 0) as unknown as Node,
      velocity: vec4(velocity.xy, 0, 0) as unknown as Node,
    };
    if (this.debug === 'albedoCheck') slots.albedo = diffuseColor as unknown as Node;
    sp.setMRT(mrt(slots));
    if (opt.indirect) (sp as unknown as { contextNode: unknown }).contextNode = builtinAOContext(opt.indirect as never);
    // clayLighting (§13): 모든 면을 흰 알베도(선형 1)·거칠기 1 로 — 빛(직접 + 간접)만 보임
    if (this.debug === 'clayLighting') (sp as unknown as { overrideMaterial: THREE.Material }).overrideMaterial = registry.track('graph', 'material', new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }));
    // 형식: normal·velocity 반정밀 2 성분, pbr 8 bit
    const nT = sp.getTexture('normal'); nT.type = THREE.HalfFloatType; nT.format = THREE.RGFormat;
    const vT = sp.getTexture('velocity'); vT.type = THREE.HalfFloatType; vT.format = THREE.RGFormat;
    const pT = sp.getTexture('pbr'); pT.type = THREE.UnsignedByteType;
    if (slots.albedo) { const aT = sp.getTexture('albedo'); aT.type = THREE.UnsignedByteType; }
    this.scenePass = sp;

    const color = sp.getTextureNode('output') as unknown as TextureNode;
    const depth = sp.getTextureNode('depth') as unknown as TextureNode;
    const vel = sp.getTextureNode('velocity') as unknown as TextureNode;
    const hdr: Node = opt.traa === false ? color : (traa(color, depth, vel, camera) as unknown as Node);
    const ldr = renderOutput(hdr, THREE.AgXToneMapping, THREE.SRGBColorSpace) as unknown as Node;
    this.camModel = new CameraModel(opt.lut ?? null);
    let out: Node = this.camModel.node(convertToTexture(ldr) as unknown as TextureNode);
    if (this.debug === 'albedoCheck') out = albedoCheckNode(sp.getTextureNode('albedo') as unknown as Node, sp.getTextureNode('pbr') as unknown as Node);
    else if (this.debug === 'tonemapSplit') out = tonemapSplitNode((color as unknown as Node).mul(this.uExposure) as Node, ldr);

    // 측광은 지난 프레임 장면 텍스처를 그냥 텍스처로 읽음 (패스 텍스처 노드를 쓰면 그 패스가 장면을 한 번 더 그림)
    this.exposure = new LegacyMeterExposure(texture(sp.getTexture('output')) as unknown as TextureNode);
    this.pipeline = new RenderPipelineCtor(renderer, out);
    this.pipeline.outputColorTransform = false;   // INV-1: AgX 는 위 renderOutput 한 번
    registry.track('graph', 'node', { dispose: () => this.pipeline.dispose() });
  }

  /** 한 프레임 */
  render() { if (!this.disposed) this.pipeline.render(); }

  dispose() {
    if (this.disposed) return; this.disposed = true;
    this.exposure.dispose(); this.camModel.dispose();
    (this.scenePass as unknown as { dispose(): void }).dispose?.();
    registry.releaseOwner('graph');
  }
}
