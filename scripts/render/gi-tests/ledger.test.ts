// B2 클립맵 장부 단위 시험
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ClipmapLedger } from '../../../src/rendering/gi/clipmap/ClipmapLedger.ts';
import { vscForTier, BRICK } from '../../../src/rendering/gi/voxel/format.ts';

const drain = (L: ClipmapLedger) => { let n = 0; for (;;) { const j = L.take(100000); if (!j.length) return n; for (const x of j) { L.complete(x); n++; } } };

test('B2-1 첫 프레임: 모든 자리 한 번씩, 자리 겹침 없음', () => {
  const L = new ClipmapLedger(vscForTier(0)!);
  L.update(1234.5, 3.2, -876.1);
  assert.equal(L.pending(), L.total());
  assert.ok(L.rebuilding);
  const jobs = L.take(1e9);
  assert.equal(jobs.length, L.total());
  for (let ci = 0; ci < 4; ci++) {
    const seen = new Set<string>();
    for (const j of jobs.filter((q) => q.cascade === ci)) {
      const k = `${j.sx},${j.sy},${j.sz}`;
      assert.ok(!seen.has(k), `cascade ${ci} 자리 겹침 ${k}`);
      seen.add(k);
      assert.ok(L.inWindow(ci, j.bx, j.by, j.bz));
      assert.deepEqual([j.sx, j.sy, j.sz], L.slotOf(ci, j.bx, j.by, j.bz));
    }
    const c = L.cascades[ci];
    assert.equal(seen.size, c.nb[0] * c.nb[1] * c.nb[2]);
  }
  for (const j of jobs) assert.equal(L.complete(j), 'upload');
  assert.equal(L.pending(), 0);
  assert.equal(L.rebuilding, false);
});

test('B2-2 우선순위: 첫 일감은 카메라 둘레 고운 캐스케이드', () => {
  const L = new ClipmapLedger(vscForTier(0)!);
  L.update(100, 2, 100);
  const first = L.take(16);
  assert.ok(first.every((j) => j.cascade <= 1), '처음 16개는 C0·C1');
  const near = first.filter((j) => j.cascade === 0).map((j) => Math.hypot((j.bx + 0.5) * 8 - 100, (j.bz + 0.5) * 8 - 100));
  assert.ok(Math.max(...near) < 20, `C0 첫 벽돌 거리 ${near.map((d) => d.toFixed(0))}`);
});

test('B2-3 한 벽돌 이동: 들어온 판만 더럽힘, 떨림 방지', () => {
  const L = new ClipmapLedger(vscForTier(0)!);
  L.update(4, 2, 4); drain(L);
  // C0 벽돌 = 8 m. 0.5 m 움직임 → 그대로 (hysteresis)
  let r = L.update(4.5, 2, 4);
  assert.deepEqual(r.shifted, [0, 0, 0, 0]);
  // +x 로 11 m (중심 어긋남 > 0.75 벽돌): C0 한 벽돌 옮김 → 들어온 판 nby·nbz = 8·16 = 128
  r = L.update(15, 2, 4);
  assert.equal(r.teleport, false);
  assert.equal(r.shifted[0], 8 * 16);
  assert.equal(L.pending(0), 128);
  // 들어온 벽돌은 모두 새 창의 +x 끝
  const jobs = L.take(1e9);
  const maxX = L.cascades[0].origin[0] + 15;
  assert.ok(jobs.filter((j) => j.cascade === 0).every((j) => j.bx === maxX));
  for (const j of jobs) L.complete(j);
  // 경계 근처 왔다 갔다: 옮김 없음
  for (const x of [13, 17.5, 12.6, 19]) assert.equal(L.update(x, 2, 4).shifted[0], 0);
});

test('B2-4 순간이동 → 전부 다시, rebuilding', () => {
  const L = new ClipmapLedger(vscForTier(0)!);
  L.update(0, 2, 0); drain(L);
  const r = L.update(5000, 2, -3000);
  assert.ok(r.teleport);
  assert.ok(L.rebuilding);
  assert.equal(L.pending(), L.total());
  drain(L);
  assert.equal(L.rebuilding, false);
});

