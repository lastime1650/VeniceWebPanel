// Hillaire 2020 ("A Scalable and Production Ready Sky and Atmosphere Rendering Technique") 컴퓨트 LUT 4종 (SPEC §7.1)
//  투과 256×64 · 다중 산란 32×32 · 하늘 보기 192×108 · 대기 원근 32×32×32. 길이 단위 km, 산란 계수 km⁻¹.
//  상수 (SPEC §7.1): 행성 R_e 6360, 대기 상단 6460. Rayleigh β (5.802, 13.558, 33.100)e-3 /km, H 8 km.
//   Mie 산란 3.996e-3 · 흡수 0.444e-3 (소멸 4.44e-3) /km, H 1.2 km, g 0.8. 오존 흡수 (0.650, 1.881, 0.085)e-3 /km, 25 km 중심 ±15 km 삼각.
//  서울 연무: 날씨 프리셋마다 Mie 배율·H_M·지면 연무층(밀도·높이) — 사진 원경 대비·하늘 휘도에 맞춘 값은 SPEC §17 에 근거와 함께 (P2).
//  모든 손잡이는 uniform (INV-4). 갱신: 투과·다중 산란은 매개변수가 바뀔 때만, 하늘 보기는 해 고도가 0.05° 넘게 바뀔 때, 대기 원근은 카메라가 움직일 때.
//  출력 휘도 단위: 해 조도 1 기준 (곱하기는 SunShadowRig / EnvironmentSync 가 해 세기로).
import * as THREE from 'three/webgpu';
import {
  Fn, vec2, vec3, vec4, float, int, uint, uvec2, uvec3, uniform, instanceIndex, textureStore, texture, texture3D, Loop, If, Break, select,
  sqrt, max, min, exp, clamp, dot, normalize, length, mix, abs, cos, sin, acos, atan, PI, pow, cross,
} from 'three/tsl';
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
import { registry } from '../core/ResourceRegistry';

type N = Node;
export const RG = 6360, RA = 6460;
export const TRANS_W = 256, TRANS_H = 64, MS_N = 32, SKY_W = 192, SKY_H = 108, AP_N = 32;
/** 대기 원근 깊이 범위 (km): 서울 시가 원경 (북한산·관악산 ~15 km) */
export const AP_MAX_KM = 32;

export interface HazeParams { mieScale: number; mieHeight: number; hazeDensity: number; hazeHeight: number; groundAlbedo: number }
/** 기본 = 표준 대기 (Hillaire). 서울 날씨 프리셋은 P2 맞춤에서 */
export const STANDARD: HazeParams = { mieScale: 1, mieHeight: 1.2, hazeDensity: 0, hazeHeight: 0.6, groundAlbedo: 0.3 };

export class AtmosphereLUT {
  readonly transmittance = registry.track('atmosphere', 'storageTexture', lutTex(TRANS_W, TRANS_H));
  readonly multiScatter = registry.track('atmosphere', 'storageTexture', lutTex(MS_N, MS_N));
  readonly skyView = registry.track('atmosphere', 'storageTexture', lutTex(SKY_W, SKY_H));
  readonly aerial: THREE.Storage3DTexture;
  /** 해 방향 (월드, y 위, 정규화) */
  readonly uSun = uniform(new THREE.Vector3(0, 1, 0));
  /** 카메라 높이 (km, 행성 중심에서 = RG + 고도) */
  readonly uCamR = uniform(RG + 0.05);
  readonly uMieScale = uniform(1);
  readonly uMieH = uniform(1.2);
  readonly uHaze = uniform(0);
  readonly uHazeH = uniform(0.6);
  readonly uAlbedo = uniform(0.3);
  /** 대기 원근용 카메라 (월드 → 뷰 역행렬, 투영 역행렬) */
  readonly uCamWorld = uniform(new THREE.Matrix4());
  readonly uProjInv = uniform(new THREE.Matrix4());
  private cTrans: N; private cMs: N; private cSky: N; private cAp: N;
  private dirty = { params: true, sun: true };
  private lastSunElev = 999; private lastParams = '';

