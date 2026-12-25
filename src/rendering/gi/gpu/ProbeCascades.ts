// DDGI 프로브 캐스케이드 (SPEC §6.6, P4) — CPU 기준 cpu/cpuDDGI.ts 와 같은 규칙 (재배치·안전 편향·체비셰프³·crush 0.2·THIN 뒤집기·하늘로 빠지면 0)
//  · 캐스케이드마다 32×12×32 프로브, 간격 = VSC 칸 × 4, 창은 카메라를 따라 토로이달 (세계 고정 프로브 번호 mod dims)
//  · 조도 아틀라스 RGBA16F, 타일 8×8 (안 6×6 + 테두리). 거리 모멘트 RGBA16F(r = 평균, g = 평균²), 타일 12×12 (안 10×10 + 테두리)
//    — SPEC 16×16 RG16F 와 다름: RG16F 는 WebGPU 저장 텍스처 형식이 아니어서 RGBA16F 로, L0 GPU 메모리 160 MB 안에 들게 10×10 (log-gi.md P4 설계)
//  · 갱신: 광선 커널 → 작은 임시 아틀라스(이번 프레임 프로브만)에 섞어 씀 → 복사 커널이 본 아틀라스로 (RGBA16F 는 읽기·쓰기 저장이 안 되어 왕복)
//  · 맞은 점 빛 Lo = albedo/π · (E_sky(SVF@맞은 점) + E_sun·해 가림 광선 + E_bounce(이전 프로브@맞은 점)) — 여러 번 되튐이 시간에 걸쳐 수렴
import { W, T, type N } from './tsl';
import { VF } from '../voxel/format';
import type { VoxelGPU } from './VoxelGPU';
import type { GIField } from './GILight';
import { makeTracer } from './Tracer';

/** 기본 프로브 격자 (캐스케이드마다). 칸마다 opts.grid 로 줄임 (L4 이하 24×8×24, SPEC §6.6) */
export const PD: [number, number, number] = [32, 12, 32];
const IRR = 8, IRR_IN = 6, DST = 12, DST_IN = 10;
const SCR_COLS = 64;   // 임시 아틀라스 한 줄의 프로브 수

export interface ProbeOpts { rays?: number; maxPerFrame?: number; hysteresis?: number; /** 프로브 캐스케이드 수 (≤ VSC 캐스케이드, 칸 예산: L0 4, L2 3 — 바깥은 SVF 만) */ cascades?: number;
  /** 캐스케이드 하나의 프로브 격자 (기본 32×12×32) */ grid?: [number, number, number];
  /** 아틀라스 부호화: true (기본) = 텍셀당 u32 (조도 RGB9E5, 거리 모멘트 unorm16×2 정규화), false = vec4 f32 (압축 전 기준, 품질 관문 비교용) */ packed?: boolean }

export class ProbeCascades {
  readonly C: number; readonly spacing: number[]; readonly rays: number; readonly maxPerFrame: number;
  readonly pd: [number, number, number]; readonly packed: boolean;
  /** 아틀라스 크기 (텍셀): 조도·거리 */
  readonly irrW: number; readonly irrH: number; readonly dstW: number; readonly dstH: number;
  /** 모든 캐스케이드를 y 로 쌓은 아틀라스 하나씩 (재질 셰이더 표본 텍스처 상한 16: SVF 4 + DDGI 2 + VSC 1) */
  irr: N; dst: N; private irrAttr: N; private dstAttr: N;
  private sIrr: N; private sDst: N;
  /** 프로브 상태 (캐스케이드 × 자리): xyz = 재배치 오프셋 (간격 단위), w = 0 꺼짐 / 1 켜짐 / 2 새것(첫 갱신은 섞지 않음) */
  stateAttr: N; state: N;
  private rayAttr: N; private rayBuf: N;
  private jobAttr: N; private jobs: N;
  private kReloc: N;
  private countU: N; private rotU: N; private alphaU: N;
  /** 캐스케이드마다 프로브 창 최소 (프로브 번호, xyz) + 간격 (w) */
  readonly win: N;
  readonly sunDir: N; readonly sunE: N;
  private kTrace: N; private kBlendIrr: N; private kBlendDst: N; private kCopy: N;
  stats = { updates: 0, probes: 0 };

