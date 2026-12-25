// SSR (SPEC §8): 장면 패스 뒤 화면 공간 거울 광선 → RGBA16F (rgb = 맞은 곳의 선형 HDR 색, a = 신뢰도)
//  · 다음 프레임 재질(ReflectionLight)이 세계 위치를 지난 프레임 화면에 투영해 읽음 (재투영 AO 와 같은 방식, 그리기 호출 추가 없음)
//    → BRDF 는 재질 조명 모델에서 한 번만 (SPEC §8 "BRDF는 한 번만 평가한다")
//  · 광선: 뷰 공간 선분을 화면에 투영해 원근 보정(1/z 선형) 걸음, IGN 지터, 맞으면 이분 정밀 4 회
//  · 신뢰도 = 맞음 × 화면 가장자리 페이드 × 거칠기 페이드 (0.35→0.55 에서 0, SPEC: 0.55 넘으면 캡처·하늘만) × 카메라 쪽 광선 페이드 × 맞은 면이 광선을 마주봄 × 먼 끝 페이드
//  · 입력: render-core 장면 패스 MRT (output 선형 HDR, depth, normal = 팔면체 뷰 법선 RG16F, pbr = 금속도·거칠기) — 그냥 텍스처로 읽음
//  Hi-Z 로 올리는 것은 다음 단계 (지금은 고정 걸음 수: L0 48, L2 32)
//  INV-5: 렌더 타깃·재질은 생성자에서 한 번, setSize 에서만 크기 바꿈, dispose()
import { W, T, type N } from '../gi/gpu/tsl.ts';

export interface SSROpts { steps?: number; maxDistance?: number; resolutionScale?: number }

export class ScreenSpaceReflections {
  readonly rt: N;
  private quad: N;
  private mat: N;
  private uProj: N; private uProjInv: N; private uNear: N; private uFar: N; private uRes: N; private uFrame: N;
  private prevVP: N;
  readonly uMaxDist: N;
  /** 재질 쪽 노드 (vec4 rgb·신뢰도), 지난 프레임 결과를 이번 세계 위치로 재투영 */
  readonly node: N;
  private tColor: N; private tDepth: N; private tNormal: N; private tPbr: N;
  private scale: number;
  private m = new W.Matrix4();

  constructor(opts: SSROpts = {}) {
    const steps = opts.steps ?? 48;
    this.scale = opts.resolutionScale ?? 1;
    this.rt = new W.RenderTarget(1, 1, { type: W.HalfFloatType, depthBuffer: false, minFilter: W.LinearFilter, magFilter: W.LinearFilter, colorSpace: W.LinearSRGBColorSpace });
    this.rt.texture.name = 'ssr';
    this.uProj = T.uniform(new W.Matrix4()); this.uProjInv = T.uniform(new W.Matrix4());
    this.uNear = T.uniform(0.1); this.uFar = T.uniform(1000); this.uRes = T.uniform(new W.Vector2(1, 1)); this.uFrame = T.uniform(0);
    this.uMaxDist = T.uniform(opts.maxDistance ?? 80);
    this.prevVP = T.uniform(new W.Matrix4());
    // 입력 텍스처 자리 (setInputs 에서 value 만 바꿈 → 재컴파일 없음)
    const dummy = new W.Texture();
    this.tColor = T.texture(dummy); this.tDepth = T.texture(new W.DepthTexture(1, 1)); this.tNormal = T.texture(dummy); this.tPbr = T.texture(dummy);
    this.mat = new W.NodeMaterial();
    this.mat.name = 'ssr';
    this.mat.fragmentNode = this.trace(steps);
    this.quad = new W.QuadMesh(this.mat);

    const { Fn, vec4, positionWorld, clamp, min, float, select, texture } = T;
    const tex = texture(this.rt.texture);
    this.node = Fn(() => {
      const clip = this.prevVP.mul(vec4(positionWorld, 1)).toConst();
      const ndc = clip.xy.div(clip.w.max(1e-5)).toConst();
      const uv = T.vec2(ndc.x.mul(0.5).add(0.5), ndc.y.mul(-0.5).add(0.5)).toConst();
      const inside = uv.x.greaterThan(0).and(uv.x.lessThan(1)).and(uv.y.greaterThan(0)).and(uv.y.lessThan(1)).and(clip.w.greaterThan(0));
      const s = tex.sample(clamp(uv, 0, 1)).level(0).toConst();
      const edge = clamp(min(min(uv.x, uv.y), min(float(1).sub(uv.x), float(1).sub(uv.y))).div(0.03), 0, 1);
      return select(inside, vec4(s.rgb, s.a.mul(edge)), vec4(0));
    })();
  }

  /** 팔면체 [-1,1]² → 단위 벡터 (RenderPipelineGraph.octEncode 의 역) */
  private octDecode(e: N): N {
    const { vec3, abs, float, select, normalize, vec2 } = T;
    const z = float(1).sub(abs(e.x)).sub(abs(e.y)).toConst();
    const sg = vec2(select(e.x.greaterThanEqual(0), float(1), float(-1)), select(e.y.greaterThanEqual(0), float(1), float(-1)));
    const xy = select(z.lessThan(0), float(1).sub(abs(vec2(e.y, e.x))).mul(sg), e);
    return normalize(vec3(xy, z));
  }

