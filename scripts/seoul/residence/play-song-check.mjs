/** Reuse the real loader and Three.js geometry. No images, DOM, renderer or network. */
import './runtime.mjs';
import {ground} from './play-heights.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const dir='../../../src/character/world/seoul/';
globalThis.matchMedia=()=>({matches:false});
globalThis.fetch=async url=>{
  const path='public'+url.split('?')[0];
  return fs.existsSync(path)?new Response(fs.readFileSync(path)):new Response(null,{status:404});
};
THREE.TextureLoader.prototype.load=url=>{assert.ok(fs.existsSync('public'+url));return new THREE.Texture()};
const {addEstatePlay,estatePlayReady,estatePlayBlocked}=await import(dir+'estatePlayStore.ts');
const {playEnvelope}=await import(dir+'estatePlayHardware.ts');
const {loadTree}=await import(dir+'treeModels.ts');
const {planeH,hdCovers,hdStreetField}=await import(dir+'hdRoads.ts');
const H=(x,z)=>planeH(ground,x,z);
const field=await hdStreetField(-4000,-6000);
await estatePlayReady();
const g=new THREE.Group();
addEstatePlay(g,-4000,-6000,H,(x,z,r)=>hdCovers(field,x,z,r));
const mesh={},sizes={};
const vertex=new THREE.Vector3(),tx=new THREE.Matrix4();
for(const obj of g.children){
  if(!obj.isMesh)continue;
  const geom=obj.geometry,pos=geom.getAttribute('position');
  const points=[];
  let min=99,max=-99;
  for(let j=0;j<(obj.isInstancedMesh?obj.count:1);j++){
    if(obj.isInstancedMesh)obj.getMatrixAt(j,tx);
    else tx.identity();
    for(let k=0;k<(geom.index?.count??pos.count);k++){
      vertex.fromBufferAttribute(pos,geom.index?.getX(k)??k).applyMatrix4(tx);
      const {x,y,z}=vertex;
      assert.ok(Number.isFinite(x+y+z));
      if(x< -3921||x> -3877||z< -5968||z> -5931)continue;
      const h=y-H(x,z);
      min=Math.min(min,h);
      max=Math.max(max,h);
      points.push([+x.toFixed(4),+z.toFixed(4)]);
    }
  }
  if(!points.length)continue;
  assert.equal(points.length%3,0);
  mesh[obj.name]=points;
  sizes[obj.name]=[+min.toFixed(4),+max.toFixed(4),points.length/3];
}
const actual=g.userData.estatePlay,site=g.userData.songjeong;
// On assembly the LOD driver puts every unobserved specimen in the proxy
// buffer. Decode these matrices without creating a renderer or rendering.
await new Promise(r=>setImmediate(r));
const pine=g.getObjectByName('trees:pine'),far=pine?.getObjectByName('treeImpostor');
assert.equal(far?.count,8);
const source=await loadTree('pine',0),north=[];
for(let i=0;i<far.count;i++){
  far.getMatrixAt(i,tx);
  const pt=new THREE.Vector3(),scale=new THREE.Vector3();
  tx.decompose(pt,new THREE.Quaternion(),scale);
  north.push({x:pt.x,z:pt.z,h:source.height*scale.y,cw:source.crown*scale.x});
}
console.log({actual,bays:site.bays,trees:site.row.length,sizes});
assert.equal(site.row.length,10);
assert.equal(actual.verified,1);
assert.ok(estatePlayBlocked(-3889.8,-5946.26,.2));
const envelopes=Object.fromEntries([9,11].map(k=>[k,playEnvelope(k)]));
for(const [id,r]of [[9,4.05],[11,2.15]])assert.ok(envelopes[id].r<r);
for(const [name,y]of [['song-parking',.1],['song-rubber',.148],['song-kerb',.26],['song-path',.26]]){
  assert.ok(Math.abs(sizes[name][1]-y)<.00025);
}
const file='refs/residence/play-song-mesh.json';
fs.writeFileSync(file+'.tmp',JSON.stringify({actual,site,north,envelopes,sizes,mesh}));
fs.renameSync(file+'.tmp',file);
