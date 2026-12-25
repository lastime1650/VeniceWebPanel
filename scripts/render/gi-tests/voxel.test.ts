// B1 해석 복셀화 단위 시험 — node --test scripts/render/gi-tests/  (Node 26 은 .ts 타입을 그냥 벗김)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BRICK, BRICK_VOXELS, VF, encOct, decOct, encAlbedo, decAlbedo, encEmissive, decEmissive, vscForTier, vscBytes } from '../../../src/rendering/gi/voxel/format.ts';
import { SourceStore } from '../../../src/rendering/gi/voxel/sourceStore.ts';
import { voxelizeBrick, brickSolidVolume } from '../../../src/rendering/gi/voxel/analyticVoxelizer.ts';
import { GROUND_CLASS, type GIChunkSource, type GIHeightField, type GIPrism, type GICrown } from '../../../src/rendering/gi/voxel/primitives.ts';
import { GROUND_ALBEDO, LEAF_SIGMA } from '../../../src/rendering/gi/voxel/albedo.ts';

const box = (x0: number, z0: number, x1: number, z1: number) => new Float32Array([x0, z0, x1, z0, x1, z1, x0, z1]);
const wall: [number, number, number] = [0.3, 0.3, 0.3], roof: [number, number, number] = [0.6, 0.1, 0.1];
function src(key: string, parts: Partial<GIChunkSource>): GIChunkSource {
  return { key, bounds: [0, 0, 0, 0], prisms: [], fields: [], decks: [], crowns: [], emitters: [], version: 1, ...parts };
}
function flat(x0: number, z0: number, n: number, h: number, step = 1, cls = GROUND_CLASS.ROAD): GIHeightField {
  return { x0, z0, step, nx: n, nz: n, h: new Float32Array(n * n).fill(h), cls: new Uint8Array(n * n).fill(cls), priority: 1 };
}
/** 벽돌 좌표를 덮는 모든 벽돌을 돌며 콜백 */
function eachBrick(cell: number, min: number[], max: number[], f: (bx: number, by: number, bz: number) => void) {
  const B = BRICK * cell;
  for (let bz = Math.floor(min[2] / B); bz <= Math.floor((max[2] - 1e-9) / B); bz++)
    for (let by = Math.floor(min[1] / B); by <= Math.floor((max[1] - 1e-9) / B); by++)
      for (let bx = Math.floor(min[0] / B); bx <= Math.floor((max[0] - 1e-9) / B); bx++) f(bx, by, bz);
}
const vidx = (x: number, y: number, z: number) => (z * BRICK + y) * BRICK + x;

test('B1-0 부호화 왕복', () => {
  let worst = 0;
  for (let i = 0; i < 2000; i++) {
    const t = Math.acos(1 - 2 * ((i + 0.5) / 2000)), p = i * 2.399963;
    const n = [Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p)];
    const [a, b] = encOct(n[0], n[1], n[2]); const d = decOct(a, b);
    worst = Math.max(worst, Math.acos(Math.min(1, n[0] * d[0] + n[1] * d[1] + n[2] * d[2])) * 180 / Math.PI);
  }
  assert.ok(worst < 1.6, `팔면체 법선 최대 오차 ${worst.toFixed(2)}°`);
  for (const a of [0, 0.02, 0.18, 0.5, 0.9]) assert.ok(Math.abs(decAlbedo(encAlbedo(a)) - a) < 0.006 + a * 0.01);
  const e = encEmissive(120, 60, 12), d = decEmissive(...e);
  assert.ok(Math.abs(d[0] / 120 - 1) < 0.05 && Math.abs(d[1] / 60 - 1) < 0.06, `발광 ${d}`);
  assert.deepEqual(encEmissive(0, 0, 0), [0, 0, 0, 0]);
});

