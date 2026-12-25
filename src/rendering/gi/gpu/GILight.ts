// GILight + GILightNode (SPEC §6.7): 장면에 하나. 모든 NodeMaterial 의 irradiance 에 E_sky (+ P4 E_bounce) 를 더함 (LightProbeNode 방식)
//  E_sky(n) = 하늘 SH 조도(n) × clamp((fv + ε)/(fo + ε)) — fv = 이 법선 쪽 코사인 가중 하늘 보임 (k0 + k1·n), fo = 탁 트인 곳 값 (0.5 + 0.5 n.y)
//   (양재 굽기 inject.ts 의 prSkyR 과 같은 식, 2026-12-10 A/B 합격). 세기 배율 없음 (INV-7). AO 는 재질 쪽 builtinAOContext 가 간접에만 곱함 (INV-2)
//  · 캐스케이드: 창 안(가장자리 2 칸 여유)인 가장 고운 것, 가장자리 4 칸에서 다음 것과 섞음. uvw = 세계/(cell·dims), 반복 샘플러 = 토로이달
//  · 창 밖(아주 먼 곳): 비 1 (탁 트임으로 봄)
import { W, T, type N } from './tsl';
import type { VoxelGPU } from './VoxelGPU';
import { cubeVis, cubeRatio } from './svfCube';

export class GIField {
  /** 하늘 복사휘도 SH L2 (9 × vec3, three getShIrradianceAt 기저) — EnvironmentSync(P2)가 시간·날씨마다 채움. 지평선 위만 */
  readonly skySH: N;
  /** 디버그 보기 (0 끔, 1 skyVisibility fv, 2 비율, 3 캐스케이드) — uniform (INV-4) */
  readonly debug: N;
  /** 꺼짐(0)·켬(1) — uniform */
  readonly enabled: N;
  /** DDGI (P4) — 붙으면 E_bounce 를 더함 */
  probes: { irradiance(p: N, n: N, v?: N | null): N } | null = null;
  /** 화면 공간 해석 (SPEC §6.7): 있으면 불투명 재질은 해석 결과를 읽고, 투명·전방 전용(userData.giForward)·MToon 은 조각별 */
  resolve: { readNode(p: N, n: N, fallback: () => N, cheap?: () => N): N } | null = null;
  constructor(readonly gpu: VoxelGPU) {
    this.skySH = T.uniformArray(Array.from({ length: 9 }, () => new W.Vector3()), 'vec3');
    this.debug = T.uniform(0);
    this.enabled = T.uniform(1);
  }
  setSkySH(sh: ArrayLike<number>) { for (let k = 0; k < 9; k++) (this.skySH.array[k] as { set(x: number, y: number, z: number): void }).set(sh[k * 3], sh[k * 3 + 1], sh[k * 3 + 2]); }

