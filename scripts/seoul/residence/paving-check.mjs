// Run the actual HD generator with and without ONLY the class-2 mask.
// Both passes use one decoded data set. Every field node is compared.
import './runtime.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import path from 'node:path';
globalThis.fetch=async url=>{
  const p=path.resolve('public',String(url).split('?')[0].replace(/^\//,''));
  assert(p.startsWith(path.resolve('public')+path.sep));
  return fs.existsSync(p)?new Response(fs.readFileSync(p)):new Response(null,{status:404});
};
const dir='../../../src/character/world/seoul/';
const {residencePavingData:mask}=await import(dir+'residencePavingData.ts');
const {hdStreetField}=await import(dir+'hdRoads.ts');
const {SF_N,SF_SIZE}=await import(dir+'streetField.ts');
const digest=v=>createHash('sha256').update(Buffer.from(v.buffer,v.byteOffset,v.byteLength)).digest('hex');
const rows=[],zones=new Map();
let total=0,trimmed=0,invalid=0;
for(const [cell,keys] of Object.entries(mask.cells)){
  const [i,j]=cell.split(',').map(Number);
  delete mask.cells[cell];
  const a=await hdStreetField(i*SF_SIZE,j*SF_SIZE);
  mask.cells[cell]=keys;
  const b=await hdStreetField(i*SF_SIZE,j*SF_SIZE);
  if(!a && !b)continue;
  assert(a&&b&&a.w&&b.w,cell);
  assert.equal(digest(a.d),digest(b.d),cell+' changed lanes');
  assert.equal(digest(a.cov),digest(b.cov),cell+' changed carriageway cover');
  let adjusted=0,changed=0;
  for(let k=0;k<a.w.length;k++){
    const x=a.w[k],y=b.w[k];
    if(y>x+.00001||!Number.isFinite(y))invalid++;
    if(x>0&&y<0){
      changed++;
      assert(b.d[k]>=0 && b.own[k]===1,'erased lane');
    }
    if(x!==y)adjusted++;
  }
  total+=a.w.length;
  trimmed+=changed;
  rows.push({cell,sites:keys.length,adjusted,changed,field:digest(b.d)});
  zones.set(cell,{i,j,a,b});
}
const seam=[];
for (const {i,j,a,b} of zones.values()) for(const [di,dj] of [[1,0],[0,1]]){
  const neighbour=zones.get((i+di)+','+(j+dj));
  const p=neighbour?.b;
  if(!p)continue;
  let max=0,invalid=0,prior=0,worse=0;
  const mismatches=[];
  for(let n=0;n<SF_N;n++){
    const u=di?n*SF_N+SF_N-1:(SF_N-1)*SF_N+n,v=di?n*SF_N:n;
    const err=Math.abs(b.w[u]-p.w[v]);
    max=Math.max(max,err);
    const prev=neighbour.a;
    const before=Math.abs(a.w[u]-prev.w[v]);
    if(before>.01&&(a.w[u]>0||prev.w[v]>0))prior++;
    if(err>.01&&(b.w[u]>0||p.w[v]>0)){
      invalid++;
      if(before<err-.00001)worse++;
      mismatches.push({n,before,err,values:[a.w[u],prev.w[v],b.w[u],p.w[v]]});
    }
  }
  seam.push({i,j,di,dj,max,prior,invalid,worse,mismatches});
}
const result={total,trimmed,invalid,seam,rows};
fs.writeFileSync('refs/residence/paving-check.json',JSON.stringify(result,null,2));
console.log(rows.length,total,trimmed,invalid,'seam nodes',seam.reduce((n,r)=>n+r.invalid,0));
assert.equal(invalid,0);
assert(trimmed>0);
assert.equal(seam.reduce((n,r)=>n+r.worse,0),0);
