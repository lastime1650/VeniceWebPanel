// 굽기 2단계 (Node, 일꾼 스레드): 칸(복셀) 격자에서 광선을 쏴 하늘 보임 + 되튄 빛을 셈 → public/bake/<area>.vol.{json,bin}
//  node scripts/render/bake-trace.mjs <area> [rays=128] [sunElev=65] [sunAz=200]
//  입력: refs/bake/<area>/vox.bin·vox.json·height.f32·height-alb.bin (bake-volume.mjs 가 브라우저에서 만듦)
//  출력 칸마다 12바이트 (세 3D 텍스처 RGBA8): A = 하늘 보임 L1 (k0, k1*0.5+0.5), B = 하늘빛 되튐 sqrt(rgb/max), 등빛 되튐, C = 햇빛 되튐 sqrt(rgb/max), 해 보임
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const BMAX = 0.3;
const LAMP_DOWN = process.env.BAKE_LAMPDIR === 'down';   // 되튄 빛 인코딩 최대 (단위 하늘·해 1당 평균 복사휘도)

function setup(sh) {
  const { nx, ny, nz } = sh.meta;
  const occ = new Uint8Array(sh.vox.length / 8);
  return { nx, ny, nz, N: nx * ny * nz, vox: sh.vox, height: sh.height, hAlb: sh.hAlb, occ };
}

