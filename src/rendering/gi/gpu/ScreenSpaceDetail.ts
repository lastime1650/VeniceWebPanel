// ScreenSpaceDetail (SPEC §6.8): 재투영 AO — 이번 프레임 MRT 깊이·법선으로 GTAO 를 구하고, 다음 프레임 재질이 세계 위치를 지난 프레임 화면에 투영해 읽음.
//  · 사전 패스가 없어 그리기 호출 두 배 안 됨. 결과는 RenderPipelineGraph 의 `indirect` (builtinAOContext → 간접 확산에만, INV-2)
//  · 화면 밖·투영 뒤로는 1. 반경은 VSC C0 칸 이하 (SVF 가 1 m 위 가림을 이미 가짐 → 이중 가림 방지)
//  · 가림 풀림(disocclusion) 깊이 검사는 아직 없음 (남은 위험: 빠르게 돌 때 한 프레임 테두리 그늘) — 지난 깊이 복사가 필요하면 P4 에서
import { W, T, type N } from './tsl';

export interface AOOpts { radius?: number; samples?: number; resolutionScale?: number }

export class ReprojectedAO {
  readonly gtao: N;
  private prevVP: N;
  private aoTex: N;
  /** 재질 쪽 노드 (float): builtinAOContext 에 넘김 */
  readonly node: N;
  private m = new W.Matrix4();
  constructor(gtaoNode: N, opts: AOOpts = {}) {
    this.gtao = gtaoNode;
    gtaoNode.radius.value = opts.radius ?? 0.9;
    gtaoNode.samples.value = opts.samples ?? 16;
    gtaoNode.resolutionScale = opts.resolutionScale ?? 1;
    this.prevVP = T.uniform(new W.Matrix4());
    this.aoTex = T.texture(gtaoNode._aoRenderTarget.texture);
    const { Fn, vec4, float, select, positionWorld, clamp, min } = T;
    this.node = Fn(() => {
      const clip = this.prevVP.mul(vec4(positionWorld, 1)).toConst();
      const w = clip.w.toConst();
      const ndc = clip.xy.div(w.max(1e-5)).toConst();
      const uv = T.vec2(ndc.x.mul(0.5).add(0.5), ndc.y.mul(-0.5).add(0.5)).toConst();   // WebGPU: 화면 위가 v = 0
      const inside = uv.x.greaterThan(0).and(uv.x.lessThan(1)).and(uv.y.greaterThan(0)).and(uv.y.lessThan(1)).and(w.greaterThan(0));
      const ao = this.aoTex.sample(clamp(uv, 0, 1)).r;
      // 화면 가장자리 2 % 에서 1 로 섞음
      const edge = clamp(min(min(uv.x, uv.y), min(float(1).sub(uv.x), float(1).sub(uv.y))).div(0.02), 0, 1);
      return select(inside, T.mix(float(1), ao, edge), float(1));
    })();
  }
  /** 프레임 끝 (렌더 뒤): 이번 카메라 행렬을 '지난 것'으로 */
  endFrame(camera: N) {
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.prevVP.value.copy(this.m);
  }
}
