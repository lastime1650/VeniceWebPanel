/** Production module probes, no page, DOM, server, network or rendering. */
import './runtime.mjs';
import {ground} from './play-heights.mjs';
import fs from 'node:fs';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const prior=process.argv.includes('--prior');
const replay=process.argv.includes('--replay');
const guarded=process.argv.includes('--guarded')||replay;
const backup=path.resolve('backup/residence-city-20261214-0313/seoul');
const output='refs/residence/city/grove-'+(replay?(prior?'replay-prior':'replay-updated'):prior?'prior':guarded?'guarded':'updated')+'.json';
if(prior)registerHooks({resolve(spec,context,next){
  if(spec.startsWith('./estate')||spec.startsWith('./tree')||spec.startsWith('./hd')){
    const file=path.join(backup,spec+'.ts');
    const p=pathToFileURL(backup).href;
    if(context.parentURL.startsWith(p)&&fs.existsSync(file))return {url:pathToFileURL(file).href,shortCircuit:true};
  }
  if(context.parentURL.startsWith(pathToFileURL(backup).href)&&spec.startsWith('.')){
    const file=path.resolve('src/character/world/seoul',spec+'.ts');
    if(fs.existsSync(file))return {url:pathToFileURL(file).href,shortCircuit:true};
  }
  return next(spec,context);
}});
globalThis.matchMedia=()=>({matches:false});
globalThis.fetch=async url=>{
  const f='public'+url.split('?')[0];
  return fs.existsSync(f)?new Response(fs.readFileSync(f)):new Response(null,{status:404});
};
THREE.TextureLoader.prototype.load=url=>{assert.ok(fs.existsSync('public'+url));return new THREE.Texture()};
const dir=prior?pathToFileURL(backup).href+'/':'../../../src/character/world/seoul/';
const {addUnderstory,updateEstateGarden}=await import(dir+'estateGardenPlants.ts');
const {courtBeds}=await import(dir+'estateCourtBeds.ts');
const {courtSoils}=await import(dir+'estateCourtSoil.ts');
const {Rods}=await import(dir+'estateGardenKit.ts');
const {courtBlock,courtTerrain}=await import(dir+'estateCourtPlan.ts');
const {hitOpenBlocker,openFacBlockersIn}=await import(dir+'hdFacilities.ts');
const {estatePlayReady,estatePlayBlocked}=await import(dir+'estatePlay.ts');
if(guarded)await estatePlayReady();
const atlas={},M=new THREE.Matrix4(),C=new THREE.Color(),forms=[];
for(let j=0;j<3;j++){
  const root=new THREE.Group(),items=Array.from({length:25},(_,id)=>({
    x:2*(id%5),z:2*Math.floor(id/5),y:0,form:5,source:3,d:1.5,h:[.58,.33,.91][j],ry:1.772*id
  }));
  addUnderstory(root,items,()=>0);updateEstateGarden(root,new THREE.Vector3(4,1.41,4));
  for(const mesh of root.children){
    const geo=mesh.geometry,xy=geo.getAttribute('position');
    if(!mesh.name.includes('shrub-branches')&&!mesh.name.includes('shrub-leaves'))continue;
    const id=mesh.name+'-'+j;
    if(!atlas[id]||mesh.count>atlas[id].count)atlas[id]={position:[...xy.array],uv:[...geo.getAttribute('uv').array],faces:[...geo.index.array],count:mesh.count};
    for(let k=0;k<mesh.count;k++){
      mesh.getMatrixAt(k,M);mesh.getColorAt(k,C);
      forms.push({id,color:C.toArray(),matrix:[...M.elements]});
    }
  }
}
const soils=new Map(),beds=[],trees=[],details={},plot=[];
for(const s of courtSoils)for(let x=Math.floor(s.bb[0]/200);x<=Math.floor(s.bb[2]/200);x++)
 for(let z=Math.floor(s.bb[1]/200);z<=Math.floor(s.bb[3]/200);z++)soils.set(x+','+z,[200*x,200*z]);
