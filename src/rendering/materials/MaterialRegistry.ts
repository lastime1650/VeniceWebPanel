// 재질 등록소 (SPEC §10.1): 새 경로의 모든 재질은 여기 TSL 팩토리로 만들고 materialId·userData.gi·복셀 알베도를 의무로 등록.
//  이식 방식 (P1-4, §10.3): 월드 파일은 로직을 건드리지 않고 지금 재질에 이름표만 단다 — m.userData.port = { kind, args }.
//  WebGPURenderer 가 일반 재질을 노드 재질로 바꾸는 곳(renderer.library.fromMaterial)을 감싸, 이름표가 있으면 등록된 TSL 팩토리가 만든 재질을 줌.
//  WebGL 경로는 이름표를 무시하고 지금 onBeforeCompile 그대로 → 두 경로가 같은 자료·같은 재질 객체에서 그려져 A/B 가 공정함.
import * as THREE from 'three/webgpu';
import { vec4, metalness, roughness, mrt, float, uniform } from 'three/tsl';
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
import { portOf, modsOf } from './portTags';
import { bridgeMaterial, bridgeStats } from './GlslBridge';
export { tagPort, tagMod } from './portTags';

/** SPEC §5 materialId */
export const MATERIAL_ID = { opaque: 0, glass: 1, vegetation: 2, road: 3, water: 4, emissive: 5, vrm: 6, sky: 7 } as const;
export type MaterialIdName = keyof typeof MATERIAL_ID;
export type GiRole = 'static' | 'dynamic' | 'none';

export interface PortTag { kind: string; args?: Record<string, unknown> }
export interface PortInfo {
  /** materialId (SPEC §5) */
  id: MaterialIdName;
  /** 복셀화 여부 (SPEC §4: static 복셀화 · dynamic 받기만 · none) */
  gi: GiRole;
  /** 복셀 알베도 (선형): 텍스처 평균. 모르면 null → 복셀화 쪽이 재질 색으로 */
  voxelAlbedo?: THREE.Color | null;
}
/** 팩토리: 지금 재질(일반 three 재질, 텍스처·값을 그대로 가짐)과 이름표 인자 → TSL 노드 재질 */
export type PortFactory = (legacy: THREE.Material, args: Record<string, unknown>) => { material: THREE.NodeMaterial; info: PortInfo };

/** 덧붙임 (applyCut·applyStructCut·openingShader 처럼 어떤 재질에든 이어 붙던 고리): 노드 재질을 고침 (주로 maskNode 에 '남길 조건' 을 AND) */
export type PortMod = (material: THREE.NodeMaterial, legacy: THREE.Material, args: Record<string, unknown>) => void;
const mods = new Map<string, PortMod>();
export function registerMod(kind: string, f: PortMod) { mods.set(kind, f); }
/** maskNode 에 조건 더하기 (true = 그림) */
export function addMask(m: THREE.NodeMaterial, keep: Node) {
  const prev = (m as unknown as { maskNode: Node | null }).maskNode;
  (m as unknown as { maskNode: Node }).maskNode = prev ? ((prev as unknown as { and(n: Node): Node }).and(keep)) : keep;
}

const factories = new Map<string, PortFactory>();
const cache = new WeakMap<THREE.Material, THREE.NodeMaterial>();
const stats = { converted: 0, ported: 0, bridged: 0, missing: new Map<string, number>() };

/** 팩토리 등록 (ports/*.ts 가 모듈 읽을 때 부름) */
export function registerPort(kind: string, f: PortFactory) { factories.set(kind, f); }
export const hasPort = (kind: string) => factories.has(kind);

/** materialId·젖음을 MRT 'pbr' 슬롯에 씀 (그래프의 기본 pbr 은 id 0) */
export function tagMaterial(m: THREE.NodeMaterial, info: PortInfo, wet: Node | number = 0) {
  const id = MATERIAL_ID[info.id];
  m.mrtNode = mrt({ pbr: vec4(metalness, roughness, float(id / 255), typeof wet === 'number' ? float(wet) : wet) }) as never;
  m.userData.materialId = id; m.userData.gi = info.gi; if (info.voxelAlbedo) m.userData.voxelAlbedo = info.voxelAlbedo;
  return m;
}

