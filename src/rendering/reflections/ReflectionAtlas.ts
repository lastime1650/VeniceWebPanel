// 반사 아틀라스 (SPEC §8): 지역 반사 캡처 K 개 + 하늘 1 개를 팔면체 타일 한 장에 (재질 셰이더의 표본 텍스처 슬롯 1 개)
//  · 타일 t (0..K−1 캡처, K = 하늘): 세로로 쌓음. 타일 안 = 거칠기 단계 M 개 (0 = 거울 S×S, l ≥ 1 은 오른쪽 열 S/2^l)
//      l = 0 원점 (0, 0) / l ≥ 1 원점 (S, S·(1 − 2^(1−l))) — 밉 사슬 배치 (가로 1.5 S, 세로 S)
//  · 단계 l 의 거칠기 r_l: three PMREM 과 같은 대응 lod = (M−1)·r·(2−r) → r_l = 1 − √(1 − l/(M−1))
//  · 채우기: 원본 큐브를 three PMREMGenerator 로 GGX 미리 거른 뒤 (검증된 경로), 조각 셰이더 패스(타일 가위)가 단계마다 그 큐브를 r_l 로 읽어 팔면체로 옮김
//  · 읽기: 단계 두 개를 쌍선형으로 읽어 섞음 (팔면체 접힘 가장자리는 반 텍셀 클램프: 거울 단계에서 1 텍셀 이음매 — 남은 위험)
//  INV-5: 텍스처·커널은 생성자에서 한 번, dispose() 로 반환. 프레임 루프 안 할당 없음
import { W, T, type N } from '../gi/gpu/tsl.ts';

/** 방향 → 팔면체 [-1,1]² (y 위) */
export const octEncodeY = (d: N): N => {
  const { abs, vec2, select, float } = T;
  const l1 = abs(d.x).add(abs(d.y)).add(abs(d.z));
  const p = vec2(d.x, d.z).div(l1).toConst();
  const sg = vec2(select(p.x.greaterThanEqual(0), float(1), float(-1)), select(p.y.greaterThanEqual(0), float(1), float(-1)));
  return select(d.y.lessThan(0), float(1).sub(abs(vec2(p.y, p.x))).mul(sg), p);
};
/** 팔면체 [-1,1]² → 방향 */
export const octDecodeY = (v: N): N => {
  const { abs, vec2, vec3, select, float, normalize } = T;
  const y = float(1).sub(abs(v.x)).sub(abs(v.y)).toConst();
  const sg = vec2(select(v.x.greaterThanEqual(0), float(1), float(-1)), select(v.y.greaterThanEqual(0), float(1), float(-1)));
  const xz = select(y.lessThan(0), float(1).sub(abs(vec2(v.y, v.x))).mul(sg), v);
  return normalize(vec3(xz.x, y, xz.y));
};

export class ReflectionAtlas {
  readonly tex: N;
  readonly rt: N;
  private quad: N; private mat: N;
  /** 원본 PMREM 큐브 (캡처·하늘이 번갈아 씀) — 커널이 고정으로 묶음 */
  readonly pmremTarget: N;
  readonly M: number;
  readonly W: number;
  readonly H: number;
  private uTile: N;
  private gen: N;

  /** S: 거울 단계 한 변 (L0 256, L2 128), tiles: 캡처 K + 하늘 1 */
  constructor(renderer: N, readonly S: number, readonly tiles: number) {
    this.M = Math.max(2, Math.log2(S) - 2);   // 가장 작은 단계 8 텍셀
    this.W = S * 1.5; this.H = S * tiles;
    // 렌더 타깃 (조각 셰이더 패스로 채움: pmremTexture 는 카메라 문맥이 필요해 컴퓨트에서 못 씀 — 2026-12-14 하네스)
    this.rt = new W.RenderTarget(this.W, this.H, { type: W.HalfFloatType, depthBuffer: false, minFilter: W.LinearFilter, magFilter: W.LinearFilter, colorSpace: W.LinearSRGBColorSpace, generateMipmaps: false });
    this.rt.texture.name = 'reflection-atlas';
    this.tex = this.rt.texture;
    this.gen = new W.PMREMGenerator(renderer);
    // PMREM 크기 256 (three 최소) — 단계 수는 log2(256) − LOD_MIN
    this.pmremTarget = this.allocPmrem(256);
    this.uTile = T.uniform(0, 'int');
    this.mat = new W.NodeMaterial(); this.mat.name = 'reflection-atlas-fill';
    this.mat.fragmentNode = this.buildFill();
    this.quad = new W.QuadMesh(this.mat);
  }

