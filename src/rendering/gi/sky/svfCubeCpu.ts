// 앰비언트 큐브 되살리기 CPU 기준 (gpu/svfCube.ts 와 같은 식): cube = [+x, −x, +y, +z, −z, k0]
export function cubeVisCpu(c: ArrayLike<number>, nx: number, ny: number, nz: number) {
  return nx * nx * (nx >= 0 ? c[0] : c[1]) + ny * ny * (ny >= 0 ? c[2] : 0) + nz * nz * (nz >= 0 ? c[3] : c[4]);
}
export function cubeRatioCpu(c: ArrayLike<number>, nx: number, ny: number, nz: number) {
  const open = nx * nx * 0.5 + nz * nz * 0.5 + ny * ny * (ny >= 0 ? 1 : 0);
  return Math.min(1, Math.max(0, cubeVisCpu(c, nx, ny, nz) / Math.max(1e-3, open)));
}
