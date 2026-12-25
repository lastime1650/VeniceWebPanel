/** Exercise 51 and 53 through the original map decoders without rendering. */
import './runtime.mjs';
import {ground} from './play-heights.mjs';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import assert from 'node:assert/strict';
globalThis.matchMedia=()=>({matches:false});
globalThis.fetch=async url=>{
  const f=path.resolve('public',url.replace(/^\//,'').split('?')[0]);
  assert.ok(f.startsWith(path.resolve('public')+path.sep));
  return fs.existsSync(f)?new Response(fs.readFileSync(f)):new Response(null,{status:404});
};
THREE.TextureLoader.prototype.load=url=>{assert.ok(fs.existsSync('public'+url));return new THREE.Texture()};
const dir='../../../src/character/world/seoul/';
const {estateGardenIn,estateGardenField,estateGardenStatus}=await import(dir+'estateGarden.ts');
const {estatePlayReady,estatePlayBlocked}=await import(dir+'estatePlay.ts');
const {courtBlock}=await import(dir+'estateCourtPlan.ts');
const {gardenAnnexBlocked,gardenApproachBlocked}=await import(dir+'estateGardenAnnex.ts');
const {openFacBlockersIn,hitOpenBlocker}=await import(dir+'hdFacilities.ts');
const {groveSurvey}=await import(dir+'groveSurvey.ts');
const {coverIn}=await import(dir+'canopy.ts');
await estatePlayReady();
const result={};
for(const [id,x0,z0] of [[51,-22200,0],[53,-5000,-16800]]){
  const {plants}=await estateGardenIn(x0/200,z0/200);
  const snapshot=JSON.stringify(plants);
  const fixed=await openFacBlockersIn(x0-20,z0-20,x0+220,z0+220);
  const hit=(x,z,r)=>!!(hitOpenBlocker(fixed,x,z,r)||estatePlayBlocked(x,z,r)||courtBlock(x,z,r,true)||
    gardenAnnexBlocked(x,z,r)||gardenApproachBlocked(x,z,r));
  const scene=new THREE.Group(),beds=[];
  const test=groveSurvey(scene,x0,z0,plants,ground,beds,hit,hit);
  assert.ok(test,'Protected geometry at '+id);
  const {row,replacement}=test;
  const X=row.x,Z=row.z;
  const b=new THREE.Group();
  assert.equal(groveSurvey(b,x0,z0,plants,ground,[],()=>true,hit),undefined);
  assert.equal(groveSurvey(b,x0,z0,plants,ground,[],hit,()=>true),undefined);
  assert.equal(groveSurvey(b,x0,z0,[],ground,[],hit,hit),undefined);
  assert.equal(b.children.length,0);
  const emitted=scene.children[0].geometry;
  const attr=emitted.attributes.position;
  const vertices=[];
  let min=Infinity,max=-Infinity;
  for(let i=0;i<attr.count;i++){
    const x=attr.getX(i),y=attr.getY(i),z=attr.getZ(i);
    assert.ok(x>=x0&&x<x0+200&&z>=z0&&z<z0+200);
    const lift=y-ground(x,z);min=Math.min(min,lift);max=Math.max(max,lift);
    assert.ok(Number.isFinite(x+y+z)&&!hit(x,z,.015));
    vertices.push([x,z]);
  }
  const g=new THREE.Group();
  const garden={x0,z0,plants:[row],walks:[],edits:[],terminals:[]};
  estateGardenField(g,garden,ground,hit,hit);
  assert.equal(g.userData.groveSurvey,id);
  assert.equal(g.userData.estateGarden.trees,1);
  assert.equal(g.userData.estateGarden.shrubs,beds.length);
  assert.equal(snapshot,JSON.stringify(plants));
  const adjacent=[];
  for(let i=Math.floor((X-12)/200);i<=Math.floor((X+12)/200);i++)
    for(let j=Math.floor((Z-12)/200);j<=Math.floor((Z+12)/200);j++){
      const [c,t]=await Promise.all([coverIn(i,j),estateGardenIn(i,j)]);
      const nearby=(x,z)=>Math.hypot(x-X,z-Z)<16;
      for(const a of c)if(nearby(a.x,a.z))adjacent.push([a.x,a.z,a.r,'SCV1']);
      for(const a of t?.plants??[])if(nearby(a.x,a.z)&&!(a.x===X&&a.z===Z))adjacent.push([a.x,a.z,a.d/2,'SCG1']);
    }
  result[id]={row,replacement,adjacent,beds,vertices,triangles:attr.count/3,min,max,
    fixtures:fixed.length,guarded:3,unchanged:snapshot===JSON.stringify(plants)};
  assert.equal(estateGardenStatus().errors,0);
  console.log(id,row,replacement,'extra',beds.length,'guards',fixed.length);
}
const f='refs/residence/city/grove-survey.json';
fs.writeFileSync(f+'.tmp',JSON.stringify(result));fs.renameSync(f+'.tmp',f);