  private allocPmrem(size: number): N {
    // PMREMGenerator._allocateTarget 과 같은 것 (밉 목록을 미리 채움 → PMREMNode 가 maxLod 를 읽음). 없으면 같은 모양으로 직접
    const g = this.gen;
    if (typeof g._setSize === 'function' && typeof g._allocateTarget === 'function') { g._setSize(size); return g._allocateTarget(); }
    const rt = new W.CubeRenderTarget(size, { type: W.HalfFloatType, generateMipmaps: false, depthBuffer: false, minFilter: W.LinearMipmapLinearFilter, colorSpace: W.LinearSRGBColorSpace });
    for (let lod = 0; lod <= Math.log2(size) - 3; lod++) rt.texture.mipmaps.push({ width: size >> lod, height: size >> lod });
    rt.texture.isPMREMTexture = true; rt.texture.name = 'PMREM';
    return rt;
  }

  /** 단계 l 의 원점·크기 (JS) */
  private level(l: number) { const s = this.S >> l; return l === 0 ? { x: 0, y: 0, s } : { x: this.S, y: this.S * (1 - 2 ** (1 - l)), s }; }

  /** 조각 셰이더: 화소 좌표 → (단계, 팔면체 방향) → PMREM 큐브를 그 거칠기로 읽음. 타일은 가위·뷰포트로 */
  private buildFill(): N {
    const { Fn, vec2, vec4, float, If, pmremTexture, screenCoordinate } = T;
    const src = this.pmremTarget.texture;
    const levels = Array.from({ length: this.M }, (_, l) => this.level(l));
    return Fn(() => {
      const out = vec4(0, 0, 0, 1).toVar();
      const lx = screenCoordinate.x.toConst(), ly = screenCoordinate.y.sub(float(this.uTile).mul(this.S)).toConst();
      levels.forEach((lv, l) => {
        If(lx.greaterThanEqual(lv.x).and(lx.lessThan(lv.x + lv.s)).and(ly.greaterThanEqual(lv.y)).and(ly.lessThan(lv.y + lv.s)), () => {
          const uv = vec2(lx.sub(lv.x), ly.sub(lv.y)).div(lv.s).mul(2).sub(1);
          const r = 1 - Math.sqrt(Math.max(0, 1 - l / (this.M - 1)));
          out.assign(vec4(pmremTexture(src, octDecodeY(uv), float(r)), 1));
        });
      });
      return out;
    })();
  }

  private fillTile(renderer: N, tile: number) {
    this.uTile.value = tile;
    const prev = renderer.getRenderTarget();
    this.rt.viewport.set(0, tile * this.S, this.W, this.S); this.rt.scissor.set(0, tile * this.S, this.W, this.S); this.rt.scissorTest = true;
    renderer.setRenderTarget(this.rt);
    this.quad.render(renderer);
    renderer.setRenderTarget(prev);
    this.rt.viewport.set(0, 0, this.W, this.H); this.rt.scissorTest = false;
  }

  /** 큐브(캡처 원본) → 타일 t. 원본은 CubeTexture (렌더 타깃) */
  fromCube(renderer: N, cube: N, tile: number) {
    this.gen.fromCubemap(cube, this.pmremTarget);
    this.fillTile(renderer, tile);
  }
  /** 등장방형 하늘 → 타일 t */
  fromEquirect(renderer: N, equirect: N, tile: number) {
    this.gen.fromEquirectangular(equirect, this.pmremTarget);
    this.fillTile(renderer, tile);
  }

  /** 재질 쪽: 타일 tile(노드, int/float)·방향·거칠기 → 복사휘도 (선형) */
  sample(tile: N, dir: N, rough: N): N {
    const { float, vec2, clamp, floor, min, mix, texture, select, exp2 } = T;
    const S = this.S, M = this.M;
    const r = clamp(rough, 0, 1);
    const lod = float(M - 1).mul(r).mul(float(2).sub(r)).toVar();
    const l0 = floor(lod).toVar(), l1 = min(l0.add(1), float(M - 1)).toVar();
    const f = lod.sub(l0);
    const oct = octEncodeY(dir).mul(0.5).add(0.5).toVar();
    const tileY = float(tile).mul(S);
    const at = (l: N) => {
      const s = float(S).mul(exp2(l.negate())).toVar();
      const ox = select(l.lessThan(0.5), float(0), float(S));
      const oy = select(l.lessThan(0.5), float(0), float(S).mul(float(1).sub(exp2(float(1).sub(l)))));
      const p = clamp(oct, float(0.5).div(s), float(1).sub(float(0.5).div(s))).mul(s);
      const uv = vec2(ox.add(p.x), tileY.add(oy).add(p.y)).div(vec2(this.W, this.H));
      return texture(this.tex, uv).level(0).rgb;
    };
    return mix(at(l0), at(l1), f);
  }

  bytes() { return this.W * this.H * 8 + 256 * 256 * 6 * 8 * 1.34; }
  dispose() { this.rt.dispose(); this.pmremTarget.dispose(); this.gen.dispose(); this.mat.dispose(); }
}
