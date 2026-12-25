// Validate the real decoder. The only runtime substitutions are local reads.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import * as THREE from 'three';
import {decoder,digest,base,record,read,write} from './refine-loader.mjs';

const complete=!process.argv.includes('--isolated');
const {skylineTile,rapidChunk,rapidInfoOf,RAPID_KINDS}=await decoder(false,!complete);
const {registryRefine}=await import('../../../src/character/world/seoul/registryRefine.ts');
const {registryPatches}=await import('../../../src/character/world/seoul/registryRefineData.ts');
const plans=read(base+'decisions.json'),extra=read(base+'footprints.json');
const tiles=read(base+'live.json').tiles, labels=read('public/seoul-bld/index.json').tiles;
const other='refs/residence/city/locator-decisions.json',foreign=new Set();
if(existsSync(other)){
  const doc=read(other);for(const r of doc.records)if(['updated','added'].includes(r.action))foreign.add(r.key+'/'+r.index);
}
const foreignTitles=foreign.size,foreignAppends=new Map();
if(complete){
  const {registryLocatorData,registryAdel,registryPair}=await import('../../../src/character/world/seoul/registryLocatorData.ts');
  for(const [k,[,records]]of Object.entries(registryLocatorData))for(const row of records)foreign.add(k+'/'+row[0]);
  for(const [key,data] of Object.entries(registryAdel)){
    foreignAppends.set(key,[data.before,data.add.length]);
    data.add.forEach((_,i)=>foreign.add(key+'/'+(data.before+i)));
  }
  foreignAppends.set(registryPair.key,[registryPair.before,1]);
  foreign.add(registryPair.key+'/'+registryPair.before);
}
const expected=new Map();
for(const r of plans.records)if(r.action==='updated')expected.set(r.key+'/'+r.index,r);
for(const r of extra.additions)expected.set(r.key+'/'+r.index,{...r,after:{kind:r.kind,year:r.year,label:r.dong||null,name:r.site,height:r.height,floors:r.floors}});
assert.equal(expected.size,plans.stats.counts.updated+extra.additions.length);
assert(!foreign.has('2_0/1473'));
for(const k of expected.keys())assert(!foreign.has(k),'other registry collision '+k);
const rows=[],seams=[],chunks=new Map();
const signature=t=>createHash('sha256').update([t.n,JSON.stringify([...t.titles??[]]),JSON.stringify(t.names)].join('|')).update(t.ringStart).update(t.vertStart)
 .update(t.verts).update(t.h).update(t.minH).update(t.flags).update(t.year).update(t.small).update(t.name).update(t.cx).update(t.cz).digest('hex');