  constructor(private gpu: VoxelGPU, private field: GIField, o: ProbeOpts = {}) {
    this.C = Math.max(1, Math.min(gpu.C, o.cascades ?? gpu.C)); this.spacing = gpu.cells.slice(0, this.C).map((c) => c * 4);
    this.rays = o.rays ?? 64; this.maxPerFrame = o.maxPerFrame ?? 512;
    this.pd = o.grid ?? [...PD] as [number, number, number]; this.packed = o.packed ?? true;
    const [px, py, pz] = this.pd;
    const tex = (w: number, h: number, name: string) => { const t = new W.StorageTexture(w, h); t.type = W.HalfFloatType; t.format = W.RGBAFormat; t.name = name; t.minFilter = t.magFilter = W.LinearFilter; t.wrapS = t.wrapT = W.ClampToEdgeWrapping; t.generateMipmaps = false; return t; };
    // 본 아틀라스 = 저장 버퍼 (WebGPU 핵심만: 4 B HDR 형식은 저장·필터가 함께 되는 것이 선택 기능뿐 → u32 로 묶고 이중선형은 손으로, SPEC §6.6)
    this.irrW = px * py * IRR; this.irrH = pz * IRR * this.C; this.dstW = px * py * DST; this.dstH = pz * DST * this.C;
    const mkBuf = (n: number, name: string) => {
      const a = this.packed ? new W.StorageBufferAttribute(new Uint32Array(n), 1) : new W.StorageBufferAttribute(new Float32Array(n * 4), 4);
      const node = T.storage(a, this.packed ? 'uint' : 'vec4', n); void name; return { a, node };   // setName 은 WGSL 구조체 이름이 됨 ('.' 금지)
    };
    const ib = mkBuf(this.irrW * this.irrH, 'gi.ddgiIrr'), db = mkBuf(this.dstW * this.dstH, 'gi.ddgiDst');
    this.irrAttr = ib.a; this.irr = ib.node; this.dstAttr = db.a; this.dst = db.node;
    const rows = Math.ceil(this.maxPerFrame / SCR_COLS);
    this.sIrr = tex(SCR_COLS * IRR, rows * IRR, 'gi.ddgiScrIrr'); this.sDst = tex(SCR_COLS * DST, rows * DST, 'gi.ddgiScrDst');
    const NP = px * py * pz * this.C;
    this.stateAttr = new W.StorageBufferAttribute(new Float32Array(NP * 4), 4);
    this.state = T.storage(this.stateAttr, 'vec4', NP);
    this.rayAttr = new W.StorageBufferAttribute(new Float32Array(this.maxPerFrame * this.rays * 4), 4);
    this.rayBuf = T.storage(this.rayAttr, 'vec4', this.maxPerFrame * this.rays);
    this.jobAttr = new W.StorageBufferAttribute(new Int32Array(this.maxPerFrame * 4), 4);
    this.jobs = T.storage(this.jobAttr, 'ivec4', this.maxPerFrame).toReadOnly();
    this.countU = T.uniform(0, 'uint');
    this.rotU = T.uniform(new W.Matrix3());
    this.alphaU = T.uniform(1 - (o.hysteresis ?? 0.97));
    this.win = T.uniformArray(this.spacing.map((s) => new W.Vector4(0, 0, 0, s)), 'vec4');
    this.sunDir = T.uniform(new W.Vector3(0.3, 0.8, -0.5).normalize());
    this.sunE = T.uniform(new W.Vector3(0, 0, 0));
    this.kTrace = this.makeTrace();
    this.kBlendIrr = this.makeBlend(false); this.kBlendDst = this.makeBlend(true);
    this.kCopy = this.makeCopy();
    this.kReloc = this.makeReloc();
  }

  // ── 공용: 프로브 자리·위치
  /** 세계 프로브 번호 (ivec3) → 자리 번호 (캐스케이드 포함) */
  slotOf(c: N, pi: N) {
    const { int } = T;
    const [px, py, pz] = this.pd;
    const m = (a: N, n: number) => a.sub(a.div(n).floor().mul(n));   // float 모듈로
    const fx = m(T.float(pi.x), px), fy = m(T.float(pi.y), py), fz = m(T.float(pi.z), pz);
    return int(c).mul(px * py * pz).add(int(fz).mul(px * py)).add(int(fy).mul(px)).add(int(fx));
  }
  /** 자리 번호 → 아틀라스 타일 왼쪽 위 (x = (z 판 아님) x + y·px, y = z) */
  tileOf(c: N, slotLocal: N, size: number) {
    const { int, ivec2 } = T;
    const [px, py, pz] = this.pd;
    const x = slotLocal.mod(px), y = slotLocal.div(px).mod(py), z = slotLocal.div(px * py);
    return ivec2(int(x).add(int(y).mul(px)).mul(size), int(z).add(int(c).mul(pz)).mul(size));
  }

