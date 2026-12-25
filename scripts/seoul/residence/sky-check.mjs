// Compare the map actually bound to the window material to the decoded footprints.
// Coordinates in X,Z (local metres). RGBA8 contains height, datum, class, levels.
import './runtime.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {atomicWrite} from '../../render/atomic-write.mjs';
const dir='../../../src/character/world/seoul/';
const {ResidenceSky}=await import(dir+'residenceLight.ts');
const {rapidChunk,rapidInfoOf}=await import(dir+'rapidBuildings.ts');
const {SeoulGround}=await import(dir+'ground.ts');
const {inside}=await import(dir+'buildingFaces.ts');
const ground=new SeoulGround(),H=(x,z)=>ground.sample(x,z);
const outline=(pts,h,kind)=>{
  const x=pts.filter((_,i)=>!(i%2)),z=pts.filter((_,i)=>i%2);
  return {pts,kind,h,bb:[Math.min(...x),Math.min(...z),Math.max(...x),Math.max(...z)]};
};
const hash=s=>createHash('sha256').update(s.texture.image.data).digest('hex');
function pixel(s,x,z){
  const {data,width,height}=s.texture.image;
  const u=Math.floor(x-s.extent.x),v=Math.floor(z-s.extent.z);
  if(u<0||u>=width||v<0||v>=height)return null;
  const i=(u+width*v)*4;
  return [...data.subarray(i,i+4)];
}
function record(key,buildings=[],crowns=[],trees=[]){
  return {key,buildings,crowns,trees};
}
const p=new ResidenceSky(-200,-200,18.3),q=new ResidenceSky(-200,-200,18.3);
assert.equal(p.texture.generateMipmaps,false);
const A=record('a',[outline([-12,-50,14,-50,14,-9,-12,-9],42,'apartments')],[{x:-4,z:-12,r:5,h:45},{x:3,z:1,r:3,h:7}]);
const B=record('b',[outline([-23,-19,-8,-19,-8,-2,-23,-2],53,'office')],[],[{x:3,z:1}]);
const C=record('c',[outline([-43,-40,-43,245,-36,245,-36,-40],15,'house')]);
for(const t of [A,B,C])p.ingest(t,()=>23.5);
for(const t of [C,B,A])q.ingest(t,()=>23.5);
assert.equal(hash(p),hash(q),'insertion order');
const v=p.texture.version;
p.ingest(A,()=>23.5);
assert.equal(p.texture.version,v,'idempotent');
assert.deepEqual(pixel(p,-4,-12).slice(0,2),[42,134]);
assert.equal(pixel(p,-10,-11)[0],53);
assert.equal(pixel(p,-38,75)[0],15);
assert.equal(pixel(p,3,1)[2],32);
assert.equal(pixel(p,-49,15)[0],0);
assert.equal(pixel(p,-38,76),null);
let disposed=0;
for(const s of [p,q]){s.texture.addEventListener('dispose',()=>disposed++);s.dispose();}
assert.equal(disposed,2);
const rows=[];
const keys=[[-23,-91],[-24,-54],[-26,-55],[-51,-2],[11,-12],[-57,6],[-4,1],[-107,-10],[-38,-30],[-2,-17],[-9,-6],[-43,-35],[-58,-5]];
const cache=new Map();
async function chunk(i,j){
  const k=i+','+j;
  if(cache.has(k))return cache.get(k);
  const a=record(k);
  for(const [pts,h,low,kind]of await rapidChunk(i,j)??[]){
    if(h<2.15||low>=2.5||['part','roof','carport'].includes(kind))continue;
    a.buildings.push(outline(pts,h,kind));
  }
  cache.set(k,a);
  return a;
}
let total=0,totalRoofs=0,totalHoles=0;
for(const [i,j]of keys){
  const X=i*200,Z=j*200;
  await ground.ensure(X-725,Z-725,X+925,Z+925);
  const sky=new ResidenceSky(X,Z,H(X+100,Z+100));
  const rev=new ResidenceSky(X,Z,H(X+100,Z+100));
  const cells=[];
  for(let a=i-1;a<=i+1;a++)for(let b=j-1;b<=j+1;b++)cells.push(await chunk(a,b));
  for(const c of cells)sky.ingest(c,H);
  for(const c of cells.reverse())rev.ingest(c,H);
  assert.equal(hash(sky),hash(rev),i+'/'+j+' order');
  const faces=cells.flatMap(c=>c.buildings);
  let samples=0,roofs=0,holes=0;
  // Sparse reference grid skips vertex and quantisation boundaries.
  for(let x=X-74.5;x<X+276;x+=6)for(let z=Z-74.5;z<Z+276;z+=6){
    const options=[];
    let inHole=false,edge=false;
    for(const f of faces){
      const [a,b,u,v]=f.bb;
      if(a>x||u<x||b>z||v<z)continue;
      if(!inside(f.pts,x,z))continue;
      if(rapidInfoOf(f.pts)?.holes?.some(r=>inside(r,x,z))){inHole=true;continue;}
      for(let dx of [-.001,.001])for(let dz of [-.001,.001])if(!inside(f.pts,x+dx,z+dz))edge=true;
      const base=H((a+u)*.5,(b+v)*.5);
      if(!Number.isFinite(base))continue;
      options.push(Math.min(255,Math.round(f.h))+Math.max(0,Math.min(255,Math.round(base-sky.extent.y+128))));
    }
    const pix=pixel(sky,x,z);
    if(edge)continue;
    if(options.length){
      assert.equal(pix[0]+pix[1],Math.max(...options),x+' '+z);
      roofs++;
    }else if(inHole){assert.equal(pix[0],0,'filled courtyard');holes++;}
    samples++;
  }
  total+=samples;totalRoofs+=roofs;totalHoles+=holes;
  rows.push({i,j,samples,roofs,holes,faces:faces.length,sha256:hash(sky)});
  sky.dispose();rev.dispose();
}
const result={total,totalRoofs,totalHoles,disposed,orderChecks:keys.length+1,rows};
await atomicWrite('refs/residence/sky-check.json',JSON.stringify(result,null,2));
console.log({total,totalRoofs,totalHoles,disposed,permutations:keys.length+1});
assert(totalRoofs>1200);
