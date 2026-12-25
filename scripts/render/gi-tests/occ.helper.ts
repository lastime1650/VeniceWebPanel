// 시험용: VoxelGPU.brickOccWord 와 같은 계산 (VoxelGPU 는 three 를 불러서 Node 에서 못 씀)
import { BRICK_VOXELS, type BrickData } from '../../../src/rendering/gi/voxel/format.ts';
export function brickOccWordCpu(b: BrickData): number {
  if (b.kind === 'empty') return 0;
  if (b.kind === 'solid') return b.fill![3] > 0 ? 0x1ff : 0;
  const a = b.albedoOpacity!;
  let w = 0;
  for (let v = 0; v < BRICK_VOXELS; v++) { if (!a[v * 4 + 3]) continue; const x = v & 7, y = (v >> 3) & 7, z = v >> 6; w |= 1 | (1 << (1 + ((x >> 2) | ((y >> 2) << 1) | ((z >> 2) << 2)))); }
  return w;
}