  // 팔면체
  private octEnc(d: N) {
    const { vec2, abs, select, float } = T;
    const l = abs(d.x).add(abs(d.y)).add(abs(d.z));
    const u = d.x.div(l), v = d.z.div(l);
    const sx = select(u.greaterThanEqual(0), float(1), float(-1)), sz = select(v.greaterThanEqual(0), float(1), float(-1));
    return select(d.y.lessThan(0), vec2(float(1).sub(abs(v)).mul(sx), float(1).sub(abs(u)).mul(sz)), vec2(u, v));
  }
  private octDec(e: N) {
    const { vec3, abs, select, float, normalize } = T;
    const y = float(1).sub(abs(e.x)).sub(abs(e.y));
    const x = select(y.lessThan(0), float(1).sub(abs(e.y)).mul(select(e.x.greaterThanEqual(0), 1, -1)), e.x);
    const z = select(y.lessThan(0), float(1).sub(abs(e.x)).mul(select(e.y.greaterThanEqual(0), 1, -1)), e.y);
    return normalize(vec3(x, y, z));
  }

  // ── 아틀라스 부호화 (SPEC §6.6, 2026-12-14): 조도 RGB9E5 (u32, 공유 지수, 가수 9 bit), 거리 모멘트 (m1, m2)/(maxD, maxD²) unorm16 ×2.
  //  f16 m2 는 먼 캐스케이드(maxD 48 m)에서 분산(m2 − m1²)의 자릿수가 모자라 → 0..1 로 정규화한 unorm16 (간격 1.5e-5 × maxD²)
  private packIrr(v: N): N {
    const { clamp, max, floor, log2, exp2, uint, float, If } = T;
    const c = clamp(v, 0, 65408).toConst(), m = max(max(c.x, c.y), c.z).toConst();
    const e = max(float(-16), floor(log2(max(m, 1e-30)))).add(16).toVar();
    const den = exp2(e.sub(24)).toVar();
    If(floor(m.div(den).add(0.5)).greaterThanEqual(512), () => { den.mulAssign(2); e.addAssign(1); });
    const q = (x: N) => uint(clamp(floor(x.div(den).add(0.5)), 0, 511));
    return q(c.x).bitOr(q(c.y).shiftLeft(uint(9))).bitOr(q(c.z).shiftLeft(uint(18))).bitOr(uint(clamp(e, 0, 31)).shiftLeft(uint(27)));
  }
  private unpackIrr(u: N): N {
    const { float, vec3, exp2, uint } = T;
    const sc = exp2(float(u.shiftRight(uint(27))).sub(24));
    return vec3(float(u.bitAnd(uint(511))), float(u.shiftRight(uint(9)).bitAnd(uint(511))), float(u.shiftRight(uint(18)).bitAnd(uint(511)))).mul(sc);
  }
  /** 조도 아틀라스 텍셀 i (선형 조도의 코사인 가중 평균 복사휘도) */
  private loadIrr(i: N): N { return this.packed ? this.unpackIrr(this.irr.element(i)) : this.irr.element(i).xyz; }
  /** 거리 모멘트 텍셀 i (m) — S = 이 캐스케이드 간격 */
  private loadDst(i: N, S: N): N {
    if (!this.packed) return this.dst.element(i).xy;
    const u = T.unpackUnorm2x16(this.dst.element(i)), mx = S.mul(1.5);
    return T.vec2(u.x.mul(mx), u.y.mul(mx).mul(mx));
  }
  private storeIrr(i: N, v: N) { if (this.packed) this.irr.element(i).assign(this.packIrr(v.xyz)); else this.irr.element(i).assign(T.vec4(v.xyz, 0)); }
  private storeDst(i: N, v: N, S: N) {
    if (!this.packed) { this.dst.element(i).assign(T.vec4(v.xy, 0, 0)); return; }
    const mx = S.mul(1.5);
    this.dst.element(i).assign(T.packUnorm2x16(T.clamp(T.vec2(v.x.div(mx), v.y.div(mx.mul(mx))), 0, 1)));
  }
  /** 손 이중선형 (텍셀 좌표 t, 텍셀 가운데 = +0.5) — 하드웨어 필터 대신 (u32 묶음) */
  private bilerp(t: N, Wd: number, load: (i: N) => N): N {
    const { floor, int } = T;
    const f = t.sub(0.5).toConst(), b = floor(f).toConst(), fr = f.sub(b).toConst();
    const x0 = int(b.x), y0 = int(b.y), idx = (x: N, y: N) => y.mul(Wd).add(x);
    const a = load(idx(x0, y0)), bb = load(idx(x0.add(1), y0)), c = load(idx(x0, y0.add(1))), d = load(idx(x0.add(1), y0.add(1)));
    // T.mix(a, b, t) 로 씀: TSL 이음 꼴 x.mix(a, b) 는 mix(a, b, x) — 부른 쪽이 t 가 됨 (2026-12-14: a.mix(b, t) 로 써서 이중선형이 엉터리 → 체비셰프 무게 0 → DDGI 0)
    return T.mix(T.mix(a, bb, fr.x), T.mix(c, d, fr.x), fr.y);
  }

