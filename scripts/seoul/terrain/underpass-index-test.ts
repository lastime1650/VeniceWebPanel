// underpassDepth 공간 색인 시험 (terrain-core 2026-12-14): 옛 전체 순회(아래에 그대로 옮김)와 새 색인 판이 무작위 10만 점에서 비트 단위로 같은지 + 표본당 시간
//  node scripts/seoul/terrain/underpass-index-test.mjs   (esbuild 로 이 파일을 묶어 node 에서 돌림)
import fs from 'node:fs';
import { loadReplicas, underpassDepth, RAMP_MIN } from '../../../src/character/world/seoul/replica';
(globalThis as any).fetch = async (u: string) => { const p = 'public' + u; return fs.existsSync(p) ? { ok: true, json: async () => JSON.parse(fs.readFileSync(p, 'utf8')) } : { ok: false, json: async () => null }; };
const toLocal = (lat: number, lon: number) => { const R = 6378137, la0 = 37.5025, lo0 = 127.115; return { x: ((lon - lo0) * Math.PI / 180) * R * Math.cos(la0 * Math.PI / 180), z: -((lat - la0) * Math.PI / 180) * R }; };
await loadReplicas(toLocal);
// 옛 판: 같은 구간 목록을 같은 규칙으로 만들고 전체를 돎 (replica.ts 2026-12-12 판 그대로)
const segs: { a: number[]; b: number[]; tunnel: boolean }[] = [];
const spec = JSON.parse(fs.readFileSync('public/replica/yangjae.json', 'utf8'));
for (const u of spec.underpass ?? []) {
  const push = (line: number[][], tunnel: boolean) => { for (let i = 1; i < line.length; i++) segs.push({ a: line[i - 1], b: line[i], tunnel }); };
  push(u.tunnel, true);
  for (const r of u.ramps) { const mn = r.minDepth ?? RAMP_MIN; push(r.line.filter((p: number[], i: number, l: number[][]) => p[2] >= mn || (i > 0 && l[i - 1][2] >= mn)), false); }
}
function oldDepth(x: number, z: number, tunnel = false, groundY?: number): number | null {
  let best: number | null = null, bd = 1e9;
  for (const s of segs) {
    if (s.tunnel && !tunnel) continue;
    const [ax, az, da, ha] = s.a, [bx, bz, db, hb] = s.b, vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
    const t = ((x - ax) * vx + (z - az) * vz) / L2;
    if (t < -0.05 || t > 1.05) continue;
    const tc = Math.max(0, Math.min(1, t)), d = Math.hypot(x - ax - vx * tc, z - az - vz * tc);
    if (d < ha + (hb - ha) * tc && d < bd) { bd = d; const fa = s.a[4], fb = s.b[4]; best = groundY != null && fa != null && fb != null ? groundY - (fa + (fb - fa) * tc) : da + (db - da) * tc; }
  }
  return best;
}
// 시드 고정 난수
let sd = 12345; const rnd = () => ((sd = (sd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const xs = segs.flatMap((s) => [s.a[0], s.b[0]]), zs = segs.flatMap((s) => [s.a[1], s.b[1]]);
const bx0 = Math.min(...xs) - 30, bx1 = Math.max(...xs) + 30, bz0 = Math.min(...zs) - 30, bz1 = Math.max(...zs) + 30;
const N = 100000, P: [number, number, boolean, number | undefined][] = [];
for (let i = 0; i < N; i++) {
  const near = i % 2 === 0;   // 반은 지하차도 둘레 상자, 반은 서울 전체 (±25 km)
  const x = near ? bx0 + rnd() * (bx1 - bx0) : -25000 + rnd() * 50000, z = near ? bz0 + rnd() * (bz1 - bz0) : -25000 + rnd() * 50000;
  P.push([x, z, rnd() < 0.5, rnd() < 0.5 ? undefined : rnd() * 20 - 5]);
}
let diff = 0, hits = 0;
for (const [x, z, t, g] of P) { const a = oldDepth(x, z, t, g), b = underpassDepth(x, z, t, g); if (!Object.is(a, b)) diff++; if (a != null) hits++; }
const time = (f: (x: number, z: number, t: boolean, g?: number) => number | null) => { let s = 0; const t0 = performance.now(); for (let r = 0; r < 5; r++) for (const [x, z, t, g] of P) { const v = f(x, z, t, g); if (v != null) s += v; } return { us: ((performance.now() - t0) * 1000) / (5 * N), s }; };
time(oldDepth); time(underpassDepth);
const to = time(oldDepth), tn = time(underpassDepth);
const out = { segments: segs.length, samples: N, hits, diff, oldUsPerSample: +to.us.toFixed(3), newUsPerSample: +tn.us.toFixed(3), speedup: +(to.us / tn.us).toFixed(1), checksumEqual: to.s === tn.s };
console.log(JSON.stringify(out)); fs.writeFileSync('refs/terrain/core/underpass-index-test.json', JSON.stringify(out, null, 1));
process.exit(diff ? 1 : 0);
