// SkyVisibilityField (SPEC §6.5, 2026-12-14 결정): 칸마다 하늘 보임 앰비언트 큐브 (축 5 방향 코사인 가중 보임 + k0, RGBA8 2 장 = 8 B).
//  예전 SH L1 (양재 굽기 A 와 같은 꼴)은 지평선 쪽만 트인 곳·벽에서 크게 틀렸음 (svf-encoding.json: 협곡 가림 +18.5 % → 큐브 +0.3 %). 양재 굽기 A 는 그대로
//  · 벽돌 단위 일감: 빠른 판(16 광선) → 전체 판(128 광선)이 덮어씀. 카메라에 가까운 벽돌부터 (CPU 줄), 프레임 광선 예산 안에서
//  · 단단한 칸(불투명 ≥ 0.5, 속 아님)은 법선 쪽 공기에서 쏨 (굽기 '면 칸 = 법선 쪽 빈 칸 값'과 같은 뜻) → 3선형 표본이 벽 속 0 을 끌어오지 않음
//  · 속 칸(INTERIOR)은 0. 광선 방향 = 피보나치 구 × 칸마다 해시 회전·뒤집기 (큰 노이즈 텍스처 없음, INV-5)
import { W, T, type N } from './tsl';
import { BRICK_VOXELS, VF } from '../voxel/format';
import type { VoxelGPU } from './VoxelGPU';
import { makeTracer } from './Tracer';

const STRIDE = 4;   // 일감 하나: [sx|sy<<8|sz<<16|c<<24, bx, by, bz] (bx.. 는 i32 비트)

export class SkyVisibility {
  readonly maxBricks: number;
  /** 캐스케이드마다 커널·일감 버퍼 하나씩: 한 커널이 저장 텍스처 2 장(큐브 A·B)만 씀 — WebGPU 핵심 한도 단계당 4 장 (4 캐스케이드 × 2 = 8 이면 파이프라인 무효, 2026-12-14) */
  private jobs: N[] = []; private jobsNode: N[] = []; private countU: N[] = []; private raysU: N;
  private kernels: N[] = [];
  stats = { bricks: 0, rays: 0, dispatches: 0 };
  constructor(private gpu: VoxelGPU, maxBricks = 8) {
    this.maxBricks = maxBricks;
    this.raysU = T.uniform(16, 'uint');
    for (let c = 0; c < gpu.C; c++) {
      this.jobs.push(new W.StorageBufferAttribute(new Int32Array(STRIDE * maxBricks), 1));
      this.jobsNode.push(T.storage(this.jobs[c], 'int', STRIDE * maxBricks).toReadOnly());
      this.countU.push(T.uniform(0, 'uint'));
      this.kernels.push(this.make(c));
    }
  }