let total=0,guards=0,protectedRows=0,residual=0,largestRoofError=0;
function points(t,i){
  const v=t.vertStart[t.ringStart[i]],end=t.vertStart[t.ringStart[i]+1];
  return Array.from(t.verts.subarray(v*2,end*2),(x,j)=>(j%2?t.oz:t.ox)+x*.05);
}
const same=(a,b)=>a.length===b.length&&a.every((v,j)=>Math.abs(v-b[j])<.00001);
for(const [key,patch] of Object.entries(registryPatches)){
  const t=await skylineTile(key);
  assert(t,key);
  assert.equal(digest(key),patch.digest);
  const ours=patch.n+(patch.append?.length??0);
  const [sourceLength,additional]=foreignAppends.get(key)??[ours,0];
  assert.equal(ours,sourceLength,'foreign input count '+key);
  assert.equal(t.n,ours+additional,key);
  total+=t.n;
  const before=signature(t);
  registryRefine(t,patch.digest,labels);
  assert.equal(signature(t),before,'second pass '+key);
  // Reassemble only our original rows to ensure digest and stale signature
  // guards protect every selected index without a full second city load.
  const fake={...t,n:patch.n,small:t.small.slice(),h:t.h.slice(),year:t.year.slice(),flags:t.flags.slice(),cx:t.cx.slice(),
    titles:new Map(t.titles),name:t.name.slice(),names:t.names.slice(),verts:t.verts.slice()};
  const guardsToTest=[...patch.changes.map(([src])=>src),...(patch.hide?[patch.hide]:[])];
  for(const [i,h,,flags,year,name,small]of guardsToTest){
    fake.small.set(small,i*8);fake.h[i]=h;fake.flags[i]=flags;fake.year[i]=year;fake.name[i]=name==null?-1:fake.names.indexOf(name);
    fake.titles.delete(i);fake.cx[i]=tiles[key].rows.find(r=>r.index===i).center[0];
  }
  const hash=signature(fake);
  registryRefine(fake,'wrong',labels);
  assert.equal(signature(fake),hash,'bad digest '+key);
  if(patch.append&&['2_0','3_0'].includes(key)){
    const neighbor=key==='2_0'?'3_0':'2_0';
    const trial={...fake,cx:fake.cx.slice(),h:fake.h.slice(),small:fake.small.slice(),flags:fake.flags.slice(),year:fake.year.slice(),titles:new Map(fake.titles),name:fake.name.slice(),names:fake.names.slice()};
    registryRefine(trial,patch.digest,{...labels,[neighbor]:[0,0,'bad']});
    assert.equal(trial.n,patch.n);if(patch.hide)assert(Number.isFinite(trial.cx[1473]));
    seams.push([key,neighbor]);
  }
  for(const [i]of guardsToTest)fake.verts[2*fake.vertStart[fake.ringStart[i]+1]-1]++;
  registryRefine(fake,patch.digest,{});
  for(const [i,h,,flags,year,name,small]of guardsToTest){
    assert.equal(fake.h[i],h);
    assert.equal(fake.year[i],year);
    assert.equal(fake.flags[i],flags);
    assert.equal(fake.small[i*8],small[0]);
    assert(Number.isFinite(fake.cx[i]));guards++;
  }
  for(const source of tiles[key].rows){
    const id=key+'/'+source.index;
    if(expected.has(id)||id==='2_0/1473'||complete&&foreign.has(id))continue;
    const {owner,label,...old}=source;
    assert.deepEqual(record(t,source.index),old,id+' protected row');
    protectedRows++;
  }
  const selected=patch.changes.map(([s])=>s[0]);
  for(let i=patch.n;i<ours;i++)selected.push(i);
  if(patch.hide){assert(!Number.isFinite(t.cx[1473]));selected.push(1473)}
  for(const i of selected){
    const id=key+'/'+i,entry=expected.get(id),hidden=id==='2_0/1473';
    const owner=hidden?tiles[key].rows.find(x=>x.index===1473).owner:[Math.floor(t.cx[i]/200),Math.floor(t.cz[i]/200)];
    if(!hidden)assert.deepEqual(owner,entry.chunk,'owner '+id);
    const pts=points(t,i);
    if(entry?.pts)assert(same(pts,entry.pts),id+' geometry');
    if(!hidden&&i<patch.n)assert.deepEqual(record(t,i).rings,tiles[key].rows.find(r=>r.index===i).rings,'outline altered '+id);
    if(!chunks.has(owner.join(',')))chunks.set(owner.join(','),[]);
    chunks.get(owner.join(',')).push({id,entry,pts,hidden,owner});
  }
}
for(const [key,items]of chunks){
  const loaded=await rapidChunk(...key.split(',').map(Number));assert(loaded,key);
  for(const {id,entry,pts,hidden,owner}of items){
    const matches=loaded.filter(r=>same(pts,r[0]));
    if(hidden){assert.equal(matches.length,0,'old merged Songpa block');continue}
    assert.equal(matches.length,1,id+' duplicate');
    const [xy,height,bottom,kind,name,,floors]=matches[0],info=rapidInfoOf(xy),e=entry.after;
    assert.equal(floors,e.floors,id+' floors');assert.equal(bottom,0);
    assert.equal(kind,RAPID_KINDS[e.kind],id+' usage');
    assert.equal(name,e.name,id+' name');assert.equal(info.year,e.year,id+' year');
    assert.equal(info.dong||null,e.label||null,id+' dong');
    if(e.flags!==undefined)assert.equal(info.flags,e.flags);
    const diff=Math.abs(height-e.height);assert(diff<.00001,id+' elevation');
    residual=Math.max(residual,diff);
    let triangulation=null;
    if(entry.pts){
      const outline=[];
      for(let j=0;j<xy.length;j+=2)outline.push(new THREE.Vector2(xy[j],xy[j+1]));
      const tris=THREE.ShapeUtils.triangulateShape(outline,[]);
      const area=tris.reduce((s,[a,b,c])=>s+Math.abs(THREE.ShapeUtils.area([outline[a],outline[b],outline[c]])),0);
      const delta=Math.abs(area-entry.area);
      assert(delta<.0001,id+' roof area '+delta);
      largestRoofError=Math.max(largestRoofError,delta);
      triangulation={triangles:tris.length,area,delta};
    }
    rows.push({pk:entry.pk,key:entry.key,index:entry.index,chunk:owner,height,floors,name,dong:info.dong??null,year:info.year,kind,flags:info.flags,triangulation});
  }
}
assert.equal(rows.length,expected.size);
const summary={complete,tiles:Object.keys(registryPatches).length,tileRows:total,checkedPriorRows:protectedRows,
  verifiedRows:rows.length,uniqueRegistryKeys:new Set(rows.map(v=>v.pk)).size,chunks:chunks.size,changedSignatureTests:guards,
  adjacentTileTests:seams,maxHeightError:residual,largestRoofError,foreignTitles,foreign:foreign.size,collisions:0};
write(complete?'runtime':'isolated',{summary,rows});
console.log(summary);
