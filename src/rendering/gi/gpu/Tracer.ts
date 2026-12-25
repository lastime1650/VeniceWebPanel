// GITracer (SPEC §6.4): 캐스케이드를 건너가는 계층 DDA — 벽돌(8³) 비었으면 벽돌째, 4³ 칸 비었으면 칸째 건너뛰고, 찬 곳만 칸 단위.
//  · 거리장(JFA) 대신 벽돌 점유 계층: 벽돌을 올릴 때 그 벽돌 단어만 바뀜 → 이웃 다시 셈 없음, 넘어 뛰기(겹침) 없음 (SPEC §6.3 변경 제안: log-gi.md P3 설계)
//  · 반투명(잎·가장자리 칸): 투과율 T ← T·(1 − a)^(지나간 길이, 칸 단위) — 칸 하나를 다 지나면 굽기(LEAF_PASS)와 같은 확률
//  · 반환 vec4(T, 빠짐(1)/맞음(0), 간 거리 m, 마지막 캐스케이드)
//  · 해 가림 광선도 같은 함수 (DDGI 맞은 점, P4)
import { T, type N } from './tsl';
import { BRICK } from '../voxel/format';
import type { VoxelGPU } from './VoxelGPU';

export interface TracerOpts { maxSteps?: number; hitT?: number; /** 반환 w 에 캐스케이드 대신 걸음 수 (예산 측정용) */ countSteps?: boolean }