  private trace(STEPS: number): N {
    const { Fn, vec2, vec4, float, uv, If, Loop, Break, clamp, min, max, mix, reflect, normalize, abs, dot, smoothstep, fract, getViewPosition, getScreenPosition, perspectiveDepthToViewZ, select, int } = T;
    return Fn(() => {
      const out = vec4(0).toVar();
      const p = uv().toConst();
      const d = this.tDepth.sample(p).level(0).r.toConst();
      If(d.lessThan(0.99999), () => {
        const P = getViewPosition(p, d, this.uProjInv).toConst();
        const Nv = this.octDecode(this.tNormal.sample(p).level(0).rg).toConst();
        const rough = this.tPbr.sample(p).level(0).g.toConst();
        const roughFade = float(1).sub(smoothstep(0.35, 0.55, rough)).toConst();
        If(roughFade.greaterThan(0), () => {
          const V = normalize(P);
          const R = normalize(reflect(V, Nv)).toConst();
          const towardCam = float(1).sub(smoothstep(0.35, 0.8, R.z)).toConst();
          const P0 = P.add(Nv.mul(abs(P.z).mul(0.004).add(0.03))).toConst();
          // 가까운 면 앞에서 자름
          const lenNear = select(R.z.greaterThan(1e-4), float(-0.05).sub(this.uNear).sub(P0.z).div(R.z).mul(0.98), float(1e9));
          const len = min(this.uMaxDist, lenNear).toConst();
          const P1 = P0.add(R.mul(len)).toConst();
          const s0 = getScreenPosition(P0, this.uProj).toConst(), s1 = getScreenPosition(P1, this.uProj).toConst();
          const k0 = float(1).div(P0.z).toConst(), k1 = float(1).div(P1.z).toConst();
          // IGN 지터 (큰 노이즈 텍스처 없음, INV-5)
          const fc = p.mul(this.uRes).add(this.uFrame.mul(5.588238)).toConst();
          const jit = fract(float(52.9829189).mul(fract(dot(fc, vec2(0.06711056, 0.00583715))))).toConst();
          const tPrev = float(0).toVar(), tHit = float(-1).toVar();
          const thickAt = (z: N) => float(0.25).add(abs(z).mul(0.02));
          Loop(STEPS, ({ i }: { i: N }) => {
            const t = float(i).add(jit).div(STEPS).pow(1.6).toConst();   // 가까운 쪽 촘촘히
            const s = mix(s0, s1, t).toConst();
            If(s.x.lessThan(0).or(s.x.greaterThan(1)).or(s.y.lessThan(0)).or(s.y.greaterThan(1)), () => { Break(); });
            const rz = float(1).div(mix(k0, k1, t)).toConst();
            const sz = perspectiveDepthToViewZ(this.tDepth.sample(s).level(0).r, this.uNear, this.uFar).toConst();
            const dz = sz.sub(rz).toConst();   // > 0: 광선이 면 뒤
            If(dz.greaterThan(0).and(dz.lessThan(thickAt(rz))), () => { tHit.assign(t); Break(); });
            tPrev.assign(t);
          });
          If(tHit.greaterThanEqual(0), () => {
            // 이분 정밀
            const a = tPrev.toVar(), b = tHit.toVar();
            Loop(4, () => {
              const m = a.add(b).mul(0.5).toConst();
              const rz = float(1).div(mix(k0, k1, m));
              const sz = perspectiveDepthToViewZ(this.tDepth.sample(mix(s0, s1, m)).level(0).r, this.uNear, this.uFar);
              If(sz.sub(rz).greaterThan(0), () => { b.assign(m); }).Else(() => { a.assign(m); });
            });
            const sh = mix(s0, s1, b).toConst();
            const nh = this.octDecode(this.tNormal.sample(sh).level(0).rg);
            const facing = smoothstep(0.0, 0.15, dot(nh, R).negate());
            const edge = clamp(min(min(sh.x, sh.y), min(float(1).sub(sh.x), float(1).sub(sh.y))).div(0.08), 0, 1);
            const far = float(1).sub(smoothstep(0.75, 1.0, b));
            const conf = roughFade.mul(towardCam).mul(facing).mul(edge).mul(far);
            const col = this.tColor.sample(sh).level(0).rgb;
            out.assign(vec4(max(col, 0), conf));
          });
        });
      });
      void int;
      return out;
    })();
  }

  /** 장면 패스 텍스처 (render-core scenePass.getTexture('output'|'depth'|'normal'|'pbr')) — 값만 바꿈 */
  setInputs(t: { color: N; depth: N; normal: N; pbr: N }) {
    this.tColor.value = t.color; this.tDepth.value = t.depth; this.tNormal.value = t.normal; this.tPbr.value = t.pbr;
  }

  setSize(w: number, h: number) {
    const sw = Math.max(1, Math.round(w * this.scale)), sh = Math.max(1, Math.round(h * this.scale));
    if (this.rt.width !== sw || this.rt.height !== sh) this.rt.setSize(sw, sh);
    this.uRes.value.set(sw, sh);
  }

  /** 장면을 그린 뒤 (같은 프레임): 이번 카메라로 추적 → rt. 그다음 재질이 다음 프레임에 읽도록 행렬을 '지난 것'으로 */
  render(renderer: N, camera: N) {
    this.uProj.value.copy(camera.projectionMatrix); this.uProjInv.value.copy(camera.projectionMatrixInverse);
    this.uNear.value = camera.near; this.uFar.value = camera.far; this.uFrame.value = (this.uFrame.value + 1) % 64;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    this.quad.render(renderer);
    renderer.setRenderTarget(prev);
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.prevVP.value.copy(this.m);
  }

  bytes() { return this.rt.width * this.rt.height * 8; }
  dispose() { this.rt.dispose(); this.mat.dispose(); }
}
