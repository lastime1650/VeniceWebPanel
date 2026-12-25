// 해 그림자 PCSS (SPEC §7.3: 가림 찾기 16탭 + 회전 Poisson 16탭, 해 겉보기 반지름 0.0047 rad — A/B 합격값)
//  WebGL 실사 길 inject.ts 의 PCSS 와 같은 셈을 WebGPU 그림자 노드 filterNode 로. 깊이를 그대로 읽어야 하므로 그림자 형식은 Basic (비교 표본기 아님).
//  shadowScale = (그림자 카메라 깊이 범위 m, 텍셀 하나의 m) — 매 프레임 SunShadowRig/RenderCore 가 맞춤.
import * as THREE from 'three/webgpu';
import * as TSLMod from 'three/tsl';
// TSL 은 any 로: r187 TSL 타입이 연산 사슬(.y·.mul·overload)을 못 따라감 — r180·r187 두 타입 모두 초록 (2026-12-14 관문 1차 tsc 34건)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Fn, vec2, float, texture, uniform, fract, sin, dot, cos, mat2, max, clamp, step, mix, screenCoordinate, If, Loop, int, select, array } = TSLMod as any;
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

type N = Node;
const DISK = [[-0.94201624, -0.39906216], [0.94558609, -0.76890725], [-0.094184101, -0.92938870], [0.34495938, 0.29387760], [-0.91588581, 0.45771432], [-0.81544232, -0.87912464], [-0.38277543, 0.27676845], [0.97484398, 0.75648379],
  [0.44323325, -0.97511554], [0.53742981, -0.47373420], [-0.26496911, -0.41893023], [0.79197514, 0.19090188], [-0.24188840, 0.99706507], [-0.81409955, 0.91437590], [0.19984126, 0.78641367], [0.14383161, -0.14100790]];

export class PcssFilter {
  readonly uSunSize = uniform(0.0047);
  /** (far − near, (right − left) / mapSize) */
  readonly uScale = uniform(new THREE.Vector2(200, 150 / 4096));
  /** 0 = 9칸 PCF (낮은 칸, r180 PCFSoft 와 같은 셈) */
  readonly uOn = uniform(1);
  readonly node: unknown;

  constructor() {
    const u = this;
    const disk = array(DISK.map(([x, y]) => vec2(x, y))) as unknown as { element(i: N): N };
    this.node = Fn(({ depthTexture, shadowCoord, shadow }: { depthTexture: THREE.Texture; shadowCoord: N; shadow: THREE.LightShadow }) => {
      const mapSize = vec2(shadow.mapSize.x, shadow.mapSize.y);
      const texel = vec2(1).div(mapSize);
      const depthAt = (uv: N) => texture(depthTexture, uv).x as unknown as N;
      const cmp = (uv: N, z: N) => step(z, depthAt(uv));
      const sc = shadowCoord;
      const result = float(1).toVar();
      If(u.uOn.lessThan(0.5), () => {
        // r180 PCFSoftShadowMap 9칸 이중선형 비교
        const size = mapSize, f = fract(sc.xy.mul(size).add(0.5)), uv = sc.xy.sub(f.mul(texel)), dx = texel.x, dy = texel.y, z = sc.z;
        const s = cmp(uv, z).add(cmp(uv.add(vec2(dx, 0)), z)).add(cmp(uv.add(vec2(0, dy)), z)).add(cmp(uv.add(texel), z))
          .add(mix(cmp(uv.add(vec2(dx.negate(), 0)), z), cmp(uv.add(vec2(dx.mul(2), 0)), z), f.x))
          .add(mix(cmp(uv.add(vec2(dx.negate(), dy)), z), cmp(uv.add(vec2(dx.mul(2), dy)), z), f.x))
          .add(mix(cmp(uv.add(vec2(0, dy.negate())), z), cmp(uv.add(vec2(0, dy.mul(2))), z), f.y))
          .add(mix(cmp(uv.add(vec2(dx, dy.negate())), z), cmp(uv.add(vec2(dx, dy.mul(2))), z), f.y))
          .add(mix(mix(cmp(uv.add(vec2(dx.negate(), dy.negate())), z), cmp(uv.add(vec2(dx.mul(2), dy.negate())), z), f.x),
            mix(cmp(uv.add(vec2(dx.negate(), dy.mul(2))), z), cmp(uv.add(vec2(dx.mul(2), dy.mul(2))), z), f.x), f.y));
        result.assign(s.div(9));
      }).Else(() => {
        const ang = fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(43758.5453)).mul(6.2831853);
        const rot = (mat2 as N)(cos(ang), sin(ang), sin(ang).negate(), cos(ang));
        const searchR = max(2.0, u.uSunSize.mul(20.0).div(u.uScale.y));
        const bsum = float(0).toVar(), bn = float(0).toVar();
        Loop(16, ({ i }: { i: N }) => {
          const d = depthAt(sc.xy.add(rot.mul(disk.element(i)).mul(searchR).mul(texel)));
          If(d.lessThan(sc.z), () => { bsum.addAssign(d); bn.addAssign(1); });
        });
        If(bn.greaterThan(0.5), () => {
          const dist = sc.z.sub(bsum.div(bn)).mul(u.uScale.x);
          const r = clamp(dist.mul(u.uSunSize).div(u.uScale.y), 1.0, searchR);
          const lit = float(0).toVar();
          Loop(16, ({ i }: { i: N }) => { lit.addAssign(cmp(sc.xy.add(rot.mul(disk.element(i)).mul(r).mul(texel)), sc.z)); });
          result.assign(lit.div(16));
        });
      });
      return result;
    });
  }

  /** 해 그림자 카메라에 맞춤 (프레임마다 값만) */
  sync(sun: THREE.DirectionalLight) {
    const c = sun.shadow.camera as THREE.OrthographicCamera;
    this.uScale.value.set(c.far - c.near, (c.right - c.left) / sun.shadow.mapSize.x);
  }
}

export const _x = [int, select];
