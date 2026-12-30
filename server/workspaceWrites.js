import fs from 'node:fs';
import path from 'node:path';
import {untilAborted} from './runGuard.js';

// Serialize nested and aliased roots as well as identical roots, including undo.
// Promise dependencies only point to older reservations, avoiding lock cycles.
const reservations=new Set();
export function fileKey(file){
  const full=path.resolve(file);
  return process.platform==='win32'?full.toLowerCase():full;
}
function rootKey(root){
  return fileKey(fs.realpathSync.native(root));
}
const contains=(a,b)=>a===b||b.startsWith(a.endsWith(path.sep)?a:a+path.sep);
export async function withWorkspaceWrite(roots,fn,signal){
  const paths=[...new Set([roots].flat().map(rootKey))];
  const blockers=[...reservations].filter(r=>r.paths.some(a=>paths.some(b=>contains(a,b)||contains(b,a))));
  let release;
  const reservation={paths,done:new Promise(resolve=>{release=resolve})};
  reservations.add(reservation);
  try{
    await untilAborted(Promise.all(blockers.map(r=>r.done)),signal); // Stop also ends the wait for another session's write
    return await fn();
  }finally{
    reservations.delete(reservation);
    release();
  }
}

export function checkReadVersion(ctx,file,actual){
  const prev=ctx.observedFiles?.get(fileKey(file));
  if(prev!==undefined&&prev!==actual)throw Error('Source changed since the last read. Re-read and reconcile before editing: '+path.basename(file));
}
export function observedVersion(ctx,file){
  const beforeHash=ctx.observedFiles?.get(fileKey(file));
  if(beforeHash===undefined)return ctx.approvedVersion;
  if(ctx.approvedVersion){
    checkReadVersion(ctx,file,ctx.approvedVersion.beforeHash);
    return ctx.approvedVersion;
  }
  return {resolved:file,beforeHash};
}
