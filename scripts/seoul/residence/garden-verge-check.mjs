/** Exercise final per-cell ownership and collect actual vertex envelopes. */
import './runtime.mjs';
import {ground} from './play-heights.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const dir='../../../src/character/world/seoul/';
globalThis.matchMedia=()=>({matches:false});
globalThis.fetch=async url=>new Response(fs.readFileSync('public'+url.split('?')[0]));
THREE.TextureLoader.prototype.load=url=>{assert.ok(fs.existsSync('public'+url));return new THREE.Texture()};
const {estateGardenIn,estateGardenStatus}=await import(dir+'estateGarden.ts');
const {gardenVerge,gardenVergeWalk}=await import(dir+'estateGardenVerge.ts');
const {streetPlants,streetJoin}=await import(dir+'estateGardenVergeData.ts');
const {Rods}=await import(dir+'estateGardenKit.ts');
const {planeH}=await import(dir+'hdRoads.ts');
const H=(x,z)=>planeH(ground,x,z);
const summary={},props={},walks={};
const seen=new Map(),border=new Map();
for(const key of new Set([...Object.keys(streetPlants),...Object.keys(streetJoin)])){
  const [x,z]=key.split(',').map(Number);
  const c=await estateGardenIn(x/200,z/200);
  assert.ok(c,key);
  const after=gardenVergeWalk(x,z,c.walks);
  const diff=(after.length-c.walks.length)/6;
  const edits=Object.values(streetJoin[key]??{});
  assert.equal(diff,edits.reduce((k,row)=>k+row.length/6-1,0));
  if(edits.length)walks[key]={faces:after,delta:diff,ends:c.terminals};
  if(!streetPlants[key])continue;
  const source=streetPlants[key];
  for(const n of new Set(source.map(row=>row[0]))){
  streetPlants[key]=source.filter(row=>row[0]===n);
  const row=summary[n]??={cells:0,trees:0,shrubs:0,sections:0,area:0,rail:0,thinUV:0,triangles:0,stakes:0};
  const detail=props[n]??={plants:[],sections:[],feet:[],stones:[],paths:[]};
  const beds=[],trees={},g=new THREE.Group(),posts=new Rods();
  const count=gardenVerge(g,x,z,H,beds,trees,posts,new Rods(),()=>false);
  const planted=Object.values(trees).flat();
  assert.equal(planted.length,count);
  assert.ok([...beds,...planted].every(p=>Number.isFinite(p.x+p.y+p.z+p.h)));
  row.cells++;row.trees+=count;row.shrubs+=beds.length;
  row.sections+=g.userData.estateVerge.sections;
  row.rail+=g.userData.estateVerge.railM;
  detail.plants.push(...[...beds,...planted].map(p=>[p.x,p.z,p.y,p.d ? .5*p.d : .21,p.cw ? .5*p.cw : 0]));
  for(const mat of posts.transforms){
    const p=new THREE.Vector3(0,-.5,0).applyMatrix4(mat);
    detail.feet.push([p.x,p.z,p.y]);row.stakes++;
  }
  for(const mesh of g.children){
    if(mesh.isInstancedMesh){assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));continue;}
    const a=mesh.geometry.getAttribute('position'),uv=mesh.geometry.getAttribute('uv');
    assert.ok(a.array.every(Number.isFinite));
    for(let i=0;i<a.count;i+=3){
      const u=new THREE.Vector2().fromBufferAttribute(uv,i);
      const v=new THREE.Vector2().fromBufferAttribute(uv,i+1).sub(u);
      const w=new THREE.Vector2().fromBufferAttribute(uv,i+2).sub(u);
      if(Math.abs(v.cross(w))<1e-10)row.thinUV++;
      row.triangles++;
      if(mesh.name.endsWith('rock'))detail.stones.push(...a.array.slice(3*i,3*i+9));
      if(mesh.name.endsWith('block'))detail.paths.push(...a.array.slice(3*i,3*i+9));
      if(mesh.name.endsWith('rim')||mesh.name.endsWith('rock'))continue;
      detail.sections.push(...a.array.slice(3*i,3*i+9));
      for(let j=0;j<3;j++){
        const v=i+j,id=a.getX(v)+','+a.getZ(v),y=a.getY(v);
        const prior=seen.get(id);
        if(prior!==undefined)assert.ok(Math.abs(prior-y)<.002,id+' '+prior+' '+y);
        seen.set(id,y);
        const cell=border.get(id)??new Set();
        cell.add(key);border.set(id,cell);
      }
      row.area+=Math.abs((a.getX(i+1)-a.getX(i))*(a.getZ(i+2)-a.getZ(i))-
        (a.getZ(i+1)-a.getZ(i))*(a.getX(i+2)-a.getX(i)))*.5;
    }
  }
  }
  streetPlants[key]=source;
}
const joins=[...border.values()].filter(a=>a.size>1).length;
assert.equal(estateGardenStatus().errors,0);
for(const [key,r]of Object.entries(summary)){
  r.area=+r.area.toFixed(3);r.rail=+r.rail.toFixed(3);
  console.log(key,r.trees,r.shrubs,r.area,r.rail,r.triangles,r.thinUV);
}
console.log('seams',joins,'paths',Object.fromEntries(Object.entries(walks).map(([k,w])=>[k,w.delta])));
const target='refs/residence/garden-verge-';
for(const [name,record]of Object.entries({runtime:{summary,joins},footprints:{props,walks}})){
  fs.writeFileSync(target+name+'.json.tmp',JSON.stringify(record));
  fs.renameSync(target+name+'.json.tmp',target+name+'.json');
}