  /** 진단 (하네스): 캐스케이드 c, 세계 프로브 번호 pi 의 조도 타일 가운데 텍셀 원값·손 이중선형, 거리 텍셀 원값 (m1, m2) */
  debugTexel(c: number, pi: N): N {
    const { int, vec2, vec4 } = T;
    const slot = this.slotOf(int(c), pi), local = slot.sub(int(c).mul(this.pd[0] * this.pd[1] * this.pd[2]));
    const ti = this.tileOf(int(c), local, IRR), td = this.tileOf(int(c), local, DST);
    const tc = vec2(ti).add(IRR / 2), dc = vec2(td).add(DST / 2);
    const raw = this.loadIrr(T.int(tc.y).mul(this.irrW).add(T.int(tc.x)));
    const bl = this.bilerp(tc, this.irrW, (i) => this.loadIrr(i));
    const dm = this.loadDst(T.int(dc.y).mul(this.dstW).add(T.int(dc.x)), this.win.element(int(c)).w);
    return [vec4(raw, bl.x), vec4(dm, this.state.element(slot).w, T.float(slot))];
  }

  /** 이 세계 점·법선의 E_bounce (조도) — 셰이더·광선 커널 공용. 가장 고운 캐스케이드 + 가장자리 섞기 */
  irradiance(p: N, n: N, v: N | null = null): N {
    const { Fn, float, vec3, int, If, clamp, min, max, dot, floor, normalize, length, pow, vec2 } = T;
    return Fn(() => {
      const acc = vec3(0).toVar(), remain = float(1).toVar();
      const view = v ?? n;
      for (let c = 0; c < this.C; c++) {
        const S = this.win.element(int(c)).w, lo = this.win.element(int(c)).xyz;
        // 창 안 위치 (프로브 단위)
        const g = p.div(S).sub(0.5).sub(lo).toConst();
        const edge = min(min(min(g.x, g.y), g.z), min(min(float(this.pd[0] - 1).sub(g.x), float(this.pd[1] - 1).sub(g.y)), float(this.pd[2] - 1).sub(g.z)));
        const wC = clamp(edge.sub(0.5).div(1.5), 0, 1).mul(remain).toConst();
        If(wC.greaterThan(0), () => {
          // 안전 편향: 편향 선분 위 3 점이 단단하면 그 앞에서 멈춤 (VSC 0 캐스케이드)
          const bd = n.mul(0.2).add(view.mul(0.8)).toConst();
          const bias = S.mul(0.3).toVar();
          for (const f of [1 / 3, 2 / 3, 1]) {
            const q = p.add(bd.mul(S.mul(0.3 * f)));
            If(this.solidAt(q).and(bias.greaterThan(S.mul(0.3 * (f - 1 / 3) * 0.9 + 1e-4))), () => { bias.assign(S.mul(0.3 * (f - 1 / 3) * 0.9)); });
          }
          const q = p.add(bd.mul(bias)).toConst();
          const gq = q.div(S).sub(0.5).toConst();
          const b = floor(gq).toConst(), fr = gq.sub(b).toConst();
          const sum = vec3(0).toVar(), ws = float(0).toVar();
          for (let k = 0; k < 8; k++) {
            const o = vec3(k & 1, (k >> 1) & 1, (k >> 2) & 1);
            const pi = b.add(o).toConst();
            const slot = this.slotOf(int(c), pi).toConst();
            const st = this.state.element(slot).toConst();
            If(st.w.greaterThan(0.5), () => {
              const pp = pi.add(0.5).add(st.xyz).mul(S).toConst();
              const tri = (k & 1 ? fr.x : float(1).sub(fr.x)).mul(k & 2 ? fr.y : float(1).sub(fr.y)).mul(k & 4 ? fr.z : float(1).sub(fr.z));
              const dir = pp.sub(p), dn = normalize(dir);
              const w = pow(dot(dn, n).add(1).mul(0.5), 2).add(0.2).toVar();
              const qp = q.sub(pp).toConst(), ql = length(qp).toConst();
              const local = slot.sub(int(c).mul(this.pd[0] * this.pd[1] * this.pd[2]));
              const td = this.tileOf(int(c), local, DST).toConst();
              const tD = this.octEnc(qp.div(ql.max(1e-4))).mul(0.5).add(0.5).mul(DST_IN).add(1).add(vec2(td));
              const dm = this.bilerp(tD, this.dstW, (i) => this.loadDst(i, S)).toConst();
              If(ql.greaterThan(dm.x), () => { const vr = max(dm.y.sub(dm.x.mul(dm.x)), 1e-4); const dd = ql.sub(dm.x); w.mulAssign(pow(vr.div(vr.add(dd.mul(dd))), 3)); });
              w.assign(max(w, 1e-6));
              If(w.lessThan(0.2), () => { w.mulAssign(w.mul(w).div(0.04)); });
              w.mulAssign(tri);
              const ti = this.tileOf(int(c), local, IRR).toConst();
              const tI = this.octEnc(n).mul(0.5).add(0.5).mul(IRR_IN).add(1).add(vec2(ti));
              sum.addAssign(this.bilerp(tI, this.irrW, (i) => this.loadIrr(i)).mul(w)); ws.addAssign(w);
            });
          }
          acc.addAssign(sum.div(ws.max(1e-6)).mul(Math.PI).mul(wC)); remain.subAssign(wC);
        });
      }
      return acc;
    })();
  }