  constructor() {
    const a = new THREE.Storage3DTexture(AP_N, AP_N, AP_N);
    a.type = THREE.HalfFloatType; a.format = THREE.RGBAFormat; a.minFilter = a.magFilter = THREE.LinearFilter; a.wrapS = a.wrapT = a.wrapR = THREE.ClampToEdgeWrapping;
    this.aerial = registry.track('atmosphere', 'storageTexture', a);
    const tTex = texture(this.transmittance), msTex = texture(this.multiScatter);

    // ── 매질 (고도 h km 에서): Rayleigh·Mie(+서울 연무층) 산란, 소멸
    const medium = (h: N) => {
      const rhoR = exp(h.negate().div(8.0));
      const rhoM = exp(h.negate().div(this.uMieH)).mul(this.uMieScale).add(exp(h.negate().div(this.uHazeH)).mul(this.uHaze));
      const rhoO = max(0.0, float(1).sub(abs(h.sub(25.0)).div(15.0)));
      const sR = vec3(5.802e-3, 13.558e-3, 33.1e-3).mul(rhoR);
      const sM = rhoM.mul(3.996e-3);
      const ext = sR.add(vec3(rhoM.mul(4.44e-3))).add(vec3(0.650e-3, 1.881e-3, 0.085e-3).mul(rhoO));
      return { sR, sM, ext };
    };
    // 광선과 구 교차: 원점 거리 r, 방향 코사인 mu → 구 반지름 R 까지 거리 (밖이면 −1)
    const rayToSphere = (r: N, mu: N, R: number) => { const d = r.mul(r).mul(mu.mul(mu).sub(1)).add(R * R); return select(d.lessThan(0), float(-1), r.negate().mul(mu).add(sqrt(max(d, 0)))); };
    const hitsGround = (r: N, mu: N) => mu.lessThan(0).and(r.mul(r).mul(mu.mul(mu).sub(1)).add(RG * RG).greaterThanEqual(0));
    // 투과 LUT 좌표 (Bruneton)
    const H = Math.sqrt(RA * RA - RG * RG);
    const transUv = (r: N, mu: N) => {
      const rho = sqrt(max(r.mul(r).sub(RG * RG), 0));
      const d = rayToSphere(r, mu, RA);
      const dmin = float(RA).sub(r), dmax = rho.add(H);
      return vec2(d.sub(dmin).div(dmax.sub(dmin)), rho.div(H));
    };
    const transAt = (r: N, mu: N) => tTex.sample(transUv(r, mu)).rgb;
    const phaseR = (c: N) => c.mul(c).add(1).mul(3 / (16 * Math.PI));
    const phaseM = (c: N) => { const g = 0.8, g2 = g * g; return float((1 - g2) / (4 * Math.PI)).div(pow(float(1 + g2).sub(c.mul(2 * g)), 1.5)); };

    // ── 1) 투과
    this.cTrans = Fn(() => {
      const i = instanceIndex, x = i.mod(TRANS_W), y = i.div(TRANS_W);
      const u = float(x).add(0.5).div(TRANS_W), v = float(y).add(0.5).div(TRANS_H);
      const rho = v.mul(H), r = sqrt(rho.mul(rho).add(RG * RG));
      const dmin = float(RA).sub(r), dmax = rho.add(H), d = dmin.add(u.mul(dmax.sub(dmin)));
      const mu = clamp(select(d.equal(0), float(1), float(H * H).sub(rho.mul(rho)).sub(d.mul(d)).div(r.mul(d).mul(2))), -1, 1);
      const tau = vec3(0).toVar(); const steps = 40, dt = d.div(steps);
      Loop(steps, ({ i: k }: { i: N }) => {
        const t = float(k).add(0.5).mul(dt);
        const h = sqrt(r.mul(r).add(t.mul(t)).add(r.mul(mu).mul(t).mul(2))).sub(RG);
        tau.addAssign(medium(h).ext.mul(dt));
      });
      textureStore(this.transmittance, uvec2(x, y), vec4(exp(tau.negate()), 1));
    })().compute(TRANS_W * TRANS_H) as unknown as N;

    // ── 2) 다중 산란 Ψms (Hillaire §5.5): 방향 64 × 걸음 20, L2 / (1 − f_ms)
    this.cMs = Fn(() => {
      const i = instanceIndex, x = i.mod(MS_N), y = i.div(MS_N);
      const muS = float(x).add(0.5).div(MS_N).mul(2).sub(1);
      const r = float(RG + 0.01).add(float(y).add(0.5).div(MS_N).mul(RA - RG - 0.02));
      const sun = vec3(sqrt(max(float(1).sub(muS.mul(muS)), 0)), muS, 0);
      const L2 = vec3(0).toVar(), fms = vec3(0).toVar();
      Loop(64, ({ i: k }: { i: N }) => {
        const a = float(k.mod(8)).add(0.5).div(8), b = float(k.div(8)).add(0.5).div(8);
        const th = acos(float(1).sub(b.mul(2))), ph = a.mul(2 * Math.PI);
        const dir = vec3(sin(th).mul(cos(ph)), cos(th), sin(th).mul(sin(ph)));
        const mu = dir.y;
        const ground = hitsGround(r, mu);
        const tMax = select(ground, rayToSphere(r, mu, RG).max(0), rayToSphere(r, mu, RA).max(0));
        const dt = tMax.div(20);
        const T = vec3(1).toVar(), Ls = vec3(0).toVar(), F = vec3(0).toVar();
        Loop(20, ({ i: s }: { i: N }) => {
          const t = float(s).add(0.5).mul(dt);
          const p = vec3(0, r, 0).add(dir.mul(t)), rp = length(p), h = rp.sub(RG);
          const md = medium(h);
          const sig = md.sR.add(vec3(md.sM));
          const stepT = exp(md.ext.negate().mul(dt));
          const muSp = dot(p.div(rp), sun);
          const sunT = transAt(rp, muSp);
          const shadow = select(hitsGround(rp, muSp), float(0), float(1));
          const S = sig.mul(1 / (4 * Math.PI)).mul(sunT).mul(shadow);   // 등방 위상 (Hillaire 근사)
          const intg = (v: N) => v.sub(v.mul(stepT)).div(max(md.ext, vec3(1e-6)));
          Ls.addAssign(T.mul(intg(S)));
          F.addAssign(T.mul(intg(sig)));
          T.mulAssign(stepT);
        });
        // 땅 반사 (램버트)
        If(ground, () => {
          const pg = vec3(0, r, 0).add(dir.mul(tMax)), ng = normalize(pg);
          const muG = dot(ng, sun);
          Ls.addAssign(T.mul(transAt(float(RG), muG)).mul(max(muG, 0)).mul(this.uAlbedo.div(Math.PI)));
        });
        L2.addAssign(Ls.div(64)); fms.addAssign(F.div(64));
      });
      textureStore(this.multiScatter, uvec2(x, y), vec4(L2.div(max(vec3(1).sub(fms), vec3(1e-4))), 1));
    })().compute(MS_N * MS_N) as unknown as N;

    // 하늘 산란 적분 (하늘 보기·대기 원근 공용): 위치 r(높이)·방향 dir 에서 거리 tMax 까지 → [산란광 rgb, 투과 평균]
    const ms = (r: N, muS: N) => msTex.sample(vec2(muS.mul(0.5).add(0.5), r.sub(RG).div(RA - RG))).rgb;
    const integrate = (r: N, dir: N, tMax: N, steps: number) => {
      const sun = this.uSun;
      const cosT = dot(dir, sun);
      const pR = phaseR(cosT), pM = phaseM(cosT);
      const dt = tMax.div(steps);
      const T = vec3(1).toVar(), L = vec3(0).toVar();
      Loop(steps, ({ i: s }: { i: N }) => {
        const t = float(s).add(0.5).mul(dt);
        const p = vec3(0, r, 0).add(dir.mul(t)), rp = length(p), h = rp.sub(RG);
        const md = medium(h);
        const stepT = exp(md.ext.negate().mul(dt));
        const muSp = dot(p.div(rp), sun);
        const shadow = select(hitsGround(rp, muSp), float(0), float(1));
        const sunT = transAt(rp, muSp).mul(shadow);
        const S = md.sR.mul(pR).add(vec3(md.sM.mul(pM))).mul(sunT).add(md.sR.add(vec3(md.sM)).mul(ms(rp, muSp)));
        L.addAssign(T.mul(S.sub(S.mul(stepT)).div(max(md.ext, vec3(1e-6)))));
        T.mulAssign(stepT);
      });
      return { L, T };
    };

    // ── 3) 하늘 보기 (위도 비선형: 지평선 가까이 촘촘)
    this.cSky = Fn(() => {
      const i = instanceIndex, x = i.mod(SKY_W), y = i.div(SKY_W);
      const u = float(x).add(0.5).div(SKY_W), v = float(y).add(0.5).div(SKY_H);
      const r = this.uCamR;
      const horizon = acos(clamp(sqrt(r.mul(r).sub(RG * RG)).div(r), -1, 1)).negate().add(Math.PI / 2);   // 지평선 아래 각
      const vc = v.mul(2).sub(1);
      const lat = select(vc.lessThan(0), vc.mul(vc).negate(), vc.mul(vc)).mul(Math.PI / 2).sub(horizon);   // 위도 (지평선 기준 제곱 매핑)
      const lon = u.mul(2 * Math.PI);
      // 해 방위 기준 좌표: lon 0 = 해 쪽
      const sunAz = atan(this.uSun.z, this.uSun.x);
      const az = lon.add(sunAz);
      const dir = vec3(cos(lat).mul(cos(az)), sin(lat), cos(lat).mul(sin(az)));
      const ground = hitsGround(r, dir.y);
      const tMax = select(ground, rayToSphere(r, dir.y, RG).max(0), rayToSphere(r, dir.y, RA).max(0));
      const res = integrate(r, dir, tMax, 30);
      textureStore(this.skyView, uvec2(x, y), vec4(res.L, 1));
    })().compute(SKY_W * SKY_H) as unknown as N;

    // ── 4) 대기 원근 (froxel 32³, 깊이 제곱 분포 0..AP_MAX_KM): rgb = 산란광, a = 평균 투과
    this.cAp = Fn(() => {
      const i = instanceIndex, x = i.mod(AP_N), y = i.div(AP_N).mod(AP_N), z = i.div(AP_N * AP_N);
      const ndc = vec2(float(x).add(0.5).div(AP_N), float(y).add(0.5).div(AP_N)).mul(2).sub(1);
      const vp = this.uProjInv.mul(vec4(ndc, 1, 1)); const vdir = normalize(vp.xyz.div(vp.w));
      const dir = normalize(this.uCamWorld.mul(vec4(vdir, 0)).xyz);
      const sl = float(z).add(0.5).div(AP_N);
      const dist = sl.mul(sl).mul(AP_MAX_KM);
      const res = integrate(this.uCamR, dir, dist, 12);
      const tAvg = dot(res.T, vec3(1 / 3));
      textureStore(this.aerial, uvec3(x, y, z), vec4(res.L, tAvg));
    })().compute(AP_N * AP_N * AP_N) as unknown as N;
  }

