// Atomic writes into public/ (2026-12-11, orchestrator) — see scripts/render/atomic_write.py for the why.
//  import { atomicCopy, atomicWrite } from '../render/atomic-write.mjs';
//  Write to a temp file in the same folder, then rename over the target (retry while Windows holds it).
//  Order: files others point to first (tiles, models), the index that points to them last; delete stale files after.
import fs from 'node:fs';
import path from 'node:path';

function tmpFor(dst) {
  const d = path.dirname(path.resolve(dst));
  fs.mkdirSync(d, { recursive: true });
  return path.join(d, `.~${path.basename(dst)}.${process.pid}.${Date.now()}.part`);
}
function replaceSync(tmp, dst) {
  // A reader holding dst (vite dev keeps some public files open) makes a plain rename fail on Windows:
  //  then move the held file aside (Node opens with FILE_SHARE_DELETE), put the new one in place, delete the old.
  for (let i = 0; i < 12; i++) {
    try { fs.renameSync(tmp, dst); return; } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
  const aside = `${dst}.~old${process.pid}${Date.now()}`;
  fs.renameSync(dst, aside);
  try { fs.renameSync(tmp, dst); } catch (e) { fs.renameSync(aside, dst); throw e; }
  try { fs.rmSync(aside); } catch { /* still held: harmless */ }
}
export function atomicWrite(dst, data) {
  const tmp = tmpFor(dst);
  try { fs.writeFileSync(tmp, data); replaceSync(tmp, dst); } finally { if (fs.existsSync(tmp)) fs.rmSync(tmp); }
}
export function atomicCopy(src, dst) {
  const tmp = tmpFor(dst);
  try { fs.copyFileSync(src, tmp); replaceSync(tmp, dst); } finally { if (fs.existsSync(tmp)) fs.rmSync(tmp); }
}
