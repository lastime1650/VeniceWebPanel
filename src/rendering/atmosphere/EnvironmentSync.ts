// 환경 동기화 (SPEC §7.2, P2): 하늘 보기 LUT 가 바뀌면
//  1) 하늘 SH L2 (9계수 rgb) 를 컴퓨트로 적분 → 저장 버퍼. render-gi 의 SVF 평가(E_sky = SH × 가시성 원뿔)가 읽음
//  2) 하늘 등장방형 휘도 텍스처 (512×256, 해 원반 제외 — 해는 방향광) → scene.environment. WebGPURenderer 가 PMREM 을 만듦
//     (SPEC 의 PMREM 128/32 두 벌: 매끈한 반사는 반사 캡처(P4), 여기서는 하늘 대체 하나. 크기는 EnvironmentNode 기본)
//  해 세기 E_sun 을 곱한 휘도 단위 (장면 단위 = 해 세기 1 의 조도). 일괄 배율 없음 (INV-3).
import * as THREE from 'three/webgpu';
import { Fn, vec2, vec3, vec4, float, uniform, instanceIndex, textureStore, texture, Loop, cos, sin, sqrt, max, uvec2, storage, acos, atan, select, clamp, abs } from 'three/tsl';
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
import { registry } from '../core/ResourceRegistry';
import { SKY_W, SKY_H, RG, type AtmosphereLUT } from './AtmosphereLUT';

type N = Node;
const ENV_W = 512, ENV_H = 256;

export class EnvironmentSync {
  /** 하늘 등장방형 (선형 HDR) */
  readonly env: THREE.StorageTexture;
  /** SH L2 9계수 × rgb (+1 채움) = 9 × vec4 */
  readonly sh: THREE.StorageBufferAttribute;
  readonly uSunE = uniform(1);
  private cEnv: N; private cSh: N;
  private version = -1;

  constructor(private atm: AtmosphereLUT) {
    const t = new THREE.StorageTexture(ENV_W, ENV_H);
    t.type = THREE.HalfFloatType; t.format = THREE.RGBAFormat; t.mapping = THREE.EquirectangularReflectionMapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
    this.env = registry.track('environment', 'storageTexture', t);
    this.sh = registry.track('environment', 'storageBuffer', new THREE.StorageBufferAttribute(new Float32Array(9 * 4), 4));
    const sky = texture(atm.skyView);
    const camR = atm.uCamR, sun = atm.uSun;
    // 방향 → 하늘 보기 LUT 좌표 (AtmosphereLUT cSky 의 역): 위도 제곱 매핑, 경도는 해 방위 기준
    const skyUv = (dir: N) => {
      const horizon = acos(clamp(sqrt(camR.mul(camR).sub(RG * RG)).div(camR), -1, 1)).negate().add(Math.PI / 2);
      const lat = atan(dir.y, sqrt(dir.x.mul(dir.x).add(dir.z.mul(dir.z)))).add(horizon);
      const vc = sqrt(abs(lat).div(Math.PI / 2)).mul(select(lat.lessThan(0), float(-1), float(1)));
      const az = atan(dir.z, dir.x).sub(atan(sun.z, sun.x));
      const u = az.div(2 * Math.PI).fract();
      return vec2(u, vc.mul(0.5).add(0.5));
    };
    const skyRad = (dir: N) => sky.sample(skyUv(dir)).rgb.mul(this.uSunE);

    this.cEnv = Fn(() => {
      const i = instanceIndex, x = i.mod(ENV_W), y = i.div(ENV_W);
      const u = float(x).add(0.5).div(ENV_W), v = float(y).add(0.5).div(ENV_H);
      // three equirectUV 의 역: u = atan2(d.z, d.x)/2π + 0.5, v = asin(d.y)/π + 0.5 (위 = v 1 = 마지막 줄; WebGPU StorageTexture 는 뒤집지 않음).
      //  render-gi 가 r187 하네스에서 방향을 텍셀에 써 PMREM 으로 읽어 확인 (2026-12-14): 이전 식은 위아래 뒤집힘 + 90° 돌아감
      const phi = u.sub(0.5).mul(2 * Math.PI), th = v.sub(0.5).mul(Math.PI);
      const dir = vec3(cos(th).mul(cos(phi)), sin(th), cos(th).mul(sin(phi)));
      textureStore(this.env, uvec2(x, y), vec4(skyRad(dir), 1));
    })().compute(ENV_W * ENV_H) as unknown as N;

    // SH L2: 하늘 보기 LUT 해상도로 구 적분 (64×32 방향, 입체각 가중)
    const shBuf = storage(this.sh, 'vec4', 9);
    this.cSh = Fn(() => {
      const acc = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(() => vec3(0).toVar());
      const NA = 64, NB = 32;
      Loop(NB, ({ i: b }: { i: N }) => {
        const th = float(b).add(0.5).div(NB).mul(Math.PI);   // 극각
        const w = sin(th).mul((Math.PI / NB) * ((2 * Math.PI) / NA));
        Loop(NA, ({ i: a }: { i: N }) => {
          const ph = float(a).add(0.5).div(NA).mul(2 * Math.PI);
          const d = vec3(sin(th).mul(cos(ph)), cos(th), sin(th).mul(sin(ph)));
          const L = skyRad(d).mul(w);
          const basis = [0.282095, d.y.mul(0.488603), d.z.mul(0.488603), d.x.mul(0.488603), d.x.mul(d.y).mul(1.092548), d.y.mul(d.z).mul(1.092548), d.z.mul(d.z).mul(3).sub(1).mul(0.315392), d.x.mul(d.z).mul(1.092548), d.x.mul(d.x).sub(d.z.mul(d.z)).mul(0.546274)];
          basis.forEach((bf, k) => acc[k].addAssign(L.mul(bf as never)));
        });
      });
      acc.forEach((c, k) => shBuf.element(k).assign(vec4(c, 0)));
    })().compute(1) as unknown as N;
  }

  /** 하늘 보기가 다시 계산된 뒤 (AtmosphereLUT.update 다음): 해 세기 E_sun (장면 단위) */
  update(r: THREE.WebGPURenderer, sunE: number, version: number) {
    this.uSunE.value = sunE;
    if (version === this.version) return; this.version = version;
    r.compute(this.cEnv as never); r.compute(this.cSh as never);
    (this.env as unknown as { pmremVersion?: number }).pmremVersion = ((this.env as unknown as { pmremVersion?: number }).pmremVersion ?? 0) + 1;
  }

  dispose() { registry.releaseOwner('environment'); }
}

export const _e = [max, vec2];