test('B1-0 칸 사다리 메모리 (SPEC §6.2, 2026-12-14 앰비언트 큐브: 칸당 20 B → L0 네 캐스케이드 ≈ 84 MB)', () => {
  const mb = vscBytes(vscForTier(0)!) / 1e6;
  assert.ok(mb > 83 && mb < 85, `L0 ${mb.toFixed(1)} MB`);
  assert.equal(vscForTier(8), null);
  assert.ok(vscBytes(vscForTier(5)!) / 1e6 < 24, 'L5 ≤ 24 MB (SPEC §12)');
});

test('B1-1 상자 건물: 부피 보존, 속 INTERIOR, 지붕·벽 알베도, 법선', () => {
  const st = new SourceStore();
  // 평지 y=0 (차도), 건물 10.3×20×10.7 (칸 경계에 안 맞게)
  const p: GIPrism = { ring: box(3.2, 4.1, 13.5, 14.8), y0: 0, y1: 20, wall, roof, flags: 0 };
  st.set(src('a', { prisms: [p], fields: [flat(-40, -40, 121, 0)] }));
  for (const cell of [1, 2, 4]) {
    let vol = 0;
    const want = 10.3 * 10.7 * 20;
    eachBrick(cell, [0, 0, 0], [24, 32, 24], (bx, by, bz) => {
      const b = voxelizeBrick(st, 0, cell, bx, by, bz);
      vol += brickSolidVolume(b, cell);
    });
    // 땅(y<0)은 위 범위에 안 들어감 → 건물 부피만
    const err = Math.abs(vol - want) / want;
    assert.ok(err < 0.002, `cell ${cell}: 부피 ${vol.toFixed(1)} vs ${want.toFixed(1)} (${(err * 100).toFixed(2)} %)`);
  }
  // 1 m: 건물 속 (8,10,9) INTERIOR, 지붕 칸 (8,19,9) 법선 위·지붕 알베도, 벽 칸 (3,10,9) 법선 −x·벽 알베도
  const b0 = voxelizeBrick(st, 0, 1, 1, 1, 1);   // x 8..15, y 8..15, z 8..15
  assert.equal(b0.kind, 'mixed');
  const iv = vidx(8 - 8, 10 - 8, 9 - 8);
  assert.ok(b0.normalFlags![iv * 4 + 2] & VF.INTERIOR, '건물 속 INTERIOR');
  const top = voxelizeBrick(st, 0, 1, 1, 2, 1);  // y 16..23
  const rv = vidx(0, 19 - 16, 1);
  const rn = decOct(top.normalFlags![rv * 4], top.normalFlags![rv * 4 + 1]);
  assert.ok(rn[1] > 0.95, `지붕 법선 ${rn.map((v) => v.toFixed(2))}`);
  assert.ok(Math.abs(decAlbedo(top.albedoOpacity![rv * 4]) - roof[0]) < 0.02, '지붕 알베도');
  const side = voxelizeBrick(st, 0, 1, 0, 1, 1);  // x 0..7
  const sv = vidx(3, 2, 1);                        // x=3 (벽 3.2 걸침), y=10, z=9
  const sn = decOct(side.normalFlags![sv * 4], side.normalFlags![sv * 4 + 1]);
  assert.ok(sn[0] < -0.9, `벽 법선 ${sn.map((v) => v.toFixed(2))}`);
  assert.ok(Math.abs(decAlbedo(side.albedoOpacity![sv * 4]) - wall[0]) < 0.02, '벽 알베도');
  const cv = side.normalFlags![sv * 4 + 3] / 255;
  assert.ok(Math.abs(cv - 0.8) < 0.02, `벽 칸 덮임 ${cv} (0.8 기대)`);
  // 빈 하늘 벽돌
  assert.equal(voxelizeBrick(st, 0, 1, 1, 4, 1).kind, 'empty');
});