/** 칸 단위 좌표에서 DDA. 반환: 0 이상 = 맞은 칸, -1 = 하늘로 빠짐, -2 - col = 높이장 기둥에 맞음, -3 = 아래로 빠짐 */
function makeTracer(G, maxT) {
  const { nx, ny, nz, vox, height } = G;
  // 잎 칸 (2026-12-11 렌더 V1, BAKE_LEAF_PASS): 1 m 칸은 잎 카드 하나만 있어도 꽉 찬 칸 → 수관이 통째로 막혀 그 밑(광장·가로수 보도) 하늘빛 0~3 %.
  //  초록·어두운 albedo 칸을 잎으로 보고 빛줄기가 칸마다 확률 LEAF_PASS 로 지나감 (Beer–Lambert: 잎 면적 밀도 0.5 m²/m³ × G 0.5 → e^-0.25 ≈ 0.78 / m,
  //  수관 5~6 m 면 틈 ≈ 20 %, 흐린 날 나무 밑의 보통 값). 잎 칸은 '땅 윗면(colTop)'에도 안 셈. 0 = 끔 (예전 그대로)
  const LEAF_PASS = +(process.env.BAKE_LEAF_PASS || 0);
  const leaf = new Uint8Array(LEAF_PASS > 0 ? nx * ny * nz : 0);
  if (LEAF_PASS > 0) for (let v = 0; v < nx * ny * nz; v++) { if (vox[v * 8] === 0) continue; const r = vox[v * 8 + 1], g = vox[v * 8 + 2], b = vox[v * 8 + 3]; if (g > r * 1.08 && g > b * 1.15 && g < 150) leaf[v] = 1; }
  //  잎 옆(±1 칸) 에서 나가는 빛줄기는 예전처럼 (v16 관문: 수관 속 잎까지 밝아져 p25 잎 ΔE ▲) — 수관 밑 땅·공기만 틈으로 하늘을 봄
  const nearLeaf = new Uint8Array(LEAF_PASS > 0 ? nx * ny * nz : 0);
  if (LEAF_PASS > 0) for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { if (!leaf[(z * ny + y) * nx + x]) continue;
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b, Z = z + c; if (X >= 0 && X < nx && Y >= 0 && Y < ny && Z >= 0 && Z < nz) nearLeaf[(Z * ny + Y) * nx + X] = 1; } }
  // 기둥마다 가장 높은 찬 칸 (땅·덮개 윗면): 이 아래에서 옆으로 빠지거나 멀리 가 버린 빛줄기는 땅속 — 하늘이 아님
  //  (복셀 세상엔 흙이 없어 터널 벽 뒤가 빈 공간: 그냥 두면 벽 틈·터널 길이 방향으로 상자 옆까지 가서 '하늘'로 셈)
  const colTop = new Int16Array(nx * nz).fill(-1);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const v = (z * ny + y) * nx + x; if (vox[v * 8] > 0 && !(LEAF_PASS > 0 && leaf[v])) colTop[z * nx + x] = y; }
  const under = (x, y, z) => y < colTop[z * nx + x];
  return function trace(ox, oy, oz, dx, dy, dz) {
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
    //  땅 위 2 칸 안(수관 밑 바닥·낮은 화단)은 늘 틈으로 봄; 그 위 잎 옆 칸만 예전처럼
    const porous = LEAF_PASS > 0 && x >= 0 && x < nx && y >= 0 && y < ny && z >= 0 && z < nz && (!nearLeaf[(z * ny + y) * nx + x] || y <= colTop[z * nx + x] + 2);
    const key = porous ? (Math.imul(Math.floor((dx + 2) * 4096), 73856093) ^ Math.imul(Math.floor((dy + 2) * 4096), 19349663) ^ Math.imul(Math.floor((dz + 2) * 4096), 83492791) ^ Math.imul(x * 7 + y * 131 + z * 7919, 2654435761)) : 0;
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(1 / dx) : 1e30, tdy = dy !== 0 ? Math.abs(1 / dy) : 1e30, tdz = dz !== 0 ? Math.abs(1 / dz) : 1e30;
    let tx = dx !== 0 ? ((dx > 0 ? x + 1 - ox : ox - x) * tdx) : 1e30;
    let ty = dy !== 0 ? ((dy > 0 ? y + 1 - oy : oy - y) * tdy) : 1e30;
    let tz = dz !== 0 ? ((dz > 0 ? z + 1 - oz : oz - z) * tdz) : 1e30;
    let t = 0;
    while (t < maxT) {
      const px0 = x, pz0 = z;
      if (tx < ty && tx < tz) { x += sx; t = tx; tx += tdx; }
      else if (ty < tz) { y += sy; t = ty; ty += tdy; }
      else { z += sz; t = tz; tz += tdz; }
      if (x < 0 || x >= nx || z < 0 || z >= nz) return y >= 0 && y < ny && under(px0, y, pz0) ? -3 : -1;
      if (y < 0) return -3;
      if (y >= ny) {
        // 격자 위: 높이장 (높은 건물·나무) — 칸 기둥마다 높이 비교
        if (dy <= 0) return -1;
        let px = ox + dx * t, py = oy + dy * t, pz = oz + dz * t;
        const step = 0.7;
        for (let k = 0; k < 400; k++) {
          px += dx * step; py += dy * step; pz += dz * step;
          const ix = Math.floor(px), iz = Math.floor(pz);
          if (ix < 0 || ix >= nx || iz < 0 || iz >= nz) return -1;
          const h = height[iz * nx + ix];
          if (h < -1e8) { if (py > 200) return -1; continue; }
          if (py < h) return -2 - (iz * nx + ix);
          if (py > 200) return -1;
        }
        return -1;
      }
      const v = (z * ny + y) * nx + x;
      if (vox[v * 8] > 0) { if (porous && leaf[v] && hash((v ^ key) >>> 0) < LEAF_PASS) continue; return v; }
    }
    return x >= 0 && x < nx && z >= 0 && z < nz && y >= 0 && y < ny && under(x, y, z) ? -3 : -1;
  };
}

// 구 위의 고른 방향 (피보나치) — 칸마다 돌려서 무늬가 안 생기게
function dirs(n) {
  const out = new Float32Array(n * 3), ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * ga; out.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3); }
  return out;
}
function hash(i) { i = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); i ^= i >>> 13; i = Math.imul(i, 0xc2b2ae35); i ^= i >>> 16; return (i >>> 0) / 4294967296; }

