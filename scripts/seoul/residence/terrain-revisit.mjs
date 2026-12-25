// A tile at the front of the cache queue was dropped while the missing edge
// of its very own request was loading. This test crosses all tile orientations.
import './runtime.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const {SeoulGround:Old}=await import('../../../backup/residence-20261213-2054/seoul/ground.ts');
const {SeoulGround:Current}=await import('../../../src/character/world/seoul/ground.ts');
const keys=Object.keys(JSON.parse(fs.readFileSync('public/seoul-bld/index.json','utf8')).tiles);
const targets=[[1,-3],[-10,-1],[-5,-11],[-11,-1],[-12,1],[-17,-10],[4,-7],[-9,-4]];
async function run(Version){
  let missing=0,tests=0;
  for(const [i,j] of targets)for (const [u,v] of [[1,0],[-1,0],[0,1],[0,-1]]){
    const t=new Version(),x=(i+.5)*1000,z=(j+.5)*1000;
    const index=await t.ready;
    if(!index.tiles[i+'_'+j]||!index.tiles[(i+u)+'_'+(j+v)])continue;
    await t.ensure(x,z,x,z);
    const got=t.sample(x,z);
    assert.notEqual(got,null);
    const spread=keys.filter(k=>index.tiles[k]&&k!==i+'_'+j&&k!==(i+u)+'_'+(j+v)).slice(0,23);
    for(const k of spread){
      const [a,b]=k.split('_').map(n=>Number(n)*1000+311);
      await t.ensure(a,b,a,b);
    }
    await t.ensure(x,z,x+u*1000,z+v*1000);
    tests++;
    if(t.sample(x,z)!==got || t.sample(x+u*1000,z+v*1000)==null)missing++;
  }
  return {tests,missing};
}
// Simulate a delayed furniture, ramp, landmark or sky request resolving
// between a DEM promise and actual extrusion. Door31 exposed this race.
async function burst(Version,protect){
  const probes=[[-4445.897,-18142.148],[-4791.47,-10762.29],[-11120,1370],[2242,-2263],[-1064,-4288],[-19564,-3109]];
  const g=new Version();
  await g.ready;
  const rows=[];
  let peak=0;
  for(const [x,z] of probes){
    if(protect)g.protect(x,z,1230);
    await g.ensure(x-370,z-370,x+370,z+370);
    const start=g.sample(x,z);
    assert.notEqual(start,null);
    await g.ensure(-21600,-4500,-16520,1480);
    peak=Math.max(peak,g.order.length);
    const end=g.sample(x,z);
    rows.push({x,z,start,end});
  }
  return {probes:rows.length,missing:rows.filter(r=>r.end!==r.start).length,peak,rows};
}
const before=await run(Old),after=await run(Current);
const stress={unprotected:await burst(Current,false),protected:await burst(Current,true)};
console.log({before,after,unprotected:stress.unprotected.missing,protected:stress.protected.missing,held:stress.protected.peak});
fs.writeFileSync('refs/residence/terrain-revisit.json',JSON.stringify({before,after,stress},null,2));
assert.equal(after.missing,0);
assert(stress.unprotected.missing>0);
assert.equal(stress.protected.missing,0);
assert(stress.protected.peak<=40);
