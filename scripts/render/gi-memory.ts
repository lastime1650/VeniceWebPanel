// GI GPU 메모리 칸별 실측 (SPEC §12, 2026-12-14): 칸마다 실제 객체(VoxelGPU·ProbeCascades)를 만들어 할당 배열·텍스처 크기를 더함.
//  반사는 객체가 렌더러를 요구해서 그 bytes() 식을 칸 설정으로 그대로 계산 (아틀라스 1.5S × S·타일 RGBA16F + PMREM 임시 + 캡처 면 + SSR 대상).
//  node scripts/render/gi-memory.mjs  → docs/rendering/baselines/reference/gi-memory.json
import fs from 'node:fs';
import { VoxelGPU } from '../../src/rendering/gi/gpu/VoxelGPU';
import { GIField } from '../../src/rendering/gi/gpu/GILight';
import { ProbeCascades } from '../../src/rendering/gi/gpu/ProbeCascades';
import { vscForTier } from '../../src/rendering/gi/voxel/format';
import { reflectionsForTier } from '../../src/rendering/reflections/HybridReflections';
import { CAPTURE_K } from '../../src/rendering/reflections/ReflectionCaptures';

const BUDGET: Record<number, number> = { 0: 160, 1: 160, 2: 128, 3: 128, 4: 64, 5: 24, 6: 24, 7: 24, 8: 24, 9: 24 };
// 화면 (SSR 대상 크기): 데스크톱 1920×1080, L4 1600×900, 폰 1080×2340 × 렌더 배율 0.75
const SCREEN: Record<number, [number, number]> = { 0: [1920, 1080], 1: [1920, 1080], 2: [1920, 1080], 3: [1920, 1080], 4: [1600, 900], 5: [810, 1755], 6: [810, 1755], 7: [810, 1755], 8: [810, 1755], 9: [810, 1755] };
const DDGI_RAYS = [196e3, 196e3, 98e3, 98e3, 49e3, 12e3, 12e3, 0, 0, 0];
const UPLOADS = [32, 32, 24, 24, 16, 8, 8, 8, 0, 0];
const MB = (b: number) => +(b / 1e6).toFixed(1);
const rows: Record<string, unknown>[] = [];
for (const packed of [false, true]) for (let L = 0; L <= 9; L++) {
  const cfg = vscForTier(L);
  let vsc = 0, ddgi = 0, ddgiDesc = '—', vscDesc = 'GIFallback (VSC 없음)';
  if (cfg) {
    const gpu = new VoxelGPU(cfg, UPLOADS[L]);
    vsc = gpu.bytes();
    vscDesc = `${cfg.cascades.length} × ${cfg.cascades[0].dims.join('×')} (${cfg.cascades.map((c) => c.cell).join('/')} m), 16 B/칸`;
    if (DDGI_RAYS[L] > 0) {
      const grid: [number, number, number] | undefined = L >= 4 ? [24, 8, 24] : undefined;
      const casc = L <= 1 ? 4 : L <= 3 ? 3 : L === 4 ? 2 : 1;
      const pc = new ProbeCascades(gpu, new GIField(gpu), { rays: L === 0 ? 96 : 64, maxPerFrame: L >= 5 ? 256 : 2048, cascades: casc, grid, packed });
      ddgi = pc.bytes();
      ddgiDesc = `${pc.C} × ${pc.pd.join('×')} (간격 ${pc.spacing.join('/')} m), ${packed ? '조도 RGB9E5 4 B·거리 unorm16×2 4 B' : 'vec4 f32 16 B (압축 전)'}`;
    }
  }
  const t = reflectionsForTier(L), tiles = t.captures ? CAPTURE_K + 1 : 1;
  const [sw, sh] = SCREEN[L];
  const refl = t.atlas * 1.5 * t.atlas * tiles * 8 + 256 * 256 * 6 * 8 * 1.34 + (t.captures ? t.face * t.face * 6 * 12 : 0) + (t.ssr ? Math.round(sw * t.ssr.scale) * Math.round(sh * t.ssr.scale) * 8 : 0);
  const total = vsc + ddgi + refl;
  rows.push({ level: L, packed, vscMB: MB(vsc), vsc: vscDesc, ddgiMB: MB(ddgi), ddgi: ddgiDesc, reflMB: MB(refl), refl: `아틀라스 ${t.atlas}×${tiles}${t.captures ? `, 캡처 면 ${t.face}` : ''}${t.ssr ? `, SSR ×${t.ssr.scale} @${sw}×${sh}` : ''}`, totalMB: MB(total), budgetMB: BUDGET[L], ok: total / 1e6 <= BUDGET[L] });
}
for (const r of rows) console.log(JSON.stringify(r));
fs.writeFileSync('docs/rendering/baselines/reference/gi-memory.json', JSON.stringify({ at: new Date().toISOString(), note: 'VSC·DDGI = 객체를 만들어 할당 크기 합 (VoxelGPU.bytes, ProbeCascades.bytes). 반사 = bytes() 식 그대로 칸 설정으로. 발광(칸당 +4 B)은 아직 없음', rows }, null, 1));