  /** 세계 점이 VSC 0 캐스케이드에서 단단한가 (불투명 ≥ 0.5) */
  private solidAt(q: N) {
    const { int, ivec3, floor, texture3DLoad } = T;
    const g = this.gpu, [dx, dy, dz] = g.dims, cell = g.winMin.element(int(0)).w;
    const iv = floor(q.div(cell));
    const tex = ivec3(iv.sub(floor(iv.div(T.vec3(dx, dy, dz))).mul(T.vec3(dx, dy, dz))));
    return texture3DLoad(g.albedo[0], tex, int(0)).a.greaterThanEqual(0.5);
  }

  private makeTrace() {
    const { Fn, If, uint, int, float, vec3, vec4, ivec3, instanceIndex, floor, cos, sin, sqrt, dot, max, texture3DLoad, select, normalize, abs, vec2 } = T;
    const R = this.rays, trace = makeTracer(this.gpu, { maxSteps: 160 }), g = this.gpu, C = this.C, [dx, dy, dz] = g.dims;
    const ga = Math.PI * (3 - Math.sqrt(5));
    return Fn(() => {
      const j = instanceIndex.div(uint(R)).toConst(), r = instanceIndex.mod(uint(R)).toConst();
      If(j.lessThan(this.countU), () => {
        const job = this.jobs.element(j).toConst();   // x = c | slot<<2 ... 아래 run() 참고: x = 캐스케이드, yzw = 세계 프로브 번호
        const c = job.x.bitAnd(3).toConst();
        const pi = vec3(job.y, job.z, job.w).toConst();
        const S = this.win.element(c).w.toConst();
        const slot = this.slotOf(c, pi).toConst();
        const st = this.state.element(slot).toConst();
        const pp = pi.add(0.5).add(st.xyz).mul(S).toConst();
        // 피보나치 구 × 프레임 회전
        const fi = float(r).add(0.5), y = float(1).sub(fi.mul(2).div(R)), rr = sqrt(max(float(1).sub(y.mul(y)), 0)), a = float(r).mul(ga);
        const d = normalize(this.rotU.mul(vec3(cos(a).mul(rr), y, sin(a).mul(rr)))).toConst();
        const maxD = S.mul(1.5).toConst();
        // 끝까지 추적 (2026-12-14: 6 × 간격(C0 24 m)에서 끊어 '빠짐 = 하늘 = 0' 으로 쳐서 협곡 되튐을 ~40 % 잃었음 — 하네스 vs Cycles b4)
        const res = trace(pp, d, float(2500)).toConst();
        const L = vec3(0).toVar(), dist = maxD.toVar();
        If(res.y.lessThan(0.5), () => {
          dist.assign(min2(res.z, maxD));
          const h = pp.add(d.mul(res.z)).toConst();
          const hc = int(res.w).toConst();
          const cell = g.winMin.element(hc).w.toConst();
          const iv = floor(h.div(cell)).toConst();
          const tex = ivec3(iv.sub(floor(iv.div(vec3(dx, dy, dz))).mul(vec3(dx, dy, dz)))).toConst();
          const alb = vec4(0).toVar(), nrm = vec4(0).toVar();
          for (let k = 0; k < C; k++) If(hc.equal(int(k)), () => { alb.assign(texture3DLoad(g.albedo[k], tex, int(0))); nrm.assign(texture3DLoad(g.normal[k], tex, int(0))); });
          const e = vec2(nrm.x, nrm.y).mul(2).sub(1).toConst();
          const ny = float(1).sub(abs(e.x)).sub(abs(e.y));
          const nx = select(ny.lessThan(0), float(1).sub(abs(e.y)).mul(select(e.x.greaterThanEqual(0), 1, -1)), e.x);
          const nz = select(ny.lessThan(0), float(1).sub(abs(e.x)).mul(select(e.y.greaterThanEqual(0), 1, -1)), e.y);
          const n0 = normalize(vec3(nx, ny, nz)).toConst();
          const flags = uint(nrm.z.mul(255).add(0.5)).toConst();
          const thin = flags.bitAnd(uint(VF.THIN)).notEqual(uint(0));
          const n = select(thin.and(dot(n0, d).greaterThan(0)), n0.negate(), n0).toConst();
          If(dot(n, d).lessThan(0), () => {
            const q = h.add(n.mul(cell)).toConst();
            const a3 = alb.xyz.pow(2.2).toConst();   // sRGB → 선형 (근사)
            const Es = this.field.skyIrradiance(q, n);
            const sv = trace(q, this.sunDir, float(2500)).toConst();
            const Esun = this.sunE.mul(max(dot(n, this.sunDir), 0)).mul(sv.x.mul(sv.y));
            const Eb = this.irradiance(q, n);
            L.assign(a3.div(Math.PI).mul(Es.add(Esun).add(Eb)));
          }).Else(() => { dist.assign(min2(res.z, S.mul(0.2)).negate()); });   // 뒷면 (재배치 판정용 음수)
        });
        this.rayBuf.element(j.mul(uint(R)).add(r)).assign(vec4(L, dist));
      });
      function min2(a: N, b: N) { return T.min(a, b); }
    })().compute(this.maxPerFrame * R).setName('GI.DDGITrace');
  }

