// VSC GPU 자원 (SPEC §6.2): 캐스케이드마다 3D 저장 텍스처 — 알베도+불투명도, 법선+플래그+덮임, SVF(k0,k1) — 와 벽돌 점유 버퍼.
//  · 주소: 텍셀 = 복셀 mod dims (세계 고정 격자 + 반복 감싸기 → 셰이더는 uvw = 세계/(cell·dims), 샘플러 Repeat 가 토로이달 주소를 함)
//  · 올리기: CPU 벽돌(GIVoxelFeeder.drainUploads) → 스테이징 저장 버퍼 → 컴퓨트 한 번(K×512)으로 흩뿌림 (writeTexture 부분 올리기 없이)
//  · 벽돌 점유 단어(u32, 자리 번호): bit0 = 빈 칸 아님, bit1..8 = 4³ 여덟 칸 (계층 DDA 건너뛰기)
//  · 모든 자원은 dispose() (INV-5). 컴퓨트 노드는 처음 한 번만 만듦 (INV-4: 개수는 uniform)
import { W, T, type N } from './tsl';
import { BRICK, BRICK_VOXELS, type VscConfig, type BrickData } from '../voxel/format';
import type { BrickUpload } from '../voxel/GIVoxelFeeder';

/** 스테이징 벽돌 하나: 머리 4 u32 + 알베도 512 + 법선 512 */
const STRIDE = 4 + BRICK_VOXELS * 2;
const KIND = { empty: 0, solid: 1, mixed: 2 } as const;

/** 벽돌 내용 → 점유 단어 */
export function brickOccWord(b: BrickData): number {
  if (b.kind === 'empty') return 0;
  if (b.kind === 'solid') return b.fill![3] > 0 ? 0x1ff : 0;
  const a = b.albedoOpacity!;
  let w = 0;
  for (let v = 0; v < BRICK_VOXELS; v++) {
    if (!a[v * 4 + 3]) continue;
    const x = v & 7, y = (v >> 3) & 7, z = v >> 6;
    w |= 1 | (1 << (1 + ((x >> 2) | ((y >> 2) << 1) | ((z >> 2) << 2))));
  }
  return w;
}

export class VoxelGPU {
  readonly C: number;
  readonly dims: [number, number, number];
  readonly nb: [number, number, number];
  readonly cells: number[];
  /** svf = 하늘 보임 앰비언트 큐브 A (+x −x +y +z), svf2 = B (−z, k0, 옆 하늘 평균 높이, 0) — SPEC §6.5 (2026-12-14 결정), 칸당 8 B */
  albedo: N[] = []; normal: N[] = []; svf: N[] = []; svf2: N[] = [];
  occAttr: N; occ: N;
  private staging: N; private stagingNode: N;
  /** 캐스케이드마다 따로 (한 단계 저장 텍스처 상한 4: 이 기기 maxStorageTexturesPerShaderStage = 4) */
  private uploadKernels: N[] = [];
  readonly maxPerFrame: number;
  /** 올릴 개수 (uniform) */
  private countU: N;
  /** 캐스케이드 창 최소 (세계 m, xyz) + 칸 크기 (w) — 장부가 프레임마다 채움 */
  winMin: N;
  stats = { uploaded: 0, frames: 0 };

  constructor(cfg: VscConfig, maxPerFrame = 32) {
    this.C = cfg.cascades.length;
    this.dims = cfg.cascades[0].dims;
    this.nb = [this.dims[0] / BRICK, this.dims[1] / BRICK, this.dims[2] / BRICK];
    this.cells = cfg.cascades.map((c) => c.cell);
    this.maxPerFrame = maxPerFrame;
    const [dx, dy, dz] = this.dims;
    const mk = (name: string) => {
      const t = new W.Storage3DTexture(dx, dy, dz);
      t.name = name; t.type = W.UnsignedByteType; t.format = W.RGBAFormat; t.generateMipmaps = false;
      t.minFilter = W.LinearFilter; t.magFilter = W.LinearFilter;
      t.wrapS = t.wrapT = t.wrapR = W.RepeatWrapping;   // 토로이달
      return t;
    };
    for (let c = 0; c < this.C; c++) { this.albedo.push(mk(`gi.albedo${c}`)); this.normal.push(mk(`gi.normal${c}`)); this.svf.push(mk(`gi.svf${c}`)); this.svf2.push(mk(`gi.svfB${c}`)); }
    for (const t of this.normal) { t.minFilter = t.magFilter = W.NearestFilter; }
    const nB = this.nb[0] * this.nb[1] * this.nb[2] * this.C;
    this.occAttr = new W.StorageBufferAttribute(new Uint32Array(nB), 1);
    this.occ = T.storage(this.occAttr, 'uint', nB);
    this.staging = new W.StorageBufferAttribute(new Uint32Array(STRIDE * maxPerFrame), 1);
    this.stagingNode = T.storage(this.staging, 'uint', STRIDE * maxPerFrame).toReadOnly();
    this.countU = T.uniform(0, 'uint');
    this.winMin = T.uniformArray(cfg.cascades.map((c) => new W.Vector4(0, 0, 0, c.cell)), 'vec4');
    for (let c = 0; c < this.C; c++) this.uploadKernels.push(this.makeUpload(c));
  }

