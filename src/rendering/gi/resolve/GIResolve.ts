// GI 화면 공간 해석 (SPEC §6.7, 2026-12-14 오케스트레이터 결정, 접점: ./INTERFACE.md)
//  · 해석 커널 (compute): MRT 깊이·법선 → 반(폰 1/4) 해상도 화소마다 E_ind = E_sky (큐브 + S) + E_bounce (DDGI) 한 번.
//    결과 = 저장 버퍼 2 개 (u32): E RGB9E5, 깊이(f16, 해석 카메라 앞쪽 거리) + 세계 법선 8+8 bit. 용량 2560×1440 반 해상도 = 7.4 MB (크기 바꿔도 다시 짓지 않음)
//  · 재질 읽기 (readNode): 세계 위치를 해석 때 카메라로 투영 → 2×2 이웃을 깊이·법선 무게로 섞음. 무게가 모자라면(가림 풀림·가장자리·화면 밖) 조각별 대체 평가.
//    L1–L7 은 이전 프레임 MRT 로 해석 (사전 패스 없음), L0 은 같은 프레임 (sameFrame)
//  · AO 는 넣지 않음: render-core builtinAOContext 가 간접에만 곱함 (INV-2, INTERFACE §6-1)
import { W, T, type N } from '../gpu/tsl';
import type { GIField } from '../gpu/GILight';
import { packRGB9E5, unpackRGB9E5, decodeViewNormal, packDepthNormal, unpackDepthNormal } from '../gpu/pack';

/** 해석에서 빼는 materialId (조각별 대체만): 1 유리, 2 물, 6 MToon (INTERFACE A). 0 = 일반 불투명 */
export const RESOLVE_EXCLUDE = [1, 2, 6];

export interface ResolveOpts { /** 해상도 배율 (0.5 데스크톱, 0.25 폰) */ scale?: number; /** 버퍼 용량 (전체 해상도 최대, 기본 2560×1440) — 크기를 바꿔도 재질을 다시 짓지 않게 (INV-4) */ maxFull?: [number, number] }

export class GIResolve {
  readonly scale: number;
  w = 0; h = 0; fullW = 0; fullH = 0;
  private eAttr: N; private dnAttr: N; private eBuf: N; private dnBuf: N;
  private kernel: N = null;
  private depthTex: N = null; private normalTex: N = null;
  /** 해석 카메라 (지난 해석 때): 역 VP, VP, 위치, 앞쪽 */
  private uInvVP = T.uniform(new W.Matrix4()); private uVP = T.uniform(new W.Matrix4());
  private uCamPos = T.uniform(new W.Vector3()); private uCamFwd = T.uniform(new W.Vector3(0, 0, -1));
  private uViewRot = T.uniform(new W.Matrix3());
  private uSize = T.uniform(new W.Vector2(1, 1)); private uFull = T.uniform(new W.Vector2(1, 1));
  /** 1 = 해석 결과가 있음 (첫 프레임·크기 변경 직후는 0 → 모두 대체 평가) */
  readonly uValid = T.uniform(0);
  /** 디버그: 1 = 대체 평가 화소를 (1000, 0, 0) 으로 (관문 (d) 셈) */
  readonly uDebug = T.uniform(0);
  stats = { resolves: 0 };
  private m4 = new W.Matrix4();

  private cap: number;
  constructor(private field: GIField, opts: ResolveOpts = {}) {
    this.scale = opts.scale ?? 0.5;
    const [mw, mh] = opts.maxFull ?? [2560, 1440];
    this.cap = Math.ceil(mw * this.scale) * Math.ceil(mh * this.scale);
    this.eAttr = new W.StorageBufferAttribute(new Uint32Array(this.cap), 1); this.dnAttr = new W.StorageBufferAttribute(new Uint32Array(this.cap), 1);
    this.eBuf = T.storage(this.eAttr, 'uint', this.cap); this.dnBuf = T.storage(this.dnAttr, 'uint', this.cap);
  }

