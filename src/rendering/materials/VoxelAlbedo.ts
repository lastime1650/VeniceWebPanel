// 복셀 알베도 (SPEC §6.2, render-gi 요청 2026-12-14): 재질 → 복셀에 넣을 평균 반사율·유리 몫·발광.
//  render-gi 의 해석 프리즘(건물 기록)과 메시 래스터 복셀화가 부름. three/webgpu 를 읽지 않음 (WebGL·WebGPU 어느 쪽에서도, 메인 스레드 동기).
//  값은 모두 자료에서 옴 (INV-3, INV-7): 텍스처 평균 = pbr-albedo.json (scripts/render/core-pbr-albedo.py 가 diff.jpg 에서 잼),
//  또는 디코드된 이미지의 CPU 평균. 손으로 맞춘 색 없음. 외관 GLSL 의 유리 몫만 지금은 셰이더 상수에서 어림한 표 (glassFrom:'estimate', P1-4 에서 마스크 렌더로 잼).
import * as THREE from 'three';
import PBR from './pbr-albedo.json';
import { portOf } from './portTags';

export type RGB = [number, number, number];
export interface VoxelAlbedo {
  /** 선형 반사율 0–1 (기본색 × 텍스처 평균 × 정점색 평균) */
  albedo: RGB;
  /** 표면 중 유리 몫 0–1 (render-gi 가 GLASS_WALL 과 섞음) */
  glassRatio: number;
  /** 선형 복사휘도 (emissive × emissiveIntensity × 발광 맵 평균) */
  emissive: RGB;
  /** 알파로 오린 재질(잎·울타리)의 덮임 평균 0–1. 오림이 없으면 undefined */
  leaf?: number;
  /** 반투명 (transparent 또는 opacity < 1) */
  transparent: boolean;
  /** 값이 어디서 왔나 */
  source: 'texture' | 'image' | 'color' | 'table' | 'bridge' | 'default';
  /** 같은 값끼리 묶는 열쇠 (디버그·캐시) */
  key: string;
  /** 유리 몫의 근거 */
  glassFrom?: 'material' | 'estimate' | 'none';
}

const FOLDERS = (PBR as unknown as { folders: Record<string, RGB> }).folders;
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const hexLin = (h: number): RGB => [lin(((h >> 16) & 255) / 255), lin(((h >> 8) & 255) / 255), lin((h & 255) / 255)];
const mul = (a: RGB, b: RGB): RGB => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const lum3 = (a: RGB) => (a[0] + a[1] + a[2]) / 3;
const clamp01 = (a: RGB): RGB => [Math.min(1, Math.max(0, a[0])), Math.min(1, Math.max(0, a[1])), Math.min(1, Math.max(0, a[2]))];
const r4 = (a: RGB): RGB => [+a[0].toFixed(4), +a[1].toFixed(4), +a[2].toFixed(4)];

// ── 텍스처 평균: 세트 폴더 표 → 디코드된 이미지 CPU 평균 → 없음
interface TexAvg { rgb: RGB; alpha: number; from: 'texture' | 'image' }
const texCache = new WeakMap<THREE.Texture, TexAvg | null>();
function folderOf(t: THREE.Texture): string | null {
  const src = (t.userData?.src as string | undefined) ?? (t.userData?.lazySrc as string | undefined) ?? ((t.image as { src?: string } | null)?.src);
  const m = src?.match(/\/textures\/pbr\/([^/]+)\//);
  return m ? m[1] : null;
}
let canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
function imageAvg(t: THREE.Texture): TexAvg | null {
  const img = t.image as (CanvasImageSource & { width?: number; height?: number; complete?: boolean; data?: unknown }) | null;
  if (!img || (img as { data?: unknown }).data || !(img.width! > 0) || (img as HTMLImageElement).complete === false) return null;   // 압축·자료 텍스처는 못 읽음
  try {
    const N = 32;
    canvas ??= typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(N, N) : Object.assign(document.createElement('canvas'), { width: N, height: N });
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return null;
    ctx.clearRect(0, 0, N, N); ctx.drawImage(img, 0, 0, N, N);
    const d = ctx.getImageData(0, 0, N, N).data;
    const srgb = t.colorSpace === THREE.SRGBColorSpace;
    const s: RGB = [0, 0, 0]; let a = 0;
    for (let i = 0; i < d.length; i += 4) {
      const w = d[i + 3] / 255; a += w;
      for (let k = 0; k < 3; k++) s[k] += (srgb ? lin(d[i + k] / 255) : d[i + k] / 255) * w;
    }
    const n = d.length / 4;
    return { rgb: a > 0 ? [s[0] / a, s[1] / a, s[2] / a] : [0, 0, 0], alpha: a / n, from: 'image' };
  } catch { return null; }   // 교차 출처 이미지
}
function texAvg(t: THREE.Texture | null | undefined): TexAvg | null {
  if (!t) return null;
  if (texCache.has(t)) return texCache.get(t)!;
  const f = folderOf(t);
  const v: TexAvg | null = f && FOLDERS[f] ? { rgb: FOLDERS[f], alpha: 1, from: 'texture' } : imageAvg(t);
  // 이미지가 아직 안 읽혔으면 저장하지 않음 (다음에 다시)
  if (v || f) texCache.set(t, v);
  return v;
}

/** 정점색 평균 (선형, three 정점색은 선형으로 씀) */
function vertexColorAvg(mesh: THREE.Object3D | undefined): RGB | null {
  const g = (mesh as THREE.Mesh | undefined)?.geometry as THREE.BufferGeometry | undefined;
  const c = g?.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!c || c.count === 0) return null;
  const s: RGB = [0, 0, 0]; const step = Math.max(1, Math.floor(c.count / 4096));
  let n = 0;
  for (let i = 0; i < c.count; i += step) { s[0] += c.getX(i); s[1] += c.getY(i); s[2] += c.getZ(i); n++; }
  return [s[0] / n, s[1] / n, s[2] / n];
}

