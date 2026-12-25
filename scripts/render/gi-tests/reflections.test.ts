// P4 §8 반사 캡처 자리 배정 (GPU 없이: 렌더러·아틀라스 가짜)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReflectionCaptures, CAPTURE_K } from '../../../src/rendering/reflections/ReflectionCaptures.ts';
import * as THREE from 'three/webgpu';

const fakeRenderer = () => { const r = { faces: 0, coordinateSystem: 2000, getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, setRenderTarget() {}, render() { r.faces++; } }; return r; };
const fakeAtlas = () => { const a = { tiles: [] as number[], fromCube(_r: unknown, _c: unknown, t: number) { a.tiles.push(t); } }; return a; };

test('R-1 2×2 칸이 카메라를 둘러싸고, 6 면마다 아틀라스 타일 하나', () => {
  const r = fakeRenderer(), at = fakeAtlas();
  const caps = new ReflectionCaptures(at as never, { heightAt: () => 10 }, { cell: 60, facesPerFrame: 6 });
  const cam = new THREE.Vector3(100, 12, -30);
  for (let f = 0; f < 4; f++) caps.update(r, {}, cam);
  assert.equal(r.faces, 24);
  assert.deepEqual([...at.tiles].sort(), [0, 1, 2, 3]);
  assert.equal(caps.validCount(), CAPTURE_K);
  // 중심들이 카메라를 둘러쌈, 높이 = 지면 + 2.5
  const cs = Array.from({ length: CAPTURE_K }, (_, k) => caps.uCap.array[k] as THREE.Vector4);
  assert.ok(Math.min(...cs.map((c) => c.x)) <= cam.x && Math.max(...cs.map((c) => c.x)) >= cam.x);
  assert.ok(Math.min(...cs.map((c) => c.z)) <= cam.z && Math.max(...cs.map((c) => c.z)) >= cam.z);
  for (const c of cs) { assert.equal(c.y, 12.5); assert.equal(c.w, 1); }
  // 이중선형 무게의 합 = 1 (2×2 안 어디서나)
  for (const [x, z] of [[cam.x, cam.z], [cs[0].x, cs[0].z], [(cs[0].x + cs[3].x) / 2, (cs[0].z + cs[3].z) / 2]]) {
    const w = cs.reduce((s, c) => s + Math.max(0, 1 - Math.abs(x - c.x) / 60) * Math.max(0, 1 - Math.abs(z - c.z) / 60), 0);
    assert.ok(Math.abs(w - 1) < 1e-9, `w ${w}`);
  }
});

test('R-2 한 칸 옮기면 두 자리만 다시 찍음 (토로이달), 막힌 중심은 비켜 섬', () => {
  const r = fakeRenderer(), at = fakeAtlas();
  const solid = (x: number, _y: number, z: number) => Math.abs(x - 90) < 3 && Math.abs(z - 90) < 3;   // 칸 (1,1) 중심 (90, 90) 이 건물 안
  const caps = new ReflectionCaptures(at as never, { heightAt: () => 0, solidAt: solid }, { cell: 60, facesPerFrame: 6 });
  const cam = new THREE.Vector3(70, 2, 70);
  for (let f = 0; f < 4; f++) caps.update(r, {}, cam);
  for (let k = 0; k < CAPTURE_K; k++) { const c = caps.uCap.array[k] as THREE.Vector4; assert.ok(!solid(c.x, c.y, c.z), `slot ${k} in solid`); }
  at.tiles.length = 0; r.faces = 0;
  cam.x += 60;   // 오른쪽으로 한 칸
  for (let f = 0; f < 4; f++) caps.update(r, {}, cam);
  assert.equal(at.tiles.length, 2);
  assert.equal(r.faces, 12);
});