  /** render-core 가 장면 패스 MRT 의 깊이·법선 텍스처를 줌 (INTERFACE §2) */
  /** halfRes = 깊이·법선이 이미 해석 해상도 (render-core 가 가장 가까운 깊이로 줄여 줌, 합의안) — 아니면 전체 해상도에서 묶음 가운데 텍셀 */
  private inHalf = false;
  private pbrTex: N = null;
  /** pbr: MRT pbr 텍스처 (b = materialId / 255, INTERFACE A) — 주면 해석에서 뺄 id (유리·물·MToon…)의 화소를 '없음'으로 둠 */
  setInputs(depth: N, normal: N, o: { halfRes?: boolean; pbr?: N } = {}) { this.depthTex = depth; this.normalTex = normal; this.inHalf = !!o.halfRes; this.pbrTex = o.pbr ?? null; this.kernel = null; }

  /** 장면 패스 크기 (전체 해상도): uniform 만 바꿈 (버퍼는 용량 고정 — 재질·커널을 다시 짓지 않음) */
  setSize(fullW: number, fullH: number) {
    let w = Math.max(1, Math.round(fullW * this.scale)), h = Math.max(1, Math.round(fullH * this.scale));
    if (w * h > this.cap) { const k = Math.sqrt(this.cap / (w * h)); w = Math.floor(w * k); h = Math.floor(h * k); }
    if (w === this.w && h === this.h && fullW === this.fullW && fullH === this.fullH) return;
    this.w = w; this.h = h; this.fullW = fullW; this.fullH = fullH;
    this.uSize.value.set(w, h); this.uFull.value.set(fullW, fullH);
    this.uValid.value = 0;
  }

  private make() {
    const { Fn, If, uint, int, float, vec2, vec3, vec4, ivec2, instanceIndex, textureLoad, dot, normalize } = T;
    const f = this.field, step = this.inHalf ? 1 : Math.round(1 / this.scale);
    return Fn(() => {
      const i = instanceIndex.toConst();
      const wU = uint(this.uSize.x), hU = uint(this.uSize.y);
      If(i.lessThan(wU.mul(hU)), () => {
        const ix = int(i.mod(wU)), iy = int(i.div(wU));
        // 대표 전체 해상도 텍셀: 묶음 가운데
        const inW = this.inHalf ? this.uSize : this.uFull;
        const fx = T.min(ix.mul(step).add(step >> 1), int(inW.x).sub(1)), fy = T.min(iy.mul(step).add(step >> 1), int(inW.y).sub(1));
        const d = textureLoad(this.depthTex, ivec2(fx, fy), int(0)).x.toConst();
        const outE = uint(0).toVar(), outDN = uint(0xffff).toVar();   // 하늘: 깊이 f16 최대 꼴 (재질이 안 맞음 → 대체)
        let use = d.lessThan(0.99999);
        if (this.pbrTex) {
          const id = T.uint(T.floor(textureLoad(this.pbrTex, ivec2(fx, fy), int(0)).z.mul(255).add(0.5)));
          for (const x of RESOLVE_EXCLUDE) use = use.and(id.notEqual(T.uint(x)));
        }
        If(use, () => {
          const uv = vec2(float(fx).add(0.5), float(fy).add(0.5)).div(inW);
          const ndc = vec4(uv.x.mul(2).sub(1), float(1).sub(uv.y.mul(2)), d, 1);
          const wp4 = this.uInvVP.mul(ndc).toConst();
          const p = wp4.xyz.div(wp4.w).toConst();
          const nv = decodeViewNormal(textureLoad(this.normalTex, ivec2(fx, fy), int(0)).xy);
          const n = normalize(this.uViewRot.mul(nv)).toConst();
          let E = f.skyIrradiance(p, n);
          if (f.probes) E = E.add(f.probes.irradiance(p, n, normalize(this.uCamPos.sub(p))).mul(f.enabled));
          outE.assign(packRGB9E5(E));
          outDN.assign(packDepthNormal(dot(p.sub(this.uCamPos), this.uCamFwd), n));
        });
        this.eBuf.element(i).assign(outE); this.dnBuf.element(i).assign(outDN);
        void vec3;
      });
    })().compute(this.cap).setName('GI.Resolve');
  }

