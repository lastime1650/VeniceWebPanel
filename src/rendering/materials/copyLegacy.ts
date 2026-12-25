// 일반 재질의 값을 노드 재질로 옮김 (이식·다리 공용). MaterialRegistry 를 읽지 않음 — 순환 가져오기 금지:
//  MaterialRegistry → GlslBridge → (여기) 이어야 하고, ports/* → MaterialRegistry 는 등록 때만.
//  (이전: GlslBridge 가 ports/pbr 에서 가져와 pbr 의 registerPort 가 MaterialRegistry 초기화 전에 불려 'factories' TDZ 오류 → 2026-12-14 r187 관문 3·4차 maplab 안 뜸)
import * as THREE from 'three/webgpu';

export function copyLegacy<T extends THREE.NodeMaterial>(target: T, legacy: THREE.Material): T {
  const skip = new Set(['uuid', 'id', 'type', 'onBeforeCompile', 'customProgramCacheKey', 'isMaterial', 'version', '_listeners']);
  for (const key in legacy) {
    if (skip.has(key) || key.startsWith('is') || key.startsWith('__')) continue;
    try { (target as unknown as Record<string, unknown>)[key] = (legacy as unknown as Record<string, unknown>)[key]; } catch { /* 읽기 전용 */ }
  }
  target.name = legacy.name;
  return target;
}

