// 폰 메모리 예산 (영상통화 무대) — 2026-12-11 폰 시험: 실사 서울 무대에서 탭이 튕김 (툰은 괜찮음)
//  측정 (이 PC 폰 크기 흉내, 실사 서울 무대가 다 선 뒤): 텍스처 ≈ 1.1 GB · 기하 381 MB · JS 힙 613 MB
//   - 화단 잎 카드 282 MB (12 덩이 219 만 삼각형, leafSkin 700 장/m²)
//   - PBR JPG 세트 ≈ 375 MB (2K 4장씩 압축 안 됨), 나무 겉모습 판(impostor) 2K ≈ 300 MB, 글자·간판 캔버스 ≈ 237 MB, VRM 2K 92 MB, KTX2 85 MB
//  폰에서만 줄임 (데스크톱·맵 실험실은 그대로): 잎 카드 수 ×0.2 (카드는 그만큼 크게 → 덮는 넓이 같음), 이미지 텍스처 한 변 ≤1024 (법선·거칠기·AO·알파 ≤512), KTX2 는 맨 위 밉 하나 뺌
import * as THREE from 'three';

export const BUDGET = {
  on: false,
  /** 색 텍스처 한 변 최대 (px) */
  texMax: 1024,
  /** 자료 텍스처(법선·거칠기·금속·AO·알파·변위) 한 변 최대 */
  texMaxData: 512,
  /** 다듬은 관목 잎 카드 밀도 배율 */
  leafDensity: 0.2,
};
export function setPhoneBudget(on: boolean) { BUDGET.on = on; }

const DATA_KEYS = new Set(['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'bumpMap', 'displacementMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'thicknessMap', 'transmissionMap', 'specularIntensityMap']);

/** KTX2(압축) 텍스처: 한 변이 max 를 넘으면 위 밉을 버림 (압축 자료는 다시 줄일 수 없음 — 밉이 그 줄인 판) */
export function trimCompressed(t: THREE.CompressedTexture, max = BUDGET.texMax) {
  if (!BUDGET.on) return;
  const mm = t.mipmaps as unknown as { width: number; height: number }[] | undefined;
  if (!mm || mm.length < 2) return;
  let k = 0;
  while (k < mm.length - 1 && Math.max(mm[k].width, mm[k].height) > max) k++;
  if (!k) return;
  t.mipmaps = mm.slice(k) as never;
  t.image = { width: mm[k].width, height: mm[k].height } as never;
  t.needsUpdate = true;
}

/** 장면 텍스처를 예산에 맞춰 줄이는 일꾼: 새 재질은 가끔(scan) 찾고, 그림이 아직 안 온 텍스처는 매 프레임(tick) 확인해 올리기 전에 줄임 */
export class TextureBudget {
  private seenMats = new WeakSet<THREE.Material>();
  private pending = new Map<THREE.Texture, number>();   // 텍스처 → 그 칸의 최대 크기
  private done = new WeakSet<THREE.Texture>();
  private scanAt = 0;
  /** 줄인 장 수 · 아낀 바이트 (시험용) */
  readonly stats = { capped: 0, savedMB: 0 };

  update(scene: THREE.Scene, now: number) {
    if (!BUDGET.on) return;
    if (now - this.scanAt > 500) { this.scanAt = now; this.scan(scene); }
    for (const [t, max] of this.pending) if (this.capOne(t, max)) this.pending.delete(t);
    // 캔버스 텍스처를 그린 쪽이 다시 그리면(needsUpdate) 줄인 판도 다시 뜸
    for (const t of this.live) if (t.version !== t.userData.budgetVersion) this.redraw(t);
  }
  private live = new Set<THREE.Texture>();

  private scan(scene: THREE.Scene) {
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const x of Array.isArray(m) ? m : [m]) {
        if (this.seenMats.has(x)) continue;
        this.seenMats.add(x);
        const r = x as unknown as Record<string, unknown>;
        for (const k in r) { const v = r[k] as THREE.Texture | undefined; if (v && (v as THREE.Texture).isTexture) this.want(v, DATA_KEYS.has(k) ? BUDGET.texMaxData : BUDGET.texMax); }
        const u = (x as THREE.ShaderMaterial).uniforms;
        if (u) for (const k in u) { const v = u[k]?.value as THREE.Texture | undefined; if (v && v.isTexture) this.want(v, BUDGET.texMax); }
      }
    });
  }
  private want(t: THREE.Texture, max: number) {
    if (this.done.has(t) || (t as THREE.CompressedTexture).isCompressedTexture || (t as THREE.DataTexture).isDataTexture || (t as THREE.Data3DTexture).isData3DTexture || (t as THREE.CubeTexture).isCubeTexture || (t as THREE.VideoTexture).isVideoTexture) return;
    const was = this.pending.get(t);
    this.pending.set(t, was ? Math.max(was, max) : max);
  }
  /** 그림이 왔으면 줄임 (줄일 것 없으면 그대로) → true = 끝 */
  private capOne(t: THREE.Texture, max: number) {
    const img = t.image as (HTMLImageElement | HTMLCanvasElement | ImageBitmap | OffscreenCanvas) & { complete?: boolean; naturalWidth?: number } | undefined;
    if (!img) return false;
    if (img instanceof HTMLImageElement && (!img.complete || !img.naturalWidth)) return false;
    const w = (img as HTMLImageElement).naturalWidth || img.width, h = (img as HTMLImageElement).naturalHeight || img.height;
    if (!w || !h) return false;
    this.done.add(t);
    if (Math.max(w, h) <= max) return true;
    const s = max / Math.max(w, h), nw = Math.max(1, Math.round(w * s)), nh = Math.max(1, Math.round(h * s));
    const c = document.createElement('canvas'); c.width = nw; c.height = nh;
    const g = c.getContext('2d');
    if (!g) return true;
    g.drawImage(img as CanvasImageSource, 0, 0, nw, nh);
    const canvasSrc = img instanceof HTMLCanvasElement || (typeof OffscreenCanvas !== 'undefined' && img instanceof OffscreenCanvas);
    if (canvasSrc) { t.userData.budgetSrc = img; this.live.add(t); t.addEventListener('dispose', () => this.live.delete(t)); }   // 그린 캔버스는 나중에 다시 그려질 수 있음
    t.image = c;
    t.needsUpdate = true;
    t.userData.budgetVersion = t.version;
    this.stats.capped++;
    this.stats.savedMB += ((w * h - nw * nh) * 4 * 1.33) / 1048576;
    return true;
  }
  private redraw(t: THREE.Texture) {
    const src = t.userData.budgetSrc as HTMLCanvasElement | undefined, c = t.image as HTMLCanvasElement;
    if (!src || !(c instanceof HTMLCanvasElement)) { this.live.delete(t); return; }
    if (!src.width) { this.live.delete(t); return; }
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    c.getContext('2d')?.drawImage(src, 0, 0, c.width, c.height);
    t.userData.budgetVersion = t.version + 1;
    t.needsUpdate = true;   // version + 1 → 위 값과 같아짐
  }
}