// ── 외관 (facade.ts 셰이더). 건물 기록 → render-gi 해석 프리즘
//  facadeMaterial(name, tile, lift): photo = mix(tex, lum(tex)·lift.y, lift.x) (facade.ts 554), 그 위에 정점색(건물 틴트)
//  재질 갈래 → 세트와 lift 는 seoulWorld.ts 386–388 / 1192–1194 의 호출 값 (바뀌면 여기도)
const FACADE_SETS: Record<string, { folder: string; lift: [number, number] }> = {
  wallPlaster: { folder: 'beige_wall_001', lift: [0.8, 1.45] },
  wallBrick: { folder: 'brick_wall_006', lift: [0, 1] },
  wallConcrete: { folder: 'concrete_floor_01', lift: [0.5, 1.15] },
};
//  아파트(st 1)는 사진을 도장색과 섞음: col = mix(photo, coat, .54), coat = (.82,.835,.83) (facade.ts 아파트 갈래, 선형 셰이더 값)
const APT_COAT: RGB = [0.82, 0.835, 0.83];
/** 외관 갈래(FACADE: 0 일반 1 아파트 2 빌라 3 상가 4 사무 5 주택 6 학교 7 공장 8 교회)별 유리 몫 — 셰이더 창 사각형 면적에서 어림 (estimate).
 *  사무: 석재 격자(35 %) 창 0.64×0.74=0.47, 커튼월(65 %) ≈0.8 → 0.68. 상가: 1층 큰 유리 + 위층 창. 나머지: 칸 너비·층고 대비 창 사각형. P1-4 마스크 렌더로 바꿈 */
const GLASS_BY_STYLE: Record<number, number> = { 0: 0.26, 1: 0.32, 2: 0.24, 3: 0.4, 4: 0.68, 5: 0.2, 6: 0.3, 7: 0.12, 8: 0.15, 9: 0.3 };
const STYLE_NAMES: Record<string, number> = { generic: 0, apartment: 1, apt: 1, villa: 2, shop: 3, office: 4, house: 5, school: 6, industrial: 7, church: 8 };

/**
 * 건물 기록용 (render-gi GIBuildingRec {col, fac, mat}): fac = b.fc?.fac[0] (외관 갈래 번호 또는 이름), col = 건물 틴트 hex (정점색, sRGB), mat = b.fc?.mat
 */
export function voxelAlbedoForFacade(fac: number | string | undefined, col: number, mat?: string): VoxelAlbedo {
  const style = typeof fac === 'number' ? Math.round(fac) : fac != null && /^\d+(\.\d+)?$/.test(fac) ? Math.round(+fac) : fac ? STYLE_NAMES[fac.toLowerCase()] ?? 0 : 0;
  const set = FACADE_SETS[mat ?? ''] ?? FACADE_SETS.wallPlaster;
  const tex = FOLDERS[set.folder] ?? [0.5, 0.5, 0.5];
  let photo = mix(tex, [lum3(tex) * set.lift[1], lum3(tex) * set.lift[1], lum3(tex) * set.lift[1]], set.lift[0]);
  photo = mul(photo, hexLin(col));
  if (style === 1) photo = mix(photo, APT_COAT, 0.54);
  return {
    albedo: r4(clamp01(photo)), glassRatio: GLASS_BY_STYLE[style] ?? 0.26, emissive: [0, 0, 0], transparent: false,
    source: 'table', glassFrom: 'estimate', key: `facade:${style}:${mat ?? 'wallPlaster'}:${col.toString(16)}`,
  };
}