test('B1-2 새는 곳 없음: 닫힌 상자의 속은 모든 캐스케이드에서 빈 칸 0', () => {
  const st = new SourceStore();
  st.set(src('a', { prisms: [{ ring: box(-30, -30, 30, 30), y0: -10, y1: 40, wall, roof, flags: 0 }] }));
  for (const cell of [1, 2, 4, 8]) {
    let holes = 0, cells = 0;
    eachBrick(cell, [-24, -8, -24], [24, 32, 24], (bx, by, bz) => {
      const b = voxelizeBrick(st, 0, cell, bx, by, bz);
      if (b.kind === 'solid') { cells += BRICK_VOXELS; return; }
      for (let v = 0; v < BRICK_VOXELS; v++) {
        const x = (bx * BRICK + (v % BRICK)) * cell, y = (by * BRICK + ((v >> 3) % BRICK)) * cell, z = (bz * BRICK + (v >> 6)) * cell;
        if (x < -29 || x + cell > 29 || z < -29 || z + cell > 29 || y < -9 || y + cell > 39) continue;
        cells++;
        if (b.kind === 'empty' || b.albedoOpacity![v * 4 + 3] < 255) holes++;
      }
    });
    assert.ok(cells > 0);
    assert.equal(holes, 0, `cell ${cell}: 빈 칸 ${holes}/${cells}`);
  }
});

test('B1-3 땅: 표면 종류 알베도, 땅속 solid 벽돌, 터널 빈 굴', () => {
  const st = new SourceStore();
  const f = flat(-40, -40, 81, 2.4, 1, GROUND_CLASS.WALK);
  // 터널: x ∈ [-5,5] 에서 바닥 −8, 천장 −2 (땅 위 2.4 는 그대로)
  f.cavFloor = new Float32Array(81 * 81).fill(NaN); f.cavCeil = new Float32Array(81 * 81).fill(NaN);
  for (let k = 0; k < 81; k++) for (let i = 35; i <= 45; i++) { f.cavFloor[k * 81 + i] = -8; f.cavCeil[k * 81 + i] = -2; }
  st.set(src('g', { fields: [f] }));
  const b = voxelizeBrick(st, 0, 1, 0, 0, 0);    // x 0..7, y 0..7
  const v = vidx(2, 2, 3);                         // y=2 칸 (2.4 표면)
  assert.ok(Math.abs(decAlbedo(b.albedoOpacity![v * 4]) - GROUND_ALBEDO[GROUND_CLASS.WALK][0]) < 0.02, '보도 알베도');
  assert.equal(voxelizeBrick(st, 0, 1, 2, -3, 2).kind, 'solid', '깊은 땅속 = solid');
  // 터널 속 (x=0, y=-5) 비어 있음, 천장 칸 (y=-2) 법선 아래
  const t = voxelizeBrick(st, 0, 1, 0, -1, 0);   // y −8..−1
  const air = vidx(0, -5 + 8, 3), ceil = vidx(0, -2 + 8, 3);
  assert.equal(t.albedoOpacity![air * 4 + 3], 0, '터널 속 빈 칸');
  const cn = decOct(t.normalFlags![ceil * 4], t.normalFlags![ceil * 4 + 1]);
  assert.ok(cn[1] < -0.9, `터널 천장 법선 ${cn.map((x) => x.toFixed(2))}`);
});

test('B1-4 수관: 캐스케이드마다 같은 투과율 (Beer–Lambert)', () => {
  const st = new SourceStore();
  const cr: GICrown = { x: 0, y: 20, z: 0, rx: 30, ry: 30, rz: 30, sigma: LEAF_SIGMA, alb: [0.05, 0.1, 0.03] };
  st.set(src('t', { crowns: [cr] }));
  // 중심을 지나는 가로 광선 x ∈ [−16, 16) (y=20, z=0 칸 줄) 의 투과율 = Π(1 − 불투명도)
  const T = (cell: number) => {
    let t = 1;
    const y = 20, z = 0;
    for (let x = -16; x < 16; x += cell) {
      const ix = Math.floor(x / cell), iy = Math.floor(y / cell), iz = Math.floor(z / cell);
      const b = voxelizeBrick(st, 0, cell, Math.floor(ix / BRICK), Math.floor(iy / BRICK), Math.floor(iz / BRICK));
      const v = vidx(((ix % BRICK) + BRICK) % BRICK, ((iy % BRICK) + BRICK) % BRICK, ((iz % BRICK) + BRICK) % BRICK);
      t *= 1 - b.albedoOpacity![v * 4 + 3] / 255;
      assert.ok(b.normalFlags![v * 4 + 2] & VF.LEAF, '잎 플래그');
    }
    return t;
  };
  const exact = Math.exp(-LEAF_SIGMA * 32);
  for (const cell of [1, 2, 4, 8]) {
    const t = T(cell);
    assert.ok(Math.abs(Math.log(t / exact)) < 0.08, `cell ${cell}: T ${t.toExponential(3)} vs ${exact.toExponential(3)}`);
  }
});