export function makeTracer(gpu: VoxelGPU, opts: TracerOpts = {}) {
  const { Fn, If, Loop, Break, float, int, uint, vec3, vec4, ivec3, floor, min, max, abs, select, texture3DLoad } = T;
  const maxSteps = opts.maxSteps ?? 96, hitT = opts.hitT ?? 0.02;
  const C = gpu.C, [dx, dy, dz] = gpu.dims, [nbx, nby, nbz] = gpu.nb, NB = nbx * nby * nbz;
  const dimsV = vec3(dx, dy, dz);
  /** 캐스케이드 k 의 칸 (k 는 노드 정수) */
  const cellOf = (k: N) => gpu.winMin.element(k).w;
  const loOf = (k: N) => gpu.winMin.element(k).xyz;
  /** 칸 불투명도 읽기 (캐스케이드마다 다른 텍스처 → 분기) */
  const opacityAt = (k: N, tex: N) => {
    const a = float(0).toVar();
    for (let c = 0; c < C; c++) If(k.equal(int(c)), () => { a.assign(texture3DLoad(gpu.albedo[c], tex, int(0)).a); });
    return a;
  };
  return Fn(([o, d, maxDist]: [N, N, N]) => {
    const Tr = float(1).toVar(), esc = float(0).toVar(), dist = float(0).toVar();
    const k = int(-1).toVar();
    // 시작 캐스케이드: 창 안(가장자리 1 칸 여유)인 가장 고운 것
    for (let c = C - 1; c >= 0; c--) {
      const cell = cellOf(int(c)), lo = loOf(int(c));
      const rel = o.sub(lo).div(cell);
      If(rel.x.greaterThan(1).and(rel.y.greaterThan(1)).and(rel.z.greaterThan(1)).and(rel.x.lessThan(dx - 1)).and(rel.y.lessThan(dy - 1)).and(rel.z.lessThan(dz - 1)), () => { k.assign(int(c)); });
    }
    const p = vec3(o).toVar();
    const done = int(0).toVar();
    const steps = float(0).toVar();
    If(k.lessThan(0), () => { esc.assign(1); done.assign(1); });
    // 0 성분: 나누기 전에 바꿈 (상수 방향이면 WGSL 이 1/0 을 상수 접기로 거부 — 2026-12-14 진단 커널에서 찾음)
    const inv = vec3(float(1).div(select(abs(d.x).greaterThan(1e-6), d.x, float(1e-6))), float(1).div(select(abs(d.y).greaterThan(1e-6), d.y, float(1e-6))), float(1).div(select(abs(d.z).greaterThan(1e-6), d.z, float(1e-6)))).toConst();
    Loop(maxSteps, () => {
      If(done.equal(1), () => { Break(); });
      steps.addAssign(1);
      const cell = cellOf(k).toConst(), lo = loOf(k).toConst();
      const pv = p.div(cell).toConst();
      const iv = floor(pv).toConst();
      const rel = iv.sub(floor(lo.div(cell).add(0.5))).toConst();
      If(rel.x.lessThan(0).or(rel.y.lessThan(0)).or(rel.z.lessThan(0)).or(rel.x.greaterThanEqual(dx)).or(rel.y.greaterThanEqual(dy)).or(rel.z.greaterThanEqual(dz)), () => {
        // 이 캐스케이드 밖 → 다음 (거친) 것. 마지막이면 하늘로 빠짐
        k.addAssign(1);
        If(k.greaterThanEqual(int(C)), () => { esc.assign(1); done.assign(1); });
      }).Else(() => {
        const ib = floor(iv.div(BRICK)).toConst();
        const slot = ib.sub(floor(ib.div(vec3(nbx, nby, nbz))).mul(vec3(nbx, nby, nbz))).toConst();   // 토로이달 자리
        const idx = uint(k).mul(uint(NB)).add(uint(slot.z).mul(uint(nbx * nby))).add(uint(slot.y).mul(uint(nbx))).add(uint(slot.x));
        const w = gpu.occ.element(idx).toConst();
        const size = float(BRICK).toVar();
        const cmin = ib.mul(BRICK).toVar();
        const a = float(0).toVar();
        If(w.notEqual(uint(0)), () => {
          const lc = iv.sub(ib.mul(BRICK)).toConst();
          const o3 = floor(lc.div(4)).toConst();
          const bit = uint(1).add(uint(o3.x)).add(uint(o3.y).mul(uint(2))).add(uint(o3.z).mul(uint(4)));
          If(w.shiftRight(bit).bitAnd(uint(1)).notEqual(uint(0)), () => {
            size.assign(1); cmin.assign(iv);
            const tex = ivec3(iv.sub(floor(iv.div(dimsV)).mul(dimsV)));
            a.assign(opacityAt(k, tex));
          }).Else(() => { size.assign(4); cmin.assign(ib.mul(BRICK).add(o3.mul(4))); });
        });
        // 이 칸(크기 size)을 나가는 거리 (칸 단위)
        // 축 방향 성분이 0 이면 그 축으로는 안 나감 (경계 위 원점 + 0 성분 → 거리 0 에 갇히던 것: CPU 시험 P4-D2 에서 찾음)
        const tx = select(abs(d.x).greaterThan(1e-6), abs(select(d.x.greaterThan(0), cmin.x.add(size).sub(pv.x), cmin.x.sub(pv.x)).mul(inv.x)), float(1e9));
        const ty = select(abs(d.y).greaterThan(1e-6), abs(select(d.y.greaterThan(0), cmin.y.add(size).sub(pv.y), cmin.y.sub(pv.y)).mul(inv.y)), float(1e9));
        const tz = select(abs(d.z).greaterThan(1e-6), abs(select(d.z.greaterThan(0), cmin.z.add(size).sub(pv.z), cmin.z.sub(pv.z)).mul(inv.z)), float(1e9));
        const tExit = max(min(min(tx, ty), tz), 0).toConst();
        If(a.greaterThan(0).and(tExit.greaterThan(0.02)), () => {
          // Beer–Lambert: 칸 하나를 다 지나면 (1 − a), 일부면 (1 − a)^길이 — 불투명(a=1)은 길이와 상관없이 막음 (곱 (1 − a·L) 은 비스듬히 두 칸을 지날 때 샘)
          Tr.mulAssign(T.pow(max(float(1).sub(a), 0), min(tExit, 1.733)));
          If(Tr.lessThan(hitT), () => { done.assign(1); });
        });
        // 맞았으면 그 칸 들머리에서 멈춤 (dist = 맞은 칸에 든 거리, CPU 와 같음). 2026-12-14 전에는 맞은 칸을 끝까지 지나서
        //  맞은 점이 다음 칸(땅 속·얇은 상판 너머)이 되어 법선이 틀리고 '뒷면'으로 쳐져 DDGI 되튐이 사라졌음 (고가 밑 −35 %)
        If(done.equal(0), () => {
          const step = tExit.add(1e-3).mul(cell).toConst();
          p.addAssign(d.mul(step));
          dist.addAssign(step);
          If(dist.greaterThan(maxDist), () => { esc.assign(1); done.assign(1); });
        });
      });
    });
    // 걸음이 다 떨어짐: 남은 투과율로 빠진 것으로 침 (위로 가는 광선이 대부분) — 통계는 GIStats 가 셈
    If(done.equal(0), () => { esc.assign(1); });
    return vec4(Tr, esc, dist, opts.countSteps ? steps : float(k));
  });
}

export { BRICK };