  /** SVF 표본 (앰비언트 큐브, SPEC §6.5): [A = (+x, −x, +y, +z), B = (−z, k0, 0, 0)] — 캐스케이드 섞기, C0 는 불투명도 무게 3선형 */
  sampleSVF(p: N, fast = false): [N, N] {
    const { float, vec4, int, If, clamp, min, texture3D } = T;
    const gpu = this.gpu, C = gpu.C, [dx, dy, dz] = gpu.dims;
    const accA = vec4(0).toVar(), accB = vec4(0).toVar(), remain = float(1).toVar();
    for (let c = 0; c < C; c++) {
      const cell = gpu.winMin.element(int(c)).w, lo = gpu.winMin.element(int(c)).xyz;
      const rel = p.sub(lo).div(cell).toConst();
      // 가장자리까지 칸 수 (작은 쪽)
      const edge = min(min(min(rel.x, rel.y), rel.z), min(min(float(dx).sub(rel.x), float(dy).sub(rel.y)), float(dz).sub(rel.z))).toConst();
      const w = clamp(edge.sub(2).div(4), 0, 1).mul(remain).toConst();
      If(w.greaterThan(0), () => {
        if (c === 0 && !fast) {
          // 가장 고운 캐스케이드: 불투명도 무게 3선형 (단단한 칸의 SVF 는 거의 안 씀). 얇은 벽 두 장이 만나는 모서리 칸은 법선이 대각이라
          //  바깥에서 잰 SVF 를 가짐 → 일반 3선형이 방 안으로 끌어옴 (닫힌 상자 모서리 p99 11.6 %, 2026-12-14). 8 텍셀 × 3 읽기
          const g = p.div(cell).sub(0.5).toConst(), b = T.floor(g).toConst(), f = g.sub(b).toConst();
          const D = T.vec3(dx, dy, dz);
          const sA = vec4(0).toVar(), sB = vec4(0).toVar(), ws = float(0).toVar();
          for (let k = 0; k < 8; k++) {
            const o = T.vec3(k & 1, (k >> 1) & 1, (k >> 2) & 1);
            const iv = b.add(o);
            const tx = T.ivec3(iv.sub(T.floor(iv.div(D)).mul(D)));
            const tri = (k & 1 ? f.x : float(1).sub(f.x)).mul(k & 2 ? f.y : float(1).sub(f.y)).mul(k & 4 ? f.z : float(1).sub(f.z));
            const al = T.texture3DLoad(gpu.albedo[0], tx, int(0)).a;
            const wk = tri.mul(T.select(al.lessThan(0.5), float(1), float(0.001))).toConst();
            sA.addAssign(T.texture3DLoad(gpu.svf[0], tx, int(0)).mul(wk)); sB.addAssign(T.texture3DLoad(gpu.svf2[0], tx, int(0)).mul(wk)); ws.addAssign(wk);
          }
          accA.addAssign(sA.div(ws.max(1e-6)).mul(w)); accB.addAssign(sB.div(ws.max(1e-6)).mul(w));
        } else {
          const uvw = p.div(cell.mul(T.vec3(dx, dy, dz)));
          accA.addAssign(texture3D(gpu.svf[c], uvw).mul(w)); accB.addAssign(texture3D(gpu.svf2[c], uvw).mul(w));
        }
        remain.subAssign(w);
      });
    }
    // 어느 창에도 덜 든 몫은 탁 트임
    accA.addAssign(vec4(0.5, 0.5, 1, 0.5).mul(remain)); accB.addAssign(vec4(0.5, 0.5, 4 / (3 * Math.PI), 0).mul(remain));
    return [accA, accB];
  }
  /** E_sky (조도, 선형) — 재질 셰이더 안에서 */
  /** fast = 대체 평가 (C0 불투명도 무게 8 탭 뺌, SPEC §6.7) */
  skyIrradiance(p: N, n: N, fast = false): N {
    const { Fn, float, vec3, clamp, dot, min, max, getShIrradianceAt } = T;
    return Fn(() => {
      const cellN = this.gpu.winMin.element(T.int(0)).w;
      const q = p.add(n.mul(cellN.mul(0.6))).toConst();
      const sm = this.sampleSVF(q, fast);
      const A = sm[0].toVar(), B = sm[1].toVar();
      // 벽·천장: 바로 위 칸이 덮개면 3선형이 하늘을 끌어옴 → 조금 아래 표본과 축마다 작은 쪽 (굽기와 같은 뜻)
      T.If(n.y.lessThan(0.5), () => {
        const s2 = this.sampleSVF(q.sub(vec3(0, cellN.mul(0.7), 0)), fast);
        A.assign(min(A, s2[0])); B.assign(min(B, s2[1]));
      });
      // 축별 하늘 조도 × 축별 보임 비 (SPEC §6.5): E = E_open(n) · Σ n_i² r_i E_i / Σ n_i² E_i, r_i = C_i / C_open_i (−y 는 0), E_i = 탁 트인 축 조도.
      //  탁 트임 → E_open(n) 그대로 (큐브 보간 자체의 탁 트임 오차가 안 들어감), 고른 하늘이면 Σ n²C / Σ n²C_open
      const sh = this.skySH;
      const Ex = getShIrradianceAt(vec3(1, 0, 0), sh), Enx = getShIrradianceAt(vec3(-1, 0, 0), sh), Ey = getShIrradianceAt(vec3(0, 1, 0), sh);
      const Ez = getShIrradianceAt(vec3(0, 0, 1), sh), Enz = getShIrradianceAt(vec3(0, 0, -1), sh), Eny = getShIrradianceAt(vec3(0, -1, 0), sh).max(vec3(0));
      const nn = n.mul(n).toConst();
      const sx = n.x.greaterThanEqual(0), sz = n.z.greaterThanEqual(0), sy = n.y.greaterThanEqual(0);
      const rX = T.select(sx, A.x, A.y).div(0.5), rZ = T.select(sz, A.w, B.x).div(0.5), rY = T.select(sy, A.z, float(0));
      const eX = T.select(sx, Ex, Enx), eZ = T.select(sz, Ez, Enz), eY = T.select(sy, Ey, Eny);
      const num = eX.mul(nn.x.mul(clamp(rX, 0, 1))).add(eY.mul(nn.y.mul(clamp(rY, 0, 1)))).add(eZ.mul(nn.z.mul(clamp(rZ, 0, 1))));
      const den = eX.mul(nn.x).add(eY.mul(nn.y)).add(eZ.mul(nn.z));
      const vis = T.select(den.greaterThan(vec3(1e-5)), clamp(num.div(den.max(vec3(1e-5))), 0, 1), vec3(0)).toConst();
      const ratio = cubeRatio(A, B, n).toConst();   // 고른 하늘 무게 비 (S·디버그용)
      const fv = cubeVis(A, B, n);
      // S 가 쓰는 L1 값: k0 = B.y, k1.y = C_+y / 2
      const s = T.vec4(B.y, 0, A.z.mul(0.5), 0).toConst();
      void dot;
      // 원뿔 보정 (하늘 모양, CPU 기준 = sky/skySH.ts coneSkyScale): 하늘을 높이각만의 L(θ) = a + b·cosθ 로 보고 (SH 0·1 차 모멘트에서 정확히, 울림 없음)
      //  보이는 하늘 = 굽은 법선(k1 방향) 둘레 원뿔, 보이는 코사인 몫 1 − c² = ratio → S = 원뿔 안 평균 / 반구 평균.
      //  '고른 하늘' 가정의 비만 쓰면 천정이 밝은 흐린 하늘에서 협곡 바닥을 24 % 낮게 봤음 (하네스 vs Cycles b0). 고른 하늘·탁 트임은 S = 1 (INV-7)
      const by = float(1);   // 천정 원뿔 (아래 wz 가 천정 쪽일 때만 켬)
      // 위를 보는 쪽 보정은 위 축 보임 몫(C_+y, 정확)으로
      const rUpS = clamp(A.z, 0, 1).toConst();
      const c = T.sqrt(clamp(float(1).sub(rUpS), 0, 0.98)).toConst();
      const g = float(1).sub(c.mul(c).mul(c)).div(float(1).sub(c.mul(c)).max(0.02));
      const M0 = this.skySH.element(T.int(0)).div(0.282095 * 2 * Math.PI), M1 = this.skySH.element(T.int(1)).div(0.488603 * 2 * Math.PI);
      const bb = M1.sub(M0.mul(0.5)).mul(12).mul(by), aa = M0.sub(bb.mul(0.5));
      const hemi = aa.add(bb.mul(2 / 3)), cone = aa.add(bb.mul(2 / 3).mul(g));
      // 보이는 하늘이 천정 쪽일 때만 (보이는 방향의 평균 높이 m = k1y / 2k0 가 높을 때): 고가 밑처럼 지평선 띠만 보이는 곳은 원뿔 꼴이 아니라
      //  이 식이 거꾸로 너무 밝게/어둡게 함 (하네스: 고가 밑 +48 %) → 거기서는 1
      const m = s.z.div(s.x.mul(2).max(1e-3));
      const wz = T.smoothstep(0.6, 0.85, m);
      // 지평선 띠 (고가 밑 등, m 낮음): 보이는 방향 평균 높이로 L = a + b·m_eff (m_eff = m + ratio/6: 탁 트임에서 2/3 → S = 1). CIE 지평선이 어두워 S < 1
      //  (하네스: 고가 밑 +29 % → 이 항). 천정 원뿔 쪽과 m 으로 섞음
      const meff = clamp(m.add(rUpS.div(6)), 0, 1);
      const low = clamp(aa.add(bb.mul(meff)).div(hemi.max(vec3(1e-5))), 0.4, 1.2);
      const high = clamp(cone.div(hemi.max(vec3(1e-5))), 0.5, 2);
      const Sup = T.mix(vec3(1), T.select(hemi.greaterThan(vec3(1e-5)), T.mix(low, high, wz), vec3(1)), T.step(0.002, s.x));
      // 옆을 보는 면 (벽): 그 면이 보는 하늘의 평균 높이 m_side (B.z) 로 L = a + b·m 의 비 — 탁 트인 벽은 4/(3π) 라 S = 1, 협곡 벽은 천정 쪽만 보여 S > 1.
      //  (2026-12-14 큐브 뒤: 보임 몫이 정확해지자 흐린 하늘에서 협곡 벽이 19 % 어두움 — L1 의 보임 과대가 메우던 몫)
      const Sside = T.select(hemi.greaterThan(vec3(1e-5)), clamp(aa.add(bb.mul(B.z)).div(aa.add(bb.mul(4 / (3 * Math.PI))).max(vec3(1e-5))), 0.5, 2), vec3(1));
      const S = T.mix(Sside, Sup, clamp(n.y, 0, 1).mul(clamp(n.y, 0, 1))).toConst();
      const E = getShIrradianceAt(n, this.skySH).mul(vis).mul(S).mul(this.enabled).toVar();
      // 디버그 보기 (uniform, 재컴파일 없음): 1 큐브 보간 하늘 보임, 2 탁 트임 대비 비, 3 k0 (위로 빠짐 비율 ×2)
      T.If(this.debug.equal(1), () => { E.assign(vec3(fv)); });
      T.If(this.debug.equal(2), () => { E.assign(vec3(ratio)); });
      T.If(this.debug.equal(3), () => { E.assign(vec3(s.x.mul(2))); });
      return E;
    })();
  }
}