test('B1-5 상판: 밑은 비고, 밑면 법선 아래', () => {
  const st = new SourceStore();
  // 16×16 m 평평한 상판 y=12, 두께 2, 땅 y=0
  const tris = new Float32Array([0, 12, 0, 16, 12, 0, 16, 12, 16, 0, 12, 0, 16, 12, 16, 0, 12, 16]);
  st.set(src('d', { decks: [{ tris, thickness: 2, top: [0.08, 0.08, 0.08], under: [0.3, 0.3, 0.29] }], fields: [flat(-8, -8, 33, 0)] }));
  const b = voxelizeBrick(st, 0, 1, 0, 1, 0);  // y 8..15
  const under = vidx(4, 9 - 8, 4), soffit = vidx(4, 10 - 8, 4), deckTop = vidx(4, 11 - 8, 4);
  assert.equal(b.albedoOpacity![under * 4 + 3], 0, '상판 밑 공기');
  const n = decOct(b.normalFlags![soffit * 4], b.normalFlags![soffit * 4 + 1]);
  assert.ok(n[1] < -0.9, `밑면 법선 ${n}`);
  assert.ok(b.normalFlags![deckTop * 4 + 2] & VF.DECK);
  const n2 = decOct(b.normalFlags![deckTop * 4], b.normalFlags![deckTop * 4 + 1]);
  assert.ok(n2[1] > 0.9, `윗면 법선 ${n2}`);
});

test('B1-1b 오목(L자) 외곽과 중정 구멍: 넓이 정확', () => {
  const st = new SourceStore();
  // L자: 20×20 에서 10×10 뺀 꼴 (넓이 300), 그 안 중정 구멍 4×4 → 284
  const L = new Float32Array([0, 0, 20, 0, 20, 10, 10, 10, 10, 20, 0, 20]);
  st.set(src('l', { prisms: [{ ring: L, holes: [box(2.5, 2.5, 6.5, 6.5)], y0: 0, y1: 8, wall, roof, flags: 0 }] }));
  for (const cell of [1, 2, 4, 8]) {
    let vol = 0;
    eachBrick(cell, [0, 0, 0], [24, 8, 24], (bx, by, bz) => { vol += brickSolidVolume(voxelizeBrick(st, 0, cell, bx, by, bz), cell); });
    assert.ok(Math.abs(vol - 284 * 8) / (284 * 8) < 0.005, `cell ${cell}: ${vol.toFixed(1)} vs ${284 * 8}`);
  }
  // 중정 속 (4, 4, 4) 은 빈 칸
  const b = voxelizeBrick(st, 0, 1, 0, 0, 0);
  assert.equal(b.albedoOpacity![vidx(4, 4, 4) * 4 + 3], 0, '중정 빈 칸');
});

test('B1-6 빈 보관소·칸 지움', () => {
  const st = new SourceStore();
  assert.equal(voxelizeBrick(st, 0, 1, 0, 0, 0).kind, 'empty');
  st.set(src('a', { prisms: [{ ring: box(0, 0, 8, 8), y0: 0, y1: 8, wall, roof, flags: 0 }] }));
  assert.notEqual(voxelizeBrick(st, 0, 1, 0, 0, 0).kind, 'empty');
  const g = st.generation;
  st.delete('a');
  assert.ok(st.generation > g);
  assert.equal(voxelizeBrick(st, 0, 1, 0, 0, 0).kind, 'empty');
});