  private make(only: number) {
    const { Fn, If, Loop, int, uint, float, vec2, vec3, vec4, ivec3, cos, sin, sqrt, floor, fract, dot, normalize, select, instanceIndex, textureStore, texture3DLoad, PI, hash } = T;
    const gpu = this.gpu, C = gpu.C, [dx, dy, dz] = gpu.dims;
    const trace = makeTracer(gpu);
    const jobs = this.jobsNode[only], count = this.countU[only], rays = this.raysU;
    const ga = Math.PI * (3 - Math.sqrt(5));
    return Fn(() => {
      const b = instanceIndex.div(uint(BRICK_VOXELS)).toConst(), v = instanceIndex.mod(uint(BRICK_VOXELS)).toConst();
      If(b.lessThan(count), () => {
        const base = int(b.mul(uint(STRIDE))).toConst();
        const h0 = uint(jobs.element(base)).toConst();
        const c = int(h0.shiftRight(uint(24))).toConst();
        const bx = jobs.element(base.add(1)), by = jobs.element(base.add(2)), bz = jobs.element(base.add(3));
        const lx = int(v.bitAnd(uint(7))), ly = int(v.shiftRight(uint(3)).bitAnd(uint(7))), lz = int(v.shiftRight(uint(6)));
        const iv = ivec3(bx.mul(8).add(lx), by.mul(8).add(ly), bz.mul(8).add(lz)).toConst();
        const tex = ivec3(int(h0.bitAnd(uint(255))).mul(8).add(lx), int(h0.shiftRight(uint(8)).bitAnd(uint(255))).mul(8).add(ly), int(h0.shiftRight(uint(16)).bitAnd(uint(255))).mul(8).add(lz)).toConst();
        const cell = gpu.winMin.element(c).w.toConst();
        const alb = vec4(0).toVar(), nrm = vec4(0).toVar();
        for (let k = 0; k < C; k++) If(c.equal(int(k)), () => { alb.assign(texture3DLoad(gpu.albedo[k], tex, int(0))); nrm.assign(texture3DLoad(gpu.normal[k], tex, int(0))); });
        const flags = uint(nrm.z.mul(255).add(0.5)).toConst();
        const outA = vec4(0).toVar(), outB = vec4(0).toVar();   // 속 칸 = 0
        If(flags.bitAnd(uint(VF.INTERIOR)).equal(uint(0)), () => {
          // 법선 (팔면체 풀기)
          const e = vec2(nrm.x, nrm.y).mul(2).sub(1).toConst();
          const ny = float(1).sub(e.x.abs()).sub(e.y.abs()).toConst();
          const fx = select(ny.lessThan(0), float(1).sub(e.y.abs()).mul(select(e.x.greaterThanEqual(0), 1, -1)), e.x);
          const fz = select(ny.lessThan(0), float(1).sub(e.x.abs()).mul(select(e.y.greaterThanEqual(0), 1, -1)), e.y);
          const n = normalize(vec3(fx, ny, fz)).toConst();
          const solid = alb.a.greaterThanEqual(0.5).and(flags.bitAnd(uint(VF.LEAF)).equal(uint(0)));
          const center = vec3(iv).add(0.5).mul(cell).toConst();
          const thin = solid.and(flags.bitAnd(uint(VF.THIN)).notEqual(uint(0))).toConst();
          const seed = hash(uint(iv.x).mul(uint(73856093)).bitXor(uint(iv.y).mul(uint(19349663))).bitXor(uint(iv.z).mul(uint(83492791))).bitXor(uint(c).mul(uint(2654435761)))).toConst();
          const rot = seed.mul(PI.mul(2)).toConst(), flip = select(fract(seed.mul(7.31)).lessThan(0.5), float(-1), float(1)).toConst();
          const cr = cos(rot), sr = sin(rot);
          const N = float(rays).toConst();
          // 한 쪽에서 쏜 하늘 보임 → 앰비언트 큐브 (SPEC §6.5): 축마다 (4/N)Σ vis·max(0, 축·d) = 그 축을 법선으로 한 코사인 가중 보임 몫 (탁 트임 +y 1, 옆 0.5),
          //  −y 는 하늘이 없어 늘 0 (안 저장). k0 = 위로 빠진 비율 (하늘 모양 보정 S 용). 반환 [A = (+x, −x, +y, +z), B = (−z, k0, m_side, 0)]
          const side = (origin: N) => {
            const px = float(0).toVar(), nx = float(0).toVar(), py = float(0).toVar(), pz = float(0).toVar(), nz = float(0).toVar(), e0 = float(0).toVar(), sdy = float(0).toVar(), sw = float(0).toVar();
            Loop({ start: uint(0), end: rays, type: 'uint', condition: '<' }, ({ i }: { i: N }) => {
              const fi = float(i).toConst();
              const y = float(1).sub(fi.add(0.5).mul(2).div(N)).mul(flip).toConst();
              const r = sqrt(float(1).sub(y.mul(y)).max(0)).toConst();
              const a = fi.mul(ga).toConst();
              const ax = cos(a).mul(r), az = sin(a).mul(r);
              const d = vec3(ax.mul(cr).sub(az.mul(sr)), y, ax.mul(sr).add(az.mul(cr))).toConst();
              If(d.y.greaterThan(0), () => {
                const res = trace(origin, d, float(2500)).toConst();
                const vis = res.x.mul(res.y).toConst();
                e0.addAssign(vis); py.addAssign(d.y.mul(vis));
                px.addAssign(d.x.max(0).mul(vis)); nx.addAssign(d.x.negate().max(0).mul(vis));
                pz.addAssign(d.z.max(0).mul(vis)); nz.addAssign(d.z.negate().max(0).mul(vis));
                const hw = d.x.abs().add(d.z.abs()).mul(vis); sw.addAssign(hw); sdy.addAssign(d.y.mul(hw));
              });
            });
            const k = float(4).div(N);
            // B.z = 옆을 보는 면이 보는 하늘의 평균 높이 (가로 코사인 무게) — 벽의 하늘 모양 보정용 (안 보이면 탁 트임 값 4/(3π))
            const mSide = select(sw.greaterThan(1e-4), sdy.div(sw.max(1e-4)), float(4 / (3 * Math.PI)));
            return [vec4(px.mul(k), nx.mul(k), py.mul(k), pz.mul(k)), vec4(nz.mul(k), e0.div(N), mSide, 0)];
          };
          const o1 = side(select(solid, center.add(n.mul(cell.mul(1.01))), center));
          const A = o1[0].toVar(), B = o1[1].toVar();
          // 칸보다 얇은 벽(THIN): 법선이 어느 쪽인지 모름 → 반대쪽에서도 쏘고 위로 빠짐이 작은 쪽 (바깥 하늘이 3선형으로 방 안에 번지던 것, 닫힌 상자 p99 11.6 %)
          If(thin, () => {
            const o2 = side(center.sub(n.mul(cell.mul(1.01))));
            const A2 = o2[0].toConst(), B2 = o2[1].toConst();
            If(B2.y.lessThan(B.y), () => { A.assign(A2); B.assign(B2); });
          });
          outA.assign(A); outB.assign(B);
          void dot; void floor;
        });
        textureStore(gpu.svf[only], tex, outA); textureStore(gpu.svf2[only], tex, outB);   // 이 커널의 캐스케이드만 (일감은 run() 이 캐스케이드별로 나눔)
        void dx; void dy; void dz;
      });
    })().compute(this.maxBricks * BRICK_VOXELS).setName(`GI.SkyVisibility${only}`);
  }

  /** 벽돌 목록 (자리·캐스케이드·세계 벽돌 좌표) 을 rays 광선으로 */
  run(renderer: N, list: { cascade: number; sx: number; sy: number; sz: number; bx: number; by: number; bz: number }[], rays: number) {
    if (!list.length) return 0;
    const n = Math.min(list.length, this.maxBricks);
    this.raysU.value = rays;
    for (let c = 0; c < this.kernels.length; c++) {
      const a = this.jobs[c].array as Int32Array; let m = 0;
      for (let i = 0; i < n; i++) {
        const j = list[i]; if (j.cascade !== c) continue;
        const o = m++ * STRIDE;
        a[o] = (j.sx | (j.sy << 8) | (j.sz << 16) | (j.cascade << 24)) | 0;
        a[o + 1] = j.bx; a[o + 2] = j.by; a[o + 3] = j.bz;
      }
      if (!m) continue;
      this.jobs[c].needsUpdate = true;
      this.countU[c].value = m;
      renderer.compute(this.kernels[c]);
      this.stats.dispatches++;
    }
    this.stats.bricks += n; this.stats.rays += n * BRICK_VOXELS * rays;
    return n;
  }
  dispose() { for (const k of this.kernels) k?.dispose?.(); }
}