/** 장면에 하나 두는 빛 */
export class GILight extends (W.Light as { new (): { [k: string]: unknown } }) {
  field: GIField;
  isGILight = true;
  constructor(field: GIField) { super(); this.field = field; }
}

class GILightNode extends (W.AnalyticLightNode as { new (light?: unknown): { [k: string]: N } }) {
  static get type() { return 'GILightNode'; }
  setup(builder: N) {
    const light = (this as N).light as GILight;
    const f = light.field;
    const per = (fast: boolean) => {
      let E = f.skyIrradiance(T.positionWorld, T.normalWorld, fast);
      if (f.probes) {
        const v = T.normalize(T.cameraPosition.sub(T.positionWorld));
        E = E.add(f.probes.irradiance(T.positionWorld, T.normalWorld, v).mul(f.enabled));
      }
      return E;
    };
    const mat = builder.material as N;
    const forward = !!(mat?.transparent || mat?.userData?.giForward || mat?.isMToonMaterial || mat?.userData?.mtoon);
    // 해석이 있으면: 불투명은 해석 결과(양방향 가중), 안 맞는 화소만 대체 평가 (C0 8 탭 뺌). 투명·전방 전용은 조각별 (정밀판)
    const E = f.resolve && !forward ? f.resolve.readNode(T.positionWorld, T.normalWorld, () => per(true), () => f.skyIrradiance(T.positionWorld, T.normalWorld, true)) : per(false);
    builder.context.irradiance.addAssign(E);
  }
}

let registered = false;
/** r187: Light.registerNode. r180: renderer.library.addLight */
export function registerGILight(renderer?: N) {
  if (registered) return;
  const L = GILight as unknown as { registerNode?: (c: unknown) => void };
  if (typeof (W.Light as N).registerNode === 'function' && L.registerNode) L.registerNode(GILightNode);
  else if (renderer?.library?.addLight) renderer.library.addLight(GILightNode, GILight);
  registered = true;
}
