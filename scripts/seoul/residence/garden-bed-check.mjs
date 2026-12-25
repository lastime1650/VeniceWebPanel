/** Physical envelopes of the street-level plantings for independent GIS checks. */
import './runtime.mjs';
import {ground} from './play-heights.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const dir='../../../src/character/world/seoul/';
globalThis.matchMedia=()=>({matches:false});
globalThis.fetch=async url=>new Response(fs.readFileSync('public'+url.split('?')[0]));
THREE.TextureLoader.prototype.load=url=>{assert.ok(fs.existsSync('public'+url));return new THREE.Texture()};
const {gardenBeds}=await import(dir+'estateGardenBeds.ts');
const {marginPlanting}=await import(dir+'estateGardenMargins.ts');
const {mapleCourt,mapleFoliage}=await import(dir+'estateGardenMaple.ts');
const {treeField,loadTree}=await import(dir+'treeModels.ts');
const {Rods}=await import(dir+'estateGardenKit.ts');
const {estatePlayReady,estatePlayStatus}=await import(dir+'estatePlay.ts');
const {lagGateRoofs}=await import(dir+'resolvedEstatesGatesData.ts');
const {planeH}=await import(dir+'hdRoads.ts');
await estatePlayReady();
assert.ok(estatePlayStatus().total>5000);
const H=(x,z)=>planeH(ground,x,z);
const sites={};
const groups={
  1:[[-5200,-11000],[-5200,-10800],[-5000,-11000],[-5000,-10800],[-4800,-11000],[-4800,-10800]],
  6:[[1800,-2600],[1800,-2400],[2000,-2600],[2000,-2400]],
  20:[[-9200,-1000]],
  24:[[2200,-2400],[2200,-2200]],45:[[-5000,600]],48:[[-22400,-4400],[-22400,-4200]]
};
for(const [n,tiles]of Object.entries(groups)){
  const beds=[],trees={},mesh={};
  for(const [x,z]of tiles){
    const root=new THREE.Group();
    if(+n===20)mapleCourt(root,H,H,beds,new Rods(),new Rods(),trees,()=>false);
    else if(+n<45)gardenBeds(root,x,z,H,beds,trees,new Rods(),new Rods(),()=>false);
    else marginPlanting(root,x,z,H,beds,trees,()=>false);
    if(+n===20){
      const specimens=root.userData.mapleConifers;
      assert.equal(specimens.length,9);
      for(const [x,z,r,h] of specimens)(trees.cypress??=[]).push({x,z,y:H(x,z)+.165,h,cw:r*2,form:'columnar'});
    }
    for(const item of root.children){
      const a=item.geometry.getAttribute('position');
      assert.ok(a.array.every(Number.isFinite));
      const points=(mesh[item.name]??=[]);
      for(let i=0;i<a.count;i++)points.push([a.getX(i),a.getZ(i)]);
    }
  }
  const planted=Object.values(trees).flat();
  if(+n===20){
    for(const [name,items] of Object.entries(trees)){
      if(name==='cypress')continue;
      assert.ok(name.startsWith('maple:'));
      const model=name.slice(6);
      const shared=(await loadTree(model,1)).parts.find(p=>p.leaves).mat;
      const state=[shared.alphaTest,...shared.color.toArray()];
      const field=treeField(model,items,{tiers:[{lod:1,r:38,max:8}],shadow:false});
      mapleFoliage(field);
      await new Promise(r=>setImmediate(r));
      const part=field.getObjectByName('tree0:leaves');
      assert.ok(part&&part.material!==shared);
      assert.equal(part.material.alphaTest,.545);
      assert.deepEqual([shared.alphaTest,...shared.color.toArray()],state);
      assert.deepEqual(part.material.color.toArray(),[1.09,1.31,.77]);
    }
  }
  assert.ok([...beds,...planted].every(p=>Number.isFinite(p.x+p.y+p.z+p.h)));
  console.log(n,beds.length,planted.length);
  sites[n]={beds,planted,mesh};
}
const path='refs/residence/garden-bed-check.json';
fs.writeFileSync(path+'.tmp',JSON.stringify({lagGateRoofs,sites}));
fs.renameSync(path+'.tmp',path);