  /** 장면 패스(L1–L7) 또는 사전 패스(L0) 뒤: 그 MRT 를 그린 카메라로 해석 (INTERFACE §3) */
  render(renderer: N, camera: N, sceneState?: { projectionMatrix: N; matrixWorldInverse: N }) {
    if (!this.depthTex || !this.normalTex || !this.w) return;
    camera.updateMatrixWorld();
    // 장면 패스 시점 스냅숏 (TRAA 흔들림이 걸린 투영) — 없으면 카메라 그대로 (INTERFACE B)
    const proj = sceneState?.projectionMatrix ?? camera.projectionMatrix, view = sceneState?.matrixWorldInverse ?? camera.matrixWorldInverse;
    this.m4.multiplyMatrices(proj, view);
    this.uVP.value.copy(this.m4);
    this.uInvVP.value.copy(this.m4).invert();
    const camW = new W.Matrix4().copy(view).invert();
    this.uCamPos.value.setFromMatrixPosition(camW);
    this.uCamFwd.value.set(0, 0, -1).transformDirection(camW);
    this.uViewRot.value.setFromMatrix4(camW);
    this.kernel ??= this.make();
    renderer.compute(this.kernel);
    this.uValid.value = 1; this.stats.resolves++;
  }

  /** 재질 쪽 (GILightNode): 해석 결과를 양방향 가중으로 읽음. 안 되면 fallback() (조각별, C0 8 탭 뺀 판) */
  readNode(p: N, n: N, fallback: () => N, cheap?: () => N): N {
    const { Fn, float, vec2, vec3, vec4, int, If, floor, clamp, abs, dot, max, pow, select } = T;
    return Fn(() => {
      const wI = int(this.uSize.x), hI = int(this.uSize.y);
      const E = vec3(0).toVar(), ws = float(0).toVar();
      If(this.uValid.greaterThan(0.5), () => {
        const clip = this.uVP.mul(vec4(p, 1)).toConst();
        const ok = clip.w.greaterThan(1e-4);
        const uv = vec2(clip.x.div(clip.w).mul(0.5).add(0.5), float(0.5).sub(clip.y.div(clip.w).mul(0.5))).toConst();
        const g = uv.mul(this.uSize).sub(0.5).toConst(), b = floor(g).toConst(), fr = g.sub(b).toConst();
        const dCur = dot(p.sub(this.uCamPos), this.uCamFwd).toConst();
        const tol = dCur.mul(0.02).add(0.05).toConst();
        If(ok.and(uv.x.greaterThan(0)).and(uv.x.lessThan(1)).and(uv.y.greaterThan(0)).and(uv.y.lessThan(1)), () => {
          for (let k = 0; k < 4; k++) {
            const ox = k & 1, oy = k >> 1;
            const x = clamp(int(b.x).add(ox), int(0), wI.sub(1)), y = clamp(int(b.y).add(oy), int(0), hI.sub(1));
            const idx = y.mul(wI).add(x);
            const dn = unpackDepthNormal(this.dnBuf.element(idx)).toConst();
            const bil = (ox ? fr.x : float(1).sub(fr.x)).mul(oy ? fr.y : float(1).sub(fr.y));
            const wd = clamp(float(1).sub(abs(dn.w.sub(dCur)).div(tol)), 0, 1);
            const wn = pow(max(dot(dn.xyz, n), 0), 8);
            const wk = bil.mul(wd).mul(wn).toConst();
            E.addAssign(unpackRGB9E5(this.eBuf.element(idx)).mul(wk)); ws.addAssign(wk);
          }
        });
      });
      const out = vec3(0).toVar();
      // 이중선형 무게 합의 20 % 넘게 맞는 이웃이 있으면 해석 값, 아니면 대체 평가
      If(ws.greaterThan(0.2), () => { out.assign(E.div(ws)); }).ElseIf(this.uValid.lessThan(0.5).and(T.bool(!!cheap)), () => {
        out.assign(cheap ? cheap() : vec3(0));   // 끊김 프레임: 값싼 대체
      }).Else(() => {
        out.assign(select(this.uDebug.greaterThan(0.5), vec3(1000, 0, 0), fallback()));
      });
      If(this.uDebug.greaterThan(0.5).and(ws.greaterThan(0.2)), () => { out.assign(vec3(0)); });
      return out;
    })();
  }

  /** 카메라 끊김 (순간이동·시점 전환, render-core 가 감지해 부름): 다음 해석 전까지 읽기는 값싼 대체 (E_sky 빠른 판만, DDGI 없음) — 화면 전체 정밀 대체로 비용이 튀지 않게 (INTERFACE C) */
  invalidate() { this.uValid.value = 0; }
  bytes() { return this.eAttr.array.byteLength + this.dnAttr.array.byteLength; }
  dispose() { this.kernel?.dispose?.(); this.kernel = null; this.uValid.value = 0; }
}