  setHaze(p: HazeParams) {
    const key = JSON.stringify(p); if (key === this.lastParams) return; this.lastParams = key;
    this.uMieScale.value = p.mieScale; this.uMieH.value = p.mieHeight; this.uHaze.value = p.hazeDensity; this.uHazeH.value = p.hazeHeight; this.uAlbedo.value = p.groundAlbedo;
    this.dirty.params = true;
  }
  /** 해 방향 (월드 정규화 벡터). 고도가 0.05° 넘게 바뀔 때만 하늘 보기 다시 */
  setSun(dir: THREE.Vector3) {
    this.uSun.value.copy(dir).normalize();
    const e = Math.asin(THREE.MathUtils.clamp(this.uSun.value.y, -1, 1)) * 180 / Math.PI;
    if (Math.abs(e - this.lastSunElev) > 0.05) { this.lastSunElev = e; this.dirty.sun = true; }
  }
  /** 카메라 (높이 m → km, 대기 원근 행렬) */
  setCamera(cam: THREE.PerspectiveCamera, groundKm = 0.03) {
    this.uCamR.value = RG + groundKm + Math.max(0, cam.position.y) / 1000;
    this.uCamWorld.value.copy(cam.matrixWorld); this.uProjInv.value.copy(cam.projectionMatrixInverse);
  }

  /** 프레임마다 (그리기 전). 바뀐 것만 다시 계산 */
  update(r: THREE.WebGPURenderer) {
    if (this.dirty.params) { r.compute(this.cTrans as never); r.compute(this.cMs as never); this.dirty.params = false; this.dirty.sun = true; }
    if (this.dirty.sun) { r.compute(this.cSky as never); this.dirty.sun = false; }
    r.compute(this.cAp as never);
  }

  dispose() { registry.releaseOwner('atmosphere'); }
}

function lutTex(w: number, h: number) {
  const t = new THREE.StorageTexture(w, h);
  t.type = THREE.HalfFloatType; t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = false;
  return t;
}

export const _unused = [int, uint, Break, min, mix, cross, PI, texture3D];