function work(W) {
  const G = { nx: W.meta.nx, ny: W.meta.ny, nz: W.meta.nz, vox: new Uint8Array(W.voxSAB), height: new Float32Array(W.hSAB), hAlb: new Uint8Array(W.hAlbSAB) };
  const trace = makeTracer(G, W.maxT);
  const { nx, ny } = G;
  const cand = new Int32Array(W.candSAB);
  const visK = new Float32Array(W.visSAB);        // 칸마다 k0,k1x,k1y,k1z
  const sunV = new Float32Array(W.sunSAB);        // 표면 칸마다 [앞면 해 보임, 뒷면 해 보임]
  const bnc = new Float32Array(W.bncSAB);         // 칸마다 sky rgb, sun rgb, em
  const prev = new Float32Array(W.prevSAB);       // 이전 되튐 (반복)
  const D = dirs(W.rays), sun = W.sun;
  const albOf = (v, j) => { const a = G.vox[v * 8 + 1 + j] / 255; return a * a; };
  const norOf = (v, j) => (G.vox[v * 8 + 4 + j] - 128) / 127;
  const fAt = (q, n0, n1, n2) => (q < 0 ? 0.5 : Math.min(1, Math.max(0, visK[q * 4] + visK[q * 4 + 1] * n0 + visK[q * 4 + 2] * n1 + visK[q * 4 + 3] * n2)));
  const idx = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= G.nx || y >= G.ny || z >= G.nz ? -1 : (z * G.ny + y) * G.nx + x);
  const free = (q) => (q >= 0 && G.vox[q * 8] === 0 ? q : -1);
  for (let ci = W.from; ci < W.to; ci++) {
    const v = cand[ci];
    if (W.phase === 'sun') {
      // 표면 칸: 앞·뒤 면에서 해 쪽으로
      const x = v % nx, y = Math.floor(v / nx) % ny, z = Math.floor(v / (nx * ny));
      const n = [norOf(v, 0), norOf(v, 1), norOf(v, 2)];
      for (let side = 0; side < 2; side++) {
        const sg = side ? -1 : 1;
        if ((n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]) * sg <= 0) { sunV[v * 2 + side] = 0; continue; }
        let hit = 0;
        for (let k = 0; k < 4; k++) {
          const jx = hash(v * 8 + k) - 0.5, jz = hash(v * 8 + k + 4) - 0.5;
          const ox = x + 0.5 + n[0] * sg * 0.75 + jx * 0.6, oy = y + 0.5 + n[1] * sg * 0.75, oz = z + 0.5 + n[2] * sg * 0.75 + jz * 0.6;
          const r = trace(ox, oy, oz, sun[0], sun[1], sun[2]);
          if (r === -1) hit++;
        }
        sunV[v * 2 + side] = hit / 4;
      }
      continue;
    }
    const x = v % nx, y = Math.floor(v / nx) % ny, z = Math.floor(v / (nx * ny));
    const rot = hash(v) * Math.PI * 2, cr = Math.cos(rot), sr = Math.sin(rot), flip = hash(v + 7) < 0.5 ? -1 : 1;
    let e0 = 0, e1 = 0, e2 = 0, e3 = 0, nh = 0, s0 = 0, s1 = 0, s2 = 0, u0 = 0, u1 = 0, u2 = 0, em = 0;
    for (let k = 0; k < W.rays; k++) {
      const a = D[k * 3], b = D[k * 3 + 1] * flip, c = D[k * 3 + 2];
      const dx = a * cr - c * sr, dy = b, dz = a * sr + c * cr;
      const ox = x + 0.5 + (hash(v * 31 + k) - 0.5) * 0.5, oy = y + 0.5 + (hash(v * 17 + k) - 0.5) * 0.5, oz = z + 0.5 + (hash(v * 13 + k) - 0.5) * 0.5;
      const r = trace(ox, oy, oz, dx, dy, dz);
      if (W.phase === 'vis') {
        if (r === -1 && dy > 0) { e0 += 1; e1 += dx; e2 += dy; e3 += dz; }
        continue;
      }
      // 되튐: 맞은 면이 이쪽으로 내보내는 빛 (단위 하늘·해 1당)
      if (r === -1) continue;
      nh++;
      if (r <= -2 && r !== -3) {   // 높이장 = 높은 건물 벽
        const col = -2 - r, al = [0, 1, 2].map((j) => { const q = G.hAlb[col * 3 + j] / 255; return q * q; });
        s0 += al[0] * 0.5 / Math.PI; s1 += al[1] * 0.5 / Math.PI; s2 += al[2] * 0.5 / Math.PI;
        u0 += al[0] * 0.3 / Math.PI; u1 += al[1] * 0.3 / Math.PI; u2 += al[2] * 0.3 / Math.PI;
        continue;
      }
      if (r === -3) continue;
      let n0 = norOf(r, 0), n1 = norOf(r, 1), n2 = norOf(r, 2), side = 0;
      if (n0 * dx + n1 * dy + n2 * dz > 0) { n0 = -n0; n1 = -n1; n2 = -n2; side = 1; }   // 이쪽을 보는 면
      const rx = r % nx, ry = Math.floor(r / nx) % ny, rz = Math.floor(r / (nx * ny));
      let q = free(idx(rx + Math.round(n0), ry + Math.round(n1), rz + Math.round(n2)));
      // BAKE_FQ=near (A/B, 렌더 세션 2026-12-10): 법선 쪽 칸이 막혔으면 (두꺼운 면·보·기둥 옆) 2칸 앞, 그다음 6 이웃 중 빈 칸 → 없으면 하늘 0.
      //  기본(옛): 0.5 = 반쯤 하늘 → 덮인 터널 천장·벽에 하늘 되튐이 샘 (D.1: 천장 빛이 전부 하늘 되튐)
      let f;
      if (q < 0 && process.env.BAKE_FQ === 'near') {
        q = free(idx(rx + Math.round(2 * n0), ry + Math.round(2 * n1), rz + Math.round(2 * n2)));
        if (q < 0) for (const [ax, ay, az] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { if (ax * n0 + ay * n1 + az * n2 < -0.3) continue; q = free(idx(rx + ax, ry + ay, rz + az)); if (q >= 0) break; }
        f = q < 0 ? 0 : fAt(q, n0, n1, n2);
      } else f = fAt(q, n0, n1, n2);
      const ndl = Math.max(0, n0 * sun[0] + n1 * sun[1] + n2 * sun[2]) * sunV[r * 2 + side];
      const al0 = albOf(r, 0), al1 = albOf(r, 1), al2 = albOf(r, 2);
      const pb = q >= 0 ? q * 7 : -1, o = 1 - f;
      s0 += al0 * (f / Math.PI + (pb >= 0 ? o * prev[pb] : 0)); s1 += al1 * (f / Math.PI + (pb >= 0 ? o * prev[pb + 1] : 0)); s2 += al2 * (f / Math.PI + (pb >= 0 ? o * prev[pb + 2] : 0));
      u0 += al0 * (ndl / Math.PI + (pb >= 0 ? o * prev[pb + 3] : 0)); u1 += al1 * (ndl / Math.PI + (pb >= 0 ? o * prev[pb + 4] : 0)); u2 += al2 * (ndl / Math.PI + (pb >= 0 ? o * prev[pb + 5] : 0));
      // BAKE_LAMPDIR=down (렌더 기능 6, 2026-12-11): 등은 아래를 향한 판 — 위로 가는 빛줄기(dy>0)만 cosθ 로 봄 (옆 벽 칸이 등을 정면으로 봐 1 m 네모 빛 얼룩이 생기던 것)
      const e = G.vox[r * 8 + 7]; const emv = e ? (Math.pow(2, e / 24) - 1) / 64 * (LAMP_DOWN ? 2 * Math.max(0, dy) : 1) : 0;
      em += emv + (al0 + al1 + al2) / 3 * (pb >= 0 ? o * prev[pb + 6] : 0);
    }
    if (W.phase === 'vis') {
      const N = W.rays;
      visK[v * 4] = e0 / N; visK[v * 4 + 1] = (2 * e1) / N; visK[v * 4 + 2] = (2 * e2) / N; visK[v * 4 + 3] = (2 * e3) / N;
    } else {
      const h = Math.max(1, nh);
      bnc.set([s0 / h, s1 / h, s2 / h, u0 / h, u1 / h, u2 / h, em / h], v * 7);
    }
  }
}