  /** 섞기: 이번 프로브의 광선 → 임시 아틀라스 (안 텍셀). dist = true 면 거리 모멘트 */
  private makeBlend(dist: boolean) {
    const { Fn, If, uint, int, float, vec2, vec3, vec4, ivec2, instanceIndex, max, dot, pow, textureStore, textureLoad, Loop, select, abs } = T;
    const R = this.rays, IN = dist ? DST_IN : IRR_IN, SZ = dist ? DST : IRR;
    const target = dist ? this.sDst : this.sIrr;
    const ga = Math.PI * (3 - Math.sqrt(5));
    return Fn(() => {
      const j = instanceIndex.div(uint(IN * IN)).toConst(), t = instanceIndex.mod(uint(IN * IN)).toConst();
      If(j.lessThan(this.countU), () => {
        const job = this.jobs.element(j).toConst(), c = job.x.bitAnd(3).toConst();
        const pi = vec3(job.y, job.z, job.w).toConst();
        const slot = this.slotOf(c, pi).toConst();
        const st = this.state.element(slot).toConst();
        const tx = t.mod(uint(IN)), ty = t.div(uint(IN));
        const e = vec2(float(tx).add(0.5).div(IN), float(ty).add(0.5).div(IN)).mul(2).sub(1);
        const td = this.octDec(e).toConst();
        const sum = vec4(0).toVar(), ws = float(0).toVar();
        Loop({ start: uint(0), end: uint(R), type: 'uint', condition: '<' }, ({ i }: { i: N }) => {
          const fi = float(i).add(0.5), y = float(1).sub(fi.mul(2).div(R)), rr = T.sqrt(max(float(1).sub(y.mul(y)), 0)), a = float(i).mul(ga);
          const d = T.normalize(this.rotU.mul(vec3(T.cos(a).mul(rr), y, T.sin(a).mul(rr))));
          const ray = this.rayBuf.element(j.mul(uint(R)).add(i)).toConst();
          const cw = max(dot(td, d), 0);
          if (dist) {
            const w = pow(cw, 50).toConst();
            const dd = abs(ray.w);
            sum.addAssign(vec4(dd, dd.mul(dd), 0, 0).mul(w)); ws.addAssign(w);
          } else { sum.addAssign(vec4(ray.xyz.mul(cw), 0)); ws.addAssign(cw); }
        });
        const nv = select(ws.greaterThan(1e-6), sum.div(ws), vec4(0)).toConst();
        // 지난 값 (본 아틀라스, 표본 텍스처로 읽기)
        const local = slot.sub(c.mul(this.pd[0] * this.pd[1] * this.pd[2]));
        const tile = this.tileOf(c, local, SZ).add(ivec2(int(tx).add(1), int(ty).add(1))).toConst();
        const Sc = this.win.element(c).w.toConst();
        const ti0 = tile.y.mul(dist ? this.dstW : this.irrW).add(tile.x);
        const old = (dist ? T.vec4(this.loadDst(ti0, Sc), 0, 0) : T.vec4(this.loadIrr(ti0), 0)).toConst();
        const alpha = select(st.w.greaterThan(1.5), float(1), this.alphaU);
        // 밝기가 크게 바뀌면 빨리 (SPEC §6.6 빠른 적응)
        const big = dist ? T.bool(false) : abs(nv.x.add(nv.y).add(nv.z).sub(old.x.add(old.y).add(old.z))).greaterThan(old.x.add(old.y).add(old.z).mul(0.5).add(0.05));
        const a2 = select(big, max(alpha, 0.25), alpha);
        const outv = old.add(nv.sub(old).mul(a2));
        const sc = ivec2(int(j.mod(uint(SCR_COLS))).mul(SZ).add(int(tx)).add(1), int(j.div(uint(SCR_COLS))).mul(SZ).add(int(ty)).add(1));
        textureStore(target, sc, outv);
      });
    })().compute(this.maxPerFrame * IN * IN).setName(dist ? 'GI.DDGIBlendDist' : 'GI.DDGIBlendIrr');
  }

