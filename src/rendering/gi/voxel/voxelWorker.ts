// 해석 복셀화 워커 — 칸 꼴을 보관하고 벽돌 일감을 받아 BrickData 를 돌려줌 (배열은 transfer)
//  메시지: {t:'set', src} | {t:'del', key} | {t:'albedo', json} | {t:'jobs', id, jobs:BrickJob[]}  →  {t:'bricks', id, out:[{job, brick}], ms}
import { SourceStore } from './sourceStore.ts';
import { voxelizeBrick } from './analyticVoxelizer.ts';
import { applyMeasuredAlbedo } from './albedo.ts';
import type { BrickJob } from '../clipmap/ClipmapLedger.ts';
import type { BrickData } from './format.ts';

const store = new SourceStore();
type Msg = { t: 'set'; src: import('./primitives.ts').GIChunkSource } | { t: 'del'; key: string } | { t: 'albedo'; json: Parameters<typeof applyMeasuredAlbedo>[0] } | { t: 'jobs'; id: number; jobs: BrickJob[] };

self.onmessage = (ev: MessageEvent<Msg>) => {
  const m = ev.data;
  if (m.t === 'set') { store.set(m.src); return; }
  if (m.t === 'del') { store.delete(m.key); return; }
  if (m.t === 'albedo') { applyMeasuredAlbedo(m.json); return; }
  if (m.t === 'jobs') {
    const t0 = performance.now();
    const out: { job: BrickJob; brick: BrickData }[] = [];
    const tr: ArrayBuffer[] = [];
    for (const job of m.jobs) {
      const brick = voxelizeBrick(store, job.cascade, job.cell, job.bx, job.by, job.bz);
      out.push({ job, brick });
      if (brick.albedoOpacity) tr.push(brick.albedoOpacity.buffer as ArrayBuffer);
      if (brick.normalFlags) tr.push(brick.normalFlags.buffer as ArrayBuffer);
      if (brick.emissive) tr.push(brick.emissive.buffer as ArrayBuffer);
    }
    (self as unknown as Worker).postMessage({ t: 'bricks', id: m.id, out, ms: performance.now() - t0 }, tr);
  }
};