/** 공용 uniform: { value } 꼴 지금 uniform 객체를 TSL uniform 으로 이어 줌 (값은 매 프레임 따라감, 재컴파일 없음) */
export function linkUniform<T>(src: { value: T }) {
  const u = uniform(src.value as never);
  (u as unknown as { onRenderUpdate(f: () => unknown): unknown }).onRenderUpdate(() => src.value);
  return u;
}

/**
 * 렌더러에 고리를 담: 이름표 달린 일반 재질 → 등록된 TSL 재질. 이름표 없는 재질은 three 기본 변환 (onBeforeCompile 은 WebGPU 에서 무시됨).
 * 처음 만든 노드 재질은 지금 재질 객체마다 캐시 (지금 재질이 dispose 되면 같이)
 */
export function installMaterialRegistry(renderer: THREE.WebGPURenderer) {
  const lib = (renderer as unknown as { library: { fromMaterial(m: THREE.Material): THREE.Material | null; __reg?: boolean } }).library;
  if (lib.__reg) return; lib.__reg = true;
  const base = lib.fromMaterial.bind(lib);
  lib.fromMaterial = (m: THREE.Material) => {
    if ((m as THREE.NodeMaterial).isNodeMaterial) return m;
    const tag = portOf(m) as PortTag | null;
    const modTags = modsOf(m) as PortTag[];
    const hit = cache.get(m); if (hit) return hit;
    // 손 이식 이름표가 없거나, 'pbr' 이름표 뒤에 다른 고리가 덧붙은 재질 → GLSL 다리 (지금 GLSL 을 TSL 로 변환)
    const ownObc = m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
    const extended = tag?.kind === 'pbr' && !!tag.args?.obc && m.onBeforeCompile !== tag.args?.obc;
    if ((!tag && ownObc) || extended) {
      const b = bridgeMaterial(m);
      if (b) {
        for (const t of modTags) { const mf = mods.get(t.kind); if (mf) mf(b, m, t.args ?? {}); }
        tagMaterial(b, { id: 'opaque', gi: 'static' }); cache.set(m, b); stats.bridged++;
        m.addEventListener('dispose', () => { b.dispose(); cache.delete(m); });
        return b;
      }
    }
    if (!tag && !modTags.length) { stats.converted++; return base(m); }
    let material: THREE.NodeMaterial | null = null, info: PortInfo = { id: 'opaque', gi: 'static' };
    const f = tag ? factories.get(tag.kind) : undefined;
    let built = false;
    if (tag && f) { try { const r = f(m, tag.args ?? {}); material = r.material; info = r.info; stats.ported++; built = true; } catch (e) { console.warn(`[MaterialRegistry] port ${tag.kind} failed, default conversion`, e); } }
    if (built) { /* 이식됨 */ }
    else {
      if (tag && !f) stats.missing.set(tag.kind, (stats.missing.get(tag.kind) ?? 0) + 1);
      material = base(m) as THREE.NodeMaterial | null; stats.converted++;
      if (!material) return null;
    }
    for (const t of modTags) { const mf = mods.get(t.kind); if (mf) mf(material!, m, t.args ?? {}); else stats.missing.set('mod:' + t.kind, (stats.missing.get('mod:' + t.kind) ?? 0) + 1); }
    tagMaterial(material!, info);
    cache.set(m, material!);
    m.addEventListener('dispose', () => { material!.dispose(); cache.delete(m); });
    return material;
  };
}

export function registryStats() { return { converted: stats.converted, ported: stats.ported, bridged: stats.bridged, bridge: { ...bridgeStats }, kinds: [...factories.keys()], missing: Object.fromEntries(stats.missing) }; }