  /** 재배치·분류 (Majercik 2021 / RTXGI 식, 이번 광선으로): 뒷면 맞음 > 25 % 면 가장 가까운 뒷면 너머로 옮기고 끔(0.25, 다음 갱신에 다시 봄),
   *  앞면이 0.2 간격보다 가까우면 그 반대로 밀어냄. 오프셋은 간격 단위 ±0.45. 꺼진 프로브는 보간에서 빠짐 (w > 0.5 만).
   *  2026-12-14: GPU 에 없어서 벽·땅 속 프로브가 켜진 채 남았음 (CPU 기준은 있음) */
  private makeReloc() {
    const { Fn, If, uint, float, vec3, instanceIndex, max, min, clamp, Loop, normalize, cos, sin, sqrt } = T;
    const R = this.rays, ga = Math.PI * (3 - Math.sqrt(5));
    return Fn(() => {
      const j = instanceIndex.toConst();
      If(j.lessThan(this.countU), () => {
        const job = this.jobs.element(j).toConst(), c = job.x.bitAnd(3).toConst();
        const pi = vec3(job.y, job.z, job.w).toConst();
        const S = this.win.element(c).w.toConst();
        const st = this.state.element(this.slotOf(c, pi));
        const back = float(0).toVar(), cb = float(1e9).toVar(), cf = float(1e9).toVar();
        const bd = vec3(0).toVar(), fd = vec3(0).toVar();
        Loop({ start: uint(0), end: uint(R), type: 'uint', condition: '<' }, ({ i }: { i: N }) => {
          const fi = float(i).add(0.5), y = float(1).sub(fi.mul(2).div(R)), rr = sqrt(max(float(1).sub(y.mul(y)), 0)), a = float(i).mul(ga);
          const d = normalize(this.rotU.mul(vec3(cos(a).mul(rr), y, sin(a).mul(rr))));
          const dd = this.rayBuf.element(j.mul(uint(R)).add(i)).w.toConst();
          If(dd.lessThan(0), () => {
            back.addAssign(1);
            If(dd.negate().lessThan(cb), () => { cb.assign(dd.negate()); bd.assign(d); });
          }).ElseIf(dd.lessThan(cf), () => { cf.assign(dd); fd.assign(d); });
        });
        const off = st.xyz.toVar();
        const blocked = back.greaterThan(float(R * 0.25)).toConst();
        If(blocked, () => {
          off.addAssign(bd.mul(cb.add(S.mul(0.1)).div(S)));
        }).ElseIf(cf.lessThan(S.mul(0.2)), () => {
          off.subAssign(fd.mul(S.mul(0.2).sub(cf).div(S)));
        });
        st.x.assign(clamp(off.x, -0.45, 0.45)); st.y.assign(clamp(off.y, -0.45, 0.45)); st.z.assign(clamp(off.z, -0.45, 0.45));
        If(blocked, () => { st.w.assign(0.25); })
          .ElseIf(st.w.lessThan(0.5), () => { st.w.assign(2); });   // 다시 켬: 이력 없이 새로
        void min;
      });
    })().compute(this.maxPerFrame).setName('GI.DDGIReloc');
  }