// ── 재질 객체용
const matCache = new WeakMap<THREE.Material, Map<string, VoxelAlbedo>>();
const isGlassy = (m: THREE.MeshStandardMaterial & { transmission?: number }) =>
  (m.transmission ?? 0) > 0.3 || /glass|유리|window|창/i.test(m.name || '') || (m.transparent && m.opacity < 0.6 && (m.metalness ?? 0) < 0.3 && (m.roughness ?? 1) < 0.25);

/**
 * 메시 재질 (GLB 랜드마크·다리·복제 건물·월드 재질). mesh 를 주면 정점색 평균까지 곱함. 재질(+정점색 유무)마다 한 번 계산.
 * GlslBridge 로 그리는 외관 재질(onBeforeCompile 외관)은 기본색 × 텍스처 평균 + 외관 갈래 표 (source 'bridge').
 */
export function voxelAlbedo(material: THREE.Material, mesh?: THREE.Object3D): VoxelAlbedo {
  const m = material as THREE.MeshStandardMaterial & { emissiveIntensity?: number; transmission?: number };
  const vc = m.vertexColors ? vertexColorAvg(mesh) : null;
  const ck = vc ? vc.map((x) => x.toFixed(3)).join(',') : '-';
  let per = matCache.get(material);
  const hit = per?.get(ck); if (hit) return hit;

  const base: RGB = m.color ? [m.color.r, m.color.g, m.color.b] : [1, 1, 1];   // three Color 는 선형
  const t = texAvg(m.map);
  let albedo: RGB = t ? mul(base, t.rgb) : base;
  // pbrMaterial gray/flat (realism.ts): diffuse = mix(diffuse, lum, gray); mix(diffuse, color·0.62, flat)
  const pa = m.userData?.pbrArgs as { gray?: number; flat?: number } | undefined;
  if (pa?.gray) albedo = mix(albedo, [lum3(albedo), lum3(albedo), lum3(albedo)], pa.gray);
  if (pa?.flat) albedo = mix(albedo, mul(base, [0.62, 0.62, 0.62]), pa.flat);
  if (vc) albedo = mul(albedo, vc);

  // 외관 GLSL (GlslBridge) — 유리 몫은 갈래 표
  //  facadeMaterial(): 정점색(건물 틴트) + 외관 세트 맵 + 자체 onBeforeCompile (pbr 이름표의 obc 와 다름 = 외관 GLSL). 건물마다 갈래는 정점 속성이라 여기선 일반(0) 몫
  const tag = portOf(m);
  const ownObc = m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile && (!tag || (tag.kind === 'pbr' && tag.args?.obc !== m.onBeforeCompile));
  const facadeLike = !!m.vertexColors && !!m.map && Object.values(FACADE_SETS).some((f) => f.folder === folderOf(m.map!)) && ownObc;
  const glassy = isGlassy(m);
  const glassRatio = glassy ? 1 : facadeLike ? GLASS_BY_STYLE[0] : 0;

  // 발광
  const e = m.emissive ? [m.emissive.r, m.emissive.g, m.emissive.b] as RGB : [0, 0, 0] as RGB;
  const et = texAvg(m.emissiveMap);
  const emissive = mul(et ? mul(e, et.rgb) : e, [m.emissiveIntensity ?? 1, m.emissiveIntensity ?? 1, m.emissiveIntensity ?? 1]);

  // 오림·투명
  const cut = (m.alphaTest ?? 0) > 0 || !!m.alphaMap || (m as { alphaHash?: boolean }).alphaHash;
  const at = cut ? (m.alphaMap ? texAvg(m.alphaMap) : t) : null;
  const leaf = cut ? +(at?.alpha ?? (m.alphaMap ? lum3(at?.rgb ?? [0.5, 0.5, 0.5]) : 0.5)).toFixed(3) : undefined;
  const transparent = !!m.transparent || (m.opacity ?? 1) < 1;

  const source: VoxelAlbedo['source'] = facadeLike ? 'bridge' : t ? t.from : m.color ? 'color' : 'default';
  const v: VoxelAlbedo = {
    albedo: r4(clamp01(albedo)), glassRatio, emissive: r4(emissive), transparent, source,
    glassFrom: glassy ? 'material' : facadeLike ? 'estimate' : 'none',
    key: `${m.type}:${m.name || ''}:${t ? folderOf(m.map!) ?? 'img' : 'col'}:${ck}`,
    ...(leaf !== undefined ? { leaf } : {}),
  };
  if (!per) matCache.set(material, (per = new Map()));
  // 이미지가 아직 안 읽혀 색만 쓴 값은 저장하지 않음 (다음 부름에 다시 잼)
  if (!(m.map && !t)) per.set(ck, v);
  return v;
}
