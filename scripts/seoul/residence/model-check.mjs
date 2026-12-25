import './runtime.mjs';
import fs from 'node:fs';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {atomicWrite} from '../../render/atomic-write.mjs';
const {bindCourtModel}=await import('../../../src/character/world/seoul/courtModels.ts');
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
const ctx={save(){},restore(){},fillText(){},translate(){},scale(){},measureText(){return{width:120}}};
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const base='refs/residence/models/',result={};
for(const name of ['ricenz','jangseung']){
  const path=base+name+'.glb';
  const src=fs.readFileSync(path),plan=JSON.parse(fs.readFileSync(base+name+'.json'));
  const {scene}=await new GLTFLoader().parseAsync(src.buffer.slice(src.byteOffset,src.byteOffset+src.length),'');
  bindCourtModel(scene);
  const stats=result[name]={meshes:0,triangles:0,offsetM:0,uv:0,linearColor:0};
  scene.updateMatrixWorld(true);
  const point=new THREE.Vector3();
  scene.traverse(m=>{
    if(!(m instanceof THREE.Mesh))return;
    const geo=m.geometry,idx=geo.index,attr=geo.attributes;
    assert(geo.userData.shared&&m.userData.surveyModel);
    const t=plan.layers.find(l=>l.name===m.name);
    assert(t,m.name);
    assert.equal(idx.count,t.idx.length);
    const map=new Map(),key=(x,y,z)=>[x,y,z].map(n=>Math.round(n*1000)).join('_');
    for(const v of t.vertices){
      const k=key(...v);
      if(!map.has(k))map.set(k,[]);
      map.get(k).push(v);
    }
    for(let i=0;i<attr.position.count;i++){
      point.fromBufferAttribute(attr.position,i).applyMatrix4(m.matrixWorld);
      const a=map.get(key(...point.toArray()));
      const matches=a??t.vertices;
      const u=attr.uv.getX(i),v=attr.uv.getY(i);
      let best=Infinity,hit;
      for(const x of matches){
        const d=Math.hypot(point.x-x[0],point.y-x[1],point.z-x[2]);
        const uv=Math.hypot(u-x[3],v-x[4]);
        const rgb=Math.hypot(attr.color.getX(i)-8*x[5],attr.color.getY(i)-8*x[6],attr.color.getZ(i)-8*x[7]);
        const error=d+uv+rgb;
        if(error<best){best=error;hit=[d,uv,rgb];if(error<.0001)break;}
      }
      stats.offsetM=Math.max(stats.offsetM,hit[0]);stats.uv=Math.max(stats.uv,hit[1]);stats.linearColor=Math.max(stats.linearColor,hit[2]);
    }
    stats.meshes++;stats.triangles+=idx.count/3;
  });
  console.log(name,stats);
  assert.equal(stats.meshes,plan.layers.length);
  assert(stats.offsetM<.0001&&stats.uv<.0001&&stats.linearColor<.0002);
  if(process.argv.includes('--publish')){
    const output='public/replica/bld/residence/';
    fs.mkdirSync(output,{recursive:true});
    await atomicWrite(output+name+'.glb',src);
    assert(src.equals(fs.readFileSync(output+name+'.glb')));
  }
}
await atomicWrite(base+'checked.json',JSON.stringify(result,null,2));