for(const [x,z]of soils.values()){
  const root=new THREE.Group(),list={},row=[];
  const fixed=guarded?await openFacBlockersIn(x-30,z-30,x+230,z+230):[];
  const avoid=(u,v,r)=>!!(hitOpenBlocker(fixed,u,v,r)||courtBlock(u,v,r)||estatePlayBlocked(u,v,r));
  const H=(u,v)=>courtTerrain(u,v,ground(u,v));
  courtBeds(root,x,z,guarded?H:ground,row,list,new Rods(),new Rods(),guarded?avoid:()=>false);
  if(replay&&row.length){
    const g=new THREE.Group();
    addUnderstory(g,row,H);plot.push(g);
  }
  const covers={};
  for(const o of root.children){
    const attr=o.geometry.getAttribute('color');
    if(!attr)continue;
    const out=[];
    const p=o.geometry.getAttribute('position');
    for(let i=0;i<attr.count;i++)out.push([p.getX(i),p.getY(i),p.getZ(i),attr.getX(i),attr.getY(i),attr.getZ(i)].map(q=>+q.toFixed(4)));
    covers[o.name]={active:o.material.vertexColors,vertices:out};
  }
  details[x+','+z]={...root.userData.courtBeds,covers};
  for(const p of row)assert.ok(p.x>=x&&p.z>=z&&p.x<x+200&&p.z<z+200);
  beds.push(...row);trees.push(...Object.values(list).flat());
}
let out={prior,guarded,atlas,forms,beds,trees,details};
if(replay){
  const {loadTree}=await import(dir+'treeModels.ts');
  const scene=JSON.parse(fs.readFileSync('refs/residence/dist/qa.json'));
  const views=scene.shots.filter(s=>['rv-p023-329','rv-p127-000','rv-p095-060','rv-p016-284'].includes(s.pose[0]))
    .map(({pose})=>pose.slice(0,4));
  for(const s of courtSoils){
    const [u,v]=s.roots[0],[x,z]=s.point(u,v);
    views.push([s.id,x,courtTerrain(x,z,ground(x,z))+1.62,z]);
  }
  const park=new THREE.Vector3(1e4,1e4,2e4);
  for(const g of plot)updateEstateGarden(g,new THREE.Vector3(views[0][1],views[0][2],views[0][3]));
  await loadTree('shrub_04',1);await new Promise(r=>setImmediate(r));
  function scan(eye){
    const values={meshes:0,instances:0,triangles:0,groups:{},fingerprint:''};
    const hash=crypto.createHash('sha256');
    for(const g of plot){
      updateEstateGarden(g,eye);
      const rows=g.children.filter(o=>o.visible&&o.count).sort((a,b)=>a.name.localeCompare(b.name));
      for(const o of rows){
        const n=o.geometry.getIndex().count/3*o.count;
        values.meshes++;values.instances+=o.count;values.triangles+=n;
        values.groups[o.name]=(values.groups[o.name]??0)+n;
        const bytes=o.instanceMatrix.array.subarray(0,o.count*16);
        assert.ok(bytes.every(Number.isFinite));
        hash.update(bytes);
        if(o.instanceColor)hash.update(o.instanceColor.array.subarray(0,3*o.count));
      }
    }
    values.fingerprint=hash.digest('hex');return values;
  }
  const samples={};
  for(const [name,x,y,z]of views){
    const eye=new THREE.Vector3(x,y,z);
    const first=scan(eye);
    assert.equal(scan(park).triangles,0);
    assert.deepEqual(scan(eye),first,name);
    samples[name]=first;
  }
  out={prior,guarded,views,samples,note:'Only the understory in the 24 measured plots. Camera-near terrain and all loaded plots counted before frustum rejection.'};
}
fs.writeFileSync(output+'.tmp',JSON.stringify(out));
fs.renameSync(output+'.tmp',output);
console.log({prior,materials:Object.keys(atlas).length,cells:soils.size,beds:beds.length,trees:trees.length});
