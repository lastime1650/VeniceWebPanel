import './runtime.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
const path='refs/residence/garden-ipark';
const info=JSON.parse(fs.readFileSync(path+'.json','utf8')),stage=process.argv.includes('--stage');
const packed=fs.readFileSync(stage?path+'-stage.bin':'public/seoul-estate-garden/ipark-'+info.key+'.bin');
const raw=zlib.gunzipSync(packed);
assert.equal(createHash('sha256').update(raw).digest('hex').slice(0,12),info.key);
globalThis.fetch=async url=>new Response(fs.readFileSync('public'+url.split('?')[0]));
globalThis.matchMedia=()=>({matches:false});
THREE.TextureLoader.prototype.load=url=>{assert.ok(fs.existsSync('public'+url));return new THREE.Texture()};
const dir='../../../src/character/world/seoul/';
const {decodeEstateGarden,estateGardenIn,estateGardenStatus}=await import(dir+'estateGarden.ts');
const {gardenAnnexBlocked,gardenApproachBlocked}=await import(dir+'estateGardenAnnex.ts');
const {gardenVergeWalk}=await import(dir+'estateGardenVerge.ts');
const {streetReplace}=await import(dir+'estateGardenVergeData.ts');
const chunks=decodeEstateGarden(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength),-5,-11);
const joins=new Map(),shared=new Map();
let triangles=0,points=0,walkJoins=0,joined=0,postWalk=0,postJoins=0;
const street=[],postPairs=new Set(),shrubOverride=[];
for(const c of chunks){
  const matched=stage?undefined:await estateGardenIn(c.x0/200,c.z0/200);
  if(!stage&&(c.edits.length||c.walks.length||c.plants.length))assert.ok(matched);
  assert.equal(c.terminals.length,0);
  for(let k=0;k<c.edits.length;k+=2){
    const n=c.edits[k],x=c.x0+(n%81)*2.5,z=c.z0+Math.floor(n/81)*2.5;
    const id=[x,z].join(',');
    if(x%200!==0&&z%200!==0)continue;
    const prior=shared.get(id)??{count:0,value:c.edits[k+1],need:x%200===0&&z%200===0?4:2};
    assert.equal(prior.value,c.edits[k+1]);
    prior.count++;shared.set(id,prior);
  }
  for(const p of c.plants){
    assert.ok(!gardenAnnexBlocked(p.x,p.z,p.d*.5+.14,p.h));
    if(gardenApproachBlocked(p.x,p.z,p.d*.5+.14))street.push([p.x,p.z]);
    if(p.form>=5&&streetReplace.some(([x,z])=>Math.hypot(p.x-x,p.z-z)<.01))shrubOverride.push([p.x,p.z]);
    if(matched)assert.ok(matched.plants.some(q=>q.x===p.x&&q.z===p.z&&q.h===p.h&&q.d===p.d));
    points++;
  }
  const finalWalk=gardenVergeWalk(c.x0,c.z0,c.walks);
  postWalk+=finalWalk.length/6;
  for(let i=0;i<finalWalk.length;i+=6){
    for(let j=0;j<6;j+=2){
      const p=i+j,q=i+(j+2)%6;
      const x=finalWalk[p],z=finalWalk[p+1],u=finalWalk[q],v=finalWalk[q+1];
      if(!(x===u&&x%200===0||z===v&&z%200===0))continue;
      const id=[x+','+z,u+','+v].sort().join('/');
      postJoins++;
      if(!postPairs.delete(id))postPairs.add(id);
    }
  }
  for(let i=0;i<c.walks.length;i+=6){
    triangles++;
    for(let j=0;j<6;j+=2){
      const p=i+j,q=i+(j+2)%6;
      const x=c.walks[p],z=c.walks[p+1],u=c.walks[q],v=c.walks[q+1];
      if(!(x===u&&x%200===0||z===v&&z%200===0))continue;
      const id=[x+','+z,u+','+v].sort().join('/');
      walkJoins++;
      if(!joins.delete(id))joins.set(id,1);
    }
  }
}
for(const v of shared.values()){assert.equal(v.count,v.need);joined++;}
assert.equal(joins.size,0);
assert.equal(postPairs.size,0);
assert.equal(points,info.trees+info.shrubs);
assert.equal(triangles,info.triangles);
const summary={stage,points,triangles,walkJoins,joined,postWalk,postJoins,street,shrubOverride,errors:estateGardenStatus().errors};
assert.equal(summary.errors,0);
console.log(summary);
const dst=path+(stage?'-stage':'-runtime')+'.json';
fs.writeFileSync(dst+'.tmp',JSON.stringify(summary,null,2));
fs.renameSync(dst+'.tmp',dst);