test('B1-7 성능: 서울 칸 같은 벽돌 (건물 40채 + 땅) 1 m 벽돌 하나 시간', () => {
  const st = new SourceStore();
  const prisms: GIPrism[] = [];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 400; i++) { const x = rnd() * 200, z = rnd() * 200, w = 6 + rnd() * 20, d = 6 + rnd() * 20; prisms.push({ ring: box(x, z, x + w, z + d), y0: 0, y1: 6 + rnd() * 60, wall, roof, flags: 0 }); }
  st.set(src('c', { prisms, fields: [flat(-10, -10, 221, 0)] }));
  const t0 = performance.now(); let n = 0;
  for (const cell of [1, 2, 4, 8]) for (let by = 0; by < 2; by++) for (let bx = 0; bx < 3; bx++) { voxelizeBrick(st, 0, cell, bx, by, 1); n++; }
  const ms = (performance.now() - t0) / n;
  console.log(`  벽돌 하나 평균 ${ms.toFixed(2)} ms (${n}개, 1·2·4·8 m)`);
  assert.ok(ms < 40, `벽돌 하나 ${ms.toFixed(1)} ms`);
});

/** 닫힌 상자 메시 (삼각형 12, 바깥 법선) */
function boxTris(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  const q = (a: number[], b: number[], c: number[], d: number[]) => [...a, ...b, ...c, ...a, ...c, ...d];
  return new Float32Array([
    ...q([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]), ...q([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]),
    ...q([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]), ...q([x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]),
    ...q([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1]), ...q([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]),
  ]);
}

test('B1-8 메시 복셀화: 얇은 벽은 막고, 가는 기둥은 부분, 바깥 법선', () => {
  const st = new SourceStore();
  // 두께 0.2 m 벽 (x 4.4–4.6), 높이 6 m / 0.1 m 기둥 (12.45–12.55)
  st.set(src('m', { meshes: [
    { tris: boxTris(4.4, 0, 0, 4.6, 6, 16), alb: [0.5, 0.5, 0.5], flags: 0 },
    { tris: boxTris(12.45, 0, 4.45, 12.55, 6, 4.55), alb: [0.3, 0.3, 0.3], flags: 0 },
  ] }));
  const b = voxelizeBrick(st, 0, 1, 0, 0, 0);
  const wallV = vidx(4, 3, 5);
  assert.equal(b.albedoOpacity![wallV * 4 + 3], 255, '벽 칸 불투명');
  assert.equal(b.albedoOpacity![vidx(3, 3, 5) * 4 + 3], 0, '벽 옆 빈 칸');
  // 법선: 두 면이 반대라 합이 작음 → 덮임 기울기로 (±x)
  const n = decOct(b.normalFlags![wallV * 4], b.normalFlags![wallV * 4 + 1]);
  assert.ok(Math.abs(n[0]) > 0.9, `벽 법선 ${n.map((x) => x.toFixed(2))}`);
  const b2 = voxelizeBrick(st, 0, 1, 1, 0, 0);
  const pole = b2.albedoOpacity![vidx(12 - 8, 3, 4) * 4 + 3] / 255;
  assert.ok(pole > 0.3 && pole < 0.5, `기둥 칸 불투명 ${pole.toFixed(2)} (둘레 0.4 m × 1 m / 1 m²)`);
});