  private makeUpload(only: number) {
    const { Fn, If, instanceIndex, uint, ivec3, int, textureStore, unpackUnorm4x8, vec4 } = T;
    const st = this.stagingNode, occ = this.occ, count = this.countU;
    const [dx, dy, dz] = this.dims, [nbx, nby, nbz] = this.nb;
    const albedo = this.albedo, normal = this.normal, C = this.C;
    return Fn(() => {
      const b = instanceIndex.div(uint(BRICK_VOXELS)).toConst();
      const v = instanceIndex.mod(uint(BRICK_VOXELS)).toConst();
      If(b.lessThan(count), () => {
        const base = b.mul(uint(STRIDE)).toConst();
        const h0 = st.element(base).toConst();             // sx | sy<<8 | sz<<16 | cascade<<24
        // 낮은 8 비트 = 종류, 그 위 = 점유 단어 (upload 참고). 2026-12-14: 마스크 없이 비교해 점유가 있는 벽돌의 알베도·불투명도가 모두 0 으로 올라감 → 광선이 벽을 지나감
        const kind = st.element(base.add(uint(1))).bitAnd(uint(255)).toConst();
        const sx = h0.bitAnd(uint(255)), sy = h0.shiftRight(uint(8)).bitAnd(uint(255)), sz = h0.shiftRight(uint(16)).bitAnd(uint(255));
        const c = h0.shiftRight(uint(24)).toConst();
        const tx = int(sx.mul(uint(BRICK)).add(v.bitAnd(uint(7))));
        const ty = int(sy.mul(uint(BRICK)).add(v.shiftRight(uint(3)).bitAnd(uint(7))));
        const tz = int(sz.mul(uint(BRICK)).add(v.shiftRight(uint(6))));
        const coord = ivec3(tx, ty, tz).toConst();
        const aw = uint(0).toVar(), nw = uint(0).toVar();
        If(kind.equal(uint(KIND.solid)), () => { aw.assign(st.element(base.add(uint(2)))); nw.assign(st.element(base.add(uint(3)))); });
        If(kind.equal(uint(KIND.mixed)), () => { aw.assign(st.element(base.add(uint(4)).add(v))); nw.assign(st.element(base.add(uint(4 + BRICK_VOXELS)).add(v))); });
        const av = unpackUnorm4x8(aw).toConst(), nv = unpackUnorm4x8(nw).toConst();
        const svf = this.svf, k = only;
        If(c.equal(uint(k)), () => {
          textureStore(albedo[k], coord, av);
          textureStore(normal[k], coord, nv);
          // 이 자리의 옛 벽돌 SVF 를 지움 → 탁 트임 큐브 (+x .5, −x .5, +y 1, +z .5 / −z .5, k0 .5) — SVF 빠른 판이 곧 덮어씀
          textureStore(svf[k], coord, vec4(0.5, 0.5, 1, 0.5));
          textureStore(this.svf2[k], coord, vec4(0.5, 0.5, 4 / (3 * Math.PI), 0));
        });
        void C;
        void dx; void dy; void dz; void nbz;
        If(v.equal(uint(0)).and(c.equal(uint(only))), () => {
          const slot = c.mul(uint(nbx * nby * nbz)).add(sz.mul(uint(nbx * nby))).add(sy.mul(uint(nbx))).add(sx);
          occ.element(slot).assign(st.element(base.add(uint(1))).shiftRight(uint(8)));
        });
      });
    })().compute(this.maxPerFrame * BRICK_VOXELS).setName(`GI.VoxelUpload${only}`);
  }

  /** 프레임마다: 올릴 벽돌을 스테이징에 채우고 컴퓨트 한 번 */
  upload(renderer: N, ups: BrickUpload[]) {
    if (!ups.length) return 0;
    const a = this.staging.array as Uint32Array;
    const n = Math.min(ups.length, this.maxPerFrame);
    for (let i = 0; i < n; i++) {
      const { job, brick } = ups[i], o = i * STRIDE;
      a[o] = job.sx | (job.sy << 8) | (job.sz << 16) | (job.cascade << 24);
      a[o + 1] = KIND[brick.kind] | (brickOccWord(brick) << 8);
      if (brick.kind === 'solid') {
        const f = brick.fill!;
        a[o + 2] = (f[0] | (f[1] << 8) | (f[2] << 16) | (f[3] << 24)) >>> 0;
        a[o + 3] = (f[4] | (f[5] << 8) | (f[6] << 16) | (f[7] << 24)) >>> 0;
      } else if (brick.kind === 'mixed') {
        a.set(new Uint32Array(brick.albedoOpacity!.buffer, brick.albedoOpacity!.byteOffset, BRICK_VOXELS), o + 4);
        a.set(new Uint32Array(brick.normalFlags!.buffer, brick.normalFlags!.byteOffset, BRICK_VOXELS), o + 4 + BRICK_VOXELS);
      }
    }
    this.staging.needsUpdate = true;
    this.countU.value = n;
    const used = new Set(ups.slice(0, n).map((u) => u.job.cascade));
    for (const c of used) renderer.compute(this.uploadKernels[c]);
    this.stats.uploaded += n; this.stats.frames++;
    return n;
  }

  /** 장부의 창 위치를 셰이더 uniform 으로 */
  setWindows(min: (c: number) => [number, number, number]) {
    for (let c = 0; c < this.C; c++) { const m = min(c); (this.winMin.array[c] as { set(x: number, y: number, z: number, w: number): void }).set(m[0], m[1], m[2], this.cells[c]); }
  }

  /** GPU 바이트: 알베도·법선·SVF A·SVF B 각 RGBA8 = 텍셀당 16 B + 점유·올리기 버퍼 */
  bytes() { const [x, y, z] = this.dims; return this.C * x * y * z * 16 + this.occAttr.array.byteLength + this.staging.array.byteLength; }

  dispose() {
    for (const t of [...this.albedo, ...this.normal, ...this.svf, ...this.svf2]) t.dispose();
    for (const k of this.uploadKernels) k?.dispose?.();
    this.albedo = []; this.normal = []; this.svf = []; this.svf2 = [];
  }
}
