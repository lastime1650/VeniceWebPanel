// Geometry-only review. Uses the shipped TypeScript modules and local SBLD files, no WebGL context.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';
import * as THREE from 'three';

registerHooks({
  resolve(spec, parent, next) {
    if (spec.startsWith('.') && parent.parentURL?.endsWith('.ts')) {
      const url = new URL(spec + '.ts', parent.parentURL);
      if (existsSync(url)) return {url: url.href, shortCircuit: true};
    }
    return next(spec, parent);
  },
  load(url, context, next) {
    if (url.endsWith('.ts')) {
      const options = {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext};
      const source = ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:options}).outputText;
      return {format:'module',source,shortCircuit:true};
    }
    return next(url,context);
  }
});
const local = path => readFileSync('public/' + path);
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
globalThis.location={search:''};
globalThis.fetch = async path => {
  if(path.startsWith('/seoul-open-fac/'))return {ok:true,json:()=>JSON.parse(local(path.slice(1)).toString())};
  assert.match(path,/^\/seoul-(bld(-dong)?|ground)\/([-_0-9]+\.bin|index\.json)/);
  const blob = local(path.slice(1).split('?')[0]);
  return {ok:true, arrayBuffer:()=>blob.buffer.slice(blob.byteOffset,blob.byteOffset + blob.byteLength),
    json:()=>JSON.parse(blob.toString())};
};

// Compile the two pure blocker routines with their original loader; leave the rest of the browser scene untouched.

const {skylineTile,rapidChunk,rapidInfoOf}=await import('../../../src/character/world/seoul/rapidBuildings.ts');
const {applyApprovedHeights}=await import('../../../src/character/world/seoul/resolvedEstatesHeight.ts');
const {approvedHeightData}=await import('../../../src/character/world/seoul/resolvedEstatesHeightData.ts');
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const source=read('refs/residence/reconcile-heights.json');
const groups=new Map(),summary={included:0,held:0,chunks:0,tiles:0,maxError:0,observed:[]};
for(const key of Object.keys(approvedHeightData)){
  const rejected={key};
  applyApprovedHeights(rejected,'bad');
  assert.deepEqual(rejected,{key});
  const t=await skylineTile(key);
  assert(t);
  for(const [index,floors,oldFlags,oldYear,oldH,approved,year] of approvedHeightData[key][1]){
    const r=source.updated.find(x=>x.key===key&&x.index===index);
    assert(r);
    assert(!t.titles?.has(index));
    assert.equal(t.h[index],approved,key+'/'+index);
    assert.equal(t.flags[index],(oldFlags&~16)|8);
    assert.equal(t.year[index],year);
    assert.equal(t.small[index*8+2],floors);
    assert.equal(t.minH[index],0);
    // Mutated origin rows must not be overwritten.
    const stub={key,n:t.n,h:[],minH:[],year:[],small:[],flags:[],cx:[]};
    stub.h[index]=oldH+1;stub.flags[index]=oldFlags;stub.minH[index]=0;stub.year[index]=oldYear;stub.small[index*8+2]=floors;stub.small[index*8]=1;stub.cx[index]=1;
    applyApprovedHeights(stub,r.digest);
    assert.equal(stub.h[index],oldH+1);
    const a=t.vertStart[t.ringStart[index]],b=t.vertStart[t.ringStart[index]+1];
    const shape=Array.from(t.verts.slice(2*a,2*b),(x,i)=>(i%2?t.oz:t.ox)+x*.05);
    const k=[Math.floor(t.cx[index]/200),Math.floor(t.cz[index]/200)].join(',');
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push({shape,r});
  }
  summary.tiles++;
}
for(const [k,group] of groups){
  const rows=await rapidChunk(...k.split(',').map(Number));
  assert(rows);
  for(const {shape,r}of group){
    const same=rows.filter(([pts])=>shape.length===pts.length&&shape.every((x,i)=>Math.abs(pts[i]-x)<.00001));
    assert.equal(same.length,1,r.site+'/'+r.block);
    const [pts,h,min,kind,name,_,floor]=same[0],info=rapidInfoOf(pts);
    assert.equal(min,0);
    assert.equal(name,r.name);
    assert.equal(floor,r.floors);
    assert.equal(info.dong,r.block);
    assert.equal(info.year,Number(r.date.slice(0,4)));
    assert.equal(info.flags,(r.original.flags&~16)|8);
    assert(Math.abs(h-r.height)<.000001);
    summary.included++;
    summary.maxError=Math.max(summary.maxError,Math.abs(h-r.height));
    summary.observed.push({key:r.key,index:r.index,chunk:k,dong:r.block,year:info.year,height:h});
  }
}
for(const r of source.held){
  const tile=await skylineTile(r.key);
  assert.equal(tile.h[r.index],r.original.h,r.site);
  assert.equal(tile.year[r.index],r.original.year);
  assert.equal(tile.flags[r.index],r.original.flags);
  summary.held++;
}
summary.chunks=groups.size;
summary.maxError=Number(summary.maxError.toFixed(4));
assert.equal(summary.included,source.included);
assert.equal(summary.included+summary.held,source.candidates);
writeFileSync('refs/residence/reconcile-height-check.json',JSON.stringify(summary));
console.log(JSON.stringify({...summary,observed:undefined}));
