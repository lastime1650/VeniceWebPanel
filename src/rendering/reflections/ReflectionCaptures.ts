// 지역 반사 캡처 (SPEC §8): 60 m 칸 중심마다 큐브 하나, 카메라를 둘러싼 2×2 칸 = 4 개 (토로이달 자리: (ix mod 2, iz mod 2))
//  · 캡처는 GI 를 켠 장면 그대로 (GILight·DDGI 가 장면에 있으므로) — 반사 안의 그늘·간접광이 맞음
//  · 시간 나눔: 한 프레임에 큐브 면 facesPerFrame 개. 6 면이 차면 PMREM → 아틀라스 타일 (ReflectionAtlas)
//  · 캡처 높이: 지면 + eye (보행 눈높이 위, 거리 협곡 반사에 맞춤). 그 자리가 건물 안이면 solidAt 로 나선형 탐색 (최대 25 m)
//  · 시차 보정 상자: 캡처 중심 ± cell (xz), 지면 −2 … +60 m (y) — 2×2 이중선형 무게의 받침과 같음 → 칸 경계에서 이어짐
//  · 캡처 렌더 중: 해 그림자 지도 다시 그리지 않음 (autoUpdate 잠깐 끔), SSR 무게 0 (uInCapture)
//  INV-4: 캡처 대상(HalfFloat 큐브) 형식으로 재질 파이프라인이 처음 한 번 컴파일됨 → warm() 로 미리 (renderer.compileAsync)
//  INV-5: 큐브·카메라는 생성자에서, dispose() 로 반환
import { W, T, type N } from '../gi/gpu/tsl.ts';
import type { ReflectionAtlas } from './ReflectionAtlas.ts';

export interface CaptureOpts {
  /** 칸 크기 m (SPEC 60) */
  cell?: number;
  /** 큐브 한 면 화소 (L0 256, L2 128). PMREM 은 256 으로 올림 */
  faceSize?: number;
  /** 한 프레임에 그리는 큐브 면 수 */
  facesPerFrame?: number;
  /** 지면 위 캡처 높이 m */
  eye?: number;
  near?: number;
  far?: number;
}
export interface CaptureWorld {
  /** 지면(걷는 면) 높이 */
  heightAt(x: number, z: number): number;
  /** 그 점이 막힌 곳(건물 안 등)이면 true — 없으면 검사 안 함 */
  solidAt?(x: number, y: number, z: number): boolean;
}

interface Slot { key: string; ix: number; iz: number; pos: N; ground: number; face: number; valid: boolean }

export const CAPTURE_K = 4;

export class ReflectionCaptures {
  readonly cell: number;
  /** K × vec4 (중심 xyz, w = 쓸 수 있음 0/1) */
  readonly uCap: N;
  /** K × vec4 상자 최소·최대 (xyz) */
  readonly uBoxMin: N;
  readonly uBoxMax: N;
  /** 캡처 렌더 중 1 (SSR 무게 0) */
  readonly uInCapture: N;
  private scratch: N;
  private cubeCam: N;
  private slots: Slot[] = [];
  private queue: number[] = [];
  private eye: number; private facesPerFrame: number;
  /** 다시 찍기 (시간·날씨 바뀜): 지금 내용은 쓰면서 차례로 갈아 끼움 */
  private refresh: number[] = [];
  captures = 0;
  readonly atlas: ReflectionAtlas;
  readonly world: CaptureWorld;

  constructor(atlas: ReflectionAtlas, world: CaptureWorld, opts: CaptureOpts = {}) {
    this.atlas = atlas; this.world = world;
    this.cell = opts.cell ?? 60;
    this.eye = opts.eye ?? 2.5;
    this.facesPerFrame = opts.facesPerFrame ?? 1;
    const fs = Math.min(256, opts.faceSize ?? 128);
    this.scratch = new (W.CubeRenderTarget ?? W.WebGLCubeRenderTarget)(fs, { type: W.HalfFloatType, generateMipmaps: false, depthBuffer: true, colorSpace: W.LinearSRGBColorSpace });
    this.scratch.texture.name = 'reflection-capture';
    this.cubeCam = new W.CubeCamera(opts.near ?? 0.3, opts.far ?? 2500, this.scratch);
    this.uCap = T.uniformArray(Array.from({ length: CAPTURE_K }, () => new W.Vector4(0, -1e5, 0, 0)), 'vec4');
    this.uBoxMin = T.uniformArray(Array.from({ length: CAPTURE_K }, () => new W.Vector4()), 'vec4');
    this.uBoxMax = T.uniformArray(Array.from({ length: CAPTURE_K }, () => new W.Vector4()), 'vec4');
    this.uInCapture = T.uniform(0);
    for (let k = 0; k < CAPTURE_K; k++) this.slots.push({ key: '', ix: 0, iz: 0, pos: new W.Vector3(), ground: 0, face: 0, valid: false });
  }