  /** 임시 → 본 아틀라스 (캐스케이드 c), 테두리 포함 (팔면체 감싸기: 테두리 텍셀은 안쪽 거울 자리 값) */
  private makeCopy() {
    const { Fn, If, uint, int, ivec2, instanceIndex, textureStore, textureLoad, select } = T;
    const per = IRR * IRR + DST * DST;
    return Fn(() => {
      const j = instanceIndex.div(uint(per)).toConst(), t = instanceIndex.mod(uint(per)).toConst();
      If(j.lessThan(this.countU), () => {
        const job = this.jobs.element(j).toConst(), c = job.x.bitAnd(3).toConst();
        {
          const isD = t.greaterThanEqual(uint(IRR * IRR));
          const tt = select(isD, t.sub(uint(IRR * IRR)), t).toConst();
          const SZ = select(isD, int(DST), int(IRR)).toConst();
          const x = int(tt).mod(SZ), y = int(tt).div(SZ);
          // 테두리 → 안쪽 자리 (DDGI 팔면체 테두리 규칙)
          const last = SZ.sub(1);
          const onX = x.equal(0).or(x.equal(last)), onY = y.equal(0).or(y.equal(last));
          const mx = select(onY, last.sub(x), x), my = select(onX, last.sub(y), y);
          const sx = select(x.equal(0), int(1), select(x.equal(last), last.sub(1), mx));
          const sy = select(y.equal(0), int(1), select(y.equal(last), last.sub(1), my));
          const srcX = select(onX.and(onY), select(x.equal(0), last.sub(1), int(1)), sx);
          const srcY = select(onX.and(onY), select(y.equal(0), last.sub(1), int(1)), sy);
          const scr = ivec2(int(j.mod(uint(SCR_COLS))).mul(SZ).add(srcX), int(j.div(uint(SCR_COLS))).mul(SZ).add(srcY));
          const pi = T.vec3(job.y, job.z, job.w);
          const local = this.slotOf(c, pi).sub(c.mul(this.pd[0] * this.pd[1] * this.pd[2]));
          const Sc = this.win.element(c).w.toConst();
          If(isD, () => { const t2 = this.tileOf(c, local, DST).add(ivec2(x, y)); this.storeDst(t2.y.mul(this.dstW).add(t2.x), textureLoad(this.sDst, scr, int(0)), Sc); })
            .Else(() => { const t2 = this.tileOf(c, local, IRR).add(ivec2(x, y)); this.storeIrr(t2.y.mul(this.irrW).add(t2.x), textureLoad(this.sIrr, scr, int(0))); });
          // 첫 갱신이 끝난 새 프로브(상태 2)는 보통(1)으로 — 안 내려서 모든 갱신이 이력 없이 통째로 덮었음 (2026-12-14)
          If(t.equal(uint(0)), () => {
            const slot = this.slotOf(c, pi).toConst(), st = this.state.element(slot);
            If(st.w.greaterThan(1.5), () => { st.w.assign(1); });
          });
        }
      });
    })().compute(this.maxPerFrame * per).setName('GI.DDGICopy');
  }

  /** 이번 프레임 갱신: 일감 = [캐스케이드, 세계 프로브 번호] (스케줄러가 고름) */
  run(renderer: N, list: { c: number; pi: [number, number, number] }[]) {
    if (!list.length) return 0;
    const n = Math.min(list.length, this.maxPerFrame), a = this.jobAttr.array as Int32Array;
    for (let i = 0; i < n; i++) { const j = list[i]; a.set([j.c, j.pi[0], j.pi[1], j.pi[2]], i * 4); }
    this.jobAttr.needsUpdate = true;
    this.countU.value = n;
    // 프레임마다 방향 돌림 (무작위 회전)
    const q = new W.Quaternion().setFromEuler(new W.Euler(Math.random() * 6.283, Math.random() * 6.283, Math.random() * 6.283));
    this.rotU.value.setFromMatrix4(new W.Matrix4().makeRotationFromQuaternion(q));
    renderer.compute(this.kTrace);
    renderer.compute(this.kBlendIrr); renderer.compute(this.kBlendDst);
    renderer.compute(this.kCopy);
    renderer.compute(this.kReloc);
    this.stats.updates++; this.stats.probes += n;
    return n;
  }

  /** 창 옮김 (스케줄러): 캐스케이드 c 의 프로브 창 최소 번호 */
  /** 이력 무게 (0.97 = 새 값 3 %). 수렴 시험·순간이동 뒤 빠른 채움에 잠깐 낮춤 — uniform (재컴파일 없음) */
  setHysteresis(h: number) { this.alphaU.value = 1 - h; }
  setWindow(c: number, min: [number, number, number]) { (this.win.array[c] as { set(x: number, y: number, z: number, w: number): void }).set(min[0], min[1], min[2], this.spacing[c]); }

  /** 자리 상태를 CPU 에서 바꿈 (새 프로브 = 2, 재배치 오프셋) — 바뀐 범위만 올림 */
  setState(c: number, pi: [number, number, number], offset: [number, number, number], w: number) {
    const [px, py, pz] = this.pd, m = (a: number, k: number) => ((a % k) + k) % k;
    const s = c * px * py * pz + (m(pi[2], pz) * py + m(pi[1], py)) * px + m(pi[0], px);
    (this.stateAttr.array as Float32Array).set([offset[0], offset[1], offset[2], w], s * 4);
    this.stateAttr.needsUpdate = true;
  }

  /** 할당된 GPU 바이트 (실측: 버퍼·텍스처 배열 크기 합) — 본 아틀라스 2, 임시 아틀라스 2 (RGBA16F), 상태, 광선, 일감 */
  bytes() {
    const scr = (t: N) => t.image.width * t.image.height * 8;
    return this.irrAttr.array.byteLength + this.dstAttr.array.byteLength + scr(this.sIrr) + scr(this.sDst) + this.stateAttr.array.byteLength + this.rayAttr.array.byteLength + this.jobAttr.array.byteLength;
  }
  dispose() { for (const t of [this.sIrr, this.sDst]) t.dispose(); for (const k of [this.kTrace, this.kBlendIrr, this.kBlendDst, this.kCopy, this.kReloc]) k?.dispose?.(); }
}