test('B2-5 낡은 결과: 창이 지나가면 버림, 다시 더럽혀지면 올리되 다시 함', () => {
  const L = new ClipmapLedger(vscForTier(0)!);
  L.update(0, 2, 0); drain(L);
  L.update(7, 2, 0);                         // C0 +x 한 판
  const jobs = L.take(1e9).filter((j) => j.cascade === 0);
  assert.equal(jobs.length, 128);
  // 그사이 -x 로 두 벽돌 돌아감 → 그 판의 자리는 다른 벽돌이 맡음
  L.update(-9, 2, 0);
  const res = jobs.map((j) => L.complete(j));
  assert.ok(res.every((x) => x === 'discard'), `${new Set(res)}`);
  drain(L);
  // 더럽힌 뒤 보낸 일감이 끝나기 전에 또 더럽힘
  const before = L.pending();
  assert.equal(before, 0);
  L.markRegionDirty([0, 0, 1, 1], 0, 1);
  const j1 = L.take(1e9);
  L.markRegionDirty([0, 0, 1, 1], 0, 1);
  const r1 = j1.map((j) => L.complete(j));
  assert.ok(r1.every((x) => x === 'upload-stale'));
  assert.ok(L.pending() > 0, '다시 해야 함');
  const j2 = L.take(1e9);
  assert.equal(j2.length, j1.length);
  assert.ok(j2.map((j) => L.complete(j)).every((x) => x === 'upload'));
});

test('B2-6 칸 자료 도착: 닿는 벽돌만, 모든 캐스케이드', () => {
  const L = new ClipmapLedger(vscForTier(0)!);
  L.update(100, 2, 100); drain(L);
  const n = L.markRegionDirty([0, 0, 200, 200]);
  // C0: 200 m 칸 + 앞치마 1 m → x·z 벽돌 −1..25 중 창 안(16) — y 8 → 16·8·16 = 2048 (창 전체가 칸 안) ; 전 캐스케이드 합 > 0
  assert.ok(n > 2048);
  const perC = L.cascades.map((_, ci) => L.pending(ci));
  assert.ok(perC.every((p) => p > 0), `${perC}`);
  // 창 밖 칸은 0
  drain(L);
  assert.equal(L.markRegionDirty([100000, 100000, 100200, 100200]), 0);
});

test('B2-7 셰이더 주소 = 텍셀 (voxel mod dims)', () => {
  const L = new ClipmapLedger(vscForTier(0)!);
  L.update(-333, 5, 777);
  for (const j of L.take(500)) {
    const c = L.cascades[j.cascade];
    const vx = j.bx * BRICK + 3, dims = c.nb[0] * BRICK;
    assert.equal(((vx % dims) + dims) % dims, j.sx * BRICK + 3);
  }
});

test('L-9 늦은 자료 미룸: 더럽힘은 판번호 하나로 합쳐지고, settleMs 동안 조용해야 일감, 다시 지음은 redone 으로 셈', () => {
  const cfg = vscForTier(0)!, L = new ClipmapLedger(cfg, { settleMs: 40 });
  L.update(0, 1.6, 0);
  const first = L.take(1e9); for (const j of first) L.complete(j);
  assert.equal(L.pending(), 0); assert.equal(L.stats.redone, 0);
  for (let k = 0; k < 5; k++) L.markRegionDirty([0, 0, 1, 1]);   // 한 프레임 다섯 번
  const n = L.pending();
  assert.ok(n > 0);
  assert.equal(L.take(1e9).length, 0, '막 더럽혀진 벽돌은 미룸');
  const t = performance.now(); while (performance.now() - t < 50) { /* 기다림 */ }
  const again = L.take(1e9);
  assert.equal(again.length, n, '같은 벽돌 다섯 번 → 일감 하나씩');
  assert.equal(L.stats.redone, n);
});