test('B1-9 메시 닫힌 상자: 2·4·8 m 에서도 벽 칸 빈틈 없음 (껍질이 새지 않음)', () => {
  const st = new SourceStore();
  const tris = new Float32Array([...boxTris(-20, 0, -20, 20, 0.3, 20), ...boxTris(-20, 9.7, -20, 20, 10, 20), ...boxTris(-20, 0, -20, -19.7, 10, 20), ...boxTris(19.7, 0, -20, 20, 10, 20), ...boxTris(-20, 0, -20, 20, 10, -19.7), ...boxTris(-20, 0, 19.7, 20, 10, 20)]);
  st.set(src('m', { meshes: [{ tris, alb: [0.5, 0.5, 0.5], flags: 0 }] }));
  for (const cell of [1, 2, 4, 8]) {
    // x = −19.85 (벽 속) 을 지나는 칸 기둥: y 1..9, z −16..16 모두 덮임 > 0.5
    let thin = 0, n = 0;
    eachBrick(cell, [-24, 0, -24], [24, 16, 24], (bx, by, bz) => {
      const b = voxelizeBrick(st, 0, cell, bx, by, bz);
      if (b.kind !== 'mixed') return;
      for (let v = 0; v < BRICK_VOXELS; v++) {
        const x0 = (bx * BRICK + (v % BRICK)) * cell, y0 = (by * BRICK + ((v >> 3) % BRICK)) * cell, z0 = (bz * BRICK + (v >> 6)) * cell;
        const cy = y0 + cell / 2, cz = z0 + cell / 2;
        if (!(x0 <= -19.85 && x0 + cell > -19.85) || cy < 1 || cy > 9 || cz < -16 || cz > 16) continue;
        n++; if (b.albedoOpacity![v * 4 + 3] < 128) thin++;
      }
    });
    assert.ok(n > 0, `cell ${cell} 칸 없음`);
    assert.equal(thin, 0, `cell ${cell}: 얇은 칸 ${thin}/${n}`);
  }
});

test('B1-10 메시 속 채우기: 닫힌 꼴 속 = 단단(INTERIOR), 바닥 없는 꼴(fill 2)도, 열린 판(fill 1)은 밑을 채우지 않음', () => {
  const st = new SourceStore();
  const noBottom = boxTris(20, 0, 2, 28, 12, 10).slice(0, 18 * 3 * 3 - 0);   // 아래 면(넷째 사각형) 빼기
  const q = 18;   // 사각형 하나 = 삼각형 2 = 18 수
  const nb = new Float32Array([...noBottom.slice(0, 3 * q), ...noBottom.slice(4 * q)]);
  st.set(src('m', { meshes: [
    { tris: boxTris(2, 0, 2, 12, 20, 12), alb: [0.5, 0.5, 0.5], flags: 0, fill: 1 },
    { tris: nb, alb: [0.4, 0.4, 0.4], flags: 0, fill: 2 },
    // 처마 판 (위 면만, 높이 3 m, x 40–48): fill 1 → 밑 빈 칸
    { tris: new Float32Array([40, 3, 2, 40, 3, 10, 48, 3, 10, 40, 3, 2, 48, 3, 10, 48, 3, 2]), alb: [0.5, 0.5, 0.5], flags: 0, fill: 1 },
  ] }));
  const op = (wx: number, wy: number, wz: number) => {
    const bx = Math.floor(wx / 8), by = Math.floor(wy / 8), bz = Math.floor(wz / 8);
    const b = voxelizeBrick(st, 0, 1, bx, by, bz);
    if (b.kind === 'empty') return { a: 0, f: 0 };
    if (b.kind === 'solid') return { a: 255, f: VF.INTERIOR };
    const v = vidx(wx - bx * 8, wy - by * 8, wz - bz * 8);
    return { a: b.albedoOpacity![v * 4 + 3], f: b.normalFlags![v * 4 + 2] };
  };
  const c = op(7, 10, 7);
  assert.equal(c.a, 255, '닫힌 상자 가운데 불투명');
  assert.ok(c.f & VF.INTERIOR, '닫힌 상자 가운데 INTERIOR');
  assert.equal(op(24, 5, 6).a, 255, '바닥 없는 꼴 속');
  assert.equal(op(44, 1, 6).a, 0, '처마 밑 빈 칸');
  assert.equal(op(15, 10, 7).a, 0, '상자 바깥 빈 칸');
});