  /** 캡처 자리 고르기: 칸 중심, 막혔으면 나선 */
  private place(s: Slot) {
    const cx = (s.ix + 0.5) * this.cell, cz = (s.iz + 0.5) * this.cell;
    const w = this.world;
    const tryAt = (x: number, z: number) => { const g = w.heightAt(x, z); const y = g + this.eye; return !w.solidAt || !w.solidAt(x, y, z) ? { x, y, z, g } : null; };
    let p = tryAt(cx, cz);
    for (let r = 4; !p && r <= 25; r += 4) for (let a = 0; a < 8 && !p; a++) p = tryAt(cx + r * Math.cos(a * Math.PI / 4), cz + r * Math.sin(a * Math.PI / 4));
    if (!p) p = { x: cx, z: cz, g: w.heightAt(cx, cz), y: w.heightAt(cx, cz) + this.eye };
    s.pos.set(p.x, p.y, p.z); s.ground = p.g;
  }

  private setUniforms(k: number) {
    const s = this.slots[k], c = this.cell;
    (this.uCap.array[k] as N).set(s.pos.x, s.pos.y, s.pos.z, s.valid ? 1 : 0);
    (this.uBoxMin.array[k] as N).set(s.pos.x - c, s.ground - 2, s.pos.z - c, 0);
    (this.uBoxMax.array[k] as N).set(s.pos.x + c, s.ground + 60, s.pos.z + c, 0);
  }

  /** 모두 다시 찍기 (시간·날씨): 지금 것은 유효한 채로 차례로 갈아 끼움 */
  invalidateAll() { for (let k = 0; k < CAPTURE_K; k++) if (!this.queue.includes(k) && !this.refresh.includes(k)) this.refresh.push(k); }

  /** 매 프레임 (렌더 전): 카메라 둘레 2×2 칸 → 바뀐 자리만 다시 찍음. 큐브 면 facesPerFrame 개 */
  update(renderer: N, scene: N, camPos: N, sun?: N) {
    const c = this.cell;
    const ix0 = Math.floor(camPos.x / c - 0.5), iz0 = Math.floor(camPos.z / c - 0.5);
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      const ix = ix0 + a, iz = iz0 + b, key = `${ix},${iz}`;
      const k = (((ix % 2) + 2) % 2) + 2 * (((iz % 2) + 2) % 2);
      const s = this.slots[k];
      if (s.key === key) continue;
      s.key = key; s.ix = ix; s.iz = iz; s.valid = false; s.face = 0;
      this.place(s); this.setUniforms(k);
      const r = this.refresh.indexOf(k); if (r >= 0) this.refresh.splice(r, 1);
      if (!this.queue.includes(k)) this.queue.push(k);
    }
    // 가까운 자리 먼저
    if (this.queue.length > 1) this.queue.sort((p, q) => this.slots[p].pos.distanceToSquared(camPos) - this.slots[q].pos.distanceToSquared(camPos));
    let budget = this.facesPerFrame;
    while (budget > 0) {
      const k = this.queue.length ? this.queue[0] : this.refresh.length ? this.refresh[0] : -1;
      if (k < 0) break;
      const s = this.slots[k];
      this.renderFace(renderer, scene, s, sun);
      budget--;
      if (++s.face === 6) {
        this.atlas.fromCube(renderer, this.scratch.texture, k);
        s.face = 0; s.valid = true; this.setUniforms(k); this.captures++;
        if (this.queue[0] === k) this.queue.shift(); else this.refresh.shift();
      }
    }
  }

  private renderFace(renderer: N, scene: N, s: Slot, sun?: N) {
    const cam = this.cubeCam;
    cam.position.copy(s.pos); cam.updateMatrixWorld(true);
    if (cam.coordinateSystem !== renderer.coordinateSystem) { cam.coordinateSystem = renderer.coordinateSystem; cam.updateCoordinateSystem(); }
    const prevRT = renderer.getRenderTarget(), prevFace = renderer.getActiveCubeFace(), prevMip = renderer.getActiveMipmapLevel();
    const sh = sun?.shadow, au = sh?.autoUpdate;
    if (sh) sh.autoUpdate = false;
    this.uInCapture.value = 1;
    try {
      renderer.setRenderTarget(this.scratch, s.face);
      renderer.render(scene, cam.children[s.face]);
    } finally {
      this.uInCapture.value = 0;
      if (sh) sh.autoUpdate = au;
      renderer.setRenderTarget(prevRT, prevFace, prevMip);
    }
  }

  /** 첫 캡처의 파이프라인 컴파일을 미리 (INV-4) */
  async warm(renderer: N, scene: N) {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.scratch, 0);
    try { await renderer.compileAsync?.(scene, this.cubeCam.children[0], scene); } finally { renderer.setRenderTarget(prev); }
  }

  /** 대기 중인 면 수 (진행 표시) */
  pendingFaces() { return this.queue.reduce((a, k) => a + 6 - this.slots[k].face, 0); }
  validCount() { return this.slots.filter((s) => s.valid).length; }
  bytes() { const f = this.scratch.width; return f * f * 6 * (8 + 4); }
  dispose() { this.scratch.dispose(); }
}