if (!isMainThread) { work(workerData); parentPort.postMessage('done'); }
else {
  const [area = 'yangjae', raysArg = '128', elevArg = '65', azArg = '200'] = process.argv.slice(2);
  const IN = path.join('refs', 'bake', area);
  const meta = JSON.parse(fs.readFileSync(path.join(IN, 'vox.json'), 'utf8'));
  const [nx, ny, nz] = meta.dims; meta.nx = nx; meta.ny = ny; meta.nz = nz;
  const N = nx * ny * nz;
  const sab = (bytes) => new SharedArrayBuffer(bytes);
  const voxSAB = sab(N * 8); new Uint8Array(voxSAB).set(fs.readFileSync(path.join(IN, 'vox.bin')));
  const hb = fs.readFileSync(path.join(IN, 'height.f32')); const hSAB = sab(hb.length); new Uint8Array(hSAB).set(hb);
  const ha = fs.readFileSync(path.join(IN, 'height-alb.bin')); const hAlbSAB = sab(ha.length); new Uint8Array(hAlbSAB).set(ha);
  const vox = new Uint8Array(voxSAB);
  const occ = (v) => vox[v * 8] > 0;
  const e = (elevArg * Math.PI) / 180, a = (azArg * Math.PI) / 180;
  const sun = [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];   // street.ts setSunAngles 와 같은 셈 (북 = -z)
  // 후보 칸: 비었고 두 칸 안에 면이 있음
  const near = new Uint8Array(N);
  const surf = [];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const v = (z * ny + y) * nx + x;
    if (!occ(v)) continue;
    surf.push(v);
    for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const X = x + dx, Y = y + dy, Z = z + dz;
      if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
      near[(Z * ny + Y) * nx + X] = 1;
    }
  }
  const candL = []; for (let v = 0; v < N; v++) if (near[v] && !occ(v)) candL.push(v);
  console.log(`grid ${nx}x${ny}x${nz} = ${N}, surface ${surf.length}, candidates ${candL.length}`);
  const candSAB = sab(candL.length * 4); new Int32Array(candSAB).set(candL);
  const surfSAB = sab(surf.length * 4); new Int32Array(surfSAB).set(surf);
  const visSAB = sab(N * 16), sunSAB = sab(N * 8), bncSAB = sab(N * 28), prevSAB = sab(N * 28);
  const T = Math.max(1, os.cpus().length - 2);
  const run = async (phase, listSAB, count) => {
    const t0 = Date.now(), per = Math.ceil(count / T);
    await Promise.all(Array.from({ length: T }, (_, i) => new Promise((ok, no) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { phase, meta, voxSAB, hSAB, hAlbSAB, candSAB: listSAB, visSAB, sunSAB, bncSAB, prevSAB, from: i * per, to: Math.min(count, (i + 1) * per), rays: +raysArg, maxT: 160, sun } });
      w.on('message', ok); w.on('error', no);
    })));
    console.log(`${phase}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  };
  await run('vis', candSAB, candL.length);
  await run('sun', surfSAB, surf.length);
  await run('bounce', candSAB, candL.length);
  new Float32Array(prevSAB).set(new Float32Array(bncSAB));
  await run('bounce', candSAB, candL.length);   // 두 번 되튐
  // 잡음 줄이기: 빈 후보 칸끼리 이웃 평균 (면 칸은 건너지 않음 → 벽 너머로 새지 않음), 두 번
  { const vk = new Float32Array(visSAB), bn = new Float32Array(bncSAB), isC = new Uint8Array(N); for (const v of candL) isC[v] = 1;
    for (let it = 0; it < 2; it++) {
      const nk = vk.slice(), nb = bn.slice();
      for (const v of candL) {
        const x = v % nx, y = Math.floor(v / nx) % ny, z = Math.floor(v / (nx * ny));
        let w = 2; const sK = [0, 1, 2, 3].map((j) => vk[v * 4 + j] * 2), sB = [0, 1, 2, 3, 4, 5, 6].map((j) => bn[v * 7 + j] * 2);
        for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
          const X = x + dx, Y = y + dy, Z = z + dz; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
          const q = (Z * ny + Y) * nx + X; if (!isC[q]) continue;
          w++; for (let j = 0; j < 4; j++) sK[j] += vk[q * 4 + j]; for (let j = 0; j < 7; j++) sB[j] += bn[q * 7 + j];
        }
        for (let j = 0; j < 4; j++) nk[v * 4 + j] = sK[j] / w; for (let j = 0; j < 7; j++) nb[v * 7 + j] = sB[j] / w;
      }
      vk.set(nk); bn.set(nb);
    } }
  // 빈 칸 메우기: 후보가 아닌 칸·면 칸은 이웃 후보의 평균 (몇 번 번짐), 그래도 없으면 탁 트인 하늘
  const visK = new Float32Array(visSAB), bnc = new Float32Array(bncSAB), sunV = new Float32Array(sunSAB);
  const has = new Uint8Array(N); for (const v of candL) has[v] = 1;
  // 면 칸: 법선 쪽(공기 쪽) 빈 칸의 값만 (벽 뒤 막힌 흙 쪽과 섞이면 벽 밑에 얼룩 — 2026-12-09)
  { const done = [];
    for (const v of surf) {
      const x = v % nx, y = Math.floor(v / nx) % ny, z = Math.floor(v / (nx * ny));
      const n0 = (vox[v * 8 + 4] - 128) / 127, n1 = (vox[v * 8 + 5] - 128) / 127, n2 = (vox[v * 8 + 6] - 128) / 127;
      let best = -1, bk = -1;
      for (const sg of [1, -1]) for (const sc of [1, 2]) {
        const X = x + Math.round(n0 * sg * sc), Y = y + Math.round(n1 * sg * sc), Z = z + Math.round(n2 * sg * sc);
        if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
        const q = (Z * ny + Y) * nx + X; if (has[q] !== 1) continue;
        if (visK[q * 4] > bk) { bk = visK[q * 4]; best = q; } break;
      }
      if (best >= 0) done.push([v, best]);
    }
    for (const [v, q] of done) { visK.set(visK.subarray(q * 4, q * 4 + 4), v * 4); bnc.set(bnc.subarray(q * 7, q * 7 + 7), v * 7); has[v] = 2; } }
  for (let it = 0; it < 6; it++) {
    const add = [];
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const v = (z * ny + y) * nx + x; if (has[v]) continue;
      let c = 0; const sK = [0, 0, 0, 0], sB = [0, 0, 0, 0, 0, 0, 0];
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const X = x + dx, Y = y + dy, Z = z + dz; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
        const q = (Z * ny + Y) * nx + X; if (has[q] !== 1) continue;
        c++; for (let j = 0; j < 4; j++) sK[j] += visK[q * 4 + j]; for (let j = 0; j < 7; j++) sB[j] += bnc[q * 7 + j];
      }
      if (c) add.push([v, sK.map((s) => s / c), sB.map((s) => s / c)]);
    }
    for (const [v, k, b] of add) { visK.set(k, v * 4); bnc.set(b, v * 7); has[v] = 1; }
  }
  // 묶기
  const out = new Uint8Array(N * 12);
  const q8 = (x) => Math.max(0, Math.min(255, Math.round(x * 255)));
  const enc = (b) => q8(Math.sqrt(Math.max(0, b) / BMAX));
  let bmax = 0, emax = 0;
  for (let v = 0; v < N; v++) {
    const o = v * 4;
    if (!has[v]) { out.set([q8(0.5), q8(0.5), q8(0.75), q8(0.5)], o); continue; }
    out.set([q8(visK[v * 4]), q8(visK[v * 4 + 1] * 0.5 + 0.5), q8(visK[v * 4 + 2] * 0.5 + 0.5), q8(visK[v * 4 + 3] * 0.5 + 0.5)], o);
    const b = bnc.subarray(v * 7, v * 7 + 7);
    out.set([enc(b[0]), enc(b[1]), enc(b[2]), enc(b[6])], N * 4 + o);
    out.set([enc(b[3]), enc(b[4]), enc(b[5]), q8(occ(v) ? Math.max(sunV[v * 2], sunV[v * 2 + 1]) : 0)], N * 8 + o);
    bmax = Math.max(bmax, b[0], b[1], b[2], b[3], b[4], b[5]); emax = Math.max(emax, b[6]);
  }
  console.log(`bounce max ${bmax.toFixed(3)} (enc max ${BMAX}), lamp bounce max ${emax.toFixed(3)}`);
  const PUB = path.join('refs', 'bake', area, 'pub');   // public/bake 직접 쓰기 대신 단계 폴더 → core-bake-publish.mjs (public 레인, 원자 복사)
  fs.mkdirSync(PUB, { recursive: true });
  // 배포: gzip (브라우저 DecompressionStream 으로 풂) + 폰용 반 해상도 (칸 2 m)
  fs.writeFileSync(path.join(PUB, `${area}.vol.bin.gz`), zlib.gzipSync(out, { level: 9 }));
  { const mx = nx >> 1, my = ny >> 1, mz = nz >> 1, M = mx * my * mz, h = new Uint8Array(M * 12);
    for (let t = 0; t < 3; t++) for (let z = 0; z < mz; z++) for (let y = 0; y < my; y++) for (let x = 0; x < mx; x++) for (let c = 0; c < 4; c++) {
      let sum = 0; for (let k = 0; k < 8; k++) sum += out[t * N * 4 + (((2 * z + (k >> 2)) * ny + 2 * y + ((k >> 1) & 1)) * nx + 2 * x + (k & 1)) * 4 + c];
      h[t * M * 4 + ((z * my + y) * mx + x) * 4 + c] = Math.round(sum / 8);
    }
    fs.writeFileSync(path.join(PUB, `${area}.half.vol.bin.gz`), zlib.gzipSync(h, { level: 9 }));
    fs.writeFileSync(path.join(PUB, `${area}.half.vol.json`), JSON.stringify({ min: meta.min, dims: [mx, my, mz], cell: meta.cell * 2, bmax: BMAX, sun: { elev: +elevArg, az: +azArg } })); }
  fs.writeFileSync(path.join(PUB, `${area}.vol.json`), JSON.stringify({ min: meta.min, dims: meta.dims, cell: meta.cell, bmax: BMAX, sun: { elev: +elevArg, az: +azArg }, rays: +raysArg, made: new Date().toISOString(), query: meta.query ?? '', ground: meta.ground ?? null, layout: 'A(k0,k1) | B(sky bounce rgb, lamp) | C(sun bounce rgb, sunvis) — each RGBA8 x-fastest' }));
  console.log(`wrote ${PUB}/${area}.vol.* — publish: RENDER_LANE=public node scripts/render/render-lock.mjs run -- node scripts/render/core-bake-publish.mjs ${area}`);
}
